import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPinia, disposePinia } from 'pinia';
import { createSSRApp, reactive } from 'vue';
import { compileScript, parse } from 'vue/compiler-sfc';
import { renderToString } from 'vue/server-renderer';
import { matchedRouteKey, routeLocationKey, routerKey } from 'vue-router';
import { runnerImport, transformWithOxc } from 'vite';

// node scripts/mobile-actions-regression.mjs。仅运行移动演示逻辑，拦截可能引入 PC 状态的运行时依赖。
const root = fileURLToPath(new URL('../', import.meta.url));
// 同一模块图才能共享 mobileFlow 中按工单对象保存的撤回凭据。
const entry = 'virtual:mobile-actions';
const testedViews = /\/(WorkClaim|WorkApprovalSheet|WorkDetail)\.vue$/;
const options = {
  root, configFile: false,
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  plugins: [{
    name: 'mobile-actions-isolation',
    enforce: 'pre',
    resolveId(id) {
      if (id === entry) return '\0' + entry;
    },
    load(id) {
      if (id === '\0' + entry) return `
        export { useMobileWork } from '@/views/mobile/work/model';
        export { TEXT_LIMIT, RESULT_LIMIT } from '@/views/mobile/work/mobileText';
        export { useMobileApprovals } from '@/views/mobile/work/mobileApprovals';
        export { claimState, claimTicket } from '@/views/mobile/work/mobileClaim';
        export { batchSelection } from '@/views/mobile/work/mobileBatch';
        export { default as WorkClaim } from '@/views/mobile/work/WorkClaim.vue';
        export { default as WorkApprovalSheet } from '@/views/mobile/work/WorkApprovalSheet.vue';
        export { default as WorkDetail } from '@/views/mobile/work/WorkDetail.vue';
        export { TICKET_DEMO_TAB_OVERRIDES } from '@/mock/ticketDemoTabOverrides';
        export { makeProcess, processChanges } from '@/views/mobile/work/mobileProcess';
        export { flowError, flowActions } from '@/views/mobile/work/mobileFlow';
      `;
      // 仅执行待测视图的模板和事件，子组件通过传入的属性、事件和插槽核对。
      if (id.includes('/src/views/mobile/work/') && id.endsWith('.vue') && !testedViews.test(id)) return 'export default {}';
      // 详情复用风险状态判断和演示名册，继续隔离运行时登录状态、派单和工单库。
      if (/\/src\/(mock\/users|stores\/riskShared)\.ts$/.test(id.replaceAll('\\', '/'))) return;
      assert.doesNotMatch(id.replaceAll('\\', '/'), /\/src\/(?:stores\/|router\/|mock\/(?:tickets|ticketDetail|dispatch|users?)\b)/, '移动端意外载入 ' + id);
    },
    transform(source, id) {
      const view = id.match(testedViews)?.[1];
      if (!view) return;
      const { descriptor, errors } = parse(source, { filename: id });
      assert.deepEqual(errors, []);
      const { content } = compileScript(descriptor, { id: view, inlineTemplate: true });
      return transformWithOxc(content, id + '.ts', { lang: 'ts' });
    },
  }],
};
const { module: {
  useMobileWork, useMobileApprovals, claimState, claimTicket, batchSelection, WorkClaim, WorkApprovalSheet, WorkDetail,
  makeProcess, processChanges, flowError, flowActions, TICKET_DEMO_TAB_OVERRIDES, TEXT_LIMIT, RESULT_LIMIT,
} } = await runnerImport(entry, options);
const externalNo = 'IFLYTS-20260817-00001';
const pcReminders = structuredClone(TICKET_DEMO_TAB_OVERRIDES[externalNo]);

function scenario(name, run) {
  test(name, ctx => {
    const pinia = createPinia();
    ctx.after(() => disposePinia(pinia));
    const work = useMobileWork(pinia);
    work.login();
    return run(work, pinia);
  });
}

function sample(work, type, status) {
  const t = work.mine.find(row => row.type === type && row.nodeStatus === status);
  assert.ok(t, '缺少本人样例 ' + type + ' / ' + status);
  return t;
}

function completedForm(work, ticket) {
  const form = work.processForm(ticket);
  form.processResult = ticket.type + '已核实客户反馈并同步处理方案';
  if (ticket.type === '咨询' || ticket.type === '投诉') {
    form.problemCause = '设备同步中断';
    form.serviceType = '软件问题/其他';
    form.serviceMethod = '处理人直接解决';
  }
  if (ticket.type !== '商机') form.conclusion = '已解决：处理人解决';
  if (ticket.type === '投诉') {
    form.complaintCategoryRows = [{ cat1: '产品问题', cat2: '产品质量', cat3: '资源错误' }];
    form.complaintMark = '有效投诉';
    form.riskFlag = '有风险';
    form.riskLevel = '中';
    form.riskDescription = '客户多次反馈，已安排专人跟进';
    if (form.platformFollowups.length) {
      form.complaintChannelReply = '已回复处理方案';
      form.complaintChannelReconcile = '否';
    }
  }
  if (ticket.type === '建议') form.suggestAccepted = false;
  if (ticket.type === '商机') {
    form.leadCategory = '录音笔商机';
    form.leadStage = 'resolved';
    form.leadNo = 'CRM-20260818-001';
  }
  return form;
}

// 失败提交不能先写表单、改归属或追加履历。
function snapshot(work, t) {
  return JSON.stringify([t, work.processForm(t), work.logs(t.no)]);
}

function reject(work, t, input, form = work.processForm(t), fromQuery = false) {
  const before = snapshot(work, t);
  assert.equal(work.submitFlow(t, form, input, fromQuery), false, input.action + '应被拒绝');
  assert.equal(snapshot(work, t), before, input.action + '失败后工单、表单或履历发生变化');
}

// 每次只移除一个必填值，同时核对弹层校验和模型提交，避免因其他缺项误判通过。
function checkRequired(work, t, complete, missing) {
  const input = { action: '下送' };
  assert.equal(flowError(t, complete, input), '', t.type + ' 完整表单应可下送');
  const missed = [];
  for (const [label, patch] of Object.entries(missing)) {
    const form = { ...complete, ...patch };
    if (!flowError(t, form, input)) missed.push(label);
    else reject(work, t, input, form);
  }
  assert.deepEqual(missed, [], t.type + ' 下送未拦截的缺项：' + missed.join('、'));
}

function submit(work, t, input, status, form = work.processForm(t)) {
  const { action } = input;
  const count = work.logs(t.no).length;
  assert.ok(flowActions(t, false).includes(action), t.type + ' / ' + t.nodeStatus + ' 缺少' + action);
  assert.ok(work.actionsFor(t, false).includes(action), '模型未开放' + action);
  assert.equal(flowError(t, form, input), '', action + '表单未通过校验');
  assert.equal(work.submitFlow(t, form, input, false), true, action + '提交失败 ' + work.toast);
  assert.equal(t.nodeStatus, status, action + '后的状态');
  assert.ok(work.logs(t.no).length > count, action + '未登记履历');
  assert.equal(work.logs(t.no)[0].by, work.name);
  assert.equal(work.logs(t.no)[0].kind, action);
}

const examples = [
  ['咨询', '待响应'],
  ['投诉', '处理中'],
  ['建议', '已委派'],
  ['商机', '已退回'],
];

function editable(work, type, initial) {
  const t = sample(work, type, initial);
  if (initial === '已委派') submit(work, t, { action: '撤销委派' }, '处理中');
  assert.ok(work.canEdit(t));
  return t;
}

