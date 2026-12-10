<script setup lang="ts">
import { computed, ref } from 'vue';
import type { DownloadRequest } from '@/domain/download/downloadPlan';
import { getDownloadAlertMessage, useDownloadStore } from '@/store/downloadStore';
import { useHomeDirStore } from '@/store/homeDirStore';
import { COMPLETENESS_LABELS, type ZipCompleteness } from '@/repository/home/homeLayout';
import { formatDateTime } from '@/utils/textFormat';

type SavedAtState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'loaded'; savedAt: number | null };

const COMPLETENESS_COLORS: Record<ZipCompleteness, string> = { complete: 'success', incomplete: 'incomplete', broken: 'error' };

const props = defineProps<{
  request: DownloadRequest;
  isSavedStateVisible?: boolean;
}>();

const downloadStore = useDownloadStore();
const home = useHomeDirStore();

const savedAtState = ref<SavedAtState>({ kind: 'idle' });
let savedAtQueryId = 0;

const progress = computed(() => downloadStore.getProgress(props.request));
const savedCompleteness = computed(() => {
  if (!('id' in props.request)) return null;
  return home.getSavedCompleteness(props.request.kind, props.request.id);
});

const canShowSavedState = computed(() => props.isSavedStateVisible && home.isIndexed);
const isSavedAtLoading = computed(() => canShowSavedState.value && savedAtState.value.kind === 'loading');
const savedAtLabel = computed(() => {
  if (!canShowSavedState.value || savedAtState.value.kind !== 'loaded') return null;
  if (savedAtState.value.savedAt === null) return '日時不明';
  return formatDateTime(savedAtState.value.savedAt);
});

const resetSavedAt = () => {
  savedAtQueryId++;
  savedAtState.value = { kind: 'idle' };
};

const loadSavedAt = async () => {
  if (!('id' in props.request)) return;
  const queryId = ++savedAtQueryId;
  savedAtState.value = { kind: 'loading' };
  const savedAt = await home.readSavedAt(props.request.kind, props.request.id);
  if (queryId !== savedAtQueryId) return;
  savedAtState.value = { kind: 'loaded', savedAt };
};

const startDownload = async () => {
  const message = getDownloadAlertMessage(await downloadStore.download(props.request));
  resetSavedAt();
  if (message) alert(message);
};
</script>

<template>
  <span class="d-inline-flex flex-column align-end ga-1">
    <v-btn color="success" :disabled="downloadStore.isBusy" @click="startDownload">
      <v-progress-circular v-if="progress" indeterminate size="14" width="2" class="me-1" />
      {{ progress?.message ?? 'ダウンロード' }}
    </v-btn>
    <span v-if="canShowSavedState" class="d-flex align-center ga-1">
      <span v-if="!savedCompleteness">-</span>
      <v-chip
        v-if="savedCompleteness"
        size="x-small"
        :color="COMPLETENESS_COLORS[savedCompleteness]"
        title="クリックで保存日時を表示"
        @click="loadSavedAt"
        >{{ COMPLETENESS_LABELS[savedCompleteness] }}</v-chip
      >
    </span>
    <v-progress-circular v-if="isSavedAtLoading" indeterminate size="12" width="2" />
    <span v-if="savedAtLabel" class="text-body-small text-medium-emphasis">{{ savedAtLabel }}</span>
  </span>
</template>
