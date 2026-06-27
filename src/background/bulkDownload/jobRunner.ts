import { browser } from 'wxt/browser';
import {
  unwrapDownloadError,
  type DownloadContext,
  type DownloadPlanner,
  type GuestChara,
  type ZipDownloadResult,
} from '@/domain/download/downloadPlan';
import { createDownloadPlanner, executePlan } from '@/domain/download/downloadRunner';
import { saveGuestChara, saveGuestCharas } from '@/domain/download/guestCharas';
import { sleep, warnOnRejection } from '@/utils/asyncControl';
import { getNowMs } from '@/utils/clock';
import { toErrorMessage, type OkOrFailure } from '@/utils/errorUtils';
import { clearActionBadge, setActionBadge } from '@/repository/actionBadge';
import {
  assertGameServerReady,
  assertServerOpen,
  createRequestCircuit,
  GameRequestError,
  isFatalRequestError,
  type RequestCircuit,
} from '@/repository/gameServer/serverClient';
import { DirectorySaver } from '@/repository/home/zipSaver';
import { indexSavedCompleteness, isSavedAtBest } from '@/repository/home/homeLayout';
import { loadCachedFields } from '@/repository/gameData/gameFields';
import { indexHomeDirectory, loadHomeRootAccess } from '@/repository/home/homeDirectory';
import {
  bulkDownloadNotifyItem,
  bulkDownloadRunItem,
  bulkDownloadProgressItem,
  computeBulkDownloadStats,
  findNextPendingBulkDownloadItem,
  getBulkDownloadItemLabel,
  isBulkDownloadRunLive,
  resolveBulkIntervalMin,
  resolveContentKind,
  type BulkDownloadEndKind,
  type BulkDownloadJob,
  type BulkDownloadRun,
  type BulkDownloadStartRequest,
  type BulkDownloadItemResult,
  type BulkDownloadOutcome,
  type BulkDownloadPageOrigin,
} from '@/domain/backgroundContract';
import {
  countItemAttempt,
  discardBulkDownloadWork,
  listDeferredGuests,
  readLiveBulkDownloadRun,
  recordDeferredGuests,
  resetBulkDownloadWork,
  updateBulkDownloadRun,
  updateQueuedBulkDownloadRun,
} from '@/background/bulkDownload/runRecords';

type ActiveJob = { jobId: string; circuit: RequestCircuit; completion: Promise<void> };

type ItemReport = { result: BulkDownloadItemResult; deferredGuests: ReadonlyArray<GuestChara> };

type QueueContext = { job: BulkDownloadJob; dir: FileSystemDirectoryHandle; circuit: RequestCircuit };

type ItemResults = Readonly<Record<string, BulkDownloadItemResult>>;

export const BULK_DOWNLOAD_ALARM_NAME = 'bulkDownload';

const HEARTBEAT_MIN = 0.5;
const FAIL_STREAK_LIMIT = 5;
const ITEM_ATTEMPT_LIMIT = 2;
const PREFETCH_GAP_MS = 2_000;

// NOTE: SW再起動後も復元できるよう、通知IDに遷移先routeを埋め込む。
const NAV_PREFIX = 'nav:';

let active: ActiveJob | null = null;

let prefetchedJobId: string | null = null;

let settlingRun: Promise<void> = Promise.resolve();

// HACK: SWのidleタイマー（30秒）はfetch/FS待ちで延びないため、拡張API呼び出しで維持する。
let keepAliveTimer: ReturnType<typeof setInterval> | undefined;

const buildBulkDownloadJob = (request: BulkDownloadStartRequest): BulkDownloadJob => {
  const base = { label: request.label, isOverwriting: request.isOverwriting, id: crypto.randomUUID(), startedAt: getNowMs() };
  // NOTE: storyCharaはCDNのアセットだけを取得し、ゲームAPIを呼ばないため間隔を置かない。
  if (request.origin === 'storyChara') return { ...base, origin: request.origin, items: request.items, intervalMs: 0 };
  return { ...base, origin: request.origin, items: request.items, intervalMs: resolveBulkIntervalMin(request.intervalMin) * 60_000 };
};

const countRecentBulkDownloadFailures = (results: ItemResults): number => {
  const latestFirst = Object.values(results).toSorted((a, b) => b.at - a.at);
  const lastSettledIndex = latestFirst.findIndex((r) => r.status !== 'failed');
  if (lastSettledIndex === -1) return latestFirst.length;
  return lastSettledIndex;
};

