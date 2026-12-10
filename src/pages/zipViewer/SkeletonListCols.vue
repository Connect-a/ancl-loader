<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useTemplateRef } from 'vue';
import type { Unzipper } from '@/utils/zipReader';
import { resolveOptionStepper, isKeyOwnedByControl, type OptionStepper } from '@/utils/keyboardControl';
import { SpinePlayerWrapper } from '@/pages/zipViewer/spinePlayerWrapper';
import { getSkeletonFile } from '@/repository/home/zipLayout';

const props = defineProps<{ zip: Unzipper; fileNames: Array<string> }>();

const playerEl = useTemplateRef<HTMLElement>('playerEl');
const target = ref('');
const isExpanded = ref(false);
let player: SpinePlayerWrapper | null = null;
let activeLoad: symbol | null = null;

const skeletonNames = computed(() => props.fileNames.filter((x) => x.includes('skeleton')));
const skeletonOptions = computed(() => [...new Set(skeletonNames.value.map((x) => `${x.split('/').at(-3)}/${x.split('/').at(-2)}`))]);

const disposePlayer = () => {
  activeLoad = null;
  player?.dispose();
  player = null;
};

const clearSpine = () => {
  disposePlayer();
  target.value = '';
};

const selectSpine = async () => {
  disposePlayer();
  const container = playerEl.value;
  if (!container) return;
  const load = Symbol(target.value);
  activeLoad = load;

  const targetFiles = props.fileNames.filter((x) => x.includes(target.value));
  const pngPath = targetFiles.find((x) => x.includes('.png'));
  const jsonPath = targetFiles.find((x) => x.includes('.json'));
  const atlasPath = targetFiles.find((x) => x.includes('.atlas'));
  if (!pngPath || !jsonPath || !atlasPath) return;

  const png = await props.zip.readFileAsData64UriAsync(pngPath, 'image/png');
  const json = await props.zip.readFileAsData64UriAsync(jsonPath, 'application/json');
  const atlas = (await props.zip.readFileAsTextAsync(atlasPath)).replace(getSkeletonFile('.png'), png);
  if (activeLoad !== load) return;

  player = new SpinePlayerWrapper(container, {
    jsonUrl: json,
    atlasUrl: `data:text/plain;base64,${btoa(atlas)}`,
    backgroundColor: '#666666',
    premultipliedAlpha: false,
  });
};

const stepSpine = async (getSteppedOption: OptionStepper) => {
  const next = getSteppedOption(skeletonOptions.value, target.value);
  if (next === target.value) return;
  target.value = next;
  await selectSpine();
};
const onCardKeydown = (e: KeyboardEvent) => {
  const getSteppedOption = resolveOptionStepper(e.key);
  if (!getSteppedOption || isKeyOwnedByControl(e)) return;
  e.preventDefault();
  void stepSpine(getSteppedOption);
};

onBeforeUnmount(disposePlayer);
</script>

<template>
  <v-col cols="3">
    <v-card v-show="skeletonNames.length !== 0" color="panel" density="compact" tabindex="-1" @keydown="onCardKeydown">
      <v-card-title>◆SDアニメーション</v-card-title>
      <v-card-text>
        <select v-model="target" aria-label="SDアニメーション" @change="selectSpine">
          <option v-for="skel in skeletonOptions" :value="skel" :key="skel">
            {{ skel }}
          </option>
        </select>
      </v-card-text>
      <v-card-actions>
        <v-btn size="x-small" variant="outlined" @click="clearSpine">クリア</v-btn>
        <label class="d-flex align-center mx-2">
          広げる
          <v-checkbox-btn v-model="isExpanded" density="compact" />
        </label>
      </v-card-actions>
    </v-card>
  </v-col>
  <v-col :cols="isExpanded ? 12 : 9">
    <div v-show="target" ref="playerEl" :class="['spine-stage', { expanded: isExpanded }]" />
  </v-col>
</template>

<style scoped>
@layer app-components {
  .spine-stage {
    height: var(--preview-height);
  }
  .spine-stage.expanded {
    height: 520px;
  }
}
</style>
