<script setup lang="ts">
import { reactive, computed, ref, watch, onMounted, onUnmounted } from 'vue';
import {
  AimOutlined,
  ExclamationCircleOutlined,
  MessageOutlined,
  PhoneOutlined,
  ToolOutlined,
} from '@ant-design/icons-vue';
import { TICKETS } from '@/mock/tickets';
import { creationRevision } from '@/stores/creationLedger';
import type { TicketDetailMeta, SlaClock } from '@/mock/ticketDetail';
import { flashSlaClocks, type SlaClockSource } from '@/views/tickets/utils/slaClock';
import {
  ensureSlaLedger,
  activeSlaPauseCompensation,
  currentSlaHold,
  slaLedgerLoadError,
  slaLedgerPersistError,
  slaLedgerReadErrorOf,
  slaLedgerRuntimeError,
  slaReadings,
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
const slaAnomaly = computed(() => activeSlaPauseCompensation(props.detail.no));

function retryLedger(): void {
  ensureSlaLedger(props.detail);
  slaReadings(props.detail.no, Date.now());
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
  sweep: number;
  dialText: string;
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
/** 展示顺序：首响在前、整单解决在后（op-header 固定只展示这两类整单时效） */
const KIND_ORDER: Record<SlaClock['kind'], number> = {
  first: 0,
  whole: 1,
  node: 2,
  callback: 3,
};

function buildDial(c: SlaClock, i: number): Dial {
  const rem = liveRemain[i] ?? c.remainSec;
  const { vis, outcome, color } = clockState(c, rem);

  let remainText: string;
  if (outcome === 'met') remainText = '已达标';
  else if (outcome === 'breached') remainText = '未达标';
  else if (outcome === 'void') remainText = '已终止';
  // 老四类挂起：显示冻结剩余，暂停态由表盘徽标标识（刷机单不停表，PRD §4.3，1021）
  else if (c.phase === 'paused') remainText = fmtShort(rem, rem < 0);
  else remainText = fmtShort(rem, vis === 'over');

  const pct = clamp(((c.totalSec - rem) / c.totalSec) * 100);
  const sweep = (pct / 100) * 360;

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
    sweep,
    dialText: dialLabel(c),
    isPaused: c.phase === 'paused',
  };
}

const dials = computed<Dial[]>(() => {
  return clocks.value
    .map((c, i) => ({ c, i }))
    // op-header 固定只展示「整单首响 + 整单解决」两类整单时效；节点/回访时效不在头部展示
    .filter(({ c }) => c.kind === 'first' || c.kind === 'whole')
    .sort((a, b) => KIND_ORDER[a.c.kind] - KIND_ORDER[b.c.kind])
    .map(({ c, i }) => buildDial(c, i));
});

function durationText(sec: number): string {
  if (sec <= 0) return '0 分钟';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h ? `${h} 小时${m ? ` ${m} 分钟` : ''}` : `${m} 分钟`;
}

/** 计时明细只读取统一账本；没有来源的节点钟不再由展示层补造。 */
const detailClocks = computed<SlaClock[]>(() => clocks.value);

const activePaused = computed(() => detailClocks.value.some((c) => c.phase === 'paused'));
const pauseScene = computed(() => currentSlaHold(props.detail.no)?.sceneLabel ?? '工单挂起');
const pausedAt = computed(() => detailClocks.value.find((clock) => clock.phase === 'paused')?.pausedAt
  ?? ticketRow.value?.suspendedAt
  ?? ticketRow.value?.updatedAt
  ?? '—');

const clockDetailRows = computed(() => detailClocks.value
  .slice()
  .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind])
  .map((c) => {
    const index = clocks.value.indexOf(c);
    const rem = liveRemain[index] ?? c.remainSec;
    const { vis, outcome, color } = clockState(c, rem);
    const target = `目标 ${durationText(c.totalSec)}`;
    if (c.phase === 'stopped') {
      const terminated = outcome === 'void';
      const passed = outcome === 'met';
      return {
        key: `${c.kind}-${c.label}`,
        name: c.kind === 'first' ? '首次响应' : c.label,
        icon: KIND_ICON[c.kind],
        state: terminated ? '已终止' : `已关闭 · ${passed ? '达标' : '未达标'}`,
        result: terminated ? '不计达标结果' : `有效用时 ${durationText(Math.max(0, c.totalSec - rem))}`,
        meta: `${target} · ${c.closedAt ? `${terminated ? '终止' : '完成'}于 ${c.closedAt}` : terminated ? '已终止' : '已完成'}`,
        color,
        tone: terminated ? 'stopped' : passed ? 'normal' : 'over',
      };
    }
    if (c.phase === 'paused') {
      const overdue = rem < 0;
      const warning = !overdue && rem <= c.warnSec;
      return {
        key: `${c.kind}-${c.label}`,
        name: c.kind === 'first' ? '首次响应' : c.label,
        icon: KIND_ICON[c.kind],
        state: `已暂停 · ${overdue ? '超时' : warning ? '临期' : '正常'}`,
        result: overdue ? `已超时 ${durationText(Math.abs(rem))}` : `冻结剩余 ${durationText(rem)}`,
        meta: overdue ? `${target} · 暂停前已经超时` : target,
        color,
        tone: overdue ? 'over' : 'paused',
      };
    }
    const overdue = rem < 0;
    const warning = !overdue && rem <= c.warnSec;
    return {
      key: `${c.kind}-${c.label}`,
      name: c.kind === 'first' ? '首次响应' : c.label,
      icon: KIND_ICON[c.kind],
      state: `计时中 · ${overdue ? '超时' : warning ? '临期' : '正常'}`,
      result: overdue ? `已超时 ${durationText(Math.abs(rem))}` : `剩余 ${durationText(rem)}`,
      meta: `${target} · 截止 ${c.dueBy}`,
      color,
      tone: vis,
    };
  }));

