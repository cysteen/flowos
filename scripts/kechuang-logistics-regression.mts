// node --experimental-strip-types scripts/kechuang-logistics-regression.mts
// 在内存加载工单处理页、售后入口与详情卡。保留真实的 Vue、Ant 输入框和 Pinia 存取。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, resolve } from 'node:path';
import { rolldown } from 'rolldown';
import { compileScript, parse } from 'vue/compiler-sfc';
import { createRenderer, effectScope, nextTick, KeepAlive, h } from 'vue';

const require = createRequire(import.meta.url);
const { createPinia, disposePinia } = require('pinia');
const { createMemoryHistory, createRouter, RouterView } = require('vue-router');
const Input = require('ant-design-vue/lib/input/Input').default;
const ConfigProvider = require('ant-design-vue/lib/config-provider').default;

for (const key of ['localStorage', 'sessionStorage']) {
  const items = new Map<string, string>();
  Object.defineProperty(globalThis, key, { value: {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => items.set(k, String(v)),
    removeItem: (k: string) => items.delete(k),
    clear: () => items.clear(),
  } });
}

async function loadPage() {
  const components = new Set(['TicketOperationView', 'StandardTicketOperationView', 'OpProcessTabs', 'OpProcessForm',
    'OpCollapsibleSection', 'OpActionBar', 'OpHeader', 'OpAftersaleActivateModal', 'OpActionModal', 'OpAftersaleLinkCard', 'OpSidePanel', 'OpTicketInfoCard']);
  const bundle = await rolldown({
    input: 'test-entry',
    resolve: { alias: { '@': resolve(import.meta.dirname, '../src') } },
    external: ['vue', 'vue-router', 'pinia', 'dayjs', 'ant-design-vue', '@ant-design/icons-vue'],
    transform: { define: { 'import.meta.env': '{"DEV": false, "BASE_URL": "/"}' } },
    plugins: [{
      name: 'operation-test',
      resolveId(id) {
        if (id === 'test-entry') return id;
        if (id === '@/api/aftersaleActivate') return 'activation-test';
      },
      load(id) {
        // 记录请求后继续调用项目的本地售后实现，保留取消和超期等校验。
        if (id === 'activation-test') return `
          import { activateAftersaleTicket as activate } from '@/api/aftersaleActivate.ts';
          export const requests = [];
          export function activateAftersaleTicket(req) { requests.push(req); return activate(req); }
        `;
        if (id === 'test-entry') return `
          export { requests } from '@/api/aftersaleActivate';
          export { default as Page } from '@/views/tickets/TicketOperationView.vue';
          export { routeAftersaleEvent, migrateAftersaleLink } from '@/views/tickets/composables/aftersaleEvents';
          export { useCreateTicketForm } from '@/views/tickets/composables/useCreateTicketForm';
          export { TICKETS } from '@/mock/tickets';
          export { mockUserFor } from '@/mock/users';
          export { useUserStore } from '@/stores/user';
          export { useHandleLogStore } from '@/stores/handleLog';
        `;
        if (!id.endsWith('.vue')) return;
        const name = basename(id, '.vue');
        // 实际点击入口，观察操作页向对应弹窗传入的动作和确认回调。
        if (['OpActionDialogs', 'OpAftersaleResultModal'].includes(name)) {
          return `import { h } from 'vue'; export default p => p.open
            ? h('dialog', { action: p.action || '${name}', no: p.no, onConfirm: p.onConfirm }) : null`;
        }
        if (!components.has(name)) return 'export default () => null';
        const { descriptor, errors } = parse(readFileSync(id, 'utf8'), { filename: id });
        assert.deepEqual(errors, []);
        const script = compileScript(descriptor, { id: name, inlineTemplate: true });
        return { code: script.content, moduleType: 'ts' };
      },
    }],
  });
  const { output } = await bundle.generate({ format: 'cjs', codeSplitting: false });
  await bundle.close();
  const mod = { exports: {} as Record<string, any> };
  const noop = () => null;
  const stubs = new Proxy({}, { get: () => noop });
  function dependency(id: string) {
    if (id === '@ant-design/icons-vue') return stubs;
    if (id === 'ant-design-vue') return { message: stubs };
    return require(id);
  }
  // 风险队列有模块级分钟时钟，测试结束后无需继续等待它。
  const interval = (fn: () => void, ms: number) => setInterval(fn, ms).unref();
  new Function('module', 'exports', 'require', 'setInterval', output[0].code)(mod, mod.exports, dependency, interval);
  return mod.exports;
}