const createBulkNavNotification = (title: string, message: string): Promise<string> =>
  browser.notifications.create(`${NAV_PREFIX}/bulkDownload`, {
    type: 'basic',
    iconUrl: browser.runtime.getURL('/icons/128.png'),
    title,
    message,
  });

export const registerBulkDownloadAlertClicks = (): void => {
  browser.notifications.onClicked.addListener(async (id) => {
    if (!id.startsWith(NAV_PREFIX)) return;
    await browser.notifications.clear(id);
    await browser.tabs.create({ url: browser.runtime.getURL(`/app.html#${id.slice(NAV_PREFIX.length)}`) });
  });
};

const notifyOutcome = async ({ job, results }: BulkDownloadRun, outcome: BulkDownloadOutcome): Promise<void> => {
  if (outcome.kind === 'stopped') return;
  const isNotificationEnabled = await bulkDownloadNotifyItem.getValue();
  if (outcome.kind === 'error') {
    await setActionBadge('!', '#d32f2f');
    if (isNotificationEnabled)
      await createBulkNavNotification(`一括ダウンロードが停止しました（${job.label}）`, outcome.message || '異常停止しました');
    return;
  }
  await setActionBadge('✓', '#2e7d32');
  if (!isNotificationEnabled) return;
  const s = computeBulkDownloadStats(job.items, results);
  await createBulkNavNotification(`一括ダウンロード完了（${job.label}）`, `${s.done}件完了（スキップ ${s.skipped} / 失敗 ${s.failed}）`);
};

const ensureHeartbeat = (): Promise<void> => browser.alarms.create(BULK_DOWNLOAD_ALARM_NAME, { periodInMinutes: HEARTBEAT_MIN });

const settleRun = async (jobId: string, outcome: BulkDownloadOutcome): Promise<void> => {
  const run = await updateBulkDownloadRun(jobId, (cur) => ({ ...cur, state: { phase: 'finished', at: getNowMs(), outcome } }));
  if (!run) return;
  await Promise.all([browser.alarms.clear(BULK_DOWNLOAD_ALARM_NAME), discardBulkDownloadWork(jobId)]);
  await notifyOutcome(run, outcome);
};

// NOTE: 画面は「完了」の保存を見た時点で確認を送るため、バッジを付ける前に消す要求が届くことがある。消す側はこれを待つ。
const finishRun = (jobId: string, outcome: BulkDownloadOutcome): Promise<void> => {
  const settling = settleRun(jobId, outcome);
  // NOTE: 失敗はfinishRunの呼び出し元が受け取るため、待つ側では捨てる。
  settlingRun = settling.catch(() => undefined);
  return settling;
};

const requireWritable = async (): Promise<FileSystemDirectoryHandle> => {
  const access = await loadHomeRootAccess();
  if (access.status === 'unset') throw new Error('ホームディレクトリが未設定です（ページを開いて選択してください）');
  if (access.status === 'ungranted') throw new Error('権限が必要です（ページを開いて再許可してください）');
  return access.root;
};

const createBulkDownloadPlanner = (origin: BulkDownloadPageOrigin): Promise<DownloadPlanner> =>
  createDownloadPlanner(resolveContentKind(origin), loadCachedFields);

// NOTE: 一括ダウンロードの対象でない項目も、解放済みならIDを先に解決し、追加データにためてログへ送る。対象の項目を先に解決する。
const listPrefetchIds = (job: BulkDownloadJob, planner: DownloadPlanner): Array<string> => {
  const targetIds = job.items.map((it) => it.id);
  const targetIdSet = new Set(targetIds);
  return [...targetIds, ...planner.ids.filter((id) => !targetIdSet.has(id))];
};

const prefetchIds = async (job: BulkDownloadJob, deadline: number, circuit: RequestCircuit): Promise<boolean> => {
  if (job.origin === 'storyChara') return true;
  const planner = await createBulkDownloadPlanner(job.origin);
  for (const id of listPrefetchIds(job, planner)) {
    if (circuit.signal.aborted || getNowMs() >= deadline) return false;
    try {
      await planner.getPlan(id)?.resolveIds({ circuit, gapMs: PREFETCH_GAP_MS });
    } catch (e: unknown) {
      if (circuit.signal.aborted || isFatalRequestError(e)) throw e;
      console.warn(`bulkDownload: 「${id}」のIDの先読みに失敗`, e);
    }
  }
  return true;
};