</script>

<template>
  <div v-if="creationSla" style="font-size:12px;color:#64748b;padding:6px 16px">
    <template v-if="creationSla.inheritedFromNo">对客时效继承自 {{ creationSla.inheritedFromNo }} · 首响已计 {{ spent(creationSla.customer.firstElapsedMs) }} · 解决已计 {{ spent(creationSla.customer.solveElapsedMs) }} · {{ creationSla.customer.responded ? '已首响' : '未首响' }}</template>
    <template v-else>对客时效自 {{ creationSla.customer.startedAt }} 起算</template>
    <span>；本单考核首响／解决自 {{ creationSla.assessment.startedAt }} 从零起算</span>
  </div>
  <a-popover
    v-model:open="detailOpen"
    placement="bottomRight"
    trigger="hover"
    :mouse-enter-delay="0.15"
    :mouse-leave-delay="0.15"
    overlay-class-name="sla-detail-overlay"
  >
    <template #content>
      <div class="ledger-card">
        <div class="ledger-head">
          <strong>SLA时效</strong>
        </div>
        <a-alert v-if="ledgerError" type="error" show-icon class="ledger-error">
          <template #message>{{ ledgerError }}</template>
          <template v-if="!slaAnomaly" #action><a-button size="small" @click="retryLedger">重试</a-button></template>
        </a-alert>
        <section v-if="slaAnomaly" class="sla-anomaly-detail">
          <div class="sla-anomaly-title"><ExclamationCircleOutlined />SLA状态异常</div>
          <div class="sla-anomaly-values">
            <div><span>动态时间</span><strong>—</strong></div>
            <div><span>截止时间</span><strong>—</strong></div>
          </div>
          <p>{{ slaAnomaly.status === 'technical-exception' ? '系统补偿多次失败，已进入技术异常监控。' : '业务操作已完成，系统正在自动补偿 SLA 计时。' }}</p>
        </section>
        <div v-else class="clock-detail-list">
          <section v-for="row in clockDetailRows" :key="row.key" class="clock-detail-row">
            <div class="clock-detail-top">
              <span class="clock-detail-name">
                <component :is="row.icon" />
                {{ row.name }}
              </span>
              <span class="clock-detail-state" :style="{ color: row.color, background: `${row.color}14` }">{{ row.state }}</span>
            </div>
            <strong class="clock-detail-result" :style="{ color: row.color }">{{ row.result }}</strong>
            <span class="clock-detail-meta">{{ row.meta }}</span>
          </section>
        </div>
        <div v-if="activePaused" class="pause-context">
          <div><span>暂停场景</span><strong>{{ pauseScene }}</strong></div>
          <div><span>暂停时间</span><strong>{{ pausedAt }}</strong></div>
        </div>
        <div v-if="activePaused" class="pause-note">已关闭时钟保持原结果；退出“{{ pauseScene }}”后，活跃时钟从冻结时间继续计时。</div>
        <div v-if="!slaAnomaly && !clockDetailRows.length" class="ledger-empty">
          {{ ledgerError ? 'SLA 时钟数据暂不可用，请重试。' : '暂无 SLA 计时明细' }}
        </div>
      </div>
    </template>
      <button class="sla-bar" type="button" :aria-expanded="detailOpen" aria-label="SLA 计时明细">
        <span v-if="slaAnomaly" class="sla-anomaly-chip"><ExclamationCircleOutlined />SLA状态异常</span>
        <span v-for="d in slaAnomaly ? [] : dials" :key="d.clock.label" class="sla-item">
          <span class="dial" :style="{ '--dial-stroke': d.stroke }">
            <svg class="dial-svg" viewBox="0 0 36 36" aria-hidden="true">
              <circle cx="18" cy="18" r="17" fill="#FFFFFF" :stroke="d.stroke" stroke-width="1" />
              <circle cx="18" cy="18" r="15.2" fill="none" :stroke="RING_BG" stroke-width="3.2" />
              <circle cx="18" cy="18" r="15.2" fill="none" :stroke="d.color" stroke-width="3.2" stroke-linecap="round" :stroke-dasharray="`${(d.sweep / 360) * 95.5} 95.5`" transform="rotate(-90 18 18)" />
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
          </span>
          <span class="sla-time" :style="{ color: d.color }">{{ d.remainText }}</span>
        </span>
      </button>
  </a-popover>
