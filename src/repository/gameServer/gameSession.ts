import { storage } from '@wxt-dev/storage';
import type { StoredSource } from '@/repository/serializedStorage';
import type { GameField } from '@/repository/gameData/gameFields';

type TokenState = 'none' | 'dead' | 'ok';

// NOTE: ゲームの開始ページのコンテンツスクリプトが、ゲームを開くたびに上書きする。長い処理の途中で差し替わる。
const tokenItem = storage.defineItem<string>('local:token', { fallback: '' });
const failedTokenItem = storage.defineItem<string>('local:failedToken', { fallback: '' });
// NOTE: 待ち受けの状態の書き手はSWだけ。画面とコンテンツスクリプトは*Sourceで読む（eslint.config.tsで画面からの*Itemのimportを禁じている）。
// NOTE: awaitingSinceはコンテンツスクリプトも読むため、コンテンツスクリプトから読めないsessionでなくlocalに置く。
export const awaitingSinceItem = storage.defineItem<number | null>('local:awaitingSince', { fallback: null });
export const capturingItem = storage.defineItem<GameField[]>('session:capturing', { fallback: [] });
export const captureErrorsItem = storage.defineItem<GameField[]>('session:captureErrors', { fallback: [] });

export const tokenSource: StoredSource<string> = tokenItem;
export const failedTokenSource: StoredSource<string> = failedTokenItem;
export const awaitingSinceSource: StoredSource<number | null> = awaitingSinceItem;
export const capturingSource: StoredSource<GameField[]> = capturingItem;
export const captureErrorsSource: StoredSource<GameField[]> = captureErrorsItem;

export const TOKEN_ERROR_MESSAGE = 'トークンエラー：エンジェリックリンクを開き直してください';

export const getTokenState = (token: string, failedToken: string): TokenState => {
  if (!token) return 'none';
  if (token === failedToken) return 'dead';
  return 'ok';
};

export const readUsableToken = async (): Promise<string | null> => {
  const [token, failedToken] = await Promise.all([tokenItem.getValue(), failedTokenItem.getValue()]);
  if (getTokenState(token, failedToken) !== 'ok') return null;
  return token;
};

export const markTokenFailed = (token: string): Promise<void> => failedTokenItem.setValue(token);

export const saveTokenFromPage = async (doc: Document): Promise<void> => {
  const head = new XMLSerializer().serializeToString(doc.head);
  const token = head.match(/"token":"(.+?)",/)?.[1] ?? '';
  if (!token) return;
  await Promise.all([tokenItem.setValue(token), failedTokenItem.setValue('')]);
};
