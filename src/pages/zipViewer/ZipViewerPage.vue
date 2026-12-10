<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowReactive, shallowRef } from 'vue';
import { mdiVolumeHigh, mdiArrowExpand, mdiCheckerboard, mdiChevronLeft, mdiChevronRight, mdiFolderZipOutline } from '@mdi/js';
import { Unzipper } from '@/utils/zipReader';
import { LatestBlobUrl } from '@/utils/blobUrlRegistry';
import { toErrorMessage } from '@/utils/errorUtils';
import { decodeRawStoryElements, getStoryVoiceText, normalizeElements } from '@/domain/playback/storyElement';
import {
  findEntryMetaPath,
  getCharaVoiceFile,
  getStoryVoicePath,
  isStorySourcePath,
  parseStorySourcePath,
  type CharaZipMeta,
} from '@/repository/home/zipLayout';
import { MESSAGE_VOICE_FILES } from '@/domain/game/charaCatalog';
import { usePlayerSettingsStore } from '@/store/settingsStore';
import VideoContainer from './VideoContainer.vue';
import type { MediaFile } from '@/pages/zipViewer/useRangePlayback';
import SkeletonListCols from './SkeletonListCols.vue';
import AudioListCols from './AudioListCols.vue';
import StoryElements from './StoryElements.vue';
import { getNextOption, getPrevOption, resolveOptionStepper, isKeyOwnedByControl, type OptionStepper } from '@/utils/keyboardControl';

type CharaMetaJson = Partial<Pick<CharaZipMeta, 'msg' | 'voiceTextMap'>>;

const MOVIE_EXT = '.mp4';
const IMAGE_EXTS = ['.png', '.jpg'];

const playerSettings = usePlayerSettingsStore();

const zip = shallowRef<Unzipper | null>(null);
const zipFile = ref<File | File[]>([]);
const zipGeneration = ref(0);
const isLoading = ref(false);
const audioTextMap = shallowReactive(new Map<string, string>());
const movieStack = shallowRef<ReadonlyArray<MediaFile>>([]);
const expandedMovieNames = shallowRef<ReadonlySet<string>>(new Set());
const selectedImage = ref('');
const isImageExpanded = ref(false);
const isCheckerVisible = ref(true);
const imageUrl = new LatestBlobUrl();
const imageSrc = ref('');

const fileNames = computed(() => zip.value?.fileNames.toSorted() ?? []);
const movieFileNames = computed(() => fileNames.value.filter((x) => x.endsWith(MOVIE_EXT)));
const movieOptions = computed(() => movieFileNames.value.map((name) => ({ name, label: name.split('/').findLast((x) => x) })));
const imageFileNames = computed(() => fileNames.value.filter((x) => IMAGE_EXTS.some((ext) => x.endsWith(ext))));
const stackedMovieNames = computed(() => new Set(movieStack.value.map((x) => x.name)));
const hasStorySource = computed(() => fileNames.value.some(isStorySourcePath));

const replaceZip = (next: Unzipper | null) => {
  zip.value = next;
  zipGeneration.value += 1;
  selectedImage.value = '';
  movieStack.value = [];
  expandedMovieNames.value = new Set();
  audioTextMap.clear();
  imageUrl.revoke();
  imageSrc.value = '';
};

const readAllFiles = async (file: File) => {
  const newZip = await Unzipper.open(file);
  replaceZip(newZip);
  for (const path of newZip.fileNames) {
    const location = parseStorySourcePath(path);
    if (!location) continue;
    const source = decodeRawStoryElements(await newZip.readFileAsJsonAsync<unknown>(path));
    if (!source) continue;
    for (const t of normalizeElements(source)) {
      const vo = getStoryVoiceText(t);
      if (!vo) continue;
      audioTextMap.set(getStoryVoicePath(location, vo), t.text);
    }
  }

  const metaPath = findEntryMetaPath(newZip.fileNames);
  if (!metaPath) return;
  const meta = await newZip.readFileAsJsonAsync<CharaMetaJson>(metaPath);
  const msg = meta.msg;
  if (msg) {
    for (const [key, filename] of MESSAGE_VOICE_FILES) audioTextMap.set(filename, msg[key] ?? '');
  }
  for (const [voiceId, text] of Object.entries(meta.voiceTextMap ?? {})) {
    audioTextMap.set(getCharaVoiceFile(voiceId), text);
  }
};