// 记录 Vue 渲染到宿主节点的属性，检查原生 input 最终禁用态（包括两层 ConfigProvider）。
function host(tag: string, text = '') {
  return { tag, text, props: {} as Record<string, any>, children: [] as Host[],
    parent: null as Host | null, style: { display: '' },
    getAttribute(key: string) { return this.props[key]; } };
}
type Host = ReturnType<typeof host>;
function detach(el: Host) {
  if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1);
  el.parent = null;
}
const renderer = createRenderer<Host, Host>({
  createElement: tag => host(tag),
  createText: text => host('#text', text),
  createComment: () => host('#comment'),
  setText(el, text) { el.text = text; },
  setElementText(el, text) { el.text = text; el.children = []; },
  patchProp(el, key, _prev, next) { el.props[key] = next; },
  insert(el, parent, anchor) {
    detach(el);
    parent.children.splice(anchor ? parent.children.indexOf(anchor) : parent.children.length, 0, el);
    el.parent = parent;
  },
  remove: detach,
  parentNode: el => el.parent,
  nextSibling(el) {
    const siblings = el.parent?.children;
    return siblings?.[siblings.indexOf(el) + 1] ?? null;
  },
});
function visible(el: Host): Host[] {
  return el.style.display === 'none' ? [] : [el, ...el.children.flatMap(visible)];
}

const { Page, TICKETS, useUserStore, mockUserFor, useHandleLogStore, routeAftersaleEvent, migrateAftersaleLink, requests, useCreateTicketForm } = await loadPage();
// 正反例优先使用交互稿现有工单，未覆盖的组合只追加到本进程内的模拟列表。
const open = 'IFLYZX-20260713-00001';
const closed = 'IFLYZX-20261221-00001';
const complaint = 'IFLYTS-20261221-00001';
const ordinary = 'IFLYZX-20260610-00004';
const kcLine = '科创教育业务部';
const source = TICKETS.find((t: { no: string }) => t.no === ordinary);
assert(source);
function fixture(suffix: string, patch = {}) {
  const no = 'IFLYZX-20261221-' + suffix;
  assert(!TICKETS.some((t: { no: string }) => t.no === no));
  TICKETS.push({ ...structuredClone(source), no, id: no, product: '飞飞博士科技课标准版', businessLine: kcLine,
    groupId: 'line2', groupNames: ['受理二组'], assignee: '张三', type: '咨询', nodeStatus: '处理中', ...patch });
  return no;
}
const second = fixture('90002');
const done = { nodeStatus: '已关闭', tab: 'done', slaText: '—' };
const sameGroup = fixture('90004', done);
const cancelled = fixture('90005', { ...done, nodeStatus: '已取消' });
const otherGroup = fixture('90006', { ...done, groupNames: ['技术支持组'] });
const suggestion = fixture('90007', { type: '建议' });
const lead = fixture('90008', { type: '商机' });

const settle = () => new Promise<void>(done => setImmediate(done));
async function mount(no: string, role = 'agent-l2') {
  const root = host('root');
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/tickets/:ticketNo', component: Page }] });
  // 与 WorkspaceShell 一致，按完整路径缓存，切单及返回均由 Vue Router 驱动。
  const app = renderer.createApp({
    render: () => h(RouterView, null, {
      default: ({ Component, route }: any) => h(KeepAlive, { max: 12 }, {
        default: () => h(Component, { key: route.fullPath }),
      }),
    }),
  });
  const pinia = createPinia();
  app.use(pinia).use(router);
  app.component('a-config-provider', ConfigProvider).component('a-input', Input);
  // 只替换弹窗外壳，保留原单号、错误提示和确认动作的实际组件。
  app.component('a-modal', (props, { slots }) => props.open ? h('dialog', [
    slots.default?.(), h('button', { onClick: props.onOk }, props['ok-text']),
  ]) : null);
  const bars = new Map<string, any>();
  app.mixin({ mounted() {
    if (this.$options.__name === 'OpActionBar') bars.set(this.$props.ticketNo, this);
  } });
  app.component('a-popover', (props, { slots }) => [
    slots.default?.(), props.trigger === 'hover' ? slots.content?.() : null,
  ]);
  for (const name of ['a-radio', 'a-radio-group', 'a-button']) app.component(name, () => null);
  app.component('a-result', (props: any) => h('div', props.title));
  const user = useUserStore(pinia);
  user.current = { ...mockUserFor(role) };
  const log = useHandleLogStore(pinia);
  await router.push('/tickets/' + no);
  app.mount(root);
  await settle();
  return { root, router, user, log, bars, unmount() { app.unmount(); disposePinia(pinia); } };
}

