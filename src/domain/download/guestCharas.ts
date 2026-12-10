import type { OtherCharacter, RawStoryElement } from '@/repository/gameData/gameTypes';
import { Unzipper } from '@/utils/zipReader';
import { createConcurrencyLimit } from '@/utils/asyncControl';
import { toErrorMessage } from '@/utils/errorUtils';
import { AUDIO_EXT, CHARA_ICON_IMAGE, charaImage, charaSpine, charaVoice, radio } from '@/repository/gameServer/assetUrls';
import { isFatalRequestError, type RequestCircuit } from '@/repository/gameServer/serverClient';
import { loadGameFields, type GameFieldsLoader } from '@/repository/gameData/gameFields';
import type { HomeZipEntry } from '@/repository/home/homeDirectory';
import type { ZipIdentity } from '@/repository/home/homeLayout';
import type { DirectorySaver, GuestZipDraft, GuestZipSource } from '@/repository/home/zipSaver';
import {
  ZIP_DIR,
  ZIP_FILE,
  createZipStamp,
  findEntryMetaPath,
  getCharaVoiceFile,
  isMergedCharaImageFile,
  isStorySourcePath,
  type CharaZipMeta,
  type GuestZipMeta,
} from '@/repository/home/zipLayout';
import { isUnsetId, normalizeElements, type NormalizedStoryElement } from '@/domain/playback/storyElement';
import { getCharaImageFile } from '@/domain/playback/storyAsset';
import { listShownSlotSpecs } from '@/domain/playback/frameState';
import { getCharaVoice } from '@/domain/playback/frameVoice';
import { isFultenGroup } from '@/domain/game/charaAttributes';
import {
  PROTAGONIST_BATTLE_VOICE_IDS,
  PROTAGONIST_CHARA_ID,
  PROTAGONIST_IMAGE_FILES,
  PROTAGONIST_SPINE_KIND,
  bundledStoryCharas,
  findBundledCharacter,
  findBundledSkeleton,
  isStoryCharaId,
  listStoryCharaImageFiles,
  listStoryCharaMergedImages,
  listStoryCharaVoiceIds,
} from '@/domain/game/charaCatalog';
import { ZipDir } from '@/domain/download/zipBuilder';
import {
  downloadCharaImageSet,
  downloadRequestedCharaImages,
  downloadSkeleton,
  downloadVoicesByIds,
  listCharaImageSetFiles,
} from '@/domain/download/charaAssets';
import type { GuestChara, TransferContext, ZipDownloadResult } from '@/domain/download/downloadPlan';

type NameCounts = Map<string, Map<string, number>>;

type StoryCharaTally = {
  imageFiles: Map<string, Set<string>>;
  voiceIds: Map<string, Set<string>>;
  fultenIds: Set<string>;
  explicitNames: NameCounts;
  speakerNames: NameCounts;
};

export type StoryCharaNames = Readonly<Record<string, { name: string }>>;

type StoryCharaAssetSet = { imageFiles: ReadonlyArray<string>; isMergeAttempted: boolean; download: (zip: ZipDir) => Promise<unknown> };

type OpenedGuestZip = { zip: Unzipper; imageFiles: ReadonlySet<string>; voiceIds: ReadonlySet<string>; hasFullSet: boolean };

type GuestZipBase = { guest: GuestChara; opened: OpenedGuestZip | null; name: string; isForced: boolean };

type GuestZipOptions = { circuit: RequestCircuit; isFullSetIncluded: boolean };

type SaveGuestOptions = { circuit: RequestCircuit; isOverwriting?: boolean; isFullSetIncluded?: boolean };

const EXPLICIT_SPEAKER_SLOTS = [1, 2] as const;
const UNUSABLE_SPEAKER_MARKS = ['あなた', '？？？'];
const SCAN_CONCURRENCY = 4;
const STORY_ZIP_KINDS: ReadonlySet<ZipIdentity['kind']> = new Set(['chara', 'main', 'event']);

const bundledNameById = new Map(bundledStoryCharas.map(({ id, name }) => [id, name]));

