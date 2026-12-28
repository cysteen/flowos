import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPinia, disposePinia } from 'pinia';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { compileScript, parse } from 'vue/compiler-sfc';
import { routeLocationKey } from 'vue-router';
import { runnerImport, transformWithOxc } from 'vite';

// 同一模块图内切换演示账号，验证审批中心和工单详情的共享状态。
const entry = 'virtual:mobile-role-approvals';
const { module: { useMobileWork, useMobileApprovals, approvalTypes, mobileProfiles, WorkApprovals } } = await runnerImport(entry, {
  root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  plugins: [{
    name: 'mobile-role-approvals',
    resolveId(id) { if (id === entry) return '\0' + entry; },
    load(id) {
      if (id === '\0' + entry) return `
        export { useMobileWork } from '@/views/mobile/work/model';
        export { useMobileApprovals, approvalTypes } from '@/views/mobile/work/mobileApprovals';
        export { mobileProfiles } from '@/views/mobile/work/mobileRoles';
        export { default as WorkApprovals } from '@/views/mobile/work/WorkApprovals.vue';
      `;
      // 仅渲染审批列表，未打开的详情和类型面板不参与测试。
      if (id.endsWith('/WorkSheet.vue') || id.endsWith('/WorkApprovalSheet.vue')) return 'export default {}';
    },
    transform(source, id) {
      if (!id.endsWith('/WorkApprovals.vue')) return;
      const { descriptor, errors } = parse(source, { filename: id });
      assert.deepEqual(errors, []);
      const { content } = compileScript(descriptor, {
        id: 'WorkApprovals', inlineTemplate: true, templateOptions: { ssr: true },
      });
      return transformWithOxc(content, id + '.ts', { lang: 'ts' });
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

const approvalScopes = ['todo', 'done', 'mine'];

test('审批筛选只包含挂起、关闭和强结三种实际审批流程', () => {
  assert.deepEqual(approvalTypes, ['申请挂起', '申请关闭', '工单强结审批']);
});

test('审批首页按固定顺序显示三个页签及可见计数，无待审批时显示 0 和暂无数据', async ctx => {
  for (const [role, todo, done, mine] of [
    ['team-leader', 3, 3, 0], ['agent-l2', 0, 0, 1], ['qa', 0, 0, 0], ['ops-monitor', 0, 0, 0],
  ]) {
    const pinia = createPinia();
    ctx.after(() => disposePinia(pinia));
    const app = createSSRApp(WorkApprovals).use(pinia);
    app.provide(routeLocationKey, { name: 'm-approvals' });
    const work = useMobileWork(pinia);
    work.login();
    assert.ok(work.switchRole(role));
    const html = await renderToString(app);
    const tabs = html.match(/<div\b[^>]*aria-label="审批范围"[^>]*>([\s\S]*?)<\/div>/)?.[1];
    assert.ok(tabs, role + ' 缺少审批范围');
    const captions = Array.from(tabs.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g),
      match => match[1].replace(/<[^>]+>|\s/g, ''));
    assert.deepEqual(captions, ['待审批' + todo, '已审批' + done, '我申请的' + mine], role);
    assert.equal(html.includes('暂无数据'), todo === 0, role);
    assert.equal((html.match(/<article\b/g) ?? []).length, todo, role + ' 默认只列出本人待审批');
  }
});

function checkCounts(store, todo, done, mine) {
  assert.deepEqual(store.scopes, approvalScopes);
  assert.deepEqual(approvalScopes.map(key => store.rows.filter(row => row[key]).length), [todo, done, mine]);
  assert.equal(store.count, todo, '底部角标只统计本人待审批');
  for (const row of store.rows) {
    assert.ok(row.todo || row.done || row.mine, row.id + ' 不属于本人任何范围');
    for (const field of ['team', 'cc', 'ccNos']) assert.ok(!(field in row), '审批行仍返回 ' + field);
  }
}

// 只用于该来源没有其他本人申请的场景，同时检查切换身份前保留的旧行和旧单号。
function checkHidden(store, row) {
  assert.ok(!store.rows.some(item => item.id === row.id), row.id + ' 不应出现在列表中');
  assert.equal(row.canViewTicket, false);
  assert.equal(store.source(row.no), undefined, row.no + ' 不能通过审批入口访问');
  assert.equal(store.canWithdraw(row), false);
  for (const action of ['通过', '驳回', '免审', '撤回']) {
    assert.equal(store.canReview(row, action), false, action);
    assert.equal(store.decide(row.id, action, '复核原因'), false, action);
  }
}

scenario('十种身份仅有待审批、已审批、我申请的，列表、计数和来源按本人身份隔离', (work, store) => {
  assert.equal(mobileProfiles.length, 10);
  work.switchRole('team-leader');
  const force = store.rows.find(r => r.todo && r.type === '工单强结审批');
  const history = store.rows.filter(r => r.done);
  assert.ok(force && history.length === 3);
  for (const { role } of mobileProfiles) {
    assert.ok(work.switchRole(role));
    const approver = ['team-leader', 'complaint-supervisor', 'system-admin', 'ops-admin', 'tenant-admin'].includes(role);
    assert.equal(work.hasApproval, true, role);
    assert.equal(store.canApprove, approver, role);
    const leader = role === 'team-leader';
    checkCounts(store, leader ? 3 : approver ? 2 : 0, leader ? 3 : 0, role === 'agent-l2' ? 1 : 0);
    assert.equal(store.canReview(force, '免审'), approver, role);
    assert.equal(!!store.source(force.no), approver, role);
    for (const row of history) {
      if (leader) assert.ok(row.done && row.actor === work.name && store.source(row.no));
      else if (role === 'agent-l2' && row.no === 'IFLYZX-20260817-00008') {
        assert.ok(row.mine && !row.done && row.applicant === work.name && store.source(row.no));
      } else checkHidden(store, row);
    }
    if (approver) {
      assert.equal(work.canHandle(store.source(force.no)), false);
      continue;
    }
    checkHidden(store, force);
    if (role !== 'agent-l2') assert.deepEqual(store.rows, [], role);
  }
  work.logout();
  assert.deepEqual(store.scopes, []);
  assert.equal(store.canApprove, false);
  assert.equal(store.count, 0);
  assert.equal(store.rows.length, 0);
  assert.equal(store.source(force.no), undefined);
  work.login();
  checkCounts(store, 0, 0, 1);
  checkHidden(store, force);
});

scenario('不能自批，管辖组内未分配给本人的申请及来源均不可见', (work, store) => {
  work.switchRole('team-leader');
  assert.equal(store.count, 3);
  const hold = store.rows.find(r => r.todo && r.type === '申请挂起');
  const close = store.rows.find(r => r.todo && r.type === '申请关闭');
  const closeTicket = store.source(close.no);
  const holdTicket = store.source(hold.no);
  hold.applicant = work.name;
  assert.ok(hold.mine && !hold.todo && !hold.done);
  checkCounts(store, 2, 3, 1);
  assert.equal(store.source(hold.no), holdTicket);
  assert.equal(store.decide(hold.id, '通过'), false);
  work.switchRole('complaint-supervisor');
  assert.ok(work.inScope(closeTicket) && work.canView(closeTicket));
  checkHidden(store, close);
  checkCounts(store, 2, 0, 0);
  work.switchRole('system-admin');
  assert.ok(work.inScope(holdTicket) && work.canView(holdTicket));
  checkHidden(store, hold);
  checkCounts(store, 2, 0, 0);
});

scenario('来源工单越出管辖组或状态失效时禁止旧待办，已办只归审批人', (work, store) => {
  work.switchRole('team-leader');
  const r = store.rows.find(item => item.todo && item.type === '工单强结审批');
  const t = store.source(r.no);
  Object.assign(t, { groupId: 'tech', groupNames: ['技术支持组'] });
  for (const role of ['team-leader', 'complaint-supervisor']) {
    work.switchRole(role);
    checkHidden(store, r);
    assert.equal(store.count, role === 'team-leader' ? 2 : 1);
  }
  work.switchRole('tenant-admin');
  assert.ok(store.source(r.no));
  t.nodeStatus = '处理中';
  checkHidden(store, r);
  checkCounts(store, 1, 0, 0);
  t.nodeStatus = '申请强结中';
  assert.equal(store.decide(r.id, '驳回', '  '), false);
  assert.equal(store.decide(r.id, '驳回', '字'.repeat(2001)), false);
  assert.ok(r.todo && !r.done && t.nodeStatus === '申请强结中', '驳回理由超限不得消耗待办或变更来源工单');
  assert.equal(store.decide(r.id, '免审'), true);
  assert.ok(r.done && !r.todo && r.actor === work.name);
  checkCounts(store, 1, 1, 0);
  assert.equal(store.source(r.no), t);
  assert.equal(t.nodeStatus, '已强结');
  work.switchRole('ops-admin');
  assert.ok(work.inScope(t) && work.canView(t));
  checkHidden(store, r);
  checkCounts(store, 1, 0, 0);
  work.switchRole('tenant-admin');
  assert.ok(store.rows.some(item => item.id === r.id && item.done && item.decision === '免审'));
  assert.equal(store.source(r.no), t);
});

scenario('本人已审批仍受当前管辖范围约束，转出后收回原审批及来源入口', (work, store) => {
  work.switchRole('team-leader');
  const row = store.rows.find(item => item.todo && item.type === '申请关闭');
  const t = store.source(row.no);
  const home = { groupId: t.groupId, groupNames: t.groupNames };
  assert.ok(store.decide(row.id, '通过'));
  checkCounts(store, 2, 4, 0);
  assert.ok(row.done && row.actor === work.name);
  Object.assign(t, { groupId: 'tech', groupNames: ['技术支持组'] });
  assert.ok(work.canView(t) && !work.inScope(t));
  checkHidden(store, row);
  checkCounts(store, 2, 3, 0);
  Object.assign(t, home);
  checkCounts(store, 2, 4, 0);
  assert.equal(store.source(row.no), t);
  assert.equal(row.status, '已通过');
  assert.equal(store.decide(row.id, '驳回'), false);
});

function requestHold(work, store, t = work.mine.find(item => item.type === '咨询' && item.nodeStatus === '处理中')) {
  assert.ok(t);
  const form = { ...work.processForm(t), serviceType: '软件问题/其他', serviceMethod: '处理人直接解决' };
  assert.ok(work.submitFlow(t, form, { action: '申请挂起', reason: '故障', approver: work.group + '（李强）' }), work.toast);
  const row = store.rows.find(r => r.id === t.mobileApproval.code);
  assert.ok(row.mine && !row.todo);
  assert.equal(store.decide(row.id, '通过'), false);
  return { t, row };
}

scenario('质检、工单运营和同角色其他账号可查询工单，但不能沿用原申请人的审批权限', (work, store) => {
  const { t, row } = requestHold(work, store);
  assert.ok(store.canWithdraw(row));
  for (const [role, post] of [['qa'], ['ops-monitor'], ['agent-l2', 'as']]) {
    assert.ok(work.switchRole(role, post));
    assert.ok(work.hasApproval && work.canView(t));
    checkCounts(store, 0, 0, 0);
    assert.deepEqual(store.rows, []);
    checkHidden(store, row);
  }
  assert.ok(work.switchRole('agent-l2'));
  checkCounts(store, 0, 0, 2);
  assert.equal(store.source(t.no), t);
  assert.ok(store.canWithdraw(row));
  assert.equal(t.mobileApproval.code, row.id);
});

scenario('本人撤回与再次申请分离，审批组处理当前申请后不能再撤回', (work, store) => {
  work.switchRole('agent-l2');
  const first = requestHold(work, store);
  work.switchRole('team-leader');
  checkCounts(store, 4, 3, 0);
  assert.equal(store.decide(first.row.id, '撤回'), false);
  work.switchRole('agent-l2');
  assert.ok(store.decide(first.row.id, '撤回'));
  assert.equal(first.row.status, '已撤回');
  assert.ok(first.row.mine && !first.row.done && !first.row.todo);
  work.switchRole('team-leader');
  checkHidden(store, first.row);
  checkCounts(store, 3, 3, 0);
  work.switchRole('agent-l2');
  const { t, row } = requestHold(work, store, first.t);
  assert.notEqual(first.row.id, row.id);
  work.switchRole('complaint-supervisor');
  checkCounts(store, 3, 0, 0);
  // 同一工单已重新提交，来源按新申请授权，旧申请仍不可见。
  assert.ok(!store.rows.some(item => item.id === first.row.id));
  assert.equal(store.source(t.no), t);
  assert.equal(store.decide(first.row.id, '通过'), false);
  assert.ok(row.todo && !row.mine);
  assert.equal(store.decide(row.id, '免审'), false);
  assert.ok(store.decide(row.id, '通过'));
  checkCounts(store, 2, 1, 0);
  assert.ok(row.done && !row.todo && row.actor === work.name);
  assert.equal(t.nodeStatus, '已挂起');
  work.switchRole('team-leader');
  checkCounts(store, 3, 3, 0);
  checkHidden(store, row);
  work.switchRole('agent-l2');
  checkCounts(store, 0, 0, 3);
  assert.ok(store.rows.some(item => item.id === first.row.id && item.status === '已撤回'));
  assert.equal(store.source(t.no), t);
  assert.ok(row.mine && !row.done && row.status === '已通过');
  assert.equal(store.decide(row.id, '撤回'), false);
});