const idleUntil = async (job: BulkDownloadJob, nextAt: number, circuit: RequestCircuit): Promise<void> => {
  if (prefetchedJobId !== job.id && (await prefetchIds(job, nextAt, circuit))) prefetchedJobId = job.id;
  await sleep(Math.max(0, nextAt - getNowMs()), circuit.signal);
};

const waitInterval = async (job: BulkDownloadJob, circuit: RequestCircuit): Promise<boolean> => {
  const nextAt = getNowMs() + job.intervalMs;
  if (!(await updateQueuedBulkDownloadRun(job.id, (cur) => ({ ...cur, state: { phase: 'waiting', nextAt } })))) return false;
  await idleUntil(job, nextAt, circuit);
  return true;
};

const skipSavedItems = async (job: BulkDownloadJob, signal: AbortSignal): Promise<boolean> => {
  if (job.origin === 'storyChara' || job.isOverwriting || !job.items.length) return true;
  const dir = await requireWritable();
  const planner = await createBulkDownloadPlanner(job.origin);
  const index = await indexHomeDirectory(dir, signal);
  const saved = indexSavedCompleteness(index.keys());
  const at = getNowMs();
  const skipped = job.items.filter((it) => {
    const plan = planner.getPlan(it.id);
    return !!plan && isSavedAtBest(plan.subject, plan.locked, saved);
  });
  if (!skipped.length) return true;
  const run = await updateBulkDownloadRun(job.id, (cur) => {
    const results = { ...cur.results };
    for (const it of skipped) results[it.id] ??= { status: 'skipped', at };
    return { ...cur, results };
  });
  return run !== null;
};

const findDeferredGuestIds = (job: BulkDownloadJob, results: ItemResults, itemId: string): Set<string> => {
  if (job.origin !== 'chara') return new Set();
  return new Set(job.items.filter((it) => it.id !== itemId && !results[it.id]).map((it) => it.id));
};

const buildDoneReport = ({ bytes, completeness, warnings, deferredGuests }: ZipDownloadResult): ItemReport => {
  const result: Extract<BulkDownloadItemResult, { status: 'done' }> = { status: 'done', at: getNowMs(), bytes, completeness };
  if (warnings.length) result.warnings = warnings;
  return { result, deferredGuests };
};

const buildBareReport = (result: BulkDownloadItemResult): ItemReport => ({ result, deferredGuests: [] });

const saveItem = async ({ job, dir }: QueueContext, itemId: string, context: DownloadContext): Promise<ItemReport> => {
  if (job.origin === 'storyChara') {
    const guest = job.items.find((it) => it.id === itemId);
    if (!guest) throw new Error('データ無し');
    const saved = await saveGuestChara(new DirectorySaver(dir), guest, {
      circuit: context.circuit,
      isOverwriting: job.isOverwriting,
      isFullSetIncluded: true,
    });
    if (!saved) return buildBareReport({ status: 'skipped', at: getNowMs() });
    return buildDoneReport(saved);
  }
  // NOTE: 先読みや前の項目が記録したIDの解決結果・拒否と、ゲームで進んだ解放状況を反映するため、項目ごとに作り直す。読み込みはloadCachedFieldsのキャッシュに当たる。
  const plan = (await createBulkDownloadPlanner(job.origin)).getPlan(itemId);
  if (!plan) throw new Error('データ無し');
  return buildDoneReport(await executePlan(plan, new DirectorySaver(dir), context));
};

const downloadItem = async (queue: QueueContext, itemId: string, results: ItemResults): Promise<ItemReport> => {
  const { job, circuit } = queue;
  try {
    return await saveItem(queue, itemId, {
      circuit,
      isRetryingRejected: false,
      onProgress: (progress) =>
        warnOnRejection('bulkDownload: 進捗の書き込みに失敗', bulkDownloadProgressItem.setValue({ ...progress, jobId: job.id, itemId })),
      deferredGuestIds: findDeferredGuestIds(job, results, itemId),
    });
  } catch (e: unknown) {
    const { cause, partial } = unwrapDownloadError(e);
    if (partial?.kind === 'zip') return buildDoneReport(partial);
    if (circuit.signal.aborted || isFatalRequestError(cause)) throw cause;
    return buildBareReport({ status: 'failed', at: getNowMs(), error: toErrorMessage(cause) });
  }
};

