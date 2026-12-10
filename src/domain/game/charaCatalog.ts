import type { Character, OtherCharacter, SpecificVoice } from '@/repository/gameData/gameTypes';
import imageMergePatterns from '@/repository/data/imageMergePatterns.json';
import imageSuffixes from '@/repository/data/imageSuffixes.json';
import specialVoice from '@/repository/data/specialVoice.json';
import voice from '@/repository/data/voice.json';
import molabLeft from '@/repository/data/molab_left.json';
import charactersData from '@/repository/data/characters.json';
import charaSkeletonsData from '@/repository/data/characterSkeletons.json';
import {
  CHARA_ICON_IMAGE,
  CHARA_PORTRAIT_IMAGE,
  SECOND_GRAVURE_MERGE_PREFIX,
  STANDING_BODY_IMAGE,
  STANDING_IMAGE_PREFIX,
  formatVoiceId,
  getFaceCloseupImage,
  getIllustVariantFile,
  getSdImage,
  hasIllustVariant,
  toSmallStandingImage,
  type SpineKind,
} from '@/repository/gameServer/assetUrls';
import { getCharaVoiceFile, getMergedCharaImageFile } from '@/repository/home/zipLayout';
import { canAwakeBeyondSeiten, isCollabGroup, isFultenGroup, isTestGroup } from '@/domain/game/charaAttributes';

export type NamedItem = { id: string; name: string };

type SpecialVoiceEntry = { chara_id: Array<string>; id: Array<string> };

export type CharaVoice = { type: string; id: string; imgSuffix?: string };

type MergePattern = { prefix: string; sources: ReadonlyArray<string> };
export type MergedImage = MergePattern & { file: string };

type SecondIllustSource = Pick<Character, 'max_rarity' | 'star6_illust'>;

export const PROTAGONIST_CHARA_ID = '000000';

