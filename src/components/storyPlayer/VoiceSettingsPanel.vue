<script setup lang="ts">
import { ref, computed, type UnwrapNestedRefs } from 'vue';
import { mdiClose, mdiTuneVariant, mdiOpenInNew } from '@mdi/js';
import { usePlayerSettingsStore } from '@/store/settingsStore';
import ParamSliders from '@/components/storyPlayer/ParamSliders.vue';
import type { SpeakerEntry } from '@/domain/playback/frameVoice';
import type { VoicevoxApi } from '@/components/storyPlayer/useVoicevox';
import { getVoicevoxSettingUrl } from '@/repository/voicevoxClient';

type VoicevoxPanelInfo = Pick<UnwrapNestedRefs<VoicevoxApi>, 'isAvailable' | 'isChecking' | 'error' | 'styles' | 'getStyleId'>;

const BUTTON_DEFAULTS = { VBtn: { size: 'x-small', variant: 'text' } };

const VOICEVOX_PARAMS = [
  { key: 'speedScale', label: '速度', min: 0.5, max: 2.0, step: 0.1, digits: 1 },
  { key: 'pitchScale', label: '音高', min: -0.15, max: 0.15, step: 0.01, digits: 2 },
  { key: 'intonationScale', label: '抑揚', min: 0.0, max: 2.0, step: 0.1, digits: 1 },
] as const;

const WEB_SPEECH_PARAMS = [
  { key: 'rate', label: '速度', min: 0.5, max: 2.0, step: 0.1, digits: 1 },
  { key: 'pitch', label: '音高', min: 0, max: 2.0, step: 0.1, digits: 1 },
] as const;

const props = defineProps<{
  voicevox: VoicevoxPanelInfo;
  ttsSpeakers: ReadonlyArray<SpeakerEntry>;
  webSpeechVoiceItems: ReadonlyArray<{ title: string; value: string }>;
}>();

defineEmits<{
  close: [];
  toggleTts: [];
  connect: [];
  disconnect: [];
}>();

const store = usePlayerSettingsStore();

const expandedKey = ref<string | null>(null);

const ttsSwitchTitle = computed(() => {
  if (!store.isTtsEnabled) return 'TTS読み上げ';
  if (props.voicevox.isAvailable) return 'TTS（VOICEVOX）';
  return 'TTS（Web Speech）';
});
const voicevoxSettingUrl = computed(() => getVoicevoxSettingUrl(store.voicevoxUrl));

const toggleExpand = (key: string) => {
  if (expandedKey.value === key) {
    expandedKey.value = null;
    return;
  }
  expandedKey.value = key;
};
</script>

