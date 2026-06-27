import { ref, computed, reactive, onScopeDispose, type Ref } from 'vue';
import { storeToRefs } from 'pinia';
import { usePlayerSettingsStore } from '@/store/settingsStore';
import type { BlobUrlRegistry } from '@/utils/blobUrlRegistry';
import type { FrameVoice } from '@/domain/playback/frameVoice';
import { synthesizeWithVoicevox, connectVoicevox, type VoicevoxStyle } from '@/repository/voicevoxClient';

type ConnectionState =
  { kind: 'disconnected' } | { kind: 'checking' } | { kind: 'connected'; styles: Array<VoicevoxStyle> } | { kind: 'error'; message: string };

const MAX_CONSECUTIVE_FAILURES = 3;

export const useVoicevox = (blobUrls: BlobUrlRegistry, frameVoices: Readonly<Ref<ReadonlyArray<FrameVoice>>>) => {
  const store = usePlayerSettingsStore();
  const { isTtsEnabled, isVoicevoxEnabled, voicevoxUrl, voicevoxSpeakerId, voicevoxStyleMap } = storeToRefs(store);

  const connection = ref<ConnectionState>({ kind: 'disconnected' });

  const cache = reactive(new Map<number, { url: string; synthesisKey: string }>());
  const awaitedFrame = ref<number | null>(null);
  const prefetchingFrame = ref<number | null>(null);
  const isPrefetchPaused = ref(false);
  let epoch = 0;
  let synthesisController = new AbortController();
  let connectController = new AbortController();

  const isAvailable = computed(() => connection.value.kind === 'connected');
  const isChecking = computed(() => connection.value.kind === 'checking');
  const error = computed(() => (connection.value.kind === 'error' ? connection.value.message : ''));
  const styles = computed(() => (connection.value.kind === 'connected' ? connection.value.styles : []));
  const isSynthesizing = computed(() => awaitedFrame.value !== null);

  const getStyleId = (speaker: string): number => voicevoxStyleMap.value[speaker] ?? voicevoxSpeakerId.value ?? styles.value[0]?.value ?? 0;

  const getSynthesisKey = (speaker: string): string => JSON.stringify([getStyleId(speaker), store.getVoicevoxParams(speaker)]);

  const isCurrent = (idx: number, entry: { synthesisKey: string }): boolean =>
    entry.synthesisKey === getSynthesisKey(frameVoices.value[idx]?.speaker ?? '');
  const hasCachedVoice = (idx: number): boolean => {
    const entry = cache.get(idx);
    return !!entry && isCurrent(idx, entry);
  };

  const cancelInFlight = (): number => {
    synthesisController.abort();
    synthesisController = new AbortController();
    awaitedFrame.value = null;
    prefetchingFrame.value = null;
    return ++epoch;
  };

  const evict = (idx: number, url: string) => {
    blobUrls.revoke(url);
    cache.delete(idx);
  };

  const getValidCachedUrl = (idx: number): string => {
    const entry = cache.get(idx);
    if (!entry) return '';
    if (!isCurrent(idx, entry)) {
      evict(idx, entry.url);
      return '';
    }
    return entry.url;
  };

  const synthesizeInto = async (idx: number, voice: FrameVoice, signal: AbortSignal): Promise<string> => {
    const synthesisKey = getSynthesisKey(voice.speaker);
    const blob = await synthesizeWithVoicevox({
      baseUrl: voicevoxUrl.value,
      text: voice.text,
      styleId: getStyleId(voice.speaker),
      params: store.getVoicevoxParams(voice.speaker),
      signal,
    });
    // NOTE: reset後に旧タスクの結果が入ると前の話の音声が鳴る。
    if (!blob || signal.aborted) return '';
    const url = blobUrls.create(blob);
    cache.set(idx, { url, synthesisKey });
    return url;
  };

  const stop = () => {
    cancelInFlight();
  };

  const reset = () => {
    cancelInFlight();
    isPrefetchPaused.value = false;
    for (const entry of cache.values()) blobUrls.revoke(entry.url);
    cache.clear();
  };

  const startPrefetch = (fromIndex: number) => {
    if (!isAvailable.value || !isTtsEnabled.value) return;
    const voices = frameVoices.value;
    if (!voices.length) return;
    const myEpoch = cancelInFlight();
    isPrefetchPaused.value = false;
    const { signal } = synthesisController;

    void (async () => {
      let consecutiveFailures = 0;
      for (let i = fromIndex; i < voices.length; i++) {
        if (epoch !== myEpoch) return;
        const voice = voices[i];
        if (!voice?.text || voice.eventVoice || getValidCachedUrl(i)) continue;
        prefetchingFrame.value = i;
        try {
          await synthesizeInto(i, voice, signal);
          consecutiveFailures = 0;
        } catch {
          if (epoch !== myEpoch) return;
          consecutiveFailures += 1;
          if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
            isPrefetchPaused.value = true;
            break;
          }
        }
      }
      if (epoch === myEpoch) prefetchingFrame.value = null;
    })();
  };

  const getVoiceForFrame = async (idx: number): Promise<string> => {
    const voice = frameVoices.value[idx];
    if (!voice?.text) return '';
    const hit = getValidCachedUrl(idx);
    if (hit) return hit;

    const myEpoch = cancelInFlight();
    const { signal } = synthesisController;
    awaitedFrame.value = idx;
    try {
      return await synthesizeInto(idx, voice, signal);
    } catch {
      return '';
    } finally {
      if (epoch === myEpoch) {
        awaitedFrame.value = null;
        startPrefetch(idx + 1);
      }
    }
  };

  const abortConnect = () => {
    connectController.abort();
    connectController = new AbortController();
  };

  const connect = async () => {
    if (!voicevoxUrl.value) return;
    abortConnect();
    reset();
    const { signal } = connectController;
    connection.value = { kind: 'checking' };
    const result = await connectVoicevox(voicevoxUrl.value, signal);
    if (signal.aborted) return;
    if (result.ok) {
      if (voicevoxSpeakerId.value == null && result.styles.length) {
        voicevoxSpeakerId.value = result.styles[0]!.value;
      }
      connection.value = { kind: 'connected', styles: result.styles };
    } else {
      connection.value = { kind: 'error', message: result.message };
    }
  };

  const enable = async () => {
    isVoicevoxEnabled.value = true;
    await connect();
  };

  const resume = async () => {
    if (!isVoicevoxEnabled.value || isAvailable.value || isChecking.value) return;
    await connect();
  };

  const disable = () => {
    isVoicevoxEnabled.value = false;
    abortConnect();
    reset();
    connection.value = { kind: 'disconnected' };
  };

  onScopeDispose(() => {
    abortConnect();
    reset();
  });

  return {
    isAvailable,
    isChecking,
    error,
    styles,
    isSynthesizing,
    prefetchingFrame,
    isPrefetchPaused,
    getStyleId,
    hasCachedVoice,
    stop,
    reset,
    startPrefetch,
    getVoiceForFrame,
    enable,
    resume,
    disable,
  };
};

export type VoicevoxApi = ReturnType<typeof useVoicevox>;