const selectImage = async () => {
  if (!zip.value) return;
  const url = await imageUrl.replace(zip.value.readFileAsBlobAsync(selectedImage.value));
  if (url) imageSrc.value = url;
};
const stepImage = async (getSteppedOption: OptionStepper) => {
  const next = getSteppedOption(imageFileNames.value, selectedImage.value);
  if (next === selectedImage.value) return;
  selectedImage.value = next;
  await selectImage();
};
const onImageCardKeydown = (e: KeyboardEvent) => {
  const getSteppedOption = resolveOptionStepper(e.key);
  if (!getSteppedOption || isKeyOwnedByControl(e)) return;
  e.preventDefault();
  void stepImage(getSteppedOption);
};
const readMovies = async (names: ReadonlyArray<string>): Promise<Array<MediaFile>> => {
  const source = zip.value;
  if (!source) return [];
  return Promise.all(names.map(async (name) => ({ name, blob: await source.readFileAsBlobAsync(name) })));
};
const addMovie = async (name: string) => {
  const added = await readMovies([name]);
  movieStack.value = [...movieStack.value, ...added];
};
const showAllMovies = async () => {
  movieStack.value = [];
  movieStack.value = await readMovies(movieFileNames.value);
};
const removeMovie = (name: string) => {
  movieStack.value = movieStack.value.filter((x) => x.name !== name);
};
const clearMovies = () => {
  movieStack.value = [];
};
const toggleMovie = async (name: string) => {
  if (stackedMovieNames.value.has(name)) {
    removeMovie(name);
    return;
  }
  await addMovie(name);
};
const toggleMovieExpand = (name: string) => {
  const next = new Set(expandedMovieNames.value);
  if (!next.delete(name)) next.add(name);
  expandedMovieNames.value = next;
};
const expandAllMovies = () => {
  expandedMovieNames.value = new Set(movieFileNames.value);
};
const collapseAllMovies = () => {
  expandedMovieNames.value = new Set();
};
const clearImage = () => {
  selectedImage.value = '';
};

const clearZip = () => {
  replaceZip(null);
  zipFile.value = [];
};

const loadZipFile = async (files: File | File[] | null | undefined) => {
  const file = Array.isArray(files) ? files[0] : files;
  if (!file || !file.name.toLowerCase().endsWith('.zip')) return;
  isLoading.value = true;
  try {
    await readAllFiles(file);
  } catch (e: unknown) {
    console.error(e);
    alert(`ZIPを読み込めませんでした。${toErrorMessage(e)}`);
  } finally {
    isLoading.value = false;
  }
};

onBeforeUnmount(() => imageUrl.revoke());
</script>

