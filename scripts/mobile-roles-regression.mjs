import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPinia, disposePinia } from 'pinia';
import { runnerImport } from 'vite';

// node scripts/mobile-roles-regression.mjs。共享一份移动端模块，逐例隔离账号、工单和审批记录。
const entry = 'virtual:mobile-roles';
const { module: {
  useMobileWork, useMobileApprovals, useWorkContacts, mobileProfiles, inMobileScope,
  canWorkDesk, canUseApproval, canUseVoice, isMobileAdmin, claimState, claimTicket,
  canBatchAdjust, batchAdjustError, batchSelection, visibleTickets, isSearchableTicket,
} } = await runnerImport(entry, {
  root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  plugins: [{
    name: 'mobile-roles-isolation',
    enforce: 'pre',
    resolveId(id) {
      if (id === entry) return '\0' + entry;
    },
    load(id) {
      if (id === '\0' + entry) return [
        "export { useMobileWork } from '@/views/mobile/work/model';",
        "export { useMobileApprovals } from '@/views/mobile/work/mobileApprovals';",
        "export { useWorkContacts } from '@/views/mobile/work/workContacts';",
        "export * from '@/views/mobile/work/mobileRoles';",
        "export { claimState, claimTicket } from '@/views/mobile/work/mobileClaim';",
        "export { canBatchAdjust, batchAdjustError, batchSelection } from '@/views/mobile/work/mobileBatch';",
        "export { visibleTickets } from '@/views/mobile/work/workRelations';",
        "export { isSearchableTicket } from '@/views/tickets/types/ticket';",
      ].join('\n');
      assert.doesNotMatch(id.replaceAll('\\', '/'), /\/src\/(?:stores\/|router\/|mock\/(?:tickets|ticketDetail|dispatch)\b)/);
    },
  }],
});

function session(ctx, role = 'agent-l2') {
  const pinia = createPinia();
  ctx.after(() => disposePinia(pinia));
  const work = useMobileWork(pinia);
  work.login();
  const approvals = useMobileApprovals(pinia);
  const contacts = useWorkContacts(pinia);
  if (work.roleKey !== role) assert.equal(work.switchRole(role), true, role);
  return { work, approvals, contacts };
}

const admins = ['system-admin', 'ops-admin', 'tenant-admin'];
const roles = ['agent-l2', 'tech-support', 'team-leader', 'complaint-handler', 'complaint-supervisor', 'ops-monitor', 'qa', ...admins];
const reviewers = ['team-leader', 'complaint-supervisor', ...admins];
const approvalScopes = ['todo', 'done', 'mine'];

test('二线两个分岗沿用同一角色，任务、已办、领取范围和审批记录按登录人区分', ctx => {
  const { work, approvals } = session(ctx);
  const customerServiceIds = approvals.rows.map(row => row.id);
  assert.ok(customerServiceIds.length);
  const previous = work.mine[0];
  work.setSignedIn(true);
  assert.ok(work.switchRole('agent-l2', 'as'));
  assert.equal(work.name, '李四');
  assert.equal(work.group, '硬件缺陷组');
  assert.equal(work.hasApproval, true);
  assert.deepEqual(approvals.scopes, approvalScopes);
  assert.ok(approvals.rows.every(row => !customerServiceIds.includes(row.id)));
  assert.equal(work.signedIn, false);
  assert.equal(work.done.length, 0);
  assert.ok(work.canView(previous) && !work.canHandle(previous));
  assert.ok(work.pool.length && work.pool.every(t => t.groupId === 'hardware'));
  const ticket = work.pool[0];
  claim(work, ticket);
  assert.ok(work.canEdit(ticket));
  assert.ok(work.transfer(ticket, work.group, '陈坐席', '同组交接'));
  assert.ok(work.done.includes(ticket));
  assert.ok(work.switchRole('agent-l2', 'cs'));
  assert.equal(work.name, '张三');
  assert.deepEqual(approvals.rows.map(row => row.id), customerServiceIds);
  assert.ok(work.canEdit(previous) && !work.done.includes(ticket));
});

test('仅十种演示身份，角色顺序、工号和基础权限独立核对', () => {
  assert.deepEqual(mobileProfiles.map(p => p.role), roles);
  assert.equal(new Set(mobileProfiles.map(p => p.employeeNo)).size, roles.length);
  for (const role of roles) {
    const hasDesk = !['ops-monitor', 'qa'].includes(role);
    assert.equal(canWorkDesk(role), hasDesk, role);
    assert.equal(canUseVoice(role), true, role + ' 应有本人话务权限');
    assert.equal(canUseApproval(role), true, role);
    assert.equal(isMobileAdmin(role), admins.includes(role), role);
  }
});

