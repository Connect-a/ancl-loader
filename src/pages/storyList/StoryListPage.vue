<script setup lang="ts">
import { mdiLockOpenVariantOutline } from '@mdi/js';
import { computed, ref } from 'vue';
import BulkDownloadStart from '@/components/bulkDownload/BulkDownloadStart.vue';
import { eventAssets } from '@/repository/gameServer/assetUrls';
import type { SectionRow } from '@/domain/listing/listRows';
import type { StoryTab } from '@/repository/gameData/gameTypes';
import type { BulkDownloadScope } from '@/store/bulkDownloadStore';
import { useGameStore } from '@/store/gameStore';
import { useUiPrefsStore } from '@/store/settingsStore';
import { useHomeDirStore } from '@/store/homeDirStore';
import { resolveContentKind } from '@/domain/backgroundContract';
import DownloadButton from '@/components/DownloadButton.vue';
import StoryLineList from '@/components/StoryLineList.vue';

const STORY_TAB_LABELS: Record<StoryTab, string> = { main: 'メインストーリー', event: 'イベントストーリー', limited: '限定ストーリー' };

const gameStore = useGameStore();
const uiPrefsStore = useUiPrefsStore();
const home = useHomeDirStore();

const tab = ref<StoryTab>('main');

const isNotDownloadedOnly = computed(() => (uiPrefsStore.uiPrefs.storyList?.isNotDownloadedOnly ?? false) && home.isIndexed);

const setNotDownloadedOnly = async (value: boolean | null) => {
  const isChecking = value === true;
  if (isChecking && !(await home.ensureIndexed())) return;
  uiPrefsStore.setUiPref('storyList', { isNotDownloadedOnly: isChecking });
};

const sections = computed((): ReadonlyArray<SectionRow> => gameStore.views.storyList?.[tab.value] ?? []);
const isListLoading = computed(() => gameStore.views.storyList === undefined);
const contentKind = computed(() => resolveContentKind(tab.value));

const bulkDownloadLabel = computed(() => STORY_TAB_LABELS[tab.value]);
const bulkDownloadTitle = computed(() => `${bulkDownloadLabel.value}の一括ダウンロード`);
const bulkDownloadScopes = computed((): Array<BulkDownloadScope> => [
  {
    key: 'all',
    name: '全て',
    label: bulkDownloadLabel.value,
    getCandidates: () => sections.value.map((s) => ({ id: s.id, name: s.name, isFullyUnlocked: s.isFullyUnlocked })),
  },
]);

const items = computed(() => sections.value.filter((x) => !isNotDownloadedOnly.value || !home.getSavedCompleteness(contentKind.value, x.id)));
</script>

<template>
  <v-container>
    <v-row>
      <v-col>
        <v-expansion-panels>
          <v-expansion-panel title="機能">
            <v-expansion-panel-text>
              <ul>
                <li>
                  ストーリーのダウンロード
                  <ul>
                    <li>解放されていないストーリーは情報が取れないのでダウンロード不可</li>
                    <li>ストーリー解放したらヘッダーのボタンから再読み込み</li>
                  </ul>
                </li>
              </ul>
            </v-expansion-panel-text>
          </v-expansion-panel>
        </v-expansion-panels>
      </v-col>
    </v-row>

    <v-row density="compact" class="mt-3">
      <v-col>
        <v-card>
          <v-tabs v-model="tab" bg-color="primary">
            <v-tab v-for="(label, value) in STORY_TAB_LABELS" :key="value" :value="value">{{ label }}</v-tab>
          </v-tabs>
          <div class="d-flex align-center ga-2 flex-wrap px-4 py-2">
            <v-checkbox
              :model-value="isNotDownloadedOnly"
              label="未ダウンロードのみ表示"
              @update:model-value="setNotDownloadedOnly"
              hide-details="auto"
            />
            <v-spacer />
            <BulkDownloadStart
              :origin="tab"
              :title="bulkDownloadTitle"
              :scopes="bulkDownloadScopes"
              :is-disabled="isListLoading"
              notice="解放されていないストーリーは取得できないため、未完として保存される。"
            />
            <v-btn :to="{ name: 'Tools' }" :prepend-icon="mdiLockOpenVariantOutline" variant="outlined" size="small">ストーリー一括既読</v-btn>
          </div>
          <v-skeleton-loader v-if="isListLoading" type="list-item-three-line@4" />
          <v-list v-if="!isListLoading">
            <v-list-item v-for="item in items" :key="item.id" class="story-row">
              <template #prepend>
                <img width="256" height="144" loading="lazy" alt="" class="d-block mx-2" :src="eventAssets.getSectionThumbUrl(item.id)" />
              </template>
              <v-list-item-title tag="h3">{{ item.title }}</v-list-item-title>
              <v-list-item-subtitle class="d-flex">
                <StoryLineList :stories="item.stories" />
              </v-list-item-subtitle>
              <template #append>
                <DownloadButton :request="{ kind: contentKind, id: item.id }" is-saved-state-visible class="pa-4" />
              </template>
            </v-list-item>
          </v-list>
        </v-card>
      </v-col>
    </v-row>
  </v-container>
</template>

<style scoped>
@layer app-components {
  .story-row {
    content-visibility: auto;
    contain-intrinsic-block-size: auto 160px;
  }
}
</style>
