import {
  canSupersedeGuestZip,
  getHomePath,
  getSaveLockName,
  HOME_DIR,
  INDIVIDUAL_CHARA_DIRS,
  parseZipName,
  planPlacement,
  type ParsedZipName,
  type SharedDataFileName,
  type ZipCompleteness,
  type ZipLocation,
  type ZipSubject,
} from '@/repository/home/homeLayout';
import { announceHomeChange, hasContent, listNonEmptyFiles, openExistingDirectory } from '@/repository/home/homeDirectory';
import { toErrorMessage, isNotFoundError } from '@/utils/errorUtils';

type ZipSaveResult = { bytes: number; warnings: Array<string> };

type WriteTarget = { dir: FileSystemDirectoryHandle; filename: string };

export type GuestZipSource = { file: File; name: string };

export type GuestZipDraft = { blob: Blob; name: string };

type GuestZipBuilder = (existing: GuestZipSource | null) => Promise<GuestZipDraft | null>;

export type SharedCategoryFolder = {
  savedNames: ReadonlySet<string>;
  write: (filename: string, blob: Blob, signal: AbortSignal) => Promise<void>;
};

export type SharedDirectory = {
  openCategory: (category: string) => Promise<SharedCategoryFolder>;
};

export type SharedDataFile = { name: SharedDataFileName; capturedAt: number; serialize: () => string };

type FoundZip = { handle: FileSystemFileHandle; parsed: ParsedZipName };

