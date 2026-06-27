import { BlobReader, BlobWriter, TextReader, ZipWriter, Uint8ArrayReader, type EntryMetaData, type ZipWriterAddDataOptions } from '@zip.js/zip.js';
import { toSafeFileName } from '@/utils/textFormat';
import type { RequestCircuit } from '@/repository/gameServer/serverClient';

type ZipRoot = {
  writer: ZipWriter<Blob>;
  circuit: RequestCircuit;
  claimed: Set<string>;
  zipped: Set<string>;
  failedUrls: Set<string>;
  pending: Set<Promise<unknown>>;
  failure: { reason: unknown } | null;
};

export class ZipDir {
  #dir: string;
  #root: ZipRoot;
  constructor(dirName: string | undefined, parent: ZipDir | RequestCircuit) {
    if (parent instanceof ZipDir) {
      this.#dir = dirName ? parent.#path(dirName) : parent.#dir;
      this.#root = parent.#root;
    } else {
      this.#dir = dirName ? toSafeFileName(dirName) : '';
      this.#root = {
        writer: new ZipWriter(new BlobWriter('application/zip'), { bufferedWrite: true }),
        circuit: parent,
        claimed: new Set(),
        zipped: new Set(),
        failedUrls: new Set(),
        pending: new Set(),
        failure: null,
      };
    }
  }

  get circuit(): RequestCircuit {
    return this.#root.circuit;
  }

  #path = (entryName: string) => (this.#dir ? `${this.#dir}/${toSafeFileName(entryName)}` : toSafeFileName(entryName));

  #track = <T>(task: Promise<T>): Promise<T> => {
    const root = this.#root;
    root.pending.add(task);
    task.then(
      () => root.pending.delete(task),
      (reason: unknown) => {
        root.pending.delete(task);
        root.failure ??= { reason };
      },
    );
    return task;
  };

  #write = async (n: string, reader: Parameters<ZipWriter<Blob>['add']>[1]): Promise<EntryMetaData> => {
    try {
      const entry = await this.#root.writer.add(n, reader, getEntryOptions(n));
      this.#root.zipped.add(n);
      return entry;
    } catch (e: unknown) {
      if (this.#root.circuit.signal.aborted) throw e;
      // HACK: zip.jsは書き込み先が壊れると理由なし(undefined)でrejectするため、causeを付けて包む。
      throw new Error(`zip: 書き込み失敗 "${n}"`, { cause: e });
    }
  };

  #addFile = async (n: string, body: ReadableStream<Uint8Array> | Uint8Array | Blob | string): Promise<void> => {
    if (body instanceof Uint8Array) await this.#write(n, new Uint8ArrayReader(body));
    else if (body instanceof ReadableStream) await this.#write(n, body);
    else if (body instanceof Blob) await this.#write(n, new BlobReader(body));
    else await this.#write(n, new TextReader(body));
  };

  fetchBlob = async (url: string): Promise<Blob | null> => {
    if (this.#root.failure) throw this.#root.failure.reason ?? new Error('zip: 書き込み失敗');
    const result = await this.#root.circuit.fetchAsset(url);
    if (result.kind === 'ok') return result.blob;
    if (result.kind === 'failed') {
      this.#root.failedUrls.add(url);
      console.warn(`zip: URL取得失敗 "${url}"`, result.failure);
    }
    return null;
  };

  // NOTE: ストリームのまま渡すとzip.jsの書き込み待ちの間もfetchのタイムアウトが進み、取得と書き込みの失敗も区別できない。
  #addFromUrl = async (n: string, url: string): Promise<EntryMetaData | null> => {
    const blob = await this.fetchBlob(url);
    if (!blob) return null;
    return this.#write(n, new BlobReader(blob));
  };

  folder = (name: string) => new ZipDir(name, this);
  fileAsync = (entryName: string, body: ReadableStream<Uint8Array> | Uint8Array | Blob | string | null): Promise<void> => {
    if (!body) return Promise.resolve();
    const n = this.#path(entryName);
    if (this.#root.claimed.has(n)) return Promise.resolve();
    this.#root.claimed.add(n);
    return this.#track(this.#addFile(n, body));
  };
  fileFromUrlAsync = (entryName: string, url: string): Promise<EntryMetaData | null> => {
    const n = this.#path(entryName);
    if (this.#root.claimed.has(n)) return Promise.resolve(null);
    this.#root.claimed.add(n);
    return this.#track(this.#addFromUrl(n, url));
  };
  has = (entryName: string) => this.#root.zipped.has(this.#path(entryName));
  markFailedUrl = (url: string): void => {
    this.#root.failedUrls.add(url);
  };
  get failedUrlCount(): number {
    return this.#root.failedUrls.size;
  }
  end = async (): Promise<Blob> => {
    const root = this.#root;
    while (root.pending.size) await Promise.allSettled(root.pending);
    if (root.failure) throw root.failure.reason ?? new Error('zip: 書き込み失敗');
    return root.writer.close();
  };
}

const INCOMPRESSIBLE_EXTENSION_PATTERN = /\.(png|jpe?g|webp|gif|avif|mp4|webm|zip)$/i;

const STORED_ENTRY_OPTIONS: ZipWriterAddDataOptions = { level: 0 };

const getEntryOptions = (entryName: string): ZipWriterAddDataOptions | undefined => {
  if (INCOMPRESSIBLE_EXTENSION_PATTERN.test(entryName)) return STORED_ENTRY_OPTIONS;
  return undefined;
};
