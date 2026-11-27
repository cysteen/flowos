import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveRiskHistoryScope,
  resolveStableIdentityAccount,
  riskReminderOccurrence,
} from '../src/domain/experienceOptimization.ts';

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
const freezeAt = submission.indexOf('const previousAssigneeId');
const mutateAt = submission.indexOf('applySourceResult(item, ticket, source)');
assert.ok(freezeAt > -1 && mutateAt > -1 && freezeAt < mutateAt, 'prevAssigneeId must be frozen before source mutation');
assert.ok(submission.includes('previousAssigneeId,'), 'notification must receive the frozen stable id');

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

console.log('experience optimization regression: 12/12 checks passed');
