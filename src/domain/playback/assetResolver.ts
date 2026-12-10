import { BlobUrlRegistry } from '@/utils/blobUrlRegistry';
import {
  STANDING_BODY_IMAGE,
  STANDING_IMAGE_PREFIX,
  charaImage,
  charaVoice,
  eventAssets,
  getStaticAssetUrl,
} from '@/repository/gameServer/assetUrls';
import { getCharaImagePath, getCharaVoicePath, parseMergedCharaImageFile } from '@/repository/home/zipLayout';
import { fetchGameAsset } from '@/repository/gameServer/serverClient';
import { Unzipper } from '@/utils/zipReader';
import { type EntryManifest, resolveStoryAssetPath } from '@/domain/playback/entryManifest';
import {
  assets,
  getAssetBasename,
  getAssetKey,
  getEventKeyPrefix,
  getSharedAssetPath,
  getStandingFaceFile,
  getStaticAsset,
  type Asset,
  type SharedAsset,
  type StoryAssetKind,
} from '@/domain/playback/storyAsset';
import { mergeImageLayers } from '@/utils/imageCanvas';
import { ZipSource, CharaZipSource, type AssetSource } from '@/repository/home/assetSources';

type AssetSources = {
  entryZip: ZipSource;
  shared: AssetSource | null;
  charaZip: CharaZipSource;
  manifest: EntryManifest;
};

type SessionInputs = {
  entryZip: Unzipper;
  sharedSource: AssetSource | null;
  charaHandleMap: ReadonlyMap<string, FileSystemFileHandle>;
  manifest: EntryManifest;
  onWebResource: (url: string) => void;
};

export type Resolver = {
  resolve(asset: Asset): Promise<string | null>;
  revokeAll(): void;
  revokeEvent(eventId: string): void;
};

type Resolved = { data: Blob | string; webUrls?: ReadonlyArray<string> };

type EpisodeOverridableKind = 'Bg' | 'Bgm';

type EpisodeOverridableAsset = Extract<SharedAsset, { kind: EpisodeOverridableKind }>;

export class AssetResolver implements Resolver {
  private blobUrls = new BlobUrlRegistry();
  private urlCache = new Map<string, Promise<string | null>>();
  private isDisposed = false;

  constructor(
    private sources: AssetSources,
    private onWebResource: (url: string) => void,
  ) {}

  static create({ entryZip, sharedSource, charaHandleMap, manifest, onWebResource }: SessionInputs): AssetResolver {
    const charaZip = new CharaZipSource(charaHandleMap, (f) => Unzipper.open(f));
    if (manifest.charaId) charaZip.registerEntry(manifest.charaId, entryZip);

    return new AssetResolver(
      {
        entryZip: new ZipSource(entryZip),
        shared: sharedSource,
        charaZip,
        manifest,
      },
      onWebResource,
    );
  }

  resolve = (asset: Asset): Promise<string | null> => {
    const key = getAssetKey(asset);
    const cached = this.urlCache.get(key);
    if (cached) return cached;
    const fresh = this.fetchRaw(asset).then((resolved) => {
      if (!resolved) return null;
      resolved.webUrls?.forEach((url) => this.onWebResource(url));
      return this.toUrl(resolved.data);
    });
    this.urlCache.set(key, fresh);
    // NOTE: 失敗は呼び出し側がfreshから受け取る。ここでは失敗をキャッシュに残さないことだけをする。
    fresh.catch(() => {
      if (this.urlCache.get(key) === fresh) this.urlCache.delete(key);
    });
    return fresh;
  };

  // NOTE: 2.x系のZIPは、合成できた立ち絵だけに詰めて番号を振っている。手前の表情が欠けていると番号がずれるため、そのZIPの合成画像は使わない。
  private async hasEveryStandingFace(charaId: string, mergedIndex: number): Promise<boolean> {
    for (let index = 0; index <= mergedIndex; index++) {
      if (!(await this.sources.charaZip.has(charaId, getCharaImagePath(getStandingFaceFile(index))))) return false;
    }
    return true;
  }

  private async fetchStandingImage(charaId: string, file: string, mergedIndex: number): Promise<Resolved> {
    if (await this.hasEveryStandingFace(charaId, mergedIndex)) {
      const local = await this.sources.charaZip.read(charaId, getCharaImagePath(file));
      if (local) return resolveFromLocal(local);
    }
    return mergeStandingImage(charaId, mergedIndex);
  }

