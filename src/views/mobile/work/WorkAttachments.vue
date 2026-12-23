<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  CloseOutlined, FileImageOutlined, FilePdfOutlined, PaperClipOutlined, ZoomInOutlined, ZoomOutOutlined,
} from '@ant-design/icons-vue';
import { maskText } from './model';
import { attachmentSamples, attachmentType, localPreviewBlob } from './mobileAttachment';
import WorkAttachmentSample from './WorkAttachmentSample.vue';
import WorkSheet from './WorkSheet.vue';

const props = defineProps<{
  files: readonly string[];
  editable?: boolean;
  historical?: boolean;
  recordId?: string;
  localFiles?: ReadonlyMap<string, File>;
}>();
const emit = defineEmits<{ remove: [index: number] }>();
const selected = ref<string>();
const url = ref('');
const error = ref('');
const zoomed = ref(false);
function sampleFor(name: string) {
  if (props.editable || props.localFiles) return;
  const demo = attachmentSamples.get(name);
  if (props.historical && demo?.id !== props.recordId) return;
  return demo?.kind;
}
const sample = computed(() => sampleFor(selected.value ?? ''));
const pdf = computed(() => attachmentType(selected.value ?? '') === 'application/pdf');

function fileIcon(name: string) {
  const type = attachmentType(name);
  if (type === 'application/pdf') return FilePdfOutlined;
  return type ? FileImageOutlined : PaperClipOutlined;
}

function displayName(name: string) {
  return maskText(name.replace(/[\u202a-\u202e\u2066-\u2069]/g, '')) || '未命名附件';
}

watch([() => props.files, () => props.localFiles, () => props.recordId], () => { selected.value = undefined; });
watch(selected, async (name, _, onCleanup) => {
  zoomed.value = false;
  error.value = url.value = '';
  if (name === undefined || sample.value) return;
  const file = props.localFiles?.get(name);
  if (props.historical && !file) {
    error.value = '此版本仅保留了文件名，原文件已不可用。';
    return;
  }
  if (!attachmentType(name)) {
    error.value = '暂不支持此格式，请选择常用图片或 PDF 文件。';
    return;
  }
  if (!file) {
    error.value = props.editable ? '仅保留了文件名，请移除后重新选择本地文件。' : '未提供该附件的演示内容。';
    return;
  }
  // 关闭、切换或卸载时释放临时地址。读取中途返回也不能再创建地址。
  let closed = false;
  onCleanup(() => {
    closed = true;
    if (url.value) URL.revokeObjectURL(url.value);
  });
  try {
    const blob = await localPreviewBlob(file);
    if (closed) return;
    if (blob) url.value = URL.createObjectURL(blob);
    else error.value = '文件为空、已损坏或与扩展名不符。';
  } catch {
    if (!closed) error.value = '无法读取本地文件，请重新选择。';
  }
});
</script>

<template>
  <div v-if="files.length" class="attachments">
    <div v-for="(name, i) in files" :key="i" class="file">
      <button type="button" class="open" aria-haspopup="dialog" @click="selected = name">
        <component :is="fileIcon(name)" aria-hidden="true" />
        <bdi>{{ displayName(name) }}</bdi>
        <span v-if="historical && !localFiles?.has(name) && !sampleFor(name)" class="unavailable">原件不可用</span>
        <span v-else class="action-label">预览</span>
      </button>
      <button v-if="editable" type="button" class="remove" :aria-label="'移除附件 ' + displayName(name)" @click="emit('remove', i)">
        <CloseOutlined />
      </button>
    </div>
    <WorkSheet v-if="selected !== undefined" title="附件预览" @close="selected = undefined">
      <div class="caption">
        <div>
          <bdi>{{ displayName(selected) }}</bdi>
          <small v-if="sample">模拟件 · 仅供演示</small>
          <small v-else-if="url">本地文件 · 未上传</small>
        </div>
        <button v-if="!error && (sample || (url && !pdf))" type="button" class="zoom" @click="zoomed = !zoomed">
          <ZoomOutOutlined v-if="zoomed" aria-hidden="true" /><ZoomInOutlined v-else aria-hidden="true" />
          <span class="action-label">{{ zoomed ? '还原' : '放大' }}</span>
        </button>
      </div>
      <p v-if="error" role="status" class="hint">{{ error }}</p>
      <object v-else-if="url && pdf" :data="url" type="application/pdf" aria-label="本地 PDF 预览">
        <p class="hint">当前设备无法内嵌预览此 PDF，请在本机阅读器中查看。</p>
      </object>
      <div v-else-if="sample || url" class="viewer" :class="{ zoomed }">
        <WorkAttachmentSample v-if="sample" :kind="sample" />
        <img v-else :src="url" :alt="displayName(selected)" @error="error = '图片损坏或当前设备不支持此格式。'" />
      </div>
      <p v-else class="hint" role="status">正在读取本地文件…</p>
    </WorkSheet>
  </div>
</template>

<style scoped>
.attachments { min-width: 0; width: 100%; }
.file, .open { display: flex; align-items: center; }
.file { min-width: 0; }
.file + .file { border-top: 1px solid var(--mw-line); }
button { min-width: 44px; min-height: 44px; }
.open { flex: 1; gap: 8px; padding: 6px 0; color: var(--mw-blue); text-align: left; line-height: 20px; }
.open .anticon { flex: none; font-size: 17px; }
.open bdi { flex: 1; min-width: 0; overflow-wrap: anywhere; color: var(--mw-text); font-size: var(--mw-font-body); font-weight: 400; }
.action-label { flex: none; font-size: var(--mw-font-compact); font-weight: 400; }
.unavailable, .caption small, .hint { color: var(--mw-muted); font-size: var(--mw-font-meta); font-weight: 400; }
.unavailable { flex: none; }
.remove { flex: none; width: 44px; color: var(--mw-muted); }
.remove .anticon, .zoom .anticon { font-size: 16px; }
button:active { opacity: .65; }
.caption { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.caption > div { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.caption bdi { font-size: var(--mw-font-title); font-weight: 600; }
.caption small { display: block; }
.zoom { display: flex; align-items: center; justify-content: center; gap: 5px; flex: none; min-width: 56px; color: var(--mw-blue); }
.hint { padding: 24px 12px; text-align: center; background: var(--mw-bg); border-radius: 10px; }
.viewer { max-height: 64dvh; overflow: auto; border-radius: 10px; background: var(--mw-bg); }
.viewer > * { display: block; width: 100%; height: auto; }
.zoomed > * { width: 200%; max-width: none; }
object { display: block; width: 100%; height: 64dvh; border: none; }
</style>
