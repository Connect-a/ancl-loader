import type { GameFieldsLoader } from '@/repository/gameData/gameFields';
import {
  loadAdditionalRecords,
  type AdditionalRecord,
  type RejectionRecord,
  type ResolvableKind,
  type StoryRecord,
  type VoiceRecord,
} from '@/repository/gameData/additionalData';
import type {
  AllStories,
  AsmrSection,
  BattleEvent,
  CharaStoryOpen,
  InitData,
  PlayerChara,
  Sections,
  SpecificVoice,
  Stories,
  Story,
  Voice,
} from '@/repository/gameData/gameTypes';
import { LIKE_LV_MAX } from '@/domain/game/charaAttributes';
import eventSectionMapJson from '@/repository/data/eventSectionMap.json';

export type EnabledStidMap = ReadonlyMap<number, Story>;

export type ResolvedIdMap = ReadonlyMap<number, string>;

type Rejections = {
  getProgress: (parentId: string) => string;
  isRejected: (localId: number, parentId: string) => boolean;
};

export type AskRule = {
  parentId: string;
  progress: string;
  isUnlocked: (localId: number) => boolean;
  isRejected: (localId: number) => boolean;
};

type StoryUnlocks = { enabledStidMap: EnabledStidMap; rejections: Rejections };

export type CharaUnlocks = StoryUnlocks & {
  stories?: AllStories;
  specificVoice: Array<SpecificVoice>;
};

export type SectionUnlocks = StoryUnlocks & {
  sections: Sections;
  storyList: Stories;
};

type EventSectionUnlocks = SectionUnlocks & { sectionEventIdMap: ReadonlyMap<string, string> };

type AsmrUnlocks = {
  voice?: Voice;
  enabledSectionIds: ReadonlySet<string>;
  rejections: Rejections;
};

type CharaGrowth = Pick<PlayerChara, 'like_lv' | 'rarity' | 'overlap'>;

const PAY_MONEY = 4;

const getLikeCap = (player: CharaGrowth): number => {
  if (player.like_lv < LIKE_LV_MAX) return player.like_lv;
  return player.like_lv + player.overlap;
};

export const isCharaStoryOpen = (open: CharaStoryOpen, player: CharaGrowth): boolean => {
  const isLessLike = open.like > getLikeCap(player);
  const isLessRarity = (open.rarity > 0 && player.rarity < open.rarity) || (open.overlap > 0 && player.overlap < open.overlap);
  return !isLessLike && !isLessRarity;
};

export const hasOverlapCondition = (open: CharaStoryOpen): boolean => open.like > LIKE_LV_MAX;

export const getAsmrPriceYen = (section: AsmrSection): number | null => {
  if (section.pay.type !== PAY_MONEY || section.pay.data.num <= 0) return null;
  return section.pay.data.num;
};

export const isFreeAsmr = (section: AsmrSection): boolean => section.pay.data.num === 0;

export const parseSectionProgress = (raw: string | undefined): { opened: number; read: number } => {
  const [opened = 0, read = 0] = (raw ?? '').split('-').map((x) => Number.parseInt(x, 10) || 0);
  return { opened, read };
};

export const createMainProgress = (sections: Sections, openedMain: Record<string, number>) => {
  const getOrder = (sectionId: string) => sections[sectionId]?.order ?? Number.MAX_SAFE_INTEGER;
  const [currentSectionId, currentRead = 0] = Object.entries(openedMain)[0] ?? [];
  const currentOrder = currentSectionId === undefined ? -1 : getOrder(currentSectionId);
  const getReadCount = (sectionId: string, storyCount: number): number => {
    const order = getOrder(sectionId);
    if (order < currentOrder) return storyCount;
    if (order === currentOrder) return currentRead;
    return 0;
  };
  return { getOrder, getReadCount };
};

const toVoiceRecords = (records: ReadonlyArray<AdditionalRecord>): Array<VoiceRecord> => records.filter((x): x is VoiceRecord => x.type === 'voice');

export const toStoryIdMap = (records: ReadonlyArray<AdditionalRecord>): Map<number, string> =>
  new Map(records.filter((x): x is StoryRecord => x.type === 'story').map((x) => [x.stid, x.storyId]));