export class DirectorySaver {
  constructor(private readonly rootDir: FileSystemDirectoryHandle) {}
  save(blob: Blob, subject: ZipSubject, completeness: ZipCompleteness, signal?: AbortSignal): Promise<ZipSaveResult> {
    signal?.throwIfAborted();
    return navigator.locks.request(getSaveLockName(subject), signal ? { signal } : {}, () => this.#saveLocked(blob, subject, completeness, signal));
  }
  saveGuest(charaId: string, build: GuestZipBuilder, signal?: AbortSignal): Promise<ZipSaveResult | null> {
    signal?.throwIfAborted();
    return navigator.locks.request(getSaveLockName({ kind: 'guest', id: charaId }), signal ? { signal } : {}, async () => {
      signal?.throwIfAborted();
      const isSuperseding = ({ identity, completeness }: ParsedZipName) => canSupersedeGuestZip(identity, completeness) && identity.id === charaId;
      if (await this.#findZip(INDIVIDUAL_CHARA_DIRS, isSuperseding)) return null;
      const found = await this.#findZip([HOME_DIR.guest], ({ identity }) => identity.kind === 'guest' && identity.id === charaId);
      const draft = await build(await readGuestZipSource(found));
      if (!draft) return null;
      return this.#saveLocked(draft.blob, { kind: 'guest', id: charaId, name: draft.name }, 'complete', signal);
    });
  }
  saveShared<T>(run: (shared: SharedDirectory) => Promise<T>): Promise<T> {
    return navigator.locks.request(SHARED_SAVE_LOCK_NAME, { ifAvailable: true }, async (lock) => {
      if (!lock) throw new Error('ほかのダウンロードが共有リソースを保存中です。終わってからお試しください。');
      return run(await this.#openSharedDirectory());
    });
  }
  saveSharedInTurn<T>(run: (shared: SharedDirectory) => Promise<T>, signal: AbortSignal): Promise<T> {
    signal.throwIfAborted();
    return navigator.locks.request(SHARED_SAVE_LOCK_NAME, { signal }, async () => run(await this.#openSharedDirectory()));
  }
  async saveSharedData(files: ReadonlyArray<SharedDataFile>): Promise<Array<string>> {
    const warnings: Array<string> = [];
    for (const file of files) {
      try {
        const sharedDir = await this.rootDir.getDirectoryHandle(HOME_DIR.shared, { create: true });
        await navigator.locks.request(getSharedDataLockName(file.name), () => writeSharedDataFile(sharedDir, file));
      } catch (e: unknown) {
        console.warn(`zipSaver: 共有データの保存に失敗 "${file.name}"`, e);
        warnings.push(`共有データ「${file.name}」の保存に失敗: ${toErrorMessage(e)}`);
      }
    }
    return warnings;
  }
  async #openSharedDirectory(): Promise<SharedDirectory> {
    const sharedDir = await this.rootDir.getDirectoryHandle(HOME_DIR.shared, { create: true });
    return { openCategory: (category) => openSharedCategory(sharedDir, category) };
  }
  async #saveLocked(blob: Blob, subject: ZipSubject, completeness: ZipCompleteness, signal: AbortSignal | undefined): Promise<ZipSaveResult> {
    signal?.throwIfAborted();
    const { location, supersededDirs, isSuperseded } = planPlacement(subject, completeness);
    const dir = await this.rootDir.getDirectoryHandle(location.subDir, { create: true });
    await writeFile({ dir, filename: location.filename }, blob, signal);
    const { removed, warnings } = await this.#removeSuperseded(supersededDirs, isSuperseded);
    try {
      announceHomeChange({ saved: location, removed });
    } catch (e: unknown) {
      console.warn('zipSaver: 保存の通知に失敗', e);
      warnings.push(`保存の通知に失敗: ${toErrorMessage(e)}`);
    }
    return { bytes: blob.size, warnings };
  }
  async #findZip(dirs: ReadonlyArray<string>, isTarget: (parsed: ParsedZipName) => boolean): Promise<FoundZip | null> {
    for (const subDir of dirs) {
      const dir = await openExistingDirectory(this.rootDir, subDir);
      if (!dir) continue;
      for await (const entry of dir.values()) {
        if (entry.kind !== 'file') continue;
        const parsed = parseZipName(getHomePath({ subDir, filename: entry.name }));
        if (!parsed || !isTarget(parsed)) continue;
        const handle = entry as FileSystemFileHandle;
        if (await hasContent(handle)) return { handle, parsed };
      }
    }
    return null;
  }
  async #removeSuperseded(
    dirs: ReadonlyArray<string>,
    isSuperseded: (location: ZipLocation) => boolean,
  ): Promise<{ removed: Array<ZipLocation>; warnings: Array<string> }> {
    const removed: Array<ZipLocation> = [];
    const warnings: Array<string> = [];
    for (const subDir of dirs) {
      try {
        const dir = await openExistingDirectory(this.rootDir, subDir);
        if (!dir) continue;
        const locations: Array<ZipLocation> = [];
        for await (const entry of dir.values()) {
          const location = { subDir, filename: entry.name };
          if (entry.kind === 'file' && isSuperseded(location)) locations.push(location);
        }
        for (const location of locations) {
          try {
            await dir.removeEntry(location.filename);
            removed.push(location);
          } catch (e: unknown) {
            if (isNotFoundError(e)) continue;
            console.warn(`zipSaver: 古いZIPの削除に失敗 "${location.filename}"`, e);
            warnings.push(`古いZIP「${location.filename}」の削除に失敗: ${toErrorMessage(e)}`);
          }
        }
      } catch (e: unknown) {
        console.warn(`zipSaver: 古いZIPの確認に失敗 "${subDir}"`, e);
        warnings.push(`古いZIPの確認に失敗（${subDir}）: ${toErrorMessage(e)}`);
      }
    }
    return { removed, warnings };
  }
}

const SHARED_SAVE_LOCK_NAME = 'saveShared';

// NOTE: 書き込みの失敗か中止は呼び出し側へ投げるため、後始末のabortの失敗は捨てる。
const abortQuietly = (writable: FileSystemWritableFileStream, reason?: unknown): Promise<void> => writable.abort(reason).catch(() => {});

const hasFile = (dir: FileSystemDirectoryHandle, filename: string): Promise<boolean> =>
  dir.getFileHandle(filename).then(
    () => true,
    (e: unknown) => {
      if (isNotFoundError(e)) return false;
      throw e;
    },
  );

const getSharedDataLockName = (file: SharedDataFileName): string => `saveSharedData:${file}`;

const writeFile = async ({ dir, filename }: WriteTarget, blob: Blob, signal?: AbortSignal): Promise<void> => {
  const hasExisting = await hasFile(dir, filename);
  let writable: FileSystemWritableFileStream | undefined;
  let onAbort: (() => void) | undefined;
  try {
    const fileHandle = await dir.getFileHandle(filename, { create: true });
    writable = await fileHandle.createWritable();
    const stream = writable;
    onAbort = () => void abortQuietly(stream, signal?.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    signal?.throwIfAborted();
    await stream.write(blob);
    signal?.throwIfAborted();
    await stream.close();
  } catch (e: unknown) {
    if (writable) await abortQuietly(writable);
    // NOTE: 書き込みの失敗を投げ直すため、作りかけのファイルの削除の失敗は捨てる。
    if (!hasExisting) await dir.removeEntry(filename).catch(() => {});
    throw e;
  } finally {
    if (onAbort) signal?.removeEventListener('abort', onAbort);
  }
};

const listSavedNames = async (dir: FileSystemDirectoryHandle): Promise<Set<string>> => {
  const handles = await listNonEmptyFiles(dir, () => true);
  return new Set(handles.map((handle) => handle.name));
};

const openSharedCategory = async (sharedDir: FileSystemDirectoryHandle, category: string): Promise<SharedCategoryFolder> => {
  const dir = await sharedDir.getDirectoryHandle(category, { create: true });
  return {
    savedNames: await listSavedNames(dir),
    write: (filename, blob, signal) => writeFile({ dir, filename }, blob, signal),
  };
};

const isWrittenSince = async (dir: FileSystemDirectoryHandle, filename: string, since: number): Promise<boolean> => {
  try {
    const file = await (await dir.getFileHandle(filename)).getFile();
    return file.size > 0 && file.lastModified >= since;
  } catch (e: unknown) {
    if (isNotFoundError(e)) return false;
    throw e;
  }
};

const writeSharedDataFile = async (sharedDir: FileSystemDirectoryHandle, { name, capturedAt, serialize }: SharedDataFile): Promise<void> => {
  if (await isWrittenSince(sharedDir, name, capturedAt)) return;
  const blob = new Blob([serialize()], { type: 'application/json' });
  await writeFile({ dir: sharedDir, filename: name }, blob);
};

const readGuestZipSource = async (found: FoundZip | null): Promise<GuestZipSource | null> => {
  if (!found) return null;
  return { file: await found.handle.getFile(), name: found.parsed.displayName };
};
