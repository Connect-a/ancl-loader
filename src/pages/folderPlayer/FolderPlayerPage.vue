<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { HomeZipEntry } from '@/repository/home/homeDirectory';
import ZipEntryGrid from '@/pages/folderPlayer/ZipEntryGrid.vue';
import EntryPlayer from '@/components/entryPlayer/EntryPlayer.vue';
import HomeDirSelect from '@/components/HomeDirSelect.vue';
import DownloadConfirmButton from '@/pages/folderPlayer/DownloadConfirmButton.vue';
import BulkDownloadStatus from '@/components/bulkDownload/BulkDownloadStatus.vue';
import { resolveEntrySortMode, useUiPrefsStore, type EntrySortMode } from '@/store/settingsStore';
import { useHomeDirStore } from '@/store/homeDirStore';
import { getDownloadAlertMessage, getDownloadSummary, useDownloadStore, type DownloadSummary } from '@/store/downloadStore';
import { STORY_CHARA_HOME_REQUIRED_MESSAGE, useBulkDownloadStore } from '@/store/bulkDownloadStore';
import type { OkOrFailure } from '@/utils/errorUtils';
import { warnOnRejection } from '@/utils/asyncControl';
import type { DownloadRequest } from '@/domain/download/downloadPlan';
import { createThumbnailLoader, THUMB_SIZE } from '@/pages/folderPlayer/thumbnailLoader';

const SHARED_REQUEST: DownloadRequest = { kind: 'shared' };

const uiPrefsStore = useUiPrefsStore();
const home = useHomeDirStore();
const downloadStore = useDownloadStore();
const bulkDownload = useBulkDownloadStore();
const thumbnailLoader = createThumbnailLoader(() => isThumbnailCacheEnabled.value);

const selectedEntry = ref<HomeZipEntry | null>(null);
const sharedSummary = ref<DownloadSummary | null>(null);
const isOverwritingStoryCharas = ref(false);

const sortMode = computed({
  get: () => resolveEntrySortMode(uiPrefsStore.uiPrefs.entryList?.sortMode),
  set: (mode: EntrySortMode) => uiPrefsStore.setUiPref('entryList', { sortMode: mode }),
});
const isThumbnailCacheEnabled = computed(() => uiPrefsStore.uiPrefs.entryList?.isThumbnailCacheEnabled !== false);
const isGridSkeletonVisible = computed(() => !selectedEntry.value && home.isScanning && !home.entries.length);
const isGridVisible = computed(() => !selectedEntry.value && home.entries.length > 0);
const isSharedLoading = computed(() => downloadStore.getProgress(SHARED_REQUEST) !== null);
const isStoryCharaLoading = computed(() => !!bulkDownload.storyScan || bulkDownload.isRunActiveFor('storyChara'));
const storyScanPercent = computed(() => {
  const scan = bulkDownload.storyScan;
  if (!scan?.total) return 0;
  return (scan.done / scan.total) * 100;
});
const bulkDownloadBlocker = computed(() => {
  if (!home.usableRoot) return STORY_CHARA_HOME_REQUIRED_MESSAGE;
  if (bulkDownload.isActive) return '一括ダウンロードの実行中は開始できません。終わってからお試しください。';
  return '';
});

const onEntrySelect = (entry: HomeZipEntry) => {
  selectedEntry.value = entry;
};

const onBack = () => {
  selectedEntry.value = null;
};

const onToggleCache = async () => {
  const isEnabling = !isThumbnailCacheEnabled.value;
  if (!isEnabling && !window.confirm('サムネイルキャッシュをオフにします。保存済みのキャッシュ（.thumbnailsフォルダ）を削除します。よろしいですか？'))
    return;
  uiPrefsStore.setUiPref('entryList', { isThumbnailCacheEnabled: isEnabling });
  await thumbnailLoader.applyCacheSetting();
};

const downloadShared = async () => {
  sharedSummary.value = null;
  const outcome = await downloadStore.download(SHARED_REQUEST);
  sharedSummary.value = getDownloadSummary(outcome);
  const message = getDownloadAlertMessage(outcome);
  if (message) alert(message);
};

const alertIfFailed = (res: OkOrFailure) => {
  if (!res.ok) alert(res.message);
};

