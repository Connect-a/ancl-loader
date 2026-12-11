<script setup lang="ts">
import { computed, ref } from 'vue';
import { mdiFolderOpen, mdiFolderKey } from '@mdi/js';
import HomeDirSelect from '@/components/HomeDirSelect.vue';
import { isDirectoryPickerSupported, useHomeDirStore } from '@/store/homeDirStore';
import { toErrorMessage } from '@/utils/errorUtils';

type PromptKind = 'unsupported' | 'unset' | 'ungranted';

const PROMPT_TITLES: Record<PromptKind, string> = {
  unsupported: 'このブラウザでは保存できません',
  unset: '保存先のフォルダを選んでください',
  ungranted: 'フォルダへの書き込みを許可してください',
};

const home = useHomeDirStore();

const failureText = ref('');

const promptKind = computed((): PromptKind => {
  if (!isDirectoryPickerSupported) return 'unsupported';
  if (!home.dirName) return 'unset';
  return 'ungranted';
});

const close = () => {
  failureText.value = '';
  home.closeAccessPrompt();
};

const closeIfWritable = () => {
  if (home.isGranted) close();
};

const selectDirectory = async () => {
  failureText.value = '';
  try {
    await home.select();
  } catch (e: unknown) {
    failureText.value = `フォルダを選べませんでした: ${toErrorMessage(e)}`;
  }
  closeIfWritable();
};

const allowAccess = async () => {
  failureText.value = '';
  const res = await home.requestPermission();
  if (!res.ok) failureText.value = res.message;
  closeIfWritable();
};

const onOpenChange = (isOpen: boolean) => {
  if (!isOpen) close();
};
</script>

<template>
  <v-dialog :model-value="home.isAccessPromptOpen" max-width="520" @update:model-value="onOpenChange">
    <v-card>
      <v-card-title>{{ PROMPT_TITLES[promptKind] }}</v-card-title>
      <v-card-text>
        <HomeDirSelect v-if="promptKind === 'unsupported'" />
        <template v-if="promptKind === 'unset'">
          <p>ver3以降は指定したフォルダにデータのダウンロードをします。</p>
          <p class="mt-2">エンジェリックリンク用の任意のフォルダを作成し、そのフォルダを選択してください。</p>
        </template>
        <template v-if="promptKind === 'ungranted'">
          <p>
            ホームディレクトリ「<strong>{{ home.dirName }}</strong
            >」への書き込みが、まだ許可されていません。
          </p>
          <p class="text-body-small text-medium-emphasis mt-2">ブラウザを開き直すと、許可が切れることがあります。</p>
        </template>
        <p v-if="failureText" class="text-error text-body-small text-pre-line mt-2">{{ failureText }}</p>
      </v-card-text>
      <v-card-actions>
        <v-btn variant="text" @click="close">{{ promptKind === 'unsupported' ? '閉じる' : 'キャンセル' }}</v-btn>
        <v-spacer />
        <v-btn v-if="promptKind === 'ungranted'" variant="text" @click="selectDirectory">別のフォルダを選ぶ</v-btn>
        <v-btn v-if="promptKind === 'ungranted'" color="primary" variant="flat" :prepend-icon="mdiFolderKey" @click="allowAccess">許可する</v-btn>
        <v-btn v-if="promptKind === 'unset'" color="primary" variant="flat" :prepend-icon="mdiFolderOpen" @click="selectDirectory">
          フォルダを選ぶ
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
