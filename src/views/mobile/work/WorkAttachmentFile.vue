<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { DownloadOutlined, FileTextOutlined } from '@ant-design/icons-vue';
import { maskText } from './model';
import { downloadAttachment } from './mobileAttachmentHistory';
import WorkAttachments from './WorkAttachments.vue';
import WorkSheet from './WorkSheet.vue';

const props = defineProps<{ name: string; file?: File; revoked?: boolean }>();
const display = computed(() => maskText(props.name.replace(/[\u202a-\u202e\u2066-\u2069]/g, '')));
const names = computed(() => [props.name]);
const originals = computed(() => props.file && new Map([[props.name, props.file]]));
const plain = computed(() => /\.txt$/i.test(props.name));
const viewing = ref(false);
const content = ref('');
watch(() => [props.file, props.revoked], () => { viewing.value = false; });
watch(viewing, async (open, _, onCleanup) => {
  const file = props.file;
  if (!open || !file || props.revoked) return;
  let active = true;
  onCleanup(() => { active = false; });
  content.value = '正在读取文件…';
  try {
    const limit = 128 * 1024;
    const value = await file.slice(0, limit).text();
    if (active) content.value = (maskText(value) || '文件内容为空') + (file.size > limit ? '\n仅展示前 128 KB，下载后可查看全文。' : '');
  } catch {
    if (active) content.value = '无法读取文件';
  }
});
</script>

<template>
  <div class="file-row">
    <button
      v-if="revoked || !file || plain" type="button" class="view" :disabled="revoked || !file"
      aria-haspopup="dialog" @click="viewing = true"
    >
      <FileTextOutlined aria-hidden="true" /><bdi>{{ display }}</bdi>
      <span>{{ revoked ? '已撤回' : file ? '查看' : '原件不可用' }}</span>
    </button>
    <WorkAttachments v-else :files="names" :local-files="originals" historical />
    <button
      type="button" class="download" :disabled="revoked || !file" :aria-label="'下载 ' + display"
      @click="file && !revoked && downloadAttachment(file, name)"
    >
      <DownloadOutlined aria-hidden="true" />下载
    </button>
    <WorkSheet v-if="viewing && file && !revoked" title="附件预览" @close="viewing = false">
      <strong>{{ display }}</strong>
      <p class="text">{{ content }}</p>
    </WorkSheet>
  </div>
</template>

<style scoped>
.file-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px; align-items: center; min-width: 0; }
button { display: flex; align-items: center; gap: 5px; min-width: 44px; min-height: 44px; color: var(--mw-blue); }
.view { min-width: 0; text-align: left; }
.view bdi { font-size: var(--mw-font-body); flex: 1; min-width: 0; color: var(--mw-text); overflow-wrap: anywhere; }
.view span, .download { flex: none; font-size: var(--mw-font-compact); }
.view:disabled { color: var(--mw-muted); opacity: 1; }
strong { font-size: var(--mw-font-title); }
.text { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.7; margin-top: 12px; }
</style>
