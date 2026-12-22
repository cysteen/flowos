<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Ticket } from '@/views/tickets/types/ticket';
import { maskPhone, maskText, useMobileWork } from './model';
import { useWorkContacts, type ContactTarget } from './workContacts';
import type { FlowInput } from './mobileFlow';
import { processChanges } from './mobileProcess';
import SignSheet from './SignSheet.vue';
import WorkSheet from './WorkSheet.vue';
import type { ProcessFormDraft } from '@/views/tickets/types/operation';
import WorkFlowSheet from './WorkFlowSheet.vue';

const props = defineProps<{ ticket: Ticket; form: ProcessFormDraft; group: string; fromQuery: boolean }>();
const emit = defineEmits<{ focus: [field: 'cause' | 'result'] }>();
const work = useMobileWork();
const editable = computed(() => work.canEdit(props.ticket));
const contacts = useWorkContacts();
const target = ref<ContactTarget>('customer');
const recipient = computed(() => contacts.recipient(props.ticket, target.value));
const signed = computed(() => work.signedIn && maskPhone(work.callback) !== '—');
const signContext = computed(() => `工单 ${props.ticket.no}\n${recipient.value.label} ${recipient.value.name} · ${recipient.value.phone}`);
// 详情沿用单工单的办理权限，查询列表的兼任调剂权限不带入详情。
const actions = computed(() => work.actionsFor(props.ticket, props.fromQuery));
const canSend = computed(() => editable.value && actions.value.includes('下送'));
const canAdjust = computed(() => actions.value.includes('调剂') && work.canTransfer(props.ticket, props.fromQuery));
const changed = computed(() => processChanges(work.processForm(props.ticket), props.form).length > 0);
type Panel = '有未保存的处理内容' | '签入' | '联系客户' | '回拨结果' | '本机拨打';
const sheet = ref<Panel>();
const flow = ref<'下送' | '调剂'>();

function contact(next: ContactTarget) {
  target.value = next;
  sheet.value = '联系客户';
}
defineExpose({ contact });

// 签入不改变已选对象。联系资料被修改或清除时，旧的确认面板失效。
watch(recipient, () => {
  if (sheet.value === '签入' || sheet.value === '联系客户') {
    closeAll();
    work.notice('联系信息已变化，请重新选择');
  }
}, { flush: 'sync' });

function closeAll() {
  flow.value = undefined;
  sheet.value = undefined;
}
function save() {
  if (editable.value && work.saveProcess(props.ticket, props.form)) closeAll();
}
function adjust() {
  if (!canAdjust.value) return;
  if (editable.value && changed.value) sheet.value = '有未保存的处理内容';
  else flow.value = '调剂';
}
function saveThenContinue() {
  if (!canAdjust.value || !editable.value) return closeAll();
  if (!work.saveProcess(props.ticket, props.form)) return;
  sheet.value = undefined;
  flow.value = '调剂';
}
function supplement() {
  closeAll();
  const causeMissing = ['咨询', '投诉'].includes(props.ticket.type) && !props.form.problemCause.trim();
  emit('focus', causeMissing ? 'cause' : 'result');
}
function submit(input: FlowInput) {
  if (input.action !== flow.value) return;
  if (work.submitFlow(props.ticket, props.form, input, props.fromQuery)) closeAll();
}
function call() {
  if (sheet.value !== '联系客户' || !signed.value) return;
  const previous = work.logs(props.ticket.no)[0];
  contacts.call(props.ticket, target.value);
  const current = work.logs(props.ticket.no)[0];
  if (current !== previous && current?.kind === '外呼') sheet.value = '回拨结果';
}
</script>

