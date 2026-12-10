<script setup lang="ts">
import { ref, shallowRef, reactive, computed, onMounted, onBeforeUnmount, useTemplateRef } from 'vue';
import { mdiClose } from '@mdi/js';
import type { Unzipper } from '@/utils/zipReader';
import { toErrorMessage } from '@/utils/errorUtils';
import { isKeyOwnedByControl } from '@/utils/keyboardControl';
import { AssetResolver, createFrameAssetResolver } from '@/domain/playback/assetResolver';
import { loadStory, EMPTY_STORY, type EntryManifest, type LoadedStory } from '@/domain/playback/entryManifest';
import type { AssetSource } from '@/repository/home/assetSources';
import { usePlayerSettingsStore } from '@/store/settingsStore';
import type { Panel } from '@/components/storyPlayer/playerTypes';
import { useVoice } from '@/components/storyPlayer/useVoice';
import { useFrameAudio } from '@/components/storyPlayer/useFrameAudio';
import { useSidePanel } from '@/components/storyPlayer/useSidePanel';
import { createStageState } from '@/components/storyPlayer/createStageState';
import { usePlayback } from '@/components/storyPlayer/usePlayback';
import VolumePanel from '@/components/storyPlayer/VolumePanel.vue';
import VoiceSettingsPanel from '@/components/storyPlayer/VoiceSettingsPanel.vue';
import StoryStage from '@/components/storyPlayer/StoryStage.vue';
import SidePanelView from '@/components/storyPlayer/SidePanelView.vue';
import StoryControlBar from '@/components/storyPlayer/StoryControlBar.vue';
import FrameListDrawer from '@/components/storyPlayer/FrameListDrawer.vue';
import EpisodeCover from '@/components/storyPlayer/EpisodeCover.vue';

type EpisodeState =
  { kind: 'loading' } | { kind: 'awaitingStart'; story: LoadedStory } | { kind: 'playing'; story: LoadedStory } | { kind: 'error'; message: string };
type StoryOverlay = { kind: 'panel'; panel: Panel } | { kind: 'backlog' } | { kind: 'onlineUrls' };

const props = defineProps<{
  entryZip: Unzipper;
  sharedSource: AssetSource | null;
  charaHandleMap: ReadonlyMap<string, FileSystemFileHandle>;
  manifest: EntryManifest;
  sourcePath: string;
  thumbnails: ReadonlyMap<string, string>;
}>();
const emit = defineEmits<{ close: [] }>();

const playerSettings = usePlayerSettingsStore();

const playableEpisodes = props.manifest.episodes.filter((e) => e.isPlayable);
const onlineUrlSet = reactive(new Set<string>());
const currentSourcePath = ref(props.sourcePath);
const isVideoControlsVisible = ref(false);
const isLastFrameNoticeVisible = ref(false);
const episodeState = shallowRef<EpisodeState>({ kind: 'loading' });
const overlay = ref<StoryOverlay | null>(null);
const rootEl = useTemplateRef<HTMLElement>('rootEl');
const bgmAudioEl = useTemplateRef<HTMLAudioElement>('bgmAudio');
const zipVoiceAudioEl = useTemplateRef<HTMLAudioElement>('zipVoiceAudio');
const voicevoxAudioEl = useTemplateRef<HTMLAudioElement>('voicevoxAudio');

const story = computed(() => ('story' in episodeState.value ? episodeState.value.story : EMPTY_STORY));

const resolver = AssetResolver.create({
  entryZip: props.entryZip,
  sharedSource: props.sharedSource,
  charaHandleMap: props.charaHandleMap,
  manifest: props.manifest,
  onWebResource: (url) => onlineUrlSet.add(url),
});
const resolveFrameAsset = createFrameAssetResolver(resolver, () => story.value.eventId);
const stage = createStageState();
const voice = useVoice(story, resolveFrameAsset);
const frameAudio = useFrameAudio(voice, { bgm: bgmAudioEl, zipVoice: zipVoiceAudioEl, voicevox: voicevoxAudioEl });
const sidePanel = useSidePanel({ resolver, manifest: props.manifest });
const playback = usePlayback({
  story,
  resolver,
  resolveFrameAsset,
  frameAudio,
  stage,
  onReachEnd: () => {
    if (!openEpisodeAt(1)) isLastFrameNoticeVisible.value = true;
  },
});

