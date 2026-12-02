import { useNotifyRuleStore } from '@/stores/notifyRules';
import { useNotifyLogStore } from '@/stores/notifyLog';

import { REPORT_ASSESS_LIMIT_MIN, type RiskPoolItem } from '@/stores/riskShared';
import { FLASH_POOLS } from '@/views/tickets/types/flash';
import { resolveTicketGroupNames, type Ticket } from '@/views/tickets/types/ticket';
import { TICKETS } from '@/mock/tickets';
import { useDerivedTicketStore } from '@/stores/derivedTickets';
import { useDispatchStore } from '@/stores/dispatch';
import { useTenantStore } from '@/stores/tenant';
import { resolveNotificationRecipient, flashNotificationMembers } from './notificationRecipients';
import { resolveActiveNotificationIdentity, type NotificationIdentity } from './notificationIdentity';
export { flashNotificationMembers } from './notificationRecipients';
import { evaluateNotifications, type EventData, type RiskReminderEntry, type RiskReminderPhase } from './notificationEngine';
import { riskReminderOccurrence } from '@/domain/experienceOptimization';
import {
  escalationDedupeKey,
  escalationEventOf,
  escalationOccurrence,
  selectComplaintInAppEnvelope,
  type EscalationNoticeKind,
} from '@/domain/complaintEscalationNotice';

