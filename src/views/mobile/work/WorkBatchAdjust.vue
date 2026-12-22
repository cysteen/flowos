<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { CheckCircleFilled } from '@ant-design/icons-vue';
import { maskText, mobileStatus, useMobileWork, type MobileTicket } from './model';
import { batchPerson, batchPoolError, batchReasonMax, batchSelection } from './mobileBatch';
import WorkProcessText from './WorkProcessText.vue';
import WorkSheet from './WorkSheet.vue';

const props = defineProps<{ tickets: MobileTicket[]; fromQuery: boolean; single?: boolean }>();
const emit = defineEmits<{ close: []; done: [] }>();
const work = useMobileWork();
const singleTicket = computed(() => props.single && props.tickets.length === 1 ? props.tickets[0] : undefined);
const invalidSingle = computed(() => props.single && !singleTicket.value);
const selection = batchSelection(props.tickets, props.fromQuery);
const mode = ref<'person' | 'pool'>();
const reason = ref('');
const attempted = ref(false);
const error = ref('');
const discarding = ref(false);
const submitting = ref(false);
const form = ref<HTMLElement>();
const warning = ref<{ inTransit: number; cap: number; count: number }>();
const dirty = computed(() => !!mode.value || !!reason.value.trim());
const load = computed(() => work.batchCapacity(props.tickets));
const alreadyAssigned = computed(() => props.tickets.some(t => t.assignee === batchPerson));
const poolError = computed(() => {
  const blocked = props.tickets.find(t => batchPoolError(t));
  return blocked ? (props.single ? '' : blocked.no + ' ') + batchPoolError(blocked) : '';
});
const noDestination = computed(() => alreadyAssigned.value && !!poolError.value);
const drafts = computed(() => props.tickets.filter(t => work.drafts[t.no]).length);
const reasonError = computed(() => {
  if (!reason.value.trim()) return '请填写调剂原因';
  return reason.value.trim().length > batchReasonMax ? '调剂原因最多 200 字' : '';
});
const title = computed(() => {
  if (discarding.value) return '放弃填写？';
  if (warning.value) return '确认超额指派';
  return props.single ? '调剂' : '批量调剂';
});

function close() {
  if (warning.value) warning.value = undefined;
  else if (discarding.value) discarding.value = false;
  else if (dirty.value) discarding.value = true;
  else emit('close');
}

async function submit() {
  if (submitting.value || discarding.value || invalidSingle.value) return;
  attempted.value = true;
  error.value = '';
  if (!mode.value || reasonError.value) {
    await nextTick();
    form.value?.querySelector<HTMLElement>(!mode.value ? 'button:not(:disabled)' : 'textarea')?.focus();
    return;
  }
  if (selection !== batchSelection(props.tickets, props.fromQuery)) {
    warning.value = undefined;
    error.value = props.single ? '工单已变化，请返回列表重新打开' : '所选工单已变化，请返回列表重新选择';
    return;
  }
  const person = mode.value === 'person' ? batchPerson : '';
  const { inTransit, cap, over } = load.value;
  if (person && over.size && warning.value?.inTransit !== inTransit) {
    warning.value = { inTransit, cap, count: over.size };
    return;
  }
  submitting.value = true;
  const ok = work.batchAdjust(props.tickets, props.fromQuery, {
    target: work.group, person, reason: reason.value, selection, confirmedLoad: warning.value?.inTransit,
  });
  if (ok) return emit('done');
  warning.value = undefined;
  submitting.value = false;
  error.value = work.toast;
}
</script>

