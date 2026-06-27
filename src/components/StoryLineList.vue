<script setup lang="ts">
import type { StoryLine } from '@/domain/listing/listRows';

defineProps<{ stories: ReadonlyArray<StoryLine> }>();
</script>

<template>
  <ul>
    <li v-for="story of stories" :key="story.stId" :class="{ 'text-decoration-line-through': !story.isEnabled }">
      {{ story.stId }} : {{ story.name }}
    </li>
  </ul>
</template>
