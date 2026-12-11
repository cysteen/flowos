<script setup lang="ts">
// 分派监控：按处理组查看组内分派效果，不承担工单归组逻辑。
import { computed, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  CheckCircleOutlined, ClockCircleOutlined, FieldTimeOutlined, InboxOutlined,
  QuestionCircleOutlined,
} from '@ant-design/icons-vue';
import AdminPageHeader from '@/components/admin/AdminPageHeader.vue';
import { stdPagination } from '@/config/adminUi';
import { TICKETS } from '@/mock/tickets';
import { useDispatchStore } from '@/stores/dispatch';
import { isProfileConfigured, stricterMode, type DispatchLogEntry, type PoolMode } from '@/views/tickets/types/dispatch';
import { maxPoolWaitMinutes } from '@/views/team-board/components/dispatchPoolTickets';
import type { Ticket } from '@/views/tickets/types/ticket';
import { useClock } from './dispatchUi';
import { isSignedInForAutoDispatch } from '@/views/tickets/composables/dispatchUi';
import { computeStats, minText, parseAt, rangeStart, type RangeKey } from './dispatchMetrics';
import MonitorTrendChart, { type DispatchTrendPoint } from './MonitorTrendChart.vue';
import MonitorLoadTop from './MonitorLoadTop.vue';
import './dispatchTheme.css';

defineProps<{ title: string; subtitle?: string }>();
const router = useRouter();
const store = useDispatchStore();
// 页面展示精度为分钟；一分钟刷新一次即可，业务数据变化仍由响应式状态即时触发。
const clock = useClock(60_000);
const reactiveTickets = reactive(TICKETS) as Ticket[];

const range = ref<RangeKey>('today');
const RANGE_OPTS = [{ value: 'today', label: '今日' }, { value: '7d', label: '近 7 日' }, { value: '30d', label: '近 30 日' }];
const RANGE_TEXT: Record<RangeKey, string> = { today: '今日', '7d': '近 7 日', '30d': '近 30 日' };
const groupFilter = ref('all');
const modeFilter = ref('all');
const MODE_OPTS = [{ value: 'all', label: '全部方式' }, { value: '自动派单', label: '自动派单' }, { value: '混合派单', label: '混合派单' }, { value: '人工派单', label: '人工派单' }];
const groupOpts = computed(() => [{ value: 'all', label: '全部处理组' }, ...store.groups.map((g) => ({ value: g.id, label: g.label }))]);
function modeOfGroup(groupId: string): PoolMode {
  const pools = store.pools.filter((p) => p.groupId === groupId);
  return pools.length
    ? pools.reduce<PoolMode>((current, pool) => stricterMode(current, store.effectiveModeOf(pool.id)), '自动派单')
    : '人工派单';
}
const activeGroupScope = computed(() => {
  const ids = store.groups
    .filter((g) => groupFilter.value === 'all' || g.id === groupFilter.value)
    .filter((g) => modeFilter.value === 'all' || modeOfGroup(g.id) === modeFilter.value)
    .map((g) => g.id);
  return groupFilter.value === 'all' && modeFilter.value === 'all' ? null : ids;
});
const poolScope = computed(() => activeGroupScope.value
  ? store.pools.filter((p) => activeGroupScope.value!.includes(p.groupId)).map((p) => p.id)
  : null);

const stats = computed(() => {
  void clock.value;
  return computeStats(store.logs, store.agents, range.value, poolScope.value, Date.now(),
    (name) => store.onDutyHoursOf(name, Date.now()), (id) => store.poolGroupIdOf(id));
});

