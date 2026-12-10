<script setup lang="ts">
import { computed } from 'vue';
import {
  mdiMenuLeft,
  mdiMenuRight,
  mdiReplay,
  mdiPause,
  mdiPlaySpeed,
  mdiVolumeHigh,
  mdiAccountVoice,
  mdiFormatListBulleted,
  mdiSquare,
  mdiAlertCircle,
  mdiPlayPause,
  mdiTune,
} from '@mdi/js';
import { usePlayerSettingsStore } from '@/store/settingsStore';
import type { Episode } from '@/domain/playback/entryManifest';
import type { Panel } from '@/components/storyPlayer/playerTypes';
import { getTextSizeFactor } from '@/domain/playback/storyElement';
import type { PlaybackApi } from '@/components/storyPlayer/usePlayback';
import type { VoiceApi } from '@/components/storyPlayer/useVoice';

type ControlBarPlayback = Pick<
  PlaybackApi,
  'currentIndex' | 'current' | 'hasPrev' | 'hasNext' | 'isAutoPlay' | 'navigateTo' | 'goNext' | 'goPrev' | 'replayCurrent' | 'toggleAutoPlay'
>;
type ControlBarVoice = Pick<VoiceApi, 'voiceBarSegments' | 'voiceBarTooltip' | 'voicevox'>;

const BUTTON_ROW_DEFAULTS = { VBtn: { size: 'small', variant: 'text' } };
const PANEL_BUTTON_DEFAULTS = { VBtn: { size: 'x-small' } };

const props = defineProps<{
  playback: ControlBarPlayback;
  voice: ControlBarVoice;
  frameCount: number;
  reservedLines: number;
  activePanel: Panel | null;
  hasMovie: boolean;
  hasVideoControls: boolean;
  episodes: ReadonlyArray<Episode>;
  sourcePath: string;
  isBacklogOpen: boolean;
}>();

const emit = defineEmits<{
  close: [];
  changeEpisode: [sourcePath: string];
  togglePanel: [panel: Panel];
  toggleBacklog: [];
  toggleVideoControls: [];
}>();

const playerSettings = usePlayerSettingsStore();

const isPrefetchWarningVisible = computed(() => !props.voice.voicevox.isSynthesizing && props.voice.voicevox.isPrefetchPaused);

const textStyle = computed(() => {
  const scale = getTextSizeFactor(props.playback.current?.text_size ?? '1');
  if (scale <= 1) return undefined;
  return { fontSize: `${scale * 100}%` };
});

const voiceButtonColor = computed(() => {
  if (playerSettings.isTtsEnabled) return 'success';
  if (props.activePanel === 'voice') return 'primary';
  return undefined;
});

const onEpisodeSelect = (sourcePath: string) => emit('changeEpisode', sourcePath);
</script>

