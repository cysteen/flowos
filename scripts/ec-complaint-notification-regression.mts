import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createPinia, setActivePinia } from 'pinia';
import { createServer } from 'vite';
import {
  COMPLAINT_ESCALATION_EVENT,
  canReadPersonalNotice,
  complaintEscalationDedupeKey,
  complaintEscalationOccurrence,
  isSameNoticeAccount,
  selectComplaintInAppEnvelope,
} from '../src/domain/complaintEscalationNotice.ts';

const occurrence = complaintEscalationOccurrence('t1', 'WO-OLD', 'WO-NEW');
assert.equal(occurrence, complaintEscalationOccurrence('t1', 'WO-OLD', 'WO-NEW'));
assert.notEqual(occurrence, complaintEscalationOccurrence('t2', 'WO-OLD', 'WO-NEW'));
assert.notEqual(occurrence, complaintEscalationOccurrence('t1', 'WO-OLD', 'WO-NEW-2'));
assert.match(occurrence, new RegExp(COMPLAINT_ESCALATION_EVENT.replace('.', '\\.')));

const dedupe = complaintEscalationDedupeKey('t1', 'WO-OLD', 'WO-NEW', 'agent-a');
assert.equal(dedupe, complaintEscalationDedupeKey('t1', 'WO-OLD', 'WO-NEW', 'agent-a'));
assert.notEqual(dedupe, complaintEscalationDedupeKey('t1', 'WO-OLD', 'WO-NEW', 'agent-b'));

assert.equal(isSameNoticeAccount({ accountId: 'agent-a', domainAccount: 'zhangsan' }, 'agent-a'), true);
assert.equal(isSameNoticeAccount({ accountId: 'agent-a', domainAccount: 'zhangsan' }, 'zhangsan'), true);
assert.equal(isSameNoticeAccount({ accountId: 'agent-a', domainAccount: 'zhangsan' }, 'agent-b'), false);

const envelopes = [
  { id: 'wrong-channel', channel: 'IM', receiver: 'agent-a' },
  { id: 'wrong-person', channel: '站内信', receiver: 'agent-b' },
  { id: 'expected', channel: '站内信', receiver: 'agent-a' },
  { id: 'duplicate-rule', channel: '站内信', receiver: 'agent-a' },
];
assert.equal(
  selectComplaintInAppEnvelope(envelopes, 'agent-a', (receiver) => receiver)?.id,
  'expected',
);

const access = {
  activeTenantId: 't1', requestedTenantId: 't1', recordTenantId: 't1',
  recipientId: 'agent-a', receiverIds: ['agent-a'],
};
assert.equal(canReadPersonalNotice(access), true);
assert.equal(canReadPersonalNotice({ ...access, requestedTenantId: 't2' }), false);
assert.equal(canReadPersonalNotice({ ...access, recordTenantId: 't2' }), false);
assert.equal(canReadPersonalNotice({ ...access, recipientId: 'agent-b' }), false);

const source = (relative: string) => fs.readFileSync(path.resolve(relative), 'utf8');
const submission = source('src/views/tickets/composables/createWorkSubmission.ts');
const freezeAt = submission.indexOf('const previousAssigneeId');
const mutateAt = submission.indexOf('applySourceResult(item, ticket, source)');
const commitAt = submission.indexOf('const receipt = commitCreation');
const notifyAt = submission.indexOf('notifyComplaintEscalated({');
assert.ok(freezeAt > -1 && freezeAt < mutateAt, 'recipient must be frozen before source mutation');
assert.ok(commitAt > -1 && notifyAt > commitAt, 'notification must be emitted only after the business transaction commits');
assert.ok(submission.includes('tenantId: eventTenantId'), 'event tenant snapshot must be passed to notification');
assert.ok(!submission.includes("item.context.action === 'escalateExternal' && source && origin)"), 'external escalation must not emit EC notice');

const managed = source('src/notifications/managedNotifications.ts');
assert.ok(managed.includes('selectComplaintInAppEnvelope('), 'only the intended recipient/in-app envelope may be selected');
assert.ok(managed.includes("channel: '站内信'"), 'EC delivery must be in-app only');
assert.ok(managed.includes('hasOccurrence(COMPLAINT_ESCALATION_EVENT, occurrence, tenantId)'), 'dedupe lookup must be tenant scoped');
assert.ok(!managed.includes('customerPhone: input.source.customerPhone'), 'EC event must not carry the customer phone');

const notifyLog = source('src/stores/notifyLog.ts');
assert.ok(notifyLog.includes('records.value = records.value.filter((item) => item.id !== record.id)'), 'failed persistence must release the dedupe key for retry');
assert.ok(notifyLog.includes('function markRead(id: string, tenantId: string, recipientId: string): boolean'), 'mark-read must authorize tenant and recipient');
assert.ok(notifyLog.includes('canReadPersonalNotice({'), 'inbox reads must use the shared access check');

class TestStorage implements Storage {
  private values = new Map<string, string>();
  failWrites = false;
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new Error('simulated storage failure');
    this.values.set(key, value);
  }
}

const storage = new TestStorage();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: new TestStorage() });
const vite = await createServer({ root: process.cwd(), appType: 'custom', server: { middlewareMode: true } });
try {
  setActivePinia(createPinia());
  const { useTenantStore } = await vite.ssrLoadModule('/src/stores/tenant.ts');
  const tenant = useTenantStore();
  tenant.currentTenantId = 't1';
  const { useNotifyLogStore } = await vite.ssrLoadModule('/src/stores/notifyLog.ts');
  const log = useNotifyLogStore();
  await Promise.resolve();

  const input = {
    ticketNo: 'WO-OLD', targetTicketNo: 'WO-NEW', tenantId: 't1',
    event: COMPLAINT_ESCALATION_EVENT, kind: 'upgrade' as const,
    title: '原工单已升级投诉', receivers: ['原处理人'], receiverIds: ['agent-a'],
    content: '工单 WO-OLD 已升级为 WO-NEW', channel: '站内信', status: '未读',
    occurrence, dedupeKey: dedupe, prototypeOnly: true,
  };

  storage.failWrites = true;
  const failed = log.emit(input);
  assert.equal(failed?.deliveryState, 'memory-only');
  assert.equal(log.records.length, 0, 'failed delivery must not remain in the inbox');
  assert.equal(log.hasOccurrence(COMPLAINT_ESCALATION_EVENT, occurrence, 't1'), false);

  storage.failWrites = false;
  const retried = log.emit(input);
  assert.equal(retried?.deliveryState, 'stored');
  assert.equal(log.records.length, 1);
  assert.equal(log.emit(input), null, 'successful retry must consume the dedupe key exactly once');
  assert.equal(log.records.length, 1);

  assert.equal(log.inboxFor('t1', 'agent-a').length, 1);
  assert.equal(log.inboxFor('t2', 'agent-a').length, 0);
  assert.equal(log.inboxFor('t1', 'agent-b').length, 0);
  assert.equal(log.markRead(retried!.id, 't2', 'agent-a'), false);
  assert.equal(log.markRead(retried!.id, 't1', 'agent-b'), false);
  assert.equal(log.markRead(retried!.id, 't1', 'agent-a'), true);
  assert.deepEqual(log.records[0].readByIds, ['agent-a']);
} finally {
  await vite.close();
}

console.log('EC complaint notification regression: 41/41 checks passed');
