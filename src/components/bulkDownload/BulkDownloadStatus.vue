<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { formatDateTime, formatSize } from '@/utils/textFormat';
import { getNowMs } from '@/utils/clock';
import { warnOnRejection } from '@/utils/asyncControl';
import type { OkOrFailure } from '@/utils/errorUtils';
import { useBulkDownloadStore } from '@/store/bulkDownloadStore';
import type { BulkDownloadOutcome } from '@/domain/backgroundContract';

const OUTCOME_TEXTS: Record<BulkDownloadOutcome['kind'], string> = { done: '完了', stopped: '停止', error: 'エラー' };
const OUTCOME_ALERT_TYPES = { done: 'success', stopped: 'warning', error: 'error' } as const satisfies Record<BulkDownloadOutcome['kind'], string>;

const bulkDownload = useBulkDownloadStore();
const { lastRun, stats } = storeToRefs(bulkDownload);

const now = ref(getNowMs());
const actionError = ref('');
let timer: ReturnType<typeof setInterval> | undefined;

const phase = computed(() => lastRun.value?.state.phase ?? null);
const isSavingGuests = computed(() => phase.value === 'savingGuests');
const finishedState = computed(() => {
  const state = lastRun.value?.state;
  if (state?.phase !== 'finished') return null;
  return state;
});
const outcome = computed(() => finishedState.value?.outcome ?? null);
const finishedAt = computed(() => finishedState.value?.at ?? 0);
const currentName = computed(() => bulkDownload.currentName || '—');
const alertType = computed(() => {
  if (!outcome.value) return 'info';
  return OUTCOME_ALERT_TYPES[outcome.value.kind];
});
const outcomeText = computed(() => {
  if (!outcome.value) return '';
  return OUTCOME_TEXTS[outcome.value.kind];
});
const errorText = computed(() => {
  const o = outcome.value;
  if (o?.kind !== 'error') return '';
  return o.message;
});
const isTokenError = computed(() => outcome.value?.kind === 'error' && outcome.value.isTokenInvalid);
const remainSec = computed(() => {
  const s = lastRun.value?.state;
  if (s?.phase !== 'waiting') return null;
  return Math.ceil((s.nextAt - now.value) / 1000);
});
const remainText = computed(() => {
  const s = remainSec.value;
  if (s === null || s <= 0) return '';
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
});
const isOverdue = computed(() => remainSec.value !== null && remainSec.value <= 0);
const phaseText = computed(() => {
  if (outcome.value) return outcomeText.value;
  if (phase.value === 'scanning') return 'フォルダを確認中…';
  if (phase.value === 'savingGuests') return 'ゲストキャラを保存中…';
  if (phase.value === 'running') return `「${currentName.value}」をダウンロード中`;
  if (phase.value !== 'waiting') return '';
  if (isOverdue.value) return `まもなく「${currentName.value}」を開始…`;
  return `次は「${currentName.value}」／あと${remainText.value}`;
});
const isSpinnerVisible = computed(() => bulkDownload.isActive && (phase.value !== 'waiting' || isOverdue.value));
const processedText = computed(() => `（${stats.value?.processed ?? 0}/${stats.value?.total ?? 0}）`);
const resultCountText = computed(() => {
  const s = stats.value;
  return `（DL${s?.done ?? 0}／スキップ${s?.skipped ?? 0}／失敗${s?.failed ?? 0}）`;
});
const stopLabel = computed(() => {
  if (isSavingGuests.value) return 'ゲストキャラの保存をやめる';
  return '停止（中断）';
});
const sizeText = computed(() => {
  const s = stats.value;
  if (!s || s.done === 0) return '';
  return `DL済${formatSize(s.bytes)}／推定合計${formatSize(s.bytes + (s.bytes / s.done) * s.pending)}`;
});
const etaText = computed(() => {
  const s = stats.value;
  const r = lastRun.value;
  if (!s || !r || !bulkDownload.isActive || isSavingGuests.value || !s.pending || !r.job.intervalMs) return '';
  const m = Math.ceil((s.pending * r.job.intervalMs) / 60_000);
  const h = Math.floor(m / 60);
  if (!h) return `約${m}分`;
  return `約${h}時間${m % 60}分`;
});

