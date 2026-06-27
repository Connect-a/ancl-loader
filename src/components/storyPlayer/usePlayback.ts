import { ref, shallowRef, computed, onScopeDispose, reactive, type Ref } from 'vue';
import { storeToRefs } from 'pinia';
import { sleep } from '@/utils/asyncControl';
import { toErrorMessage } from '@/utils/errorUtils';
import type { Resolver } from '@/domain/playback/assetResolver';
import { assets, getCharaImageFile } from '@/domain/playback/storyAsset';
import type { ResolvedFrame, StoryMovie } from '@/components/storyPlayer/playerTypes';
import { buildFrameStates, getFrameStateAt, type FrameState } from '@/domain/playback/frameState';
import {
  createDefaultSlot,
  IMG_TYPE,
  isUnsetId,
  isNoEmoticon,
  isNoChoice,
  type CharaSlot,
  type NormalizedStoryElement,
} from '@/domain/playback/storyElement';
import type { LoadedStory } from '@/domain/playback/entryManifest';
import { usePlayerSettingsStore } from '@/store/settingsStore';
import type { StageApi } from '@/components/storyPlayer/createStageState';
import type { FrameAudioApi } from '@/components/storyPlayer/useFrameAudio';

type PlaybackDeps = {
  story: Readonly<Ref<LoadedStory>>;
  resolver: Resolver;
  resolveFrameAsset: Resolver['resolve'];
  frameAudio: Pick<FrameAudioApi, 'playFrame' | 'isVoicePlaying' | 'cancelVoice' | 'stopAmbience'>;
  stage: StageApi;
  onReachEnd: () => void;
};

type FramePhase = { kind: 'idle' } | { kind: 'running' } | { kind: 'finished' } | { kind: 'failed'; message: string };

export type PlaybackApi = ReturnType<typeof usePlayback>;

const AUTO_PLAY_DELAY = 500;

const getFrameHoldMs = (text: string): number => {
  if (!text) return 500;
  return Math.max(1500, text.length * 150);
};

const resolveMovie = async (movieText: string, eventId: string, resolveAsset: Resolver['resolve']): Promise<StoryMovie> => {
  if (!movieText) return { kind: 'none' };
  try {
    const url = await resolveAsset(assets.createStoryMovie(eventId, movieText));
    if (url === null) return { kind: 'none' };
    return { kind: 'ready', url };
  } catch (e) {
    return { kind: 'failed', message: toErrorMessage(e) };
  }
};

const resolveFrame = async (args: {
  state: FrameState;
  el: NormalizedStoryElement;
  eventId: string;
  resolveAsset: Resolver['resolve'];
}): Promise<ResolvedFrame> => {
  const { state, el, eventId, resolveAsset } = args;
  const seIds = [el.bg_sound_start, ...el.slots.map((s) => s.soundStart)];

  const [bgUrl, movie, charaSlots, bgmUrl, envSoundUrl, seUrls, emoticonSlots] = await Promise.all([
    state.bg ? resolveAsset(state.bg) : Promise.resolve(null),
    resolveMovie(el.movie_text, eventId, resolveAsset),
    Promise.all(
      state.slotSpecs.map(async (spec, i): Promise<CharaSlot> => {
        if (!spec.charaId) return createDefaultSlot();
        const url = await resolveAsset(assets.createCharaImage(spec.charaId, getCharaImageFile(spec.emotion, spec.charaType)));
        return {
          url,
          charaType: spec.charaType,
          size: spec.size,
          direction: spec.direction,
          pos: spec.pos,
          posX: spec.posX,
          posY: spec.posY,
          isVisible: true,
          effect: state.slotEffects[i]!,
        };
      }),
    ),
    state.bgmId ? resolveAsset(assets.createBgm(state.bgmId)) : Promise.resolve(null),
    state.envSoundId ? resolveAsset(assets.createBgm(state.envSoundId)) : Promise.resolve(null),
    Promise.all(seIds.map((id) => (isUnsetId(id) ? Promise.resolve(null) : resolveAsset(assets.createSe(id))))),
    Promise.all(
      el.slots.map(async (s) => ({
        url: s.imgType !== IMG_TYPE.CHAR || isNoEmoticon(s.charaEmoticonId) ? null : await resolveAsset(assets.createEmo(s.charaEmoticonId)),
        posX: s.charaEmoticonPosX,
        posY: s.charaEmoticonPosY,
      })),
    ),
  ]);

  const isSceneBg = state.bg?.kind === 'SceneImg' || state.bg?.kind === 'StoryImage';
  return { bgUrl, isSceneBg, zoom: state.zoom, movie, charaSlots, bgmUrl, envSoundUrl, bgMotion: el.bgMotion, seUrls, emoticonSlots };
};

