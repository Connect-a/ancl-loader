import type { AsmrSection, Character, Section, SpecificVoice, StuffPanel } from '@/repository/gameData/gameTypes';
import type { ZipCompleteness } from '@/repository/home/homeLayout';
import { AUDIO_EXT, CHARA_ICON_IMAGE } from '@/repository/gameServer/assetUrls';
import { toSafeFileName } from '@/utils/textFormat';

export type SharedResourceDir = (typeof SHARED_RESOURCE_DIR)[keyof typeof SHARED_RESOURCE_DIR];

export type StoryAssetCategory =
  typeof ZIP_DIR.voice | typeof ZIP_DIR.image | typeof ZIP_DIR.movie | typeof SHARED_RESOURCE_DIR.bg | typeof SHARED_RESOURCE_DIR.bgm;

type EpisodeThumbnailKind = (typeof EPISODE_THUMBNAIL_KINDS)[number];

export type StoryListMeta = {
  order: number;
  chapter: string;
  name: string;
  img: string;
  adult_type: number;
};

type ZipStamp = { downloadedAt: string; downloaderVersion: string };

type ZipCompletenessFlags = { isIncomplete: boolean; isBroken?: true };

export type CharaZipMeta = ZipStamp &
  ZipCompletenessFlags &
  Pick<Character, 'name' | 'msg' | 'profile'> & { id: string; voiceTextMap?: Record<string, string> };

export type CharaStaticJson = {
  capturedAt: string;
  chara: Character & { stuff_panel: StuffPanel };
  specificVoices: Array<Pick<SpecificVoice, 'voice_id' | 'text'>>;
};

export type SectionZipMeta = ZipStamp & ZipCompletenessFlags & Section;

export type AsmrSectionZipMeta = ZipStamp & AsmrSection;

export type GuestZipMeta = ZipStamp & {
  id: string;
  name: string;
  isFulten: boolean;
  imageFiles: Array<string>;
  voiceIds: Array<string>;
  hasFullSet: boolean;
};

type EpisodeLocation = { rootDir: string; folderName: string };

type StorySourceLocation = EpisodeLocation & { episodeDir: string };

type ZipImageLocation = { kind: 'chara'; file: string } | { kind: 'story'; folderName: string; file: string };

export const ZIP_FILE = {
  entryMeta: 'meta.json',
  charaStatic: 'character.json',
  sectionMeta: 'section.json',
  storyList: 'list.json',
  storySource: 'source.json',
  storyText: 'text.txt',
  asmrSource: 'source.html',
  eventLogo: 'logo.png',
} as const;

export const ZIP_DIR = { story: 'story', voice: 'voice', image: 'image', movie: 'movie', skeleton: 'skeleton' } as const;

export const SHARED_RESOURCE_DIR = { bg: 'bg', bgm: 'bgm', se: 'se', emo: 'emo', sceneImg: 'scene_img' } as const;
const EPISODE_THUMBNAIL_KINDS = ['s', 'n', 'r'] as const;

const ADULT_EPISODE_THUMBNAIL_KIND: EpisodeThumbnailKind = 'r';

export const EPISODE_LIST_THUMBNAIL_KINDS: ReadonlyArray<EpisodeThumbnailKind> = ['r', 's'];

const ZIP_THUMBNAIL_EPISODE_KINDS: ReadonlyArray<EpisodeThumbnailKind> = ['r', 'n', 's'];

export const ALL_AGES = 1;

const IMAGE_FILE_PATTERN = /\.(png|jpg)$/i;

const SKELETON_FILE_STEM = 'skeleton';

const MERGED_CHARA_IMAGE_PREFIX = '_merged_';

const MERGED_CHARA_IMAGE_PATTERN = new RegExp(`^${MERGED_CHARA_IMAGE_PREFIX}([^_]+)_(\\d+)\\.png$`);

const isRootJpg = (path: string): boolean => /^[^/]+\/[^/]+\.jpg$/i.test(path);

const buildEpisodeThumbnailMatcher = (kind: EpisodeThumbnailKind) => (path: string) => path.toLowerCase().endsWith(getEpisodeThumbnailSuffix(kind));

const THUMBNAIL_PICKERS: ReadonlyArray<(path: string) => boolean> = [
  (f) => isFileNamed(f, CHARA_ICON_IMAGE),
  (f) => isRootJpg(f) && f.split('/')[1]!.toUpperCase().startsWith('ES'),
  (f) => isFileNamed(f, ZIP_FILE.eventLogo),
  isRootJpg,
  ...ZIP_THUMBNAIL_EPISODE_KINDS.map(buildEpisodeThumbnailMatcher),
];

export const createZipStamp = (): ZipStamp => ({
  downloadedAt: Temporal.Now.instant().toString(),
  downloaderVersion: __APP_VERSION__,
});

export const toCompletenessFlags = (completeness: ZipCompleteness): ZipCompletenessFlags => {
  if (completeness === 'broken') return { isIncomplete: true, isBroken: true };
  return { isIncomplete: completeness !== 'complete' };
};

/** NOTE: source.jsonにメタが無いため、このフォルダ名がlist.jsonのentryとの照合キーになる。 */
const formatOrderedFolderName = (order: number, ...names: ReadonlyArray<string>): string =>
  toSafeFileName([String(order).padStart(2, '0'), ...names].join('_'));

export const getStoryFolderName = (s: Pick<StoryListMeta, 'order' | 'chapter' | 'name'>): string =>
  formatOrderedFolderName(s.order, s.chapter, s.name);

export const getAsmrChapterFolderName = (order: number, name: string): string => formatOrderedFolderName(order, name);

