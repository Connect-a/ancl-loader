import { BlobReader, BlobWriter, Data64URIWriter, TextWriter, ZipReader, type Entry, type FileEntry } from '@zip.js/zip.js';

export class Unzipper {
  readonly #entries: ReadonlyArray<Entry>;
  readonly #entryByPath: ReadonlyMap<string, Entry>;

  private constructor(entries: ReadonlyArray<Entry>) {
    this.#entries = entries;
    // NOTE: 同じパスの項目が複数あるときは、先にあるものを読む。
    this.#entryByPath = new Map(entries.toReversed().map((e) => [e.filename, e]));
  }

  static async open(file: File): Promise<Unzipper> {
    const entries = await new ZipReader(new BlobReader(file)).getEntries();
    for (const e of entries) e.filename = toZipPath(e.filename);
    return new Unzipper(entries);
  }

  get fileNames(): Array<string> {
    return this.#entries.filter((x) => !x.directory && x.filename).map((x) => x.filename);
  }

  has(filename: string): boolean {
    return this.#entryByPath.has(toZipPath(filename));
  }

  readFileAsBlobAsync(filename: string): Promise<Blob> {
    return this.#getFileEntry(filename).getData(new BlobWriter());
  }

  readFileAsTextAsync(filename: string): Promise<string> {
    return this.#getFileEntry(filename).getData(new TextWriter());
  }

  async readFileAsJsonAsync<T>(filename: string): Promise<T> {
    return JSON.parse(await this.readFileAsTextAsync(filename)) as T;
  }

  readFileAsData64UriAsync(filename: string, mimeString?: string): Promise<string> {
    return this.#getFileEntry(filename).getData(new Data64URIWriter(mimeString));
  }

  #getFileEntry(filename: string): FileEntry {
    const target = this.#entryByPath.get(toZipPath(filename));
    if (!target) throw new Error(`存在していないファイルを読もうとした。（${filename}）`);
    if (target.directory) throw new Error(`ディレクトリを読もうとした。（${filename}）`);
    return target;
  }
}

// NOTE: 書き込み側は先頭`/`付きのパスで書き込むことがある。
const toZipPath = (filename: string): string => filename.replace(/^\/+/, '');
