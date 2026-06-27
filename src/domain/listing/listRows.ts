import type {
  AllStories,
  CharaStats,
  CharaStory,
  CharaStuffPanels,
  Character,
  CharacterMaster,
  GameSettings,
  InitData,
  PlayerChara,
  Section,
  Sections,
  Stories,
  Story,
  StoryTab,
  StuffPanel,
  Voice,
} from '@/repository/gameData/gameTypes';
import type { AdditionalRecord } from '@/repository/gameData/additionalData';
import {
  canAwakeBeyondSeiten,
  getBattleTypeText,
  isCollabGroup,
  isDistributedChara,
  isStatKey,
  type DetailFilter,
  type StatKey,
  type StatMode,
  type SortTarget,
} from '@/domain/game/charaAttributes';
import {
  buildAsmrUnlocks,
  buildEventSectionUnlocks,
  buildMainSectionUnlocks,
  getAsmrPriceYen,
  hasOverlapCondition,
  isFreeAsmr,
  type EnabledStidMap,
} from '@/domain/game/unlockState';
import {
  PROTAGONIST_CHARA_ID,
  getStar6AwakeVoice,
  hasSecondIllust,
  isPlayableChara,
  type CharaVoice,
  type NamedItem,
} from '@/domain/game/charaCatalog';
import { normalizeForSearch } from '@/utils/textFormat';

export type StoryLine = { stId: number; name: string; isEnabled: boolean };

export type SectionRow = NamedItem & { title: string; stories: Array<StoryLine>; isFullyUnlocked: boolean };

export type StoryListView = Record<StoryTab, Array<SectionRow>>;

export type AsmrRow = NamedItem & {
  title: string;
  img: string;
  sampleId: string;
  priceYen: number | null;
  isFree: boolean;
  isOwned: boolean;
  isEnabled: boolean;
  window: { start?: number; end?: number };
  chapters: Array<{ chId: number; name: string }>;
};

type StoryRelease = 'all' | 'partial' | 'none';

type CharaSortKey = Exclude<SortTarget, 'id' | StatKey>;

export type CharaRow = NamedItem & {
  kana: string;
  rarity: number;
  maxRarity: number;
  hasSecondIllust: boolean;
  star6AwakeVoice: CharaVoice | null;
  dmgType: number;
  eleType: number;
  category: number;
  battleTypeText: string;
  isCollab: boolean;
  isDistributed: boolean;
  profile: { group: string; cvName: string; illust: string; birth: string; size: string; height: string; weight: string };
  player: { rarity: number; overlap: number; lv: number; rank: number; likeLv: number; acquisitionOrder: number } | null;
  stats: Record<StatMode, CharaStats>;
  sortBase: Record<CharaSortKey, number | null>;
  search: { id: string; name: string; kana: string; group: string; cvName: string; illust: string; battleTypeText: string; birth: string };
  stories: Array<StoryLine>;
  storyRelease: StoryRelease;
  hasOverlapStory: boolean;
};

export type CharaExtras = Record<string, { details: string; flavor: string; msg: Record<string, string> }>;

export type CharaListQuery = { keyword: string; profileKeyword: string; filter: DetailFilter };

export type CharaListOrder = { sort: SortTarget; statMode: StatMode; isSortDesc: boolean };

type StatInput = { lv: number; rank: number; stuff: number[]; likeLv: number; overlap: number; rarity: number };

type StatSource = { chara: Character; stuffPanel: StuffPanel; pChara: PlayerChara | undefined; settings: GameSettings };

type CharaRowSource = StatSource & {
  acquisitionOrder: number | undefined;
  charaStories: ReadonlyArray<CharaStory>;
  enabledStidMap: EnabledStidMap;
};

type SectionRowsSource = {
  sections: Sections;
  storyList: Stories;
  enabledStidMap: EnabledStidMap;
  compare: (a: Section, b: Section) => number;
  formatTitle: (section: Section) => string;
};

const MAX_OVERLAP = 4;
const OVERLAP_COEFF = [1.0, 1.02, 1.04, 1.08, 1.16];
const STAT_MODES: ReadonlyArray<StatMode> = ['base', 'current', 'max'];

const resolveStatInput = ({ chara, pChara, settings }: StatSource, mode: StatMode): StatInput | null => {
  if (mode === 'base') return null;
  if (mode === 'max') {
    return {
      lv: settings.lv_max,
      rank: settings.chara_rank_max,
      stuff: [1, 2, 3, 4, 5, 6],
      likeLv: Object.keys(chara.chara_status.likeup).length + 1,
      overlap: MAX_OVERLAP,
      rarity: chara.max_rarity,
    };
  }
  if (!pChara) return null;
  return { lv: pChara.lv, rank: pChara.rank, stuff: pChara.stuff, likeLv: pChara.like_lv, overlap: pChara.overlap, rarity: pChara.rarity };
};

