import { awaitingSinceItem } from '@/repository/gameServer/gameSession';
import { additionalDataRevItem, loadStampedAdditionalData } from '@/repository/gameData/additionalData';
import { fieldStampsItem, loadCachedStampedField } from '@/repository/gameData/gameFields';
import { readView, readViewMeta, writeView, writeViewMeta, type SourceStamps, type ViewSource } from '@/repository/gameData/viewCache';
import {
  buildView,
  buildViewMeta,
  getViewSources,
  isViewCurrent,
  toSourceStamps,
  viewNames,
  type ViewInputs,
  type ViewName,
  type ViewSyncResult,
} from '@/domain/listing/listViews';
import { toErrorMessage } from '@/utils/errorUtils';
import { getNextStamp } from '@/utils/clock';

type LoadedSource = { stamp: number | undefined; value: unknown };

const loadSource = async (source: ViewSource): Promise<LoadedSource> => {
  if (source === 'additionalData') {
    const { rev, records } = await loadStampedAdditionalData();
    return { stamp: rev, value: records };
  }
  return loadCachedStampedField(source);
};

const loadViewInputs = async (name: ViewName): Promise<{ inputs: ViewInputs; stamps: SourceStamps }> => {
  const loaded = await Promise.all(getViewSources(name).map(async (source) => ({ source, ...(await loadSource(source)) })));
  const inputs: Partial<Record<ViewSource, unknown>> = {};
  const stamps: SourceStamps = {};
  for (const { source, stamp, value } of loaded) {
    if (value === undefined) continue;
    inputs[source] = value;
    if (stamp !== undefined) stamps[source] = stamp;
  }
  return { inputs: inputs as ViewInputs, stamps };
};

const readCurrentStamps = async (): Promise<SourceStamps> => {
  const [fieldStamps, additionalDataRev] = await Promise.all([fieldStampsItem.getValue(), additionalDataRevItem.getValue()]);
  return toSourceStamps(fieldStamps, additionalDataRev);
};

const rebuildView = async (name: ViewName): Promise<ViewSyncResult> => {
  const { inputs, stamps } = await loadViewInputs(name);
  const built = buildView(name, inputs);
  if (built.status === 'missingSource') return built;
  const body = JSON.stringify(built.view);
  const previous = await readView(name);
  // NOTE: 中身が同じなら版を進めない。ページは版が同じなら一覧を読み直さない。
  if (previous.meta && previous.body === body) {
    const meta = buildViewMeta(stamps, previous.meta.rev);
    await writeViewMeta(name, meta);
    return { status: 'ready', meta };
  }
  const meta = buildViewMeta(stamps, getNextStamp(previous.meta?.rev ?? 0));
  await writeView(name, meta, body);
  return { status: 'ready', meta };
};

const runSync = async (name: ViewName): Promise<ViewSyncResult> => {
  try {
    if ((await awaitingSinceItem.getValue()) !== null) return { status: 'awaiting' };
    const [meta, stamps] = await Promise.all([readViewMeta(name), readCurrentStamps()]);
    if (meta && isViewCurrent(name, meta, stamps)) return { status: 'ready', meta };
    return await rebuildView(name);
  } catch (e: unknown) {
    console.error(`ancl: ビュー${name}の作成に失敗`, e);
    return { status: 'failed', message: toErrorMessage(e) };
  }
};

// NOTE: 同じビューを並行して作ると、版の採番と書き込みが食い違うため、ビューごとに1本ずつ走らせる。
export const syncView = (name: ViewName): Promise<ViewSyncResult> => navigator.locks.request(`viewSync:${name}`, () => runSync(name));

export const syncAllViews = async (): Promise<void> => {
  await Promise.all(viewNames.map((name) => syncView(name)));
};