const downloadStoryCharas = async () => alertIfFailed(await bulkDownload.startStoryCharas(isOverwritingStoryCharas.value));

watch(
  () => home.entryScan,
  (scan) => {
    const prepared = uiPrefsStore.waitUntilReady().then(() => thumbnailLoader.prepare(scan));
    warnOnRejection('folderPlayer: サムネイルの準備に失敗', prepared);
  },
  { immediate: true },
);

watch(
  () => home.usableRoot,
  () => (selectedEntry.value = null),
);
</script>

<template>
  <v-container>
    <v-row density="compact">
      <v-col>
        <v-card>
          <v-card-title class="d-flex align-center">
            <span>フォルダプレイヤー</span>
            <v-spacer />
            <DownloadConfirmButton label="共有リソースDL" :is-loading="isSharedLoading" :is-disabled="downloadStore.isBusy" @execute="downloadShared">
              <template #description>
                ストーリーの共有リソース（BGM/SE/エモーティコン等）を取得し、ホームディレクトリの<code>_共有リソース/</code>配下にカテゴリ別のフォルダで保存します。<br />
                保存済みのファイルは取得せず、足りないものだけを取得します。ホームディレクトリの選択と許可が必要です。
              </template>
            </DownloadConfirmButton>
            <DownloadConfirmButton
              class="ms-2"
              label="ストーリーキャラDL"
              :is-loading="isStoryCharaLoading"
              :is-disabled="!!bulkDownloadBlocker || !!bulkDownload.storyScan"
              @open="isOverwritingStoryCharas = false"
              @execute="downloadStoryCharas"
            >
              <template #description>
                主人公・ストーリー専用キャラ（IDがNで始まるキャラ）と、ダウンロード済みのストーリーに登場するストーリー専用キャラを集め、<br />
                SD画像・立ち絵・ボイス・スケルトンの一式とストーリーで使われる画像・参照ボイスを<code>_ストーリーゲストキャラ/</code>配下のゲストZIPへ一括ダウンロードで追加します。<br />
                ページを閉じても続きます。
              </template>
              <template #options>
                <v-checkbox v-model="isOverwritingStoryCharas" label="上書き再DLする" />
              </template>
            </DownloadConfirmButton>
          </v-card-title>
          <v-card-text>
            <HomeDirSelect />
            <p v-if="bulkDownloadBlocker" class="text-body-small text-medium-emphasis mt-2">{{ bulkDownloadBlocker }}</p>
            <v-alert v-if="sharedSummary" :type="sharedSummary.isClean ? 'success' : 'warning'" title="共有リソース" class="mt-2">
              {{ sharedSummary.message }}
            </v-alert>
            <v-alert v-if="bulkDownload.storyScan" type="info" class="mt-2">
              ストーリー走査中… {{ bulkDownload.storyScan.done }} / {{ bulkDownload.storyScan.total }}
              <v-progress-linear :model-value="storyScanPercent" class="mt-1" />
            </v-alert>
            <BulkDownloadStatus v-if="bulkDownload.hasRunFor('storyChara')" class="mt-2" />
            <p v-if="home.isEmpty" class="text-body-small text-medium-emphasis mt-2">保存先フォルダに、ダウンロード済みのデータがまだありません。</p>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>

    <v-row v-if="isGridSkeletonVisible" density="compact">
      <v-col class="d-flex flex-wrap ga-2">
        <v-skeleton-loader v-for="n in 24" :key="n" type="image" :width="THUMB_SIZE" :height="THUMB_SIZE" />
      </v-col>
    </v-row>

    <v-row v-if="isGridVisible" density="compact">
      <v-col>
        <ZipEntryGrid
          :entries="home.entries"
          :apply-thumbnail="thumbnailLoader.applyThumbnail"
          v-model:sort-mode="sortMode"
          :is-thumbnail-cache-enabled="isThumbnailCacheEnabled"
          :is-reloading="home.isScanning"
          @toggle-cache="onToggleCache"
          @select="onEntrySelect"
          @reload="home.reload"
        />
      </v-col>
    </v-row>

    <v-row v-if="selectedEntry" density="compact">
      <v-col>
        <EntryPlayer :entry="selectedEntry" @close="onBack" />
      </v-col>
    </v-row>
  </v-container>
</template>