export const toChapterIdMap = (records: ReadonlyArray<AdditionalRecord>): Map<number, string> =>
  new Map(toVoiceRecords(records).map((x) => [x.chId, x.chapterId]));

const toVoiceSectionIds = (records: ReadonlyArray<AdditionalRecord>): Array<string> => toVoiceRecords(records).map((x) => x.sectionId);

const buildRejections = (
  records: ReadonlyArray<AdditionalRecord>,
  kind: ResolvableKind,
  knownIds: ResolvedIdMap,
  getProgress: (parentId: string) => string,
): Rejections => {
  const progressAtRejection = new Map(
    records
      .filter((x): x is RejectionRecord => x.type === 'rejected' && x.kind === kind && !knownIds.has(x.localId))
      .map((x) => [x.localId, x.progress]),
  );
  return { getProgress, isRejected: (localId, parentId) => progressAtRejection.get(localId) === getProgress(parentId) };
};

const toStidEntries = (stories: ReadonlyArray<Story>): Array<[number, Story]> => stories.map((s) => [s.st_id, s]);

const buildCharaEnabledStidMap = (
  stories: AllStories | undefined,
  initData: InitData | undefined,
  knownStoryIds: ResolvedIdMap,
): Map<number, Story> => {
  if (!stories || !initData) return new Map();
  const charaProgress = initData.result.player_data.story.chara;
  return new Map(
    Object.entries(stories.chara?.story ?? {}).flatMap(([charaId, charaStories]) => {
      const read = charaProgress[charaId] ?? 0;
      return toStidEntries(charaStories.filter((s) => knownStoryIds.has(s.st_id) || (read > 0 && s.order <= read)));
    }),
  );
};

const buildEventEnabledStidMap = (storyList: Stories, sectionOpened: Record<string, string>, knownStoryIds: ResolvedIdMap): Map<number, Story> =>
  new Map(
    Object.entries(storyList).flatMap(([sectionId, stories]) => {
      const { read } = parseSectionProgress(sectionOpened[sectionId]);
      return toStidEntries(stories.filter((s) => knownStoryIds.has(s.st_id) || s.order <= read));
    }),
  );

const buildMainEnabledStidMap = (mainStory: Stories, sections: Sections, openedMain: Record<string, number>): Map<number, Story> => {
  const { getReadCount } = createMainProgress(sections, openedMain);
  return new Map(
    Object.entries(mainStory).flatMap(([sectionId, stories]) => {
      const read = getReadCount(sectionId, stories.length);
      return toStidEntries(stories.filter((s) => s.order <= read));
    }),
  );
};

const buildSectionEventIdMap = (battleEvent: BattleEvent | undefined): Map<string, string> => {
  const map = new Map<string, string>(Object.entries(eventSectionMapJson));
  for (const v of Object.values(battleEvent ?? {})) {
    const firstDungeon = Object.values(v.dungeons)[0];
    if (firstDungeon) map.set(firstDungeon.story_section, v.event_id);
  }
  return map;
};

export const buildCharaUnlocks = (
  stories: AllStories | undefined,
  initData: InitData | undefined,
  records: ReadonlyArray<AdditionalRecord>,
): StoryUnlocks => {
  const knownStoryIds = toStoryIdMap(records);
  const charaProgress = initData?.result.player_data.story.chara ?? {};
  return {
    enabledStidMap: buildCharaEnabledStidMap(stories, initData, knownStoryIds),
    rejections: buildRejections(records, 'story', knownStoryIds, (charaId) => String(charaProgress[charaId] ?? 0)),
  };
};

export const buildEventSectionUnlocks = (
  stories: AllStories | undefined,
  initData: InitData | undefined,
  battleEvent: BattleEvent | undefined,
  records: ReadonlyArray<AdditionalRecord>,
): EventSectionUnlocks => {
  const knownStoryIds = toStoryIdMap(records);
  const storyList: Stories = { ...stories?.event.story, ...stories?.limited.story };
  const sectionOpened: Record<string, string> = { ...initData?.result.player_data.story.event, ...initData?.result.player_data.story.limited };
  return {
    sections: { ...stories?.event.section, ...stories?.limited.section },
    storyList,
    enabledStidMap: buildEventEnabledStidMap(storyList, sectionOpened, knownStoryIds),
    rejections: buildRejections(records, 'story', knownStoryIds, (sectionId) => sectionOpened[sectionId] ?? ''),
    sectionEventIdMap: buildSectionEventIdMap(battleEvent),
  };
};

