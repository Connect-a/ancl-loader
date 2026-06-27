import { GAME_API_METHODS, type RequestCircuit } from '@/repository/gameServer/serverClient';
import { updateInitData } from '@/repository/gameData/gameFields';
import type { InitData, PlayerData } from '@/repository/gameData/gameTypes';
import { KIZUNA_EXP, LIKE_LV_MAX } from '@/domain/game/charaAttributes';

type LikeTarget = {
  charaId: string;
  name: string;
  rarity: number;
  likeLv: number;
  likeExp: number;
  cap: number;
};

export type GiftId = keyof typeof GIFTS;
type GiftCounts = Record<GiftId, number>;

type LikeStep = { fromLv: number; toLv: number; likeExp: number; items: Partial<GiftCounts> };
type LikePlan = { steps: Array<LikeStep>; used: GiftCounts; shortage: number };

type LikeTargetPlan = { target: LikeTarget; plan: LikePlan };
type LikeQueueItem = { target: LikeTarget; step: LikeStep };

type LikeProgress = { chara?: { like_lv: number; like_exp: number }; items_gift?: Record<string, number> };
type SetLikeResult = { result?: { diff?: { after?: LikeProgress } } };

const GIFTS = {
  p1: { label: 'ギフト小', exp: 10 },
  p2: { label: 'ギフト中', exp: 20 },
  p3: { label: 'ギフト大', exp: 30 },
} as const;

export const GIFT_IDS = Object.keys(GIFTS) as Array<GiftId>;

const LOW_RARITY_LIKE_CAP = 4;

export const getGiftLabel = (id: GiftId): string => GIFTS[id].label;
const getGiftUnitExp = (id: GiftId): number => GIFTS[id].exp;

const getLikeCap = (rarity: number): number => {
  if (rarity <= 2) return LOW_RARITY_LIKE_CAP;
  return LIKE_LV_MAX;
};

export const buildLikeTargets = (initData: InitData | undefined, charaNames: ReadonlyMap<string, string>): Array<LikeTarget> => {
  const chara = initData?.result.player_data.chara ?? {};
  return Object.values(chara)
    .map((c) => ({
      charaId: c.chara_id,
      name: charaNames.get(c.chara_id) ?? c.chara_id,
      rarity: c.rarity,
      likeLv: c.like_lv,
      likeExp: c.like_exp,
      cap: getLikeCap(c.rarity),
    }))
    .filter((t) => t.likeLv < t.cap);
};

export const getGiftCounts = (pd: PlayerData | undefined): GiftCounts => ({
  p1: pd?.items_gift?.p1 ?? 0,
  p2: pd?.items_gift?.p2 ?? 0,
  p3: pd?.items_gift?.p3 ?? 0,
});

const diffCounts = (before: GiftCounts, after: GiftCounts): GiftCounts => ({
  p1: before.p1 - after.p1,
  p2: before.p2 - after.p2,
  p3: before.p3 - after.p3,
});

const computeGiftExp = (items: Partial<GiftCounts>, ids: ReadonlyArray<GiftId> = GIFT_IDS): number =>
  ids.reduce((sum, id) => sum + (items[id] ?? 0) * getGiftUnitExp(id), 0);

/** NOTE: 超過EXPは次のLvへ持ち越せるが、最終Lvの超過は捨てられる。 */
const computeSpend = (need: number, usable: ReadonlyArray<GiftId>, left: GiftCounts, isLastLv: boolean): Partial<GiftCounts> => {
  const items: Partial<GiftCounts> = {};
  let remaining = need;
  const take = (id: GiftId, count: number) => {
    const n = Math.min(left[id], count);
    if (n <= 0) return;
    items[id] = (items[id] ?? 0) + n;
    left[id] -= n;
    remaining -= n * getGiftUnitExp(id);
  };

  if (!isLastLv) {
    for (const id of usable) take(id, Math.ceil(remaining / getGiftUnitExp(id)));
    return items;
  }
  for (const id of usable) take(id, Math.floor(remaining / getGiftUnitExp(id)));
  const bySmallest = [...usable].sort((a, b) => getGiftUnitExp(a) - getGiftUnitExp(b));
  for (const id of bySmallest) {
    if (remaining > 0) take(id, Math.ceil(remaining / getGiftUnitExp(id)));
  }
  return items;
};

export const planLikeUp = (target: LikeTarget, usable: ReadonlyArray<GiftId>, owned: GiftCounts): LikePlan => {
  const left = { ...owned };
  const steps = new Array<LikeStep>();
  let exp = target.likeExp;
  for (let lv = target.likeLv; lv < target.cap; lv++) {
    const levelExp = KIZUNA_EXP[lv - 1]!;
    const need = levelExp - exp;
    const available = computeGiftExp(left, usable);
    if (available < need) return { steps, used: diffCounts(owned, left), shortage: need - available };

    const toLv = lv + 1;
    const isCap = toLv >= target.cap;
    const items = computeSpend(need, usable, left, isCap);
    const carry = exp + computeGiftExp(items) - levelExp;
    steps.push({ fromLv: lv, toLv, likeExp: isCap ? 0 : carry, items });
    exp = carry;
  }
  return { steps, used: diffCounts(owned, left), shortage: 0 };
};

export const formatTargetLabel = (t: LikeTarget): string => `${t.name} ★${t.rarity} ♥${t.likeLv}/${t.cap}`;

export const formatItemLabel = (items: Partial<GiftCounts>): string =>
  GIFT_IDS.filter((id) => items[id])
    .map((id) => `${getGiftLabel(id)}×${items[id]}`)
    .join(' ');

export const formatStepLabel = ({ target, step }: LikeQueueItem): string =>
  `${target.name} Lv${step.fromLv}→${step.toLv}（${formatItemLabel(step.items)}）`;

export const buildLikeQueue = (plans: ReadonlyArray<LikeTargetPlan>): Array<LikeQueueItem> =>
  plans.flatMap(({ target, plan }) => plan.steps.map((step) => ({ target, step })));

export const executeLikeStep = async (charaId: string, step: LikeStep, circuit: RequestCircuit): Promise<void> => {
  const res = await circuit.callApi<SetLikeResult>(GAME_API_METHODS.setLike, {
    chara_id: charaId,
    like_lv: step.toLv,
    like_exp: step.likeExp,
    items_gift: step.items,
  });
  const after = res.result?.diff?.after;
  const charaAfter = after?.chara;
  if (!charaAfter || charaAfter.like_lv !== step.toLv) throw new Error('好感度の更新結果が想定と一致しませんでした');
  const giftsAfter = after?.items_gift;
  await updateInitData(({ result: { player_data: pd } }) => {
    const chara = pd.chara[charaId];
    if (chara) {
      chara.like_lv = charaAfter.like_lv;
      chara.like_exp = charaAfter.like_exp;
    }
    if (giftsAfter) pd.items_gift = { ...pd.items_gift, ...giftsAfter };
  });
};
