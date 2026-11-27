import { computed, reactive, ref } from 'vue';
import dayjs from 'dayjs';
import type { SlaClock, TicketDetailMeta } from '@/mock/ticketDetail';
import type { Ticket } from '@/views/tickets/types/ticket';
import {
  calendarById,
  calendarIdOf,
  calendarSnapshot,
  registerCalendarReferenceSource,
  type SlaCalendarSnapshot,
} from '@/config/slaCalendars';

const RUNTIME_STORAGE_KEY = 'flowos-sla-runtime:v2';
const LEGACY_LEDGER_KEY = 'flowos-sla-ledger:v1';
const DEFAULT_MAX_HOLD_HOURS = 168;
const MAX_HOLD_HOURS = 720;
const MAX_TASK_ATTEMPTS = 5;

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

function runtimeMaxHoldMs(): number {
  try {
    const raw = localStorage.getItem('flowos-sla-engine:v1');
    const configured = raw ? Number((JSON.parse(raw) as { maxSuspendHours?: number }).maxSuspendHours) : DEFAULT_MAX_HOLD_HOURS;
    const hours = Number.isFinite(configured) ? Math.min(MAX_HOLD_HOURS, Math.max(1, configured)) : DEFAULT_MAX_HOLD_HOURS;
    return hours * 3_600_000;
  } catch {
    return DEFAULT_MAX_HOLD_HOURS * 3_600_000;
  }
}

export type SlaResumeCause = 'manual' | 'planned' | 'max-hold' | 'customer-dunning' | 'customer-supplement';
export type SlaResumeTaskStatus = 'pending' | 'running' | 'retry' | 'succeeded' | 'compensation' | 'cancelled';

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
  plannedResumeAt: number;
  maxResumeAt: number;
  effectiveResumeAt: number;
  effectiveTrigger: 'planned' | 'max-hold';
  /** Captured for this segment. Later configuration changes never rewrite it. */
  maxHoldMs: number;
  endedAt?: number;
  resumeCause?: SlaResumeCause;
  approvalId: string;
  previousNodeStatus?: string;
}

export interface TicketSlaLedger {
  ticketNo: string;
  clocks: SlaClockLedger[];
  holds: SlaHoldPeriod[];
  createdAt: number;
  updatedAt: number;
  revision: number;
}

export interface SlaResumeTask {
  id: string;
  ticketNo: string;
  holdId: string;
  cause: 'planned' | 'max-hold';
  executeAt: number;
  status: SlaResumeTaskStatus;
  attempts: number;
  nextAttemptAt: number;
  lastError?: string;
  completedAt?: number;
  updatedAt: number;
}

export interface SlaClockReading extends SlaClockLedger {
  remainingMs: number;
  dueAt?: number;
}

export interface SlaOperationResult {
  ok: boolean;
  code:
    | 'paused' | 'resumed' | 'already-paused' | 'already-running'
    | 'missing-ledger' | 'invalid-resume-time' | 'calendar-error' | 'persist-failed';
  ledger?: TicketSlaLedger;
  hold?: SlaHoldPeriod;
}

interface RuntimeStore {
  ledgers: Record<string, TicketSlaLedger>;
  tasks: Record<string, SlaResumeTask>;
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
  return {
    ...ledger,
    clocks: (ledger.clocks ?? []).map(normalizeClock),
    holds: (ledger.holds ?? []).map((hold) => ({
      ...hold,
      plannedResumeAt: Number(hold.plannedResumeAt) || Number(hold.effectiveResumeAt),
      maxHoldMs: Number(hold.maxHoldMs) || Math.max(1, Number(hold.maxResumeAt) - Number(hold.startedAt)),
    })),
    revision: Number(ledger.revision) || 1,
  };
}

function loadRuntime(): RuntimeStore {
  try {
    const raw = localStorage.getItem(RUNTIME_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as RuntimeStore;
      return {
        ledgers: Object.fromEntries(Object.entries(parsed.ledgers ?? {}).map(([key, ledger]) => [key, normalizeLedger(ledger)])),
        tasks: parsed.tasks ?? {},
      };
    }
    const legacyRaw = localStorage.getItem(LEGACY_LEDGER_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as Record<string, TicketSlaLedger>;
      return {
        ledgers: Object.fromEntries(Object.entries(legacy).map(([key, ledger]) => [key, normalizeLedger(ledger)])),
        tasks: {},
      };
    }
  } catch {
    slaLedgerLoadError.value = 'SLA 运行账本读取失败，已停止计算；请修复存储后重试加载';
  }
  return { ledgers: {}, tasks: {} };
}

