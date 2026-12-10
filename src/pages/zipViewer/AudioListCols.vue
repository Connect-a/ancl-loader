<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowReactive, shallowRef, useTemplateRef, type ComponentPublicInstance } from 'vue';
import { mdiChevronLeft, mdiChevronRight, mdiPlus } from '@mdi/js';
import type { Unzipper } from '@/utils/zipReader';
import { BlobUrlRegistry, LatestBlobUrl } from '@/utils/blobUrlRegistry';
import AudioContainer from './AudioContainer.vue';
import type { MediaFile } from '@/pages/zipViewer/useRangePlayback';
import { getNextOption, getPrevOption, resolveOptionStepper, isKeyOwnedByControl, type OptionStepper } from '@/utils/keyboardControl';
import { IMAGE_SUFFIX_BY_VOICE_FILE } from '@/domain/game/charaCatalog';
import { findZipRootDir, getCharaImagePath } from '@/repository/home/zipLayout';
import { AUDIO_EXT } from '@/repository/gameServer/assetUrls';
import { ignoreAbortError } from '@/utils/errorUtils';

type AudioContainerHandle = InstanceType<typeof AudioContainer>;

const props = defineProps<{
  zip: Unzipper;
  fileNames: Array<string>;
  volume: number;
  audioTextMap: ReadonlyMap<string, string>;
}>();

const audioSampleRef = useTemplateRef<HTMLAudioElement>('audioSample');
const containers = new Map<string, AudioContainerHandle>();
const messageImageUrls = new BlobUrlRegistry();
const sampleUrl = new LatestBlobUrl();
const sampleSrc = ref('');
const listPlayback = shallowRef<AbortController | null>(null);
const selectedAudio = ref('');
const audioStack = shallowRef<ReadonlyArray<MediaFile>>([]);
const messageImageMap = shallowReactive(new Map<string, string>());
let isUnmounted = false;

const audioFileNames = computed(() => props.fileNames.filter((x) => x.endsWith(AUDIO_EXT)).sort());
const isListPlaying = computed(() => listPlayback.value !== null);
const selectedAudioFile = computed(() => selectedAudio.value.split('/').at(-1) ?? '');
const selectedAudioText = computed(() => props.audioTextMap.get(selectedAudio.value) ?? props.audioTextMap.get(selectedAudioFile.value) ?? '');
const selectedMessageImageUrl = computed(() => messageImageMap.get(selectedAudioFile.value));

const setContainer = (name: string, instance: Element | ComponentPublicInstance | null) => {
  if (instance) containers.set(name, instance as AudioContainerHandle);
  else containers.delete(name);
};

const selectAudio = async () => {
  const url = await sampleUrl.replace(props.zip.readFileAsBlobAsync(selectedAudio.value));
  if (url) sampleSrc.value = url;
};

const stepAudio = async (getSteppedOption: OptionStepper) => {
  const next = getSteppedOption(audioFileNames.value, selectedAudio.value);
  if (next === selectedAudio.value) return;
  selectedAudio.value = next;
  await selectAudio();
};

const addAudio = async () => {
  const name = selectedAudio.value;
  const blob = await props.zip.readFileAsBlobAsync(name);
  audioStack.value = [...audioStack.value, { name, blob }];
};

const removeAudio = (name: string) => {
  audioStack.value = audioStack.value.filter((x) => x.name !== name);
};

const getStackedContainers = (): Array<AudioContainerHandle> =>
  audioStack.value.flatMap((x) => {
    const container = containers.get(x.name);
    return container ? [container] : [];
  });

const playAudioList = async () => {
  const controller = new AbortController();
  listPlayback.value = controller;
  try {
    for (const container of getStackedContainers()) {
      if (controller.signal.aborted) break;
      await container.playUntilRangeEnd(controller.signal);
    }
  } finally {
    if (listPlayback.value === controller) listPlayback.value = null;
  }
};

const stopAudioList = () => {
  listPlayback.value?.abort();
  listPlayback.value = null;
  for (const container of getStackedContainers()) container.pause();
};

const toggleAudioList = () => {
  if (isListPlaying.value) {
    stopAudioList();
    return;
  }
  void playAudioList();
};

const togglePlaySelectedAudio = () => {
  const audio = audioSampleRef.value;
  if (!audio) return;
  if (audio.paused) audio.play().catch(ignoreAbortError);
  else audio.pause();
};

const onCardKeydown = (e: KeyboardEvent) => {
  const getSteppedOption = resolveOptionStepper(e.key);
  const isPlayToggle = e.key === ' ';
  if (!getSteppedOption && !isPlayToggle) return;
  if (isKeyOwnedByControl(e)) return;
  e.preventDefault();
  if (getSteppedOption) {
    void stepAudio(getSteppedOption);
    return;
  }
  togglePlaySelectedAudio();
};

const loadMessageImages = async () => {
  const rootDir = findZipRootDir(props.zip.fileNames);
  await Promise.all(
    [...IMAGE_SUFFIX_BY_VOICE_FILE].map(async ([voiceFile, imageFile]) => {
      const path = `${rootDir}${getCharaImagePath(imageFile)}`;
      if (!props.zip.has(path)) return;
      const blob = await props.zip.readFileAsBlobAsync(path);
      if (isUnmounted) return;
      messageImageMap.set(voiceFile, messageImageUrls.create(blob));
    }),
  );
};

void loadMessageImages();
onBeforeUnmount(() => {
  isUnmounted = true;
  listPlayback.value?.abort();
  messageImageUrls.revokeAll();
  sampleUrl.revoke();
});
</script>

<template>
  <v-col cols="3">
    <v-card v-show="audioFileNames.length" color="panel" density="compact" tabindex="-1" @keydown="onCardKeydown">
      <v-card-title class="d-flex"
        ><span>◆音声</span>
        <v-spacer></v-spacer>
        <v-btn-group variant="outlined" density="compact">
          <v-btn :icon="mdiChevronLeft" @click="stepAudio(getPrevOption)" title="前へ" />
          <v-btn :icon="mdiChevronRight" @click="stepAudio(getNextOption)" title="次へ" /> </v-btn-group
      ></v-card-title>
      <v-card-text>
        <select v-model="selectedAudio" aria-label="音声" @change="selectAudio">
          <option v-for="audio in audioFileNames" :value="audio" :key="audio">
            {{ audio }}
          </option>
        </select>
        <p>{{ selectedAudioText }}</p>
        <img v-if="selectedMessageImageUrl" :src="selectedMessageImageUrl" class="w-100" alt="メッセージ" />
        <audio ref="audioSample" :src="sampleSrc" autoplay controls :volume="props.volume" class="w-100" />
      </v-card-text>
      <v-card-actions>
        <v-btn v-show="audioStack.length > 0" size="small" variant="outlined" @click="toggleAudioList" class="mx-2">
          {{ isListPlaying ? '停止' : '初めから再生' }}
        </v-btn>
        <v-spacer />
        <v-btn size="x-small" v-show="selectedAudio" :icon="mdiPlus" title="並べて再生する一覧に追加" @click="addAudio" variant="outlined" />
      </v-card-actions>
    </v-card>
  </v-col>
  <v-col cols="3" v-for="media in audioStack" :key="media.name">
    <AudioContainer
      :ref="(instance) => setContainer(media.name, instance)"
      :volume="props.volume"
      :media="media"
      @clickCloseBtn="removeAudio(media.name)"
    />
  </v-col>
</template>
