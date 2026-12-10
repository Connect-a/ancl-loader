import type { GuestChara } from '@/domain/download/downloadPlan';
import { defineSerializedItem } from '@/repository/serializedStorage';
import { bulkDownloadRunItem, isBulkDownloadRunLive, type BulkDownloadRun, type LiveBulkDownloadRun } from '@/domain/backgroundContract';

type BulkDownloadWork = {
  jobId: string;
  attempts: Record<string, number>;
  deferredGuests: Record<string, ReadonlyArray<GuestChara>>;
};

// NOTE: SWだけが読み書きする作業用の記録。画面が読む実行の記録（bulkDownloadRunItem）とは分け、jobIdが違えば空として扱う。
const bulkDownloadWorkItem = defineSerializedItem<BulkDownloadWork>('local:bulkDownloadWork');

const createBulkDownloadWork = (jobId: string): BulkDownloadWork => ({ jobId, attempts: {}, deferredGuests: {} });

const readBulkDownloadWork = async (jobId: string): Promise<BulkDownloadWork> => {
  const work = await bulkDownloadWorkItem.getValue();
  if (work?.jobId !== jobId) return createBulkDownloadWork(jobId);
  return work;
};

const updateBulkDownloadWork = async (jobId: string, mutate: (work: BulkDownloadWork) => BulkDownloadWork): Promise<BulkDownloadWork> => {
  const updated = await bulkDownloadWorkItem.update((work) => {
    if (work?.jobId !== jobId) return mutate(createBulkDownloadWork(jobId));
    return mutate(work);
  });
  return updated ?? createBulkDownloadWork(jobId);
};

const toSortedUnion = (a: ReadonlyArray<string>, b: ReadonlyArray<string>): Array<string> => [...new Set([...a, ...b])].toSorted();

const mergeGuestCharas = (a: GuestChara, b: GuestChara): GuestChara => ({
  id: a.id,
  name: a.name ?? b.name,
  imageFiles: toSortedUnion(a.imageFiles, b.imageFiles),
  voiceIds: toSortedUnion(a.voiceIds, b.voiceIds),
  isFulten: a.isFulten || b.isFulten,
});

const pickLiveRun = (run: BulkDownloadRun | null, jobId: string): LiveBulkDownloadRun | null => {
  if (!isBulkDownloadRunLive(run) || run.job.id !== jobId) return null;
  return run;
};

export const readLiveBulkDownloadRun = async (jobId: string): Promise<LiveBulkDownloadRun | null> =>
  pickLiveRun(await bulkDownloadRunItem.getValue(), jobId);

export const updateBulkDownloadRun = (jobId: string, mutate: (run: LiveBulkDownloadRun) => BulkDownloadRun): Promise<BulkDownloadRun | null> =>
  bulkDownloadRunItem.update((run) => {
    const live = pickLiveRun(run, jobId);
    if (!live) return null;
    return mutate(live);
  });

// NOTE: ゲストの保存に移った実行へは、止める前から走っていた項目の処理が段階（running・waiting）を書き戻さないよう、ここで弾く。結果の書き込みはupdateBulkDownloadRunで通す。
export const updateQueuedBulkDownloadRun = (jobId: string, mutate: (run: LiveBulkDownloadRun) => BulkDownloadRun): Promise<BulkDownloadRun | null> =>
  bulkDownloadRunItem.update((run) => {
    const live = pickLiveRun(run, jobId);
    if (!live || live.state.phase === 'savingGuests') return null;
    return mutate(live);
  });

export const resetBulkDownloadWork = async (jobId: string): Promise<void> => {
  await bulkDownloadWorkItem.update(() => createBulkDownloadWork(jobId));
};

export const discardBulkDownloadWork = (jobId: string): Promise<boolean> => bulkDownloadWorkItem.removeIf((work) => work?.jobId === jobId);

export const countItemAttempt = async (jobId: string, itemId: string): Promise<number> => {
  const work = await updateBulkDownloadWork(jobId, (cur) => ({ ...cur, attempts: { ...cur.attempts, [itemId]: (cur.attempts[itemId] ?? 0) + 1 } }));
  return work.attempts[itemId] ?? 0;
};

export const recordDeferredGuests = async (jobId: string, itemId: string, guests: ReadonlyArray<GuestChara>): Promise<void> => {
  if (!guests.length) return;
  await updateBulkDownloadWork(jobId, (cur) => ({ ...cur, deferredGuests: { ...cur.deferredGuests, [itemId]: guests } }));
};

// NOTE: 保存済みのキャラZIPがゲストのZIPに優先するかは、保存時にDirectorySaver.saveGuestがディスクの状態で判定する。
export const listDeferredGuests = async (jobId: string): Promise<Array<GuestChara>> => {
  const merged = new Map<string, GuestChara>();
  for (const guest of Object.values((await readBulkDownloadWork(jobId)).deferredGuests).flat()) {
    const known = merged.get(guest.id);
    if (!known) {
      merged.set(guest.id, guest);
      continue;
    }
    merged.set(guest.id, mergeGuestCharas(known, guest));
  }
  return [...merged.values()];
};