<template>
  <v-sheet color="surface" class="border-t-thin" @click.stop>
    <div v-if="voice.voiceBarSegments.length" class="voice-bar d-flex align-center" :title="voice.voiceBarTooltip">
      <button
        v-for="(seg, i) in voice.voiceBarSegments"
        :key="i"
        type="button"
        class="voice-bar-seg btn-reset"
        :class="[seg, { current: i === playback.currentIndex }]"
        :aria-label="`${i + 1}番目へ移動`"
        @click.stop="playback.navigateTo(i)"
      ></button>
    </div>
    <div class="d-flex align-center px-3 pt-2 ga-1 cursor-pointer" @click="playback.goNext">
      <span class="speaker-name text-body-large text-amber font-weight-bold">{{ playback.current?.speaker }}</span>
      <v-progress-circular v-if="voice.voicevox.isSynthesizing" indeterminate size="14" width="2" color="primary" class="ms-1" />
      <v-icon
        v-if="isPrefetchWarningVisible"
        :icon="mdiAlertCircle"
        size="14"
        color="warning"
        class="ms-1 cursor-pointer"
        title="合成エラーが続いたため先読みを停止しました。読み上げ設定から再接続してください。"
        @click.stop="emit('togglePanel', 'voice')"
      />
      <v-spacer />
      <span class="text-body-small text-medium-emphasis">{{ playback.currentIndex + 1 }} / {{ frameCount }}</span>
    </div>
    <p
      class="story-text px-3 py-2 text-body-large text-pre-line cursor-pointer"
      :style="{ minHeight: `${reservedLines}lh` }"
      @click="playback.goNext"
    >
      <span :style="textStyle">{{ playback.current?.text }}</span>
    </p>
    <div class="d-flex align-center px-2 pb-2 ga-1">
      <v-defaults-provider :defaults="BUTTON_ROW_DEFAULTS">
        <v-btn icon :disabled="!playback.hasPrev" @click="playback.goPrev" title="前へ">
          <v-icon :icon="mdiMenuLeft" size="x-large" />
        </v-btn>
        <v-btn :icon="mdiReplay" @click="playback.replayCurrent" title="ボイス再生" />
        <v-btn icon :disabled="!playback.hasNext" @click="playback.goNext" title="次へ">
          <v-icon :icon="mdiMenuRight" size="x-large" />
        </v-btn>
        <v-btn
          :icon="playback.isAutoPlay ? mdiPause : mdiPlaySpeed"
          :color="playback.isAutoPlay ? 'warning' : undefined"
          @click="playback.toggleAutoPlay"
          :title="playback.isAutoPlay ? 'オート停止' : 'オート再生'"
        />
        <v-btn :icon="mdiSquare" @click="emit('close')" title="停止" />
        <v-btn :icon="mdiFormatListBulleted" :color="isBacklogOpen ? 'primary' : undefined" @click="emit('toggleBacklog')" title="バックログ" />
        <v-select
          v-if="episodes.length"
          :model-value="sourcePath"
          :items="episodes"
          item-title="folderName"
          item-value="sourcePath"
          label="エピソード"
          class="text-body-small text-medium-emphasis flex-grow-0"
          :list-props="{ class: 'text-medium-emphasis' }"
          @update:model-value="onEpisodeSelect"
        />
        <v-spacer />
        <v-defaults-provider :defaults="PANEL_BUTTON_DEFAULTS">
          <v-btn
            :icon="mdiVolumeHigh"
            :color="activePanel === 'volume' ? 'primary' : undefined"
            @click="emit('togglePanel', 'volume')"
            title="音量"
          />
          <v-btn :icon="mdiAccountVoice" :color="voiceButtonColor" @click="emit('togglePanel', 'voice')" title="読み上げ設定" />
          <v-btn
            :icon="mdiTune"
            :color="activePanel === 'audioControls' ? 'primary' : undefined"
            @click="emit('togglePanel', 'audioControls')"
            title="音声コントロール"
          />
          <v-btn
            :icon="mdiPlayPause"
            :color="hasVideoControls ? 'primary' : undefined"
            :disabled="!hasMovie"
            @click="emit('toggleVideoControls')"
            title="動画コントロール"
          />
        </v-defaults-provider>
      </v-defaults-provider>
    </div>
  </v-sheet>
</template>

<style scoped>
@layer app-components {
  .voice-bar {
    height: 4px;
  }
  .speaker-name {
    min-height: 1lh;
  }
  .story-text {
    box-sizing: content-box;
  }
  .voice-bar-seg {
    flex: 1 1 0;
    position: relative;
    height: 100%;
    &::before {
      content: '';
      position: absolute;
      inset: -4px 0 -8px;
    }
    &.seg-zip,
    &.seg-none {
      background: rgb(var(--v-theme-voice-zip));
    }
    &.seg-cached {
      background: rgb(var(--v-theme-voice-cached));
    }
    &.seg-loading {
      background: rgb(var(--v-theme-voice-loading));
      animation: pulse 0.8s ease-in-out infinite alternate;
      @media (prefers-reduced-motion: reduce) {
        animation: none;
      }
    }
    &.seg-pending {
      background: rgba(var(--v-theme-on-surface), 0.15);
    }
    &.current {
      background: rgb(var(--v-theme-on-surface));
      height: 8px;
      border-radius: 1px;
    }
  }
  @keyframes pulse {
    from {
      opacity: 0.5;
    }
    to {
      opacity: 1;
    }
  }
}
</style>
