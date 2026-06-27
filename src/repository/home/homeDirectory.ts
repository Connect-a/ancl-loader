import { get, set, del, createStore } from 'idb-keyval';
import {
  getHomePath,
  HOME_DIR,
  INDEXED_DIRS,
  isHomeZipIdentity,
  parseZipName,
  type HomeZipIdentity,
  type ZipCompleteness,
  type ZipLocation,
} from '@/repository/home/homeLayout';
import { isNotFoundError } from '@/utils/errorUtils';
import { createConcurrencyLimit } from '@/utils/asyncControl';

export type HomeZipEntry = {
  path: string;
  displayName: string;
  completeness: ZipCompleteness;
  identity: HomeZipIdentity;
  fileHandle: FileSystemFileHandle;
};

export type HomeEntryScan = { root: FileSystemDirectoryHandle; entries: Array<HomeZipEntry> };

export type HomeIndex = ReadonlyMap<string, FileSystemFileHandle>;

export type HomeChange = { saved: ZipLocation; removed: Array<ZipLocation> };

export type HomeRootAccess = { status: 'unset' } | { status: 'granted' | 'ungranted'; root: FileSystemDirectoryHandle };

type ThumbnailCache = { dir: FileSystemDirectoryHandle; names: Set<string> };

const FILE_CHECK_CONCURRENCY = 16;

// NOTE: 書き込みの途中で止まったサムネイルは、この大きさに届かない。
const MIN_THUMBNAIL_CACHE_BYTES = 100;

const HOME_DIR_HANDLE_KEY = 'homeDir';

const HOME_CHANNEL = 'homeDirectory';

const handleStore = createStore('ancl-dir-handles', 'handles');

let announcer: BroadcastChannel | null = null;

export const homeDirHandle = {
  get: async (): Promise<FileSystemDirectoryHandle | null> => (await get<FileSystemDirectoryHandle>(HOME_DIR_HANDLE_KEY, handleStore)) ?? null,
  save: (handle: FileSystemDirectoryHandle): Promise<void> => set(HOME_DIR_HANDLE_KEY, handle, handleStore),
  clear: (): Promise<void> => del(HOME_DIR_HANDLE_KEY, handleStore),
};

export const toHomeZipEntry = (path: string, fileHandle: FileSystemFileHandle): HomeZipEntry | null => {
  const parsed = parseZipName(path);
  if (!parsed) return null;
  const { identity, completeness, displayName } = parsed;
  if (!isHomeZipIdentity(identity)) return null;
  return { path, displayName, completeness, identity, fileHandle };
};

export const readLastModified = async (entry: HomeZipEntry): Promise<number> => {
  try {
    return (await entry.fileHandle.getFile()).lastModified;
  } catch (e: unknown) {
    if (!isNotFoundError(e)) console.warn(`homeDirectory: 更新日時を読めない "${entry.path}"`, e);
    return 0;
  }
};

export const openExistingDirectory = async (parent: FileSystemDirectoryHandle, name: string): Promise<FileSystemDirectoryHandle | null> => {
  try {
    return await parent.getDirectoryHandle(name);
  } catch (e: unknown) {
    if (isNotFoundError(e)) return null;
    throw e;
  }
};

export const hasContent = async (handle: FileSystemFileHandle): Promise<boolean> => (await handle.getFile()).size > 0;

const isZipName = (filename: string): boolean => filename.endsWith('.zip');

export const listNonEmptyFiles = async (
  dir: FileSystemDirectoryHandle,
  isTargetName: (filename: string) => boolean,
  signal?: AbortSignal,
): Promise<Array<FileSystemFileHandle>> => {
  const candidates: Array<FileSystemFileHandle> = [];
  for await (const entry of dir.values()) {
    signal?.throwIfAborted();
    if (entry.kind === 'file' && isTargetName(entry.name)) candidates.push(entry as FileSystemFileHandle);
  }
  const limit = createConcurrencyLimit(FILE_CHECK_CONCURRENCY);
  const results = await Promise.all(candidates.map((handle) => limit.run(async () => ((await hasContent(handle)) ? handle : null), signal)));
  return results.filter((handle) => handle !== null);
};

export const indexHomeDirectory = async (root: FileSystemDirectoryHandle, signal?: AbortSignal): Promise<HomeIndex> => {
  const index = new Map<string, FileSystemFileHandle>();
  for (const subDir of INDEXED_DIRS) {
    const dir = await openExistingDirectory(root, subDir);
    if (!dir) continue;
    for (const handle of await listNonEmptyFiles(dir, isZipName, signal)) index.set(getHomePath({ subDir, filename: handle.name }), handle);
  }
  return index;
};