for (const [type, initial] of examples) {
  scenario(type + '：初值、保存后退出、重新进入与放弃修改', work => {
    const t = editable(work, type, initial);
    const before = makeProcess(t);
    assert.deepEqual(processChanges(before, work.processForm(t)), []);
    const form = completedForm(work, t);
    form.processResultAttachments.push('处理凭证.png');
    assert.deepEqual(processChanges(before, work.processForm(t)), [], '未保存的编辑泄漏到原表单');
    const changes = processChanges(before, form).join('\n');
    assert.ok(changes.includes(form.processResult) && changes.includes('处理凭证.png'));
    if (type === '建议') {
      assert.equal(form.serviceType, '需求建议');
      assert.match(changes, /是否采纳.*否/);
    }
    if (type === '商机') {
      assert.equal(form.serviceType, '商务合作');
      assert.match(changes, /商机分类.*录音笔商机/);
    }
    if (type === '投诉') assert.match(changes, /投诉分类.*资源错误/);
    const count = work.logs(t.no).length;
    const prior = state(t);
    assert.deepEqual(work.processForm(t), before, '放弃首次编辑后重新进入应显示原值');
    assert.equal(work.logs(t.no).length, count);
    assert.equal(work.saveProcess(t, form), true, work.toast);
    const reopened = work.processForm(t);
    assert.deepEqual(reopened, form, '保存后退出再进入应回填全部已保存字段');
    assert.equal(work.saveProcess(t, reopened), true, '重复保存不应重复登记');
    assert.equal(work.logs(t.no).length, count + 1);
    assert.deepEqual(state(t), prior, '保存处理不自动流转或关钟');
    assert.ok(work.logs(t.no)[0].text.includes(form.processResult));
    assert.equal(t.latestHandling, form.processResult);
    assert.deepEqual(processChanges(form, work.processForm(t)), []);
    const saved = snapshot(work, t);
    reopened.processResult = '放弃本次修改';
    reopened.processResultAttachments.length = 0;
    assert.equal(snapshot(work, t), saved, '放弃修改不能改变已保存表单、附件或履历');
  });

  scenario(type + '：下送校验逐项拦截缺失的必填字段', work => {
    const t = editable(work, type, initial);
    const form = completedForm(work, t);
    const missing = {
      处理结果: { processResult: '  ' },
      服务类型: { serviceType: '' },
      服务方式: { serviceMethod: '' },
    };
    if (type === '咨询' || type === '投诉') missing.问题原因 = { problemCause: '  ' };
    else assert.equal(form.problemCause, '', '隐藏的问题原因不能阻断下送');
    if (type === '咨询' || type === '投诉') missing.服务方式不匹配 = { serviceMethod: '审核退费' };
    if (type === '商机') {
      missing.商机分类 = { leadCategory: '' };
      missing.商机解决结论 = { leadStage: '' };
    } else {
      missing.问题解决结论 = { conclusion: '' };
    }
    if (type === '投诉') {
      const [row] = form.complaintCategoryRows;
      Object.assign(missing, {
        投诉标记: { complaintMark: '' },
        投诉分类: { complaintCategoryRows: [] },
        一级分类: { complaintCategoryRows: [{ ...row, cat1: '' }] },
        二级分类: { complaintCategoryRows: [{ ...row, cat2: '' }] },
        三级分类: { complaintCategoryRows: [{ ...row, cat3: '' }] },
        分类不匹配: { complaintCategoryRows: [{ ...row, cat3: '对官方定价不认可' }] },
        第二组分类未填齐: { complaintCategoryRows: [row, { cat1: '产品问题', cat2: '', cat3: '' }] },
        风险标记: { riskFlag: '' },
        风险等级: { riskLevel: '' },
        风险描述: { riskDescription: '  ' },
      });
    }
    checkRequired(work, t, form, missing);
  });

  scenario(type + '：下送校验、停表、撤回', work => {
    const t = editable(work, type, initial);
    const form = completedForm(work, t);
    if (type === '建议') form.suggestAccepted = null;
    if (type === '商机') form.leadNo = '';
    const input = { action: '下送' };
    const prior = state(t);
    submit(work, t, input, '调研中', form);
    assert.equal(t.flowNode, '调研回访');
    assert.equal(t.slaText, '—');
    assert.equal(t.solveBreached, prior.responded ? prior.slaState === 'overdue' : prior.resolveSlaState === 'overdue');
    assert.deepEqual(work.actionsFor(t, false), ['撤回']);
    assert.equal(work.canEdit(t), false);
    assert.deepEqual(work.processForm(t), form);
    reject(work, t, input, form);
    submit(work, t, { action: '撤回' }, prior.nodeStatus);
    assert.deepEqual(state(t), prior);
    assert.deepEqual(work.processForm(t), form, '撤回流转应保留已登记内容');
    reject(work, t, { action: '撤回' });
  });

  scenario(type + '：升级与处理人归属', work => {
    const t = editable(work, type, initial);
    const input = { action: '升级', channel: '飞书项目 · 产研反馈单', category: '软件问题' };
    const count = t.upgradeCount ?? 0;
    if (type === '商机') {
      assert.ok(!work.actionsFor(t, false).includes('升级'));
      reject(work, t, input);
      return;
    }
    reject(work, t, { ...input, category: '' });
    submit(work, t, input, '已升级产研');
    assert.equal(t.assignee, work.name);
    assert.ok(t.upgradedByMe && work.mine.includes(t));
    assert.equal(t.upgradeCount, count + 1);
  });

  scenario(type + '：申请挂起与撤回', work => {
    const t = editable(work, type, initial);
    const form = completedForm(work, t);
    const prior = state(t);
    const input = { action: '申请挂起', reason: '故障', approver: work.group + '（李强）' };
    if (type === '商机') {
      assert.ok(!work.actionsFor(t, false).includes('申请挂起'));
      reject(work, t, input, form);
      return;
    }
    reject(work, t, { ...input, approver: '' }, form);
    reject(work, t, { ...input, reason: '  ' }, form);
    reject(work, t, input, { ...form, serviceType: '' });
    reject(work, t, input, { ...form, serviceMethod: '' });
    submit(work, t, input, '申请挂起中', form);
    assert.equal(t.flowNode, '挂起审批');
    assert.equal(t.slaText, prior.slaText);
    assert.equal(t.slaPaused, prior.slaPaused);
    assert.deepEqual(work.processForm(t), form);
    assert.deepEqual(work.actionsFor(t, false), ['撤回']);
    reject(work, t, { action: '解除挂起', reason: '客户已反馈' });
    submit(work, t, { action: '撤回' }, prior.nodeStatus);
    assert.deepEqual(state(t), prior);
  });

  scenario(type + '：委派、催办、撤销委派', work => {
    const t = editable(work, type, initial);
    const task = { target: '王坐席', note: '核'.repeat(TEXT_LIMIT - 1) + '实' };
    const input = { action: '委派', tasks: [task] };
    for (const tasks of [[], Array(6).fill(task), [{ ...task, target: '' }], [{ ...task, note: ' ' }], [{ ...task, note: task.note + '！' }]]) {
      reject(work, t, { ...input, tasks });
    }
    submit(work, t, input, '已委派');
    assert.ok(work.logs(t.no)[0].text.includes(task.note));
    assert.ok(t.hasDelegateHistory && t.assignee === work.name);
    assert.deepEqual(work.actionsFor(t, false).sort(), ['催办', '撤销委派']);
    assert.equal(work.saveProcess(t, completedForm(work, t)), true, '委派后主责仍可保存');
    assert.equal(t.nodeStatus, '已委派');
    reject(work, t, { action: '下送' });
    reject(work, t, { action: '调剂', target: work.group, person: '王坐席', reason: '交接' });
    submit(work, t, { action: '催办' }, '已委派');
    submit(work, t, { action: '撤销委派' }, '处理中');
    assert.ok(work.canEdit(t) && work.actionsFor(t, false).includes('调剂'));
    reject(work, t, { action: '催办' });
  });

  for (const person of ['王坐席', '']) {
    scenario(type + '：调剂到' + (person || '本组池') + '及只读保护', work => {
      const t = editable(work, type, initial);
      const prior = state(t);
      const input = { action: '调剂', target: work.group, person, reason: '交'.repeat(TEXT_LIMIT - 1) + '接' };
      const form = completedForm(work, t);
      assert.equal(work.saveProcess(t, form), true);
      assert.ok(!work.actionsFor(t, true).includes('调剂'));
      reject(work, t, input, form, true);
      for (const patch of [{ person: '李四' }, { target: '其他组' }, { reason: input.reason + '！' }]) {
        reject(work, t, { ...input, ...patch }, form);
      }
      submit(work, t, input, person ? prior.nodeStatus : '未认领', form);
      assert.ok(work.logs(t.no)[0].text.includes(input.reason), '调剂原因达到上限应完整写入履历');
      assert.equal(t.assignee, person || null);
      assert.equal(t.responded, prior.responded);
      assert.equal(t.slaText, prior.slaText);
      assert.ok(t.myTransferAction && !work.mine.includes(t));
      assert.equal(work.pool.includes(t), !person);
      assert.equal(work.done.includes(t), !!person);
      if (!person) assert.equal(t.poolEnteredAt, t.updatedAt);
      assert.deepEqual(work.processForm(t), form, '调剂后保留已保存的处理内容');
      assert.deepEqual(work.actionsFor(t, false), []);
      assert.equal(work.saveProcess(t, form), false);
      reject(work, t, input, form);
    });
  }
}

