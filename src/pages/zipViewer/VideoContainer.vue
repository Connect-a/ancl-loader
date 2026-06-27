<script setup lang="ts">
import { ref, useTemplateRef } from 'vue';
import { mdiArrowExpandHorizontal, mdiPlaySpeed } from '@mdi/js';
import { useRangePlayback, type MediaFile } from '@/pages/zipViewer/useRangePlayback';

const props = defineProps<{ media: MediaFile; volume: number }>();

const emit = defineEmits<{
  clickExpand: [];
}>();

const videoRef = useTemplateRef<HTMLVideoElement>('video');
const playback = useRangePlayback(videoRef, props.media.blob);
const { duration, loopRange, playbackRate } = playback;
const isControlVisible = ref(false);

const onControlToggle = (event: ToggleEvent) => {
  isControlVisible.value = event.newState === 'open';
};

const enterFullscreen = () => videoRef.value?.requestFullscreen();
const enterPictureInPicture = () => videoRef.value?.requestPictureInPicture();
</script>

<template>
  <details @toggle="onControlToggle">
    <summary>CTRL</summary>
    <v-card density="compact" tabindex="-1" @keydown.space.prevent="playback.togglePlay">
      <v-card-text class="pa-2">
        <v-range-slider v-model="loopRange" :prepend-icon="mdiArrowExpandHorizontal" min="0" :max="duration" step="0.01" />
        <v-slider
          :model-value="playbackRate"
          :prepend-icon="mdiPlaySpeed"
          min="0"
          max="3"
          step="0.01"
          @update:model-value="playback.setPlaybackRate"
          @click:prepend="playback.setPlaybackRate(1)"
        />
      </v-card-text>
      <v-card-actions class="pa-2">
        <v-btn size="x-small" variant="outlined" @click="enterPictureInPicture" color="grey" title="ピクチャインピクチャ">PiP </v-btn>
        <v-btn size="x-small" variant="outlined" @click="emit('clickExpand')" color="grey" title="広げる">Expand </v-btn>
      </v-card-actions>
    </v-card>
  </details>
  <video
    ref="video"
    :src="playback.src"
    :volume="props.volume"
    :controls="isControlVisible"
    class="w-100"
    autoplay
    v-on="playback.mediaListeners"
    @click="playback.togglePlay"
    @dblclick="enterFullscreen"
  />
</template>
