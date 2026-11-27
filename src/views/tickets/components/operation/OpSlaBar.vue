<script setup lang="ts">
import { reactive, computed, ref, watch, onMounted, onUnmounted } from 'vue';
import {
  AimOutlined,
  ClockCircleOutlined,
  MessageOutlined,
  PhoneOutlined,
  ToolOutlined,
} from '@ant-design/icons-vue';
import { TICKETS } from '@/mock/tickets';
import { creationRevision } from '@/stores/creationLedger';
import type { TicketDetailMeta, SlaClock } from '@/mock/ticketDetail';
import { flashSlaClocks, type SlaClockSource } from '@/views/tickets/utils/slaClock';
import {
  currentSlaHold,
  ensureSlaLedger,
  getSlaLedger,
  pendingSlaResumeTasks,
  slaLedgerLoadError,
  slaLedgerPersistError,
  slaLedgerReadErrorOf,
  slaLedgerRuntimeError,
  slaReadings,
  retrySlaScheduler,
} from '@/stores/slaLedger';
import { calendarById } from '@/config/slaCalendars';

const props = defineProps<{
  detail: TicketDetailMeta;
  /** 悬停浮层的起算行改写（刷机单「SLA 起算 〈时间〉」，930 教育刷机单 M88）；不传按起算 → 终止展示 */
  startText?: string;
}>();

const ticketRow = computed(() => { void creationRevision.value; return TICKETS.find((t) => t.no === props.detail.no); });
const creationSla = computed(() => ticketRow.value?.creationSla);
const spent = (ms: number) => `${Math.floor(ms / 60000)}分钟`;
const detailOpen = ref(false);
const ledgerError = computed(() => slaLedgerLoadError.value || slaLedgerPersistError.value || slaLedgerReadErrorOf(props.detail.no) || slaLedgerRuntimeError.value);

function retryLedger(): void {
  ensureSlaLedger(props.detail);
  slaReadings(props.detail.no, Date.now());
  retrySlaScheduler();
  now.value = Date.now();
}

type Vis = 'normal' | 'warn' | 'over' | 'paused' | 'stopped';

const COLORS: Record<Vis, string> = {
  normal: '#16A34A',
  warn: '#F59E0B',
  over: '#EF4444',
  paused: '#9CA3AF',
  stopped: '#6B7280',
};
const RING_BG = '#E5E7EB';
const DIAL_STROKE: Record<Vis, string> = {
  normal: '#DCFCE7',
  warn: '#FEF3C7',
  over: '#FEE2E2',
  paused: '#F3F4F6',
  stopped: '#E5E7EB',
};

/**
 * 每秒刷新的取数时刻。
 *
 * 🔴 刷机单（930 教育刷机单 D-01）：**本条不再自己做 `-1` 算术**，只把 `now` 推前一秒、
 * 按 SLA 账本重算一次。页头的每一秒和列表的每一次渲染跑的是同一条算式（`utils/slaClock`），
 * 只是采样频率不同，读数永不分叉。老四类维持原样：钟由 `buildSlaClocks` 构造、在本条里逐秒递减。
 */
const now = ref(Date.now());

const clockSource = computed<SlaClockSource>(() => {
  // 首响是否已关：详情上没有 `responded` 字段，取 `useTicketOperation` 构造好的那只首响钟
  // ——它与列表那一格同走 `isFirstResponded(t)`，两处才不会一个说「已达标」一个还在倒计时
  const first = props.detail.slaClocks.find((c) => c.kind === 'first');
  return {
    isFlash: props.detail.isFlash,
    flash: props.detail.flash,
    nodeStatus: props.detail.status,
    responded: first ? first.phase === 'stopped' : undefined,
    firstRespBreached: first?.stopOutcome === 'breached',
  };
});

