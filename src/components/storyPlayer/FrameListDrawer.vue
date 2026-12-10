<script setup lang="ts">
import { ref, computed, watch, type ComponentPublicInstance } from 'vue';
import { assets, type Asset } from '@/domain/playback/storyAsset';
import { isUnsetId, type NormalizedStoryElement } from '@/domain/playback/storyElement';
import { CHARA_ICON_IMAGE } from '@/repository/gameServer/assetUrls';

type FrameListEntry = { speaker: string; text: string; index: number; iconId: string };

const props = defineProps<{
  elements: ReadonlyArray<NormalizedStoryElement>;
  currentIndex: number;
  resolveAsset: (asset: Asset) => Promise<string | null>;
}>();

const emit = defineEmits<{ jump: [index: number] }>();

const isOpen = defineModel<boolean>('isOpen', { required: true });

const frameIcons = ref(new Map<string, string>());
const frameItems = new Map<number, ComponentPublicInstance>();

const frameList = computed<Array<FrameListEntry>>(() =>
  props.elements.flatMap((el, index) => (el.text ? [{ speaker: el.speaker, text: el.text, index, iconId: el.backlog_icon_id }] : [])),
);
/** NOTE: 文字の無いフレームは一覧に無いため、直前の文字のあるフレームを今の行とする。 */
const currentEntryIndex = computed(() => frameList.value.findLast((entry) => entry.index <= props.currentIndex)?.index ?? null);

const setFrameItem = (index: number, item: Element | ComponentPublicInstance | null) => {
  if (item) frameItems.set(index, item as ComponentPublicInstance);
  else frameItems.delete(index);
};

watch(
  frameList,
  async (list) => {
    const iconIds = [...new Set(list.map((e) => e.iconId).filter((id) => !isUnsetId(id)))].filter((id) => !frameIcons.value.has(id));
    await Promise.all(
      iconIds.map(async (id) => {
        const url = await props.resolveAsset(assets.createCharaImage(id, CHARA_ICON_IMAGE));
        if (url) frameIcons.value.set(id, url);
      }),
    );
  },
  { immediate: true },
);

watch(
  isOpen,
  (o) => {
    if (!o || currentEntryIndex.value === null) return;
    frameItems.get(currentEntryIndex.value)?.$el.scrollIntoView({ block: 'center' });
  },
  { flush: 'post' },
);
</script>

<template>
  <v-navigation-drawer v-model="isOpen" location="left" temporary width="400" @click.stop>
    <template #prepend>
      <v-list-subheader class="px-4">バックログ</v-list-subheader>
    </template>
    <v-list density="compact" :lines="false">
      <v-list-item
        v-for="entry in frameList"
        :key="entry.index"
        :ref="(item) => setFrameItem(entry.index, item)"
        :class="['border-b-thin border-opacity-25', { 'backlog-current-frame': entry.index === currentEntryIndex }]"
        @click="emit('jump', entry.index)"
      >
        <template #prepend>
          <v-avatar :image="frameIcons.get(entry.iconId)" rounded="0" size="40" class="me-3" />
        </template>
        <v-list-item-title class="text-amber text-body-small">{{ entry.speaker }}</v-list-item-title>
        <v-list-item-subtitle class="text-body-medium text-pre-line">{{ entry.text }}</v-list-item-subtitle>
      </v-list-item>
    </v-list>
  </v-navigation-drawer>
</template>

<style scoped>
@layer app-components {
  .backlog-current-frame {
    outline: 2px solid rgb(var(--v-theme-primary));
    outline-offset: -2px;
    background: color-mix(in srgb, rgb(var(--v-theme-primary)) 18%, transparent);
  }
}
</style>