for (const role of roles) {
  test(role + ' 的身份、工作台、话务和审批权限', ctx => {
    const { work, approvals } = session(ctx, role);
    const profile = mobileProfiles.find(p => p.role === role);
    assert.deepEqual(work.profile, profile);
    assert.deepEqual([work.roleKey, work.name, work.group, work.employeeNo],
      [role, profile.name, profile.group, profile.employeeNo]);
    assert.equal(work.hasDesk, canWorkDesk(role));
    assert.equal(work.hasApproval, true);
    assert.deepEqual(approvals.scopes, approvalScopes);
    assert.equal(work.hasVoice, true);
    assert.equal(approvals.canApprove, reviewers.includes(role));
    assert.equal(canBatchAdjust(true, profile), ['team-leader', 'complaint-supervisor', 'ops-monitor'].includes(role));
    if (role === 'ops-monitor') assert.deepEqual(approvals.rows, []);
    if (!reviewers.includes(role)) assert.equal(approvals.count, 0);
    assert.equal(work.signedIn, false);
    assert.equal(work.setCallback('13900009202'), true);
    assert.equal(work.callback, '13900009202');
    assert.equal(work.signedIn, false, '设置本人回拨号码不自动签入');
    work.setSignedIn(true);
    assert.equal(work.signedIn, true);
    assert.equal(work.setCallback('13900009203'), true);
    assert.equal(work.signedIn, true, '签入中换号不签出');
    assert.equal(work.callback, '13900009203');
    work.setSignedIn(false);
    assert.equal(work.signedIn, false);
    assert.equal(work.callback, '13900009203', '签出后保留本人回拨号码');
    if (!work.hasDesk) assert.deepEqual([...work.mine, ...work.pool, ...work.done], []);
  });
}

test('换人后话务签出，不沿用上个身份的回拨号码或审批权限', ctx => {
  const { work, approvals } = session(ctx, 'team-leader');
  work.setSignedIn(true, '13900009202');
  assert.ok(work.signedIn && approvals.canApprove);
  assert.equal(work.switchRole('qa'), true);
  assert.equal(work.signedIn, false);
  assert.notEqual(work.callback, '13900009202');
  assert.equal(approvals.canApprove, false);
  assert.equal(work.switchRole('agent-l2'), true);
  assert.equal(work.signedIn, false);
  assert.notEqual(work.callback, '13900009202');
  assert.equal(approvals.canApprove, false);
});

// 从原始样例中取不同组的待领单，避免用已经按角色过滤的工单池反推权限。
function poolSample(work, groupId, type = '咨询') {
  const t = work.rows.find(row => row.tab === 'pool' && row.nodeStatus === '未认领' && !row.assignee
    && row.groupId === groupId && row.type === type);
  assert.ok(t, '缺少待领取样例 ' + groupId + ' / ' + type);
  return t;
}

function claim(work, t) {
  const { signedIn, callback } = work;
  const { inTransit } = work.batchCapacity([], work.name);
  assert.ok(work.pool.includes(t));
  assert.equal(claimState(work, t), 'claimable');
  assert.equal(t.assignee, null);
  assert.equal(claimTicket(work, t), true);
  assert.equal(t.assignee, work.name);
  assert.ok(work.mine.includes(t) && !work.pool.includes(t));
  assert.equal(claimState(work, t), 'hidden');
  assert.equal(claimTicket(work, t), false);
  assert.equal(work.batchCapacity([], work.name).inTransit, inTransit + 1, '重复领取不重复计入本人在途');
  assert.equal(work.signedIn, signedIn, '领单不改变话务签入状态');
  assert.equal(work.callback, callback, '领单不修改本人回拨号码');
}

test('领单不依赖话务权限或回拨号码', ctx => {
  const { work } = session(ctx);
  const t = poolSample(work, 'line2');
  const withoutVoice = { ...work, hasVoice: false, callback: '' };
  assert.equal(claimState(withoutVoice, t), 'claimable');
  assert.equal(claimTicket(withoutVoice, t), true);
  assert.equal(t.assignee, work.name);
  assert.equal(withoutVoice.signedIn, false);
  assert.equal(withoutVoice.callback, '');
});

