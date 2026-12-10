import { STANDING_IMAGE_PREFIX, getSdImage, getStaticAssetFile, staticAssets, type StaticAsset } from '@/repository/gameServer/assetUrls';
import {
  SHARED_RESOURCE_DIR,
  getCharaVoiceFile,
  getMergedCharaImageFile,
  getSharedResourcePath,
  type SharedResourceDir,
  type StoryAssetCategory,
} from '@/repository/home/zipLayout';
import { FACE_IMAGE_FILES } from '@/domain/game/charaCatalog';
import { isSdCharaType } from '@/domain/playback/storyElement';

export type StaticAssetKind = 'Bg' | 'Bgm' | 'Se' | 'Emo' | 'SceneImg';

export type StoryAssetKind = 'StoryVoice' | 'StoryMovie' | 'StoryImage' | 'StoryBg' | 'StoryBgm';

export type Asset =
  | { kind: 'CharaImage'; charaId: string; file: string }
  | { kind: 'CharaVoice'; charaId: string; voiceId: string }
  | { kind: 'StoryVoice'; eventId: string; file: string }
  | { kind: 'StoryMovie'; eventId: string; file: string }
  | { kind: 'StoryImage'; eventId: string; file: string }
  | { kind: 'StoryBg'; eventId: string; file: string }
  | { kind: 'StoryBgm'; eventId: string; file: string }
  | { kind: 'Bg'; file: string }
  | { kind: 'Bgm'; file: string }
  | { kind: 'Se'; file: string }
  | { kind: 'Emo'; file: string }
  | { kind: 'SceneImg'; file: string };

export type StoryAsset = Extract<Asset, { kind: StoryAssetKind }>;

export type SharedAsset = Extract<Asset, { kind: StaticAssetKind }>;

const STATIC_ASSET_BY_KIND = {
  Bg: staticAssets.bg,
  Bgm: staticAssets.bgm,
  Se: staticAssets.se,
  Emo: staticAssets.emo,
  SceneImg: staticAssets.sceneImg004V,
} as const satisfies Record<StaticAssetKind, StaticAsset>;

const SHARED_DIR_BY_KIND: Record<StaticAssetKind, SharedResourceDir> = {
  Bg: SHARED_RESOURCE_DIR.bg,
  Bgm: SHARED_RESOURCE_DIR.bgm,
  Se: SHARED_RESOURCE_DIR.se,
  Emo: SHARED_RESOURCE_DIR.emo,
  SceneImg: SHARED_RESOURCE_DIR.sceneImg,
};

const STORY_ASSET_CATEGORIES: Record<StoryAssetKind, StoryAssetCategory> = {
  StoryVoice: 'voice',
  StoryMovie: 'movie',
  StoryImage: 'image',
  StoryBg: 'bg',
  StoryBgm: 'bgm',
};

export const STATIC_ASSET_KINDS = Object.keys(STATIC_ASSET_BY_KIND) as Array<StaticAssetKind>;

const cataloguedIdsByKind = new Map<StaticAssetKind, ReadonlySet<string>>();

export const assets = {
  createCharaImage: (charaId: string, file: string): Asset => ({ kind: 'CharaImage', charaId, file }),
  createCharaVoice: (charaId: string, voiceId: string): Asset => ({ kind: 'CharaVoice', charaId, voiceId }),
  createStoryVoice: (eventId: string, file: string): Asset => ({ kind: 'StoryVoice', eventId, file }),
  createStoryMovie: (eventId: string, file: string): Asset => ({ kind: 'StoryMovie', eventId, file }),
  createStoryImage: (eventId: string, file: string): Asset => ({ kind: 'StoryImage', eventId, file }),
  createStoryBg: (eventId: string, file: string): Asset => ({ kind: 'StoryBg', eventId, file }),
  createStoryBgm: (eventId: string, file: string): Asset => ({ kind: 'StoryBgm', eventId, file }),
  createBg: (id: string): Asset => ({ kind: 'Bg', file: getStaticAssetFile(STATIC_ASSET_BY_KIND.Bg, id) }),
  createBgm: (id: string): Asset => ({ kind: 'Bgm', file: getStaticAssetFile(STATIC_ASSET_BY_KIND.Bgm, id) }),
  createSe: (id: string): Asset => ({ kind: 'Se', file: getStaticAssetFile(STATIC_ASSET_BY_KIND.Se, id) }),
  createEmo: (id: string): Asset => ({ kind: 'Emo', file: getStaticAssetFile(STATIC_ASSET_BY_KIND.Emo, id) }),
  createSceneImg: (id: string): Asset => ({ kind: 'SceneImg', file: getStaticAssetFile(STATIC_ASSET_BY_KIND.SceneImg, id) }),
};

export const getStaticAsset = (kind: StaticAssetKind): StaticAsset => STATIC_ASSET_BY_KIND[kind];

export const getSharedResourceDir = (kind: StaticAssetKind): SharedResourceDir => SHARED_DIR_BY_KIND[kind];

export const getSharedAssetPath = (asset: SharedAsset): string => getSharedResourcePath(getSharedResourceDir(asset.kind), asset.file);

export const getStoryAssetCategory = (asset: StoryAsset): StoryAssetCategory => STORY_ASSET_CATEGORIES[asset.kind];

export const isCataloguedId = (kind: StaticAssetKind, id: string): boolean => {
  let ids = cataloguedIdsByKind.get(kind);
  if (!ids) {
    ids = new Set(STATIC_ASSET_BY_KIND[kind].ids);
    cataloguedIdsByKind.set(kind, ids);
  }
  return ids.has(id);
};

export const createExtBgAsset = (eventId: string, text: string): Asset => {
  if (isCataloguedId('SceneImg', text)) return assets.createSceneImg(text);
  return assets.createStoryImage(eventId, text);
};

const clampStandingIndex = (index: number): number => Math.max(0, Math.min(FACE_IMAGE_FILES.length - 1, index));

export const getStandingFaceFile = (mergedIndex: number): string => FACE_IMAGE_FILES[clampStandingIndex(mergedIndex)]!;

export const getCharaImageFile = (emotion: number, charaType: string): string => {
  if (isSdCharaType(charaType)) return getSdImage(emotion);
  return getMergedCharaImageFile(STANDING_IMAGE_PREFIX, clampStandingIndex(emotion - 1));
};

export const getAssetBasename = (asset: Asset): string => {
  if (asset.kind === 'CharaVoice') return getCharaVoiceFile(asset.voiceId);
  return asset.file.split('/').pop() ?? asset.file;
};

export const getEventKeyPrefix = (eventId: string): string => `event/${eventId}/`;

export const getAssetKey = (asset: Asset): string => {
  switch (asset.kind) {
    case 'CharaImage':
      return `chara/${asset.charaId}/image/${asset.file}`;
    case 'CharaVoice':
      return `chara/${asset.charaId}/voice/${getCharaVoiceFile(asset.voiceId)}`;
    case 'StoryVoice':
    case 'StoryMovie':
    case 'StoryImage':
    case 'StoryBg':
    case 'StoryBgm':
      return `${getEventKeyPrefix(asset.eventId)}${getStoryAssetCategory(asset)}/${asset.file}`;
    case 'Bg':
    case 'Bgm':
    case 'Se':
    case 'Emo':
    case 'SceneImg':
      return getSharedAssetPath(asset);
  }
};
