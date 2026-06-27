<script setup lang="ts">
import { mdiPlayCircle } from '@mdi/js';
import type { CharaVoice } from '@/domain/game/charaCatalog';
import { charaImage, charaVoice } from '@/repository/gameServer/assetUrls';

const props = defineProps<{
  charaId: string;
  voice: CharaVoice;
  label?: string;
}>();

const playVoice = () => {
  const audio = new Audio(charaVoice.getWebUrl(props.charaId, props.voice.id));
  audio.onerror = () => {
    alert(`ボイスの再生に失敗しました。ボイスが存在していない可能性があります。\ncode：${audio.error?.code}（${audio.error?.message}）`);
  };
  // NOTE: 読み込みの失敗はonerrorで知らせるため、playの拒否は捨てる。
  audio.play().catch(() => undefined);
};
</script>

<template>
  <v-btn v-if="!voice.imgSuffix" :prepend-icon="mdiPlayCircle" variant="outlined" @click="playVoice">{{ label ?? voice.type }}</v-btn>
  <button v-if="voice.imgSuffix" type="button" class="btn-reset" :title="voice.type" @click="playVoice">
    <img
      class="d-block border-sm border-current text-white rounded"
      height="48"
      loading="lazy"
      :alt="voice.type"
      :src="charaImage.getWebUrl(charaId, voice.imgSuffix)"
    />
  </button>
</template>