const computeCharaStats = (source: StatSource, mode: StatMode): CharaStats => {
  const { chara, stuffPanel } = source;
  const { base, rankup, likeup } = chara.chara_status;
  const input = resolveStatInput(source, mode);
  if (!input) return { hp: base.hp, atk: base.atk, cri: base.cri, def: base.def, res: base.res };

  const { lv, rank, stuff, likeLv, overlap, rarity } = input;

  const overlapCoeff = OVERLAP_COEFF[overlap] ?? 1.0;
  const rarityCoeff = rarity * 0.2 + 1.0;

  const calcStat = (key: StatKey): number => {
    const keyOverlapCoeff = key === 'cri' ? 1.0 : overlapCoeff;
    const mainPart = Math.floor((base[key] + (lv - 1) * chara.chara_status.lvup[key]) * keyOverlapCoeff * rarityCoeff);

    let add = 0;
    for (let r = 1; r < rank; r++) add += rankup[`r${r}`]?.[key] ?? 0;
    for (let r = 1; r < rank; r++) {
      const panel = stuffPanel[`r${r}`];
      if (panel) for (const slot of Object.values(panel.stuff)) add += slot.status[key];
    }
    const currentPanel = stuffPanel[`r${rank}`];
    if (currentPanel) for (const slotNum of stuff) add += currentPanel.stuff[`p${slotNum}`]?.status[key] ?? 0;
    for (let l = 1; l < likeLv; l++) add += likeup[`lv${l}`]?.[key] ?? 0;

    return mainPart + add;
  };

  return { hp: calcStat('hp'), atk: calcStat('atk'), cri: calcStat('cri'), def: calcStat('def'), res: calcStat('res') };
};

const toSortNumber = (n: number | undefined): number | null => {
  if (n === undefined || Number.isNaN(n)) return null;
  return n;
};

const parseBirthDate = (birth: string): number | null => {
  const [month = '', rest = ''] = birth.split('月');
  const day = rest.split('日')[0] ?? '';
  return toSortNumber(parseInt(`${month.padStart(2, '0')}${day.padStart(2, '0')}`));
};

const findFirstStoryId = (stories: ReadonlyArray<Story>): number | null => {
  if (!stories.length) return null;
  return Math.min(...stories.map((s) => s.st_id));
};

const getStoryRelease = (stories: ReadonlyArray<StoryLine>): StoryRelease => {
  const released = stories.filter((s) => s.isEnabled).length;
  if (stories.length > 0 && released === stories.length) return 'all';
  if (released > 0) return 'partial';
  return 'none';
};

const computeAllModeStats = (source: StatSource): Record<StatMode, CharaStats> =>
  Object.fromEntries(STAT_MODES.map((mode) => [mode, computeCharaStats(source, mode)])) as Record<StatMode, CharaStats>;

const buildPlayerState = (pChara: PlayerChara | undefined, acquisitionOrder: number | undefined): CharaRow['player'] => {
  if (!pChara || acquisitionOrder === undefined) return null;
  return { rarity: pChara.rarity, overlap: pChara.overlap, lv: pChara.lv, rank: pChara.rank, likeLv: pChara.like_lv, acquisitionOrder };
};

