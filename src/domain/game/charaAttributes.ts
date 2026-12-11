import {
  mdiBoxingGlove,
  mdiBullhorn,
  mdiChartBubble,
  mdiFire,
  mdiGold,
  mdiHeart,
  mdiMagicStaff,
  mdiMoonWaningCrescent,
  mdiPineTree,
  mdiShield,
  mdiSword,
  mdiTerrain,
  mdiWeatherSunny,
} from '@mdi/js';
import type { CharaStats, Character, PlayerChara } from '@/repository/gameData/gameTypes';

export type StatKey = (typeof STAT_KEYS)[number];

export type SortTarget =
  | 'id'
  | 'rarity'
  | 'lv'
  | 'rank'
  | 'currentRarity'
  | 'overlap'
  | 'likeLv'
  | 'agi'
  | 'pos'
  | StatKey
  | 'b'
  | 'w'
  | 'h'
  | 'height'
  | 'weight'
  | 'birthDate'
  | 'releaseOrder'
  | 'acquisitionOrder';

type SortTargetItem = { key: SortTarget; label: string };

export interface AttributeIcon {
  icon: string;
  color: string;
  title: string;
}

export type StatMode = 'base' | 'current' | 'max';

export type DetailFilterFlagKey = { [K in keyof DetailFilter]: DetailFilter[K] extends boolean ? K : never }[keyof DetailFilter];
type DetailFilterFlag = { key: DetailFilterFlagKey; label: string; summaryLabel: string };

type GrowthCostSource = Pick<Character, 'max_rarity' | 'star6_cost_id' | 'star6_req_cost' | 'star6_req_awake' | 'star6_req_star6'>;
export type GrowthCost = { kind: 'unlock' | 'awake'; seiten: number; fruit: { itemId: string; count: number } | null; genten: number };
export type GrowthStock = { seiten: number; fruits: Readonly<Record<string, number>>; genten: number };

export type RarityStars = { base: number; raised: number; empty: number; current: number; max: number };

export interface DetailFilter {
  dmgType: Array<number>;
  eleType: Array<number>;
  category: Array<number>;
  rarity: Array<number>;
  currentRarity: Array<number>;
  overlap: Array<number>;
  isOnlyOverlapStory: boolean;
  isOnlyUndownloaded: boolean;
  isOnlyAcquired: boolean;
  isCollabExcluded: boolean;
  isDistributedExcluded: boolean;
  isOnlyStar6Capable: boolean;
}

export const STAT_KEYS = ['hp', 'atk', 'cri', 'def', 'res'] as const satisfies ReadonlyArray<keyof CharaStats>;

const FULTEN_GROUP = 'ふるふる転生';
const DMM_10TH_GROUP = 'DMM10周年';
const TEST_GROUP = 'test';

export const sortTargetsBasic: Array<SortTargetItem> = [
  { key: 'id', label: 'ID' },
  { key: 'releaseOrder', label: '実装順' },
  { key: 'rarity', label: 'ベース★' },
  { key: 'b', label: 'b' },
  { key: 'w', label: 'w' },
  { key: 'h', label: 'h' },
  { key: 'height', label: 'height' },
  { key: 'weight', label: 'weight' },
  { key: 'birthDate', label: 'birthDate' },
];

export const sortTargetsPlayerSpecific: Array<SortTargetItem> = [
  { key: 'acquisitionOrder', label: '入手順' },
  { key: 'lv', label: 'Lv' },
  { key: 'rank', label: 'ランク' },
  { key: 'currentRarity', label: '現在★' },
  { key: 'overlap', label: '天衣覚醒' },
  { key: 'likeLv', label: '好感度' },
];

export const sortTargetsBattleStats: Array<SortTargetItem> = [
  { key: 'hp', label: 'HP' },
  { key: 'atk', label: '攻撃力' },
  { key: 'cri', label: 'クリティカル' },
  { key: 'def', label: '物理防御力' },
  { key: 'res', label: '魔法防御力' },
  { key: 'agi', label: 'すばやさ' },
  { key: 'pos', label: 'ポジション' },
];

export const dmgTypeIcons = new Map<number, AttributeIcon>([
  [1, { icon: mdiSword, color: 'red', title: '物理' }],
  [2, { icon: mdiMagicStaff, color: 'blue', title: '魔法' }],
]);

export const categoryIcons = new Map<number, AttributeIcon>([
  [1, { icon: mdiBoxingGlove, color: 'red', title: 'アタッカー' }],
  [2, { icon: mdiBullhorn, color: 'orange', title: 'サポーター' }],
  [3, { icon: mdiHeart, color: 'green', title: 'ヒーラー' }],
  [4, { icon: mdiShield, color: 'blue', title: 'タンク' }],
]);

export const eleTypeIcons = new Map<number, AttributeIcon>([
  [1, { icon: mdiWeatherSunny, color: 'white', title: '日' }],
  [2, { icon: mdiMoonWaningCrescent, color: 'purple', title: '月' }],
  [3, { icon: mdiFire, color: 'red', title: '火' }],
  [4, { icon: mdiChartBubble, color: 'blue', title: '水' }],
  [5, { icon: mdiPineTree, color: 'green', title: '木' }],
  [6, { icon: mdiGold, color: 'amber', title: '金' }],
  [7, { icon: mdiTerrain, color: 'amber-darken-2', title: '土' }],
]);

export const overlapChars = ['○', '◔', '◑', '◕', '⬤'];

