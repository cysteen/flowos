export const COMPLAINT_ESCALATION_EVENT = 'ticket.escalateComplaint';
export const EXTERNAL_ESCALATION_EVENT = 'ticket.escalateExternal';

export type EscalationNoticeKind = 'complaint' | 'external';

export function escalationEventOf(kind: EscalationNoticeKind): string {
  return kind === 'external' ? EXTERNAL_ESCALATION_EVENT : COMPLAINT_ESCALATION_EVENT;
}

export interface ComplaintNoticeEnvelope {
  channel: string;
  receiver: string;
}

export function escalationOccurrence(
  kind: EscalationNoticeKind,
  tenantId: string,
  sourceTicketNo: string,
  targetTicketNo: string,
): string {
  return JSON.stringify([
    tenantId.trim(),
    escalationEventOf(kind),
    sourceTicketNo.trim(),
    targetTicketNo.trim(),
  ]);
}

export function escalationDedupeKey(
  kind: EscalationNoticeKind,
  tenantId: string,
  sourceTicketNo: string,
  targetTicketNo: string,
  recipientAccountId: string,
): string {
  return JSON.stringify([
    tenantId.trim(),
    escalationEventOf(kind),
    sourceTicketNo.trim(),
    targetTicketNo.trim(),
    recipientAccountId.trim(),
  ]);
}

export function selectComplaintInAppEnvelope<T extends ComplaintNoticeEnvelope>(
  envelopes: T[],
  recipientAccountId: string,
  resolveAccountId: (receiver: string) => string | null,
): T | null {
  return envelopes.find((envelope) =>
    envelope.channel === '站内信'
    && resolveAccountId(envelope.receiver) === recipientAccountId,
  ) ?? null;
}

export function canReadPersonalNotice(input: {
  activeTenantId: string;
  requestedTenantId: string;
  recordTenantId: string;
  recipientId: string;
  receiverIds: string[];
}): boolean {
  const recipientId = input.recipientId.trim();
  return !!recipientId
    && input.activeTenantId === input.requestedTenantId
    && input.recordTenantId === input.requestedTenantId
    && input.receiverIds.includes(recipientId);
}