let page: Awaited<ReturnType<typeof mount>>;
function scenario(name: string, no: string, role: string, run: () => Promise<void>) {
  return test(name, async () => {
    localStorage.clear();
    sessionStorage.clear();
    page = await mount(no, role);
    try {
      assertPage(no);
      await run();
    } finally {
      page.unmount();
    }
  });
}
function assertPage(no: string) {
  const result = nodes().find(el => el.text.includes('未找到工单'));
  assert(nodes().some(el => el.text === '处理记录'), [no, page.user.name, result?.text ?? '未加载处理表单'].join(' '));
}

const labels = ['物流单号', '物流公司', '发货厂家'];
const nodes = () => visible(page.root);
const saveButton = () => nodes().find(el => el.tag === 'button' && el.props.class?.split(' ').includes('ab-save'));
const entries = (no = page.router.currentRoute.value.params.ticketNo) => page.log.entriesOf(no);
function fields() {
  const all = nodes();
  return labels.map(text => {
    const label = all.find(el => el.tag === 'label' && el.text === text);
    assert(label?.props.for, '未找到字段 ' + text);
    const input = all.find(el => el.tag === 'input' && el.props.id === label.props.for);
    assert(input, '缺少输入框 ' + text);
    assert.equal(input.props.type, 'text');
    assert(!input.props.required);
    return input.props;
  });
}
function expectFields(values: string[], editable = true) {
  const inputs = fields();
  assert.deepEqual(inputs.map(el => el.value), values, '回显 ' + page.router.currentRoute.value.params.ticketNo);
  for (const el of inputs) assert.equal(!el.disabled && !el.readonly, editable, el.id);
}
async function fill(index: number, value: string) {
  const input = fields()[index];
  assert(!input.disabled && !input.readonly, '不能输入 ' + labels[index]);
  input.onInput({ type: 'input', target: { value } });
  await nextTick();
  assert.equal(fields()[index].value, value);
}
async function save() {
  const button = saveButton();
  assert(button && !button.props.disabled, '保存按钮应可用');
  button.props.onClick();
  await nextTick();
}
async function go(no: string) {
  await page.router.push('/tickets/' + no);
  await settle();
  assertPage(no);
}
async function refresh() {
  const no = page.router.currentRoute.value.params.ticketNo;
  const role = page.user.roleKey;
  page.unmount();
  page = await mount(no, role);
  assertPage(no);
}
const empty = ['', '', ''];
const values = ['00123，SF-456 / 789', '顺丰、邮政', '第一厂；第二厂'];
async function fillAll(data: string[]) {
  for (const [index, value] of data.entries()) await fill(index, value);
}
function expectLog(index: number, how: string, who: string, changes: object[]) {
  assert.equal(entries().length, index + 1);
  const entry = entries()[index];
  assert.equal(entry.how, how);
  assert.equal(entry.who, who);
  assert.deepEqual(entry.changes, changes);
}

await scenario('科创咨询默认展开，普通咨询及科创投诉、建议、商机隐藏', open, 'agent-l2', async () => {
  const sections = nodes().map(el => el.text).filter(text =>
    ['处理记录', '服务与结论', '物流信息'].includes(text));
  assert.deepEqual(sections, ['处理记录', '服务与结论', '物流信息']);
  expectFields(empty);
  const title = nodes().find(el => el.text === '物流信息');
  assert(title);
  let header: Host | null = title;
  while (header && !header.props.onClick) header = header.parent;
  assert(header, '物流信息应可折叠');
  const toggle = header.props.onClick;
  toggle();
  await nextTick();
  assert(!nodes().some(el => labels.includes(el.text)));
  toggle();
  await nextTick();
  expectFields(empty);
  for (const no of [ordinary, complaint, suggestion, lead]) {
    await go(no);
    assert(!nodes().some(el => el.text === '物流信息' || labels.includes(el.text)), no);
  }
});

