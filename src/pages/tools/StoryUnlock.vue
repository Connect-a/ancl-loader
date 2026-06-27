<script setup lang="ts">
import { computed } from 'vue';
import type { GameFieldTypeMap } from '@/repository/gameData/gameFields';
import { estimatePacedMinutes, usePacedRunner } from '@/pages/tools/usePacedRunner';
import {
  KIND_LABEL,
  buildUnlockGroups,
  buildUnlockQueue,
  countStories,
  formatUnlockLabel,
  getUnlockGroupKey,
  unlockStory,
  type UnlockGroup,
  type UnlockKind,
} from '@/domain/tools/storyUnlock';
import PacedRunPanel from './PacedRunPanel.vue';

const props = defineProps<{
  data: Partial<Pick<GameFieldTypeMap, 'stories' | 'initData'>>;
  charaNames: ReadonlyMap<string, string>;
  isLoading: boolean;
}>();

const runner = usePacedRunner();

const isReady = computed(() => !!props.data.initData && !!props.data.stories);
const targets = computed(() => buildUnlockGroups(props.data.stories, props.data.initData, props.charaNames).filter((g) => g.candidates.length > 0));
const sections = computed(() =>
  (Object.keys(KIND_LABEL) as Array<UnlockKind>)
    .map((kind) => {
      const groups = targets.value.filter((g) => g.kind === kind);
      const rows = groups.map((group) => ({ group, candidateOrders: group.candidates.map((x) => x.order).join(', ') }));
      return { kind, label: KIND_LABEL[kind], groups, rows, storyCount: countStories(groups) };
    })
    .filter((s) => s.groups.length > 0),
);
const totalStories = computed(() => countStories(targets.value));
const estimatedMinutes = computed(() => estimatePacedMinutes(totalStories.value));

const unlockGroups = async (groups: ReadonlyArray<UnlockGroup>) => {
  const queue = buildUnlockQueue(groups);
  let crystalGained = 0;
  await runner.runTask({
    queue,
    startMessage: `開始: ${groups.length}グループ / ${queue.length}話`,
    formatSummary: ({ doneCount }) => `${doneCount}話既読 / ダイヤ+${crystalGained}`,
    getGroupKey: getUnlockGroupKey,
    groupLabel: 'このグループ',
    getLabel: formatUnlockLabel,
    execute: async ({ story }, circuit) => {
      const { crystal } = await unlockStory(story, circuit);
      crystalGained += crystal;
      if (!crystal) return '既読';
      return `既読（+${crystal}）`;
    },
  });
};
</script>

<template>
  <PacedRunPanel title="🔓 ストーリー一括既読" confirm-title="一括既読の実行" :runner="runner" :is-loading="isLoading" :is-ready="isReady">
    <template #notice>
      <p>解放済みかつ未読のストーリーを1話ずつ10秒間隔で既読にします。</p>
      <p>既読実行後はゲーム側のダイヤと既読状態の表示がずれるのでゲームのリロードを推奨します。</p>
    </template>

    <template #actions="{ canStart, openConfirm }">
      <v-btn :disabled="!canStart || !totalStories" color="error" @click="openConfirm(() => unlockGroups(targets))">
        すべて既読（{{ totalStories }}話・約{{ estimatedMinutes }}分）
      </v-btn>
    </template>

    <template #append="{ canStart, openConfirm }">
      <v-alert v-if="!totalStories" type="success" class="mb-3">解放済みで未読のストーリーはありません。</v-alert>

      <v-expansion-panels v-if="sections.length" variant="accordion" multiple class="mb-3">
        <v-expansion-panel v-for="s in sections" :key="s.kind">
          <v-expansion-panel-title>
            <span class="font-weight-bold me-2">{{ s.label }}</span>
            <span class="text-body-small text-medium-emphasis">{{ s.groups.length }}グループ / {{ s.storyCount }}話</span>
          </v-expansion-panel-title>
          <v-expansion-panel-text>
            <v-btn
              :disabled="!canStart"
              color="error"
              variant="outlined"
              size="small"
              class="d-flex ms-auto mb-2"
              @click="openConfirm(() => unlockGroups(s.groups))"
            >
              一括既読
            </v-btn>
            <v-table>
              <tbody>
                <tr v-for="{ group, candidateOrders } in s.rows" :key="group.id">
                  <td class="text-body-medium">{{ group.name }}</td>
                  <td class="text-body-small text-no-wrap">{{ group.read }}/{{ group.stories.length }}</td>
                  <td class="text-body-small">{{ candidateOrders }}話</td>
                  <td class="text-right">
                    <v-btn :disabled="!canStart" size="x-small" variant="outlined" @click="openConfirm(() => unlockGroups([group]))">既読</v-btn>
                  </td>
                </tr>
              </tbody>
            </v-table>
          </v-expansion-panel-text>
        </v-expansion-panel>
      </v-expansion-panels>
    </template>
  </PacedRunPanel>
</template>