function channelComplaint(work) {
  const t = editable(work, '投诉', '处理中');
  t.ticketSource = '外投渠道';
  t.complaintPlatforms = [{ platform: '黑猫投诉', complaintNo: 'HM-101', complaintContent: '服务态度问题' }];
  const form = completedForm(work, t);
  assert.equal(form.platformFollowups.length, 1);
  form.complaintCategoryRows.push({
    cat1: '服务与运营问题', cat2: '服务质量', cat3: '服务态度差（辱骂、推诿、抢话等）',
  });
  form.complainedRole = ['一线坐席-客服部'];
  form.conclusion = '已解决：服务方案解决';
  form.serviceSolution = '免费维修';
  return { t, form };
}

scenario('处理结果限 5000 字，其他多行限 2000 字，超限保存和下送不得写入', work => {
  assert.equal(RESULT_LIMIT, 5000);
  assert.equal(TEXT_LIMIT, 2000);
  const { t, form } = channelComplaint(work);
  form.backendPush = '产品问题';
  const fields = ['problemCause', 'backendPushProgress', 'complaintNote', 'riskDescription', 'processResult'];
  for (const key of fields) {
    const limit = key === 'processResult' ? RESULT_LIMIT : TEXT_LIMIT;
    form[key] = '文'.repeat(limit - 2) + '\n末';
  }
  form.platformFollowups[0].complaintContent = '诉'.repeat(TEXT_LIMIT);
  const send = { action: '下送' };
  assert.equal(flowError(t, form, send), '', '达到上限的测试单应满足下送条件');
  assert.equal(work.saveProcess(t, form), true, work.toast);
  assert.deepEqual(work.processForm(t), form, '达到上限的多行内容保存后应完整回填');

  for (const key of [...fields, 'complaintContent']) {
    const draft = work.processForm(t);
    const target = key === 'complaintContent' ? draft.platformFollowups[0] : draft;
    target[key] += '超';
    const before = snapshot(work, t);
    assert.equal(work.saveProcess(t, draft), false, key + ' 超出一字不应保存');
    assert.equal(snapshot(work, t), before, key + ' 保存被拒后不能改写工单、表单或履历');
    reject(work, t, send, draft);
  }
});

scenario('投诉下送：人员投诉、退让方案、平台回复和和解均按条件必填', work => {
  const { t, form } = channelComplaint(work);
  checkRequired(work, t, form, {
    被投诉角色: { complainedRole: [] },
    退让方案: { serviceSolution: '' },
    平台回复结果: { complaintChannelReply: '  ' },
    渠道未回填: { platformFollowups: [], complaintChannelReply: '' },
    平台和解: { complaintChannelReconcile: '' },
  });
});

scenario('投诉下送：补齐联动项，平台和解选否也可提交', work => {
  const { t, form } = channelComplaint(work);
  submit(work, t, { action: '下送' }, '调研中', form);
  assert.equal(work.processForm(t).complaintChannelReconcile, '否');
});

for (const riskFlag of ['无风险', '疑似风险']) {
  scenario('投诉下送：' + riskFlag + '且无平台时无需风险明细及渠道回复', work => {
    const t = editable(work, '投诉', '处理中');
    t.ticketSource = '电话';
    t.complaintPlatforms = [];
    const form = { ...completedForm(work, t), riskFlag, riskLevel: '', riskDescription: '' };
    submit(work, t, { action: '下送' }, '调研中', form);
  });
}

function state(t) {
  const { nodeStatus, flowNode, responded, firstRespBreached, solveBreached, slaText, slaState,
    slaPaused, resolveSlaText, resolveSlaState } = t;
  return { nodeStatus, flowNode, responded, firstRespBreached, solveBreached, slaText, slaState,
    slaPaused, resolveSlaText, resolveSlaState };
}

scenario('解除已生效的挂起', work => {
  const t = sample(work, '咨询', '已挂起');
  assert.deepEqual(work.actionsFor(t, false), ['下送', '升级', '调剂', '委派', '解除挂起', '关闭工单', '强结']);
  reject(work, t, { action: '解除挂起', reason: ' ' });
  submit(work, t, { action: '解除挂起', reason: '客户已反馈' }, '处理中');
  assert.ok(!t.suspendedByMe && !t.suspendedAt);
  assert.ok(work.actionsFor(t, false).includes('申请挂起'));
});

for (const [action, reason, status] of [
  ['关闭工单', '重复工单', '申请关闭中'],
  ['强结', '客户失联', '申请强结中'],
]) {
  for (const initial of ['待响应', '处理中']) {
    scenario(initial + '：' + action + '送审只冻结解决时效，撤回恢复', work => {
      const t = sample(work, '咨询', initial);
      const prior = state(t);
      const input = { action, reason, approver: action === '强结' ? '班组长 · 王经理' : work.group + '（李强）' };
      reject(work, t, { ...input, reason: ' ' });
      reject(work, t, { ...input, approver: '' });
      submit(work, t, input, status);
      assert.deepEqual(work.actionsFor(t, false), ['撤回']);
      assert.ok(!work.canEdit(t));
      assert.equal(work.saveProcess(t, { ...work.processForm(t), processResult: '审批中不得保存' }), false);
      assert.equal(t.responded, prior.responded);
      if (prior.responded) assert.equal(t.slaPaused, true);
      else {
        assert.equal(t.resolveSlaState, 'paused');
        assert.equal(t.slaState, prior.slaState);
        assert.equal(t.slaText, prior.slaText);
      }
      submit(work, t, { action: '撤回' }, initial);
      assert.deepEqual(state(t), prior);
    });
  }
}

scenario('转单只能选其他有效类型，原单停表锁定', work => {
  const t = sample(work, '咨询', '处理中');
  const count = work.rows.length;
  reject(work, t, { action: '转单', target: t.type });
  submit(work, t, { action: '转单', target: '建议', reason: '客户提出功能建议' }, '已转建议');
  assert.equal(t.slaText, '—');
  assert.equal(work.rows.length, count + 1);
  const successor = work.rows.find(r => r.no === t.creationLinks.find(link => link.tag === '转单').no);
  assert.equal(successor.type, '建议');
  assert.equal(successor.nodeStatus, '未认领');
  assert.equal(successor.creationLinks.find(link => link.tag === '转单自').no, t.no);
  assert.ok(!work.canEdit(t) && !work.mine.includes(t));
  assert.deepEqual(work.actionsFor(t, false), []);
  reject(work, t, { action: '撤回' });
});

// 在 Node 中执行真实模板的按钮事件，覆盖卡片和详情两个入口。
function viewNodes(node) {
  if (!node) return [];
  if (Array.isArray(node)) return node.flatMap(viewNodes);
  return [node, ...(Array.isArray(node.children) ? node.children.flatMap(viewNodes) : [])];
}

function viewText(node) {
  return viewNodes(node).filter(n => typeof n.children === 'string').map(n => n.children).join('').trim();
}

function setupClaim(pinia, ticket, compact, query = {}) {
  const events = [];
  const app = createSSRApp({}).use(pinia);
  app.provide(routeLocationKey, { query });
  const render = app.runWithContext(() => WorkClaim.setup({ ticket, compact }, {
    expose() {}, emit: event => events.push(event),
  }));
  return { events, nodes: () => viewNodes(render({}, [])) };
}

