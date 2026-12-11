<script setup lang="ts">
import { computed, ref, shallowReactive } from 'vue';
import { mdiPlay } from '@mdi/js';
import { getNowSec } from '@/utils/clock';
import { useGameStore } from '@/store/gameStore';
import { useUiPrefsStore } from '@/store/settingsStore';
import { useHomeDirStore } from '@/store/homeDirStore';
import DownloadButton from '@/components/DownloadButton.vue';
import BulkDownloadStart from '@/components/bulkDownload/BulkDownloadStart.vue';
import type { AsmrRow } from '@/domain/listing/listRows';
import { fetchAsmrSampleVoiceUrl } from '@/repository/gameServer/asmrPage';
import { eventAssets } from '@/repository/gameServer/assetUrls';
import type { BulkDownloadScope } from '@/store/bulkDownloadStore';

type PurchaseBadge = { label: string; color: string };

const PURCHASE_BADGES = {
  free: { label: '無料', color: 'success' },
  owned: { label: '購入済み', color: 'success' },
  purchasable: { label: '購入可能', color: 'primary' },
  unavailable: { label: '購入不能', color: 'grey-darken-1' },
} satisfies Record<string, PurchaseBadge>;

const gameStore = useGameStore();
const uiPrefsStore = useUiPrefsStore();
const home = useHomeDirStore();

const nowSec = getNowSec();
const loadingSampleIds = shallowReactive(new Set<string>());
const sampleUrls = ref(new Map<string, string>());

const isNotDownloadedOnly = computed(() => (uiPrefsStore.uiPrefs.asmrList?.isNotDownloadedOnly ?? false) && home.isIndexed);

const setNotDownloadedOnly = async (value: boolean | null) => {
  const isChecking = value === true;
  if (isChecking && !(await home.ensureIndexed())) return;
  uiPrefsStore.setUiPref('asmrList', { isNotDownloadedOnly: isChecking });
};
const rows = computed((): ReadonlyArray<AsmrRow> => gameStore.views.asmrList ?? []);
const isListLoading = computed(() => gameStore.views.asmrList === undefined);
const items = computed(() =>
  rows.value.filter((x) => !isNotDownloadedOnly.value || !home.getSavedCompleteness('asmr', x.id)).map((x) => ({ ...x, badge: getPurchaseBadge(x) })),
);

const bulkDownloadScopes: ReadonlyArray<BulkDownloadScope> = [
  {
    key: 'all',
    name: '全て',
    label: 'ASMR',
    getCandidates: () => rows.value.filter((s) => s.isEnabled).map((s) => ({ id: s.id, name: s.name, isFullyUnlocked: true })),
  },
];

const getPurchaseBadge = (row: AsmrRow): PurchaseBadge => {
  if (row.isFree) return PURCHASE_BADGES.free;
  if (row.isOwned) return PURCHASE_BADGES.owned;
  const { start, end } = row.window;
  const isInWindow = (!start || nowSec >= start) && (!end || nowSec <= end);
  if (isInWindow) return PURCHASE_BADGES.purchasable;
  return PURCHASE_BADGES.unavailable;
};

const playSample = async (row: AsmrRow): Promise<void> => {
  if (loadingSampleIds.has(row.id) || sampleUrls.value.has(row.id) || !row.sampleId) return;
  loadingSampleIds.add(row.id);
  try {
    sampleUrls.value.set(row.id, await fetchAsmrSampleVoiceUrl(row.sampleId));
  } catch (e: unknown) {
    console.error(e);
    alert('サンプルを取得できませんでした。');
  } finally {
    loadingSampleIds.delete(row.id);
  }
};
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
                  ASMRのダウンロード
                  <ul>
                    <li>解放されていないASMRは情報が取れないためサンプル等のみダウンロード可能</li>
                    <li>ASMRを解放したらヘッダーのボタンから再読み込み</li>
                  </ul>
                </li>
              </ul>
            </v-expansion-panel-text>
          </v-expansion-panel>
        </v-expansion-panels>
      </v-col>
    </v-row>
    <v-row density="compact">
      <v-col>
        <v-card>
          <div class="d-flex align-center ga-2 flex-wrap px-4 py-2">
            <v-checkbox
              :model-value="isNotDownloadedOnly"
              label="未ダウンロードのみ表示"
              @update:model-value="setNotDownloadedOnly"
              hide-details="auto"
            />
            <v-spacer />
            <BulkDownloadStart origin="asmr" title="ASMRの一括ダウンロード" :scopes="bulkDownloadScopes" :is-disabled="isListLoading" />
          </div>
          <v-skeleton-loader v-if="isListLoading" type="article@4" />
          <v-list v-if="!isListLoading" :lines="false">
            <v-list-item v-for="item in items" :key="item.id" class="py-3">
              <template #prepend>
                <img
                  width="256"
                  height="144"
                  loading="lazy"
                  alt=""
                  class="d-block flex-shrink-0 me-4"
                  :src="eventAssets.getSectionThumbUrl(item.img)"
                />
              </template>
              <p class="d-flex align-center ga-2 mb-1">
                <v-chip size="small" variant="flat" :color="item.badge.color">{{ item.badge.label }}</v-chip>
                <span v-if="item.priceYen" class="text-body-small text-medium-emphasis">{{ item.priceYen.toLocaleString() }}円</span>
              </p>
              <h3 class="text-title-medium mb-1">{{ item.title }}</h3>
              <ul>
                <li v-for="chapter of item.chapters" :key="chapter.chId" :class="{ 'text-decoration-line-through': !item.isEnabled }">
                  {{ chapter.chId }} : {{ chapter.name }}
                </li>
              </ul>
              <template #append>
                <div class="d-flex flex-column align-end ga-2 pa-4">
                  <v-btn
                    v-if="item.sampleId && !sampleUrls.has(item.id)"
                    :prepend-icon="mdiPlay"
                    :loading="loadingSampleIds.has(item.id)"
                    variant="tonal"
                    @click="playSample(item)"
                  >
                    サンプル試聴
                  </v-btn>
                  <audio v-if="sampleUrls.has(item.id)" :src="sampleUrls.get(item.id)" controls autoplay />
                  <DownloadButton :request="{ kind: 'asmr', id: item.id }" is-saved-state-visible />
                </div>
              </template>
            </v-list-item>
          </v-list>
        </v-card>
      </v-col>
    </v-row>
  </v-container>
</template>
