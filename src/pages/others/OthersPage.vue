<script setup lang="ts">
import { bundledCharaSkeletons, bundledCharacters } from '@/domain/game/charaCatalog';
import images from '@/repository/data/images.json';
import { CHARA_ICON_IMAGE, charaImage, monster } from '@/repository/gameServer/assetUrls';
import DownloadButton from '@/components/DownloadButton.vue';
import { useGameStore } from '@/store/gameStore';

const STORY_CHARA_ICON_ID = 'N01JIW';
const STORY_CHARA_IMAGE_URL = charaImage.getWebUrl(STORY_CHARA_ICON_ID, CHARA_ICON_IMAGE);
const ENEMY_IMAGE_URL = monster.getGraphicUrl('W001QZ', 'icon.png');
const RADIO_IMAGE_URL = 'https://ancl.jp/game/client/pc/assets/resources/native/d9/d9506b81-d0a5-48c6-89cc-44e0638a17b9.78a49.png';
const IMAGE_COLLECTION_IMAGE_URL = charaImage.getWebUrl(STORY_CHARA_ICON_ID, 'sd_23.png');

const characters = [...bundledCharacters, ...bundledCharaSkeletons].sort((a, b) => a.id.localeCompare(b.id));

const gameStore = useGameStore();

void gameStore.ensureView('unlistedCharas');
</script>

<template>
  <v-container>
    <v-row>
      <v-col>
        <v-expansion-panels>
          <v-expansion-panel title="機能">
            <v-expansion-panel-text>
              <ul>
                <li>ストーリーキャラクターのダウンロード</li>
                <li>キャラ一覧に出ないキャラクターのダウンロード</li>
                <li>敵キャラクターのダウンロード</li>
                <li>ラジオのダウンロード</li>
                <li>画像集（適当）（求情報）</li>
              </ul>
            </v-expansion-panel-text>
          </v-expansion-panel>
        </v-expansion-panels>
      </v-col>
    </v-row>

    <v-row density="compact">
      <v-col>
        <v-list :lines="false">
          <v-list-item title="ストーリーキャラ">
            <template #prepend>
              <img :src="STORY_CHARA_IMAGE_URL" alt="" width="100" height="100" loading="lazy" class="object-cover d-block rounded-sm me-4" />
            </template>
            <v-list-item-subtitle>
              <ul>
                <li v-for="c of characters" :key="c.id">{{ c.id }}：{{ c.name }}</li>
              </ul>
            </v-list-item-subtitle>
            <template #append>
              <DownloadButton :request="{ kind: 'storyCharaArchive' }" />
            </template>
          </v-list-item>

          <v-list-item v-for="c of gameStore.views.unlistedCharas ?? []" :key="c.id" :title="c.name">
            <template #prepend>
              <img
                :src="charaImage.getWebUrl(c.id, CHARA_ICON_IMAGE)"
                alt=""
                width="100"
                height="100"
                loading="lazy"
                class="object-cover d-block rounded-sm me-4"
              />
            </template>
            <v-list-item-subtitle>{{ c.id }}：キャラ一覧に出ないキャラ</v-list-item-subtitle>
            <template #append>
              <DownloadButton :request="{ kind: 'chara', id: c.id }" is-saved-state-visible />
            </template>
          </v-list-item>

          <v-list-item title="エネミー">
            <template #prepend>
              <img :src="ENEMY_IMAGE_URL" alt="" width="100" height="100" loading="lazy" class="object-cover d-block rounded-sm me-4" />
            </template>

            <template #append>
              <DownloadButton :request="{ kind: 'enemies' }" />
            </template>
          </v-list-item>

          <v-list-item title="ラジオ">
            <template #prepend>
              <img :src="RADIO_IMAGE_URL" alt="" width="100" height="100" loading="lazy" class="object-cover d-block rounded-sm me-4" />
            </template>
            <v-list-item-subtitle>番組表＆ラジオ</v-list-item-subtitle>
            <template #append>
              <DownloadButton :request="{ kind: 'radio' }" />
            </template>
          </v-list-item>

          <v-list-item title="画像集">
            <template #prepend>
              <img :src="IMAGE_COLLECTION_IMAGE_URL" alt="" width="100" height="100" loading="lazy" class="object-cover d-block rounded-sm me-4" />
            </template>
            <v-list-item-subtitle>
              <ul>
                <li v-for="i of images" :key="i.name">
                  <a :href="i.url" target="_blank" rel="noopener noreferrer">{{ i.name }}</a>
                </li>
              </ul>
            </v-list-item-subtitle>
          </v-list-item>
        </v-list>
      </v-col>
    </v-row>
  </v-container>
</template>
