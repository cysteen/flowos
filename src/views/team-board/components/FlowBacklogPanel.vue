<script setup lang="ts">
import ExportButton from '@/components/ExportButton.vue';
import { computed, nextTick, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import dayjs from 'dayjs';
import { message } from 'ant-design-vue';
import MetricTipIcon from '@/components/MetricTipIcon.vue';
import type { TrafficPoint } from '@/mock/teamBoard';
import type { KpiTip } from '@/mock/homeOverview';
import TeamBoardRangeFilter, {
  type TeamBoardDateRange,
  type TeamBoardRangeKey,
} from './TeamBoardRangeFilter.vue';

type FlowKey = 'inbound' | 'forward' | 'returned' | 'closed';
type TrendKey = FlowKey | 'backlog';
type DisplayPoint = TrafficPoint & { returned: number; backlog: number; fullTime: string };

const props = defineProps<{
  teamId: string;
  trafficHourly: TrafficPoint[];
  trafficDaily: TrafficPoint[];
  backlog: number;
  returnedToday: number;
  focusKey?: 'inbound' | 'forward' | 'closed' | null;
}>();

const router = useRouter();
const rangeKey = ref<TeamBoardRangeKey>('today');
const customRange = ref<TeamBoardDateRange>();
const hoverIndex = ref<number | null>(null);
const hiddenSeries = ref<Set<TrendKey>>(new Set());

const RANGE_OPTIONS: { value: TeamBoardRangeKey; label: string }[] = [
  { value: 'today', label: '今天' },
  { value: 'last7', label: '近7天' },
  { value: 'last30', label: '近30天' },
  { value: 'custom', label: '自定义' },
];

const FLOW_SERIES: { key: FlowKey; label: string; color: string; dash?: string }[] = [
  { key: 'inbound', label: '新增', color: '#1a6fff' },
  { key: 'forward', label: '下送', color: '#16a56a' },
  { key: 'closed', label: '结案', color: '#0891b2' },
];

const EXCEPTION_SERIES: { key: 'returned' | 'backlog'; label: string; color: string; dash?: string }[] = [
  { key: 'returned', label: '退回', color: '#d97706' },
  { key: 'backlog', label: '班组积压', color: '#dc2626' },
];

const TIPS: Record<'inbound' | 'forward' | 'returned' | 'closed' | 'backlog', KpiTip> = {
  inbound: {
    define: '统计期内进入本班组的工单。',
    formula: '创建进入 + 其他班组转入',
    rule: '同一工单同一自然日最多计 1 次。',
  },
  forward: {
    define: '统计期内本班组完成下送的工单。',
    formula: '下送 + 关闭工单 + 强结',
    rule: '同一工单同一自然日最多计 1 次。',
  },
  returned: {
    define: '统计期内本班组发生退回的工单。',
    formula: '技术支持退回 + 回访退回',
    rule: '同一工单同一自然日最多计 1 次。',
  },
  closed: {
    define: '统计期内进入终态的工单。',
    rule: '已包含在下送数量中，不与下送相加。',
  },
  backlog: {
    define: '截止期末已经超时且仍未解决的工单。',
    scope: '取所选日期或区间结束时点。',
    rule: '不含 SLA 停表和已经转出本班组的工单。',
  },
};

const today = dayjs().startOf('day');

const selectedSpan = computed(() => {
  if (rangeKey.value === 'yesterday') return [today.subtract(1, 'day'), today.subtract(1, 'day')] as const;
  if (rangeKey.value === 'last7') return [today.subtract(6, 'day'), today] as const;
  if (rangeKey.value === 'last30') return [today.subtract(29, 'day'), today] as const;
  if (rangeKey.value === 'custom' && customRange.value) return customRange.value;
  return [today, today] as const;
});

const dayCount = computed(() => selectedSpan.value[1].startOf('day').diff(selectedSpan.value[0].startOf('day'), 'day') + 1);
const isHourly = computed(() => dayCount.value === 1);

function dailySource(index: number, count: number) {
  const source = props.trafficDaily;
  if (!source.length) return { t: '', inbound: 0, forward: 0, closed: 0 };
  const start = Math.max(0, source.length - count);
  return source[(start + index) % source.length];
}

function backlogAt(index: number, count: number, seed: number) {
  if (count <= 1) return Math.max(0, props.backlog + ((seed % 5) - 2));
  const distance = count - 1 - index;
  const variation = ((seed * 7 + index * 3) % 9) - 4;
  return Math.max(0, props.backlog - Math.round(distance * 0.22) + variation);
}

const points = computed<DisplayPoint[]>(() => {
  const [start] = selectedSpan.value;
  if (isHourly.value) {
    const isToday = start.isSame(today, 'day');
    const scale = isToday ? 1 : 0.82 + ((start.date() % 5) * 0.04);
    return props.trafficHourly.map((p, index) => {
      const inbound = Math.round(p.inbound * scale);
      const forward = Math.round(p.forward * scale);
      const returned = isToday
        ? Math.max(0, Math.round(props.returnedToday * (p.inbound / Math.max(1, props.trafficHourly.reduce((sum, x) => sum + x.inbound, 0)))))
        : Math.max(0, Math.round(inbound * 0.035));
      const progress = (index + 1) / Math.max(1, props.trafficHourly.length);
      const backlog = Math.max(0, Math.round(props.backlog - 3 + progress * 3 + (((index + start.date()) % 5) - 2)));
      return {
        t: p.t,
        fullTime: `${start.format('MM月DD日')} ${p.t}`,
        inbound,
        forward,
        returned,
        closed: Math.min(forward, Math.round(p.closed * scale)),
        backlog,
      };
    });
  }

  return Array.from({ length: dayCount.value }, (_, index) => {
    const date = start.add(index, 'day');
    const p = dailySource(index, dayCount.value);
    const inbound = p.inbound;
    const forward = p.forward;
    return {
      t: date.format('MM-DD'),
      fullTime: date.format('YYYY年MM月DD日'),
      inbound,
      forward,
      returned: Math.max(0, Math.round(inbound * (0.025 + ((date.date() % 3) * 0.006)))),
      closed: Math.min(forward, p.closed),
      backlog: backlogAt(index, dayCount.value, date.date()),
    };
  });
});

watch([rangeKey, customRange, () => props.teamId], () => { hoverIndex.value = null; });

const summary = computed(() => {
  const sum = (key: FlowKey) => points.value.reduce((total, p) => total + p[key], 0);
  return {
    inbound: sum('inbound'),
    forward: sum('forward'),
    returned: sum('returned'),
    closed: sum('closed'),
    backlog: points.value[points.value.length - 1]?.backlog ?? props.backlog,
  };
});

const summaryItems = computed(() => [
  { key: 'inbound', label: '新增', value: summary.value.inbound, color: '#1a6fff', tip: TIPS.inbound, clickable: true },
  { key: 'forward', label: '下送', value: summary.value.forward, color: '#16a56a', tip: TIPS.forward, clickable: true },
  { key: 'closed', label: '结案', value: summary.value.closed, color: '#0891b2', tip: TIPS.closed, clickable: true },
  { key: 'returned', label: '退回', value: summary.value.returned, color: '#d97706', tip: TIPS.returned, clickable: true },
  { key: 'backlog', label: '积压', value: summary.value.backlog, color: '#dc2626', tip: TIPS.backlog, clickable: false },
]);

const W = 760;
const FLOW_H = 132;
const EXCEPTION_H = FLOW_H;
const flowYMax = computed(() => Math.ceil(Math.max(1, ...points.value.flatMap((p) => FLOW_SERIES.filter((s) => !hiddenSeries.value.has(s.key)).map((s) => p[s.key]))) / 4) * 4);
const exceptionYMax = computed(() => Math.ceil(Math.max(1, ...points.value.flatMap((p) => EXCEPTION_SERIES.filter((s) => !hiddenSeries.value.has(s.key)).map((s) => p[s.key]))) / 4) * 4);

function axisTicks(max: number) { return [0, 1, 2, 3, 4].map((i) => ({ value: max * i / 4, y: FLOW_H - 8 - i / 4 * (FLOW_H - 18) })); }
function xAt(index: number) {
  return points.value.length > 1 ? (index / (points.value.length - 1)) * W : W / 2;
}

function pathOf(key: TrendKey, max: number, height: number) {
  const coords = points.value.map((p, index) => ({ x: xAt(index), y: height - 8 - (p[key] / max) * (height - 18) }));
  return coords.map((point, index) => {
    if (!index) return `M${point.x.toFixed(1)},${point.y.toFixed(1)}`;
    const previous = coords[index - 1]!;
    const midX = (previous.x + point.x) / 2;
    return `C${midX.toFixed(1)},${previous.y.toFixed(1)} ${midX.toFixed(1)},${point.y.toFixed(1)} ${point.x.toFixed(1)},${point.y.toFixed(1)}`;
  }).join(' ');
}

const flowPaths = computed(() => FLOW_SERIES.map((series) => ({
  ...series,
  hidden: hiddenSeries.value.has(series.key),
  dim: !!props.focusKey && props.focusKey !== series.key,
  d: pathOf(series.key, flowYMax.value, FLOW_H),
})));

const exceptionPaths = computed(() => EXCEPTION_SERIES.map((series) => ({
  ...series,
  hidden: hiddenSeries.value.has(series.key),
  d: pathOf(series.key, exceptionYMax.value, EXCEPTION_H),
})));

const axisLabels = computed(() => {
  const count = points.value.length;
  const desired = Math.min(7, count);
  const indexes = new Set<number>([0, count - 1]);
  for (let i = 1; i < desired - 1; i += 1) indexes.add(Math.round((i * (count - 1)) / (desired - 1)));
  return [...indexes].sort((a, b) => a - b).map((index) => ({ index, label: points.value[index]?.t ?? '' }));
});

const activePoint = computed(() => hoverIndex.value == null ? null : points.value[hoverIndex.value]);
const hoverX = computed(() => hoverIndex.value == null ? 0 : xAt(hoverIndex.value));
const tooltipElement = ref<HTMLElement | null>(null);
const tooltipPosition = ref({ left: 0, top: 0 });
const tooltipStyle = computed(() => ({ left: `${tooltipPosition.value.left}px`, top: `${tooltipPosition.value.top}px` }));
function placeTooltip(x: number, y: number) {
  const width = tooltipElement.value?.offsetWidth ?? 224;
  const height = tooltipElement.value?.offsetHeight ?? 220;
  const gap = 12;
  const left = x + gap + width <= window.innerWidth - 8 ? x + gap : x - width - gap;
  const top = y + gap + height <= window.innerHeight - 8 ? y + gap : y - height - gap;
  tooltipPosition.value = { left: Math.max(8, Math.min(left, window.innerWidth - width - 8)), top: Math.max(8, Math.min(top, window.innerHeight - height - 8)) };
}
function onChartMove(event: MouseEvent) {
  const target = event.currentTarget as HTMLElement;
  const rect = target.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left - 30) / Math.max(1, rect.width - 30)));
  hoverIndex.value = Math.round(ratio * Math.max(0, points.value.length - 1));
  const { clientX, clientY } = event;
  placeTooltip(clientX, clientY);
  nextTick(() => placeTooltip(clientX, clientY));
}

