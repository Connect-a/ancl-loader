export type CharaStoryOpen = { like: number; rarity: number; overlap: number };
export type BattleStoryOpen = { du_lv: number; st_lv: number; difficulty: number; category?: number };

export type Story<O = CharaStoryOpen | BattleStoryOpen> = {
  adult_type: number;
  img: string;
  name: string;
  open: O;
  order: number;
  st_id: number;
  chapter: string;
  details: string;
  crystal: number;
};
export type CharaStory = Story<CharaStoryOpen>;
export type BattleStory = Story<BattleStoryOpen>;
export type Stories<S extends Story = Story> = { [index: string]: Array<S> };

export type Section = {
  chapter: string;
  name: string;
  order: number;
  section_id: string;
};
export type Sections = { [index: string]: Section };

export type AllStories = {
  main: { section: Sections; story: Stories<BattleStory> };
  chara: { story: Stories<CharaStory> };
  event: { section: Sections; story: Stories<BattleStory> };
  limited: { section: Sections; story: Stories<BattleStory> };
};

export type StoryTab = Exclude<keyof AllStories, 'chara'>;

export type SpecificVoice = { chara_id: string; voice_id: string; text: string };

export type StorySlotFieldName =
  | 'img_type'
  | 'img_id'
  | 'img_text'
  | 'img_pos'
  | 'img_pos_x'
  | 'img_pos_y'
  | 'chara_type'
  | 'chara_emotion'
  | 'chara_pos'
  | 'chara_size'
  | 'chara_direction'
  | 'chara_voice_text'
  | 'chara_voice_id'
  | 'chara_emoticon_id'
  | 'chara_emoticon_pos_x'
  | 'chara_emoticon_pos_y'
  | 'chara_motion_type'
  | 'chara_motion_times'
  | 'chara_slide_type'
  | 'chara_slide_direction'
  | 'effect_start'
  | 'effect_under1'
  | 'effect_under2'
  | 'sound_start';

type StorySlotFields = { [K in `p${1 | 2 | 3 | 4 | 5}_${StorySlotFieldName}`]: string };

export type StoryElement = StorySlotFields & {
  text: string;
  speaker: string;
  backlog_icon_id: string;
  choice_flg: string;
  choice1: string;
  choice1_size: string;
  choice2: string;
  choice2_size: string;
  choice3: string;
  choice3_size: string;
  text_size: string;
  text_info: string;
  balloon_type: string;
  balloon_tail_type: string;
  zoom: string;
  zoom_pos: string;
  bg_img_type: string;
  bg_img_id: string;
  bg_img_text: string;
  bg_motion_type: string;
  bg_motion_times: string;
  bg_effect_under1: string;
  bg_effect_under2: string;
  bg_sound_start: string;
  bg_bgm: string;
  bg_env_sound: string;
  movie_text: string;
  // NOTE: speaker{1,2}_*は「ふる転」ストーリーのみ存在する。
  speaker1_id?: string;
  speaker1_name?: string;
  speaker2_id?: string;
  speaker2_name?: string;
};

/** NOTE: ゲームは数値コード（img_type/chara_type/choice_flg等）をnumberで返すため、string|numberが混在する。 */
export type RawStoryElement = { [K in keyof StoryElement]: StoryElement[K] | number };

export type Enemy = {
  [index: string]: {
    detail: string;
    img: string;
    name: string;
    section_id: string;
  };
};

export type GameSettings = {
  lv_max: number;
  chara_rank_max: number;
  [key: string]: unknown;
};

export type CharaStats = { hp: number; atk: number; cri: number; def: number; res: number };

export type Character = {
  chara_id: string;
  name: string;
  kana: string;
  msg: { [index: string]: string };
  profile: {
    birth: string;
    cv_name: string;
    details: string;
    flavor: string;
    group: string;
    height: string;
    illust: string;
    size: string;
    weight: string;
  };
  order: number;
  rarity: number;
  agi: number;
  pos: number;
  dmg_type: number;
  category: number;
  ele_type: number;
  chara_status: {
    base: CharaStats;
    lvup: CharaStats;
    rankup: Record<string, CharaStats>;
    likeup: Record<string, CharaStats>;
  };
  skill: { s1: string; s2: string; s3: string; s4: string; s5: string };
  max_rarity: number;
  star6_illust: number;
  star6_cost_id: string;
  star6_req_cost: number;
  star6_req_awake: number;
  star6_req_star6: number;
  star6_paper_cost: number;
  illust_open_rarity: number;
  illust_open_overlap: number;
  ex_open_rarity: number;
  ex_open_overlap: number;
};

export type CharaSkill = {
  skill_id: string;
  name: string;
  display_name: string;
  details: string;
  [key: string]: unknown;
};

export type CharacterMaster = { chara_data: Record<string, Character>; chara_skill: Record<string, CharaSkill> };

export type StuffPanel = Record<string, { stuff: Record<string, { status: CharaStats }> }>;

export type CharaStuffPanels = Record<string, StuffPanel>;

