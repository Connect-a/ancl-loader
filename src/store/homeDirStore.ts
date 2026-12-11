import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { toErrorMessage, isAbortError, type OkOrFailure } from '@/utils/errorUtils';
import {
  applyHomeChange,
  homeDirHandle,
  indexHomeDirectory,
  listenHomeChanges,
  loadHomeRootAccess,
  queryHomeRootAccess,
  readLastModified,
  requestHomeRootAccess,
  toHomeZipEntry,
  type HomeChange,
  type HomeEntryScan,
  type HomeIndex,
  type HomeRootAccess,
  type HomeZipEntry,
} from '@/repository/home/homeDirectory';
import {
  getBestCharaEntryMap,
  getBestZipEntryMap,
  getRequestKey,
  HOME_DIR,
  type ContentKind,
  type ZipCompleteness,
} from '@/repository/home/homeLayout';
import { DirectorySaver } from '@/repository/home/zipSaver';
import { DirectorySource } from '@/repository/home/assetSources';

export const isDirectoryPickerSupported = 'showDirectoryPicker' in window;

const describeFailure = (label: string, e: unknown): string => `${label}: ${toErrorMessage(e)}`;

export const useHomeDirStore = defineStore('homeDir', () => {
  const access = shallowRef<HomeRootAccess>({ status: 'unset' });
  const indexed = shallowRef<{ root: FileSystemDirectoryHandle; index: HomeIndex } | null>(null);
  const isScanning = ref(false);
  const handleFailure = ref('');
  const indexFailure = ref('');
  const isAccessPromptOpen = ref(false);

  const entryCache = new WeakMap<FileSystemFileHandle, HomeZipEntry | null>();

  // NOTE: 走査の途中に届いた差分は走査結果の上に当てる必要がある。
  let indexing: Promise<void> = Promise.resolve();
  let indexGeneration = 0;
  let accessPromptWaiters: Array<(isWritable: boolean) => void> = [];

  const dirName = computed(() => {
    const current = access.value;
    if (current.status === 'unset') return '';
    return current.root.name;
  });
  const usableRoot = computed(() => {
    const current = access.value;
    if (current.status !== 'granted') return null;
    return current.root;
  });
  const isGranted = computed(() => usableRoot.value !== null);
  const sharedSource = computed(() => {
    if (!usableRoot.value) return null;
    return new DirectorySource(usableRoot.value, HOME_DIR.shared);
  });

  const entryScan = computed((): HomeEntryScan | null => {
    if (!indexed.value) return null;
    const entries = Array.from(indexed.value.index, ([path, fileHandle]) => getEntry(path, fileHandle)).filter((e): e is HomeZipEntry => e !== null);
    return { root: indexed.value.root, entries };
  });
  const entries = computed(() => entryScan.value?.entries ?? []);
  const charaEntryMap = computed(() => getBestCharaEntryMap(entries.value));
  const charaHandleMap = computed(() => new Map(Array.from(charaEntryMap.value, ([charaId, entry]) => [charaId, entry.fileHandle])));
  const bestZipEntryMap = computed(() => getBestZipEntryMap(entries.value));
  const isIndexed = computed(() => indexed.value !== null);
  const isEmpty = computed(() => !!indexed.value && !entries.value.length);
  const failureMessage = computed(() => [handleFailure.value, indexFailure.value].filter((m) => m).join('\n'));

  const getEntry = (path: string, fileHandle: FileSystemFileHandle): HomeZipEntry | null => {
    if (!entryCache.has(fileHandle)) entryCache.set(fileHandle, toHomeZipEntry(path, fileHandle));
    return entryCache.get(fileHandle) ?? null;
  };

  const getSavedCompleteness = (kind: ContentKind, id: string): ZipCompleteness | null =>
    bestZipEntryMap.value.get(getRequestKey({ kind, id }))?.completeness ?? null;

  const readSavedAt = async (kind: ContentKind, id: string): Promise<number | null> => {
    const entry = bestZipEntryMap.value.get(getRequestKey({ kind, id }));
    if (!entry) return null;
    const lastModified = await readLastModified(entry);
    if (lastModified === 0) return null;
    return lastModified;
  };

  const enqueueIndexing = (step: () => Promise<void>): Promise<void> => (indexing = indexing.then(step));

  const reload = (): Promise<void> => {
    const generation = ++indexGeneration;
    return enqueueIndexing(async () => {
      if (generation !== indexGeneration) return;
      const root = usableRoot.value;
      indexFailure.value = '';
      if (!root) {
        indexed.value = null;
        return;
      }
      isScanning.value = true;
      try {
        const index = await indexHomeDirectory(root);
        if (generation === indexGeneration) indexed.value = { root, index };
      } catch (e: unknown) {
        if (generation !== indexGeneration) return;
        indexed.value = null;
        indexFailure.value = describeFailure('フォルダ読み込みに失敗しました', e);
      } finally {
        isScanning.value = false;
      }
    });
  };

  const applyChange = (change: HomeChange): Promise<void> =>
    enqueueIndexing(async () => {
      const current = indexed.value;
      if (!current || current.root !== usableRoot.value) return;
      try {
        const index = await applyHomeChange(current.root, current.index, change);
        if (indexed.value === current) indexed.value = { root: current.root, index };
      } catch (e: unknown) {
        console.warn('homeDirStore: フォルダの変化を反映できないため全体を読み直す', e);
        void reload();
      }
    });

  const loadAccess = async () => {
    try {
      access.value = await loadHomeRootAccess();
    } catch (e: unknown) {
      handleFailure.value = describeFailure('ホームディレクトリの読み込みに失敗しました', e);
    }
    void reload();
  };

  const pickDirectory = async (): Promise<FileSystemDirectoryHandle | null> => {
    if (!isDirectoryPickerSupported) return null;
    try {
      return await window.showDirectoryPicker({ mode: 'readwrite' });
    } catch (e: unknown) {
      if (isAbortError(e)) return null;
      throw e;
    }
  };

  const select = async (): Promise<boolean> => {
    const picked = await pickDirectory();
    if (!picked) return false;
    access.value = await queryHomeRootAccess(picked);
    await homeDirHandle.save(picked);
    handleFailure.value = '';
    void reload();
    return true;
  };

  const requestAccess = async (): Promise<boolean> => {
    const current = access.value;
    if (current.status === 'unset') return false;
    const requested = await requestHomeRootAccess(current.root);
    if (access.value !== current) return false;
    access.value = requested;
    const isNowGranted = requested.status === 'granted';
    if (current.status !== 'granted' && isNowGranted) void reload();
    return isNowGranted;
  };

  const requestPermission = async (): Promise<OkOrFailure> => {
    try {
      await requestAccess();
      return { ok: true };
    } catch (e: unknown) {
      return { ok: false, message: describeFailure('許可を得られませんでした', e) };
    }
  };

  const ensureWritable = async (): Promise<boolean> => {
    await accessReady;
    await requestPermission();
    if (isGranted.value) return true;
    isAccessPromptOpen.value = true;
    return new Promise((resolve) => accessPromptWaiters.push(resolve));
  };

  const closeAccessPrompt = (): void => {
    isAccessPromptOpen.value = false;
    const waiters = accessPromptWaiters;
    accessPromptWaiters = [];
    for (const resolve of waiters) resolve(isGranted.value);
  };

  const ensureIndexed = async (): Promise<boolean> => {
    if (!(await ensureWritable())) return false;
    await indexing;
    return isIndexed.value;
  };

  const acquireSaver = async (): Promise<DirectorySaver | null> => {
    if (!(await ensureWritable()) || !usableRoot.value) return null;
    return new DirectorySaver(usableRoot.value);
  };

  const clear = async () => {
    await homeDirHandle.clear();
    access.value = { status: 'unset' };
    indexGeneration++;
    indexed.value = null;
    isScanning.value = false;
    handleFailure.value = '';
    indexFailure.value = '';
  };

  const waitUntilIndexed = async (): Promise<void> => {
    await accessReady;
    await indexing;
  };

  const accessReady = loadAccess();
  listenHomeChanges((change) => void applyChange(change));

  return {
    dirName,
    isGranted,
    usableRoot,
    charaEntryMap,
    entryScan,
    entries,
    sharedSource,
    charaHandleMap,
    isIndexed,
    getSavedCompleteness,
    readSavedAt,
    isScanning,
    failureMessage,
    indexFailure,
    isEmpty,
    isAccessPromptOpen,
    select,
    requestPermission,
    ensureWritable,
    ensureIndexed,
    closeAccessPrompt,
    acquireSaver,
    clear,
    waitUntilIndexed,
    reload,
  };
});
