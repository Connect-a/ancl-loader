import { GAME_API_METHODS, type RequestCircuit } from '@/repository/gameServer/serverClient';
import { updateInitData } from '@/repository/gameData/gameFields';
import { createMainProgress, isCharaStoryOpen, parseSectionProgress } from '@/domain/game/unlockState';
import {
  BATTLE_DIFFICULTIES,
  toRecord,
  type AllStories,
  type BattleProgress,
  type BattleProgressByDifficulty,
  type BattleStoryOpen,
  type InitData,
  type PlayerData,
  type Story,
} from '@/repository/gameData/gameTypes';
import type { ContentKind } from '@/repository/home/homeLayout';

export type UnlockKind = Exclude<ContentKind, 'asmr'> | 'limited';

export type UnlockGroup = {
  kind: UnlockKind;
  id: string;
  name: string;
  stories: Array<Story>;
  read: number;
  candidates: Array<Story>;
};

type UnlockQueueItem = { group: UnlockGroup; story: Story };

type PlayerSnapshot = { crystal?: number; story?: Partial<PlayerData['story']> };
type MarkReadDiff = { before?: PlayerSnapshot; after?: PlayerSnapshot };
type MarkReadResult = { result?: { diff?: MarkReadDiff } };

type SectionKind = 'event' | 'limited';
type SectionSource = {
  getProgress: (pd: PlayerData) => Record<string, string>;
  isCleared: (open: BattleStoryOpen, pd: PlayerData) => boolean;
};

export const KIND_LABEL: Readonly<Record<UnlockKind, string>> = { chara: 'キャラ', main: 'メイン', event: 'イベント', limited: '限定' };

const isCleared = (prog: BattleProgress | undefined, open: BattleStoryOpen): boolean => {
  const status = toRecord(prog?.clear_status)[`lv${open.du_lv}`] ?? '';
  const star = status.charAt(2 * (open.st_lv - 1));
  return (Number.parseInt(star, 10) || 0) > 0;
};

const getDifficultyProgress = (prog: BattleProgressByDifficulty | undefined, open: BattleStoryOpen): BattleProgress | undefined => {
  const key = BATTLE_DIFFICULTIES[open.difficulty - 1];
  if (!key) return undefined;
  return prog?.[key];
};

const isEventCleared = (open: BattleStoryOpen, battleEvent: PlayerData['battle_event']): boolean =>
  Object.values(battleEvent ?? {}).some(
    (e) => e.category === open.category && e.du_lv === open.du_lv && isCleared(getDifficultyProgress(e, open), open),
  );

const isLimitedCleared = (open: BattleStoryOpen, battleLimited: PlayerData['battle_limited']): boolean => {
  const container = battleLimited?.[`c${open.category}`];
  return !!container && container.du_lv === open.du_lv && isCleared(container, open);
};

const isMainCleared = (open: BattleStoryOpen, battleMain: PlayerData['battle_main']): boolean => {
  const d = getDifficultyProgress(battleMain, open);
  return !!d && (d.du_lv > open.du_lv || (d.du_lv === open.du_lv && d.st_lv > open.st_lv));
};

const SECTION_SOURCES: Readonly<Record<SectionKind, SectionSource>> = {
  event: { getProgress: (pd) => pd.story.event, isCleared: (open, pd) => isEventCleared(open, pd.battle_event) },
  limited: { getProgress: (pd) => pd.story.limited, isCleared: (open, pd) => isLimitedCleared(open, pd.battle_limited) },
};

const sortByOrder = <S extends Story>(list: ReadonlyArray<S>): Array<S> => [...list].sort((a, b) => a.order - b.order);

const takeContiguous = <S extends Story>(stories: ReadonlyArray<S>, read: number, isUnlocked: (s: S) => boolean): Array<S> => {
  const out = new Array<S>();
  for (const s of stories) {
    if (s.order <= read) continue;
    if (!isUnlocked(s)) break;
    out.push(s);
  }
  return out;
};

