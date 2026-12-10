import { watch, onScopeDispose, type Ref } from 'vue';
import { storeToRefs } from 'pinia';
import { usePlayerSettingsStore, VOLUME_MASTER } from '@/store/settingsStore';
import type { ResolvedFrame } from '@/components/storyPlayer/playerTypes';
import type { VoiceApi } from '@/components/storyPlayer/useVoice';
import { ignoreAbortError } from '@/utils/errorUtils';

type FrameAudioVoice = Pick<VoiceApi, 'resolveFrameVoice' | 'speakWithWebSpeech' | 'isWebSpeechSpeaking' | 'cancelSpeech'>;

type AudioElementRef = Readonly<Ref<HTMLAudioElement | null>>;

type FrameAudioElements = {
  bgm: AudioElementRef;
  zipVoice: AudioElementRef;
  voicevox: AudioElementRef;
};

type AudioVolumeBinding = {
  audio: AudioElementRef;
  volume: Ref<number>;
  isMuted: Ref<boolean>;
  master: number;
};

export type FrameAudioApi = ReturnType<typeof useFrameAudio>;

const isAudioPlaying = (el: HTMLAudioElement | null): boolean => !!el && !el.paused && !el.ended;

const bindAudioVolume = ({ audio, volume, isMuted, master }: AudioVolumeBinding) => {
  watch([audio, volume, isMuted], () => {
    const el = audio.value;
    if (!el) return;
    el.volume = volume.value * master;
    el.muted = isMuted.value;
  });
};

export const useFrameAudio = (voice: FrameAudioVoice, elements: FrameAudioElements) => {
  const store = usePlayerSettingsStore();
  const { bgmVolume, isBgmMuted, zipVoiceVolume, isZipVoiceMuted, voicevoxVolume, isVoicevoxMuted, seVolume, isSeMuted } = storeToRefs(store);
  const { bgm: bgmAudio, zipVoice: zipVoiceAudio, voicevox: voicevoxAudio } = elements;

  const playingSes = new Set<HTMLAudioElement>();
  const envAudio = new Audio();
  envAudio.loop = true;
  let currentBgmUrl: string | null = null;
  let currentEnvUrl: string | null = null;

  const syncBgm = () => {
    const el = bgmAudio.value;
    if (!el) return;
    if (currentBgmUrl && !isBgmMuted.value) {
      if (el.src !== currentBgmUrl) el.src = currentBgmUrl;
      if (el.paused) el.play().catch(ignoreAbortError);
    } else {
      el.pause();
    }
  };
  const setBgm = (url: string | null) => {
    if (url === currentBgmUrl) return;
    currentBgmUrl = url;
    syncBgm();
  };

  const syncEnv = () => {
    envAudio.volume = seVolume.value * VOLUME_MASTER.se;
    if (currentEnvUrl && !isSeMuted.value) {
      if (envAudio.src !== currentEnvUrl) envAudio.src = currentEnvUrl;
      if (envAudio.paused) envAudio.play().catch(ignoreAbortError);
    } else {
      envAudio.pause();
    }
  };
  const setEnvSound = (url: string | null) => {
    if (url === currentEnvUrl) return;
    currentEnvUrl = url;
    syncEnv();
  };

  const playSe = (url: string, signal: AbortSignal): Promise<void> => {
    const el = new Audio(url);
    el.volume = seVolume.value * VOLUME_MASTER.se;
    el.muted = isSeMuted.value;
    playingSes.add(el);
    return new Promise<void>((resolve) => {
      const finishSe = () => {
        playingSes.delete(el);
        resolve();
      };
      el.addEventListener('ended', finishSe, { once: true });
      el.addEventListener('error', finishSe, { once: true });
      signal.addEventListener(
        'abort',
        () => {
          el.pause();
          finishSe();
        },
        { once: true },
      );
      el.play().catch(finishSe);
    });
  };

  const playVoiceUrl = (url: string, source: 'zip' | 'voicevox', onEnd: () => void) => {
    const el = source === 'zip' ? zipVoiceAudio.value : voicevoxAudio.value;
    if (!el) {
      onEnd();
      return;
    }
    el.src = url;
    el.onended = onEnd;
    el.onerror = onEnd;
    el.play().catch(() => onEnd());
  };
  const stopVoiceElements = () => {
    for (const el of [zipVoiceAudio.value, voicevoxAudio.value]) {
      if (!el) continue;
      el.pause();
      el.onended = null;
      el.onerror = null;
    }
  };

  const isVoicePlaying = (): boolean => isAudioPlaying(zipVoiceAudio.value) || isAudioPlaying(voicevoxAudio.value) || voice.isWebSpeechSpeaking();

  const cancelVoice = () => {
    voice.cancelSpeech();
    stopVoiceElements();
  };

  const playFrame = async (frame: ResolvedFrame, idx: number, signal: AbortSignal): Promise<void> => {
    setBgm(frame.bgmUrl);
    setEnvSound(frame.envSoundUrl);
    const sePromises = new Array<Promise<void>>();
    if (!isSeMuted.value) {
      for (const url of frame.seUrls) {
        if (url) sePromises.push(playSe(url, signal));
      }
    }

    const resolution = await voice.resolveFrameVoice(idx);
    if (signal.aborted) return;

    const voicePromise = new Promise<void>((resolve) => {
      const finishVoice = () => resolve();
      signal.addEventListener('abort', finishVoice, { once: true });
      switch (resolution.type) {
        case 'url':
          playVoiceUrl(resolution.url, resolution.source, finishVoice);
          break;
        case 'webSpeech':
          voice.speakWithWebSpeech(resolution.text, resolution.speaker, finishVoice);
          break;
        case 'none':
          finishVoice();
          break;
      }
    });

    await Promise.all([voicePromise, ...sePromises]);
  };

  const stopAmbience = () => {
    setBgm(null);
    setEnvSound(null);
  };

  bindAudioVolume({ audio: zipVoiceAudio, volume: zipVoiceVolume, isMuted: isZipVoiceMuted, master: VOLUME_MASTER.zipVoice });
  bindAudioVolume({ audio: voicevoxAudio, volume: voicevoxVolume, isMuted: isVoicevoxMuted, master: VOLUME_MASTER.voicevox });
  watch([bgmAudio, bgmVolume, isBgmMuted], () => {
    if (bgmAudio.value) bgmAudio.value.volume = bgmVolume.value * VOLUME_MASTER.bgm;
    syncBgm();
  });
  watch([seVolume, isSeMuted], () => {
    for (const el of playingSes) {
      el.volume = seVolume.value * VOLUME_MASTER.se;
      el.muted = isSeMuted.value;
    }
    syncEnv();
  });

  onScopeDispose(() => {
    stopAmbience();
    stopVoiceElements();
    envAudio.removeAttribute('src');
    envAudio.load();
  });

  return {
    playFrame,
    isVoicePlaying,
    cancelVoice,
    stopAmbience,
  };
};
