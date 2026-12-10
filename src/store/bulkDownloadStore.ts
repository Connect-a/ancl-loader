import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import {
  bulkDownloadRunSource,
  bulkDownloadProgressSource,
  bulkDownloadNotifyItem,
  computeBulkDownloadStats,
  findNextPendingBulkDownloadItem,
  getBulkDownloadItemLabel,
  isBulkDownloadRunLive,
  type BulkDownloadItem,
  type BulkDownloadItemResult,
  type BulkDownloadJob,
  type BulkDownloadStartRequest,
  sendMessage,
} from '@/domain/backgroundContract';
import type { NamedItem } from '@/domain/game/charaCatalog';
import { toErrorMessage, type OkOrFailure, type OkWithOrFailure } from '@/utils/errorUtils';
import type { GuestChara } from '@/domain/download/downloadPlan';
import { scanStoryCharaGuests } from '@/domain/download/guestCharas';
import { useStoredRefs } from '@/store/gameStore';
import { useHomeDirStore } from '@/store/homeDirStore';

export type BulkDownloadCandidate = NamedItem & { isFullyUnlocked: boolean };

export type BulkDownloadScope = { key: string; name: string; label: string; getCandidates: () => ReadonlyArray<BulkDownloadCandidate> };

export type BulkDownloadRow = BulkDownloadItem & { label: string; result: BulkDownloadItemResult | null };
type BulkDownloadFailure = BulkDownloadItem & { at: number; error: string };
type BulkDownloadWarning = BulkDownloadItem & { warnings: Array<string> };
type StoryScanProgress = { done: number; total: number };
type StoryGuestScan = OkWithOrFailure<{ guests: Array<GuestChara> }>;
type BulkDownloadOrigin = BulkDownloadJob['origin'];

type BulkDownloadJobCommand = 'bulkDownload/stop' | 'bulkDownload/clear';

export const STORY_CHARA_HOME_REQUIRED_MESSAGE = 'ストーリーキャラDLは、ホームディレクトリを選択して許可すると使えます';

const toBulkDownloadRow = (item: BulkDownloadItem, result: BulkDownloadItemResult | null): BulkDownloadRow => ({
  id: item.id,
  name: item.name,
  label: getBulkDownloadItemLabel(item),
  result,
});

