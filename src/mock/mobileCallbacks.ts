import { computed, onScopeDispose, shallowReactive } from 'vue';
import { defineStore } from 'pinia';
import dayjs from 'dayjs';
import { PROTOTYPE_TODAY } from '@/config/prototypeDate';
import type { ContactRecord } from '@/views/tickets/types/operationTabs';
import type { TimelineEntry } from '@/views/tickets/types/ticketDetail';

// 同源的两个演示入口共用脱敏的 CC 事件。原型没有真实拨号、录音或派单接口。
const prefix = 'flowos:mobile-callback:v1:';
type Request = {
  ticketId: string;
  ticketNo: string;
  operator: string;
  recipient: '客户' | '最终联系人';
  phone: string;
};
type DemoCall = Request & { id: string; created: number; startedAt: string; missed: boolean };
type Signal = '坐席接听' | '客户振铃' | '客户接通' | '客户挂机' | '客户未接' | '通话中' | '话后处理';
type Event = { signal: Signal; at: string; talkDuration?: string };

// 坐席工作状态与客户线路事件分别接收。坐席已接、工作状态为通话中都不能判定客户接通。
function snapshot(call: DemoCall, events: Event[]) {
  const agentStates = events.filter(e => e.signal === '通话中' || e.signal === '话后处理');
  const time = (signal: Signal) => events.find(e => e.signal === signal)?.at;
  const ringingAt = time('客户振铃');
  const connectedAt = time('客户接通');
  const completion = events.find(e => e.signal === '客户挂机' || e.signal === '客户未接');
  const endedAt = completion?.at;
  const status = connectedAt ? (endedAt ? '已接通' : '客户通话中')
    : endedAt ? '客户未接听' : ringingAt ? '客户振铃中' : time('坐席接听') ? '坐席已接听，等待客户' : '正在回拨坐席';
  const { id, ticketNo, ticketId, operator, recipient, phone, startedAt } = call;
  const contact: ContactRecord = {
    id, operator, when: startedAt, kind: 'call', title: '手机回拨 · ' + recipient, emoji: '📞',
    summary: `呼叫号码: ${phone} | 状态: ${status}${completion?.talkDuration ? ' | 通话时长: ' + completion.talkDuration : ''}`,
    callSpan: { startedAt, ringingAt, connectedAt, endedAt },
    callEndReason: time('客户挂机') ? '客户挂机' : null,
    // 坐席回拨阶段没有客户振铃时间，不能用发起时间代替。
    mobileCallback: true,
  };
  const entry: TimelineEntry = {
    id, when: startedAt, category: 'comm', action: 'phone', who: operator, role: '处理人员',
    how: '手机回拨', what: [
      `平台回拨 · ${recipient} ${phone} · ${status}`,
      completion?.talkDuration && '通话时长 ' + completion.talkDuration,
      contact.callEndReason && '结束原因 ' + contact.callEndReason,
    ].filter(Boolean).join(' · '),
    callSpan: { startedAt, connectedAt, endedAt: endedAt ?? '' },
  };
  return { id, ticketId, ticketNo, contact, entry, agentStates, created: call.created };
}

// 仅模拟 CC 事件源。按通话标识回放已到达的事件，页面刷新、重复通知不会重复落单。
function demoEvents(missed: boolean): [number, Signal][] {
  const events: [number, Signal][] = [[1500, '坐席接听'], [1500, '通话中'], [3000, '客户振铃']];
  if (!missed) events.push([6000, '客户接通']);
  events.push([10000, missed ? '客户未接' : '客户挂机'], [10000, '话后处理']);
  return events;
}

export const useMobileCallbacks = defineStore('mobile-callback-demo', () => {
  const calls = shallowReactive(new Map<string, ReturnType<typeof snapshot>>());
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  // 旧版每次刷新从原型当天 12:00 重新计时。以最早一通的显示时间为锚，
  // 按真实发起时间差还原两端所有通话的时间轴，不改写历史 ID 或存储数据。
  const opened = Date.now();
  let offset: number | undefined;
  function now(at = Date.now()) {
    return dayjs(at + (offset ?? PROTOTYPE_TODAY.getTime() - opened)).format('YYYY-MM-DD HH:mm:ss');
  }
  function replay(raw: DemoCall) {
    offset ??= dayjs(raw.startedAt).valueOf() - raw.created;
    const call = { ...raw, startedAt: now(raw.created) };
    const elapsed = Date.now() - call.created;
    const signals = demoEvents(call.missed);
    const events = signals.filter(([delay]) => delay <= elapsed).map(([delay, signal]) => ({
      signal, at: dayjs(call.startedAt).add(delay, 'millisecond').format('YYYY-MM-DD HH:mm:ss'),
      talkDuration: signal === '客户挂机' ? '00:04' : undefined,
    }));
    calls.set(call.id, snapshot(call, events));
    clearTimeout(timers.get(call.id));
    const next = signals.find(([delay]) => delay > elapsed);
    if (next) timers.set(call.id, setTimeout(() => replay(call), next[0] - elapsed));
    else timers.delete(call.id);
  }

  function read(key: string, raw: string | null) {
    if (!key.startsWith(prefix)) return;
    const id = key.slice(prefix.length);
    if (!raw) {
      clearTimeout(timers.get(id));
      timers.delete(id);
      calls.delete(id);
      return;
    }
    try {
      const call: DemoCall = JSON.parse(raw);
      if (call.id !== id || !Number.isFinite(call.created) || !call.startedAt || !dayjs(call.startedAt).isValid()
        || !/^1\d{2}\*{4}\d{4}$/.test(call.phone)) return;
      if (Date.now() - call.created > 86400000) {
        window.localStorage.removeItem(key);
        return;
      }
      return call;
    } catch { /* 忽略损坏的演示记录 */ }
  }
  const onStorage = (event: StorageEvent) => {
    const record = event.key && read(event.key, event.newValue);
    if (record) replay(record);
  };
  if (typeof window !== 'undefined') {
    window.addEventListener?.('storage', onStorage);
    try {
      Object.keys(window.localStorage).filter(key => key.startsWith(prefix))
        .map(key => read(key, window.localStorage.getItem(key)))
        .filter((call): call is DemoCall => !!call)
        .sort((a, b) => a.created - b.created)
        .forEach(replay);
    } catch { /* 站点存储不可用时仅在当前页演示 */ }
  }
  onScopeDispose(() => {
    if (typeof window !== 'undefined') window.removeEventListener?.('storage', onStorage);
    timers.forEach(timer => clearTimeout(timer));
  });

  function start(request: Request) {
    const created = Date.now();
    const id = 'mw-cc-' + (globalThis.crypto?.randomUUID?.() ?? created + '-' + Math.random().toString(36).slice(2));
    const missed = typeof window !== 'undefined' && new URLSearchParams(window.location?.search).get('ccDemo') === 'missed';
    const call: DemoCall = { ...request, created, id, missed, startedAt: now(created) };
    replay(call);
    try { window.localStorage.setItem(prefix + id, JSON.stringify(call)); } catch { /* 仍可在本页走查 */ }
  }
  const records = computed(() => [...calls.values()]);
  function forTicket(ticket?: { id: string; no: string }) {
    return ticket ? records.value.filter(c => c.ticketNo === ticket.no && c.ticketId === ticket.id)
      .sort((a, b) => a.created - b.created) : [];
  }
  return { records, forTicket, start, now };
});
