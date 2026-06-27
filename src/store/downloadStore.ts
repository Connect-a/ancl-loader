import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import {
  unwrapDownloadError,
  type DownloadProgress,
  type DownloadRequest,
  type DownloadResult,
  type FileSetCounts,
} from '@/domain/download/downloadPlan';
import { executeRequest } from '@/domain/download/downloadRunner';
import { getRequestKey, type ZipCompleteness } from '@/repository/home/homeLayout';
import { toErrorMessage } from '@/utils/errorUtils';
import { formatSize } from '@/utils/textFormat';
import { createRequestCircuit, GameRequestError, type RequestCircuit } from '@/repository/gameServer/serverClient';
import { isDirectoryPickerSupported, useHomeDirStore } from '@/store/homeDirStore';

export type DownloadOutcome =
  | { kind: 'done'; result: DownloadResult }
  | { kind: 'cancelled'; partial: DownloadResult | null }
  | { kind: 'busy' }
  | { kind: 'failed'; message: string; partial: DownloadResult | null };

export type DownloadSummary = { message: string; isClean: boolean };

const ZIP_COMPLETENESS_SUMMARIES: Record<ZipCompleteness, string> = {
  complete: '保存しました。',
  incomplete: '未開放の話を除いて、未完として保存しました。',
  broken: '一部の取得に失敗したため、破損として保存しました。',
};

const describeFileSetCounts = ({ saved, existing, failed, notFound, unattempted }: FileSetCounts, bytes: number): string => {
  if (saved + failed + notFound + unattempted === 0) return `${existing}件すべて保存済みのため、取得しませんでした。`;
  const sentences: Array<string> = [];
  if (saved > 0) sentences.push(`${saved}件（${formatSize(bytes)}）を新しく保存しました。`);
  if (saved === 0) sentences.push('新しく保存したファイルはありません。');
  if (existing > 0) sentences.push(`保存済みの${existing}件は取得しませんでした。`);
  if (failed > 0) sentences.push(`${failed}件は取得か保存に失敗しました。もう一度実行すると、足りないものだけを取得します。`);
  if (notFound > 0) sentences.push(`${notFound}件はサーバーに見つかりませんでした。`);
  if (unattempted > 0) sentences.push(`中止したため、${unattempted}件は取得していません。`);
  return sentences.join('');
};

const describeDownloadResult = (result: DownloadResult): string => {
  if (result.kind === 'zip') return ZIP_COMPLETENESS_SUMMARIES[result.completeness];
  return describeFileSetCounts(result.counts, result.bytes);
};

const isCleanResult = (result: DownloadResult): boolean => {
  if (result.kind === 'zip') return !result.warnings.length && result.completeness !== 'broken';
  const { failed, notFound, unattempted } = result.counts;
  return failed + notFound + unattempted === 0;
};

export const getDownloadSummary = (outcome: DownloadOutcome): DownloadSummary | null => {
  if (outcome.kind === 'done') return { message: describeDownloadResult(outcome.result), isClean: isCleanResult(outcome.result) };
  if (outcome.kind === 'busy') return null;
  if (outcome.kind === 'cancelled' && !outcome.partial) return { message: '中止しました。', isClean: false };
  if (!outcome.partial) return null;
  return { message: `中止しました。${describeDownloadResult(outcome.partial)}`, isClean: false };
};

export const getDownloadAlertMessage = (outcome: DownloadOutcome): string | null => {
  if (outcome.kind === 'failed') return outcome.message;
  if (outcome.kind !== 'done' || outcome.result.kind !== 'zip' || !outcome.result.warnings.length) return null;
  return `${describeDownloadResult(outcome.result)}\n次の処理に失敗しました。\n${outcome.result.warnings.join('\n')}`;
};

export const useDownloadStore = defineStore('download', () => {
  const home = useHomeDirStore();
  const working = ref<{ key: string; progress: DownloadProgress } | null>(null);
  let circuit: RequestCircuit | null = null;

  const isBusy = computed(() => working.value !== null);
  const getProgress = (request: DownloadRequest): DownloadProgress | null =>
    working.value?.key === getRequestKey(request) ? working.value.progress : null;

  const getHomeDirRequiredMessage = (): string => {
    if (!isDirectoryPickerSupported) return 'このブラウザはホームディレクトリへの保存に対応していないため、ダウンロードできません。';
    if (!home.dirName) return 'ダウンロードにはホームディレクトリが必要です。フォルダプレイヤーでホームディレクトリを選択してください。';
    return 'ホームディレクトリへの書き込みが許可されていません。許可してからお試しください。';
  };

  const download = async (request: DownloadRequest): Promise<DownloadOutcome> => {
    if (working.value) return { kind: 'busy' };
    const key = getRequestKey(request);
    const own = createRequestCircuit();
    circuit = own;
    working.value = { key, progress: { message: '開始中…' } };
    try {
      // NOTE: 保存先の権限要求はクリック直後でないと通らないため、データを読む前に確保する。
      const saver = await home.acquireSaver();
      if (!saver) return { kind: 'failed', message: getHomeDirRequiredMessage(), partial: null };
      const result = await executeRequest(request, saver, {
        circuit: own,
        isRetryingRejected: true,
        onProgress: (progress) => {
          working.value = { key, progress };
        },
      });
      return { kind: 'done', result };
    } catch (e: unknown) {
      const { cause, partial } = unwrapDownloadError(e);
      if (cause instanceof GameRequestError) return { kind: 'failed', message: cause.message, partial };
      if (own.signal.aborted) return { kind: 'cancelled', partial };
      console.error(cause);
      return { kind: 'failed', message: toErrorMessage(cause), partial };
    } finally {
      circuit = null;
      working.value = null;
    }
  };

  const cancel = (): void => circuit?.abort();

  window.addEventListener('pagehide', cancel);

  return { isBusy, getProgress, download };
});