</template>

<style scoped>
.sla-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  width: auto;
  max-width: 260px;
  padding: 3px 5px;
  box-sizing: border-box;
  border: 0;
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
  font-family: inherit;
  letter-spacing: 0;
}
.sla-bar:hover { background: #f5f7fa; }
.sla-bar:focus-visible { outline: 2px solid #1677ff; outline-offset: 2px; }
.sla-anomaly-chip { display: inline-flex; align-items: center; gap: 5px; padding: 4px 8px; border-radius: 4px; background: #fff1f0; color: #cf1322; font-size: 12px; font-weight: 600; white-space: nowrap; }
:global(.sla-detail-overlay .ant-popover-inner) { padding: 0; border-radius: 6px; }
.ledger-card { width: 420px; max-height: min(620px, calc(100vh - 140px)); overflow: auto; padding: 14px 16px; box-sizing: border-box; }
.ledger-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
.ledger-head strong { color: #111827; font-size: 14px; }
.ledger-error { margin-bottom: 10px; }
.sla-anomaly-detail { padding: 12px; border: 1px solid #ffccc7; border-radius: 4px; background: #fff7f6; }
.sla-anomaly-title { display: flex; align-items: center; gap: 6px; color: #cf1322; font-size: 14px; font-weight: 600; }
.sla-anomaly-values { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 12px; }
.sla-anomaly-values > div { display: flex; justify-content: space-between; padding: 8px 10px; border-radius: 4px; background: #fff; color: #64748b; font-size: 12px; }
.sla-anomaly-values strong { color: #111827; }
.sla-anomaly-detail p { margin: 10px 0 0; color: #64748b; font-size: 12px; line-height: 1.6; }
.clock-detail-list { border-top: 1px solid #eef2f7; }
.clock-detail-row { display: flex; flex-direction: column; gap: 5px; padding: 12px 0; border-bottom: 1px solid #eef2f7; }
.clock-detail-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.clock-detail-name { display: inline-flex; align-items: center; gap: 6px; color: #374151; font-size: 13px; font-weight: 600; }
.clock-detail-name :deep(.anticon) { color: #64748b; font-size: 13px; }
.clock-detail-state { flex: none; padding: 2px 7px; border-radius: 999px; font-size: 11px; font-weight: 600; white-space: nowrap; }
.clock-detail-result { font-size: 16px; line-height: 1.35; font-variant-numeric: tabular-nums; }
.clock-detail-meta { color: #64748b; font-size: 11px; line-height: 1.5; }
.pause-context { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 12px; }
.pause-context > div { display: flex; flex-direction: column; gap: 3px; min-width: 0; padding: 9px 10px; border-radius: 4px; background: #f8fafc; }
.pause-context span { color: #64748b; font-size: 11px; }
.pause-context strong { overflow: hidden; color: #111827; font-size: 12px; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.pause-note { margin-top: 8px; padding: 8px 10px; border-left: 3px solid #9ca3af; background: #f8fafc; color: #64748b; font-size: 11px; line-height: 1.6; }
.ledger-empty { padding: 24px; color: #9ca3af; text-align: center; font-size: 12px; }
.sla-item {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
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
@media (max-width: 640px) {
  .ledger-card { width: min(380px, calc(100vw - 24px)); max-height: calc(100vh - 110px); padding: 12px; }
  .pause-context { grid-template-columns: 1fr; }
}
</style>
