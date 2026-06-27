<script setup lang="ts">
import { computed } from 'vue';
import type { CharaRow } from '@/domain/listing/listRows';
import { dmgTypeIcons, categoryIcons, eleTypeIcons, overlapChars, buildRarityStars, type AttributeIcon } from '@/domain/game/charaAttributes';

const props = defineProps<{
  chara: CharaRow;
}>();

const playerChara = computed(() => props.chara.player);
const battleIcons = computed(() =>
  [dmgTypeIcons.get(props.chara.dmgType), categoryIcons.get(props.chara.category), eleTypeIcons.get(props.chara.eleType)].filter(
    (v): v is AttributeIcon => !!v,
  ),
);
const stars = computed(() => buildRarityStars(props.chara.rarity, playerChara.value?.rarity, props.chara.maxRarity));
const overlapChar = computed(() => overlapChars[playerChara.value?.overlap ?? 0] ?? overlapChars.at(-1));
</script>

<template>
  <div class="d-flex align-center ga-1">
    <v-icon
      v-for="v in battleIcons"
      :key="v.title"
      :icon="v.icon"
      :color="v.color"
      size="small"
      class="bg-surface-light rounded-circle pa-1"
      :title="v.title"
    />
    <span class="mx-1">
      <span :title="`レアリティ${stars.current}/${stars.max}`">
        <span class="text-amber">{{ '★'.repeat(stars.base) }}</span>
        <span v-if="stars.raised" class="text-rarity-current">{{ '★'.repeat(stars.raised) }}</span>
        <span class="text-medium-emphasis">{{ '☆'.repeat(stars.empty) }}</span>
      </span>
      <span class="text-cyan ms-1" title="天衣覚醒">{{ overlapChar }}</span>
    </span>
    <template v-if="playerChara">
      <v-chip size="x-small" density="compact" label variant="tonal" title="レベル">Lv{{ playerChara.lv }}</v-chip>
      <v-chip size="x-small" density="compact" label variant="tonal" title="ランク">Rk{{ playerChara.rank }}</v-chip>
    </template>
  </div>
</template>
