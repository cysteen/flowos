export const COMPLAINT_ESCALATION_EVENT = 'ticket.escalateComplaint';

export interface ComplaintNoticeIdentity {
  accountId: string;
  domainAccount?: string;
}

export interface ComplaintNoticeEnvelope {
  channel: string;
  receiver: string;
}

export function complaintEscalationOccurrence(
  tenantId: string,
  sourceTicketNo: string,
  targetTicketNo: string,
): string {
  return JSON.stringify([
    tenantId.trim(),
    COMPLAINT_ESCALATION_EVENT,
    sourceTicketNo.trim(),
    targetTicketNo.trim(),
  ]);
}

export function complaintEscalationDedupeKey(
  tenantId: string,
  sourceTicketNo: string,
  targetTicketNo: string,
  recipientAccountId: string,
): string {
  return JSON.stringify([
    tenantId.trim(),
    COMPLAINT_ESCALATION_EVENT,
    sourceTicketNo.trim(),
    targetTicketNo.trim(),
    recipientAccountId.trim(),
  ]);
}

export function isSameNoticeAccount(
  recipient: ComplaintNoticeIdentity,
  operatorId: string | null | undefined,
): boolean {
  const operator = operatorId?.trim();
  return !!operator && (operator === recipient.accountId || operator === recipient.domainAccount);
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