export const useBulkDownloadStore = defineStore('bulkDownload', () => {
  const { lastRun, progress, isNotificationEnabled } = useStoredRefs('一括ダウンロードの状態', {
    lastRun: bulkDownloadRunSource,
    progress: bulkDownloadProgressSource,
    isNotificationEnabled: bulkDownloadNotifyItem,
  }).refs;
  const home = useHomeDirStore();
  const storyScan = ref<StoryScanProgress | null>(null);

  const isActive = computed(() => isBulkDownloadRunLive(lastRun.value));
  const rows = computed<Array<BulkDownloadRow>>(() => {
    const r = lastRun.value;
    if (!r) return [];
    const items: ReadonlyArray<BulkDownloadItem> = r.job.items;
    return items.map((item) => toBulkDownloadRow(item, r.results[item.id] ?? null));
  });
  const failures = computed<Array<BulkDownloadFailure>>(() =>
    rows.value.flatMap((r) => (r.result?.status === 'failed' ? [{ id: r.id, name: r.name, at: r.result.at, error: r.result.error }] : [])),
  );
  const warnings = computed<Array<BulkDownloadWarning>>(() =>
    rows.value.flatMap((r) =>
      r.result?.status === 'done' && r.result.warnings?.length ? [{ id: r.id, name: r.name, warnings: r.result.warnings }] : [],
    ),
  );
  const guestWarnings = computed<ReadonlyArray<string>>(() => {
    const state = lastRun.value?.state;
    if (state?.phase !== 'finished' || state.outcome.kind === 'error') return [];
    return state.outcome.guestWarnings ?? [];
  });
  const stats = computed(() => (lastRun.value ? computeBulkDownloadStats(lastRun.value.job.items, lastRun.value.results) : null));
  const currentRow = computed(() => {
    const r = lastRun.value;
    if (!r) return undefined;
    if (r.state.phase === 'running') {
      const itemId = r.state.itemId;
      return rows.value.find((row) => row.id === itemId);
    }
    if (r.state.phase !== 'waiting') return undefined;
    const pending = findNextPendingBulkDownloadItem(r.job.items, r.results);
    if (!pending) return undefined;
    return rows.value.find((row) => row.id === pending.id);
  });
  const currentName = computed(() => currentRow.value?.label ?? '');
  const progressText = computed(() => {
    const r = lastRun.value;
    const p = progress.value;
    if (!r || !p || r.state.phase !== 'running') return '';
    return p.jobId === r.job.id && p.itemId === r.state.itemId ? p.message : '';
  });

  const hasRunFor = (origin: BulkDownloadOrigin): boolean => lastRun.value?.job.origin === origin;

  const isRunActiveFor = (origin: BulkDownloadOrigin): boolean => isActive.value && hasRunFor(origin);

  const getStatusRows = (origin: BulkDownloadOrigin, pendingItems: ReadonlyArray<BulkDownloadItem>): Array<BulkDownloadRow> => {
    if (isRunActiveFor(origin)) return rows.value;
    return pendingItems.map((item) => toBulkDownloadRow(item, null));
  };

  const start = async (request: BulkDownloadStartRequest): Promise<OkOrFailure> => {
    try {
      const res = await sendMessage('bulkDownload/start', request);
      if (!res.ok) return { ok: false, message: `一括ダウンロードを開始できません: ${res.message}` };
      return { ok: true };
    } catch (e: unknown) {
      return { ok: false, message: `一括ダウンロードの開始に失敗しました: ${toErrorMessage(e)}` };
    }
  };

  const scanStoryGuests = async (): Promise<StoryGuestScan> => {
    await home.waitUntilIndexed();
    if (!home.usableRoot) return { ok: false, message: STORY_CHARA_HOME_REQUIRED_MESSAGE };
    if (home.indexFailure) {
      return { ok: false, message: `ホームディレクトリの読み込みに失敗したため、ストーリーキャラを走査できません。${home.indexFailure}` };
    }
    try {
      return { ok: true, guests: await scanStoryCharaGuests(home.entries, (done, total) => (storyScan.value = { done, total })) };
    } catch (e: unknown) {
      return { ok: false, message: `ストーリーの走査に失敗しました: ${toErrorMessage(e)}` };
    } finally {
      storyScan.value = null;
    }
  };

  const startStoryCharas = async (isOverwriting: boolean): Promise<OkOrFailure> => {
    const scanned = await scanStoryGuests();
    if (!scanned.ok) return scanned;
    return start({ origin: 'storyChara', label: 'ストーリーキャラ', items: scanned.guests, isOverwriting });
  };

  const setNotificationEnabled = (isEnabled: boolean): Promise<void> => bulkDownloadNotifyItem.setValue(isEnabled);

  const halt = (): Promise<void> => sendMessage('bulkDownload/halt');

  const acknowledgeOutcome = (): Promise<void> => sendMessage('bulkDownload/acknowledge');

  const sendJobCommand = async (type: BulkDownloadJobCommand, failureLabel: string): Promise<OkOrFailure> => {
    const r = lastRun.value;
    if (!r) return { ok: true };
    try {
      await sendMessage(type, { jobId: r.job.id });
      return { ok: true };
    } catch (e: unknown) {
      return { ok: false, message: `${failureLabel}: ${toErrorMessage(e)}` };
    }
  };

  const stop = (): Promise<OkOrFailure> => sendJobCommand('bulkDownload/stop', '停止に失敗しました');

  const clear = (): Promise<OkOrFailure> => sendJobCommand('bulkDownload/clear', '記録の消去に失敗しました');

  return {
    lastRun,
    isActive,
    isNotificationEnabled,
    failures,
    warnings,
    guestWarnings,
    stats,
    currentName,
    progressText,
    storyScan,
    hasRunFor,
    isRunActiveFor,
    getStatusRows,
    start,
    startStoryCharas,
    setNotificationEnabled,
    halt,
    acknowledgeOutcome,
    stop,
    clear,
  };
});
