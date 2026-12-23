import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPinia, disposePinia } from 'pinia';
import { runnerImport } from 'vite';

// node scripts/mobile-contacts-regression.mjs。共用移动端模块实例，仅检查本地模拟履历。
const entry = 'virtual:mobile-contacts';
const { module: { useMobileWork, useWorkContacts, maskPhone } } = await runnerImport(entry, {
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
