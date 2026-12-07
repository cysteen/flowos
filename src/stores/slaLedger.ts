import { computed, reactive, ref } from 'vue';
import dayjs from 'dayjs';
import type { SlaClock, TicketDetailMeta } from '@/mock/ticketDetail';
import type { Ticket } from '@/views/tickets/types/ticket';
import type { TimelineEntry } from '@/views/tickets/types/ticketDetail';
import {
  readSlaPauseScenes,
  LEGACY_SLA_PAUSE_SCENES as SLA_PAUSE_SCENES,
  slaPauseSceneForStatus,
  type SlaPauseScene,
} from '@/config/slaTimingAdjustments';
import {
  calendarById,
  calendarIdOf,
  calendarSnapshot,
  registerCalendarReferenceSource,
  type SlaCalendarSnapshot,
} from '@/config/slaCalendars';
import {
  closeSlaClockStates,
  completeSlaPauseCompensation,
  createSlaPauseCompensationScheduler,
  createSlaPauseCompensation,
  executeSlaPauseCompensationGuard,
  failSlaPauseCompensation,
  freezeSlaClockAtEvent,
  isTerminalSlaStatus,
  markSlaEventProcessed,
  planSlaSceneTransition,
  recordSlaAnomaly,
  selectSlaClockClosures,
  stableSlaEventId,
  type SlaPauseCompensationState,
} from './slaLedgerState';

const RUNTIME_STORAGE_KEY = 'flowos-sla-runtime:v2';
const LEGACY_LEDGER_KEY = 'flowos-sla-ledger:v1';
const SLA_SCENE_BY_VALUE = Object.fromEntries(
  SLA_PAUSE_SCENES.map((scene) => [scene.value, scene]),
) as Record<SlaPauseScene, typeof SLA_PAUSE_SCENES[number]>;

export const slaLedgerRevision = ref(0);
export const slaLedgerPersistError = ref('');
export const slaLedgerRuntimeError = ref('');
export const slaLedgerLoadError = ref('');
const slaLedgerReadErrors = reactive<Record<string, string>>({});

export function slaLedgerReadErrorOf(ticketNo: string): string {
  return slaLedgerReadErrors[ticketNo] ?? '';
}

function setSlaLedgerReadError(ticketNo: string, error: string): void {
  slaLedgerReadErrors[ticketNo] = error;
}

function clearSlaLedgerReadError(ticketNo: string): void {
  delete slaLedgerReadErrors[ticketNo];
}

// The ledger must not import the static ticket repository: ticket types themselves
// depend on SLA utilities, so a top-level repository import creates an ESM cycle on
// direct page loads. The operation module registers the initialized rows explicitly.
let registeredTicketRows: Ticket[] = [];

export function registerSlaTicketRows(rows: Ticket[]): void {
  registeredTicketRows = rows;
  syncAllTicketRowsFromLedgers();
}

export type SlaResumeCause = 'manual' | 'scene-exit' | 'config-disabled' | 'customer-contact' | 'ticket-closed';

export interface SlaAnomalyEvent {
  id: string;
  eventId: string;
  at: number;
  previousStatus: string;
  nextStatus: string;
  reason: string;
}

export interface SlaClockLedger {
  id: string;
  label: string;
  kind: SlaClock['kind'];
  phase: SlaClock['phase'];
  totalMs: number;
  warnMs: number;
  calendarId: string;
  calendarVersion: number;
  calendarSnapshot?: SlaCalendarSnapshot;
  anchorAt: number;
  remainingAtAnchorMs: number;
  totalPausedMs: number;
  startEvent: string;
  endEvent: string;
  originalDueAt?: number;
  frozenAt?: number;
  frozenRemainingMs?: number;
  frozenDueAt?: number;
  closedAt?: number;
  stopOutcome?: SlaClock['stopOutcome'];
  breachedAt?: number;
}

export interface SlaHoldPeriod {
  id: string;
  startedAt: number;
  scene: SlaPauseScene;
  sceneLabel: string;
  endedAt?: number;
  resumeCause?: SlaResumeCause;
  sourceId: string;
  previousNodeStatus?: string;
}

export interface TicketSlaLedger {
  ticketNo: string;
  clocks: SlaClockLedger[];
  holds: SlaHoldPeriod[];
  createdAt: number;
  updatedAt: number;
  revision: number;
  processedEventIds: string[];
  anomalies: SlaAnomalyEvent[];
}

export interface SlaClockReading extends SlaClockLedger {
  remainingMs: number;
  dueAt?: number;
}

export interface SlaOperationResult {
  ok: boolean;
  code:
    | 'paused' | 'resumed' | 'closed' | 'invalid-event' | 'already-paused' | 'already-running'
    | 'compensation-pending' | 'technical-exception'
    | 'missing-ledger' | 'calendar-error' | 'persist-failed';
  ledger?: TicketSlaLedger;
  hold?: SlaHoldPeriod;
  affectedClocks?: number;
}

