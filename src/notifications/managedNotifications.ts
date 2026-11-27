import { useNotifyRuleStore } from '@/stores/notifyRules';
import { useNotifyLogStore } from '@/stores/notifyLog';

import { REPORT_ASSESS_LIMIT_MIN, type RiskPoolItem } from '@/stores/riskShared';
import { FLASH_POOLS } from '@/views/tickets/types/flash';
import { resolveTicketGroupNames, type Ticket } from '@/views/tickets/types/ticket';
import { TICKETS } from '@/mock/tickets';
import { useDerivedTicketStore } from '@/stores/derivedTickets';
import { useTenantStore } from '@/stores/tenant';
import { resolveNotificationRecipient, flashNotificationMembers } from './notificationRecipients';
import { resolveActiveNotificationIdentity } from './notificationIdentity';
export { flashNotificationMembers } from './notificationRecipients';
import { evaluateNotifications, type EventData, type RiskReminderEntry, type RiskReminderPhase } from './notificationEngine';
import { riskReminderOccurrence } from '@/domain/experienceOptimization';
import {
  COMPLAINT_ESCALATION_EVENT,
  complaintEscalationDedupeKey,
  complaintEscalationOccurrence,
  isSameNoticeAccount,
  selectComplaintInAppEnvelope,
} from '@/domain/complaintEscalationNotice';

export const RISK_REMINDER_EVENTS = {
  entry: 'risk.report.submitted', near: 'risk.report.dueSoon', overdue: 'risk.report.overdue',
} as const;

function record(
  event: string,
  occurrence: string,
  data: EventData,
  kind: 'risk' | 'group' | 'upgrade',
  now: number,
  eventTenantId?: string,
) {
  const log = useNotifyLogStore();
  const tenantId = eventTenantId ?? useTenantStore().currentTenantId ?? 't1';
  if (log.hasOccurrence(event, occurrence, tenantId)) return [];
  const envelope = evaluateNotifications(useNotifyRuleStore().rules, event, occurrence, data, (type, fixedValue, level) =>
    resolveNotificationRecipient({ type, fixedValue, level }, data).recipients);
  return envelope.map((e) => {
    const identity = resolveActiveNotificationIdentity(e.receiver, tenantId);
    // Managed notices are personal deliveries. Fail closed when the configured
    // recipient cannot be resolved to an active, stable account in this tenant.
    if (!identity) return null;
    return log.emit({
      ticketNo: String(data.ticketNo),
      targetTicketNo: typeof data.newTicketNo === 'string' ? data.newTicketNo : undefined,
      tenantId,
      event,
      kind,
      title: e.title,
      content: e.content,
      receivers: [identity.displayName],
      receiverIds: [identity.accountId],
      channel: e.channel,
      status: '未读',
      dedupeKey: e.dedupeKey,
      occurrence,
      ruleId: e.ruleId,
      prototypeOnly: true,
      at: now,
    });
  }).filter(Boolean);
}

