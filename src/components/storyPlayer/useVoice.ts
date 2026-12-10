import { ref, computed, reactive, onScopeDispose, type Ref } from 'vue';
import { storeToRefs } from 'pinia';
import { usePlayerSettingsStore, VOLUME_MASTER } from '@/store/settingsStore';
import { BlobUrlRegistry } from '@/utils/blobUrlRegistry';
import type { Asset } from '@/domain/playback/storyAsset';
import { buildSpeakerEntries } from '@/domain/playback/frameVoice';
import type { LoadedStory } from '@/domain/playback/entryManifest';
import type { Resolver } from '@/domain/playback/assetResolver';
import { useVoicevox } from '@/components/storyPlayer/useVoicevox';

type VoiceResolution =
  { type: 'url'; url: string; source: 'zip' | 'voicevox' } | { type: 'webSpeech'; text: string; speaker: string } | { type: 'none' };

type VoiceBarSegClass = 'seg-none' | 'seg-zip' | 'seg-pending' | 'seg-loading' | 'seg-cached';

export type VoiceApi = ReturnType<typeof useVoice>;

const HAS_WEB_SPEECH = 'speechSynthesis' in window;
const isWebSpeechSpeaking = () => HAS_WEB_SPEECH && speechSynthesis.speaking;

export const useVoice = (story: Readonly<Ref<LoadedStory>>, resolveAsset: Resolver['resolve']) => {
  const store = usePlayerSettingsStore();
  const { isTtsEnabled, webSpeechVolume, isWebSpeechMuted } = storeToRefs(store);

  const blobUrls = new BlobUrlRegistry();
  const webSpeechVoices = ref<Array<SpeechSynthesisVoice>>([]);
  // HACK: Chromeはutteranceが参照切れでGCされるとonend/onerrorが発火しないため、発話中は保持する。
  let activeUtterance: SpeechSynthesisUtterance | null = null;

  const frameVoices = computed(() => story.value.frameVoices);
  const ttsSpeakers = computed(() => buildSpeakerEntries(story.value.speakers));
  const webSpeechVoiceItems = computed(() => webSpeechVoices.value.map((v) => ({ title: v.name, value: v.name })));

  const voicevox = useVoicevox(blobUrls, frameVoices);

  const voiceBarSegments = computed((): Array<VoiceBarSegClass> => {
    const loadingFrame = voicevox.prefetchingFrame.value;
    return frameVoices.value.map((v, i): VoiceBarSegClass => {
      if (v.eventVoice) return 'seg-zip';
      if (!v.text) return 'seg-none';
      if (voicevox.hasCachedVoice(i)) return 'seg-cached';
      if (i === loadingFrame) return 'seg-loading';
      return 'seg-pending';
    });
  });

  const voiceBarTooltip = computed(() => {
    const segs = voiceBarSegments.value;
    const countSegments = (...kinds: Array<VoiceBarSegClass>): number => segs.filter((s) => kinds.includes(s)).length;
    const noVoice = countSegments('seg-none', 'seg-zip');
    const cached = countSegments('seg-cached');
    const loading = countSegments('seg-loading');
    const pending = countSegments('seg-pending');
    return `${segs.length}フレーム: ロード不要 ${noVoice} / ロード済 ${cached} / 読込中 ${loading} / 待機 ${pending}`;
  });

  const enableVoicevox = async (fromIndex: number) => {
    await voicevox.enable();
    voicevox.startPrefetch(fromIndex);
  };

  const resumeTts = async (fromIndex: number) => {
    if (!isTtsEnabled.value) return;
    await voicevox.resume();
    voicevox.startPrefetch(fromIndex);
  };

  const toggleTts = (fromIndex: number) => {
    isTtsEnabled.value = !isTtsEnabled.value;
    if (!isTtsEnabled.value) {
      voicevox.stop();
      return;
    }
    void resumeTts(fromIndex);
  };

  const loadWebSpeechVoices = () => {
    if (!HAS_WEB_SPEECH) return;
    webSpeechVoices.value = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('ja'));
  };

  const speakWithWebSpeech = (text: string, speaker: string, onEnd: () => void) => {
    if (!HAS_WEB_SPEECH) {
      onEnd();
      return;
    }
    const setting = store.getWebSpeechSetting(speaker);
    const utter = new SpeechSynthesisUtterance(text);
    const selectedVoice = webSpeechVoices.value.find((v) => v.name === setting.voice);
    if (selectedVoice) utter.voice = selectedVoice;
    utter.rate = setting.rate;
    utter.pitch = setting.pitch;
    utter.volume = isWebSpeechMuted.value ? 0 : webSpeechVolume.value * VOLUME_MASTER.webSpeech;
    const finish = () => {
      if (activeUtterance === utter) activeUtterance = null;
      onEnd();
    };
    utter.onend = finish;
    utter.onerror = finish;
    activeUtterance = utter;
    speechSynthesis.speak(utter);
  };

  // NOTE: ここでVOICEVOXを止めると先読みまで落ちる。
  const cancelSpeech = () => {
    if (HAS_WEB_SPEECH) speechSynthesis.cancel();
  };

  const resolveFrameVoice = async (idx: number): Promise<VoiceResolution> => {
    const voice = frameVoices.value[idx];
    if (!voice) return { type: 'none' };

    const resolveRecording = async (asset: Asset | null): Promise<VoiceResolution | null> => {
      const url = asset ? await resolveAsset(asset) : null;
      return url ? { type: 'url', url, source: 'zip' } : null;
    };
    const resolveEventVoice = () => resolveRecording(voice.eventVoice);
    const resolveCharaVoice = () => resolveRecording(voice.charaVoice);
    const resolveVoicevoxVoice = async (): Promise<VoiceResolution | null> => {
      if (!voice.text || !voicevox.isAvailable.value) return null;
      const url = await voicevox.getVoiceForFrame(idx);
      return url ? { type: 'url', url, source: 'voicevox' } : null;
    };
    const resolveWebSpeechVoice = async (): Promise<VoiceResolution | null> =>
      voice.text ? { type: 'webSpeech', text: voice.text, speaker: voice.speaker } : null;

    const candidates = isTtsEnabled.value ? [resolveEventVoice, resolveVoicevoxVoice, resolveWebSpeechVoice] : [resolveEventVoice, resolveCharaVoice];
    for (const candidate of candidates) {
      const resolution = await candidate();
      if (resolution) return resolution;
    }
    return { type: 'none' };
  };

  loadWebSpeechVoices();
  if (HAS_WEB_SPEECH) {
    speechSynthesis.addEventListener('voiceschanged', loadWebSpeechVoices);
    onScopeDispose(() => speechSynthesis.removeEventListener('voiceschanged', loadWebSpeechVoices));
  }

  return reactive({
    ttsSpeakers,
    webSpeechVoiceItems,
    voiceBarSegments,
    voiceBarTooltip,
    resolveFrameVoice,
    speakWithWebSpeech,
    isWebSpeechSpeaking,
    cancelSpeech,
    toggleTts,
    resumeTts,
    enableVoicevox,
    voicevox,
  });
};
