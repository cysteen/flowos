import { durationToMinutes, eventOf, templateOf, type NotifyRule, type RuleCondition } from '@/mock/notifyRules';
import { isSlaEligibleForNotificationAndAssessment } from '@/stores/slaLedger';

export type EventData = Record<string, string | number | boolean | string[] | undefined>;

export function matchesCondition(c: RuleCondition, data: EventData, event: string): boolean {
  const raw = data[c.field];
  if (raw === undefined || raw === null) return false;
  const f = eventOf(event)?.payload.find((x) => x.key === c.field);
  if (!f) return false;
  if (f.type === 'duration') {
    const rhs = durationToMinutes(c.value[0] ?? '', c.unit ?? 'minute');
    return Number.isFinite(Number(raw)) && Number.isFinite(rhs) && Number(raw) < rhs;
  }
  if (['eq', 'ne', 'in', 'nin'].includes(c.op)) {
    const values = Array.isArray(raw) ? raw : [String(raw)];
    const pass = values.some((v) => c.value.includes(v));
    return c.op === 'ne' || c.op === 'nin' ? !pass : pass;
  }
  const n = Number(raw), rhs = Number(c.value[0]);
  if (!Number.isFinite(n) || !Number.isFinite(rhs)) return false;
  switch (c.op) {
    case 'gt': return n > rhs;
    case 'gte': return n >= rhs;
    case 'lt': return n < rhs;
    case 'lte': return n <= rhs;
    case 'every': return n > 0 && rhs > 0 && n % rhs === 0;
    default: return false;
  }
}

export function renderNotification(raw: string, data: EventData): string | null {
  let missing = false;
  const rendered = raw.replace(/\$\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (_whole, key: string) => {
    if (data[key] === undefined) { missing = true; return ''; }
    return String(data[key]);
  });
  return missing ? null : rendered;
}

export interface NotificationEnvelope {
  ruleId: string; channel: string; title: string; content: string; receiver: string; dedupeKey: string;
}
/** 复用815规则模型；由调用方提供现有组织/字段解析，不凭空造人。 */
export function evaluateNotifications(
  rules: NotifyRule[], event: string, occurrence: string, data: EventData,
  resolve: (type: string, fixedValue?: string, level?: number) => string[],
): NotificationEnvelope[] {
  const ticketNo = typeof data.ticketNo === 'string' ? data.ticketNo : '';
  const isSlaNotification = /^sla(?:[.:]|$)/i.test(event);
  if (isSlaNotification && ticketNo && !isSlaEligibleForNotificationAndAssessment(ticketNo)) return [];
  const output: NotificationEnvelope[] = [];
  const seen = new Set<string>();
  for (const rule of rules) {
    const branch = rule.branches?.find((b) => b.conditions.every((c) => matchesCondition(c, data, event)));
    if (rule.branches && !branch) continue;
    const r = branch ? { ...rule, templates: { ...rule.templates, IM: branch.template } } : rule;
    if (!r.enabled || r.event !== event || r.audience !== 'internal'
      || !r.conditions.every((c) => matchesCondition(c, data, event))) continue;
    const allowed = eventOf(event);
    if (!allowed) continue;
    const receivers = [...new Set(r.recipients.flatMap((x) => resolve(x.type, x.fixedValue, x.level))
      .map((x) => x.trim()).filter(Boolean))];
    for (const channel of r.channels) {
      // 本轮只演示已授权的站内信/IM，不调用外部服务或短信/邮件。
      if (channel !== '站内信' && channel !== 'IM') continue;
      const raw = channel === '站内信' ? r.contents[channel] : templateOf(channel, r.templates[channel] ?? '');
      if (!raw?.body) continue;
      const content = renderNotification(raw.body, data);
      const title = renderNotification(raw.subject ?? r.name, data);
      if (content === null || title === null) continue;
      for (const receiver of receivers) {
        // 同一事件、同次业务发生、同一收件人、同一通道跨规则也只留一条。
        const dedupeKey = JSON.stringify([event, occurrence, receiver, channel]);
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        output.push({ ruleId: r.id, channel, title, content, receiver, dedupeKey });
      }
    }
  }
  return output;
}

export interface RiskReminderEntry {
  id: string; tenantId: string; ticketNo: string; at: string; status: string; notificationSchedule?: true; assignee?: string;
}
export type RiskReminderPhase = 'near' | 'overdue';
export function riskReminderPhase(at: string, now: number, limitMinutes: number): RiskReminderPhase | null {
  const start = Date.parse(at.replace(/-/g, '/'));
  if (!Number.isFinite(start) || !Number.isFinite(limitMinutes) || limitMinutes <= 0 || now < start) return null;
  const elapsed = now - start, limit = limitMinutes * 60_000;
  if (elapsed > limit) return 'overdue';
  return elapsed >= limit * 0.75 ? 'near' : null;
}
/** 注入时钟/定时器供边界测试；不以访问风险页面作为触发点。 */
export function createRiskReminderScheduler(options: {
  entries: () => RiskReminderEntry[];
  limitMinutes: () => number;
  isEnded: (ticketNo: string) => boolean;
  deliver: (entry: RiskReminderEntry, phase: RiskReminderPhase, now: number) => void;
  now?: () => number;
  /** 先发布本轮时刻，再判断/发通知，保证页面标红与通知使用同一时刻快照。 */
  syncClock?: (now: number) => void;
  interval?: (fn: () => void, ms: number) => unknown;
  clear?: (timer: unknown) => void;
}) {
  let timer: unknown, running = false, disposed = false;
  const tick = () => {
    if (disposed) return;
    const now = (options.now ?? Date.now)();
    options.syncClock?.(now);
    for (const entry of options.entries()) {
      // 仅本轮真实提交后带标记的报备进入调度；历史种子/旧缓存均不追发。
      if (!entry.notificationSchedule || !['待分派', '评估中'].includes(entry.status) || options.isEnded(entry.ticketNo)) continue;
      const phase = riskReminderPhase(entry.at, now, options.limitMinutes());
      if (phase) options.deliver(entry, phase, now);
    }
  };
  const start = () => {
    if (disposed || running) return;
    running = true;
    tick();
    timer = (options.interval ?? ((fn, ms) => window.setInterval(fn, ms)))(tick, 15_000);
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (running) (options.clear ?? ((id) => window.clearInterval(id as number)))(timer);
    running = false;
  };
  return { tick, start, dispose };
}
