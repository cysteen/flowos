<script setup lang="ts">
// 分派监控 · 处理人负载（PRD 14.1）：按负载比例降序取前 10，标题行可按组、状态筛选；「查看全部处理人」跳坐席画像
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useDispatchStore } from '@/stores/dispatch';
import { useCtiFlowStore } from '@/stores/ctiFlow';
import './dispatchTheme.css';

const props = defineProps<{ groupIds: string[] | null; refreshAt: number }>();
const router = useRouter();
const store = useDispatchStore();
const workFlow = useCtiFlowStore();

const SEAT_STATUS_OPTIONS = [
  { key: '空闲', color: '#22c55e' },
  { key: '通话', color: '#3b82f6' },
  { key: 'ACW', color: '#8b5cf6' },
  { key: '培训', color: '#f97316' },
  { key: '开会', color: '#6366f1' },
  { key: '远程', color: '#06b6d4' },
  { key: '小休', color: '#eab308' },
  { key: '签出', color: '#9ca3af' },
] as const;
type SeatStatus = (typeof SEAT_STATUS_OPTIONS)[number]['key'];
const SEAT_STATUS_COLOR = Object.fromEntries(
  SEAT_STATUS_OPTIONS.map((item) => [item.key, item.color]),
) as Record<SeatStatus, string>;

const currentFlowByName = computed(() => {
  const result = new Map<string, (typeof workFlow.segments)[number]>();
  for (const segment of workFlow.segments) {
    if (segment.end != null || segment.source !== 'prototype_live') continue;
    const previous = result.get(segment.who);
    if (!previous || segment.start > previous.start) result.set(segment.who, segment);
  }
  return result;
});

/** 与【1215】工作状态口径一致：六类独立状态之外，已签入成员统一展示为空闲。 */
function seatStatusOf(name: string, signIn: string): SeatStatus {
  const flow = currentFlowByName.value.get(name);
  if (flow?.status === 'busy') return '通话';
  if (flow?.status === 'acw') return 'ACW';
  if (flow?.status === 'break' && flow.sub === 'training') return '培训';
  if (flow?.status === 'break' && flow.sub === 'meeting') return '开会';
  if (flow?.status === 'ready' && flow.sub === 'remote_assist') return '远程';
  if (flow?.status === 'break' && flow.sub === 'tea') return '小休';
  if (signIn === '签出') return '签出';
  if (!flow && signIn === '小休') return '小休';
  return '空闲';
}

const loadGroup = ref('all');
const loadStatus = ref<'all' | SeatStatus>('all');
const loadGroupOpts = computed(() => [{ value: 'all', label: '全部组' }, ...store.groups.map((g) => ({ value: g.id, label: g.label }))]);
const loadStatusOpts = [
  { value: 'all', label: '全部状态' },
  ...SEAT_STATUS_OPTIONS.map((item) => ({ value: item.key, label: item.key })),
];

const loadRows = computed(() => {
  void props.refreshAt;
  return store.agentViews()
    .filter((v) => !v.agent.disabled)
    .filter((v) => !props.groupIds || props.groupIds.some((g) => v.agent.groupIds.includes(g)))
    .filter((v) => loadGroup.value === 'all' || v.agent.groupIds.includes(loadGroup.value))
    .map((v) => {
      const a = v.agent;
      return {
        name: a.name,
        staffNo: a.staffNo,
        groups: a.groupIds.map((g) => store.groupOf(g)?.label ?? g).join('、'),
        seatStatus: seatStatusOf(a.name, a.signIn),
        inTransit: v.inTransit,
        cap: v.cap,
        configured: v.profileConfigured,
        personalSwitch: a.personalSwitch,
        todayTakes: a.todayTakes.length,
        ratio: v.cap ? v.inTransit / v.cap : 0,
        mark: v.inTransit > v.cap ? '超限' : v.inTransit === v.cap ? '满载' : '正常',
      };
    })
    .filter((row) => loadStatus.value === 'all' || row.seatStatus === loadStatus.value)
    .sort((x, y) => y.ratio - x.ratio);
});
const top = computed(() => loadRows.value.slice(0, 10));
/** 负载标签色：正常绿、满载橙、超限红 */
const MARK_CLASS: Record<string, string> = { 正常: 'dx-ok', 超限: 'dx-bad', 满载: 'dx-warn' };
function loadFactorColor(f: number) {
  if (f > 1) return '#ef4444';
  if (f === 1) return '#f59e0b';
  return '#10b981';
}
function goProfile() { router.push('/admin/dispatch-profile'); }