const applyJobCommand = async (command: () => Promise<OkOrFailure>) => {
  actionError.value = '';
  const res = await command();
  if (!res.ok) actionError.value = res.message;
};
const stopRun = () => applyJobCommand(bulkDownload.stop);
const clearRun = () => applyJobCommand(bulkDownload.clear);

// NOTE: 終わった結果を表示したら、拡張アイコンのバッジ（完了・停止の知らせ）を消す。表示中に終わった場合も消す。
watch(
  finishedAt,
  (at) => {
    if (at) warnOnRejection('bulkDownload: バッジの消去に失敗', bulkDownload.acknowledgeOutcome());
  },
  { immediate: true },
);

onMounted(() => {
  timer = setInterval(() => {
    now.value = getNowMs();
  }, 1000);
});
onUnmounted(() => clearInterval(timer));
</script>

<template>
  <v-alert v-if="lastRun" :type="alertType">
    <v-alert-title class="text-title-small">{{ lastRun.job.label }}</v-alert-title>
    <p class="text-body-small">開始{{ formatDateTime(lastRun.job.startedAt) }}</p>
    <p class="d-flex align-center ga-2 flex-wrap text-title-small">
      <v-progress-circular v-if="isSpinnerVisible" indeterminate size="16" width="2" />
      {{ phaseText }}
      <span class="text-medium-emphasis">{{ processedText }}</span>
    </p>
    <p v-if="outcome" class="text-body-small">終了{{ formatDateTime(finishedAt) }}</p>
    <p>
      {{ resultCountText }}<span v-if="sizeText">／{{ sizeText }}</span>
    </p>
    <details v-if="bulkDownload.failures.length" class="mt-1">
      <summary class="text-body-medium">失敗{{ bulkDownload.failures.length }}件の詳細</summary>
      <ul class="text-body-small">
        <li v-for="f in bulkDownload.failures" :key="f.id">
          <template v-if="f.name">{{ f.name }} </template><strong>{{ f.id }}</strong
          >: {{ f.error }}
        </li>
      </ul>
    </details>
    <details v-if="bulkDownload.warnings.length" class="mt-1">
      <summary class="text-body-medium">警告{{ bulkDownload.warnings.length }}件の詳細（保存は完了）</summary>
      <ul class="text-body-small">
        <li v-for="w in bulkDownload.warnings" :key="w.id">
          <template v-if="w.name">{{ w.name }} </template><strong>{{ w.id }}</strong
          >: {{ w.warnings.join(' / ') }}
        </li>
      </ul>
    </details>
    <details v-if="bulkDownload.guestWarnings.length" class="mt-1">
      <summary class="text-body-medium">ゲストキャラの警告{{ bulkDownload.guestWarnings.length }}件の詳細</summary>
      <ul class="text-body-small">
        <li v-for="(w, i) in bulkDownload.guestWarnings" :key="i">{{ w }}</li>
      </ul>
    </details>
    <p v-if="bulkDownload.progressText">{{ bulkDownload.progressText }}</p>
    <p v-if="etaText">完了まで{{ etaText }}</p>
    <p v-if="errorText">エラー: {{ errorText }}</p>
    <p v-if="isTokenError" class="mt-1">開き直したら、もう一度「開始」してください。</p>
    <p v-if="actionError" class="text-error mt-1">{{ actionError }}</p>
    <div v-if="bulkDownload.isActive || outcome" class="d-flex ga-2 mt-2">
      <v-btn v-if="bulkDownload.isActive" color="error" variant="outlined" size="small" @click="stopRun">{{ stopLabel }}</v-btn>
      <v-btn v-if="outcome" variant="outlined" size="small" @click="clearRun">記録を消去</v-btn>
    </div>
  </v-alert>
</template>
