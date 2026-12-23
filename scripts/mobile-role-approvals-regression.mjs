import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPinia, disposePinia } from 'pinia';
import { runnerImport } from 'vite';

// 同一模块图内切换演示账号，验证审批中心和工单详情的共享状态。
const entry = 'virtual:mobile-role-approvals';
const { module: { useMobileWork, useMobileApprovals, mobileProfiles } } = await runnerImport(entry, {
  root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  plugins: [{
    name: 'mobile-role-approvals',
    resolveId(id) { if (id === entry) return '\0' + entry; },
    load(id) {
      if (id === '\0' + entry) return `
        export { useMobileWork } from '@/views/mobile/work/model';
        export { useMobileApprovals } from '@/views/mobile/work/mobileApprovals';
        export { mobileProfiles } from '@/views/mobile/work/mobileRoles';
      `;
    },
  }],
});

function scenario(title, run) {
  test(title, ctx => {
    const pinia = createPinia();
    ctx.after(() => disposePinia(pinia));
    const work = useMobileWork(pinia);
    work.login();
    const approvals = useMobileApprovals(pinia);
    run(work, approvals);
  });
}

const approvalScopes = ['todo', 'done', 'mine', 'team', 'cc'];

scenario('十种身份共用五个审批页签，待办、抄送和来源详情按身份隔离', (work, store) => {
  assert.equal(mobileProfiles.length, 10);
  work.switchRole('team-leader');
  const force = store.rows.find(r => r.todo && r.type === '工单强结审批');
  assert.ok(force);
  for (const { role } of mobileProfiles) {
    assert.ok(work.switchRole(role));
    const approver = ['team-leader', 'complaint-supervisor', 'system-admin', 'ops-admin', 'tenant-admin'].includes(role);
    assert.equal(work.hasApproval, true, role);
    assert.deepEqual(store.scopes, approvalScopes, role);
    assert.equal(store.canApprove, approver, role);
    assert.equal(store.count, store.rows.filter(r => r.todo).length);
    assert.equal(store.canReview(force, '免审'), approver, role);
    assert.equal(!!store.source(force.no), approver || role === 'qa', role);
    if (approver) {
      assert.ok(store.count > 0);
      assert.equal(work.canHandle(store.source(force.no)), false);
      continue;
    }
    assert.equal(store.count, 0);
    assert.ok(store.rows.every(r => !r.todo && !r.done), role);
    for (const action of ['通过', '驳回', '免审', '撤回']) assert.equal(store.decide(force.id, action, '原因'), false);
    if (role === 'qa') {
      assert.ok(store.rows.length && store.rows.every(r => r.team && !r.mine && !r.cc && !store.canWithdraw(r)));
    } else if (role === 'agent-l2') {
      assert.ok(store.rows.some(r => r.mine) && store.rows.some(r => r.cc));
      assert.ok(store.rows.every(r => !r.team && (r.mine || r.cc)));
    } else assert.equal(store.rows.length, 0, role);
  }
  work.logout();
  assert.deepEqual(store.scopes, []);
  assert.equal(store.canApprove, false);
  assert.equal(store.count, 0);
  assert.equal(store.rows.length, 0);
  assert.equal(store.source(force.no), undefined);
  work.login();
  assert.deepEqual(store.scopes, approvalScopes);
  assert.equal(store.source(force.no), undefined);
});

scenario('有审批资格也不能自批或代办团队内未分配的任务', (work, store) => {
  work.switchRole('team-leader');
  assert.equal(store.count, 3);
  const hold = store.rows.find(r => r.todo && r.type === '申请挂起');
  const close = store.rows.find(r => r.todo && r.type === '申请关闭');
  hold.applicant = work.name;
  assert.ok(hold.mine && hold.team && !hold.todo);
  assert.equal(store.decide(hold.id, '通过'), false);
  work.switchRole('complaint-supervisor');
  assert.ok(close.team && !close.todo);
  assert.equal(store.decide(close.id, '通过'), false);
  work.switchRole('system-admin');
  assert.ok(hold.team && !hold.todo);
  assert.equal(store.decide(hold.id, '驳回'), false);
});