const topCols = [
  { title: '姓名', key: 'name', width: 108 },
  { title: '所属组', dataIndex: 'groups', key: 'groups', ellipsis: true },
  { title: '在途数', key: 'inTransit', width: 72, align: 'right' as const },
  { title: '今日接单', key: 'todayTakes', width: 80, align: 'right' as const },
  { title: '个人上限', key: 'cap', width: 84, align: 'right' as const },
  { title: '负载系数', key: 'factor', width: 132 },
  { title: '技能配置', key: 'profile', width: 92 },
  { title: '接收派单', key: 'switch', width: 88 },
  { title: '当前工作状态', key: 'seatStatus', width: 108 },
];
</script>

<template>
  <section class="block load-block">
    <div class="b-title inline">
      处理人负载
      <span class="hd-btn load-hd-actions">
        <a-select v-model:value="loadGroup" size="small" :options="loadGroupOpts" :dropdown-match-select-width="false" style="width: 124px" />
        <a-select v-model:value="loadStatus" size="small" :options="loadStatusOpts" style="width: 104px" />
        <a-button type="link" size="small" class="load-hd-link" @click="goProfile">查看全部处理人 →</a-button>
      </span>
    </div>
    <a-table :columns="topCols" :data-source="top" row-key="name" size="middle" :pagination="false" :locale="{ emptyText: '暂无处理人' }">
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'name'">
          <span class="agent-nm">{{ record.name }}</span>
          <span class="text-muted staff-no">{{ record.staffNo }}</span>
        </template>
        <span v-else-if="column.key === 'inTransit'" class="mono">{{ record.inTransit }}</span>
        <span v-else-if="column.key === 'todayTakes'" class="mono">{{ record.todayTakes }}</span>
        <span v-else-if="column.key === 'cap'" class="mono text-muted">{{ record.cap }}</span>
        <template v-else-if="column.key === 'factor'">
          <span class="mono factor" :style="{ color: loadFactorColor(record.ratio) }">{{ record.ratio.toFixed(2) }}</span>
          <span v-if="record.mark" class="load-mark" :class="MARK_CLASS[record.mark]">{{ record.mark }}</span>
        </template>
        <a-tag v-else-if="column.key === 'profile'" :color="record.configured ? 'green' : 'default'">{{ record.configured ? '已配置' : '未配置' }}</a-tag>
        <a-tag v-else-if="column.key === 'switch'" :color="record.personalSwitch ? 'blue' : 'default'">{{ record.personalSwitch ? '开启' : '关闭' }}</a-tag>
        <span v-else-if="column.key === 'seatStatus'" class="status-cell">
          <span class="status-dot" :style="{ background: SEAT_STATUS_COLOR[record.seatStatus] }" />
          <span :style="{ color: SEAT_STATUS_COLOR[record.seatStatus] }">{{ record.seatStatus }}</span>
        </span>
      </template>
    </a-table>
  </section>
</template>

<style scoped>
.staff-no { font-size: 12px; margin-left: 4px; }
.load-mark { margin-left: 6px; font-size: 12px; }
.dx-ok { color: #00b42a; }
.load-hd-actions { display: inline-flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px; max-width: 100%; font-weight: normal; }
.load-hd-link { margin-left: 8px; }
</style>
