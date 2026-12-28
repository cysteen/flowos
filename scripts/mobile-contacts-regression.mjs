import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPinia, disposePinia } from 'pinia';
import { runnerImport } from 'vite';

// node scripts/mobile-contacts-regression.mjs。模拟同源的两个标签页，不使用真实话务或浏览器。
const entry = 'virtual:mobile-contacts';
const { module: { useMobileWork, useWorkContacts, maskPhone, useMobileCallbacks } } = await runnerImport(entry, {
  root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  plugins: [{
    name: 'mobile-contacts-isolation',
    enforce: 'pre',
    resolveId(id) {
      if (id === entry) return '\0' + entry;
    },
    load(id) {
      if (id === '\0' + entry) return [
        "export { useMobileWork, maskPhone } from '@/views/mobile/work/model';",
        "export { useWorkContacts } from '@/views/mobile/work/workContacts';",
        "export { useMobileCallbacks } from '@/mock/mobileCallbacks';",
      ].join('\n');
      // 只复用 PC 静态演示名册，继续隔离运行时登录状态、派单和工单库。
      if (id.replaceAll('\\', '/').endsWith('/src/mock/users.ts')) return;
      assert.doesNotMatch(id.replaceAll('\\', '/'), /\/src\/(?:stores\/|router\/|mock\/(?:tickets|ticketDetail|dispatch|users?)\b)/);
    },
  }],
});

function session(ctx) {
  const pinia = createPinia();
  ctx.after(() => disposePinia(pinia));
  const work = useMobileWork(pinia);
  work.login();
  const contacts = useWorkContacts(pinia);
  const [t, other] = work.mine.filter(row => work.canEdit(row) && maskPhone(row.customerPhone) !== '—');
  assert.ok(t && other, '需要两张有客户号码的可编辑工单');
  return { work, contacts, t, other };
}

const finalPhone = '13800009136';
const finalMasked = '138****9136';
const sms = ['进度通知', '正在核实，请联系 139-0000-6123'];

test('回拨刷新后延续第一通的时钟，旧版倒序记录在两端按实际间隔还原', ctx => {
  ctx.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const oldWindow = globalThis.window;
  const localStorage = Object.create({
    setItem(key, raw) { this[key] = raw; },
    getItem(key) { return this[key]; },
  });
  globalThis.window = { localStorage, location: { search: '' } };
  ctx.after(() => {
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
  });
  const open = () => {
    const { work, contacts } = session(ctx);
    const ticket = work.mine.find(row => row.id === 'fd-d2');
    work.setSignedIn(true);
    return { dial: () => contacts.call(ticket), logs: () => work.logs(ticket.no) };
  };
  const first = open();
  ctx.mock.timers.tick(107000);
  first.dial();
  ctx.mock.timers.tick(10000);
  globalThis.window.location.search = '?ccDemo=missed';
  const next = open();
  ctx.mock.timers.tick(54000);
  next.dial();
  ctx.mock.timers.tick(10000);
  assert.deepEqual(next.logs().map(log => log.time.slice(-8)), ['12:02:51', '12:01:47']);
  const [firstKey, secondKey] = Object.keys(localStorage);
  const stale = JSON.parse(localStorage[secondKey]);
  stale.startedAt = '2026-08-18 12:00:54';
  localStorage[secondKey] = JSON.stringify(stale);
  // 浏览器枚举顺序与发起先后相反，仍须使用最早一通作基准。
  const rawFirst = localStorage[firstKey];
  delete localStorage[firstKey];
  localStorage[firstKey] = rawFirst;
  const pc = createPinia();
  ctx.after(() => disposePinia(pc));
  const restored = useMobileCallbacks(pc).records;
  assert.deepEqual(restored.map(c => c.contact.when.slice(-8)), ['12:01:47', '12:02:51']);
  assert.deepEqual(restored.map(c => c.entry.callSpan.endedAt.slice(-8)), ['12:01:57', '12:03:01']);
  assert.equal(restored[1].contact.callEndReason, null);
  assert.equal(restored[1].id, stale.id);
  assert.equal(localStorage[secondKey], JSON.stringify(stale));
  assert.deepEqual(open().logs().map(log => log.time.slice(-8)), ['12:02:51', '12:01:47']);
});