/** 刷机单账本钟；非刷机单 / 未起算返回 null，落回 `detail.slaClocks` */
const unifiedLedgerClocks = computed<SlaClock[] | null>(() => {
  if (!props.detail.slaClocks.length) return null;
  ensureSlaLedger(props.detail);
  const readings = slaReadings(props.detail.no, now.value);
  // Once a detail has SLA clocks, the runtime ledger is authoritative. A load or
  // calendar failure is rendered as unavailable instead of falling back to stale clocks.
  if (readings == null || !readings.length) return [];
  return readings.map((clock) => ({
    label: clock.label,
    kind: clock.kind,
    phase: clock.phase,
    remainSec: Math.floor(clock.remainingMs / 1000),
    totalSec: Math.floor(clock.totalMs / 1000),
    warnSec: Math.floor(clock.warnMs / 1000),
    dueBy: clock.dueAt ? whenText(clock.dueAt) : '已冻结',
    closedAt: clock.closedAt ? whenText(clock.closedAt) : undefined,
    stopOutcome: clock.stopOutcome,
    calendarName: calendarById(clock.calendarId)?.name ?? clock.calendarId,
    calendarId: clock.calendarId,
    calendarVersion: clock.calendarVersion,
    originalDueAt: clock.originalDueAt ? whenText(clock.originalDueAt) : undefined,
    frozenDueAt: clock.frozenDueAt ? whenText(clock.frozenDueAt) : undefined,
    frozenRemainingSec: clock.frozenRemainingMs == null ? undefined : Math.floor(clock.frozenRemainingMs / 1000),
    startEvent: clock.startEvent,
    endEvent: clock.endEvent,
    totalPausedSec: Math.floor(clock.totalPausedMs / 1000),
  }));
});
const flashLedgerClocks = computed<SlaClock[] | null>(() => flashSlaClocks(clockSource.value, now.value));
const ledgerClocks = computed<SlaClock[] | null>(() => unifiedLedgerClocks.value ?? flashLedgerClocks.value);
const clocks = computed<SlaClock[]>(() => ledgerClocks.value ?? props.detail.slaClocks);

const liveRemain = reactive<number[]>([]);

function sync() {
  liveRemain.length = clocks.value.length;
  clocks.value.forEach((c, i) => {
    liveRemain[i] = c.remainSec;
  });
}
sync();
watch(clocks, sync);

let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now();
    // 刷机单：钟已由 clocks 按账本重算，本条不再自己递减
    if (ledgerClocks.value) return;
    props.detail.slaClocks.forEach((c, i) => {
      if (c.phase === 'running') liveRemain[i] = (liveRemain[i] ?? c.remainSec) - 1;
    });
  }, 1000);
});
onUnmounted(() => {
  if (timer) clearInterval(timer);
});

const clamp = (n: number) => Math.max(0, Math.min(100, n));