function toggleSeries(key: TrendKey) {
  const next = new Set(hiddenSeries.value);
  if (next.has(key)) next.delete(key);
  else if (next.size < FLOW_SERIES.length + EXCEPTION_SERIES.length - 1) next.add(key);
  hiddenSeries.value = next;
}

function rangeQuery() {
  const [start, end] = selectedSpan.value;
  return { start: start.format('YYYY-MM-DD'), end: end.format('YYYY-MM-DD') };
}

function drill(metric: string) {
  if (metric === 'backlog') return;
  router.push({
    path: '/query',
    query: { tab: 'tickets', scope: 'team', team: props.teamId, metric, ...rangeQuery(), _from: 'team-board.flow' },
  });
}

const periodLabel = computed(() => {
  const [start, end] = selectedSpan.value;
  return start.isSame(end, 'day') ? start.format('YYYY-MM-DD') : `${start.format('MM-DD')} 至 ${end.format('MM-DD')}`;
});
const exporting = ref(false);
async function exportFlowData() {
  if (exporting.value) return;
  const query = rangeQuery();
  const exportTeamId = props.teamId;
  const rows = points.value.map((p) => [p.fullTime, p.inbound, p.forward, p.closed, p.returned, p.backlog]);
  const totals = summaryItems.value.map((item) => [item.label, item.value]);
  exporting.value = true;
  try {
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const summarySheet = workbook.addWorksheet('汇总');
    summarySheet.addRows([['班组', exportTeamId], ['开始日期', query.start], ['结束日期', query.end], ['指标', '数量（单）'], ...totals]);
    const detailSheet = workbook.addWorksheet('趋势明细');
    detailSheet.addRows([['时间', '新增（单）', '下送（单）', '结案（单）', '退回（单）', '积压（单）'], ...rows]);
    for (const sheet of workbook.worksheets) sheet.columns.forEach((column) => { column.width = 22; });
    detailSheet.views = [{ state: 'frozen', ySplit: 1 }];
    const buffer = await workbook.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const link = document.createElement('a'); link.href = url;
    link.download = `工单流量和积压-${exportTeamId}-${query.start}-${query.end}.xlsx`;
    link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    message.success('已导出当前班组及时间范围的数据');
  } catch { message.error('导出失败，请重试'); }
  finally { exporting.value = false; }
}
</script>