scenario('来源工单越出管辖组或状态失效时禁止旧待办，已办只归审批人', (work, store) => {
  work.switchRole('team-leader');
  const r = store.rows.find(item => item.todo && item.type === '工单强结审批');
  const t = store.source(r.no);
  Object.assign(t, { groupId: 'tech', groupNames: ['技术支持组'] });
  for (const role of ['team-leader', 'complaint-supervisor']) {
    work.switchRole(role);
    assert.equal(store.source(r.no), undefined);
    assert.equal(store.decide(r.id, '通过'), false);
  }
  work.switchRole('tenant-admin');
  assert.ok(store.source(r.no));
  t.nodeStatus = '处理中';
  assert.equal(store.decide(r.id, '免审'), false);
  t.nodeStatus = '申请强结中';
  assert.equal(store.decide(r.id, '驳回', '  '), false);
  assert.equal(store.decide(r.id, '驳回', '字'.repeat(2001)), false);
  assert.ok(r.todo && !r.done && t.nodeStatus === '申请强结中', '驳回理由超限不得消耗待办或变更来源工单');
  assert.equal(store.decide(r.id, '免审'), true);
  assert.ok(r.done && !r.todo && r.actor === work.name);
  assert.equal(t.nodeStatus, '已强结');
  work.switchRole('ops-admin');
  assert.ok(store.rows.some(item => item.id === r.id && item.team && !item.done));
  assert.equal(store.decide(r.id, '通过'), false);
});

function requestHold(work, store) {
  const t = work.mine.find(item => item.type === '咨询' && item.nodeStatus === '处理中');
  assert.ok(t);
  const form = { ...work.processForm(t), serviceType: '软件问题/其他', serviceMethod: '处理人直接解决' };
  assert.ok(work.submitFlow(t, form, { action: '申请挂起', reason: '故障', approver: work.group + '（李强）' }), work.toast);
  const row = store.rows.find(r => r.id === t.mobileApproval.code);
  assert.ok(row.mine && !row.todo);
  assert.equal(store.decide(row.id, '通过'), false);
  return { t, row };
}

scenario('工单运营可查询来源工单，但五个审批页签均无数据，不能沿用原申请人的权限', (work, store) => {
  const { t, row } = requestHold(work, store);
  assert.ok(store.canWithdraw(row));
  assert.ok(work.switchRole('ops-monitor'));
  assert.ok(work.canView(t));
  assert.equal(work.hasApproval, true);
  assert.deepEqual(store.scopes, approvalScopes);
  assert.deepEqual(store.rows, []);
  assert.equal(store.count, 0);
  assert.equal(store.source(t.no), undefined);
  assert.equal(store.canWithdraw(row), false);
  for (const action of ['通过', '驳回', '免审', '撤回']) {
    assert.equal(store.decide(row.id, action, '复核原因'), false, action);
  }
  assert.ok(work.switchRole('agent-l2'));
  assert.ok(store.canWithdraw(row));
  assert.equal(t.mobileApproval.code, row.id);
});

scenario('本人撤回与再次申请分离，审批组处理当前申请后不能再撤回', (work, store) => {
  work.switchRole('agent-l2');
  const first = requestHold(work, store);
  work.switchRole('team-leader');
  assert.equal(store.decide(first.row.id, '撤回'), false);
  work.switchRole('agent-l2');
  assert.ok(store.decide(first.row.id, '撤回'));
  assert.equal(first.row.status, '已撤回');
  const { t, row } = requestHold(work, store);
  work.switchRole('complaint-supervisor');
  assert.equal(store.decide(first.row.id, '通过'), false);
  assert.ok(row.todo && !row.mine);
  assert.equal(store.decide(row.id, '免审'), false);
  assert.ok(store.decide(row.id, '通过'));
  assert.equal(t.nodeStatus, '已挂起');
  work.switchRole('agent-l2');
  assert.ok(row.mine && !row.done && row.status === '已通过');
  assert.equal(store.decide(row.id, '撤回'), false);
});
