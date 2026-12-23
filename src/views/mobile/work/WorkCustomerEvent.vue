<script setup lang="ts">
import { computed } from 'vue';
import { CheckOutlined } from '@ant-design/icons-vue';
import type { SimpleRecord } from '@/views/tickets/types/operationTabs';
import { formatOpTime } from '@/views/tickets/utils/opTime';
import WorkAttachments from './WorkAttachments.vue';
import { maskText } from './model';
import WorkDetailText from './WorkDetailText.vue';

const props = defineProps<{
  kind: 'dunning' | 'supplement';
  record?: SimpleRecord;
  unread?: boolean;
  contacted?: boolean;
  canAcknowledge: boolean;
}>();
defineEmits<{ acknowledge: [] }>();

const type = computed(() => props.kind === 'dunning' ? '客户催办' : props.record?.supplementType || '客户补充');
const categories = computed(() => (props.record?.complaintCategories ?? [])
  .map(c => [c.cat1, c.cat2].filter(Boolean).join(' / ')).filter(Boolean));
const channels = computed(() => (props.record?.complaintChannels ?? [])
  .filter(c => c.platform || c.complaintNo || c.complaintContent));
const structured = computed(() => !!(categories.value.length || channels.value.length));
</script>

<template>
  <article class="customer-event" :class="{ read: unread === false }">
    <header>
      <span class="type" :class="{ urge: kind === 'dunning' }">{{ type }}</span>
      <strong v-if="record?.who" class="mw-value">{{ maskText(record.who) }}</strong>
      <button v-if="unread && canAcknowledge" type="button" class="acknowledge"
        :aria-label="'标记' + type + '为已知晓'" @click="$emit('acknowledge')">已知晓</button>
      <span v-else-if="unread" class="unread">未读</span>
    </header>
    <time v-if="record?.when" class="mw-meta-value">{{ formatOpTime(record.when) }}</time>
    <dl v-if="structured">
      <template v-if="categories.length">
        <dt class="mw-key">投诉分类</dt>
        <dd class="mw-value"><p v-for="(category, i) in categories" :key="i">{{ maskText(category) }}</p></dd>
      </template>
      <template v-if="channels.length">
        <dt class="mw-key">投诉渠道</dt>
        <dd class="mw-value">
          <div v-for="(channel, i) in channels" :key="i" class="channel">
            <p v-if="channel.platform || channel.complaintNo">{{ maskText([channel.platform, channel.complaintNo].filter(Boolean).join(' · ')) }}</p>
            <p v-if="channel.complaintContent" class="quote">{{ maskText(channel.complaintContent) }}</p>
          </div>
        </dd>
      </template>
      <template v-if="record?.content?.trim()">
        <dt class="mw-key">补充内容</dt>
        <dd><WorkDetailText :text="record.content" /></dd>
      </template>
    </dl>
    <WorkDetailText v-else-if="record?.content?.trim()" :text="record.content" />
    <p v-else-if="!record?.attachments?.length" class="empty">暂无{{ kind === 'dunning' ? '催办' : '补充' }}内容</p>
    <WorkAttachments v-if="record?.attachments?.length" :files="record.attachments" />
    <footer v-if="contacted || unread === false">
      <span :class="{ contacted }">{{ contacted ? '已联系' : '待联系' }}</span>
      <span v-if="unread === false" class="known"><CheckOutlined /> 已知晓</span>
      <time v-if="unread === false && record?.readAt" class="mw-meta-value">{{ formatOpTime(record.readAt) }}</time>
    </footer>
  </article>
</template>

<style scoped>
.customer-event {
  display: grid; grid-template-columns: minmax(0, 1fr); gap: 7px;
  padding: 12px; border: 1px solid var(--mw-line); border-radius: 12px;
  font-size: var(--mw-font-body); font-weight: 400; line-height: 22px; overflow-wrap: anywhere;
}
.customer-event + .customer-event { margin-top: 10px; }
.read { background: #f8fafd; }
header, footer { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; }
strong { flex: 1; min-width: 4em; font-weight: 400; }
.type, .contacted { color: #165fca; background: #eaf3ff; border-radius: 5px; padding: 0 6px; font-size: var(--mw-font-meta); }
.type.urge { color: #aa5108; background: #fff3e3; }
.acknowledge {
  position: relative; isolation: isolate; margin-left: auto; color: var(--mw-blue);
  min-width: 44px; min-height: 44px; padding-inline: 11px; font-size: var(--mw-font-compact); font-weight: 400;
}
.acknowledge::before { content: ''; position: absolute; z-index: -1; inset: 8px 0; border: 1px solid #bcd3fa; border-radius: 7px; background: white; }
.acknowledge:active::before { background: #eaf3ff; }
.unread { color: #cf263e; font-size: var(--mw-font-meta); }
footer, .empty { color: var(--mw-muted); font-size: var(--mw-font-meta); }
time { line-height: 18px; font-variant-numeric: tabular-nums; }
header + time { margin-top: -4px; }
dl { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: baseline; gap: 7px var(--mw-kv-gap); }
.channel + .channel { margin-top: 6px; }
.channel p, dd p { white-space: pre-wrap; }
.quote { font-size: var(--mw-font-body); color: #536580; }
footer { border-top: 1px solid var(--mw-line); padding-top: 8px; }
.known { color: #098457; }
.known .anticon { font-size: 12px; }
@media (max-width: 359px) {
  .customer-event { padding: 10px; }
  footer { gap: 4px; }
}
</style>
