import { ZipDir } from '@/domain/download/zipBuilder';
import { getNowMs } from '@/utils/clock';
import { toErrorMessage } from '@/utils/errorUtils';
import { formatFileDate } from '@/utils/textFormat';
import { monster, radio } from '@/repository/gameServer/assetUrls';
import type { Enemy, Radio } from '@/repository/gameData/gameTypes';
import { sendAnclLog, type LogEntry } from '@/repository/anclLog';
import { loadGameField, loadGameFields, type GameFieldsLoader } from '@/repository/gameData/gameFields';
import type { ContentKind, ZipCompleteness } from '@/repository/home/homeLayout';
import type { DirectorySaver } from '@/repository/home/zipSaver';
import { ZIP_DIR, ZIP_FILE } from '@/repository/home/zipLayout';
import { downloadSkeleton } from '@/domain/download/charaAssets';
import { downloadRadioSkeleton, downloadStoryCharaAssets, saveGuestCharas } from '@/domain/download/guestCharas';
import { saveMissingSharedFiles, saveSharedResources } from '@/domain/download/sharedResources';
import { createCharaPlanner, createEventPlanner, createMainPlanner } from '@/domain/download/storyPlanner';
import { createAsmrPlanner } from '@/domain/download/asmrPlanner';
import {
  InterruptedDownloadError,
  type CompletenessCounts,
  type DownloadContext,
  type DownloadPlan,
  type DownloadPlanner,
  type DownloadRequest,
  type DownloadResult,
  type GuestChara,
  type ZipDownloadResult,
} from '@/domain/download/downloadPlan';
import { bundledCharaSkeletons, bundledCharacters } from '@/domain/game/charaCatalog';

type CompletenessTally = CompletenessCounts & { failures: number };

type ZipDownloadRequest = Exclude<DownloadRequest, { kind: 'shared' }>;

const EMPTY_COUNTS: CompletenessCounts = { expected: 0, locked: 0, resolved: 0 };

const buildEnemiesZip = async (zip: ZipDir, enemies: Enemy): Promise<void> => {
  const tasks = new Array<Promise<unknown>>();
  for (const enemy of Object.values(enemies)) {
    const enemyDir = zip.folder(`${enemy.section_id}_${enemy.name}`);
    tasks.push(enemyDir.fileAsync(ZIP_FILE.entryMeta, JSON.stringify(enemy)));
    const imageDir = enemyDir.folder(ZIP_DIR.image);
    tasks.push(imageDir.fileFromUrlAsync('icon.png', monster.getGraphicUrl(enemy.img, 'icon.png')));
    tasks.push(imageDir.fileFromUrlAsync('pc.png', monster.getGraphicUrl(enemy.img, 'pc.png')));
    tasks.push(imageDir.fileFromUrlAsync('ok.png', monster.getGraphicUrl(enemy.img, 'ok.png')));
    const skeletonDir = enemyDir.folder(ZIP_DIR.skeleton);
    tasks.push(downloadSkeleton(skeletonDir, (file) => monster.getSpineUrl(enemy.img, file)));
  }
  await Promise.all(tasks);
};

const computeHashCode = (value: object): number =>
  Iterator.from(JSON.stringify(value)).reduce((hash, ch) => ((hash << 5) - hash + ch.charCodeAt(0)) | 0, 0);

const buildRadioZip = async (zip: ZipDir, radioData: Radio): Promise<Array<LogEntry>> => {
  const queryVal = `${getNowMs()}${computeHashCode(radioData.radio_guide)}`;
  const tasks = new Array<Promise<unknown>>();
  tasks.push(zip.fileFromUrlAsync('_番組表.jpg', `${radio.listUrl}?h=${queryVal}`));

  const logPayloads = new Array<LogEntry>();
  for (const guide of Object.values(radioData.radio_guide)) {
    const start = guide.start.replace(':', '');
    for (const x of guide.list) {
      tasks.push(zip.fileFromUrlAsync(`${start}_${guide.name}_${x}.m4a`, radio.getProgramUrl(x)));
      logPayloads.push(['radio', start, guide.name, String(x), queryVal]);
    }
  }
  await Promise.all(tasks);
  return logPayloads;
};

const buildStoryCharasZip = async (dir: ZipDir) => {
  for (const c of bundledCharacters) {
    await downloadStoryCharaAssets(dir.folder(`${c.id}_${c.name}`), c);
  }
  for (const c of bundledCharaSkeletons) {
    await downloadRadioSkeleton(dir.folder(c.name), c.id);
  }
};

const planStoryCharaArchiveDownload = (): DownloadPlan => ({
  subject: { kind: 'storyCharaArchive' },
  locked: 0,
  build: async ({ circuit, onProgress }) => {
    const zip = new ZipDir('キャラクター', circuit);
    onProgress?.({ message: '基本情報のダウンロード中…' });
    await buildStoryCharasZip(zip);
    return { zip };
  },
});