const VARIANT_NAME_PATTERN = /[（(]/;
const STORY_NPC_ID_PATTERN = /^N[A-Za-z0-9]{5}$/;
const MESSAGE_VOICE_TYPE_PATTERN = /^m\d+$/;

const PLAIN_VOICE_TYPES = [
  'タイトルコール',
  '投票時？',
  '食材開放',
  'ランクアップ',
  'レベルアップ',
  'スキルレベルアップ',
  'キャラ詳細画面',
  '誕生日',
];
const EVENT_VOICE_TYPES = ['イベントミッション', 'イベントステージ', 'イベントトップ'];
const FULTEN_EXCLUDED_VOICE_IDS = ['V101', 'V112', 'V416', 'V428', 'V433', 'V434'];
const VARIANT_EXCLUDED_VOICE_IDS = ['V411'];
const FULTEN_EXCLUDED_SD_IMAGE = getSdImage(8);
const BATTLE_VOICE_SERIES = 8;
const STORY_VOICE_SERIES = 9;
const STAR6_AWAKE_TITLE_IMAGE = 'star5.png';
const STAR6_IMAGE_FILES: ReadonlyArray<string> = ['or.png', STAR6_AWAKE_TITLE_IMAGE];
const STAR6_AWAKE_VOICE_TYPE = '聖典覚醒５';
const SECOND_ILLUST_AWAKE_VOICE_ID = 'V316';
const HOME_VOICE_SERIES = 2;
const SECOND_ILLUST_FLAG = 1;
const FACE_CLOSEUP_COUNT = 22;

export const CHAINED_SD_IMAGES: ReadonlyArray<readonly [string, string]> = [
  [getSdImage(23), getSdImage(24)],
  [getSdImage(24), getSdImage(25)],
  [getSdImage(25), getSdImage(26)],
];

export const VOICE_PROBE_SETS = [
  { probe: 'V404', rest: ['V405', 'V406'] },
  { probe: 'V407', rest: ['V408', 'V409', 'V410'] },
] as const;

export const PROTAGONIST_SPINE_KIND: SpineKind = 'spine_w';
export const PROTAGONIST_IMAGE_FILES: ReadonlyArray<string> = [CHARA_ICON_IMAGE, CHARA_PORTRAIT_IMAGE, 'r.png', 'cr.png', 'sd_ok.png'];
export const PROTAGONIST_BATTLE_VOICE_IDS: ReadonlyArray<string> = ['V804', 'V805', 'V806', 'V814', 'V815', 'V816'];

const mergePatterns: ReadonlyArray<MergePattern> = imageMergePatterns;

const secondIllustMergePatterns: ReadonlyArray<MergePattern> = mergePatterns
  .filter((p) => p.sources.every(hasIllustVariant))
  .map((p) => ({ prefix: SECOND_GRAVURE_MERGE_PREFIX, sources: p.sources.map((file) => getIllustVariantFile(file, 2)) }));

// NOTE: ZIPの中の合成画像の番号は、同じ接頭辞の中での並び順。
const buildMergedImages = (patterns: ReadonlyArray<MergePattern>): Array<MergedImage> =>
  patterns.map((pattern, position) => {
    const index = patterns.slice(0, position).filter((earlier) => earlier.prefix === pattern.prefix).length;
    return { ...pattern, file: getMergedCharaImageFile(pattern.prefix, index) };
  });

const mergedImages: ReadonlyArray<MergedImage> = buildMergedImages(mergePatterns);
const secondIllustMergedImages: ReadonlyArray<MergedImage> = buildMergedImages(secondIllustMergePatterns);

export const STANDING_MERGED_IMAGES: ReadonlyArray<MergedImage> = mergedImages.filter((m) => m.prefix === STANDING_IMAGE_PREFIX);

export const STANDING_MERGE_SOURCES: ReadonlyArray<string> = [...new Set(STANDING_MERGED_IMAGES.flatMap((m) => m.sources))];

const range = (from: number, to: number): Array<number> => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const sdImages: ReadonlyArray<string> = [...range(1, 23).map(getSdImage), ...range(51, 56).map(getSdImage)];

const fultenSdImages: ReadonlyArray<string> = sdImages.filter((s) => s !== FULTEN_EXCLUDED_SD_IMAGE);

// NOTE: 2枚目のイラストを選んだときのホーム画面のボイス。ゲームのコードには無く、サーバーに置かれているのを確かめた番号。
export const SECOND_ILLUST_HOME_VOICES: ReadonlyArray<CharaVoice> = range(7, 12).map((i, position) => ({
  type: `イラスト2ホーム${position + 1}`,
  id: formatVoiceId(HOME_VOICE_SERIES, i),
}));

const battleVoiceIds: ReadonlyArray<string> = range(1, 22).map((i) => formatVoiceId(BATTLE_VOICE_SERIES, i));
const v9xxVoiceIds: ReadonlyArray<string> = range(1, 41).map((i) => formatVoiceId(STORY_VOICE_SERIES, i));
const fultenV9xxVoiceIds: ReadonlyArray<string> = range(60, 89).map((i) => formatVoiceId(STORY_VOICE_SERIES, i));

const voiceEntries = voice as Array<CharaVoice>;
const messageVoiceEntries = voiceEntries.filter((x) => MESSAGE_VOICE_TYPE_PATTERN.test(x.type));

const pickVoices = (types: ReadonlyArray<string>): Array<CharaVoice> =>
  types.flatMap((type) => {
    const entry = voiceEntries.find((x) => x.type === type);
    if (!entry) return [];
    return [{ type, id: entry.id }];
  });

export const PLAIN_VOICES: ReadonlyArray<CharaVoice> = pickVoices(PLAIN_VOICE_TYPES);

export const EVENT_VOICES: ReadonlyArray<CharaVoice> = pickVoices(EVENT_VOICE_TYPES);

export const MESSAGE_VOICES: ReadonlyArray<CharaVoice> = messageVoiceEntries.map(({ type, id }) => ({ type, id }));

export const V413_VOICE: CharaVoice = { type: 'V413', id: 'V413' };

export const MESSAGE_VOICE_FILES: ReadonlyMap<string, string> = new Map(messageVoiceEntries.map((x) => [x.type, getCharaVoiceFile(x.id)]));

export const IMAGE_VOICES: ReadonlyArray<CharaVoice> = voiceEntries.flatMap(({ type, id, imgSuffix }) =>
  imgSuffix ? [{ type, id, imgSuffix }] : [],
);

// NOTE: 並びは合成した立ち絵の番号と同じ。n番の合成画像は、体にこの配列のn番目の表情を重ねたもの。
export const FACE_IMAGE_FILES: ReadonlyArray<string> = STANDING_MERGED_IMAGES.flatMap((m) =>
  m.sources.filter((file) => file !== STANDING_BODY_IMAGE),
);

// NOTE: ★6への覚醒は、2枚目のイラストがあるキャラだけ専用のボイスを流す。ほかは最後の聖典覚醒のボイスを流す。
const lastSeitenAwakeVoiceId = IMAGE_VOICES.findLast((v) => v.type.startsWith('聖典覚醒'))?.id ?? '';

export const IMAGE_SUFFIX_BY_VOICE_FILE: ReadonlyMap<string, string> = new Map([
  ...IMAGE_VOICES.map((v) => [getCharaVoiceFile(v.id), v.imgSuffix ?? ''] as const),
  [getCharaVoiceFile(SECOND_ILLUST_AWAKE_VOICE_ID), STAR6_AWAKE_TITLE_IMAGE] as const,
]);

const standingImageFiles = [...FACE_IMAGE_FILES, STANDING_BODY_IMAGE];

const standingImagesWithSmall = [...standingImageFiles, ...standingImageFiles.map(toSmallStandingImage)];

export const bundledCharacters: ReadonlyArray<OtherCharacter> = charactersData;

export const bundledCharaSkeletons: ReadonlyArray<NamedItem> = charaSkeletonsData;

const protagonist: NamedItem = { id: PROTAGONIST_CHARA_ID, name: '主人公' };

const bundledCharaById = new Map(bundledCharacters.map((c) => [c.id, c]));

const bundledSkeletonById = new Map(bundledCharaSkeletons.map((s) => [s.id, s]));

export const bundledStoryCharas: ReadonlyArray<NamedItem> = [
  protagonist,
  ...bundledCharacters.map(({ id, name }) => ({ id, name })),
  ...bundledCharaSkeletons.filter((s) => !bundledCharaById.has(s.id)),
];

const isStoryNpcId = (id: string): boolean => STORY_NPC_ID_PATTERN.test(id);

export const isPlayableChara = (chara: Pick<Character, 'chara_id' | 'profile'>): boolean =>
  chara.chara_id !== PROTAGONIST_CHARA_ID && !isTestGroup(chara.profile.group);

export const isStoryCharaId = (id: string): boolean => id === PROTAGONIST_CHARA_ID || isStoryNpcId(id);

export const findBundledCharacter = (id: string): OtherCharacter | undefined => bundledCharaById.get(id);

export const findBundledSkeleton = (id: string): NamedItem | undefined => bundledSkeletonById.get(id);

export const getV413Text = (charaId: string): string => molabLeft.find((x) => x.id === charaId)?.text ?? '';

const listSdImages = (isFulten: boolean): ReadonlyArray<string> => {
  if (isFulten) return fultenSdImages;
  return sdImages;
};

const secondIllustImageFiles: ReadonlyArray<string> = imageSuffixes.filter(hasIllustVariant).map((file) => getIllustVariantFile(file, 2));

export const hasSecondIllust = (chara: SecondIllustSource): boolean =>
  canAwakeBeyondSeiten(chara.max_rarity) && chara.star6_illust === SECOND_ILLUST_FLAG;

const listStar6ImageFiles = (chara: SecondIllustSource): ReadonlyArray<string> => {
  if (!canAwakeBeyondSeiten(chara.max_rarity)) return [];
  if (!hasSecondIllust(chara)) return STAR6_IMAGE_FILES;
  return [...STAR6_IMAGE_FILES, ...secondIllustImageFiles];
};

export const getStar6AwakeVoice = (chara: SecondIllustSource): CharaVoice | null => {
  if (!canAwakeBeyondSeiten(chara.max_rarity)) return null;
  let id = lastSeitenAwakeVoiceId;
  if (hasSecondIllust(chara)) id = SECOND_ILLUST_AWAKE_VOICE_ID;
  return { type: STAR6_AWAKE_VOICE_TYPE, id, imgSuffix: STAR6_AWAKE_TITLE_IMAGE };
};

export const listCharaImageFiles = (chara: Character): Array<string> => [
  ...imageSuffixes,
  ...standingImagesWithSmall,
  ...listSdImages(isFultenGroup(chara.profile.group)),
  ...listStar6ImageFiles(chara),
];

export const listCharaMergedImages = (chara: SecondIllustSource): ReadonlyArray<MergedImage> => {
  if (!hasSecondIllust(chara)) return mergedImages;
  return [...mergedImages, ...secondIllustMergedImages];
};

export const listStoryCharaMergedImages = (c: OtherCharacter): ReadonlyArray<MergedImage> => {
  if (!c.hasStandingPicture) return [];
  return STANDING_MERGED_IMAGES;
};

// NOTE: 実況の画面で使う顔のアップ。持つNPCと枚数は、サーバーに置かれているのを確かめたもの。
const faceCloseupImages: ReadonlyArray<string> = range(1, FACE_CLOSEUP_COUNT).map(getFaceCloseupImage);

export const listStoryCharaImageFiles = (c: OtherCharacter): Array<string> => {
  const files = [CHARA_ICON_IMAGE, ...listSdImages(c.isFulten ?? false)];
  if (c.hasStandingPicture) files.unshift(...standingImagesWithSmall);
  if (c.hasFaceCloseups) files.push(...faceCloseupImages);
  return files;
};

const listV9xxVoiceIds = (isFulten: boolean): ReadonlyArray<string> => {
  if (isFulten) return fultenV9xxVoiceIds;
  return v9xxVoiceIds;
};

const listSpecialVoiceIds = (charaId: string): Array<string> =>
  (specialVoice as Array<SpecialVoiceEntry>).filter((x) => x.chara_id.includes(charaId)).flatMap((x) => x.id);

export const listCharaVoiceIds = (character: Character, specificVoices: ReadonlyArray<SpecificVoice>): Array<string> => {
  const isFulten = isFultenGroup(character.profile.group);
  const isVariant = VARIANT_NAME_PATTERN.test(character.name) && !isFulten && !isCollabGroup(character.profile.group);

  const probeSetIds = VOICE_PROBE_SETS.flatMap((probeSet) => [probeSet.probe, ...probeSet.rest]);
  const excluded = new Set<string>(probeSetIds);
  if (isFulten) for (const id of FULTEN_EXCLUDED_VOICE_IDS) excluded.add(id);
  if (isVariant) for (const id of VARIANT_EXCLUDED_VOICE_IDS) excluded.add(id);

  const ids = voiceEntries.map((x) => x.id).filter((id) => !excluded.has(id));

  if (!isFulten && !isVariant) ids.push(...VOICE_PROBE_SETS.map((probeSet) => probeSet.probe));
  ids.push(...battleVoiceIds);
  ids.push(...listV9xxVoiceIds(isFulten));

  ids.push(...specificVoices.filter((x) => x.chara_id === character.chara_id && x.voice_id).map((x) => x.voice_id));
  ids.push(...listSpecialVoiceIds(character.chara_id));
  if (hasSecondIllust(character)) ids.push(SECOND_ILLUST_AWAKE_VOICE_ID, ...SECOND_ILLUST_HOME_VOICES.map((v) => v.id));

  return ids.filter((x) => x);
};

export const listStoryCharaVoiceIds = (c: OtherCharacter): Array<string> => {
  const missing = new Set(c.missingVoices ?? []);
  const ids = listSpecialVoiceIds(c.id);
  if (c.hasVoices) ids.unshift(...listV9xxVoiceIds(c.isFulten ?? false).filter((id) => !missing.has(id)));
  return ids;
};