const groupRows = computed(() => {
  void clock.value;
  void store.ticketStates;
  const poolViews = store.poolViews();
  const poolGroupById = new Map<string, string>();
  for (const pool of poolViews) {
    poolGroupById.set(pool.id, pool.groupId);
  }

  const ticketsByGroup = new Map<string, Ticket[]>();
  for (const ticket of reactiveTickets) {
    if (ticket.tab !== 'pool' || ticket.assignee !== null || ticket.archived || ticket.isDraft) continue;
    const poolId = store.poolIdOf(ticket);
    const groupId = poolId ? poolGroupById.get(poolId) : undefined;
    if (!groupId) continue;
    const rows = ticketsByGroup.get(groupId) ?? [];
    rows.push(ticket);
    ticketsByGroup.set(groupId, rows);
  }

  const from = rangeStart(range.value, Date.now());
  const logsByGroup = new Map<string, DispatchLogEntry[]>();
  for (const log of store.logs) {
    const groupId = poolGroupById.get(log.poolId);
    if (!groupId || parseAt(log.at) < from || (modeFilter.value !== 'all' && log.effectiveMode !== modeFilter.value)) continue;
    const rows = logsByGroup.get(groupId) ?? [];
    rows.push(log);
    logsByGroup.set(groupId, rows);
  }

  const membersByGroup = new Map<string, typeof store.agents>();
  for (const agent of store.agents) {
    if (agent.disabled) continue;
    for (const groupId of agent.groupIds) {
      const rows = membersByGroup.get(groupId) ?? [];
      rows.push(agent);
      membersByGroup.set(groupId, rows);
    }
  }
  const agentViewByName = new Map(store.agentViews().map((view) => [view.agent.name, view]));

  return store.groups.map((g) => {
    const tickets = ticketsByGroup.get(g.id) ?? [];
    const logs = (logsByGroup.get(g.id) ?? []).filter((l) => l.kind === '判定' && l.effectiveMode !== '人工派单');
    const entered = new Set(logs.map((l) => l.ticketNo));
    const assigned = new Set(logs.filter((l) => l.chosen).map((l) => l.ticketNo));
    const members = membersByGroup.get(g.id) ?? [];
    const available = members.filter((a) => {
      const view = agentViewByName.get(a.name);
      return isSignedInForAutoDispatch(a.signIn)
        && a.personalSwitch
        && isProfileConfigured(a.profile)
        && !!view
        && view.inTransit < view.cap;
    });
    const ratios = members.map((a) => {
      const v = agentViewByName.get(a.name);
      return v?.cap ? v.inTransit / v.cap : 0;
    });
    const mode = modeOfGroup(g.id);
    return {
      id: g.id,
      label: g.label,
      mode,
      dispatchCount: entered.size,
      successCount: assigned.size,
      pending: mode === '自动派单' ? tickets.length : 0,
      claimable: mode === '自动派单' ? 0 : tickets.length,
      maxWait: maxPoolWaitMinutes(tickets) ?? 0,
      successRate: entered.size ? Math.round((assigned.size / entered.size) * 1000) / 10 : null,
      available: available.length,
      members: members.length,
      avgLoad: ratios.length ? ratios.reduce((s, x) => s + x, 0) / ratios.length : 0,
    };
  }).filter((row) => !activeGroupScope.value || activeGroupScope.value.includes(row.id))
    .sort((a, b) => (b.pending + b.claimable) - (a.pending + a.claimable) || b.maxWait - a.maxWait);
});

const pending = computed(() => ({
  count: groupRows.value.reduce((s, x) => s + x.pending, 0),
  maxWait: groupRows.value.filter((x) => x.pending).reduce((m, x) => Math.max(m, x.maxWait), 0),
}));
const claimable = computed(() => ({
  count: groupRows.value.reduce((s, x) => s + x.claimable, 0),
  maxWait: groupRows.value.filter((x) => x.claimable).reduce((m, x) => Math.max(m, x.maxWait), 0),
}));
const pct = (v: number | null) => (v == null ? '—' : `${v}%`);
const cards = computed(() => [
  { key: 'success', label: '系统分派成功率', value: pct(stats.value.successRate), note: `成功 ${stats.value.successCount} / ${stats.value.successBase} 单`, tip: '系统派出工单数 ÷ 进入自动或混合分派的工单数。', icon: CheckCircleOutlined, color: '#1a6fff' },
  { key: 'pending', label: '待分派', value: String(pending.value.count), note: '', tip: '自动分派未命中处理人，等待系统再次尝试的工单数。', icon: InboxOutlined, color: '#f97316' },
  { key: 'claimable', label: '待领取', value: String(claimable.value.count), note: '', tip: '混合分派未命中或人工分派下，等待组内人员领取的工单数。', icon: InboxOutlined, color: '#64748b' },
  { key: 'wait', label: '分派等待中位数', value: minText(stats.value.waitMedian), note: RANGE_TEXT[range.value], tip: '从工单进入处理组到确定处理人的时长中位数。', icon: FieldTimeOutlined, color: '#8b5cf6' },
  { key: 'response', label: '派单后首响中位数', value: minText(stats.value.respMedian), note: RANGE_TEXT[range.value], tip: '从确定处理人到该处理人首次处理工单的时长中位数。', icon: ClockCircleOutlined, color: '#10b981' },
]);