await scenario('处理人可留空、保存多值、修改、清空，刷新不重复登记', open, 'agent-l2', async () => {
  await save();
  assert.equal(entries().length, 0);
  await fillAll(values);
  await save();
  await refresh();
  expectFields(values);
  await save();
  expectLog(0, '工单处理', '张三', labels.map((field, i) => ({ field, kind: '补充', to: values[i] })));
  await fill(1, '邮政');
  await fill(2, '');
  await save();
  await refresh();
  expectFields([values[0], '邮政', '']);
  expectLog(1, '工单处理', '张三', [
    { field: '物流公司', kind: '修改', from: values[1], to: '邮政' },
    { field: '发货厂家', kind: '修改', from: values[2], to: '（已清空）' },
  ]);
});

await scenario('非处理人即使同组且有写权也不可编辑在途单', open, 'team-leader', async () => {
  expectFields(empty, false);
});

await scenario('已关闭且同组有写权，可补录多值、修改、清空并回显', sameGroup, 'team-leader', async () => {
  expectFields(empty);
  await fillAll(values);
  await save();
  await refresh();
  expectFields(values);
  expectLog(0, '结案后补充', '王组长', labels.map((field, i) => ({ field, kind: '补充', to: values[i] })));
  await fill(0, '0099');
  await save();
  expectLog(1, '结案后补充', '王组长', [{ field: '物流单号', kind: '修改', from: values[0], to: '0099' }]);
  await fillAll(empty);
  await save();
  await refresh();
  expectFields(empty);
  await save();
  expectLog(2, '结案后补充', '王组长', labels.map((field, i) =>
    ({ field, kind: '修改', from: i ? values[i] : '0099', to: '（已清空）' })));
});

await scenario('结案后跨组有写权仍不可补录', otherGroup, 'tech-support', async () => {
  expectFields(empty, false);
  assert(!saveButton());
});

await scenario('已取消，即使是最后处理人也不可补录', cancelled, 'agent-l2', async () => {
  expectFields(empty, false);
  assert(!saveButton());
});

await scenario('同组且无处理写权不可补录', closed, 'qa', async () => {
  // 仅变更姓名使该角色落在最后处理组，独立验证工单处理 Tab 写权。
  page.user.current = { ...mockUserFor('qa'), name: '王组长' };
  await nextTick();
  expectFields(empty, false);
  assert(!saveButton());
});

await scenario('同类、异类切换不串入未保存数据，已保存内容按工单恢复', open, 'agent-l2', async () => {
  await fill(0, 'A单已存');
  await save();
  await fill(0, '未保存');
  await go(second);
  expectFields(empty);
  await fill(1, '乙单快递');
  await save();
  await go(ordinary);
  await go(open);
  expectFields(['A单已存', '', '']);
  await go(second);
  expectFields(['', '乙单快递', '']);
  expectLog(0, '工单处理', '张三', [{ field: '物流公司', kind: '补充', to: '乙单快递' }]);
});

await scenario('往返缓存页，结案单未改动保存不得记入其他单的数据', open, 'agent-l2', async () => {
  await fillAll(values);
  await save();
  await go(closed);
  expectFields(empty);
  await go(open);
  expectFields(values);
  await go(closed);
  expectFields(empty);
  assert.equal(entries().length, 0);
  await save();
  assert.equal(entries().length, 0, '本次未修改，实际登记 ' + JSON.stringify(entries()[0]?.changes));
});

await scenario('切回结案单补录相同的物流单号，刷新仍能查到', open, 'agent-l2', async () => {
  await fill(0, 'SF123');
  await save();
  await go(closed);
  await go(open);
  await go(closed);
  expectFields(empty);
  await fill(0, 'SF123');
  await save();
  await refresh();
  expectFields(['SF123', '', '']);
  expectLog(0, '结案后补充', '张三', [{ field: '物流单号', kind: '补充', to: 'SF123' }]);
});