export const buildMainSectionUnlocks = (
  stories: AllStories | undefined,
  initData: InitData | undefined,
  records: ReadonlyArray<AdditionalRecord>,
): SectionUnlocks => {
  const knownStoryIds = toStoryIdMap(records);
  const sections = stories?.main.section ?? {};
  const storyList = stories?.main.story ?? {};
  const openedMain = initData?.result.player_data.story.main ?? {};
  const mainProgress = JSON.stringify(openedMain);
  return {
    sections,
    storyList,
    enabledStidMap: buildMainEnabledStidMap(storyList, sections, openedMain),
    rejections: buildRejections(records, 'story', knownStoryIds, () => mainProgress),
  };
};

export const buildAsmrUnlocks = (voice: Voice | undefined, initData: InitData | undefined, records: ReadonlyArray<AdditionalRecord>): AsmrUnlocks => {
  const freeSectionIds = Object.values(voice?.all.section ?? {})
    .filter(isFreeAsmr)
    .map((v) => v.section_id);
  const ownedSectionIds = new Set(initData?.result.player_data.voice);
  return {
    voice,
    enabledSectionIds: new Set([...ownedSectionIds, ...toVoiceSectionIds(records), ...freeSectionIds]),
    rejections: buildRejections(records, 'voice', toChapterIdMap(records), (sectionId) => String(ownedSectionIds.has(sectionId))),
  };
};

const createAskRule = (parentId: string, rejections: Rejections, isUnlocked: (localId: number) => boolean): AskRule => ({
  parentId,
  progress: rejections.getProgress(parentId),
  isUnlocked,
  isRejected: (localId) => rejections.isRejected(localId, parentId),
});

export const isAskable = (rule: AskRule, localId: number, isRetryingRejected = false): boolean =>
  rule.isUnlocked(localId) && (isRetryingRejected || !rule.isRejected(localId));

export const countUnaskable = (rule: AskRule, localIds: ReadonlyArray<number>): number => localIds.filter((id) => !isAskable(rule, id)).length;

export const createStoryAskRule = (parentId: string, { enabledStidMap, rejections }: StoryUnlocks): AskRule =>
  createAskRule(parentId, rejections, (stid) => enabledStidMap.has(stid));

export const createAsmrAskRule = (sectionId: string, { enabledSectionIds, rejections }: AsmrUnlocks): AskRule => {
  const isUnlocked = enabledSectionIds.has(sectionId);
  return createAskRule(sectionId, rejections, () => isUnlocked);
};

export const loadCharaUnlocks = async (loadFields: GameFieldsLoader): Promise<CharaUnlocks> => {
  const [fields, records] = await Promise.all([loadFields(['stories', 'initData', 'specificVoice']), loadAdditionalRecords()]);
  return { ...buildCharaUnlocks(fields.stories, fields.initData, records), stories: fields.stories, specificVoice: fields.specificVoice ?? [] };
};

export const loadEventSectionUnlocks = async (loadFields: GameFieldsLoader): Promise<EventSectionUnlocks> => {
  const [fields, records] = await Promise.all([loadFields(['stories', 'initData', 'battleEvent']), loadAdditionalRecords()]);
  return buildEventSectionUnlocks(fields.stories, fields.initData, fields.battleEvent, records);
};

export const loadMainSectionUnlocks = async (loadFields: GameFieldsLoader): Promise<SectionUnlocks> => {
  const [fields, records] = await Promise.all([loadFields(['stories', 'initData']), loadAdditionalRecords()]);
  return buildMainSectionUnlocks(fields.stories, fields.initData, records);
};

export const loadAsmrUnlocks = async (loadFields: GameFieldsLoader): Promise<AsmrUnlocks> => {
  const [fields, records] = await Promise.all([loadFields(['voice', 'initData']), loadAdditionalRecords()]);
  return buildAsmrUnlocks(fields.voice, fields.initData, records);
};