const scopedJudgements = computed(() => store.logs.filter((l) => l.kind === '判定'
    && (!poolScope.value || poolScope.value.includes(l.poolId))
    && (modeFilter.value === 'all' || l.effectiveMode === modeFilter.value)));
const trend = computed<DispatchTrendPoint[]>(() => {
  const now = Date.now();
  const from = rangeStart(range.value, now);
  const hour = 60 * 60_000;
  const size = range.value === 'today' ? hour : 24 * hour;
  const count = Math.floor((now - from) / size) + 1;
  const points = Array.from({ length: count }, (_, i) => {
    const at = from + i * size;
    const d = new Date(at);
    return { key: at, label: range.value === 'today' ? `${String(d.getHours()).padStart(2, '0')}:00` : `${d.getMonth() + 1}/${d.getDate()}`, entered: 0, assigned: 0, pending: 0 };
  });
  const poolGroupById = new Map(store.pools.map((pool) => [pool.id, pool.groupId]));
  const grouped = new Map<string, { enteredAt: number; successAt: number | null }>();
  for (const row of scopedJudgements.value) {
    const key = `${row.ticketNo}|${poolGroupById.get(row.poolId) ?? row.poolId}`;
    const at = parseAt(row.at);
    const current = grouped.get(key);
    if (!current) {
      grouped.set(key, { enteredAt: at, successAt: row.chosen ? at : null });
      continue;
    }
    current.enteredAt = Math.min(current.enteredAt, at);
    if (row.chosen) current.successAt = current.successAt == null ? at : Math.min(current.successAt, at);
  }
  grouped.forEach(({ enteredAt, successAt }) => {
    if (enteredAt >= from) {
      const p = points[Math.floor((enteredAt - from) / size)];
      if (p) { p.entered += 1; if (successAt == null) p.pending += 1; }
    }
    if (successAt != null && successAt >= from) {
      const p = points[Math.floor((successAt - from) / size)];
      if (p) p.assigned += 1;
    }
  });
  return points;
});
const trendTotal = computed(() => trend.value.reduce((s, p) => ({ entered: s.entered + p.entered, assigned: s.assigned + p.assigned, pending: s.pending + p.pending }), { entered: 0, assigned: 0, pending: 0 }));

const ruleHits = computed(() => {
  const from = rangeStart(range.value, Date.now());
  const rows = [
    { key: '本单退回', label: '原处理人', count: 0, color: '#2563eb' },
    { key: '关联单', label: '关联工单处理人', count: 0, color: '#0ea5e9' },
    { key: '同客户近期', label: '客户近期处理人', count: 0, color: '#14b8a6' },
    { key: 'score', label: '综合打分', count: 0, color: '#8b5cf6' },
    { key: 'miss', label: '未命中', count: 0, color: '#f59e0b' },
  ];
  const logs = scopedJudgements.value.filter((l) => l.effectiveMode !== '人工派单' && parseAt(l.at) >= from);
  logs.forEach((l) => {
    const key = !l.chosen ? 'miss' : l.path === '加权评分' ? 'score' : l.originalRelation ?? 'score';
    const row = rows.find((x) => x.key === key);
    if (row) row.count += 1;
  });
  const total = rows.reduce((s, x) => s + x.count, 0);
  return rows.map((x) => ({ ...x, pct: total ? Math.round((x.count / total) * 100) : 0 }));
});