for (const compact of [true, false]) {
  const label = compact ? '领取' : '领取并处理';
  scenario(`工单池${compact ? '列表' : '详情'}：未签入时点一次「${label}」即可领取`, (work, pinia) => {
    const ticket = work.pool[0];
    const callback = work.callback;
    const { events, nodes } = setupClaim(pinia, ticket, compact);
    const initial = nodes();
    const button = initial.find(n => n.type === 'button');
    assert.equal(button?.children, label);
    assert.ok(!button.props.disabled && !button.props['aria-haspopup']);
    assert.ok(!initial.some(n => typeof n.children === 'string' && n.children.includes('签入')));
    assert.equal(work.signedIn, false);
    assert.equal(ticket.assignee, null);
    let stopped = false;
    button.props.onClick({ stopPropagation() { stopped = true; } });
    if (compact) assert.ok(stopped, '列表领取不能触发打开详情');
    assert.deepEqual(events, ['claimed']);
    assert.equal(work.toast, compact ? '已领取，工单已移入我的任务' : '已领取，可在本页处理');
    assert.ok(!work.pool.includes(ticket) && work.mine.includes(ticket) && work.canEdit(ticket));
    assert.equal(work.signedIn, false);
    assert.equal(work.callback, callback);
    assert.ok(!nodes().some(n => n.type === 'button'));
  });
}

for (const query of [{ from: 'approvals' }, { from: 'related', source: 'approvals' }]) {
  scenario(`审批来源详情（${query.from}）：本组池内原单也不显示领取按钮`, (work, pinia) => {
    const ticket = work.pool[0];
    assert.equal(claimState(work, ticket), 'claimable');
    const { nodes } = setupClaim(pinia, ticket, false, query);
    assert.ok(!nodes().some(n => n.type === 'button'));
  });
}

scenario('客诉专员详情：未管控投诉仅显示「领取」，领取后仍只读', (work, pinia) => {
  assert.ok(work.switchRole('complaint-handler'));
  const ticket = work.pool.find(t => !t.controlledBy);
  const { nodes, events } = setupClaim(pinia, ticket, false);
  const button = nodes().find(n => n.type === 'button');
  assert.equal(button?.children, '领取');
  button.props.onClick();
  assert.deepEqual(events, ['claimed']);
  assert.equal(work.toast, '已领取');
  assert.equal(work.canEdit(ticket), false);
  assert.equal(work.signedIn, false);
});

for (const person of ['张三', '']) {
  scenario('技术支持跨组调剂：' + (person ? '指定二线' : '二线未签入领取') + '后可继续办理，原技术支持不再有办理权限', work => {
    const t = work.rows.find(row => row.no === 'IFLYTS-20260816-00010');
    work.switchRole('tech-support');
    assert.deepEqual(work.actionsFor(t, false), ['下送']);
    work.switchRole('ops-monitor');
    assert.ok(work.batchAdjust([t], true, {
      target: '二线技术支持组', person, reason: '', selection: batchSelection([t], true, work.profile),
      confirmedLoad: work.batchCapacity([t], person).inTransit,
    }), work.toast);
    assert.equal(t.flowNode, '技术支持');
    assert.equal(t.nodeStatus, person ? '已升级技术支持' : '未认领');
    work.switchRole('tech-support');
    assert.deepEqual(work.actionsFor(t, false), []);
    work.switchRole('agent-l2');
    if (!person) {
      assert.deepEqual(work.actionsFor(t, false), []);
      assert.ok(claimTicket(work, t));
      assert.equal(work.signedIn, false);
    }
    assert.deepEqual(work.actionsFor(t, false), ['下送', '调剂']);
    assert.equal(work.canTransfer(t, true), false);
    if (person) submit(work, t, { action: '下送' }, '调研中', completedForm(work, t));
    else assert.ok(work.transfer(t, work.group, '王坐席', ''), work.toast);
  });
}

scenario('督导可领取管辖外的跨组技术支持单，但不获得管辖内的下送、详情调剂权限', work => {
  const t = work.rows.find(row => row.no === 'IFLYTS-20260816-00010');
  work.switchRole('ops-monitor');
  assert.ok(work.batchAdjust([t], true, {
    target: '综合处理组', person: '', reason: '', selection: batchSelection([t], true, work.profile),
  }), work.toast);
  work.switchRole('complaint-supervisor');
  assert.equal(work.inScope(t), false);
  assert.ok(claimTicket(work, t));
  assert.deepEqual(work.actionsFor(t, false), []);
  assert.equal(work.canTransfer(t, false), false);
});

for (const action of ['下送', '申请挂起']) {
  scenario(action + '后调剂到人，接手人不能撤回原处理人的提交', work => {
    const t = sample(work, '咨询', '处理中');
    const form = completedForm(work, t);
    assert.ok(work.submitFlow(t, form, { action, reason: '故障', approver: work.group + '（李强）' }), work.toast);
    assert.deepEqual(work.actionsFor(t, false), ['撤回']);
    work.switchRole('ops-monitor');
    assert.ok(work.batchAdjust([t], true, {
      target: '技术支持组', person: '陈技支', reason: '', selection: batchSelection([t], true, work.profile),
      confirmedLoad: work.batchCapacity([t], '陈技支').inTransit,
    }), work.toast);
    work.switchRole('tech-support');
    assert.ok(work.mine.includes(t));
    assert.deepEqual(work.actionsFor(t, false), []);
    reject(work, t, { action: '撤回' });
  });
}

scenario('工单池领取：未签入可主动领取，重复领取不重复占用本人容量或写入履历', work => {
  const t = work.pool[0];
  const before = JSON.stringify(t);
  const mine = work.mine.length, pool = work.pool.length;
  const previous = t.latestHandling;
  const events = t.eventTimeline?.length ?? 0;
  const load = work.batchCapacity([], work.name);
  assert.equal(work.signedIn, false);
  assert.equal(claimState(work, t), 'claimable');
  assert.equal(JSON.stringify(t), before);
  assert.equal(work.canEdit(t), false);
  assert.equal(claimTicket(work, t), true);
  assert.equal(claimTicket(work, t), false);
  assert.equal(claimState(work, t), 'hidden');
  assert.equal(work.pool.length, pool - 1);
  assert.equal(work.mine.length, mine + 1);
  const after = work.batchCapacity([], work.name);
  assert.equal(after.inTransit, load.inTransit + 1);
  assert.equal(after.cap, load.cap);
  assert.equal(work.signedIn, false);
  assert.ok(work.mine.includes(t) && work.canEdit(t));
  assert.equal(t.assignee, work.name);
  assert.equal(t.nodeStatus, '待响应');
  assert.equal(t.responded, false);
  assert.equal(t.latestHandling, previous);
  assert.equal(t.eventTimeline.length, events + 1);
  const event = t.eventTimeline.at(-1);
  assert.deepEqual([event.how, event.who, event.when], ['领取', work.name, t.updatedAt]);
  assert.ok(work.saveProcess(t, completedForm(work, t)));
});

scenario('工单池领取：审批入口、快照、非本组、失效与已占用工单均不可领', (work, pinia) => {
  const approvals = leaderApprovals(work, pinia);
  const source = approvals.source(approvals.rows.find(r => r.todo).no);
  assert.ok(source);
  assert.ok(work.switchRole('agent-l2'));
  assert.equal(approvals.source(source.no), undefined);
  const t = work.pool[0];
  work.setSignedIn(true);
  for (const row of [source, { ...t }, work.mine[0], work.done[0]]) {
    assert.equal(claimState(work, row), 'hidden');
    assert.equal(claimTicket(work, row), false);
  }
  assert.equal(claimState(work, t, true), 'hidden');
  assert.equal(claimTicket(work, t, true), false);
  for (const patch of [
    { groupId: 'general' }, { groupId: undefined }, { groupNames: ['综合处理组'] },
    { assignee: '王坐席' }, { assignee: '系统' }, { tab: 'mine' }, { nodeStatus: '申请强结中' },
    { mobileApproval: { code: 'pending' } }, { archived: true }, { isDraft: true }, { isRefund: true },
    { closureMode: '直接结案' }, { creationLinks: [{ tag: '转单' }] },
  ]) {
    assert.equal(claimState(work, t), 'claimable');
    const key = Object.keys(patch)[0], value = t[key];
    Object.assign(t, patch);
    const before = JSON.stringify(t);
    assert.equal(claimState(work, t), 'hidden');
    assert.equal(claimTicket(work, t), false);
    assert.equal(JSON.stringify(t), before);
    t[key] = value;
  }
  work.setSignedIn(false);
  assert.equal(claimState(work, t), 'claimable');
  work.logout();
  assert.equal(claimState(work, t), 'hidden');
  assert.equal(claimTicket(work, t), false);
});