const onlineResourceUrls = computed<ReadonlyArray<string>>(() => [...onlineUrlSet].sort());
const isLoading = computed(() => episodeState.value.kind === 'loading');
const isAwaitingStart = computed(() => episodeState.value.kind === 'awaitingStart');
const isPlaying = computed(() => episodeState.value.kind === 'playing');
const isCoverVisible = computed(() => isLoading.value || isAwaitingStart.value);
const hasChoices = computed(() => isPlaying.value && playback.choices.length > 0);
const currentEpisode = computed(() => playableEpisodes.find((e) => e.sourcePath === currentSourcePath.value));
const currentThumbnail = computed(() => (currentEpisode.value ? props.thumbnails.get(currentEpisode.value.folderName) : undefined));
const activePanel = computed<Panel | null>(() => (overlay.value?.kind === 'panel' ? overlay.value.panel : null));
const visiblePanel = computed<Panel | null>(() => (isPlaying.value ? activePanel.value : null));
const isBacklogOpen = computed(() => overlay.value?.kind === 'backlog');
const isOnlineUrlsOpen = computed(() => overlay.value?.kind === 'onlineUrls');
const alertMessage = computed(() => {
  if (episodeState.value.kind === 'error') return episodeState.value.message;
  const phase = playback.framePhase;
  if (phase.kind !== 'failed') return '';
  if (!phase.message) return '再生エラー';
  return `再生エラー: ${phase.message}`;
});

const openEpisode = async (path: string) => {
  currentSourcePath.value = path;
  playback.leaveEpisode();
  // NOTE: leaveEpisodeがその話の画像のURLを解放するため、画像パネルが同じ画像を表示していれば取り直す。
  sidePanel.reloadImage();
  voice.voicevox.reset();
  episodeState.value = { kind: 'loading' };
  try {
    const episode = props.manifest.episodes.find((e) => e.sourcePath === path);
    if (!episode) {
      episodeState.value = { kind: 'error', message: 'ストーリーが見つかりません' };
      return;
    }
    const loaded = await loadStory(props.entryZip, episode);
    if (currentSourcePath.value !== path) return;
    if (!loaded) {
      episodeState.value = { kind: 'error', message: 'ストーリーデータが空です' };
      return;
    }
    episodeState.value = { kind: 'awaitingStart', story: loaded };
    playback.prepareEpisode();
    voice.voicevox.startPrefetch(0);
  } catch (e: unknown) {
    if (currentSourcePath.value !== path) return;
    episodeState.value = { kind: 'error', message: `読み込みエラー: ${toErrorMessage(e)}` };
  }
};
const openEpisodeAt = (offset: number): boolean => {
  const i = playableEpisodes.findIndex((e) => e.sourcePath === currentSourcePath.value);
  if (i < 0) return false;
  const path = playableEpisodes[i + offset]?.sourcePath;
  if (!path) return false;
  void openEpisode(path);
  return true;
};

const startPlayback = () => {
  const s = episodeState.value;
  if (s.kind !== 'awaitingStart') return;
  episodeState.value = { kind: 'playing', story: s.story };
  playback.enterEpisode();
};
const advanceStory = () => {
  if (isAwaitingStart.value) return startPlayback();
  if (!isPlaying.value) return;
  playback.goNext();
};

const onToggleTts = () => voice.toggleTts(playback.currentIndex);
const onConnect = () => void voice.enableVoicevox(playback.currentIndex);

