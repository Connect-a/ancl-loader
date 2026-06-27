import { defineStore } from 'pinia';
import { computed, getCurrentScope, markRaw, onScopeDispose, ref, shallowReactive, watch, type Ref } from 'vue';
import type { StoredSource } from '@/repository/serializedStorage';
import { fieldCapturedAtItem, fieldStampsItem } from '@/repository/gameData/gameFields';
import { additionalDataRevItem } from '@/repository/gameData/additionalData';
import { readView, removeView, type CachedView, type ViewMeta } from '@/repository/gameData/viewCache';
import { sendMessage } from '@/domain/backgroundContract';
import {
  isViewCurrent,
  pickViewSourceStamps,
  toSourceStamps,
  type ViewMap,
  type ViewName,
  type ViewSyncRequest,
  type ViewSyncResult,
} from '@/domain/listing/listViews';
import { toErrorMessage, type OkOrFailure } from '@/utils/errorUtils';
import {
  awaitingSinceSource,
  captureErrorsSource,
  capturingSource,
  failedTokenSource,
  getTokenState,
  tokenSource,
} from '@/repository/gameServer/gameSession';

type ViewStates = { [K in ViewName]?: ViewMap[K] | null };

type LoadFailure = { label: string; message: string };

type StoredRefs<TSources> = { [K in keyof TSources]: TSources[K] extends StoredSource<infer TValue> ? Ref<TValue> : never };

type StoredRefGroup<TSources> = { refs: StoredRefs<TSources>; ready: Promise<void> };

const VIEW_LABELS: Record<ViewName, string> = {
  charaList: 'キャラクター一覧',
  charaExtras: 'キャラクターのプロフィール',
  unlistedCharas: '一覧に出ないキャラクター',
  storyList: 'ストーリー一覧',
  asmrList: 'ASMR一覧',
  seitenList: '聖典の取得先',
};

const defineStoredRef = <TValue>(source: StoredSource<TValue>): { state: Ref<TValue>; ready: Promise<void> } => {
  const state = ref(source.fallback) as Ref<TValue>;
  let isSynced = false;
  const unwatch = source.watch((v) => {
    isSynced = true;
    state.value = v;
  });
  if (getCurrentScope()) onScopeDispose(unwatch);
  const ready = source.getValue().then((v) => {
    if (!isSynced) state.value = v;
  });
  return { state, ready };
};

const defineStoredRefs = <TSources extends Record<string, StoredSource<unknown>>>(sources: TSources): StoredRefGroup<TSources> => {
  const defined = Object.entries(sources).map(([key, source]) => [key, defineStoredRef(source)] as const);
  return {
    refs: Object.fromEntries(defined.map(([key, { state }]) => [key, state])) as StoredRefs<TSources>,
    ready: Promise.all(defined.map(([, { ready }]) => ready)).then(() => undefined),
  };
};

const parseCachedView = <K extends ViewName>(name: K, { meta, body }: CachedView): { meta: ViewMeta; view: ViewMap[K] } | undefined => {
  if (!meta || body === undefined) return undefined;
  try {
    return { meta, view: markRaw(JSON.parse(body) as ViewMap[K]) };
  } catch (e: unknown) {
    console.warn(`ancl: ビュー${name}を読めない`, e);
    return undefined;
  }
};

const requestViewSync = async (request: ViewSyncRequest): Promise<ViewSyncResult> => {
  try {
    return await sendMessage('views/sync', request);
  } catch (e: unknown) {
    console.warn(`ancl: ビュー${request.name}の作成の要求に失敗したため再要求する`, e);
    return await sendMessage('views/sync', request);
  }
};

const sendCaptureCommand = async (type: 'capture/start' | 'capture/stop', failureLabel: string): Promise<OkOrFailure> => {
  try {
    await sendMessage(type);
    return { ok: true };
  } catch (e: unknown) {
    return { ok: false, message: `${failureLabel}: ${toErrorMessage(e)}` };
  }
};

