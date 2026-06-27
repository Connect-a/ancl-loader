<script setup lang="ts" generic="K extends string">
type Param = { key: K; label: string; min: number; max: number; step: number; digits: number };

defineProps<{
  params: ReadonlyArray<Param>;
  values: Record<K, number>;
}>();

defineEmits<{
  update: [key: K, value: number];
}>();
</script>

<template>
  <ul class="plain-list d-flex flex-wrap ga-3">
    <li v-for="param in params" :key="param.key" class="param-item">
      <span class="text-body-small">{{ param.label }}</span>
      <v-slider
        :model-value="values[param.key]"
        @update:model-value="$emit('update', param.key, $event)"
        :min="param.min"
        :max="param.max"
        :step="param.step"
      />
      <span class="param-value text-body-small text-right">{{ values[param.key].toFixed(param.digits) }}</span>
    </li>
  </ul>
</template>

<style scoped>
@layer app-components {
  .param-item {
    display: grid;
    grid-template-columns: minmax(28px, auto) minmax(80px, 1fr) minmax(32px, auto);
    align-items: center;
    gap: 4px;
    min-width: 180px;
  }
  .param-value {
    font-variant-numeric: tabular-nums;
  }
}
</style>
