import {
  buildAsmrListView,
  buildCharaExtras,
  buildCharaRows,
  buildStoryListView,
  buildUnlistedCharas,
  type AsmrRow,
  type CharaExtras,
  type CharaRow,
  type StoryListView,
} from '@/domain/listing/listRows';
import { buildSeitenGroups, type SeitenGroup } from '@/domain/listing/seitenGroups';
import { buildCharaUnlocks } from '@/domain/game/unlockState';
import type { NamedItem } from '@/domain/game/charaCatalog';
import type { AdditionalRecord } from '@/repository/gameData/additionalData';
import { toRecord } from '@/repository/gameData/gameTypes';
import type { FieldStamps, GameFieldTypeMap } from '@/repository/gameData/gameFields';
import type { SourceStamps, ViewMeta, ViewSource } from '@/repository/gameData/viewCache';

export type ViewMap = {
  charaList: Array<CharaRow>;
  charaExtras: CharaExtras;
  unlistedCharas: Array<NamedItem>;
  storyList: StoryListView;
  asmrList: Array<AsmrRow>;
  seitenList: Array<SeitenGroup>;
};

export type ViewName = keyof ViewMap;

type ViewSourceTypeMap = GameFieldTypeMap & { additionalData: ReadonlyArray<AdditionalRecord> };

export type ViewInputs = { [P in ViewSource]?: ViewSourceTypeMap[P] };

type ViewBuildResult<V> = { status: 'built'; view: V } | { status: 'missingSource'; sources: Array<ViewSource> };

export type ViewSyncRequest = { name: ViewName };

export type ViewSyncResult =
  | { status: 'ready'; meta: ViewMeta }
  | { status: 'awaiting' }
  | { status: 'missingSource'; sources: Array<ViewSource> }
  | { status: 'failed'; message: string };

type ViewDefinition<V> = { sources: ReadonlyArray<ViewSource>; build: (inputs: ViewInputs) => ViewBuildResult<V> };

const defineView = <R extends ViewSource, O extends ViewSource, V>(
  required: ReadonlyArray<R>,
  optional: ReadonlyArray<O>,
  build: (inputs: Pick<ViewSourceTypeMap, R> & Partial<Pick<ViewSourceTypeMap, O>>) => V,
): ViewDefinition<V> => ({
  sources: [...required, ...optional],
  build: (inputs) => {
    const missing = required.filter((source) => inputs[source] === undefined);
    if (missing.length > 0) return { status: 'missingSource', sources: missing };
    return { status: 'built', view: build(inputs as Pick<ViewSourceTypeMap, R> & Partial<Pick<ViewSourceTypeMap, O>>) };
  },
});

const VIEW_DEFINITIONS: { [K in ViewName]: ViewDefinition<ViewMap[K]> } = {
  charaList: defineView(
    ['characters', 'charaStuffPanels', 'stories', 'initData', 'additionalData'],
    [],
    ({ characters, charaStuffPanels, stories, initData, additionalData }) => {
      const { enabledStidMap } = buildCharaUnlocks(stories, initData, additionalData);
      return buildCharaRows(characters, charaStuffPanels, stories, initData, enabledStidMap);
    },
  ),
  charaExtras: defineView(['characters'], [], ({ characters }) => buildCharaExtras(characters)),
  unlistedCharas: defineView(['characters'], [], ({ characters }) => buildUnlistedCharas(characters)),
  storyList: defineView(['stories', 'initData', 'additionalData'], [], ({ stories, initData, additionalData }) =>
    buildStoryListView(stories, initData, additionalData),
  ),
  asmrList: defineView(['voice', 'initData', 'additionalData'], [], ({ voice, initData, additionalData }) =>
    buildAsmrListView(voice, initData, additionalData),
  ),
  seitenList: defineView(
    ['battleMain', 'characters', 'initData'],
    ['battleEvent', 'battleLimited', 'event'],
    ({ battleMain, battleEvent, battleLimited, event, characters, initData }) => {
      const pd = initData.result.player_data;
      return buildSeitenGroups({
        battleMain,
        battleEvent,
        battleLimited,
        eventInfo: event,
        charaData: characters.chara_data,
        player: pd.chara,
        owned: { seiten: pd.items_awake ?? {}, fruits: pd.items_cost ?? {}, genten: toRecord(pd.items_star6) },
      });
    },
  ),
};

export const viewNames = Object.keys(VIEW_DEFINITIONS) as Array<ViewName>;

export const getViewSources = (name: ViewName): ReadonlyArray<ViewSource> => VIEW_DEFINITIONS[name].sources;

export const buildView = <K extends ViewName>(name: K, inputs: ViewInputs): ViewBuildResult<ViewMap[K]> => VIEW_DEFINITIONS[name].build(inputs);

export const toSourceStamps = (fieldStamps: FieldStamps, additionalDataRev: number): SourceStamps => ({
  ...fieldStamps,
  additionalData: additionalDataRev,
});

export const pickViewSourceStamps = (name: ViewName, stamps: SourceStamps): SourceStamps =>
  Object.fromEntries(
    getViewSources(name)
      .filter((source) => stamps[source] !== undefined)
      .map((source) => [source, stamps[source]]),
  );

export const buildViewMeta = (sources: SourceStamps, rev: number): ViewMeta => ({ appVersion: __APP_VERSION__, sources, rev });

export const isViewCurrent = (name: ViewName, meta: ViewMeta, stamps: SourceStamps): boolean =>
  meta.appVersion === __APP_VERSION__ && getViewSources(name).every((source) => meta.sources[source] === stamps[source]);