const initialRuntime = loadRuntime();
const ledgers = reactive<Record<string, TicketSlaLedger>>(initialRuntime.ledgers);
export const slaResumeTasks = reactive<Record<string, SlaResumeTask>>(initialRuntime.tasks);

function persistRuntime(): boolean {
  try {
    localStorage.setItem(RUNTIME_STORAGE_KEY, JSON.stringify({ ledgers, tasks: slaResumeTasks }));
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
        phase: clock.phase,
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

function taskForHold(holdId: string): SlaResumeTask | undefined {
  return Object.values(slaResumeTasks).find((task) => task.holdId === holdId);
}

function createResumeTask(ticketNo: string, hold: SlaHoldPeriod, now: number): SlaResumeTask {
  return {
    id: `resume:${hold.id}`,
    ticketNo,
    holdId: hold.id,
    cause: hold.effectiveTrigger,
    executeAt: hold.effectiveResumeAt,
    status: 'pending',
    attempts: 0,
    nextAttemptAt: hold.effectiveResumeAt,
    updatedAt: now,
  };
}

export function pauseTicketSla(ticketNo: string, approvalId: string, plannedResumeAt?: string, now = Date.now()): SlaOperationResult {
  const ledger = getSlaLedger(ticketNo);
  if (!ledger) return { ok: false, code: 'missing-ledger' };
  const current = activeHold(ledger);
  if (current) return { ok: true, code: 'already-paused', ledger, hold: current };
  const parsedPlanned = plannedResumeAt ? dayjs(plannedResumeAt).valueOf() : Number.NaN;
  if (!Number.isFinite(parsedPlanned) || parsedPlanned <= now || parsedPlanned > now + MAX_HOLD_HOURS * 3_600_000) {
    return { ok: false, code: 'invalid-resume-time', ledger };
  }

  const ledgerBefore = clone(ledger);
  const row = registeredTicketRows.find((ticket) => ticket.no === ticketNo);
  const segmentMaxHoldMs = runtimeMaxHoldMs();
  const maxResumeAt = now + segmentMaxHoldMs;
  const effectiveResumeAt = Math.min(parsedPlanned, maxResumeAt);
  const hold: SlaHoldPeriod = {
    id: `hold-${ticketNo}-${now}`,
    startedAt: now,
    plannedResumeAt: parsedPlanned,
    maxResumeAt,
    effectiveResumeAt,
    effectiveTrigger: effectiveResumeAt === maxResumeAt ? 'max-hold' : 'planned',
    maxHoldMs: segmentMaxHoldMs,
    approvalId,
    previousNodeStatus: row?.nodeStatus,
  };

  try {
    ledger.clocks.forEach((clock) => {
      if (clock.phase !== 'running') return;
      materialize(clock, now);
      const reading = clockReading(clock, now);
      clock.phase = 'paused';
      clock.frozenAt = now;
      clock.frozenRemainingMs = reading.remainingMs;
      clock.frozenDueAt = reading.dueAt;
    });
  } catch {
    Object.assign(ledger, ledgerBefore);
    return { ok: false, code: 'calendar-error', ledger };
  }
  ledger.holds.push(hold);
  ledger.updatedAt = now;
  ledger.revision += 1;
  const task = createResumeTask(ticketNo, hold, now);
  slaResumeTasks[task.id] = task;
  if (!persistRuntime()) {
    Object.assign(ledger, ledgerBefore);
    delete slaResumeTasks[task.id];
    return { ok: false, code: 'persist-failed', ledger };
  }
  syncTicketRow(ticketNo, ledger, now);
  return { ok: true, code: 'paused', ledger, hold };
}

export function rollbackApprovedPause(ticketNo: string, approvalId: string): boolean {
  const ledger = getSlaLedger(ticketNo);
  if (!ledger) return false;
  const before = clone(ledger);
  const holdIndex = ledger.holds.findIndex((hold) => hold.approvalId === approvalId && hold.endedAt == null);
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
  const task = taskForHold(hold.id);
  if (task) task.status = 'cancelled';
  ledger.updatedAt = Date.now();
  ledger.revision += 1;
  if (!persistRuntime()) {
    Object.assign(ledger, before);
    if (task) task.status = 'pending';
    return false;
  }
  syncTicketRow(ticketNo, ledger, Date.now());
  return true;
}

export function resumeTicketSla(ticketNo: string, cause: SlaResumeCause, now = Date.now()): SlaOperationResult {
  const ledger = getSlaLedger(ticketNo);
  if (!ledger) return { ok: false, code: 'missing-ledger' };
  const hold = activeHold(ledger);
  if (!hold) return { ok: true, code: 'already-running', ledger };
  const before = clone(ledger);
  const task = taskForHold(hold.id);
  const taskBefore = task ? clone(task) : undefined;

  try {
    // Validate every clock snapshot and future deadline before mutating business state.
    ledger.clocks.forEach((clock) => {
      if (clock.phase !== 'paused') return;
      const snapshot = requireSnapshot(clock);
      if (clock.remainingAtAnchorMs >= 0) addWithSnapshot(now, clock.remainingAtAnchorMs, snapshot);
    });
  } catch {
    slaLedgerRuntimeError.value = 'SLA 恢复计算失败，工单保持挂起；恢复任务已进入重试';
    return { ok: false, code: 'calendar-error', ledger, hold };
  }

  const pausedMs = Math.max(0, now - hold.startedAt);
  hold.endedAt = now;
  hold.resumeCause = cause;
  ledger.clocks.forEach((clock) => {
    if (clock.phase !== 'paused') return;
    clock.phase = 'running';
    clock.anchorAt = now;
    clock.totalPausedMs += pausedMs;
    delete clock.frozenAt;
    delete clock.frozenRemainingMs;
    delete clock.frozenDueAt;
  });
  if (task) {
    task.status = 'succeeded';
    task.completedAt = now;
    task.updatedAt = now;
    task.lastError = undefined;
  }
  ledger.updatedAt = now;
  ledger.revision += 1;
  if (!persistRuntime()) {
    Object.assign(ledger, before);
    if (task && taskBefore) Object.assign(task, taskBefore);
    return { ok: false, code: 'persist-failed', ledger, hold };
  }
  syncTicketRow(ticketNo, ledger, now);
  slaLedgerRuntimeError.value = '';
  return { ok: true, code: 'resumed', ledger, hold };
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
    plannedResumeAt: hold ? dayjs(hold.plannedResumeAt).format('YYYY-MM-DD HH:mm:ss') : undefined,
    maxResumeAt: hold ? dayjs(hold.maxResumeAt).format('YYYY-MM-DD HH:mm:ss') : undefined,
    resumeTrigger: hold?.effectiveTrigger === 'max-hold' ? '全局最长挂起' : hold ? '预计恢复时间' : undefined,
    stopOutcome: clock.stopOutcome,
    closedAt: clock.closedAt ? dayjs(clock.closedAt).format('YYYY-MM-DD HH:mm:ss') : undefined,
  }));
  if (hold) detail.status = '已挂起';
  return true;
}

