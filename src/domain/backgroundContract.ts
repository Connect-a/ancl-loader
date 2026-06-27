import { defineExtensionMessaging } from '@webext-core/messaging';
import { storage } from '@wxt-dev/storage';
import type { ContentKind, ZipCompleteness } from '@/repository/home/homeLayout';
import { defineSerializedItem, type StoredSource } from '@/repository/serializedStorage';
import type { OkOrFailure } from '@/utils/errorUtils';
import type { DownloadProgress, GuestChara } from '@/domain/download/downloadPlan';
import type { NamedItem } from '@/domain/game/charaCatalog';
import type { ViewSyncRequest, ViewSyncResult } from '@/domain/listing/listViews';

export type BulkDownloadPageOrigin = ContentKind | 'limited';

export type BulkIntervalMin = (typeof BULK_INTERVAL_CHOICES_MIN)[number];

export type BulkDownloadItem = { id: string; name: string | null };

type PageTargets = { origin: BulkDownloadPageOrigin; items: ReadonlyArray<NamedItem> };

type StoryCharaTargets = { origin: 'storyChara'; items: ReadonlyArray<GuestChara> };

type BulkDownloadOptions = { label: string; isOverwriting: boolean };

export type BulkDownloadStartRequest = ((PageTargets & { intervalMin: BulkIntervalMin }) | StoryCharaTargets) & BulkDownloadOptions;

export type BulkDownloadJob = (PageTargets | StoryCharaTargets) & BulkDownloadOptions & { id: string; startedAt: number; intervalMs: number };

export type BulkDownloadItemResult =
  | { status: 'done'; at: number; bytes: number; completeness: ZipCompleteness; warnings?: Array<string> }
  | { status: 'skipped'; at: number }
  | { status: 'failed'; at: number; error: string };

export type BulkDownloadEndKind = 'done' | 'stopped';

export type BulkDownloadOutcome =
  { kind: BulkDownloadEndKind; guestWarnings?: Array<string> } | { kind: 'error'; message: string; isTokenInvalid: boolean };

type BulkDownloadRunState =
  | { phase: 'scanning' }
  | { phase: 'running'; itemId: string }
  | { phase: 'waiting'; nextAt: number }
  | { phase: 'savingGuests'; endKind: BulkDownloadEndKind }
  | { phase: 'finished'; at: number; outcome: BulkDownloadOutcome };

export type BulkDownloadRun = {
  job: BulkDownloadJob;
  state: BulkDownloadRunState;
  results: Record<string, BulkDownloadItemResult>;
};

export type LiveBulkDownloadRun = BulkDownloadRun & { state: Exclude<BulkDownloadRunState, { phase: 'finished' }> };

type BulkDownloadProgress = DownloadProgress & { jobId: string; itemId: string };

type BulkDownloadStats = { total: number; done: number; skipped: number; failed: number; processed: number; pending: number; bytes: number };

type BulkDownloadJobRef = { jobId: string };

interface ProtocolMap {
  'bulkDownload/start'(payload: BulkDownloadStartRequest): OkOrFailure;
  'bulkDownload/stop'(payload: BulkDownloadJobRef): void;
  'bulkDownload/clear'(payload: BulkDownloadJobRef): void;
  'bulkDownload/halt'(): void;
  'bulkDownload/acknowledge'(): void;
  'views/sync'(payload: ViewSyncRequest): ViewSyncResult;
  'capture/start'(): void;
  'capture/stop'(): void;
}

export const BULK_INTERVAL_CHOICES_MIN = [3, 5, 10] as const;
export const DEFAULT_BULK_INTERVAL_MIN: BulkIntervalMin = 10;

export const { sendMessage, onMessage } = defineExtensionMessaging<ProtocolMap>();

// NOTE: 実行の記録と進捗の書き手はSWだけ。画面はbulkDownloadRunSource・bulkDownloadProgressSourceで読む（eslint.config.tsで画面からの*Itemのimportを禁じている）。
export const bulkDownloadRunItem = defineSerializedItem<BulkDownloadRun>('local:bulkDownloadRun');
export const bulkDownloadProgressItem = storage.defineItem<BulkDownloadProgress | null>('session:bulkDownloadProgress', { fallback: null });
export const bulkDownloadNotifyItem = storage.defineItem<boolean>('local:bulkDownloadNotify', { fallback: true });

export const bulkDownloadRunSource: StoredSource<BulkDownloadRun | null> = bulkDownloadRunItem;
export const bulkDownloadProgressSource: StoredSource<BulkDownloadProgress | null> = bulkDownloadProgressItem;

export const resolveBulkIntervalMin = (value: number | undefined): BulkIntervalMin =>
  BULK_INTERVAL_CHOICES_MIN.find((m) => m === value) ?? DEFAULT_BULK_INTERVAL_MIN;

export const resolveContentKind = (origin: BulkDownloadPageOrigin): ContentKind => {
  if (origin === 'limited') return 'event';
  return origin;
};

export const getBulkDownloadItemLabel = (item: BulkDownloadItem): string => item.name ?? item.id;

export const findNextPendingBulkDownloadItem = (
  items: ReadonlyArray<BulkDownloadItem>,
  results: Readonly<Record<string, BulkDownloadItemResult>>,
): BulkDownloadItem | undefined => items.find((it) => !results[it.id]);

export const computeBulkDownloadStats = (
  items: ReadonlyArray<BulkDownloadItem>,
  results: Readonly<Record<string, BulkDownloadItemResult>>,
): BulkDownloadStats => {
  const counts: Record<BulkDownloadItemResult['status'], number> = { done: 0, skipped: 0, failed: 0 };
  let bytes = 0;
  for (const it of items) {
    const r = results[it.id];
    if (!r) continue;
    counts[r.status]++;
    if (r.status === 'done') bytes += r.bytes;
  }
  const processed = counts.done + counts.skipped + counts.failed;
  return { total: items.length, ...counts, processed, pending: items.length - processed, bytes };
};

export const isBulkDownloadRunLive = (run: BulkDownloadRun | null): run is LiveBulkDownloadRun => !!run && run.state.phase !== 'finished';
