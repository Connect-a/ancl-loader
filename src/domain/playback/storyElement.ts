import type { RawStoryElement, StoryElement, StorySlotFieldName } from '@/repository/gameData/gameTypes';

export type ZoomSpec = { level: string; pos: string };

export type StorySlot = {
  imgType: string;
  imgId: string;
  imgText: string;
  imgPos: string;
  imgPosX: number;
  imgPosY: number;
  charaType: string;
  charaEmotion: number;
  charaPos: string;
  charaSize: number;
  charaDirection: string;
  charaVoiceId: string;
  charaEmoticonId: string;
  charaEmoticonPosX: number;
  charaEmoticonPosY: number;
  charaMotion: Motion;
  charaSlideType: number;
  charaSlideDirection: number;
  effectStart: string;
  effectUnder1: string;
  effectUnder2: string;
  soundStart: string;
};

export type NormalizedStoryElement = StoryElement & {
  slots: StorySlot[];
  bgMotion: Motion;
};

type SlotLayout = {
  charaType: string;
  size: number;
  direction: string;
  pos: string;
  posX: number;
  posY: number;
};
type SlotPlacement = Pick<SlotLayout, 'charaType' | 'pos' | 'posX' | 'posY'>;
export type Motion = {
  motionType: number;
  motionTimes: number;
};
export type SlotEffect = Motion & {
  slideType: number;
  slideDirection: number;
  moveOrigin: SlotPlacement | null;
};
export type CharaSlotSpec = SlotLayout & { charaId: string; emotion: number };
export type CharaSlot = SlotLayout & { url: string | null; isVisible: boolean; effect: SlotEffect };
export type EmoticonInfo = { url: string | null; posX: number; posY: number };
type SlotIndex = (typeof SLOT_INDICES)[number];

const SLOT_PREFIXES = ['p1', 'p2', 'p3', 'p4', 'p5'] as const;
const SLOT_INDICES = [0, 1, 2, 3, 4] as const;

export const STORY_SLOT_COUNT = SLOT_INDICES.length;

// NOTE: BGはbg_img_type、CHAR・EMOTICONはp{n}_img_typeのみ。
export const IMG_TYPE = { BG: '2', CHAR: '3', EXT: '4', EMOTICON: '5' } as const;

export const CHARA_TYPE = { HIDE: '1', SD_M: '2', SD_S: '3', SD_L: '4', STANDING: '5' } as const;

// NOTE: p{n}_chara_motion_type / p{n}_chara_slide_type / p{n}_chara_slide_direction / bg_motion_type。1=なし。
export const MOTION_TYPE_FIRST_Y = 5; // NOTE: motion_type 2〜4は横、5〜7は縦の振動。
export const CHARA_SLIDE_TYPE = { NONE: 1, IN_ALPHA: 3, IN_SKIP: 4, OUT_SLIDE: 5, OUT_ALPHA: 6, OUT_SKIP: 7, MOVE: 8 } as const;
export const CHARA_SLIDE_DIRECTION = { NONE: 1, CENTER: 3, LEFT: 4 } as const;
export const MOTION_TYPE_NONE = 1;

export const CHARA_DIRECTION_FLIP = '2';

// NOTE: zoomは1以下でズームなし。POS_*はzoom_pos・img_posの値。
export const ZOOM_NONE = '1';
export const POS_LEFT = '2';
const POS_CENTER = '3';
export const POS_RIGHT = '4';

const TEXT_SIZE_LARGE = '3';

export const DEFAULT_ZOOM_SPEC: ZoomSpec = { level: ZOOM_NONE, pos: POS_CENTER };

const readSlotRaw = (el: StoryElement, p: SlotIndex, name: StorySlotFieldName): string => el[`${SLOT_PREFIXES[p]}_${name}`] ?? '';
const readSlotCode = (el: StoryElement, p: SlotIndex, name: StorySlotFieldName, fallback: number): number =>
  parseInt(readSlotRaw(el, p, name)) || fallback;
const readSlotFloat = (el: StoryElement, p: SlotIndex, name: StorySlotFieldName, fallback: number): number =>
  parseFloat(readSlotRaw(el, p, name)) || fallback;

const toMotion = (type: string, times: string): Motion => ({
  motionType: parseInt(type) || MOTION_TYPE_NONE,
  motionTimes: parseInt(times) || 0,
});

