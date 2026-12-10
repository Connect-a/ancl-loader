import { storage } from '@wxt-dev/storage';
import { decode, encode } from '@msgpack/msgpack';
import { createConcurrencyLimit, createTimeoutSignal, sleep } from '@/utils/asyncControl';
import { getNowMs } from '@/utils/clock';
import { toErrorMessage } from '@/utils/errorUtils';
import { formatTimeOfDay } from '@/utils/textFormat';
import { TOKEN_ERROR_MESSAGE, markTokenFailed, readUsableToken } from '@/repository/gameServer/gameSession';

type GameFailure =
  | { kind: 'refused'; status: number; until: number }
  | { kind: 'tokenInvalid' }
  | { kind: 'unavailable'; code: number }
  | { kind: 'unstable'; reason: string }
  | { kind: 'serverError'; reason: string }
  | { kind: 'timeout' }
  | { kind: 'network'; reason: string }
  | { kind: 'rejected'; code: number }
  | { kind: 'gameError'; code: number };

type FatalFailure = Extract<GameFailure, { kind: (typeof FATAL_FAILURE_KINDS)[number] }>;

type TransientFailure = Extract<GameFailure, { kind: (typeof TRANSIENT_FAILURE_KINDS)[number] }>;

export type GameApiMethod = { xClass: string; xFunc: string; rejectionCodes: ReadonlySet<number>; gapMs: number };

type AssetResponse = { kind: 'ok'; blob: Blob } | { kind: 'notFound' } | { kind: 'failed'; failure: GameFailure };

type AssetFetch = { kind: 'ok'; blob: Blob } | { kind: 'notFound' } | { kind: 'failed'; failure: TransientFailure };

type ApiResponse<T> = { kind: 'ok'; data: T } | { kind: 'failed'; failure: GameFailure };

type ServerRefusal = { status: number; until: number };

type CircuitState = { controller: AbortController; sentCount: number; transientStreak: number };

export class GameRequestError extends Error {
  constructor(readonly failure: GameFailure) {
    super(formatFailure(failure));
    this.name = 'GameRequestError';
  }
  get isFatal(): boolean {
    return isFatalFailure(this.failure);
  }
}

export class RequestCircuit {
  readonly signal: AbortSignal;
  readonly #own = new AbortController();
  readonly #state: CircuitState;

  constructor(state: CircuitState | null, parentSignal?: AbortSignal) {
    this.#state = state ?? { controller: this.#own, sentCount: 0, transientStreak: 0 };
    this.signal = parentSignal ? AbortSignal.any([parentSignal, this.#own.signal]) : this.#own.signal;
  }

  get sentCount(): number {
    return this.#state.sentCount;
  }

  fork = (): RequestCircuit => new RequestCircuit(this.#state, this.signal);

  abort = (reason?: unknown): void => this.#own.abort(reason);

  #trip = (failure: GameFailure): GameRequestError => {
    const error = new GameRequestError(failure);
    this.#state.controller.abort(error);
    return error;
  };

  #observeSuccess = (): void => {
    this.#state.transientStreak = 0;
  };

  #observeFailure = (failure: GameFailure): GameRequestError | null => {
    if (isFatalFailure(failure)) return this.#trip(failure);
    if (!isTransientFailure(failure)) {
      this.#state.transientStreak = 0;
      return null;
    }
    this.#state.transientStreak++;
    if (this.#state.transientStreak < TRANSIENT_STREAK_LIMIT) return null;
    return this.#trip({ kind: 'unstable', reason: `${TRANSIENT_STREAK_LIMIT}回連続。最後: ${formatFailure(failure)}` });
  };

  #rethrowIfAborted = (e: unknown): never => {
    if (this.signal.aborted) throw this.signal.reason;
    throw e;
  };

