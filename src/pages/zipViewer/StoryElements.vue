<script setup lang="ts">
import { ref, type CSSProperties, type ComponentPublicInstance, computed, watch, onMounted, onBeforeUnmount, useTemplateRef, shallowRef } from 'vue';
import {
  mdiDockWindow,
  mdiWindowClose,
  mdiDrag,
  mdiFormatSize,
  mdiOpacity,
  mdiThemeLightDark,
  mdiContentSave,
  mdiChevronLeft,
  mdiChevronRight,
  mdiCog,
} from '@mdi/js';
import type { StoryElement } from '@/repository/gameData/gameTypes';
import { getNextOption, getPrevOption, resolveOptionStepper, isKeyOwnedByControl, type OptionStepper } from '@/utils/keyboardControl';
import type { Unzipper } from '@/utils/zipReader';
import { LatestBlobUrl } from '@/utils/blobUrlRegistry';
import { getStoryVoicePath, isStorySourcePath, parseStorySourcePath } from '@/repository/home/zipLayout';
import type { ZipViewerCardTheme } from '@/repository/playerSettings';
import { decodeRawStoryElements, getStoryVoiceText, normalizeElements } from '@/domain/playback/storyElement';
import { usePlayerSettingsStore } from '@/store/settingsStore';

type CardPosition = { left: string; top: string };

const NEXT_THEME: Record<ZipViewerCardTheme, ZipViewerCardTheme> = { dark: 'light', light: 'dark' };
const FLOATING_Z_INDEX = 1000;

const props = defineProps<{
  zip: Unzipper;
  fileNames: Array<string>;
  volume: number;
}>();

const playerSettings = usePlayerSettingsStore();

const cardRef = useTemplateRef<ComponentPublicInstance>('card');
const voiceUrl = new LatestBlobUrl();
const voiceSrc = ref('');
const target = ref('');
const elements = shallowRef<ReadonlyArray<StoryElement>>([]);
const element = shallowRef<StoryElement | null>(null);
const fontSize = ref(1);
const theme = ref<ZipViewerCardTheme>('dark');
const opacity = ref(1);
const isFloating = ref(false);
const isControlVisible = ref(false);
const cardPosition = ref<CardPosition>({ left: '0', top: '64px' });
const cardSize = ref({ width: 'initial', height: 'initial' });
let dragOffset = { x: 0, y: 0 };

const resizeObserver = new ResizeObserver((entries) => {
  for (const entry of entries) {
    if (entry.target instanceof HTMLElement) cardSize.value = { width: entry.target.style.width, height: entry.target.style.height };
  }
});

const cardStyle = computed((): CSSProperties => ({
  ...cardSize.value,
  ...cardPosition.value,
  position: isFloating.value ? 'fixed' : 'initial',
  zIndex: isFloating.value ? FLOATING_Z_INDEX : 0,
  resize: 'horizontal',
  opacity: opacity.value,
}));
const storySourceFileNames = computed(() => props.fileNames.filter(isStorySourcePath));
const speakerLabel = computed(() => {
  const speaker = element.value?.speaker;
  if (!speaker) return '-';
  return `【${speaker}】`;
});

const getCard = (): HTMLElement | null => cardRef.value?.$el ?? null;

const saveStyle = () => {
  playerSettings.zipViewerCardStyle = {
    fontSize: fontSize.value,
    theme: theme.value,
    width: cardSize.value.width,
    opacity: opacity.value,
  };
};

const loadStyle = async () => {
  await playerSettings.waitUntilReady();
  const style = playerSettings.zipViewerCardStyle;
  fontSize.value = style.fontSize;
  theme.value = style.theme;
  cardSize.value = { ...cardSize.value, width: style.width };
  opacity.value = style.opacity;
};

const resetStory = () => {
  target.value = '';
  elements.value = [];
  element.value = null;
  voiceUrl.revoke();
  voiceSrc.value = '';
};

const setStoryElements = async () => {
  const selected = target.value;
  elements.value = [];
  element.value = null;
  const loaded = decodeRawStoryElements(await props.zip.readFileAsJsonAsync<unknown>(selected));
  if (target.value !== selected || !loaded) return;
  elements.value = normalizeElements(loaded);
};

const changeStoryElement = async () => {
  const el = element.value;
  if (!el) return;
  const text = getStoryVoiceText(el);
  const location = parseStorySourcePath(target.value);
  if (!text || !location) return;
  const path = getStoryVoicePath(location, text);
  if (!props.zip.has(path)) return;
  const url = await voiceUrl.replace(props.zip.readFileAsBlobAsync(path));
  if (url) voiceSrc.value = url;
};

const stepStoryElement = async (getSteppedOption: OptionStepper) => {
  const next = getSteppedOption<StoryElement | null>(elements.value, element.value);
  if (next === element.value) return;
  element.value = next;
  await changeStoryElement();
};
const onCardKeydown = (e: KeyboardEvent) => {
  const getSteppedOption = resolveOptionStepper(e.key);
  if (!getSteppedOption || isKeyOwnedByControl(e)) return;
  e.preventDefault();
  void stepStoryElement(getSteppedOption);
};

