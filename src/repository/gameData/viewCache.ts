import { clear, createStore, delMany, get, getMany, set, setMany } from 'idb-keyval';
import type { GameField } from '@/repository/gameData/gameFields';

export type ViewSource = GameField | 'additionalData';

export type SourceStamps = Partial<Record<ViewSource, number>>;

export type ViewMeta = { appVersion: string; sources: SourceStamps; rev: number };

export type CachedView = { meta: ViewMeta | undefined; body: string | undefined };

const viewStore = createStore('ancl-views', 'views');

const getMetaKey = (name: string): string => `${name}:meta`;

const getBodyKey = (name: string): string => `${name}:body`;

export const readView = async (name: string): Promise<CachedView> => {
  const [meta, body] = await getMany<ViewMeta | string | undefined>([getMetaKey(name), getBodyKey(name)], viewStore);
  return { meta: meta as ViewMeta | undefined, body: body as string | undefined };
};

export const readViewMeta = (name: string): Promise<ViewMeta | undefined> => get<ViewMeta>(getMetaKey(name), viewStore);

export const writeView = (name: string, meta: ViewMeta, body: string): Promise<void> =>
  setMany(
    [
      [getMetaKey(name), meta],
      [getBodyKey(name), body],
    ],
    viewStore,
  );

export const writeViewMeta = (name: string, meta: ViewMeta): Promise<void> => set(getMetaKey(name), meta, viewStore);

export const removeView = (name: string): Promise<void> => delMany([getMetaKey(name), getBodyKey(name)], viewStore);

export const clearViews = (): Promise<void> => clear(viewStore);