export const parseAsmrChapterFolderName = (folderName: string): { order: number; name: string } => {
  const [orderStr, ...nameParts] = folderName.split('_');
  return { order: Number(orderStr) || 0, name: nameParts.join('_') || folderName };
};

export const getEpisodeDir = (rootDir: string, folderName: string): string => `${rootDir}${ZIP_DIR.story}/${folderName}/`;

export const getStoryListPath = (rootDir: string): string => `${rootDir}${ZIP_DIR.story}/${ZIP_FILE.storyList}`;

export const getStoryAssetPath = (episode: EpisodeLocation, category: StoryAssetCategory, file: string): string =>
  `${getEpisodeDir(episode.rootDir, episode.folderName)}${category}/${file}`;

export const getEntryMetaPath = (rootDir: string): string => `${rootDir}${ZIP_FILE.entryMeta}`;

export const listSavedEpisodeThumbnailKinds = (adultType: number): ReadonlyArray<EpisodeThumbnailKind> => {
  if (adultType !== ALL_AGES) return EPISODE_THUMBNAIL_KINDS;
  return EPISODE_THUMBNAIL_KINDS.filter((kind) => kind !== ADULT_EPISODE_THUMBNAIL_KIND);
};

const getEpisodeThumbnailSuffix = (kind: EpisodeThumbnailKind): string => `_${kind}thumb.jpg`;

export const getEpisodeThumbnailFile = (img: string, kind: EpisodeThumbnailKind): string => `${img}${getEpisodeThumbnailSuffix(kind)}`;

export const getMergedCharaImageFile = (prefix: string, index: number): string =>
  `${MERGED_CHARA_IMAGE_PREFIX}${prefix}_${String(index).padStart(2, '0')}.png`;

export const parseMergedCharaImageFile = (file: string): { prefix: string; index: number } | null => {
  const matched = MERGED_CHARA_IMAGE_PATTERN.exec(file);
  if (!matched) return null;
  return { prefix: matched[1]!, index: Number(matched[2]) };
};

export const isMergedCharaImageFile = (file: string): boolean => file.startsWith(MERGED_CHARA_IMAGE_PREFIX);

export const getCharaVoiceFile = (voiceId: string): string => `${voiceId}${AUDIO_EXT}`;

export const getCharaImagePath = (file: string): string => `${ZIP_DIR.image}/${file}`;

export const parseZipImagePath = (relative: string): ZipImageLocation | null => {
  const segments = relative.split('/');
  const file = segments.at(-1) ?? '';
  if (!IMAGE_FILE_PATTERN.test(file)) return null;
  if (segments.length === 2 && segments[0] === ZIP_DIR.image) return { kind: 'chara', file };
  if (segments.length === 4 && segments[0] === ZIP_DIR.story && segments[2] === ZIP_DIR.image)
    return { kind: 'story', folderName: segments[1]!, file };
  return null;
};

export const getCharaVoicePath = (voiceId: string): string => `${ZIP_DIR.voice}/${getCharaVoiceFile(voiceId)}`;

export const getSkeletonFile = (ext: string): string => `${SKELETON_FILE_STEM}${ext}`;

export const getSharedResourcePath = (dir: SharedResourceDir, file: string): string => `${dir}/${file}`;

export const getStoryVoicePath = (location: StorySourceLocation, voiceFile: string): string => `${location.episodeDir}${ZIP_DIR.voice}/${voiceFile}`;

const toRootDir = (rootSegments: ReadonlyArray<string>): string | null => {
  if (rootSegments.length > 1 || rootSegments.some((s) => !s)) return null;
  return rootSegments.length ? `${rootSegments[0]}/` : '';
};

const resolveStoryRootSegments = (dirSegments: ReadonlyArray<string>): ReadonlyArray<string> | null => {
  if (dirSegments.at(-1) === ZIP_DIR.story) return dirSegments.slice(0, -1);
  if (dirSegments.length === 1) return dirSegments;
  return null;
};

export const parseStorySourcePath = (path: string): StorySourceLocation | null => {
  const segments = path.split('/');
  if (segments.pop() !== ZIP_FILE.storySource) return null;
  const folderName = segments.pop();
  if (!folderName) return null;
  const rootSegments = resolveStoryRootSegments(segments);
  if (!rootSegments) return null;
  const rootDir = toRootDir(rootSegments);
  if (rootDir === null) return null;
  return { rootDir, episodeDir: path.slice(0, -ZIP_FILE.storySource.length), folderName };
};

export const isStorySourcePath = (path: string): boolean => parseStorySourcePath(path) !== null;

const parseEntryFilePath = (path: string, file: string): string | null => {
  const segments = path.split('/');
  if (segments.pop() !== file) return null;
  return toRootDir(segments);
};

export const findEntryMetaPath = (files: ReadonlyArray<string>): string | undefined =>
  files.find((f) => parseEntryFilePath(f, ZIP_FILE.entryMeta) !== null);

export const findZipRootDir = (files: ReadonlyArray<string>): string => {
  for (const file of [ZIP_FILE.entryMeta, ZIP_FILE.sectionMeta]) {
    for (const path of files) {
      const rootDir = parseEntryFilePath(path, file);
      if (rootDir !== null) return rootDir;
    }
  }
  for (const path of files) {
    const location = parseStorySourcePath(path);
    if (location) return location.rootDir;
  }
  return '';
};

const isFileNamed = (path: string, file: string): boolean => path === file || path.endsWith(`/${file}`);

export const pickZipThumbnailFile = (files: ReadonlyArray<string>): string | undefined => {
  for (const isPicked of THUMBNAIL_PICKERS) {
    const found = files.find(isPicked);
    if (found) return found;
  }
  return undefined;
};
