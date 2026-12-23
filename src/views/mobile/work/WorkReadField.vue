<script setup lang="ts">
import WorkDetailText from './WorkDetailText.vue';
import { maskText } from './model';

defineProps<{ label: string; value?: string; meta?: string; multiline?: boolean }>();
</script>

<template>
  <div class="read-field" :class="{ 'mw-field-row': !multiline }">
    <div class="caption">
      <span class="mw-key">{{ label }}</span>
      <span v-if="meta && value?.trim()" class="mw-meta-value">{{ maskText(meta) }}</span>
    </div>
    <WorkDetailText v-if="multiline && value?.trim()" :text="value" />
    <span v-else class="mw-value">{{ value?.trim() ? maskText(value) : '--' }}</span>
    <slot />
  </div>
</template>

<style scoped>
.read-field { min-width: 0; overflow-wrap: anywhere; }
.caption { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 2px var(--mw-kv-gap); }
.read-field.mw-field-row { align-items: baseline; }
</style>