const buildChara = (stories: AllStories, pd: PlayerData, charaNames: ReadonlyMap<string, string>): Array<UnlockGroup> =>
  Object.entries(stories.chara?.story ?? {}).flatMap(([charaId, list]) => {
    const player = pd.chara[charaId];
    if (!player) return [];
    const ordered = sortByOrder(list);
    const read = pd.story.chara[charaId] ?? 0;
    return {
      kind: 'chara',
      id: charaId,
      name: charaNames.get(charaId) ?? charaId,
      stories: ordered,
      read,
      candidates: takeContiguous(ordered, read, (s) => isCharaStoryOpen(s.open, player)),
    };
  });

const buildSections = (kind: SectionKind, stories: AllStories, pd: PlayerData): Array<UnlockGroup> => {
  const src = stories[kind];
  const source = SECTION_SOURCES[kind];
  const progress = source.getProgress(pd);

  return Object.entries(src?.story ?? {}).map(([sectionId, list]) => {
    const { opened, read } = parseSectionProgress(progress[sectionId]);
    const ordered = sortByOrder(list);
    return {
      kind,
      id: sectionId,
      name: src?.section?.[sectionId]?.name ?? sectionId,
      stories: ordered,
      read,
      candidates: takeContiguous(ordered, read, (s) => opened >= s.order || source.isCleared(s.open, pd)),
    };
  });
};

const buildMain = (stories: AllStories, pd: PlayerData): Array<UnlockGroup> => {
  const sections = stories.main?.section ?? {};
  const { getOrder, getReadCount } = createMainProgress(sections, pd.story.main ?? {});

  const groups = new Array<UnlockGroup>();
  for (const [sectionId, list] of Object.entries(stories.main?.story ?? {}).sort(([a], [b]) => getOrder(a) - getOrder(b))) {
    const ordered = sortByOrder(list);
    const read = getReadCount(sectionId, ordered.length);
    const candidates = takeContiguous(ordered, read, (s) => isMainCleared(s.open, pd.battle_main));
    groups.push({ kind: 'main', id: sectionId, name: sections[sectionId]?.name ?? sectionId, stories: ordered, read, candidates });
    if (read + candidates.length < ordered.length) break;
  }
  return groups;
};

export const buildUnlockGroups = (
  stories: AllStories | undefined,
  initData: InitData | undefined,
  charaNames: ReadonlyMap<string, string>,
): Array<UnlockGroup> => {
  const pd = initData?.result.player_data;
  if (!stories || !pd) return [];
  return [
    ...buildChara(stories, pd, charaNames),
    ...buildMain(stories, pd),
    ...buildSections('event', stories, pd),
    ...buildSections('limited', stories, pd),
  ];
};

export const countStories = (groups: ReadonlyArray<UnlockGroup>): number => groups.reduce((n, g) => n + g.candidates.length, 0);

export const buildUnlockQueue = (groups: ReadonlyArray<UnlockGroup>): Array<UnlockQueueItem> =>
  groups.flatMap((group) => group.candidates.map((story) => ({ group, story })));

export const getUnlockGroupKey = ({ group }: UnlockQueueItem): string => `${group.kind}:${group.id}`;

export const formatUnlockLabel = ({ group, story }: UnlockQueueItem): string =>
  `${KIND_LABEL[group.kind]} ${group.name} ${group.stories.length}話中${story.order}話目「${story.name}」`;

const computeCrystalGain = (diff: MarkReadDiff | undefined): number => {
  const before = diff?.before?.crystal;
  const after = diff?.after?.crystal;
  if (typeof before !== 'number' || typeof after !== 'number') return 0;
  return after - before;
};

export const unlockStory = async (story: Story, circuit: RequestCircuit): Promise<{ crystal: number }> => {
  const readRes = await circuit.callApi<MarkReadResult>(GAME_API_METHODS.execMarkRead, { st_id: story.st_id });
  const diff = readRes.result?.diff;
  const storyAfter = diff?.after?.story;
  if (storyAfter) {
    await updateInitData(({ result: { player_data: pd } }) => {
      pd.story = { ...pd.story, ...storyAfter };
    });
  }
  return { crystal: computeCrystalGain(diff) };
};
