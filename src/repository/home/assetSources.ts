import type { Unzipper } from '@/utils/zipReader';
import { isNotFoundError } from '@/utils/errorUtils';
import { findZipRootDir } from '@/repository/home/zipLayout';

type OpenedCharaZip = { zip: Unzipper; rootDir: string };

export interface AssetSource {
  read(path: string): Promise<Blob | null>;
}

export class ZipSource implements AssetSource {
  constructor(private zip: Unzipper) {}
  read(path: string): Promise<Blob | null> {
    return tryReadBlob(this.zip, path);
  }
}

export class DirectorySource implements AssetSource {
  private dirCache = new Map<string, Promise<FileSystemDirectoryHandle>>();

  constructor(
    private root: FileSystemDirectoryHandle,
    private basePath: string,
  ) {}

  async read(path: string): Promise<Blob | null> {
    const segments = `${this.basePath}/${path}`.split('/').filter((s) => s);
    const filename = segments.pop();
    if (!filename) return null;
    try {
      const dir = await this.getDirectory(segments);
      return await (await dir.getFileHandle(filename)).getFile();
    } catch (e: unknown) {
      if (!isNotFoundError(e)) console.warn(`assetSources: 読み込みに失敗 "${path}"`, e);
      return null;
    }
  }

  private getDirectory(segments: ReadonlyArray<string>): Promise<FileSystemDirectoryHandle> {
    const key = segments.join('/');
    const cached = this.dirCache.get(key);
    if (cached) return cached;
    const fresh = this.openDirectory(segments);
    this.dirCache.set(key, fresh);
    // NOTE: 失敗は呼び出し側がfreshから受け取る。ここでは一時的な失敗をキャッシュに残さないことだけをする。
    fresh.catch(() => this.dirCache.delete(key));
    return fresh;
  }

  private async openDirectory(segments: ReadonlyArray<string>): Promise<FileSystemDirectoryHandle> {
    let dir = this.root;
    for (const segment of segments) dir = await dir.getDirectoryHandle(segment);
    return dir;
  }
}

export class CharaZipSource {
  private zipCache = new Map<string, Promise<OpenedCharaZip | null>>();

  constructor(
    private charaFileHandles: ReadonlyMap<string, FileSystemFileHandle>,
    private openZip: (file: File) => Promise<Unzipper>,
  ) {}

  registerEntry(charaId: string, zip: Unzipper): void {
    this.zipCache.set(charaId, Promise.resolve(toOpenedCharaZip(zip)));
  }

  async read(charaId: string, path: string): Promise<Blob | null> {
    const opened = await this.getZip(charaId);
    if (!opened) return null;
    return tryReadBlob(opened.zip, `${opened.rootDir}${path}`);
  }

  async has(charaId: string, path: string): Promise<boolean> {
    const opened = await this.getZip(charaId);
    if (!opened) return false;
    return opened.zip.has(`${opened.rootDir}${path}`);
  }

  clearCache() {
    this.zipCache.clear();
  }

  private getZip(charaId: string): Promise<OpenedCharaZip | null> {
    const cached = this.zipCache.get(charaId);
    if (cached) return cached;
    const fresh = this.openCharaZip(charaId);
    this.zipCache.set(charaId, fresh);
    return fresh;
  }

  private async openCharaZip(charaId: string): Promise<OpenedCharaZip | null> {
    const handle = this.charaFileHandles.get(charaId);
    if (!handle) return null;
    try {
      return toOpenedCharaZip(await this.openZip(await handle.getFile()));
    } catch (e: unknown) {
      if (!isNotFoundError(e)) console.warn(`assetSources: キャラクターのZIPを開けない "${handle.name}"`, e);
      // NOTE: 一時的なopen失敗を恒久キャッシュしない。
      this.zipCache.delete(charaId);
      return null;
    }
  }
}

const toOpenedCharaZip = (zip: Unzipper): OpenedCharaZip => ({ zip, rootDir: findZipRootDir(zip.fileNames) });

const tryReadBlob = async (zip: Unzipper, path: string): Promise<Blob | null> => {
  if (!zip.has(path)) return null;
  return zip.readFileAsBlobAsync(path);
};