const startItem = async (queue: QueueContext, itemId: string, results: ItemResults): Promise<ItemReport | null> => {
  const { job } = queue;
  if ((await countItemAttempt(job.id, itemId)) > ITEM_ATTEMPT_LIMIT)
    return buildBareReport({ status: 'failed', at: getNowMs(), error: `処理の途中で${ITEM_ATTEMPT_LIMIT}回中断したため飛ばしました。` });
  const started = await updateQueuedBulkDownloadRun(job.id, (cur) => ({ ...cur, state: { phase: 'running', itemId } }));
  if (!started) return null;
  return downloadItem(queue, itemId, results);
};

// NOTE: 保存済みの項目が後回しにしたゲストを、止めたときも保存する。後回しにした先の項目は、止めると保存されないため。
const saveDeferredGuestsAndFinish = async (jobId: string, endKind: BulkDownloadEndKind, circuit: RequestCircuit): Promise<void> => {
  const guests = await listDeferredGuests(jobId);
  if (!guests.length) return finishRun(jobId, { kind: endKind });
  const dir = await requireWritable();
  const guestWarnings = await saveGuestCharas(guests, new DirectorySaver(dir), { circuit });
  if (!guestWarnings.length) return finishRun(jobId, { kind: endKind });
  return finishRun(jobId, { kind: endKind, guestWarnings });
};

const completeQueue = async (job: BulkDownloadJob, circuit: RequestCircuit): Promise<void> => {
  const marked = await updateQueuedBulkDownloadRun(job.id, (cur) => ({ ...cur, state: { phase: 'savingGuests', endKind: 'done' } }));
  if (!marked) return;
  return saveDeferredGuestsAndFinish(job.id, 'done', circuit);
};

const runQueue = async (job: BulkDownloadJob, circuit: RequestCircuit): Promise<void> => {
  for (;;) {
    const run = await readLiveBulkDownloadRun(job.id);
    if (!run || run.state.phase === 'savingGuests') return;
    const item = findNextPendingBulkDownloadItem(job.items, run.results);
    if (!item) return completeQueue(job, circuit);

    const queue: QueueContext = { job, dir: await requireWritable(), circuit };
    const sentBefore = circuit.sentCount;
    const report = await startItem(queue, item.id, run.results);
    if (!report) return;

    // NOTE: 結果より先に書く。結果を書く前に止まっても、項目を処理し直すときに同じキーへ上書きされる。
    await recordDeferredGuests(job.id, item.id, report.deferredGuests);
    const { result } = report;
    const written = await updateBulkDownloadRun(job.id, (cur) => ({ ...cur, results: { ...cur.results, [item.id]: result } }));
    if (!written) return;

    const failStreak = countRecentBulkDownloadFailures(written.results);
    if (result.status === 'failed' && failStreak >= FAIL_STREAK_LIMIT) {
      throw new Error(`連続${failStreak}回失敗のため停止（最後: ${getBulkDownloadItemLabel(item)}: ${result.error}）`);
    }
    if (!findNextPendingBulkDownloadItem(job.items, written.results)) return completeQueue(job, circuit);

    const hasSentRequests = circuit.sentCount > sentBefore;
    if (hasSentRequests && !(await waitInterval(job, circuit))) return;
  }
};

const runJob = async (jobId: string, circuit: RequestCircuit): Promise<void> => {
  const run = await readLiveBulkDownloadRun(jobId);
  if (!run) return;
  const { job, state } = run;

  switch (state.phase) {
    case 'scanning':
      if (!(await skipSavedItems(job, circuit.signal))) return;
      return runQueue(job, circuit);
    case 'waiting':
      await idleUntil(job, state.nextAt, circuit);
      return runQueue(job, circuit);
    case 'running':
      if (!(await waitInterval(job, circuit))) return;
      return runQueue(job, circuit);
    case 'savingGuests':
      return saveDeferredGuestsAndFinish(job.id, state.endKind, circuit);
  }
};

const runJobAndFinishOnError = async (jobId: string, circuit: RequestCircuit): Promise<void> => {
  try {
    await runJob(jobId, circuit);
  } catch (e: unknown) {
    if (isFatalRequestError(e)) return finishRun(jobId, { kind: 'error', message: e.message, isTokenInvalid: e.failure.kind === 'tokenInvalid' });
    if (circuit.signal.aborted) return;
    console.warn('bulkDownload: エラーで停止', e);
    return finishRun(jobId, { kind: 'error', message: toErrorMessage(e), isTokenInvalid: false });
  }
};

