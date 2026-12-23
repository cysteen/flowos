<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ArrowRightOutlined, SaveOutlined, VerticalAlignBottomOutlined } from '@ant-design/icons-vue';
import { maskPhone, maskText, useMobileWork, type MobileTicket } from './model';
import { useWorkContacts, type ContactTarget } from './workContacts';
import { batchAdjustError } from './mobileBatch';
import type { FlowInput } from './mobileFlow';
import { processChanges } from './mobileProcess';
import SignSheet from './SignSheet.vue';
import WorkSheet from './WorkSheet.vue';
import type { ProcessFormDraft } from '@/views/tickets/types/operation';
import WorkFlowSheet from './WorkFlowSheet.vue';
import WorkBatchAdjust from './WorkBatchAdjust.vue';

const props = defineProps<{ ticket: MobileTicket; form: ProcessFormDraft; group: string; validateSend: () => boolean }>();
const emit = defineEmits<{ adjusted: [] }>();
const work = useMobileWork();
const editable = computed(() => work.canEdit(props.ticket));
const contacts = useWorkContacts();
const target = ref<ContactTarget>('customer');
const recipient = computed(() => contacts.recipient(props.ticket, target.value));
const signed = computed(() => work.signedIn && maskPhone(work.callback) !== '—');
// 查询入口只影响返回路径，详情始终使用办理权限。
const canSend = computed(() => editable.value && work.actionsFor(props.ticket, false).includes('下送'));
const canAdjust = computed(() => work.canTransfer(props.ticket, false) && !batchAdjustError(props.ticket, false, work.profile));
const changed = computed(() => processChanges(work.processForm(props.ticket), props.form).length > 0);
type Panel = '有未保存的处理内容' | '签入' | '联系客户';
const sheet = ref<Panel>();
const flow = ref<'下送' | '调剂'>();

function contact(next: ContactTarget) {
  if (!contacts.canContact(props.ticket)) return;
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
  if (canAdjust.value) flow.value = '调剂';
}
function adjusted() {
  closeAll();
  emit('adjusted');
}
function supplement() {
  closeAll();
  props.validateSend();
}
function openSend() {
  if (canSend.value && props.validateSend()) flow.value = '下送';
}
function submit(input: FlowInput) {
  if (flow.value !== '下送' || input.action !== '下送' || !canSend.value) return;
  if (work.submitFlow(props.ticket, props.form, input, false)) closeAll();
}
function call(mode: 'local' | 'callback') {
  if (sheet.value !== '联系客户') return;
  if (mode === 'local') {
    if (contacts.dialLocal(props.ticket, target.value)) work.notice('已模拟打开本机拨号盘，未实际拨出');
  } else {
    contacts.call(props.ticket, target.value);
  }
  closeAll();
}
</script>

<template>
  <footer v-if="editable || canAdjust" class="actions">
    <button v-if="canAdjust" type="button" class="mw-secondary" aria-haspopup="dialog" @click="adjust">
      <ArrowRightOutlined aria-hidden="true" />调剂
    </button>
    <button v-if="editable" type="button" class="mw-primary" @click="save">
      <SaveOutlined aria-hidden="true" />保存
    </button>
    <button v-if="canSend" type="button" class="mw-secondary" aria-haspopup="dialog" @click="openSend">
      <VerticalAlignBottomOutlined aria-hidden="true" />下送
    </button>
  </footer>

  <WorkBatchAdjust
    v-if="flow === '调剂'" :tickets="[ticket]" single :from-query="false"
    @close="closeAll" @done="adjusted"
  />
  <WorkFlowSheet
    v-else-if="flow === '下送'" :ticket="ticket" :action="flow" :group="group" :form="form"
    @close="closeAll" @edit="supplement" @submit="submit"
  />
  <SignSheet
    v-else-if="sheet === '签入'" :context="{ no: ticket.no, ...recipient }"
    @signed="sheet === '签入' && (sheet = '联系客户')" @close="sheet === '签入' && closeAll()"
  />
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
        <span class="mw-meta-value">{{ ticket.no }}</span>
      </div>
      <dl>
        <dt class="mw-key">{{ recipient.label }}</dt>
        <dd :class="target === 'customer' ? 'mw-customer' : 'mw-value'">{{ recipient.name }}</dd>
        <dt class="mw-key">{{ target === 'final' ? '联系电话' : '客户号码' }}</dt>
        <dd class="mw-value">{{ recipient.phone }}</dd>
        <template v-if="signed">
          <dt class="mw-key">我的回拨号码</dt><dd class="mw-value">{{ maskPhone(work.callback) }}</dd>
        </template>
      </dl>
      <template v-if="!signed">
        <p>本机拨打将使用手机 SIM 卡，对方可能看到您的个人号码。</p>
        <p class="hint">也可签入话务后，使用平台回拨。演示不会实际拨出。</p>
        <div class="buttons">
          <button type="button" class="mw-secondary" @click="sheet = '签入'">签入后回拨</button>
          <button type="button" class="mw-primary" @click="call('local')">本机拨打</button>
        </div>
      </template>
      <template v-else>
        <p class="hint">模拟回拨，不会实际拨出</p>
        <div class="buttons">
          <button type="button" class="mw-secondary" @click="closeAll">取消</button>
          <button type="button" class="mw-primary" @click="call('callback')">确认发起回拨</button>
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
.actions button, .buttons button { flex: 1; min-height: 48px; border-radius: 12px; padding-inline: 6px; }
.actions button { gap: 6px; white-space: nowrap; }
.actions .anticon { font-size: 16px; }
.form { display: flex; flex-direction: column; gap: 16px; font-size: var(--mw-font-body); font-weight: 400; }
.form > p { line-height: 1.6; }
.context { display: grid; grid-template-columns: minmax(0, 1fr); gap: 3px; }
.context strong { font-weight: 600; font-size: var(--mw-font-title); }
dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); align-items: baseline; gap: 12px var(--mw-kv-gap); }
dd { font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.hint { font-size: var(--mw-font-meta); color: var(--mw-muted); }
.buttons .mw-primary { flex: 1.6; }
@media (max-width: 359px) {
  .actions, .buttons { gap: 6px; }
  .actions button, .buttons button { padding-inline: 4px; }
}
</style>
