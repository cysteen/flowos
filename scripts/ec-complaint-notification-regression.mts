import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createPinia, setActivePinia } from 'pinia';
import { createServer } from 'vite';
import {
  COMPLAINT_ESCALATION_EVENT,
  EXTERNAL_ESCALATION_EVENT,
  canReadPersonalNotice,
  escalationDedupeKey,
  escalationOccurrence,
} from '../src/domain/complaintEscalationNotice.ts';

const complaintOccurrence = escalationOccurrence('complaint', 't1', 'WO-OLD', 'WO-COMPLAINT');
const externalOccurrence = escalationOccurrence('external', 't1', 'WO-OLD', 'WO-EXTERNAL');
assert.match(complaintOccurrence, new RegExp(COMPLAINT_ESCALATION_EVENT.replace('.', '\\.')));
assert.match(externalOccurrence, new RegExp(EXTERNAL_ESCALATION_EVENT.replace('.', '\\.')));
assert.notEqual(complaintOccurrence, externalOccurrence, 'complaint and external upgrades are separate business events');
assert.notEqual(
  escalationDedupeKey('complaint', 't1', 'WO-OLD', 'WO-COMPLAINT', 'agent-a'),
  escalationDedupeKey('complaint', 't1', 'WO-OLD', 'WO-COMPLAINT', 'agent-b'),
  'dedupe is recipient scoped',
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
const freezeAt = submission.indexOf('freezeEscalationRecipients({');
const mutateAt = submission.indexOf('applySourceResult(item, ticket, source)');
const commitAt = submission.indexOf('const receipt = commitCreation');
const notifyAt = submission.indexOf('notifyTicketEscalated({');
assert.ok(freezeAt > -1 && freezeAt < mutateAt, 'recipient snapshot must be frozen before source mutation');
assert.ok(commitAt > -1 && notifyAt > commitAt, 'notification must be emitted only after the business transaction commits');
assert.ok(submission.includes("item.context.action === 'escalateExternal'"), 'external escalation must enter the same success notification path');
assert.ok(submission.includes("external ? '升级外投' : '升级投诉'"), 'source relation label must match the upgrade kind');

const managed = source('src/notifications/managedNotifications.ts');
assert.ok(managed.includes("channel: '站内信（原型）'"), 'prototype delivery must not claim formal IM connectivity');
assert.ok(managed.includes("status: '原型示例'"), 'prototype record must be visibly marked');
assert.ok(!managed.includes("reason: 'same-person'"), 'operator and previous assignee must not create a self-reminder exception');
assert.ok(managed.includes("{ type: 'groupMembers' }"), 'unassigned source must resolve the original group members');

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
  const { freezeEscalationRecipients, notifyTicketEscalated } = await vite.ssrLoadModule('/src/notifications/managedNotifications.ts');
  const log = useNotifyLogStore();
  await Promise.resolve();

  const sourceTicket = {
    no: 'WO-OLD', title: '原工单问题', type: '咨询', ticketSource: '电话',
    businessType: '教育', product: '学习机 T20',
  };
  const complaintTicket = { no: 'WO-COMPLAINT', title: '升级投诉单', type: '投诉', ticketSource: '内投渠道' };
  const externalTicket = { no: 'WO-EXTERNAL', title: '升级外投单', type: '投诉', ticketSource: '外投渠道' };

  const personal = freezeEscalationRecipients({
    previousAssignee: '13857985858', previousGroupId: 'line2', tenantId: 't1',
  });
  assert.equal(personal.scope, 'personal');
  assert.equal(personal.recipients.length, 1);

  const personalResult = notifyTicketEscalated({
    kind: 'complaint', source: sourceTicket, target: complaintTicket,
    recipientSnapshot: personal, tenantId: 't1',
    operatorId: '13857985858', operatorName: '张三', at: Date.parse('2026-12-02T10:00:00+08:00'),
  });
  assert.deepEqual(personalResult, { status: 'sent', count: 1 }, 'same operator still receives the confirmed reminder');
  assert.equal(log.recordsOf('WO-OLD').length, 1);
  assert.equal(log.recordsOf('WO-OLD')[0].event, COMPLAINT_ESCALATION_EVENT);
  assert.equal(log.recordsOf('WO-OLD')[0].channel, '站内信（原型）');
  assert.equal(log.recordsOf('WO-OLD')[0].status, '原型示例');

  const duplicateResult = notifyTicketEscalated({
    kind: 'complaint', source: sourceTicket, target: complaintTicket,
    recipientSnapshot: personal, tenantId: 't1',
    operatorId: '13857985858', operatorName: '张三', at: Date.parse('2026-12-02T10:00:00+08:00'),
  });
  assert.deepEqual(duplicateResult, { status: 'skipped', reason: 'duplicate' });
  assert.equal(log.recordsOf('WO-OLD').length, 1);

  const externalResult = notifyTicketEscalated({
    kind: 'external', source: sourceTicket, target: externalTicket,
    recipientSnapshot: personal, tenantId: 't1',
    operatorId: '13857985858', operatorName: '张三', at: Date.parse('2026-12-02T10:05:00+08:00'),
  });
  assert.deepEqual(externalResult, { status: 'sent', count: 1 });
  assert.equal(log.recordsOf('WO-OLD').length, 2);
  assert.equal(log.recordsOf('WO-OLD')[0].event, EXTERNAL_ESCALATION_EVENT);
  assert.match(log.recordsOf('WO-OLD')[0].title, /升级外投/);

  const group = freezeEscalationRecipients({ previousAssignee: null, previousGroupId: 'line2', tenantId: 't1' });
  assert.equal(group.scope, 'group');
  assert.ok(group.recipients.length > 0, 'the original group must resolve at least one active prototype member');
  const groupResult = notifyTicketEscalated({
    kind: 'complaint', source: { ...sourceTicket, no: 'WO-GROUP' }, target: { ...complaintTicket, no: 'WO-GROUP-NEW' },
    recipientSnapshot: group, tenantId: 't1', operatorId: 'operator-x', operatorName: '升级操作人',
    at: Date.parse('2026-12-02T11:00:00+08:00'),
  });
  assert.deepEqual(groupResult, { status: 'sent', count: group.recipients.length });
  assert.equal(log.recordsOf('WO-GROUP').length, group.recipients.length);
  assert.ok(log.recordsOf('WO-GROUP').every((record: { content: string }) => record.content.includes(group.groupName)));

  const noRecipient = freezeEscalationRecipients({ previousAssignee: null, previousGroupId: null, tenantId: 't1' });
  const skipped = notifyTicketEscalated({
    kind: 'external', source: { ...sourceTicket, no: 'WO-NONE' }, target: { ...externalTicket, no: 'WO-NONE-NEW' },
    recipientSnapshot: noRecipient, tenantId: 't1', operatorId: 'operator-x', operatorName: '升级操作人',
  });
  assert.deepEqual(skipped, { status: 'skipped', reason: 'no-recipient' });
  assert.equal(log.recordsOf('WO-NONE').length, 0);
} finally {
  await vite.close();
}

console.log('EC escalation notification regression passed');