export type OtherCharacter = {
  id: string;
  name: string;
  hasStandingPicture: boolean;
  hasVoices: boolean;
  hasFaceCloseups?: boolean;
  missingVoices?: Array<string>;
  isFulten?: boolean;
};

export type PlayerChara = {
  chara_id: string;
  lv: number;
  exp: number;
  rarity: number;
  overlap: number;
  rank: number;
  stuff: number[];
  like_lv: number;
  like_exp: number;
  skill: { s1: number; s2: number; s3: number; s4: number; s5: number };
  order: number;
  disp_illust: number;
};

// NOTE: ゲームは中身が空の表を、オブジェクトではなく空の配列で返す。
export type EmptyableRecord<V> = { [key: string]: V } | [];

export const toRecord = <V>(value: EmptyableRecord<V> | undefined): { [key: string]: V } => {
  if (!value || Array.isArray(value)) return {};
  return value;
};

// NOTE: 並びはゲームのDifficultyStrsと同じ。ストーリーのopen.difficulty - 1がこの配列の位置になる。
export const BATTLE_DIFFICULTIES = ['normal', 'hard', 'vhard', 'ex'] as const;
export type BattleDifficulty = (typeof BATTLE_DIFFICULTIES)[number];

/** NOTE: clear_statusは1ステージ2文字・stages_list順。前半の桁が星（0より大きければクリア済み）。 */
export type BattleProgress = {
  du_lv: number;
  st_lv: number;
  clear_status: EmptyableRecord<string>;
};

export type BattleProgressByDifficulty = { [D in BattleDifficulty]?: BattleProgress };

export type BattleEventProgress = { category: number; du_lv: number } & BattleProgressByDifficulty;

export type PlayerData = {
  chara: { [index: string]: PlayerChara };
  story: {
    main: { [index: string]: number };
    event: { [index: string]: string }; // NOTE: "解放order-既読order"の形式。
    limited: { [index: string]: string };
    chara: { [index: string]: number };
  };
  battle_main: BattleProgressByDifficulty;
  // NOTE: 終了したイベントはここから消える。リバイバル済みならbattle_limitedに残る
  battle_event: { [eventId: string]: BattleEventProgress };
  battle_limited: { [containerId: string]: BattleProgress };
  voice: Array<string>;
  items_awake?: { [charaId: string]: number };
  items_gift?: { [itemId: string]: number };
  items_cost?: { [itemId: string]: number };
  items_star6?: EmptyableRecord<number>;
};

export type InitData = {
  result: {
    settings: GameSettings;
    player_data: PlayerData;
    resources: {
      chara: string;
      items: string;
      story: string;
      enemy_section: string;
      battle_event: string;
      radio: string;
    };
  };
};

// NOTE: 聖典(type=5)は周回報酬としてawake（メイン/旧イベント）かreward[]のtype5（限定リバイバル等）に入る。clear_rewardは初回ボーナスなので対象外。
type BattleReward = { id: string; num: number; type: number };
type BattleAwake = BattleReward;
export type BattleStage = {
  name: string;
  awake?: BattleAwake;
  reward?: Array<BattleReward>;
  lv?: number;
  consume?: number;
  event_story?: { order: number; section_id: string };
};

export type BattleEvent = {
  [index: string]: {
    dungeons: {
      [index: string]: {
        story_section: string;
      };
    };
    event_id: string;
    stages?: { [stageId: string]: BattleStage };
    rb_stages?: unknown;
  };
};

export type BattleDungeon = {
  name: string;
  data?: { [difficulty in BattleDifficulty]?: { stages_list?: Array<string> | null } };
  limit?: { type?: number; start_time: number; end_time: number };
};

export type BattleMain = {
  stages: { [stageId: string]: BattleStage };
  dungeons?: { [dungeonId: string]: BattleDungeon };
};

export type BattleLimited = {
  [index: string]: {
    order: number;
    stages: { [stageId: string]: BattleStage };
    dungeons?: { [dungeonId: string]: BattleDungeon };
  };
};

// NOTE: キーはEVxxx（BattleEventと対応）。
export type EventInfo = {
  [eventId: string]: {
    name: string;
    start_time: number;
    end_time: number;
    change_time: number;
    event_id: string;
    chara_id1?: string;
    chara_id2?: string;
  };
};

export type Radio = {
  radio_guide: {
    [index: string]: {
      start: string;
      end: string;
      name: string;
      list: Array<string>;
    };
  };
};

export type Voice = {
  all: {
    chapter: {
      [index: string]: Array<AsmrChapter>;
    };
    section: {
      [index: string]: AsmrSection;
    };
  };
};

export type AsmrSection = {
  img: string;
  pay: {
    data: {
      id: string;
      num: number;
      type: number;
    };
    name: string;
    type: number;
    details: string;
  };
  name: string;
  limit: {
    type: number;
    end_time: number;
    start_time: number;
  };
  order: number;
  details: string;
  goods_id: number;
  sample_id: string;
  adult_type: number;
  section_id: string;
};

export type AsmrChapter = {
  name: string;
  ch_id: number;
  order: number;
};
