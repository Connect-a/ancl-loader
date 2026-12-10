import { sendAnclLog } from '@/repository/anclLog';
import {
  formatAdditionalLogEntry,
  loadAdditionalRecords,
  persistAdditionalData,
  type AdditionalRecord,
  type ResolvableKind,
  type RejectionRecord,
  type StoryRecord,
  type VoiceRecord,
} from '@/repository/gameData/additionalData';
import { isAskable, toChapterIdMap, toStoryIdMap, type AskRule, type ResolvedIdMap } from '@/domain/game/unlockState';
import { GAME_API_METHODS, GameRequestError, type GameApiMethod, type RequestCircuit } from '@/repository/gameServer/serverClient';
import type { Story, AsmrChapter } from '@/repository/gameData/gameTypes';

export type IdResolveOptions = { circuit: RequestCircuit; isRetryingRejected?: boolean; gapMs?: number };

export type StoryIdScope = { stories: ReadonlyArray<Story>; rule: AskRule; parentName: string };

export type ChapterIdScope = { chapters: ReadonlyArray<AsmrChapter>; rule: AskRule };

type IdQuery = {
  localIds: ReadonlyArray<number>;
  rule: AskRule;
  resolvableKind: ResolvableKind;
  method: GameApiMethod;
  paramKey: string;
  resultKey: string;
  getKnownIds: (records: ReadonlyArray<AdditionalRecord>) => ResolvedIdMap;
  createRecord: (localId: number, contentId: string) => StoryRecord | VoiceRecord;
};

type FoundRecords = { fresh: Array<StoryRecord | VoiceRecord>; rejections: Array<RejectionRecord> };

const createStoryIdQuery = ({ stories, rule, parentName }: StoryIdScope): IdQuery => ({
  localIds: stories.map((s) => s.st_id),
  rule,
  resolvableKind: 'story',
  method: GAME_API_METHODS.getStoryId,
  paramKey: 'st_id',
  resultKey: 'story_id',
  getKnownIds: toStoryIdMap,
  createRecord: (stid, storyId) => ({ type: 'story', charaId: rule.parentId, charaName: parentName, stid, storyId }),
});

const createChapterIdQuery = ({ chapters, rule }: ChapterIdScope): IdQuery => ({
  localIds: chapters.map((c) => c.ch_id),
  rule,
  resolvableKind: 'voice',
  method: GAME_API_METHODS.getChapterId,
  paramKey: 'ch_id',
  resultKey: 'chapter_id',
  getKnownIds: toChapterIdMap,
  createRecord: (chId, chapterId) => ({ type: 'voice', sectionId: rule.parentId, chId, chapterId }),
});

const persistFound = async ({ fresh, rejections }: FoundRecords): Promise<void> => {
  if (fresh.length) void sendAnclLog(fresh.map(formatAdditionalLogEntry));
  await persistAdditionalData([...fresh, ...rejections]);
};

const readContentId = (res: unknown, key: string): string | null => {
  if (res === null || typeof res !== 'object') return null;
  const result = (res as { result?: unknown }).result;
  if (result === null || typeof result !== 'object') return null;
  const value = (result as Record<string, unknown>)[key];
  if (typeof value !== 'string' || !value) return null;
  return value;
};

const requestContentId = async (localId: number, query: IdQuery, { circuit, gapMs }: IdResolveOptions): Promise<string | null> => {
  try {
    const res = await circuit.callApi<unknown>(query.method, { [query.paramKey]: localId }, gapMs);
    return readContentId(res, query.resultKey);
  } catch (e: unknown) {
    if (e instanceof GameRequestError && e.failure.kind === 'rejected') return null;
    throw e;
  }
};

const resolveIds = async (query: IdQuery, options: IdResolveOptions): Promise<ResolvedIdMap> => {
  const { rule } = query;
  const askableIds = query.localIds.filter((localId) => isAskable(rule, localId, options.isRetryingRejected));
  const idMap = new Map<number, string>();
  if (!askableIds.length) return idMap;
  const known = query.getKnownIds(await loadAdditionalRecords());
  const found: FoundRecords = { fresh: [], rejections: [] };
  try {
    for (const localId of askableIds) {
      const cached = known.get(localId);
      if (cached) {
        idMap.set(localId, cached);
        continue;
      }
      const contentId = await requestContentId(localId, query, options);
      if (contentId) {
        idMap.set(localId, contentId);
        found.fresh.push(query.createRecord(localId, contentId));
        continue;
      }
      found.rejections.push({ type: 'rejected', kind: query.resolvableKind, localId, progress: rule.progress });
    }
  } catch (e: unknown) {
    await persistFound(found).catch((err: unknown) => console.warn('gameApi: 解決したIDの記録に失敗', err));
    throw e;
  }
  await persistFound(found);
  return idMap;
};

export const resolveStoryIds = (scope: StoryIdScope, options: IdResolveOptions): Promise<ResolvedIdMap> =>
  resolveIds(createStoryIdQuery(scope), options);

export const resolveChapterIds = (scope: ChapterIdScope, options: IdResolveOptions): Promise<ResolvedIdMap> =>
  resolveIds(createChapterIdQuery(scope), options);
