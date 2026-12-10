<script setup lang="ts">
import { mdiGithub, mdiPlay, mdiFolderPlay, mdiOpenInNew, mdiRestart, mdiInformation, mdiStop, mdiPackageUp, mdiKeyAlert } from '@mdi/js';
import { computed, ref, onMounted } from 'vue';
import { browser } from 'wxt/browser';
import { useRoute, useRouter } from 'vue-router';
import { useGameStore } from '@/store/gameStore';
import { TOKEN_ERROR_MESSAGE } from '@/repository/gameServer/gameSession';
import { useHomeDirStore } from '@/store/homeDirStore';
import type { OkOrFailure } from '@/utils/errorUtils';
import { checkForUpdate, type UpdateInfo } from '@/repository/updateCheck';

const MENU_ROUTE_NAMES = ['Home', 'Story', 'Asmr', 'Tools', 'Others'];
const APP_VERSION = __APP_VERSION__;

const route = useRoute();
const router = useRouter();
const gameStore = useGameStore();
const home = useHomeDirStore();

const menuItems = MENU_ROUTE_NAMES.map((name) => ({ name, label: router.resolve({ name }).meta.label }));
const updateInfo = ref<UpdateInfo | null>(null);

const currentRouteLabel = computed(() => route.meta.label ?? '');
const openInTabUrl = computed(() => browser.runtime.getURL(`/app.html#${route.fullPath}`));
const isHomePermissionNeeded = computed(() => home.dirName !== '' && !home.isGranted);

const alertIfFailed = async (command: () => Promise<OkOrFailure>) => {
  const res = await command();
  if (!res.ok) alert(res.message);
};
const onRequestHomePermission = () => alertIfFailed(home.requestPermission);
const onStartAwaitingClick = () => alertIfFailed(gameStore.startAwaiting);
const onStopAwaitingClick = () => alertIfFailed(gameStore.stopAwaiting);

onMounted(async () => {
  updateInfo.value = await checkForUpdate();
});
</script>

<template>
  <v-app-bar>
    <v-app-bar-title class="header-title font-weight-bold d-none d-sm-flex">エンクリローダー{{ APP_VERSION }}</v-app-bar-title>
    <v-spacer />
    <v-menu>
      <template #activator="{ props }">
        <v-btn v-bind="props" variant="outlined" class="mx-2">▼{{ currentRouteLabel }}</v-btn>
      </template>

      <v-list>
        <v-list-item v-for="item in menuItems" :key="item.name" :to="{ name: item.name }" :title="item.label" />
      </v-list>
    </v-menu>
    <template #append>
      <v-btn
        v-if="updateInfo"
        :href="updateInfo.releaseUrl"
        target="_blank"
        rel="noopener noreferrer"
        :icon="mdiPackageUp"
        color="amber"
        class="update-pulse"
        :title="`新しいバージョン${updateInfo.latestVersion}があります。`"
      />
      <v-btn href="https://github.com/Connect-a/ancl-loader" target="_blank" rel="noopener noreferrer" :icon="mdiGithub" title="GitHub" />
      <v-btn :to="{ name: 'Player' }" :icon="mdiPlay" color="blue" title="プレイヤー" />
      <v-btn :to="{ name: 'FolderPlayer' }" :icon="mdiFolderPlay" color="blue" title="フォルダプレイヤー" />
      <v-btn :to="{ name: 'News' }" :icon="mdiInformation" color="blue" title="お知らせ" />
      <v-btn :href="openInTabUrl" target="_blank" :icon="mdiOpenInNew" color="green" title="タブで開く" />
      <v-chip
        v-if="gameStore.tokenState === 'dead'"
        size="small"
        variant="flat"
        color="error"
        :prepend-icon="mdiKeyAlert"
        :title="TOKEN_ERROR_MESSAGE"
        class="me-2"
      >
        要再読込
      </v-chip>
      <v-chip
        v-if="isHomePermissionNeeded"
        size="small"
        variant="flat"
        color="warning"
        title="クリックでホームディレクトリの許可を求めます"
        class="me-2"
        @click="onRequestHomePermission"
      >
        フォルダ要許可
      </v-chip>
      <v-btn v-if="!gameStore.isAwaiting" :icon="mdiRestart" color="cyan" title="再読み込みの待ち受けを開始" @click="onStartAwaitingClick" />
      <v-btn
        v-if="gameStore.isAwaiting"
        icon
        color="red-lighten-1"
        title="再読み込みを待ち受け中。クリックでキャンセル。"
        @click="onStopAwaitingClick"
      >
        <v-progress-circular indeterminate :size="24" :width="2" color="white" />
        <v-icon :icon="mdiStop" size="12" class="position-absolute" />
      </v-btn>
    </template>
  </v-app-bar>
</template>

<style scoped>
@layer app-components {
  .header-title :deep(.v-toolbar-title__placeholder) {
    overflow: visible;
  }

  @keyframes update-pulse {
    0%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0.4;
    }
  }
  .update-pulse {
    animation: update-pulse 1.6s ease-in-out infinite;
  }
  @media (prefers-reduced-motion: reduce) {
    .update-pulse {
      animation: none;
    }
  }
}
</style>
