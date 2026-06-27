<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { RELEASE_NOTES } from '@/repository/updateCheck';

const route = useRoute();

const selectedVersion = ref(RELEASE_NOTES[0]?.version ?? '');

const selectedNote = computed(() => RELEASE_NOTES.find((n) => n.version === selectedVersion.value) ?? null);

watch(
  () => route.query.version,
  (version) => {
    if (typeof version === 'string' && RELEASE_NOTES.some((n) => n.version === version)) selectedVersion.value = version;
  },
  { immediate: true },
);
</script>

<template>
  <v-container>
    <v-row>
      <v-col>
        <v-card>
          <v-card-title>ℹ️お知らせ</v-card-title>
          <v-card-text v-if="RELEASE_NOTES.length">
            <v-btn-toggle v-model="selectedVersion" mandatory divided variant="outlined" density="compact" class="mb-3 flex-wrap h-auto">
              <v-btn v-for="note in RELEASE_NOTES" :key="note.version" :value="note.version">{{ note.version }}</v-btn>
            </v-btn-toggle>
            <template v-if="selectedNote">
              <p class="text-body-small text-medium-emphasis mb-2">{{ selectedNote.date }}</p>
              <p class="font-weight-bold">機能追加</p>
              <ul class="ms-5 mb-3">
                <li v-for="item in selectedNote.added" :key="item">{{ item }}</li>
              </ul>
              <template v-if="selectedNote.changed.length">
                <p class="font-weight-bold">変更</p>
                <ul class="ms-5 mb-3">
                  <li v-for="item in selectedNote.changed" :key="item">{{ item }}</li>
                </ul>
              </template>
              <template v-if="selectedNote.requests.length">
                <p class="font-weight-bold">お願いしたいこと</p>
                <ul class="ms-5">
                  <li v-for="item in selectedNote.requests" :key="item">{{ item }}</li>
                </ul>
              </template>
            </template>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>

    <v-row>
      <v-col>
        <iframe src="https://support.angelic-link.jp/news/" title="サポートサイトのお知らせ" class="w-100 border-0" height="640"></iframe>
      </v-col>
    </v-row>
    <v-row>
      <v-col>
        <iframe src="https://ancl.jp/html/main_bottom/" title="ゲーム内のお知らせ" class="w-100 border-0" height="640"></iframe>
      </v-col>
    </v-row>
  </v-container>
</template>