const groupCols = [
  { title: '处理组', dataIndex: 'label', key: 'label', width: 180, ellipsis: true },
  { title: '分派方式', key: 'mode', width: 104 },
  { title: '分派量', key: 'dispatchCount', width: 76, align: 'right' as const },
  { title: '成功量', key: 'successCount', width: 76, align: 'right' as const },
  { title: '待分派/待领取', key: 'pending', width: 130, align: 'right' as const },
  { title: '系统分派成功率', key: 'rate', width: 140 },
  { title: '可接单/成员', key: 'members', width: 120 },
  { title: '平均负载', key: 'load', width: 140 },
  { title: '操作', key: 'action', width: 90, fixed: 'right' as const },
];
function goRules(groupId: string) { router.push({ path: '/admin/dispatch-strategy', query: { tab: 'groups', group: groupId } }); }
</script>

<template>
  <div class="monitor-page">
    <AdminPageHeader :title="title" :subtitle="subtitle">
      <template #actions>
        <div class="filter-bar">
          <span class="filter-label">时间</span><a-segmented v-model:value="range" size="small" :options="RANGE_OPTS" />
          <span class="divider" /><span class="filter-label">处理组</span>
          <a-select v-model:value="groupFilter" size="small" class="group-select" show-search option-filter-prop="label" :options="groupOpts" />
          <span class="divider" /><span class="filter-label">分派方式</span>
          <a-select v-model:value="modeFilter" size="small" class="mode-select" :options="MODE_OPTS" />
        </div>
      </template>
    </AdminPageHeader>

    <section class="summary-grid">
      <article v-for="card in cards" :key="card.key" class="summary-card" :style="{ '--accent': card.color }">
        <div class="summary-label">{{ card.label }}<a-tooltip :title="card.tip"><QuestionCircleOutlined class="help" /></a-tooltip></div>
        <div class="summary-value">{{ card.value }}</div><div v-if="card.note" class="summary-note">{{ card.note }}</div>
        <component :is="card.icon" class="summary-icon" />
      </article>
    </section>

    <div class="analysis-grid">
      <MonitorTrendChart :points="trend" :sub-text="`${RANGE_TEXT[range]}进入分派 ${trendTotal.entered} 次 · 系统派出 ${trendTotal.assigned} 次 · 未派出 ${trendTotal.pending} 次`" />
      <section class="rule-card">
        <div class="section-title">规则命中分布</div><div class="section-sub">{{ RANGE_TEXT[range] }}每次分派判定的最终命中规则</div>
        <div class="rule-list">
          <div v-for="row in ruleHits" :key="row.key" class="rule-row">
            <div class="rule-meta"><span>{{ row.label }}</span><b>{{ row.count }} 次 · {{ row.pct }}%</b></div>
            <div class="bar-track"><i :style="{ width: `${row.pct}%`, background: row.color }" /></div>
          </div>
        </div>
      </section>
    </div>

    <section class="block table-block">
      <div class="table-head">
        <div><div class="section-title">处理组运行情况</div><div class="section-sub">按待分派数量和等待时长优先展示需要关注的处理组</div></div>
      </div>
      <a-table :columns="groupCols" :data-source="groupRows" row-key="id" size="middle" :pagination="stdPagination({ pageSize: 10 })" :scroll="{ x: 1056 }">
        <template #bodyCell="{ column, record }">
          <span v-if="column.key === 'label'" class="group-name">{{ record.label }}</span>
          <a-tag v-else-if="column.key === 'mode'" :color="record.mode === '自动派单' ? 'blue' : record.mode === '混合派单' ? 'gold' : 'default'">{{ record.mode }}</a-tag>
          <span v-else-if="column.key === 'dispatchCount'">{{ record.dispatchCount }}</span>
          <span v-else-if="column.key === 'successCount'">{{ record.successCount }}</span>
          <span v-else-if="column.key === 'pending'" :class="{ alert: record.pending + record.claimable > 0 }">{{ record.pending + record.claimable }}</span>
          <span v-else-if="column.key === 'rate'">{{ record.successRate == null ? '—' : `${record.successRate}%` }}</span>
          <span v-else-if="column.key === 'members'"><b>{{ record.available }}</b> / {{ record.members }}</span>
          <span v-else-if="column.key === 'load'" class="load-cell"><i><em :style="{ width: `${Math.min(100, record.avgLoad * 100)}%` }" /></i>{{ record.avgLoad.toFixed(2) }}</span>
          <a-button v-else-if="column.key === 'action'" type="link" size="small" @click="goRules(record.id)">查看规则</a-button>
        </template>
      </a-table>
    </section>

    <MonitorLoadTop :group-ids="activeGroupScope" :refresh-at="clock" />
  </div>