<template>
  <footer v-if="editable || canAdjust" class="actions">
    <button v-if="editable" type="button" :class="canSend ? 'mw-secondary' : 'mw-primary'" @click="save">保存</button>
    <button v-if="canSend" type="button" class="mw-primary" aria-haspopup="dialog" @click="flow = '下送'">下送</button>
    <button v-if="canAdjust" type="button" class="mw-secondary" aria-haspopup="dialog" @click="adjust">调剂</button>
  </footer>

  <WorkFlowSheet
    v-if="flow" :ticket="ticket" :action="flow" :group="group" :form="form"
    @close="closeAll" @edit="supplement" @submit="submit"
  />
  <SignSheet v-else-if="sheet === '签入'" :context="signContext" @signed="sheet === '签入' && (sheet = '联系客户')" @close="sheet === '签入' && closeAll()" />
  <WorkSheet v-else-if="sheet" :title="sheet === '联系客户' ? '联系' + recipient.label : sheet" :protect-close="sheet === '有未保存的处理内容'" @close="closeAll">
    <div v-if="sheet === '有未保存的处理内容'" class="form">
      <p>是否先保存本单处理内容，再继续调剂？</p>
      <div class="buttons">
        <button type="button" class="mw-secondary" @click="closeAll">返回填写</button>
        <button type="button" class="mw-primary" @click="saveThenContinue">保存并继续</button>
      </div>
    </div>
    <div v-else class="form">
      <div class="context">
        <strong>{{ maskText(ticket.title) }}</strong>
        <span class="hint">{{ ticket.no }}</span>
      </div>
      <dl>
        <dt>{{ recipient.label }}</dt><dd>{{ recipient.name }}</dd>
        <dt>{{ target === 'final' ? '联系电话' : '客户号码' }}</dt><dd>{{ recipient.phone }}</dd>
        <template v-if="signed"><dt>我的回拨号码</dt><dd>{{ maskPhone(work.callback) }}</dd></template>
      </dl>
      <template v-if="sheet === '回拨结果' || sheet === '本机拨打'">
        <p class="outcome" role="status">{{ sheet === '本机拨打' ? '已模拟打开本机拨号盘' : '已发起模拟回拨' }}，未实际拨出。<br />已记入处理履历，通话结果未知。</p>
        <div class="buttons">
          <button type="button" class="mw-secondary" @click="closeAll">完成</button>
          <button v-if="editable" type="button" class="mw-primary" @click="closeAll(); emit('focus', 'result')">登记处理结果</button>
        </div>
      </template>
      <template v-else-if="!signed">
        <p>本机拨打将使用手机 SIM 卡，对方可能看到您的个人号码。</p>
        <p class="hint">也可签入话务后，使用平台回拨。演示不会实际拨出。</p>
        <div class="buttons">
          <button type="button" class="mw-secondary" @click="sheet = '签入'">签入后回拨</button>
          <button type="button" class="mw-primary" @click="contacts.dialLocal(ticket, target) && (sheet = '本机拨打')">本机拨打</button>
        </div>
      </template>
      <template v-else>
        <p class="hint">模拟回拨，不会实际拨出</p>
        <div class="buttons">
          <button type="button" class="mw-secondary" @click="closeAll">取消</button>
          <button type="button" class="mw-primary" @click="call">确认发起回拨</button>
        </div>
      </template>
    </div>
  </WorkSheet>
</template>

<style scoped>
.actions, .buttons { display: flex; align-items: stretch; gap: 10px; }
.actions {
  flex: none;
  padding: 8px 12px;
  background: white;
  box-shadow: 0 -1px rgb(32 60 105 / 6%), 0 -5px 20px rgb(41 71 121 / 4%);
}
.actions { padding-bottom: calc(8px + env(safe-area-inset-bottom, 0px)); }
.actions button, .buttons button { flex: 1; min-height: 48px; border-radius: 12px; padding-inline: 6px; font-size: var(--mw-font-title); }
.buttons .mw-secondary { font-size: var(--mw-font-compact); }
.form { display: flex; flex-direction: column; gap: 16px; font-size: var(--mw-font-body); line-height: 1.6; }
.context { display: grid; gap: 3px; }
.context strong { font-weight: 600; font-size: var(--mw-font-title); }
.outcome { color: #354761; }
dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 12px; }
dt, .hint { color: var(--mw-muted); }
dd { text-align: right; font-weight: 500; font-variant-numeric: tabular-nums; }
.hint { font-size: var(--mw-font-meta); }
.buttons .mw-primary { flex: 1.6; }
@media (max-width: 359px) {
  .actions, .buttons { gap: 6px; }
  .actions button, .buttons button { padding-inline: 4px; }
}
</style>