const setOverlay = (next: StoryOverlay | null) => {
  const isLeavingVoice = activePanel.value === 'voice' && !(next?.kind === 'panel' && next.panel === 'voice');
  const isSuspendedBefore = overlay.value !== null;
  const isSuspendedAfter = next !== null;
  overlay.value = next;
  if (isSuspendedBefore !== isSuspendedAfter) playback.setAutoPlaySuspended(isSuspendedAfter);
  if (isLeavingVoice) voice.voicevox.startPrefetch(playback.currentIndex);
};
const closeOverlay = () => {
  setOverlay(null);
};
const closeOverlayWhenHidden = (isVisible: boolean) => {
  if (!isVisible) closeOverlay();
};
const togglePanel = (panel: Panel) => {
  if (activePanel.value === panel) return setOverlay(null);
  setOverlay({ kind: 'panel', panel });
};
const toggleBacklog = () => {
  if (isBacklogOpen.value) return setOverlay(null);
  setOverlay({ kind: 'backlog' });
};
const setBacklogOpen = (isOpen: boolean) => {
  if (isOpen) return setOverlay({ kind: 'backlog' });
  setOverlay(null);
};
const openOnlineUrls = () => {
  setOverlay({ kind: 'onlineUrls' });
};
const jumpToFrame = (index: number) => {
  playback.navigateTo(index);
  closeOverlay();
};
const toggleVideoControls = () => {
  isVideoControlsVisible.value = !isVideoControlsVisible.value;
};

const onKeydown = (e: KeyboardEvent) => {
  if (isKeyOwnedByControl(e, rootEl.value)) return;
  if (e.key === 'Escape') {
    if (overlay.value) return closeOverlay();
    return emit('close');
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    openEpisodeAt(e.key === 'ArrowDown' ? 1 : -1);
    return;
  }
  if (e.key === ' ' || e.key === 'ArrowRight') {
    e.preventDefault();
    return advanceStory();
  }
  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    if (isAwaitingStart.value) return void openEpisodeAt(-1);
    playback.goPrev();
  }
};

// NOTE: onMountedだと初回が空表示になるため、setup内で開始する。
void openEpisode(props.sourcePath);
onMounted(async () => {
  window.addEventListener('keydown', onKeydown);
  await playerSettings.waitUntilReady();
  await voice.resumeTts(playback.currentIndex);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  resolver.revokeAll();
});
</script>

