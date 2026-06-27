<script setup lang="ts">
import { computed, ref } from 'vue';
import { mdiFolderCog, mdiCloseCircle } from '@mdi/js';
import { storeToRefs } from 'pinia';
import { useHomeDirStore, isDirectoryPickerSupported } from '@/store/homeDirStore';
import { toErrorMessage } from '@/utils/errorUtils';

const home = useHomeDirStore();
const { dirName, isGranted } = storeToRefs(home);
const changeError = ref('');

const errorText = computed(() => [changeError.value, home.failureMessage].filter((text) => text).join('\n'));

const applyHomeDirChange = async (change: () => Promise<unknown>, failureText: string): Promise<void> => {
  changeError.value = '';
  try {
    await change();
  } catch (e: unknown) {
    changeError.value = `${failureText}: ${toErrorMessage(e)}`;
  }
};

const selectHomeDir = () => applyHomeDirChange(home.select, 'フォルダを選べませんでした');
const clearHomeDir = () => applyHomeDirChange(home.clear, 'ホームディレクトリの解除に失敗しました');

const requestPermissionUnlessGranted = async () => {
  if (isGranted.value) return;
  changeError.value = '';
  const res = await home.requestPermission();
  if (!res.ok) changeError.value = res.message;
};
</script>

<template>
  <v-alert v-if="!isDirectoryPickerSupported" type="error">
    <p>
      このブラウザは<a href="https://developer.mozilla.org/ja/docs/Web/API/Window/showDirectoryPicker" target="_blank" rel="noopener noreferrer"
        >File System Access API</a
      >に非対応か無効です。
    </p>
    <p>Chrome系の対応しているブラウザで開いてください。</p>
    <p>
      Braveの有効化フラグ：<a href="brave://flags/#file-system-access-api" target="_blank" rel="noopener noreferrer"
        >brave://flags/#file-system-access-api</a
      >
    </p>
    <p>
      <a href="https://chromeenterprise.google/policies/#DefaultFileSystemWriteGuardSetting" target="_blank" rel="noopener noreferrer"
        >ポリシーで無効の場合</a
      >
    </p>
  </v-alert>
  <div v-if="isDirectoryPickerSupported" class="d-flex align-center ga-2 flex-wrap">
    <v-btn :prepend-icon="mdiFolderCog" size="small" color="primary" @click="selectHomeDir">
      {{ dirName ? 'ホームディレクトリを変更' : 'ホームディレクトリを選択' }}
    </v-btn>
    <template v-if="dirName">
      <span class="text-body-medium">{{ dirName }}</span>
      <v-chip size="x-small" :color="isGranted ? 'success' : 'warning'" @click="requestPermissionUnlessGranted">
        {{ isGranted ? '許可済み' : '要許可（クリック）' }}
      </v-chip>
      <v-btn :icon="mdiCloseCircle" size="x-small" variant="text" title="クリア" @click="clearHomeDir" />
    </template>
  </div>
  <p v-if="errorText" class="text-error text-body-small text-pre-line mt-1">{{ errorText }}</p>
</template>
