<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import WorkFlowSelect from './WorkFlowSelect.vue';
import { maskText, mobileStatus, useMobileWork, type MobileTicket } from './model';
import { batchGroups, batchSelection, batchSource, destinationError } from './mobileBatch';
import { TEXT_LIMIT } from './mobileText';
import WorkProcessText from './WorkProcessText.vue';
import WorkSheet from './WorkSheet.vue';

const props = defineProps<{ tickets: MobileTicket[]; fromQuery: boolean; single?: boolean }>();
const emit = defineEmits<{ close: []; done: [] }>();
const work = useMobileWork();
const singleTicket = computed(() => props.single && props.tickets.length === 1 ? props.tickets[0] : undefined);
const invalidSingle = computed(() => props.single && !singleTicket.value);
const selection = batchSelection(props.tickets, props.fromQuery, work.profile);
const groups = computed(() => batchGroups(props.tickets, work.profile));
const sources = computed(() => [...new Set(props.tickets.map(batchSource))]);
const home = computed(() => groups.value.find(g => props.tickets.length && props.tickets.every(t => t.groupId === g.id)));
const crossGroups = computed(() => groups.value.filter(g => g.id !== home.value?.id));
const initialScope = home.value ? 'same' : 'cross';
const scope = ref<'same' | 'cross'>(initialScope);
const otherGroup = ref('');
const target = computed(() => scope.value === 'same' ? home.value?.label : otherGroup.value);
const group = computed(() => groups.value.find(g => g.label === target.value));
const person = ref('');
const reason = ref('');
const attempted = ref(false);
const error = ref('');
const discarding = ref(false);
const submitting = ref(false);
const form = ref<HTMLElement>();
const warning = ref<{ inTransit: number; cap: number; count: number }>();
const dirty = computed(() => scope.value !== initialScope || !!otherGroup.value || !!person.value || !!reason.value.trim());
const load = computed(() => work.batchCapacity(props.tickets, person.value));
const choices = computed(() => {
  const g = group.value;
  if (!g) return [];
  return [...g.members, ''].map(name => {
    const blocked = props.tickets.find(t => destinationError(t, g, name));
    const tip = blocked ? (props.single ? '' : blocked.no + ' ') + destinationError(blocked, g, name) : '';
    return { name, tip };
  });
});
const noDestination = computed(() => !groups.value.length || (!!group.value && choices.value.every(c => c.tip)));
const poolError = computed(() => choices.value.find(c => !c.name)?.tip);
const handingOff = computed(() => props.tickets.some(t => work.canEdit(t)) && person.value !== work.name);
const personRequired = computed(() => !!group.value && !!poolError.value);
watch(scope, () => { otherGroup.value = ''; });
watch([scope, target], () => {
  person.value = '';
  warning.value = undefined;
  error.value = '';
  attempted.value = false;
});
watch(() => work.roleKey, () => emit('close'));
const reasonError = computed(() => {
  return reason.value.length > TEXT_LIMIT ? `调剂原因最多 ${TEXT_LIMIT} 字` : '';
});
const title = computed(() => {
  if (discarding.value) return '放弃填写？';
  if (warning.value) return '确认超额指派';
  return props.single ? '调剂工单' : '批量调剂';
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
  if (!group.value || (personRequired.value && !person.value) || reasonError.value) {
    await nextTick();
    const selector = !group.value ? '[name="target"]' : !person.value && personRequired.value ? '[name="person"]' : 'textarea';
    form.value?.querySelector<HTMLElement>(selector)?.focus();
    return;
  }
  if (selection !== batchSelection(props.tickets, props.fromQuery, work.profile)) {
    warning.value = undefined;
    error.value = props.single ? '工单已变化，请返回列表重新打开' : '所选工单已变化，请返回列表重新选择';
    return;
  }
  const { inTransit, cap, over } = load.value;
  if (person.value && over.size && warning.value?.inTransit !== inTransit) {
    warning.value = { inTransit, cap, count: over.size };
    return;
  }
  submitting.value = true;
  const ok = work.batchAdjust(props.tickets, props.fromQuery, {
    target: group.value.label, person: person.value, reason: reason.value, selection, confirmedLoad: warning.value?.inTransit,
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
      <div class="mw-pair"><span class="mw-key">工单号</span><span class="mw-meta-value">{{ singleTicket.no }}</span></div>
      <strong>{{ maskText(singleTicket.title) }}</strong>
      <div class="info">
        <small>{{ mobileStatus(singleTicket) }}</small>
        <span class="mw-value">{{ maskText(singleTicket.assignee || '暂无处理人') }}</span>
        <span class="mw-value">{{ batchSource(singleTicket) }}</span>
      </div>
    </div>
    <p v-if="invalidSingle" role="alert">工单已变化，请返回列表重新打开。</p>
    <p v-else-if="discarding">{{ single ? '将放弃本次填写的调剂去向和原因。' : '已选的调剂去向和填写的原因将丢失，列表仍保留勾选。' }}</p>
    <div v-else-if="warning" class="content" role="alert">
      <div class="info">
        <span class="mw-value">{{ target }}</span>
        <span class="mw-value">{{ person }}</span>
        <span class="mw-pair"><span class="mw-key">在途</span><span class="mw-value">{{ warning.inTransit }}</span></span>
        <span class="mw-pair"><span class="mw-key">上限</span><span class="mw-value">{{ warning.cap }}</span></span>
      </div>
      <p v-if="single">本单将记为超额指派。确认继续调剂？</p>
      <p v-else>本次调剂 {{ tickets.length }} 单，其中 {{ warning.count }} 单将记为超额指派。确认继续调剂？</p>
    </div>
    <div v-else ref="form" class="content">
      <details v-if="!single">
        <summary>已选 {{ tickets.length }} 单 · {{ sources.length === 1 ? sources[0] : sources.length + ' 个处理组' }}</summary>
        <div v-for="ticket in tickets" :key="ticket.no" class="ticket info">
          <span class="mw-meta-value">{{ ticket.no }}</span>
          <small>{{ mobileStatus(ticket) }}</small>
          <span class="mw-value">{{ batchSource(ticket) }}</span>
          <span class="mw-value">{{ maskText(ticket.assignee || '暂无处理人') }}</span>
        </div>
      </details>
      <div class="mw-field-row" role="radiogroup" aria-label="调剂范围" aria-required="true">
        <span>调剂范围<span class="star" aria-hidden="true">*</span></span>
        <div class="scope">
          <label><input v-model="scope" name="scope" type="radio" value="same" :disabled="!home" />同组内</label>
          <label><input v-model="scope" name="scope" type="radio" value="cross" :disabled="!crossGroups.length" />跨组<span>（调剂到组）</span></label>
        </div>
        <small v-if="!crossGroups.length">仅可同组调剂</small>
        <small v-else-if="!home && !group">请选择统一的目标用户组</small>
      </div>
      <div v-if="scope === 'same'" class="mw-field-row">
        <span>目标用户组</span>
        <span class="fixed-group mw-value">{{ home?.label }}</span>
      </div>
      <WorkFlowSelect
        v-else v-model="otherGroup" name="target" label="目标用户组" searchable
        :options="crossGroups.map(g => g.label)" :error="attempted && !group ? '请选择目标用户组' : ''"
      />
      <div>
        <WorkFlowSelect
          v-model="person" name="person" label="目标处理人" searchable hide-optional
          :options="group?.members ?? []" :disabled="choices.filter(c => c.tip).map(c => c.name)"
          :option-label="name => choices.some(c => c.name === name && c.tip) ? name + '（原处理人）' : name"
          :optional="!personRequired" :disabled-control="!group || noDestination"
          :placeholder="group ? '请选择目标处理人' : '请先选择目标用户组'" empty-label="不指定处理人"
          :error="attempted && personRequired && !person ? '请选择目标处理人' : ''"
          @update:model-value="error = ''"
        />
        <small v-if="noDestination" class="hint" role="alert">{{ poolError ? poolError + '。' : '' }}该组暂无共同去向，请更换处理组或分开调剂。</small>
        <div v-else-if="person" class="hint info">
          <span class="mw-pair"><span class="mw-key">在途</span><span class="mw-value">{{ load.inTransit }}</span></span>
          <span class="mw-pair"><span class="mw-key">上限</span><span class="mw-value">{{ load.cap }}</span></span>
          <span class="mw-pair"><span class="mw-key">调剂后在途</span><span class="mw-value">{{ load.after }}</span></span>
        </div>
        <small v-else-if="poolError" class="hint">{{ poolError }}，请指定处理人。</small>
        <small v-else-if="group" class="hint">可选，不选则{{ scope === 'same' ? '回本组工单池' : '进目标组工单池' }}</small>
        <small v-if="handingOff && group && !noDestination && (person || !poolError)" class="hint">{{ single ? '调剂后您不再是本单处理人' : '调剂后您不再办理所选工单' }}</small>
      </div>
      <WorkProcessText
        label="调剂原因" name="reason" :value="reason"
        placeholder="请输入调剂原因" :error="attempted ? reasonError : ''" @change="reason = $event; error = ''"
      />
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
      <div v-else class="actions">
        <button type="button" class="mw-secondary" @click="close">取消</button>
        <button type="button" class="mw-primary" :disabled="submitting || noDestination" @click="submit">确认调剂<template v-if="!single">（{{ tickets.length }}）</template></button>
      </div>
    </template>
  </WorkSheet>
</template>

<style scoped>
.content { font-size: var(--mw-font-body); font-weight: 400; display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; overflow-wrap: anywhere; }
.single-ticket { display: grid; gap: 4px; overflow-wrap: anywhere; padding-bottom: 12px; margin-bottom: 12px; border-bottom: 1px solid var(--mw-line); }
summary { min-height: 44px; padding-block: 11px; font-size: var(--mw-font-meta); color: var(--mw-blue); cursor: pointer; }
.info { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px var(--mw-pair-gap); min-width: 0; }
.ticket { padding-block: 8px; border-bottom: 1px solid var(--mw-line); }
.star { color: #dc2626; margin-left: 3px; }
.mw-field-row small { grid-column: 2; }
.scope { display: flex; flex-wrap: wrap; column-gap: 16px; }
.scope label { display: inline-flex; align-items: center; min-height: 44px; }
.scope label:has(:disabled) { color: var(--mw-muted); }
.scope input { width: 16px; height: 16px; margin-right: 5px; accent-color: var(--mw-blue); }
.fixed-group { padding: 12px; border-radius: 12px; background: var(--mw-bg); }
.hint { margin: 5px 0 0 calc(var(--mw-label-width) + var(--mw-kv-gap)); }
small.hint { display: block; }
@media (max-width: 379px) {
  .scope label span { display: none; }
}
.single-ticket strong { font-size: var(--mw-font-title); font-weight: 600; }
small, p[role="alert"] { font-size: var(--mw-font-meta); font-weight: 400; }
small { color: var(--mw-muted); }
small[role="alert"], p[role="alert"], .danger { color: #c5303f; }
.actions { display: grid; flex: none; grid-template-columns: 1fr 1.8fr; gap: 10px; padding: 8px 12px; border-top: 1px solid var(--mw-line); }
.actions button { min-height: 48px; border-radius: 12px; padding-inline: 6px; }
.reselect { grid-column: 1 / -1; }
</style>