interface RuntimeStore {
  ledgers: Record<string, TicketSlaLedger>;
  pauseCompensations: Record<string, SlaPauseCompensationState>;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function normalizeClock(clock: Partial<SlaClockLedger>): SlaClockLedger {
  const snapshot = clock.calendarSnapshot ?? (clock.calendarId ? calendarSnapshot(clock.calendarId) : undefined);
  return {
    id: String(clock.id ?? ''),
    label: String(clock.label ?? 'SLA 时钟'),
    kind: clock.kind ?? 'whole',
    phase: clock.phase ?? 'running',
    totalMs: Number(clock.totalMs) || 0,
    warnMs: Number(clock.warnMs) || 0,
    calendarId: String(clock.calendarId ?? snapshot?.id ?? ''),
    calendarVersion: Number(clock.calendarVersion) || snapshot?.version || 0,
    calendarSnapshot: snapshot,
    anchorAt: Number(clock.anchorAt) || Date.now(),
    remainingAtAnchorMs: Number(clock.remainingAtAnchorMs) || 0,
    totalPausedMs: Number(clock.totalPausedMs) || 0,
    startEvent: String(clock.startEvent ?? '工单创建'),
    endEvent: String(clock.endEvent ?? '工单解决'),
    originalDueAt: clock.originalDueAt,
    frozenAt: clock.frozenAt,
    frozenRemainingMs: clock.frozenRemainingMs,
    frozenDueAt: clock.frozenDueAt,
    closedAt: clock.closedAt,
    stopOutcome: clock.stopOutcome,
    breachedAt: clock.breachedAt,
  };
}

function normalizeLedger(ledger: TicketSlaLedger): TicketSlaLedger {
  const normalized: TicketSlaLedger = {
    ...ledger,
    clocks: (ledger.clocks ?? []).map(normalizeClock),
    holds: (ledger.holds ?? []).map((legacy) => {
      const hold = legacy as SlaHoldPeriod & { approvalId?: string };
      const scene = hold.scene ?? 'hold';
      return {
        id: hold.id,
        startedAt: Number(hold.startedAt),
        scene,
        sceneLabel: hold.sceneLabel ?? SLA_SCENE_BY_VALUE[scene].label,
        endedAt: hold.endedAt,
        resumeCause: hold.resumeCause,
        sourceId: hold.sourceId ?? hold.approvalId ?? hold.id,
        previousNodeStatus: hold.previousNodeStatus,
      };
    }),
    revision: Number(ledger.revision) || 1,
    processedEventIds: [...(ledger.processedEventIds ?? [])],
    anomalies: [...(ledger.anomalies ?? [])],
  };
  if (!normalized.holds.some((hold) => hold.endedAt == null)) {
    normalized.clocks.forEach((clock) => {
      if (clock.phase !== 'paused') return;
      clock.phase = 'running';
      delete clock.frozenAt;
      delete clock.frozenRemainingMs;
      delete clock.frozenDueAt;
    });
  }
  return normalized;
}

function loadRuntime(): RuntimeStore {
  try {
    const raw = localStorage.getItem(RUNTIME_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as RuntimeStore;
      return {
        ledgers: Object.fromEntries(Object.entries(parsed.ledgers ?? {}).map(([key, ledger]) => [key, normalizeLedger(ledger)])),
        pauseCompensations: parsed.pauseCompensations ?? {},
      };
    }
    const legacyRaw = localStorage.getItem(LEGACY_LEDGER_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as Record<string, TicketSlaLedger>;
      return {
        ledgers: Object.fromEntries(Object.entries(legacy).map(([key, ledger]) => [key, normalizeLedger(ledger)])),
        pauseCompensations: {},
      };
    }
  } catch {
    slaLedgerLoadError.value = 'SLA 运行账本读取失败，已停止计算；请修复存储后重试加载';
  }
  return { ledgers: {}, pauseCompensations: {} };
}

const initialRuntime = loadRuntime();
const ledgers = reactive<Record<string, TicketSlaLedger>>(initialRuntime.ledgers);
export const slaPauseCompensations = reactive<Record<string, SlaPauseCompensationState>>(
  initialRuntime.pauseCompensations,
);
export const slaTechnicalExceptions = computed(() => Object.values(slaPauseCompensations)
  .filter((record) => record.status === 'technical-exception'));

function persistRuntime(): boolean {
  try {
    localStorage.setItem(RUNTIME_STORAGE_KEY, JSON.stringify({ ledgers, pauseCompensations: slaPauseCompensations }));
    slaLedgerPersistError.value = '';
    slaLedgerRevision.value += 1;
    return true;
  } catch {
    slaLedgerPersistError.value = 'SLA 运行账本保存失败，请重试';
    return false;
  }
}

function hmToMinute(value: string): number {
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
}

function dayIndex(date: Date): number {
  return date.getDay() === 0 ? 6 : date.getDay() - 1;
}

function intervalsFor(date: Date, calendar: SlaCalendarSnapshot): Array<[number, number]> {
  if (calendar.is724) {
    const start = new Date(date); start.setHours(0, 0, 0, 0);
    const end = new Date(start); end.setDate(end.getDate() + 1);
    return [[start.getTime(), end.getTime()]];
  }
  const dateKey = dayjs(date).format('YYYY-MM-DD');
  if (calendar.closedDates.includes(dateKey)) return [];
  const day = calendar.workDays[dayIndex(date)];
  if ((!day?.on && !calendar.workingDates.includes(dateKey)) || !day) return [];
  const base = new Date(date); base.setHours(0, 0, 0, 0);
  const toMs = (hm: string) => base.getTime() + hmToMinute(hm) * 60_000;
  return ([[toMs(day.amStart), toMs(day.amEnd)], [toMs(day.pmStart), toMs(day.pmEnd)]] as Array<[number, number]>)
    .filter(([start, end]) => end > start);
}

function requireSnapshot(clock: Pick<SlaClockLedger, 'calendarSnapshot' | 'calendarId' | 'calendarVersion'>): SlaCalendarSnapshot {
  const snapshot = clock.calendarSnapshot;
  if (!snapshot || !clock.calendarId || snapshot.id !== clock.calendarId || snapshot.version !== clock.calendarVersion) {
    throw new Error('SLA_CALENDAR_SNAPSHOT_MISSING');
  }
  return snapshot;
}

function elapsedWithSnapshot(from: number, to: number, calendar: SlaCalendarSnapshot): number {
  if (to <= from) return 0;
  let cursor = new Date(from); cursor.setHours(0, 0, 0, 0);
  let elapsed = 0;
  while (cursor.getTime() < to) {
    intervalsFor(cursor, calendar).forEach(([start, end]) => {
      elapsed += Math.max(0, Math.min(to, end) - Math.max(from, start));
    });
    cursor.setDate(cursor.getDate() + 1);
  }
  return elapsed;
}

function addWithSnapshot(from: number, durationMs: number, calendar: SlaCalendarSnapshot): number {
  if (durationMs <= 0) return from;
  let cursor = from;
  let remaining = durationMs;
  for (let guard = 0; guard < 3700; guard += 1) {
    const date = new Date(cursor);
    for (const [start, end] of intervalsFor(date, calendar)) {
      if (end <= cursor) continue;
      const slotStart = Math.max(start, cursor);
      const available = end - slotStart;
      if (remaining <= available) return slotStart + remaining;
      remaining -= available;
      cursor = end;
    }
    const next = new Date(date); next.setDate(next.getDate() + 1); next.setHours(0, 0, 0, 0);
    cursor = next.getTime();
  }
  throw new Error('SLA_CALENDAR_CALCULATION_FAILED');
}

function subtractWithSnapshot(from: number, durationMs: number, calendar: SlaCalendarSnapshot): number {
  if (durationMs <= 0) return from;
  let cursor = from;
  let remaining = durationMs;
  for (let guard = 0; guard < 3700; guard += 1) {
    const date = new Date(cursor);
    const slots = intervalsFor(date, calendar).slice().reverse();
    for (const [start, end] of slots) {
      if (start >= cursor) continue;
      const slotEnd = Math.min(end, cursor);
      const available = slotEnd - start;
      if (remaining <= available) return slotEnd - remaining;
      remaining -= available;
      cursor = start;
    }
    const previous = new Date(date); previous.setDate(previous.getDate() - 1); previous.setHours(23, 59, 59, 999);
    cursor = previous.getTime();
  }
  throw new Error('SLA_CALENDAR_CALCULATION_FAILED');
}

export function workingElapsedMs(from: number, to: number, calendarId: string): number {
  const snapshot = calendarSnapshot(calendarId);
  if (!snapshot) throw new Error('SLA_CALENDAR_NOT_FOUND');
  return elapsedWithSnapshot(from, to, snapshot);
}

export function addWorkingMs(from: number, durationMs: number, calendarId: string): number {
  const snapshot = calendarSnapshot(calendarId);
  if (!snapshot) throw new Error('SLA_CALENDAR_NOT_FOUND');
  return addWithSnapshot(from, durationMs, snapshot);
}

function clockReading(clock: SlaClockLedger, now: number): SlaClockReading {
  const snapshot = requireSnapshot(clock);
  const elapsed = clock.phase === 'running' ? elapsedWithSnapshot(clock.anchorAt, now, snapshot) : 0;
  const remainingMs = clock.remainingAtAnchorMs - elapsed;
  const breachedAt = clock.breachedAt ?? (remainingMs < 0
    ? subtractWithSnapshot(now, Math.abs(remainingMs), snapshot)
    : undefined);
  return {
    ...clock,
    remainingMs,
    breachedAt,
    dueAt: clock.phase === 'running'
      ? (remainingMs >= 0 ? addWithSnapshot(now, remainingMs, snapshot) : breachedAt)
      : clock.frozenDueAt,
  };
}

function materialize(clock: SlaClockLedger, now: number): void {
  const reading = clockReading(clock, now);
  clock.remainingAtAnchorMs = reading.remainingMs;
  clock.anchorAt = now;
  if (!clock.breachedAt && reading.breachedAt) clock.breachedAt = reading.breachedAt;
}

function activeHold(ledger: TicketSlaLedger): SlaHoldPeriod | undefined {
  return ledger.holds.find((hold) => hold.endedAt == null);
}

export function usedHoldMs(ledger: TicketSlaLedger, now = Date.now()): number {
  return ledger.holds.reduce((total, hold) => total + Math.max(0, (hold.endedAt ?? now) - hold.startedAt), 0);
}

export function getSlaLedger(ticketNo: string): TicketSlaLedger | undefined {
  void slaLedgerRevision.value;
  return ledgers[ticketNo];
}

export function currentSlaHold(ticketNo: string): SlaHoldPeriod | undefined {
  const ledger = getSlaLedger(ticketNo);
  return ledger ? activeHold(ledger) : undefined;
}

export function activeSlaPauseCompensation(ticketNo: string): SlaPauseCompensationState | undefined {
  return Object.values(slaPauseCompensations).find(
    (record) => record.ticketNo === ticketNo && record.status !== 'completed',
  );
}

/** Abnormal clocks are excluded at the source from reminders, filters and assessment aggregation. */
export function isSlaEligibleForNotificationAndAssessment(ticketNo: string): boolean {
  const row = registeredTicketRows.find((ticket) => ticket.no === ticketNo);
  return !row?.slaAnomaly && !activeSlaPauseCompensation(ticketNo) && !slaLedgerReadErrorOf(ticketNo);
}

function markTicketSlaAnomaly(ticketNo: string, technical: boolean, message?: string): void {
  const row = registeredTicketRows.find((ticket) => ticket.no === ticketNo);
  if (row) {
    row.slaAnomaly = true;
    row.slaPaused = false;
    row.slaText = '—';
    row.slaSub = technical ? 'SLA技术异常' : 'SLA状态异常';
    row.slaState = 'ok';
    row.slaMinutes = 9999;
    delete row.suspendedAt;
  }
  setSlaLedgerReadError(
    ticketNo,
    message ?? (technical ? 'SLA 暂停补偿长期失败，已保留技术异常，请人工处理' : 'SLA 暂停失败，系统补偿中；暂不展示动态剩余'),
  );
}

function clearTicketSlaAnomaly(ticketNo: string, now: number): void {
  const row = registeredTicketRows.find((ticket) => ticket.no === ticketNo);
  if (row) row.slaAnomaly = false;
  clearSlaLedgerReadError(ticketNo);
  const ledger = getSlaLedger(ticketNo);
  if (ledger) syncTicketRow(ticketNo, ledger, now);
}

function clockOriginalDue(now: number, remainingMs: number, snapshot: SlaCalendarSnapshot): number {
  return remainingMs >= 0
    ? addWithSnapshot(now, remainingMs, snapshot)
    : subtractWithSnapshot(now, Math.abs(remainingMs), snapshot);
}

export function ensureSlaLedger(detail: TicketDetailMeta, now = Date.now()): TicketSlaLedger | undefined {
  const existing = ledgers[detail.no];
  if (existing) return existing;
  try {
    const clocks = detail.slaClocks.map((clock, index): SlaClockLedger => {
      const calendarId = calendarIdOf(clock.calendarName);
      const configured = calendarById(calendarId);
      const snapshot = configured?.status === 'active' ? calendarSnapshot(calendarId) : undefined;
      if (!snapshot) throw new Error(`SLA_CALENDAR_MISSING:${clock.label}`);
      const remainingMs = clock.remainSec * 1000;
      return {
        id: `${detail.no}:${clock.kind}:${index}`,
        label: clock.label,
        kind: clock.kind,
        phase: clock.phase === 'stopped' ? 'stopped' : 'running',
        totalMs: clock.totalSec * 1000,
        warnMs: clock.warnSec * 1000,
        calendarId,
        calendarVersion: snapshot.version,
        calendarSnapshot: snapshot,
        anchorAt: now,
        remainingAtAnchorMs: remainingMs,
        totalPausedMs: (clock.totalPausedSec ?? 0) * 1000,
        startEvent: clock.startEvent ?? (clock.kind === 'node' ? '进入节点' : '工单创建'),
        endEvent: clock.endEvent ?? (clock.kind === 'first' ? '首次有效响应' : clock.kind === 'whole' ? '工单解决' : '离开节点'),
        originalDueAt: clockOriginalDue(now, remainingMs, snapshot),
        stopOutcome: clock.stopOutcome,
      };
    });
    const ledger: TicketSlaLedger = {
      ticketNo: detail.no,
      clocks,
      holds: [],
      createdAt: now,
      updatedAt: now,
      revision: 1,
      processedEventIds: [],
      anomalies: [],
    };
    ledgers[detail.no] = ledger;
    if (!persistRuntime()) {
      delete ledgers[detail.no];
      return undefined;
    }
    clearSlaLedgerReadError(detail.no);
    return ledger;
  } catch {
    setSlaLedgerReadError(detail.no, 'SLA 日历缺失或已停用，未创建运行账本；请修复日历配置后重试');
    return undefined;
  }
}

export function slaReadings(ticketNo: string, now = Date.now()): SlaClockReading[] | null {
  const compensation = activeSlaPauseCompensation(ticketNo);
  if (compensation) {
    markTicketSlaAnomaly(ticketNo, compensation.status === 'technical-exception');
    return null;
  }
  const ledger = getSlaLedger(ticketNo);
  if (!ledger) {
    if (!slaLedgerReadErrorOf(ticketNo)) setSlaLedgerReadError(ticketNo, 'SLA 运行账本不存在或初始化失败，时钟数据暂不可用');
    return null;
  }
  try {
    const readings = ledger.clocks.map((clock) => clockReading(clock, now));
    clearSlaLedgerReadError(ticketNo);
    return readings;
  } catch {
    setSlaLedgerReadError(ticketNo, 'SLA 日历版本或计算快照异常，已停止展示旧时钟；请修复后重试');
    return null;
  }
}

export function pauseTicketSla(
  ticketNo: string,
  sourceId: string,
  scene: SlaPauseScene = 'hold',
  now = Date.now(),
  timeline?: TimelineEntry[],
  recordHistory = true,
): SlaOperationResult {
  const ledger = getSlaLedger(ticketNo);
  if (!ledger) return { ok: false, code: 'missing-ledger' };
  const current = activeHold(ledger);
  if (current) return { ok: true, code: 'already-paused', ledger, hold: current };
  if (ledger.processedEventIds.includes(sourceId)) return { ok: true, code: 'already-running', ledger };

  const ledgerBefore = clone(ledger);
  const row = registeredTicketRows.find((ticket) => ticket.no === ticketNo);
  const sceneConfig = SLA_SCENE_BY_VALUE[scene];
  const hold: SlaHoldPeriod = {
    id: `hold-${ticketNo}-${now}`,
    startedAt: now,
    scene,
    sceneLabel: sceneConfig.label,
    sourceId,
    previousNodeStatus: row?.nodeStatus,
  };

  let affectedClocks = 0;
  try {
    ledger.clocks.forEach((clock) => {
      if (clock.phase !== 'running') return;
      materialize(clock, now);
      const reading = clockReading(clock, now);
      freezeSlaClockAtEvent(clock, now, reading.remainingMs, reading.dueAt);
      affectedClocks += 1;
    });
  } catch {
    Object.assign(ledger, ledgerBefore);
    return { ok: false, code: 'calendar-error', ledger };
  }
  ledger.holds.push(hold);
  markSlaEventProcessed(ledger.processedEventIds, sourceId);
  ledger.updatedAt = now;
  ledger.revision += 1;
  if (!persistRuntime()) {
    Object.assign(ledger, ledgerBefore);
    return { ok: false, code: 'persist-failed', ledger };
  }
  syncTicketRow(ticketNo, ledger, now);
  if (recordHistory) appendScenarioHistory(ticketNo, timeline, 'slaPause', hold, affectedClocks, now);
  return { ok: true, code: 'paused', ledger, hold, affectedClocks };
}

export function rollbackApprovedPause(ticketNo: string, approvalId: string): boolean {
  const ledger = getSlaLedger(ticketNo);
  if (!ledger) return false;
  const before = clone(ledger);
  const holdIndex = ledger.holds.findIndex((hold) => hold.sourceId === approvalId && hold.endedAt == null);
  if (holdIndex < 0) return true;
  const hold = ledger.holds[holdIndex];
  ledger.clocks.forEach((clock) => {
    if (clock.phase !== 'paused') return;
    clock.phase = 'running';
    clock.anchorAt = hold.startedAt;
    delete clock.frozenAt;
    delete clock.frozenRemainingMs;
    delete clock.frozenDueAt;
  });
  ledger.holds.splice(holdIndex, 1);
  ledger.updatedAt = Date.now();
  ledger.revision += 1;
  if (!persistRuntime()) {
    Object.assign(ledger, before);
    return false;
  }
  syncTicketRow(ticketNo, ledger, Date.now());
  return true;
}

export function resumeTicketSla(
  ticketNo: string,
  cause: SlaResumeCause,
  now = Date.now(),
  timeline?: TimelineEntry[],
  eventId?: string,
): SlaOperationResult {
  const ledger = getSlaLedger(ticketNo);
  if (!ledger) return { ok: false, code: 'missing-ledger' };
  const hold = activeHold(ledger);
  if (!hold) return { ok: true, code: 'already-running', ledger };
  const before = clone(ledger);
  try {
    // Validate every clock snapshot and future deadline before mutating business state.
    ledger.clocks.forEach((clock) => {
      if (clock.phase !== 'paused') return;
      const snapshot = requireSnapshot(clock);
      if (clock.remainingAtAnchorMs >= 0) addWithSnapshot(now, clock.remainingAtAnchorMs, snapshot);
    });
  } catch {
    slaLedgerRuntimeError.value = 'SLA 恢复计算失败，工单保持暂停，请稍后重试';
    return { ok: false, code: 'calendar-error', ledger, hold };
  }

  const pausedMs = Math.max(0, now - hold.startedAt);
  hold.endedAt = now;
  hold.resumeCause = cause;
  let affectedClocks = 0;
  ledger.clocks.forEach((clock) => {
    if (clock.phase !== 'paused') return;
    clock.phase = 'running';
    clock.anchorAt = now;
    clock.totalPausedMs += pausedMs;
    delete clock.frozenAt;
    delete clock.frozenRemainingMs;
    delete clock.frozenDueAt;
    affectedClocks += 1;
  });
  ledger.updatedAt = now;
  ledger.revision += 1;
  if (eventId) markSlaEventProcessed(ledger.processedEventIds, eventId);
  if (!persistRuntime()) {
    Object.assign(ledger, before);
    return { ok: false, code: 'persist-failed', ledger, hold };
  }
  syncTicketRow(ticketNo, ledger, now);
  slaLedgerRuntimeError.value = '';
  appendScenarioHistory(ticketNo, timeline, 'slaResume', hold, affectedClocks, now);
  return { ok: true, code: 'resumed', ledger, hold, affectedClocks };
}

export function closePausedTicketSla(
  ticketNo: string,
  eventId: string,
  now = Date.now(),
  timeline?: TimelineEntry[],
): SlaOperationResult {
  const ledger = getSlaLedger(ticketNo);
  if (!ledger) return { ok: false, code: 'missing-ledger' };
  const hold = activeHold(ledger);
  if (!hold) return { ok: true, code: 'already-running', ledger };
  if (ledger.processedEventIds.includes(eventId)) return { ok: true, code: 'already-running', ledger };
  const clocksToClose = ledger.clocks.filter((clock) => clock.phase !== 'stopped');
  const result = closeTicketSlaClocks(
    ticketNo,
    clocksToClose.map((clock) => ({ kind: clock.kind })),
    eventId,
    now,
    true,
  );
  if (result.ok && timeline) appendClockCloseHistory(ticketNo, timeline, clocksToClose, hold, now);
  return { ...result, hold };
}

export interface SlaClockCloseInput {
  kind: SlaClock['kind'];
  outcome?: SlaClock['stopOutcome'];
}

/** Explicit bridge from existing business clock-closing actions into the unified ledger. */
export function closeTicketSlaClocks(
  ticketNo: string,
  targets: SlaClockCloseInput[],
  eventId: string,
  now = Date.now(),
  closeActiveHold = false,
): SlaOperationResult {
  const ledger = getSlaLedger(ticketNo);
  if (!ledger) {
    markTicketSlaAnomaly(ticketNo, true, 'SLA 关钟失败：运行账本不存在，动态时长已停止展示');
    return { ok: false, code: 'missing-ledger' };
  }
  if (ledger.processedEventIds.includes(eventId)) return { ok: true, code: 'closed', ledger, affectedClocks: 0 };
  const before = clone(ledger);
  try {
    const closures = selectSlaClockClosures(ledger.clocks, targets, closeActiveHold);
    closures.forEach(({ clock }) => {
      if (clock.phase === 'running') materialize(clock, now);
    });
    const affectedClocks = closeSlaClockStates(ledger, closures, now, closeActiveHold);
    markSlaEventProcessed(ledger.processedEventIds, eventId);
    ledger.updatedAt = now;
    ledger.revision += 1;
    if (!persistRuntime()) {
      Object.assign(ledger, before);
      markTicketSlaAnomaly(ticketNo, true, 'SLA 关钟结果保存失败，动态时长已停止展示');
      return { ok: false, code: 'persist-failed', ledger };
    }
    syncTicketRow(ticketNo, ledger, now);
    slaLedgerRuntimeError.value = '';
    return { ok: true, code: 'closed', ledger, affectedClocks };
  } catch {
    Object.assign(ledger, before);
    slaLedgerRuntimeError.value = 'SLA 关钟计算失败，未修改统一账本';
    markTicketSlaAnomaly(ticketNo, true, 'SLA 关钟计算失败，动态时长已停止展示');
    return { ok: false, code: 'calendar-error', ledger };
  }
}

function appendClockCloseHistory(
  ticketNo: string,
  timeline: TimelineEntry[],
  clocks: SlaClockLedger[],
  hold: SlaHoldPeriod,
  now: number,
): void {
  const when = dayjs(now).format('YYYY-MM-DD HH:mm:ss');
  const displayName = (clock: SlaClockLedger): string => {
    if (clock.kind === 'first') return '首响';
    if (clock.kind === 'whole') return '整单';
    return clock.label || (clock.kind === 'node' ? '节点' : '回访');
  };
  const row = registeredTicketRows.find((ticket) => ticket.no === ticketNo);
  clocks.forEach((clock, index) => {
    const name = displayName(clock);
    const how = `${name}时钟关闭`;
    const exists = (entry: TimelineEntry) => entry.action === 'slaClose' && entry.how === how && entry.when === when;
    if (timeline.some(exists) || row?.eventTimeline?.some(exists)) return;
    const entry: TimelineEntry = {
      id: `sla-close-${ticketNo}-${clock.id}-${now}-${index}`,
      category: 'sla',
      action: 'slaClose',
      who: '系统',
      role: '系统',
      systemActor: true,
      how,
      what: `工单关闭时处于${hold.sceneLabel}，暂停时段不计入有效用时`,
      when,
      ...(clock.kind === 'first' || clock.kind === 'whole'
        ? { slaClose: { clock: clock.kind === 'first' ? '首响' as const : '整单' as const, closedAt: when } }
        : {}),
    };
    timeline.push(entry);
    if (row) {
      row.eventTimeline ??= [];
      if (!row.eventTimeline.some(exists)) row.eventTimeline.push({ ...entry });
    }
  });
}

function appendScenarioHistory(
  ticketNo: string,
  timeline: TimelineEntry[] | undefined,
  action: 'slaPause' | 'slaResume',
  hold: SlaHoldPeriod,
  affectedClocks: number,
  now: number,
): void {
  if (affectedClocks <= 0) return;
  const entry: TimelineEntry = {
    id: `sla-${action}-${hold.id}`,
    category: 'sla',
    action,
    who: '系统',
    role: '系统',
    systemActor: true,
    how: action === 'slaPause' ? 'SLA暂停' : 'SLA恢复',
    what: action === 'slaPause'
      ? `工单进入${hold.sceneLabel}，暂停 SLA；已暂停 ${affectedClocks} 个活跃计时项`
      : `工单退出${hold.sceneLabel}，恢复 SLA；已恢复 ${affectedClocks} 个计时项`,
    when: dayjs(now).format('YYYY-MM-DD HH:mm:ss'),
  };
  const row = registeredTicketRows.find((ticket) => ticket.no === ticketNo);
  const sameEntry = (item: TimelineEntry) => item.id === entry.id;
  if (row) {
    row.eventTimeline ??= [];
    if (!row.eventTimeline.some(sameEntry)) row.eventTimeline.push(entry);
  }
  if (timeline && !timeline.some(sameEntry)) timeline.push({ ...entry });
}

function appendCompensationHistory(record: SlaPauseCompensationState, now: number): void {
  const row = registeredTicketRows.find((ticket) => ticket.no === record.ticketNo);
  if (!row) return;
  row.eventTimeline ??= [];
  const id = `sla-compensation-completed:${record.eventId}`;
  if (row.eventTimeline.some((entry) => entry.id === id)) return;
  row.eventTimeline.push({
    id,
    category: 'sla',
    action: 'slaPause',
    who: '系统',
    role: '系统',
    systemActor: true,
    how: 'SLA暂停补偿完成',
    what: `系统已按原业务事件时间 ${dayjs(record.eventAt).format('YYYY-MM-DD HH:mm:ss')} 补记暂停并完成重算`,
    when: dayjs(now).format('YYYY-MM-DD HH:mm:ss'),
  });
}

function appendCompensationResolutionHistory(record: SlaPauseCompensationState, now: number, what: string): void {
  const row = registeredTicketRows.find((ticket) => ticket.no === record.ticketNo);
  if (!row) return;
  row.eventTimeline ??= [];
  const id = `sla-compensation-resolved:${record.eventId}`;
  if (row.eventTimeline.some((entry) => entry.id === id)) return;
  row.eventTimeline.push({
    id,
    category: 'sla',
    action: 'slaClose',
    who: '系统',
    role: '系统',
    systemActor: true,
    how: 'SLA暂停补偿终止',
    what,
    when: dayjs(now).format('YYYY-MM-DD HH:mm:ss'),
  });
}

function pauseFailureText(code: SlaOperationResult['code']): string {
  if (code === 'missing-ledger') return 'SLA运行账本不存在';
  if (code === 'calendar-error') return 'SLA日历计算失败';
  if (code === 'persist-failed') return 'SLA运行账本保存失败';
  return `SLA暂停失败：${code}`;
}

function queueSlaPauseCompensation(input: {
  eventId: string;
  ticketNo: string;
  scene: SlaPauseScene;
  previousStatus: string;
  nextStatus: string;
  eventAt: number;
  error: string;
  ledger?: TicketSlaLedger;
}): SlaOperationResult {
  let record = slaPauseCompensations[input.eventId];
  if (!record) {
    record = createSlaPauseCompensation({ ...input, now: Date.now() });
    slaPauseCompensations[input.eventId] = record;
  }
  if (input.ledger) {
    recordSlaAnomaly(
      input.ledger.anomalies,
      input.eventId,
      input.eventAt,
      input.previousStatus,
      input.nextStatus,
      `SLA暂停失败，已进入补偿：${input.error}`,
    );
  }
  markTicketSlaAnomaly(input.ticketNo, record.status === 'technical-exception');
  if (!persistRuntime()) {
    record.status = 'technical-exception';
    record.updatedAt = Date.now();
    record.nextRetryAt = Number.MAX_SAFE_INTEGER;
    record.lastError = `${input.error}；补偿事件持久化失败`;
    markTicketSlaAnomaly(input.ticketNo, true);
    compensationScheduler?.notify();
    return { ok: true, code: 'technical-exception', ledger: input.ledger };
  }
  compensationScheduler?.notify();
  return { ok: true, code: 'compensation-pending', ledger: input.ledger };
}

function runSlaPauseCompensation(record: SlaPauseCompensationState, now: number): SlaOperationResult {
  const row = registeredTicketRows.find((ticket) => ticket.no === record.ticketNo);
  const currentScene = row ? slaPauseSceneForStatus(row.nodeStatus)?.value : undefined;
  const guarded = executeSlaPauseCompensationGuard({
    ticketRegistered: !!row,
    recordScene: record.scene,
    currentScene,
    currentStatusTerminal: row ? isTerminalSlaStatus(row.nodeStatus) : false,
  }, {
    pause: () => pauseTicketSla(record.ticketNo, record.eventId, record.scene, record.eventAt, undefined, false),
    closeTerminal: () => {
      const ledger = getSlaLedger(record.ticketNo);
      return closeTicketSlaClocks(
        record.ticketNo,
        ledger?.clocks.filter((clock) => clock.phase !== 'stopped').map((clock) => ({ kind: clock.kind })) ?? [],
        `${record.eventId}:terminal-compensation`,
        now,
        true,
      );
    },
  });

  if (guarded.disposition === 'scene-exited') {
    const note = `工单当前状态“${row?.nodeStatus ?? '未知'}”已退出${SLA_SCENE_BY_VALUE[record.scene].label}，补偿终止且不补记暂停`;
    completeSlaPauseCompensation(record, now, 'scene-exited', note);
    const ledger = getSlaLedger(record.ticketNo);
    if (ledger) recordSlaAnomaly(ledger.anomalies, record.eventId, now, record.previousStatus, row?.nodeStatus ?? '', note);
    appendCompensationResolutionHistory(record, now, note);
    persistRuntime();
    clearTicketSlaAnomaly(record.ticketNo, now);
    return { ok: true, code: 'already-running', ledger };
  }

  if (guarded.disposition === 'ticket-terminal') {
    const result = guarded.result as SlaOperationResult;
    if (result.ok) {
      const note = `工单当前状态“${row?.nodeStatus ?? '终态'}”已进入终态，按终态规则关闭活跃时钟且不补记暂停`;
      completeSlaPauseCompensation(record, now, 'ticket-terminal', note);
      if (result.ledger) recordSlaAnomaly(result.ledger.anomalies, record.eventId, now, record.previousStatus, row?.nodeStatus ?? '', note);
      appendCompensationResolutionHistory(record, now, note);
      persistRuntime();
      clearTicketSlaAnomaly(record.ticketNo, now);
      return result;
    }
  }

  if (guarded.disposition === 'retry-unavailable') {
    failSlaPauseCompensation(record, '未找到已注册工单，无法核验当前业务状态', now);
    markTicketSlaAnomaly(record.ticketNo, record.status === 'technical-exception');
    persistRuntime();
    return {
      ok: true,
      code: record.status === 'technical-exception' ? 'technical-exception' : 'compensation-pending',
      ledger: getSlaLedger(record.ticketNo),
    };
  }

  const result = guarded.result as SlaOperationResult;
  const compensatedHold = currentSlaHold(record.ticketNo);
  if (result.ok && compensatedHold?.sourceId === record.eventId) {
    completeSlaPauseCompensation(record, now);
    appendCompensationHistory(record, now);
    persistRuntime();
    clearTicketSlaAnomaly(record.ticketNo, now);
    return { ok: true, code: 'paused', ledger: result.ledger, hold: compensatedHold, affectedClocks: result.affectedClocks };
  }

  failSlaPauseCompensation(record, pauseFailureText(result.code), now);
  markTicketSlaAnomaly(record.ticketNo, record.status === 'technical-exception');
  persistRuntime();
  return {
    ok: true,
    code: record.status === 'technical-exception' ? 'technical-exception' : 'compensation-pending',
    ledger: result.ledger,
  };
}

export function scanSlaPauseCompensations(now = Date.now()): string[] {
  const completed: string[] = [];
  Object.values(slaPauseCompensations).forEach((record) => {
    if (!['pending', 'retry'].includes(record.status) || record.nextRetryAt > now) return;
    const result = runSlaPauseCompensation(record, now);
    if (result.code === 'paused') completed.push(record.eventId);
  });
  return completed;
}

function nextSlaPauseCompensationAt(): number | undefined {
  const due = Object.values(slaPauseCompensations)
    .filter((record) => record.status === 'pending' || record.status === 'retry')
    .map((record) => record.nextRetryAt)
    .filter(Number.isFinite)
    .sort((a, b) => a - b)[0];
  return due;
}

let compensationScheduler: ReturnType<typeof createSlaPauseCompensationScheduler> | undefined;

/** Starts one application-wide scheduler; repeated calls reuse the same timer. */
export function startSlaPauseCompensationScheduler(): () => void {
  if (!compensationScheduler) {
    compensationScheduler = createSlaPauseCompensationScheduler({
      scan: scanSlaPauseCompensations,
      nextDueAt: nextSlaPauseCompensationAt,
    });
  }
  compensationScheduler.start();
  compensationScheduler.notify();
  return () => {
    compensationScheduler?.dispose();
    compensationScheduler = undefined;
  };
}

export function retrySlaPauseCompensation(eventId: string, now = Date.now()): SlaOperationResult | null {
  const record = slaPauseCompensations[eventId];
  if (!record || record.status === 'completed') return null;
  record.status = 'retry';
  record.nextRetryAt = now;
  return runSlaPauseCompensation(record, now);
}

/**
 * Single business-status entry point. Pages never infer a paused phase themselves:
 * they notify this transition and then read the persisted ledger result.
 */
export function reconcileTicketSlaScene(
  ticketNo: string,
  previousStatus: string,
  nextStatus: string,
  timeline?: TimelineEntry[],
  now = Date.now(),
  businessEventId?: string,
): SlaOperationResult | null {
  const enabled = readSlaPauseScenes();
  const previousScene = slaPauseSceneForStatus(previousStatus);
  const nextScene = slaPauseSceneForStatus(nextStatus);
  const current = currentSlaHold(ticketNo);
  const eventId = stableSlaEventId(ticketNo, previousStatus, nextStatus, businessEventId);
  const pendingCompensation = activeSlaPauseCompensation(ticketNo);
  if (pendingCompensation && nextScene?.value === pendingCompensation.scene) {
    markTicketSlaAnomaly(ticketNo, pendingCompensation.status === 'technical-exception');
    return {
      ok: true,
      code: pendingCompensation.status === 'technical-exception' ? 'technical-exception' : 'compensation-pending',
      ledger: getSlaLedger(ticketNo),
    };
  }
  const transition = planSlaSceneTransition({
    currentScene: current?.scene,
    previousScene: previousScene?.value,
    nextScene: nextScene && enabled.includes(nextScene.value) ? nextScene.value : undefined,
    nextStatusTerminal: isTerminalSlaStatus(nextStatus),
    currentSceneEnabled: current ? enabled.includes(current.scene) : false,
  });

  if (transition.action === 'invalid') {
    const ledger = getSlaLedger(ticketNo);
    if (!ledger) return { ok: false, code: 'missing-ledger' };
    if (!ledger.anomalies.some((item) => item.eventId === eventId && item.reason === transition.reason)) {
      const before = clone(ledger);
      recordSlaAnomaly(ledger.anomalies, eventId, now, previousStatus, nextStatus, transition.reason);
      markSlaEventProcessed(ledger.processedEventIds, eventId);
      ledger.updatedAt = now;
      ledger.revision += 1;
      if (!persistRuntime()) {
        Object.assign(ledger, before);
        return { ok: false, code: 'persist-failed', ledger, hold: current };
      }
    }
    return { ok: true, code: 'invalid-event', ledger, hold: current };
  }
  if (transition.action === 'close') return closePausedTicketSla(ticketNo, eventId, now, timeline);
  if (transition.action === 'resume') {
    return resumeTicketSla(ticketNo, 'scene-exit', now, timeline, eventId);
  }
  if (transition.action === 'pause') {
    const result = pauseTicketSla(ticketNo, eventId, transition.scene, now, timeline);
    if (result.ok) return result;
    return queueSlaPauseCompensation({
      eventId,
      ticketNo,
      scene: transition.scene,
      previousStatus,
      nextStatus,
      eventAt: now,
      error: pauseFailureText(result.code),
      ledger: result.ledger,
    });
  }
  return null;
}

/** Saved configuration takes effect immediately for tickets already in a scene. */
export function reconcileSlaPauseConfiguration(
  previousScenes: SlaPauseScene[],
  nextScenes: SlaPauseScene[],
  now = Date.now(),
): void {
  const removed = previousScenes.filter((scene) => !nextScenes.includes(scene));
  Object.values(ledgers).forEach((ledger) => {
    const hold = activeHold(ledger);
    if (!hold || !removed.includes(hold.scene)) return;
    resumeTicketSla(ledger.ticketNo, 'config-disabled', now);
  });
  registeredTicketRows.forEach((row) => {
    const scene = slaPauseSceneForStatus(row.nodeStatus);
    if (!scene || !nextScenes.includes(scene.value) || currentSlaHold(row.no)) return;
    pauseTicketSla(row.no, `config:${scene.value}:${now}`, scene.value, now);
  });
}

export function syncDetailFromLedger(detail: TicketDetailMeta, now = Date.now()): boolean {
  const ledger = getSlaLedger(detail.no);
  const readings = slaReadings(detail.no, now);
  if (!ledger || readings == null || !readings.length) return false;
  const hold = activeHold(ledger);
  detail.slaClocks = readings.map((clock): SlaClock => ({
    label: clock.label,
    kind: clock.kind,
    phase: clock.phase,
    remainSec: Math.floor(clock.remainingMs / 1000),
    totalSec: Math.floor(clock.totalMs / 1000),
    warnSec: Math.floor(clock.warnMs / 1000),
    dueBy: clock.dueAt ? dayjs(clock.dueAt).format('YYYY-MM-DD HH:mm:ss') : '计算异常',
    calendarName: clock.calendarSnapshot?.name ?? clock.calendarId,
    calendarId: clock.calendarId,
    calendarVersion: clock.calendarVersion,
    originalDueAt: clock.originalDueAt ? dayjs(clock.originalDueAt).format('YYYY-MM-DD HH:mm:ss') : undefined,
    frozenDueAt: clock.frozenDueAt ? dayjs(clock.frozenDueAt).format('YYYY-MM-DD HH:mm:ss') : undefined,
    frozenRemainingSec: clock.frozenRemainingMs == null ? undefined : Math.floor(clock.frozenRemainingMs / 1000),
    startEvent: clock.startEvent,
    endEvent: clock.endEvent,
    totalPausedSec: Math.floor(clock.totalPausedMs / 1000),
    pausedAt: clock.frozenAt ? dayjs(clock.frozenAt).format('YYYY-MM-DD HH:mm:ss') : undefined,
    stopOutcome: clock.stopOutcome,
    closedAt: clock.closedAt ? dayjs(clock.closedAt).format('YYYY-MM-DD HH:mm:ss') : undefined,
  }));
  return true;
}

function syncTicketRow(ticketNo: string, ledger: TicketSlaLedger, now: number): void {
  const row = registeredTicketRows.find((ticket) => ticket.no === ticketNo);
  if (!row) return;
  const compensation = activeSlaPauseCompensation(ticketNo);
  if (compensation) {
    markTicketSlaAnomaly(ticketNo, compensation.status === 'technical-exception');
    return;
  }
  const hold = activeHold(ledger);
  let readings: SlaClockReading[];
  try {
    readings = ledger.clocks.filter((clock) => clock.phase !== 'stopped').map((clock) => clockReading(clock, now));
    clearSlaLedgerReadError(ticketNo);
  } catch {
    setSlaLedgerReadError(ticketNo, 'SLA 账本日历异常，列表未使用旧时钟回退');
    return;
  }
  const mostUrgent = readings.sort((a, b) => a.remainingMs - b.remainingMs)[0];
  if (hold) {
    row.slaMinutes = mostUrgent ? mostUrgent.remainingMs / 60_000 : row.slaMinutes;
    row.slaPaused = true;
    row.slaState = !mostUrgent
      ? 'paused'
      : mostUrgent.remainingMs < 0
        ? 'overdue'
        : mostUrgent.remainingMs <= mostUrgent.warnMs ? 'soon' : 'ok';
    row.slaSub = mostUrgent?.remainingMs < 0 ? '已超时 · 暂停中' : '暂停中';
    row.suspendedAt = dayjs(hold.startedAt).format('YYYY-MM-DD HH:mm:ss');
    return;
  }
  row.slaPaused = false;
  delete row.suspendedAt;
  if (!mostUrgent) {
    row.slaText = '—';
    row.slaSub = '已关闭';
    row.slaState = 'ok';
    row.slaMinutes = 9999;
    return;
  }
  row.slaMinutes = mostUrgent.remainingMs / 60_000;
  row.slaState = mostUrgent.remainingMs < 0 ? 'overdue' : mostUrgent.remainingMs <= mostUrgent.warnMs ? 'soon' : 'ok';
  row.slaSub = mostUrgent.remainingMs < 0 ? '已超时' : mostUrgent.remainingMs <= mostUrgent.warnMs ? '距超时' : '充足';
}

export function syncAllTicketRowsFromLedgers(now = Date.now()): void {
  Object.values(ledgers).forEach((ledger) => syncTicketRow(ledger.ticketNo, ledger, now));
}

registerCalendarReferenceSource('sla-active-clock', () => Object.values(ledgers)
  .flatMap((ledger) => ledger.clocks.filter((clock) => clock.phase !== 'stopped').map((clock) => clock.calendarId)));
registerCalendarReferenceSource('sla-open-hold', () => Object.values(ledgers)
  .filter((ledger) => activeHold(ledger))
  .flatMap((ledger) => ledger.clocks.map((clock) => clock.calendarId)));

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== RUNTIME_STORAGE_KEY || !event.newValue) return;
    try {
      const next = JSON.parse(event.newValue) as RuntimeStore;
      Object.keys(ledgers).forEach((key) => delete ledgers[key]);
      Object.assign(ledgers, Object.fromEntries(Object.entries(next.ledgers ?? {}).map(([key, ledger]) => [key, normalizeLedger(ledger)])));
      Object.keys(slaPauseCompensations).forEach((key) => delete slaPauseCompensations[key]);
      Object.assign(slaPauseCompensations, next.pauseCompensations ?? {});
      syncAllTicketRowsFromLedgers();
      slaLedgerRevision.value += 1;
      compensationScheduler?.notify();
    } catch {
      slaLedgerLoadError.value = 'SLA 运行账本同步失败，未回退旧时钟；请重载正确数据源';
    }
  });
}
