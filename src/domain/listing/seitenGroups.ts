import type {
  Character,
  BattleMain,
  BattleEvent,
  BattleLimited,
  BattleStage,
  BattleDungeon,
  EventInfo,
  PlayerChara,
  StoryTab,
} from '@/repository/gameData/gameTypes';
import { buildRarityStars, getNextGrowthCost, isGrowthCostCovered, type GrowthCost, type RarityStars } from '@/domain/game/charaAttributes';

type GroupMeta = { src: StoryTab; key: string; name: string; start?: number; end?: number };
type GroupUnit = GroupMeta & { stages: Array<BattleStage> };

export type SeitenStatus = 'open' | 'upcoming' | 'permanent' | 'ended';
type SeitenChara = {
  charaId: string;
  name: string;
  stars: RarityStars | null;
  ownedSeiten: number;
  cost: GrowthCost;
  isCostCovered: boolean;
  stages: Array<string>;
};
export type SeitenGroup = { key: string; src: StoryTab; name: string; start?: number; end?: number; charas: Array<SeitenChara> };

type SeitenInput = {
  battleMain?: BattleMain;
  battleEvent?: BattleEvent;
  battleLimited?: BattleLimited;
  eventInfo?: EventInfo;
  charaData: Record<string, Character>;
  player: Record<string, PlayerChara>;
  owned: { seiten: Record<string, number>; fruits: Record<string, number>; genten: Record<string, number> };
};

type CharaDraft = Omit<SeitenChara, 'stages'> & { stages: Set<string> };

// NOTE: type5（聖典）はawakeかreward[]に入る（clear_rewardのtype5は初回ボーナスで対象外）。awake.id/reward.id = 対象キャラID。
const SEITEN_TYPE = 5;

export const SEITEN_SOURCE_LABELS: Readonly<Record<StoryTab, string>> = { main: 'メイン', event: 'イベント', limited: '外伝/限定' };

export const SEITEN_STATUS_CHIPS: Readonly<Partial<Record<SeitenStatus, { label: string; color: string }>>> = {
  open: { label: '開催中', color: 'success' },
  upcoming: { label: '予定', color: 'info' },
};

export const SEITEN_COST_LABELS: Readonly<Record<GrowthCost['kind'], { ready: string; need: string }>> = {
  unlock: { ready: '開放可', need: '開放に必要' },
  awake: { ready: '覚醒可', need: '次の覚醒に必要' },
};

const buildStageGroupMap = (dungeons: Record<string, BattleDungeon> | undefined, keyPrefix: string, src: StoryTab): Map<string, GroupMeta> => {
  const map = new Map<string, GroupMeta>();
  for (const [dungeonId, d] of Object.entries(dungeons ?? {})) {
    const meta: GroupMeta = { src, key: `${keyPrefix}:${dungeonId}`, name: d.name, start: d.limit?.start_time, end: d.limit?.end_time };
    for (const mode of Object.values(d.data ?? {})) {
      for (const sid of mode.stages_list ?? []) map.set(sid, meta);
    }
  }
  return map;
};

const collectGroups = (main?: BattleMain, event?: BattleEvent, limited?: BattleLimited, eventInfo?: EventInfo): Array<GroupUnit> => {
  const byKey = new Map<string, GroupUnit>();
  const add = (meta: GroupMeta, st: BattleStage) => {
    let g = byKey.get(meta.key);
    if (!g) {
      g = { ...meta, stages: [] };
      byKey.set(meta.key, g);
    }
    g.stages.push(st);
  };

  // NOTE: マスタは現行ダンジョンしか返さず、どのダンジョンにも属さないステージはゲーム内で到達できない。
  const mainGroups = buildStageGroupMap(main?.dungeons, 'main', 'main');
  for (const [sid, st] of Object.entries(main?.stages ?? {})) {
    const meta = mainGroups.get(sid);
    if (meta) add(meta, st);
  }

  for (const [evId, node] of Object.entries(event ?? {})) {
    const e = eventInfo?.[evId];
    const meta: GroupMeta = { src: 'event', key: evId, name: e?.name ?? evId, start: e?.start_time, end: e?.change_time || e?.end_time };
    for (const st of Object.values(node.stages ?? {})) add(meta, st);
  }

  for (const [cId, node] of Object.entries(limited ?? {})) {
    const limitedGroups = buildStageGroupMap(node.dungeons, cId, 'limited');
    for (const [sid, st] of Object.entries(node.stages)) {
      const meta = limitedGroups.get(sid);
      if (meta) add(meta, st);
    }
  }

  return [...byKey.values()];
};

export const judgeAvailability = (nowSec: number, start?: number, end?: number): SeitenStatus => {
  if (end == null) return 'permanent';
  if (start != null && nowSec < start) return 'upcoming';
  if (nowSec > end) return 'ended';
  return 'open';
};

const getStageBase = (name: string) => name.replace(/[0-9０-９]+$/, '').trim();

const listSeitenCharaIds = (st: BattleStage): Set<string> => {
  const charaIds = new Set<string>();
  if (st.awake?.type === SEITEN_TYPE && st.awake.id) charaIds.add(st.awake.id);
  for (const r of st.reward ?? []) if (r.type === SEITEN_TYPE && r.id) charaIds.add(r.id);
  return charaIds;
};

// NOTE: マスターに無いキャラ（実装前に報酬だけ載ったもの）と、これ以上育成できないキャラは外す。
const buildCharaDraft = (charaId: string, { charaData, player, owned }: SeitenInput): CharaDraft | null => {
  const chara = charaData[charaId];
  if (!chara) return null;
  const pc = player[charaId];
  const cost = getNextGrowthCost(chara, pc);
  if (!cost) return null;
  const ownedSeiten = owned.seiten[charaId] ?? 0;
  let stars: RarityStars | null = null;
  if (pc) stars = buildRarityStars(chara.rarity, pc.rarity, chara.max_rarity);
  return {
    charaId,
    name: chara.name,
    stars,
    ownedSeiten,
    cost,
    isCostCovered: isGrowthCostCovered(cost, { seiten: ownedSeiten, fruits: owned.fruits, genten: owned.genten[charaId] ?? 0 }),
    stages: new Set(),
  };
};

const getSeitenShortage = (c: SeitenChara): number => Math.max(0, c.cost.seiten - c.ownedSeiten);

const buildGroup = (g: GroupUnit, input: SeitenInput): SeitenGroup | null => {
  const charaMap = new Map<string, CharaDraft | null>();
  for (const st of g.stages) {
    for (const charaId of listSeitenCharaIds(st)) {
      if (!charaMap.has(charaId)) charaMap.set(charaId, buildCharaDraft(charaId, input));
      charaMap.get(charaId)?.stages.add(getStageBase(st.name));
    }
  }
  const charas: Array<SeitenChara> = [...charaMap.values()]
    .flatMap((c) => {
      if (!c) return [];
      return [{ ...c, stages: [...c.stages] }];
    })
    .sort((a, b) => getSeitenShortage(a) - getSeitenShortage(b) || a.name.localeCompare(b.name));
  if (charas.length === 0) return null;
  return { key: g.key, src: g.src, name: g.name, start: g.start, end: g.end, charas };
};

export const buildSeitenGroups = (input: SeitenInput): Array<SeitenGroup> =>
  collectGroups(input.battleMain, input.battleEvent, input.battleLimited, input.eventInfo)
    .map((g) => buildGroup(g, input))
    .filter((d): d is SeitenGroup => d !== null)
    .sort((a, b) => (a.end ?? Infinity) - (b.end ?? Infinity) || a.name.localeCompare(b.name));
