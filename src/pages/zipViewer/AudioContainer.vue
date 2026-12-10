<script setup lang="ts">
import { ref, useTemplateRef } from 'vue';
import { mdiArrowExpandHorizontal, mdiPlaySpeed, mdiVolumeHigh, mdiPlay, mdiPause, mdiRepeat, mdiDelete } from '@mdi/js';
import { useRangePlayback, type MediaFile } from '@/pages/zipViewer/useRangePlayback';

const props = defineProps<{
  media: MediaFile;
  volume: number;
}>();

const emit = defineEmits<{
  clickCloseBtn: [];
}>();

const audioRef = useTemplateRef<HTMLAudioElement>('audio');
const playback = useRangePlayback(audioRef, props.media.blob);
const { isLoop, isPlaying, duration, loopRange, playbackRate } = playback;
const trackVolume = ref(1);

defineExpose({ playUntilRangeEnd: playback.playUntilRangeEnd, pause: playback.pause });
</script>
<template>
  <v-card density="compact" tabindex="-1" @keydown.space.prevent="playback.togglePlay">
    <v-card-text>
      <v-range-slider v-model="loopRange" :prepend-icon="mdiArrowExpandHorizontal" min="0" :max="duration" step="0.01" />
      <v-slider
        :model-value="playbackRate"
        :prepend-icon="mdiPlaySpeed"
        min="0"
        :max="3"
        step="0.01"
        @update:model-value="playback.setPlaybackRate"
        @click:prepend="playback.setPlaybackRate(1)"
      />
      <v-slider v-model="trackVolume" :prepend-icon="mdiVolumeHigh" min="0" :max="1" step="0.01" />
      <audio ref="audio" :src="playback.src" :volume="props.volume * trackVolume" v-on="playback.mediaListeners"></audio>
    </v-card-text>
    <v-card-actions>
      <v-btn
        size="x-small"
        :icon="isPlaying ? mdiPause : mdiPlay"
        color="primary"
        variant="outlined"
        :title="isPlaying ? '一時停止' : '再生'"
        @click="playback.togglePlay"
      />
      <v-btn
        size="x-small"
        :icon="mdiRepeat"
        :variant="isLoop ? 'flat' : 'outlined'"
        :color="isLoop ? 'green' : 'white'"
        title="繰り返し"
        @click="isLoop = !isLoop"
      />
      <v-spacer />
      <v-btn size="x-small" :icon="mdiDelete" variant="outlined" title="一覧から外す" @click="emit('clickCloseBtn')" />
    </v-card-actions>
  </v-card>
</template>
