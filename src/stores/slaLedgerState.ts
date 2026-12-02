export type SlaSceneKey = 'hold' | 'product-rd' | 'tech-support' | 'after-sales';

export interface SlaStateClock {
  kind?: 'first' | 'whole' | 'node' | 'callback';
  phase: 'running' | 'paused' | 'stopped';
  remainingAtAnchorMs: number;
  totalPausedMs: number;
  frozenAt?: number;
  frozenRemainingMs?: number;
  frozenDueAt?: number;
  closedAt?: number;
  stopOutcome?: 'met' | 'breached' | 'void';
}

export interface SlaStateHold {
  startedAt: number;
  scene: SlaSceneKey;
  endedAt?: number;
  resumeCause?: string;
}

export interface ClosableSlaLedger {
  clocks: SlaStateClock[];
  holds: SlaStateHold[];
}

export interface SlaClockClosure<TClock extends SlaStateClock = SlaStateClock> {
  clock: TClock;
  outcome?: 'met' | 'breached' | 'void';
}

export interface SlaClockCloseTarget {
  kind?: SlaStateClock['kind'];
  outcome?: SlaStateClock['stopOutcome'];
}

export interface SlaStateAnomaly {
  id: string;
  eventId: string;
  at: number;
  previousStatus: string;
  nextStatus: string;
  reason: string;
}

export type SlaPauseCompensationStatus = 'pending' | 'retry' | 'technical-exception' | 'completed';

export interface SlaPauseCompensationState {
  id: string;
  eventId: string;
  ticketNo: string;
  scene: SlaSceneKey;
  previousStatus: string;
  nextStatus: string;
  eventAt: number;
  status: SlaPauseCompensationStatus;
  attempts: number;
  createdAt: number;
  updatedAt: number;
  nextRetryAt: number;
  lastError?: string;
  completedAt?: number;
  resolution?: 'paused' | 'scene-exited' | 'ticket-terminal';
  resolutionNote?: string;
}

export const SLA_PAUSE_COMPENSATION_MAX_ATTEMPTS = 5;

export type SlaSceneTransition =
  | { action: 'none' }
  | { action: 'pause'; scene: SlaSceneKey }
  | { action: 'resume' }
  | { action: 'close' }
  | { action: 'invalid'; reason: string };

const TERMINAL_STATUSES = new Set([
  '已结案', '已关闭', '已强结', '已升级投诉', '已升级外投',
  '已转咨询', '已转建议', '已转商机', '已取消', '直接结案',
]);

export function isTerminalSlaStatus(status: string): boolean {
  return TERMINAL_STATUSES.has(status);
}

export type SlaPauseCompensationDisposition =
  | 'retry-unavailable'
  | 'pause'
  | 'scene-exited'
  | 'ticket-terminal';

/**
 * Guard a retry with the ticket's current business state. The callback shape keeps
 * this decision executable in tests while production supplies the real effects.
 */
export function executeSlaPauseCompensationGuard<T>(input: {
  ticketRegistered: boolean;
  recordScene: SlaSceneKey;
  currentScene?: SlaSceneKey;
  currentStatusTerminal: boolean;
}, actions: {
  pause: () => T;
  closeTerminal: () => T;
}): { disposition: SlaPauseCompensationDisposition; result?: T } {
  if (!input.ticketRegistered) return { disposition: 'retry-unavailable' };
  if (input.currentStatusTerminal) {
    return { disposition: 'ticket-terminal', result: actions.closeTerminal() };
  }
  if (input.currentScene !== input.recordScene) return { disposition: 'scene-exited' };
  return { disposition: 'pause', result: actions.pause() };
}

export function planSlaSceneTransition(input: {
  currentScene?: SlaSceneKey;
  previousScene?: SlaSceneKey;
  nextScene?: SlaSceneKey;
  nextStatusTerminal: boolean;
  currentSceneEnabled: boolean;
}): SlaSceneTransition {
  const { currentScene, previousScene, nextScene, nextStatusTerminal, currentSceneEnabled } = input;
  if (currentScene) {
    if (nextScene === currentScene && currentSceneEnabled) return { action: 'none' };
    if (previousScene !== currentScene) {
      return { action: 'invalid', reason: `当前暂停场景为${currentScene}，事件来源场景为${previousScene ?? '非暂停状态'}` };
    }
    if (nextScene && nextScene !== currentScene) {
      return { action: 'invalid', reason: `不允许从${currentScene}直接切换到${nextScene}` };
    }
    if (nextStatusTerminal) return { action: 'close' };
    return { action: 'resume' };
  }

  if (nextScene) {
    if (previousScene && previousScene !== nextScene) {
      return { action: 'invalid', reason: `无活动暂停时收到${previousScene}到${nextScene}的直接切换事件` };
    }
    return { action: 'pause', scene: nextScene };
  }
  return { action: 'none' };
}

