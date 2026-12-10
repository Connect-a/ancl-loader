<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import type { Unzipper } from '@/utils/zipReader';
import { LatestBlobUrl } from '@/utils/blobUrlRegistry';
import { toErrorMessage } from '@/utils/errorUtils';
import type { ZipAsmrChapter } from '@/domain/playback/entryManifest';

const props = defineProps<{
  zip: Unzipper;
  chapter: ZipAsmrChapter;
}>();

const audioBlobUrl = new LatestBlobUrl();
const imageBlobUrl = new LatestBlobUrl();

const audioUrl = ref('');
const imageUrl = ref('');
const isLoading = ref(true);
const error = ref('');

const loadChapter = async () => {
  const { zip, chapter } = props;
  try {
    const [audio, image] = await Promise.all([
      audioBlobUrl.replace(zip.readFileAsBlobAsync(chapter.audioPath)),
      chapter.imagePath ? imageBlobUrl.replace(zip.readFileAsBlobAsync(chapter.imagePath)) : null,
    ]);
    audioUrl.value = audio ?? '';
    imageUrl.value = image ?? '';
  } catch (e: unknown) {
    error.value = `チャプター読み込みエラー: ${toErrorMessage(e)}`;
  } finally {
    isLoading.value = false;
  }
};

void loadChapter();
onBeforeUnmount(() => {
  audioBlobUrl.revoke();
  imageBlobUrl.revoke();
});
</script>

<template>
  <v-progress-circular v-if="isLoading" indeterminate class="d-block mx-auto my-4" />
  <v-alert v-if="error" type="error" class="mt-2">{{ error }}</v-alert>
  <img v-if="imageUrl" :src="imageUrl" class="chapter-image d-block w-100 rounded-sm mb-2" alt="" />
  <audio v-if="audioUrl" :src="audioUrl" controls autoplay class="w-100" />
</template>

<style scoped>
@layer app-components {
  .chapter-image {
    max-height: 300px;
    object-fit: contain;
  }
}
</style>