  private async fetchRaw(asset: Asset): Promise<Resolved | null> {
    switch (asset.kind) {
      case 'CharaImage': {
        const merged = parseMergedCharaImageFile(asset.file);
        if (merged?.prefix === STANDING_IMAGE_PREFIX) return this.fetchStandingImage(asset.charaId, asset.file, merged.index);
        const local = await this.sources.charaZip.read(asset.charaId, getCharaImagePath(asset.file));
        if (local) return resolveFromLocal(local);
        return resolveFromWeb(charaImage.getWebUrl(asset.charaId, asset.file));
      }
      case 'CharaVoice': {
        const local = await this.sources.charaZip.read(asset.charaId, getCharaVoicePath(asset.voiceId));
        if (local) return resolveFromLocal(local);
        return resolveFromWeb(charaVoice.getWebUrl(asset.charaId, asset.voiceId));
      }
      case 'StoryVoice':
      case 'StoryMovie':
      case 'StoryImage':
      case 'StoryBg':
      case 'StoryBgm': {
        const path = resolveStoryAssetPath(this.sources.manifest, asset);
        const local = path ? await this.sources.entryZip.read(path) : null;
        if (local) return resolveFromLocal(local);
        const getWebUrl = STORY_WEB_URL_GETTERS[asset.kind];
        if (!getWebUrl) return null;
        return resolveFromWeb(getWebUrl(asset.eventId, asset.file));
      }
      case 'Bg':
      case 'Bgm':
      case 'Se':
      case 'Emo':
      case 'SceneImg': {
        const path = getSharedAssetPath(asset);
        const local = (await this.sources.entryZip.read(path)) ?? (await this.sources.shared?.read(path));
        if (local) return resolveFromLocal(local);
        return resolveFromWeb(getStaticAssetUrl(getStaticAsset(asset.kind), asset.file));
      }
    }
  }

  revokeAll(): void {
    this.isDisposed = true;
    this.blobUrls.revokeAll();
    this.urlCache.clear();
    this.sources.charaZip.clearCache();
  }

  revokeEvent(eventId: string): void {
    const prefix = getEventKeyPrefix(eventId);
    for (const [key, urlPromise] of this.urlCache) {
      if (!key.startsWith(prefix)) continue;
      void urlPromise.then(
        (url) => {
          if (url !== null && url.startsWith('blob:')) this.blobUrls.revoke(url);
        },
        // NOTE: 失敗はresolveの呼び出し元へ届いている。ここでは解放するURLが無いだけ。
        () => undefined,
      );
      this.urlCache.delete(key);
    }
  }

  private toUrl(raw: Blob | string): string | null {
    if (!(raw instanceof Blob)) return raw;
    if (this.isDisposed) return null;
    return this.blobUrls.create(raw);
  }
}

// NOTE: StoryBg・StoryBgmはエピソード専用の差し替えで、Webに取りに行かない。無ければ共有のBg・Bgmを使う。
const STORY_WEB_URL_GETTERS: Partial<Record<StoryAssetKind, (eventId: string, file: string) => string>> = {
  StoryVoice: eventAssets.getVoiceUrl,
  StoryMovie: eventAssets.getMovieUrl,
  StoryImage: eventAssets.getImageUrl,
};

const EPISODE_ASSET_FACTORIES: Record<EpisodeOverridableKind, (eventId: string, file: string) => Asset> = {
  Bg: assets.createStoryBg,
  Bgm: assets.createStoryBgm,
};

const resolveFromLocal = (data: Blob): Resolved => ({ data });

const resolveFromWeb = (url: string): Resolved => ({ data: url, webUrls: [url] });

const fetchBitmap = async (url: string): Promise<ImageBitmap> => {
  const result = await fetchGameAsset(url);
  if (result.kind !== 'ok') throw new Error(`画像を取得できません "${url}"`);
  return createImageBitmap(result.blob);
};

const mergeStandingImage = async (charaId: string, mergedIndex: number): Promise<Resolved> => {
  const bodyUrl = charaImage.getWebUrl(charaId, STANDING_BODY_IMAGE);
  const faceUrl = charaImage.getWebUrl(charaId, getStandingFaceFile(mergedIndex));
  const webUrls = [bodyUrl, faceUrl];
  const [bodyR, faceR] = await Promise.allSettled([fetchBitmap(bodyUrl), fetchBitmap(faceUrl)]);
  const body = bodyR.status === 'fulfilled' ? bodyR.value : null;
  const face = faceR.status === 'fulfilled' ? faceR.value : null;
  if (!body || !face) {
    body?.close();
    face?.close();
    return { data: bodyUrl, webUrls };
  }
  try {
    const merged = await mergeImageLayers([body, face]);
    if (!merged) return { data: bodyUrl, webUrls };
    return { data: merged, webUrls };
  } catch {
    // NOTE: 重ねられないときは、体の画像だけを表示する。
    return { data: bodyUrl, webUrls };
  } finally {
    body.close();
    face.close();
  }
};

const isEpisodeOverridable = (asset: Asset): asset is EpisodeOverridableAsset => asset.kind in EPISODE_ASSET_FACTORIES;

export const createFrameAssetResolver = (resolver: Resolver, getEventId: () => string): Resolver['resolve'] => {
  const resolveWithEpisodeOverride = async (asset: Asset): Promise<string | null> => {
    if (isEpisodeOverridable(asset)) {
      const local = await resolver.resolve(EPISODE_ASSET_FACTORIES[asset.kind](getEventId(), asset.file));
      if (local !== null) return local;
    }
    return resolver.resolve(asset);
  };
  return (asset) =>
    resolveWithEpisodeOverride(asset).catch((e: unknown) => {
      throw new Error(`${getAssetBasename(asset)}を読み込めません`, { cause: e });
    });
};