/** Close active paused clocks in place. Paused time is accumulated but never consumed. */
export function closePausedSlaState(ledger: ClosableSlaLedger, now: number): number {
  const hold = ledger.holds.find((item) => item.endedAt == null);
  if (!hold) return 0;
  return closeSlaClockStates(
    ledger,
    ledger.clocks.filter((clock) => clock.phase === 'paused').map((clock) => ({ clock })),
    now,
    true,
  );
}

/** Select every matching active clock, including multiple clocks with the same kind. */
export function selectSlaClockClosures<TClock extends SlaStateClock>(
  clocks: TClock[],
  targets: SlaClockCloseTarget[],
  closeAllActive = false,
): SlaClockClosure<TClock>[] {
  const targetsByKind = new Map<SlaStateClock['kind'], SlaClockCloseTarget[]>();
  targets.forEach((target) => {
    const matches = targetsByKind.get(target.kind) ?? [];
    matches.push(target);
    targetsByKind.set(target.kind, matches);
  });
  const activeByKind = new Map<SlaStateClock['kind'], SlaStateClock[]>();
  clocks.forEach((clock) => {
    if (clock.phase === 'stopped') return;
    const matches = activeByKind.get(clock.kind) ?? [];
    matches.push(clock);
    activeByKind.set(clock.kind, matches);
  });
  const commonTerminalOutcome = closeAllActive && targets.length > 0
    && targets.every((target) => target.outcome === targets[0].outcome)
    ? targets[0].outcome
    : undefined;

  return clocks.flatMap((clock) => {
    if (clock.phase === 'stopped') return [];
    const kindTargets = targetsByKind.get(clock.kind);
    if (!closeAllActive && !kindTargets) return [];
    const kindClocks = activeByKind.get(clock.kind) ?? [];
    const clockIndex = kindClocks.indexOf(clock);
    const outcome = kindTargets?.length === kindClocks.length
      ? kindTargets[clockIndex]?.outcome
      : commonTerminalOutcome;
    return [{ clock, outcome }];
  });
}

/** Production state transition used by both normal clock-closing actions and paused closure. */
export function closeSlaClockStates<TClock extends SlaStateClock>(
  ledger: { clocks: TClock[]; holds: SlaStateHold[] },
  closures: SlaClockClosure<TClock>[],
  now: number,
  closeActiveHold = false,
): number {
  const hold = ledger.holds.find((item) => item.endedAt == null);
  const pausedMs = hold ? Math.max(0, now - hold.startedAt) : 0;
  let affected = 0;

  closures.forEach(({ clock, outcome }) => {
    if (clock.phase === 'stopped') return;
    const remaining = clock.phase === 'paused'
      ? (clock.frozenRemainingMs ?? clock.remainingAtAnchorMs)
      : clock.remainingAtAnchorMs;
    if (clock.phase === 'paused') clock.totalPausedMs += pausedMs;
    clock.phase = 'stopped';
    clock.remainingAtAnchorMs = remaining;
    clock.closedAt = now;
    clock.stopOutcome = outcome ?? (remaining < 0 ? 'breached' : 'met');
    delete clock.frozenAt;
    delete clock.frozenRemainingMs;
    delete clock.frozenDueAt;
    affected += 1;
  });

  if (closeActiveHold && hold) {
    hold.endedAt = now;
    hold.resumeCause = 'ticket-closed';
  }
  return affected;
}

function validDateTimeParts(year: number, month: number, day: number, hour: number, minute: number, second: number): boolean {
  if (month < 1 || month > 12 || day < 1 || hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function localDateTime(year: number, month: number, day: number, hour: number, minute: number, second: number, ms = 0): number | undefined {
  if (!validDateTimeParts(year, month, day, hour, minute, second)) return undefined;
  const date = new Date(year, month - 1, day, hour, minute, second, ms);
  if (
    date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day
    || date.getHours() !== hour || date.getMinutes() !== minute || date.getSeconds() !== second
  ) return undefined;
  return date.getTime();
}

/** Strictly parse persisted business-history timestamps; invalid values use the explicit fallback. */
export function parseSlaBusinessEventAt(raw: string | undefined, fallback: number): number {
  const value = raw?.trim();
  if (!value) return fallback;

  const today = value.match(/^今天\s+(\d{2}):(\d{2}):(\d{2})$/);
  if (today) {
    const base = new Date(fallback);
    return localDateTime(
      base.getFullYear(), base.getMonth() + 1, base.getDate(),
      Number(today[1]), Number(today[2]), Number(today[3]),
    ) ?? fallback;
  }

  const local = value.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
  if (local) {
    return localDateTime(
      Number(local[1]), Number(local[2]), Number(local[3]),
      Number(local[4]), Number(local[5]), Number(local[6]),
    ) ?? fallback;
  }

  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})?$/);
  if (!iso) return fallback;
  const parts = iso.slice(1, 7).map(Number);
  if (!validDateTimeParts(parts[0], parts[1], parts[2], parts[3], parts[4], parts[5])) return fallback;
  if (iso[8] && iso[8] !== 'Z') {
    const offset = iso[8].match(/^[+-](\d{2}):(\d{2})$/);
    if (!offset || Number(offset[1]) > 23 || Number(offset[2]) > 59) return fallback;
  }
  const parsed = iso[8]
    ? Date.parse(value)
    : localDateTime(parts[0], parts[1], parts[2], parts[3], parts[4], parts[5], Number((iso[7] ?? '').padEnd(3, '0')) || 0);
  return parsed !== undefined && Number.isFinite(parsed) ? parsed : fallback;
}