  fetchAsset = async (url: string): Promise<AssetFetch> => {
    this.signal.throwIfAborted();
    let response: AssetResponse;
    try {
      response = await requestAsset(url, this.signal, () => this.#state.sentCount++);
    } catch (e: unknown) {
      return this.#rethrowIfAborted(e);
    }
    if (response.kind !== 'failed') {
      this.#observeSuccess();
      return response;
    }
    const tripped = this.#observeFailure(response.failure);
    if (tripped) throw tripped;
    if (!isTransientFailure(response.failure)) throw new GameRequestError(response.failure);
    return { kind: 'failed', failure: response.failure };
  };

  callApi = async <T>(method: GameApiMethod, params: Record<string, unknown>, gapMs = method.gapMs): Promise<T> => {
    this.signal.throwIfAborted();
    let response: ApiResponse<T>;
    try {
      response = await requestApi<T>(method, params, gapMs, this.signal, () => this.#state.sentCount++);
    } catch (e: unknown) {
      return this.#rethrowIfAborted(e);
    }
    if (response.kind === 'ok') {
      this.#observeSuccess();
      return response.data;
    }
    throw this.#observeFailure(response.failure) ?? new GameRequestError(response.failure);
  };
}

const FATAL_FAILURE_KINDS = ['refused', 'tokenInvalid', 'unavailable', 'unstable'] as const satisfies ReadonlyArray<GameFailure['kind']>;

const TRANSIENT_FAILURE_KINDS = ['serverError', 'timeout', 'network'] as const satisfies ReadonlyArray<GameFailure['kind']>;

const API_URL = 'https://ancl.jp/game/api/v1/';

const API_LOCK_NAME = 'gameServer:api';

const ASSET_MAX_CONCURRENCY = 4;

const REFUSAL_COOLDOWN_MS = 30 * 60_000;

const TRANSIENT_STREAK_LIMIT = 5;

const REQUEST_TIMEOUT_MS = 120_000;

// NOTE: -32401はメンテナンス中に返る。トークンの失効とは限らないため、トークンを使えない扱いにしない。
const UNAVAILABLE_CODES: ReadonlySet<number> = new Set([-32401]);

const TOKEN_INVALID_CODES: ReadonlySet<number> = new Set([-32522]);

const READ_GAP_MS = 500;

export const API_WRITE_GAP_MS = 10_000;

// NOTE: 230304は既読+1を超える話を要求したときの拒否（トークンは有効）。
const ID_REJECTION_CODES: ReadonlySet<number> = new Set([230304]);

const NO_REJECTION_CODES: ReadonlySet<number> = new Set();

export const GAME_API_METHODS = {
  getStoryId: { xClass: 'Story', xFunc: 'getStoryId', rejectionCodes: ID_REJECTION_CODES, gapMs: READ_GAP_MS },
  getChapterId: { xClass: 'Voice', xFunc: 'getChapterId', rejectionCodes: ID_REJECTION_CODES, gapMs: READ_GAP_MS },
  setLike: { xClass: 'Chara', xFunc: 'setLike', rejectionCodes: NO_REJECTION_CODES, gapMs: API_WRITE_GAP_MS },
  execMarkRead: { xClass: 'Story', xFunc: 'execMarkRead', rejectionCodes: NO_REJECTION_CODES, gapMs: API_WRITE_GAP_MS },
} as const satisfies Record<string, GameApiMethod>;

const serverRefusalItem = storage.defineItem<ServerRefusal | null>('local:serverRefusal', { fallback: null });

const lastApiCallAtItem = storage.defineItem<number>('session:gameApiLastCallAt', { fallback: 0 });

const assetLimit = createConcurrencyLimit(ASSET_MAX_CONCURRENCY);

const formatFailure = (failure: GameFailure): string => {
  switch (failure.kind) {
    case 'refused':
      return `サーバーに拒否されたため中止しました。（HTTP ${failure.status}）${formatTimeOfDay(failure.until)}まではゲームサーバーへ送信しません。`;
    case 'tokenInvalid':
      return TOKEN_ERROR_MESSAGE;
    case 'unavailable':
      return `ゲームサーバーを利用できません。（code=${failure.code}）メンテナンス中の可能性があります。ゲームを開き直してから実行してください。`;
    case 'unstable':
      return `失敗が続いたため中止しました。（${failure.reason}）`;
    case 'serverError':
      return `サーバーのエラーです。（${failure.reason}）`;
    case 'timeout':
      return '応答がありません。（タイムアウト）';
    case 'network':
      return `通信に失敗しました。（${failure.reason}）`;
    case 'rejected':
      return `サーバーに拒否されました。（code=${failure.code}）`;
    case 'gameError':
      return `ゲームがエラーを返しました。（code=${failure.code}）`;
  }
};

const isFatalFailure = (failure: GameFailure): failure is FatalFailure => (FATAL_FAILURE_KINDS as ReadonlyArray<string>).includes(failure.kind);

const isTransientFailure = (failure: GameFailure): failure is TransientFailure =>
  (TRANSIENT_FAILURE_KINDS as ReadonlyArray<string>).includes(failure.kind);

export const isFatalRequestError = (e: unknown): e is GameRequestError => e instanceof GameRequestError && e.isFatal;

const readActiveRefusal = async (): Promise<GameFailure | null> => {
  const refusal = await serverRefusalItem.getValue();
  if (!refusal || refusal.until <= getNowMs()) return null;
  return { kind: 'refused', ...refusal };
};

const recordRefusal = async (status: number): Promise<GameFailure> => {
  const refusal: ServerRefusal = { status, until: getNowMs() + REFUSAL_COOLDOWN_MS };
  await serverRefusalItem.setValue(refusal);
  return { kind: 'refused', ...refusal };
};

const classifyHttpStatus = (status: number): Promise<GameFailure> | GameFailure => {
  if (status === 403 || status === 429) return recordRefusal(status);
  return { kind: 'serverError', reason: `HTTP ${status}` };
};

const classifyThrown = (e: unknown, signal: AbortSignal | undefined): GameFailure => {
  signal?.throwIfAborted();
  if (e instanceof DOMException && e.name === 'TimeoutError') return { kind: 'timeout' };
  return { kind: 'network', reason: toErrorMessage(e) };
};

const classifyApiCode = (code: number, method: GameApiMethod): GameFailure => {
  if (method.rejectionCodes.has(code)) return { kind: 'rejected', code };
  if (TOKEN_INVALID_CODES.has(code)) return { kind: 'tokenInvalid' };
  if (UNAVAILABLE_CODES.has(code)) return { kind: 'unavailable', code };
  return { kind: 'gameError', code };
};

const requestAsset = (url: string, signal: AbortSignal | undefined, onSend: () => void): Promise<AssetResponse> =>
  assetLimit.run(async (): Promise<AssetResponse> => {
    const refusal = await readActiveRefusal();
    if (refusal) return { kind: 'failed', failure: refusal };
    signal?.throwIfAborted();
    onSend();
    try {
      const res = await fetch(url, { signal: createTimeoutSignal(REQUEST_TIMEOUT_MS, signal) });
      if (res.status === 404) return { kind: 'notFound' };
      if (!res.ok) return { kind: 'failed', failure: await classifyHttpStatus(res.status) };
      return { kind: 'ok', blob: await res.blob() };
    } catch (e: unknown) {
      return { kind: 'failed', failure: classifyThrown(e, signal) };
    }
  }, signal);

const waitApiGap = async (gapMs: number, signal: AbortSignal): Promise<void> => {
  const rest = (await lastApiCallAtItem.getValue()) + gapMs - getNowMs();
  if (rest > 0) await sleep(rest, signal);
};

const sendApi = async <T>(method: GameApiMethod, params: Record<string, unknown>, token: string, signal: AbortSignal): Promise<ApiResponse<T>> => {
  let res: Response;
  try {
    // NOTE: originは禁止ヘッダーのため指定できず、拡張機能のOriginで送られる。
    res = await fetch(API_URL, {
      method: 'POST',
      mode: 'cors',
      cache: 'no-cache',
      credentials: 'same-origin',
      headers: {
        'content-type': 'application/x-msgpack',
        authorization: `Bearer ${token}`,
        'x-class': method.xClass,
        'x-func': method.xFunc,
      },
      body: encode({ params }),
      signal: createTimeoutSignal(REQUEST_TIMEOUT_MS, signal),
    });
  } catch (e: unknown) {
    return { kind: 'failed', failure: classifyThrown(e, signal) };
  }
  if (res.status === 401) return { kind: 'failed', failure: { kind: 'tokenInvalid' } };
  if (!res.ok) return { kind: 'failed', failure: await classifyHttpStatus(res.status) };
  let data: T;
  try {
    data = decode(await res.arrayBuffer()) as T;
  } catch (e: unknown) {
    signal.throwIfAborted();
    return { kind: 'failed', failure: { kind: 'serverError', reason: `応答を読めません: ${toErrorMessage(e)}` } };
  }
  const code = (data as { error?: { code?: number } | null } | null)?.error?.code;
  if (typeof code === 'number' && code !== 0) return { kind: 'failed', failure: classifyApiCode(code, method) };
  return { kind: 'ok', data };
};

const requestApi = <T>(
  method: GameApiMethod,
  params: Record<string, unknown>,
  gapMs: number,
  signal: AbortSignal,
  onSend: () => void,
): Promise<ApiResponse<T>> =>
  navigator.locks.request(API_LOCK_NAME, { signal }, async (): Promise<ApiResponse<T>> => {
    const refusal = await readActiveRefusal();
    if (refusal) return { kind: 'failed', failure: refusal };
    const token = await readUsableToken();
    if (!token) return { kind: 'failed', failure: { kind: 'tokenInvalid' } };
    await waitApiGap(gapMs, signal);
    onSend();
    await lastApiCallAtItem.setValue(getNowMs());
    const response = await sendApi<T>(method, params, token, signal);
    if (response.kind === 'failed' && response.failure.kind === 'tokenInvalid') await markTokenFailed(token);
    return response;
  });

export const fetchGameAsset = (url: string, signal?: AbortSignal): Promise<AssetResponse> => requestAsset(url, signal, () => undefined);

export const getApiReadyAt = async (gapMs: number): Promise<number> => (await lastApiCallAtItem.getValue()) + gapMs;

export const assertServerOpen = async (): Promise<void> => {
  const refusal = await readActiveRefusal();
  if (refusal) throw new GameRequestError(refusal);
};

export const assertGameServerReady = async (): Promise<void> => {
  await assertServerOpen();
  if (!(await readUsableToken())) throw new GameRequestError({ kind: 'tokenInvalid' });
};

export const createRequestCircuit = (signal?: AbortSignal): RequestCircuit => new RequestCircuit(null, signal);
