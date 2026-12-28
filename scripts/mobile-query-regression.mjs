import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPinia, disposePinia } from 'pinia';
import { createSSRApp, effectScope, nextTick, proxyRefs } from 'vue';
import { compileScript, parse } from 'vue/compiler-sfc';
import { routeLocationKey, routerKey } from 'vue-router';
import { runnerImport, transformWithOxc } from 'vite';

// node scripts/mobile-query-regression.mjs。只执行列表 setup 和查询依赖，不挂载页面。
const entry = 'virtual:mobile-query';
const { module: {
  NODE_STATUS_OPTIONS, matchesNodeStatus, registerUnclaimedStatusLabel, mobileStatus, useMobileWork, WorkList,
} } = await runnerImport(entry, {
  root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  plugins: [{
    name: 'mobile-query-isolation',
    resolveId(id) {
      if (id === entry) return '\0' + entry;
    },
    load(id) {
      if (id === '\0' + entry) return [
        "export { NODE_STATUS_OPTIONS, matchesNodeStatus } from '@/views/tickets/types/ticketStatusQuery';",
        "export { registerUnclaimedStatusLabel } from '@/views/tickets/types/ticket';",
        "export { mobileStatus, useMobileWork } from '@/views/mobile/work/model';",
        "export { default as WorkList } from '@/views/mobile/work/WorkList.vue';",
      ].join('\n');
      assert.doesNotMatch(id.replaceAll('\\', '/'),
        /\/src\/(?:stores\/|router\/|mock\/tickets\.ts|views\/tickets\/types\/mineQuery\.ts)/);
      if (id.endsWith('.vue') && !id.endsWith('/WorkList.vue')) return 'export default {}';
    },
    transform(source, id) {
      if (!id.endsWith('/WorkList.vue')) return;
      const { descriptor, errors } = parse(source, { filename: id });
      assert.deepEqual(errors, []);
      const { content } = compileScript(descriptor, { id: 'WorkList' });
      return transformWithOxc(content, id + '.ts', { lang: 'ts' });
    },
  }],
});

// 固定 PC 当前状态的顺序、落库值和展示名，避免用待测函数生成期望值。
const values = [
  '草稿', '未认领', '排队中', '待响应', '处理中', '自动刷机中', '系统退费中', '调研中',
  '申请挂起中', '申请关闭中', '申请强结中', '业务动作审核中', '已挂起',
  '已升级技术支持', '已升级产研', '已升级投诉', '已升级外投', '已委派', '已退回', '已转出',
  '已结案', '已关闭', '已强结', '已转咨询', '已转建议', '已转商机', '已取消', '直接结案',
];
const aliases = {
  未认领: '待领取', 自动刷机中: '刷机申请中', 已转出: '已转售后', 业务动作审核中: '业务审核中',
  申请挂起中: '挂起审核中', 申请关闭中: '关闭审核中', 申请强结中: '强结审核中',
};

test('PC 当前状态选项不含空值，普通子状态只匹配原值，空条件放行', () => {
  assert.deepEqual(NODE_STATUS_OPTIONS, values.map(value => ({ value, label: aliases[value] ?? value })));
  for (const nodeStatus of values.filter(value => value !== '排队中')) {
    const ticket = { nodeStatus, assignee: null };
    assert.equal(mobileStatus(ticket), aliases[nodeStatus] ?? nodeStatus);
    for (const value of ['', ...values, ...Object.values(aliases)]) {
      const expected = !value || value === nodeStatus;
      assert.equal(matchesNodeStatus(ticket, value), expected, 'PC ' + nodeStatus + ' / ' + value);
      assert.equal(matchesNodeStatus(ticket, value, mobileStatus), expected, 'H5 ' + nodeStatus + ' / ' + value);
    }
  }
});

test('PC 按派单展示区分排队中和待领取，移动端用独立展示函数', t => {
  registerUnclaimedStatusLabel(row => row.groupId === 'auto' ? '排队中' : '待领取');
  t.after(() => registerUnclaimedStatusLabel(() => null));
  const ticket = { nodeStatus: '未认领', groupId: 'auto', assignee: null };
  const hits = (row, display) => ['', ...values].filter(value => matchesNodeStatus(row, value, display));
  assert.deepEqual(hits(ticket), ['', '排队中']);
  assert.deepEqual(hits(ticket, mobileStatus), ['', '未认领']);
  assert.deepEqual(hits({ ...ticket, groupId: 'manual' }), ['', '未认领']);
  assert.deepEqual(hits({ ...ticket, groupId: 'mixed' }), ['', '未认领']);
  assert.deepEqual(hits({ ...ticket, assignee: '张三' }), ['', '未认领']);
  assert.deepEqual(hits({ ...ticket, nodeStatus: '处理中' }), ['', '处理中']);
});

function setupQuery(t) {
  const app = createSSRApp({});
  const pinia = createPinia();
  const scope = effectScope();
  const paths = [];
  t.after(() => { scope.stop(); disposePinia(pinia); });
  app.use(pinia);
  app.provide(routeLocationKey, { name: 'm-query' });
  app.provide(routerKey, { push: target => paths.push(target.path) });
  const work = useMobileWork(pinia);
  work.login();
  const list = app.runWithContext(() => scope.run(() =>
    proxyRefs(WorkList.setup({ queryMode: true }, { expose() {} }))));
  return { list, work, paths };
}

