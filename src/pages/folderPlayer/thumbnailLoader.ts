import { onScopeDispose } from 'vue';
import { Unzipper } from '@/utils/zipReader';
import { pickZipThumbnailFile } from '@/repository/home/zipLayout';
import {
  getThumbnailCacheName,
  openThumbnailCache,
  readThumbnailCache,
  removeThumbnailCache,
  removeThumbnailCacheEntry,
  writeThumbnailCache,
  type HomeEntryScan,
  type HomeZipEntry,
} from '@/repository/home/homeDirectory';
import { createConcurrencyLimit } from '@/utils/asyncControl';
import { toWebpThumbnail, type WebpThumbnailOptions } from '@/utils/imageCanvas';
import { BlobUrlRegistry } from '@/utils/blobUrlRegistry';

const EXTRACT_CONCURRENCY = 6;
export const THUMB_SIZE = 64;

// NOTE: キャッシュの名前は大きさと画質を含まないため、変えても保存済みのキャッシュはそのまま使われる。
const CACHED_THUMBNAIL: WebpThumbnailOptions = { maxSide: THUMB_SIZE * 2, quality: 0.7 };

const extractEntryThumbnail = async (entry: HomeZipEntry): Promise<{ blob: Blob; isCacheable: boolean } | null> => {
  const u = await Unzipper.open(await entry.fileHandle.getFile());
  const name = pickZipThumbnailFile(u.fileNames);
  if (!name) return null;
  const raw = await u.readFileAsBlobAsync(name);
  try {
    return { blob: await toWebpThumbnail(raw, CACHED_THUMBNAIL), isCacheable: true };
  } catch {
    // NOTE: 縮小できない画像は、元の画像をそのまま表示に使い、キャッシュには書かない。
    return { blob: raw, isCacheable: false };
  }
};

export const createThumbnailLoader = (isCacheEnabled: () => boolean) => {
  const blobUrls = new BlobUrlRegistry();
  const urls = new Map<string, string>();
  const loads = new Map<string, Promise<string | undefined>>();

  let lastRoot: FileSystemDirectoryHandle | null = null;
  let cacheDir: FileSystemDirectoryHandle | null = null;
  let cachedNames = new Set<string>();
  let ready: Promise<void> = Promise.resolve();
  let prepareSeq = 0;
  let refreshSeq = 0;

  const extractLimit = createConcurrencyLimit(EXTRACT_CONCURRENCY);

  const createUrl = (key: string, blob: Blob): string => {
    const url = blobUrls.create(blob);
    urls.set(key, url);
    return url;
  };

  const reset = () => {
    blobUrls.revokeAll();
    urls.clear();
    loads.clear();
  };

  const refreshCacheDir = (): Promise<void> => {
    const seq = ++refreshSeq;
    ready = (async () => {
      let nextDir: FileSystemDirectoryHandle | null = null;
      let nextNames = new Set<string>();
      if (isCacheEnabled() && lastRoot) {
        const opened = await openThumbnailCache(lastRoot);
        nextDir = opened?.dir ?? null;
        if (opened) nextNames = opened.names;
      }
      if (seq !== refreshSeq) return ready;
      cacheDir = nextDir;
      cachedNames = nextNames;
    })();
    return ready;
  };

  const prepare = async (scan: HomeEntryScan | null): Promise<void> => {
    const seq = ++prepareSeq;
    lastRoot = scan?.root ?? null;
    if (!scan) {
      reset();
      await refreshCacheDir();
      return;
    }
    const expected = new Set(await Promise.all(scan.entries.map(getThumbnailCacheName)));
    if (seq !== prepareSeq) return;
    for (const [key, url] of urls) {
      if (expected.has(key)) continue;
      blobUrls.revoke(url);
      urls.delete(key);
    }
    for (const key of loads.keys()) if (!expected.has(key)) loads.delete(key);
    await refreshCacheDir();
    const dir = cacheDir;
    if (!dir || seq !== prepareSeq) return;
    const stale = [...cachedNames].filter((n) => !expected.has(n));
    await Promise.all(stale.map((n) => removeThumbnailCacheEntry(dir, n)));
    for (const n of stale) cachedNames.delete(n);
  };

  const applyCacheSetting = async (): Promise<void> => {
    try {
      if (!isCacheEnabled() && lastRoot) await removeThumbnailCache(lastRoot);
    } finally {
      await refreshCacheDir();
    }
  };

  const loadThumbnailBlob = async (entry: HomeZipEntry, cacheName: string): Promise<Blob | null> => {
    try {
      await ready;
      if (cacheDir && cachedNames.has(cacheName)) {
        const blob = await readThumbnailCache(cacheDir, cacheName);
        if (blob) return blob;
      }
      return await extractLimit.run(async () => {
        const result = await extractEntryThumbnail(entry);
        if (!result) return null;
        if (result.isCacheable && cacheDir) await writeThumbnailCache(cacheDir, cacheName, result.blob);
        return result.blob;
      });
    } catch (e: unknown) {
      console.warn(`thumbnailLoader: サムネイル取得失敗 "${entry.path}"`, e);
      return null;
    }
  };

  const requestThumbnail = async (entry: HomeZipEntry): Promise<string | undefined> => {
    const cacheName = await getThumbnailCacheName(entry);
    const pending = loads.get(cacheName);
    if (pending) return pending;
    const load = loadThumbnailBlob(entry, cacheName).then((blob) => {
      if (!blob || loads.get(cacheName) !== load) return undefined;
      return createUrl(cacheName, blob);
    });
    loads.set(cacheName, load);
    return load;
  };

  const applyThumbnail = async (img: HTMLImageElement, entry: HomeZipEntry): Promise<void> => {
    const url = await requestThumbnail(entry);
    if (url && img.isConnected) img.src = url;
  };

  onScopeDispose(reset);

  return { prepare, applyThumbnail, applyCacheSetting };
};