export const applyHomeChange = async (root: FileSystemDirectoryHandle, index: HomeIndex, { saved, removed }: HomeChange): Promise<HomeIndex> => {
  const next = new Map(index);
  for (const location of removed) next.delete(getHomePath(location));
  if (!INDEXED_DIRS.includes(saved.subDir)) return next;
  const savedPath = getHomePath(saved);
  try {
    const handle = await (await root.getDirectoryHandle(saved.subDir)).getFileHandle(saved.filename);
    if (await hasContent(handle)) next.set(savedPath, handle);
    else next.delete(savedPath);
  } catch (e: unknown) {
    if (!isNotFoundError(e)) throw e;
    next.delete(savedPath);
  }
  return next;
};

export const announceHomeChange = (change: HomeChange): void => (announcer ??= new BroadcastChannel(HOME_CHANNEL)).postMessage(change);

// NOTE: BroadcastChannelは送信元に届かないため、受信用に別のチャンネルを作る。
export const listenHomeChanges = (listener: (change: HomeChange) => void): void => {
  const channel = new BroadcastChannel(HOME_CHANNEL);
  channel.onmessage = (e: MessageEvent<HomeChange>) => listener(e.data);
};

export const getThumbnailCacheName = async (entry: HomeZipEntry): Promise<string> => {
  const base = entry.path.replace(/\.zip$/i, '').replaceAll('/', '_');
  try {
    const { lastModified, size } = await entry.fileHandle.getFile();
    return `${base}.${lastModified}-${size}.webp`;
  } catch {
    // NOTE: 読めないZIPは版の無い名前にする。読めないことは、サムネイルの取得で知らせる。
    return `${base}.webp`;
  }
};

export const openThumbnailCache = async (root: FileSystemDirectoryHandle): Promise<ThumbnailCache | null> => {
  try {
    const dir = await root.getDirectoryHandle(HOME_DIR.thumbnail, { create: true });
    const names = new Set<string>();
    for await (const name of dir.keys()) names.add(name);
    return { dir, names };
  } catch (e: unknown) {
    if (!isNotFoundError(e)) console.warn('homeDirectory: サムネイルのキャッシュを開けない', e);
    return null;
  }
};

export const writeThumbnailCache = async (cacheDir: FileSystemDirectoryHandle, name: string, blob: Blob): Promise<void> => {
  let writable: FileSystemWritableFileStream | undefined;
  try {
    writable = await (await cacheDir.getFileHandle(name, { create: true })).createWritable();
    await writable.write(blob);
    await writable.close();
  } catch (e: unknown) {
    // NOTE: 書き込みの失敗をすぐ下で警告するため、後始末の失敗は捨てる。
    await writable?.abort().catch(() => {});
    console.warn(`homeDirectory: サムネイルのキャッシュの書き込みに失敗 "${name}"`, e);
  }
};

// NOTE: キャッシュは作り直せるため、消せなかった項目は捨てて、次の読み込みでまた消す。
export const removeThumbnailCacheEntry = (cacheDir: FileSystemDirectoryHandle, name: string): Promise<void> =>
  cacheDir.removeEntry(name).catch(() => {});

export const readThumbnailCache = async (cacheDir: FileSystemDirectoryHandle, name: string): Promise<Blob | null> => {
  let blob: File;
  try {
    blob = await (await cacheDir.getFileHandle(name)).getFile();
  } catch (e: unknown) {
    if (!isNotFoundError(e)) console.warn(`homeDirectory: サムネイルのキャッシュを読めない "${name}"`, e);
    return null;
  }
  if (blob.size >= MIN_THUMBNAIL_CACHE_BYTES) return blob;
  await removeThumbnailCacheEntry(cacheDir, name);
  return null;
};

export const removeThumbnailCache = async (root: FileSystemDirectoryHandle): Promise<void> => {
  await root.removeEntry(HOME_DIR.thumbnail, { recursive: true }).catch((e: unknown) => {
    if (!isNotFoundError(e)) throw e;
  });
};

const toHomeRootAccess = (root: FileSystemDirectoryHandle, permission: PermissionState): HomeRootAccess => ({
  status: permission === 'granted' ? 'granted' : 'ungranted',
  root,
});

export const queryHomeRootAccess = async (root: FileSystemDirectoryHandle): Promise<HomeRootAccess> =>
  toHomeRootAccess(root, await root.queryPermission({ mode: 'readwrite' }));

export const requestHomeRootAccess = async (root: FileSystemDirectoryHandle): Promise<HomeRootAccess> =>
  toHomeRootAccess(root, await root.requestPermission({ mode: 'readwrite' }));

export const loadHomeRootAccess = async (): Promise<HomeRootAccess> => {
  const root = await homeDirHandle.get();
  if (!root) return { status: 'unset' };
  return queryHomeRootAccess(root);
};
