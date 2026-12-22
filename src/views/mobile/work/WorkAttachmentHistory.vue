<script setup lang="ts">
import { computed, ref } from 'vue';
import { PaperClipOutlined, RightOutlined, UploadOutlined } from '@ant-design/icons-vue';
import { formatOpTime } from '@/views/tickets/utils/opTime';
import { maskPhone, maskText, useMobileWork, type MobileTicket } from './model';
import { attachmentHistory, fileSize, uploadAttachments } from './mobileAttachmentHistory';
import WorkAttachmentFile from './WorkAttachmentFile.vue';
import WorkAttachmentView from './WorkAttachmentView.vue';

const props = defineProps<{ ticket: MobileTicket }>();
const work = useMobileWork();
const customer = ref(false);
const input = ref<HTMLInputElement>();
const feedback = ref('');
const writable = computed(() => work.canEdit(props.ticket));
const history = computed(() => attachmentHistory(work, props.ticket));
const selectedLink = ref('');
const active = computed(() => history.value.groups.find(g => g.link.id === selectedLink.value && g.link.uploaded));

function upload(event: Event) {
  const picker = event.target as HTMLInputElement;
  const files = Array.from(picker.files ?? []);
  picker.value = '';
  if (customer.value || !files.length) return;
  feedback.value = uploadAttachments(work, props.ticket, files);
}

</script>

<template>
  <section class="history" aria-label="附件历史">
    <div class="tabs" role="group" aria-label="上传来源">
      <button type="button" :aria-pressed="!customer" @click="customer = false">坐席上传 <span>{{ history.agent.length }}</span></button>
      <button type="button" :aria-pressed="customer" @click="customer = true">客户上传 <span>{{ history.count }}</span></button>
    </div>
    <template v-if="!customer && writable">
      <div class="upload">
        <small>单个文件不超过 200 MB<br />仅保留在本单当前会话</small>
        <input ref="input" hidden type="file" multiple @change="upload" />
        <button type="button" class="mw-secondary" @click="input?.click()"><UploadOutlined />上传附件</button>
      </div>
      <p v-if="feedback" class="feedback" role="status">{{ feedback }}</p>
    </template>

    <p v-if="customer ? !history.groups.length : !history.agent.length" class="empty" role="status">
      <PaperClipOutlined aria-hidden="true" />{{ customer ? '暂无客户上传链接' : '暂无坐席上传的附件' }}
    </p>
    <template v-else-if="!customer">
      <article v-for="(item, i) in history.agent" :key="i" class="entry">
        <WorkAttachmentFile :name="item.name" :file="item.file" />
        <div class="meta">
          <p>上传人 {{ maskText(item.who || '—') }} · {{ item.size || fileSize(item.file?.size) }} · {{ maskText(item.source) }}</p>
          <p>上传时间 <time>{{ formatOpTime(item.when) }}</time></p>
        </div>
      </article>
    </template>
    <template v-else>
      <button
        v-for="{ link, files } in history.groups" :key="link.id" type="button" class="entry link"
        :disabled="!link.uploaded" :aria-haspopup="link.uploaded ? 'dialog' : undefined"
        @click="selectedLink = link.id"
      >
        <span class="line">
          <strong>{{ link.source }}</strong>
          <span class="meta">{{ link.expired ? '已失效' : '生效中' }}</span>
          <span class="state">{{ link.uploaded ? '已上传（' + files.filter(f => !f.revoked).length + '）' : '未上传' }}</span>
          <RightOutlined v-if="link.uploaded" aria-hidden="true" />
        </span>
        <bdi class="url">{{ maskText(link.url) }}</bdi>
        <span class="line meta">
          <span>接收号码 {{ maskPhone(link.phone) }}</span><span>发送人 {{ maskText(link.senderName) }}</span>
        </span>
        <span class="meta">发送时间 {{ formatOpTime(link.sentAt) }}</span>
        <span class="meta">更新时间 {{ link.updatedAt ? formatOpTime(link.updatedAt) : '—' }}</span>
      </button>
      <WorkAttachmentView v-if="active" :key="ticket.no + active.link.id" :group="active" @close="selectedLink = ''" />
    </template>
  </section>
</template>

<style scoped>
.history { min-width: 0; overflow-wrap: anywhere; font-size: var(--mw-font-body); font-variant-numeric: tabular-nums; }
.tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  padding: 3px;
  border-radius: 13px;
  background: var(--mw-bg);
}
.tabs button { font-size: var(--mw-font-body); min-height: 44px; border-radius: 10px; color: var(--mw-muted); font-weight: 500; }
.tabs span { margin-left: 3px; font-size: var(--mw-font-meta); }
.tabs [aria-pressed="true"] { background: white; color: var(--mw-blue); font-weight: 600; box-shadow: 0 1px 4px #203e6617; }
.upload { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.upload { margin: 14px 0 8px; }
.upload button { font-size: var(--mw-font-compact); flex: none; }
small, .meta { color: var(--mw-muted); font-size: var(--mw-font-meta); line-height: 19px; }
.feedback { color: #465771; font-size: var(--mw-font-body); }
.entry { min-width: 0; padding: 6px 0 12px; }
.entry + .entry { border-top: 1px solid var(--mw-line); }
.meta { min-width: 0; }
.link { font-size: var(--mw-font-body); display: grid; grid-template-columns: minmax(0, 1fr); width: 100%; text-align: left; padding: 14px 0; gap: 2px; }
.line { display: flex; align-items: center; gap: 4px 10px; flex-wrap: wrap; }
.line strong { font-size: var(--mw-font-title); }
.state { margin-left: auto; font-weight: 500; }
.url { margin: 2px 0 5px; font-size: var(--mw-font-compact); overflow-wrap: anywhere; }
.link:enabled .url, .link:enabled .state { color: var(--mw-blue); }
.link .anticon { font-size: 12px; color: var(--mw-muted); }
.history .link:disabled { opacity: 1; color: var(--mw-muted); }
.empty { display: grid; justify-items: center; gap: 8px; padding: 32px 0; color: var(--mw-muted); }
.empty .anticon { font-size: 24px; }
@media (max-width: 359px) {
  .upload button { padding-inline: 9px; }
}
</style>