const planEnemiesDownload = async (): Promise<DownloadPlan | null> => {
  const enemies = await loadGameField('enemy');
  if (!enemies) return null;
  return {
    subject: { kind: 'enemies', date: formatFileDate(getNowMs()) },
    locked: 0,
    build: async ({ circuit, onProgress }) => {
      const zip = new ZipDir('エネミー', circuit);
      onProgress?.({ message: 'エネミーのダウンロード中…' });
      await buildEnemiesZip(zip, enemies);
      return { zip };
    },
  };
};

const planRadioDownload = async (): Promise<DownloadPlan | null> => {
  const radioData = await loadGameField('radio');
  if (!radioData) return null;
  return {
    subject: { kind: 'radio', date: formatFileDate(getNowMs()) },
    locked: 0,
    build: async ({ circuit, onProgress }) => {
      const zip = new ZipDir('ラジオ', circuit);
      onProgress?.({ message: 'ラジオのダウンロード中…' });
      const logPayloads = await buildRadioZip(zip, radioData);
      void sendAnclLog(logPayloads);
      return { zip };
    },
  };
};

const judgeCompleteness = ({ expected, locked, resolved, failures }: CompletenessTally): ZipCompleteness => {
  if (failures > 0 || resolved < expected - locked) return 'broken';
  if (locked > 0) return 'incomplete';
  return 'complete';
};

const savePlan = async (plan: DownloadPlan, saver: DirectorySaver, context: DownloadContext): Promise<ZipDownloadResult> => {
  const { zip, counts = EMPTY_COUNTS, finalize, guests = [], sharedData = [], sharedFiles = [] } = await plan.build(context);
  const sharedFailures = await saveMissingSharedFiles(saver, sharedFiles, context);
  const completeness = judgeCompleteness({ ...counts, failures: zip.failedUrlCount + sharedFailures });
  await finalize?.(completeness);
  context.onProgress?.({ message: '保存中…' });
  context.circuit.signal.throwIfAborted();
  const blob = await zip.end();
  const saved = await saver.save(blob, plan.subject, completeness, context.circuit.signal);
  const savedWarnings = [...saved.warnings, ...(await saver.saveSharedData(sharedData))];
  const isDeferred = (guest: GuestChara): boolean => context.deferredGuestIds?.has(guest.id) === true;
  const deferredGuests = guests.filter(isDeferred);
  const targets = guests.filter((g) => !isDeferred(g));
  try {
    const guestWarnings = await saveGuestCharas(targets, saver, context);
    return { kind: 'zip', completeness, bytes: saved.bytes, warnings: [...savedWarnings, ...guestWarnings], deferredGuests };
  } catch (e: unknown) {
    const warnings = [...savedWarnings, `ゲストキャラの保存を中止しました: ${toErrorMessage(e)}`];
    throw new InterruptedDownloadError({ kind: 'zip', completeness, bytes: saved.bytes, warnings, deferredGuests }, e);
  }
};

const executeInFork = async <T>(context: DownloadContext, execute: (context: DownloadContext) => Promise<T>): Promise<T> => {
  const circuit = context.circuit.fork();
  try {
    return await execute({ ...context, circuit });
  } catch (e: unknown) {
    circuit.abort(e);
    throw e;
  }
};

export const executePlan = (plan: DownloadPlan, saver: DirectorySaver, context: DownloadContext): Promise<ZipDownloadResult> =>
  executeInFork(context, (forked) => savePlan(plan, saver, forked));

export const createDownloadPlanner = (kind: ContentKind, loadFields: GameFieldsLoader = loadGameFields): Promise<DownloadPlanner> => {
  switch (kind) {
    case 'chara':
      return createCharaPlanner(loadFields);
    case 'main':
      return createMainPlanner(loadFields);
    case 'event':
      return createEventPlanner(loadFields);
    case 'asmr':
      return createAsmrPlanner(loadFields);
  }
};

const findPlan = async (request: ZipDownloadRequest): Promise<DownloadPlan | null> => {
  switch (request.kind) {
    case 'storyCharaArchive':
      return planStoryCharaArchiveDownload();
    case 'enemies':
      return planEnemiesDownload();
    case 'radio':
      return planRadioDownload();
    case 'chara':
    case 'main':
    case 'event':
    case 'asmr':
      return (await createDownloadPlanner(request.kind)).getPlan(request.id);
  }
};

const resolveDownloadPlan = async (request: ZipDownloadRequest): Promise<DownloadPlan> => {
  const plan = await findPlan(request);
  if (!plan) throw new Error(`データがありません（${'id' in request ? request.id : request.kind}）`);
  return plan;
};

export const executeRequest = async (request: DownloadRequest, saver: DirectorySaver, context: DownloadContext): Promise<DownloadResult> => {
  if (request.kind === 'shared') {
    return executeInFork(context, async (forked) => {
      const result = await saveSharedResources(saver, forked);
      if (forked.circuit.signal.aborted) throw new InterruptedDownloadError(result, forked.circuit.signal.reason);
      return result;
    });
  }
  return executePlan(await resolveDownloadPlan(request), saver, context);
};
