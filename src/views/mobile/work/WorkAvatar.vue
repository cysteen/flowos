<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ name?: string }>();
const initial = computed(() => Array.from(props.name?.trim() || '我')[0]);
</script>

<template>
  <svg viewBox="0 0 36 36" aria-hidden="true" focusable="false">
    <circle cx="18" cy="18" r="18" fill="var(--mw-blue, #1a6fff)" />
    <text x="18" y="18" text-anchor="middle" dominant-baseline="central"
      fill="#fff" font-size="14" font-weight="600">{{ initial }}</text>
  </svg>
</template>

<style scoped>
svg { display: block; flex: none; border-radius: 50%; }
</style>