scenario('工单池领取：调剂回池保留整单首响，售后回流直接进入处理中', work => {
  const t = sample(work, '咨询', '处理中');
  work.setSignedIn(true, '13800000000');
  work.transfer(t, work.group, '', '回组池重新分配');
  assert.ok(work.pool.includes(t));
  assert.equal(claimTicket(work, t), true);
  assert.equal(t.responded, true);
  assert.equal(t.nodeStatus, '待响应');
  const returned = work.pool[0];
  returned.returnedFromAftersale = true;
  assert.equal(claimTicket(work, returned), true);
  assert.equal(returned.nodeStatus, '处理中');
  assert.ok(returned.responded && work.canEdit(returned));
  assert.equal(work.signedIn, true);
  assert.equal(work.callback, '13800000000');
});

function leaderApprovals(work, pinia) {
  assert.ok(work.switchRole('team-leader'));
  const store = useMobileApprovals(pinia);
  assert.ok(store.canApprove);
  assert.deepEqual(store.scopes, ['todo', 'done', 'mine']);
  const types = store.rows.filter(r => r.todo).map(r => r.type);
  assert.deepEqual(types.sort(), ['申请挂起', '申请关闭', '工单强结审批'].sort());
  assert.equal(store.count, types.length);
  return store;
}

scenario('审批中心：三类待办都要求非空驳回理由，最多 2000 字，校验失败不消耗待办', (work, pinia) => {
  const store = leaderApprovals(work, pinia);
  const reason = '待'.repeat(TEXT_LIMIT - 1) + '核';
  for (const row of store.rows.filter(r => r.todo)) {
    const ticket = store.source(row.no);
    const before = [store.count, ticket.nodeStatus, ticket.slaPaused];
    for (const invalid of [undefined, ' \n\t　', reason + '字']) {
      assert.equal(store.decide(row.id, '驳回', invalid), false, row.type);
      assert.ok(row.todo && !row.done && !row.opinion && !row.handledAt);
      assert.deepEqual([store.count, ticket.nodeStatus, ticket.slaPaused], before);
    }
    assert.equal(store.decide(row.id, '驳回', reason), true);
    assert.equal(row.opinion, reason);
  }
});

// 调用真实审批面板的按钮和输入事件，保留同一次打开期间的输入与身份。
function approvalSheet(pinia, approval, scope = 'todo') {
  const app = createSSRApp({}).use(pinia);
  const render = app.runWithContext(() => WorkApprovalSheet.setup({ approval, scope }, {
    expose() {}, emit() {},
  }));
  const sheet = () => render({}, []);
  const body = () => sheet().children.default();
  const field = () => viewNodes(body()).find(n => n.props?.name === 'opinion')?.props;
  function button(label) {
    const target = viewNodes(sheet().children.footer()).find(n => n.type === 'button' && viewText(n) === label);
    assert.ok(target && !target.props.disabled, approval.type + ' 缺少可用按钮 ' + label);
    return target.props.onClick;
  }
  return { body, field, button };
}

scenario('审批中心：挂起、关闭和强结均需填写后确认驳回，已审批可回看且不能重复办理', async (work, pinia) => {
  const store = leaderApprovals(work, pinia);
  const todo = store.rows.filter(r => r.todo);
  const doneBefore = store.rows.filter(r => r.done).length;
  for (const row of todo) {
    assert.equal(store.decide(row.id, '撤回'), false);
    const { button, field } = approvalSheet(pinia, row);
    const count = store.count;
    await button('驳回')();
    assert.ok(row.todo && [true, ''].includes(field()?.required), row.type + ' 应显示必填的驳回理由');
    field().onChange('   ');
    button('确认驳回')();
    assert.ok(field().error && row.todo && store.count === count);
    const reason = row.type + '请补充说明';
    field().onChange('  ' + reason + '  ');
    assert.ok(!field().error && row.todo);
    button('确认驳回')();
    assert.equal(store.count, count - 1);
    assert.equal(row.opinion, reason);
    assert.ok(viewText(approvalSheet(pinia, row, 'done').body()).includes(reason));
    assert.ok(store.rows.some(item => item.id === row.id && item.done));
    assert.equal(store.source(row.no).nodeStatus, '处理中');
    assert.equal(row.status, '已驳回');
    assert.equal(row.actor, work.name);
    assert.equal(row.decision, '驳回');
    assert.ok(row.done && !row.todo && row.handledAt);
    assert.equal(store.decide(row.id, '通过'), false);
    assert.equal(store.decide(row.id, '驳回', '重复提交'), false);
  }
  assert.equal(store.count, 0);
  assert.equal(store.rows.filter(r => r.done).length, doneBefore + todo.length);
  assert.ok(work.switchRole('agent-l2'));
  for (const row of todo) {
    assert.ok(!store.rows.some(item => item.id === row.id));
    assert.equal(store.source(row.no), undefined);
    assert.equal(store.decide(row.id, '通过'), false);
  }
});

scenario('审批中心：申请人只能在本人申请中回看驳回理由，原申请理由仍保留', (work, pinia) => {
  const store = useMobileApprovals(pinia);
  const ticket = sample(work, '咨询', '处理中');
  const input = { action: '申请挂起', reason: '故障', approver: work.group + '（李强）' };
  assert.ok(work.submitFlow(ticket, completedForm(work, ticket), input));
  const id = ticket.mobileApproval.code;
  assert.ok(work.switchRole('team-leader'));
  assert.ok(store.decide(id, '驳回', '请补充复现步骤'));
  assert.ok(work.switchRole('agent-l2'));
  const row = store.rows.find(r => r.id === id);
  assert.ok(row.mine && !row.todo && !row.done && !store.canWithdraw(row));
  const detail = viewText(approvalSheet(pinia, row, 'mine').body());
  assert.match(detail, /故障/);
  assert.match(detail, /请补充复现步骤/);
});

scenario('审批中心：取消驳回可继续或放弃，切换账号后旧确认失效', async (work, pinia) => {
  const store = leaderApprovals(work, pinia);
  const row = store.rows.find(r => r.todo && r.type === '申请挂起');
  const { button, field } = approvalSheet(pinia, row);
  await button('驳回')();
  await button('取消')();
  assert.ok(!field() && row.todo);
  await button('驳回')();
  field().onChange('请补充设备日志');
  await button('取消')();
  await button('继续填写')();
  assert.equal(field().value, '请补充设备日志');
  await button('取消')();
  button('放弃填写')();
  await button('驳回')();
  assert.equal(field().value, '');
  field().onChange('核实处理时限');
  const confirm = button('确认驳回');
  assert.ok(work.switchRole('complaint-supervisor') && row.todo, '新账号也能审批本单');
  confirm();
  assert.ok(row.todo && !row.opinion && store.source(row.no).nodeStatus === '申请挂起中');
});

scenario('审批中心：通过和强结免审保留二次确认，取消不消耗待办', async (work, pinia) => {
  const store = leaderApprovals(work, pinia);
  for (const [type, action] of [['申请关闭', '通过'], ['工单强结审批', '免审']]) {
    const row = store.rows.find(r => r.todo && r.type === type);
    const { button, field } = approvalSheet(pinia, row);
    await button(action)();
    assert.ok(row.todo && !field());
    await button('取消')();
    assert.ok(row.todo);
    await button(action)();
    button('确认' + action)();
    assert.ok(row.done && row.decision === action && row.status === '已通过');
  }
});