const compareById = (a: { id: string }, b: { id: string }): number => a.id.localeCompare(b.id);

const addToSetMap = (map: Map<string, Set<string>>, key: string, value: string) => {
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
  }
  set.add(value);
};

const createStoryCharaTally = (): StoryCharaTally => ({
  imageFiles: new Map(),
  voiceIds: new Map(),
  fultenIds: new Set(),
  explicitNames: new Map(),
  speakerNames: new Map(),
});

const isUsableSpeakerName = (name: string): boolean => !!name && !UNUSABLE_SPEAKER_MARKS.some((mark) => name.includes(mark));

const countSpeakerName = (counts: NameCounts, charaId: string, rawName: string | undefined): void => {
  const name = rawName?.trim() ?? '';
  if (!isUsableSpeakerName(name)) return;
  let byName = counts.get(charaId);
  if (!byName) {
    byName = new Map();
    counts.set(charaId, byName);
  }
  byName.set(name, (byName.get(name) ?? 0) + 1);
};

const pickMostFrequentName = (byName: ReadonlyMap<string, number> | undefined): string | null => {
  let picked: string | null = null;
  let pickedCount = 0;
  for (const [name, count] of byName ?? []) {
    if (count <= pickedCount) continue;
    picked = name;
    pickedCount = count;
  }
  return picked;
};

const tallyStoryCharas = (tally: StoryCharaTally, elements: ReadonlyArray<NormalizedStoryElement>, isFulten: boolean): void => {
  const addImageFile = (charaId: string, file: string) => {
    addToSetMap(tally.imageFiles, charaId, file);
    if (isFulten) tally.fultenIds.add(charaId);
  };
  for (const spec of listShownSlotSpecs(elements)) addImageFile(spec.charaId, getCharaImageFile(spec.emotion, spec.charaType));
  for (const el of elements) {
    if (!isUnsetId(el.backlog_icon_id)) {
      addImageFile(el.backlog_icon_id, CHARA_ICON_IMAGE);
      countSpeakerName(tally.speakerNames, el.backlog_icon_id, el.speaker);
    }
    for (const slot of EXPLICIT_SPEAKER_SLOTS) {
      const charaId = el[`speaker${slot}_id`];
      if (charaId) countSpeakerName(tally.explicitNames, charaId, el[`speaker${slot}_name`]);
    }
    const voice = getCharaVoice(el);
    if (voice?.kind === 'CharaVoice') addToSetMap(tally.voiceIds, voice.charaId, voice.voiceId);
  }
};

const resolveStoryCharaName = (tally: StoryCharaTally, charas: StoryCharaNames, charaId: string): string | null =>
  charas[charaId]?.name ??
  bundledNameById.get(charaId) ??
  pickMostFrequentName(tally.explicitNames.get(charaId)) ??
  pickMostFrequentName(tally.speakerNames.get(charaId));

const listTalliedGuests = (tally: StoryCharaTally, charas: StoryCharaNames): Array<GuestChara> =>
  Array.from(tally.imageFiles, ([id, imageFiles]) => ({
    id,
    name: resolveStoryCharaName(tally, charas, id),
    imageFiles: [...imageFiles].toSorted(),
    voiceIds: [...(tally.voiceIds.get(id) ?? [])].toSorted(),
    isFulten: tally.fultenIds.has(id),
  })).toSorted(compareById);

export const listStoryGuests = (
  stories: Iterable<ReadonlyArray<NormalizedStoryElement>>,
  isFulten: boolean,
  charas: StoryCharaNames,
): Array<GuestChara> => {
  const tally = createStoryCharaTally();
  for (const elements of stories) tallyStoryCharas(tally, elements, isFulten);
  return listTalliedGuests(tally, charas);
};

const isFultenZip = async (zip: Unzipper): Promise<boolean> => {
  const metaPath = findEntryMetaPath(zip.fileNames);
  if (!metaPath) return false;
  const meta = await zip.readFileAsJsonAsync<Partial<Pick<CharaZipMeta, 'profile'>>>(metaPath);
  return isFultenGroup(meta.profile?.group ?? '');
};

