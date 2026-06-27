<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { VDialog } from 'vuetify/components';
import { mdiArrowLeft, mdiClose, mdiHeart, mdiPlay } from '@mdi/js';
import StoryPlayer from '@/components/storyPlayer/StoryPlayer.vue';
import AsmrPlayer from '@/components/entryPlayer/AsmrPlayer.vue';
import { useEntrySession, type EntryListItem } from '@/components/entryPlayer/useEntrySession';
import type { HomeZipEntry } from '@/repository/home/homeDirectory';
import { useHomeDirStore } from '@/store/homeDirStore';

const props = defineProps<{
  entry: HomeZipEntry | null;
  isDialog?: boolean;
}>();
const emit = defineEmits<{ close: [] }>();

const home = useHomeDirStore();
const { zip, content, items, isLoading, error, thumbnails, open, clear } = useEntrySession();
const selectedKey = ref('');

const manifest = computed(() => {
  if (content.value?.kind !== 'story') return null;
  return content.value.manifest;
});
const selectedChapter = computed(() => {
  if (content.value?.kind !== 'asmr') return null;
  return content.value.chapters.find((c) => c.audioPath === selectedKey.value) ?? null;
});
const playingSourcePath = computed(() => manifest.value?.episodes.find((e) => e.folderName === selectedKey.value)?.sourcePath ?? '');
const isStoryPlaying = computed(() => playingSourcePath.value !== '');
const title = computed(() => manifest.value?.name || props.entry?.displayName || '');
const cardTitle = computed(() => title.value || '再生');
const isEmpty = computed(() => content.value !== null && !items.value.length);
const emptyMessage = computed(() => {
  if (content.value?.kind === 'asmr') return 'チャプターが見つかりません。';
  return '再生できるストーリーが見つかりません。';
});
const frameAttrs = computed(() => {
  if (!props.isDialog) return {};
  return { modelValue: props.entry !== null, maxWidth: 900, scrollable: true, 'onUpdate:modelValue': closeWhenHidden };
});

const close = () => emit('close');
const closeWhenHidden = (isVisible: boolean) => {
  if (!isVisible) close();
};
const onItemClick = (item: EntryListItem) => {
  if (item.isPlayable) selectedKey.value = item.key;
};
const stopStory = () => {
  selectedKey.value = '';
};

watch(
  () => props.entry,
  (entry) => {
    selectedKey.value = '';
    if (!entry) {
      clear();
      return;
    }
    void open(entry);
  },
  { immediate: true },
);
</script>

<template>
  <component :is="isDialog ? VDialog : 'div'" v-if="isDialog || entry" v-bind="frameAttrs">
    <v-btn v-if="!isDialog" :prepend-icon="mdiArrowLeft" variant="text" size="small" class="mb-2" @click="close">一覧に戻る</v-btn>
    <v-card :color="isDialog ? undefined : 'panel'" :density="isDialog ? undefined : 'compact'">
      <v-card-title v-if="isDialog || title" class="d-flex align-center">
        <span>{{ cardTitle }}</span>
        <v-spacer />
        <v-btn v-if="isDialog" :icon="mdiClose" variant="text" size="small" @click="close" />
      </v-card-title>
      <v-card-text>
        <v-progress-circular v-if="isLoading" indeterminate class="d-block mx-auto my-4" />
        <v-list v-if="items.length" density="compact">
          <v-list-item
            v-for="item in items"
            :key="item.key"
            :active="item.key === selectedKey"
            :disabled="!item.isPlayable"
            @click="onItemClick(item)"
          >
            <template #prepend>
              <img v-if="thumbnails.has(item.key)" :src="thumbnails.get(item.key)" width="80" loading="lazy" class="thumb-16x9 rounded me-3" alt="" />
              <v-icon v-if="!thumbnails.has(item.key)" :icon="mdiPlay" :color="item.isPlayable ? 'primary' : 'grey'" />
            </template>
            <template #title>
              <span>{{ item.title }}</span>
              <v-icon v-if="item.isLoveScene" :icon="mdiHeart" size="x-small" color="pink" class="ms-1" />
            </template>
          </v-list-item>
        </v-list>
        <v-alert v-if="isEmpty" type="info">{{ emptyMessage }}</v-alert>
        <v-alert v-if="error" type="error" class="mt-2">{{ error }}</v-alert>
        <AsmrPlayer v-if="zip && selectedChapter" :key="selectedChapter.audioPath" :zip="zip" :chapter="selectedChapter" />
      </v-card-text>
    </v-card>
  </component>

  <!-- NOTE: EscはStoryPlayerが扱うため、persistentにする。 -->
  <v-dialog :model-value="isStoryPlaying" fullscreen persistent no-click-animation>
    <StoryPlayer
      v-if="zip && manifest && isStoryPlaying"
      :key="playingSourcePath"
      :entry-zip="zip"
      :shared-source="home.sharedSource"
      :chara-handle-map="home.charaHandleMap"
      :manifest="manifest"
      :source-path="playingSourcePath"
      :thumbnails="thumbnails"
      @close="stopStory"
    />
  </v-dialog>
</template>
