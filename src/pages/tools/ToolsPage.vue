<script setup lang="ts">
import { ref, computed, shallowRef, onMounted, watch } from 'vue';
import { browser } from 'wxt/browser';
import { clearAppData, exportAppData, importAppData, listAppStorageLabels } from '@/repository/appData';
import { formatSize } from '@/utils/textFormat';
import { toErrorMessage } from '@/utils/errorUtils';
import { useGameStore } from '@/store/gameStore';
import { useBulkDownloadStore } from '@/store/bulkDownloadStore';
import { loadGameField, type GameFieldTypeMap } from '@/repository/gameData/gameFields';
import StoryUnlock from './StoryUnlock.vue';
import LikeUp from './LikeUp.vue';
import SeitenSearch from './SeitenSearch.vue';

const gameStore = useGameStore();
const bulkDownload = useBulkDownloadStore();
const storageUsage = ref<{ local: number; session: number; indexedDb: number } | null>(null);
const gameData = shallowRef<Partial<Pick<GameFieldTypeMap, 'stories' | 'initData'>>>({});
const isGameDataLoading = ref(true);
let initDataLoadCount = 0;

const charaNames = computed(() => new Map((gameStore.views.charaList ?? []).map((row) => [row.id, row.name])));
const isToolDataLoading = computed(() => isGameDataLoading.value || gameStore.views.charaList === undefined);

const onExport = async () => {
  try {
    await exportAppData();
  } catch (e: unknown) {
    alert(`エクスポートに失敗しました。${toErrorMessage(e)}`);
  }
};

const onImport = async (e: Event) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try {
    const result = await importAppData(await file.text());
    if (!result.ok) {
      alert(`インポートに失敗しました。${result.message}`);
      return;
    }
    alert('インポートが完了しました。リロードします。');
  } catch (err: unknown) {
    alert(`インポートに失敗しました。リロードします。${toErrorMessage(err)}`);
  }
  location.reload();
};

const loadStorageUsage = async () => {
  const local = await browser.storage.local.getBytesInUse(null);
  let session = 0;
  try {
    session = await browser.storage.session.getBytesInUse(null);
  } catch {
    // NOTE: storage.sessionのgetBytesInUseに対応しないブラウザ（Firefoxなど）があるため、測れなければ0と表示する。
  }
  const { usage } = await navigator.storage.estimate();
  storageUsage.value = { local, session, indexedDb: usage ?? 0 };
};

const buildClearConfirmText = (): string => {
  const lines = listAppStorageLabels().map((label) => `・${label}`);
  if (bulkDownload.isActive) lines.push('・実行中の一括ダウンロード（停止します）');
  return `拡張機能のデータを削除します。元に戻すことはできません。\n${lines.join('\n')}`;
};

const onClearAll = async () => {
  if (!confirm(buildClearConfirmText())) return;
  try {
    await bulkDownload.halt();
    const stopped = await gameStore.stopAwaiting();
    if (!stopped.ok) throw new Error(stopped.message);
    await clearAppData();
    alert('全データを削除しました。リロードします。');
  } catch (e: unknown) {
    alert(`データの削除に失敗しました。リロードします。${toErrorMessage(e)}`);
  }
  location.reload();
};

const reloadInitData = async (): Promise<void> => {
  const loadId = ++initDataLoadCount;
  const initData = await loadGameField('initData');
  if (loadId === initDataLoadCount) gameData.value = { ...gameData.value, initData };
};

const loadGameData = async () => {
  try {
    const [stories] = await Promise.all([loadGameField('stories'), reloadInitData()]);
    gameData.value = { ...gameData.value, stories };
  } catch (e: unknown) {
    console.error('ゲームデータの読み込みに失敗', e);
  } finally {
    isGameDataLoading.value = false;
  }
};

void gameStore.ensureView('charaList');

watch(
  () => gameStore.fieldStamps.initData,
  () => reloadInitData().catch((e: unknown) => console.error('初期データの読み込みに失敗', e)),
);

onMounted(() => {
  void loadStorageUsage();
  void loadGameData();
});
</script>

<template>
  <v-container>
    <v-row>
      <v-col>
        <StoryUnlock :data="gameData" :chara-names="charaNames" :is-loading="isToolDataLoading" />
      </v-col>
    </v-row>

    <v-row>
      <v-col>
        <LikeUp :data="gameData" :chara-names="charaNames" :is-loading="isToolDataLoading" />
      </v-col>
    </v-row>

    <v-row>
      <v-col>
        <SeitenSearch />
      </v-col>
    </v-row>

    <v-row>
      <v-col>
        <v-card>
          <v-card-title>🗃️ アプリデータ</v-card-title>
          <v-card-text>
            <p class="text-body-medium">設定等のエクスポート/インポート</p>
            <div class="d-flex align-center ga-2 mt-1">
              <v-file-input max-width="120" accept="application/json" label="インポート" prepend-icon="" @change="onImport" />
              <v-btn @click="onExport" color="primary">エクスポート</v-btn>
            </div>

            <p class="text-body-medium mt-4">拡張機能のストレージ</p>
            <template v-if="storageUsage">
              <p class="text-body-medium">storage.local: {{ formatSize(storageUsage.local) }}</p>
              <p class="text-body-medium">storage.session: {{ formatSize(storageUsage.session) }}</p>
              <p class="text-body-medium">IndexedDB等: {{ formatSize(storageUsage.indexedDb) }}</p>
            </template>
            <v-btn @click="onClearAll" color="error" variant="outlined" size="small" class="mt-1">全データ削除</v-btn>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>
  </v-container>
</template>