const buildCharaRow = (source: CharaRowSource): CharaRow => {
  const { chara, pChara, acquisitionOrder, charaStories, enabledStidMap } = source;
  const { profile } = chara;
  const battleTypeText = getBattleTypeText(chara.dmg_type, chara.ele_type, chara.category);
  const [b, w, h] = profile.size.split('-');
  const stories = charaStories.map((s) => ({ stId: s.st_id, name: s.name, isEnabled: enabledStidMap.has(s.st_id) }));
  const player = buildPlayerState(pChara, acquisitionOrder);
  return {
    id: chara.chara_id,
    name: chara.name,
    kana: chara.kana,
    rarity: chara.rarity,
    maxRarity: chara.max_rarity,
    hasSecondIllust: hasSecondIllust(chara),
    star6AwakeVoice: getStar6AwakeVoice(chara),
    dmgType: chara.dmg_type,
    eleType: chara.ele_type,
    category: chara.category,
    battleTypeText,
    isCollab: isCollabGroup(profile.group),
    isDistributed: isDistributedChara(chara),
    profile: {
      group: profile.group,
      cvName: profile.cv_name,
      illust: profile.illust,
      birth: profile.birth,
      size: profile.size,
      height: profile.height,
      weight: profile.weight,
    },
    player,
    stats: computeAllModeStats(source),
    sortBase: {
      rarity: chara.rarity,
      lv: toSortNumber(player?.lv),
      rank: toSortNumber(player?.rank),
      currentRarity: toSortNumber(player?.rarity),
      overlap: toSortNumber(player?.overlap),
      likeLv: toSortNumber(player?.likeLv),
      agi: chara.agi,
      pos: chara.pos,
      b: toSortNumber(parseInt(b ?? '')),
      w: toSortNumber(parseInt(w ?? '')),
      h: toSortNumber(parseInt(h ?? '')),
      height: toSortNumber(parseInt(profile.height.replace('cm', '').trim())),
      weight: toSortNumber(parseInt(profile.weight.trim())),
      birthDate: parseBirthDate(profile.birth),
      releaseOrder: findFirstStoryId(charaStories),
      acquisitionOrder: toSortNumber(player?.acquisitionOrder),
    },
    search: {
      id: normalizeForSearch(chara.chara_id),
      name: normalizeForSearch(chara.name),
      kana: normalizeForSearch(chara.kana),
      group: normalizeForSearch(profile.group),
      cvName: normalizeForSearch(profile.cv_name),
      illust: normalizeForSearch(profile.illust),
      battleTypeText: normalizeForSearch(battleTypeText),
      birth: normalizeForSearch(profile.birth),
    },
    stories,
    storyRelease: getStoryRelease(stories),
    hasOverlapStory: charaStories.some((s) => hasOverlapCondition(s.open)),
  };
};

export const buildCharaRows = (
  characters: CharacterMaster,
  stuffPanels: CharaStuffPanels,
  stories: AllStories,
  initData: InitData,
  enabledStidMap: EnabledStidMap,
): Array<CharaRow> => {
  const playerCharaMap = initData.result.player_data.chara;
  const acquisitionOrderMap = new Map(Object.keys(playerCharaMap).map((id, i) => [id, i + 1]));
  const charaStories = stories.chara.story;
  return Object.values(characters.chara_data)
    .filter(isPlayableChara)
    .map((chara) =>
      buildCharaRow({
        chara,
        stuffPanel: stuffPanels[chara.chara_id] ?? {},
        pChara: playerCharaMap[chara.chara_id],
        acquisitionOrder: acquisitionOrderMap.get(chara.chara_id),
        charaStories: charaStories[chara.chara_id] ?? [],
        enabledStidMap,
        settings: initData.result.settings,
      }),
    );
};

// NOTE: 主人公は、ストーリーキャラのアーカイブに入るので含めない。
export const buildUnlistedCharas = (characters: CharacterMaster): Array<NamedItem> =>
  Object.values(characters.chara_data)
    .filter((chara) => chara.chara_id !== PROTAGONIST_CHARA_ID && !isPlayableChara(chara))
    .map((chara) => ({ id: chara.chara_id, name: chara.name }));

export const buildCharaExtras = (characters: CharacterMaster): CharaExtras =>
  Object.fromEntries(
    Object.values(characters.chara_data).map((chara) => [
      chara.chara_id,
      { details: chara.profile.details, flavor: chara.profile.flavor, msg: chara.msg },
    ]),
  );

const buildSectionRows = ({ sections, storyList, enabledStidMap, compare, formatTitle }: SectionRowsSource): Array<SectionRow> =>
  Object.values(sections)
    .toSorted(compare)
    .map((section) => {
      const stories = (storyList[section.section_id] ?? []).map((s) => ({ stId: s.st_id, name: s.name, isEnabled: enabledStidMap.has(s.st_id) }));
      return {
        id: section.section_id,
        name: section.name,
        title: formatTitle(section),
        stories,
        isFullyUnlocked: stories.length > 0 && stories.every((s) => s.isEnabled),
      };
    });

export const buildStoryListView = (stories: AllStories, initData: InitData, records: ReadonlyArray<AdditionalRecord>): StoryListView => {
  const main = buildMainSectionUnlocks(stories, initData, records);
  const event = buildEventSectionUnlocks(stories, initData, undefined, records);
  const eventSource = {
    storyList: event.storyList,
    enabledStidMap: event.enabledStidMap,
    compare: (a: Section, b: Section) => a.section_id.localeCompare(b.section_id),
    formatTitle: (s: Section) => `${s.name} : ${s.section_id}`,
  };
  return {
    main: buildSectionRows({
      sections: stories.main.section,
      storyList: main.storyList,
      enabledStidMap: main.enabledStidMap,
      compare: (a, b) => a.order - b.order,
      formatTitle: (s) => `${s.chapter} ${s.name} : ${s.section_id}`,
    }),
    event: buildSectionRows({ ...eventSource, sections: stories.event.section }),
    limited: buildSectionRows({ ...eventSource, sections: stories.limited.section }),
  };
};

