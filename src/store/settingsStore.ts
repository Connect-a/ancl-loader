import { defineStore } from 'pinia';
import { ref, toRaw, watch, getCurrentScope, onScopeDispose, type Ref } from 'vue';
import { storage } from '@wxt-dev/storage';
import { warnOnRejection } from '@/utils/asyncControl';
import type { DetailFilter, SortTarget, StatMode } from '@/domain/game/charaAttributes';
import type { BulkIntervalMin } from '@/domain/backgroundContract';
import { canPageWrite, joinPageWriters } from '@/repository/appData';
import {
  createDefaultPlayerSettings,
  playerSettingsItem,
  type PlayerSettings,
  type VoicevoxParams,
  type WebSpeechSetting,
} from '@/repository/playerSettings';
import { charaImportUrlItem, importAdditionalData } from '@/repository/gameData/additionalData';
import { toErrorMessage, type OkOrFailure } from '@/utils/errorUtils';
import { useGameStore, useStoredRefs } from '@/store/gameStore';

export type CharaListPrefs = {
  page: number;
  keyword: string;
  profileKeyword: string;
  filter: DetailFilter;
  isBattleIconsVisible: boolean;
  isSortOpen: boolean;
  isFilterOpen: boolean;
  sort: SortTarget;
  isSortDesc: boolean;
  statMode: StatMode;
};

export type EntrySortMode = (typeof ENTRY_SORT_MODES)[number];

type EntryListPrefs = {
  sortMode: EntrySortMode;
  isThumbnailCacheEnabled: boolean;
};

type DownloadFilterPrefs = { isNotDownloadedOnly: boolean };

export type BulkDownloadUnlockedMode = (typeof BULK_DOWNLOAD_UNLOCKED_MODES)[number];

type BulkDownloadFormPrefs = {
  intervalMin: BulkIntervalMin;
  scope: string;
  isOverwriting: boolean;
  unlockedMode: BulkDownloadUnlockedMode;
  isIdDescending: boolean;
};

type ReleaseNoticePrefs = { lastSeenVersion: string };

type UiPrefs = {
  releaseNotice?: ReleaseNoticePrefs;
  charaList?: Partial<CharaListPrefs>;
  entryList?: Partial<EntryListPrefs>;
  storyList?: Partial<DownloadFilterPrefs>;
  asmrList?: Partial<DownloadFilterPrefs>;
  bulkDownloadForm?: Partial<BulkDownloadFormPrefs>;
};

type SettingRefs = { [K in keyof PlayerSettings]: Ref<PlayerSettings[K]> };

const ENTRY_SORT_MODES = ['name', 'date'] as const;
const DEFAULT_ENTRY_SORT_MODE: EntrySortMode = 'name';

const BULK_DOWNLOAD_UNLOCKED_MODES = ['priority', 'only'] as const;
const DEFAULT_BULK_DOWNLOAD_UNLOCKED_MODE: BulkDownloadUnlockedMode = 'priority';

const uiPrefsItem = storage.defineItem<UiPrefs>('local:uiPrefs', { fallback: {} });

export const VOLUME_MASTER = {
  bgm: 0.5,
  se: 0.5,
  zipVoice: 1.0,
  voicevox: 1.0,
  webSpeech: 1.0,
} as const;

const SAVE_DEBOUNCE_MS = 1000;

export const resolveEntrySortMode = (value: string | undefined): EntrySortMode =>
  ENTRY_SORT_MODES.find((m) => m === value) ?? DEFAULT_ENTRY_SORT_MODE;

export const resolveBulkDownloadUnlockedMode = (value: string | undefined): BulkDownloadUnlockedMode =>
  BULK_DOWNLOAD_UNLOCKED_MODES.find((m) => m === value) ?? DEFAULT_BULK_DOWNLOAD_UNLOCKED_MODE;

const createDefaultVoicevoxParams = (): VoicevoxParams => ({
  speedScale: 1.0,
  pitchScale: 0.0,
  intonationScale: 1.0,
});

const createDefaultWebSpeechSetting = (): WebSpeechSetting => ({
  voice: '',
  rate: 1.7,
  pitch: 1.0,
});

const createSettings = (): SettingRefs =>
  Object.fromEntries(Object.entries(createDefaultPlayerSettings()).map(([key, value]) => [key, ref(value)])) as SettingRefs;

// NOTE: 各タブは自分の持つ値の全体を保存するため、アプリのタブを2つ開いて変えると、最後に書いたタブの値が残る。これは許容している。
const createDebouncedWriter = <TValue>(write: (value: TValue) => Promise<unknown>) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: (() => TValue) | null = null;

  joinPageWriters();

  const flush = () => {
    const getSnapshot = pending;
    pending = null;
    clearTimeout(timer);
    timer = undefined;
    if (!getSnapshot || !canPageWrite()) return;
    warnOnRejection('settingsStore: 設定の書き込みに失敗', write(getSnapshot()));
  };

  const onHide = () => {
    if (document.visibilityState === 'hidden') flush();
  };

  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', onHide);
  onScopeDispose(() => {
    flush();
    window.removeEventListener('pagehide', flush);
    document.removeEventListener('visibilitychange', onHide);
  });

  return {
    push: (snapshot: () => TValue) => {
      if (!canPageWrite()) return;
      pending = snapshot;
      clearTimeout(timer);
      timer = setTimeout(flush, SAVE_DEBOUNCE_MS);
    },
  };
};

