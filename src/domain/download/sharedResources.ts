import { getStaticAssetFile, getStaticAssetUrl } from '@/repository/gameServer/assetUrls';
import { STATIC_ASSET_KINDS, getSharedResourceDir, getStaticAsset, type StaticAssetKind } from '@/domain/playback/storyAsset';
import type { RequestCircuit } from '@/repository/gameServer/serverClient';
import type { DirectorySaver, SharedCategoryFolder, SharedDirectory } from '@/repository/home/zipSaver';
import { createConcurrencyLimit } from '@/utils/asyncControl';
import type { FileSetCounts, FileSetDownloadResult, SharedCategory, TransferContext } from '@/domain/download/downloadPlan';

type PendingSharedFile = SharedCategory['resources'][number] & { folder: SharedCategoryFolder };

type SharedFileOutcome = { kind: 'saved'; bytes: number } | { kind: 'failed' } | { kind: 'notFound' };

const SHARED_FILE_CONCURRENCY = 8;

export const createSharedCategory = (kind: StaticAssetKind, ids: ReadonlyArray<string>): SharedCategory => {
  const asset = getStaticAsset(kind);
  return {
    name: getSharedResourceDir(kind),
    resources: ids.map((id) => {
      const file = getStaticAssetFile(asset, id);
      return { file, url: getStaticAssetUrl(asset, file) };
    }),
  };
};

const listSharedCategories = (): Array<SharedCategory> => STATIC_ASSET_KINDS.map((kind) => createSharedCategory(kind, getStaticAsset(kind).ids));

const listPendingSharedFiles = async (
  shared: SharedDirectory,
  categories: ReadonlyArray<SharedCategory>,
): Promise<{ pending: Array<PendingSharedFile>; existing: number }> => {
  const pending: Array<PendingSharedFile> = [];
  let existing = 0;
  for (const { name, resources } of categories) {
    const folder = await shared.openCategory(name);
    for (const resource of resources) {
      if (folder.savedNames.has(resource.file)) existing++;
      else pending.push({ ...resource, folder });
    }
  }
  return { pending, existing };
};

const saveSharedFile = async ({ file, url, folder }: PendingSharedFile, circuit: RequestCircuit): Promise<SharedFileOutcome> => {
  try {
    const fetched = await circuit.fetchAsset(url);
    if (fetched.kind === 'notFound') return { kind: 'notFound' };
    if (fetched.kind === 'failed') {
      console.warn(`共有リソース: 取得に失敗 "${url}"`, fetched.failure);
      return { kind: 'failed' };
    }
    await folder.write(file, fetched.blob, circuit.signal);
    return { kind: 'saved', bytes: fetched.blob.size };
  } catch (e: unknown) {
    if (circuit.signal.aborted) throw e;
    console.warn(`共有リソース: 保存に失敗 "${url}"`, e);
    return { kind: 'failed' };
  }
};

export const saveSharedResources = (saver: DirectorySaver, { circuit, onProgress }: TransferContext): Promise<FileSetDownloadResult> =>
  saver.saveShared(async (shared) => {
    onProgress?.({ message: '保存済みの共有リソースを確認中…' });
    const { pending, existing } = await listPendingSharedFiles(shared, listSharedCategories());
    const counts: FileSetCounts = { saved: 0, existing, failed: 0, notFound: 0, unattempted: pending.length };
    let bytes = 0;
    const reportProgress = () =>
      onProgress?.({ message: '共有リソースのダウンロード中…', done: pending.length - counts.unattempted, total: pending.length });
    const limit = createConcurrencyLimit(SHARED_FILE_CONCURRENCY);
    const recordOutcome = (outcome: SharedFileOutcome): void => {
      counts.unattempted--;
      if (outcome.kind === 'saved') {
        counts.saved++;
        bytes += outcome.bytes;
      } else {
        counts[outcome.kind]++;
      }
      reportProgress();
    };
    reportProgress();
    const settled = await Promise.allSettled(
      pending.map((file) => limit.run(async () => recordOutcome(await saveSharedFile(file, circuit)), circuit.signal)),
    );
    const rejected = settled.find((s) => s.status === 'rejected');
    if (rejected && !circuit.signal.aborted) throw rejected.reason;
    return { kind: 'fileSet', counts, bytes };
  });

const countSharedFiles = (categories: ReadonlyArray<SharedCategory>): number => categories.reduce((sum, c) => sum + c.resources.length, 0);

export const saveMissingSharedFiles = async (
  saver: DirectorySaver,
  categories: ReadonlyArray<SharedCategory>,
  { circuit, onProgress }: TransferContext,
): Promise<number> => {
  if (countSharedFiles(categories) === 0) return 0;
  onProgress?.({ message: '共有リソースを保存中…' });
  try {
    return await saver.saveSharedInTurn(async (shared) => {
      const { pending } = await listPendingSharedFiles(shared, categories);
      const limit = createConcurrencyLimit(SHARED_FILE_CONCURRENCY);
      const settled = await Promise.allSettled(pending.map((file) => limit.run(() => saveSharedFile(file, circuit), circuit.signal)));
      const rejected = settled.find((s) => s.status === 'rejected');
      if (rejected) throw rejected.reason;
      return settled.filter((s) => s.status === 'fulfilled' && s.value.kind === 'failed').length;
    }, circuit.signal);
  } catch (e: unknown) {
    if (circuit.signal.aborted) throw e;
    console.warn('共有リソース: 保存に失敗', e);
    return countSharedFiles(categories);
  }
};
