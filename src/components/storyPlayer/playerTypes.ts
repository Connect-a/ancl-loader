import type { CharaSlot, EmoticonInfo, Motion, ZoomSpec } from '@/domain/playback/storyElement';

export type StageZoom = { scale: number; originX: number };

export type Panel = 'volume' | 'voice' | 'audioControls';

export type StoryMovie = { kind: 'none' } | { kind: 'ready'; url: string } | { kind: 'failed'; message: string };

export type ResolvedFrame = {
  bgUrl: string | null;
  isSceneBg: boolean;
  zoom: ZoomSpec;
  movie: StoryMovie;
  charaSlots: Array<CharaSlot>;
  bgmUrl: string | null;
  envSoundUrl: string | null;
  bgMotion: Motion;
  seUrls: Array<string | null>;
  emoticonSlots: Array<EmoticonInfo>;
};