export const usePlayerSettingsStore = defineStore('playerSettings', () => {
  const settings = createSettings();
  const { voicevoxStyleMap, voicevoxParamsMap, webSpeechSettings } = settings;
  const entries = Object.entries(settings) as Array<[keyof PlayerSettings, Ref<unknown>]>;
  const storeScope = getCurrentScope()!;
  const writer = createDebouncedWriter((v: PlayerSettings) => playerSettingsItem.setValue(v));

  const getVoicevoxParams = (speaker: string): VoicevoxParams => voicevoxParamsMap.value[speaker] ?? createDefaultVoicevoxParams();

  const setVoicevoxParam = <K extends keyof VoicevoxParams>(speaker: string, key: K, value: VoicevoxParams[K]) => {
    voicevoxParamsMap.value[speaker] = { ...getVoicevoxParams(speaker), [key]: value };
  };

  const setVoicevoxStyle = (speaker: string, styleId: number) => {
    voicevoxStyleMap.value[speaker] = styleId;
  };

  const getWebSpeechSetting = (speaker: string): WebSpeechSetting => webSpeechSettings.value[speaker] ?? createDefaultWebSpeechSetting();

  const setWebSpeechSetting = <K extends keyof WebSpeechSetting>(speaker: string, key: K, value: WebSpeechSetting[K]) => {
    webSpeechSettings.value[speaker] = { ...getWebSpeechSetting(speaker), [key]: value };
  };

  const createSnapshot = (): PlayerSettings => Object.fromEntries(entries.map(([key, target]) => [key, toRaw(target.value)])) as PlayerSettings;

  const restoreSettings = async (): Promise<void> => {
    const cfg = await playerSettingsItem.getValue();
    for (const [key, target] of entries) {
      const stored = cfg[key];
      if (stored === undefined) continue;
      const current = target.value;
      if (current !== null && typeof current === 'object') Object.assign(current, stored);
      else target.value = stored;
    }
    // NOTE: 復元前から監視すると、デフォルト値で全設定を上書きする。読めなかったときも、保存された設定を守るため監視しない。
    storeScope.run(() =>
      watch(
        entries.map(([, target]) => target),
        () => writer.push(createSnapshot),
        { deep: true },
      ),
    );
  };

  const ready = useGameStore().trackLoad('プレイヤーの設定', restoreSettings());

  return {
    ...settings,
    waitUntilReady: () => ready,
    getVoicevoxParams,
    setVoicevoxParam,
    setVoicevoxStyle,
    getWebSpeechSetting,
    setWebSpeechSetting,
  };
});

export const useUiPrefsStore = defineStore('uiPrefs', () => {
  const uiPrefs = ref<UiPrefs>({});
  // NOTE: 読めなかったときは、保存された値を空の値で上書きしないよう書き込まない。
  let isRestored = false;
  const writer = createDebouncedWriter((prefs: UiPrefs) => uiPrefsItem.setValue(prefs));

  const setUiPref = <K extends keyof UiPrefs>(key: K, patch: NonNullable<UiPrefs[K]>): void => {
    const current = toRaw(uiPrefs.value);
    // NOTE: 呼び出し側のreactiveな値を共有しないよう、重ねた結果を複製して持つ。保存はProxyを含まない生の値で行う。
    const merged = JSON.parse(JSON.stringify({ ...current[key], ...patch })) as UiPrefs[K];
    uiPrefs.value = { ...current, [key]: merged };
    if (isRestored) writer.push(() => toRaw(uiPrefs.value));
  };

  const restoreUiPrefs = async (): Promise<void> => {
    uiPrefs.value = await uiPrefsItem.getValue();
    isRestored = true;
  };

  const ready = useGameStore().trackLoad('画面の設定', restoreUiPrefs());

  return {
    uiPrefs,
    waitUntilReady: () => ready,
    setUiPref,
  };
});

export const useAdditionalDataStore = defineStore('additionalData', () => {
  const { charaImportUrl } = useStoredRefs('追加データのURL', { charaImportUrl: charaImportUrlItem }).refs;

  const applyAdditionalData = async (): Promise<OkOrFailure> => {
    const url = charaImportUrl.value;
    if (!url) return { ok: true };
    try {
      await charaImportUrlItem.setValue(url);
    } catch (e: unknown) {
      return { ok: false, message: `追加データのURLを保存できませんでした: ${toErrorMessage(e)}` };
    }
    return importAdditionalData(url);
  };

  return { charaImportUrl, applyAdditionalData };
});