await scenario('真实结案样例允许同组王组长从详情入口补录', closed, 'team-leader', async () => {
  expectFields(empty);
  await fill(0, '00001');
  await save();
  await refresh();
  expectFields(['00001', '', '']);
  expectLog(0, '结案后补充', '王组长', [{ field: '物流单号', kind: '补充', to: '00001' }]);
});

await scenario('手工输入与履历清空文案相同的文本也能回显', open, 'agent-l2', async () => {
  await fill(0, '（已清空）');
  await save();
  await refresh();
  expectFields(['（已清空）', '', '']);
});

// 2192049。点击真实页头/底栏入口，断言实际打开的弹窗。售后详情只检查链接，不发请求。
const kcName = '飞飞博士科技课标准版';
const otherLine = '学习机业务线';
const repair = ['售后', '服务申请', '维修请求'];
const original = { problemL1: '物流', problemL2: '发货', problemL3: '进度查询' };
const pathOf = (t: any) => [t.problemL1, t.problemL2, t.problemL3].filter(Boolean);
const button = (name: string) => nodes().find(el => el.tag === 'button'
  && visible(el).some(child => child.text.trim() === name));
const hasLogistics = () => nodes().some(el => el.text === '物流信息');
const hasLink = (no: string) => nodes().some(el => el.tag === 'a' && el.props.href?.includes(no));
// 按工单信息卡上的字段名取值，防止把业务类型、业务线与产品分类混用。
function infoRow(label: string) {
  const card = nodes().find(el => el.text === '工单信息')?.parent;
  assert(card, '未找到工单信息卡');
  const row = visible(card).find(el => el.text === label)?.parent;
  assert(row, '工单信息卡缺少' + label);
  return visible(row);
}
function expectInfo(row: any, type: string | undefined, line: string, category: string) {
  for (const [key, label, value] of [
    ['businessType', '业务类型', type], ['businessLine', '业务线', line], ['productCategory', '产品分类', category],
  ] as const) {
    assert.equal(row[key], value, row.no + ' 工单数据 ' + label);
    assert.equal(infoRow(label).find(el => el.props.class === 'v')?.text, value ?? '—', row.no + ' 详情 ' + label);
  }
}
function expectTags(path: string[]) {
  const tags = infoRow('问题标签').find(el => el.props.class === 'tag-path');
  assert(tags, '详情卡缺少问题标签');
  assert.deepEqual(visible(tags).map(el => el.text).filter(Boolean), path);
}
async function clickAction(label: string, action = label) {
  const entry = button(label);
  assert(entry && !entry.props.disabled, label + ' 应可用');
  entry.props.onClick();
  await nextTick();
  const dialog = nodes().find(el => el.tag === 'dialog' && el.props.action === action);
  assert(dialog, label + ' 未打开对应弹窗');
  return dialog.props;
}

let serial = 91000;
const sample = (patch: object) => fixture(String(++serial), patch);
for (const [type, action, wrong] of [['咨询', '转售后', '关联售后'], ['投诉', '关联售后', '转售后']]) {
  await scenario(type + '新建售后仅按产品能力筛选，业务线和三级标签独立变化', open, 'agent-l2', async () => {
    for (const [businessLine, isKC] of [[kcLine, true], [otherLine, false]] as const) {
      for (const [product, enabled] of [[kcName, true], ['企业版', false]] as const) {
        for (const problemL3 of ['维修请求', '进度查询']) {
          await go(sample({ type, product, businessLine, problemL1: '售后', problemL2: '服务申请', problemL3 }));
          expectTags(['售后', '服务申请', problemL3]);
          assert.equal(hasLogistics(), isKC && type === '咨询', businessLine + product);
          assert(!button(wrong));
          if (enabled) await clickAction(action);
          else assert(!button(action), product + ' 应隐藏' + action);
        }
      }
    }
  });
}
await scenario('不同产品同业务线、同名异线、空业务线和近似名称', open, 'agent-l2', async () => {
  await go(sample({ product: '扫地机器人 R2', businessLine: kcLine, ...original }));
  expectFields(empty);
  await clickAction('转售后');
  await go(sample({ businessLine: otherLine, businessType: '教育', productCategory: '科创', ...original }));
  assert(!hasLogistics(), '教育业务类型和科创产品分类不能代替业务线');
  expectTags(pathOf(original));
  for (const businessLine of [otherLine, '', undefined, kcLine + '分部', kcLine + ' ']) {
    await go(sample({ businessLine, product: kcName, productCategory: '科创', businessType: '科创', problemL3: kcLine }));
    assert(!hasLogistics(), '业务线误判 ' + JSON.stringify(businessLine));
    await clickAction('转售后');
  }
});
await scenario('有售后能力仍遵循状态、已有关系和角色限制', open, 'agent-l2', async () => {
  await go(sample({ nodeStatus: '申请关闭中' }));
  assert(button('转售后')?.props.disabled);
  await go(sample({ type: '投诉', linkedAftersaleNo: 'AS-TEST-LINKED' }));
  assert(button('关联售后')?.props.disabled && hasLink('AS-TEST-LINKED'));
  page.user.current = { ...mockUserFor('agent-l1') };
  await go(sample({ assignee: '刘一线' }));
  assert(!button('转售后'));
  await go(sample({ type: '投诉', assignee: '刘一线' }));
  assert(!button('关联售后'));
});

