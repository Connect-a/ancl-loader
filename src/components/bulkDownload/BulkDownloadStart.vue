<script setup lang="ts">
import { ref, computed } from 'vue';
import { mdiDownloadMultiple } from '@mdi/js';
import {
  BULK_INTERVAL_CHOICES_MIN,
  DEFAULT_BULK_INTERVAL_MIN,
  resolveBulkIntervalMin,
  type BulkDownloadItemResult,
  type BulkDownloadPageOrigin,
  type BulkIntervalMin,
} from '@/domain/backgroundContract';
import { formatDateTime, formatSize } from '@/utils/textFormat';
import type { NamedItem } from '@/domain/game/charaCatalog';
import { COMPLETENESS_LABELS } from '@/repository/home/homeLayout';
import { useBulkDownloadStore, type BulkDownloadScope } from '@/store/bulkDownloadStore';
import { TOKEN_ERROR_MESSAGE } from '@/repository/gameServer/gameSession';
import { useGameStore } from '@/store/gameStore';
import { useHomeDirStore } from '@/store/homeDirStore';
import { resolveBulkDownloadUnlockedMode, useUiPrefsStore, type BulkDownloadUnlockedMode } from '@/store/settingsStore';
import HomeDirSelect from '@/components/HomeDirSelect.vue';
import BulkDownloadStatus from '@/components/bulkDownload/BulkDownloadStatus.vue';

const STATUS_LABELS: Record<BulkDownloadItemResult['status'], string> = { done: '☑', skipped: 'スキップ', failed: '失敗' };
const PENDING_STATUS_LABEL = '—';

const props = defineProps<{
  origin: BulkDownloadPageOrigin;
  title: string;
  scopes: ReadonlyArray<BulkDownloadScope>;
  notice?: string;
  isDisabled: boolean;
}>();

const bulkDownload = useBulkDownloadStore();
const gameStore = useGameStore();
const home = useHomeDirStore();
const uiPrefsStore = useUiPrefsStore();

const isOpen = ref(false);
const isStarting = ref(false);

const formPrefs = computed(() => uiPrefsStore.uiPrefs.bulkDownloadForm ?? {});
const intervalMin = computed({
  get: () => resolveBulkIntervalMin(formPrefs.value.intervalMin),
  set: (value: BulkIntervalMin) => uiPrefsStore.setUiPref('bulkDownloadForm', { intervalMin: value }),
});
const isOverwriting = computed({
  get: () => formPrefs.value.isOverwriting ?? false,
  set: (value: boolean) => uiPrefsStore.setUiPref('bulkDownloadForm', { isOverwriting: value }),
});
const unlockedMode = computed({
  get: () => resolveBulkDownloadUnlockedMode(formPrefs.value.unlockedMode),
  set: (value: BulkDownloadUnlockedMode) => uiPrefsStore.setUiPref('bulkDownloadForm', { unlockedMode: value }),
});
const isIdDescending = computed({
  get: () => formPrefs.value.isIdDescending ?? false,
  set: (value: boolean) => uiPrefsStore.setUiPref('bulkDownloadForm', { isIdDescending: value }),
});
const scope = computed(() => props.scopes.find((s) => s.key === formPrefs.value.scope) ?? props.scopes[0]);
const scopeKey = computed({
  get: () => scope.value?.key ?? '',
  set: (value: string) => uiPrefsStore.setUiPref('bulkDownloadForm', { scope: value }),
});
const isChara = computed(() => props.origin === 'chara');
const hasScopeChoice = computed(() => props.scopes.length > 1);
const intervalChoices = computed(() =>
  BULK_INTERVAL_CHOICES_MIN.map((m) => {
    if (m === DEFAULT_BULK_INTERVAL_MIN) return { value: m, label: `${m}分（推奨）` };
    return { value: m, label: `${m}分` };
  }),
);
const candidates = computed(() => scope.value?.getCandidates() ?? []);
const hasPartiallyUnlocked = computed(() => candidates.value.some((c) => !c.isFullyUnlocked));
const orderedCandidates = computed(() => {
  let ordered = candidates.value;
  if (unlockedMode.value === 'only') ordered = ordered.filter((c) => c.isFullyUnlocked);
  if (isChara.value && isIdDescending.value) ordered = ordered.toSorted((a, b) => b.id.localeCompare(a.id));
  if (unlockedMode.value === 'priority') ordered = ordered.toSorted((a, b) => Number(b.isFullyUnlocked) - Number(a.isFullyUnlocked));
  return ordered;
});
const queueItems = computed<Array<NamedItem>>(() => orderedCandidates.value.map((c) => ({ id: c.id, name: c.name })));
const optionDefaults = computed(() => ({
  VBtnToggle: { mandatory: true, density: 'compact', variant: 'outlined', divided: true, disabled: bulkDownload.isActive, VBtn: { size: 'small' } },
  VCheckbox: { disabled: bulkDownload.isActive },
}));
const isTokenAlertVisible = computed(() => !bulkDownload.isActive && gameStore.isTokenUnusable);
const isStartDisabled = computed(() => bulkDownload.isActive || isStarting.value || !queueItems.value.length || gameStore.isTokenUnusable);
const statusTableRows = computed(() =>
  bulkDownload.getStatusRows(props.origin, queueItems.value).map((r) => ({
    id: r.id,
    label: r.label,
    statusLabel: getStatusLabel(r.result),
    atText: formatResultAt(r.result),
    sizeText: formatResultSize(r.result),
  })),
);

