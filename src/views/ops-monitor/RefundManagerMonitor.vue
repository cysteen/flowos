<script setup lang="ts">
import { useMonitorExport } from '@/views/ops-monitor/useMonitorExport';
import { message } from 'ant-design-vue';
import { computed, ref, watch } from 'vue';
import { refundMonitorExamples } from '@/mock/refund/seedTickets';
import { SearchOutlined, RightOutlined } from '@ant-design/icons-vue';
import { TICKETS } from '@/mock/tickets';
import { useRefundStore } from '@/stores/refund';
import { formatRefundAmount, refundReasonLabel, isRefundTicket, REFUND_STATUS_SYSTEM, REFUND_SYSTEM_HANDLER } from '@/views/tickets/types/refund';

import { useUserStore } from '@/stores/user';
import { canViewTicketDetail } from '@/views/tickets/types/ticketAccess';

const user = useUserStore();
const emit = defineEmits<{ open: [no: string] }>();
const props = defineProps<{ refreshKey: number }>();
const refunds = useRefundStore();
type Row = {
  no: string; school: string; phone?: string; student: string; code: string; order: string; amount?: number; reason: string; canView: boolean; handler: string; status: string;
  created: string;
};

function openDetail(row: Row) {
  if (!row.canView) {
    message.info('暂无该工单的详情查看权限');
    return;
  }
  emit('open', row.no);
}

const rows = computed(() => {
  void props.refreshKey;
  void refunds.revisions;
  const list: Row[] = [];
  for (const t of [...TICKETS, ...refundMonitorExamples]) {
    if (!isRefundTicket(t) || !t.refund || t.archived) continue;
    // 以当前工单状态为准，转入教育支持组后即使还保留退费任务也不重复展示。
    const system = t.nodeStatus === REFUND_STATUS_SYSTEM;
    const manager = system ? t.refund.state.lastSubmitter : t.refund.state.manager;
    if (!system && (!manager || t.assignee !== manager.name
      || (t.nodeStatus !== '待响应' && t.nodeStatus !== '处理中'))) continue;
    const { info, handle } = t.refund;
    const canView = canViewTicketDetail(t, {
      roleKey: user.roleKey, userName: user.name, groups: user.groups,
      canUseTickets: user.canAccess('tickets'), canUseQueryCenter: user.canAccess('query-center'),
      readonlyTickets: user.role.readonlyTickets,
    });
    list.push({ canView, no: t.no, phone: t.customerPhone ?? undefined,
      school: info.schoolName, student: info.studentName, code: handle.studentCode || info.studentCode,
      order: handle.orderNo || info.orderNo, amount: info.refundableAmount,
      reason: refundReasonLabel(handle.reason ?? info.reason),
      handler: system ? REFUND_SYSTEM_HANDLER : manager!.name,
      status: t.nodeStatus, created: t.createdAt ?? '—' });
  }
  return list.sort((a,b) => a.created.localeCompare(b.created) || a.no.localeCompare(b.no));
});
const stages = ['全部在办', '待响应', '处理中', REFUND_STATUS_SYSTEM] as const;
const stage = ref<typeof stages[number]>('全部在办');

const keyword = ref('');
const page = ref(1);
const size = 6;
const colors: Record<string,string> = { '待响应':'#f7a829', '处理中':'#4385f5', [REFUND_STATUS_SYSTEM]:'#8464d6' };
const labels = {
  no: '工单号', phone: '客户手机号', school: '学校', student: '学生姓名',
  code: '智学号', order: '订单号', handler: '当前处理人',
};
const fields = Object.entries(labels).map(([value, label]) => ({ value, label }));
const field = ref<keyof typeof labels>('no');
watch(field, () => { keyword.value = ''; page.value = 1; });
const matched = computed(() => {
  const query = keyword.value.trim().toLowerCase();
  return query ? rows.value.filter(r => r[field.value]?.toLowerCase().includes(query)) : rows.value;
});
const byStage = (key: string) => key === '全部在办' ? matched.value : matched.value.filter(r => r.status === key);
const filtered = computed(() => byStage(stage.value));
const { exporting, download } = useMonitorExport('个册退费在办监控', [
  ['工单编号', 31], ['学校', 30], ['学生姓名 / 智学号', 30], ['订单号', 34],
  ['订单金额（元）', 20, '0.00'], ['退款原因', 38], ['当前处理人', 20], ['工单状态', 18], ['建单时间', 24],
], () => filtered.value.map(r => [
  r.no, r.school, `${r.student || '—'} / ${r.code || '—'}`, r.order || '—', r.amount ?? '—',
  r.reason || '—', r.handler, r.status, r.created,
]));
const visible = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size));
watch([keyword, stage], () => { page.value = 1; });
watch(filtered, list => { page.value = Math.min(page.value, Math.max(1, Math.ceil(list.length / size))); });
function reset() {
  field.value = 'no';
  keyword.value = '';
  stage.value = '全部在办';
  page.value = 1;
}
</script>

