<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { mdiClose, mdiVolumeMute, mdiVolumeHigh } from '@mdi/js';
import { usePlayerSettingsStore } from '@/store/settingsStore';

const BUTTON_DEFAULTS = { VBtn: { size: 'x-small', variant: 'text' } };

defineEmits<{
  close: [];
}>();

const store = usePlayerSettingsStore();
const {
  bgmVolume,
  isBgmMuted,
  zipVoiceVolume,
  isZipVoiceMuted,
  voicevoxVolume,
  isVoicevoxMuted,
  webSpeechVolume,
  isWebSpeechMuted,
  seVolume,
  isSeMuted,
} = storeToRefs(store);

const rows = [
  { label: 'BGM', volume: bgmVolume, isMuted: isBgmMuted },
  { label: 'ボイス', volume: zipVoiceVolume, isMuted: isZipVoiceMuted },
  { label: 'VOICEVOX', volume: voicevoxVolume, isMuted: isVoicevoxMuted },
  { label: 'ブラウザ読み上げ', volume: webSpeechVolume, isMuted: isWebSpeechMuted },
  { label: 'SE', volume: seVolume, isMuted: isSeMuted },
];
</script>

<template>
  <v-sheet tag="section" color="surface" class="border-t-thin border-b-thin px-3 py-2" @click.stop>
    <v-defaults-provider :defaults="BUTTON_DEFAULTS">
      <header class="d-flex align-center mb-1">
        <h3 class="text-body-small text-medium-emphasis">音量</h3>
        <v-spacer />
        <v-btn :icon="mdiClose" title="閉じる" @click="$emit('close')" />
      </header>
      <div v-for="row in rows" :key="row.label" class="d-flex align-center ga-1 mb-1">
        <span class="volume-label text-body-small">{{ row.label }}</span>
        <v-btn
          :icon="row.isMuted.value ? mdiVolumeMute : mdiVolumeHigh"
          :title="row.isMuted.value ? `${row.label}のミュートを解除` : `${row.label}をミュート`"
          @click="row.isMuted.value = !row.isMuted.value"
        />
        <v-slider v-model="row.volume.value" :disabled="row.isMuted.value" :aria-label="row.label" min="0" max="1" step="0.05" />
      </div>
    </v-defaults-provider>
  </v-sheet>
</template>

<style scoped>
@layer app-components {
  .volume-label {
    min-width: 100px;
  }
}
</style>