const tallyHomeZip = async (tally: StoryCharaTally, entry: HomeZipEntry): Promise<void> => {
  const zip = await Unzipper.open(await entry.fileHandle.getFile());
  const isFulten = await isFultenZip(zip);
  for (const path of zip.fileNames.filter(isStorySourcePath)) {
    const raw = await zip.readFileAsJsonAsync<Array<RawStoryElement>>(path);
    if (raw.length) tallyStoryCharas(tally, normalizeElements(raw), isFulten);
  }
};

export const scanStoryCharaGuests = async (
  entries: ReadonlyArray<HomeZipEntry>,
  onProgress: (done: number, total: number) => void,
  loadFields: GameFieldsLoader = loadGameFields,
): Promise<Array<GuestChara>> => {
  const tally = createStoryCharaTally();
  const { characters } = await loadFields(['characters']);
  const charas = characters?.chara_data ?? {};
  const targets = entries.filter((e) => STORY_ZIP_KINDS.has(e.identity.kind));
  let done = 0;
  onProgress(done, targets.length);
  const limit = createConcurrencyLimit(SCAN_CONCURRENCY);
  await Promise.all(
    targets.map((entry) =>
      limit.run(async () => {
        try {
          await tallyHomeZip(tally, entry);
        } catch (e: unknown) {
          // NOTE: 読めないZIPに出るゲストだけが漏れ、ほかのZIPと同梱のキャラ一覧から集めた分は保存できる。漏れた分は、そのZIPを取り直せば次の走査で拾える。
          console.warn(`guestCharas: ZIPの走査に失敗 "${entry.path}"`, e);
        }
        onProgress(++done, targets.length);
      }),
    ),
  );

  const guests = new Map(
    listTalliedGuests(tally, charas)
      .filter((g) => isStoryCharaId(g.id))
      .map((g) => [g.id, g]),
  );
  for (const { id, name } of bundledStoryCharas) {
    if (!guests.has(id)) guests.set(id, { id, name, imageFiles: [], voiceIds: [], isFulten: false });
  }
  return [...guests.values()].toSorted(compareById);
};

export const downloadStoryCharaAssets = async (charaDir: ZipDir, c: OtherCharacter): Promise<void> => {
  await Promise.all([
    downloadCharaImageSet(charaDir.folder(ZIP_DIR.image), {
      base: charaImage.getWebUrl(c.id, ''),
      files: listStoryCharaImageFiles(c),
      mergedImages: listStoryCharaMergedImages(c),
    }),
    downloadVoicesByIds(charaDir, c.id, listStoryCharaVoiceIds(c)),
  ]);
};

export const downloadRadioSkeleton = async (charaDir: ZipDir, id: string): Promise<void> => {
  await downloadSkeleton(charaDir.folder(ZIP_DIR.skeleton), (file) => radio.getSpineUrl(id, file));
};

const downloadProtagonistAssets = async (zip: ZipDir): Promise<void> => {
  const tasks = new Array<Promise<unknown>>();

  const imageDir = zip.folder(ZIP_DIR.image);
  for (const file of PROTAGONIST_IMAGE_FILES) {
    tasks.push(imageDir.fileFromUrlAsync(file, charaImage.getWebUrl(PROTAGONIST_CHARA_ID, file)));
  }

  const voiceDir = zip.folder(ZIP_DIR.voice);
  for (const id of PROTAGONIST_BATTLE_VOICE_IDS) {
    tasks.push(voiceDir.fileFromUrlAsync(getCharaVoiceFile(id), charaVoice.getWebUrl(PROTAGONIST_CHARA_ID, id)));
  }

  const spineDir = zip.folder(ZIP_DIR.skeleton).folder(PROTAGONIST_SPINE_KIND);
  tasks.push(downloadSkeleton(spineDir, (file) => charaSpine.getWebUrl(PROTAGONIST_CHARA_ID, PROTAGONIST_SPINE_KIND, file)));

  await Promise.all(tasks);
};