for (const missed of [false, true]) {
  test('手机平台回拨跨端按通话标识更新同单，客户' + (missed ? '未接' : '接通'), ctx => {
    ctx.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
    const listeners = new Set();
    const localStorage = Object.create({
      getItem(key) { return this[key] ?? null; },
      setItem(key, value) { this[key] = value; },
    });
    const before = globalThis.window;
    globalThis.window = {
      localStorage, location: { search: missed ? '?ccDemo=missed' : '' },
      addEventListener(type, listener) { if (type === 'storage') listeners.add(listener); },
      removeEventListener(type, listener) { listeners.delete(listener); },
    };
    ctx.after(() => {
      if (before === undefined) delete globalThis.window;
      else globalThis.window = before;
    });
    const pc = createPinia();
    const desktop = useMobileCallbacks(pc);
    ctx.after(() => disposePinia(pc));
    const { work, contacts } = session(ctx);
    const ticket = work.mine.find(row => row.no === 'IFLYTS-20260817-00001');
    assert.ok(ticket && ticket.id === 'fd-d2' && ticket.customer === '吴强' && work.name === '张三');
    const initial = JSON.stringify(ticket);
    const logs = () => work.logs(ticket.no);
    assert.ok(contacts.dialLocal(ticket));
    assert.match(logs()[0].text, /本机拨打请求/);
    assert.equal(logs()[0].callbackEntry, undefined);
    assert.equal(Object.keys(localStorage).length, 0);
    const target = missed ? 'final' : 'customer';
    if (missed) setFinal(contacts, ticket);
    work.setSignedIn(true);
    contacts.call(ticket, target);
    const [[key, newValue]] = Object.entries(localStorage);
    assert.equal(Object.keys(localStorage).length, 1);
    assert.ok(![ticket.customerPhone, finalPhone, work.callback].some(number => newValue.includes(number)));
    // 重复同一 storage 通知，PC 两个投影与移动履历仍只产生一条回拨。
    const replay = () => listeners.forEach(listener => listener({ key, newValue }));
    replay();
    replay();
    const current = () => {
      const records = desktop.forTicket(ticket);
      assert.equal(records.length, 1);
      const [call] = records;
      assert.equal(call.entry.id, call.contact.id);
      assert.equal(call.entry.id, logs()[0].callbackEntry.id);
      assert.equal(logs().filter(log => log.callbackEntry).length, 1);
      assert.equal(call.entry.what, logs()[0].text);
      assert.equal(call.entry.who, call.contact.operator);
      assert.equal(call.entry.who, work.name);
      assert.ok(call.contact.summary.includes(missed ? finalMasked : maskPhone(ticket.customerPhone)));
      return call;
    };
    assert.equal(desktop.forTicket({ id: 'other', no: ticket.no }).length, 0);
    assert.equal(desktop.forTicket({ id: ticket.id, no: 'other' }).length, 0);
    const id = current().id;
    ctx.mock.timers.tick(1500);
    assert.equal(current().agentStates[0].signal, '通话中');
    assert.equal(current().contact.callSpan.connectedAt, undefined);
    assert.equal(current().contact.callSpan.ringingAt, undefined);
    assert.match(current().entry.what, /等待客户/);
    ctx.mock.timers.tick(1500);
    assert.ok(current().contact.callSpan.ringingAt);
    assert.equal(current().contact.callSpan.connectedAt, undefined);
    // 通话途中重开页面也应沿用相同 ID，并继续接收客户侧结果。
    const loaded = createPinia();
    ctx.after(() => disposePinia(loaded));
    const reloaded = useMobileCallbacks(loaded);
    assert.equal(reloaded.forTicket(ticket)[0].contact.callSpan.endedAt, undefined);
    ctx.mock.timers.tick(3000);
    assert.equal(!!current().contact.callSpan.connectedAt, !missed);
    assert.equal(current().contact.callSpan.endedAt, undefined);
    ctx.mock.timers.tick(4000);
    replay();
    const result = current();
    assert.equal(result.id, id);
    assert.equal(!!result.entry.callSpan.connectedAt, !missed);
    assert.equal(!!result.contact.callSpan.connectedAt, !missed);
    assert.equal(result.entry.callSpan.endedAt, result.contact.callSpan.endedAt);
    assert.ok(result.contact.callSpan.endedAt);
    assert.match(result.entry.what, missed ? /客户未接听/ : /已接通/);
    assert.equal(result.contact.callEndReason, missed ? null : '客户挂机');
    assert.equal(result.entry.what.includes('通话时长 00:04'), !missed);
    assert.deepEqual(reloaded.forTicket(ticket), [result]);
    assert.deepEqual(result.agentStates.map(e => e.signal), ['通话中', '话后处理']);
    assert.equal(work.signedIn, true);
    assert.equal(JSON.stringify(ticket), initial, '回传不能改写工单、首响、催补或办理范围');
    const refresh = createPinia();
    ctx.after(() => disposePinia(refresh));
    assert.deepEqual(useMobileCallbacks(refresh).forTicket(ticket), [result]);
  });
}

