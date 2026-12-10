import { browser, type Browser } from 'wxt/browser';
import { decode, encode } from '@msgpack/msgpack';
import {
  fieldCapturedAtItem,
  isFieldFresh,
  requiredFieldNames,
  saveDecodedFields,
  type DecodedFieldEntry,
  type FieldBytes,
  type GameField,
} from '@/repository/gameData/gameFields';
import type { Character, CharacterMaster, CharaStuffPanels, StuffPanel } from '@/repository/gameData/gameTypes';
import { syncAllViews } from '@/background/viewSync';
import { awaitingSinceItem, captureErrorsItem, capturingItem } from '@/repository/gameServer/gameSession';
import { getNowMs } from '@/utils/clock';

type CdpHeaders = Record<string, string>;
type CdpRequest = { url: string; headers: CdpHeaders };
type CdpResponse = { headers: CdpHeaders };
type CdpEventParams = { targetInfo?: { targetId: string }; requestId: string; request?: CdpRequest; response?: CdpResponse };

type TrackedRequest = { field: GameField; url: string; contentType: string | null; requestedAt: number };

type CapturedCharacterMaster = Omit<CharacterMaster, 'chara_data'> & { chara_data: Record<string, Character & { stuff_panel?: StuffPanel }> };

const MSGPACK_TYPE = 'application/x-msgpack';

// NOTE: 待ち受けの開始・終了・タブへの接続・取得エラーの読み書きを、この1本のロックで順に並べる。前の待ち受けの遅れたレスポンスが、次の待ち受けの開始の後にエラーを書き戻さないようにするため。
const CAPTURE_SESSION_LOCK_NAME = 'captureSession';

const FIELD_URLS: ReadonlyArray<[string, GameField]> = [
  ['/game/res/chara', 'characters'],
  ['/game/res/story', 'stories'],
  ['/game/res/enemy_section', 'enemy'],
  ['/game/res/battle_event', 'battleEvent'],
  ['/game/res/battle_main', 'battleMain'],
  ['/game/res/battle_limited', 'battleLimited'],
  ['/game/res/event', 'event'],
  ['/game/res/radio', 'radio'],
  ['/game/res/voice', 'voice'],
  ['/main/index', 'specificVoice'],
];
const URL_API_V1 = '/game/api/v1';

