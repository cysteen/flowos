<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { DownOutlined, TeamOutlined, UserOutlined } from '@ant-design/icons-vue';
import { formatCurrentHandlerGroup } from '@/views/tickets/utils/ticketListCells';
import { resolveCurrentFlowNode } from '@/views/tickets/utils/ticketFlowNodes';
import { mobileSla } from './mobileSla';
import { maskText, useMobileWork, type MobileTicket } from './model';
import TicketMarks from './TicketMarks.vue';
import TicketOrigin from './TicketOrigin.vue';
import WorkClaim from './WorkClaim.vue';

const props = defineProps<{
  ticket: MobileTicket;
  queryMode: boolean;
  owner?: string;
  selecting: boolean;
  selected: boolean;
  disabledReason?: string;
  pool?: boolean;
  canAdjust?: boolean;
}>();
const emit = defineEmits<{ activate: []; adjust: [] }>();
const work = useMobileWork();
const showAdjust = computed(() => props.canAdjust && !props.selecting);
const expanded = ref(false);
const summaryId = useId();
const handler = computed(() => formatCurrentHandlerGroup(props.ticket));
const title = computed(() => maskText(props.ticket.title));
const showProblem = computed(() => props.ticket.type !== '建议' && props.ticket.type !== '商机');
// 读取和详情相同的已保存正文。折叠时预览末行，展开后保留原始时间顺序和换行。
const result = computed(() => maskText(work.processForm(props.ticket).processResult.trim() || '暂无处理记录'));
const preview = computed(() => result.value.slice(result.value.lastIndexOf('\n') + 1));

const deadlines = computed(() => [
  { label: '解决', ...mobileSla(props.ticket, 'resolve') },
  { label: '首响', ...mobileSla(props.ticket, 'first') },
]);
</script>

<template>
  <article class="ticket-card" :class="{ selecting, selected, workbench: !queryMode, 'has-action': pool || showAdjust }">
    <label v-if="selecting" class="open-ticket">
      <input
        class="mw-checkbox" type="checkbox" :checked="selected" :disabled="!!disabledReason"
        :aria-label="'选择工单，' + title + (disabledReason ? '，' + disabledReason : '')"
        @change="emit('activate')"
      />
    </label>
    <button
      v-else class="open-ticket" type="button" :aria-label="'打开工单详情，' + title"
      @click="emit('activate')"
    ></button>
    <TicketMarks :ticket="ticket">
      <template #title>
        <h2 class="subject">{{ title }}</h2>
      </template>
    </TicketMarks>
    <TicketOrigin :ticket="ticket" />
    <div class="context">
      <span class="identity mw-pair">
        <span class="mw-key">客户</span>
        <span class="info">
          <span class="customer-name mw-customer">{{ maskText(ticket.customer) || '未填写' }}</span>
          <span v-if="ticket.product" class="product mw-value">{{ maskText(ticket.product) }}</span>
        </span>
      </span>
      <span v-if="owner" class="owner">
        <UserOutlined v-if="ticket.assignee" aria-label="处理人" />
        <TeamOutlined v-else aria-label="组池" />
        <span class="owner-name mw-value">{{ maskText(owner) }}</span>
      </span>
    </div>
    <div v-if="queryMode" class="assignment">
      <span class="mw-pair"><span class="mw-key">处理组</span><span class="mw-value">{{ maskText(handler.group) }}</span></span>
      <span class="mw-pair"><span class="mw-key">处理人</span><span class="mw-value">{{ maskText(handler.person) }}</span></span>
      <span class="mw-pair"><span class="mw-key">节点</span><span class="mw-value">{{ resolveCurrentFlowNode(ticket) }}</span></span>
    </div>
    <button type="button" class="summary" :aria-expanded="expanded" :aria-controls="summaryId" @click.stop="expanded = !expanded">
      <span class="mw-key">工单摘要</span>
      <span class="progress" :class="{ 'mw-value': !expanded }">{{ expanded ? '收起' : preview }}</span>
      <DownOutlined aria-hidden="true" />
    </button>
    <div v-if="expanded" :id="summaryId" class="summary-body" role="region" aria-label="工单摘要" tabindex="0" @click.stop>
      <template v-if="showProblem">
        <strong>问题描述</strong>
        <p>{{ maskText(ticket.problemDesc?.trim() || '—') }}</p>
      </template>
      <strong>处理结果</strong>
      <p>{{ result }}</p>
    </div>
    <div class="timing">
      <span v-for="item in deadlines" :key="item.label" class="deadline">
        <span class="mw-key">{{ item.label }}</span>
        <span class="value" :style="{ color: item.color }">{{ item.text }}</span>
      </span>
      <WorkClaim v-if="pool" :ticket="ticket" compact />
      <button v-else-if="showAdjust" type="button" class="mw-row-action" @click.stop="emit('adjust')">调剂</button>
    </div>
    <p v-if="disabledReason" class="disabled-reason">{{ disabledReason }}</p>
  </article>
