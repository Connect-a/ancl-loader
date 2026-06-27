<script setup lang="ts">
import { mdiAlertCircleOutline, mdiCheckCircleOutline, mdiMagnifyPlusOutline } from '@mdi/js';
import { computed, ref, watch } from 'vue';
import CharaBattleAttributes from './CharaBattleAttributes.vue';
import SoundPlayButton from './SoundPlayButton.vue';
import DownloadButton from '@/components/DownloadButton.vue';
import {
  EVENT_VOICES,
  FACE_IMAGE_FILES,
  IMAGE_VOICES,
  MESSAGE_VOICES,
  PLAIN_VOICES,
  SECOND_ILLUST_HOME_VOICES,
  V413_VOICE,
  getV413Text,
} from '@/domain/game/charaCatalog';
import { STAT_KEYS, statModeLabels, type StatMode } from '@/domain/game/charaAttributes';
import type { CharaRow } from '@/domain/listing/listRows';
import {
  CHARA_LARGE_PORTRAIT_IMAGE,
  CHARA_PORTRAIT_IMAGE,
  ILLUST_NUMBERS,
  STANDING_BODY_IMAGE,
  charaImage,
  getIllustVariantFile,
  type IllustNumber,
} from '@/repository/gameServer/assetUrls';
import { useGameStore } from '@/store/gameStore';
import { isKeyOwnedByControl } from '@/utils/keyboardControl';

const IMAGE_VOICE_ROW_SIZE = 3;

const props = defineProps<{
  chara: CharaRow;
  prevCharaId: string | null;
  nextCharaId: string | null;
}>();
const emit = defineEmits<{
  close: [];
  searchKeyword: [keyword: string];
  searchProfileKeyword: [keyword: string];
  changeChara: [charaId: string];
}>();
const statMode = defineModel<StatMode>('statMode', { required: true });

const gameStore = useGameStore();
const isLargeImageVisible = ref(false);
const selectedFaceImage = ref(FACE_IMAGE_FILES[0] ?? '');
const selectedIllust = ref<IllustNumber>(1);

const portraitUrls = computed(() => ({
  small: charaImage.getWebUrl(props.chara.id, getIllustVariantFile(CHARA_PORTRAIT_IMAGE, selectedIllust.value)),
  large: charaImage.getWebUrl(props.chara.id, getIllustVariantFile(CHARA_LARGE_PORTRAIT_IMAGE, selectedIllust.value)),
}));

const extras = computed(() => gameStore.views.charaExtras?.[props.chara.id]);
const messageVoiceButtons = computed(() =>
  MESSAGE_VOICES.flatMap((voice) => {
    const text = extras.value?.msg?.[voice.type];
    if (!text) return [];
    return [{ voice, label: `${voice.type}：${text}` }];
  }),
);
const imageVoiceRows = computed(() => {
  const voices = [...IMAGE_VOICES];
  if (props.chara.star6AwakeVoice) voices.push(props.chara.star6AwakeVoice);
  return [voices.slice(0, IMAGE_VOICE_ROW_SIZE), voices.slice(IMAGE_VOICE_ROW_SIZE)];
});
const v413Label = computed(() => `${V413_VOICE.type}：${getV413Text(props.chara.id) || '-'}`);
const isExtrasLoading = computed(() => gameStore.views.charaExtras === undefined);

const isAcquired = computed(() => props.chara.player !== null);
const storyChipConfig = computed(() => {
  if (props.chara.storyRelease === 'all') return { color: 'green', icon: mdiCheckCircleOutline, text: 'ストーリー開放済み' };
  return { color: 'orange', icon: mdiAlertCircleOutline, text: '未開放ストーリーあり' };
});

const charaName = computed(() => {
  const name = props.chara.name;
  const i = name.indexOf('(');
  if (i < 0) return { base: name, paren: '' };
  return { base: name.slice(0, i), paren: name.slice(i) };
});

const birth = computed(() => {
  const [month = '', day = ''] = props.chara.profile.birth.split('月');
  return { month: `${month}月`, day };
});

const profileLinks = computed(() => [
  { label: '所属', value: props.chara.profile.group },
  { label: 'CV', value: props.chara.profile.cvName },
  { label: 'イラスト', value: props.chara.profile.illust },
]);