scenario('审批中心：仅强结类型可免审，标题关键词不影响审批', (work, pinia) => {
  const store = leaderApprovals(work, pinia);
  for (const type of ['申请挂起', '申请关闭']) {
    const row = store.rows.find(r => r.todo && r.type === type);
    row.title = '客户咨询强制结案后的处理方式';
    assert.equal(store.canReview(row, '免审'), false);
    assert.equal(store.decide(row.id, '免审'), false);
    assert.equal(store.decide(row.id, '驳回'), false);
    assert.ok(row.todo);
  }
  const force = store.rows.find(r => r.todo && r.type === '工单强结审批');
  force.title = '多次联系客户未接听';
  assert.equal(store.decide(force.id, '驳回', '  '), false);
  assert.equal(store.canReview(force, '免审'), true);
  assert.equal(store.decide(force.id, '免审'), true);
});

scenario('审批中心：强结免审复核来源状态，结果为已通过且单独记录免审方式', (work, pinia) => {
  const store = leaderApprovals(work, pinia);
  const row = store.rows.find(r => r.todo && r.type === '工单强结审批');
  const t = store.source(row.no);
  const count = store.count;
  t.nodeStatus = '处理中';
  assert.equal(store.count, count - 1);
  assert.ok(!store.rows.some(item => item.id === row.id));
  assert.equal(store.source(row.no), undefined);
  assert.equal(store.decide(row.id, '免审'), false);
  t.nodeStatus = '申请强结中';
  assert.equal(store.count, count);
  assert.equal(store.canReview(row, '免审'), true);
  assert.equal(store.decide(row.id, '免审'), true);
  assert.equal(store.count, count - 1);
  assert.ok(row.done && !row.todo && row.handledAt);
  assert.equal(row.status, '已通过');
  assert.equal(row.decision, '免审');
  assert.equal(row.actor, work.name);
  assert.equal(row.opinion, '');
  assert.ok(store.rows.some(item => item.id === row.id && item.done));
  assert.equal(store.source(row.no), t);
  assert.equal(t.nodeStatus, '已强结');
  assert.equal(t.slaSub, '已停表');
  assert.equal(store.decide(row.id, '免审'), false);
  assert.equal(store.decide(row.id, '驳回', '重复提交'), false);
  const pending = store.rows.find(item => item.todo);
  work.logout();
  assert.equal(store.decide(pending.id, '通过'), false);
});

scenario('审批中心：通过后关联工单的状态与申请类型一致', (work, pinia) => {
  const store = leaderApprovals(work, pinia);
  const status = { 申请挂起: '已挂起', 申请关闭: '已关闭', 工单强结审批: '已强结' };
  const todo = store.rows.filter(item => item.todo);
  const doneBefore = store.rows.filter(item => item.done).length;
  for (const [index, row] of todo.entries()) {
    assert.equal(store.decide(row.id, '通过'), true);
    assert.equal(store.count, todo.length - index - 1);
    assert.equal(store.rows.filter(item => item.done).length, doneBefore + index + 1);
    assert.ok(store.rows.some(item => item.id === row.id && item.done && !item.todo && !item.mine));
    assert.equal(row.actor, work.name);
    assert.equal(row.status, '已通过');
    assert.equal(row.decision, '通过');
    assert.equal(store.decide(row.id, '通过'), false);
    const t = store.source(row.no);
    assert.equal(t.nodeStatus, status[row.type]);
    assert.equal(work.canEdit(t), false);
    assert.deepEqual(work.actionsFor(t, false), []);
  }
  assert.equal(store.count, 0);
});

scenario('审批中心：班组长切回二线专员后只保留本人申请，原待办和旧抄送来源均不可访问', (work, pinia) => {
  const store = leaderApprovals(work, pinia);
  const todo = store.rows.find(r => r.todo && r.type === '工单强结审批');
  const formerCopy = store.rows.find(r => r.no === 'IFLYZX-20260814-00012');
  assert.ok(formerCopy?.done && formerCopy.actor === work.name && store.source(formerCopy.no));
  assert.ok(store.source(todo.no));
  assert.ok(work.switchRole('agent-l2'));
  assert.equal(store.canApprove, false);
  assert.equal(work.hasApproval, true);
  assert.deepEqual(store.scopes, ['todo', 'done', 'mine']);
  assert.equal(store.canReview(todo, '通过'), false);
  assert.equal(store.count, 0);
  assert.equal(store.source(todo.no), undefined);
  assert.equal(store.decide(todo.id, '通过'), false);
  assert.equal(store.decide(todo.id, '免审'), false);
  assert.equal(store.decide(todo.id, '驳回', '补充说明'), false);
  assert.ok(store.rows.some(r => r.mine && r.no === 'IFLYZX-20260817-00008' && store.source(r.no)));
  assert.ok(store.rows.every(r => r.mine && r.applicant === work.name && !r.todo && !r.done));
  assert.ok(work.canView(work.rows.find(t => t.no === formerCopy.no)), '普通查询仍可查看该工单');
  assert.equal(store.source(formerCopy.no), undefined, '旧抄送不能授予审批来源权限');
  assert.equal(store.canReview(formerCopy, '通过'), false);
  assert.equal(store.decide(formerCopy.id, '通过'), false);
  assert.equal(store.decide(formerCopy.id, '撤回'), false);
});

for (const [action, reason] of [['申请挂起','故障'], ['关闭工单','重复工单'], ['强结','客户失联']]) {
  scenario('审批中心与工单双向撤回：' + action, (work, pinia) => {
    assert.ok(work.switchRole('agent-l2'));
    const approvals = useMobileApprovals(pinia);
    const t = sample(work, '咨询', '处理中');
    const input = { action, reason, approver: action === '强结' ? '班组长 · 王经理' : work.group + '（李强）' };
    assert.ok(work.submitFlow(t, completedForm(work, t), input));
    const row = approvals.rows.find(r => r.id === t.mobileApproval.code);
    assert.ok(row.mine && !row.todo);
    assert.ok(approvals.canWithdraw(row));
    assert.ok(work.switchRole('team-leader'));
    assert.equal(approvals.canWithdraw(row), false);
    assert.equal(approvals.decide(row.id, '撤回'), false);
    assert.ok(work.switchRole('agent-l2'));
    assert.equal(approvals.decide(row.id, '通过'), false);
    assert.equal(approvals.decide(row.id, '免审'), false);
    assert.equal(approvals.decide(row.id, '撤回'), true);
    assert.equal(t.nodeStatus, '处理中');
    assert.equal(row.status, '已撤回');
    assert.ok(approvals.rows.some(r => r.id === row.id && r.mine && !r.todo && !r.done));
    assert.equal(approvals.count, 0);
    assert.ok(work.submitFlow(t, completedForm(work, t), input));
    assert.equal(approvals.decide(row.id, '撤回'), false);
    assert.ok(work.submitFlow(t, work.processForm(t), { action: '撤回' }));
    const withdrawn = approvals.rows.filter(r => r.no === t.no && r.status === '已撤回');
    assert.equal(withdrawn.length, 2);
    assert.ok(withdrawn.every(r => r.mine && !r.todo && !r.done && !approvals.canWithdraw(r)));
  });
}

for (const person of ['', '陈技支']) {
  scenario('升级至' + (person || '技术支持组池'), work => {
    const t = sample(work, '咨询', '处理中');
    const input = { action: '升级', channel: '技术支持组', target: '指定技术支持' };
    reject(work, t, input);
    submit(work, t, { ...input, target: person ? input.target : '到技术支持组池', person }, '已升级技术支持');
    assert.equal(t.groupId, 'tech');
    assert.equal(t.primaryOwner, work.name);
    assert.equal(t.assignee, person || null);
    assert.ok(!work.mine.includes(t) && !work.pool.includes(t));
    assert.deepEqual(work.actionsFor(t, false), []);
    if (person) {
      assert.ok(work.done.includes(t));
      work.switchRole('tech-support');
      assert.ok(work.mine.includes(t) && work.canEdit(t));
      assert.deepEqual(work.actionsFor(t, false), ['下送']);
    }
  });
}

