import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  JUDGED_RISK_EXPORT_FIELDS,
  areJudgedRiskRowsStillAuthorized,
  cloneJudgedRiskFilter,
  commitJudgedRiskDecision,
  filterJudgedRiskRows,
  freezeJudgedRiskExportRows,
  judgedRiskCsv,
  queryJudgedRiskRows,
  scopeJudgedRiskRows,
  type JudgedRiskHistoryFilter,
  type JudgedRiskHistoryRow,
  type JudgedRiskHistoryScope,
} from '../src/views/ops-monitor/riskJudgedHistory.ts';

const row = (
  id: string,
  overrides: Partial<JudgedRiskHistoryRow> = {},
): JudgedRiskHistoryRow => ({
  id,
  entryId: `entry-${id}`,
  tenantId: 't1',
  businessLine: '教育服务',
  groupId: 'edu',
  groupName: '教育支持组',
  judgeVersion: 1,
  effective: true,
  orgSnapshot: { businessLine: '教育服务', groupId: 'edu', groupName: '教育支持组' },
  changeReason: '首次判定',
  ticketNo: `WO-${id}`,
  ticketTitle: '学习机问题',
  ticketStatus: '处理中',
  customer: '张三',
  product: '学习机',
  conclusion: '有风险',
  level: '中',
  source: '实时监控',
  sourceText: '实时监控',
  judgeBy: '吴投诉',
  judgeRole: '客诉专员',
  decidedAt: '2026-11-20 10:00:00',
  note: '客户要求升级处理',
  ...overrides,
});

const rows = [
  row('a', { ticketNo: 'WO-B' }),
  row('b', { tenantId: 't2' }),
  row('c', { groupId: 'hardware', groupName: '硬件缺陷组', orgSnapshot: { businessLine: '专项支持', groupId: 'hardware', groupName: '硬件缺陷组' } }),
  row('d', { effective: false, judgeVersion: 1, ticketNo: 'WO-Z', decidedAt: '2026-11-19 10:00:00' }),
  row('e', { entryId: 'entry-d', judgeVersion: 2, ticketNo: 'WO-Z', conclusion: '无风险', level: null, decidedAt: '2026-11-20 10:00:00', note: '复核后无风险' }),
  row('f', { ticketNo: 'WO-A', decidedAt: '2026-11-20 10:00:00', note: '逗号, 引号" 和\n换行' }),
];
const scope: JudgedRiskHistoryScope = { authorizedTenantIds: ['t1'], managedGroupNames: ['教育支持组'] };
assert.deepEqual(scopeJudgedRiskRows(rows, scope).map((item) => item.id), ['a', 'd', 'e', 'f']);
assert.equal(scopeJudgedRiskRows(rows, { authorizedTenantIds: [], managedGroupNames: ['教育支持组'] }).length, 0);
assert.equal(scopeJudgedRiskRows(rows, { authorizedTenantIds: ['t1'], managedGroupNames: [] }).length, 0);

const filter: JudgedRiskHistoryFilter = {
  keyword: '', from: '2026-11-01', to: '2026-11-30', includeSuperseded: false,
  conclusions: [], levels: [], sources: [], groupNames: [], judges: [],
};
assert.deepEqual(queryJudgedRiskRows(rows, scope, filter).map((item) => item.id), ['f', 'a', 'e']);
assert.deepEqual(filterJudgedRiskRows(rows, { ...filter, keyword: '  复核后  ' }).map((item) => item.id), ['e']);
assert.deepEqual(filterJudgedRiskRows(rows, { ...filter, conclusions: ['无风险'] }).map((item) => item.id), ['e']);
assert.equal(filterJudgedRiskRows(rows, { ...filter, levels: ['中'] }).every((item) => item.conclusion === '有风险'), true);
assert.equal(filterJudgedRiskRows(rows, { ...filter, includeSuperseded: true }).some((item) => item.id === 'd'), true);