const getStatusLabel = (r: BulkDownloadItemResult | null): string => {
  if (!r) return PENDING_STATUS_LABEL;
  if (r.status !== 'done' || r.completeness === 'complete') return STATUS_LABELS[r.status];
  return `${STATUS_LABELS.done}${COMPLETENESS_LABELS[r.completeness]}`;
};
const formatResultAt = (r: BulkDownloadItemResult | null): string => {
  if (!r) return '';
  return formatDateTime(r.at);
};
const formatResultSize = (r: BulkDownloadItemResult | null): string => {
  if (r?.status !== 'done' || !r.bytes) return '';
  return formatSize(r.bytes);
};
const requestBulkDownloadStart = async () => {
  if (!queueItems.value.length) return;
  isStarting.value = true;
  try {
    if (!(await home.ensureWritable())) return;
    const res = await bulkDownload.start({
      origin: props.origin,
      label: scope.value?.label ?? '',
      items: queueItems.value,
      intervalMin: intervalMin.value,
      isOverwriting: isOverwriting.value,
    });
    if (!res.ok) alert(res.message);
  } finally {
    isStarting.value = false;
  }
};
const onNotificationChange = (v: boolean | null) => {
  void bulkDownload.setNotificationEnabled(v === true);
};
</script>

<template>
  <v-btn
    :prepend-icon="mdiDownloadMultiple"
    :color="bulkDownload.isActive ? 'primary' : undefined"
    variant="outlined"
    size="small"
    :disabled="isDisabled"
    @click="isOpen = true"
  >
    <v-progress-circular v-if="bulkDownload.isActive" indeterminate size="14" width="2" class="me-1" />
    {{ bulkDownload.isActive ? '一括ダウンロード中…' : '一括ダウンロード' }}
  </v-btn>

  <v-dialog v-model="isOpen" max-width="600">
    <v-card>
      <v-card-title>{{ title }}</v-card-title>
      <v-card-text>
        <v-alert type="info" class="mb-3">
          ユーザーによる手動やマクロでの連続ダウンロードを抑制するための、大きく安全な間隔をとった一括自動ダウンロード機能。<br />
          ダウンロード中は<strong>ブラウザを閉じないこと</strong>。タブは閉じてもよい。
          <template v-if="notice"><br />{{ notice }}</template>
        </v-alert>
        <p class="text-body-medium mb-2">保存先のフォルダを選んでください。</p>
        <HomeDirSelect />

        <div class="d-flex flex-column ga-3 mt-3">
          <v-defaults-provider :defaults="optionDefaults">
            <div class="d-flex align-center ga-3 flex-wrap">
              <template v-if="hasScopeChoice">
                <span class="text-body-medium">範囲</span>
                <v-btn-toggle v-model="scopeKey">
                  <v-btn v-for="s in scopes" :key="s.key" :value="s.key">{{ s.name }}</v-btn>
                </v-btn-toggle>
              </template>
              <span class="text-body-medium">間隔</span>
              <v-btn-toggle v-model="intervalMin">
                <v-btn v-for="c in intervalChoices" :key="c.value" :value="c.value">{{ c.label }}</v-btn>
              </v-btn-toggle>
            </div>

            <div>
              <div class="d-flex align-center ga-3 flex-wrap">
                <span class="text-body-medium">既存</span>
                <v-btn-toggle v-model="isOverwriting">
                  <v-btn :value="false">スキップ</v-btn>
                  <v-btn :value="true">上書き</v-btn>
                </v-btn-toggle>
                <v-checkbox v-if="isChara" v-model="isIdDescending" label="ID降順でダウンロード" />
              </div>
              <p v-if="!isOverwriting" class="text-body-small text-medium-emphasis mt-1">
                未完のファイルは未解放のストーリーが残っていれば飛ばし、解放済みになっていれば取り直します。
              </p>
            </div>

            <div v-if="hasPartiallyUnlocked" class="d-flex align-center ga-3 flex-wrap">
              <span class="text-body-medium">ダウンロード</span>
              <v-btn-toggle v-model="unlockedMode">
                <v-btn value="only">解放済みのみ</v-btn>
                <v-btn value="priority">解放済みを先に</v-btn>
              </v-btn-toggle>
            </div>
          </v-defaults-provider>

          <v-checkbox :model-value="bulkDownload.isNotificationEnabled" @update:model-value="onNotificationChange" label="完了とエラーの通知" />

          <p class="text-body-medium">ダウンロード対象{{ queueItems.length }}件</p>
        </div>

        <v-alert v-if="isTokenAlertVisible" type="error" class="mt-1">
          {{ TOKEN_ERROR_MESSAGE }}
        </v-alert>

        <v-btn class="mt-1" color="primary" :loading="isStarting" :disabled="isStartDisabled" @click="requestBulkDownloadStart"> 開始 </v-btn>

        <BulkDownloadStatus class="mt-2" />

        <details class="mt-2">
          <summary class="text-body-medium">ダウンロード状況</summary>
          <v-table class="status-table">
            <thead>
              <tr>
                <th>名前</th>
                <th>状態</th>
                <th>日時</th>
                <th class="text-right">サイズ</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in statusTableRows" :key="r.id">
                <td class="text-no-wrap">{{ r.label }}</td>
                <td class="text-no-wrap">{{ r.statusLabel }}</td>
                <td class="text-no-wrap text-body-small">{{ r.atText }}</td>
                <td class="text-right text-no-wrap">{{ r.sizeText }}</td>
              </tr>
            </tbody>
          </v-table>
        </details>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn @click="isOpen = false">閉じる</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
@layer app-components {
  .status-table {
    max-height: 320px;
  }
}
</style>