</template>

<style scoped>
.ticket-card {
  container-type: inline-size;
  position: relative;
  isolation: isolate;
  min-width: 0;
  padding: 12px 16px;
  background: #fff;
  color: var(--mw-text);
  font-size: var(--mw-font-body);
  font-weight: 400;
  line-height: 20px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.open-ticket {
  position: absolute;
  z-index: 1;
  inset: 0;
  width: 100%;
  height: 100%;
  border-radius: inherit;
}
/* 允许复制被拒时长按选取完整单号。 */
.ticket-card :deep(.serial .info) { position: relative; z-index: 2; }
.open-ticket:active { background: rgb(26 111 255 / 4%); }
.selecting { padding-inline: 40px 12px; }
.open-ticket .mw-checkbox {
  position: absolute;
  top: 14px;
  left: 12px;
}
.selected { background: #f4f8ff; box-shadow: inset 3px 0 var(--mw-blue); }
.disabled-reason { margin-top: 6px; color: #96520e; font-size: var(--mw-font-meta); }

.context, .summary, .timing {
  display: flex;
  align-items: center;
  gap: 4px var(--mw-pair-gap);
  min-width: 0;
}
.owner {
  display: inline-flex;
  align-items: center;
  gap: var(--mw-kv-gap);
  flex: none;
  max-width: 42%;
  margin-left: auto;
}
.owner .anticon { flex: none; color: var(--mw-muted); font-size: 14px; }
.assignment { display: flex; flex-wrap: wrap; gap: 0 var(--mw-pair-gap); margin-top: 2px; }
.subject {
  flex: 1 1 5em;
  min-width: 0;
  margin: 0 2px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--mw-text);
  font-size: var(--mw-font-title);
  font-weight: 600;
  line-height: 22px;
}
.context { margin-top: 2px; white-space: nowrap; }
.identity .info { display: flex; }
.customer-name { flex: none; max-width: 100%; }
.customer-name, .product, .owner-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.product::before {
  content: '';
  display: inline-block;
  vertical-align: middle;
  margin-inline: var(--mw-kv-gap);
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: #a4b1c4;
}
.summary, .summary-body { position: relative; z-index: 2; }
.summary { width: 100%; min-height: 44px; gap: var(--mw-kv-gap); text-align: left; }
.workbench .summary { margin-block: -6px; }
.workbench .summary[aria-expanded="true"], .workbench.has-action .summary { margin-bottom: 0; }
.summary .anticon { flex: none; color: var(--mw-muted); font-size: 12px; }
.summary[aria-expanded="true"] .anticon { transform: rotate(180deg); }
.summary[aria-expanded="true"] .progress { text-align: right; color: var(--mw-blue); font-size: var(--mw-font-compact); }
.summary-body { padding: 10px 12px; margin-bottom: 8px; border-radius: 10px; background: var(--mw-bg); user-select: text; max-height: min(42dvh, 320px); overflow-y: auto; scrollbar-width: thin; }
.summary-body strong { display: block; font-size: var(--mw-font-body); font-weight: 400; line-height: 22px; }
.summary-body p { margin-top: 3px; color: #354761; line-height: 1.55; white-space: pre-wrap; }
.summary-body p + strong { margin-top: 10px; }
.summary .mw-key, .deadline .mw-key { flex: none; }
.progress {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.deadline {
  display: inline-flex;
  align-items: baseline;
  gap: var(--mw-kv-gap);
  font-size: var(--mw-font-meta);
  flex: 1 1 0;
  min-width: 0;
}
.value { word-break: keep-all; overflow-wrap: normal; }
.has-action .timing { min-height: 44px; margin-bottom: -8px; }
.has-action .deadline { flex: 1 1 auto; min-width: min-content; }
</style>