test('二线换岗后签入也不能领取原组工单，领取本组工单仅增加本人在途', ctx => {
  const { work } = session(ctx);
  const previous = work.name;
  const pending = poolSample(work, 'line2');
  assert.equal(claimState(work, pending), 'claimable');
  const before = work.batchCapacity([], previous).inTransit;
  assert.ok(work.switchRole('agent-l2', 'as'));
  work.setSignedIn(true, '13900009208');
  assert.equal(work.signedIn, true);
  assert.equal(claimState(work, pending), 'hidden');
  assert.equal(claimTicket(work, pending), false);
  assert.equal(pending.assignee, null);
  claim(work, poolSample(work, 'hardware', '投诉'));
  assert.equal(work.batchCapacity([], previous).inTransit, before);
});

for (const [role, group, allowed] of [
  ['agent-l2', ['line2'], ['line2']],
  ['tech-support', ['tech'], ['tech']],
  ['team-leader', ['line2', 'hardware'], ['line2', 'hardware']],
  ['complaint-supervisor', ['line2', 'hardware'], ['line2', 'hardware', 'tech']],
  ...admins.map(role => [role, ['line2', 'hardware', 'tech'], ['line2', 'hardware', 'tech']]),
]) {
  test(role + ' 的管辖范围和可领取范围分别校验', ctx => {
    const { work } = session(ctx, role);
    for (const groupId of ['line2', 'hardware', 'tech']) {
      const t = poolSample(work, groupId, groupId === 'hardware' ? '投诉' : '咨询');
      assert.equal(inMobileScope(work.profile, t), group.includes(groupId), groupId);
      assert.equal(work.inScope(t), group.includes(groupId), groupId);
      assert.equal(work.pool.includes(t), allowed.includes(groupId), groupId);
      assert.equal(claimState(work, t), allowed.includes(groupId) ? 'claimable' : 'hidden', groupId);
      if (!allowed.includes(groupId)) assert.equal(claimTicket(work, t), false, groupId);
    }
  });
}

test('技术支持未签入也可主动领单、保存、下送，不能退回或直接结案', ctx => {
  const { work } = session(ctx, 'tech-support');
  const t = poolSample(work, 'tech');
  assert.equal(work.signedIn, false);
  claim(work, t);
  assert.ok(work.canEdit(t));
  const actions = work.actionsFor(t, false);
  assert.ok(actions.includes('下送'));
  const form = work.processForm(t);
  form.problemCause = '设备同步异常';
  form.processResult = '已恢复同步并确认正常';
  form.serviceType = '软件问题/其他';
  form.serviceMethod = '处理人直接解决';
  form.conclusion = '已解决：处理人解决';
  assert.equal(work.saveProcess(t, form), true);
  assert.equal(work.logs(t.no)[0].by, work.name);
  for (const action of ['退回', '直接结案', '关闭工单', '强结']) {
    assert.ok(!actions.includes(action));
    const before = JSON.stringify([t, work.logs(t.no)]);
    assert.equal(work.submitFlow(t, form, { action, reason: '越权校验' }), false, action);
    assert.equal(JSON.stringify([t, work.logs(t.no)]), before);
  }
  assert.equal(work.submitFlow(t, form, { action: '下送' }), true);
  assert.equal(t.nodeStatus, '调研中');
});

test('投诉督导可领取管辖外的全中心待领单', ctx => {
  const { work } = session(ctx, 'complaint-supervisor');
  const t = poolSample(work, 'tech');
  assert.equal(work.inScope(t), false);
  claim(work, t);
  assert.ok(work.canView(t));
});

test('客诉专员只能接投诉，不因查看未管控投诉取得办理权', ctx => {
  const { work } = session(ctx, 'complaint-handler');
  const unrelated = poolSample(work, 'line2');
  assert.equal(claimState(work, unrelated), 'hidden');
  assert.equal(claimTicket(work, unrelated), false);
  const t = poolSample(work, 'line2', '投诉');
  assert.equal(work.canEdit(t), false);
  claim(work, t);
  assert.equal(work.canEdit(t), false, '未管控投诉不能编辑');
  assert.equal(work.canUpload(t), false);
  assert.equal(work.saveProcess(t, work.processForm(t)), false);
  assert.equal(work.canEdit(work.mine.find(row => row.controlledBy === work.name)), true);
});