<template>
  <section class="flow-panel" aria-labelledby="flow-panel-title">
    <header class="panel-head">
      <div class="head-copy">
        <h3 id="flow-panel-title">工单流量和积压</h3>
      </div>
      <div class="panel-filter">
        <TeamBoardRangeFilter
          v-model="rangeKey"
          v-model:range="customRange"
          :options="RANGE_OPTIONS"
        />
        <ExportButton :disabled="exporting" @click="exportFlowData" />
      </div>
    </header>

    <div class="summary-grid" role="list" aria-label="工单流量和积压汇总">
      <button
        v-for="item in summaryItems"
        :key="item.key"
        type="button"
        class="summary-item"
        :class="{ clickable: item.clickable, backlog: item.key === 'backlog' }"
        :disabled="!item.clickable"
        @click="drill(item.key)"
      >
        <span class="summary-label">
          <i :style="{ background: item.color }" />
          {{ item.label }}
          <MetricTipIcon :tip="item.tip" />
        </span>
        <span class="summary-number"><span class="summary-value">{{ item.value.toLocaleString() }}</span><span class="summary-unit">单</span></span>
      </button>
    </div>

    <div class="chart-stack" @mouseleave="hoverIndex = null">
      <div class="flow-chart-block">
        <div class="chart-title-row">
          <span class="chart-title">工单进出流量</span>
          <div class="flow-legend" aria-label="工单进出流量图例">
            <button
              v-for="series in flowPaths"
              :key="series.key"
              type="button"
              :class="{ off: series.hidden }"
              @click="toggleSeries(series.key)"
            >
              <i :style="series.dash
                ? { background: `repeating-linear-gradient(90deg, ${series.color} 0 5px, transparent 5px 8px)` }
                : { background: series.color }" />
              {{ series.label }}
            </button>
          </div>
        </div>
        <div class="svg-wrap flow-svg" @mousemove="onChartMove" @mouseleave="hoverIndex = null">
          <div class="y-axis"><small>单</small><span v-for="tick in axisTicks(flowYMax)" :key="tick.value" :style="{ top: `${tick.y / FLOW_H * 100}%` }">{{ tick.value }}</span></div>
          <svg :viewBox="`0 0 ${W} ${FLOW_H}`" preserveAspectRatio="none" aria-label="工单进出流量">
            <line v-for="tick in axisTicks(flowYMax)" :key="tick.value" x1="0" :y1="tick.y" :x2="W" :y2="tick.y" stroke="#edf1f6" />
            <path
              v-for="series in flowPaths.filter((item) => !item.hidden)"
              :key="series.key"
              :d="series.d"
              fill="none"
              :stroke="series.color"
              :stroke-dasharray="series.dash"
              :stroke-width="series.dim ? 1.5 : 2"
              :opacity="series.dim ? 0.24 : 1"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <line v-if="activePoint" :x1="hoverX" y1="0" :x2="hoverX" :y2="FLOW_H" stroke="#94a3b8" stroke-dasharray="3 3" />
          </svg>
        </div>
      <div class="axis-row">
        <span v-for="item in axisLabels" :key="item.index" :style="{ left: `${(item.index / Math.max(1, points.length - 1)) * 100}%` }">{{ item.label }}</span>
      </div>
      </div>

      <div class="backlog-chart-block">
        <div class="chart-title-row">
          <span class="chart-title">异常流量</span>
          <div class="flow-legend" aria-label="异常流量图例">
            <button
              v-for="series in exceptionPaths"
              :key="series.key"
              type="button"
              :class="{ off: series.hidden }"
              @click="toggleSeries(series.key)"
            >
              <i :style="series.dash
                ? { background: `repeating-linear-gradient(90deg, ${series.color} 0 5px, transparent 5px 8px)` }
                : { background: series.color }" />
              {{ series.label }}
            </button>
          </div>
        </div>
        <div class="svg-wrap backlog-svg" @mousemove="onChartMove" @mouseleave="hoverIndex = null">
          <div class="y-axis"><small>单</small><span v-for="tick in axisTicks(exceptionYMax)" :key="tick.value" :style="{ top: `${tick.y / EXCEPTION_H * 100}%` }">{{ tick.value }}</span></div>
          <svg :viewBox="`0 0 ${W} ${EXCEPTION_H}`" preserveAspectRatio="none" aria-label="退回与班组积压趋势">
            <line v-for="tick in axisTicks(exceptionYMax)" :key="tick.value" x1="0" :y1="tick.y" :x2="W" :y2="tick.y" stroke="#edf1f6" />
            <path
              v-for="series in exceptionPaths.filter((item) => !item.hidden)"
              :key="series.key"
              :d="series.d"
              fill="none"
              :stroke="series.color"
              :stroke-dasharray="series.dash"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <line v-if="activePoint" :x1="hoverX" y1="0" :x2="hoverX" :y2="EXCEPTION_H" stroke="#94a3b8" stroke-dasharray="3 3" />
          </svg>
        </div>
      <div class="axis-row">
        <span v-for="item in axisLabels" :key="item.index" :style="{ left: `${(item.index / Math.max(1, points.length - 1)) * 100}%` }">{{ item.label }}</span>
      </div>
      </div>



      <Teleport to="body">
      <div v-if="activePoint" ref="tooltipElement" class="chart-tooltip" :style="tooltipStyle">
        <strong>{{ activePoint.fullTime }}</strong>
        <div><span><i style="background:#1a6fff" />新增</span><b>{{ activePoint.inbound }} 单</b></div>
        <div><span><i style="background:#16a56a" />下送</span><b>{{ activePoint.forward }} 单</b></div>
        <div><span><i style="background:#d97706" />退回</span><b>{{ activePoint.returned }} 单</b></div>
        <div><span><i style="background:#0891b2" />结案</span><b>{{ activePoint.closed }} 单</b></div>
        <div class="tooltip-backlog"><span><i style="background:#dc2626" />班组积压</span><b>{{ activePoint.backlog }} 单</b></div>
        <small>{{ isHourly ? `流转：${activePoint.t}–${dayjs(activePoint.t, 'HH:mm').add(1, 'hour').format('HH:mm')}；积压：该小时末` : '流转：当日发生；积压：当日末时点' }}</small>
      </div>
      </Teleport>
    </div>
  </section>
