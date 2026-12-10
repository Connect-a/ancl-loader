export class BlobUrlRegistry {
  readonly #urls = new Set<string>();

  create(blob: Blob): string {
    const url = URL.createObjectURL(blob);
    this.#urls.add(url);
    return url;
  }

  revoke(url: string): void {
    URL.revokeObjectURL(url);
    this.#urls.delete(url);
  }

  revokeAll(): void {
    for (const url of this.#urls) URL.revokeObjectURL(url);
    this.#urls.clear();
  }
}

export class LatestBlobUrl {
  readonly #urls = new BlobUrlRegistry();
  #generation = 0;

  async replace(pendingBlob: Promise<Blob | null | undefined> | undefined): Promise<string | null> {
    this.#generation += 1;
    const generation = this.#generation;
    const blob = await pendingBlob;
    if (!blob || generation !== this.#generation) return null;
    this.#urls.revokeAll();
    return this.#urls.create(blob);
  }

  revoke(): void {
    this.#generation += 1;
    this.#urls.revokeAll();
  }
}
