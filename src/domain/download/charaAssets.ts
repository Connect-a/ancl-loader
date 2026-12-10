import type { Character, SpecificVoice } from '@/repository/gameData/gameTypes';
import { mergeImageLayers } from '@/utils/imageCanvas';
import type { ZipDir } from '@/domain/download/zipBuilder';
import { SKELETON_EXTS, charaImage, charaVoice } from '@/repository/gameServer/assetUrls';
import { ZIP_DIR, getCharaVoiceFile, getSkeletonFile, isMergedCharaImageFile } from '@/repository/home/zipLayout';
import {
  CHAINED_SD_IMAGES,
  STANDING_MERGED_IMAGES,
  STANDING_MERGE_SOURCES,
  VOICE_PROBE_SETS,
  listCharaImageFiles,
  listCharaMergedImages,
  listCharaVoiceIds,
  type MergedImage,
} from '@/domain/game/charaCatalog';

type CharaImageSet = { base: string; files: ReadonlyArray<string>; mergedImages: ReadonlyArray<MergedImage> };

const mergeImages = async (dir: ZipDir, blobMap: Map<string, Blob>, mergedImages: ReadonlyArray<MergedImage>) => {
  const tasks = new Array<Promise<unknown>>();
  for (const { sources, file } of mergedImages) {
    if (!sources.every((m) => blobMap.has(m))) continue;

    const bitmaps = await Promise.all(sources.map((m) => createImageBitmap(blobMap.get(m)!)));
    const merged = await mergeImageLayers(bitmaps).finally(() => {
      for (const b of bitmaps) b.close();
    });
    if (!merged) break;
    tasks.push(dir.fileAsync(file, merged));
  }
  await Promise.all(tasks);
};

const loadCharaImages = async (dir: ZipDir, { base, files, mergedImages }: CharaImageSet) => {
  const tasks = new Array<Promise<unknown>>();
  const blobMap = new Map<string, Blob>();
  await Promise.all(
    files.map(async (name) => {
      const blob = await dir.fetchBlob(`${base}${name}`);
      if (!blob) return;
      tasks.push(dir.fileAsync(name, blob));
      blobMap.set(name, blob);
    }),
  );

  if (mergedImages.length) tasks.push(mergeImages(dir, blobMap, mergedImages));
  await Promise.all(tasks);
};

export const downloadCharaImageSet = async (imageDir: ZipDir, imageSet: CharaImageSet) => {
  await loadCharaImages(imageDir, imageSet);
  for (const [previous, next] of CHAINED_SD_IMAGES) {
    if (imageDir.has(previous)) await loadCharaImages(imageDir, { base: imageSet.base, files: [next], mergedImages: [] });
  }
};

export const listCharaImageSetFiles = (suffixList: ReadonlyArray<string>): Array<string> => [
  ...suffixList,
  ...CHAINED_SD_IMAGES.map(([, next]) => next),
];

export const downloadRequestedCharaImages = async (imageDir: ZipDir, charaId: string, files: ReadonlyArray<string>) => {
  if (!files.length) return;
  const base = charaImage.getWebUrl(charaId, '');
  const direct = files.filter((f) => !isMergedCharaImageFile(f));
  if (direct.length === files.length) {
    await loadCharaImages(imageDir, { base, files: direct, mergedImages: [] });
    return;
  }
  await loadCharaImages(imageDir, { base, files: [...new Set([...direct, ...STANDING_MERGE_SOURCES])], mergedImages: STANDING_MERGED_IMAGES });
};

export const downloadCharacterImages = async (zipDir: ZipDir, character: Character) => {
  await downloadCharaImageSet(zipDir.folder(ZIP_DIR.image), {
    base: charaImage.getWebUrl(character.chara_id, ''),
    files: listCharaImageFiles(character),
    mergedImages: listCharaMergedImages(character),
  });
};

export const downloadCharaVoices = async (zipDir: ZipDir, character: Character, specificVoices: ReadonlyArray<SpecificVoice>): Promise<void> => {
  const voices = new Set(listCharaVoiceIds(character, specificVoices));
  if (!voices.size) return;

  const voiceDir = zipDir.folder(ZIP_DIR.voice);
  const fetchVoice = (id: string) => voiceDir.fileFromUrlAsync(getCharaVoiceFile(id), charaVoice.getWebUrl(character.chara_id, id));
  await Promise.all([...voices].map(fetchVoice));

  const restTasks = new Array<Promise<unknown>>();
  for (const { probe, rest } of VOICE_PROBE_SETS) {
    if (voiceDir.has(getCharaVoiceFile(probe))) for (const id of rest) restTasks.push(fetchVoice(id));
  }
  await Promise.all(restTasks);
};

export const downloadVoicesByIds = async (zipDir: ZipDir, charaId: string, ids: ReadonlyArray<string>): Promise<void> => {
  if (!ids.length) return;
  const voiceDir = zipDir.folder(ZIP_DIR.voice);
  await Promise.all(ids.map((id) => voiceDir.fileFromUrlAsync(getCharaVoiceFile(id), charaVoice.getWebUrl(charaId, id))));
};

export const downloadSkeleton = (dir: ZipDir, getUrl: (file: string) => string): Promise<unknown> =>
  Promise.all(
    SKELETON_EXTS.map((ext) => {
      const file = getSkeletonFile(ext);
      return dir.fileFromUrlAsync(file, getUrl(file));
    }),
  );
