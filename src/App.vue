<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router';
import MainHeader from '@/components/MainHeader.vue';
import HomeDirRequiredDialog from '@/components/HomeDirRequiredDialog.vue';
import { useGameStore } from '@/store/gameStore';
import { mdiChevronUp } from '@mdi/js';
import { ref, computed, watch, onMounted } from 'vue';
import { useGoTo } from 'vuetify';
import { isFieldFresh, type GameField } from '@/repository/gameData/gameFields';
import { hasReleaseNote } from '@/repository/updateCheck';
import { useUiPrefsStore } from '@/store/settingsStore';

type LoadState = 'ok' | 'loading' | 'error' | 'missing';

const LOAD_FIELDS: ReadonlyArray<{ key: GameField; label: string }> = [
  { key: 'initData', label: '初期データ' },
  { key: 'specificVoice', label: '固有ボイス' },
  { key: 'characters', label: 'キャラクター' },
  { key: 'stories', label: 'ストーリー' },
  { key: 'enemy', label: 'エネミー' },
  { key: 'battleEvent', label: 'バトルイベント' },
  { key: 'battleMain', label: 'バトルメイン' },
  { key: 'battleLimited', label: 'バトル限定/外伝' },
  { key: 'event', label: 'イベント情報' },
  { key: 'radio', label: 'ラジオ' },
  { key: 'voice', label: 'ASMR' },
];
const LOAD_STATE_COLORS: Record<LoadState, string> = { ok: 'success', loading: 'info', error: 'error', missing: 'orange' };
const SCROLL_TOP_VISIBLE_FROM_PX = 300;
const APP_VERSION = __APP_VERSION__;

const route = useRoute();
const router = useRouter();
const goTo = useGoTo();
const gameStore = useGameStore();
const uiPrefsStore = useUiPrefsStore();

const isScrollTopVisible = ref(false);
const isReleaseNoticeOpen = ref(false);

const loadStatus = computed(() =>
  LOAD_FIELDS.map((f) => {
    const state = getLoadState(f.key);
    return { label: formatLoadLabel(f.label, state), state };
  }),
);
const failedLoadStatus = computed(() => loadStatus.value.filter((s) => s.state === 'error'));
const isViewMissing = computed(() => {
  const name = route.meta.view;
  if (!name) return false;
  return gameStore.views[name] === null && !gameStore.failedViewNames.has(name);
});
const isViewMissingNoticeVisible = computed(() => !gameStore.isAwaiting && isViewMissing.value);
const isPageVisible = computed(() => !gameStore.isAwaiting && !isViewMissing.value);

const getLoadState = (key: GameField): LoadState => {
  if (isFieldFresh(gameStore.fieldCapturedAt, gameStore.awaitingSince, key)) return 'ok';
  if (gameStore.capturingFields.includes(key)) return 'loading';
  if (gameStore.captureErrorFields.includes(key)) return 'error';
  return 'missing';
};
const formatLoadLabel = (label: string, state: LoadState): string => {
  if (state === 'error') return `${label}：形式不正のため取得失敗`;
  return label;
};
const onScroll = () => {
  isScrollTopVisible.value = window.scrollY > SCROLL_TOP_VISIBLE_FROM_PX;
};
const markReleaseNoticeSeen = () => {
  uiPrefsStore.setUiPref('releaseNotice', { lastSeenVersion: APP_VERSION });
  isReleaseNoticeOpen.value = false;
};
const openReleaseNote = () => {
  markReleaseNoticeSeen();
  void router.push({ name: 'News', query: { version: APP_VERSION } });
};

onMounted(async () => {
  await uiPrefsStore.waitUntilReady();
  if (uiPrefsStore.uiPrefs.releaseNotice?.lastSeenVersion === APP_VERSION) return;
  if (!hasReleaseNote(APP_VERSION)) {
    markReleaseNoticeSeen();
    return;
  }
  isReleaseNoticeOpen.value = true;
});

watch(
  () => gameStore.isAwaiting,
  (isAwaiting) => {
    if (isAwaiting && route.name !== 'Home') void router.push({ name: 'Home' });
  },
);
</script>

<template>
  <v-app>
    <MainHeader />
    <v-main>
      <v-container v-if="gameStore.loadFailures.length > 0">
        <v-alert type="error" title="保存データの読み込みに失敗しました。">
          <ul>
            <li v-for="f in gameStore.loadFailures" :key="f.label">{{ f.label }}：{{ f.message }}</li>
          </ul>
        </v-alert>
      </v-container>

      <v-container v-if="isViewMissingNoticeVisible">
        <v-card>
          <v-card-title>🚨ヘッダーの情報更新ボタンを押すべき</v-card-title>
          <v-card-text v-if="failedLoadStatus.length > 0" class="d-flex flex-wrap ga-1">
            <v-chip v-for="s in failedLoadStatus" :key="s.label" size="x-small" variant="flat" :color="LOAD_STATE_COLORS[s.state]">
              {{ s.label }}
            </v-chip>
          </v-card-text>
        </v-card>
      </v-container>

      <v-container v-if="gameStore.isAwaiting">
        <v-card>
          <v-card-title>📡最新のゲームデータを待ち受け中…</v-card-title>
          <v-card-text>
            <p>エンジェリックリンクを開いて「ゲームスタート」してください。</p>
            <ul>
              <li>
                <a href="https://play.games.dmm.com/game/angelic/" target="_blank" rel="noopener noreferrer">エンジェリックリンク</a>
              </li>
              <li>
                <a href="https://play.games.dmm.co.jp/game/angelicr/" target="_blank" rel="noopener noreferrer">エンジェリックリンクR🔞</a>
              </li>
            </ul>
            <ul class="plain-list d-flex flex-wrap ga-1" aria-label="取得状況">
              <li v-for="s in loadStatus" :key="s.label" class="d-flex">
                <v-chip size="x-small" variant="flat" :color="LOAD_STATE_COLORS[s.state]">
                  <v-progress-circular v-if="s.state === 'loading'" indeterminate size="10" width="2" class="me-1" />
                  {{ s.label }}
                </v-chip>
              </li>
            </ul>
            <p class="text-body-small text-medium-emphasis mt-1">
              ※ 固有ボイスは再取得できたときのみ上書きされます（取得できなくても以前の値を保持）。
            </p>
          </v-card-text>
        </v-card>
      </v-container>

      <router-view v-if="isPageVisible" />
      <v-fab
        v-model="isScrollTopVisible"
        v-scroll="onScroll"
        :icon="mdiChevronUp"
        color="primary"
        size="large"
        app
        appear
        title="ページの先頭へ"
        @click="goTo(0)"
      />
      <v-dialog v-model="isReleaseNoticeOpen" max-width="480" persistent>
        <v-card>
          <v-card-title>🎉バージョン{{ APP_VERSION }}になりました</v-card-title>
          <v-card-text>追加された機能と、お願いしたいことをお知らせにまとめました。</v-card-text>
          <v-card-actions>
            <v-btn variant="text" @click="markReleaseNoticeSeen">閉じる</v-btn>
            <v-spacer />
            <v-btn color="primary" variant="flat" @click="openReleaseNote">お知らせを見る</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>
      <HomeDirRequiredDialog />
    </v-main>
  </v-app>
</template>