// 输入仅提供售后事件中的产品与业务线，分类必须由正式构造逻辑生成。
function inbound(businessLine: string, product: string, type = 'AS_RETURNED') {
  const id = String(++serial);
  return { type, asNo: 'AS-' + id, at: '2026-12-21 11:00:00', operator: '售后测试',
    inbound: { id, no: 'IFLYZX-20261221-' + id, title: '售后转入', customer: '老师', product, businessLine } };
}
const dispatch = () => ({ groupId: 'line2', groupLabel: '二线技术支持组', assignee: '张三' });
async function showTicket(row: any) {
  assert(row && !TICKETS.some((t: any) => t.no === row.no));
  TICKETS.push(row);
  await go(row.no);
}
async function checkActivation(row: any, allowed: boolean, error?: string) {
  const { no: ticketNo, nodeStatus, assignee, aftersaleOriginNo, linkedAftersaleNo } = row;
  const no = aftersaleOriginNo ?? linkedAftersaleNo;
  const slot = aftersaleOriginNo ? 'derived' : 'source';
  const status = () => aftersaleOriginNo ? row.aftersaleOriginStatus : row.linkedAftersaleStatus;
  const before = status();
  const start = requests.length;
  assert(no && hasLink(no), '应保留原售后详情 ' + no);
  assert(!button('转售后') && !button('关联售后'), '不能改走新建');
  if (!allowed) {
    assert(!button('激活售后单'), '不支持售后的产品应隐藏激活');
    // 模拟旧入口和过期提交，检查弹窗、请求、页面回写三处。
    const bar = page.bars.get(ticketNo);
    assert(bar, '应已挂载操作栏');
    bar.$.exposed.openActivate();
    await nextTick();
    assert(!button('确认激活'));
    bar.$emit('action', { type: '激活售后', data: { no, status: '待接单' } });
    await settle();
    assert.equal(requests.length, start);
    assert.equal(status(), before);
  } else {
    const entry = button('激活售后单');
    assert(entry && !entry.props.disabled, ticketNo + ' 应可激活');
    entry.props.onClick();
    await nextTick();
    const modal = nodes().find(el => el.tag === 'dialog');
    assert(modal && visible(modal).some(el => el.text === no), '确认单号应为 ' + no);
    const ok = button('确认激活');
    assert(ok && !ok.props.disabled);
    ok.props.onClick();
    await settle();
    assert.deepEqual(requests.slice(start).map(({ no, ticketNo, slot }: any) => ({ no, ticketNo, slot })),
      [{ no, ticketNo, slot }]);
    assert.equal(status(), error ? before : '待接单');
    assert.equal(!!button('确认激活'), !!error);
    assert(nodes().some(el => el.text.includes(error ?? '待接单')), '回显售后侧返回结果');
  }
  assert.deepEqual([row.aftersaleOriginNo, row.linkedAftersaleNo, row.nodeStatus, row.assignee],
    [aftersaleOriginNo, linkedAftersaleNo, nodeStatus, assignee]);
  assert(hasLink(no));
}

