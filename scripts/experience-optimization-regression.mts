import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveRiskHistoryScope,
  resolveStableIdentityAccount,
  riskReminderOccurrence,
} from '../src/domain/experienceOptimization.ts';
import {
  attachmentCountLabel,
  countAttachmentFiles,
  emptyAttachmentCountSummary,
} from '../src/views/tickets/types/operationTabs.ts';
import {
  attachmentCountFromTicketDetail,
  fetchAttachmentCount,
  setAttachmentCountMockScenario,
} from '../src/mock/attachmentCount.ts';

const platformAuth = {
  admin: { authorizedTenantIds: ['t1', 't4'], managedGroupNames: ['受理一组'] },
};
assert.deepEqual(resolveRiskHistoryScope(platformAuth, 'unknown', null, ['受理一组'], true), {
  authorizedTenantIds: [],
  managedGroupNames: [],
});
assert.deepEqual(resolveRiskHistoryScope(platformAuth, 'admin', null, [], true).authorizedTenantIds, ['t1', 't4']);
assert.deepEqual(resolveRiskHistoryScope(platformAuth, 'tenant-user', 't6', ['受理一组'], false), {
  authorizedTenantIds: ['t6'],
  managedGroupNames: ['受理一组'],
});

const directory = [
  { accountId: '1001', domainAccount: 'zhangsan', displayName: '张三' },
  { accountId: '1002', domainAccount: 'zhangsan2', displayName: '张三' },
  { accountId: '1003', domainAccount: 'lisi', displayName: '李四' },
];
assert.equal(resolveStableIdentityAccount(directory, 'zhangsan', () => true), '1001');
assert.equal(resolveStableIdentityAccount(directory, '张三', () => true), null);
assert.equal(resolveStableIdentityAccount(directory, '李四', (id) => id === '1003'), '1003');
assert.notEqual(
  riskReminderOccurrence('t1', 'rr-1', 'WO-1', '2026-11-22 10:00:00'),
  riskReminderOccurrence('t4', 'rr-1', 'WO-1', '2026-11-22 10:00:00'),
);

const source = (relative: string) => fs.readFileSync(path.resolve(relative), 'utf8');
const submission = source('src/views/tickets/composables/createWorkSubmission.ts');
const freezeAt = submission.indexOf('const escalationRecipients');
const mutateAt = submission.indexOf('applySourceResult(item, ticket, source)');
assert.ok(freezeAt > -1 && mutateAt > -1 && freezeAt < mutateAt, 'recipient snapshot must be frozen before source mutation');
assert.ok(submission.includes('recipientSnapshot: escalationRecipients'), 'notification must receive the frozen recipient snapshot');

const riskStore = source('src/stores/riskReports.ts');
assert.ok(riskStore.includes("LS_KEY_PREFIX = 'flowos-risk-reports:'"), 'risk persistence must be tenant-partitioned');
assert.ok(riskStore.includes('tenantId,'), 'new reports must persist their creation tenant');
const notifyLog = source('src/stores/notifyLog.ts');
assert.ok(notifyLog.includes('tenantId !== activeTenantId.value'), 'inactive tenant delivery must use its own partition');
const managedNotifications = source('src/notifications/managedNotifications.ts');
assert.ok(managedNotifications.includes('if (!identity) return null;'), 'managed notices must reject recipients without a stable account');
assert.ok(!managedNotifications.includes('receiverIds: identity ? [identity.accountId] : []'), 'managed notices must not emit empty recipient ids');
const workbench = source('src/views/tickets/TicketWorkbenchView.vue');
assert.ok(workbench.includes('r.tenantId === tenant.currentTenantId'), 'risk badge must count only the active tenant');

const aggregate = countAttachmentFiles(
  [
    { id: 'a1', name: 'a.txt', size: '1 KB', uploadedAt: '', uploadedBy: 'A' },
    { id: 'a2', name: 'b.txt', size: '1 KB', uploadedAt: '', uploadedBy: 'A', deleted: true },
  ],
  [{
    id: 'l1', url: '', phone: '', senderName: '', senderAccount: '', sentAt: '', source: '工单短信',
    expired: false, uploaded: true, updatedAt: '', filesLoadState: 'complete',
    files: [
      { id: 'c1', name: 'c.txt', note: '', uploadedAt: '', revoked: false },
      { id: 'c2', name: 'd.txt', note: '', uploadedAt: '', revoked: true },
    ],
  }],
  { agent: 'complete', customer: 'complete' },
);
assert.deepEqual(
  { agent: aggregate.agent.loaded, customer: aggregate.customer.loaded, total: aggregate.total.loaded },
  { agent: 1, customer: 1, total: 2 },
  'aggregate fixture must exclude deleted and revoked files',
);
assert.equal(attachmentCountLabel(emptyAttachmentCountSummary('error').total), '—');

const attachmentTicketNo = 'DEMO-ATTACHMENT-PARTIAL';
const detailCount = attachmentCountFromTicketDetail(attachmentTicketNo);
assert.equal(detailCount.status, 'ready', 'ticket detail must directly contain the aggregate response');
setAttachmentCountMockScenario(attachmentTicketNo, 'partial');
const partialCount = await fetchAttachmentCount({ ticketNo: attachmentTicketNo, reason: 'tab-enter' });
assert.equal(partialCount.status, 'partial');
assert.match(attachmentCountLabel(partialCount.total), /^已加载 /);
setAttachmentCountMockScenario(attachmentTicketNo, 'error');
await assert.rejects(
  fetchAttachmentCount({ ticketNo: attachmentTicketNo, reason: 'tab-enter' }),
  /attachment-count-mock-error/,
);

const attachmentTypes = source('src/views/tickets/types/operation.ts');
assert.ok(attachmentTypes.includes('data.attachmentCount ?? emptyAttachmentCountSummary()'), 'main tab must consume aggregate count');
const attachmentTab = source('src/views/tickets/components/operation/tabs/OpAttachmentHistoryTab.vue');
assert.ok(attachmentTab.includes('props.count ?? emptyAttachmentCountSummary()'), 'sub tabs must consume aggregate count');
const operationTabs = source('src/views/tickets/composables/useOperationTabs.ts');
assert.ok(operationTabs.includes('attachmentCountFromTicketDetail'), 'ticket detail must carry attachmentCount');
assert.ok(operationTabs.includes('fetchAttachmentCount({ ticketNo, reason })'), 'count refresh must send only ticketNo and reason');
assert.ok(!operationTabs.includes("?? { agent: 'complete', customer: 'complete' }"), 'missing scope must never default to complete');
const processTabs = source('src/views/tickets/components/operation/OpProcessTabs.vue');
assert.ok(processTabs.includes("emit('attachment-count-refresh')"), 'entering attachment tab must request one aggregate refresh');
const operationView = source('src/views/tickets/StandardTicketOperationView.vue');
assert.ok(operationView.includes("refreshAttachmentCount('upload')"), 'successful upload must refresh aggregate count');

console.log('experience optimization regression: 26/26 checks passed');
