<script setup lang="ts">
import { ExportOutlined } from '@ant-design/icons-vue';
</script>
<template><button type="button" class="export-button"><ExportOutlined />导出</button></template>
<style scoped>
.export-button { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 10px; font: inherit; font-size: 12px; font-weight: 500; color: #475569; background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; cursor: pointer; white-space: nowrap; }
.export-button:hover:not(:disabled) { border-color: #1a6fff; color: #1a6fff; }
.export-button:disabled { opacity: .45; cursor: not-allowed; }
</style>
