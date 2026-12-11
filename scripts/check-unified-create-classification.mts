import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  classificationInputSignature,
  resolveUnifiedCreateClassification,
  type UnifiedClassificationInput,
  type UnifiedClassificationRow,
} from '../src/views/tickets/components/unified-create/unifiedCreateClassification.ts';
import { workInput } from '../src/views/tickets/types/createWork.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const base: UnifiedClassificationInput = {
  businessType: '智能硬件', productCategory: '智能硬件', productName: '扫地机器人 R2',
  problemL1: '售后', problemL2: '服务申请', problemL3: '维修请求', requiresL3: true,
};
const sale: UnifiedClassificationRow = {
  key: 'sale-1', productName: base.productName, tagL1: base.problemL1,
  tagL2: base.problemL2, tagL3: base.problemL3, exclusive: '售后', status: '启用', maintainedAt: '2026-12-07',
};
const ordinary: UnifiedClassificationRow = {
  ...sale, key: 'ticket-1', tagL1: '功能异常', tagL2: '触控问题', tagL3: '触摸失灵', exclusive: '无',
};

const saleResult = resolveUnifiedCreateClassification([sale], base);
assert.equal(saleResult.ok, true);
assert.equal(saleResult.ok && saleResult.branch, 'aftersale');
assert.equal(saleResult.ok && saleResult.signature, classificationInputSignature(base));

const ordinaryInput = { ...base, problemL1: ordinary.tagL1, problemL2: ordinary.tagL2, problemL3: ordinary.tagL3 };
const ordinaryResult = resolveUnifiedCreateClassification([ordinary], ordinaryInput);
assert.equal(ordinaryResult.ok, true);
assert.equal(ordinaryResult.ok && ordinaryResult.branch, 'ticket');
const specialResult = resolveUnifiedCreateClassification([{ ...ordinary, exclusive: '刷机' }], ordinaryInput);
assert.equal(specialResult.ok && specialResult.branch, 'ticket', 'special customer-service tickets remain in the non-aftersale branch');

const incomplete = resolveUnifiedCreateClassification([sale], { ...base, problemL3: '' });
assert.equal(incomplete.ok, false);
assert.match(incomplete.ok ? '' : incomplete.message, /完整问题分类/);
const missingBusinessType = resolveUnifiedCreateClassification([sale], { ...base, businessType: '' });
assert.equal(missingBusinessType.ok, false);
assert.match(missingBusinessType.ok ? '' : missingBusinessType.message, /业务类型/);

const duplicate = resolveUnifiedCreateClassification([sale, { ...sale, key: 'sale-2' }], base);
assert.equal(duplicate.ok, false);
assert.match(duplicate.ok ? '' : duplicate.message, /多条有效配置/);

const disabled = resolveUnifiedCreateClassification([{ ...sale, status: '停用' }], base);
assert.equal(disabled.ok, false);
const summaryOnly = resolveUnifiedCreateClassification([{ ...sale, exclusive: '小结' }], base);
assert.equal(summaryOnly.ok, false);
assert.match(summaryOnly.ok ? '' : summaryOnly.message, /不能用于新建工单/);

