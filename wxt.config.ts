import { defineConfig } from 'wxt';
import vuetify from 'vite-plugin-vuetify';
import { version } from './package.json' with { type: 'json' };

export default defineConfig({
  srcDir: 'src',
  imports: false,
  webExt: { disabled: true },
  modules: ['@wxt-dev/module-vue', '@wxt-dev/auto-icons'],
  manifest: {
    name: `エンクリローダー ${version}`,
    description: 'エンジェリックリンクの非公式リソースローダー',
    minimum_chrome_version: '144',
    permissions: ['debugger', 'webNavigation', 'storage', 'unlimitedStorage', 'alarms', 'notifications'],
    host_permissions: ['http://localhost:50021/*'],
  },
  hooks: {
    // NOTE: auto-iconsはmanifest.iconsのみ設定するため、actionにも反映する。
    'build:manifestGenerated': (_wxt, manifest) => {
      const icons = manifest.icons ?? { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' };
      manifest.action = { ...manifest.action, default_icon: icons };
    },
  },
  vite: () => ({
    build: { target: 'esnext' },
    plugins: [vuetify({ autoImport: true })],
    define: { __APP_VERSION__: JSON.stringify(version) },
    // HACK: 開発サーバーでVuetifyの重なり順管理が二重に読まれ、メニューが背面に隠れるため事前バンドルする。
    optimizeDeps: {
      include: [
        'vuetify/components/VOverlay',
        'vuetify/components/VDialog',
        'vuetify/components/VMenu',
        'vuetify/components/VSelect',
        'vuetify/components/VTooltip',
      ],
    },
  }),
});
