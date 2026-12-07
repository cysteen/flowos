<script setup lang="ts">
import { UpOutlined, DownOutlined } from '@ant-design/icons-vue';
defineProps<{ expanded: boolean; compact?: boolean }>();
defineEmits<{ toggle: [] }>();
</script>
<template>
  <button type="button" class="filter-toggle-button" :class="{ active: expanded, compact }" :aria-expanded="expanded" @click="$emit('toggle')">
    <span>{{ expanded ? '收起' : '筛选' }}</span>
    <UpOutlined v-if="expanded" class="arrow" /><DownOutlined v-else class="arrow" />
  </button>
</template>
<style scoped>
.filter-toggle-button { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 36px; padding: 0 12px; background: #fff; border: 1px solid #d1d5db; border-radius: 6px; font-family: inherit; font-size: 13px; line-height: 1; color: #374151; cursor: pointer; user-select: none; white-space: nowrap; flex: none; }
.filter-toggle-button:hover { border-color: #1a6fff; }
.filter-toggle-button.active { color: #1a6fff; border-color: #bfdbfe; background: #f8fbff; }
.filter-toggle-button.compact { height: 28px; padding: 0 10px; font-size: 12px; }
.arrow { font-size: 11px; color: #9ca3af; }
</style>
