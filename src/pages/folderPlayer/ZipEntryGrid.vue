<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { mdiRefresh, mdiSortAlphabeticalAscending, mdiSortCalendarAscending, mdiImageMultiple } from '@mdi/js';
import { normalizeForSearch } from '@/utils/textFormat';
import { readLastModified, type HomeZipEntry } from '@/repository/home/homeDirectory';
import { COMPLETENESS_LABELS, type HomeZipCategory } from '@/repository/home/homeLayout';
import type { EntrySortMode } from '@/store/settingsStore';
import { THUMB_SIZE } from '@/pages/folderPlayer/thumbnailLoader';

type EntrySection = { category: HomeZipCategory; entries: Array<HomeZipEntry> };

const CATEGORY_LABEL: Record<HomeZipCategory, string> = {
  chara: 'キャラクター',
  event: 'イベント',
  main: 'メインストーリー',
  asmr: 'ASMR',
};

const CATEGORY_ORDER = Object.keys(CATEGORY_LABEL) as Array<HomeZipCategory>;

const STATUS_BADGE_CLASSES: Partial<Record<HomeZipEntry['completeness'], string>> = { broken: 'bg-error', incomplete: 'bg-incomplete' };

const NO_IMAGE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="4" fill="#eeeeee"/><circle cx="23" cy="24" r="5" fill="#c2c2c2"/><path d="M14 46l13-15 8 9 7-7 8 13z" fill="#c2c2c2"/></svg>',
)}`;

const THUMBNAIL_OBSERVER_OPTIONS: IntersectionObserverInit = { rootMargin: '50px' };

const props = defineProps<{
  entries: Array<HomeZipEntry>;
  applyThumbnail: (img: HTMLImageElement, entry: HomeZipEntry) => Promise<void>;
  isThumbnailCacheEnabled: boolean;
  isReloading: boolean;
}>();

const emit = defineEmits<{
  select: [entry: HomeZipEntry];
  reload: [];
  'toggle-cache': [];
}>();

const sortMode = defineModel<EntrySortMode>('sortMode', { required: true });

const filterText = ref('');
const lastModifiedByEntry = shallowRef<ReadonlyMap<HomeZipEntry, number>>(new Map());

const normalizedNameByPath = computed(() => new Map(props.entries.map((e) => [e.path, normalizeForSearch(e.displayName)])));
const filteredEntries = computed((): Array<HomeZipEntry> => {
  const q = normalizeForSearch(filterText.value);
  if (!q) return props.entries;
  return props.entries.filter((e) => normalizedNameByPath.value.get(e.path)?.includes(q));
});
const sortedEntries = computed((): Array<HomeZipEntry> => {
  if (sortMode.value === 'date') {
    return filteredEntries.value.toSorted((a, b) => (lastModifiedByEntry.value.get(b) ?? 0) - (lastModifiedByEntry.value.get(a) ?? 0));
  }
  return filteredEntries.value.toSorted((a, b) => a.displayName.localeCompare(b.displayName, 'ja'));
});
const sections = computed((): Array<EntrySection> => {
  const grouped = Object.groupBy(sortedEntries.value, (e) => e.identity.kind);
  return CATEGORY_ORDER.map((category) => ({ category, entries: grouped[category] ?? [] })).filter((s) => s.entries.length > 0);
});

const onFilterInput = (value: string | null) => {
  filterText.value = value ?? '';
};

const onThumbnailIntersect = (isIntersecting: boolean, records: Array<IntersectionObserverEntry>, entry: HomeZipEntry): void => {
  const img = records[0]?.target;
  if (!isIntersecting || !(img instanceof HTMLImageElement)) return;
  void props.applyThumbnail(img, entry);
};

watch(
  [sortMode, () => props.entries],
  async ([mode, entries]) => {
    if (mode !== 'date') return;
    const missing = entries.filter((e) => !lastModifiedByEntry.value.has(e));
    if (!missing.length) return;
    const loaded = await Promise.all(missing.map(async (e) => [e, await readLastModified(e)] as const));
    const current = new Set(props.entries);
    lastModifiedByEntry.value = new Map([...lastModifiedByEntry.value, ...loaded].filter(([e]) => current.has(e)));
  },
  { immediate: true },
);
</script>

<template>
  <v-card density="compact">
    <v-card-title class="d-flex align-center ga-2">
      <span>{{ entries.length }}件</span>
      <v-text-field :model-value="filterText" max-width="200" placeholder="フィルタ" clearable @update:model-value="onFilterInput" />
      <v-spacer />
      <v-btn
        :icon="mdiImageMultiple"
        variant="text"
        size="small"
        density="compact"
        :color="isThumbnailCacheEnabled ? 'primary' : undefined"
        title="サムネキャッシュ"
        @click="emit('toggle-cache')"
      />
      <v-btn-toggle v-model="sortMode" density="compact" variant="outlined" mandatory>
        <v-btn value="name" :icon="mdiSortAlphabeticalAscending" size="small" density="default" title="名前順" />
        <v-btn value="date" :icon="mdiSortCalendarAscending" size="small" density="default" title="日付順（新しい順）" />
      </v-btn-toggle>
      <v-btn :icon="mdiRefresh" variant="text" size="small" density="compact" :loading="isReloading" title="再読み込み" @click="emit('reload')" />
    </v-card-title>
    <v-card-text>
      <details v-for="section in sections" :key="section.category" class="entry-section mb-1" open>
        <summary class="text-title-small text-medium-emphasis">{{ CATEGORY_LABEL[section.category] }} ({{ section.entries.length }})</summary>
        <ul class="plain-list d-flex flex-wrap align-start ga-2 mt-1">
          <li v-for="entry in section.entries" :key="entry.path" class="entry-item position-relative">
            <button
              type="button"
              :class="['entry-card btn-reset', { 'entry-card-flawed rounded-sm': entry.completeness !== 'complete' }]"
              @click="emit('select', entry)"
            >
              <img
                v-intersect.once="{
                  handler: (isIntersecting: boolean, records: Array<IntersectionObserverEntry>) =>
                    onThumbnailIntersect(isIntersecting, records, entry),
                  options: THUMBNAIL_OBSERVER_OPTIONS,
                }"
                :src="NO_IMAGE"
                :height="THUMB_SIZE"
                class="d-block rounded"
                alt=""
              />
              <span class="entry-name overflow-hidden text-break mt-1 text-center" :title="entry.displayName">
                {{ entry.displayName }}
              </span>
            </button>
            <span
              v-if="STATUS_BADGE_CLASSES[entry.completeness]"
              :class="[
                'entry-badge position-absolute d-inline-flex align-center px-2 rounded-pill text-no-wrap pointer-events-none',
                STATUS_BADGE_CLASSES[entry.completeness],
              ]"
              >{{ COMPLETENESS_LABELS[entry.completeness] }}</span
            >
          </li>
        </ul>
      </details>
    </v-card-text>
  </v-card>
</template>

<style scoped>
@layer app-components {
  .entry-section {
    content-visibility: auto;
    contain-intrinsic-block-size: auto 200px;
  }
  .entry-item {
    content-visibility: auto;
    contain-intrinsic-size: auto 64px auto 96px;
    overflow-clip-margin: 4px;
  }
  .entry-card {
    display: inline-grid;
    grid-template-columns: min-content;
  }
  .entry-card-flawed {
    outline: 1px solid rgb(var(--v-theme-incomplete));
    outline-offset: 2px;
  }
  .entry-badge {
    inset: 2px 2px auto auto;
    block-size: 16px;
    font-size: 0.5rem;
  }
  .entry-name {
    font-size: 0.6rem;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }
}
</style>