</template>

<style scoped>
.monitor-page { display: flex; flex-direction: column; gap: 16px; container-type: inline-size; }
.monitor-page :deep(.admin-page-header) { flex-wrap: wrap; margin-bottom: 2px; }
.filter-bar { display: flex; align-items: center; gap: 10px; padding: 6px 10px; border: 1px solid #eef2f7; border-radius: 8px; background: #f8fafc; }
.filter-label { color: #86909c; font-size: 12px; }.divider { width: 1px; height: 16px; background: #e5e7eb; }.group-select { width: 170px; }.mode-select { width: 120px; }
.summary-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; }
.summary-card { position: relative; min-height: 102px; overflow: hidden; padding: 15px 16px; border: 1px solid #eef0f3; border-radius: 8px; background: #fff; }
.summary-card::before { content: ''; position: absolute; inset: 0 auto 0 0; width: 3px; background: var(--accent); }
.summary-label { display: flex; align-items: center; gap: 5px; color: #6b7280; font-size: 12px; }.help { color: #b0b7c3; font-size: 12px; }
.summary-value { margin-top: 10px; color: #111827; font-size: 26px; font-weight: 700; line-height: 1; }.summary-note { margin-top: 8px; color: #9ca3af; font-size: 12px; }
.summary-icon { position: absolute; top: 18px; right: 16px; color: var(--accent); font-size: 20px; opacity: .72; }
.analysis-grid { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(320px, .8fr); gap: 16px; }
.rule-card { min-width: 0; padding: 16px 18px; border: 1px solid #eef0f3; border-radius: 8px; background: #fff; }
.section-title { color: #1f2329; font-size: 14px; font-weight: 600; }.section-sub { margin-top: 4px; color: #86909c; font-size: 12px; }
.rule-list { display: flex; flex-direction: column; gap: 13px; margin-top: 16px; }.rule-meta { display: flex; justify-content: space-between; gap: 12px; color: #4e5969; font-size: 12px; }.rule-meta b { color: #6b7280; font-weight: 500; }
.bar-track { height: 6px; margin-top: 6px; overflow: hidden; border-radius: 3px; background: #f1f3f5; }.bar-track i { display: block; min-width: 2px; height: 100%; border-radius: 3px; }
.table-block { padding: 0; overflow: hidden; }.table-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 15px 18px; border-bottom: 1px solid #eef0f3; }
.group-name { color: #111827; font-weight: 500; }.alert { color: #f53f3f; font-weight: 600; }.load-cell { display: inline-flex; align-items: center; gap: 8px; font-variant-numeric: tabular-nums; }
.load-cell i { display: inline-block; width: 64px; height: 6px; overflow: hidden; border-radius: 3px; background: #f1f3f5; }.load-cell em { display: block; height: 100%; border-radius: 3px; background: #1a6fff; }
:deep(.ant-table-thead > tr > th) { background: #f7f8fa; color: #6b7280; font-size: 12px; }
@container (max-width: 1120px) { .summary-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }.analysis-grid { grid-template-columns: 1fr; } }
@container (max-width: 720px) { .summary-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }.filter-bar { flex-wrap: wrap; }.group-select { width: 150px; } }
</style>