for (const role of ['ops-monitor', 'qa']) {
  test(role + ' 设置本人回拨及签入签出不授予办理、领取或联系客户权限', ctx => {
    const { work, contacts, approvals } = session(ctx, role);
    const t = work.rows.find(row => row.no === 'IFLYZX-20260818-00004');
    const pending = poolSample(work, 'line2');
    assert.ok(t && work.canView(t));
    const before = JSON.stringify([work.rows, work.logs(t.no), work.logs(pending.no)]);
    assert.equal(work.setCallback('13800009205'), true);
    assert.equal(work.signedIn, false);
    for (const signedIn of [true, false]) {
      work.setSignedIn(signedIn);
      assert.equal(work.signedIn, signedIn);
      assert.equal(work.callback, '13800009205');
      assert.equal(work.hasDesk, false);
      assert.equal(approvals.canApprove, false);
      assert.equal(canBatchAdjust(true, work.profile), role === 'ops-monitor');
      assert.equal(work.canHandle(t), false);
      assert.equal(work.canEdit(t), false);
      assert.deepEqual(work.actionsFor(t, false), []);
      assert.equal(work.saveProcess(t, { ...work.processForm(t), processResult: '越权提交' }), false);
      assert.equal(claimState(work, pending), 'hidden');
      assert.equal(claimTicket(work, pending), false);
      assert.equal(contacts.canContact(t), false);
      assert.equal(contacts.dialLocal(t), false);
      assert.equal(contacts.sendSms(t, '进度通知', '正在核实'), false);
      contacts.call(t);
      assert.equal(JSON.stringify([work.rows, work.logs(t.no), work.logs(pending.no)]), before);
    }
  });

  test(role + ' 可查看授权工单，不能沿用前一身份的编辑、联系或领取权限', ctx => {
    const { work, contacts } = session(ctx);
    const old = work.mine.find(t => work.canEdit(t));
    assert.ok(old);
    const saved = work.processForm(old);
    saved.processResult = '切换前已保存的进展';
    assert.equal(work.saveProcess(old, saved), true);
    const author = work.name;
    const form = work.processForm(old);
    form.processResult = '切换前尚未提交的修改';
    assert.equal(contacts.save(old, '李女士', '13800009136'), '');
    assert.equal(work.switchRole(role), true);
    const current = work.rows.find(row => row.no === old.no);
    assert.ok(current && work.canView(current));
    assert.deepEqual(work.processForm(current), saved, '换人后只能读到已保存版本');
    assert.equal(work.logs(current.no)[0].by, author);
    assert.equal(contacts.recipient(current, 'final').phone, '—');
    const before = JSON.stringify([work.rows, work.logs(old.no)]);
    for (const t of new Set([old, current])) {
      assert.equal(work.canHandle(t), false);
      assert.equal(work.canEdit(t), false);
      // PC 附件历史允许质检手工补传，不授予处理表单写权。
      assert.equal(work.canUpload(t), role === 'qa');
      assert.deepEqual(work.actionsFor(t, true), []);
      assert.equal(work.saveProcess(t, form), false);
      assert.equal(work.submitFlow(t, form, { action: '下送' }, true), false);
      assert.equal(contacts.dialLocal(t), false);
      assert.equal(contacts.sendSms(t, '进度通知', '正在核实'), false);
      contacts.call(t);
    }
    assert.equal(JSON.stringify([work.rows, work.logs(old.no)]), before);
    assert.equal(claimTicket(work, poolSample(work, 'line2')), false);
    assert.equal(work.switchRole('agent-l2'), true);
    assert.deepEqual(work.processForm(old), saved, '切回原身份也不恢复放弃的修改');
  });
}

test('审批人切为质检、工单运营或二线专员后，旧强结申请不能继续办理', ctx => {
  const { work, approvals } = session(ctx, 'team-leader');
  const force = approvals.rows.find(row => row.todo && row.type === '工单强结审批');
  assert.ok(force && approvals.canReview(force, '免审'));
  for (const role of ['qa', 'ops-monitor', 'agent-l2']) {
    assert.equal(work.switchRole(role), true);
    const before = JSON.stringify(approvals.rows);
    for (const action of ['通过', '免审', '驳回']) {
      assert.equal(approvals.canReview(force, action), false);
      assert.equal(approvals.decide(force.id, action, '复核原因'), false);
    }
    assert.equal(JSON.stringify(approvals.rows), before);
    assert.equal(approvals.source(force.no), undefined, role);
  }
});

test('未登录与已排除的身份不能切换，失败不改变当前身份', ctx => {
  const { work } = session(ctx);
  for (const role of ['agent-l1', 'xiaozhi-agent', 'unknown']) {
    assert.equal(work.switchRole(role), false);
    assert.equal(work.roleKey, 'agent-l2');
  }
  work.logout();
  assert.equal(work.switchRole('team-leader'), false);
  assert.equal(work.loggedIn, false);
});