function syncTicketRow(ticketNo: string, ledger: TicketSlaLedger, now: number): void {
  const row = registeredTicketRows.find((ticket) => ticket.no === ticketNo);
  if (!row) return;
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
    row.nodeStatus = '已挂起';
    row.slaMinutes = mostUrgent ? mostUrgent.remainingMs / 60_000 : row.slaMinutes;
    row.slaState = !mostUrgent ? row.slaState : mostUrgent.remainingMs < 0 ? 'overdue' : mostUrgent.remainingMs <= mostUrgent.warnMs ? 'soon' : 'ok';
    row.slaSub = mostUrgent?.remainingMs < 0 ? '已超时 · 暂停中' : '暂停中';
    row.suspendedAt = dayjs(hold.startedAt).format('YYYY-MM-DD HH:mm:ss');
    row.suspendResumeAt = dayjs(hold.effectiveResumeAt).format('YYYY-MM-DD HH:mm:ss');
    return;
  }
  if (row.nodeStatus === '已挂起' || row.nodeStatus === '申请挂起中') row.nodeStatus = '处理中';
  delete row.suspendedAt;
  delete row.suspendResumeAt;
  if (!mostUrgent) return;
  row.slaMinutes = mostUrgent.remainingMs / 60_000;
  row.slaState = mostUrgent.remainingMs < 0 ? 'overdue' : mostUrgent.remainingMs <= mostUrgent.warnMs ? 'soon' : 'ok';
  row.slaSub = mostUrgent.remainingMs < 0 ? '已超时' : mostUrgent.remainingMs <= mostUrgent.warnMs ? '距超时' : '充足';
}

export function syncAllTicketRowsFromLedgers(now = Date.now()): void {
  Object.values(ledgers).forEach((ledger) => syncTicketRow(ledger.ticketNo, ledger, now));
}