const frozen = freezeJudgedRiskExportRows(rows, scope, filter);
assert.equal(frozen.length, 3);
assert.equal(areJudgedRiskRowsStillAuthorized(frozen, scope), true);
assert.equal(areJudgedRiskRowsStillAuthorized(frozen, { authorizedTenantIds: ['t1'], managedGroupNames: ['硬件缺陷组'] }), false);
frozen[0].orgSnapshot.groupName = '已修改';
assert.notEqual(rows.find((item) => item.id === frozen[0].id)?.orgSnapshot.groupName, '已修改');

const committed = commitJudgedRiskDecision([row('old', { entryId: 'same', judgeVersion: 1 })], {
  entryId: 'same', tenantId: 't1',
  orgSnapshot: { businessLine: '教育服务', groupId: 'edu', groupName: '教育支持组' },
  changeReason: '补充材料后改判', ticketNo: 'WO-NEW', ticketTitle: '改判工单', ticketStatus: '处理中',
  customer: '李四', product: '学习机', conclusion: '无风险', level: '高', source: '重点工单', sourceText: '重点工单',
  judgeBy: '秦督导', judgeRole: '投诉督导', decidedAt: '2026-11-21 12:00:00', note: '已核实',
});
assert.equal(committed.rows[0].effective, false);
assert.equal(committed.record.judgeVersion, 2);
assert.equal(committed.record.level, null);
assert.equal(committed.record.orgSnapshot.groupId, 'edu');

const csv = judgedRiskCsv([rows.find((item) => item.id === 'f')!]);
assert.equal(csv.startsWith('\uFEFF'), true);
assert.equal(JUDGED_RISK_EXPORT_FIELDS.length, 16);
assert.match(csv, /"逗号, 引号"" 和\n换行"/);
assert.equal((csv.split('\r\n')[0].match(/","/g) ?? []).length + 1, 16);
const formulaCsv = judgedRiskCsv([row('formula', { ticketTitle: '=HYPERLINK("https://example.com")', customer: '+1+1', note: '@SUM(A1:A2)' })]);
assert.match(formulaCsv, /"'=HYPERLINK\(""https:\/\/example\.com""\)"/);
assert.match(formulaCsv, /"'\+1\+1"/);
assert.match(formulaCsv, /"'@SUM\(A1:A2\)"/);

const cloned = cloneJudgedRiskFilter(filter);
cloned.conclusions.push('有风险');
assert.equal(filter.conclusions.length, 0);

const monitorSource = fs.readFileSync('src/views/ops-monitor/RiskMonitorView.vue', 'utf8');
assert.match(monitorSource, /appendDeniedJudgedRiskAudit\('当前角色无已判风险导出权限'\)/);
assert.match(monitorSource, /areJudgedRiskRowsStillAuthorized\(snapshot\.rows, judgedHistoryAuthorization\.value\)/);
assert.match(monitorSource, /await new Promise\(\(resolve\) => setTimeout\(resolve, 500\)\);\s*if \(snapshot\.invalidated\) return;/);
assert.match(monitorSource, /if \(!canExportJudgedHistory\.value \|\| !areJudgedRiskRowsStillAuthorized\(snapshot\.rows, judgedHistoryAuthorization\.value\)\)/);
assert.match(monitorSource, /localStorage\.setItem\(snapshot\.auditKey, JSON\.stringify\(nextAudits\)\)/);
assert.match(monitorSource, /appendJudgedRiskAudit\('已取消', beijingNowText\(\), '用户取消导出'\)/);
assert.match(monitorSource, /snapshot && !snapshot\.invalidated && snapshot\.attemptCount === 0/);
assert.match(monitorSource, /snapshot\.attemptCount \+= 1/);
assert.doesNotMatch(monitorSource, /JUDGED_RISK_AUDIT_KEY\}:\$\{user\.account/);

console.log('RH judged-risk history regression passed');