<template>
  <section id="refund-monitor" class="dtp-overview" aria-label="个册退费在办监控">
    <header>
      <div class="heading">
        <h2>个册退费在办监控</h2>
        <span>包含校园经理、城市经理在办单及系统退费单。</span>
      </div>
      <div class="member-filter-controls">
        <a-select v-model:value="field" :options="fields" aria-label="查询字段" size="small" style="width:112px" />
        <a-input v-model:value="keyword" class="member-search" allow-clear :placeholder="'搜索' + labels[field]" :aria-label="labels[field]" size="small">
          <template #prefix><SearchOutlined /></template>
        </a-input>
        <a-button size="small" @click="reset">重置</a-button>
        <a-button size="small" :loading="exporting" @click="download">导出</a-button>
      </div>
    </header>
    <div class="member-status-chips">
      <button v-for="item in stages" :key="item" type="button" class="status-chip"
        :class="{ on:stage === item, all:item === '全部在办' }" :style="{ '--tone': colors[item] }"
        :aria-pressed="stage === item" @click="stage = item">
        <i v-if="item !== '全部在办'" />{{ item }} <b>{{ byStage(item).length }}</b>
      </button>
    </div>
    <div class="grid">
      <table aria-label="个册退费在办工单">
        <thead><tr><th>工单编号</th><th>学校</th><th>学生姓名 / 智学号</th><th>订单号</th><th class="amount">订单金额（元）</th><th>退款原因</th><th>当前处理人</th><th>工单状态</th><th>建单时间</th><th>操作</th></tr></thead>
        <tbody>
          <tr v-for="r in visible" :key="r.no" @click="openDetail(r)">
            <td><button class="link" type="button">{{ r.no }}</button></td>
            <td>{{ r.school }}</td><td>{{ r.student || '—' }} / {{ r.code || '—' }}</td>
            <td><span class="order-no" :title="r.order">{{ r.order || '—' }}</span></td>
            <td class="amount">{{ r.amount == null ? '—' : formatRefundAmount(r.amount) }}</td>
            <td><span class="reason" :title="r.reason">{{ r.reason || '—' }}</span></td>
            <td>{{ r.handler }}</td>
            <td><span class="state" :class="{ waiting: r.status === '待响应', auto: r.status === REFUND_STATUS_SYSTEM }">{{ r.status }}</span></td>
            <td>{{ r.created }}</td>
            <td><button class="link" type="button" :aria-label="'查看 ' + r.no">查看 <RightOutlined /></button></td>
          </tr>
          <tr v-if="!visible.length"><td colspan="10" class="empty">暂无符合条件的在办工单 <a-button type="link" size="small" @click="reset">重置筛选</a-button></td></tr>
        </tbody>
      </table>
    </div>
    <footer><span aria-live="polite">共 {{ filtered.length }} 条</span>
      <a-pagination v-if="filtered.length > size" v-model:current="page" :page-size="size" :total="filtered.length" :show-size-changer="false" size="small"/>
    </footer>
  </section>
</template>

<style scoped src="../team-board/components/monitor-filters.css"></style>
<style scoped>
.member-filter-controls { height:34px; max-width:100% }
.member-filter-controls .ant-btn { height:28px; border-radius:6px; font-size:12px; padding:0 10px }
.status-chip i { background:var(--tone) }
.status-chip.on { color:var(--tone); border-color:var(--tone); background:color-mix(in srgb,var(--tone) 7%,white) }
.status-chip.all.on { color:#059669; border-color:#6ee7b7; background:#ecfdf5 }
@media(max-width:640px) { .member-search { min-width:0; flex:1 } .member-filter-controls { width:100% } }
#refund-monitor { font-size: 12px; color: #334155; font-variant-numeric: tabular-nums; }
header,footer { display:flex; align-items:center; flex-wrap:wrap; gap:8px }
header { justify-content:space-between }
.heading h2 { margin:0; font-size:13px; font-weight:700; color:#111827 }
.heading span,footer { color:#78869a; font-size:12px }
button.link { cursor:pointer; border:0; background:none; font:inherit }
.grid { overflow:auto; border:1px solid #e8edf3; border-radius:8px }
table { width:100%; white-space:nowrap; border-collapse:collapse; font-size:12px }
th,td { padding:8px 10px; text-align:left }
.order-no,.reason { display:block; max-width:160px; overflow:hidden; text-overflow:ellipsis }
.reason { max-width:clamp(100px, 10vw, 200px) }
th { background:#f8fafc; color:#64748b; font-weight:500 }
td { border-top:1px solid #eef1f6 }
tbody tr { cursor:pointer }
tbody tr:hover { background:#f6faff }
.link { padding:0; color:#2563eb }
.link:hover { text-decoration:underline }
.link :deep(svg) { font-size:9px }
.state::before { content:''; display:inline-block; width:6px; height:6px; background:#4385f5; border-radius:50%; margin-right:6px; vertical-align:2px }
.auto::before { background:#8464d6 }
.waiting::before { background:#f7a829 }
.empty { text-align:center; padding:26px; color:#64748b; cursor:default }
footer { justify-content:flex-end; padding:2px 0 }
</style>
