import storyResources from '@/repository/data/storyResources.json';

export type StaticAsset = {
  webBase: string;
  ext: string;
  ids: ReadonlyArray<string>;
};

export type SpineKind = (typeof SPINE_KINDS)[number];

export type IllustNumber = (typeof ILLUST_NUMBERS)[number];

export const SPINE_KINDS = ['spine_n', 'spine_w'] as const;

export const ILLUST_NUMBERS = [1, 2] as const;

const ANCL_BASE = 'https://ancl.jp/img/game';

export const AUDIO_EXT = '.m4a';

export const CHARA_ICON_IMAGE = 'ss.png';

export const CHARA_PORTRAIT_IMAGE = 'gr_t.jpg';

export const CHARA_LARGE_PORTRAIT_IMAGE = 'gr_it.jpg';

export const STANDING_IMAGE_PREFIX = 'st';

export const GRAVURE_IMAGE_PREFIX = 'gr';

export const SECOND_GRAVURE_MERGE_PREFIX = 'gr2';

const RARITY_ICON_IMAGE = 'r.png';
const SECOND_RARITY_ICON_IMAGE = 'r_2.png';
const GRAVURE_FILE_HEAD = `${GRAVURE_IMAGE_PREFIX}_`;
const SECOND_GRAVURE_FILE_HEAD = `${GRAVURE_IMAGE_PREFIX}_2_`;

const SMALL_STANDING_IMAGE_PREFIX = `${STANDING_IMAGE_PREFIX}_s`;

const STANDING_BODY_NUMBER = 99;

const SD_IMAGE_PREFIX = 'sd';

const FACE_CLOSEUP_IMAGE_PREFIX = 'fd';

const VOICE_ID_HEAD = 'V';

const formatTwoDigits = (n: number): string => String(n).padStart(2, '0');

const formatNumberedImageFile = (prefix: string, imageNumber: number): string => `${prefix}_${formatTwoDigits(imageNumber)}.png`;

export const STANDING_BODY_IMAGE = formatNumberedImageFile(STANDING_IMAGE_PREFIX, STANDING_BODY_NUMBER);

export const getSdImage = (imageNumber: number): string => formatNumberedImageFile(SD_IMAGE_PREFIX, imageNumber);

export const getFaceCloseupImage = (imageNumber: number): string => formatNumberedImageFile(FACE_CLOSEUP_IMAGE_PREFIX, imageNumber);

/** NOTE: ボイスIDは`V`+系列の1桁+2桁の番号（V801、V960など）。 */
export const formatVoiceId = (series: number, voiceNumber: number): string => `${VOICE_ID_HEAD}${series}${formatTwoDigits(voiceNumber)}`;

export const eventAssets = {
  getImageUrl: (eventId: string, file: string) => `${ANCL_BASE}/event/${eventId}/image/${file}`,
  getVoiceUrl: (eventId: string, file: string) => `${ANCL_BASE}/event/${eventId}/voice/${file}`,
  getMovieUrl: (eventId: string, file: string) => `${ANCL_BASE}/event/${eventId}/movie/${file}`,
  getThumbUrl: (eventId: string, file: string) => `${ANCL_BASE}/event/${eventId}/thumb/${file}`,
  getSectionThumbUrl: (sectionId: string) => `${ANCL_BASE}/event/section/${sectionId}.jpg`,
  getShopImageUrl: (sectionId: string) => `${ANCL_BASE}/shop/${sectionId}_mod.jpg`,
  getStorySourceUrl: (eventId: string, storyId: string) => `${ANCL_BASE}/event/${eventId}/${storyId}.json`,
  getAsmrHtmlUrl: (chapterId: string) => `${ANCL_BASE}/event/${chapterId}/${chapterId.toLowerCase()}.html`,
};

export const staticAssets = {
  bg: { webBase: `${ANCL_BASE}/asset/bg/story/`, ext: '.jpg', ids: storyResources.bgImgIds },
  bgm: { webBase: `${ANCL_BASE}/sound/bgm/`, ext: AUDIO_EXT, ids: storyResources.bgmIds },
  se: { webBase: `${ANCL_BASE}/sound/se/`, ext: AUDIO_EXT, ids: storyResources.seIds },
  emo: { webBase: `${ANCL_BASE}/asset/emo/`, ext: '.png', ids: storyResources.emoIds },
  // NOTE: event 004V配下のシーン画像専用。他イベント由来は取れない。
  sceneImg004V: { webBase: eventAssets.getImageUrl('004V', ''), ext: '', ids: storyResources.sceneImgs },
} as const satisfies Record<string, StaticAsset>;

// NOTE: ZIPは無接頭辞、Web URLは `{charaId}_` 接頭辞付き。
export const charaImage = {
  getWebUrl: (charaId: string, filename: string) => `${ANCL_BASE}/chara/${charaId}/graphic/${charaId}_${filename}`,
};

export const charaVoice = {
  getWebUrl: (charaId: string, voiceId: string) => `${ANCL_BASE}/chara/${charaId}/voice/${voiceId}${AUDIO_EXT}`,
};

export const charaSpine = {
  getWebUrl: (charaId: string, kind: SpineKind, file: string) => `${ANCL_BASE}/chara/${charaId}/${kind}/${file}`,
};

export const radio = {
  getSpineUrl: (id: string, file: string) => `${ANCL_BASE}/asset/radio/spine/${id}/${file}`,
  listUrl: `${ANCL_BASE}/asset/radio/list.jpg`,
  getProgramUrl: (programId: string) => `${ANCL_BASE}/asset/radio/pg/${programId}${AUDIO_EXT}`,
};

// NOTE: graphicは `{img}_` 接頭辞付き、spineは無接頭辞。
export const monster = {
  getGraphicUrl: (img: string, file: string) => `${ANCL_BASE}/monster/${img}/graphic/${img}_${file}`,
  getSpineUrl: (img: string, file: string) => `${ANCL_BASE}/monster/${img}/spine/${file}`,
};

export const SKELETON_EXTS = ['.atlas', '.json', '.png'] as const;

export const getEventMetaUrl = (eventId: string, filename: string) => `${ANCL_BASE}/asset/event/${eventId}/${filename}`;

export const toSmallStandingImage = (file: string): string => file.replace(`${STANDING_IMAGE_PREFIX}_`, `${SMALL_STANDING_IMAGE_PREFIX}_`);

export const hasIllustVariant = (file: string): boolean => file === RARITY_ICON_IMAGE || file.startsWith(GRAVURE_FILE_HEAD);

// NOTE: ゲームのgetIllustSuffixと同じ変換。2枚目で変わらない画像（立ち絵など）は、元の名前を返す。
export const getIllustVariantFile = (file: string, illust: IllustNumber): string => {
  if (illust === 1 || !hasIllustVariant(file)) return file;
  if (file === RARITY_ICON_IMAGE) return SECOND_RARITY_ICON_IMAGE;
  return `${SECOND_GRAVURE_FILE_HEAD}${file.slice(GRAVURE_FILE_HEAD.length)}`;
};

export const getStaticAssetFile = (asset: StaticAsset, id: string): string => `${id}${asset.ext}`;

export const getStaticAssetUrl = (asset: StaticAsset, file: string): string => `${asset.webBase}${file}`;
