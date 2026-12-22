<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { DownOutlined, TeamOutlined, UserOutlined } from '@ant-design/icons-vue';
import { formatCurrentHandlerGroup } from '@/views/tickets/utils/ticketListCells';
import { resolveCurrentFlowNode } from '@/views/tickets/utils/ticketFlowNodes';
import { latestResultsFromTimeline } from '@/views/tickets/utils/ticketOverview';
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
// 与详情共用处理结果口径，排除调剂、外呼和仅修改其他字段的记录。
const latest = computed(() => {
  const t = props.ticket;
  const saved = work.logs(t.no).find(item => item.kind === '处理' && item.resultChanged !== false);
  if (!saved && t.eventTimeline?.length) {
    const original = latestResultsFromTimeline(t.eventTimeline).process;
    if (original) return original;
  }
  return { text: t.latestHandling?.trim(), who: saved?.by, when: saved?.time };
});
const result = computed(() => maskText(latest.value.text || '暂无处理记录'));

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
      <template v-if="work.drafts[ticket.no]" #meta>
        <span class="draft">待续写</span>
      </template>
    </TicketMarks>
    <TicketOrigin :ticket="ticket" />
    <div class="context">
      <span class="identity">
        <span>{{ maskText(ticket.customer) || '客户未填写' }}</span>
        <span v-if="ticket.product" class="product">{{ maskText(ticket.product) }}</span>
      </span>
      <span v-if="owner" class="owner">
        <UserOutlined v-if="ticket.assignee" aria-label="处理人" />
        <TeamOutlined v-else aria-label="组池" />
        {{ maskText(owner) }}
      </span>
    </div>
    <div v-if="queryMode" class="assignment">
      <span><span class="label">处理组</span>{{ maskText(handler.group) }}</span>
      <span><span class="label">处理人</span>{{ maskText(handler.person) }}</span>
      <span><span class="label">节点</span>{{ resolveCurrentFlowNode(ticket) }}</span>
    </div>
    <button type="button" class="summary" :aria-expanded="expanded" :aria-controls="summaryId" @click.stop="expanded = !expanded">
      <span class="label">工单摘要</span>
      <span class="progress">{{ expanded ? '收起' : result }}</span>
      <DownOutlined aria-hidden="true" />
    </button>
    <div v-show="expanded" :id="summaryId" class="summary-body">
      <template v-if="showProblem">
        <strong>问题描述</strong>
        <p>{{ maskText(ticket.problemDesc?.trim() || '—') }}</p>
      </template>
      <strong>最新处理</strong>
      <p>{{ result }}</p>
      <small v-if="latest.text && (latest.who || latest.when)">{{ maskText([latest.who, latest.when].filter(Boolean).join(' · ')) }}</small>
    </div>
    <div class="timing">
      <span v-for="item in deadlines" :key="item.label" class="deadline">
        <span class="label">{{ item.label }}</span>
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

.context, .identity, .summary, .timing {
  display: flex;
  align-items: center;
  gap: 4px 8px;
  min-width: 0;
}
.context, .timing { flex-wrap: wrap; }
.assignment, .owner, .draft {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--mw-muted);
  font-size: var(--mw-font-body);
}
.owner { margin-left: auto; }
.assignment { display: flex; flex-wrap: wrap; gap: 0 12px; margin-top: 2px; color: #354761; }
.assignment > span { min-width: 0; }
.assignment .label { margin-right: 4px; }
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
.draft { flex: none; color: var(--mw-blue); font-size: var(--mw-font-meta); font-weight: 500; }
.context { margin-top: 2px; color: #354761; }
.identity { gap: 6px; }
.product { display: inline-flex; align-items: center; gap: 6px; }
.product::before {
  content: '';
  flex: none;
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: #a4b1c4;
}
.summary, .summary-body { position: relative; z-index: 2; }
.summary { width: 100%; min-height: 44px; text-align: left; color: #485972; font-size: var(--mw-font-body); }
.workbench .summary { margin-block: -6px; }
.workbench .summary[aria-expanded="true"], .workbench.has-action .summary { margin-bottom: 0; }
.summary .anticon { flex: none; color: var(--mw-muted); font-size: 12px; }
.summary[aria-expanded="true"] .anticon { transform: rotate(180deg); }
.summary[aria-expanded="true"] .progress { text-align: right; color: var(--mw-blue); font-size: var(--mw-font-compact); }
.summary-body { padding: 10px 12px; margin-bottom: 8px; border-radius: 10px; background: var(--mw-bg); user-select: text; }
.summary-body strong { display: block; font-size: var(--mw-font-title); font-weight: 600; line-height: 22px; }
.summary-body p { margin-top: 3px; color: #354761; line-height: 1.55; white-space: pre-wrap; }
.summary-body p + strong { margin-top: 10px; }
.summary-body small { color: var(--mw-muted); font-size: var(--mw-font-meta); }
.label { flex: none; color: var(--mw-muted); font-size: var(--mw-font-meta); }
.progress {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.timing { column-gap: 12px; }
.deadline {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  min-width: calc(50% - 6px);
  max-width: 100%;
}
.value { font-size: var(--mw-font-body); font-weight: 600; word-break: keep-all; overflow-wrap: normal; }
.has-action .timing { flex-wrap: nowrap; column-gap: 8px; min-height: 44px; margin-bottom: -8px; }
.has-action .deadline { flex: 1 1 auto; min-width: min-content; gap: 4px; }
@container (max-width: 315px) {
  .has-action .timing { column-gap: 6px; }
  .has-action .deadline { gap: 3px; }
}
</style>
