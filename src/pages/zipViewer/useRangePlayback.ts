import { onScopeDispose, ref, type ShallowRef } from 'vue';
import { BlobUrlRegistry } from '@/utils/blobUrlRegistry';
import { ignoreAbortError } from '@/utils/errorUtils';

export type MediaFile = {
  name: string;
  blob: Blob;
};

// HACK: これより小さい再生速度は設定すると例外になる。
const MIN_PLAYBACK_RATE = 0.07;

export const useRangePlayback = (mediaRef: Readonly<ShallowRef<HTMLMediaElement | null>>, blob: Blob) => {
  const urls = new BlobUrlRegistry();
  const src = urls.create(blob);
  const rangeFinishWaiters = new Set<() => void>();

  const isLoop = ref(true);
  const isPlaying = ref(false);
  const duration = ref(0);
  const loopRange = ref<[number, number]>([0, 0]);
  const playbackRate = ref(1);

  const notifyRangeFinished = () => {
    for (const finish of rangeFinishWaiters) finish();
  };

  const finishRange = (media: HTMLMediaElement) => {
    media.pause();
    media.currentTime = loopRange.value[0];
    notifyRangeFinished();
  };

  const play = () => {
    mediaRef.value?.play().catch(ignoreAbortError);
  };

  const pause = () => {
    mediaRef.value?.pause();
  };

  const togglePlay = () => {
    const media = mediaRef.value;
    if (!media) return;
    if (media.paused) {
      media.play().catch(ignoreAbortError);
      return;
    }
    media.pause();
  };

  const setPlaybackRate = (rate: number) => {
    playbackRate.value = rate;
    const media = mediaRef.value;
    if (!media || rate < MIN_PLAYBACK_RATE) return;
    media.playbackRate = rate;
  };

  const playUntilRangeEnd = (signal: AbortSignal): Promise<void> => {
    const media = mediaRef.value;
    if (!media || signal.aborted) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const subscription = new AbortController();
      const finish = () => {
        subscription.abort();
        rangeFinishWaiters.delete(finish);
        resolve();
      };
      rangeFinishWaiters.add(finish);
      signal.addEventListener(
        'abort',
        () => {
          media.pause();
          finish();
        },
        { signal: subscription.signal },
      );
      media.addEventListener('error', finish, { signal: subscription.signal });
      media.currentTime = loopRange.value[0];
      media.play().catch(ignoreAbortError);
    });
  };

  const onDurationChange = () => {
    const media = mediaRef.value;
    if (!media) return;
    duration.value = media.duration;
    loopRange.value = [loopRange.value[0], media.duration];
  };

  const onTimeUpdate = () => {
    const media = mediaRef.value;
    if (!media) return;
    const [start, end] = loopRange.value;
    if (media.currentTime < start) {
      media.currentTime = start;
      return;
    }
    const isRangeEndBeforeMediaEnd = end < media.duration;
    if (!isRangeEndBeforeMediaEnd || media.currentTime < end) return;
    if (isLoop.value) {
      media.currentTime = start;
      return;
    }
    finishRange(media);
  };

  const onEnded = () => {
    const media = mediaRef.value;
    if (!media) return;
    const isListPlayback = rangeFinishWaiters.size > 0;
    if (!isLoop.value || isListPlayback) {
      finishRange(media);
      return;
    }
    media.currentTime = loopRange.value[0];
    media.play().catch(ignoreAbortError);
  };

  const onPlay = () => {
    isPlaying.value = true;
  };

  const onPause = () => {
    isPlaying.value = false;
  };

  onScopeDispose(() => {
    notifyRangeFinished();
    urls.revokeAll();
  });

  return {
    src,
    isLoop,
    isPlaying,
    duration,
    loopRange,
    playbackRate,
    mediaListeners: {
      durationchange: onDurationChange,
      timeupdate: onTimeUpdate,
      ended: onEnded,
      play: onPlay,
      pause: onPause,
    },
    play,
    pause,
    togglePlay,
    setPlaybackRate,
    playUntilRangeEnd,
  };
};