export const usePlayback = (deps: PlaybackDeps) => {
  const { resolver, resolveFrameAsset, story, frameAudio, stage, onReachEnd } = deps;
  const { isAutoPlay } = storeToRefs(usePlayerSettingsStore());

  const currentIndex = ref(0);
  const framePhase = shallowRef<FramePhase>({ kind: 'idle' });
  const movieUrls = shallowRef<ReadonlyArray<string>>([]);
  const selectedChoice = ref('');

  let episodeController = new AbortController();
  let frameController = new AbortController();
  let autoPlayTimerId: ReturnType<typeof setTimeout> | undefined;
  let isAutoPlaySuspended = false;

  const elements = computed(() => story.value.elements);
  const current = computed(() => elements.value[currentIndex.value]);
  const frames = computed(() => buildFrameStates(elements.value, getEventId(), isActiveIndex));
  const hasPrev = computed(() => getPreviousActiveIndex(currentIndex.value) !== -1);
  const hasNext = computed(() => getNextActiveIndex(currentIndex.value) !== -1);
  const choices = computed(() =>
    [current.value?.choice1, current.value?.choice2, current.value?.choice3]
      .map((label, i) => ({ label: label ?? '', flag: String(i + 1) }))
      .filter((c) => c.label),
  );

  const clearAutoPlayTimer = () => {
    clearTimeout(autoPlayTimerId);
    autoPlayTimerId = undefined;
  };
  const getEventId = (): string => story.value.eventId;
  const isActiveIndex = (i: number): boolean => {
    const flg = elements.value[i]?.choice_flg ?? '0';
    return isNoChoice(flg) || flg === selectedChoice.value;
  };
  const getNextActiveIndex = (from: number): number => {
    for (let i = from + 1; i < elements.value.length; i++) if (isActiveIndex(i)) return i;
    return -1;
  };
  const getPreviousActiveIndex = (from: number): number => {
    for (let i = from - 1; i >= 0; i--) if (isActiveIndex(i)) return i;
    return -1;
  };

  // NOTE: 失敗は表示時にstageのmovieのfailedへ出るため、ここでは捨てる。
  const preloadMovies = (signal: AbortSignal) => {
    const eventId = getEventId();
    const movieTexts = [...new Set(elements.value.map((e) => e.movie_text).filter(Boolean))];
    for (const text of movieTexts) {
      resolver.resolve(assets.createStoryMovie(eventId, text)).then(
        (url) => {
          if (signal.aborted || url === null) return;
          movieUrls.value = [...movieUrls.value, url];
        },
        () => undefined,
      );
    }
  };

  const cancelPending = () => {
    frameController.abort();
    frameController = new AbortController();
    clearAutoPlayTimer();
    frameAudio.cancelVoice();
  };

  const scheduleAutoNext = () => {
    clearAutoPlayTimer();
    if (!isAutoPlay.value || isAutoPlaySuspended || choices.value.length) return;

    const nextIdx = getNextActiveIndex(currentIndex.value);
    if (nextIdx !== -1) prefetchFrame(nextIdx);

    autoPlayTimerId = setTimeout(() => {
      autoPlayTimerId = undefined;
      if (!isAutoPlay.value) return;
      if (nextIdx === -1) onReachEnd();
      else navigateTo(nextIdx);
    }, AUTO_PLAY_DELAY);
  };

  const triggerAutoPlayIfReady = () => {
    if (!isAutoPlay.value) return;
    if (framePhase.value.kind !== 'finished') return;
    if (frameAudio.isVoicePlaying()) return;
    scheduleAutoNext();
  };

  const loadResolvedFrame = (state: FrameState, el: NormalizedStoryElement): Promise<ResolvedFrame> =>
    resolveFrame({ state, el, eventId: getEventId(), resolveAsset: resolveFrameAsset });

  // NOTE: 失敗は表示時の再解決でframePhaseに出るため、ここでは捨てる。
  const prefetchFrame = (idx: number) => {
    const el = elements.value[idx];
    if (!el) return;
    loadResolvedFrame(getFrameStateAt(frames.value, idx), el).catch(() => undefined);
  };

  const presentFrame = async (idx: number, el: NormalizedStoryElement, signal: AbortSignal) => {
    const resolved = await loadResolvedFrame(getFrameStateAt(frames.value, idx), el);
    if (signal.aborted) return;
    stage.apply(resolved);

    // NOTE: sleepが失敗するのは中断されたときだけ。中断はこの後でsignalを見て止める。
    const hold = sleep(getFrameHoldMs(el.text), signal).catch(() => undefined);
    await Promise.all([hold, frameAudio.playFrame(resolved, idx, signal)]);
    if (signal.aborted) return;
    framePhase.value = { kind: 'finished' };
    scheduleAutoNext();
  };

  const navigateTo = (index: number) => {
    const el = elements.value[index];
    if (!el) return;
    cancelPending();
    currentIndex.value = index;
    framePhase.value = { kind: 'running' };
    const { signal } = frameController;
    // NOTE: 失敗したコマはscheduleAutoNextを呼ばないため、オート再生はこのコマで止まる。保存する設定のisAutoPlayは変えない。
    presentFrame(index, el, signal).catch((e: unknown) => {
      if (signal.aborted) return;
      framePhase.value = { kind: 'failed', message: toErrorMessage(e) };
    });
  };

  const goNext = () => {
    if (choices.value.length) return;
    const next = getNextActiveIndex(currentIndex.value);
    if (next === -1) return onReachEnd();
    navigateTo(next);
  };
  const goPrev = () => {
    const prev = getPreviousActiveIndex(currentIndex.value);
    if (prev !== -1) navigateTo(prev);
  };
  const replayCurrent = () => navigateTo(currentIndex.value);

  const selectChoice = (flag: string) => {
    selectedChoice.value = flag;
    const next = getNextActiveIndex(currentIndex.value);
    if (next === -1) return onReachEnd();
    navigateTo(next);
  };

  const toggleAutoPlay = () => {
    isAutoPlay.value = !isAutoPlay.value;
    if (!isAutoPlay.value) clearAutoPlayTimer();
    else triggerAutoPlayIfReady();
  };

  // NOTE: 解放するURLを今のstoryのeventIdで決めるため、呼び出し元はstoryを次の話に替える前に呼ぶ。
  const leaveEpisode = () => {
    cancelPending();
    episodeController.abort();
    episodeController = new AbortController();
    framePhase.value = { kind: 'idle' };
    movieUrls.value = [];
    frameAudio.stopAmbience();
    const eventId = getEventId();
    if (eventId) resolver.revokeEvent(eventId);
    stage.reset();
    currentIndex.value = 0;
    selectedChoice.value = '';
  };
  const prepareEpisode = () => {
    preloadMovies(episodeController.signal);
  };
  const enterEpisode = () => navigateTo(0);

  const setAutoPlaySuspended = (suspended: boolean) => {
    if (isAutoPlaySuspended === suspended) return;
    isAutoPlaySuspended = suspended;
    if (suspended) return clearAutoPlayTimer();
    triggerAutoPlayIfReady();
  };

  onScopeDispose(() => {
    cancelPending();
    episodeController.abort();
  });

  return reactive({
    currentIndex,
    framePhase,
    isAutoPlay,
    movieUrls,
    current,
    hasPrev,
    hasNext,
    choices,
    navigateTo,
    selectChoice,
    goNext,
    goPrev,
    replayCurrent,
    toggleAutoPlay,
    leaveEpisode,
    prepareEpisode,
    enterEpisode,
    setAutoPlaySuspended,
  });
};