const floatCard = () => {
  const card = getCard();
  if (!card) return;
  const rect = card.getBoundingClientRect();
  isFloating.value = true;
  cardPosition.value = { left: `${rect.x}px`, top: `${rect.y}px` };
};
const dockCard = () => {
  isFloating.value = false;
};
const moveCardTo = (e: DragEvent) => {
  cardPosition.value = { left: `${e.clientX - dragOffset.x}px`, top: `${e.clientY - dragOffset.y}px` };
};
const onDragStart = (e: DragEvent) => {
  const card = getCard();
  if (!card) return;
  const rect = card.getBoundingClientRect();
  dragOffset = { x: e.clientX - rect.x, y: e.clientY - rect.y };
  moveCardTo(e);
};
const onDrag = (e: DragEvent) => {
  // NOTE: ドラッグの終わりに座標0のdragが届くため、それは位置に使わない。
  if (e.clientX === 0 && e.clientY === 0) return;
  moveCardTo(e);
};
const toggleTheme = () => {
  theme.value = NEXT_THEME[theme.value];
};
const toggleControl = () => {
  isControlVisible.value = !isControlVisible.value;
};

watch(() => props.zip, resetStory);

onMounted(() => {
  const card = getCard();
  if (card) resizeObserver.observe(card);
  void loadStyle();
});

onBeforeUnmount(() => {
  resizeObserver.disconnect();
  voiceUrl.revoke();
});
</script>

<template>
  <div v-show="isFloating" class="floating-placeholder">
    <v-btn variant="outlined" class="mb-2" @click="dockCard">ポジションのリセット</v-btn>
  </div>
  <v-card ref="card" tabindex="-1" @keydown="onCardKeydown" :style="cardStyle" :theme="theme">
    <v-card-title class="d-flex">
      <v-icon
        v-show="isFloating"
        :icon="mdiDrag"
        draggable="true"
        @dragstart="onDragStart"
        @drag="onDrag"
        class="cursor-move"
        title="ドラッグで動かす"
      />
      <span v-show="!isFloating">◆ストーリー</span>
      <v-spacer></v-spacer>
      <v-btn :icon="mdiCog" @click="toggleControl" density="compact" title="設定" />
      <v-btn :icon="mdiContentSave" @click="saveStyle" density="compact" title="スタイルの保存" />
      <v-btn :icon="mdiThemeLightDark" @click="toggleTheme" density="compact" title="明暗の切り替え" />
      <v-btn :icon="mdiDockWindow" @click="floatCard" v-show="!isFloating" density="compact" title="浮かす" />
      <v-btn :icon="mdiWindowClose" @click="dockCard" v-show="isFloating" density="compact" title="元の位置に戻す" />
      <v-btn-group variant="outlined" density="compact" v-show="target">
        <v-btn :icon="mdiChevronLeft" @click="stepStoryElement(getPrevOption)" title="前へ" />
        <v-btn :icon="mdiChevronRight" @click="stepStoryElement(getNextOption)" title="次へ" />
      </v-btn-group>
    </v-card-title>
    <v-card-text class="story-body">
      <div v-show="target" :style="{ fontSize: `${fontSize}em` }">
        <p class="my-2">
          <span class="story-speaker">{{ speakerLabel }}</span>
        </p>
        <p class="story-text my-2">
          {{ element?.text }}
        </p>
        <p v-show="element?.choice1">＞{{ element?.choice1 }}</p>
        <p v-show="element?.choice2">＞{{ element?.choice2 }}</p>
        <p v-show="element?.choice3">＞{{ element?.choice3 }}</p>
      </div>
      <select v-model="target" aria-label="ストーリー" @change="setStoryElements" class="mx-1">
        <option v-for="title in storySourceFileNames" :value="title" :key="title">
          {{ title }}
        </option>
      </select>
      <select v-show="target" v-model="element" aria-label="セリフ" @change="changeStoryElement" class="mx-1">
        <option v-for="(item, i) in elements" :value="item" :key="i">
          {{ item.text }}
        </option>
      </select>
      <div v-show="isControlVisible">
        <audio :src="voiceSrc" :volume="props.volume" autoplay controls></audio>
        <v-slider v-model="fontSize" :prepend-icon="mdiFormatSize" min="0.05" max="3" step="0.01" />
        <v-slider v-model="opacity" :prepend-icon="mdiOpacity" min="0.05" max="1" step="0.01" />
      </div>
    </v-card-text>
  </v-card>
</template>

<style scoped>
@layer app-components {
  .floating-placeholder {
    min-height: 400px;
  }
  .story-body {
    line-height: normal;
  }
  .story-speaker {
    line-height: 1;
  }
  .story-text {
    min-height: 3rem;
  }
}
</style>