// NOTE: SWには例外の受け手が無いため、ここで止める。circuitを中断した実行は、同じjobIdでも走らせ直す（止めた後のゲストの保存）。
const launch = (jobId: string): void => {
  if (active?.jobId === jobId && !active.circuit.signal.aborted) return;
  const previous = active;
  previous?.circuit.abort();
  const circuit = createRequestCircuit();
  keepAliveTimer ??= setInterval(() => warnOnRejection('bulkDownload: アラームの確認に失敗', browser.alarms.get(BULK_DOWNLOAD_ALARM_NAME)), 20_000);
  const completion = (async () => {
    try {
      await previous?.completion;
      await runJobAndFinishOnError(jobId, circuit);
    } catch (e: unknown) {
      console.warn('bulkDownload: 実行が異常終了', e);
    } finally {
      if (active?.circuit === circuit) {
        active = null;
        clearInterval(keepAliveTimer);
        keepAliveTimer = undefined;
      }
    }
  })();
  active = { jobId, circuit, completion };
};

const abortActiveJob = (jobId: string): void => {
  if (active?.jobId === jobId) active.circuit.abort();
};

export const tickBulkDownload = async (): Promise<void> => {
  const run = await bulkDownloadRunItem.getValue();
  if (!isBulkDownloadRunLive(run)) {
    await browser.alarms.clear(BULK_DOWNLOAD_ALARM_NAME);
    return;
  }
  if (!(await browser.alarms.get(BULK_DOWNLOAD_ALARM_NAME))) await ensureHeartbeat();
  launch(run.job.id);
};

const assertJobReady = (job: BulkDownloadJob): Promise<void> => {
  if (job.origin === 'storyChara') return assertServerOpen();
  return assertGameServerReady();
};

export const startBulkDownload = async (request: BulkDownloadStartRequest): Promise<OkOrFailure> => {
  if (!request.items.length) return { ok: false, message: '対象がありません' };
  const job = buildBulkDownloadJob(request);
  try {
    await assertJobReady(job);
  } catch (e: unknown) {
    if (e instanceof GameRequestError) return { ok: false, message: e.message };
    throw e;
  }

  const fresh: BulkDownloadRun = { job, state: { phase: 'scanning' }, results: {} };
  const placed = await bulkDownloadRunItem.update((run) => {
    if (isBulkDownloadRunLive(run)) return null;
    return fresh;
  });
  if (!placed) return { ok: false, message: '実行中の一括ダウンロードがあります。停止してから開始してください' };

  await resetBulkDownloadWork(job.id);
  await clearActionBadge();
  await ensureHeartbeat();
  launch(job.id);
  return { ok: true };
};

// NOTE: 項目の処理を止め、後回しにしたゲストの保存へ移す。ゲストの保存中にもう一度止めると、保存せずに終える。
export const stopBulkDownload = async (jobId: string): Promise<void> => {
  const marked = await updateQueuedBulkDownloadRun(jobId, (cur) => ({ ...cur, state: { phase: 'savingGuests', endKind: 'stopped' } }));
  if (!marked) {
    await finishRun(jobId, { kind: 'stopped' });
    abortActiveJob(jobId);
    return;
  }
  abortActiveJob(jobId);
  launch(jobId);
};

// NOTE: データの削除の前に呼ぶため、後回しにしたゲストを保存せず、走っている処理が止まるまで待つ。
export const haltBulkDownload = async (): Promise<void> => {
  const run = await bulkDownloadRunItem.getValue();
  if (isBulkDownloadRunLive(run)) await finishRun(run.job.id, { kind: 'stopped' });
  const running = active;
  running?.circuit.abort();
  await running?.completion;
};

export const acknowledgeBulkDownloadOutcome = async (): Promise<void> => {
  await settlingRun;
  await clearActionBadge();
};

export const clearBulkDownload = async (jobId: string): Promise<void> => {
  const isRemoved = await bulkDownloadRunItem.removeIf((run) => run?.job.id === jobId && !isBulkDownloadRunLive(run));
  if (!isRemoved) return;
  await Promise.all([clearActionBadge(), bulkDownloadProgressItem.setValue(null), discardBulkDownloadWork(jobId)]);
};
