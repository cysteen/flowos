import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const approvalSource = await readFile(new URL('../src/mock/approvalCenter.ts', import.meta.url), 'utf8');
const actionSource = await readFile(new URL('../src/views/tickets/composables/opActions.ts', import.meta.url), 'utf8');
const prdSource = await readFile(
  new URL('../../../PRD/%E3%80%901215%E3%80%91SLA%E5%81%9C%E8%A1%A8%20%E4%BA%A7%E5%93%81%E9%9C%80%E6%B1%82%E6%96%87%E6%A1%A3(PRD).md', import.meta.url),
  'utf8',
);

assert.match(approvalSource, /previousNodeStatus\?: TicketStatus/);
assert.match(approvalSource, /ticketRow\.nodeStatus = '已挂起'/);
assert.match(approvalSource, /ticketRow\.nodeStatus = item\.previousNodeStatus[\s\S]*ticketStatusBeforeDecision === '申请挂起中'/);
assert.doesNotMatch(approvalSource, /decision === 'reject'\) row\.nodeStatus = '处理中'/);

const duplicateGuard = approvalSource.indexOf("code: 'duplicate'");
const approvalInsert = approvalSource.indexOf('APPROVALS.unshift(item)');
assert.ok(duplicateGuard >= 0 && approvalInsert > duplicateGuard, 'duplicate request must be refused before insertion');
assert.match(actionSource, /if \(!approvalResult\.ok \|\| !approvalResult\.item\)/);
assert.ok(
  actionSource.indexOf('if (!approvalResult.ok || !approvalResult.item)') < actionSource.indexOf("how: '提交挂起申请'"),
  'duplicate rejection must happen before timeline write',
);

assert.match(prdSource, /> 版本：v1\.4 待用户评审/);
assert.match(prdSource, /> 需求状态：待用户评审/);

console.log('sla-stop regression: 5/5 passed');
