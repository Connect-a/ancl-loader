<script setup lang="ts">
import { useTemplateRef, nextTick } from 'vue';
import { mdiChevronLeft, mdiChevronRight, mdiClose, mdiArrowSplitHorizontal, mdiArrowSplitVertical, mdiMagnifyPlus } from '@mdi/js';
import { trackPointerDrag, type SidePanelApi } from '@/components/storyPlayer/useSidePanel';

const HEADER_BUTTON_DEFAULTS = { VBtn: { size: 'x-small', variant: 'text' } };
const IMAGE_STEP_BUTTON_DEFAULTS = { VBtn: { size: 'small', variant: 'outlined', rounded: '0' } };

const props = defineProps<{ panel: SidePanelApi }>();

const imgBoxRef = useTemplateRef<HTMLElement>('imgBox');

const scrollToCenter = () => {
  const el = imgBoxRef.value;
  if (!el) return;
  el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
};
const toggleOriginalSize = () => {
  props.panel.toggleOriginalSize();
  nextTick(scrollToCenter);
};

const startPan = (e: PointerEvent) => {
  const el = imgBoxRef.value;
  if (!el) return;
  if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) return;
  e.preventDefault();
  const startX = e.clientX;
  const startY = e.clientY;
  const startLeft = el.scrollLeft;
  const startTop = el.scrollTop;
  trackPointerDrag(e, {
    onMove: (ev) => {
      el.scrollLeft = startLeft - (ev.clientX - startX);
      el.scrollTop = startTop - (ev.clientY - startY);
    },
  });
};
</script>

<template>
  <div
    class="resize-handle d-flex align-center justify-center flex-shrink-0"
    :class="{ vertical: panel.isVertical }"
    @pointerdown="panel.startResize"
  />
  <v-sheet
    tag="aside"
    color="background"
    class="d-flex flex-column overflow-hidden flex-shrink-0"
    :width="panel.isVertical ? undefined : `${panel.ratio * 100}%`"
    :height="panel.isVertical ? `${panel.ratio * 100}%` : undefined"
  >
    <header class="pa-1 flex-shrink-0">
      <div class="d-flex align-center ga-1">
        <v-btn-toggle :model-value="panel.tab" @update:model-value="panel.changeTab" mandatory density="compact" class="flex-grow-1">
          <v-btn value="sd" size="x-small">SD</v-btn>
          <v-btn value="standing" size="x-small">立ち絵</v-btn>
          <v-btn value="gravure" size="x-small">グラビア</v-btn>
          <v-btn value="other" size="x-small">その他</v-btn>
        </v-btn-toggle>
        <v-defaults-provider :defaults="HEADER_BUTTON_DEFAULTS">
          <v-btn :icon="mdiMagnifyPlus" title="原寸表示" :color="panel.isOriginalSize ? 'primary' : undefined" @click="toggleOriginalSize" />
          <v-btn
            :icon="panel.isVertical ? mdiArrowSplitVertical : mdiArrowSplitHorizontal"
            title="画面分割縦横切替"
            @click="panel.toggleOrientation"
          />
          <v-btn :icon="mdiClose" title="閉じる" @click="panel.toggle" />
        </v-defaults-provider>
      </div>
      <div v-if="panel.currentImages.length" class="d-flex align-center mt-1">
        <v-defaults-provider :defaults="IMAGE_STEP_BUTTON_DEFAULTS">
          <v-btn :icon="mdiChevronLeft" class="mx-1" :disabled="!panel.hasPrevImage" @click="panel.showPrevImage" />
          <v-select
            :model-value="panel.selectedImageKey"
            :items="panel.imageSelectItems"
            item-title="title"
            item-value="value"
            class="text-body-small"
            @update:model-value="panel.selectImage"
          >
            <template #selection="{ internalItem }">
              <span class="text-truncate">{{ internalItem.title }}</span>
            </template>
          </v-select>
          <v-btn :icon="mdiChevronRight" class="mx-1" :disabled="!panel.hasNextImage" @click="panel.showNextImage" />
        </v-defaults-provider>
      </div>
    </header>
    <div ref="imgBox" class="d-flex flex-grow-1 overflow-auto pa-1" :class="{ 'pan-grab': panel.isOriginalSize }" @pointerdown="startPan">
      <img
        v-if="panel.image.kind === 'loaded'"
        :src="panel.image.url"
        class="ma-auto"
        :class="panel.isOriginalSize ? 'flex-shrink-0' : 'side-panel-img-fit'"
        draggable="false"
        @load="scrollToCenter"
      />
      <p v-if="panel.image.kind === 'none'" class="text-body-small text-medium-emphasis">画像なし</p>
      <v-alert v-if="panel.image.kind === 'failed'" type="error" variant="flat" class="ma-auto text-body-small">
        読み込みエラー: {{ panel.image.message }}
      </v-alert>
    </div>
  </v-sheet>
</template>

<style scoped>
@layer app-components {
  .resize-handle {
    --handle-thickness: 10px;
    --grip-length: 40px;
    --grip-thickness: 3px;
    width: var(--handle-thickness);
    cursor: col-resize;
    touch-action: none;
    background: rgb(var(--v-theme-surface-light));
    transition: background 0.15s ease;
    &:hover {
      background: color-mix(in srgb, rgb(var(--v-theme-surface-light)), white 20%);
    }
    &::before {
      content: '';
      width: var(--grip-thickness);
      height: var(--grip-length);
      background: rgb(var(--v-theme-on-surface));
      border-radius: 1.5px;
    }
    &.vertical {
      width: auto;
      height: var(--handle-thickness);
      cursor: row-resize;
      &::before {
        width: var(--grip-length);
        height: var(--grip-thickness);
      }
    }
  }
  .side-panel-img-fit {
    max-width: 100%;
    max-height: 100%;
  }
  .pan-grab {
    cursor: grab;
    &:active {
      cursor: grabbing;
    }
  }
}
</style>
