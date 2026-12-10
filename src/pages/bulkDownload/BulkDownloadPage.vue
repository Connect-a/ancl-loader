<script setup lang="ts">
import BulkDownloadStatus from '@/components/bulkDownload/BulkDownloadStatus.vue';
import { useBulkDownloadStore } from '@/store/bulkDownloadStore';

const bulkDownload = useBulkDownloadStore();
</script>

<template>
  <v-container>
    <v-card>
      <v-card-title>一括ダウンロード状況</v-card-title>
      <v-card-text>
        <BulkDownloadStatus />
        <p v-if="!bulkDownload.lastRun" class="text-medium-emphasis">実行中・完了の一括ダウンロードはありません。</p>
        <p class="text-body-medium text-medium-emphasis mt-3 mb-1">再開・新規の設定は各一覧から行えます。</p>
      </v-card-text>
      <v-card-actions class="px-4">
        <v-btn :to="{ name: 'Home' }" variant="outlined" size="small">キャラ一覧へ</v-btn>
        <v-btn :to="{ name: 'Story' }" variant="outlined" size="small">ストーリーへ</v-btn>
        <v-btn :to="{ name: 'Asmr' }" variant="outlined" size="small">ASMRへ</v-btn>
      </v-card-actions>
    </v-card>
  </v-container>
</template>
