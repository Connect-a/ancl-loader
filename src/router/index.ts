import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router';
import type { ViewName } from '@/domain/listing/listViews';
import { useGameStore } from '@/store/gameStore';
import { useUiPrefsStore } from '@/store/settingsStore';

declare module 'vue-router' {
  interface RouteMeta {
    label?: string;
    view?: ViewName;
  }
}

const routes: Array<RouteRecordRaw> = [
  {
    path: '/',
    name: 'Home',
    component: () => import('@/pages/charaList/CharaListPage.vue'),
    meta: { label: 'キャラクター', view: 'charaList' },
  },
  {
    path: '/story',
    name: 'Story',
    component: () => import('@/pages/storyList/StoryListPage.vue'),
    meta: { label: 'ストーリー', view: 'storyList' },
  },
  { path: '/others', name: 'Others', component: () => import('@/pages/others/OthersPage.vue'), meta: { label: 'そのた' } },
  { path: '/tools', name: 'Tools', component: () => import('@/pages/tools/ToolsPage.vue'), meta: { label: 'ツール' } },
  { path: '/player', name: 'Player', component: () => import('@/pages/zipViewer/ZipViewerPage.vue'), meta: { label: 'プレイヤー' } },
  { path: '/asmr', name: 'Asmr', component: () => import('@/pages/asmrList/AsmrListPage.vue'), meta: { label: 'ASMR', view: 'asmrList' } },
  { path: '/news', name: 'News', component: () => import('@/pages/news/NewsPage.vue'), meta: { label: 'お知らせ' } },
  {
    path: '/folderPlayer',
    name: 'FolderPlayer',
    component: () => import('@/pages/folderPlayer/FolderPlayerPage.vue'),
    meta: { label: 'フォルダプレイヤー' },
  },
  {
    path: '/bulkDownload',
    name: 'BulkDownload',
    component: () => import('@/pages/bulkDownload/BulkDownloadPage.vue'),
    meta: { label: '一括ダウンロード' },
  },
];

const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior: (to, from, savedPosition) => {
    if (to.path === from.path) return false;
    return savedPosition ?? { top: 0 };
  },
});

router.beforeResolve(async (to) => {
  if (to.meta.view) void useGameStore().ensureView(to.meta.view);
  await useUiPrefsStore().waitUntilReady();
});

export default router;