<template>
  <WorkSheet :title="title" :protect-close="dirty" @close="close">
    <div v-if="singleTicket" class="single-ticket">
      <small>工单号 {{ singleTicket.no }}</small>
      <strong>{{ maskText(singleTicket.title) }}</strong>
      <small>{{ mobileStatus(singleTicket) }} · {{ maskText(singleTicket.assignee || '暂无处理人') }} · {{ work.group }}</small>
    </div>
    <p v-if="invalidSingle" role="alert">工单已变化，请返回列表重新打开。</p>
    <p v-else-if="discarding">{{ single ? '将放弃本次填写的调剂去向和原因。' : '已选的调剂去向和填写的原因将丢失，列表仍保留勾选。' }}</p>
    <div v-else-if="warning" class="content" role="alert">
      <strong>{{ batchPerson }} · 在途 {{ warning.inTransit }} / 上限 {{ warning.cap }}</strong>
      <p v-if="single">本单将记为超额指派。确认继续调剂？</p>
      <p v-else>本次调剂 {{ tickets.length }} 单，其中 {{ warning.count }} 单将记为超额指派。确认继续调剂？</p>
    </div>
    <div v-else ref="form" class="content">
      <details v-if="!single">
        <summary>已选 {{ tickets.length }} 单 · {{ work.group }}</summary>
        <div v-for="ticket in tickets" :key="ticket.no" class="ticket">
          <span>{{ ticket.no }}</span>
          <small>{{ mobileStatus(ticket) }} · {{ maskText(ticket.assignee || '暂无处理人') }}</small>
        </div>
      </details>
      <div role="group" aria-label="调剂去向" class="choices">
        <strong>调剂去向</strong>
        <button
          type="button" :aria-pressed="mode === 'person'" :disabled="alreadyAssigned"
          @click="mode = 'person'; error = ''"
        >
          <span>到人 · {{ batchPerson }}</span>
          <small v-if="alreadyAssigned">{{ single ? '本单已由' + batchPerson + '处理' : '所选工单中已有' + batchPerson + '处理的工单' }}</small>
          <small v-else>在途 {{ load.inTransit }} / 上限 {{ load.cap }}，调剂后在途 {{ load.after }}</small>
          <CheckCircleFilled v-if="mode === 'person'" aria-hidden="true" />
        </button>
        <button type="button" :aria-pressed="mode === 'pool'" :disabled="!!poolError" @click="mode = 'pool'; error = ''">
          <span>到池 · {{ work.group }}池</span>
          <small v-if="poolError" class="warning">{{ poolError }}</small>
          <small v-else>清空处理人，回到本组池等待重新分配</small>
          <CheckCircleFilled v-if="mode === 'pool'" aria-hidden="true" />
        </button>
        <small v-if="noDestination" role="alert">{{ single ? '本单暂无可用的调剂去向。' : '所选工单没有共同去向，请返回列表分开调剂。' }}</small>
        <small v-else-if="poolError">调剂到人会保留原办理节点和进度。</small>
        <small v-else-if="attempted && !mode" role="alert">请选择调剂去向</small>
      </div>
      <WorkProcessText
        v-if="!noDestination" label="调剂原因" name="reason" required :limit="batchReasonMax" :value="reason"
        placeholder="请输入调剂原因" :error="attempted ? reasonError : ''" @change="reason = $event; error = ''"
      />
      <p v-if="drafts" class="warning">{{ single ? '调剂后将清除本单的暂存内容。' : '调剂后将清除其中 ' + drafts + ' 单的暂存内容。' }}</p>
      <p v-if="error" role="alert">{{ error }}</p>
    </div>
    <template #footer>
      <div v-if="invalidSingle" class="actions">
        <button type="button" class="mw-primary reselect" @click="emit('close')">返回列表</button>
      </div>
      <div v-else-if="discarding" class="actions">
        <button type="button" class="mw-secondary danger" @click="emit('close')">放弃填写</button>
        <button type="button" class="mw-primary" @click="close">继续填写</button>
      </div>
      <div v-else-if="warning" class="actions">
        <button type="button" class="mw-secondary" @click="close">返回修改</button>
        <button type="button" class="mw-primary" :disabled="submitting" @click="submit">确认超额指派</button>
      </div>
      <div v-else-if="noDestination" class="actions">
        <button type="button" class="mw-primary reselect" @click="close">{{ single ? '返回列表' : '返回列表重新选择' }}</button>
      </div>
      <div v-else class="actions">
        <button type="button" class="mw-secondary" @click="close">取消</button>
        <button type="button" class="mw-primary" :disabled="submitting" @click="submit">确认调剂<template v-if="!single">（{{ tickets.length }}）</template></button>
      </div>
    </template>
  </WorkSheet>
</template>

<style scoped>
.content, .choices { font-size: var(--mw-font-body); display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; overflow-wrap: anywhere; }
.single-ticket { display: grid; gap: 4px; overflow-wrap: anywhere; padding-bottom: 12px; margin-bottom: 12px; border-bottom: 1px solid var(--mw-line); }
summary { min-height: 44px; padding-block: 11px; color: var(--mw-blue); cursor: pointer; }
.ticket { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px; padding-block: 8px; border-bottom: 1px solid var(--mw-line); }
.choices { gap: 8px; }
strong { font-size: var(--mw-font-title); font-weight: 600; }
.choices button {
  font-size: var(--mw-font-body);
  display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 8px; padding: 10px 12px;
  background: var(--mw-bg); border: 1px solid transparent; border-radius: 12px; text-align: left;
}
.choices [aria-pressed="true"] { color: var(--mw-blue); background: #edf4ff; border-color: var(--mw-blue); }
.choices .anticon { grid-column: 2; grid-row: 1 / 3; align-self: center; font-size: 18px; }
small { grid-column: 1; font-size: var(--mw-font-meta); color: var(--mw-muted); }
.choices button:disabled { color: var(--mw-muted); }
.warning, small[role="alert"], p[role="alert"], .danger { color: #c5303f; }
.actions { display: grid; flex: none; grid-template-columns: 1fr 1.8fr; gap: 10px; padding: 8px 12px; border-top: 1px solid var(--mw-line); }
.actions button { min-height: 48px; border-radius: 12px; padding-inline: 6px; font-size: var(--mw-font-compact); }
.actions .mw-primary { font-size: var(--mw-font-title); }
.reselect { grid-column: 1 / -1; }
</style>