test('十种角色都能打开查询命中的工单，非本人查看张三的在办单不取得办理权', ctx => {
  const { work, contacts } = session(ctx);
  const t = work.rows.find(row => row.no === 'IFLYZX-20260818-00004');
  assert.equal(t?.assignee, '张三');
  for (const role of roles) {
    if (work.roleKey !== role) assert.equal(work.switchRole(role), true);
    const details = visibleTickets(work.rows, work);
    for (const row of work.rows.filter(isSearchableTicket)) {
      assert.equal(work.canView(row), true, role + ' 无法查看 ' + row.no);
      assert.equal(details.get(row.no), row, role + ' 详情缺失 ' + row.no);
    }
    const owner = role === 'agent-l2';
    assert.equal(work.canHandle(t), owner, role);
    assert.equal(work.canEdit(t), owner, role);
    assert.equal(contacts.canContact(t), owner, role);
    assert.equal(work.canUpload(t), owner || role === 'qa', role);
    assert.equal(claimState(work, t), 'hidden', role);
    if (!owner) {
      assert.deepEqual(work.actionsFor(t, false), [], role);
      assert.equal(work.canTransfer(t, false), false, role);
    }
    const queryAdjust = ['team-leader', 'complaint-supervisor', 'ops-monitor'].includes(role);
    assert.equal(batchAdjustError(t, true, work.profile) === '', queryAdjust, role);
  }
});

test('技术支持跨组查看张三工单，签入前后均不能联系、代办或借用审批入口', ctx => {
  const { work, contacts, approvals } = session(ctx, 'tech-support');
  const t = visibleTickets(work.rows, work).get('IFLYZX-20260818-00004');
  assert.equal(t?.assignee, '张三');
  assert.equal(work.inScope(t), false);
  assert.ok(!work.mine.includes(t) && !work.pool.includes(t));
  const snapshot = () => JSON.stringify([t, work.processForm(t), work.logs(t.no), approvals.rows]);
  const before = snapshot();
  const form = work.processForm(t);
  form.processResult = '不应写入的跨组操作';
  assert.equal(work.saveProcess(t, form), false);
  assert.equal(work.submitFlow(t, form, { action: '下送' }, true), false);
  assert.equal(contacts.dialLocal(t), false);
  assert.equal(contacts.sendSms(t, '进度通知', '正在核实'), false);
  work.setSignedIn(true);
  assert.ok(work.signedIn);
  contacts.call(t);
  assert.equal(claimTicket(work, t), false);
  assert.ok(!approvals.source(t.no));
  assert.equal(snapshot(), before);
});

test('查询详情仍排除草稿、归档工单和未登录访问', ctx => {
  const { work } = session(ctx);
  const t = work.mine.find(row => work.canEdit(row));
  assert.ok(t && work.canView(t));
  for (const flags of [{ isDraft: true }, { nodeStatus: '草稿' }, { archived: true }]) {
    const excluded = { ...t, ...flags };
    assert.equal(work.canView(excluded), false);
    assert.equal(visibleTickets([excluded], work).has(t.no), false);
  }
  work.logout();
  assert.equal(work.canView(t), false);
  assert.equal(visibleTickets(work.rows, work).size, 0);
});

function adjustment(work, tickets, fromQuery = true) {
  return {
    target: '二线技术支持组', person: '王坐席', reason: '核对角色切换后的调剂权限',
    selection: batchSelection(tickets, fromQuery, work.profile),
    confirmedLoad: work.batchCapacity(tickets, '王坐席').inTransit,
  };
}

test('班组长调剂仅限管辖内来源，混选不部分提交，工单运营和督导调剂权不带入详情', ctx => {
  const { work } = session(ctx, 'team-leader');
  const inside = work.rows.find(t => t.groupId === 'line2' && t.assignee === '张三' && t.nodeStatus === '待响应');
  assert.ok(inside);
  const outside = poolSample(work, 'tech');
  assert.equal(batchAdjustError(inside, true, work.profile), '');
  assert.ok(batchAdjustError(outside, true, work.profile));
  const tickets = [inside, outside];
  const before = JSON.stringify(tickets);
  assert.equal(work.batchAdjust(tickets, true, adjustment(work, tickets)), false);
  assert.equal(JSON.stringify(tickets), before);
  work.switchRole('ops-monitor');
  const oldSelection = adjustment(work, tickets);
  for (const role of ['ops-monitor', 'complaint-supervisor']) {
    if (work.roleKey !== role) work.switchRole(role);
    assert.equal(batchAdjustError(outside, true, work.profile), '');
    assert.equal(work.canTransfer(inside, true), false);
    assert.equal(work.canEdit(inside), false);
  }
  assert.equal(work.batchAdjust(tickets, true, oldSelection), false);
  assert.equal(JSON.stringify(tickets), before);
  assert.equal(work.batchAdjust(tickets, true, adjustment(work, tickets)), true, work.toast);
  assert.ok(tickets.every(t => t.assignee === '王坐席'));
});