function setFinal(contacts, t) {
  assert.equal(contacts.save(t, '李女士', finalPhone), '');
  const to = contacts.recipient(t, 'final');
  assert.equal(to.phone, finalMasked);
  assert.equal(to.final, true);
  assert.equal(to.name, '李**');
}

function checkMissingFinal(work, contacts, t) {
  const before = JSON.stringify(work.logs(t.no));
  assert.equal(contacts.sendSms(t, ...sms, 'final'), false, '未设置最终联系人时不能发送短信');
  assert.equal(JSON.stringify(work.logs(t.no)), before, '发送失败不应新增履历');
  const to = contacts.recipient(t, 'final');
  assert.equal(to.final, false);
  assert.equal(to.name, '');
  assert.equal(to.phone, '—', '未设置的最终联系人仍显示有效号码');
}

test('设置和修改最终联系人不覆盖客户资料、默认收件人或坐席回拨号码', ctx => {
  const { work, contacts, t } = session(ctx);
  const before = [t.customer, t.customerPhone, work.callback];
  const customer = { ...contacts.recipient(t) };
  assert.equal(customer.phone, maskPhone(t.customerPhone));
  setFinal(contacts, t);
  assert.deepEqual(contacts.recipient(t), customer);
  assert.deepEqual(contacts.recipient(t, 'customer'), customer);
  assert.equal(contacts.save(t, '', '137-0000-9157'), '');
  assert.equal(contacts.recipient(t, 'final').phone, '137****9157');
  assert.ok(contacts.save(t, '', '123'));
  assert.equal(contacts.recipient(t, 'final').phone, '137****9157');
  assert.deepEqual(contacts.recipient(t), customer);
  assert.deepEqual([t.customer, t.customerPhone, work.callback], before);
});

for (const [target, label] of [[undefined, '默认客户'], ['customer', '指定客户'], ['final', '最终联系人']]) {
  test(label + '的本机拨打、短信和签入回拨只记录所选号码', ctx => {
    const { work, contacts, t, other } = session(ctx);
    const customerPhone = t.customerPhone;
    const customer = maskPhone(customerPhone);
    const expected = target === 'final' ? finalMasked : customer;
    const excluded = target === 'final' ? customer : finalMasked;
    const otherLogs = JSON.stringify(work.logs(other.no));
    setFinal(contacts, t);
    let count = work.logs(t.no).length;
    function check(kind, pattern) {
      const logs = work.logs(t.no);
      count += 1;
      assert.equal(logs.length, count);
      assert.equal(logs[0].kind, kind);
      const { text } = logs[0];
      assert.match(text, pattern);
      assert.ok(text.includes(expected) && !text.includes(excluded), '履历收件人不符');
      assert.ok(!text.includes(customerPhone) && !text.includes(finalPhone), '履历泄露完整号码');
    }
    contacts.call(t, target);
    assert.equal(work.logs(t.no).length, count, '未签入不能回拨');
    assert.equal(contacts.dialLocal(t, target), true);
    check('外呼', /本机/);
    assert.equal(contacts.sendSms(t, sms[0], '  ', target), false);
    assert.equal(contacts.sendSms(t, ...sms, target), true);
    check('短信', /进度通知.*正在核实.*139\*{4}6123/);
    work.setSignedIn(true);
    assert.equal(contacts.dialLocal(t, target), false);
    contacts.call(t, target);
    check('外呼', /回拨/);
    assert.equal(t.customerPhone, customerPhone);
    assert.equal(JSON.stringify(work.logs(other.no)), otherLogs);
  });
}

