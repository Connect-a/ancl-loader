<script setup lang="ts">
import { ref } from 'vue';
import { mdiDownload } from '@mdi/js';

defineOptions({ inheritAttrs: false });

defineProps<{
  label: string;
  isLoading: boolean;
  isDisabled?: boolean;
}>();
const emit = defineEmits<{ open: []; execute: [] }>();

const isOpen = ref(false);

const onButtonClick = () => {
  emit('open');
  isOpen.value = true;
};
const onExecute = () => {
  isOpen.value = false;
  emit('execute');
};
</script>

<template>
  <v-btn
    v-bind="$attrs"
    :prepend-icon="mdiDownload"
    variant="outlined"
    size="small"
    :loading="isLoading"
    :disabled="isDisabled"
    @click="onButtonClick"
  >
    {{ label }}
  </v-btn>
  <v-dialog v-model="isOpen" max-width="560">
    <v-card>
      <v-card-title>{{ label }}</v-card-title>
      <v-card-text>
        <v-alert type="info">
          <slot name="description" />
        </v-alert>
      </v-card-text>
      <v-card-actions>
        <slot name="options" />
        <v-spacer />
        <v-btn variant="text" @click="isOpen = false">キャンセル</v-btn>
        <v-btn color="primary" variant="flat" @click="onExecute">実行</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
