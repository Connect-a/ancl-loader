import type { StageZoom } from '@/components/storyPlayer/playerTypes';
import {
  type CharaSlot,
  type EmoticonInfo,
  type Motion,
  type ZoomSpec,
  CHARA_TYPE,
  CHARA_DIRECTION_FLIP,
  MOTION_TYPE_FIRST_Y,
  MOTION_TYPE_NONE,
  POS_LEFT,
  POS_RIGHT,
  CHARA_SLIDE_DIRECTION,
  CHARA_SLIDE_TYPE,
  ZOOM_NONE,
  isSdCharaType,
} from '@/domain/playback/storyElement';

// NOTE: ゲームのステージ座標（1280×720、中央原点、y上向き）。
const STAGE_W = 1280;
const STAGE_H = 720;
const CAMERA_HALF_W = 568;
const SIDE_POS_X = 290;
const STAND_OFFSET_Y = -150;
const STAND_SCALE = 0.5;
const SD_SCALES: Readonly<Record<string, number>> = { [CHARA_TYPE.SD_M]: 0.75, [CHARA_TYPE.SD_S]: 0.5, [CHARA_TYPE.SD_L]: 1 };
const EMOTICON_OFFSET = { x: -100, y: 100 };
const ZOOM_STEP = 0.1;

const SLIDE_OFFSCREEN_Y = 320;
const SLIDE_EASE_OUT = 'cubic-bezier(0.25, 1, 0.5, 1)';
const SLIDE_SEC = 1;
const JUMP_HEIGHT = 30;

const SHAKE_STEP = 10;
const SHAKE_CYCLE_SEC = 0.24;

export const DEFAULT_ZOOM: StageZoom = { scale: 1, originX: STAGE_W / 2 };

const computeSideX = (pos: string) => {
  if (pos === POS_LEFT) return -SIDE_POS_X;
  if (pos === POS_RIGHT) return SIDE_POS_X;
  return 0;
};

const computeZoomSide = (zoomPos: string) => {
  if (zoomPos === POS_LEFT) return 1;
  if (zoomPos === POS_RIGHT) return -1;
  return 0;
};

const computeStagePoint = (x: number, y: number) => ({ left: `${STAGE_W / 2 + x}px`, top: `${STAGE_H / 2 - y}px` });

const getAnimName = (base: string, seq: number) => `${base}-${seq % 2 ? 'a' : 'b'}`;

const isJumpSlide = (slideType: number) => slideType === CHARA_SLIDE_TYPE.IN_SKIP || slideType === CHARA_SLIDE_TYPE.OUT_SKIP;

/** NOTE: ゲームでeaseQuarticActionOutなのはIN_SLIDE・IN_ALPHAだけで、他は等速。 */
const getSlideEasing = (slideType: number) => {
  if (slideType === CHARA_SLIDE_TYPE.IN_SKIP || slideType >= CHARA_SLIDE_TYPE.OUT_SLIDE) return 'linear';
  return SLIDE_EASE_OUT;
};

export const computeZoom = ({ level, pos }: ZoomSpec): StageZoom => {
  const none = parseInt(ZOOM_NONE);
  const val = parseInt(level) || none;
  if (val <= none) return DEFAULT_ZOOM;
  return { scale: 1 + (val - 1) * ZOOM_STEP, originX: STAGE_W / 2 - CAMERA_HALF_W * computeZoomSide(pos) };
};

/** NOTE: transform-originはtransitionされず跳ぶため、translateに展開する。 */
export const getZoomLayerStyle = ({ scale, originX }: StageZoom) => {
  if (scale <= 1) return undefined;
  const tx = originX * (1 - scale);
  const ty = (STAGE_H / 2) * (1 - scale);
  return { transform: `translate(${tx}px, ${ty}px) scale(${scale})` };
};

export const getBgStyle = (bgUrl: string | null, isSceneBg: boolean) => ({
  backgroundImage: bgUrl ? `url(${bgUrl})` : undefined,
  zIndex: isSceneBg ? 2 : undefined,
});

