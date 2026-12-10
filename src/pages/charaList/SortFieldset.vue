<script setup lang="ts">
import { computed } from 'vue';
import { mdiChevronDown, mdiChevronUp } from '@mdi/js';
import {
  isStatKey,
  sortTargetsBasic,
  sortTargetsPlayerSpecific,
  sortTargetsBattleStats,
  statModeLabels,
  type SortTarget,
  type StatMode,
} from '@/domain/game/charaAttributes';

const sortTarget = defineModel<SortTarget>('sort', { required: true });
const isSortDesc = defineModel<boolean>('isSortDesc', { required: true });
const isOpen = defineModel<boolean>('isOpen', { required: true });
const statMode = defineModel<StatMode>('statMode', { required: true });

const currentStatModeLabel = computed(() => statModeLabels.find((m) => m.value === statMode.value)?.label);
const sortLabel = computed(() => {
  const label = [...sortTargetsBasic, ...sortTargetsPlayerSpecific, ...sortTargetsBattleStats].find((x) => x.key === sortTarget.value)?.label;
  if (label && isStatKey(sortTarget.value)) return `${label}（${currentStatModeLabel.value}）`;
  return label;
});
const isAcquiredOnly = computed(() => sortTargetsPlayerSpecific.some((x) => x.key === sortTarget.value));
</script>

<template>
  <fieldset class="rounded border-thin ma-0 pa-2">
    <legend class="filter-legend text-title-small text-medium-emphasis px-1 d-inline-flex align-center ga-2">
      <button type="button" class="d-inline-flex align-center ga-2 btn-reset" :aria-expanded="isOpen" @click="isOpen = !isOpen">
        <v-icon :icon="isOpen ? mdiChevronUp : mdiChevronDown" size="small" />
        ソート
      </button>
      <v-checkbox label="降順" v-model="isSortDesc" />
      <span class="text-info text-body-small">{{ sortLabel }} {{ isSortDesc ? '↓' : '↑' }}</span>
      <span v-if="isAcquiredOnly" class="text-warning text-body-small">（未所持キャラ非表示）</span>
    </legend>
    <div v-show="isOpen">
      <v-btn-toggle v-model="sortTarget" color="primary" mandatory>
        <v-btn v-for="item in sortTargetsBasic" :key="item.key" :value="item.key">{{ item.label }}</v-btn>
      </v-btn-toggle>
      <v-btn-toggle v-model="sortTarget" color="primary" mandatory>
        <v-btn v-for="item in sortTargetsPlayerSpecific" :key="item.key" :value="item.key">{{ item.label }}</v-btn>
      </v-btn-toggle>
      <v-divider class="my-2" />
      <div class="d-flex align-center flex-wrap ga-2">
        <v-label text="育成状態" class="text-title-small" />
        <v-radio-group v-model="statMode" inline>
          <v-radio v-for="m in statModeLabels" :key="m.value" :label="m.label" :value="m.value" />
        </v-radio-group>
      </div>
      <v-btn-toggle v-model="sortTarget" color="primary" mandatory class="mt-1">
        <v-btn v-for="item in sortTargetsBattleStats" :key="item.key" :value="item.key">{{ item.label }}</v-btn>
      </v-btn-toggle>
    </div>
  </fieldset>
</template>