export const useGameStore = defineStore('game', () => {
  const loadFailures = ref<ReadonlyArray<LoadFailure>>([]);
  const isTokenLoaded = ref(false);

  const viewSources = defineStoredRefs({
    awaitingSince: awaitingSinceSource,
    fieldStamps: fieldStampsItem,
    additionalDataRev: additionalDataRevItem,
  });
  const captureStatus = defineStoredRefs({
    fieldCapturedAt: fieldCapturedAtItem,
    capturingFields: capturingSource,
    captureErrorFields: captureErrorsSource,
  });
  const tokenSources = defineStoredRefs({ token: tokenSource, failedToken: failedTokenSource });
  const { awaitingSince, fieldStamps, additionalDataRev } = viewSources.refs;
  const { fieldCapturedAt, capturingFields, captureErrorFields } = captureStatus.refs;
  const { token, failedToken } = tokenSources.refs;
  const views = shallowReactive<ViewStates>({});
  const failedViewNames = shallowReactive(new Set<ViewName>());
  const viewMetas = new Map<ViewName, ViewMeta>();
  const viewRequestKeys = new Map<ViewName, string>();
  const viewLoads = new Map<ViewName, Promise<void>>();
  const activeViewNames = new Set<ViewName>();

  const isAwaiting = computed(() => awaitingSince.value !== null);
  const sourceStamps = computed(() => toSourceStamps(fieldStamps.value, additionalDataRev.value));
  const tokenState = computed(() => getTokenState(token.value, failedToken.value));
  // NOTE: 読み込み前のtokenStateは'none'と区別できない。
  const isTokenUnusable = computed(() => isTokenLoaded.value && tokenState.value !== 'ok');

  const recordLoadFailure = (label: string, e: unknown): void => {
    console.error(`${label}の読み込みに失敗`, e);
    loadFailures.value = [...loadFailures.value.filter((f) => f.label !== label), { label, message: toErrorMessage(e) }];
  };
  const trackLoad = (label: string, ready: Promise<unknown>): Promise<void> =>
    ready.then(
      () => undefined,
      (e: unknown) => recordLoadFailure(label, e),
    );

  const clearLoadFailure = (label: string): void => {
    if (!loadFailures.value.some((f) => f.label === label)) return;
    loadFailures.value = loadFailures.value.filter((f) => f.label !== label);
  };

  const applyCachedView = <K extends ViewName>(name: K, cached: CachedView): boolean => {
    const parsed = parseCachedView(name, cached);
    if (!parsed) return false;
    const current = viewMetas.get(name);
    if (current && current.rev >= parsed.meta.rev) return true;
    viewMetas.set(name, parsed.meta);
    views[name] = parsed.view;
    return true;
  };

  const getViewLabel = (name: ViewName): string => `${VIEW_LABELS[name]}の作成`;

  const markViewFailed = (name: ViewName, e: unknown): void => {
    failedViewNames.add(name);
    viewRequestKeys.delete(name);
    if (views[name] === undefined) views[name] = null;
    recordLoadFailure(getViewLabel(name), e);
  };

  const rebuildBrokenView = async (name: ViewName): Promise<ViewSyncResult> => {
    console.warn(`ancl: 保存されたビュー${name}を読めないため作り直す`);
    await removeView(name);
    return requestViewSync({ name });
  };

  const applyReadyView = async (name: ViewName, meta: ViewMeta): Promise<ViewSyncResult | null> => {
    const current = viewMetas.get(name);
    if (current && current.rev > meta.rev) return null;
    if (current && current.rev === meta.rev) {
      viewMetas.set(name, meta);
      return null;
    }
    if (applyCachedView(name, await readView(name))) return null;
    // NOTE: 保存された一覧が壊れていても、SWは版だけを見て最新と答え続けるため、消してから作り直させる。
    return rebuildBrokenView(name);
  };

  const applySyncResult = async (name: ViewName, result: ViewSyncResult, isRebuilt = false): Promise<void> => {
    switch (result.status) {
      case 'awaiting':
        viewRequestKeys.delete(name);
        return;
      case 'missingSource':
        if (views[name] === undefined) views[name] = null;
        return;
      case 'failed':
        markViewFailed(name, new Error(result.message));
        return;
      case 'ready': {
        const rebuilt = await applyReadyView(name, result.meta);
        if (!rebuilt) {
          failedViewNames.delete(name);
          clearLoadFailure(getViewLabel(name));
          return;
        }
        if (isRebuilt) throw new Error('作り直した一覧も読めない');
        return applySyncResult(name, rebuilt, true);
      }
    }
  };

  const refreshView = async (name: ViewName): Promise<void> => {
    if (isAwaiting.value) return;
    const meta = viewMetas.get(name);
    if (meta && isViewCurrent(name, meta, sourceStamps.value)) return;
    const requestKey = JSON.stringify(pickViewSourceStamps(name, sourceStamps.value));
    if (viewRequestKeys.get(name) === requestKey) return;
    viewRequestKeys.set(name, requestKey);
    await applySyncResult(name, await requestViewSync({ name }));
  };

  const startAwaiting = (): Promise<OkOrFailure> => sendCaptureCommand('capture/start', '再読み込みの待ち受けを開始できません');

  const stopAwaiting = (): Promise<OkOrFailure> => sendCaptureCommand('capture/stop', '再読み込みの待ち受けを止められません');

  const refreshViewSafely = (name: ViewName): Promise<void> => refreshView(name).catch((e: unknown) => markViewFailed(name, e));

  const loadView = async (name: ViewName): Promise<void> => {
    const [cached] = await Promise.all([readView(name), viewSources.ready]);
    applyCachedView(name, cached);
    activeViewNames.add(name);
    await refreshViewSafely(name);
  };

  const ensureView = (name: ViewName): Promise<void> => {
    const load = viewLoads.get(name);
    if (load && !failedViewNames.has(name)) return load;
    const started = loadView(name).catch((e: unknown) => markViewFailed(name, e));
    viewLoads.set(name, started);
    return started;
  };

  void trackLoad('ゲームデータの取得状況', Promise.all([viewSources.ready, captureStatus.ready]));
  void trackLoad('ゲームのトークン', tokenSources.ready).then(() => {
    isTokenLoaded.value = true;
  });

  watch([awaitingSince, sourceStamps], () => {
    for (const name of activeViewNames) void refreshViewSafely(name);
  });

  return {
    awaitingSince,
    fieldStamps,
    fieldCapturedAt,
    capturingFields,
    captureErrorFields,
    views,
    failedViewNames,
    loadFailures,
    isAwaiting,
    tokenState,
    isTokenUnusable,
    ensureView,
    trackLoad,
    startAwaiting,
    stopAwaiting,
  };
});

export const useStoredRefs = <TSources extends Record<string, StoredSource<unknown>>>(label: string, sources: TSources): StoredRefGroup<TSources> => {
  const { refs, ready } = defineStoredRefs(sources);
  return { refs, ready: useGameStore().trackLoad(label, ready) };
};