</template>

<style scoped>
.flow-panel {
  min-width: 0;
  overflow: hidden;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.05);
}
.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 52px;
  padding: 9px 12px;
  border-bottom: 1px solid #eef2f7;
}
.head-copy { min-width: 0; }
.head-copy h3 { margin: 0; color: #0f172a; font-size: 14px; font-weight: 700; line-height: 1.4; }
.head-copy p { margin: 2px 0 0; color: #94a3b8; font-size: 11px; white-space: nowrap; }
.panel-filter { display: flex; align-items: center; gap: 8px;
  flex: none;
  padding: 4px 7px;
  background: #f8fafc;
  border: 1px solid #eef2f7;
  border-radius: 8px;
}
.summary-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(105px, 1fr));
  min-height: 56px;
  border-bottom: 1px solid #eef2f7;
}
.summary-item {
  position: relative;
  display: grid;
  grid-template-columns: auto auto 1fr;
  align-content: center;
  justify-content: start;
  gap: 1px 4px;
  min-width: 0;
  padding: 8px 12px;
  overflow: hidden;
  text-align: left;
  background: transparent;
  border: 0;
  border-right: 1px solid #eef2f7;
  border-radius: 0;
}
.summary-item:last-child { border-right: 0; }

.summary-item.clickable { cursor: pointer; }
.summary-item.clickable:hover { background: #f8fbff; }
.summary-item:disabled { color: inherit; cursor: default; }
.summary-label {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  color: #64748b;
  font-size: 11px;
  white-space: nowrap;
}
.summary-label > i { width: 7px; height: 7px; border-radius: 2px; }
.summary-value { color: #0f172a; font-size: 19px; font-weight: 700; line-height: 1.2; font-variant-numeric: tabular-nums; }
.summary-unit { align-self: end; padding-bottom: 2px; color: #94a3b8; font-size: 11px; }
.chart-stack { position: relative; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; padding: 8px 12px 10px; }
.flow-chart-block { min-width: 0; }
.backlog-chart-block { min-width: 0; margin-top: 0; }
.chart-title-row { display: flex; align-items: center; justify-content: space-between; min-height: 24px; gap: 12px; }
.chart-title { color: #334155; font-size: 12px; font-weight: 600; }
.chart-note { color: #94a3b8; font-size: 10px; }
.flow-legend { display: flex; align-items: center; justify-content: flex-end; gap: 5px; flex-wrap: wrap; }
.flow-legend button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 22px;
  padding: 2px 5px;
  color: #64748b;
  font-size: 10px;
  background: transparent;
  border: 0;
  border-radius: 4px;
  cursor: pointer;
}
.flow-legend button:hover { background: #f1f5f9; }
.flow-legend button.off { opacity: 0.35; }
.flow-legend i { width: 12px; height: 3px; border-radius: 2px; }
.svg-wrap { width: 100%; overflow: hidden; border-radius: 5px; }
.svg-wrap svg { display: block; width: 100%; height: 100%; }
.flow-svg { height: 120px; background: linear-gradient(180deg, #f8fafc 0%, #fff 100%); }
.backlog-svg { height: 120px; background: #fffafa; border-top: 1px solid #f8e8e8; }
.axis-row { position: relative; height: 20px; margin: 1px 0 0; }
.axis-row span {
  position: absolute;
  top: 3px;
  color: #94a3b8;
  font-size: 10px;
  white-space: nowrap;
  transform: translateX(-50%);
}
.axis-row span:first-child { transform: none; }
.axis-row span:last-child { transform: translateX(-100%); }
.chart-tooltip {
  position: fixed;
  z-index: 1100;
  width: 224px;
  padding: 9px 10px;
  color: #334155;
  font-size: 11px;
  line-height: 1.45;
  pointer-events: none;
  background: rgba(255, 255, 255, 0.98);
  border: 1px solid #dbe3ee;
  border-radius: 6px;
  box-shadow: 0 8px 20px rgba(15, 23, 42, 0.13);
}
.chart-tooltip strong { display: block; margin-bottom: 5px; color: #0f172a; font-size: 12px; }
.chart-tooltip > div { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 1px 0; }
.chart-tooltip span { display: flex; align-items: center; gap: 5px; }
.chart-tooltip i { width: 7px; height: 7px; border-radius: 2px; }
.chart-tooltip b { color: #0f172a; font-weight: 600; font-variant-numeric: tabular-nums; }
.chart-tooltip .tooltip-backlog { margin-top: 4px; padding-top: 5px; border-top: 1px solid #eef2f7; }
.chart-tooltip small { display: block; margin-top: 5px; color: #94a3b8; font-size: 10px; }
@media (max-width: 1180px) {
  .panel-head { align-items: flex-start; }
  .head-copy p { display: none; }
  .summary-item { padding-inline: 8px; }
  .summary-label { font-size: 10px; }
}
@media (max-width: 900px) { .chart-stack { grid-template-columns: 1fr; } }
.svg-wrap { position: relative; padding-left: 30px; }
.flow-svg, .backlog-svg { height: 120px; background: #fafcff; border: 0; }
.y-axis { position: absolute; inset: 0 auto 0 0; width: 25px; color: #94a3b8; font-size: 10px; }
.y-axis span { position: absolute; right: 2px; transform: translateY(-50%); }
.y-axis small { position: absolute; left: 0; top: -12px; font-size: 10px; }
.axis-row { margin-left: 30px; }
.summary-item { display: flex; align-items: center; gap: 4px; }
.summary-label { flex: 1; min-width: 0; }
.summary-value { flex: none; }
.summary-unit { flex: none; }

.summary-grid { gap: 6px; padding: 8px 12px; min-height: 0; border-bottom: 1px solid #f0f3f7; }
.summary-item { min-height: 40px; padding: 8px 10px; border: 1px solid #edf1f6; border-radius: 6px; background: #f8fafc; justify-content: space-between; gap: 8px; }
.summary-item:last-child { border-right: 1px solid #edf1f6; }
.summary-label { font-size: 12px; gap: 4px; }
.summary-label > i { width: 5px; height: 5px; border-radius: 50%; flex: none; }
.summary-number { display: inline-flex; align-items: baseline; gap: 3px; flex: none; white-space: nowrap; }
.summary-value { font-size: 18px; font-weight: 600; line-height: 1; }
.summary-unit { align-self: baseline; padding: 0; font-size: 10px; line-height: 1; }
.summary-item.clickable:hover { background: #eff6ff; border-color: #bfdbfe; }
.summary-item:focus-visible { outline: 2px solid #91caff; outline-offset: 1px; }
</style>