scenario('详情：催补和关联可分别打开原面板，逐条知晓只减少未读，无数据分别隐藏', async (work, pinia) => {
  const params = reactive({ no: 'IFLYTS-20260716-00002' });
  let render;
  // 用 Vue 提供路由和组件上下文，保留详情模板的实际点击事件，不挂载原生弹层。
  const app = createSSRApp({
    setup() {
      render = WorkDetail.setup({}, { expose() {} });
      return () => null;
    },
  }).use(pinia);
  app.provide(routeLocationKey, { params, query: {} });
  app.provide(routerKey, {});
  app.provide(matchedRouteKey, { value: { leaveGuards: new Set(), updateGuards: new Set() } });
  await renderToString(app);
  const nodes = () => viewNodes(render({}, []));
  const entry = pattern => nodes().find(n => n.type === 'button' && pattern.test(viewText(n)));
  const panel = title => nodes().find(n => n.props?.title === title);
  const reminders = () => entry(/催办|补充/);
  const related = () => entry(/关联工单/);
  assert.match(viewText(reminders()), /催办\s*2.*补充\s*1.*3\s*未读/);
  assert.match(viewText(related()), /关联工单\s*1/);
  related().props.onClick();
  const links = panel('关联工单');
  assert.match(viewText(links.children.default()), /IFLYZX-20260715-91002/);
  links.props.onClose();
  reminders().props.onClick();
  const events = panel('催办与补充');
  const records = viewNodes(events.children.default()).filter(n => n.props?.onAcknowledge);
  assert.equal(records.filter(n => n.props.unread).length, 3);
  records[0].props.onAcknowledge();
  events.props.onClose();
  assert.match(viewText(reminders()), /催办\s*2.*补充\s*1.*2\s*未读/);
  assert.ok(related());
  params.no = 'IFLYZX-20260715-91002';
  assert.ok(!reminders() && related(), '仅有关联工单');
  params.no = externalNo;
  assert.ok(reminders() && !related(), '仅有催补');
  params.no = 'IFLYZX-20260818-00003';
  assert.ok(entry(/查看更多/) && !reminders() && !related(), '两类均无记录');
  params.no = 'IFLYZX-20260818-00004';
  assert.match(viewText(related()), /关联工单\s*2/);
  related().props.onClick();
  const mixed = panel('关联工单').children.default();
  assert.match(viewText(mixed), /IFLYJY-20260817-91004/);
  const aftersale = viewNodes(mixed).find(n => n.type === 'button' && viewText(n).includes('AS-20260817-91004'));
  assert.match(viewText(aftersale), /关联售后.*处理中.*翻译机离线包无法下载/);
  await aftersale.props.onClick();
  assert.equal(work.toast, '移动端暂不支持查看售后工单，请前往 PC 端查看。');
  assert.ok(panel('关联工单'), '提示后保留当前关联面板');
  panel('关联工单').props.onClose();
  params.no = 'IFLYZX-20260818-00003';
  const source = work.rows.find(row => row.no === params.no);
  source.linkedAftersaleNo = 'AS-20260818-11111';
  assert.match(viewText(related()), /关联工单\s*1/);
  related().props.onClick();
  assert.match(viewText(panel('关联工单').children.default()), /售后工单.*AS-20260818-11111/);
});

scenario('催补样例独立于其他工单，按时间倒序且知晓状态与列表一致', work => {
  const ids = new Set();
  const reminders = work.rows.filter(t => t.hasDunning || t.hasSupplement);
  assert.deepEqual(reminders.map(t => t.no.slice(-5)).sort(), ['00001', '00002', '00004', '00005', '00007']);
  for (const t of work.rows) {
    for (const [records, has, unread] of [
      [t.dunningRecords, t.hasDunning, t.dunningUnread],
      [t.supplementRecords, t.hasSupplement, t.supplementUnread],
    ]) {
      assert.equal(!!records?.length, !!has, t.no);
      if (!has) continue;
      assert.equal(records.some(r => !r.read), unread);
      let latest = t.updatedAt;
      for (const r of records) {
        assert.ok(r.id && !ids.has(r.id) && r.who && r.content.trim());
        ids.add(r.id);
        assert.ok(r.when >= t.createdAt && r.when <= latest);
        latest = r.when;
        assert.equal(!!r.readAt, r.read);
        if (r.read) assert.ok(r.readAt >= r.when && r.readAt <= t.updatedAt);
        assert.equal(r.contacted, t.no === externalNo && r.id === 's830-info');
      }
    }
  }
  const [course, translation, notebook, trial] = ['00002', '00004', '00005', '00007']
    .map(suffix => reminders.find(t => t.no.endsWith(suffix)));
  assert.match(course.supplementRecords[0].attachments[0], /扣款/);
  assert.match(translation.dunningRecords[0].content, /12:15/);
  assert.ok(notebook.supplementRecords.every(r => r.attachments?.length));
  assert.match(trial.supplementRecords[0].content, /收件/);
  assert.equal(translation.dunningUnread, false);
  assert.equal(trial.supplementUnread, false);
});

scenario('00001 黑猫催补完整复用 PC 原件，知晓和编辑不影响原件及其他会话', work => {
  const t = work.mine.find(row => row.no === externalNo);
  const expected = structuredClone(pcReminders);
  const [complaint, info] = expected.supplementRecords;
  assert.deepEqual([expected.dunningRecords.length, expected.supplementRecords.length], [1, 2]);
  assert.deepEqual([expected.dunningRecords[0].when, complaint.when, info.when], ['今天 10:15', '今天 09:35', '今天 08:50']);
  expected.dunningRecords[0].when = '2026-08-17 10:15:00';
  complaint.when = '2026-08-17 09:35:00';
  info.when = '2026-08-17 08:50:00';
  info.readAt = '2026-08-17 08:55:20';
  const records = row => ({ dunningRecords: row.dunningRecords, supplementRecords: row.supplementRecords });
  assert.deepEqual(records(t), expected);
  const [first, prior] = t.supplementRecords;
  assert.equal(first.supplementType, '补充投诉信息');
  assert.equal(first.complaintChannels[0].complaintNo, 'HM20260817002');
  work.acknowledge(t, 'supplement', first.id);
  assert.ok(first.read && first.readAt >= first.when && !first.contacted);
  assert.ok(!t.supplementUnread && t.dunningUnread);
  assert.deepEqual(prior, info);
  const [urge] = t.dunningRecords;
  work.acknowledge(t, 'dunning', urge.id);
  assert.ok(urge.read && urge.readAt >= urge.when && !urge.contacted && !t.dunningUnread);
  first.attachments.push('仅移动端.png');
  first.complaintCategories[0].cat2 = '仅移动端分类';
  first.complaintChannels[0].complaintContent = '仅移动端内容';
  assert.deepEqual(TICKET_DEMO_TAB_OVERRIDES[externalNo], pcReminders);
  const other = createPinia();
  try {
    assert.deepEqual(records(useMobileWork(other).rows.find(row => row.no === externalNo)), expected);
  } finally {
    disposePinia(other);
  }
});

scenario('原型时钟早于催补发起时，整类知晓也不得早于各自发起时间', work => {
  const t = work.mine.find(row => row.no === externalNo);
  const [first, prior] = t.supplementRecords;
  first.when = '2026-09-17 15:30:00';
  work.acknowledge(t, 'supplement');
  assert.equal(first.readAt, first.when);
  assert.equal(prior.readAt, '2026-08-17 08:55:20');
  assert.ok(!t.supplementUnread && prior.contacted && !first.contacted);
});

