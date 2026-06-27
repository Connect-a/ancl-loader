import { ZipDir } from '@/domain/download/zipBuilder';
import { toErrorMessage } from '@/utils/errorUtils';
import type {
  Character,
  CharacterMaster,
  CharaStuffPanels,
  RawStoryElement,
  Section,
  SpecificVoice,
  Story,
  StoryElement,
} from '@/repository/gameData/gameTypes';
import { fieldCapturedAtItem, type GameFieldsLoader } from '@/repository/gameData/gameFields';
import {
  countUnaskable,
  createStoryAskRule,
  loadCharaUnlocks,
  loadEventSectionUnlocks,
  loadMainSectionUnlocks,
  type CharaUnlocks,
  type SectionUnlocks,
} from '@/domain/game/unlockState';
import { isFultenGroup } from '@/domain/game/charaAttributes';
import { eventAssets, charaSpine, getEventMetaUrl, SPINE_KINDS } from '@/repository/gameServer/assetUrls';
import {
  decodeRawStoryElements,
  isUnsetId,
  listStoryVoiceTexts,
  normalizeElements,
  type NormalizedStoryElement,
} from '@/domain/playback/storyElement';
import { createExtBgAsset, isCataloguedId } from '@/domain/playback/storyAsset';
import {
  ZIP_DIR,
  ZIP_FILE,
  createZipStamp,
  getEpisodeThumbnailFile,
  getStoryFolderName,
  listSavedEpisodeThumbnailKinds,
  toCompletenessFlags,
  type CharaStaticJson,
  type CharaZipMeta,
  type SectionZipMeta,
  type StoryListMeta,
} from '@/repository/home/zipLayout';
import { resolveStoryIds, type StoryIdScope } from '@/domain/download/contentIdResolver';
import { SHARED_DATA_FILE, type CharaSkillSharedJson, type ZipCompleteness, type ZipSubject } from '@/repository/home/homeLayout';
import { downloadCharaVoices, downloadCharacterImages, downloadSkeleton } from '@/domain/download/charaAssets';
import { getV413Text } from '@/domain/game/charaCatalog';
import { listStoryGuests, type StoryCharaNames } from '@/domain/download/guestCharas';
import { createSharedCategory } from '@/domain/download/sharedResources';
import type { BuiltZip, CompletenessCounts, DownloadContext, DownloadPlanner, SharedCategory } from '@/domain/download/downloadPlan';
import type { SharedDataFile } from '@/repository/home/zipSaver';

type FilledStory = Story & { storyId: string; raw: Array<RawStoryElement>; elements: Array<NormalizedStoryElement> };
type StoryFill = { stories: Array<FilledStory>; counts: CompletenessCounts };
type CharaMasterSource = { characters: CharacterMaster; stuffPanels: CharaStuffPanels; capturedAt: number };
type CharaZipInput = StoryIdScope & { character: Character; unlocks: CharaUnlocks; source: CharaMasterSource };
type SectionZipInput = StoryIdScope & { section: Section; charas: StoryCharaNames; eventId?: string };
type SectionPlannerInput = {
  unlocks: SectionUnlocks;
  charas: StoryCharaNames;
  getSubject: (id: string, section: Section) => ZipSubject;
  getEventId: (id: string) => string | undefined;
};
type SharedStoryAssetKind = 'Bg' | 'Bgm';

const countLockedStories = ({ stories, rule }: StoryIdScope): number =>
  countUnaskable(
    rule,
    stories.map((s) => s.st_id),
  );

const fillStoryData = async (scope: StoryIdScope, zip: ZipDir, context: DownloadContext): Promise<StoryFill> => {
  const { stories } = scope;
  const idMap = await resolveStoryIds(scope, { circuit: zip.circuit, isRetryingRejected: context.isRetryingRejected });
  const results = await Promise.all(
    stories.flatMap((story) => {
      const storyId = idMap.get(story.st_id);
      if (!storyId) return [];
      return [fetchStoryElements(story, storyId, zip).then((raw) => (raw ? { ...story, storyId, raw, elements: normalizeElements(raw) } : null))];
    }),
  );
  const filled = results.filter((r) => r !== null);
  return { stories: filled, counts: { expected: stories.length, locked: stories.length - idMap.size, resolved: filled.length } };
};

const fetchStoryElements = async (story: Story, storyId: string, zip: ZipDir): Promise<Array<RawStoryElement> | null> => {
  const url = eventAssets.getStorySourceUrl(story.img, storyId);
  const blob = await zip.fetchBlob(url);
  if (!blob) return null;
  try {
    const decoded = decodeRawStoryElements(JSON.parse(await blob.text()));
    if (!decoded) throw new Error('本文が配列でない');
    return decoded;
  } catch (e: unknown) {
    zip.markFailedUrl(url);
    console.warn(`story: 本文の解析失敗 "${storyId}": ${toErrorMessage(e)}`);
    return null;
  }
};