export function notifyRiskReminder(
  entry: Pick<RiskPoolItem, 'id' | 'ticketNo' | 'at' | 'assignee' | 'desc' | 'reason' | 'source'> & { tenantId: string },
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
  return record(
    RISK_REMINDER_EVENTS[phase],
    riskReminderOccurrence(entry.tenantId, entry.id, entry.ticketNo, entry.at),
    data,
    'risk',
    now,
    entry.tenantId,
  );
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

export type ComplaintEscalationNoticeOutcome =
  | { status: 'sent'; count: number }
  | { status: 'skipped'; reason: 'same-person' | 'no-previous-assignee' | 'invalid-recipient' | 'duplicate' | 'no-enabled-rule' }
  | { status: 'delivery-failed'; reason: 'storage-unavailable' | 'runtime-error' };

/**
 * 升级投诉成功通知：调用点必须位于“新单与原单关系已提交”之后。
 * 同人不做重复提醒；无原处理人不猜测收件人。业务发生键保证重复提交也只留一条。
 */
export function notifyComplaintEscalated(input: {
  source: Ticket;
  target: Ticket;
  previousAssigneeId?: string | null;
  tenantId: string;
  operatorId: string;
  operatorName: string;
  at?: number;
}): ComplaintEscalationNoticeOutcome {
  const tenantId = input.tenantId.trim();
  const log = useNotifyLogStore();
  const occurrence = complaintEscalationOccurrence(tenantId, input.source.no, input.target.no);
  const finish = (outcome: ComplaintEscalationNoticeOutcome) => {
    log.recordDiagnostic({
      tenantId,
      event: COMPLAINT_ESCALATION_EVENT,
      ticketNo: input.source.no,
      targetTicketNo: input.target.no,
      occurrence,
      status: outcome.status,
      reason: outcome.status === 'sent' ? `sent:${outcome.count}` : outcome.reason,
      at: input.at,
    });
    return outcome;
  };
  try {
  const previousAssigneeId = input.previousAssigneeId?.trim();
  if (!previousAssigneeId) return finish({ status: 'skipped', reason: 'no-previous-assignee' });
  const recipient = resolveActiveNotificationIdentity(previousAssigneeId, tenantId);
  if (!recipient) return finish({ status: 'skipped', reason: 'invalid-recipient' });
  if (isSameNoticeAccount(recipient, input.operatorId)) {
    return finish({ status: 'skipped', reason: 'same-person' });
  }
  const completedAt = input.at ?? Date.now();
  if (log.hasOccurrence(COMPLAINT_ESCALATION_EVENT, occurrence, tenantId)) {
    return finish({ status: 'skipped', reason: 'duplicate' });
  }
  const data: EventData = {
    ticketNo: input.source.no,
    newTicketNo: input.target.no,
    title: input.source.title,
    ticketType: input.source.type,
    source: input.source.ticketSource ?? '',
    bizType: input.source.businessType ?? '',
    productName: input.source.product ?? '',
    prevAssigneeId: recipient.accountId,
    operatorId: input.operatorId,
    operatorName: input.operatorName,
    completedAt: new Date(completedAt).toLocaleString('zh-CN', { hour12: false }),
    deepLink: '/tickets/' + encodeURIComponent(input.target.no),
  };
  const envelopes = evaluateNotifications(
    useNotifyRuleStore().rules,
    COMPLAINT_ESCALATION_EVENT,
    occurrence,
    data,
    (type, fixedValue, level) => resolveNotificationRecipient({ type, fixedValue, level }, data).recipients,
  );
  const envelope = selectComplaintInAppEnvelope(
    envelopes,
    recipient.accountId,
    (receiver) => resolveActiveNotificationIdentity(receiver, tenantId)?.accountId ?? null,
  );
  if (!envelope) return finish({ status: 'skipped', reason: 'no-enabled-rule' });
  const sent = log.emit({
    ticketNo: input.source.no,
    targetTicketNo: input.target.no,
    tenantId,
    event: COMPLAINT_ESCALATION_EVENT,
    kind: 'upgrade',
    title: envelope.title,
    content: envelope.content,
    receivers: [recipient.displayName],
    receiverIds: [recipient.accountId],
    channel: '站内信',
    status: '未读',
    dedupeKey: complaintEscalationDedupeKey(
      tenantId,
      input.source.no,
      input.target.no,
      recipient.accountId,
    ),
    occurrence,
    ruleId: envelope.ruleId,
    prototypeOnly: true,
    at: completedAt,
  });
  if (sent?.deliveryState === 'memory-only') {
    return finish({ status: 'delivery-failed', reason: 'storage-unavailable' });
  }
  return sent
    ? finish({ status: 'sent', count: 1 })
    : finish({ status: 'skipped', reason: 'duplicate' });
  } catch {
    return finish({ status: 'delivery-failed', reason: 'runtime-error' });
  }
}

export type ScheduledRiskReport = RiskReminderEntry & Pick<RiskPoolItem, 'desc' | 'reason' | 'source'>;