const SPECIFIC_VOICE_PATTERN = /chara_id:"(?<chara_id>[^"]*)",chara_name:"[^"]*",voice_id:"(?<voice_id>[^"]*)",text:"(?<text>[^"]*)"/gm;

const trackedRequests = new Map<string, TrackedRequest>();

const getHeader = (headers: CdpHeaders, name: string): string | undefined => {
  const lower = name.toLowerCase();
  return Object.entries(headers).find(([k]) => k.toLowerCase() === lower)?.[1];
};

const resolveField = ({ url, headers }: CdpRequest): GameField | null => {
  const matched = FIELD_URLS.find(([path]) => url.includes(path));
  if (matched) return matched[1];
  if (url.includes(URL_API_V1) && getHeader(headers, 'x-class') === 'Player' && getHeader(headers, 'x-func') === 'getInitData') return 'initData';
  return null;
};

const isExpectedContentType = (field: GameField, contentType: string): boolean => {
  const isMsgpack = contentType.toLowerCase().startsWith(MSGPACK_TYPE);
  if (field === 'specificVoice') return !isMsgpack;
  return isMsgpack;
};

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

const isCapturedCharacterMaster = (value: unknown): value is CapturedCharacterMaster =>
  isObject(value) && 'chara_data' in value && isObject(value.chara_data) && 'chara_skill' in value && isObject(value.chara_skill);

const splitStuffPanels = (master: CapturedCharacterMaster): { characters: CharacterMaster; stuffPanels: CharaStuffPanels } => {
  const charas = Object.entries(master.chara_data).map(([key, { stuff_panel: stuffPanel = {}, ...chara }]) => ({ key, chara, stuffPanel }));
  return {
    characters: { ...master, chara_data: Object.fromEntries(charas.map(({ key, chara }) => [key, chara])) },
    stuffPanels: Object.fromEntries(charas.map(({ chara, stuffPanel }) => [chara.chara_id, stuffPanel])),
  };
};

const buildFieldEntries = (field: GameField, bytes: FieldBytes, decoded: unknown): ReadonlyArray<DecodedFieldEntry> | null => {
  if (decoded === null || decoded === undefined) return null;
  if (field !== 'characters') return [{ field, bytes, value: decoded }];
  if (!isCapturedCharacterMaster(decoded)) return null;
  const { characters, stuffPanels } = splitStuffPanels(decoded);
  return [
    { field: 'characters', bytes: encode(characters), value: characters },
    { field: 'charaStuffPanels', bytes: encode(stuffPanels), value: stuffPanels },
  ];
};

const publishCapturing = () =>
  capturingItem.setValue([...new Set([...trackedRequests.values()].filter((r) => r.contentType !== null).map((r) => r.field))]);

const isCaptureComplete = async (): Promise<boolean> => {
  const [capturedAt, awaitingSince] = await Promise.all([fieldCapturedAtItem.getValue(), awaitingSinceItem.getValue()]);
  if (awaitingSince === null) return false;
  return requiredFieldNames.every((k) => isFieldFresh(capturedAt, awaitingSince, k));
};

const runCaptureSessionLocked = <T>(runTask: () => Promise<T>): Promise<T> => navigator.locks.request(CAPTURE_SESSION_LOCK_NAME, runTask);

const buildCaptureErrors = (fields: ReadonlyArray<GameField>, field: GameField, hasError: boolean): GameField[] => {
  if (hasError) return [...fields, field];
  return fields.filter((f) => f !== field);
};

const setCaptureError = ({ field, requestedAt }: TrackedRequest, hasError: boolean): Promise<void> =>
  runCaptureSessionLocked(async () => {
    const awaitingSince = await awaitingSinceItem.getValue();
    if (awaitingSince === null || requestedAt < awaitingSince) return;
    const fields = await captureErrorsItem.getValue();
    if (fields.includes(field) === hasError) return;
    await captureErrorsItem.setValue(buildCaptureErrors(fields, field, hasError));
  });

const recordCaptureFailure = async (request: TrackedRequest, error: unknown): Promise<void> => {
  console.error(`ancl: [CDP] ${request.field}のレスポンスを保存できない`, error);
  await setCaptureError(request, true);
};

const detachOwnTargets = async (): Promise<void> => {
  if (!chrome?.debugger) return;
  const targets = await chrome.debugger.getTargets();
  for (const t of targets.filter((x) => x.attached)) {
    try {
      await chrome.debugger.detach({ targetId: t.id });
    } catch {
      // NOTE: attachedは他の拡張やDevToolsの接続も含み、自分が付けていない接続のdetachは失敗する。自分の接続を外せれば足りる。
    }
  }
};

export const startAwaiting = (): Promise<void> =>
  runCaptureSessionLocked(async () => {
    if ((await awaitingSinceItem.getValue()) !== null) return;
    // NOTE: awaitingSince（local）とcaptureErrors（session）は保存先が違い、1回の書き込みにまとめられない。画面が開始を見た時点で前回のエラーが消えているよう、先に消す。
    await captureErrorsItem.setValue([]);
    await awaitingSinceItem.setValue(getNowMs());
  });

export const stopAwaiting = (): Promise<void> =>
  runCaptureSessionLocked(async () => {
    await awaitingSinceItem.setValue(null);
    await detachOwnTargets();
    trackedRequests.clear();
    await capturingItem.setValue([]);
  });

const attachAndEnable = async (deb: chrome.debugger.Debuggee): Promise<void> => {
  await chrome.debugger.attach(deb, '1.3');
  await chrome.debugger.sendCommand(deb, 'Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false });
  await chrome.debugger.sendCommand(deb, 'Network.enable', {
    maxPostDataSize: 2147483647,
    maxResourceBufferSize: 2147483647,
    maxTotalBufferSize: 2147483647,
  });
};

// NOTE: ゲームのバンドルから正規表現で切り出した文字列リテラルのため、不正なエスケープがありうる。1件の欠落は他の件の保存を止めるより軽いので捨てる。
const decodeVoiceText = (raw: string): string | null => {
  try {
    const text: unknown = JSON.parse(`"${raw}"`);
    if (typeof text !== 'string') return null;
    return text;
  } catch {
    return null;
  }
};

const saveSpecificVoice = async (body: string): Promise<void> => {
  const voiceSet = body
    .matchAll(SPECIFIC_VOICE_PATTERN)
    .flatMap((m) => {
      const text = decodeVoiceText(m.groups?.text ?? '');
      if (text === null) return [];
      return [{ chara_id: m.groups?.chara_id ?? '', voice_id: m.groups?.voice_id ?? '', text }];
    })
    .toArray();
  if (voiceSet.length > 0) await saveDecodedFields([{ field: 'specificVoice', bytes: encode(voiceSet), value: voiceSet }]);
};

const saveMsgpackField = async (request: TrackedRequest, body: string): Promise<void> => {
  const { field, url } = request;
  const bytes = new Uint8Array(body.length);
  for (let i = 0; i < body.length; i++) bytes[i] = body.charCodeAt(i) & 0xff;
  let decoded: unknown;
  try {
    decoded = decode(bytes);
  } catch (e: unknown) {
    throw new Error(`${field}のmsgpackをdecodeできないため保存しない（${bytes.length} bytes）URL: ${url}`, { cause: e });
  }
  const entries = buildFieldEntries(field, bytes, decoded);
  if (!entries) throw new Error(`${field}のmsgpackが想定の形でないため保存しない（${bytes.length} bytes）URL: ${url}`);
  await saveDecodedFields(entries);
  await setCaptureError(request, false);
  if (!(await isCaptureComplete())) return;
  await stopAwaiting();
  await syncAllViews();
};

const handleLoadingFinished = async (source: chrome.debugger.Debuggee, request: TrackedRequest, requestId: string): Promise<void> => {
  const { field, url, contentType } = request;
  if (contentType === null || !isExpectedContentType(field, contentType)) return;

  const response = await chrome.debugger.sendCommand(source, 'Network.getResponseBody', { requestId });
  if (!response || !('body' in response)) return;
  if ('base64Encoded' in response && response.base64Encoded === true) {
    throw new Error(`base64Encoded=trueは未対応（サーバーのcharset変更？）URL: ${url}`);
  }
  const body = response.body as string;
  if (field === 'specificVoice') {
    await saveSpecificVoice(body);
    return;
  }
  await saveMsgpackField(request, body);
};

const untrackRequest = async (requestId: string): Promise<void> => {
  const request = trackedRequests.get(requestId);
  if (!request) return;
  trackedRequests.delete(requestId);
  if (request.contentType !== null) await publishCapturing();
};

const handleDebuggerEvent = async (source: chrome.debugger.Debuggee, method: string, params?: object) => {
  const param = params as CdpEventParams | undefined;
  if (!param) return;
  switch (method) {
    case 'Target.attachedToTarget': {
      if (!param.targetInfo) return;
      try {
        await attachAndEnable({ targetId: param.targetInfo.targetId });
      } catch (e: unknown) {
        console.warn('ancl: [CDP] サブターゲットattach失敗', e);
      }
      return;
    }
    case 'Network.requestWillBeSent': {
      if (!param.request) return;
      const field = resolveField(param.request);
      if (field) trackedRequests.set(param.requestId, { field, url: param.request.url, contentType: null, requestedAt: getNowMs() });
      return;
    }
    case 'Network.responseReceived': {
      const request = trackedRequests.get(param.requestId);
      if (!request || !param.response) return;
      request.contentType = getHeader(param.response.headers, 'Content-Type') ?? '';
      await publishCapturing();
      return;
    }
    case 'Network.loadingFinished': {
      const request = trackedRequests.get(param.requestId);
      if (!request) return;
      try {
        await handleLoadingFinished(source, request, param.requestId);
      } catch (e: unknown) {
        await recordCaptureFailure(request, e);
      } finally {
        await untrackRequest(param.requestId);
      }
      return;
    }
    case 'Network.loadingFailed':
      await untrackRequest(param.requestId);
      return;
    default:
      return;
  }
};

const handleWebNavigationOnCommitted = async (d: Browser.webNavigation.WebNavigationTransitionCallbackDetails) => {
  if ((await awaitingSinceItem.getValue()) === null) return;

  await runCaptureSessionLocked(async () => {
    if ((await awaitingSinceItem.getValue()) === null) return;

    const deb: chrome.debugger.Debuggee = { tabId: d.tabId };
    const targets = await chrome.debugger.getTargets();
    if (targets.some((x) => x.tabId === d.tabId && x.attached)) {
      try {
        await chrome.debugger.detach(deb);
      } catch {
        // NOTE: attachedは他の拡張やDevToolsの接続も含み、自分が付けていない接続のdetachは失敗するが、続くattachの妨げにはならない。
      }
    }

    try {
      await attachAndEnable(deb);
    } catch (e: unknown) {
      console.warn('ancl: [CDP] タブattach失敗', e);
    }
  });
};

export const registerCaptureListeners = () => {
  if (!chrome?.debugger) return;

  browser.webNavigation.onCommitted.addListener(handleWebNavigationOnCommitted, {
    url: [{ urlContains: 'play.games.dmm.co.jp/game/angelicr' }, { urlContains: 'play.games.dmm.com/game/angelic' }],
  });
  chrome.debugger.onEvent.addListener(handleDebuggerEvent);
};
