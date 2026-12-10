<script setup lang="ts">
import { ref, computed } from 'vue';
import type { GameFieldTypeMap } from '@/repository/gameData/gameFields';
import { estimatePacedMinutes, usePacedRunner } from '@/pages/tools/usePacedRunner';
import {
  GIFT_IDS,
  buildLikeQueue,
  buildLikeTargets,
  executeLikeStep,
  formatItemLabel,
  formatStepLabel,
  formatTargetLabel,
  getGiftCounts,
  getGiftLabel,
  planLikeUp,
  type GiftId,
} from '@/domain/tools/likeUp';
import PacedRunPanel from './PacedRunPanel.vue';

const DEFAULT_GIFT_PRIORITY: ReadonlyArray<GiftId> = ['p3', 'p2', 'p1'];

const props = defineProps<{ data: Partial<Pick<GameFieldTypeMap, 'initData'>>; charaNames: ReadonlyMap<string, string>; isLoading: boolean }>();

const runner = usePacedRunner();
const selectedIds = ref<Array<string>>([]);
const giftPriority = ref<Array<GiftId | null>>([...DEFAULT_GIFT_PRIORITY]);

const isReady = computed(() => !!props.data.initData);
const targets = computed(() => buildLikeTargets(props.data.initData, props.charaNames));
const ownedGifts = computed(() => getGiftCounts(props.data.initData?.result.player_data));
const selectedTargets = computed(() => targets.value.filter((t) => selectedIds.value.includes(t.charaId)));
const usableGiftIds = computed(() => giftPriority.value.filter((id): id is GiftId => id !== null));
const targetPlans = computed(() => {
  const left = { ...ownedGifts.value };
  return selectedTargets.value.map((target) => {
    const plan = planLikeUp(target, usableGiftIds.value, left);
    for (const id of GIFT_IDS) left[id] -= plan.used[id];
    return { target, plan, shortageText: formatShortage(plan.shortage) };
  });
});

const totalSteps = computed(() => targetPlans.value.reduce((n, p) => n + p.plan.steps.length, 0));
const totalShortage = computed(() => targetPlans.value.reduce((n, p) => n + p.plan.shortage, 0));
const estimatedMinutes = computed(() => estimatePacedMinutes(totalSteps.value));
const isRunnable = computed(() => totalSteps.value > 0 && totalShortage.value === 0 && usableGiftIds.value.length > 0);

const formatShortage = (shortage: number): string => {
  if (!shortage) return '';
  return `アイテム不足（あとEXP${shortage}）`;
};

const getPriorityItems = (slot: number) =>
  GIFT_IDS.filter((id) => !giftPriority.value.some((p, i) => i !== slot && p === id)).map((id) => ({
    value: id,
    title: `${getGiftLabel(id)} ×${ownedGifts.value[id].toLocaleString()}`,
  }));

const runLikeUp = async () => {
  const queue = buildLikeQueue(targetPlans.value);
  const result = await runner.runTask({
    queue,
    startMessage: `開始: ${selectedTargets.value.length}キャラ / ${queue.length}回`,
    formatSummary: ({ doneCount }) => `${doneCount}/${queue.length}回`,
    getGroupKey: ({ target }) => target.charaId,
    groupLabel: 'このキャラ',
    getLabel: formatStepLabel,
    execute: async ({ target, step }, circuit) => {
      await executeLikeStep(target.charaId, step, circuit);
      return '';
    },
  });
  if (result.outcome === 'busy') return;
  selectedIds.value = selectedIds.value.filter((id) => targets.value.some((t) => t.charaId === id));
};
</script>

<template>
  <PacedRunPanel title="💗 好感度アップ" confirm-title="好感度アップの実行" :runner="runner" :is-loading="isLoading" :is-ready="isReady">
    <template #notice>
      <p>選択したキャラの好感度を上限まで1Lvずつ10秒間隔で上げます。</p>
      <p>実行後はゲーム側の表示がずれるのでゲームのリロードを推奨します。</p>
    </template>

    <template #default>
      <v-alert v-if="!targets.length" type="success">上限に達していないキャラはいません。</v-alert>

      <template v-if="targets.length">
        <v-autocomplete
          v-model="selectedIds"
          :items="targets"
          :item-title="formatTargetLabel"
          item-value="charaId"
          label="対象キャラ"
          multiple
          chips
          closable-chips
          class="mb-2"
          :disabled="runner.isRunning"
        />

        <fieldset class="d-flex flex-wrap ga-2 mb-2 border-0 pa-0">
          <v-select
            v-for="(_, slot) in giftPriority"
            :key="slot"
            v-model="giftPriority[slot]"
            :items="getPriorityItems(slot)"
            :label="`優先${slot + 1}`"
            clearable
            variant="filled"
            min-width="14em"
            class="flex-1-1-0"
            :disabled="runner.isRunning"
          />
        </fieldset>

        <v-table v-if="targetPlans.length" class="mb-3">
          <tbody>
            <tr v-for="{ target, plan, shortageText } in targetPlans" :key="target.charaId">
              <td class="text-body-medium">{{ formatTargetLabel(target) }}</td>
              <td class="text-body-small">{{ plan.steps.length }}回 / {{ formatItemLabel(plan.used) }}</td>
              <td class="text-body-small text-error">{{ shortageText }}</td>
            </tr>
          </tbody>
        </v-table>
      </template>
    </template>

    <template #actions="{ canStart, openConfirm }">
      <v-btn v-if="targets.length" color="error" :disabled="!canStart || !isRunnable" @click="openConfirm(runLikeUp)">
        実行（{{ totalSteps }}回・約{{ estimatedMinutes }}分）
      </v-btn>
    </template>
  </PacedRunPanel>
</template>
