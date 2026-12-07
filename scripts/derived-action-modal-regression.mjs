import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const operation = readFileSync(new URL('../src/views/tickets/StandardTicketOperationView.vue', import.meta.url), 'utf8');
const actionBar = readFileSync(new URL('../src/views/tickets/components/OpActionBar.vue', import.meta.url), 'utf8');
const modal = readFileSync(new URL('../src/views/tickets/components/CreateTicketModal.vue', import.meta.url), 'utf8');

const expectedModalEntries = [
  "openOperationCreate('transfer'",
  "openOperationCreate('reopen'",
  "target === 'external' ? 'escalateExternal' : 'escalateComplaint'",
  "openOperationCreate('linkComplaint'",
];
for (const entry of expectedModalEntries) {
  assert.ok(operation.includes(entry), `缺少页内弹窗入口：${entry}`);
}

for (const action of ['transfer', 'reopen', 'escalateComplaint', 'escalateExternal', 'linkComplaint', 'aftersale']) {
  assert.ok(
    !operation.includes(`openUnifiedWork({ action: '${action}'`),
    `${action} 仍然打开统一建单页签`,
  );
}
assert.ok(!operation.includes('useOpenUnifiedCreate'), '原工单操作页仍依赖统一建单入口');
assert.ok(!operation.includes('openUnifiedWork'), '原工单派生动作仍可能打开统一建单页签');

assert.ok(operation.includes(':submit-handler="submitOperationCreate"'), '页内弹窗未接入受控提交服务');
assert.ok(operation.includes('submitWorkTicket(item, ticket, processAfter, alreadyDispatched)'), '派生动作未复用当前提交服务或缺少派单防重参数');
assert.ok(operation.includes('creationReceipt(item.id)'), '派生动作未保留创建回执核对');
assert.ok(operation.includes('@created="onOperationCreated"'), '专属工单创建结果未交给原单操作页编排');
assert.ok(operation.includes('submitOperationCreate(ticket, processAfter, true)'), '专属工单公共编排未禁止重复派单');

assert.ok(actionBar.includes("if (DIALOG_ACTIONS.includes(action))"), '操作栏未通过页内动作弹窗承接转售后');
assert.ok(actionBar.includes("'同步飞书', '转售后',"), '转售后未登记为页内动作弹窗');
assert.ok(actionBar.includes("dialogAction.value = '关联售后'"), '关联售后未恢复页内动作弹窗');
assert.ok(actionBar.includes('dialogOpen.value = true'), '售后页内动作弹窗未打开');
assert.ok(!actionBar.includes("emit('createAftersale')"), '售后仍通过统一建单事件外跳');
assert.ok(!operation.includes('@create-aftersale='), '原工单操作页仍绑定售后统一建单入口');

assert.ok(modal.includes('submitHandler?: (ticket: Ticket, processAfter: boolean)'), '建单弹窗缺少受控提交接口');
assert.ok(modal.includes('await props.submitHandler(ticket, processAfter)'), '建单弹窗未等待业务提交完成');
assert.ok(modal.includes('if (props.submitHandler) return;'), '派生动作仍可调用草稿保存');
assert.ok(modal.includes('v-if="!isEscalateMode && !submitHandler"'), '派生动作仍展示存草稿按钮');
assert.ok(modal.includes('@click="onDraft">存草稿</button>'), '普通新建的存草稿能力被意外移除');
const genericCreate = modal.slice(modal.indexOf('async function onCreate(processAfter = false)'));
assert.ok(genericCreate.indexOf('await props.submitHandler(ticket, processAfter)') < genericCreate.indexOf("emit('created', ticket, processAfter)"), '成功事件早于受控提交');

console.log('派生动作页内弹窗回归：通过');
