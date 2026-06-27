<script setup lang="ts">
import { mdiLockOpenVariantOutline } from '@mdi/js';
import { computed, onBeforeUnmount, reactive, ref, useTemplateRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import BulkDownloadStart from '@/components/bulkDownload/BulkDownloadStart.vue';
import EntryPlayer from '@/components/entryPlayer/EntryPlayer.vue';
import type { HomeZipEntry } from '@/repository/home/homeDirectory';
import { useDownloadStore } from '@/store/downloadStore';
import { useHomeDirStore } from '@/store/homeDirStore';
import { createDefaultDetailFilter, resolveSortTarget, resolveStatMode } from '@/domain/game/charaAttributes';
import type { BulkDownloadCandidate, BulkDownloadScope } from '@/store/bulkDownloadStore';
import { filterCharaRows, sortCharaRows, type CharaRow } from '@/domain/listing/listRows';
import { useGameStore } from '@/store/gameStore';
import { useUiPrefsStore, type CharaListPrefs, useAdditionalDataStore } from '@/store/settingsStore';
import CharaDetailCard from './CharaDetailCard.vue';
import CharaListRow from './CharaListRow.vue';
import DetailFilterFieldset from './DetailFilterFieldset.vue';
import SortFieldset from './SortFieldset.vue';

const KEYWORD_APPLY_DELAY_MS = 200;
const ADDITIONAL_DATA_KEYWORD = 'opensesame';

const createCharaListState = (saved: Partial<CharaListPrefs> = {}): CharaListPrefs => ({
  page: saved.page ?? 1,
  keyword: saved.keyword ?? '',
  profileKeyword: saved.profileKeyword ?? '',
  filter: { ...createDefaultDetailFilter(), ...saved.filter },
  isBattleIconsVisible: saved.isBattleIconsVisible ?? true,
  isSortOpen: saved.isSortOpen ?? true,
  isFilterOpen: saved.isFilterOpen ?? true,
  sort: resolveSortTarget(saved.sort),
  isSortDesc: saved.isSortDesc ?? false,
  statMode: resolveStatMode(saved.statMode),
});

const route = useRoute();
const router = useRouter();
const gameStore = useGameStore();
const uiPrefsStore = useUiPrefsStore();
const downloadStore = useDownloadStore();
const additionalDataStore = useAdditionalDataStore();
const home = useHomeDirStore();
const charaDetailCardRef = useTemplateRef<InstanceType<typeof CharaDetailCard>>('charaDetailCardRef');
const charaListState = reactive(createCharaListState(uiPrefsStore.uiPrefs.charaList));
const playingEntry = ref<HomeZipEntry | null>(null);
const appliedKeyword = ref(charaListState.keyword);
const appliedProfileKeyword = ref(charaListState.profileKeyword);
let keywordApplyTimer: ReturnType<typeof setTimeout> | undefined;

const rows = computed((): ReadonlyArray<CharaRow> => gameStore.views.charaList ?? []);
const isListLoading = computed(() => gameStore.views.charaList === undefined);
const maxRarity = computed(() => Math.max(0, ...rows.value.map((row) => row.maxRarity)));
const isFieldsetExpanded = computed(() => charaListState.isSortOpen || charaListState.isFilterOpen);
const isAdditionalDataFormVisible = computed(() => charaListState.keyword === ADDITIONAL_DATA_KEYWORD);
const filteredItems = computed(() =>
  filterCharaRows(
    rows.value,
    { keyword: appliedKeyword.value, profileKeyword: appliedProfileKeyword.value, filter: charaListState.filter },
    isCharaSaved,
  ),
);
const items = computed(() => sortCharaRows(filteredItems.value, charaListState));

const charaDetailTargetId = computed(() => (typeof route.query.chara === 'string' ? route.query.chara : ''));
const charaDetail = computed(() => {
  if (!charaDetailTargetId.value) return null;
  return rows.value.find((x) => x.id === charaDetailTargetId.value) ?? null;
});

const navCharaId = computed(() => {
  const idx = items.value.findIndex((x) => x.id === charaDetailTargetId.value);
  if (idx === -1) return { prev: null, next: null };
  return {
    prev: items.value[idx - 1]?.id ?? null,
    next: items.value[idx + 1]?.id ?? null,
  };
});

const bulkDownloadScopes: ReadonlyArray<BulkDownloadScope> = [
  { key: 'filtered', name: '検索結果', label: 'キャラクター（検索結果）', getCandidates: () => buildBulkDownloadCandidates(items.value) },
  { key: 'all', name: '全キャラ', label: 'キャラクター（全キャラ）', getCandidates: () => buildBulkDownloadCandidates(rows.value) },
];

const isCharaSaved = (charaId: string): boolean => home.isIndexed && !!home.getSavedCompleteness('chara', charaId);
const buildBulkDownloadCandidates = (targets: ReadonlyArray<CharaRow>): Array<BulkDownloadCandidate> =>
  targets.map((row) => ({ id: row.id, name: row.name, isFullyUnlocked: row.storyRelease === 'all' }));

const showCharaDetail = (charaId: string) => router.replace({ query: { chara: charaId } });
const closeCharaDetail = () => router.replace({ query: {} });
const focusCharaDetailCard = () => {
  const el: unknown = charaDetailCardRef.value?.$el;
  if (el instanceof HTMLElement) el.focus({ preventScroll: true });
};
const onCharaDetailDialogUpdate = (isOpen: boolean) => {
  if (!isOpen) void closeCharaDetail();
};
const applyKeywords = () => {
  clearTimeout(keywordApplyTimer);
  appliedKeyword.value = charaListState.keyword;
  appliedProfileKeyword.value = charaListState.profileKeyword;
};
const scheduleKeywordApply = () => {
  clearTimeout(keywordApplyTimer);
  keywordApplyTimer = setTimeout(applyKeywords, KEYWORD_APPLY_DELAY_MS);
};
const onKeywordInput = (value: string | null) => {
  charaListState.keyword = value ?? '';
  scheduleKeywordApply();
};
const onProfileKeywordInput = (value: string | null) => {
  charaListState.profileKeyword = value ?? '';
  scheduleKeywordApply();
};
const onAdditionalDataLoad = async () => {
  charaListState.keyword = '';
  applyKeywords();
  const res = await additionalDataStore.applyAdditionalData();
  if (!res.ok) alert(res.message);
};

const setKeyword = (keyword: string) => {
  charaListState.keyword = keyword;
  charaListState.profileKeyword = '';
  applyKeywords();
  closeCharaDetail();
};

const setProfileKeyword = (keyword: string) => {
  charaListState.profileKeyword = keyword;
  charaListState.keyword = '';
  applyKeywords();
  closeCharaDetail();
};

const playChara = async (charaId: string) => {
  await home.waitUntilIndexed();
  playingEntry.value = home.charaEntryMap.get(charaId) ?? null;
};

watch(charaListState, () => uiPrefsStore.setUiPref('charaList', charaListState));

watch(
  () => [
    appliedKeyword.value,
    appliedProfileKeyword.value,
    charaListState.filter,
    charaListState.sort,
    charaListState.isSortDesc,
    charaListState.statMode,
  ],
  () => {
    charaListState.page = 1;
  },
  { deep: true, flush: 'sync' },
);

onBeforeUnmount(() => clearTimeout(keywordApplyTimer));
</script>

<template>
  <v-container>
    <v-row>
      <v-col>
        <v-expansion-panels>
          <v-expansion-panel title="機能">
            <v-expansion-panel-text>
              <ul>
                <li>キャラクターの基本情報ダウンロード</li>
                <li>
                  キャラクターのストーリーダウンロード
                  <ul>
                    <li>好感度が足りていても解放されていなければダウンロード不可</li>
                    <li>ストーリー解放したらヘッダーのボタンから再読み込み</li>
                  </ul>
                </li>
                <li>アイコンクリックでプロフィール表示</li>
              </ul>
            </v-expansion-panel-text>
          </v-expansion-panel>
          <v-expansion-panel title="⚠️使用上の注意⚠️">
            <v-expansion-panel-text>
              <ul>
                <li>短時間に連続で大量にダウンロードするとIPアドレスがテイクダウンされてエンジェリックリンクにアクセスできなくなる可能性あり</li>
                <li>安全に使いたいならダウンロードごとにおよそ5分の間隔を空けること。</li>
                <li>ダウンロード失敗（404）がWAFかCDN上で一定時間内に多く発生するとIPアドレスで弾かれているようす</li>
              </ul>
            </v-expansion-panel-text>
          </v-expansion-panel>
        </v-expansion-panels>
      </v-col>
    </v-row>
    <v-row density="compact">
      <v-col>
        <v-text-field :model-value="charaListState.keyword" label="キャラ名・ID検索" clearable @update:model-value="onKeywordInput" />
      </v-col>
      <v-col>
        <v-text-field :model-value="charaListState.profileKeyword" label="プロフィール検索" clearable @update:model-value="onProfileKeywordInput" />
      </v-col>
    </v-row>
    <v-row v-if="isAdditionalDataFormVisible" density="compact">
      <v-col>
        <v-text-field v-model="additionalDataStore.charaImportUrl" label="URL" variant="filled" density="default" :hide-details="false" />
        <v-btn @click="onAdditionalDataLoad">ロード</v-btn>
      </v-col>
    </v-row>
    <v-row density="compact">
      <v-col :cols="isFieldsetExpanded ? 12 : undefined">
        <SortFieldset
          class="h-100"
          v-model:sort="charaListState.sort"
          v-model:isSortDesc="charaListState.isSortDesc"
          v-model:isOpen="charaListState.isSortOpen"
          v-model:statMode="charaListState.statMode"
        />
      </v-col>
      <v-col :cols="isFieldsetExpanded ? 12 : undefined">
        <DetailFilterFieldset
          class="h-100"
          v-model:filter="charaListState.filter"
          v-model:isOpen="charaListState.isFilterOpen"
          :max-rarity="maxRarity"
        />
      </v-col>
      <v-col cols="12" class="d-flex align-center ga-2">
        <v-checkbox label="バトル情報表示" v-model="charaListState.isBattleIconsVisible" />
        <v-spacer />
        <BulkDownloadStart origin="chara" title="一括ダウンロード" :scopes="bulkDownloadScopes" :is-disabled="isListLoading" />
        <v-btn :to="{ name: 'Tools' }" :prepend-icon="mdiLockOpenVariantOutline" variant="outlined" size="small">ストーリー一括既読</v-btn>
      </v-col>
    </v-row>

    <EntryPlayer :entry="playingEntry" is-dialog @close="playingEntry = null" />
    <v-row density="compact">
      <v-col>
        <v-skeleton-loader v-if="isListLoading" type="list-item-avatar-three-line@6" />
        <v-data-iterator v-if="!isListLoading" :items="items" :page="charaListState.page" itemsPerPage="30">
          <template #default="{ items }">
            <CharaListRow
              v-for="item in items"
              :key="item.raw.id"
              :chara="item.raw"
              :is-battle-icons-visible="charaListState.isBattleIconsVisible"
              :is-playable="home.charaEntryMap.has(item.raw.id)"
              @play="playChara"
            />
          </template>
          <template #header="{ pageCount }">
            <v-pagination v-model="charaListState.page" :length="pageCount" />
          </template>
          <template #footer="{ pageCount }">
            <v-pagination v-model="charaListState.page" :length="pageCount" />
          </template>
        </v-data-iterator>
      </v-col>
    </v-row>
    <v-dialog
      :model-value="!!charaDetail"
      @update:model-value="onCharaDetailDialogUpdate"
      :persistent="downloadStore.isBusy"
      :close-on-back="false"
      scrollable
      scroll-strategy="none"
      fullscreen
      @after-enter="focusCharaDetailCard"
    >
      <CharaDetailCard
        v-if="charaDetail"
        ref="charaDetailCardRef"
        :chara="charaDetail"
        :prev-chara-id="navCharaId.prev"
        :next-chara-id="navCharaId.next"
        v-model:stat-mode="charaListState.statMode"
        @close="closeCharaDetail"
        @search-keyword="setKeyword"
        @search-profile-keyword="setProfileKeyword"
        @change-chara="showCharaDetail"
      />
    </v-dialog>
  </v-container>
</template>
