<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { DownloadOutlined } from '@ant-design/icons-vue';
import { formatOpTime } from '@/views/tickets/utils/opTime';
import { maskText } from './model';
import { attachmentArchive, downloadAttachment, type UploadGroup } from './mobileAttachmentHistory';
import WorkAttachmentFile from './WorkAttachmentFile.vue';
import WorkSheet from './WorkSheet.vue';

const props = defineProps<{ group: UploadGroup }>();
const emit = defineEmits<{ close: [] }>();
const selected = ref<string[]>([]);
const available = computed(() => props.group.files.filter(item => !item.revoked && item.file));
const picked = computed(() => available.value.filter(item => selected.value.includes(item.id)));
const all = computed(() => available.value.length > 0 && picked.value.length === available.value.length);
const busy = ref(false);
const error = ref('');
let closed = false;
onBeforeUnmount(() => { closed = true; });

async function download() {
  if (busy.value || !picked.value.length) return;
  error.value = '';
  busy.value = true;
  const files = picked.value;
  try {
    const archive = await attachmentArchive(files);
    if (closed) return;
    if (picked.value !== files) {
      error.value = '附件已变化，请重新选择';
      return;
    }
    downloadAttachment(archive, '客户上传-' + props.group.link.id + '.zip');
  } catch {
    error.value = '打包失败，请尝试单个下载';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <WorkSheet title="附件查看" @close="emit('close')">
    <p class="meta">{{ group.link.source }} · <time class="mw-meta-value">{{ formatOpTime(group.link.sentAt) }}</time> 发送</p>
    <p v-if="!group.files.length" class="empty">暂无附件明细</p>
    <article v-for="item in group.files" :key="item.id" class="record">
      <label class="check">
        <input v-model="selected" type="checkbox" :value="item.id" :aria-label="'选择 ' + maskText(item.name)"
          :disabled="busy || item.revoked || !item.file" />
      </label>
      <div class="info">
        <WorkAttachmentFile :name="item.name" :file="item.file" :revoked="item.revoked" />
        <p class="mw-pair"><span class="mw-key">文件备注</span><span class="mw-value">{{ maskText(item.note || '—') }}</span></p>
        <p class="mw-pair"><span class="mw-key">上传时间</span><time class="mw-meta-value">{{ formatOpTime(item.uploadedAt) }}</time></p>
        <p class="mw-pair"><span class="mw-key">是否删除</span><span class="mw-value">{{ item.revoked ? '是，客户已撤回' : '否' }}</span></p>
      </div>
    </article>
    <template #footer>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <div class="actions">
        <label class="check">
          <input type="checkbox" :checked="all" :indeterminate="!all && picked.length > 0" :disabled="busy || !available.length"
            @change="selected = all ? [] : available.map(item => item.id)" />
          全选
        </label>
        <button type="button" class="mw-primary" :disabled="busy || !picked.length" @click="download">
          <DownloadOutlined aria-hidden="true" /><span>{{ busy ? '正在打包…' : '批量下载（' + picked.length + '）' }}</span>
        </button>
      </div>
    </template>
  </WorkSheet>
</template>

<style scoped>
.record { display: grid; grid-template-columns: 44px minmax(0, 1fr); align-items: start; margin-left: -10px; padding: 6px 0 12px; }
.record + .record, .actions { border-top: 1px solid var(--mw-line); }
.info, .check { font-size: var(--mw-font-body); font-weight: 400; }
.info { min-width: 0; overflow-wrap: anywhere; line-height: 1.6; }
.meta, .error, .empty { color: var(--mw-muted); font-size: var(--mw-font-meta); font-weight: 400; }
.check, .actions { display: flex; align-items: center; gap: 8px; }
.check { justify-content: center; min-width: 44px; min-height: 44px; }
input { width: 18px; height: 18px; accent-color: var(--mw-blue); }
.actions { flex: none; padding: 8px 16px; justify-content: space-between; }
.actions .anticon { font-size: 16px; }
.error { color: #c5303f; padding: 4px 16px; }
.empty { text-align: center; padding: 32px 0; }
</style>