await scenario('科创转入咨询预填三级，支持售后可激活原单，不支持只可查看', closed, 'agent-l2', async () => {
  expectTags(repair); // 同时覆盖走种子单详情分支的真实演示数据
  for (const product of ['扫地机器人 R2', '企业版']) {
    const e = inbound(kcLine, product);
    const { created } = routeAftersaleEvent([], e, { dispatch });
    assert.equal(created.businessLine, kcLine);
    assert.equal(created.type, '咨询');
    assert.deepEqual(pathOf(created), repair);
    assert.equal(created.assignee, '张三');
    await showTicket(created);
    expectTags(repair);
    expectFields(empty);
    await checkActivation(created, product !== '企业版');
  }
});
await scenario('非科创同名产品和空业务线，转入不预填、不禁用原单激活', ordinary, 'agent-l2', async () => {
  for (const line of [otherLine, '', kcLine + '分部']) {
    const e = inbound(line, kcName);
    const { created } = routeAftersaleEvent([], e, { dispatch });
    assert.deepEqual(pathOf(created), []);
    await showTicket(created);
    expectTags([]);
    assert(!hasLogistics() && hasLink(e.asNo));
    await checkActivation(created, true);
  }
});
await scenario('科创已有客服单回流保留原分类、原单号和重新分派', open, 'agent-l2', async () => {
  const e = inbound(kcLine, kcName);
  const old = { ...structuredClone(source), ...original, id: 'reflow', no: 'IFLYZX-20261221-92000',
    product: kcName, businessLine: kcLine, nodeStatus: '已转出', linkedAftersaleNo: e.asNo };
  const { created, rows, outcome } = routeAftersaleEvent([old], e, {
    dispatch: (_t: unknown, ctx: any) => {
      assert.deepEqual(ctx, { trigger: '售后转回', prevAssignee: old.assignee });
      return dispatch();
    },
  });
  assert(!created && outcome === 'redispatched');
  assert.equal(rows[0].no, old.no);
  assert.deepEqual(pathOf(rows[0]), pathOf(original));
  await showTicket(rows[0]);
  expectTags(pathOf(original));
  await checkActivation(rows[0], true);
});
await scenario('售后升级投诉不预填，保留查看与回传处理结果', complaint, 'agent-l2', async () => {
  for (const product of [kcName, '企业版']) {
    const e = inbound(kcLine, product, 'AS_ESCALATE_COMPLAINT');
    const { created } = routeAftersaleEvent([], e, { dispatch });
    assert.equal(created.type, '投诉');
    assert.equal(created.businessType, '教育');
    assert.deepEqual(pathOf(created), []);
    await showTicket(created);
    expectTags([]);
    assert(!hasLogistics() && hasLink(e.asNo) && !button('关联售后') && !button('激活售后单'));
    const modal = await clickAction('回传处理结果', 'OpAftersaleResultModal');
    assert.equal(modal.no, e.asNo);
    await modal.onConfirm({ conclusion: '已解决', note: '核对回传' });
    assert.equal(created.aftersaleResultCount, 1);
    assert.equal(created.aftersaleOriginStatus, '处理中');
    assert.equal(created.eventTimeline.at(-1).how, '回传处理结果');
  }
});
await scenario('手工建单 buildTicket 保留科创业务线和人工分类，原样打开详情', open, 'agent-l2', async () => {
  const scope = effectScope();
  try {
    const { form, buildTicket } = scope.run(() => useCreateTicketForm(() => null));
    Object.assign(form, { ticketType: '咨询', ticketSource: '电话', productName: '扫地机器人 R2', businessLine: kcLine });
    await nextTick();
    Object.assign(form, original);
    await nextTick();
    assert.equal(form.businessLine, kcLine);
    const row = buildTicket();
    assert.equal(row.type, '咨询');
    assert.equal(row.businessLine, kcLine, '手工咨询单丢失已传入的业务线');
    assert.equal(row.businessType, '教育');
    assert.deepEqual(pathOf(row), pathOf(original));
    await showTicket(row);
    assert(infoRow('业务线').some(el => el.text === kcLine), '详情业务线应与手工建单一致');
    assert(infoRow('业务类型').some(el => el.text === '教育'));
    assert(hasLogistics());
    expectTags(pathOf(original));
  } finally { scope.stop(); }
});

