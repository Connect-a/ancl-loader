import { clear, createStore, get, getMany, set, setMany } from 'idb-keyval';
import { decode, encode } from '@msgpack/msgpack';
import { getNextStamp } from '@/utils/clock';
import { defineSerializedItem } from '@/repository/serializedStorage';
import type {
  AllStories,
  CharacterMaster,
  CharaStuffPanels,
  BattleEvent,
  BattleMain,
  BattleLimited,
  EventInfo,
  Enemy,
  InitData,
  Radio,
  SpecificVoice,
  Voice,
} from '@/repository/gameData/gameTypes';

export interface GameFieldTypeMap {
  initData: InitData;
  specificVoice: Array<SpecificVoice>;
  characters: CharacterMaster;
  charaStuffPanels: CharaStuffPanels;
  stories: AllStories;
  enemy: Enemy;
  battleEvent: BattleEvent;
  battleMain: BattleMain;
  battleLimited: BattleLimited;
  event: EventInfo;
  radio: Radio;
  voice: Voice;
}

export type GameField = (typeof gameFieldNames)[number];

type FieldTimes = Partial<Record<GameField, number>>;

export type FieldStamps = FieldTimes;

type FieldCaptureTimes = FieldTimes;

export type FieldBytes = Uint8Array<ArrayBuffer>;

type StampedField<K extends GameField> = { stamp: number | undefined; value: GameFieldTypeMap[K] | undefined };

export type DecodedFieldEntry = { field: GameField; bytes: FieldBytes; value: unknown };

export type GameFieldsLoader = typeof loadGameFields;

type DecodedField = { stamp: number; value: unknown };

const gameFieldNames = [
  'initData',
  'specificVoice',
  'characters',
  'charaStuffPanels',
  'stories',
  'enemy',
  'battleEvent',
  'battleMain',
  'battleLimited',
  'event',
  'radio',
  'voice',
] as const;

export const requiredFieldNames = gameFieldNames.filter((k) => k !== 'specificVoice');

export const fieldStampsItem = defineSerializedItem<FieldStamps>('local:fieldStamps', { fallback: {} });

// NOTE: fieldStampsは中身が変わるたびに進む版で、fieldCapturedAtはゲームから受け取った時刻。initDataをツールで書き換えても、fieldCapturedAtは進めない。
export const fieldCapturedAtItem = defineSerializedItem<FieldCaptureTimes>('local:fieldCapturedAt', { fallback: {} });

const fieldStore = createStore('ancl-data', 'fields');

const decodedFields = new Map<GameField, DecodedField>();

const pendingFieldLoads = new Map<GameField, { stamp: number | undefined; loading: Promise<StampedField<GameField>> }>();

const runFieldLocked = <T>(field: GameField, mode: LockMode, runTask: () => Promise<T>): Promise<T> =>
  navigator.locks.request(`gameField:${field}`, { mode }, runTask);

const runFieldsLocked = <T>(fields: ReadonlyArray<GameField>, mode: LockMode, runTask: () => Promise<T>): Promise<T> =>
  gameFieldNames
    .filter((field) => fields.includes(field))
    .reduceRight<() => Promise<T>>((runInner, field) => () => runFieldLocked(field, mode, runInner), runTask)();

export const isFieldFresh = (capturedAt: FieldCaptureTimes, awaitingSince: number | null, field: GameField): boolean => {
  const at = capturedAt[field];
  if (at === undefined) return false;
  return awaitingSince === null || at >= awaitingSince;
};

const decodeGameField = <K extends GameField>(field: K, bytes: FieldBytes | undefined): GameFieldTypeMap[K] | undefined => {
  if (!bytes) return undefined;
  try {
    return decode(bytes) as GameFieldTypeMap[K];
  } catch (e: unknown) {
    console.error(`ancl: ${field}のmsgpackをdecodeできない`, e);
    return undefined;
  }
};

const fillStamps = (fields: ReadonlyArray<GameField>, stamp: number): FieldTimes => Object.fromEntries(fields.map((field) => [field, stamp]));

const stampFields = async (fields: ReadonlyArray<GameField>): Promise<number> => {
  let stamp = 0;
  await fieldStampsItem.update((stamps) => {
    stamp = getNextStamp(Math.max(0, ...fields.map((field) => stamps[field] ?? 0)));
    return { ...stamps, ...fillStamps(fields, stamp) };
  });
  return stamp;
};