const computeSlotPoint = (p: Pick<CharaSlot, 'charaType' | 'pos' | 'posX' | 'posY'>) => ({
  x: computeSideX(p.pos) + p.posX,
  y: (isSdCharaType(p.charaType) ? 0 : STAND_OFFSET_Y) + p.posY,
});

/** NOTE: slideの%移動を画像の原寸基準にするため、幅を内容に合わせる。 */
export const getCharaBoxStyle = (slot: CharaSlot) => {
  const { x, y } = computeSlotPoint(slot);
  return { ...computeStagePoint(x, y), transform: 'translate(-50%, -50%)' };
};

export const getCharaImageStyle = (slot: CharaSlot) => {
  const isSd = isSdCharaType(slot.charaType);
  const scale = (isSd ? (SD_SCALES[slot.charaType] ?? 1) : STAND_SCALE) * slot.size;
  const flip = slot.direction === CHARA_DIRECTION_FLIP ? -1 : 1;
  return { transform: `scale(${scale * flip}, ${scale})` };
};

export const getSlideStyle = (slot: CharaSlot, seq: number) => {
  const { slideType, slideDirection, moveOrigin } = slot.effect;
  if (slideType <= CHARA_SLIDE_TYPE.NONE) return undefined;
  const target = computeSlotPoint(slot);
  const none = { x: '0px', y: '0px' };

  let from = none;
  let to = none;
  if (slideType === CHARA_SLIDE_TYPE.MOVE) {
    if (!moveOrigin) return undefined;
    const prev = computeSlotPoint({ ...slot, ...moveOrigin });
    from = { x: `${prev.x - target.x}px`, y: `${target.y - prev.y}px` };
  } else {
    const side = slideDirection === CHARA_SLIDE_DIRECTION.LEFT ? -1 : 1;
    const off =
      slideDirection === CHARA_SLIDE_DIRECTION.CENTER
        ? { x: '0px', y: `calc(${target.y + SLIDE_OFFSCREEN_Y}px + 50%)` }
        : { x: `calc(${side * CAMERA_HALF_W - target.x}px + ${side * 50}%)`, y: '0px' };
    if (slideType >= CHARA_SLIDE_TYPE.OUT_SLIDE) to = off;
    else from = off;
  }

  return {
    '--from-x': from.x,
    '--from-y': from.y,
    '--to-x': to.x,
    '--to-y': to.y,
    '--from-opacity': slideType === CHARA_SLIDE_TYPE.IN_ALPHA ? 0 : 1,
    '--to-opacity': slideType === CHARA_SLIDE_TYPE.OUT_ALPHA ? 0 : 1,
    animation: `${getAnimName('slot-slide', seq)} ${SLIDE_SEC}s ${getSlideEasing(slideType)} both`,
  };
};

/** NOTE: ゲームのjumpTo(1, 位置, 30, 3)。移動はslideに任せ、跳ねだけを重ねる。 */
export const getJumpStyle = (slot: CharaSlot, seq: number) => {
  if (!isJumpSlide(slot.effect.slideType)) return undefined;
  return {
    '--jump-y': `${-JUMP_HEIGHT}px`,
    animation: `${getAnimName('slot-jump', seq)} ${SLIDE_SEC}s both`,
  };
};

export const getShakeStyle = ({ motionType, motionTimes }: Motion, seq: number) => {
  if (motionType <= MOTION_TYPE_NONE) return undefined;
  const isY = motionType >= MOTION_TYPE_FIRST_Y;
  const amp = SHAKE_STEP * (isY ? motionType - MOTION_TYPE_FIRST_Y + 1 : motionType - MOTION_TYPE_NONE);
  return {
    '--shake-x': `${isY ? 0 : amp}px`,
    '--shake-y': `${isY ? -amp : 0}px`,
    animation: `${getAnimName('slot-shake', seq)} ${SHAKE_CYCLE_SEC}s linear ${motionTimes > 0 ? motionTimes : 'infinite'}`,
  };
};

export const getEmoticonStyle = (slot: CharaSlot, emo: EmoticonInfo) => ({
  ...computeStagePoint(computeSideX(slot.pos) + EMOTICON_OFFSET.x + emo.posX, EMOTICON_OFFSET.y + emo.posY),
  transform: 'translate(-50%, -50%)',
});
