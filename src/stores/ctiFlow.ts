import { defineStore } from 'pinia';
import { ref } from 'vue';
import type { WorkStatus } from '@/stores/cti';
import { useUserStore } from '@/stores/user';
import { useDispatchStore } from '@/stores/dispatch';
import { TICKETS } from '@/mock/tickets';
import { isTicketClosed } from '@/views/tickets/types/ticket';
import {
  BREAK_ITEM, DEFAULT_WORK_TYPE, OUTBOUND_SUB, workStatKey, workTypeOf, workTypesOfGroup, type WorkTypeDef,
} from '@/mock/ctiWorkTypes';

/**
 * 话务条状态流水：每次工作状态 / 子状态切换记一段（人、班组、状态、子状态、起止时刻、关联工单），
 * 外呼忙碌段同样记一段（子状态记 outbound）。
 *
 * - 实时段落 localStorage（键带版本号），刷新后未结束的段以最后一次保存时刻收尾；
 * - 实际切换、演示种子、旧版本无来源流水分开；默认统计与对账只取 prototype_live。
 * - 本地事件未接入观星台；导出不代表已上报。人员/班组/工单按时段开始时快照。
 * - 只给组级统计用，不出个人排名。
 */

export const CTI_FLOW_LS_KEY = 'flowos-cti-status-flow';
/** v4：来源、身份快照、边界与本地事件；v3保留为legacy_local，不伪造成新埋点。 */
export const CTI_FLOW_VERSION = 4;
export const WORKSTATE_TIME_ZONE = 'Asia/Shanghai';
export const WORKSTATE_HEARTBEAT_GAP_MS = 90_000;
export type FlowDataSource = 'live' | 'demo';
export type FlowEndReason = 'state_change' | 'sign_out' | 'group_change' | 'identity_change'
  | 'connection_lost' | 'page_exit' | 'refresh_recovery' | 'heartbeat_gap';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** 实时段保留天数（与种子覆盖范围一致，覆盖「本月」与跨月的自定义区间）；只影响载入时的过滤，缓存结构不变 */
const KEEP_DAYS = 62;
/** 种子覆盖近 62 天（含今日）的工作日：至少覆盖本月与上个月 */
const SEED_DAYS = 62;

export interface FlowSegment {
  id: string;
  who: string;
  groupId: string | null;
  status: WorkStatus;
  /** 就绪：工作类型 key；小休：小休原因；忙碌：outbound；未就绪：null */
  sub: string | null;
  start: number;
  /** 进行中为 null */
  end: number | null;
  ticketNo: string | null;
  source: 'prototype_live' | 'demo_seed' | 'legacy_local';
  sessionId?: string;
  /** 原型名册工号；生产统一人员ID尚待对接方确认，不用姓名冒充ID。 */
  staffNo?: string | null;
  roleKey?: string;
  eligibleForGroupStats?: boolean;
  lastSeenAt?: number;
  endReason?: FlowEndReason;
}

export interface WorkstateEvent {
  eventId: string;
  eventName: 'workstate.segment_started' | 'workstate.segment_closed';
  schemaVersion: 1;
  occurredAt: number;
  recordedAt: number;
  timeZone: typeof WORKSTATE_TIME_ZONE;
  deliveryStatus: 'local_only';
  /** 对接方未确认的生产标识保持空值，禁止用原型工号或姓名冒充。 */
  tenantId: null;
  actorId: null;
  environment: 'prototype';
  timeSource: 'client_clock';
  segment: FlowSegment;
}

interface Persisted {
  version: number;
  savedAt: number;
  segments: FlowSegment[];
  events?: WorkstateEvent[];
}

export interface DistItem {
  key: string;
  label: string;
  color: string;
  ms: number;
  pct: number;
}

export interface GroupDistribution {
  items: DistItem[];
  /** 在岗时长：各工作类型（外呼计入工单处理）+ 小休（签出、未就绪不计） */
  totalMs: number;
  memberCount: number;
  /** 按人拆分：各类型时长（键同 items）、合计；只含区间内有流水的人 */
  byMember: Record<string, MemberDist>;
  /** 小休按原因拆分（meeting / training / tea / meal） */
  breakReasons: Record<string, number>;
}

