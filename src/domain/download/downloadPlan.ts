import type { ZipDir } from '@/domain/download/zipBuilder';
import type { IdResolveOptions } from '@/domain/download/contentIdResolver';
import type { RequestCircuit } from '@/repository/gameServer/serverClient';
import type { ContentKind, ZipCompleteness, ZipSubject } from '@/repository/home/homeLayout';
import type { SharedDataFile } from '@/repository/home/zipSaver';

export type DownloadProgress = { message: string; done?: number; total?: number };

export type TransferContext = { circuit: RequestCircuit; onProgress?: (progress: DownloadProgress) => void };

export type DownloadContext = TransferContext & { isRetryingRejected: boolean; deferredGuestIds?: ReadonlySet<string> };

export type CompletenessCounts = { expected: number; locked: number; resolved: number };

export type GuestChara = {
  id: string;
  name: string | null;
  imageFiles: ReadonlyArray<string>;
  voiceIds: ReadonlyArray<string>;
  isFulten: boolean;
};

type SharedResource = { file: string; url: string };

export type SharedCategory = { name: string; resources: ReadonlyArray<SharedResource> };

export type BuiltZip = {
  zip: ZipDir;
  counts?: CompletenessCounts;
  finalize?: (completeness: ZipCompleteness) => Promise<unknown>;
  guests?: ReadonlyArray<GuestChara>;
  sharedData?: ReadonlyArray<SharedDataFile>;
  sharedFiles?: ReadonlyArray<SharedCategory>;
};

export type DownloadPlan = { subject: ZipSubject; locked: number; build: (context: DownloadContext) => Promise<BuiltZip> };

export type ContentPlan = DownloadPlan & { resolveIds: (options: IdResolveOptions) => Promise<unknown> };

export type DownloadPlanner = { ids: ReadonlyArray<string>; getPlan: (id: string) => ContentPlan | null };

export type DownloadRequest =
  { kind: ContentKind; id: string } | { kind: 'shared' } | { kind: 'storyCharaArchive' } | { kind: 'enemies' } | { kind: 'radio' };

export type ZipDownloadResult = {
  kind: 'zip';
  completeness: ZipCompleteness;
  bytes: number;
  warnings: Array<string>;
  deferredGuests: ReadonlyArray<GuestChara>;
};

export type FileSetCounts = { saved: number; existing: number; failed: number; notFound: number; unattempted: number };

export type FileSetDownloadResult = { kind: 'fileSet'; counts: FileSetCounts; bytes: number };

export type DownloadResult = ZipDownloadResult | FileSetDownloadResult;

export class InterruptedDownloadError extends Error {
  constructor(
    readonly partial: DownloadResult,
    cause: unknown,
  ) {
    super('ダウンロードを中止しました。', { cause });
    this.name = 'InterruptedDownloadError';
  }
}

export const unwrapDownloadError = (e: unknown): { cause: unknown; partial: DownloadResult | null } => {
  if (e instanceof InterruptedDownloadError) return { cause: e.cause, partial: e.partial };
  return { cause: e, partial: null };
};
