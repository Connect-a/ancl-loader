import { storage } from '@wxt-dev/storage';
import { browser } from 'wxt/browser';
import { getNowMs } from '@/utils/clock';
import releaseNotes from '@/repository/data/releaseNotes.json';

export type UpdateInfo = { latestVersion: string; releaseUrl: string };

export type ReleaseNote = {
  version: string;
  date: string;
  added: ReadonlyArray<string>;
  changed: ReadonlyArray<string>;
  requests: ReadonlyArray<string>;
};

/** NOTE: 新しい版が先頭。リリースのたびに先頭へ足す。 */
export const RELEASE_NOTES: ReadonlyArray<ReleaseNote> = releaseNotes;

export const hasReleaseNote = (version: string): boolean => RELEASE_NOTES.some((n) => n.version === version);

type LatestReleaseCache = { latestVersion: string | null; fetchedAt: number };

const LATEST_RELEASE_API_URL = 'https://api.github.com/repos/Connect-a/ancl-loader/releases/latest';
const RELEASE_URL = 'https://github.com/Connect-a/ancl-loader/releases/latest';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const FAILURE_CACHE_TTL_MS = 30 * 60 * 1000;

const latestReleaseCacheItem = storage.defineItem<LatestReleaseCache>('local:latestReleaseCache');

const parseVersionParts = (version: string): number[] => {
  const core = version.replace(/^v/i, '').split(/[-+]/)[0] ?? '';
  return core.split('.').map((x) => Number.parseInt(x, 10) || 0);
};

const compareSemver = (a: string, b: string): number => {
  const pa = parseVersionParts(a);
  const pb = parseVersionParts(b);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
};

const getCacheTtlMs = (cache: LatestReleaseCache): number => {
  if (cache.latestVersion === null) return FAILURE_CACHE_TTL_MS;
  return CACHE_TTL_MS;
};

const requestLatestVersion = async (): Promise<string> => {
  const res = await fetch(LATEST_RELEASE_API_URL, { headers: { Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as { tag_name?: string };
  if (!json.tag_name) throw new Error('tag_nameが無い');
  return json.tag_name.replace(/^v/i, '');
};

const requestLatestVersionOrNull = async (): Promise<string | null> => {
  try {
    return await requestLatestVersion();
  } catch (e: unknown) {
    console.warn('updateCheck: 最新版を確かめられない', e);
    return null;
  }
};

const resolveLatestVersion = async (): Promise<string | null> => {
  const cache = await latestReleaseCacheItem.getValue();
  if (cache && getNowMs() - cache.fetchedAt < getCacheTtlMs(cache)) return cache.latestVersion;

  const latestVersion = await requestLatestVersionOrNull();
  await latestReleaseCacheItem.setValue({ latestVersion, fetchedAt: getNowMs() });
  return latestVersion;
};

export const checkForUpdate = async (): Promise<UpdateInfo | null> => {
  try {
    const latestVersion = await resolveLatestVersion();
    if (!latestVersion) return null;

    const current = browser.runtime.getManifest().version;
    if (compareSemver(latestVersion, current) <= 0) return null;
    return { latestVersion, releaseUrl: RELEASE_URL };
  } catch (e: unknown) {
    console.error('updateCheck: 更新の確認に失敗', e);
    return null;
  }
};