export const clearGameFields = (): Promise<void> =>
  runFieldsLocked(gameFieldNames, 'exclusive', async () => {
    await clear(fieldStore);
    await fieldStampsItem.update(() => ({}));
    await fieldCapturedAtItem.update(() => ({}));
  });

const saveGameFields = (entries: ReadonlyArray<DecodedFieldEntry>): Promise<number> => {
  const fields = entries.map(({ field }) => field);
  return runFieldsLocked(fields, 'exclusive', async () => {
    await setMany(
      entries.map(({ field, bytes }) => [field, bytes]),
      fieldStore,
    );
    const stamp = await stampFields(fields);
    await fieldCapturedAtItem.update((capturedAt) => ({ ...capturedAt, ...fillStamps(fields, stamp) }));
    return stamp;
  });
};

export const updateInitData = (mutate: (initData: InitData) => void): Promise<void> =>
  runFieldLocked('initData', 'exclusive', async () => {
    const initData = decodeGameField('initData', await get<FieldBytes>('initData', fieldStore));
    if (!initData) return;
    mutate(initData);
    await set('initData', encode(initData), fieldStore);
    await stampFields(['initData']);
  });

// NOTE: 1つのフィールドは1回のIndexedDBの書き込みで置き換わり、getManyは1つのトランザクションで読むため、ロックなしでも書きかけの値は読まない。ロックが要るのは、刻印と中身を組にして読むときだけ。
export const loadGameField = async <K extends GameField>(field: K): Promise<GameFieldTypeMap[K] | undefined> =>
  decodeGameField(field, await get<FieldBytes>(field, fieldStore));

const loadStampedGameField = <K extends GameField>(field: K): Promise<StampedField<K>> =>
  runFieldLocked(field, 'shared', async () => {
    const [stamps, bytes] = await Promise.all([fieldStampsItem.getValue(), get<FieldBytes>(field, fieldStore)]);
    return { stamp: stamps[field], value: decodeGameField(field, bytes) };
  });

export const loadGameFields = async <K extends GameField>(fields: ReadonlyArray<K>): Promise<{ [P in K]?: GameFieldTypeMap[P] }> => {
  const entries = await getMany<FieldBytes | undefined>([...fields], fieldStore);
  const loaded: { [P in K]?: GameFieldTypeMap[P] } = {};
  fields.forEach((field, i) => {
    loaded[field] = decodeGameField(field, entries[i]);
  });
  return loaded;
};

const cacheDecodedField = (field: GameField, decoded: DecodedField): void => {
  const cached = decodedFields.get(field);
  if (cached && cached.stamp >= decoded.stamp) return;
  decodedFields.set(field, decoded);
};

export const saveDecodedFields = async (entries: ReadonlyArray<DecodedFieldEntry>): Promise<void> => {
  const stamp = await saveGameFields(entries);
  entries.forEach(({ field, value }) => cacheDecodedField(field, { stamp, value }));
};

const startFieldLoad = (field: GameField, stamp: number | undefined): Promise<StampedField<GameField>> => {
  const loading = loadStampedGameField(field)
    .then((loaded) => {
      if (loaded.stamp !== undefined && loaded.value !== undefined) cacheDecodedField(field, { stamp: loaded.stamp, value: loaded.value });
      return loaded;
    })
    .finally(() => {
      if (pendingFieldLoads.get(field)?.loading === loading) pendingFieldLoads.delete(field);
    });
  pendingFieldLoads.set(field, { stamp, loading });
  return loading;
};

export const loadCachedStampedField = async <K extends GameField>(field: K): Promise<StampedField<K>> => {
  const stamp = (await fieldStampsItem.getValue())[field];
  const cached = decodedFields.get(field);
  if (cached && cached.stamp === stamp) return cached as StampedField<K>;
  const pending = pendingFieldLoads.get(field);
  if (pending && pending.stamp === stamp) return (await pending.loading) as StampedField<K>;
  return (await startFieldLoad(field, stamp)) as StampedField<K>;
};

export const loadCachedFields: GameFieldsLoader = async <K extends GameField>(fields: ReadonlyArray<K>) => {
  const values = await Promise.all(fields.map((field) => loadCachedStampedField(field)));
  const loaded: { [P in K]?: GameFieldTypeMap[P] } = {};
  fields.forEach((field, i) => {
    loaded[field] = values[i]?.value;
  });
  return loaded;
};