export const buildAsmrListView = (voice: Voice, initData: InitData, records: ReadonlyArray<AdditionalRecord>): Array<AsmrRow> => {
  const { enabledSectionIds } = buildAsmrUnlocks(voice, initData, records);
  const ownedIds = new Set(initData.result.player_data.voice);
  return Object.values(voice.all.section)
    .toSorted((a, b) => a.section_id.localeCompare(b.section_id))
    .map((s) => ({
      id: s.section_id,
      name: s.name,
      title: `${s.section_id} : ${s.name}`,
      img: s.img,
      sampleId: s.sample_id,
      priceYen: getAsmrPriceYen(s),
      isFree: isFreeAsmr(s),
      isOwned: ownedIds.has(s.section_id),
      isEnabled: enabledSectionIds.has(s.section_id),
      window: { start: s.limit.start_time || undefined, end: s.limit.end_time || undefined },
      chapters: (voice.all.chapter[s.section_id] ?? []).map((c) => ({ chId: c.ch_id, name: c.name })),
    }));
};

const matchesKeyword = (row: CharaRow, keyword: string): boolean =>
  row.search.name.includes(keyword) || row.search.kana.includes(keyword) || row.search.id.includes(keyword);

const matchesProfileKeyword = (row: CharaRow, keyword: string): boolean => {
  if (!keyword) return true;
  const { group, cvName, illust, battleTypeText, birth } = row.search;
  return (
    group.includes(keyword) || cvName.includes(keyword) || illust.includes(keyword) || battleTypeText.includes(keyword) || birth.startsWith(keyword)
  );
};

const matchesSelected = (selected: ReadonlyArray<number>, value: number | undefined): boolean =>
  !selected.length || (value !== undefined && selected.includes(value));

const matchesDetailFilter = (row: CharaRow, f: DetailFilter, isSaved: (charaId: string) => boolean): boolean =>
  (!f.isOnlyUndownloaded || !isSaved(row.id)) &&
  (!f.isOnlyAcquired || row.player !== null) &&
  (!f.isCollabExcluded || !row.isCollab) &&
  (!f.isDistributedExcluded || !row.isDistributed) &&
  (!f.isOnlyOverlapStory || row.hasOverlapStory) &&
  (!f.isOnlyStar6Capable || canAwakeBeyondSeiten(row.maxRarity)) &&
  matchesSelected(f.dmgType, row.dmgType) &&
  matchesSelected(f.eleType, row.eleType) &&
  matchesSelected(f.category, row.category) &&
  matchesSelected(f.rarity, row.rarity) &&
  matchesSelected(f.currentRarity, row.player?.rarity) &&
  matchesSelected(f.overlap, row.player?.overlap);

export const filterCharaRows = (
  rows: ReadonlyArray<CharaRow>,
  { keyword, profileKeyword, filter }: CharaListQuery,
  isSaved: (charaId: string) => boolean,
): Array<CharaRow> => {
  const normalizedKeyword = normalizeForSearch(keyword);
  const normalizedProfileKeyword = normalizeForSearch(profileKeyword);
  return rows.filter(
    (row) =>
      matchesKeyword(row, normalizedKeyword) && matchesProfileKeyword(row, normalizedProfileKeyword) && matchesDetailFilter(row, filter, isSaved),
  );
};

const getCharaSortValue = (row: CharaRow, sort: Exclude<SortTarget, 'id'>, statMode: StatMode): number | null => {
  if (isStatKey(sort)) return row.stats[statMode][sort];
  return row.sortBase[sort];
};

// NOTE: 並べ替えの値が無い行（未所持のキャラの今の値など）は、一覧から外す。
export const sortCharaRows = (rows: ReadonlyArray<CharaRow>, { sort, statMode, isSortDesc }: CharaListOrder): ReadonlyArray<CharaRow> => {
  if (sort === 'id') {
    if (isSortDesc) return rows.toReversed();
    return rows;
  }
  const direction = isSortDesc ? -1 : 1;
  return rows
    .flatMap((row) => {
      const value = getCharaSortValue(row, sort, statMode);
      if (value === null) return [];
      return [{ row, value }];
    })
    .toSorted((a, b) => {
      if (a.value === b.value) return a.row.id < b.row.id ? -1 : 1;
      return (a.value - b.value) * direction;
    })
    .map((x) => x.row);
};