function retryDelayMs(attempts: number): number {
  return Math.min(30 * 60_000, 60_000 * 2 ** Math.max(0, attempts - 1));
}

function failResumeTask(task: SlaResumeTask, reason: string, now: number): void {
  task.lastError = reason;
  task.updatedAt = now;
  if (task.attempts >= MAX_TASK_ATTEMPTS) {
    task.status = 'compensation';
    task.nextAttemptAt = Number.MAX_SAFE_INTEGER;
  } else {
    task.status = 'retry';
    task.nextAttemptAt = now + retryDelayMs(task.attempts);
  }
  persistRuntime();
}

export function runDueSlaResumes(now = Date.now()): string[] {
  const resumed: string[] = [];
  Object.values(slaResumeTasks).forEach((task) => {
    if (!['pending', 'retry', 'running'].includes(task.status)) return;
    if (task.status === 'running') {
      task.status = 'retry';
      task.nextAttemptAt = now;
    }
    if (task.nextAttemptAt > now) return;
    task.status = 'running';
    task.attempts += 1;
    task.updatedAt = now;
    if (!persistRuntime()) {
      failResumeTask(task, '恢复任务状态保存失败', now);
      return;
    }
    const result = resumeTicketSla(task.ticketNo, task.cause, now);
    if (result.ok && ['resumed', 'already-running'].includes(result.code)) {
      task.status = 'succeeded';
      task.completedAt = now;
      task.updatedAt = now;
      task.lastError = undefined;
      persistRuntime();
      resumed.push(task.ticketNo);
      return;
    }
    failResumeTask(task, result.code === 'calendar-error' ? '日历快照异常，等待补偿' : '自动恢复失败，等待重试', now);
  });
  slaLedgerRuntimeError.value = Object.values(slaResumeTasks).some((task) => ['retry', 'compensation'].includes(task.status))
    ? '存在自动恢复失败任务；工单保持挂起，可在任务台账重试或补偿'
    : '';
  return resumed;
}

/** Called on page entry as well as by the prototype timer. */
export function scanSlaResumeTasks(now = Date.now()): string[] {
  return runDueSlaResumes(now);
}

export function retrySlaScheduler(): string[] {
  Object.values(slaResumeTasks).forEach((task) => {
    if (!['retry', 'compensation'].includes(task.status)) return;
    task.status = 'retry';
    task.nextAttemptAt = Date.now();
  });
  persistRuntime();
  return runDueSlaResumes(Date.now());
}

/** Configuration affects new hold segments only. */
export function applySlaRuntimeConfig(maxSuspendHours: number): boolean {
  return Number.isFinite(maxSuspendHours) && maxSuspendHours >= 1 && maxSuspendHours <= MAX_HOLD_HOURS;
}

export const activeSlaHolds = computed(() => Object.values(ledgers).filter((ledger) => activeHold(ledger)));
export const pendingSlaResumeTasks = computed(() => Object.values(slaResumeTasks).filter((task) => ['pending', 'running', 'retry', 'compensation'].includes(task.status)));

registerCalendarReferenceSource('sla-active-clock', () => Object.values(ledgers)
  .flatMap((ledger) => ledger.clocks.filter((clock) => clock.phase !== 'stopped').map((clock) => clock.calendarId)));
registerCalendarReferenceSource('sla-open-hold', () => Object.values(ledgers)
  .filter((ledger) => activeHold(ledger))
  .flatMap((ledger) => ledger.clocks.map((clock) => clock.calendarId)));

scanSlaResumeTasks();

if (typeof window !== 'undefined') {
  window.setInterval(() => scanSlaResumeTasks(), 30_000);
  window.addEventListener('storage', (event) => {
    if (event.key !== RUNTIME_STORAGE_KEY || !event.newValue) return;
    try {
      const next = JSON.parse(event.newValue) as RuntimeStore;
      Object.keys(ledgers).forEach((key) => delete ledgers[key]);
      Object.assign(ledgers, Object.fromEntries(Object.entries(next.ledgers ?? {}).map(([key, ledger]) => [key, normalizeLedger(ledger)])));
      Object.keys(slaResumeTasks).forEach((key) => delete slaResumeTasks[key]);
      Object.assign(slaResumeTasks, next.tasks ?? {});
      syncAllTicketRowsFromLedgers();
      slaLedgerRevision.value += 1;
    } catch {
      slaLedgerLoadError.value = 'SLA 运行账本同步失败，未回退旧时钟；请重载正确数据源';
    }
  });
}
