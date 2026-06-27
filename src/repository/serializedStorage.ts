import { storage, type StorageItemKey, type WxtStorageItem, type WxtStorageItemOptions } from '@wxt-dev/storage';

type SerializedUpdates<TValue> = {
  update: (mutate: (current: TValue) => Promise<TValue | null> | TValue | null) => Promise<TValue | null>;
  removeIf: (isRemovable: (current: TValue) => boolean) => Promise<boolean>;
};

type StorageMetadata = Record<string, unknown>;

type SerializedItem<TValue> = WxtStorageItem<TValue, StorageMetadata> & SerializedUpdates<TValue>;

export type StoredSource<TValue> = {
  fallback: TValue;
  getValue: () => Promise<TValue>;
  watch: (listener: (value: TValue) => void) => () => void;
};

// NOTE: 読んでから書き戻す項目だけをこれで定義する。setValueだけで済む項目はstorage.defineItemで定義する。
export function defineSerializedItem<T>(key: StorageItemKey): SerializedItem<T | null>;
export function defineSerializedItem<T>(key: StorageItemKey, options: WxtStorageItemOptions<T> & { fallback: T }): SerializedItem<T>;
export function defineSerializedItem<T>(key: StorageItemKey, options?: WxtStorageItemOptions<T> & { fallback: T }): SerializedItem<T | null> {
  const item: WxtStorageItem<T | null, StorageMetadata> = options
    ? storage.defineItem<T, StorageMetadata>(key, options)
    : storage.defineItem<T, StorageMetadata>(key);
  const runLocked = <R>(runTask: () => Promise<R>): Promise<R> => navigator.locks.request(`serializedStorage:${key}`, runTask);
  const updates: SerializedUpdates<T | null> = {
    update: (mutate) =>
      runLocked(async () => {
        const next = await mutate(await item.getValue());
        if (next !== null) await item.setValue(next);
        return next;
      }),
    removeIf: (isRemovable) =>
      runLocked(async () => {
        if (!isRemovable(await item.getValue())) return false;
        await item.removeValue();
        return true;
      }),
  };
  return Object.assign(item, updates);
}