const findStoryCharaProfile = ({ id, imageFiles, isFulten }: GuestChara): OtherCharacter | null => {
  const bundled = findBundledCharacter(id);
  if (bundled) return bundled;
  if (!imageFiles.length) return null;
  return { id, name: '', hasStandingPicture: false, hasVoices: false, isFulten };
};

const getStoryCharaAssetSet = (guest: GuestChara): StoryCharaAssetSet => {
  if (guest.id === PROTAGONIST_CHARA_ID) return { imageFiles: PROTAGONIST_IMAGE_FILES, isMergeAttempted: false, download: downloadProtagonistAssets };
  const profile = findStoryCharaProfile(guest);
  const skeleton = findBundledSkeleton(guest.id);
  const download = async (zip: ZipDir) => {
    const tasks = new Array<Promise<unknown>>();
    if (profile) tasks.push(downloadStoryCharaAssets(zip, profile));
    if (skeleton) tasks.push(downloadRadioSkeleton(zip, skeleton.id));
    await Promise.all(tasks);
  };
  if (!profile) return { imageFiles: [], isMergeAttempted: false, download };
  return { imageFiles: listCharaImageSetFiles(listStoryCharaImageFiles(profile)), isMergeAttempted: profile.hasStandingPicture, download };
};

const findMissingFullSet = (guest: GuestChara, opened: OpenedGuestZip | null, isFullSetIncluded: boolean): StoryCharaAssetSet | null => {
  if (!isFullSetIncluded || opened?.hasFullSet) return null;
  return getStoryCharaAssetSet(guest);
};

const listFilesIn = (zip: Unzipper, dir: string, ext = ''): Array<string> =>
  zip.fileNames.filter((f) => f.startsWith(`${dir}/`) && f.endsWith(ext)).map((f) => f.slice(dir.length + 1, f.length - ext.length));

const warnBrokenGuestZip = (guest: GuestChara, e: unknown): void => {
  console.warn(`ゲストキャラ「${guest.id}」の既存ZIPが壊れているため作り直す`, e);
};

const openGuestZip = async (guest: GuestChara, file: File): Promise<OpenedGuestZip | null> => {
  try {
    const zip = await Unzipper.open(file);
    const meta = zip.has(ZIP_FILE.entryMeta) ? await zip.readFileAsJsonAsync<Partial<GuestZipMeta>>(ZIP_FILE.entryMeta) : undefined;
    return {
      zip,
      imageFiles: new Set([...(meta?.imageFiles ?? []), ...listFilesIn(zip, ZIP_DIR.image)]),
      voiceIds: new Set([...(meta?.voiceIds ?? []), ...listFilesIn(zip, ZIP_DIR.voice, AUDIO_EXT)]),
      hasFullSet: meta?.hasFullSet === true,
    };
  } catch (e: unknown) {
    warnBrokenGuestZip(guest, e);
    return null;
  }
};

const copyZipEntries = async (guest: GuestChara, from: Unzipper, to: ZipDir): Promise<boolean> => {
  for (const path of from.fileNames) {
    if (path === ZIP_FILE.entryMeta) continue;
    let blob: Blob;
    try {
      blob = await from.readFileAsBlobAsync(path);
    } catch (e: unknown) {
      warnBrokenGuestZip(guest, e);
      return false;
    }
    const segments = path.split('/');
    const filename = segments.pop() ?? '';
    const dir = segments.reduce((d, segment) => d.folder(segment), to);
    await dir.fileAsync(filename, blob);
  }
  return true;
};

const findMissingImageFiles = (requested: ReadonlyArray<string>, attempted: ReadonlySet<string>, isMergeAttempted: boolean): Array<string> => {
  const hasMergeAttempted = isMergeAttempted || [...attempted].some(isMergedCharaImageFile);
  return requested.filter((f) => !attempted.has(f) && !(hasMergeAttempted && isMergedCharaImageFile(f)));
};