<template>
  <div ref="rootEl" class="d-flex flex-column fill-height">
    <v-dialog :model-value="isOnlineUrlsOpen" max-width="760" scrollable @update:model-value="closeOverlayWhenHidden">
      <v-card max-height="60vh">
        <v-card-title>オンライン解決リソース（{{ onlineResourceUrls.length }}）</v-card-title>
        <v-card-text>
          <ol class="text-body-medium ps-4">
            <li v-for="url in onlineResourceUrls" :key="url" class="mb-1 text-break">
              <a :href="url" target="_blank" rel="noopener noreferrer">{{ url }}</a>
            </li>
          </ol>
        </v-card-text>
        <v-card-actions><v-spacer /><v-btn @click="closeOverlay">閉じる</v-btn></v-card-actions>
      </v-card>
    </v-dialog>
    <FrameListDrawer
      :is-open="isBacklogOpen"
      :elements="story.elements"
      :current-index="playback.currentIndex"
      :resolve-asset="resolver.resolve"
      @update:is-open="setBacklogOpen"
      @jump="jumpToFrame"
    />
    <v-snackbar v-model="isLastFrameNoticeVisible" :timeout="2000">最後のフレームです。</v-snackbar>
    <div class="story-main d-flex flex-grow-1" :class="{ 'flex-column-reverse': sidePanel.isVertical }">
      <div class="d-flex flex-column flex-grow-1 bg-black" :class="{ 'pointer-events-none': sidePanel.isDragging }">
        <div class="d-flex align-center px-1 py-1 ga-1 flex-shrink-0">
          <template v-if="isPlaying">
            <v-chip
              v-if="onlineResourceUrls.length"
              size="x-small"
              label
              variant="flat"
              color="deep-orange-darken-3"
              class="cursor-pointer"
              @click="openOnlineUrls"
            >
              オンライン再生（{{ onlineResourceUrls.length }}）
            </v-chip>
            <v-chip v-if="!onlineResourceUrls.length" size="x-small" label variant="flat" color="green-darken-3">オフライン再生</v-chip>
          </template>
          <v-spacer />
          <v-btn size="small" variant="flat" color="surface" @click="sidePanel.toggle" title="画像パネル">IMG</v-btn>
          <v-btn size="small" variant="flat" color="surface" @click="emit('close')" title="終了（Esc）">ESC</v-btn>
        </div>
        <div class="flex-grow-1 d-flex align-center justify-center position-relative">
          <EpisodeCover
            v-if="isCoverVisible"
            :thumbnail="currentThumbnail"
            :title="currentEpisode?.folderName ?? ''"
            :is-loading="isLoading"
            :is-auto-play="playback.isAutoPlay"
            @start="startPlayback"
          />
          <v-alert v-if="alertMessage" type="error" variant="flat" density="default" class="alert-layer position-absolute ma-4">{{
            alertMessage
          }}</v-alert>
          <StoryStage
            v-if="isPlaying"
            :stage="stage"
            :movie-urls="playback.movieUrls"
            :has-video-controls="isVideoControlsVisible"
            @click="advanceStory"
          />
          <div v-if="hasChoices" class="choice-layer cover-layer d-flex flex-column align-center justify-center ga-3">
            <v-btn
              v-for="c in playback.choices"
              :key="c.flag"
              color="primary"
              size="large"
              variant="elevated"
              min-width="260"
              @click="playback.selectChoice(c.flag)"
            >
              {{ c.label }}
            </v-btn>
          </div>
        </div>
      </div>
      <SidePanelView v-if="sidePanel.isOpen" :panel="sidePanel" />
    </div>

    <VolumePanel v-if="visiblePanel === 'volume'" @close="closeOverlay" />
    <VoiceSettingsPanel
      v-if="visiblePanel === 'voice'"
      :voicevox="voice.voicevox"
      :tts-speakers="voice.ttsSpeakers"
      :web-speech-voice-items="voice.webSpeechVoiceItems"
      @close="closeOverlay"
      @toggle-tts="onToggleTts"
      @connect="onConnect"
      @disconnect="voice.voicevox.disable"
    />
    <!-- NOTE: 音声の要素はuseFrameAudioが再生に使うため、隠すだけで外さない。 -->
    <v-sheet v-show="visiblePanel === 'audioControls'" tag="section" color="surface" class="border-t-thin border-b-thin px-3 py-2" @click.stop>
      <header class="d-flex align-center mb-1">
        <h3 class="text-body-small text-medium-emphasis">音声コントロール</h3>
        <v-spacer />
        <v-btn :icon="mdiClose" size="x-small" variant="text" title="閉じる" @click="closeOverlay" />
      </header>
      <div class="d-flex align-center ga-2 mb-1">
        <span class="audio-label text-body-small">BGM</span>
        <audio ref="bgmAudio" loop controls class="flex-grow-1" />
      </div>
      <div class="d-flex align-center ga-2 mb-1">
        <span class="audio-label text-body-small">ボイス</span>
        <audio ref="zipVoiceAudio" controls class="flex-grow-1" />
      </div>
      <div class="d-flex align-center ga-2">
        <span class="audio-label text-body-small">VOICEVOX</span>
        <audio ref="voicevoxAudio" controls class="flex-grow-1" />
      </div>
    </v-sheet>

    <StoryControlBar
      v-if="isPlaying"
      :playback="playback"
      :voice="voice"
      :frame-count="story.elements.length"
      :reserved-lines="story.reservedLines"
      :active-panel="activePanel"
      :has-movie="stage.hasMovie"
      :has-video-controls="isVideoControlsVisible"
      :episodes="playableEpisodes"
      :source-path="currentSourcePath"
      :is-backlog-open="isBacklogOpen"
      @close="emit('close')"
      @change-episode="openEpisode"
      @toggle-panel="togglePanel"
      @toggle-backlog="toggleBacklog"
      @toggle-video-controls="toggleVideoControls"
    />
  </div>
</template>

<style scoped>
@layer app-components {
  /* NOTE: overflowがvisibleでないとflexのauto min-sizeが0になり、画像に合わせて伸びない。 */
  .story-main {
    overflow: hidden;
  }

  .audio-label {
    min-inline-size: 100px;
  }

  .alert-layer {
    z-index: 2;
  }

  .choice-layer {
    z-index: 1;
    background: rgb(0 0 0 / 0.55);
    backdrop-filter: blur(2px);
  }
}
</style>
