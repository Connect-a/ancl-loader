import { computed, onScopeDispose, reactive, ref } from 'vue';
import { toErrorMessage } from '@/utils/errorUtils';
import { sleep } from '@/utils/asyncControl';
import { getNowMs } from '@/utils/clock';
import {
  API_WRITE_GAP_MS,
  createRequestCircuit,
  getApiReadyAt,
  isFatalRequestError,
  type RequestCircuit,
} from '@/repository/gameServer/serverClient';

type PacedTask<T> = {
  queue: ReadonlyArray<T>;
  getGroupKey: (item: T) => string;
  groupLabel: string;
  getLabel: (item: T) => string;
  execute: (item: T, circuit: RequestCircuit) => Promise<string>;
  startMessage: string;
  formatSummary: (result: PacedRunResult) => string;
};

type PacedLogEntry = { color: string; text: string };

type PacedRunResult = {
  outcome: 'completed' | 'stopped' | 'aborted' | 'busy';
  doneCount: number;
  failedCount: number;
  skippedCount: number;
};

export type PacedRunner = ReturnType<typeof usePacedRunner>;

const PACED_OUTCOME_LABEL: Readonly<Record<PacedRunResult['outcome'], string>> = {
  completed: '完了',
  stopped: '停止',
  aborted: '中止',
  busy: '別の処理を実行中です。',
};

const PACED_RUN_LOCK_NAME = 'gameServer:pacedRun';
const MAX_CONSECUTIVE_FAILURES = 3;
const LOG_LIMIT = 200;

const activeRunnerId = ref<symbol | null>(null);

export const estimatePacedMinutes = (callCount: number): number => Math.ceil((callCount * API_WRITE_GAP_MS) / 60_000);

const createRunResult = (outcome: PacedRunResult['outcome']): PacedRunResult => ({ outcome, doneCount: 0, failedCount: 0, skippedCount: 0 });

const getSummaryColor = (outcome: PacedRunResult['outcome']): string => {
  if (outcome === 'completed') return 'info';
  return 'warning';
};

export const usePacedRunner = () => {
  const runnerId = Symbol();
  const processedCount = ref(0);
  const totalCount = ref(0);
  const currentLabel = ref('');
  const secondsUntilNextCall = ref(0);
  const logEntries = ref<Array<PacedLogEntry>>([]);

  let stopController: AbortController | null = null;

  const isRunning = computed(() => activeRunnerId.value === runnerId);
  const isAnyRunning = computed(() => activeRunnerId.value !== null);

  const appendLog = (color: string, text: string) => {
    logEntries.value = [...logEntries.value, { color, text }].slice(-LOG_LIMIT);
  };

  const waitForTurn = async (signal: AbortSignal): Promise<boolean> => {
    for (;;) {
      const rest = (await getApiReadyAt(API_WRITE_GAP_MS)) - getNowMs();
      secondsUntilNextCall.value = Math.max(0, Math.ceil(rest / 1000));
      if (rest <= 0 || signal.aborted) break;
      try {
        await sleep(Math.min(rest, 1000), signal);
      } catch {
        // NOTE: sleepは中断のときだけ拒否する。中断は直後のsignal.abortedで扱う。
        break;
      }
    }
    secondsUntilNextCall.value = 0;
    return !signal.aborted;
  };

  const stop = () => stopController?.abort();

  // NOTE: 停止は待機の中断にだけ使う。circuitを止めると、ゲームへの書き込みがリクエストの途中で切れる。
  const runTaskExclusive = async <T>(task: PacedTask<T>): Promise<PacedRunResult> => {
    const result = createRunResult('completed');
    activeRunnerId.value = runnerId;
    stopController = new AbortController();
    const { signal } = stopController;
    const circuit = createRequestCircuit();
    processedCount.value = 0;
    totalCount.value = task.queue.length;
    const abandoned = new Set<string>();
    let consecutiveFailures = 0;
    appendLog('info', task.startMessage);
    try {
      for (const item of task.queue) {
        const groupKey = task.getGroupKey(item);
        if (abandoned.has(groupKey)) {
          result.skippedCount += 1;
          processedCount.value += 1;
          continue;
        }
        if (!(await waitForTurn(signal))) {
          result.outcome = 'stopped';
          break;
        }
        currentLabel.value = task.getLabel(item);
        try {
          const detail = await task.execute(item, circuit);
          result.doneCount += 1;
          processedCount.value += 1;
          consecutiveFailures = 0;
          appendLog('success', `${currentLabel.value}${detail}`);
        } catch (e: unknown) {
          const message = toErrorMessage(e);
          result.failedCount += 1;
          processedCount.value += 1;
          if (isFatalRequestError(e)) {
            appendLog('error', `${currentLabel.value} ${message} — 全体を中止`);
            result.outcome = 'aborted';
            break;
          }
          abandoned.add(groupKey);
          appendLog('error', `${currentLabel.value} ${message} — ${task.groupLabel}を中断`);
          consecutiveFailures += 1;
          if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
            appendLog('error', `連続${MAX_CONSECUTIVE_FAILURES}回失敗したため中止`);
            result.outcome = 'aborted';
            break;
          }
        }
      }
    } finally {
      currentLabel.value = '';
      stopController = null;
      activeRunnerId.value = null;
    }
    appendLog(getSummaryColor(result.outcome), `${PACED_OUTCOME_LABEL[result.outcome]}: ${task.formatSummary(result)}`);
    return result;
  };

  const reportBusy = (): PacedRunResult => {
    appendLog('warning', PACED_OUTCOME_LABEL.busy);
    return createRunResult('busy');
  };

  const runTask = async <T>(task: PacedTask<T>): Promise<PacedRunResult> => {
    if (activeRunnerId.value) return reportBusy();
    const result = await navigator.locks.request(PACED_RUN_LOCK_NAME, { ifAvailable: true }, async (lock) => {
      if (!lock) return null;
      return runTaskExclusive(task);
    });
    return result ?? reportBusy();
  };

  onScopeDispose(stop);

  return reactive({ isRunning, isAnyRunning, processedCount, totalCount, currentLabel, secondsUntilNextCall, logEntries, runTask, stop });
};
