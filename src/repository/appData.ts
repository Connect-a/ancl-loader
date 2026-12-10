import { browser } from 'wxt/browser';
import { storage } from '@wxt-dev/storage';
import { toErrorMessage, type OkOrFailure } from '@/utils/errorUtils';
import { getNowMs } from '@/utils/clock';
import { formatFileTimestamp } from '@/utils/textFormat';
import {
  charaImportUrlItem,
  isAdditionalRecord,
  loadAdditionalRecords,
  persistAdditionalData,
  type AdditionalRecord,
} from '@/repository/gameData/additionalData';
import { clearGameFields } from '@/repository/gameData/gameFields';
import { clearViews } from '@/repository/gameData/viewCache';
import { homeDirHandle } from '@/repository/home/homeDirectory';
import { decodePlayerSettings, playerSettingsItem, type PlayerSettings } from '@/repository/playerSettings';

type PageWritersMessage = 'suspend' | 'reload';

type AppBackup = {
  charaImportUrl?: string;
  additionalData?: Array<AdditionalRecord>;
  playerSettings?: Partial<PlayerSettings>;
};

type AppStoragePlace = { label: string; clear: () => Promise<void> };

const PAGE_WRITERS_CHANNEL_NAME = 'ancl:pageWriters';
const PAGE_WRITERS_LOCK_NAME = 'ancl:pageWriters';
const PAGE_WRITERS_SUSPEND_TIMEOUT_MS = 5000;

let pageWritersChannel: BroadcastChannel | null = null;
let isPageWritingSuspended = false;
let releasePageWritersLock = (): void => {};

const APP_STORAGE_PLACES: ReadonlyArray<AppStoragePlace> = [
  {
    label: 'ゲームデータと一覧のキャッシュ',
    clear: async () => {
      await clearGameFields();
      await clearViews();
    },
  },
  { label: 'ホームディレクトリの指定', clear: () => homeDirHandle.clear() },
  { label: '設定と追加データ', clear: () => browser.storage.local.clear() },
  { label: '実行中の状態', clear: () => browser.storage.session.clear() },
];

const suspendLocalWriting = (): void => {
  isPageWritingSuspended = true;
  releasePageWritersLock();
};

const onPageWritersMessage = ({ data }: MessageEvent<PageWritersMessage>): void => {
  if (data === 'suspend') suspendLocalWriting();
  if (data === 'reload') location.reload();
};

const getPageWritersChannel = (): BroadcastChannel => {
  if (pageWritersChannel) return pageWritersChannel;
  pageWritersChannel = new BroadcastChannel(PAGE_WRITERS_CHANNEL_NAME);
  pageWritersChannel.addEventListener('message', onPageWritersMessage);
  void navigator.locks.request(
    PAGE_WRITERS_LOCK_NAME,
    { mode: 'shared' },
    () =>
      new Promise<void>((resolve) => {
        if (isPageWritingSuspended) resolve();
        else releasePageWritersLock = resolve;
      }),
  );
  return pageWritersChannel;
};

const isTimeoutError = (e: unknown): boolean => e instanceof DOMException && e.name === 'TimeoutError';

const waitForOtherPageWriters = async (): Promise<void> => {
  try {
    await navigator.locks.request(
      PAGE_WRITERS_LOCK_NAME,
      { mode: 'exclusive', signal: AbortSignal.timeout(PAGE_WRITERS_SUSPEND_TIMEOUT_MS) },
      async () => {},
    );
  } catch (e: unknown) {
    if (!isTimeoutError(e)) throw e;
    console.warn('appData: 書き込みの停止に応答しないページがあるため待たずに進める');
  }
};

const runWithPageWritersSuspended = async (task: () => Promise<void>): Promise<void> => {
  const channel = getPageWritersChannel();
  suspendLocalWriting();
  channel.postMessage('suspend' satisfies PageWritersMessage);
  await waitForOtherPageWriters();
  try {
    await task();
  } finally {
    channel.postMessage('reload' satisfies PageWritersMessage);
  }
};

// NOTE: 設定をまとめて消す・取り込むときに、このページの書き込みを止めて読み込み直せるよう、ページの書き手として登録する。
export const joinPageWriters = (): void => {
  getPageWritersChannel();
};

export const canPageWrite = (): boolean => !isPageWritingSuspended;

const downloadJsonFile = (data: unknown, filenamePrefix: string): void => {
  const a = document.createElement('a');
  a.download = `${filenamePrefix}-${formatFileTimestamp(getNowMs())}.json`;
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.click();
  URL.revokeObjectURL(a.href);
};

const isRecord = (v: unknown): v is Record<string, unknown> => v != null && typeof v === 'object' && !Array.isArray(v);

const decodeAdditionalData = (raw: unknown): Array<AdditionalRecord> | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const records = raw.filter(isAdditionalRecord);
  if (!records.length) return undefined;
  return records;
};

const decodeCharaImportUrl = (raw: unknown): string | undefined => {
  if (typeof raw !== 'string' || !raw) return undefined;
  return raw;
};

const decodeAppBackup = (data: Record<string, unknown>): AppBackup => ({
  charaImportUrl: decodeCharaImportUrl(data.charaImportUrl),
  additionalData: decodeAdditionalData(data.additionalData),
  playerSettings: decodePlayerSettings(data.playerSettings),
});

const readAppBackup = async (): Promise<AppBackup> => ({
  charaImportUrl: (await charaImportUrlItem.getValue()) || undefined,
  additionalData: await loadAdditionalRecords(),
  playerSettings: await playerSettingsItem.getValue(),
});

// NOTE: 追加データはロックの中で今の分と混ぜて書くため失敗しうる。先に書き、失敗したらほかの項目は書かない。
const writeAppBackup = async ({ charaImportUrl, additionalData, playerSettings }: AppBackup): Promise<void> => {
  if (additionalData) await persistAdditionalData(additionalData);
  const items: Parameters<typeof storage.setItems>[0] = [];
  if (charaImportUrl !== undefined) items.push({ item: charaImportUrlItem, value: charaImportUrl });
  if (playerSettings !== undefined) items.push({ item: playerSettingsItem, value: playerSettings });
  await storage.setItems(items);
};

export const exportAppData = async (): Promise<void> => {
  downloadJsonFile(await readAppBackup(), 'ancl-loader-data');
};

// NOTE: ok: falseのときは何も書かず、書き込みも止めない。成功や例外のときはこのページの書き込みも止めたままになるため、呼び出し側が読み込み直す。
export const importAppData = async (text: string): Promise<OkOrFailure> => {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e: unknown) {
    return { ok: false, message: `ファイルの内容が不正です。${toErrorMessage(e)}` };
  }
  if (!isRecord(data)) return { ok: false, message: 'ファイルの内容が不正です。' };
  const backup = decodeAppBackup(data);
  if (Object.values(backup).every((v) => v === undefined)) return { ok: false, message: 'インポートできる項目がありませんでした。' };
  await runWithPageWritersSuspended(() => writeAppBackup(backup));
  return { ok: true };
};

export const listAppStorageLabels = (): Array<string> => APP_STORAGE_PLACES.map((p) => p.label);

export const clearAppData = (): Promise<void> =>
  runWithPageWritersSuspended(async () => {
    for (const place of APP_STORAGE_PLACES) await place.clear();
  });
