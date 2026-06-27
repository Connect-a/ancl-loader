<script setup lang="ts">
import { computed, watch, onBeforeUnmount } from 'vue';

const AUTO_START_MS = 5000;
const COUNTDOWN_STYLE = { animationDuration: `${AUTO_START_MS}ms` };

const props = defineProps<{
  thumbnail: string | undefined;
  title: string;
  isLoading: boolean;
  isAutoPlay: boolean;
}>();
const emit = defineEmits<{ start: [] }>();

let autoStartTimerId: ReturnType<typeof setTimeout> | undefined;

const isAutoStarting = computed(() => !props.isLoading && props.isAutoPlay);
const isThumbnailBoxVisible = computed(() => !!props.thumbnail || props.isLoading);
const isTitleVisible = computed(() => !props.isLoading && props.title !== '');

const clearAutoStartTimer = () => {
  clearTimeout(autoStartTimerId);
  autoStartTimerId = undefined;
};
const onClick = () => {
  if (!props.isLoading) emit('start');
};

watch(
  isAutoStarting,
  (isStarting) => {
    clearAutoStartTimer();
    if (isStarting) autoStartTimerId = setTimeout(() => emit('start'), AUTO_START_MS);
  },
  { immediate: true },
);

onBeforeUnmount(clearAutoStartTimer);
</script>

<template>
  <div class="cover-layer d-flex flex-column align-center justify-center ga-3" :class="{ 'cursor-pointer': !isLoading }" @click="onClick">
    <div v-if="isThumbnailBoxVisible" class="cover-thumb position-relative">
      <img v-if="thumbnail" :src="thumbnail" alt="" class="object-cover bg-black w-100 h-100 d-block" />
      <div v-if="isLoading" class="d-flex align-center justify-center fill-height">
        <v-progress-circular indeterminate size="64" />
      </div>
    </div>
    <h2 v-if="isTitleVisible" class="text-headline-medium text-white font-weight-bold text-center">
      {{ title }}
    </h2>
    <div v-if="isAutoStarting" class="countdown overflow-hidden">
      <div class="countdown-fill" :style="COUNTDOWN_STYLE"></div>
    </div>
  </div>
</template>

<style scoped>
@layer app-components {
  .cover-thumb {
    width: min(624px, 100%);
    max-height: 100%;
    aspect-ratio: 16 / 9;
  }

  .countdown {
    width: 240px;
    max-width: 80%;
    height: 3px;
    border-radius: 1.5px;
    background: rgb(255 255 255 / 0.25);
  }
  .countdown-fill {
    height: 100%;
    background: rgb(var(--v-theme-on-surface));
    transform-origin: left;
    animation: countdown-fill linear forwards;
  }
  @keyframes countdown-fill {
    from {
      scale: 0 1;
    }
    to {
      scale: 1 1;
    }
  }
}
</style>