const composeGuestZip = async (base: GuestZipBase, options: GuestZipOptions): Promise<GuestZipDraft | null> => {
  const { guest, opened, name, isForced } = base;
  const { circuit, isFullSetIncluded } = options;
  const fullSet = findMissingFullSet(guest, opened, isFullSetIncluded);
  const attemptedImages = opened?.imageFiles ?? new Set<string>();
  const attemptedVoices = opened?.voiceIds ?? new Set<string>();
  const coveredImages = new Set([...attemptedImages, ...(fullSet?.imageFiles ?? [])]);
  const missingImages = findMissingImageFiles(guest.imageFiles, coveredImages, fullSet?.isMergeAttempted ?? false);
  const missingVoices = guest.voiceIds.filter((v) => !attemptedVoices.has(v));
  if (!isForced && !fullSet && !missingImages.length && !missingVoices.length) return null;

  const zip = new ZipDir(undefined, circuit);
  if (opened && !(await copyZipEntries(guest, opened.zip, zip))) return composeGuestZip({ guest, opened: null, name, isForced: true }, options);
  const imageDir = zip.folder(ZIP_DIR.image);
  const voiceDir = zip.folder(ZIP_DIR.voice);
  await Promise.all([
    fullSet?.download(zip),
    downloadRequestedCharaImages(imageDir, guest.id, missingImages),
    downloadVoicesByIds(zip, guest.id, missingVoices),
  ]);

  const isAllAttempted = zip.failedUrlCount === 0;
  const meta: GuestZipMeta = {
    id: guest.id,
    name,
    isFulten: guest.isFulten,
    imageFiles: [...attemptedImages, ...missingImages.filter((f) => isAllAttempted || imageDir.has(f))].toSorted(),
    voiceIds: [...attemptedVoices, ...missingVoices.filter((v) => isAllAttempted || voiceDir.has(getCharaVoiceFile(v)))].toSorted(),
    hasFullSet: (opened?.hasFullSet ?? false) || (!!fullSet && isAllAttempted),
    ...createZipStamp(),
  };
  await zip.fileAsync(ZIP_FILE.entryMeta, JSON.stringify(meta));
  return { blob: await zip.end(), name };
};

const buildGuestZip = async (guest: GuestChara, existing: GuestZipSource | null, options: GuestZipOptions): Promise<GuestZipDraft | null> => {
  if (!existing) return composeGuestZip({ guest, opened: null, name: guest.name ?? guest.id, isForced: false }, options);
  const opened = await openGuestZip(guest, existing.file);
  const name = guest.name ?? existing.name;
  return composeGuestZip({ guest, opened, name, isForced: !opened || name !== existing.name }, options);
};

export const saveGuestChara = async (
  saver: DirectorySaver,
  guest: GuestChara,
  { circuit, isOverwriting = false, isFullSetIncluded = false }: SaveGuestOptions,
): Promise<ZipDownloadResult | null> => {
  const options: GuestZipOptions = { circuit, isFullSetIncluded };
  const build = (existing: GuestZipSource | null) => {
    if (isOverwriting) return buildGuestZip(guest, null, options);
    return buildGuestZip(guest, existing, options);
  };
  const saved = await saver.saveGuest(guest.id, build, circuit.signal);
  if (!saved) return null;
  return { kind: 'zip', completeness: 'complete', deferredGuests: [], ...saved };
};

export const saveGuestCharas = async (guests: ReadonlyArray<GuestChara>, saver: DirectorySaver, context: TransferContext): Promise<Array<string>> => {
  const warnings: Array<string> = [];
  for (const [i, guest] of guests.entries()) {
    context.onProgress?.({ message: 'ゲストキャラを取得中…', done: i, total: guests.length });
    try {
      const saved = await saveGuestChara(saver, guest, { circuit: context.circuit });
      if (saved) warnings.push(...saved.warnings);
    } catch (e: unknown) {
      if (context.circuit.signal.aborted || isFatalRequestError(e)) throw e;
      console.warn(`ゲストキャラ「${guest.id}」の保存に失敗`, e);
      warnings.push(`ゲストキャラ「${[guest.name, guest.id].filter(Boolean).join(' ')}」の保存に失敗: ${toErrorMessage(e)}`);
    }
  }
  return warnings;
};