test('已委派单仍有协办任务时主责可保存，保留归属和委派，其他人不可代写', ctx => {
  const { work } = session(ctx);
  const t = work.mine.find(row => row.nodeStatus === '已委派' && row.mobileTasks?.length);
  assert.ok(t && work.canEdit(t));
  const tasks = JSON.stringify(t.mobileTasks);
  const count = work.logs(t.no).length;
  const form = work.processForm(t);
  form.processResult = '已收到协办进度，等待进一步核对';
  assert.equal(work.saveProcess(t, form), true);
  assert.equal(t.nodeStatus, '已委派');
  assert.equal(t.assignee, work.name);
  assert.equal(JSON.stringify(t.mobileTasks), tasks);
  assert.equal(work.processForm(t).processResult, form.processResult);
  const logs = work.logs(t.no);
  assert.equal(logs.length, count + 1);
  assert.equal(logs[0].kind, '处理');
  assert.equal(logs[0].by, work.name);
  assert.ok(logs[0].text.includes(form.processResult));
  assert.equal(work.switchRole('team-leader'), true);
  assert.equal(work.canEdit(t), false);
  assert.equal(work.saveProcess(t, { ...form, processResult: '不能代写' }), false);
  assert.equal(work.processForm(t).processResult, form.processResult);
  assert.equal(work.logs(t.no).length, count + 1);
});

test('已委派主责不可下送、详情调剂或在我的任务中批量调剂', ctx => {
  const { work } = session(ctx);
  const t = work.mine.find(row => row.nodeStatus === '已委派');
  assert.ok(t && work.canEdit(t));
  const form = work.processForm(t);
  form.processResult = '不应随被拒绝的操作保存';
  const snapshot = () => JSON.stringify([t, work.processForm(t), work.logs(t.no)]);
  const before = snapshot();
  const input = adjustment(work, [t], false);
  for (const action of ['下送', '调剂']) {
    assert.ok(!work.actionsFor(t, false).includes(action));
    assert.equal(work.submitFlow(t, form, { action, ...input }), false, action);
  }
  assert.equal(work.canTransfer(t, false), false);
  assert.ok(batchAdjustError(t, false, work.profile));
  assert.equal(work.batchAdjust([t], false, input), false);
  assert.equal(snapshot(), before);
});

test('本人在审批和调研期间不能越过节点限制保存处理内容', ctx => {
  const { work } = session(ctx);
  const t = work.mine.find(row => row.nodeStatus === '待响应');
  assert.ok(t);
  for (const status of ['申请挂起中', '申请强结中', '调研中']) {
    t.nodeStatus = status;
    const form = work.processForm(t);
    form.processResult = '不应写入的处理内容';
    const before = JSON.stringify([t, work.logs(t.no)]);
    assert.equal(work.canEdit(t), false, status);
    assert.equal(work.saveProcess(t, form), false, status);
    assert.equal(JSON.stringify([t, work.logs(t.no)]), before);
  }
});

test('授权班组长可办强结，质检和工单运营均不显示他人审批的申请', ctx => {
  const { work, approvals } = session(ctx, 'team-leader');
  const force = approvals.rows.find(row => row.todo && row.type === '工单强结审批');
  assert.ok(force);
  const count = approvals.count;
  assert.equal(approvals.decide(force.id, '通过'), true);
  assert.equal(approvals.count, count - 1);
  assert.equal(approvals.source(force.no)?.nodeStatus, '已强结');
  work.switchRole('qa');
  assert.ok(!approvals.rows.some(row => row.id === force.id));
  assert.equal(approvals.source(force.no), undefined);
  assert.equal(approvals.decide(force.id, '免审'), false);
  work.switchRole('ops-monitor');
  assert.ok(!approvals.source(force.no));
});