<template>
  <v-container>
    <v-row density="compact">
      <v-col>
        <v-expansion-panels>
          <v-expansion-panel title="機能">
            <v-expansion-panel-text>
              <ul>
                <li>音声の再生</li>
                <li>SDアニメーション再生</li>
                <li>画像の表示</li>
                <li>ストーリーの簡易再生</li>
              </ul>
            </v-expansion-panel-text>
          </v-expansion-panel>
        </v-expansion-panels>
        <v-slider
          v-model="playerSettings.zipViewerVolume"
          :prepend-icon="mdiVolumeHigh"
          density="default"
          class="mt-2"
          :min="0"
          :max="1"
          :step="0.01"
        />
      </v-col>
      <v-col>
        <v-file-upload
          v-model="zipFile"
          filter-by-type=".zip"
          :icon="mdiFolderZipOutline"
          title="ここにzipをドロップ"
          browse-text="ファイルを選択"
          density="compact"
          :loading="isLoading"
          @update:model-value="loadZipFile"
        />
        <v-btn class="mt-2" size="small" variant="outlined" @click="clearZip">読み込み結果のクリア</v-btn>
      </v-col>
    </v-row>
    <v-row density="compact">
      <SkeletonListCols v-if="zip" :key="zipGeneration" :zip="zip" :file-names="fileNames" />
    </v-row>
    <v-row density="compact">
      <AudioListCols
        v-if="zip"
        :key="zipGeneration"
        :zip="zip"
        :file-names="fileNames"
        :volume="playerSettings.zipViewerVolume"
        :audio-text-map="audioTextMap"
      />
    </v-row>
    <v-row density="compact">
      <v-col cols="3">
        <v-card v-show="imageFileNames.length" color="panel" density="compact" tabindex="-1" @keydown="onImageCardKeydown">
          <v-card-title class="d-flex">
            <span>◆画像</span>
            <v-spacer></v-spacer>
            <v-btn-group variant="outlined" density="compact">
              <v-btn :icon="mdiChevronLeft" @click="stepImage(getPrevOption)" title="前へ" />
              <v-btn :icon="mdiChevronRight" @click="stepImage(getNextOption)" title="次へ" />
            </v-btn-group>
          </v-card-title>
          <v-card-text>
            <select v-model="selectedImage" aria-label="画像" @change="selectImage">
              <option v-for="image in imageFileNames" :value="image" :key="image">
                {{ image }}
              </option>
            </select>
          </v-card-text>
          <v-card-actions>
            <v-btn size="x-small" variant="outlined" @click="clearImage">クリア</v-btn>
            <v-btn
              size="x-small"
              :variant="isImageExpanded ? 'plain' : 'outlined'"
              :icon="mdiArrowExpand"
              title="広げる"
              @click="isImageExpanded = !isImageExpanded"
            />
            <v-btn
              size="x-small"
              :variant="isCheckerVisible ? 'plain' : 'outlined'"
              :icon="mdiCheckerboard"
              title="市松模様の背景"
              @click="isCheckerVisible = !isCheckerVisible"
            />
            <v-spacer></v-spacer>
          </v-card-actions>
        </v-card>
      </v-col>
      <v-col cols="9" v-show="selectedImage" class="ms-auto">
        <img
          :src="imageSrc"
          alt="画像サンプル"
          :class="{ 'w-100': isImageExpanded, 'preview-clamped': !isImageExpanded, 'checker-bg': isCheckerVisible }"
        />
      </v-col>
    </v-row>

    <v-row v-show="movieFileNames.length" density="compact">
      <v-col>
        <v-card title="◆動画" color="panel" density="compact" tabindex="-1">
          <v-card-text class="px-8 pt-4 pb-8">
            <div class="d-flex flex-wrap ga-6">
              <v-btn
                v-for="movie in movieOptions"
                :key="movie.name"
                :color="stackedMovieNames.has(movie.name) ? 'green' : 'grey'"
                @click="toggleMovie(movie.name)"
              >
                {{ movie.label }}
              </v-btn>
            </div>
            <div class="d-flex flex-wrap ga-6 mt-6">
              <v-btn @click="showAllMovies">全て表示</v-btn>
              <v-btn @click="clearMovies">クリア</v-btn>
              <v-btn @click="expandAllMovies">ひろげる</v-btn>
              <v-btn @click="collapseAllMovies">ちぢめる</v-btn>
            </div>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>
    <v-row density="compact">
      <v-col v-for="media in movieStack" :key="media.name" :cols="expandedMovieNames.has(media.name) ? 12 : 6">
        <VideoContainer :media="media" :volume="playerSettings.zipViewerVolume" @click-expand="toggleMovieExpand(media.name)" />
      </v-col>
    </v-row>

    <v-row density="compact" v-show="hasStorySource">
      <v-col cols="6">
        <StoryElements v-if="zip" :zip="zip" :file-names="fileNames" :volume="playerSettings.zipViewerVolume" />
      </v-col>
    </v-row>
  </v-container>
</template>

<style scoped>
@layer app-components {
  .preview-clamped {
    max-height: var(--preview-height);
  }
  .checker-bg {
    background: repeating-conic-gradient(#808080 0% 25%, #d3d3d3 0% 50%) 50% / 40px 40px;
  }
}
</style>