test('工单状态下拉按展示名检索，选择后保留原值，提交前不刷新', t => {
  const { list } = setupQuery(t);
  assert.equal(list.filterFields.find(f => f.key === 'nodeStatus')?.label, '工单状态');
  list.submitSearch();
  assert.equal(list.queryReady, false);
  assert.deepEqual(list.results, []);
  list.togglePicker('nodeStatus');
  assert.deepEqual(list.options, values);
  for (const { value, label } of NODE_STATUS_OPTIONS) {
    assert.equal(list.optionLabel('nodeStatus', value), label);
  }
  list.optionSearch = '审核中';
  assert.deepEqual(list.options, ['申请挂起中', '申请关闭中', '申请强结中', '业务动作审核中']);
  list.optionSearch = '待领取';
  assert.deepEqual(list.options, ['未认领']);
  list.chooseOption(list.options[0]);
  assert.equal(list.filters.nodeStatus, '未认领');
  assert.equal(list.filterCount, 1);
  assert.equal(list.queryReady, false);
});

test('工作台和查询中心仅保留四类通用工单，关联售后的客服单仍可查询', t => {
  const { list, work, paths } = setupQuery(t);
  const visible = work.rows.find(row => row.aftersaleOriginNo);
  assert.ok(visible && work.canView(visible));
  for (const group of ['mine', 'done', 'pool']) {
    const sample = work[group][0];
    assert.ok(sample, group);
    for (const patch of [{ isFlash: true }, { isRefund: true }, { isXiaozhi: true }, { type: '售后' }]) {
      const original = { ...sample };
      Object.assign(sample, patch);
      assert.ok(!work[group].includes(sample));
      assert.ok(!work.canView(sample));
      list.keyword = sample.no;
      list.submitSearch();
      assert.deepEqual(list.results, []);
      assert.deepEqual(paths, []);
      for (const key of Object.keys(patch)) sample[key] = original[key];
    }
  }
  for (const type of ['咨询', '投诉', '建议', '商机']) assert.ok(work.canView({ ...visible, type }));
});

test('查询条件修改后保留已提交结果及勾选，重新查询才清空勾选', async t => {
  const { list, work } = setupQuery(t);
  work.switchRole('ops-monitor');
  await nextTick();
  list.keyword = 'IFLY';
  list.submitSearch();
  await nextTick();
  list.toggleBatch();
  list.selectAll();
  const numbers = list.selectedTickets.map(row => row.no);
  assert.ok(numbers.length > 0);
  list.keyword = '无匹配单号';
  await nextTick();
  assert.deepEqual(list.selectedTickets.map(row => row.no), numbers);
  list.submitSearch();
  assert.deepEqual(list.selectedTickets, []);
  list.keyword = 'IFLY';
  assert.equal(list.emptyMessage, '未找到匹配的工单');
  assert.deepEqual(list.results, []);
});

test('逐项提交状态，列表按原值匹配且不放出草稿或归档单', t => {
  const { list, work } = setupQuery(t);
  const sample = work.rows.find(row => work.canView(row));
  const statuses = values.filter(value => value !== '排队中');
  work.rows = statuses.map((nodeStatus, index) => ({
    ...sample, no: 'test-' + index, nodeStatus, assignee: null,
  }));
  work.rows.push({ ...sample, no: 'archived', nodeStatus: '处理中', archived: true });
  for (const value of values) {
    list.togglePicker('nodeStatus');
    list.chooseOption(value);
    list.submitSearch();
    const expected = ['草稿', '排队中'].includes(value) ? [] : ['test-' + statuses.indexOf(value)];
    assert.deepEqual(list.results.map(row => row.no), expected, value);
  }
  list.togglePicker('nodeStatus');
  list.chooseOption('');
  list.submitSearch();
  assert.equal(list.queryReady, false);
  assert.deepEqual(list.results, []);
});

test('按状态提交只查移动样例，改选保留旧结果，组合查询限制单号直达，重置清空', t => {
  const { list, work, paths } = setupQuery(t);
  // 故意让 PC 默认展示与移动样例不同，防止列表漏传 mobileStatus。
  registerUnclaimedStatusLabel(() => '排队中');
  t.after(() => registerUnclaimedStatusLabel(() => null));
  const choose = value => { list.togglePicker('nodeStatus'); list.chooseOption(value); };
  const waiting = work.rows.filter(row => work.canView(row) && row.nodeStatus === '未认领');
  assert.ok(waiting.length > 0);
  const numbers = rows => rows.map(row => row.no).sort();
  choose('未认领');
  list.submitSearch();
  assert.deepEqual(numbers(list.results), numbers(waiting));
  choose('排队中');
  assert.deepEqual(numbers(list.results), numbers(waiting));
  list.submitSearch();
  assert.equal(list.queryReady, true);
  assert.deepEqual(list.results, []);
  list.keyword = waiting[0].no;
  list.submitSearch();
  assert.deepEqual(paths, []);
  choose('未认领');
  list.submitSearch();
  assert.deepEqual(paths, ['/m/tickets/' + waiting[0].no]);
  choose('');
  assert.equal(list.filterCount, 0);
  choose('处理中');
  list.reset();
  assert.equal(list.filters.nodeStatus, '');
  assert.equal(list.queryReady, false);
  assert.deepEqual(list.results, []);
});
