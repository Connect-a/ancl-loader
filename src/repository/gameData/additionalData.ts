import { storage, type StorageItemKey } from '@wxt-dev/storage';
import type { LogEntry } from '@/repository/anclLog';
import { getNextStamp } from '@/utils/clock';
import { toErrorMessage, type OkOrFailure } from '@/utils/errorUtils';

export type StoryRecord = { type: 'story'; charaId: string; charaName: string; stid: number; storyId: string };
export type VoiceRecord = { type: 'voice'; sectionId: string; chId: number; chapterId: string };
export type ResolvableKind = 'story' | 'voice';
export type RejectionRecord = { type: 'rejected'; kind: ResolvableKind; localId: number; progress: string };
export type AdditionalRecord = StoryRecord | VoiceRecord | RejectionRecord;

const ADDITIONAL_DATA_LOCK_NAME = 'additionalData';

const additionalDataItem = storage.defineItem<Array<AdditionalRecord>>('local:additionalData', { fallback: [] });
export const additionalDataRevItem = storage.defineItem<number>('local:additionalDataRev', { fallback: 0 });
export const charaImportUrlItem = storage.defineItem<string>('local:charaImportUrl', { fallback: '' });

// NOTE: 記録と版の組を読み書きするため、2つの項目を1つのロックで守る。
const runAdditionalDataLocked = <T>(runTask: () => Promise<T>): Promise<T> => navigator.locks.request(ADDITIONAL_DATA_LOCK_NAME, runTask);

export const isAdditionalRecord = (v: unknown): v is AdditionalRecord => {
  if (v == null || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  switch (r.type) {
    case 'story':
      return typeof r.charaId === 'string' && typeof r.charaName === 'string' && typeof r.stid === 'number' && typeof r.storyId === 'string';
    case 'voice':
      return typeof r.sectionId === 'string' && typeof r.chId === 'number' && typeof r.chapterId === 'string';
    case 'rejected':
      return (r.kind === 'story' || r.kind === 'voice') && typeof r.localId === 'number' && typeof r.progress === 'string';
    default:
      return false;
  }
};

const parseAdditionalLine = (line: string): AdditionalRecord | null => {
  const parts = line.trim().split('_');
  if (parts.length < 4) return null;
  const head = parts[0] ?? '';
  const contentId = parts.at(-1) ?? '';
  const localId = parts.at(-2) ?? '';
  const middle = parts.slice(1, -2).join('_');
  if (!head || !middle || !contentId || !/^\d+$/.test(localId)) return null;
  if (head === 'radio') return null;
  if (head === 'voice') return { type: 'voice', sectionId: middle, chId: Number(localId), chapterId: contentId };
  return { type: 'story', charaId: head, charaName: middle, stid: Number(localId), storyId: contentId };
};

export const formatAdditionalLogEntry = (r: StoryRecord | VoiceRecord): LogEntry =>
  r.type === 'voice' ? ['voice', r.sectionId, String(r.chId), r.chapterId] : [r.charaId, r.charaName, String(r.stid), r.storyId];

const parseAdditionalRecords = (text: string): Array<AdditionalRecord> =>
  text.split('\n').flatMap((line) => {
    const record = parseAdditionalLine(line);
    return record ? [record] : [];
  });

const getAdditionalKey = (r: AdditionalRecord): string => {
  switch (r.type) {
    case 'story':
      return `story:${r.stid}`;
    case 'voice':
      return `voice:${r.chId}`;
    case 'rejected':
      return `rejected:${r.kind}:${r.localId}`;
  }
};

const isSameRecord = (a: AdditionalRecord, b: AdditionalRecord): boolean =>
  a.type !== 'rejected' || b.type !== 'rejected' || a.progress === b.progress;

export const loadAdditionalRecords = async (): Promise<Array<AdditionalRecord>> => (await additionalDataItem.getValue()).filter(isAdditionalRecord);

export const loadStampedAdditionalData = (): Promise<{ rev: number; records: Array<AdditionalRecord> }> =>
  runAdditionalDataLocked(async () => {
    const [records, rev] = await Promise.all([loadAdditionalRecords(), additionalDataRevItem.getValue()]);
    return { rev, records };
  });

export const persistAdditionalData = async (records: ReadonlyArray<AdditionalRecord>): Promise<void> => {
  if (!records.length) return;
  await runAdditionalDataLocked(async () => {
    const [list, rev] = await Promise.all([loadAdditionalRecords(), additionalDataRevItem.getValue()]);
    const byKey = new Map(list.map((r) => [getAdditionalKey(r), r]));
    let hasChanged = false;
    let hasListedChange = false;
    for (const r of records) {
      const k = getAdditionalKey(r);
      const cur = byKey.get(k);
      if (cur && isSameRecord(cur, r)) continue;
      byKey.set(k, r);
      hasChanged = true;
      if (r.type !== 'rejected') hasListedChange = true;
    }
    if (!hasChanged) return;
    // NOTE: 版は一覧のビューの作り直しの合図。ビューは拒否の記録を読まないため、拒否だけの変更では版を進めない。
    const items: Array<{ key: StorageItemKey; value: unknown }> = [{ key: additionalDataItem.key, value: [...byKey.values()] }];
    if (hasListedChange) items.push({ key: additionalDataRevItem.key, value: getNextStamp(rev) });
    await storage.setItems(items);
  });
};

export const importAdditionalData = async (url: string): Promise<OkOrFailure> => {
  try {
    const response = await fetch(url);
    if (!response.ok) return { ok: false, message: `追加データを取得できませんでした（HTTP ${response.status}）。` };
    await persistAdditionalData(parseAdditionalRecords(await response.text()));
    return { ok: true };
  } catch (e: unknown) {
    return { ok: false, message: `追加データの読み込みに失敗しました: ${toErrorMessage(e)}` };
  }
};