for (const [suffix, kind] of [['00002', 'dunning'], ['00005', 'supplement']]) {
  scenario(suffix + ' 逐条知晓，最后一条才消除该类未读', work => {
    const t = work.mine.find(row => row.no.endsWith(suffix));
    const [first, second] = t[kind + 'Records'];
    const before = snapshot(work, t);
    const contact = [t.dunningContacted, t.supplementContacted, t.contactedAfterUrge];
    const history = JSON.stringify(work.logs(t.no));
    work.acknowledge(t, kind, '不存在');
    assert.equal(snapshot(work, t), before);
    work.acknowledge(t, kind, second.id);
    assert.ok(second.read && !first.read && t[kind + 'Unread']);
    assert.match(second.readAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    const partial = snapshot(work, t);
    work.acknowledge(t, kind, second.id);
    assert.equal(snapshot(work, t), partial);
    work.acknowledge(t, kind, first.id);
    assert.ok(first.read && first.readAt && !t[kind + 'Unread']);
    assert.ok(!first.contacted && !second.contacted);
    assert.deepEqual([t.dunningContacted, t.supplementContacted, t.contactedAfterUrge], contact);
    assert.equal(JSON.stringify(work.logs(t.no)), history);
    if (kind === 'dunning') assert.ok(t.supplementUnread && !t.supplementRecords[0].read);
  });
}

scenario('汇总误标已读时按明细知晓，重算同类未读并保留权限检查', work => {
  const t = work.mine.find(row => row.no.endsWith('00002'));
  const [first, last] = t.dunningRecords;
  t.dunningUnread = false;
  work.acknowledge(t, 'dunning', first.id);
  assert.ok(first.read && first.readAt && !last.read && t.dunningUnread);
  t.dunningUnread = false;
  work.acknowledge(t, 'dunning', last.id);
  assert.ok(last.read && last.readAt && !t.dunningUnread && !last.contacted);
  t.supplementUnread = false;
  const record = t.supplementRecords[0];
  work.transfer(t, work.group, '王坐席', '交接');
  assert.ok(!work.canHandle(t));
  work.acknowledge(t, 'supplement', record.id);
  assert.ok(!record.read && !record.readAt && !t.supplementUnread);
});

scenario('仅处理结果正文变化更新结果记录，原因、附件和首尾空白不影响结果时间', work => {
  const t = sample(work, '咨询', '处理中');
  const logs = work.logs(t.no);
  const seed = logs[0];
  const latestResult = () => logs.find(log => log.kind === '处理' && log.resultChanged !== false);
  assert.equal(seed.resultChanged, undefined);
  const form = work.processForm(t);
  form.problemCause = '网络中断';
  assert.ok(work.saveProcess(t, form));
  assert.equal(logs[0].resultChanged, false);
  assert.equal(latestResult(), seed);
  form.processResult = '重新同步后已恢复';
  assert.ok(work.saveProcess(t, form));
  const changed = logs[0];
  assert.equal(changed.resultChanged, true);
  form.processResult = ' 重新同步后已恢复 ';
  form.processResultAttachments.push('同步截图.png');
  assert.ok(work.saveProcess(t, form));
  assert.equal(logs[0].resultChanged, false);
  assert.equal(latestResult(), changed);
  assert.equal(t.latestHandling, '重新同步后已恢复');
});

scenario('催补拒绝跨单、跨类和无权限知晓，旧入口仍可整类知晓', work => {
  const t = work.mine.find(row => row.no.endsWith('00002'));
  const other = work.mine.find(row => row.no.endsWith('00005'));
  const before = snapshot(work, t);
  const otherBefore = snapshot(work, other);
  work.acknowledge(t, 'supplement', other.supplementRecords[0].id);
  work.acknowledge(t, 'dunning', t.supplementRecords[0].id);
  assert.equal(snapshot(work, t), before);
  assert.equal(snapshot(work, other), otherBefore);
  work.acknowledge(t, 'dunning');
  assert.ok(!t.dunningUnread && t.dunningRecords.every(r => r.read && r.readAt));
  assert.ok(t.supplementUnread);
  work.transfer(t, work.group, '王坐席', '同组交接');
  assert.ok(!work.canHandle(t));
  work.acknowledge(t, 'supplement', t.supplementRecords[0].id);
  work.acknowledge(t, 'supplement');
  assert.ok(t.supplementUnread && !t.supplementRecords[0].read);
  work.logout();
  work.acknowledge(other, 'supplement', other.supplementRecords[0].id);
  assert.equal(snapshot(work, other), otherBefore);
});

scenario('处理人调整风险判断，保留监控已核实的风险等级', work => {
  const t = sample(work, '投诉', '处理中');
  const levels = [...t.mobileRisk.confirmedLevels];
  assert.ok(work.saveProcess(t, { ...work.processForm(t), riskFlag: '无风险', riskLevel: '' }));
  assert.deepEqual(t.mobileRisk.confirmedLevels, levels);
  assert.equal(work.processForm(t).riskFlag, '无风险');
});

// 仅构造符合格式的占位号码，不读取客户号码，也不发起回拨。
const firstCallback = '140'.padEnd(11, '0');
const secondCallback = '141'.padEnd(11, '0');

scenario('我的回拨电话：保存不自动签入，签入中换号，签出后再次签入沿用新号', work => {
  assert.equal(work.signedIn, false);
  assert.equal(work.setCallback(firstCallback), true);
  assert.equal(work.callback, firstCallback);
  assert.equal(work.signedIn, false);

  work.setSignedIn(true);
  assert.equal(work.signedIn, true);
  assert.equal(work.callback, firstCallback);
  assert.equal(work.setCallback(secondCallback), true);
  assert.equal(work.signedIn, true);
  assert.equal(work.callback, secondCallback);

  work.setSignedIn(false);
  assert.equal(work.signedIn, false);
  assert.equal(work.callback, secondCallback);
  work.setSignedIn(true);
  assert.equal(work.signedIn, true);
  assert.equal(work.callback, secondCallback);
});

scenario('我的回拨电话：无效输入不覆盖原号或改变签入状态，退出账号后禁止保存', work => {
  assert.equal(work.setCallback(firstCallback), true);
  const short = firstCallback.slice(0, -1);
  const invalidNumbers = ['', '   ', short, firstCallback + '0', short + 'X', '120'.padEnd(11, '0')];
  for (const signedIn of [false, true]) {
    work.setSignedIn(signedIn);
    for (const invalid of invalidNumbers) {
      assert.equal(work.setCallback(invalid), false);
      assert.equal(work.callback, firstCallback);
      assert.equal(work.signedIn, signedIn);
    }
  }
  work.logout();
  assert.equal(work.setCallback(secondCallback), false);
  assert.equal(work.callback, '');
  assert.equal(work.signedIn, false);
});

scenario('短信无需话务签入，仅本单增加脱敏履历，流程、催补、时效不变', work => {
  const t = work.mine.find(row => row.no === externalNo);
  const before = JSON.stringify(work.rows);
  const otherLogs = () => JSON.stringify(work.rows.filter(row => row !== t).map(row => work.logs(row.no)));
  const others = otherLogs();
  const count = work.logs(t.no).length;
  assert.equal(work.signedIn, false);
  assert.equal(work.sendSms(t, '进度通知', '正在核实，请联系 139-0000-6102'), true);
  assert.equal(work.toast, '短信发送请求已记录');
  assert.equal(work.signedIn, false);
  assert.equal(work.logs(t.no).length, count + 1);
  const [entry] = work.logs(t.no);
  assert.equal(entry.kind, '短信');
  assert.equal(entry.by, work.name);
  assert.match(entry.text, /136\*{4}3333.*进度通知.*正在核实，请联系 139\*{4}6102/);
  assert.ok(!entry.text.includes(t.customerPhone) && !entry.text.includes('139-0000-6102'));
  assert.equal(JSON.stringify(work.rows), before);
  assert.equal(otherLogs(), others);
});

scenario('手机号无效或短信内容为空时拒绝发送且不留痕', work => {
  const t = sample(work, '咨询', '待响应');
  for (const [phone, content] of [[t.customerPhone, '  \n '], [undefined, '进度通知'], ['12345678901', '进度通知']]) {
    t.customerPhone = phone;
    const before = snapshot(work, t);
    assert.equal(work.sendSms(t, '进度通知', content), false);
    assert.equal(snapshot(work, t), before);
  }
});

scenario('已办、池内及未登录时拦截写入', work => {
  function readOnly(t) {
    const form = completedForm(work, t);
    const before = snapshot(work, t);
    assert.deepEqual(work.actionsFor(t, false), []);
    assert.equal(work.sendSms(t, '进度通知', '正在核实'), false);
    assert.equal(work.saveProcess(t, form), false);
    reject(work, t, { action: '下送' }, form);
    assert.equal(snapshot(work, t), before);
  }
  for (const t of [...work.done, ...work.pool]) readOnly(t);
  const own = sample(work, '咨询', '待响应');
  work.logout();
  readOnly(own);
});