export interface MemberDist {
  ms: Record<string, number>;
  /** 在岗时长：各工作类型（外呼计入工单处理）+ 小休 */
  totalMs: number;
  breakReasons: Record<string, number>;
}

/* ------------------------------------------------------------------ */
/* 种子                                                                 */
/* ------------------------------------------------------------------ */

function dayStart(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
function at(day0: number, h: number, m: number): number {
  return day0 + (h * 60 + m) * MIN;
}
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function prng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface FlowMember {
  name: string;
  groupId: string | null;
}

export interface WorkTimeGroup {
  id: string;
  label: string;
  leaders: string[];
}

/**
 * 不在工单处理组（POOL_GROUPS）与派单名册里的班组：只进工作时长统计的数据源，
 * 不进工单池、派单配置、入池规则与派单名册。投诉风险组的工作类型取字典 complaint-risk 那一份。
 */
const WORK_TIME_EXTRA_GROUPS: (WorkTimeGroup & { members: string[] })[] = [
  { id: 'complaint-risk', label: '投诉风险组', leaders: ['王组长'], members: ['罗坐席', '邓坐席', '姚坐席'] },
];

/** 实际切换与工作类型菜单使用同一首组归属，包含只统计不派单的投诉风险组。 */
export function workstateGroupOf(name: string): string | null {
  return useDispatchStore().agentOf(name)?.groupIds[0]
    ?? WORK_TIME_EXTRA_GROUPS.find((g) => g.members.includes(name))?.id ?? null;
}

/** 班组成员：智能派单坐席名册里的二线专员（所属班组取其首个处理组）+ 上表各组成员 */
export function flowMembers(): FlowMember[] {
  return [
    ...useDispatchStore().agents
      .filter((a) => a.roles.includes('二线专员'))
      .map((a) => ({ name: a.name, groupId: a.groupIds[0] ?? null })),
    ...WORK_TIME_EXTRA_GROUPS.flatMap((g) => g.members.map((name) => ({ name, groupId: g.id }))),
  ];
}

/** 班组看板可选的班组：班组长看本人任班组长的组，其余可进看板的角色看全部 */
export function teamBoardGroups(roleKey: string, name: string): WorkTimeGroup[] {
  const all = workTimeGroups();
  return roleKey === 'team-leader' ? all.filter((g) => g.leaders.includes(name)) : all;
}

/** 组员（二线专员，每人只算第一个所属组） */
export function groupMembersOf(groupId: string): FlowMember[] {
  return flowMembers().filter((m) => m.groupId === groupId);
}

/** 工作时长统计可选的班组：有成员的处理组（派单组）+ 上表各组 */
export function workTimeGroups(): WorkTimeGroup[] {
  const withMembers = new Set(flowMembers().map((m) => m.groupId));
  return [
    ...useDispatchStore().groups
      .filter((g) => withMembers.has(g.id))
      .map((g) => ({ id: g.id, label: g.label, leaders: g.leaders })),
    ...WORK_TIME_EXTRA_GROUPS.map(({ id, label, leaders }) => ({ id, label, leaders })),
  ];
}

function inProgressNos(name: string): string[] {
  return TICKETS
    .filter((t) => t.assignee === name && !t.archived && !t.isDraft && !isTicketClosed(t.nodeStatus))
    .map((t) => t.no);
}

/** 线下类型的抽取权重：组内清单越靠前越常见 */
function pickOffline(rand: () => number, types: WorkTypeDef[]): WorkTypeDef {
  const offline = types.filter((t) => t.key !== DEFAULT_WORK_TYPE);
  const w = offline.map((_, i) => offline.length - i + 1);
  let r = rand() * w.reduce((s, x) => s + x, 0);
  for (let i = 0; i < offline.length; i++) {
    r -= w[i];
    if (r <= 0) return offline[i];
  }
  return offline[0];
}

function seedDay(m: FlowMember, day0: number, out: FlowSegment[]) {
  const rand = prng(hash(`${m.name}|${new Date(day0).toDateString()}`));
  const ri = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
  const types = workTypesOfGroup(m.groupId);
  const tickets = inProgressNos(m.name);
  let n = 0;
  const push = (status: WorkStatus, sub: string | null, start: number, end: number, ticketNo: string | null = null) => {
    if (end <= start) return;
    out.push({ id: `seed-${m.name}-${day0}-${n++}`, who: m.name, groupId: m.groupId, status, sub, start, end, ticketNo, source: 'demo_seed' });
  };
  const pickTicket = () => (tickets.length && rand() < 0.65 ? tickets[ri(0, tickets.length - 1)] : null);

  /** 就绪时段内的工作排布：工单处理与线下类工作交替，穿插少量外呼 */
  const fill = (from: number, to: number) => {
    let t = from;
    while (t < to - 5 * MIN) {
      const r = rand();
      if (r < 0.1) {
        const end = Math.min(to, t + ri(3, 12) * MIN);
        const no = pickTicket();
        push('busy', OUTBOUND_SUB, t, end, no);
        t = end;
      } else if (r < 0.55) {
        const end = Math.min(to, t + ri(20, 60) * MIN);
        push('ready', DEFAULT_WORK_TYPE, t, end);
        t = end;
      } else {
        const type = pickOffline(rand, types);
        const end = Math.min(to, t + ri(15, 75) * MIN);
        const no = type.linkTicket ? pickTicket() : null;
        push('ready', type.key, t, end, no);
        t = end;
      }
    }
    if (t < to) push('ready', DEFAULT_WORK_TYPE, t, to);
  };

  const signIn = at(day0, 9, ri(0, 8));
  const ready = signIn + ri(2, 5) * MIN;
  push('logged_in', null, signIn, ready);
  const mealStart = at(day0, 12, ri(0, 10));
  const mealEnd = at(day0, 13, ri(25, 35));
  fill(ready, mealStart);
  push('break', 'meal', mealStart, mealEnd);

  const dayEnd = at(day0, 18, ri(0, 15));
  const hasMeeting = rand() < 0.25;
  const hasTea = rand() < 0.4;
  let t = mealEnd;
  if (hasMeeting) {
    const ms = at(day0, 14, ri(0, 30));
    fill(t, ms);
    const me = ms + ri(40, 70) * MIN;
    push('break', rand() < 0.3 ? 'training' : 'meeting', ms, me);
    t = me;
  }
  if (hasTea) {
    const ts = Math.max(t + 20 * MIN, at(day0, 15, ri(20, 50)));
    fill(t, ts);
    const te = ts + ri(10, 15) * MIN;
    push('break', 'tea', ts, te);
    t = te;
  }
  fill(t, dayEnd);
}

/** 整日种子按「当日 + 成员名单」缓存：同一天内只生成一次，每次调用只按此刻截断 */
let seedCache: { key: string; segs: FlowSegment[] } | null = null;

/** 近 62 天（含今日）工作日种子；今日只取到此刻 */
function buildSeed(now: number): FlowSegment[] {
  const today = dayStart(now);
  const members = flowMembers();
  const key = `${today}|${members.map((m) => `${m.name}:${m.groupId}`).join(',')}`;
  if (seedCache?.key !== key) {
    const out: FlowSegment[] = [];
    for (let i = SEED_DAYS - 1; i >= 0; i--) {
      const d0 = dayStart(today - i * DAY + 12 * 60 * MIN);
      const wd = new Date(d0).getDay();
      if (wd === 0 || wd === 6) continue;
      members.forEach((m) => seedDay(m, d0, out));
    }
    seedCache = { key, segs: out };
  }
  return seedCache.segs
    .filter((s) => s.start < now)
    .map((s) => (s.end != null && s.end > now ? { ...s, end: now } : s));
}

/* ------------------------------------------------------------------ */
/* store                                                                */
/* ------------------------------------------------------------------ */

/** 时段只计到已观测心跳；断线空窗不因打开看板或导出而补算。 */
function observedEnd(s: FlowSegment, now: number): number {
  return Math.min(s.end ?? s.lastSeenAt ?? s.start, now);
}

/** 上海业务日切片，半开区间；切片不制造状态切换事件，也不改原时段ID。 */
export function workstateDaySlices(s: FlowSegment, from: number, to: number, now: number) {
  const rows: { segmentId: string; businessDate: string; start: number; end: number; durationMs: number }[] = [];
  const offset = 8 * 60 * MIN;
  const end = Math.min(observedEnd(s, now), to);
  for (let start = Math.max(s.start, from); start < end;) {
    const nextDay = Math.floor((start + offset) / DAY) * DAY + DAY - offset;
    const until = Math.min(end, nextDay);
    rows.push({ segmentId: s.id, businessDate: new Date(start + offset).toISOString().slice(0, 10), start, end: until, durationMs: until - start });
    start = until;
  }
  return rows;
}

/** 与D9当前班组名单口径对账；调组前的原始时段保留，排除原因显式列出。 */
export function reconcileWorkstateSegments(segs: FlowSegment[], groupId: string, members: string[], from: number, to: number, now: number) {
  const rows = segs.filter((s) => s.source === 'prototype_live' && s.groupId === groupId).flatMap((s) => {
    const statKey = workStatKey(s.status, s.sub);
    const exclusionReason = !s.eligibleForGroupStats ? 'not_second_line' : !members.includes(s.who)
      ? 'not_current_group_member' : !statKey ? 'not_on_duty' : null;
    return workstateDaySlices(s, from, to, now).map((slice) => ({
      ...slice, who: s.who, staffNo: s.staffNo ?? null, groupId: s.groupId, roleKey: s.roleKey ?? null,
      status: s.status, sub: s.sub, ticketNo: s.ticketNo, sessionId: s.sessionId ?? null,
      source: s.source, statKey, includedInBoard: exclusionReason === null, exclusionReason,
    }));
  });
  const byTypeMs: Record<string, number> = {};
  const byBusinessDateMs: Record<string, number> = {};
  for (const row of rows) {
    if (!row.includedInBoard || !row.statKey) continue;
    byTypeMs[row.statKey] = (byTypeMs[row.statKey] ?? 0) + row.durationMs;
    byBusinessDateMs[row.businessDate] = (byBusinessDateMs[row.businessDate] ?? 0) + row.durationMs;
  }
  return { rows, totalMs: Object.values(byTypeMs).reduce((a, b) => a + b, 0), byTypeMs, byBusinessDateMs };
}

function readCache(): Persisted | null {
  try {
    const raw = localStorage.getItem(CTI_FLOW_LS_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Persisted;
    return v && [3, CTI_FLOW_VERSION].includes(v.version) && Array.isArray(v.segments) ? v : null;
  } catch {
    return null;
  }
}

export const useCtiFlowStore = defineStore('ctiFlow', () => {
  const cached = readCache();
  const keepFrom = dayStart(Date.now()) - KEEP_DAYS * DAY;
  /** 上次会话未结束的段：以最后一次保存时刻收尾（页面关闭 / 刷新即视为结束） */
  const segments = ref<FlowSegment[]>(
    (cached?.segments ?? [])
      .filter((s) => Number.isFinite(s.start) && s.start >= keepFrom && s.start <= Date.now())
      .map((s) => cached?.version === 3
        ? { ...s, source: 'legacy_local' as const, end: s.end ?? Math.max(s.start, Math.min(Date.now(), cached.savedAt)) }
        : { ...s }),
  );
  const keptIds = new Set(segments.value.map((s) => s.id));
  const events = ref<WorkstateEvent[]>((cached?.version === 4 && Array.isArray(cached.events) ? cached.events : [])
    .filter((e) => keptIds.has(e.segment.id)));
  const storageStatus = ref<'saved' | 'memory_only'>('saved');
  const sessionId = globalThis.crypto?.randomUUID?.() ?? `session-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let seq = segments.value.length;

  function save() {
    try {
      const v: Persisted = {
        version: CTI_FLOW_VERSION, savedAt: Date.now(),
        segments: segments.value,
        events: events.value,
      };
      localStorage.setItem(CTI_FLOW_LS_KEY, JSON.stringify(v));
      storageStatus.value = 'saved';
    } catch {
      storageStatus.value = 'memory_only';
    }
  }

  function me() {
    const user = useUserStore();
    const agent = useDispatchStore().agentOf(user.name);
    const groupId = workstateGroupOf(user.name);
    return { who: user.name, groupId, staffNo: agent?.staffNo ?? null, roleKey: user.roleKey,
      eligibleForGroupStats: user.roleKey === 'agent-l2' && groupId !== null };
  }

  function openOf(who: string): FlowSegment | undefined {
    for (let i = segments.value.length - 1; i >= 0; i--) {
      const s = segments.value[i];
      if (s.source === 'prototype_live' && s.who === who) return s.end == null ? s : undefined;
    }
    return undefined;
  }

  function event(s: FlowSegment, closed: boolean) {
    const eventId = `${s.id}:${closed ? 'closed' : 'started'}`;
    if (events.value.some((e) => e.eventId === eventId)) return;
    events.value.push({ eventId, eventName: closed ? 'workstate.segment_closed' : 'workstate.segment_started',
      schemaVersion: 1, occurredAt: closed ? s.end! : s.start, recordedAt: Date.now(), timeZone: WORKSTATE_TIME_ZONE,
      deliveryStatus: 'local_only', tenantId: null, actorId: null, environment: 'prototype',
      timeSource: 'client_clock', segment: { ...s } });
  }

  function close(s: FlowSegment, at: number, reason: FlowEndReason) {
    if (s.end != null) return;
    s.end = Math.max(s.start, at);
    s.endReason = reason;
    event(s, true);
  }

  function openSegment(status: WorkStatus, sub: string | null, ticketNo: string | null, now: number) {
    const s: FlowSegment = { id: `${sessionId}-${seq++}`, ...me(), status, sub, start: now, end: null,
      ticketNo, source: 'prototype_live', sessionId, lastSeenAt: now };
    segments.value.push(s);
    event(s, false);
  }

  /** 浏览器断线不是CTI服务端断线凭证；仅收口本机观测，不补未观测时间。 */
  function interrupt(reason: 'connection_lost' | 'page_exit' | 'identity_change') {
    const now = Date.now();
    for (const s of segments.value) {
      if (s.source !== 'prototype_live' || s.end != null) continue;
      const last = s.lastSeenAt ?? s.start;
      close(s, reason === 'page_exit' && now - last <= WORKSTATE_HEARTBEAT_GAP_MS ? now : last, reason);
    }
    save();
  }

  /** 状态/子态/工单/人员归组变化开新段；同值不重复埋点，签出只收口。 */
  function transition(status: WorkStatus, sub: string | null, ticketNo: string | null) {
    const identity = me();
    const { who } = identity;
    if (!who) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { interrupt('connection_lost'); return; }
    const now = Date.now();
    for (const s of segments.value) {
      if (s.source === 'prototype_live' && s.end == null && s.who !== who) close(s, s.lastSeenAt ?? s.start, 'identity_change');
    }
    const open = openOf(who);
    const gap = open && now - (open.lastSeenAt ?? open.start) > WORKSTATE_HEARTBEAT_GAP_MS;
    const sameGroup = open?.groupId === identity.groupId && open?.roleKey === identity.roleKey && open?.staffNo === identity.staffNo;
    if (open && !gap && sameGroup && open.status === status && open.sub === sub && open.ticketNo === ticketNo) {
      open.lastSeenAt = now; save(); return;
    }
    if (open) close(open, gap ? open.lastSeenAt ?? open.start : now,
      gap ? 'heartbeat_gap' : status === 'offline' ? 'sign_out' : !sameGroup ? 'group_change' : 'state_change');
    if (status !== 'offline') {
      openSegment(status, sub, ticketNo, now);
    }
    save();
  }

  /** 进行中段的定时落盘，刷新后以此收尾 */
  function heartbeat() {
    const s = openOf(me().who);
    if (s) transition(s.status, s.sub, s.ticketNo);
    else save();
  }

  function allSegments(now: number, source: FlowDataSource): FlowSegment[] {
    return source === 'demo' ? buildSeed(now) : segments.value.filter((s) => s.source === 'prototype_live');
  }

  /** 组级时长分布：本组各工作类型、小休的时长与占比（合计＝在岗时长；外呼通话计入工单处理） */
  function distribution(groupId: string, from: number, to: number, now: number = Date.now(), source: FlowDataSource = 'live'): GroupDistribution {
    const segs = allSegments(now, source);
    const types = workTypesOfGroup(groupId);
    const ms: Record<string, number> = {};
    const members = new Set<string>();
    const byMember: Record<string, { ms: Record<string, number>; breakReasons: Record<string, number> }> = {};
    const breakReasons: Record<string, number> = {};
    // 只取本组统计人数口径内的人（二线专员、按第一个所属组归）；班组长等其他角色签入话务条的流水不计入
    const inScope = new Set(groupMembersOf(groupId).map((m) => m.name));
    segs.forEach((s) => {
      if (s.groupId !== groupId || !inScope.has(s.who) || (source === 'live' && !s.eligibleForGroupStats)) return;
      const a = Math.max(s.start, from);
      const b = Math.min(source === 'demo' ? s.end ?? now : observedEnd(s, now), to, now);
      if (b <= a) return;
      const key = workStatKey(s.status, s.sub);
      if (!key) return;
      members.add(s.who);
      ms[key] = (ms[key] ?? 0) + (b - a);
      const mm = (byMember[s.who] ??= { ms: {}, breakReasons: {} });
      mm.ms[key] = (mm.ms[key] ?? 0) + (b - a);
      if (key === BREAK_ITEM.key) {
        const r = s.sub ?? 'meeting';
        breakReasons[r] = (breakReasons[r] ?? 0) + (b - a);
        mm.breakReasons[r] = (mm.breakReasons[r] ?? 0) + (b - a);
      }
    });
    const defs = [
      ...types.map((t) => ({ key: t.key, label: t.label, color: t.color })),
      { key: BREAK_ITEM.key, label: BREAK_ITEM.label, color: BREAK_ITEM.color },
    ];
    // 历史段里本组已停用的类型也计入，避免合计少算（插在小休之前）
    Object.keys(ms).forEach((k) => {
      if (!defs.some((d) => d.key === k)) {
        const t = workTypeOf(k);
        if (t) defs.splice(defs.length - 1, 0, { key: t.key, label: t.label, color: t.color });
      }
    });
    const total = defs.reduce((s, d) => s + (ms[d.key] ?? 0), 0);
    const items = defs.map((d) => ({ ...d, ms: ms[d.key] ?? 0, pct: total ? ((ms[d.key] ?? 0) / total) * 100 : 0 }));
    const keys = new Set(defs.map((d) => d.key));
    const memberRows: Record<string, MemberDist> = {};
    Object.entries(byMember).forEach(([who, v]) => {
      const rowMs: Record<string, number> = {};
      keys.forEach((k) => { rowMs[k] = v.ms[k] ?? 0; });
      memberRows[who] = {
        ms: rowMs, totalMs: Object.values(rowMs).reduce((s, x) => s + x, 0), breakReasons: v.breakReasons,
      };
    });
    return { items, totalMs: total, memberCount: members.size, byMember: memberRows, breakReasons };
  }

  function exportReconciliation(groupId: string, from: number, to: number, now = Date.now()) {
    const members = groupMembersOf(groupId).map((m) => m.name);
    const reconciliation = reconcileWorkstateSegments(segments.value, groupId, members, from, to, now);
    const ids = new Set(segments.value.filter((s) => s.source === 'prototype_live' && s.groupId === groupId
      && s.start <= Math.min(to, now) && observedEnd(s, now) >= from).map((s) => s.id));
    const board = distribution(groupId, from, to, now, 'live');
    return {
      schemaVersion: 1, exportedAt: now, timeZone: WORKSTATE_TIME_ZONE,
      integration: { mode: 'local_only', uploaded: false, endpoint: null, storageStatus: storageStatus.value },
      scope: { groupId, from, to, memberNames: members, memberCount: members.length,
        statistics: 'group_work_distribution', personalPerformance: 'excluded',
        externalAssessmentScope: 'pending_confirmation', tenantId: null, identityMapping: 'prototype_staff_number_only' },
      segments: segments.value.filter((s) => ids.has(s.id)).map((s) => ({ ...s })),
      events: events.value.filter((e) => ids.has(e.segment.id)).map((e) => ({ ...e, segment: { ...e.segment } })),
      reconciliation: { ...reconciliation, boardTotalMs: board.totalMs, differenceMs: reconciliation.totalMs - board.totalMs },
      excludedLegacySegments: segments.value.filter((s) => s.source === 'legacy_local').length,
      limitations: ['single_browser_local_evidence', 'client_clock', 'not_server_received', 'production_identity_and_tenant_mapping_pending'],
    };
  }

  let recovered = false;
  for (const s of segments.value) {
    if (s.source === 'prototype_live' && s.end == null) {
      close(s, Math.min(Date.now(), s.lastSeenAt ?? cached?.savedAt ?? s.start), 'refresh_recovery');
      recovered = true;
    }
  }
  if (recovered) save();

  return {
    segments, events, storageStatus,
    transition, heartbeat, interrupt, distribution, exportReconciliation,
  };
});
