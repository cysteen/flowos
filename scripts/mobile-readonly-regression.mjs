import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createSSRApp, shallowReactive } from 'vue';
import { matchedRouteKey } from 'vue-router';
import { renderToString } from 'vue/server-renderer';
import { parse, NodeTypes } from '@vue/compiler-dom';
import * as compiler from 'vue/compiler-sfc';
import { runnerImport, transformWithOxc } from 'vite';

// node scripts/mobile-readonly-regression.mjs。仅在内存中加载表单和真实子组件。
const entry = 'virtual:mobile-readonly';
const { module: {
  WorkProcessForm, WorkReadField, WorkProcessSelect, WorkFlowSelect, WorkSelectField, WorkSheet, makeProcess,
  WorkProcessText, WorkTextEditor, TEXT_LIMIT, RESULT_LIMIT,
} } = await runnerImport(entry, {
  root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  plugins: [{
    name: 'mobile-readonly-isolation',
    async transform(source, id) {
      if (!id.endsWith('.vue')) return;
      const { descriptor, errors } = compiler.parse(source, { filename: id });
      if (errors.length) throw errors[0];
      // 选择器及两种文本编辑器保留事件处理器，在内存中触发操作，无需挂载原生 dialog。
      const { content } = compiler.compileScript(descriptor, {
        id: id.split('/').pop().slice(0, -4), inlineTemplate: true,
        templateOptions: { ssr: !/\/(WorkSelectField|WorkProcessText|WorkTextEditor)\.vue$/.test(id) },
      });
      return transformWithOxc(content, id + '.ts', { lang: 'ts' });
    },
    resolveId(id) {
      if (id === entry) return '\0' + entry;
    },
    load(id) {
      if (id === '\0' + entry) return [
        "export { default as WorkProcessForm } from '@/views/mobile/work/WorkProcessForm.vue';",
        "export { default as WorkReadField } from '@/views/mobile/work/WorkReadField.vue';",
        "export { default as WorkProcessSelect } from '@/views/mobile/work/WorkProcessSelect.vue';",
        "export { default as WorkFlowSelect } from '@/views/mobile/work/WorkFlowSelect.vue';",
        "export { default as WorkSelectField } from '@/views/mobile/work/WorkSelectField.vue';",
        "export { default as WorkSheet } from '@/views/mobile/work/WorkSheet.vue';",
        "export { makeProcess } from '@/views/mobile/work/mobileProcess';",
        "export { default as WorkProcessText } from '@/views/mobile/work/WorkProcessText.vue';",
        "export { default as WorkTextEditor } from '@/views/mobile/work/WorkTextEditor.vue';",
        "export { TEXT_LIMIT, RESULT_LIMIT } from '@/views/mobile/work/mobileText';",
      ].join('\n');
      assert.doesNotMatch(id.replaceAll('\\', '/'), /\/src\/(?:stores|router)\//);
    },
  }],
});

function sourceOf(filename) {
  return readFileSync(new URL('../src/views/mobile/work/' + filename, import.meta.url), 'utf8');
}

function componentOf(name) {
  const filename = name + '.vue';
  const { descriptor, errors } = compiler.parse(sourceOf(filename), { filename });
  assert.deepEqual(errors, []);
  return descriptor;
}

// 检查具体控件的声明，避免标签、标题或同一文件内的其他控件碰巧使用正确字号。
function declarations(name, selector) {
  const source = name === 'work.css' ? sourceOf(name) : componentOf(name).styles.map(s => s.content).join('\n');
  const { rawResult, errors } = compiler.compileStyle({ source, filename: name, id: 'field-layout' });
  assert.deepEqual(errors, []);
  const rules = {};
  rawResult.root.walkRules(rule => {
    if (rule.selectors.includes(selector)) rule.walkDecls(({ prop, value }) => { rules[prop] = value; });
  });
  return rules;
}

function text(node) {
  if (node.type === NodeTypes.TEXT) return node.content;
  return (node.children ?? []).map(text).join('');
}

function elements(node) {
  return node.children.filter(child => child.type === NodeTypes.ELEMENT);
}

function attr(node, name) {
  return node.props.find(p => p.name === name)?.value?.content;
}

function hasClass(node, name) {
  return (attr(node, 'class') ?? '').split(/\s+/).includes(name);
}

function descendants(node, matches) {
  return elements(node).flatMap(el => [...(matches(el) ? [el] : []), ...descendants(el, matches)]);
}

async function renderComponent(component, props) {
  return parse(await renderToString(createSSRApp(component, props)), { whitespace: 'preserve' });
}

// 按字段用途判断布局，空文本或很短的处理结果也应上下排，长选项仍在右列换行。
const multiline = new Set(['问题原因', '处理结果', '需推动问题描述', '投诉备注', '投诉内容', '风险描述']);

function checkEditLayout(root, expected) {
  assert.equal(descendants(root, el => el.tag === 'select').length, 0, '办理态不应保留原生下拉框');
  const rows = descendants(root, el => hasClass(el, 'mw-field-row'));
  const labels = rows.map(row => {
    const [caption, control] = elements(row);
    const label = text(caption).trim().replace(/\*|（多选）/g, '');
    assert.ok(control, label + ' 缺少独立的右列');
    assert.ok(!descendants(row, el => el.tag === 'textarea' || hasClass(el, 'mw-field-row')).length,
      label + ' 的同一行内不能嵌套多行文本或其他字段');
    return label;
  });
  assert.deepEqual(labels, expected.filter(label => !multiline.has(label)), '办理态单行字段缺失、顺序错误或未左右排列');

  const areas = descendants(root, el => el.tag === 'textarea');
  const captions = descendants(root, el => el.tag === 'label' && attr(el, 'for'));
  const names = areas.map(area => {
    const caption = captions.find(el => attr(el, 'for') === attr(area, 'id'));
    assert.ok(caption && caption.loc.end.offset <= area.loc.start.offset, '多行输入框前缺少关联标签');
    const label = text(caption).trim().replace(/\*|（选填）/g, '');
    const limit = label === '处理结果' ? RESULT_LIMIT : TEXT_LIMIT;
    assert.equal(attr(area, 'rows'), '3', label + ' 应预留三行');
    assert.equal(attr(area, 'maxlength'), String(limit), label + ' 输入上限');
    const ids = (attr(area, 'aria-describedby') ?? '').split(/\s+/);
    const count = descendants(root, el => ids.includes(attr(el, 'id')))
      .find(el => text(el).trim() === text(area).length + '/' + limit);
    assert.ok(count && caption.loc.end.offset <= count.loc.start.offset && count.loc.end.offset <= area.loc.start.offset,
      label + ' 应在字段名旁显示本字段的当前字数及上限');
    return label;
  });
  assert.deepEqual(names, expected.filter(label => multiline.has(label)), '办理态多行字段与只读态不一致');
}

// 对同一份 ticket 和 modelValue 分别渲染办理态与只读态，按字段取值，避免相邻空值掩盖漏项。
async function render(type, values = {}, ticketFields = {}) {
  const ticket = { no: 'DEMO-00001', type, ...ticketFields };
  const modelValue = { ...makeProcess(ticket), ...values };
  const before = structuredClone({ ticket, modelValue });
  async function view(readonly) {
    const root = await renderComponent(WorkProcessForm, {
      ticket, modelValue, readonly,
      'onUpdate:modelValue': () => assert.fail('渲染期间不能修改表单'),
    });
    assert.deepEqual({ ticket, modelValue }, before);
    return root;
  }

  const edit = await view(false);
  const read = await view(true);
  const fields = {};
  const labels = [];
  const sections = [];
  const editSections = [];
  function visit(node, readonly) {
    for (const el of elements(node)) {
      if (el.tag === 'h3') (readonly ? sections : editSections).push(text(el));
      if (readonly) {
        assert.ok(!['input', 'textarea', 'select', 'option'].includes(el.tag), '只读态出现 ' + el.tag);
        assert.ok(!el.props.some(p => p.name === 'contenteditable' || p.name === 'aria-pressed'));
        if (el.tag === 'button') assert.ok(hasClass(el, 'open'), '只读态出现操作 ' + text(el));
        if (hasClass(el, 'read-field')) {
          const [caption, value] = elements(el);
          const label = text(elements(caption)[0]);
          labels.push(label);
          assert.equal(hasClass(el, 'mw-field-row'), !multiline.has(label), '只读态布局错误：' + label);
          (fields[label] ??= []).push(text(value));
        }
      }
      visit(el, readonly);
    }
  }
  visit(edit, false);
  visit(read, true);
  assert.deepEqual(sections, editSections, '两种状态的板块或顺序不同');
  assert.match(text(edit), /全屏编辑/);
  assert.doesNotMatch(text(read), /全屏编辑|添加分类|移除分类|待填写|请选择|请填写|请至少选择|请先在 PC/);
  const editable = text(edit);
  // 空渠道仅在只读态显示空平台，办理态提示先补充平台。
  checkEditLayout(edit, labels.filter(label => label !== '投诉平台' || modelValue.platformFollowups.length));
  return { fields, sections, content: text(read), editable };
}

function expectFields(view, expected) {
  for (const [label, value] of Object.entries(expected)) {
    assert.deepEqual(view.fields[label], Array.isArray(value) ? value : [value], label);
  }
}

test('列表、详情和信息弹窗共用四级字段样式，区分字段名、普通值、客户姓名和时间单号', () => {
  const shell = declarations('work.css', '.mw-shell');
  assert.equal(shell['--mw-kv-gap'], '6px');
  assert.equal(shell['--mw-pair-gap'], '16px');
  assert.equal(declarations('work.css', '.mw-pair').gap, 'var(--mw-kv-gap)');
  const resolve = value => shell[/^var\((--[\w-]+)\)$/.exec(value)?.[1]] ?? value;
  for (const [selector, size, weight, color] of [
    ['.mw-key', '12px', '400', '#8491a5'],
    ['.mw-value', '14px', '400', '#253858'],
    ['.mw-customer', '14px', '500', '#16243a'],
    ['.mw-meta-value', '13px', '400', '#485972'],
  ]) {
    const rules = declarations('work.css', selector);
    assert.deepEqual([resolve(rules['font-size']), rules['font-weight'], resolve(rules.color)], [size, weight, color], selector);
  }
  for (const name of ['TicketOrigin', 'TicketCard', 'WorkDetail', 'WorkTicketFacts', 'WorkApprovals', 'WorkApprovalSheet']) {
    const root = componentOf(name).template.ast;
    const keys = descendants(root, el => hasClass(el, 'mw-key')).map(el => text(el).trim());
    assert.ok(keys.length, name + ' 缺少字段名');
    if (['TicketCard', 'WorkDetail'].includes(name)) {
      assert.ok(keys.includes('客户') && descendants(root, el => hasClass(el, 'mw-customer')).length, name);
    }
    if (['TicketOrigin', 'WorkApprovals', 'WorkApprovalSheet'].includes(name)) {
      assert.ok(descendants(root, el => el.tag === 'time' && hasClass(el, 'mw-meta-value')).length, name);
    }
  }
});

test('投诉表单的折叠标题占用剩余空间，标题、填写状态和箭头保持单行', () => {
  const name = 'WorkProcessComplaint';
  const summaries = descendants(componentOf(name).template.ast, el => el.tag === 'summary');
  const titles = summaries.flatMap(el => descendants(el, child => hasClass(child, 'mw-section-title')));
  assert.deepEqual(titles.map(text), ['投诉定性', '投诉渠道', '风险标记']);
  const title = declarations(name, 'summary > .mw-section-title');
  assert.equal(title['white-space'], 'nowrap');
  assert.equal(title.flex, '1 0 auto');
  for (const selector of ['summary > small', 'summary > .anticon']) {
    assert.equal(declarations(name, selector).flex, 'none');
  }
});

test('单行字段使用左右两列，右列可在窄屏收缩', () => {
  const rules = declarations('work.css', '.mw-field-row');
  assert.equal(rules.display, 'grid');
  assert.match(rules['grid-template-columns'], /^\S+\s+minmax\(0,\s*1fr\)$/);
});

test('单行、普通多行与全屏编辑共用 14px 正文字号，字重均为 400', () => {
  const shell = declarations('work.css', '.mw-shell');
  function fontSize(value) {
    if (value === 'var(--mw-font-edit)') value = shell['--mw-font-edit'];
    return value === 'var(--mw-font-body)' ? shell['--mw-font-body'] : value;
  }
  assert.equal(shell['--mw-font-body'], '14px');
  assert.equal(fontSize(shell['--mw-font-edit']), '14px', '长文本编辑字号');
  const single = '.mw-field-row > .mw-field-input';
  for (const [name, selector] of [
    ['work.css', single], ['WorkProcessForm', single], ['WorkProcessComplaint', single],
    ['WorkSelectField', '.picker'], ['WorkSelectField', '.choice'],
    ['work.css', ':where(.mw-shell) textarea'], ['work.css', '.mw-shell :is(input, textarea)::placeholder'],
    ['WorkProcessText', 'textarea'], ['WorkTextEditor', 'textarea'],
  ]) {
    const rules = declarations(name, selector);
    const field = name + ' ' + selector;
    assert.equal(fontSize(rules['font-size']), '14px', field + ' 应使用正文字号');
    assert.equal(rules['font-weight'], '400', field + ' 字重');
  }
});

test('只读字段默认左右排，显式多行时上下排，空值与文本长度不改变布局', async () => {
  for (const value of ['', '短值', '很长的单行内容'.repeat(12)]) {
    for (const props of [{}, { multiline: true }]) {
      const root = await renderComponent(WorkReadField, { label: '字段', value, ...props });
      const [field] = elements(root);
      const [caption, content] = elements(field);
      assert.equal(hasClass(field, 'mw-field-row'), !props.multiline);
      assert.equal(text(caption), '字段');
      assert.equal(text(content), value || '--');
      assert.equal(descendants(field, el => hasClass(el, 'folded')).length, props.multiline && value ? 1 : 0);
    }
  }
});

// 只遍历原生元素及子组件入口，直接使用模板生成的事件和父子组件参数。
function vnodes(node) {
  return [node, ...(Array.isArray(node.children) ? node.children.flatMap(vnodes) : [])];
}

for (const [label, limit] of [['处理结果', RESULT_LIMIT], ['短信内容', TEXT_LIMIT]]) {
  test(label + '：表单与全屏共用输入上限，完成和返回都保留实时输入', async () => {
    const app = createSSRApp({
      setup() {
        const props = shallowReactive({ label, limit, value: '' });
        const renderField = WorkProcessText.setup(props, {
          expose() {},
          emit(event, value) { if (event === 'change') props.value = value; },
        });
        const cache = [];
        const field = () => vnodes(renderField({}, cache));
        const editor = () => field().find(el => el.type === WorkTextEditor);
        const textarea = nodes => nodes.find(el => el.type === 'textarea').props;
        const input = (nodes, value) => textarea(nodes).onInput({ target: { value } });
        function check(nodes, value, fullscreen = false) {
          const area = textarea(nodes);
          assert.equal(Number(area.maxlength), limit, '原生输入框必须限制继续键入和粘贴');
          assert.equal(area.value, value);
          const ids = area['aria-describedby'].split(/\s+/);
          const scope = fullscreen ? vnodes(nodes.find(el => el.type === 'header')) : nodes;
          const count = scope.find(el => ids.includes(el.props?.id));
          assert.equal(count?.children, value.length + '/' + limit + (fullscreen ? '字' : ''));
        }

        check(field(), '');
        for (const exit of ['完成', '返回']) {
          const start = '文'.repeat(27) + '\n字';
          input(field(), start);
          check(field(), start);
          field().find(el => el.props?.['aria-label'] === '全屏编辑' + label).props.onClick();
          const bindings = shallowReactive({ ...editor().props });
          const renderEditor = WorkTextEditor.setup(bindings, {
            expose() {},
            emit(event, value) {
              if (event === 'change') bindings.onChange(value);
              if (event === 'close') bindings.onClose();
            },
          });
          const editorCache = [];
          const full = () => {
            Object.assign(bindings, editor().props);
            return vnodes(renderEditor({}, editorCache));
          };
          check(full(), start, true);
          const max = start.padEnd(limit - 1, '文') + '末';
          for (const value of [max.slice(0, -1), max, '改\n写', max]) {
            input(full(), value);
            check(field(), value);
            check(full(), value, true);
          }
          full().find(el => el.type === 'button' &&
            (el.props?.['aria-label'] === exit || el.children === exit)).props.onClick();
          assert.ok(!editor(), exit + ' 后应退出全屏');
          check(field(), max);
        }
        return () => null;
      },
    });
    app.provide(matchedRouteKey, { value: { leaveGuards: new Set(), updateGuards: new Set() } });
    await renderToString(app);
  });
}

test('办理和弹层单选共用底部面板，各条件分支都不再使用原生下拉框', () => {
  for (const name of ['WorkProcessSelect', 'WorkFlowSelect', 'WorkSelectField']) {
    const root = componentOf(name).template.ast;
    assert.equal(descendants(root, el => el.tag === 'select').length, 0, name);
    const child = name === 'WorkSelectField' ? 'WorkSheet' : 'WorkSelectField';
    assert.equal(descendants(root, el => el.tag === child).length, 1, name + ' 应使用 ' + child);
  }
});

test('共用选择按钮打开底部面板，禁用项不能选，选中后回传原值并关闭', async () => {
  for (const searchable of [false, true]) {
    const events = [];
    const props = {
      label: '处理人', searchable, disabled: ['a'],
      options: [{ value: 'a', label: '原处理人' }, { value: 'b', label: '张三' }],
    };
    await renderToString(createSSRApp({
      setup() {
        const render = WorkSelectField.setup(props, { expose() {}, emit: (...args) => events.push(args) });
        const cache = [];
        const row = () => render({}, cache);
        return () => {
          row().children.find(el => el.type === 'button').props.onClick();
          const sheet = row().children.find(el => el.type === WorkSheet);
          assert.ok(sheet, '按钮未打开选择面板');
          const [list] = sheet.children.default();
          assert.equal(list.children.some(el => el.props?.type === 'search'), searchable);
          const choices = list.children.flatMap(el => Array.isArray(el.children) ? el.children : [el])
            .filter(el => el.type === 'button');
          assert.equal(choices.length, 2);
          assert.equal(choices[0].props.disabled, true);
          choices[0].props.onClick();
          assert.deepEqual(events, []);
          choices[1].props.onClick();
          assert.deepEqual(events.filter(([event]) => event === 'change'), [['change', 'b']]);
          const closed = row();
          assert.ok(!closed.children.some(el => el.type === WorkSheet));
          return closed;
        };
      },
    }));
  }
});

async function checkPicker(component, props, display, message) {
  const root = await renderComponent(component, props);
  const [row] = elements(root);
  const [caption, control, error] = elements(row);
  assert.ok(hasClass(row, 'mw-field-row'));
  assert.ok(text(caption).includes(props.label));
  assert.equal(control.tag, 'button');
  assert.equal(attr(control, 'type'), 'button');
  assert.equal(attr(control, 'aria-haspopup'), 'dialog');
  assert.equal(text(control).trim(), display);
  assert.ok(attr(control, 'id'));
  assert.equal(attr(caption, 'for'), attr(control, 'id'));
  if (message) {
    assert.equal(attr(control, 'aria-invalid'), 'true');
    assert.equal(attr(error, 'role'), 'alert');
    assert.equal(text(error), message);
    assert.ok(attr(error, 'id'));
    assert.equal(attr(control, 'aria-describedby'), attr(error, 'id'));
  } else {
    assert.equal(attr(control, 'aria-describedby'), undefined);
    assert.equal(descendants(row, el => attr(el, 'role') === 'alert').length, 0);
  }
  return control;
}

test('办理单选：右侧显示选项名称，空候选禁用，必填提示关联到按钮', async () => {
  const field = { label: '商机解决结论', required: true, options: [{ value: 'toSales', label: '转销售渠道处理' }] };
  await checkPicker(WorkProcessSelect, { ...field, value: 'toSales' }, '转销售渠道处理');
  await checkPicker(WorkProcessSelect, { ...field, missing: true }, '请选择', '请选择商机解决结论');
  const disabled = await checkPicker(WorkProcessSelect,
    { label: '服务方式', options: [], placeholder: '先选服务类型' }, '先选服务类型');
  assert.ok(disabled.props.some(p => p.name === 'disabled'));
});

test('弹层单选：搜索开关和候选数不改变右侧按钮，保留表单校验和定位信息', async () => {
  for (const searchable of [false, true]) {
    for (const count of [0, 1, 2, 3]) {
      const options = ['王坐席', '张三', '李四'].slice(0, count);
      const modelValue = options[0] ?? '';
      const error = '请重新选择处理人';
      const control = await checkPicker(WorkFlowSelect, {
        name: 'person', label: '处理人', modelValue, options, searchable, error,
      }, modelValue || '请选择处理人', error);
      assert.equal(attr(control, 'name'), 'person');
      // Vue 将空字符串序列化为无值属性，此时按钮的表单值仍为空串。
      assert.equal(attr(control, 'value') ?? '', modelValue);
      assert.equal(attr(control, 'data-required'), 'true');
      assert.equal(control.props.some(p => p.name === 'disabled'), !count);
    }
  }
});

test('弹层选填单选：未指定时不参加必填校验，显示名称与提交值分离', async () => {
  const field = { name: 'person', label: '处理人', optional: true, options: ['u1'], optionLabel: () => '张三' };
  const empty = await checkPicker(WorkFlowSelect, { ...field, modelValue: '' }, '不指定');
  assert.equal(attr(empty, 'data-required'), undefined);
  const selected = await checkPicker(WorkFlowSelect, { ...field, modelValue: 'u1' }, '张三');
  assert.equal(attr(selected, 'value'), 'u1');
  const locked = await checkPicker(WorkFlowSelect, { ...field, modelValue: 'u1', disabledControl: true }, '张三');
  assert.ok(locked.props.some(p => p.name === 'disabled'), '锁定时即使有候选项也不能切换');
});

test('列表和详情的客户信息行都以「客户」标明原客户，独立于姓名和类型', () => {
  for (const [page, row] of [['TicketCard', 'identity'], ['WorkDetail', 'contact-line']]) {
    const root = componentOf(page).template.ast;
    const line = descendants(root, el => hasClass(el, row))[0];
    const [label, value] = elements(line);
    assert.equal(text(label).trim(), '客户', page);
    assert.ok(value && !label.props.some(p => p.name === 'if'), page + ' 姓名缺失时仍应保留字段名');
  }
});

test('调剂范围在右列使用同组单选框，目标用户组和目标处理人分别使用弹层单选', () => {
  const root = componentOf('WorkBatchAdjust').template.ast;
  assert.equal(descendants(root, el => el.tag === 'select').length, 0);
  const rows = descendants(root, el => hasClass(el, 'mw-field-row'));
  const scope = rows.find(row => text(elements(row)[0]).includes('调剂范围'));
  assert.ok(scope, '缺少调剂范围行');
  const model = el => el.props.find(p => p.name === 'model')?.exp?.content;
  const radios = descendants(elements(scope)[1], el => el.tag === 'input' && attr(el, 'type') === 'radio');
  assert.deepEqual(radios.map(el => attr(el, 'value')), ['same', 'cross']);
  assert.ok(attr(radios[0], 'name') && attr(radios[0], 'name') === attr(radios[1], 'name'));
  assert.ok(model(radios[0]) && model(radios[0]) === model(radios[1]), '两种范围应绑定同一选择值');

  const pickers = descendants(root, el => el.tag === 'WorkFlowSelect');
  assert.deepEqual(pickers.map(el => [attr(el, 'label'), attr(el, 'name'), model(el)]), [
    ['目标用户组', 'target', 'otherGroup'], ['目标处理人', 'person', 'person'],
  ]);
  assert.ok(rows.every(row => !descendants(row, el => el.tag === 'WorkFlowSelect').length),
    '目标字段自带左右布局，不能嵌入其他字段的右列');
});

test('弹层模板：回拨、联系人和流转单行控件靠右，多行填写区独占一行', () => {
  // 仅解析需要打开弹层后才显示的分支，不挂载原生对话框。
  for (const [name, controls, hasText] of [
    ['SignSheet', ['tel'], false],
    ['WorkFinalContact', ['text', 'tel'], false],
    ['WorkBatchAdjust', [], true],
    ['WorkFlowSheet', ['button'], true],
    ['WorkSmsSheet', [], true],
    ['WorkApprovalSheet', [], true],
  ]) {
    const root = componentOf(name).template.ast;
    const rows = descendants(root, el => hasClass(el, 'mw-field-row'));
    for (const type of controls) {
      const matches = el => el.tag === 'input' ? attr(el, 'type') === type : el.tag === type;
      assert.ok(rows.some(row => {
        const [, right] = elements(row);
        return right && (matches(right) || descendants(right, matches).length);
      }), name + ' 的 ' + type + ' 控件应位于标签右侧');
    }
    if (hasText) {
      const isArea = el => el.tag === 'WorkProcessText';
      const areas = descendants(root, isArea);
      assert.ok(areas.length, name + ' 缺少多行填写区');
      for (const area of areas) {
        const limit = area.props.find(p => p.name === 'limit' || p.arg?.content === 'limit');
        assert.doesNotMatch(limit?.loc.source ?? '', /\b(?:200|500)\b/, name + ' 仍保留旧的多行字数上限');
      }
      assert.ok(rows.every(row => !descendants(row, isArea).length), name + ' 多行填写区被挤入单行');
    }
  }
});

const available = {
  咨询: ['问题原因', '处理结果', '服务类型', '服务方式', '问题解决结论'],
  投诉: ['问题原因', '处理结果', '服务类型', '服务方式', '问题解决结论', '投诉标记', '投诉分类一', '投诉分类二',
    '需后端推动', '投诉备注', '风险标记'],
  建议: ['处理结果', '服务类型', '服务方式', '问题解决结论', '是否采纳'],
  商机: ['处理结果', '服务类型', '服务方式', '商机分类', '商机解决结论', '商机编号'],
};

for (const [type, labels] of Object.entries(available)) {
  test(type + '：未填项逐项显示 --，保留固定服务信息，无编辑控件', async () => {
    const view = await render(type);
    assert.deepEqual(Object.keys(view.fields), labels);
    const expected = Object.fromEntries(labels.map(label => [label, '--']));
    if (type === '建议') Object.assign(expected, { 服务类型: '需求建议', 服务方式: '短信/电话回复' });
    if (type === '商机') Object.assign(expected, { 服务类型: '商务合作', 服务方式: '与需求人建立联系' });
    expectFields(view, expected);
  });
}

test('咨询：显示传入的处理记录、服务与结论，保留附件查看和号码脱敏', async () => {
  const view = await render('咨询', {
    problemCause: '更新中断', processResult: '已联系 13900001234 协助恢复',
    problemCauseAttachments: ['原因记录.png'], processResultAttachments: ['恢复凭证.pdf'],
    serviceType: '软件问题/其他', serviceMethod: '处理人直接解决', conclusion: '已解决：处理人解决',
    serviceSolution: '隐藏退让值', trackingNumber: '隐藏物流值',
  }, { latestHandling: '旧的处理摘要' });
  expectFields(view, { 问题原因: '更新中断', 处理结果: '已联系 139****1234 协助恢复',
    服务类型: '软件问题/其他', 服务方式: '处理人直接解决', 问题解决结论: '已解决：处理人解决' });
  assert.match(view.content, /原因记录\.png.*恢复凭证\.pdf/);
  assert.doesNotMatch(view.content, /13900001234|旧的处理摘要|物流信息|退让方案|隐藏/);
});

test('科创咨询：按业务线展示物流信息，空白和非空值分开显示', async () => {
  const view = await render('咨询', { trackingNumber: 'SF-101', logisticsCompany: '  ', shippingManufacturer: '教育工厂' },
    { businessLine: '科创教育业务部' });
  assert.ok(view.sections.includes('物流信息'));
  expectFields(view, { 物流单号: 'SF-101', 物流公司: '--', 发货厂家: '教育工厂' });
});

test('建议：未判断、采纳与不采纳三态互不混淆，不带出问题原因', async () => {
  for (const [suggestAccepted, label] of [[null, '--'], [true, '是'], [false, '否']]) {
    const view = await render('建议', { suggestAccepted, problemCause: '隐藏原因', processResult: '已登记改进建议',
      conclusion: '未解决：无解决方案' });
    expectFields(view, { 是否采纳: label, 处理结果: '已登记改进建议', 问题解决结论: '未解决：无解决方案' });
    assert.doesNotMatch(view.content, /问题原因|隐藏原因/);
  }
});

test('商机：展示分类、结论中文名和编号，不带出普通结论或是否采纳', async () => {
  const view = await render('商机', { processResult: '已对接销售', leadCategory: '录音笔商机',
    leadStage: 'toSales', leadNo: 'CRM-217', conclusion: '隐藏结论', suggestAccepted: false });
  expectFields(view, { 处理结果: '已对接销售', 商机分类: '录音笔商机', 商机解决结论: '转销售渠道处理', 商机编号: 'CRM-217' });
  assert.doesNotMatch(view.content, /toSales|问题解决结论|隐藏结论|是否采纳/);
});

const personnel = { cat1: '服务与运营问题', cat2: '服务质量', cat3: '服务态度差（辱骂、推诿、抢话等）' };
const solution = '已解决：服务方案解决';

test('投诉：重复的平台字段各占一行，多行内容与对应平台同序，保留换行和脱敏', async () => {
  const view = await render('投诉', {
    processResult: '已回复\n等待回访',
    platformFollowups: [
      { platform: '黑猫投诉', complaintNo: 'HM-1', complaintContent: '要求回电\n13900001234' },
      { platform: '消费者热线', complaintNo: 'TS-2', complaintContent: '已处理' },
    ],
  });
  expectFields(view, {
    处理结果: '已回复\n等待回访', 投诉平台: ['黑猫投诉', '消费者热线'], 投诉编号: ['HM-1', 'TS-2'],
    投诉内容: ['要求回电\n139****1234', '已处理'],
  });
});

test('投诉：退让方案、三级分类、被投诉角色、后端推动及风险明细未填显示 --', async () => {
  const view = await render('投诉', {
    conclusion: solution, backendPush: '产品问题', riskFlag: '有风险',
    complaintCategoryRows: [personnel, { cat1: '产品问题', cat2: '产品质量', cat3: '' }],
  });
  expectFields(view, { 退让方案: '--', 投诉分类三: [personnel.cat3, '--'], 被投诉角色: '--',
    需后端推动: '产品问题', 需推动问题描述: '--', 风险等级: '--', 风险描述: '--' });
});

test('投诉：多组分类、角色多选、处理结果、核实风险和处理人风险分别显示', async () => {
  const view = await render('投诉', {
    problemCause: '系统同步延迟', processResult: '已安排维修', conclusion: solution, serviceSolution: '免费维修',
    complaintMark: '有效投诉', complaintCategoryRows: [personnel, { cat1: '产品问题', cat2: '产品质量', cat3: '资源错误' }],
    complainedRole: ['一线坐席-客服部', '二线处理-客服部'], complaintNote: '次日回访',
    backendPush: '服务问题', backendPushProgress: '核对受理记录', backendPushProgressAttachments: ['受理记录.png'],
    riskFlag: '有风险', riskLevel: '中', riskDescription: '多渠道投诉', riskDescriptionAttachments: ['风险凭证.png'],
  }, { mobileRisk: { confirmedLevels: ['高'] }, businessLine: '科创教育业务部' });
  expectFields(view, { 问题原因: '系统同步延迟', 处理结果: '已安排维修', 问题解决结论: solution,
    退让方案: '免费维修', 投诉标记: '有效投诉', 投诉分类一: ['服务与运营问题', '产品问题'],
    投诉分类二: ['服务质量', '产品质量'], 投诉分类三: [personnel.cat3, '资源错误'],
    被投诉角色: '一线坐席-客服部、二线处理-客服部', 投诉备注: '次日回访', 需推动问题描述: '核对受理记录',
    当前工单风险等级: '高危', 风险标记: '有风险', 风险等级: '中危', 风险描述: '多渠道投诉' });
  assert.match(view.content, /受理记录\.png.*风险凭证\.png/);
  assert.ok(!view.sections.includes('物流信息'));
});

test('投诉：联动条件不满足时，两种状态都隐藏无关字段，只读态不泄漏旧值', async () => {
  for (const riskFlag of ['无风险', '疑似风险']) {
    const view = await render('投诉', {
      conclusion: '已解决：处理人解决', serviceSolution: '旧退让值', complainedRole: ['旧角色'],
      backendPushProgress: '旧推动描述', complaintChannelReply: '旧回复',
      riskFlag, riskLevel: '高', riskDescription: '旧描述', riskDescriptionAttachments: ['旧凭证.png'],
    });
    expectFields(view, { 风险标记: riskFlag });
    const hidden = /退让方案|投诉分类三|被投诉角色|需推动问题描述|投诉渠道|平台回复结果|风险等级|风险描述/;
    assert.doesNotMatch(view.editable, hidden);
    assert.doesNotMatch(view.content, hidden);
    assert.doesNotMatch(view.content, /旧退让值|旧角色|旧推动描述|旧回复|旧描述|旧凭证|高危/);
  }
});

test('投诉：内投或外投无平台记录时显示空平台，有平台记录时展示回复与和解', async () => {
  for (const ticketSource of ['内投渠道', '外投渠道']) {
    const view = await render('投诉', {}, { ticketSource });
    assert.ok(view.sections.includes('投诉渠道'));
    expectFields(view, { 投诉平台: '--' });
    assert.doesNotMatch(view.content, /投诉内容|平台回复结果|平台和解/);
  }
  const ticket = { complaintPlatforms: [{ platform: '黑猫投诉', complaintNo: 'HM-135', complaintContent: '' }] };
  const empty = await render('投诉', {}, ticket);
  expectFields(empty, { 投诉平台: '黑猫投诉', 投诉编号: 'HM-135', 投诉内容: '--', 平台回复结果: '--', 平台和解: '--' });
  const view = await render('投诉', {
    platformFollowups: [{ platform: '其他', customPlatform: '消费者热线', complaintNo: 'TS-007', complaintContent: '服务延迟' }],
    complaintChannelReply: '已联系客户', complaintChannelReconcile: '否',
  }, ticket);
  expectFields(view, { 投诉平台: '消费者热线', 投诉编号: 'TS-007', 投诉内容: '服务延迟', 平台回复结果: '已联系客户', 平台和解: '否' });
  assert.doesNotMatch(view.content, /黑猫投诉|HM-135/);
});
