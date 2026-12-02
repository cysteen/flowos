import { useNotifyRuleStore } from '@/stores/notifyRules';
import { useNotifyLogStore } from '@/stores/notifyLog';

import { REPORT_ASSESS_LIMIT_MIN, type RiskPoolItem } from '@/stores/riskShared';
import { FLASH_POOLS } from '@/views/tickets/types/flash';
import { resolveTicketGroupNames, type Ticket } from '@/views/tickets/types/ticket';
import { TICKETS } from '@/mock/tickets';
import { useDerivedTicketStore } from '@/stores/derivedTickets';
import { resolveNotificationRecipient, flashNotificationMembers } from './notificationRecipients';
export { flashNotificationMembers } from './notificationRecipients';
import { evaluateNotifications, type EventData, type RiskReminderEntry, type RiskReminderPhase } from './notificationEngine';

export const RISK_REMINDER_EVENTS = {
  entry: 'risk.report.submitted', near: 'risk.report.dueSoon', overdue: 'risk.report.overdue',
} as const;

function record(event: string, occurrence: string, data: EventData, kind: 'risk' | 'group', now: number) {
  const log = useNotifyLogStore();
  if (log.hasOccurrence(event, occurrence)) return [];
  const envelope = evaluateNotifications(useNotifyRuleStore().rules, event, occurrence, data, (type, fixedValue, level) =>
    resolveNotificationRecipient({ type, fixedValue, level }, data).recipients);
  return envelope.map((e) => log.emit({
    ticketNo: String(data.ticketNo), event, kind, title: e.title, content: e.content,
    receivers: [e.receiver], channel: e.channel, status: '原型留痕',
    dedupeKey: e.dedupeKey, occurrence, ruleId: e.ruleId, prototypeOnly: true, at: now,
  })).filter(Boolean);
}

export function notifyRiskReminder(
  entry: Pick<RiskPoolItem, 'id' | 'ticketNo' | 'at' | 'assignee' | 'desc' | 'reason' | 'source'>,
  phase: 'entry' | RiskReminderPhase, now = Date.now(), limit = REPORT_ASSESS_LIMIT_MIN,
) {
  const start = Date.parse(entry.at.replace(/-/g, '/'));
  if (!Number.isFinite(start)) return [];
  const ticket = TICKETS.find((t) => t.no === entry.ticketNo) ?? useDerivedTicketStore().find(entry.ticketNo);
  const elapsed = Math.max(0, (now - start) / 60_000);
  const data: EventData = {
    title: ticket?.title, ticketType: ticket?.type, source: ticket?.ticketSource,
    bizType: ticket?.businessType, productName: ticket?.product, assigneeId: ticket?.assignee ?? '',
    groupId: ticket?.groupId, groupName: ticket ? resolveTicketGroupNames(ticket)[0] : undefined,
    ticketNo: entry.ticketNo, reportId: entry.id, riskSource: entry.source,
    riskDescription: entry.desc, reportReason: entry.reason, assessorId: entry.assignee ?? '',
    assessTimeoutMin: limit, waitedMinutes: Math.floor(elapsed), remainingMinutes: limit - elapsed,
    elapsedRatio: elapsed / limit, assessDueTime: new Date(start + limit * 60_000).toLocaleString('zh-CN', { hour12: false }),
    deepLink: '/tickets/' + encodeURIComponent(entry.ticketNo),
  };
  return record(RISK_REMINDER_EVENTS[phase], JSON.stringify([entry.id, entry.ticketNo, entry.at]), data, 'risk', now);
}

export function notifyFlashCreated(ticket: Ticket, now = Date.now()) {
  return record('flash.created', JSON.stringify([ticket.no, ticket.createdAt]), {
    ticketNo: ticket.no, title: ticket.title, productName: ticket.product ?? '',
    ticketType: ticket.type, source: ticket.ticketSource ?? '', bizType: ticket.businessType ?? '',
    groupId: FLASH_POOLS.l2.groupId, groupName: FLASH_POOLS.l2.groupName,
    skillMemberIds: flashNotificationMembers(), deepLink: '/tickets/' + encodeURIComponent(ticket.no),
    creatorId: '', assigneeId: ticket.assignee ?? '', customerName: ticket.customer ?? '', customerPhone: ticket.customerPhone ?? '',
  }, 'group', now);
}

export type ScheduledRiskReport = RiskReminderEntry & Pick<RiskPoolItem, 'desc' | 'reason' | 'source'>;