const activeDemo = 'IFLYZX-20261221-00002';
await scenario('张三进入演示单 00002，确认激活原单 AS-20261221-51002', activeDemo, 'agent-l2', async () => {
  const row = TICKETS.find((t: any) => t.no === activeDemo);
  assert.equal(page.user.name, '张三');
  assert.equal(row.assignee, page.user.name);
  expectInfo(row, '教育', kcLine, '科创');
  assert.deepEqual(pathOf(row), repair);
  assert.equal(row.aftersaleOriginNo, 'AS-20261221-51002');
  assert.equal(row.nodeStatus, '处理中');
  expectTags(repair);
  expectFields(empty);
  await checkActivation(row, true);
  assert.equal(row.no, activeDemo);
  assert.equal(row.aftersaleOriginNo, 'AS-20261221-51002');
  assert.equal(page.router.currentRoute.value.params.ticketNo, activeDemo);
});

await scenario('咨询升级投诉迁移原关联，页头按产品能力激活，不转成新建或回传', complaint, 'agent-l2', async () => {
  for (const businessLine of [kcLine, otherLine]) {
    for (const product of [kcName, '企业版']) {
      const e = inbound(businessLine, product);
      const { created } = routeAftersaleEvent([], e, { dispatch });
      const no = 'IFLYTS-20261221-' + (++serial);
      const { to } = migrateAftersaleLink(created, no, { who: '张三', role: '二线专员', at: e.at });
      const row = { ...structuredClone(source), no, id: no, product, businessLine, type: '投诉', ...to };
      await showTicket(row);
      assert.equal(row.aftersaleOriginNo, e.asNo);
      assert(!hasLogistics() && !button('回传处理结果'));
      await checkActivation(row, product !== '企业版');
    }
  }
});
await scenario('普通产品不支持售后时禁止激活和新建，仍可查看', ordinary, 'agent-l2', async () => {
  const { created } = routeAftersaleEvent([], inbound(otherLine, '企业版'), { dispatch });
  await showTicket(created);
  await checkActivation(created, false);
});
await scenario('售后侧拒绝已取消或超出重开窗口的激活，原状态不变', open, 'agent-l2', async () => {
  for (const [status, message] of [['已取消', '不支持重开'], ['已关闭', '超出可重开窗口']]) {
    const e = { ...inbound(kcLine, kcName), status, at: '2020-01-01 00:00:00' };
    const { created } = routeAftersaleEvent([], e, { dispatch });
    await showTicket(created);
    await checkActivation(created, true, message);
  }
});
await scenario('售后限制仍按角色和客服单状态生效', closed, 'agent-l2', async () => {
  assert(!button('激活售后单'));
  const { created } = routeAftersaleEvent([], inbound(kcLine, kcName), { dispatch });
  await showTicket({ ...created, nodeStatus: '申请关闭中' });
  assert(!button('激活售后单'));
  assert(!button('转售后') || button('转售后')?.props.disabled);
  const next = routeAftersaleEvent([], inbound(kcLine, kcName), { dispatch }).created;
  page.user.current = { ...mockUserFor('agent-l1') };
  await showTicket({ ...next, groupNames: ['受理一组'] });
  assert(!button('激活售后单') && !button('转售后'));
});

await scenario('科创业务类型为教育，业务线与产品分类分别显示', open, 'agent-l2', async () => {
  for (const no of [open, closed, complaint]) {
    if (no !== open) await go(no);
    expectInfo(TICKETS.find((t: any) => t.no === no), '教育', kcLine, '科创');
  }
});

// 不传业务类型和问题分类，用同一产品、同一产品分类验证业务线的作用。
for (const [line, type, path] of [[kcLine, '教育', repair], [otherLine, undefined, []]] as const) {
  await scenario('真实售后转入构造与详情字段一致 · ' + line, ordinary, 'agent-l2', async () => {
    const event = inbound(line, kcName);
    const inboundData = { ...event.inbound, productCategory: '科创' };
    const { created } = routeAftersaleEvent([], { ...event, inbound: inboundData }, { dispatch });
    assert.equal(created.type, '咨询');
    assert.deepEqual(pathOf(created), path);
    await showTicket(created);
    expectInfo(created, type, line, '科创');
    expectTags([...path]);
    assert.equal(hasLogistics(), line === kcLine);
  });
}