test('客户与最终联系人短信均可发送 2000 字，超出一字不留发送履历', ctx => {
  const { work, contacts, t } = session(ctx);
  setFinal(contacts, t);
  const message = '请'.repeat(1998) + '\n阅';
  for (const target of ['customer', 'final']) {
    const before = JSON.stringify(work.logs(t.no));
    assert.equal(contacts.sendSms(t, sms[0], message + '！', target), false, target);
    assert.equal(JSON.stringify(work.logs(t.no)), before, target + ' 超限发送不应写入履历');
    assert.equal(contacts.sendSms(t, sms[0], message, target), true, target);
    const [log] = work.logs(t.no);
    assert.equal(log.kind, '短信');
    assert.ok(log.text.includes(message), target + ' 不应截短上限内的正文');
  }
});

test('清除后旧的最终联系人操作全部失效，不能回退发给客户', ctx => {
  const { work, contacts, t } = session(ctx);
  const customer = { ...contacts.recipient(t) };
  setFinal(contacts, t);
  assert.equal(contacts.save(t, '', '', true), '');
  checkMissingFinal(work, contacts, t);
  const before = JSON.stringify(work.logs(t.no));
  assert.equal(contacts.dialLocal(t, 'final'), false);
  work.setSignedIn(true);
  contacts.call(t, 'final');
  assert.equal(JSON.stringify(work.logs(t.no)), before);
  assert.deepEqual(contacts.recipient(t), customer);
  assert.equal(contacts.sendSms(t, ...sms), true);
  assert.ok(work.logs(t.no)[0].text.includes(customer.phone));
});

test('客户号码不可用时不自动改发给已保存的最终联系人', ctx => {
  const { work, contacts, t } = session(ctx);
  setFinal(contacts, t);
  t.customerPhone = '';
  const before = JSON.stringify(work.logs(t.no));
  assert.equal(contacts.sendSms(t, ...sms), false);
  assert.equal(contacts.dialLocal(t, 'customer'), false);
  work.setSignedIn(true);
  contacts.call(t, 'customer');
  assert.equal(JSON.stringify(work.logs(t.no)), before);
  assert.equal(contacts.sendSms(t, ...sms, 'final'), true);
  assert.ok(work.logs(t.no)[0].text.includes(finalMasked));
});

test('同一客户的两张工单分别保存、联系和清除', ctx => {
  const { work, contacts, t, other } = session(ctx);
  other.customer = t.customer;
  other.customerPhone = t.customerPhone;
  setFinal(contacts, t);
  checkMissingFinal(work, contacts, other);
  assert.equal(contacts.save(other, '张先生', '13700009157'), '');
  assert.equal(contacts.recipient(t, 'final').phone, finalMasked);
  assert.equal(contacts.save(t, '', '', true), '');
  const before = JSON.stringify(work.logs(t.no));
  assert.equal(contacts.sendSms(other, ...sms, 'final'), true);
  assert.ok(work.logs(other.no)[0].text.includes('137****9157'));
  assert.equal(JSON.stringify(work.logs(t.no)), before);
});

test('同一工单的独立会话互不影响，账号退出重登后不再保留最终联系人', ctx => {
  const { work, contacts, t } = session(ctx);
  setFinal(contacts, t);
  const second = session(ctx);
  const same = second.work.rows.find(row => row.no === t.no);
  assert.ok(same);
  checkMissingFinal(second.work, second.contacts, same);
  assert.equal(second.contacts.save(same, '张先生', '13700009157'), '');
  assert.equal(contacts.recipient(t, 'final').phone, finalMasked);
  work.logout();
  work.login();
  checkMissingFinal(work, contacts, t);
  assert.equal(contacts.recipient(t).phone, maskPhone(t.customerPhone));
  assert.equal(second.contacts.recipient(same, 'final').phone, '137****9157');
});
