import fs from 'node:fs';
import type { Linter } from 'eslint';
import pluginVue from 'eslint-plugin-vue';
import { globalIgnores } from 'eslint/config';
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript';
import pluginOxlint from 'eslint-plugin-oxlint';
import skipFormatting from 'eslint-config-prettier/flat';

type ImportPattern = { group: Array<string>; message: string };

type ImportPath = { name: string; importNames: Array<string>; message: string };

type Module = { name: string; files: Array<string>; forbidden: ImportPattern };

type Layer = { name: string; files: Array<string>; allowedDirs: Array<string>; forbiddenImports?: Array<ImportPath>; modules?: Array<Module> };

const PAGE_DIRS = ['pages', 'components', 'store', 'router', 'plugins'];

const LAYER_DIRS = [...PAGE_DIRS, 'background', 'entrypoints', 'domain', 'repository', 'utils'];

// NOTE: ルートの画面は、src/pagesの直下のフォルダー1つが1画面。画面どうしで部品を共有するときは、src/componentsへ置く。
const ROUTE_DIRS = fs
  .readdirSync('src/pages', { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

const DOWNLOAD_DOMAIN_DIR = 'download';

const NON_DOWNLOAD_DOMAIN_DIRS = fs
  .readdirSync('src/domain', { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name !== DOWNLOAD_DOMAIN_DIR)
  .map((entry) => entry.name);

const BACKGROUND_OWNED_ITEMS: Array<ImportPath> = [
  {
    name: '@/domain/backgroundContract',
    importNames: ['bulkDownloadRunItem', 'bulkDownloadProgressItem'],
    message: '一括ダウンロードの記録と進捗の書き手はSWだけ。画面からは*Sourceを読む。',
  },
  {
    name: '@/repository/gameServer/gameSession',
    importNames: ['awaitingSinceItem', 'capturingItem', 'captureErrorsItem'],
    message: '再読み込みの待ち受けの状態の書き手はSWだけ。画面からは*Sourceを読み、開始と終了はgameStoreからSWへ頼む。',
  },
];

const LAYERS: Array<Layer> = [
  {
    name: 'page',
    files: [...PAGE_DIRS.map((dir) => `src/${dir}/**/*.{ts,vue}`), 'src/App.vue'],
    allowedDirs: [...PAGE_DIRS, 'domain', 'repository', 'utils'],
    forbiddenImports: BACKGROUND_OWNED_ITEMS,
    modules: [
      ...ROUTE_DIRS.map((dir) => ({
        name: `pages-${dir}`,
        files: [`src/pages/${dir}/**/*.{ts,vue}`],
        forbidden: {
          group: ROUTE_DIRS.filter((other) => other !== dir).map((other) => `@/pages/${other}/**`),
          message: '画面のフォルダーから、ほかの画面のフォルダーをimportしない。共有する部品はsrc/componentsへ置く。',
        },
      })),
      {
        name: 'components',
        files: ['src/components/**/*.{ts,vue}'],
        forbidden: { group: ['@/pages/**'], message: '共有の部品から、画面のフォルダーをimportしない。' },
      },
      {
        name: 'store',
        files: ['src/store/**/*.ts'],
        forbidden: { group: ['@/pages/**', '@/components/**'], message: 'storeから、画面や部品をimportしない。' },
      },
    ],
  },
  { name: 'background', files: ['src/background/**/*.ts'], allowedDirs: ['background', 'domain', 'repository', 'utils'] },
  {
    name: 'domain',
    files: ['src/domain/**/*.ts'],
    allowedDirs: ['domain', 'repository', 'utils'],
    modules: NON_DOWNLOAD_DOMAIN_DIRS.map((dir) => ({
      name: `domain-${dir}`,
      files: [`src/domain/${dir}/**/*.ts`],
      forbidden: {
        group: [`@/domain/${DOWNLOAD_DOMAIN_DIR}/**`],
        message: 'ダウンロード以外のdomain（ゲームの規則・一覧・ツール・再生）から、ダウンロードの手順をimportしない。',
      },
    })),
  },
  { name: 'repository', files: ['src/repository/**/*.ts'], allowedDirs: ['repository', 'utils'] },
  { name: 'utils', files: ['src/utils/**/*.ts'], allowedDirs: ['utils'] },
];

const PARENT_RELATIVE_IMPORT: ImportPattern = { group: ['../*'], message: '親フォルダーへは相対パスでなく@/で始まるパスでimportする。' };

const buildImportRule = (patterns: Array<ImportPattern>, paths: Array<ImportPath>): Linter.RulesRecord => ({
  'no-restricted-imports': ['error', { patterns: [PARENT_RELATIVE_IMPORT, ...patterns], paths }],
});

// NOTE: 同じルールを持つ設定は後のものが前のものを丸ごと上書きするため、層の中の決まりには層の決まりも含めて書く。
const layerBoundaries = LAYERS.flatMap(({ name, files, allowedDirs, forbiddenImports = [], modules = [] }): Array<Linter.Config> => {
  const layerPattern: ImportPattern = {
    group: LAYER_DIRS.filter((dir) => !allowedDirs.includes(dir)).map((dir) => `@/${dir}/**`),
    message: `この層（${name}）からimportしてよいのは${allowedDirs.join('・')}だけ。`,
  };
  return [
    { name: `app/layer-${name}`, files, rules: buildImportRule([layerPattern], forbiddenImports) },
    ...modules.map((module) => ({
      name: `app/module-${module.name}`,
      files: module.files,
      rules: buildImportRule([layerPattern, module.forbidden], forbiddenImports),
    })),
  ];
});

// NOTE: 画面と部品がダウンロードを動かすのはstore経由に限る。型だけは結果や要求の表示に使うため許す。
const downloadProcedureBoundary: Linter.Config = {
  name: 'app/download-procedures',
  files: ['src/pages/**/*.{ts,vue}', 'src/components/**/*.{ts,vue}'],
  rules: {
    '@typescript-eslint/no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: ['@/domain/download/**'],
            allowTypeImports: true,
            message: '画面と部品からは、ダウンロードの手順を型だけimportする。動かすときはstoreを通す。',
          },
        ],
      },
    ],
  },
};

export default defineConfigWithVueTs(
  {
    name: 'app/files-to-lint',
    files: ['**/*.{ts,mts,tsx,vue}'],
  },

  globalIgnores(['**/spine-ts/**', '**/.wxt/**', '**/.output/**']),

  pluginVue.configs['flat/essential'],
  vueTsConfigs.recommended,
  {
    rules: {
      // NOTE: oxlintは.vueのテンプレート内の参照を見られないため、.vueだけESLintに残る。
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-restricted-imports': ['error', { patterns: [PARENT_RELATIVE_IMPORT] }],
    },
  },
  ...layerBoundaries,
  downloadProcedureBoundary,
  // NOTE: oxlint担当のルールをESLintで切る。上書きされないよう最後に置く。
  ...(await pluginOxlint.buildFromConfigFile('./.oxlintrc.json')),
  skipFormatting,
);