const AWAKE_SEITEN_COSTS: ReadonlyArray<number> = [30, 80, 110, 150];
const UNLOCK_SEITEN_COST = 145;
const SEITEN_ONLY_MAX_RARITY = AWAKE_SEITEN_COSTS.length + 1;

// NOTE: 好感度Lvごとに、次のLvまでに要るEXP。
export const KIZUNA_EXP: ReadonlyArray<number> = [180, 250, 360, 510, 710, 950, 1240];
export const LIKE_LV_MAX = KIZUNA_EXP.length + 1;

export const statModeLabels: Array<{ value: StatMode; label: string }> = [
  { value: 'base', label: 'ベース' },
  { value: 'current', label: '現在値' },
  { value: 'max', label: '最大育成' },
];
const DEFAULT_STAT_MODE: StatMode = 'base';

const COLLAB_GROUPS = [DMM_10TH_GROUP, FULTEN_GROUP];

const DISTRIBUTED_RARITY = 1;
const LAUNCH_ONE_STAR_CHARA_IDS: ReadonlySet<string> = new Set([
  '001IUX',
  '002HVR',
  '003BOS',
  '023VAI',
  '026SWV',
  '027EBQ',
  '032IHC',
  '034ICX',
  '036LLU',
  '037FZR',
  '042OOG',
  '047CJQ',
]);
const GACHA_ONE_STAR_GROUPS: ReadonlyArray<string> = [FULTEN_GROUP];

export const isStatKey = (key: string): key is StatKey => (STAT_KEYS as ReadonlyArray<string>).includes(key);

export const resolveSortTarget = (key: string | undefined): SortTarget =>
  [...sortTargetsBasic, ...sortTargetsPlayerSpecific, ...sortTargetsBattleStats].find((x) => x.key === key)?.key ?? 'id';

export const resolveStatMode = (value: string | undefined): StatMode => statModeLabels.find((m) => m.value === value)?.value ?? DEFAULT_STAT_MODE;

export const createDefaultDetailFilter = (): DetailFilter => ({
  dmgType: [],
  eleType: [],
  category: [],
  rarity: [],
  currentRarity: [],
  overlap: [],
  isOnlyOverlapStory: false,
  isOnlyUndownloaded: false,
  isOnlyAcquired: false,
  isCollabExcluded: false,
  isDistributedExcluded: false,
  isOnlyStar6Capable: false,
});

export const detailFilterFlags: ReadonlyArray<DetailFilterFlag> = [
  { key: 'isOnlyUndownloaded', label: '未ダウンロード', summaryLabel: '未DL' },
  { key: 'isOnlyAcquired', label: '所持済み', summaryLabel: '所持済み' },
  { key: 'isCollabExcluded', label: 'コラボ・限定除外', summaryLabel: 'コラボ除外' },
  { key: 'isDistributedExcluded', label: '配布除外', summaryLabel: '配布除外' },
  { key: 'isOnlyOverlapStory', label: '天衣覚醒エピソードあり', summaryLabel: '天衣EP' },
  { key: 'isOnlyStar6Capable', label: '★6上限', summaryLabel: '★6上限' },
];

export const canAwakeBeyondSeiten = (maxRarity: number): boolean => maxRarity > SEITEN_ONLY_MAX_RARITY;

export const getNextGrowthCost = (chara: GrowthCostSource, player: Pick<PlayerChara, 'rarity'> | undefined): GrowthCost | null => {
  if (!player) return { kind: 'unlock', seiten: UNLOCK_SEITEN_COST, fruit: null, genten: 0 };
  if (player.rarity >= chara.max_rarity) return null;
  const seiten = AWAKE_SEITEN_COSTS[player.rarity - 1];
  if (seiten !== undefined) return { kind: 'awake', seiten, fruit: null, genten: 0 };
  return {
    kind: 'awake',
    seiten: chara.star6_req_awake,
    fruit: { itemId: chara.star6_cost_id, count: chara.star6_req_cost },
    genten: chara.star6_req_star6,
  };
};

export const isGrowthCostCovered = (cost: GrowthCost, stock: GrowthStock): boolean =>
  stock.seiten >= cost.seiten && stock.genten >= cost.genten && (!cost.fruit || (stock.fruits[cost.fruit.itemId] ?? 0) >= cost.fruit.count);

export const buildRarityStars = (base: number, playerRarity: number | undefined, max: number): RarityStars => {
  const current = Math.max(playerRarity ?? base, base);
  return { base, raised: current - base, empty: Math.max(max - current, 0), current, max };
};

export const isCollabGroup = (group: string): boolean => group.includes('コラボ') || COLLAB_GROUPS.includes(group);

export const isFultenGroup = (group: string): boolean => group === FULTEN_GROUP;

export const isTestGroup = (group: string): boolean => group === TEST_GROUP;

export const isDistributedChara = (chara: Pick<Character, 'chara_id' | 'rarity' | 'profile'>): boolean =>
  chara.rarity === DISTRIBUTED_RARITY && !LAUNCH_ONE_STAR_CHARA_IDS.has(chara.chara_id) && !GACHA_ONE_STAR_GROUPS.includes(chara.profile.group);

export const getBattleTypeText = (dmgType: number, eleType: number, category: number): string => {
  const dmg = dmgTypeIcons.get(dmgType)?.title ?? '？？？';
  const ele = eleTypeIcons.get(eleType)?.title ?? '？？？';
  const cat = categoryIcons.get(category)?.title ?? '？？？';
  return `【${dmg}】${ele}属性${cat}`;
};
