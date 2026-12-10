import { computed, onScopeDispose, ref, shallowRef } from 'vue';
import { Unzipper } from '@/utils/zipReader';
import { BlobUrlRegistry } from '@/utils/blobUrlRegistry';
import { toErrorMessage } from '@/utils/errorUtils';
import { buildAsmrManifest, buildEntryManifest, type ZipAsmrChapter, type EntryManifest } from '@/domain/playback/entryManifest';
import type { HomeZipEntry } from '@/repository/home/homeDirectory';
import { EPISODE_LIST_THUMBNAIL_KINDS, getEpisodeDir, getEpisodeThumbnailFile } from '@/repository/home/zipLayout';

type EntryContent = { kind: 'story'; manifest: EntryManifest } | { kind: 'asmr'; chapters: ReadonlyArray<ZipAsmrChapter> };

export type EntryListItem = { key: string; title: string; isPlayable: boolean; isLoveScene: boolean };

type ThumbnailSource = { key: string; path: string };

const readEntryContent = async (zip: Unzipper, entry: HomeZipEntry): Promise<EntryContent> => {
  if (entry.identity.kind === 'asmr') return { kind: 'asmr', chapters: buildAsmrManifest(zip) };
  return { kind: 'story', manifest: await buildEntryManifest(zip) };
};

const buildListItems = (content: EntryContent): Array<EntryListItem> => {
  if (content.kind === 'asmr') return content.chapters.map((c) => ({ key: c.audioPath, title: c.name, isPlayable: true, isLoveScene: false }));
  return content.manifest.episodes.map((e) => ({ key: e.folderName, title: e.folderName, isPlayable: e.isPlayable, isLoveScene: e.isLoveScene }));
};

const getThumbnailSources = (zip: Unzipper, content: EntryContent): Array<ThumbnailSource> => {
  if (content.kind === 'asmr') return content.chapters.flatMap((c) => (c.imagePath ? [{ key: c.audioPath, path: c.imagePath }] : []));
  const { rootDir, episodes } = content.manifest;
  return episodes.flatMap((e) => {
    if (!e.img) return [];
    const episodeDir = getEpisodeDir(rootDir, e.folderName);
    const path = EPISODE_LIST_THUMBNAIL_KINDS.map((kind) => `${episodeDir}${getEpisodeThumbnailFile(e.img, kind)}`).find((p) => zip.has(p));
    return path ? [{ key: e.folderName, path }] : [];
  });
};

const readThumbnailBlobs = async (zip: Unzipper, sources: ReadonlyArray<ThumbnailSource>): Promise<Array<[string, Blob]>> => {
  const blobs = await Promise.all(
    sources.map(async ({ key, path }): Promise<Array<[string, Blob]>> => {
      try {
        const blob = await zip.readFileAsBlobAsync(path);
        return [[key, blob]];
      } catch (e: unknown) {
        // NOTE: サムネイルが無くても再生できるため、読めないものはアイコンの表示に任せる。
        console.warn(`EntryPlayer: サムネイルの読み込み失敗 "${path}"`, e);
        return [];
      }
    }),
  );
  return blobs.flat();
};

export const useEntrySession = () => {
  const zip = shallowRef<Unzipper | null>(null);
  const content = shallowRef<EntryContent | null>(null);
  const isLoading = ref(false);
  const error = ref('');
  const thumbnails = shallowRef<ReadonlyMap<string, string>>(new Map());

  let openedEntryPath = '';
  let activeLoad: symbol | null = null;
  const thumbnailUrls = new BlobUrlRegistry();

  const items = computed(() => (content.value ? buildListItems(content.value) : []));

  const clear = () => {
    openedEntryPath = '';
    activeLoad = null;
    zip.value = null;
    content.value = null;
    isLoading.value = false;
    error.value = '';
    thumbnails.value = new Map();
    thumbnailUrls.revokeAll();
  };

  const fillThumbnails = async (opened: Unzipper, loaded: EntryContent, isCurrent: () => boolean) => {
    const blobs = await readThumbnailBlobs(opened, getThumbnailSources(opened, loaded));
    if (!isCurrent()) return;
    thumbnails.value = new Map(blobs.map(([key, blob]) => [key, thumbnailUrls.create(blob)]));
  };

  const open = async (entry: HomeZipEntry) => {
    if (openedEntryPath === entry.path) return;
    clear();
    openedEntryPath = entry.path;
    const load = Symbol(entry.path);
    activeLoad = load;
    const isCurrent = () => activeLoad === load;
    isLoading.value = true;
    try {
      const opened = await Unzipper.open(await entry.fileHandle.getFile());
      const loaded = await readEntryContent(opened, entry);
      if (!isCurrent()) return;
      zip.value = opened;
      content.value = loaded;
      void fillThumbnails(opened, loaded, isCurrent);
    } catch (e: unknown) {
      if (isCurrent()) error.value = `ZIP読み込みエラー: ${toErrorMessage(e)}`;
    } finally {
      if (isCurrent()) isLoading.value = false;
    }
  };

  onScopeDispose(clear);
  return { zip, content, items, isLoading, error, thumbnails, open, clear };
};
