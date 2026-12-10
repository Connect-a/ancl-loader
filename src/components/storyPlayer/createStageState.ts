import { ref, shallowRef, computed, reactive } from 'vue';
import type { ResolvedFrame, StoryMovie } from '@/components/storyPlayer/playerTypes';
import {
  STORY_SLOT_COUNT,
  createDefaultSlot,
  createDefaultEmoticon,
  createDefaultMotion,
  type CharaSlot,
  type EmoticonInfo,
  type Motion,
} from '@/domain/playback/storyElement';
import { computeZoom, DEFAULT_ZOOM } from '@/components/storyPlayer/stageLayout';

export const createStageState = () => {
  const activeBgUrl = ref<string | null>(null);
  const isSceneBg = ref(false);
  const charaSlots = shallowRef<Array<CharaSlot>>(Array.from({ length: STORY_SLOT_COUNT }, createDefaultSlot));
  const emoticonSlots = shallowRef<Array<EmoticonInfo>>(Array.from({ length: STORY_SLOT_COUNT }, createDefaultEmoticon));
  const activeMovie = shallowRef<StoryMovie>({ kind: 'none' });
  const stageZoom = ref(DEFAULT_ZOOM);
  const bgMotion = shallowRef<Motion>(createDefaultMotion());
  const effectSeq = ref(0);

  const activeMovieUrl = computed(() => (activeMovie.value.kind === 'ready' ? activeMovie.value.url : null));
  const hasMovie = computed(() => activeMovie.value.kind === 'ready');

  const apply = (frame: ResolvedFrame) => {
    activeBgUrl.value = frame.bgUrl;
    isSceneBg.value = frame.isSceneBg;
    activeMovie.value = frame.movie;
    charaSlots.value = frame.charaSlots;
    emoticonSlots.value = frame.emoticonSlots;
    stageZoom.value = computeZoom(frame.zoom);
    bgMotion.value = frame.bgMotion;
    effectSeq.value += 1;
  };

  const reset = () => {
    activeBgUrl.value = null;
    isSceneBg.value = false;
    charaSlots.value = Array.from({ length: STORY_SLOT_COUNT }, createDefaultSlot);
    emoticonSlots.value = Array.from({ length: STORY_SLOT_COUNT }, createDefaultEmoticon);
    activeMovie.value = { kind: 'none' };
    stageZoom.value = DEFAULT_ZOOM;
    bgMotion.value = createDefaultMotion();
  };

  return reactive({
    activeBgUrl,
    isSceneBg,
    charaSlots,
    emoticonSlots,
    activeMovie,
    activeMovieUrl,
    hasMovie,
    stageZoom,
    bgMotion,
    effectSeq,
    apply,
    reset,
  });
};

export type StageApi = ReturnType<typeof createStageState>;