const buildStoryText = (parentName: string, story: FilledStory): string => {
  const lines = [`\n${parentName}\n・${story.chapter} 「${story.name}」\n\n${story.details}\n\n---\n\n`];
  let previous: StoryElement | undefined;
  for (const e of story.elements) {
    const isSpeakerChanged = previous?.speaker !== e.speaker;
    if (isSpeakerChanged) lines.push('\n');
    if (isSpeakerChanged && e.speaker) lines.push(`◆${e.speaker}\n`);
    lines.push(`${e.text}\n`);
    const choiceText = [e.choice1, e.choice2, e.choice3]
      .filter((c) => c)
      .map((c) => `>${c}\n`)
      .join('');
    if (choiceText) lines.push(`\n${choiceText}\n`);
    previous = e;
  }
  return lines.join('');
};

const downloadStory = async (dir: ZipDir, story: FilledStory, parentName: string): Promise<void> => {
  const tasks = new Array<Promise<unknown>>();
  const storyDir = dir.folder(getStoryFolderName(story));
  tasks.push(storyDir.fileAsync(ZIP_FILE.storySource, JSON.stringify(story.raw, null, '  ')));
  tasks.push(storyDir.fileAsync(ZIP_FILE.storyText, buildStoryText(parentName, story)));

  const voices = new Set(story.elements.flatMap(listStoryVoiceTexts));
  if (voices.size) {
    const voiceDir = storyDir.folder(ZIP_DIR.voice);
    for (const x of voices) {
      tasks.push(voiceDir.fileFromUrlAsync(x, eventAssets.getVoiceUrl(story.img, x)));
    }
  }

  const movieList = new Set(story.elements.map((e) => e.movie_text).filter((x) => x));
  if (movieList.size) {
    const movieDir = storyDir.folder(ZIP_DIR.movie);
    for (const movie of movieList) {
      tasks.push(movieDir.fileFromUrlAsync(movie, eventAssets.getMovieUrl(story.img, movie)));
    }
  }

  const imageDir = storyDir.folder(ZIP_DIR.image);
  for (const image of listStoryImageFiles(story)) {
    tasks.push(imageDir.fileFromUrlAsync(image, eventAssets.getImageUrl(story.img, image)));
  }

  await Promise.all(tasks);
};

const listStoryImageFiles = (story: FilledStory): Set<string> =>
  new Set(
    story.elements.flatMap((e) => {
      if (!e.bg_img_text) return [];
      const asset = createExtBgAsset(story.img, e.bg_img_text);
      if (asset.kind !== 'StoryImage') return [];
      return [asset.file];
    }),
  );

const listUncataloguedIds = (
  stories: ReadonlyArray<FilledStory>,
  pick: (e: StoryElement) => ReadonlyArray<string>,
  kind: SharedStoryAssetKind,
): Array<string> => {
  const ids = new Set(stories.flatMap((s) => s.elements.flatMap(pick)));
  return [...ids].filter((x) => !isUnsetId(x) && !isCataloguedId(kind, x));
};

const listUncataloguedSharedFiles = (stories: ReadonlyArray<FilledStory>): Array<SharedCategory> =>
  [
    createSharedCategory(
      'Bg',
      listUncataloguedIds(stories, (e) => [e.bg_img_id], 'Bg'),
    ),
    createSharedCategory(
      'Bgm',
      listUncataloguedIds(stories, (e) => [e.bg_bgm, e.bg_env_sound], 'Bgm'),
    ),
  ].filter((c) => c.resources.length > 0);

const writeStoryList = (storyDir: ZipDir, stories: ReadonlyArray<StoryListMeta>): Promise<unknown> =>
  storyDir.fileAsync(ZIP_FILE.storyList, JSON.stringify(stories, null, '  '));

const writeStoryThumbnails = (storyDir: ZipDir, stories: ReadonlyArray<StoryListMeta>): Array<Promise<unknown>> => {
  const tasks = new Array<Promise<unknown>>();
  for (const story of stories) {
    const folder = storyDir.folder(getStoryFolderName(story));
    for (const kind of listSavedEpisodeThumbnailKinds(story.adult_type)) {
      const file = getEpisodeThumbnailFile(story.img, kind);
      tasks.push(folder.fileFromUrlAsync(file, eventAssets.getThumbUrl(story.img, file)));
    }
  }
  return tasks;
};

const writeSectionThumb = (zip: ZipDir, sectionId: string): Promise<unknown> =>
  zip.fileFromUrlAsync(`${sectionId}.jpg`, eventAssets.getSectionThumbUrl(sectionId));