const component = readFileSync(`${root}src/views/tickets/components/unified-create/UnifiedCreateForm.vue`, 'utf8');
const view = readFileSync(`${root}src/views/tickets/UnifiedCreateView.vue`, 'utf8');
const customerModal = readFileSync(`${root}src/views/tickets/components/CreateTicketModal.vue`, 'utf8');
const aftersaleModal = readFileSync(`${root}src/views/tickets/components/unified-create/WorkAftersaleModal.vue`, 'utf8');
assert.ok(component.includes('<CreateTicketPartCard title="业务、产品与问题分类">'), 'classification stage must contain business/product/problem classification');
assert.ok(component.includes('v-model:value="form.businessType"'), 'classification stage must collect business type');
assert.ok(component.includes('businessType: form.businessType'), 'business type must be included in downstream customer-ticket prefill');
assert.equal(component.match(/<span>下一步<\/span>/g)?.length, 1, 'classification stage must expose one next action');
assert.equal(component.match(/<span>取消<\/span>/g)?.length, 1, 'classification stage must expose one cancel action');
for (const forbidden of ['存草稿', '创建并处理', '已确认：', '确认分类，继续', '继续创建售后工单']) {
  assert.ok(!component.includes(forbidden), `classification stage must not render ${forbidden}`);
}
for (const staleReference of ['works.storageError', 'leaveTo(']) {
  assert.ok(!component.includes(staleReference), `classification stage must not retain removed runtime reference ${staleReference}`);
}
for (const downstream of ['CreateTicketModal', 'WorkAftersaleModal', 'submitWorkTicket']) {
  assert.ok(!component.includes(downstream), `classification component must not own ${downstream}`);
}
assert.ok(component.includes("emit('next'"), 'classification stage must emit the resolved branch to its page orchestrator');
assert.ok(view.includes("type Stage = 'classification' | 'ticket' | 'aftersale'"), 'view must orchestrate the three stages');
assert.ok(view.includes("import CreateTicketModal"), 'ticket branch must reuse the existing customer-ticket page');
assert.ok(view.includes("import WorkAftersaleModal"), 'aftersale branch must reuse the existing aftersale page');
assert.ok(!view.includes('submitHandler'), 'unified routing must not override customer-ticket downstream submission');
assert.ok(view.includes(':before-submit="guardCustomerClassification"'), 'customer submit must re-check that classification still belongs to customer tickets');
assert.ok(view.includes(':before-submit="guardAftersaleClassification"'), 'aftersale submit must re-check that classification still belongs to aftersale');
assert.ok(customerModal.includes('beforeSubmit?: (classification: UnifiedClassificationInput)'), 'existing customer-ticket page must expose a non-invasive routing guard');
assert.ok(customerModal.includes('businessType: form.businessType'), 'customer-ticket submit guard must include the selected business type');
const customerSubmitStart = customerModal.indexOf('async function onCreate(processAfter = false)');
const customerSubmitGuard = customerModal.indexOf('if (!await runBeforeSubmit()) return;', customerSubmitStart);
const firstCustomerSubmitBranch = customerModal.indexOf('if (isXiaozhiType.value)', customerSubmitStart);
assert.ok(customerSubmitStart >= 0 && customerSubmitGuard > customerSubmitStart && customerSubmitGuard < firstCustomerSubmitBranch, 'routing guard must run before every customer-ticket submit branch');
assert.ok(aftersaleModal.includes('beforeSubmit?: () => void | Promise<void>'), 'aftersale modal must accept a submit guard');
assert.ok(aftersaleModal.includes('await props.beforeSubmit?.()'), 'aftersale modal must await the submit guard before creating');
assert.ok(aftersaleModal.indexOf('await props.beforeSubmit?.()') < aftersaleModal.indexOf("props.item.status = 'submitting'"), 'the submit guard must run before the creating state begins');
assert.ok(component.includes('返回原工单继续办理'), 'legacy derived work items must expose a clear return action');
assert.ok(component.includes('router.push(`/tickets/${encodeURIComponent(sourceNo)}`)'), 'legacy return action must navigate to the source ticket');
for (const action of ['transfer', 'escalateComplaint', 'escalateExternal', 'linkComplaint', 'reopen']) {
  assert.ok(!component.includes(`item.context.action === '${action}'`), `${action} must not retain a unified-create UI branch`);
}

const closeGuard = readFileSync(`${root}src/views/tickets/components/unified-create/CreateWorkGuard.vue`, 'utf8');
assert.ok(closeGuard.includes("routingStage === 'classification'"), 'classification close guard must identify the no-draft stage');
assert.ok(closeGuard.includes("routingStage !== 'classification'"), 'classification close guard must hide temporary-save action');
const workType = readFileSync(`${root}src/views/tickets/types/createWork.ts`, 'utf8');
assert.ok(workType.includes('classification: item.classification'), 'classification decision must participate in the idempotency input');
const item = { form: { title: '同一输入' }, aftersaleForm: undefined, classification: { status: 'editing', signature: 'a' } } as Parameters<typeof workInput>[0];
const editingInput = workInput(item);
item.classification = { status: 'confirmed', signature: 'a', branch: 'ticket', configKey: 'ticket-1', configVersion: 'v1' };
assert.notEqual(workInput(item), editingInput, 'classification confirmation must change the idempotency input');

console.log('PASS unified create routing: classification-only stage, cancel/next footer, existing downstream pages, submit guards, no classification draft and no derived-action UI branches');
