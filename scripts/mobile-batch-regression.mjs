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
const { module: { useMobileWork, MOBILE_ROLE } } = await runnerImport('./src/views/mobile/work/model.ts', options);
const { module: { useMobileApprovals } } = await runnerImport('./src/views/mobile/work/mobileApprovals.ts', options);
const { module: { batchSelection, batchAdjustError, batchPoolError, canBatchAdjust } } =
  await runnerImport('./src/views/mobile/work/mobileBatch.ts', options);

function scenario(label, run) {
  test(label, ctx => {
    const pinia = createPinia();
    ctx.after(() => disposePinia(pinia));
    const work = useMobileWork(pinia);
    work.login();
    const mine = work.mine.filter(t => !batchAdjustError(t, false));
    const input = (tickets, query, changes = {}) => ({
      target: work.group, person: '王坐席', reason: '晚班交接', selection: batchSelection(tickets, query), ...changes,
    });
    function reject(tickets, query, data = input(tickets, query)) {
      const state = () => JSON.stringify([work.rows, work.drafts, work.rows.map(t => work.logs(t.no))]);
      const before = state();
      assert.equal(work.batchAdjust(tickets, query, data), false);
      assert.equal(state(), before, '校验失败不能部分写入');
    }
    run({ work, mine, input, reject, pinia });
  });
}

scenario('兼任仅开放查询列表调剂，单工单、我的任务和账号权限独立', ({ work, mine, reject }) => {
  assert.equal(MOBILE_ROLE, 'agent-l2');
  assert.ok(canBatchAdjust(false) && canBatchAdjust(true));
  const [t] = mine;
  assert.ok(work.canTransfer(t, false) && !work.canTransfer(t, true));
  assert.ok(!work.actionsFor(t, true).includes('调剂'));
  const delegated = work.mine.find(row => row.nodeStatus === '已委派');
  assert.ok(batchAdjustError(delegated, false));
  reject([t, delegated], false);
  const [pooled] = work.pool;
  assert.ok(batchAdjustError(pooled, false));
  assert.equal(batchAdjustError(pooled, true), '');
  reject([t, pooled], false);
  reject([{ ...t }], true);
  reject([t, t], true);
  reject([], true);
  work.logout();
  reject([t], false);
  reject([pooled], true);
});

scenario('查询单选到人，未认领转待响应，出池并保留首响和处理履历', ({ work, input }) => {
  const [t] = work.pool;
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
  const other = work.rows.find(t => t.assignee === '王坐席' && !batchAdjustError(t, true));
  assert.ok(other && !work.canHandle(other));
  const selected = [mine[0], other];
  reject(selected, true);
  const data = input(selected, true, { person: '', reason: '交'.repeat(200) });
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
  assert.ok(batchAdjustError(active, false));
  assert.equal(batchAdjustError(active, true), '');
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
    const state = () => JSON.stringify([t.nodeStatus, t.flowNode, t.mobileApproval, t.reviewReason, t.slaPaused, t.slaText, row]);
    const before = state();
    const history = JSON.stringify(work.logs(t.no));
    assert.equal(batchAdjustError(t, true), '');
    assert.match(batchPoolError(t), /审批/);
    reject(mixed, true, input(mixed, true, { person: '' }));
    assert.match(work.toast, /审批.*不能退回工单池/);
    assert.equal(work.batchAdjust([t], true, input([t], true)), true);
    assert.equal(t.assignee, '王坐席');
    assert.equal(state(), before);
    assert.equal(approvals.source(t.no), t);
    assert.ok(work.logs(t.no)[0].text.includes(id));
    assert.equal(JSON.stringify(work.logs(t.no).slice(1)), history);
    reject([t], true, input([t], true, { person: '' }));
  });
}

scenario('委派和调研中只能调剂到人，混选退池整批拒绝，协办任务和停表结果保留', ({ work, mine, input, reject }) => {
  const delegated = work.mine.find(t => t.nodeStatus === '已委派');
  const survey = mine.find(t => t.nodeStatus === '处理中');
  const normal = mine.find(t => t.nodeStatus === '待响应');
  assert.ok(work.submitFlow(survey, { ...work.processForm(survey), problemCause: '已核实', processResult: '已解决' }, { action: '下送' }));
  const tasks = JSON.stringify(delegated.mobileTasks);
  for (const t of [delegated, survey]) {
    assert.equal(batchAdjustError(t, true), '');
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
  assert.equal(batchPoolError(t), '');
  assert.ok(work.batchAdjust([t], true, input([t], true, { person: '' })));
  assert.ok(work.pool.includes(t) && !t.suspendedAt && !t.suspendedByMe);
  assert.equal(t.flowNode, '工单处理');
});

scenario('我的任务多选逐单计算上限，未确认或在途变化均整批拦截', ({ work, mine, input, reject }) => {
  const active = mine.filter(t => ['待响应', '处理中', '已退回'].includes(t.nodeStatus));
  const selected = active.slice(0, 3);
  assert.equal(selected.length, 3);
  work.keepDraft(selected[0], '原因', '待核实');
  const load = work.batchCapacity(selected);
  assert.deepEqual([load.inTransit, load.cap, load.after], [1, 3, 4]);
  assert.deepEqual([...load.over], [selected[2].no]);
  const data = input(selected, false);
  reject(selected, false, data);
  data.confirmedLoad = load.inTransit;
  const extra = [work.pool[0]];
  assert.equal(work.batchAdjust(extra, true, input(extra, true)), true);
  reject(selected, false, data);
  data.confirmedLoad = work.batchCapacity(selected).inTransit;
  assert.equal(work.batchAdjust(selected, false, data), true);
  assert.ok(!work.drafts[selected[0].no]);
  for (const [i, t] of selected.entries()) {
    assert.ok(!work.mine.includes(t) && work.done.includes(t));
    assert.equal(t.assignee, '王坐席');
    assert.equal(work.logs(t.no)[0].text.includes('超额指派'), i > 0);
  }
  reject(selected, false, data);
});

scenario('调剂原因、目标组和处理人复核，失效选择不提交', ({ work, mine, input, reject }) => {
  const selected = mine.slice(0, 2);
  for (const patch of [{ reason: '  ' }, { reason: '交'.repeat(201) }, { person: work.name }, { target: '技术支持组' }]) {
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
    assert.ok(batchAdjustError(changed, true));
    reject(selected, true, input(selected, true, { person: '' }));
    for (const key of Object.keys(change)) changed[key] = before[key];
  }
});