export const RISK_REMINDER_EVENTS = {
  entry: 'risk.report', near: 'risk.report', overdue: 'risk.report',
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
  entry: Pick<RiskPoolItem, 'id' | 'ticketNo' | 'at' | 'assignee' | 'desc' | 'reason' | 'source' | 'by'> & { tenantId: string },
  phase: 'entry' | RiskReminderPhase, now = Date.now(), limit = REPORT_ASSESS_LIMIT_MIN,
) {
  const start = Date.parse(entry.at.replace(/-/g, '/'));
  if (!Number.isFinite(start)) return [];
  const ticket = TICKETS.find((t) => t.no === entry.ticketNo) ?? useDerivedTicketStore().find(entry.ticketNo);
  const elapsed = Math.max(0, (now - start) / 60_000);
  const formatTime = (value: number) => new Date(value).toLocaleString('sv-SE');
  const data: EventData = {
    reminderTrigger: phase === 'entry' ? '进池' : '定扫',
    reporterName: entry.by, reportTime: formatTime(start), remainingDuration: `${Math.max(0, Math.ceil(limit - elapsed))}分钟`,
    title: ticket?.title, ticketType: ticket?.type, source: ticket?.ticketSource,
    bizType: ticket?.businessType, productName: ticket?.product, assigneeId: ticket?.assignee ?? '',
    groupId: ticket?.groupId, groupName: ticket ? resolveTicketGroupNames(ticket)[0] : undefined,
    ticketNo: entry.ticketNo, reportId: entry.id, riskSource: entry.source,
    riskDescription: entry.desc, reportReason: entry.reason, assessorId: entry.assignee ?? '',
    assessTimeoutMin: limit, waitedMinutes: Math.floor(elapsed), remainingMinutes: limit - elapsed,
    elapsedRatio: elapsed / limit, assessDueTime: formatTime(start + limit * 60_000),
    deepLink: '/tickets/' + encodeURIComponent(entry.ticketNo),
  };
  return record(
    RISK_REMINDER_EVENTS[phase],
    riskReminderOccurrence(entry.tenantId, entry.id, entry.ticketNo, entry.at) + ':' + phase,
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
  | { status: 'skipped'; reason: 'no-recipient' | 'invalid-recipient' | 'duplicate' | 'no-enabled-rule' }
  | { status: 'delivery-failed'; reason: 'storage-unavailable' | 'runtime-error' };

export interface EscalationRecipientSnapshot {
  scope: 'personal' | 'group';
  groupName?: string;
  recipients: NotificationIdentity[];
  reason?: 'no-recipient' | 'invalid-recipient';
}

/** 提交前冻结接收人：有原处理人时只取该人，否则取原所属组全部有效成员。 */
export function freezeEscalationRecipients(input: {
  previousAssignee: string | null | undefined;
  previousGroupId: string | null | undefined;
  tenantId: string;
}): EscalationRecipientSnapshot {
  const tenantId = input.tenantId.trim();
  const previousAssignee = input.previousAssignee?.trim();
  if (previousAssignee) {
    const identity = resolveActiveNotificationIdentity(previousAssignee, tenantId);
    return identity
      ? { scope: 'personal', recipients: [identity] }
      : { scope: 'personal', recipients: [], reason: 'invalid-recipient' };
  }

  const groupId = input.previousGroupId?.trim();
  if (!groupId) return { scope: 'group', recipients: [], reason: 'no-recipient' };
  const directory = useDispatchStore();
  const groupName = directory.groups.find((group) => group.id === groupId)?.label ?? groupId;
  const memberNames = resolveNotificationRecipient(
    { type: 'groupMembers' },
    { groupId, groupName },
  ).recipients;
  const byAccount = new Map<string, NotificationIdentity>();
  memberNames.forEach((name) => {
    const identity = resolveActiveNotificationIdentity(name, tenantId);
    if (identity) byAccount.set(identity.accountId, identity);
  });
  const recipients = [...byAccount.values()];
  return recipients.length
    ? { scope: 'group', groupName, recipients }
    : { scope: 'group', groupName, recipients: [], reason: 'no-recipient' };
}

/**
 * 升级成功通知：调用点必须位于“新单创建且新旧单关系已提交”之后。
 * 原型只写入站内通知与原单通知记录，不代表正式 IM 已发送。
 */
export function notifyTicketEscalated(input: {
  kind: EscalationNoticeKind;
  source: Ticket;
  target: Ticket;
  recipientSnapshot: EscalationRecipientSnapshot;
  tenantId: string;
  operatorId: string;
  operatorName: string;
  at?: number;
}): ComplaintEscalationNoticeOutcome {
  const tenantId = input.tenantId.trim();
  const event = escalationEventOf(input.kind);
  const log = useNotifyLogStore();
  const occurrence = escalationOccurrence(input.kind, tenantId, input.source.no, input.target.no);
  const finish = (outcome: ComplaintEscalationNoticeOutcome) => {
    log.recordDiagnostic({
      tenantId,
      event,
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
  const recipients = input.recipientSnapshot.recipients;
  if (!recipients.length) {
    return finish({ status: 'skipped', reason: input.recipientSnapshot.reason ?? 'no-recipient' });
  }
  const completedAt = input.at ?? Date.now();
  const data: EventData = {
    ticketNo: input.source.no,
    newTicketNo: input.target.no,
    title: input.source.title,
    ticketType: input.source.type,
    source: input.source.ticketSource ?? '',
    bizType: input.source.businessType ?? '',
    productName: input.source.product ?? '',
    escalationRecipientIds: recipients.map((recipient) => recipient.accountId),
    recipientScope: input.recipientSnapshot.scope === 'group' ? '班组' : '个人',
    groupName: input.recipientSnapshot.groupName ?? '',
    operatorId: input.operatorId,
    operatorName: input.operatorName,
    completedAt: new Date(completedAt).toLocaleString('zh-CN', { hour12: false }),
    deepLink: '/tickets/' + encodeURIComponent(input.target.no),
  };
  const envelopes = evaluateNotifications(
    useNotifyRuleStore().rules,
    event,
    occurrence,
    data,
    (type, fixedValue, level) => resolveNotificationRecipient({ type, fixedValue, level }, data).recipients,
  );
  let sentCount = 0;
  let matchedCount = 0;
  let deliveryFailed = false;
  for (const recipient of recipients) {
    const envelope = selectComplaintInAppEnvelope(
      envelopes,
      recipient.accountId,
      (receiver) => resolveActiveNotificationIdentity(receiver, tenantId)?.accountId ?? null,
    );
    if (!envelope) continue;
    matchedCount += 1;
    const sent = log.emit({
      ticketNo: input.source.no,
      targetTicketNo: input.target.no,
      tenantId,
      event,
      kind: 'upgrade',
      title: envelope.title,
      content: envelope.content,
      receivers: [recipient.displayName],
      receiverIds: [recipient.accountId],
      channel: '站内信（原型）',
      status: '原型示例',
      dedupeKey: escalationDedupeKey(
        input.kind,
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
    if (sent?.deliveryState === 'memory-only') deliveryFailed = true;
    else if (sent) sentCount += 1;
  }
  if (sentCount) return finish({ status: 'sent', count: sentCount });
  if (deliveryFailed) return finish({ status: 'delivery-failed', reason: 'storage-unavailable' });
  return finish({ status: 'skipped', reason: matchedCount ? 'duplicate' : 'no-enabled-rule' });
  } catch {
    return finish({ status: 'delivery-failed', reason: 'runtime-error' });
  }
}

export type ScheduledRiskReport = RiskReminderEntry & Pick<RiskPoolItem, 'desc' | 'reason' | 'source' | 'by'>;