const writeSectionMeta = (zip: ZipDir, section: Section, completeness: ZipCompleteness): Promise<unknown> => {
  const meta: SectionZipMeta = { ...section, ...toCompletenessFlags(completeness), ...createZipStamp() };
  return zip.fileAsync(ZIP_FILE.sectionMeta, JSON.stringify(meta, null, '  '));
};

const writeCharacterMeta = (zip: ZipDir, character: Character, completeness: ZipCompleteness): Promise<unknown> => {
  const v413Text = getV413Text(character.chara_id);
  const meta: CharaZipMeta = {
    id: character.chara_id,
    name: character.name,
    msg: character.msg,
    voiceTextMap: v413Text ? { V413: v413Text } : undefined,
    profile: character.profile,
    ...toCompletenessFlags(completeness),
    ...createZipStamp(),
  };
  return zip.fileAsync(ZIP_FILE.entryMeta, JSON.stringify(meta));
};

const writeCharacterStatic = (
  zip: ZipDir,
  character: Character,
  source: CharaMasterSource,
  specificVoices: ReadonlyArray<SpecificVoice>,
): Promise<unknown> => {
  const json: CharaStaticJson = {
    capturedAt: Temporal.Instant.fromEpochMilliseconds(source.capturedAt).toString(),
    chara: { ...character, stuff_panel: source.stuffPanels[character.chara_id] ?? {} },
    specificVoices: specificVoices.filter((v) => v.chara_id === character.chara_id).map(({ voice_id, text }) => ({ voice_id, text })),
  };
  return zip.fileAsync(ZIP_FILE.charaStatic, JSON.stringify(json));
};

const getCharaSkillData = ({ characters, capturedAt }: CharaMasterSource): SharedDataFile => ({
  name: SHARED_DATA_FILE.charaSkill,
  capturedAt,
  serialize: () => {
    const json: CharaSkillSharedJson = {
      capturedAt: Temporal.Instant.fromEpochMilliseconds(capturedAt).toString(),
      chara_skill: characters.chara_skill,
    };
    return JSON.stringify(json);
  },
});

const buildCharacterZip = async (input: CharaZipInput, context: DownloadContext): Promise<BuiltZip> => {
  const { character, stories, unlocks, source } = input;
  const zip = new ZipDir(character.name, context.circuit);

  context.onProgress?.({ message: 'ストーリー・ボイス・画像を取得中…' });
  const storyDir = zip.folder(ZIP_DIR.story);
  const fill = await fillStoryData(input, zip, context);

  const tasks = new Array<Promise<unknown>>();
  tasks.push(...fill.stories.map((s) => downloadStory(storyDir, s, character.name)));
  const isFulten = isFultenGroup(character.profile.group);
  tasks.push(downloadCharaVoices(zip, character, unlocks.specificVoice));
  tasks.push(downloadCharacterImages(zip, character));

  const skeletonDir = zip.folder(ZIP_DIR.skeleton);
  for (const kind of SPINE_KINDS) {
    const kindDir = skeletonDir.folder(kind);
    tasks.push(downloadSkeleton(kindDir, (file) => charaSpine.getWebUrl(character.chara_id, kind, file)));
  }

  tasks.push(writeStoryList(storyDir, stories));
  tasks.push(...writeStoryThumbnails(storyDir, stories));
  tasks.push(writeCharacterStatic(zip, character, source, unlocks.specificVoice));

  await Promise.all(tasks);
  return {
    zip,
    counts: fill.counts,
    finalize: (completeness) => writeCharacterMeta(zip, character, completeness),
    guests: listStoryGuests(
      fill.stories.map((s) => s.elements),
      isFulten,
      source.characters.chara_data,
    ).filter((g) => g.id !== character.chara_id),
    sharedData: [getCharaSkillData(source)],
    sharedFiles: listUncataloguedSharedFiles(fill.stories),
  };
};

const writeLeftChara = async (zip: ZipDir, eventId: string): Promise<void> => {
  const url = getEventMetaUrl(eventId, 'left_chara.json');
  const blob = await zip.fetchBlob(url);
  if (!blob) return;
  let leftCharaJson: { howto?: unknown } | null;
  try {
    leftCharaJson = JSON.parse(await blob.text());
  } catch (e: unknown) {
    zip.markFailedUrl(url);
    console.warn(`story: left_chara.jsonの解析失敗 "${eventId}": ${toErrorMessage(e)}`);
    return;
  }
  const jsonTask = zip.fileAsync('left_chara.json', blob);
  const howto = leftCharaJson?.howto;
  if (!Array.isArray(howto)) {
    await jsonTask;
    return;
  }
  const howtoTasks = Array.from(howto)
    .flat()
    .filter((x) => `${x}`.startsWith('EVE'))
    .map((x) => zip.fileFromUrlAsync(`${x}.jpg`, getEventMetaUrl(eventId, `${x}.jpg`)));
  await Promise.all([jsonTask, ...howtoTasks]);
};

