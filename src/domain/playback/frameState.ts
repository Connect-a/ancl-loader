import { assets, createExtBgAsset, type Asset } from '@/domain/playback/storyAsset';
import {
  type CharaSlotSpec,
  type NormalizedStoryElement,
  type SlotEffect,
  type StorySlot,
  type ZoomSpec,
  STORY_SLOT_COUNT,
  IMG_TYPE,
  DEFAULT_ZOOM_SPEC,
  createDefaultSlotSpec,
  createDefaultEffect,
  isUnsetId,
  isVisibleCharaType,
} from '@/domain/playback/storyElement';

export type FrameState = {
  bg: Asset | null;
  bgmId: string;
  envSoundId: string;
  slotSpecs: Array<CharaSlotSpec>;
  slotEffects: Array<SlotEffect>;
  zoom: ZoomSpec;
};

const DEFAULT_FRAME_STATE: FrameState = {
  bg: null,
  bgmId: '',
  envSoundId: '',
  slotSpecs: Array.from({ length: STORY_SLOT_COUNT }, createDefaultSlotSpec),
  slotEffects: Array.from({ length: STORY_SLOT_COUNT }, createDefaultEffect),
  zoom: DEFAULT_ZOOM_SPEC,
};

const resolveBg = (el: NormalizedStoryElement, eventId: string, prev: Asset | null): Asset | null => {
  switch (el.bg_img_type) {
    case IMG_TYPE.BG:
      if (!el.bg_img_id) return prev;
      return isUnsetId(el.bg_img_id) ? null : assets.createBg(el.bg_img_id);
    case IMG_TYPE.EXT:
      if (!el.bg_img_text) return prev;
      return createExtBgAsset(eventId, el.bg_img_text);
    default:
      return null;
  }
};

const resolveSlotSpec = (s: StorySlot, prev: CharaSlotSpec): CharaSlotSpec => {
  if (s.imgType !== IMG_TYPE.CHAR) return createDefaultSlotSpec();
  if (!s.imgId) return prev;
  if (isUnsetId(s.imgId) || !isVisibleCharaType(s.charaType)) return createDefaultSlotSpec();
  return {
    charaId: s.imgId,
    charaType: s.charaType,
    emotion: s.charaEmotion,
    size: s.charaSize,
    direction: s.charaDirection,
    pos: s.imgPos,
    posX: s.imgPosX,
    posY: s.imgPosY,
  };
};

const advanceSlotSpecs = (el: NormalizedStoryElement, prev: ReadonlyArray<CharaSlotSpec>): Array<CharaSlotSpec> =>
  el.slots.map((s, p) => resolveSlotSpec(s, prev[p]!));

const buildSlotEffect = (s: StorySlot, prev: CharaSlotSpec): SlotEffect => ({
  ...s.charaMotion,
  slideType: s.charaSlideType,
  slideDirection: s.charaSlideDirection,
  moveOrigin: prev.charaId ? { charaType: prev.charaType, pos: prev.pos, posX: prev.posX, posY: prev.posY } : null,
});

export const buildFrameStates = (
  elements: ReadonlyArray<NormalizedStoryElement>,
  eventId: string,
  isPlayed: (index: number) => boolean = () => true,
): Array<FrameState> => {
  let prev = DEFAULT_FRAME_STATE;
  return elements.map((el, i) => {
    if (!isPlayed(i)) return prev;
    prev = {
      bg: resolveBg(el, eventId, prev.bg),
      bgmId: isUnsetId(el.bg_bgm) ? '' : el.bg_bgm,
      envSoundId: isUnsetId(el.bg_env_sound) ? '' : el.bg_env_sound,
      slotSpecs: advanceSlotSpecs(el, prev.slotSpecs),
      slotEffects: el.slots.map((s, p) => buildSlotEffect(s, prev.slotSpecs[p]!)),
      zoom: { level: el.zoom, pos: el.zoom_pos },
    };
    return prev;
  });
};

export const listShownSlotSpecs = (elements: ReadonlyArray<NormalizedStoryElement>): Array<CharaSlotSpec> => {
  let specs: ReadonlyArray<CharaSlotSpec> = DEFAULT_FRAME_STATE.slotSpecs;
  return elements.flatMap((el) => {
    specs = advanceSlotSpecs(el, specs);
    return specs.filter((spec) => spec.charaId !== '');
  });
};

export const getFrameStateAt = (frames: ReadonlyArray<FrameState>, index: number): FrameState => frames[index] ?? DEFAULT_FRAME_STATE;
