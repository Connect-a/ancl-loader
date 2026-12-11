<script setup lang="ts">
import { computed } from 'vue';
import { mdiChevronDown, mdiChevronUp } from '@mdi/js';
import {
  dmgTypeIcons,
  categoryIcons,
  eleTypeIcons,
  overlapChars,
  createDefaultDetailFilter,
  detailFilterFlags,
  type DetailFilter,
  type DetailFilterFlagKey,
  type AttributeIcon,
} from '@/domain/game/charaAttributes';
import { useHomeDirStore } from '@/store/homeDirStore';

type SummaryItem = { kind: 'icon'; icon: AttributeIcon } | { kind: 'text'; label: string };

const SAVED_STATE_FLAG_KEY: DetailFilterFlagKey = 'isOnlyUndownloaded';

defineProps<{ maxRarity: number }>();
const detailFilter = defineModel<DetailFilter>('filter', { required: true });
const isOpen = defineModel<boolean>('isOpen', { required: true });

const home = useHomeDirStore();

const flagCheckboxes = computed(() =>
  detailFilterFlags.map((flag) => ({
    ...flag,
    isChecked: detailFilter.value[flag.key] && (flag.key !== SAVED_STATE_FLAG_KEY || home.isIndexed),
  })),
);

const filterSummaryGroups = computed(() => {
  const f = detailFilter.value;
  const groups: Array<Array<SummaryItem>> = flagCheckboxes.value
    .filter((flag) => flag.isChecked)
    .map((flag) => [{ kind: 'text', label: flag.summaryLabel }]);
  const buildIcons = (keys: Array<number>, map: Map<number, AttributeIcon>) =>
    keys.flatMap((k) => {
      const v = map.get(k);
      return v ? [{ kind: 'icon' as const, icon: v }] : [];
    });
  if (f.dmgType.length) groups.push(buildIcons(f.dmgType, dmgTypeIcons));
  if (f.category.length) groups.push(buildIcons(f.category, categoryIcons));
  if (f.eleType.length) groups.push(buildIcons(f.eleType, eleTypeIcons));
  if (f.rarity.length) groups.push(f.rarity.map((v) => ({ kind: 'text' as const, label: `★${v}` })));
  if (f.currentRarity.length) groups.push(f.currentRarity.map((v) => ({ kind: 'text' as const, label: `現★${v}` })));
  if (f.overlap.length) groups.push(f.overlap.map((v) => ({ kind: 'text' as const, label: overlapChars[v] ?? '?' })));
  return groups;
});

const hasActiveFilter = computed(() => filterSummaryGroups.value.length > 0);

const setFlag = async (key: DetailFilterFlagKey, value: boolean | null) => {
  const isChecking = value === true;
  if (isChecking && key === SAVED_STATE_FLAG_KEY && !(await home.ensureIndexed())) return;
  detailFilter.value[key] = isChecking;
};

const resetFilter = () => {
  Object.assign(detailFilter.value, createDefaultDetailFilter());
};
</script>

<template>
  <fieldset class="rounded border-thin ma-0 pa-2">
    <legend class="filter-legend text-title-small text-medium-emphasis px-1 d-inline-flex align-center ga-2">
      <button type="button" class="d-inline-flex align-center ga-2 btn-reset" :aria-expanded="isOpen" @click="isOpen = !isOpen">
        <v-icon :icon="isOpen ? mdiChevronUp : mdiChevronDown" size="small" />
        フィルタ
      </button>
      <v-slide-x-transition>
        <v-btn v-if="hasActiveFilter" variant="outlined" size="small" class="mx-2" @click="resetFilter">リセット</v-btn>
      </v-slide-x-transition>
      <v-slide-x-transition>
        <span v-if="hasActiveFilter" class="d-inline-flex align-center text-info">
          <template v-for="(group, gi) in filterSummaryGroups" :key="gi">
            <span v-if="gi > 0" class="text-medium-emphasis mx-1">/</span>
            <template v-for="(item, ii) in group" :key="ii">
              <v-icon v-if="item.kind === 'icon'" :icon="item.icon.icon" :color="item.icon.color" size="x-small" :title="item.icon.title" />
              <span v-if="item.kind === 'text'" class="text-body-small">{{ item.label }}</span>
            </template>
          </template>
        </span>
      </v-slide-x-transition>
    </legend>
    <div v-show="isOpen">
      <div class="d-flex align-center flex-wrap ga-2 mb-1">
        <v-checkbox
          v-for="flag in flagCheckboxes"
          :key="flag.key"
          :label="flag.label"
          :model-value="flag.isChecked"
          @update:model-value="setFlag(flag.key, $event)"
          hide-details="auto"
        />
      </div>
      <div class="d-flex align-center flex-wrap ga-2 mb-1">
        <v-label text="タイプ" class="text-body-large" />
        <v-chip-group v-model="detailFilter.dmgType" multiple>
          <v-chip v-for="[key, v] of dmgTypeIcons" :key="key" :value="key" filter :title="v.title">
            <v-icon :icon="v.icon" size="small" :color="v.color" />
          </v-chip>
        </v-chip-group>
        <v-label text="役割" class="text-body-large" />
        <v-chip-group v-model="detailFilter.category" multiple>
          <v-chip v-for="[key, v] of categoryIcons" :key="key" :value="key" filter :title="v.title">
            <v-icon :icon="v.icon" size="small" :color="v.color" />
          </v-chip>
        </v-chip-group>
      </div>
      <div class="d-flex align-center flex-wrap ga-2 mb-1">
        <v-label text="属性" class="text-body-large" />
        <v-chip-group v-model="detailFilter.eleType" multiple>
          <v-chip v-for="[key, v] of eleTypeIcons" :key="key" :value="key" filter :title="v.title">
            <v-icon :icon="v.icon" size="small" :color="v.color" />
          </v-chip>
        </v-chip-group>
      </div>
      <div class="d-flex align-center flex-wrap ga-2 mb-1">
        <v-label text="元レアリティ" class="text-body-large" />
        <v-chip-group v-model="detailFilter.rarity" multiple>
          <v-chip v-for="n in 3" :key="n" :value="n" filter
            ><span class="text-amber">★{{ n }}</span></v-chip
          >
        </v-chip-group>
        <v-label text="天衣覚醒" class="text-body-large" />
        <v-chip-group v-model="detailFilter.overlap" multiple>
          <v-chip v-for="(ch, i) in overlapChars" :key="i" :value="i" filter>
            <span class="text-cyan">{{ ch }}</span>
          </v-chip>
        </v-chip-group>
      </div>
      <div class="d-flex align-center flex-wrap ga-2">
        <v-label text="現在レアリティ" class="text-body-large" />
        <v-chip-group v-model="detailFilter.currentRarity" multiple>
          <v-chip v-for="n in maxRarity" :key="n" :value="n" filter
            ><span class="text-rarity-current">★{{ n }}</span></v-chip
          >
        </v-chip-group>
      </div>
    </div>
  </fieldset>
</template>