export function createSlaPauseCompensationScheduler(options: {
  scan: (now: number) => void;
  nextDueAt: () => number | undefined;
  now?: () => number;
  setTimer?: (run: () => void, delay: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}) {
  let running = false;
  let timer: unknown;
  const now = options.now ?? Date.now;
  const setTimer = options.setTimer ?? ((run, delay) => window.setTimeout(run, delay));
  const clearTimer = options.clearTimer ?? ((id) => window.clearTimeout(id as number));

  const schedule = () => {
    if (!running) return;
    if (timer !== undefined) clearTimer(timer);
    timer = undefined;
    const dueAt = options.nextDueAt();
    if (dueAt === undefined || !Number.isFinite(dueAt)) return;
    timer = setTimer(tick, Math.max(0, dueAt - now()));
  };
  const tick = () => {
    timer = undefined;
    options.scan(now());
    schedule();
  };
  const start = () => {
    if (running) return;
    running = true;
    schedule();
  };
  const notify = () => schedule();
  const dispose = () => {
    running = false;
    if (timer !== undefined) clearTimer(timer);
    timer = undefined;
  };
  return { start, notify, tick, dispose };
}

export function freezeSlaClockAtEvent(
  clock: SlaStateClock,
  eventAt: number,
  remainingMs: number,
  dueAt?: number,
): void {
  clock.phase = 'paused';
  clock.remainingAtAnchorMs = remainingMs;
  clock.frozenAt = eventAt;
  clock.frozenRemainingMs = remainingMs;
  clock.frozenDueAt = dueAt;
}

export function stableSlaEventId(
  ticketNo: string,
  previousStatus: string,
  nextStatus: string,
  businessEventId?: string,
): string {
  return businessEventId?.trim()
    ? `${ticketNo}:event:${businessEventId.trim()}`
    : `${ticketNo}:status:${previousStatus || 'none'}->${nextStatus || 'none'}`;
}

export function markSlaEventProcessed(processedEventIds: string[], eventId: string): boolean {
  if (processedEventIds.includes(eventId)) return false;
  processedEventIds.push(eventId);
  return true;
}

export function recordSlaAnomaly(
  anomalies: SlaStateAnomaly[],
  eventId: string,
  at: number,
  previousStatus: string,
  nextStatus: string,
  reason: string,
): boolean {
  const id = `sla-anomaly:${eventId}:${reason}`;
  if (anomalies.some((item) => item.id === id)) return false;
  anomalies.push({ id, eventId, at, previousStatus, nextStatus, reason });
  return true;
}

export function createSlaPauseCompensation(input: {
  eventId: string;
  ticketNo: string;
  scene: SlaSceneKey;
  previousStatus: string;
  nextStatus: string;
  eventAt: number;
  error: string;
  now: number;
}): SlaPauseCompensationState {
  return {
    id: `sla-pause-compensation:${input.eventId}`,
    eventId: input.eventId,
    ticketNo: input.ticketNo,
    scene: input.scene,
    previousStatus: input.previousStatus,
    nextStatus: input.nextStatus,
    eventAt: input.eventAt,
    status: 'pending',
    attempts: 0,
    createdAt: input.now,
    updatedAt: input.now,
    nextRetryAt: input.now,
    lastError: input.error,
  };
}

export function failSlaPauseCompensation(
  record: SlaPauseCompensationState,
  error: string,
  now: number,
  maxAttempts = SLA_PAUSE_COMPENSATION_MAX_ATTEMPTS,
): void {
  record.attempts += 1;
  record.updatedAt = now;
  record.lastError = error;
  if (record.attempts >= maxAttempts) {
    record.status = 'technical-exception';
    record.nextRetryAt = Number.MAX_SAFE_INTEGER;
    return;
  }
  record.status = 'retry';
  record.nextRetryAt = now + Math.min(30 * 60_000, 60_000 * (2 ** Math.max(0, record.attempts - 1)));
}

export function completeSlaPauseCompensation(
  record: SlaPauseCompensationState,
  now: number,
  resolution: NonNullable<SlaPauseCompensationState['resolution']> = 'paused',
  resolutionNote?: string,
): void {
  record.status = 'completed';
  record.completedAt = now;
  record.updatedAt = now;
  record.nextRetryAt = Number.MAX_SAFE_INTEGER;
  record.resolution = resolution;
  record.resolutionNote = resolutionNote;
  delete record.lastError;
}