const writeEventAssets = (zip: ZipDir, eventId: string): Array<Promise<unknown>> => [
  ...[ZIP_FILE.eventLogo, 'bgm.m4a', 'bg.jpg', `${eventId}_1.jpg`].map((name) => zip.fileFromUrlAsync(name, getEventMetaUrl(eventId, name))),
  writeLeftChara(zip, eventId),
];

const buildSectionZip = async (input: SectionZipInput, context: DownloadContext): Promise<BuiltZip> => {
  const { section, stories, charas, eventId } = input;
  const zip = new ZipDir(section.name, context.circuit);
  const storyDir = zip.folder(ZIP_DIR.story);

  context.onProgress?.({ message: 'ストーリーデータのダウンロード中…' });
  const fill = await fillStoryData(input, zip, context);

  const tasks = new Array<Promise<unknown>>();
  tasks.push(...fill.stories.map((s) => downloadStory(storyDir, s, section.name)));
  tasks.push(writeStoryList(storyDir, stories));
  tasks.push(...writeStoryThumbnails(storyDir, stories));
  tasks.push(writeSectionThumb(zip, section.section_id));

  if (eventId) tasks.push(...writeEventAssets(zip, eventId));

  await Promise.all(tasks);
  return {
    zip,
    counts: fill.counts,
    finalize: (completeness) => writeSectionMeta(zip, section, completeness),
    guests: listStoryGuests(
      fill.stories.map((s) => s.elements),
      false,
      charas,
    ),
    sharedFiles: listUncataloguedSharedFiles(fill.stories),
  };
};

const loadCharaMasterSource = async (loadFields: GameFieldsLoader): Promise<CharaMasterSource | null> => {
  const [{ characters, charaStuffPanels }, capturedAt] = await Promise.all([
    loadFields(['characters', 'charaStuffPanels']),
    fieldCapturedAtItem.getValue(),
  ]);
  if (!characters || capturedAt.characters === undefined) return null;
  return { characters, stuffPanels: charaStuffPanels ?? {}, capturedAt: capturedAt.characters };
};

export const createCharaPlanner = async (loadFields: GameFieldsLoader): Promise<DownloadPlanner> => {
  const [source, unlocks] = await Promise.all([loadCharaMasterSource(loadFields), loadCharaUnlocks(loadFields)]);
  return {
    ids: Object.keys(unlocks.stories?.chara.story ?? {}),
    getPlan: (id) => {
      const character = source?.characters.chara_data[id];
      if (!source || !character || !unlocks.stories) return null;
      const input: CharaZipInput = {
        stories: unlocks.stories.chara.story[id] ?? [],
        rule: createStoryAskRule(id, unlocks),
        parentName: character.name,
        character,
        unlocks,
        source,
      };
      return {
        subject: { kind: 'chara', id, name: character.name },
        locked: countLockedStories(input),
        resolveIds: (options) => resolveStoryIds(input, options),
        build: (context) => buildCharacterZip(input, context),
      };
    },
  };
};

const createSectionPlanner = ({ unlocks, charas, getSubject, getEventId }: SectionPlannerInput): DownloadPlanner => ({
  ids: Object.keys(unlocks.storyList),
  getPlan: (id) => {
    const section = unlocks.sections[id];
    const stories = unlocks.storyList[id];
    if (!section || !stories?.length) return null;
    const input: SectionZipInput = {
      section,
      stories,
      rule: createStoryAskRule(id, unlocks),
      parentName: section.name,
      charas,
      eventId: getEventId(id),
    };
    return {
      subject: getSubject(id, section),
      locked: countLockedStories(input),
      resolveIds: (options) => resolveStoryIds(input, options),
      build: (context) => buildSectionZip(input, context),
    };
  },
});

export const createEventPlanner = async (loadFields: GameFieldsLoader): Promise<DownloadPlanner> => {
  const [{ characters }, unlocks] = await Promise.all([loadFields(['characters']), loadEventSectionUnlocks(loadFields)]);
  return createSectionPlanner({
    unlocks,
    charas: characters?.chara_data ?? {},
    getSubject: (id, section) => ({ kind: 'event', id, name: section.name }),
    getEventId: (id) => unlocks.sectionEventIdMap.get(id),
  });
};

export const createMainPlanner = async (loadFields: GameFieldsLoader): Promise<DownloadPlanner> => {
  const [{ characters }, unlocks] = await Promise.all([loadFields(['characters']), loadMainSectionUnlocks(loadFields)]);
  return createSectionPlanner({
    unlocks,
    charas: characters?.chara_data ?? {},
    getSubject: (id, section) => ({ kind: 'main', id, chapter: section.chapter, name: section.name }),
    getEventId: () => undefined,
  });
};