const normalizeSlot = (el: StoryElement, p: SlotIndex): StorySlot => ({
  imgType: readSlotRaw(el, p, 'img_type'),
  imgId: readSlotRaw(el, p, 'img_id'),
  imgText: readSlotRaw(el, p, 'img_text'),
  imgPos: readSlotRaw(el, p, 'img_pos'),
  imgPosX: readSlotFloat(el, p, 'img_pos_x', 0),
  imgPosY: readSlotFloat(el, p, 'img_pos_y', 0),
  charaType: readSlotRaw(el, p, 'chara_type'),
  charaEmotion: readSlotCode(el, p, 'chara_emotion', 1),
  charaPos: readSlotRaw(el, p, 'chara_pos'),
  charaSize: readSlotFloat(el, p, 'chara_size', 1),
  charaDirection: readSlotRaw(el, p, 'chara_direction'),
  charaVoiceId: readSlotRaw(el, p, 'chara_voice_id'),
  charaEmoticonId: readSlotRaw(el, p, 'chara_emoticon_id'),
  charaEmoticonPosX: readSlotFloat(el, p, 'chara_emoticon_pos_x', 0),
  charaEmoticonPosY: readSlotFloat(el, p, 'chara_emoticon_pos_y', 0),
  charaMotion: toMotion(readSlotRaw(el, p, 'chara_motion_type'), readSlotRaw(el, p, 'chara_motion_times')),
  charaSlideType: readSlotCode(el, p, 'chara_slide_type', CHARA_SLIDE_TYPE.NONE),
  charaSlideDirection: readSlotCode(el, p, 'chara_slide_direction', CHARA_SLIDE_DIRECTION.NONE),
  effectStart: readSlotRaw(el, p, 'effect_start'),
  effectUnder1: readSlotRaw(el, p, 'effect_under1'),
  effectUnder2: readSlotRaw(el, p, 'effect_under2'),
  soundStart: readSlotRaw(el, p, 'sound_start'),
});

const stringifyStoryElement = (el: RawStoryElement): StoryElement =>
  Object.fromEntries(Object.entries(el).map(([k, v]) => [k, v == null ? '' : String(v)])) as StoryElement;

const isPlainObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

export const decodeRawStoryElements = (value: unknown): Array<RawStoryElement> | null => {
  if (!Array.isArray(value)) return null;
  return value.filter(isPlainObject) as Array<RawStoryElement>;
};

export const normalizeElements = (raw: Array<RawStoryElement>): Array<NormalizedStoryElement> =>
  raw.map((rawEl) => {
    const el = stringifyStoryElement(rawEl);
    return {
      ...el,
      slots: SLOT_INDICES.map((p) => normalizeSlot(el, p)),
      bgMotion: toMotion(el.bg_motion_type, el.bg_motion_times),
    };
  });

export const isSdCharaType = (charaType: string): boolean =>
  ([CHARA_TYPE.SD_M, CHARA_TYPE.SD_S, CHARA_TYPE.SD_L] as ReadonlyArray<string>).includes(charaType);

export const isUnsetId = (id: string): boolean => !id || id === '1';
export const isNoEmoticon = (id: string): boolean => !id || id === '0';
export const isNoVoice = (id: string): boolean => !id || id === '0';
export const isNoChoice = (flg: string): boolean => !flg || flg === '0';

export const listStoryVoiceTexts = (el: StoryElement): Array<string> =>
  SLOT_INDICES.map((p) => readSlotRaw(el, p, 'chara_voice_text')).filter((text) => text);

// NOTE: 1つの要素で鳴らすボイスは、先頭の枠のものだけ。
export const getStoryVoiceText = (el: StoryElement): string => listStoryVoiceTexts(el)[0] ?? '';

export const isVisibleCharaType = (charaType: string): boolean => isSdCharaType(charaType) || charaType === CHARA_TYPE.STANDING;

export const getTextSizeFactor = (textSize: string): number => (textSize === TEXT_SIZE_LARGE ? 2 : 1);

const createDefaultLayout = (): SlotLayout => ({
  charaType: CHARA_TYPE.HIDE,
  size: 1,
  direction: '1',
  pos: POS_CENTER,
  posX: 0,
  posY: 0,
});
export const createDefaultMotion = (): Motion => ({ motionType: MOTION_TYPE_NONE, motionTimes: 0 });
export const createDefaultEffect = (): SlotEffect => ({
  ...createDefaultMotion(),
  slideType: CHARA_SLIDE_TYPE.NONE,
  slideDirection: CHARA_SLIDE_DIRECTION.NONE,
  moveOrigin: null,
});
export const createDefaultSlotSpec = (): CharaSlotSpec => ({ ...createDefaultLayout(), charaId: '', emotion: 1 });
export const createDefaultSlot = (): CharaSlot => ({ ...createDefaultLayout(), url: null, isVisible: false, effect: createDefaultEffect() });
export const createDefaultEmoticon = (): EmoticonInfo => ({ url: null, posX: 0, posY: 0 });
