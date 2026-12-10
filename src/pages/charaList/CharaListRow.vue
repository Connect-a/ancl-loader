<script setup lang="ts">
import { mdiPlay } from '@mdi/js';
import { computed } from 'vue';
import DownloadButton from '@/components/DownloadButton.vue';
import StoryLineList from '@/components/StoryLineList.vue';
import type { DownloadRequest } from '@/domain/download/downloadPlan';
import type { CharaRow } from '@/domain/listing/listRows';
import { CHARA_ICON_IMAGE, charaImage } from '@/repository/gameServer/assetUrls';
import CharaBattleAttributes from './CharaBattleAttributes.vue';

const props = defineProps<{
  chara: CharaRow;
  isBattleIconsVisible: boolean;
  isPlayable: boolean;
}>();

const emit = defineEmits<{
  play: [charaId: string];
}>();

const detailLink = computed(() => ({ query: { chara: props.chara.id } }));
const downloadRequest = computed((): DownloadRequest => ({ kind: 'chara', id: props.chara.id }));
const imageUrl = computed(() => charaImage.getWebUrl(props.chara.id, CHARA_ICON_IMAGE));
</script>

<template>
  <v-list-item>
    <template #title>
      <CharaBattleAttributes v-if="isBattleIconsVisible" :chara="chara" />
      <router-link :to="detailLink" replace class="text-link text-decoration-underline">{{ chara.name }}</router-link>
      <span> : {{ chara.id }}</span>
    </template>
    <template #prepend>
      <v-btn :to="detailLink" replace size="100" rounded="sm" class="mx-2">
        <img :src="imageUrl" :alt="chara.name" width="100" height="100" loading="lazy" class="object-cover d-block flex-shrink-0 rounded-sm" />
      </v-btn>
    </template>
    <div class="d-flex align-center ga-2">
      <v-list-item-subtitle class="d-flex">
        <StoryLineList :stories="chara.stories" />
      </v-list-item-subtitle>
      <v-btn v-if="isPlayable" :prepend-icon="mdiPlay" color="blue" variant="outlined" size="small" @click="emit('play', chara.id)">再生</v-btn>
    </div>
    <template #append>
      <div class="pa-4">
        <p v-if="chara.player === null">(未所持)</p>
        <DownloadButton :request="downloadRequest" is-saved-state-visible />
      </div>
    </template>
  </v-list-item>
</template>
