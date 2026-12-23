import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPinia, disposePinia } from 'pinia';
import { runnerImport } from 'vite';

// node scripts/mobile-batch-regression.mjs。只加载本地演示数据，不挂载页面或连接派单服务。
const options = {
  root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  plugins: [{
    name: 'mobile-batch-isolation',
    load(id) {
      assert.doesNotMatch(id.replaceAll('\\', '/'), /\/src\/(?:stores|router)\//);
    },
  }],
};
const { module: { useMobileWork } } = await runnerImport('./src/views/mobile/work/model.ts', options);
const { module: { mobileProfiles } } = await runnerImport('./src/views/mobile/work/mobileRoles.ts', options);
const { module: { useMobileApprovals } } = await runnerImport('./src/views/mobile/work/mobileApprovals.ts', options);
const { module: { batchSelection, batchAdjustError, batchGroups, batchPoolError, canBatchAdjust } } =
  await runnerImport('./src/views/mobile/work/mobileBatch.ts', options);

function scenario(label, run) {
  test(label, ctx => {
    const pinia = createPinia();
    ctx.after(() => disposePinia(pinia));
    const work = useMobileWork(pinia);
    work.login();
    const mine = work.mine.filter(t => !batchAdjustError(t, false, work.profile));
    const input = (tickets, query, changes = {}) => ({
      target: '二线技术支持组', person: '王坐席', reason: '晚班交接', selection: batchSelection(tickets, query, work.profile), ...changes,
    });
    function reject(tickets, query, data = input(tickets, query)) {
      const state = () => JSON.stringify(work.rows.map(t => [t, work.processForm(t), work.logs(t.no)]));
      const before = state();
      assert.equal(work.batchAdjust(tickets, query, data), false);
      assert.equal(state(), before, '校验失败不能部分写入');
    }
    run({ work, mine, input, reject, pinia });
  });
}

scenario('十种身份区分查询和工作台调剂，二线仅操作本人在办单，拒绝伪造和重复选择', ({ work, mine, reject }) => {
  assert.equal(work.roleKey, 'agent-l2');
  assert.equal(mobileProfiles.length, 10);
  for (const p of mobileProfiles) {
    assert.equal(canBatchAdjust(true, p), ['team-leader', 'ops-monitor', 'complaint-supervisor'].includes(p.role), p.role);
    assert.equal(canBatchAdjust(false, p), !['ops-monitor', 'qa'].includes(p.role), p.role);
  }
  const [t] = mine;
  assert.ok(work.canTransfer(t, false));
  reject([t], true);
  const delegated = work.mine.find(row => row.nodeStatus === '已委派');
  assert.ok(batchAdjustError(delegated, false, work.profile));
  reject([t, delegated], false);
  const [pooled] = work.pool;
  assert.ok(batchAdjustError(pooled, false, work.profile));
  assert.ok(batchAdjustError(pooled, true, work.profile));
  reject([t, pooled], false);
  work.switchRole('ops-monitor');
  assert.equal(batchAdjustError(pooled, true, work.profile), '');
  reject([pooled], false);
  reject([{ ...t }], true);
  reject([t, t], true);
  reject([], true);
  work.logout();
  reject([t], false);
  reject([pooled], true);
});

scenario('查询单选到人，未认领转待响应，出池并保留首响和处理履历', ({ work, input }) => {
  const [t] = work.pool;
  work.switchRole('complaint-supervisor');
  const before = [t.slaText, t.responded, t.resolveSlaText];
  const selection = [t];
  assert.equal(work.batchAdjust(selection, true, input(selection, true)), true);
  assert.equal(t.assignee, '王坐席');
  assert.equal(t.nodeStatus, '待响应');
  assert.equal(t.poolEnteredAt, undefined);
  assert.deepEqual([t.slaText, t.responded, t.resolveSlaText], before);
  assert.ok(!work.pool.includes(t) && work.done.includes(t) && !work.canHandle(t));
  assert.equal(work.logs(t.no)[0].by, work.name);
  assert.match(work.logs(t.no)[0].text, /王坐席.*晚班交接/);
});

scenario('查询多选回池，含其他处理人的单，禁止调给原处理人', ({ work, mine, input, reject }) => {
  work.switchRole('team-leader');
  const other = work.rows.find(t => t.assignee === '王坐席' && !batchAdjustError(t, true, work.profile));
  assert.ok(other && !work.canHandle(other));
  const selected = [mine[0], other];
  reject(selected, true);
  const data = input(selected, true, { person: '', reason: '交'.repeat(2000) });
  reject(selected, true, { ...data, reason: data.reason + '接' });
  reject(selected, false, input(selected, false, { person: '' }));
  assert.equal(work.batchAdjust(selected, true, data), true);
  assert.equal(other.lastHandler, '王坐席');
  for (const t of selected) {
    assert.ok(work.pool.includes(t) && !work.mine.includes(t) && !work.done.includes(t));
    assert.equal(t.assignee, null);
    assert.equal(t.nodeStatus, '未认领');
    assert.equal(t.poolEnteredAt, t.updatedAt);
    assert.ok(work.logs(t.no)[0].text.includes(data.reason));
  }
});

scenario('查询调度可换在办单处理人，保留审批、挂起状态和计时，挂起不占在途', ({ work, mine, input }) => {
  const active = mine.find(t => t.nodeStatus === '处理中');
  const hold = mine.find(t => t.nodeStatus === '已挂起');
  assert.equal(work.submitFlow(active, work.processForm(active), {
    action: '关闭工单', reason: '重复工单', approver: work.group + '（李强）',
  }), true);
  assert.ok(batchAdjustError(active, false, work.profile));
  work.switchRole('ops-monitor');
  assert.equal(batchAdjustError(active, true, work.profile), '');
  const selected = [hold, active];
  const clocks = () => selected.map(t => [t.nodeStatus, t.flowNode, t.slaPaused, t.slaText, t.responded]);
  const before = clocks();
  const load = work.batchCapacity(selected);
  assert.equal(load.after, load.inTransit + 1);
  assert.equal(work.batchAdjust(selected, true, input(selected, true)), true);
  assert.deepEqual(clocks(), before);
  assert.ok(selected.every(t => t.assignee === '王坐席'));
});

for (const [action, reason] of [['申请挂起', '故障'], ['关闭工单', '重复工单'], ['强结', '客户失联']]) {
  scenario(action + '期间不允许退池，到人后原审批单、节点、计时和履历均可追踪', ({ work, mine, input, reject, pinia }) => {
    const approvals = useMobileApprovals(pinia);
    const t = mine.find(row => row.type === '咨询' && row.nodeStatus === '处理中');
    const mixed = [mine.find(row => row !== t), t];
    const form = { ...work.processForm(t), serviceType: '软件问题/其他', serviceMethod: '处理人直接解决' };
    const approver = action === '强结' ? '班组长 · 王经理' : work.group + '（李强）';
    assert.ok(work.submitFlow(t, form, { action, reason, approver }), work.toast);
    const id = t.mobileApproval.code;
    const row = approvals.rows.find(item => item.id === id);
    assert.ok(row?.mine && row.status === '审批中');
    const state = () => JSON.stringify([t.nodeStatus, t.flowNode, t.mobileApproval, t.reviewReason, t.slaPaused, t.slaText, row.status, row.id, row.applicant]);
    const before = state();
    const history = JSON.stringify(work.logs(t.no));
    work.switchRole('complaint-supervisor');
    assert.equal(batchAdjustError(t, true, work.profile), '');
    assert.match(batchPoolError(t), /审批/);
    reject(mixed, true, input(mixed, true, { person: '' }));
    assert.match(work.toast, /审批.*不能退回工单池/);
    assert.equal(work.batchAdjust([t], true, input([t], true)), true);
    assert.equal(t.assignee, '王坐席');
    assert.equal(state(), before);
    // 强结指定给王经理，投诉督导能调剂工单，但不能从审批中心打开他人的待办。
    assert.equal(approvals.source(t.no), action === '强结' ? undefined : t);
    assert.equal(approvals.rows.some(r => r.id === id && r.todo), action !== '强结');
    assert.ok(work.logs(t.no)[0].text.includes(id));
    assert.equal(JSON.stringify(work.logs(t.no).slice(1)), history);
    reject([t], true, input([t], true, { person: '' }));
    work.switchRole('agent-l2');
    assert.ok(approvals.rows.some(r => r.id === id && r.mine && r.status === '审批中'));
    assert.equal(approvals.source(t.no), t);
  });
}

scenario('委派和调研中只能调剂到人，混选退池整批拒绝，协办任务和停表结果保留', ({ work, mine, input, reject }) => {
  const delegated = work.mine.find(t => t.nodeStatus === '已委派');
  const survey = mine.find(t => t.type === '咨询' && t.nodeStatus === '处理中');
  const normal = mine.find(t => t.nodeStatus === '待响应');
  assert.ok(survey, '缺少可下送的处理中咨询单');
  const form = {
    ...work.processForm(survey), problemCause: '已核实', processResult: '已解决',
    serviceType: '软件问题/其他', serviceMethod: '处理人直接解决', conclusion: '已解决：处理人解决',
  };
  assert.ok(work.submitFlow(survey, form, { action: '下送' }), work.toast);
  const tasks = JSON.stringify(delegated.mobileTasks);
  work.switchRole('ops-monitor');
  for (const t of [delegated, survey]) {
    assert.equal(batchAdjustError(t, true, work.profile), '');
    assert.match(batchPoolError(t), /不能退回工单池/);
    const mixed = [normal, t];
    reject(mixed, true, input(mixed, true, { person: '' }));
  }
  const both = [delegated, survey];
  assert.equal(work.batchAdjust(both, true, input(both, true)), true);
  assert.equal(delegated.nodeStatus, '已委派');
  assert.equal(JSON.stringify(delegated.mobileTasks), tasks);
  assert.match(work.logs(delegated.no)[0].text, /原委派继续有效/);
  assert.deepEqual([survey.nodeStatus, survey.flowNode, survey.slaText], ['调研中', '调研回访', '—']);
  assert.ok(both.every(t => t.assignee === '王坐席'));
});

scenario('已挂起且审批已结束的普通处理单仍可按 PC 退池', ({ work, mine, input }) => {
  const t = mine.find(row => row.nodeStatus === '已挂起');
  work.switchRole('team-leader');
  assert.equal(batchPoolError(t), '');
  assert.ok(work.batchAdjust([t], true, input([t], true, { person: '' })));
  assert.ok(work.pool.includes(t) && !t.suspendedAt && !t.suspendedByMe);
  assert.equal(t.flowNode, '工单处理');
});

scenario('我的任务多选逐单计算上限，未确认或在途变化均整批拦截', ({ work, mine, input, reject }) => {
  const active = mine.filter(t => ['待响应', '处理中', '已退回'].includes(t.nodeStatus));
  const selected = active.slice(0, 3);
  assert.equal(selected.length, 3);
  const forms = selected.map(t => work.processForm(t));
  forms[0].processResult = '首单已保存，待核实';
  assert.equal(work.saveProcess(selected[0], forms[0]), true);
  const pending = work.processForm(selected[0]);
  pending.processResult = '未保存的后续修改';
  const load = work.batchCapacity(selected);
  assert.deepEqual([load.inTransit, load.cap, load.after], [1, 3, 4]);
  assert.deepEqual([...load.over], [selected[2].no]);
  const data = input(selected, false);
  reject(selected, false, data);
  data.confirmedLoad = load.inTransit;
  const extra = [active[3]];
  assert.ok(extra[0]);
  assert.equal(work.batchAdjust(extra, false, input(extra, false)), true);
  reject(selected, false, data);
  data.confirmedLoad = work.batchCapacity(selected).inTransit;
  assert.equal(work.batchAdjust(selected, false, data), true);
  for (const [i, t] of selected.entries()) {
    assert.deepEqual(work.processForm(t), forms[i], '批量调剂保留各单已保存内容，不能串单或写入未保存修改');
    assert.ok(!work.mine.includes(t) && work.done.includes(t));
    assert.equal(t.assignee, '王坐席');
    assert.equal(work.logs(t.no)[0].text.includes('超额指派'), i > 0);
  }
  reject(selected, false, data);
});

scenario('调剂原因选填，未指定处理人时回本组工单池，履历不写空原因', ({ work, mine, input }) => {
  const t = mine[0];
  assert.ok(work.batchAdjust([t], false, input([t], false, { person: '', reason: '   ' })), work.toast);
  assert.equal(t.nodeStatus, '未认领');
  assert.equal(t.assignee, null);
  const entry = work.logs(t.no).find(item => item.kind === '调剂');
  assert.match(entry.text, /二线技术支持组工单池/);
  assert.doesNotMatch(entry.text, /原因/);
});

scenario('目标组和处理人复核，失效选择不提交', ({ work, mine, input, reject }) => {
  const selected = mine.slice(0, 2);
  work.switchRole('team-leader');
  for (const patch of [{ person: '张三' }, { target: '技术支持组' },
    { target: '不存在的组' }, { person: undefined }, { person: null }, { person: '陈技支' }]) {
    reject(selected, true, input(selected, true, patch));
  }
  const data = input(selected, true, { person: '' });
  const changed = selected[1];
  changed.assignee = '王坐席';
  reject(selected, true, data);
  for (const change of [
    { nodeStatus: '已转出' }, { nodeStatus: '已关闭' }, { isDraft: true }, { archived: true },
    { groupId: 'tech' }, { isXiaozhi: true }, { isFlash: true }, { isRefund: true },
  ]) {
    const before = { ...changed };
    Object.assign(changed, change);
    assert.ok(batchAdjustError(changed, true, work.profile));
    reject(selected, true, input(selected, true, { person: '' }));
    for (const key of Object.keys(change)) changed[key] = before[key];
  }
});

scenario('班组长仅管辖内来源可调剂，允许混合来源跨组到人，接收人切换后可办理', ({ work, mine, input, reject }) => {
  work.switchRole('team-leader');
  const hardware = work.pool.find(t => t.groupId === 'hardware');
  const out = work.rows.find(t => t.groupId === 'tech' && t.tab === 'pool');
  const rows = [mine[0], hardware];
  assert.ok(hardware && out);
  assert.equal(work.canView(out), true, '班组长能查看查询命中的管辖外工单');
  assert.equal(work.inScope(out), false);
  assert.equal(work.pool.includes(out), false);
  assert.equal(work.canHandle(out), false);
  assert.ok(batchAdjustError(out, true, work.profile));
  reject([out], true);
  reject([...rows, out], true);
  const data = input(rows, true, { target: '技术支持组', person: '陈技支' });
  reject(rows, true, { ...data, person: '陈坐席' });
  assert.equal(work.batchAdjust(rows, true, data), true, work.toast);
  reject(rows, true, data);
  assert.equal(rows[0].lastHandlerGroup, '二线技术支持组');
  assert.match(work.logs(hardware.no)[0].text, /硬件缺陷组工单池.*技术支持组.*陈技支/);
  assert.ok(rows.every(t => work.done.includes(t)), '调剂后接手人在办，操作人的已办仍可追溯');
  work.switchRole('tech-support');
  for (const t of rows) {
    assert.equal(t.groupId, 'tech');
    assert.deepEqual(t.groupNames, ['技术支持组']);
    assert.ok(work.mine.includes(t) && work.canHandle(t));
  }
});

scenario('运营、督导可全中心调剂，跨组到池后原组仍可查看，角色变更后旧选择失效', ({ work, input, reject }) => {
  const rows = work.rows.filter(t => t.groupId === 'tech' && t.tab === 'pool').slice(0, 1);
  assert.equal(rows.length, 1);
  const [t] = rows;
  work.switchRole('ops-monitor');
  const data = input(rows, true, { target: '硬件缺陷组', person: '' });
  reject(rows, true, { ...data, target: '技术支持组' });
  reject(rows, false, input(rows, false, { person: '' }));
  work.switchRole('complaint-supervisor');
  reject(rows, true, data);
  assert.ok(work.batchAdjust(rows, true, input(rows, true, { target: '硬件缺陷组', person: '' })), work.toast);
  assert.equal(t.groupId, 'hardware');
  assert.equal(t.assignee, null);
  assert.ok(work.pool.includes(t));
  work.switchRole('tech-support');
  assert.ok(!work.pool.includes(t));
  assert.equal(work.canView(t), true);
  assert.equal(work.inScope(t), false);
  assert.equal(work.canHandle(t), false);
  assert.ok(batchAdjustError(t, true, work.profile));
  reject(rows, true);
  work.switchRole('ops-monitor');
  const load = work.batchCapacity(rows, '张三');
  if (load.over.size) reject(rows, true, input(rows, true, { person: '张三' }));
  assert.ok(work.batchAdjust(rows, true, input(rows, true, { person: '张三', confirmedLoad: load.inTransit })), work.toast);
  work.switchRole('agent-l2');
  assert.ok(work.mine.includes(t) && work.canHandle(t));
});

for (const [role, target, person] of [['agent-l2', '二线技术支持组', '王坐席'], ['tech-support', '技术支持组', '周技支']]) {
  scenario(role + ' 工作台单笔与批量仅本组，拒绝跨组、伪造目标和重复提交', ({ work, input, reject }) => {
    work.switchRole(role);
    const t = work.mine.find(item => work.canTransfer(item, false));
    assert.ok(t);
    const rows = [t];
    assert.deepEqual(batchGroups(rows, work.profile).map(g => g.label), [target]);
    assert.deepEqual(batchGroups(rows, work.profile)[0].members, [person]);
    if (role === 'agent-l2') reject(rows, false, input(rows, false, { person: '林坐席' }));
    const cross = { target: '综合处理组', person: '徐璐' };
    reject(rows, false, input(rows, false, cross));
    reject(rows, true, input(rows, true, { target, person }));
    reject(rows, false, input(rows, false, { target, person: '徐璐' }));
    assert.equal(work.transfer(t, cross.target, cross.person, '交接'), false);
    const data = input(rows, false, { target, person });
    assert.equal(work.transfer(t, target, person, '交接'), true, work.toast);
    assert.equal(t.assignee, person);
    reject(rows, false, data);
    assert.equal(work.logs(t.no).filter(log => log.kind === '调剂').length, 1);
  });
}

for (const role of ['team-leader', 'complaint-supervisor', 'complaint-handler', 'system-admin', 'tenant-admin', 'ops-admin']) {
  scenario(role + ' 工作台仅本人可办理工单允许跨组，详情不借用查询权限', ({ work, input, mine, reject }) => {
    work.switchRole(role);
    const [other] = mine;
    reject([other], false);
    const t = work.mine[0] || other;
    if (t === other) Object.assign(t, { tab: 'mine', assignee: work.name });
    if (role === 'complaint-handler') {
      t.controlledBy = undefined;
      assert.ok(batchAdjustError(t, false, work.profile));
      reject([t], false);
      t.controlledBy = work.name;
    }
    assert.equal(batchAdjustError(t, false, work.profile), '');
    const data = input([t], false, { target: '综合处理组', person: '刘洋' });
    assert.ok(work.batchAdjust([t], false, data), work.toast);
    assert.equal(t.groupId, 'general');
    assert.equal(t.assignee, '刘洋');
    assert.equal(work.logs(t.no)[0].by, work.name);
  });
}