/** 短时长：剩 5h 30m / 剩 3m 20s；超时前缀 超（不用负号） */
function fmtShort(sec: number, over = false): string {
  const s = Math.abs(Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  let body: string;
  if (h > 0) body = m > 0 ? `${h}h ${m}m` : `${h}h`;
  else if (m > 0) body = ss > 0 ? `${m}m ${ss}s` : `${m}m`;
  else body = `${ss}s`;
  return over ? `超 ${body}` : `剩 ${body}`;
}

function fmtLong(sec: number): string {
  const s = Math.abs(Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(h)}:${p(m)}:${p(ss)}`;
}

/** 表盘中心短名（对齐 Pencil：解决 / 首响 / 节点） */
function dialLabel(c: SlaClock): string {
  if (c.kind === 'whole') return '整单';
  if (c.kind === 'first') return '首响';
  if (c.kind === 'node') return '节点';
  if (c.kind === 'callback') return '回访';
  return c.label.slice(0, 2);
}

type StopOutcome = 'met' | 'breached' | 'void' | null;

interface Dial {
  clock: SlaClock;
  vis: Vis;
  outcome: StopOutcome;
  color: string;
  stroke: string;
  remainText: string;
  pct: number;
  sweep: number;
  dialText: string;
  stateLabel: string;
  bigText: string;
  startText: string;
  /** 终止时刻：停表=实际关钟；在走/暂停=SLA 窗口右端（起算 + 时限） */
  endText: string;
  isPaused: boolean;
}

/** 钟状态归一：在走(正常/临期/超时)/暂停/终态三分(达标/未达标/中止)，色随态 */
function clockState(c: SlaClock, rem: number): { vis: Vis; outcome: StopOutcome; color: string } {
  let vis: Vis;
  if (c.phase === 'stopped') vis = 'stopped';
  else if (c.phase === 'paused' && rem < 0) vis = 'over';
  else if (c.phase === 'paused') vis = 'paused';
  else if (rem < 0) vis = 'over';
  else if (rem <= c.warnSec) vis = 'warn';
  else vis = 'normal';
  // 终态停表按结果三分（对齐 Zendesk Achieved/Breached、Jira Met/Breached，PRD §8.1）
  const outcome: StopOutcome =
    vis === 'stopped' ? c.stopOutcome ?? (rem >= 0 ? 'met' : 'breached') : null;
  const color =
    outcome === 'met' ? COLORS.normal : outcome === 'breached' ? COLORS.over : COLORS[vis];
  return { vis, outcome, color };
}

function stateLabelOf(vis: Vis, outcome: StopOutcome): string {
  if (outcome === 'met') return '已达标';
  if (outcome === 'breached') return '未达标';
  if (outcome === 'void') return '已停表';
  if (vis === 'paused') return '已暂停';
  if (vis === 'over') return '超时';
  if (vis === 'warn') return '临期';
  return '正常';
}

/** 绝对时刻文案：今日 HH:MM / M/D HH:MM */
function whenText(ms: number): string {
  const d = new Date(ms);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return d.toDateString() === new Date().toDateString()
    ? `今日 ${hm}`
    : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

const KIND_ICON: Record<SlaClock['kind'], unknown> = {
  whole: AimOutlined,
  first: MessageOutlined,
  node: ToolOutlined,
  callback: PhoneOutlined,
};
const KIND_NAME: Record<SlaClock['kind'], string> = {
  whole: '整单',
  first: '首响',
  node: '节点',
  callback: '回访',
};

/** 展示顺序：首响在前、整单解决在后（op-header 固定只展示这两类整单时效） */
const KIND_ORDER: Record<SlaClock['kind'], number> = {
  first: 0,
  whole: 1,
  node: 2,
  callback: 3,
};

function buildDial(c: SlaClock, i: number, wholeStartMs?: number): Dial {
  const rem = liveRemain[i] ?? c.remainSec;
  const { vis, outcome, color } = clockState(c, rem);

  let remainText: string;
  if (outcome === 'met') remainText = '已达标';
  else if (outcome === 'breached') remainText = '未达标';
  else if (outcome === 'void') remainText = '已停表';
  // 老四类挂起：显示冻结剩余，暂停态由表盘徽标标识（刷机单不停表，PRD §4.3，1021）
  else if (c.phase === 'paused') remainText = fmtShort(rem, rem < 0);
  else remainText = fmtShort(rem, vis === 'over');

  const pct = clamp(((c.totalSec - rem) / c.totalSec) * 100);
  const sweep = (pct / 100) * 360;

  // hover 浮层：大号剩/超（终态显示结果文案）+ 起算→终止
  const bigText =
    outcome === 'met' ? '已达标'
    : outcome === 'breached' ? '未达标'
    : outcome === 'void' ? '已停表'
    : `${rem < 0 ? '超' : '剩'} ${fmtLong(rem)}`;
  // 整单/首响均起算于建单：优先用整单钟起点，避免停表钟按冻结剩余回推产生漂移
  const startMs =
    c.kind === 'first' || c.kind === 'whole'
      ? wholeStartMs ?? Date.now() - (c.totalSec - rem) * 1000
      : Date.now() - (c.totalSec - rem) * 1000;
  const startText = whenText(startMs);
  // 终止时间：已停表=实际关钟（closedAt 或起算+已走时长）；在走/暂停=SLA 窗口右端
  const endText =
    c.phase === 'stopped'
      ? c.closedAt ?? whenText(startMs + (c.totalSec - rem) * 1000)
      : whenText(startMs + c.totalSec * 1000);

  return {
    clock: c,
    vis,
    outcome,
    color,
    stroke:
      outcome === 'met' ? DIAL_STROKE.normal
      : outcome === 'breached' ? DIAL_STROKE.over
      : DIAL_STROKE[vis],
    remainText,
    pct,
    sweep,
    dialText: dialLabel(c),
    stateLabel: c.phase === 'paused' && rem < 0 ? '已超时 · 已暂停' : stateLabelOf(vis, outcome),
    bigText,
    startText,
    endText,
    isPaused: c.phase === 'paused',
  };
}

/** 整单钟起算时刻（ms）：首响/整单共用（同起算于建单） */
function wholeStartMs(): number | undefined {
  const i = clocks.value.findIndex((c) => c.kind === 'whole');
  if (i < 0) return undefined;
  const c = clocks.value[i];
  return Date.now() - (c.totalSec - (liveRemain[i] ?? c.remainSec)) * 1000;
}

const dials = computed<Dial[]>(() => {
  const ws = wholeStartMs();
  return clocks.value
    .map((c, i) => ({ c, i }))
    // op-header 固定只展示「整单首响 + 整单解决」两类整单时效；节点/回访时效不在头部展示
    .filter(({ c }) => c.kind === 'first' || c.kind === 'whole')
    .sort((a, b) => KIND_ORDER[a.c.kind] - KIND_ORDER[b.c.kind])
    .map(({ c, i }) => buildDial(c, i, ws));
});

// ---- hover 浮层「时效关系」迷你时间轴（.pen meHhu）：各钟窗口段映射到整单时间轴，共享"现在"刻度 ----
const AXIS_W = 176;

interface RelationRow {
  key: string;
  name: string;
  icon: unknown;
  color: string;
  segLeft: number;
  segWidth: number;
  value: string;
}

const relationData = computed<{ rows: RelationRow[]; nowLeft: number }>(() => {
  const items = clocks.value.map((c, i) => ({ c, rem: liveRemain[i] ?? c.remainSec }));
  const whole = items.find((x) => x.c.kind === 'whole') ?? items[0];
  if (!whole) return { rows: [], nowLeft: 0 };
  const span = Math.max(whole.c.totalSec, 1);
  const wholeElapsed = whole.c.totalSec - whole.rem;
  // 关系图行序：整单 → 首响 → 节点 → 回访（.pen meHhu）
  const RELATION_ORDER: Record<SlaClock['kind'], number> = { whole: 0, first: 1, node: 2, callback: 3 };
  const rows = items
    .slice()
    .sort((a, b) => RELATION_ORDER[a.c.kind] - RELATION_ORDER[b.c.kind])
    .map(({ c, rem }) => {
      const { outcome, color } = clockState(c, rem);
      // 该钟窗口（起算→截止）映射到整单时间轴；整单/首响均起算于建单（锚左端），节点按已走时长回推
      const startRel =
        c.kind === 'whole' || c.kind === 'first' ? 0 : wholeElapsed - (c.totalSec - rem);
      const left = Math.max(0, Math.min(AXIS_W - 8, (startRel / span) * AXIS_W));
      const width = Math.max(8, Math.min(AXIS_W - left, (c.totalSec / span) * AXIS_W));
      const value =
        outcome === 'met' ? '✔达标'
        : outcome === 'breached' ? '未达标'
        : outcome === 'void' ? '已停表'
        : fmtShort(rem, rem < 0);
      return {
        key: c.label,
        name: KIND_NAME[c.kind],
        icon: KIND_ICON[c.kind],
        color,
        segLeft: left,
        segWidth: width,
        value,
      };
    });
  const nowLeft = Math.max(0, Math.min(AXIS_W - 2, (wholeElapsed / span) * AXIS_W));
  return { rows, nowLeft };
});

function durationText(sec: number): string {
  if (sec <= 0) return '0 分钟';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h ? `${h} 小时${m ? ` ${m} 分钟` : ''}` : `${m} 分钟`;
}

/** 计时明细只读取统一账本；没有来源的节点钟不再由展示层补造。 */
const detailClocks = computed<SlaClock[]>(() => clocks.value);

const clockDetailRows = computed(() => detailClocks.value.map((c) => {
  const pausedSec = c.totalPausedSec ?? 0;
  const rem = c.remainSec;
  const state = c.phase === 'stopped'
    ? (c.stopOutcome === 'breached' || rem < 0 ? '未达标' : '已达标')
    : c.phase === 'paused'
      ? (rem < 0 ? '已超时 · 已暂停' : '已暂停')
      : rem < 0 ? '超时' : rem <= c.warnSec ? '临期' : '计时中';
  return {
    key: `${c.kind}-${c.label}`,
    name: c.label,
    target: durationText(c.totalSec),
    calendar: c.calendarName ?? '日历异常',
    calendarVersion: c.calendarVersion ? `v${c.calendarVersion}` : '版本缺失',
    event: `${c.startEvent ?? (c.kind === 'node' ? '进入节点' : '工单创建')} → ${c.endEvent ?? (c.kind === 'first' ? '首次有效响应' : c.kind === 'whole' ? '工单解决' : '离开节点')}`,
    used: durationText(Math.max(0, c.totalSec - Math.max(rem, 0))),
    paused: durationText(pausedSec),
    state,
    overduePaused: c.phase === 'paused' && rem < 0,
    due: c.dueBy,
    originalDue: c.originalDueAt ?? '—',
    frozenDue: c.frozenDueAt ?? '—',
    frozenValue: c.frozenRemainingSec == null ? '—' : fmtLong(c.frozenRemainingSec),
    pausedAt: c.pausedAt ?? '—',
  };
}));

const totalPausedText = computed(() => durationText(getSlaLedger(props.detail.no)
  ? Math.floor((getSlaLedger(props.detail.no)!.holds.reduce((total, hold) => total + Math.max(0, (hold.endedAt ?? now.value) - hold.startedAt), 0)) / 1000)
  : 0));
const activePaused = computed(() => detailClocks.value.some((c) => c.phase === 'paused'));
const summaryClockState = computed(() => props.detail.status === '申请挂起中'
  ? '审批中 · 计时中'
  : activePaused.value
    ? (detailClocks.value.some((clock) => clock.remainSec < 0) ? '已超时 · 已暂停' : '已暂停')
    : '计时中');
const hold = computed(() => currentSlaHold(props.detail.no));
const plannedResumeText = computed(() => hold.value?.plannedResumeAt ? whenText(hold.value.plannedResumeAt) : '—');
const globalResumeText = computed(() => hold.value ? `${whenText(hold.value.maxResumeAt)}（本段上限）` : '—');
const effectiveResumeText = computed(() => hold.value
  ? `${whenText(hold.value.effectiveResumeAt)}（${hold.value.effectiveTrigger === 'max-hold' ? '本段上限' : '预计恢复时间'}）`
  : '—');
const resumeTask = computed(() => pendingSlaResumeTasks.value.find((task) => task.ticketNo === props.detail.no));

</script>

<template>
  <div v-if="creationSla" style="font-size:12px;color:#64748b;padding:6px 16px">
    <template v-if="creationSla.inheritedFromNo">对客时效继承自 {{ creationSla.inheritedFromNo }} · 首响已计 {{ spent(creationSla.customer.firstElapsedMs) }} · 解决已计 {{ spent(creationSla.customer.solveElapsedMs) }} · {{ creationSla.customer.responded ? '已首响' : '未首响' }}</template>
    <template v-else>对客时效自 {{ creationSla.customer.startedAt }} 起算</template>
    <span>；本单考核首响／解决自 {{ creationSla.assessment.startedAt }} 从零起算</span>
  </div>
  <div class="sla-bar">
    <div
      v-for="d in dials"
      :key="d.clock.label"
      class="sla-item"
    >
      <div class="dial" :style="{ '--dial-stroke': d.stroke }">
        <svg class="dial-svg" viewBox="0 0 36 36" aria-hidden="true">
          <!-- 表盘底 -->
          <circle cx="18" cy="18" r="17" fill="#FFFFFF" :stroke="d.stroke" stroke-width="1" />
          <!-- 外环底 -->
          <circle
            cx="18"
            cy="18"
            r="15.2"
            fill="none"
            :stroke="RING_BG"
            stroke-width="3.2"
          />
          <!-- 外环进度：从 12 点顺时针 -->
          <circle
            cx="18"
            cy="18"
            r="15.2"
            fill="none"
            :stroke="d.color"
            stroke-width="3.2"
            stroke-linecap="round"
            :stroke-dasharray="`${(d.sweep / 360) * 95.5} 95.5`"
            transform="rotate(-90 18 18)"
          />
          <!-- 刻度 12/3/6/9 -->
          <rect x="17" y="4" width="2" height="2.5" rx="0.5" fill="#9CA3AF" />
          <rect x="29.5" y="17" width="2.5" height="2" rx="0.5" fill="#9CA3AF" />
          <rect x="17" y="29.5" width="2" height="2.5" rx="0.5" fill="#9CA3AF" />
          <rect x="4" y="17" width="2.5" height="2" rx="0.5" fill="#9CA3AF" />
        </svg>
        <span class="dial-label" :style="{ color: d.color }">{{ d.dialText }}</span>
        <span v-if="d.isPaused" class="dial-pause" aria-hidden="true">
          <svg viewBox="0 0 8 8" width="8" height="8">
            <rect x="1.4" y="1" width="1.7" height="6" rx="0.5" fill="#FFFFFF" />
            <rect x="4.9" y="1" width="1.7" height="6" rx="0.5" fill="#FFFFFF" />
          </svg>
        </span>
      </div>
      <span class="sla-time" :style="{ color: d.color }">{{ d.remainText }}</span>

      <!-- hover 浮层（.pen meHhu）：钟详情 + 时效关系迷你时间轴 -->
      <div class="sla-pop">
        <div class="pop-card">
          <div class="pop-head">
            <div class="pop-head-l">
              <component :is="KIND_ICON[d.clock.kind]" :style="{ color: d.color, fontSize: '14px' }" />
              <span class="pop-name">{{ d.clock.label }}</span>
            </div>
            <span class="pop-badge" :style="{ color: d.color, background: `${d.color}1F` }">{{ d.stateLabel }}</span>
          </div>
          <div class="pop-big" :style="{ color: d.color }">{{ d.bigText }}</div>
          <div v-if="startText" class="pop-range">{{ startText }}</div>
          <div v-else class="pop-range">起算 {{ d.startText }}&ensp;→&ensp;终止 {{ d.endText }}</div>
          <div class="pop-divider" />
          <div class="pop-rel-label">时效关系（节点 ⊂ 整单）</div>
          <div v-for="r in relationData.rows" :key="r.key" class="pop-row">
            <div class="pop-row-label">
              <component :is="r.icon" :style="{ color: r.color, fontSize: '11px' }" />
              <span>{{ r.name }}</span>
            </div>
            <div class="pop-axis">
              <div class="axis-track" />
              <div class="axis-seg" :style="{ left: `${r.segLeft}px`, width: `${r.segWidth}px`, background: r.color }" />
              <div class="axis-now" :style="{ left: `${relationData.nowLeft}px` }" />
            </div>
            <span class="pop-row-val" :style="{ color: r.color }">{{ r.value }}</span>
          </div>
        </div>
      </div>
    </div>

    <button class="ledger-toggle" type="button" title="SLA 计时明细" :aria-expanded="detailOpen" @click="detailOpen = !detailOpen">
      <ClockCircleOutlined />
    </button>
    <div v-if="detailOpen" class="ledger-pop">
      <div class="ledger-card">
        <div class="ledger-head">
          <div>
            <strong>SLA 计时明细</strong>
            <span>持久化交互原型 · 正式环境需接审批、账本与调度服务</span>
          </div>
          <button type="button" aria-label="关闭" @click="detailOpen = false">×</button>
        </div>
        <a-alert v-if="ledgerError" type="error" show-icon class="ledger-error">
          <template #message>{{ ledgerError }}</template>
          <template #action><a-button size="small" @click="retryLedger">重试</a-button></template>
        </a-alert>
        <div class="ledger-summary">
          <div><span>当前钟</span><strong>{{ summaryClockState }}</strong></div>
          <div><span>累计暂停</span><strong>{{ totalPausedText }}</strong></div>
          <div><span>预计恢复</span><strong>{{ effectiveResumeText }}</strong></div>
          <div><span>本段独立上限</span><strong>{{ globalResumeText }}</strong></div>
          <div><span>恢复任务</span><strong>{{ resumeTask ? `${resumeTask.status} · ${resumeTask.attempts} 次` : '—' }}</strong></div>
        </div>
        <div class="ledger-rule">审批中不停表；审批通过后冻结全部活跃整单钟与节点钟。每段上限独立，恢复后按各钟保存的日历版本快照重排截止。</div>
        <div class="ledger-table-wrap">
          <table class="ledger-table">
            <thead><tr><th>计时目标</th><th>目标 / 日历版本</th><th>起止事件</th><th>冻结明细</th><th>状态 / 截止</th></tr></thead>
            <tbody>
              <tr v-for="row in clockDetailRows" :key="row.key" :class="{ 'ledger-row--over': row.overduePaused }">
                <td>{{ row.name }}</td>
                <td>{{ row.target }}<small>{{ row.calendar }} · {{ row.calendarVersion }}</small></td>
                <td>{{ row.event }}</td>
                <td>{{ row.frozenValue }}<small>停表 {{ row.pausedAt }}</small></td>
                <td><strong>{{ row.state }}</strong><small>当前 {{ row.due }}</small><small>原截止 {{ row.originalDue }}</small><small v-if="row.frozenDue !== '—'">冻结截止 {{ row.frozenDue }}</small></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="clockDetailRows.some((r) => r.overduePaused)" class="ledger-anomaly">该钟在挂起前已超时：保留超时事实与负值，仅暂停后续计时，不重复触发超时事件。</div>
        <div v-if="!clockDetailRows.length" class="ledger-empty">
          {{ ledgerError ? 'SLA 时钟数据暂不可用，请修复错误后重试。' : '未命中节点 SLA 策略，暂无节点计时明细；整单钟不受节点策略影响。' }}
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sla-bar {
  position: relative;
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 12px;
  width: auto;
  max-width: 280px;
  box-sizing: border-box;
}
.ledger-toggle { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; flex: none; padding: 0; border: 1px solid #d9d9d9; border-radius: 4px; color: #64748b; background: #fff; cursor: pointer; }
.ledger-toggle:hover { color: #1677ff; border-color: #91caff; background: #e6f4ff; }
.ledger-pop { position: fixed; top: 128px; right: 24px; z-index: 1000; }
.ledger-card { width: min(760px, calc(100vw - 48px)); max-height: calc(100vh - 170px); overflow: auto; padding: 14px; background: #fff; border: 1px solid #e5e7eb; border-radius: 6px; box-shadow: 0 10px 28px rgba(15, 23, 42, .18); }
.ledger-head { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 10px; }
.ledger-head > div { display: flex; flex-direction: column; gap: 2px; }
.ledger-head strong { color: #111827; font-size: 14px; }
.ledger-head span { color: #ad6800; font-size: 11px; }
.ledger-head button { border: 0; background: transparent; color: #9ca3af; font-size: 20px; line-height: 1; cursor: pointer; }
.ledger-demo-switch { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; color: #64748b; font-size: 11px; }
.ledger-error { margin-bottom: 10px; }
@media (max-width: 640px) {
  .ledger-pop { inset: 88px 8px auto; }
  .ledger-card { width: calc(100vw - 16px); max-height: calc(100vh - 104px); padding: 10px; }
  .ledger-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ledger-table { min-width: 660px; }
}
.ledger-summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 8px; }
.ledger-summary > div { display: flex; flex-direction: column; gap: 3px; padding: 8px 10px; background: #f8fafc; border-radius: 4px; }
.ledger-summary span { color: #64748b; font-size: 11px; }
.ledger-summary strong { color: #111827; font-size: 12px; font-weight: 600; }
.ledger-rule { margin-bottom: 8px; padding: 7px 9px; color: #1e40af; background: #eff6ff; border-left: 3px solid #60a5fa; font-size: 11px; }
.ledger-table-wrap { overflow-x: auto; }
.ledger-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 11px; }
.ledger-table th { padding: 6px 7px; color: #64748b; background: #f8fafc; text-align: left; font-weight: 600; }
.ledger-table td { padding: 7px; color: #374151; border-top: 1px solid #eef2f7; vertical-align: top; }
.ledger-table td:nth-child(1) { width: 18%; font-weight: 600; }
.ledger-table td:nth-child(2) { width: 20%; }
.ledger-table td:nth-child(3) { width: 23%; }
.ledger-table td:nth-child(4) { width: 17%; }
.ledger-table td:nth-child(5) { width: 22%; }
.ledger-table small { display: block; margin-top: 2px; color: #94a3b8; font-size: 10px; }
.ledger-row--over td { background: #fef2f2; }
.ledger-row--over td:last-child strong { color: #dc2626; }
.ledger-anomaly { margin-top: 8px; padding: 7px 9px; color: #b91c1c; background: #fef2f2; border: 1px solid #fecaca; border-radius: 4px; font-size: 11px; }
.ledger-empty { padding: 24px; color: #9ca3af; text-align: center; font-size: 12px; }
.sla-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  cursor: default;
}

/* ---- hover 浮层（.pen meHhu） ---- */
.sla-pop {
  position: absolute;
  top: 100%;
  right: -12px;
  padding-top: 10px; /* 悬停桥接区，避免移向浮层时 hover 断开 */
  display: none;
  z-index: 80;
}
.sla-item:hover .sla-pop {
  display: block;
}
.pop-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 320px;
  padding: 14px;
  box-sizing: border-box;
  background: #ffffff;
  border: 1px solid #e5e7eb;
  border-radius: 10px;
  box-shadow: 0 6px 18px -4px rgba(15, 23, 42, 0.15);
  cursor: default;
}
.pop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.pop-head-l {
  display: flex;
  align-items: center;
  gap: 6px;
}
.pop-name {
  font-size: 13px;
  font-weight: 700;
  color: #374151;
}
.pop-badge {
  font-size: 10px;
  font-weight: 700;
  padding: 1px 7px;
  border-radius: 999px;
  white-space: nowrap;
}
.pop-big {
  font-size: 20px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
}
.pop-range {
  font-size: 11px;
  color: #6b7280;
}
.pop-divider {
  height: 1px;
  background: #eef0f2;
}
.pop-rel-label {
  font-size: 10px;
  font-weight: 700;
  color: #9ca3af;
}
.pop-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.pop-row-label {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 58px;
  flex: none;
  font-size: 10px;
  font-weight: 600;
  color: #6b7280;
}
.pop-axis {
  position: relative;
  width: 176px;
  height: 16px;
  flex: none;
}
.axis-track {
  position: absolute;
  top: 6px;
  left: 0;
  width: 176px;
  height: 4px;
  border-radius: 2px;
  background: #edf0f2;
}
.axis-seg {
  position: absolute;
  top: 5px;
  height: 6px;
  border-radius: 3px;
}
.axis-now {
  position: absolute;
  top: 0;
  width: 2px;
  height: 16px;
  border-radius: 1px;
  background: #94a3b8;
}
.pop-row-val {
  width: 52px;
  flex: none;
  text-align: right;
  font-size: 10px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dial {
  position: relative;
  width: 36px;
  height: 36px;
  flex: none;
}
.dial-svg {
  display: block;
  width: 36px;
  height: 36px;
}
.dial-label {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 9px;
  font-weight: 700;
  line-height: 1;
  pointer-events: none;
}
.dial-pause {
  position: absolute;
  top: -2px;
  right: -2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #6b7280;
  border: 1.5px solid #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
}
.sla-time {
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  line-height: 1.2;
}
</style>
