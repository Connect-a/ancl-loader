import { ZipDir } from '@/domain/download/zipBuilder';
import { eventAssets } from '@/repository/gameServer/assetUrls';
import type { AsmrChapter, AsmrSection } from '@/repository/gameData/gameTypes';
import { resolveChapterIds, type ChapterIdScope } from '@/domain/download/contentIdResolver';
import { listAsmrPageFiles } from '@/repository/gameServer/asmrPage';
import { countUnaskable, createAsmrAskRule, getAsmrPriceYen, loadAsmrUnlocks } from '@/domain/game/unlockState';
import type { GameFieldsLoader } from '@/repository/gameData/gameFields';
import type { BuiltZip, DownloadContext, DownloadPlanner } from '@/domain/download/downloadPlan';
import { ZIP_FILE, createZipStamp, getAsmrChapterFolderName, type AsmrSectionZipMeta } from '@/repository/home/zipLayout';

type ResolvedChapter = Pick<AsmrChapter, 'name' | 'order'> & { chapterId: string };

/** NOTE: 未開放セクションはチャプターIDを解決できない。 */
type AsmrSectionInput = ChapterIdScope & { section: AsmrSection };

const downloadChapter = async (dir: ZipDir, chapter: ResolvedChapter): Promise<boolean> => {
  const blob = await dir.fetchBlob(eventAssets.getAsmrHtmlUrl(chapter.chapterId));
  if (!blob) return false;
  const html = await blob.text();

  const chapterDir = dir.folder(getAsmrChapterFolderName(chapter.order, chapter.name));
  const tasks = new Array<Promise<unknown>>();
  tasks.push(chapterDir.fileAsync(ZIP_FILE.asmrSource, html));
  const { imageFiles, voiceFiles } = listAsmrPageFiles(html);
  for (const file of imageFiles) {
    tasks.push(chapterDir.fileFromUrlAsync(file, eventAssets.getImageUrl(chapter.chapterId, file)));
  }
  for (const file of voiceFiles) {
    tasks.push(chapterDir.fileFromUrlAsync(file, eventAssets.getVoiceUrl(chapter.chapterId, file)));
  }
  await Promise.all(tasks);
  return true;
};

const countLockedChapters = ({ chapters, rule }: AsmrSectionInput): number =>
  countUnaskable(
    rule,
    chapters.map((ch) => ch.ch_id),
  );

const resolveChapters = async (
  input: AsmrSectionInput,
  context: DownloadContext,
): Promise<{ resolvable: Array<ResolvedChapter>; locked: number }> => {
  const { chapters } = input;
  const idMap = await resolveChapterIds(input, { circuit: context.circuit, isRetryingRejected: context.isRetryingRejected });
  return {
    resolvable: chapters.flatMap((ch) => {
      const chapterId = idMap.get(ch.ch_id);
      return chapterId ? [{ ...ch, chapterId }] : [];
    }),
    locked: chapters.length - idMap.size,
  };
};

const buildAsmrSectionZip = async (input: AsmrSectionInput, context: DownloadContext): Promise<BuiltZip> => {
  const { section, chapters } = input;
  const sample: ResolvedChapter | null = section.sample_id ? { chapterId: section.sample_id, name: 'サンプル', order: 0 } : null;

  const zip = new ZipDir(section.name, context.circuit);
  context.onProgress?.({ message: 'セクションのダウンロード中…' });
  const { resolvable, locked } = await resolveChapters(input, context);

  const meta: AsmrSectionZipMeta = { ...section, ...createZipStamp() };
  const tasks = new Array<Promise<unknown>>();
  tasks.push(zip.fileAsync(ZIP_FILE.sectionMeta, JSON.stringify(meta)));
  tasks.push(zip.fileFromUrlAsync(`${section.img}.jpg`, eventAssets.getSectionThumbUrl(section.img)));
  if (getAsmrPriceYen(section) != null) {
    tasks.push(zip.fileFromUrlAsync(`${section.section_id}_mod.jpg`, eventAssets.getShopImageUrl(section.section_id)));
  }
  if (sample) tasks.push(downloadChapter(zip, sample));

  if (resolvable.length) context.onProgress?.({ message: 'チャプターのダウンロード中…' });
  const chapterTask = Promise.all(resolvable.map((ch) => downloadChapter(zip, ch)));

  const [downloaded] = await Promise.all([chapterTask, ...tasks]);
  const counts = { expected: chapters.length, locked, resolved: downloaded.filter(Boolean).length };
  return { zip, counts };
};

export const createAsmrPlanner = async (loadFields: GameFieldsLoader): Promise<DownloadPlanner> => {
  const unlocks = await loadAsmrUnlocks(loadFields);
  return {
    ids: Object.keys(unlocks.voice?.all.section ?? {}),
    getPlan: (id) => {
      const section = unlocks.voice?.all.section[id];
      const chapters = unlocks.voice?.all.chapter[id];
      if (!section || !chapters?.length) return null;
      const input: AsmrSectionInput = { section, chapters, rule: createAsmrAskRule(id, unlocks) };
      return {
        subject: { kind: 'asmr', id, name: section.name },
        locked: countLockedChapters(input),
        resolveIds: (options) => resolveChapterIds(input, options),
        build: (context) => buildAsmrSectionZip(input, context),
      };
    },
  };
};