const battleStats = computed(() => {
  const stats = props.chara.stats[statMode.value];
  const { sortBase } = props.chara;
  return [
    ...STAT_KEYS.map((key) => ({ key, label: key.toUpperCase(), value: stats[key] })),
    { key: 'agi', label: 'AGI', value: sortBase.agi },
    { key: 'pos', label: 'POS', value: sortBase.pos },
  ];
});

const changeChara = (charaId: string | null) => {
  if (!charaId) return;
  emit('changeChara', charaId);
};
const resolveSteppedCharaId = (key: string) => {
  if (key === 'ArrowLeft') return props.prevCharaId;
  if (key === 'ArrowRight') return props.nextCharaId;
  return null;
};
const onKeydown = (e: KeyboardEvent) => {
  const charaId = resolveSteppedCharaId(e.key);
  if (!charaId || isKeyOwnedByControl(e)) return;
  e.preventDefault();
  changeChara(charaId);
};

watch(
  () => props.chara.id,
  () => {
    selectedIllust.value = 1;
  },
);

void gameStore.ensureView('charaExtras');
</script>

<template>
  <v-card @keydown="onKeydown" tabindex="-1">
    <v-toolbar>
      <v-toolbar-title class="d-none d-sm-flex">
        <button type="button" class="link-button" @click="emit('searchKeyword', charaName.base)">
          {{ charaName.base }}
        </button>
        <span v-if="charaName.paren">{{ charaName.paren }}</span>
        <span>：{{ chara.id }}</span>
      </v-toolbar-title>
      <v-spacer />
      <DownloadButton class="mx-3" :request="{ kind: 'chara', id: chara.id }" />
      <v-btn variant="outlined" @click="changeChara(prevCharaId)" :disabled="!prevCharaId" title="前のキャラ">＜＜</v-btn>
      <v-btn variant="outlined" @click="changeChara(nextCharaId)" :disabled="!nextCharaId" title="次のキャラ">＞＞</v-btn>
      <v-btn variant="outlined" @click="emit('close')" title="閉じる" class="mx-3">ESC</v-btn>
    </v-toolbar>
    <v-card-text class="text-body-large">
      <v-row>
        <v-col :class="isLargeImageVisible ? 'order-3' : 'order-1'" cols="12" :sm="isLargeImageVisible ? 12 : 4" :lg="isLargeImageVisible ? 12 : 3">
          <button
            v-if="!isLargeImageVisible"
            type="button"
            class="d-block w-100 position-relative btn-reset"
            title="拡大"
            @click="isLargeImageVisible = true"
          >
            <img :src="portraitUrls.small" :alt="chara.name" class="d-block w-100 h-auto rounded" />
            <v-icon
              :icon="mdiMagnifyPlusOutline"
              size="x-large"
              color="green"
              class="position-absolute bottom-0 right-0 ma-2 bg-white rounded-circle pa-1"
            />
          </button>
          <template v-if="isLargeImageVisible">
            <button type="button" class="d-block w-100 btn-reset" title="縮小" @click="isLargeImageVisible = false">
              <img :src="portraitUrls.large" :alt="chara.name" class="d-block w-100 h-auto rounded" />
            </button>
          </template>
          <v-btn-toggle v-if="chara.hasSecondIllust" v-model="selectedIllust" mandatory color="primary" class="mt-2">
            <v-btn v-for="n in ILLUST_NUMBERS" :key="n" :value="n">イラスト{{ n }}</v-btn>
          </v-btn-toggle>
          <template v-if="isLargeImageVisible">
            <div class="d-flex align-center ga-2 mt-5">
              <v-label text="表情" class="text-title-large" />
              <v-btn-toggle v-model="selectedFaceImage" mandatory color="primary">
                <v-btn v-for="(file, i) in FACE_IMAGE_FILES" :key="file" :value="file">{{ String(i + 1).padStart(2, '0') }}</v-btn>
              </v-btn-toggle>
            </div>
            <div class="position-relative">
              <img :src="charaImage.getWebUrl(chara.id, STANDING_BODY_IMAGE)" alt="" class="d-block w-100 h-auto" />
              <img :src="charaImage.getWebUrl(chara.id, selectedFaceImage)" alt="" class="position-absolute top-0 left-0 w-100 h-100" />
            </div>
          </template>
        </v-col>
        <v-col :class="isLargeImageVisible ? 'order-1' : 'order-2'" cols="12" sm="8" :md="isLargeImageVisible ? 5 : 3" lg="3">
          <div class="d-flex flex-wrap ga-1 mb-1">
            <v-chip v-if="isAcquired" color="green" :prepend-icon="mdiCheckCircleOutline" variant="outlined" size="small">所持済み</v-chip>
            <v-chip v-if="!isAcquired" variant="outlined" size="small">未所持</v-chip>
            <v-chip
              v-if="isAcquired || chara.storyRelease !== 'none'"
              :color="storyChipConfig.color"
              :prepend-icon="storyChipConfig.icon"
              variant="outlined"
              size="small"
              >{{ storyChipConfig.text }}</v-chip
            >
          </div>
          <CharaBattleAttributes :chara="chara" />
          <p class="d-flex d-sm-none">
            <button type="button" class="link-button" @click="emit('searchKeyword', charaName.base)">
              {{ charaName.base }}
            </button>
            <span v-if="charaName.paren">{{ charaName.paren }}</span>
            <span>：{{ chara.id }}</span>
          </p>
          <ul>
            <li>
              <button type="button" class="link-button" @click="emit('searchProfileKeyword', chara.battleTypeText)">
                {{ chara.battleTypeText }}
              </button>
            </li>
            <li v-for="link in profileLinks" :key="link.label">
              {{ link.label }}：<button type="button" class="link-button" @click="emit('searchProfileKeyword', link.value)">
                {{ link.value }}
              </button>
            </li>
            <li>
              誕生日：<button type="button" class="link-button" @click="emit('searchProfileKeyword', birth.month)">
                {{ birth.month }}</button
              >{{ birth.day }}
            </li>
            <li>身長：{{ chara.profile.height }}</li>
            <li>体重：{{ chara.profile.weight }}</li>
            <li>サイズ：{{ chara.profile.size }}</li>
          </ul>
        </v-col>
        <v-col :class="isLargeImageVisible ? 'order-2' : 'order-3'" cols="12" :md="isLargeImageVisible ? 7 : 5" lg="6">
          <v-radio-group v-model="statMode" inline class="mb-2">
            <v-radio v-for="m in statModeLabels" :key="m.value" :label="m.label" :value="m.value" />
          </v-radio-group>
          <div class="d-flex flex-wrap ga-1 mb-2">
            <v-chip v-for="s in battleStats" :key="s.key" size="small" variant="tonal" label>
              <span class="text-medium-emphasis me-1">{{ s.label }}</span>
              <span class="font-weight-bold">{{ s.value }}</span>
            </v-chip>
          </div>
          <v-skeleton-loader v-if="isExtrasLoading" type="paragraph" />
          <ul v-if="extras">
            <li>{{ extras.flavor }}</li>
            <li>{{ extras.details }}</li>
          </ul>
        </v-col>
        <v-col class="order-4" cols="12">
          <v-expansion-panels>
            <v-expansion-panel title="ボイス" color="primary">
              <v-expansion-panel-text>
                <div class="d-flex flex-wrap my-1">
                  <SoundPlayButton v-for="v in PLAIN_VOICES" :key="v.id" :chara-id="chara.id" :voice="v" />
                </div>
                <div class="d-flex flex-wrap my-1">
                  <SoundPlayButton v-for="b in messageVoiceButtons" :key="b.voice.id" :chara-id="chara.id" :voice="b.voice" :label="b.label" />
                  <SoundPlayButton :chara-id="chara.id" :voice="V413_VOICE" :label="v413Label" />
                  <SoundPlayButton v-for="v in EVENT_VOICES" :key="v.id" :chara-id="chara.id" :voice="v" />
                </div>
                <div v-if="chara.hasSecondIllust" class="d-flex flex-wrap my-1">
                  <SoundPlayButton v-for="v in SECOND_ILLUST_HOME_VOICES" :key="v.id" :chara-id="chara.id" :voice="v" />
                </div>
                <div v-for="(row, i) in imageVoiceRows" :key="i" class="d-flex flex-wrap my-1">
                  <SoundPlayButton v-for="v in row" :key="v.type" :chara-id="chara.id" :voice="v" />
                </div>
              </v-expansion-panel-text>
            </v-expansion-panel>
          </v-expansion-panels>
        </v-col>
      </v-row>
    </v-card-text>
  </v-card>
</template>