<template>
  <v-sheet tag="section" color="surface" class="border-t-thin border-b-thin" :class="{ 'tts-off': !store.isTtsEnabled }" @click.stop>
    <v-defaults-provider :defaults="BUTTON_DEFAULTS">
      <div class="px-3 py-2">
        <header class="d-flex align-center ga-2 mb-1">
          <h3 class="text-body-small text-medium-emphasis">読み上げ（TTS）</h3>
          <v-switch
            :model-value="store.isTtsEnabled"
            :color="voicevox.isAvailable ? 'green' : 'primary'"
            :title="ttsSwitchTitle"
            class="flex-grow-0"
            @update:model-value="$emit('toggleTts')"
          />
          <v-spacer />
          <v-btn :icon="mdiClose" title="閉じる" @click="$emit('close')" />
        </header>

        <div class="d-flex align-center ga-1 mb-1 tts-dim">
          <span class="text-body-small text-no-wrap" :class="voicevox.isAvailable ? 'text-green-lighten-1' : 'text-medium-emphasis'">
            VOICEVOX
            <span v-if="voicevox.isAvailable" class="text-green">&#x2713;</span>
          </span>
          <v-text-field v-model="store.voicevoxUrl" placeholder="http://localhost:50021" class="text-body-small" />
          <v-btn
            size="small"
            variant="tonal"
            :disabled="voicevox.isChecking || !store.voicevoxUrl"
            :loading="voicevox.isChecking"
            @click="$emit('connect')"
          >
            接続
          </v-btn>
          <v-btn v-if="store.isVoicevoxEnabled" size="small" variant="tonal" color="error" @click="$emit('disconnect')">切断</v-btn>
          <v-btn
            :icon="mdiOpenInNew"
            density="compact"
            title="VOICEVOX設定画面を開く"
            :disabled="!voicevox.isAvailable"
            :href="voicevoxSettingUrl"
            target="_blank"
            rel="noopener"
          />
        </div>

        <v-alert type="info" class="mb-2 text-body-small tts-dim">
          <a href="https://voicevox.hiroshiba.jp/" target="_blank" rel="noopener" class="text-link">VOICEVOX</a>
          をインストールして起動すると、高品質な音声読み上げが利用できます。<br />
          標準のポート（50021）以外を使う場合は拡張機能のmanifest.json内のhost_permissionsも変更してください。<br />
          VOICEVOXが有効でも、合成に失敗したフレームはブラウザ読み上げに自動でフォールバックします。
        </v-alert>
        <v-alert v-if="voicevox.error" type="error" class="mb-2 text-body-small tts-dim">
          {{ voicevox.error }}
        </v-alert>
      </div>

      <v-divider />
      <div class="speaker-list overflow-y-auto px-3 py-2 tts-dim">
        <div class="speaker-grid text-body-small" :class="{ 'has-voicevox': voicevox.isAvailable }">
          <span class="text-medium-emphasis">話者</span>
          <span></span>
          <span v-if="voicevox.isAvailable" class="text-medium-emphasis">VOICEVOX</span>
          <span class="text-medium-emphasis">ブラウザ読み上げ</span>

          <template v-for="spk in ttsSpeakers" :key="spk.key">
            <span class="text-amber text-no-wrap cursor-pointer" @click="toggleExpand(spk.key)">{{ spk.label }}</span>
            <v-btn
              :icon="mdiTuneVariant"
              density="compact"
              class="mx-auto"
              :color="expandedKey === spk.key ? 'primary' : undefined"
              title="音声パラメータ"
              @click="toggleExpand(spk.key)"
            />
            <v-select
              v-if="voicevox.isAvailable"
              :model-value="voicevox.getStyleId(spk.key)"
              @update:model-value="store.setVoicevoxStyle(spk.key, $event as number)"
              :items="voicevox.styles"
              item-title="title"
              item-value="value"
              class="text-body-small"
            />
            <v-select
              :model-value="store.getWebSpeechSetting(spk.key).voice"
              @update:model-value="store.setWebSpeechSetting(spk.key, 'voice', $event as string)"
              :items="webSpeechVoiceItems"
              item-title="title"
              item-value="value"
              class="text-body-small"
            />
            <v-expand-transition>
              <div v-if="expandedKey === spk.key" class="expand-content">
                <template v-if="voicevox.isAvailable">
                  <p class="text-medium-emphasis mb-1">&lt;VOICEVOX&gt;</p>
                  <ParamSliders
                    :params="VOICEVOX_PARAMS"
                    :values="store.getVoicevoxParams(spk.key)"
                    @update="(k, v) => store.setVoicevoxParam(spk.key, k, v)"
                    class="mb-3"
                  />
                </template>
                <p class="text-medium-emphasis mb-1">&lt;ブラウザ読み上げ&gt;</p>
                <ParamSliders
                  :params="WEB_SPEECH_PARAMS"
                  :values="store.getWebSpeechSetting(spk.key)"
                  @update="(k, v) => store.setWebSpeechSetting(spk.key, k, v)"
                />
              </div>
            </v-expand-transition>
          </template>
        </div>
      </div>
    </v-defaults-provider>
  </v-sheet>
</template>

<style scoped>
@layer app-components {
  .speaker-list {
    max-height: 280px;
    scrollbar-gutter: stable;
  }
  .speaker-grid {
    display: grid;
    align-items: center;
    grid-template-columns: auto auto minmax(0, 1fr);
    gap: 10px 8px;
    &.has-voicevox {
      grid-template-columns: auto auto minmax(0, 1fr) minmax(0, 1fr);
    }
  }
  .expand-content {
    grid-column: 1 / -1;
  }
  .tts-dim {
    transition: opacity 0.2s ease;
  }
  .tts-off .tts-dim {
    opacity: 0.4;
  }
}
</style>
