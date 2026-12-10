<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import { mdiAlert } from '@mdi/js';
import { useGameStore } from '@/store/gameStore';
import { TOKEN_ERROR_MESSAGE } from '@/repository/gameServer/gameSession';
import type { PacedRunner } from '@/pages/tools/usePacedRunner';

type ConfirmedAction = () => Promise<void>;
type RunControls = { canStart: boolean; openConfirm: (action: ConfirmedAction) => void };

const props = defineProps<{ title: string; confirmTitle: string; runner: PacedRunner; isLoading: boolean; isReady: boolean }>();

defineSlots<{
  notice(): unknown;
  default(): unknown;
  actions(controls: RunControls): unknown;
  append(controls: RunControls): unknown;
}>();

const gameStore = useGameStore();
const logEl = useTemplateRef<HTMLElement>('logEl');
const pendingAction = shallowRef<ConfirmedAction | null>(null);

const canStart = computed(() => !props.runner.isAnyRunning && !gameStore.isTokenUnusable);
const progressPercent = computed(() => (props.runner.processedCount / Math.max(1, props.runner.totalCount)) * 100);
const isConfirming = computed({
  get: () => pendingAction.value !== null,
  set: (isOpen: boolean) => {
    if (!isOpen) pendingAction.value = null;
  },
});

const openConfirm = (action: ConfirmedAction) => {
  if (!canStart.value) return;
  pendingAction.value = action;
};

const reloadGameData = async () => {
  pendingAction.value = null;
  const res = await gameStore.startAwaiting();
  if (!res.ok) alert(res.message);
};

const runConfirmed = async () => {
  const action = pendingAction.value;
  pendingAction.value = null;
  if (action) await action();
};

watch(
  () => props.runner.logEntries,
  () => {
    if (logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight;
  },
  { flush: 'post' },
);
</script>

<template>
  <v-card :loading="isLoading">
    <v-card-title>{{ title }}</v-card-title>
    <v-card-text>
      <v-alert v-if="!isLoading && !isReady" type="info">ゲームデータが未取得です。ヘッダーからゲーム情報を読み込んでください。</v-alert>

      <template v-if="isReady">
        <v-alert v-if="gameStore.isTokenUnusable" type="error" class="mb-3">
          {{ TOKEN_ERROR_MESSAGE }}
        </v-alert>
        <v-alert type="warning" class="mb-3">
          <slot name="notice" />
          <p>エンジェリックリンクに同様の機能が実装された場合、この機能は削除します。</p>
        </v-alert>

        <slot />

        <div class="d-flex align-center ga-2 mb-3">
          <slot name="actions" :can-start="canStart" :open-confirm="openConfirm" />
          <v-btn v-if="runner.isRunning" color="warning" variant="outlined" @click="runner.stop">停止</v-btn>
          <span v-if="runner.isRunning" class="text-body-medium">{{ runner.processedCount }}/{{ runner.totalCount }}</span>
          <span v-if="runner.secondsUntilNextCall" class="text-body-small text-medium-emphasis">次まで{{ runner.secondsUntilNextCall }}秒</span>
        </div>

        <v-progress-linear v-if="runner.isRunning" :model-value="progressPercent" color="error" height="6" class="mb-1" />
        <p v-if="runner.currentLabel" class="text-body-small mb-1">{{ runner.currentLabel }}</p>

        <div
          v-if="runner.logEntries.length"
          ref="logEl"
          role="log"
          aria-label="実行ログ"
          class="run-log text-body-small mb-3 pa-2 bg-background rounded overflow-y-auto"
        >
          <p v-for="(entry, i) in runner.logEntries" :key="i" :class="`text-${entry.color}`">{{ entry.text }}</p>
        </div>

        <slot name="append" :can-start="canStart" :open-confirm="openConfirm" />
      </template>
    </v-card-text>

    <v-dialog v-model="isConfirming" max-width="480">
      <v-card>
        <v-card-title>{{ confirmTitle }}</v-card-title>
        <v-card-text>
          <p class="d-flex align-start ga-2">
            <v-icon :icon="mdiAlert" color="warning" />
            <span>実行前にゲームの再読み込みをして最新の状態に同期してください。</span>
          </p>
        </v-card-text>
        <v-card-actions>
          <v-btn variant="text" @click="isConfirming = false">キャンセル</v-btn>
          <v-spacer />
          <v-btn color="cyan" variant="outlined" @click="reloadGameData">再読み込み</v-btn>
          <v-btn color="primary" variant="flat" @click="runConfirmed">実行</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-card>
</template>

<style scoped>
@layer app-components {
  .run-log {
    height: 7em;
  }
}
</style>
