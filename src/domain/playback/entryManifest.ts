import type { Unzipper } from '@/utils/zipReader';
import {
  ALL_AGES,
  findZipRootDir,
  getEntryMetaPath,
  getStoryAssetPath,
  getStoryFolderName,
  getStoryListPath,
  parseAsmrChapterFolderName,
  parseStorySourcePath,
  parseZipImagePath,
  type CharaZipMeta,
  type StoryListMeta,
} from '@/repository/home/zipLayout';
import type { RawStoryElement } from '@/repository/gameData/gameTypes';
import { AUDIO_EXT } from '@/repository/gameServer/assetUrls';
import { assets, getStoryAssetCategory, type Asset, type StoryAsset } from '@/domain/playback/storyAsset';
import { buildFrameVoices, type FrameVoice } from '@/domain/playback/frameVoice';
import { normalizeElements, getTextSizeFactor, type NormalizedStoryElement } from '@/domain/playback/storyElement';

export type Episode = {
  folderName: string;
  sourcePath: string;
  /** NOTE: list.jsonのimg。eventではweb URLのeventId、charaでは連番コード。 */
  img: string;
  isLoveScene: boolean;
  isPlayable: boolean;
};

export type EntryManifest = {
  charaId: string | null;
  name: string;
  group: string;
  rootDir: string;
  episodes: ReadonlyArray<Episode>;
  byImg: ReadonlyMap<string, Episode>;
  images: ReadonlyArray<Asset>;
};

export type ZipAsmrChapter = {
  name: string;
  order: number;
  audioPath: string;
  imagePath: string | null;
};

export type LoadedStory = {
  readonly eventId: string;
  readonly elements: ReadonlyArray<NormalizedStoryElement>;
  readonly frameVoices: ReadonlyArray<FrameVoice>;
  readonly speakers: ReadonlyArray<string>;
  readonly reservedLines: number;
};

type EntryMetaJson = Partial<Pick<CharaZipMeta, 'id' | 'name'>> & { profile?: { group?: string } };

const MIN_RESERVED_LINES = 2;

export const EMPTY_STORY: LoadedStory = Object.freeze({
  eventId: '',
  elements: [],
  frameVoices: [],
  speakers: [],
  reservedLines: MIN_RESERVED_LINES,
});

const readJsonOrNull = async <T>(zip: Unzipper, path: string): Promise<T | null> => {
  if (!zip.has(path)) return null;
  return zip.readFileAsJsonAsync<T>(path);
};

const toImageAsset = (relative: string, charaId: string | null, episodes: ReadonlyArray<Episode>): Asset | null => {
  const location = parseZipImagePath(relative);
  if (!location) return null;
  if (charaId) {
    if (location.kind !== 'chara') return null;
    return assets.createCharaImage(charaId, location.file);
  }
  if (location.kind !== 'story') return null;
  const img = episodes.find((e) => e.folderName === location.folderName)?.img;
  if (!img) return null;
  return assets.createStoryImage(img, location.file);
};

export const buildEntryManifest = async (zip: Unzipper): Promise<EntryManifest> => {
  const fileList = zip.fileNames;
  const rootDir = findZipRootDir(fileList);

  const meta = await readJsonOrNull<EntryMetaJson>(zip, getEntryMetaPath(rootDir));
  const list = (await readJsonOrNull<Array<StoryListMeta>>(zip, getStoryListPath(rootDir))) ?? [];

  const sources = fileList.flatMap((path) => {
    const location = parseStorySourcePath(path);
    return location?.rootDir === rootDir ? [{ path, folderName: location.folderName }] : [];
  });

  const fromList = list
    .toSorted((a, b) => a.order - b.order)
    .map((s): Episode => {
      const folderName = getStoryFolderName(s);
      const sourcePath = sources.find((src) => src.folderName === folderName)?.path ?? '';
      return { folderName, sourcePath, img: s.img, isLoveScene: s.adult_type !== ALL_AGES, isPlayable: !!sourcePath };
    });
  const fromSources = sources.map(({ path, folderName }): Episode => ({
    folderName,
    sourcePath: path,
    img: '',
    isLoveScene: false,
    isPlayable: false,
  }));
  const episodes = fromList.length ? fromList : fromSources;
  const charaId = meta?.id ?? null;

  const images = fileList.toSorted().flatMap((path): Array<Asset> => {
    if (!path.startsWith(rootDir)) return [];
    const asset = toImageAsset(path.slice(rootDir.length), charaId, episodes);
    return asset ? [asset] : [];
  });

  return {
    charaId,
    name: meta?.name ?? '',
    group: meta?.profile?.group ?? '',
    rootDir,
    episodes,
    byImg: new Map(episodes.filter((e) => e.img).map((e) => [e.img, e])),
    images,
  };
};

export const buildAsmrManifest = (zip: Unzipper): Array<ZipAsmrChapter> => {
  const fileNames = zip.fileNames;
  const chapters = new Array<ZipAsmrChapter>();
  for (const audioPath of fileNames.filter((f) => f.endsWith(AUDIO_EXT))) {
    const pathParts = audioPath.split('/');
    if (pathParts.length < 2) continue;
    const folderPath = pathParts.slice(0, -1).join('/');
    const { order, name } = parseAsmrChapterFolderName(pathParts.at(-2)!);
    const imagePath = fileNames.find((f) => f.startsWith(`${folderPath}/`) && /\.jpe?g$/i.test(f)) ?? null;
    chapters.push({ name, order, audioPath, imagePath });
  }
  return chapters.toSorted((a, b) => a.order - b.order);
};

export const resolveStoryAssetPath = (manifest: EntryManifest, asset: StoryAsset): string | null => {
  const folderName = manifest.byImg.get(asset.eventId)?.folderName;
  if (!folderName) return null;
  return getStoryAssetPath({ rootDir: manifest.rootDir, folderName }, getStoryAssetCategory(asset), asset.file);
};

const computeReservedLines = (elements: ReadonlyArray<NormalizedStoryElement>): number =>
  Math.max(MIN_RESERVED_LINES, ...elements.map((el) => (el.text ? el.text.split('\n').length : 1) * getTextSizeFactor(el.text_size)));

export const loadStory = async (zip: Unzipper, episode: Episode): Promise<LoadedStory | null> => {
  const eventId = episode.img;
  if (!eventId) return null;
  const raw = await readJsonOrNull<Array<RawStoryElement>>(zip, episode.sourcePath);
  if (!raw?.length) return null;
  const elements = normalizeElements(raw);
  const { voices: frameVoices, speakers } = buildFrameVoices(elements, eventId);
  return { eventId, elements, frameVoices, speakers, reservedLines: computeReservedLines(elements) };
};
