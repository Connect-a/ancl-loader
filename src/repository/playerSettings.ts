import { storage } from '@wxt-dev/storage';

export type WebSpeechSetting = { voice: string; rate: number; pitch: number };
export type VoicevoxParams = { speedScale: number; pitchScale: number; intonationScale: number };

export type SideTab = (typeof SIDE_TABS)[number];

export type ZipViewerCardTheme = 'dark' | 'light';
type ZipViewerCardStyle = { fontSize: number; theme: ZipViewerCardTheme; width: string; opacity: number };

export type PlayerSettings = {
  bgmVolume: number;
  isBgmMuted: boolean;
  zipVoiceVolume: number;
  isZipVoiceMuted: boolean;
  voicevoxVolume: number;
  isVoicevoxMuted: boolean;
  webSpeechVolume: number;
  isWebSpeechMuted: boolean;
  seVolume: number;
  isSeMuted: boolean;
  isTtsEnabled: boolean;
  isVoicevoxEnabled: boolean;
  voicevoxUrl: string;
  voicevoxSpeakerId: number | null;
  voicevoxStyleMap: Record<string, number>;
  voicevoxParamsMap: Record<string, VoicevoxParams>;
  webSpeechSettings: Record<string, WebSpeechSetting>;
  isAutoPlay: boolean;
  isSidePanelOpen: boolean;
  sidePanelRatio: number;
  sidePanelTab: SideTab;
  isSidePanelVertical: boolean;
  isSidePanelOriginalSize: boolean;
  zipViewerVolume: number;
  zipViewerCardStyle: ZipViewerCardStyle;
};

const SIDE_TABS = ['sd', 'standing', 'gravure', 'other'] as const;

export const playerSettingsItem = storage.defineItem<Partial<PlayerSettings>>('local:playerSettings', { fallback: {} });

const PLAYER_SETTING_CHECKS: Partial<Record<keyof PlayerSettings, (v: unknown) => boolean>> = {
  voicevoxSpeakerId: (v) => v === null || typeof v === 'number',
  sidePanelTab: (v) => typeof v === 'string' && isSideTab(v),
};

export const isSideTab = (s: string): s is SideTab => (SIDE_TABS as ReadonlyArray<string>).includes(s);

export const createDefaultPlayerSettings = (): PlayerSettings => ({
  bgmVolume: 0.5,
  isBgmMuted: false,
  zipVoiceVolume: 0.5,
  isZipVoiceMuted: false,
  voicevoxVolume: 0.5,
  isVoicevoxMuted: false,
  webSpeechVolume: 0.5,
  isWebSpeechMuted: false,
  seVolume: 0.5,
  isSeMuted: false,
  isTtsEnabled: true,
  isVoicevoxEnabled: false,
  voicevoxUrl: 'http://localhost:50021',
  voicevoxSpeakerId: null,
  voicevoxStyleMap: {},
  voicevoxParamsMap: {},
  webSpeechSettings: {},
  isAutoPlay: false,
  isSidePanelOpen: false,
  sidePanelRatio: 0.25,
  sidePanelTab: 'standing',
  isSidePanelVertical: false,
  isSidePanelOriginalSize: false,
  zipViewerVolume: 0.5,
  zipViewerCardStyle: { fontSize: 1, theme: 'dark', width: 'initial', opacity: 1 },
});

const isRecord = (v: unknown): v is Record<string, unknown> => v != null && typeof v === 'object' && !Array.isArray(v);

const getValueKind = (v: unknown): string => {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
};

const isPlayerSettingValid = (key: keyof PlayerSettings, value: unknown, defaults: PlayerSettings): boolean => {
  const check = PLAYER_SETTING_CHECKS[key];
  if (check) return check(value);
  return getValueKind(value) === getValueKind(defaults[key]);
};

export const decodePlayerSettings = (raw: unknown): Partial<PlayerSettings> | undefined => {
  if (!isRecord(raw)) return undefined;
  const defaults = createDefaultPlayerSettings();
  const keys = Object.keys(defaults) as Array<keyof PlayerSettings>;
  const valid = keys.filter((key) => isPlayerSettingValid(key, raw[key], defaults));
  if (!valid.length) return undefined;
  return Object.fromEntries(valid.map((key) => [key, raw[key]]));
};
