<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue';
import { PlusOutlined } from '@ant-design/icons-vue';
import { handlerGroupOf, POOL_GROUPS } from '@/views/tickets/types/ticket';
import type { ProcessFormDraft } from '@/views/tickets/types/operation';
import { flowError, type FlowAction, type FlowInput } from './mobileFlow';
import { maskPhone, maskText, useMobileWork, type MobileTicket } from './model';
import WorkSheet from './WorkSheet.vue';
import WorkFlowSelect from './WorkFlowSelect.vue';
import WorkProcessText from './WorkProcessText.vue';

const props = defineProps<{ ticket: MobileTicket; action: FlowAction; form: ProcessFormDraft; group: string }>();
const emit = defineEmits<{ close: []; submit: [input: FlowInput]; edit: [] }>();
const formId = useId();
const work = useMobileWork();

// PC opActions 同时加载登录、审批与派单模块。这里只保留通用工单的静态选项。
const reasons: Partial<Record<FlowAction, { label: string; options: string[] }>> = {
  申请挂起: { label: '挂起原因', options: ['故障', '资源错误', '资源缺失/更新', '不可抗力因素', '外部投诉/举报', '其他'] },
  解除挂起: { label: '解除原因', options: ['客户已反馈', '问题已解决', '备件已到货', '产研已修复', '退费已到账', '其他'] },
  关闭工单: { label: '关闭原因', options: ['问题已解决', '客户放弃处理', '问题无法复现', '重复工单', '无效工单', '超出服务范围', '其他'] },
  强结: { label: '强结原因', options: ['客户失联', '客户主动放弃', '诉求超出处理能力', '重复/无效工单'] },
};
const approvers = ['班组长 · 王经理', '客服主管 · 张总监'];
const leaders: Record<string, string> = {
  受理一组: '王组长、李组长、张组长', 受理二组: '林组长、陈组长', 硬件缺陷组: '杨帆',
  教育支持组: '吴昊', 技术支持组: '杨帆', 一线客服组: '王芳', 二线技术支持组: '李强',
};
const approvalById: Record<string, string> = {
  line1: '受理一组', line2: '受理二组', 'cs-1': '受理一组', 'cs-2': '受理二组', hardware: '硬件缺陷组', edu: '教育支持组', tech: '技术支持组',
};
const approvalLabel = (name: string) => leaders[name] ? name + '（' + leaders[name] + '）' : name;
const homeApproval = computed(() => {
  const { groupNames, groupId, lastHandler } = props.ticket;
  return approvalLabel(groupNames?.[0] || approvalById[groupId ?? ''] || handlerGroupOf(lastHandler)?.label || '受理一组');
});
const approvalGroups = computed(() => [...new Set([homeApproval.value, ...Object.values(approvalById).map(approvalLabel)])]);
const feishu = '飞书项目 · 产研反馈单';
const tech = '技术支持组';
const channels = [feishu, tech, 'RDM 产研系统', 'TPD 技术问题单'];
const targets: Record<string, string[]> = {
  [feishu]: ['软件问题', '硬件问题', '效果问题', '其他问题'],
  'RDM 产研系统': ['RDM 硬件缺陷组', 'RDM 软件缺陷组'],
  'TPD 技术问题单': ['TPD 受理组', 'TPD 跟进组'],
};
const helpers: Record<string, string[]> = {
  line2: ['王坐席', '林坐席', '王组长'], hardware: ['陈坐席', '李四', '王组长', '秦督导'],
  line1: ['刘一线'], general: ['林坐席', '徐璐', '刘洋', '王组长', '吴投诉'], tech: ['陈技支', '周技支'],
  edu: ['何教支', '王组长', '吴投诉'],
};
const homeGroup = computed(() => POOL_GROUPS.find(g => g.label === props.ticket.groupNames?.[0])
  ?? POOL_GROUPS.find(g => g.id === props.ticket.groupId) ?? handlerGroupOf(props.ticket.assignee));
const groups = computed(() => POOL_GROUPS.filter(g => g.id !== homeGroup.value?.id && helpers[g.id]));
const destinations = computed(() => ['咨询', '建议', '商机'].filter(item => item !== props.ticket.type));
const closed = computed(() => props.ticket.feishuSync === 'closed');
const modeOptions: Partial<Record<FlowAction, string[]>> = {
  升级: ['到技术支持组池', '指定技术支持'], 调剂: ['到人', '到池'], 委派: ['委派到人', '委派到组'],
};
const titles: Partial<Record<FlowAction, string>> = { 升级: '升级工单', 申请挂起: '挂起工单', 委派: '委派协办' };
const buttons: Partial<Record<FlowAction, string>> = {
  调剂: '确定',
  申请挂起: '提交挂起申请', 解除挂起: '确认解除', 撤销委派: '确认撤销', 强结: '提交强结审批', 关闭工单: '提交关闭审核',
};
const tips: Partial<Record<FlowAction, string>> = {
  下送: '确认问题已解决？下送将保存处理内容，工单进入调研中，解决时效停表。',
  申请挂起: '提交时保存处理内容，审批通过后挂起。申请和挂起期间继续计时。',
  解除挂起: '解除后工单恢复处理，挂起期间的时长计入工单时效。',
  委派: '主责仍由你承担。各项任务独立办理，全部完成后可继续下送。',
  撤销委派: '确认撤销以下协办任务？撤销后工单将恢复为处理中。',
  催办: '将催办以下未完成的任务。仅模拟提醒，不会发出真实通知。',
  关闭工单: '审核期间暂停解决计时，审核通过后工单将关闭。',
  强结: '审批期间暂停解决计时，审批通过后工单将强制结案。',
  转单: '确认后将在演示工单池生成关联新单，原单锁定并停止计时。',
};

let taskId = 0;
function task() { return { id: ++taskId, target: '', person: '', note: '' }; }
function initial() {
  const channel = closed.value ? tech : feishu;
  return {
    second: false, channel, category: targets[feishu][0], person: '', pool: '', reason: '', note: '',
    target: props.action === '转单' && destinations.value.includes('咨询') ? '咨询' : '',
    approver: props.action === '强结' ? approvers[0] : homeApproval.value,
    people: [task()], groups: [task()],
  };
}
const data = ref(initial());
const toFeishu = computed(() => props.action === '升级' && data.value.channel === feishu);
const title = computed(() => toFeishu.value ? '升级到飞书项目' : titles[props.action] || props.action);
const confirmText = computed(() => toFeishu.value ? '确认升级飞书项目' : buttons[props.action] || '确认' + props.action);
const reasonField = computed(() => reasons[props.action]);
const mode = computed(() => props.action === '升级' && data.value.channel !== tech ? undefined : modeOptions[props.action]);
const rows = computed(() => data.value.second ? data.value.groups : data.value.people);
const pendingTasks = computed(() => {
  if (props.action !== '催办' && props.action !== '撤销委派') return [];
  return (props.ticket.mobileTasks ?? []).map(({ target, person, note }) => {
    // 历史任务也可能来自当前不可选的组，如演示样例的课程组。
    const group = target.endsWith('组') || POOL_GROUPS.some(g => g.label === target);
    const allMembers = props.action === '催办' && group && !person;
    return { recipient: [target, person].filter(Boolean).join(' · ') + (allMembers ? '全体成员' : ''), note: maskText(note) };
  });
});
const candidates = computed(() => data.value.second ? groups.value.map(g => g.label) : helpers.line2);
const limit = computed(() => Math.min(candidates.value.length, 5));
const membersOf = (name: string) => helpers[groups.value.find(g => g.label === name)?.id ?? ''] ?? [];
const noteLabel = computed(() => {
  switch (props.action) {
    case '升级': return '升级说明';
    case '调剂': return '调剂原因';
    case '转单': return '转单原因';
    case '申请挂起': case '解除挂起': return '详细说明';
    case '关闭工单': return '备注';
    case '强结': return '补充说明';
  }
});
const placeholders: Partial<Record<FlowAction, string>> = {
  申请挂起: '请补充说明', 解除挂起: '请描述解除原因和后续处理计划', 关闭工单: '请补充关闭说明，供审核人判断',
  强结: '请补充强结说明', 调剂: '请输入调剂原因', 转单: '请说明转单原因和交接事项',
};
const tip = computed(() => {
  if (props.action === '撤回') return '确认撤回' + (props.ticket.reviewReason || '下送') + '？工单将回到原处理节点。';
  if (props.action === '调剂') return data.value.second ? '工单将回到所选工单池，等待重新分配。' : '工单将交给所选处理人继续办理。';
  if (props.action !== '升级') return tips[props.action];
  if (data.value.channel === tech) return '由三线技术支持接手处理，你仍是工单主责人。';
  return toFeishu.value ? '模拟创建飞书项目「客户反馈单」，自动带入本单标题、产品和优先级。' : '模拟提交至产研系统，工单仍由你跟进。';
});

function payload(): FlowInput {
  const { action } = props;
  const { second, channel, person, category, target, reason, note, approver } = data.value;
  const text = note.trim();
  switch (action) {
    case '调剂': return { action, target: props.group, person: second ? '' : person, reason: text };
    case '升级':
      if (channel === feishu) return { action, channel, category, reason: text };
      if (channel === tech) return { action, channel, target: second ? '指定技术支持' : '到技术支持组池', person: second ? person : '', reason: text };
      return { action, channel, target, reason: text };
    // FlowInput 只提供一个原因字段。选定原因后才合并说明，避免用备注代替必选原因。
    case '申请挂起': case '关闭工单': case '强结': case '解除挂起':
      return { action, reason: reason && text ? reason + '，' + text : reason, ...(action !== '解除挂起' && { approver }) };
    case '转单': return { action, target, reason: text };
    case '委派': return { action, tasks: rows.value.map(t => ({
      target: t.target, ...(second && t.person && { person: t.person }), note: t.note.trim(),
    })) };
    default: return { action };
  }
}

const editor = ref<HTMLFormElement>();
const resumeButton = ref<HTMLButtonElement>();
const capWarning = ref<{ person: string; inTransit: number; cap: number }>();
function personLabel(person: string) {
  const over = work.overCapOf(person);
  return over ? `${person} · 在途 ${over.inTransit} / 上限 ${over.cap}` : person;
}
const discarding = ref(false);
const submitting = ref(false);
const error = ref('');
const invalid = ref('');
const fieldError = (name: string) => invalid.value === name ? error.value : '';
const snapshot = ref(JSON.stringify(data.value));
const dirty = computed(() => JSON.stringify(data.value) !== snapshot.value);
const formIssue = computed(() => {
  const { action, ticket, form } = props;
  if (action === '下送') {
    return flowError(ticket, form, { action }, work.profile);
  }
  if (action === '申请挂起') {
    const missing = [!form.serviceType.trim() && '服务类型', !form.serviceMethod.trim() && '服务方式'].filter(Boolean);
    if (missing.length) return '申请挂起前，请先补全' + missing.join('和') + '。';
  }
  return '';
});
watch([() => props.ticket.no, () => props.action], () => {
  data.value = initial();
  snapshot.value = JSON.stringify(data.value);
  lastField = '';
  discarding.value = submitting.value = false;
});
watch(() => data.value.channel, channel => {
  if (channel !== tech && channel !== feishu) data.value.target = targets[channel][0];
});
watch(data, () => {
  error.value = invalid.value = '';
  capWarning.value = undefined;
}, { deep: true });

function focusField(name: string) {
  const field = editor.value?.elements.namedItem(name)
    ?? editor.value?.querySelector('[aria-pressed="true"], button[name]:enabled, textarea');
  if (!(field instanceof HTMLElement)) return;
  field.focus({ preventScroll: true });
  (field.closest('label') ?? field).scrollIntoView({ block: 'nearest' });
}

async function addTask() {
  if (rows.value.length >= limit.value) return;
  rows.value.push(task());
  await nextTick();
  focusField('task' + (rows.value.length - 1));
}

let lastField = '';
function rememberField(event: FocusEvent) {
  const el = event.target;
  if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLButtonElement && el.name)) lastField = el.name;
}
async function close() {
  if (capWarning.value || discarding.value) {
    capWarning.value = undefined;
    discarding.value = false;
    await nextTick();
    focusField(lastField);
  } else if (dirty.value) {
    discarding.value = true;
    await nextTick();
    resumeButton.value?.focus();
  } else emit('close');
}

async function submit(confirmCap = false) {
  if (discarding.value || submitting.value) return;
  if (formIssue.value) return emit('edit');
  const input = payload();
  const warning = capWarning.value;
  capWarning.value = undefined;
  // 到人未选处理人时，不能让空 person 被数据层当成退池。
  const missing = Array.from(editor.value?.querySelectorAll<HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement>('[required], [data-required]') ?? [])
    .find(field => !field.value.trim());
  const transferField = props.action === '调剂' && (data.value.second ? !data.value.pool && 'pool' : !data.value.person && 'person');
  const message = transferField ? (transferField === 'pool' ? '请选择目标池' : '请选择处理人') : flowError(props.ticket, props.form, input, work.profile);
  if (missing || message) {
    invalid.value = transferField || missing?.name || '';
    error.value = message || '请补全必填项';
    await nextTick();
    if (invalid.value) focusField(invalid.value);
    else editor.value?.querySelector('[role="alert"]')?.scrollIntoView({ block: 'nearest' });
    return;
  }
  // 只有本次指定人仍与刚核对的负载一致，才向 store 传递确认标志。
  if (input.person && (input.action === '调剂' || input.action === '升级')) {
    const over = work.overCapOf(input.person);
    if (over) {
      if (!confirmCap || warning?.person !== input.person || warning.inTransit !== over.inTransit || warning.cap !== over.cap) {
        capWarning.value = { person: input.person, ...over };
        await nextTick();
        resumeButton.value?.focus();
        return;
      }
      input.overCapConfirmed = true;
    }
  }
  submitting.value = true;
  emit('submit', input);
  await nextTick();
  submitting.value = false;
}
</script>

<template>
  <WorkSheet :title="capWarning ? '确认超额指派' : discarding ? '放弃填写？' : title" :protect-close="dirty" @close="close">
    <div v-if="capWarning" class="flow">
      <div class="summary">
        <div class="info">
          <span class="mw-value">{{ capWarning.person }}</span>
          <span class="mw-pair"><span class="mw-key">在途</span><span class="mw-value">{{ capWarning.inTransit }}</span></span>
          <span class="mw-pair"><span class="mw-key">上限</span><span class="mw-value">{{ capWarning.cap }}</span></span>
        </div>
        <p>{{ action }}后将记超额指派，确定{{ action }}？</p>
      </div>
      <div class="buttons">
        <button ref="resumeButton" type="button" class="mw-secondary" @click="close">取消</button>
        <button type="button" class="mw-primary" :disabled="submitting" @click="submit(true)">确定{{ action }}</button>
      </div>
    </div>
    <div v-else-if="discarding" class="flow">
      <p>退出后，本次{{ action }}填写的内容将丢失。</p>
      <div class="buttons">
        <button type="button" class="mw-secondary discard" @click="emit('close')">放弃填写</button>
        <button ref="resumeButton" type="button" class="mw-primary" @click="close">继续编辑</button>
      </div>
    </div>

    <form v-show="!discarding && !capWarning" :id="formId" ref="editor" class="flow" novalidate @submit.prevent="submit()" @focusin="rememberField">
      <div class="summary">
        <div class="info">
          <span class="mw-meta-value">{{ ticket.no }}</span>
          <span v-if="action === '调剂'" class="mw-value">{{ group }}</span>
        </div>
        <strong>{{ maskText(ticket.title) }}</strong>
        <div v-if="toFeishu" class="info">
          <span class="mw-value">{{ maskText(ticket.product) }}</span>
          <span class="mw-value">{{ ticket.priority }}</span>
        </div>
        <template v-if="action === '转单'">
          <div class="info">
            <span class="mw-value">{{ ticket.type }}</span>
            <span class="mw-customer">{{ maskText(ticket.customer) }}</span>
            <span class="mw-value">{{ maskPhone(ticket.customerPhone) }}</span>
          </div>
          <details>
            <summary>查看新单带入信息</summary>
            <div class="facts">
              <span class="mw-key">产品</span><p class="mw-value">{{ maskText(ticket.product) }}</p>
              <span class="mw-key">优先级</span><p class="mw-value">{{ ticket.priority }}</p>
              <span class="mw-key">来源</span><p class="mw-value">{{ ticket.ticketSource || ticket.channel }}</p>
              <template v-if="ticket.problemL1">
                <span class="mw-key">问题分类</span>
                <p class="mw-value">{{ [ticket.problemL1, ticket.problemL2, ticket.problemL3].filter(Boolean).join(' / ') }}</p>
              </template>
              <template v-if="ticket.problemDesc">
                <span class="mw-key">问题描述</span><p class="mw-value">{{ maskText(ticket.problemDesc) }}</p>
              </template>
            </div>
          </details>
        </template>
        <div v-if="action === '解除挂起' && (ticket.suspendedAt || ticket.mobileApproval?.action === '申请挂起')" class="facts">
          <template v-if="ticket.mobileApproval?.action === '申请挂起'">
            <span class="mw-key">挂起原因</span><p class="mw-value">{{ maskText(ticket.mobileApproval.reason) }}</p>
          </template>
          <template v-if="ticket.suspendedAt">
            <span class="mw-key">挂起时间</span><time class="mw-meta-value">{{ ticket.suspendedAt }}</time>
          </template>
          <template v-if="ticket.suspendedByMe">
            <span class="mw-key">操作人</span><p class="mw-value">{{ work.name }}</p>
          </template>
        </div>
      </div>
      <p v-if="formIssue" role="alert">{{ formIssue }}</p>
      <template v-else>
        <p v-if="tip" class="tip">{{ tip }}</p>
        <section v-if="pendingTasks.length" class="pending">
          <div class="task-head">
            <strong>{{ action === '催办' ? '催办对象' : '撤销范围' }}</strong><small>{{ pendingTasks.length }} 项任务</small>
          </div>
          <div v-for="(item, i) in pendingTasks" :key="i" class="recipient">
            <span class="mw-value">{{ i + 1 }}. {{ item.recipient }}</span>
            <p>{{ item.note }}</p>
          </div>
        </section>
        <WorkFlowSelect
          v-if="action === '升级'" v-model="data.channel" name="channel" label="升级通道"
          :options="channels" :disabled="closed ? [feishu] : []" :error="fieldError('channel')"
        />
        <div v-if="mode" class="mw-field-row" role="group" :aria-label="action + '方式'">
          <span>{{ action }}方式</span>
          <div class="switch">
            <button
              v-for="(text, i) in mode" :key="text" type="button"
              :aria-pressed="data.second === !!i" @click="data.second = !!i"
            >{{ text }}</button>
          </div>
        </div>
        <template v-if="action === '升级'">
          <WorkFlowSelect
            v-if="data.channel === feishu" v-model="data.category" name="category" label="问题反馈分类"
            :options="targets[feishu]" :error="fieldError('category')"
          />
          <WorkFlowSelect
            v-else-if="data.channel !== tech" v-model="data.target" name="target" label="目标组别"
            :options="targets[data.channel]" :error="fieldError('target')" searchable
          />
          <WorkFlowSelect
            v-else-if="data.second" v-model="data.person" name="person" label="技术支持"
            :options="helpers.tech" :option-label="personLabel" :error="fieldError('person')" searchable
          />
        </template>
        <template v-else-if="action === '调剂'">
          <WorkFlowSelect
            v-if="data.second" v-model="data.pool" name="pool" label="目标池"
            :options="[group + '池']" :error="fieldError('pool')"
          />
          <WorkFlowSelect
            v-else v-model="data.person" name="person" label="处理人"
            :options="['王坐席']" :option-label="personLabel" :error="fieldError('person')" searchable
          />
        </template>
        <template v-else-if="reasonField">
          <WorkFlowSelect
            v-model="data.reason" name="reason" :label="reasonField.label"
            :options="reasonField.options" :error="fieldError('reason')"
          />
          <div v-if="action === '申请挂起'" class="facts">
            <span class="mw-key">审批人</span><p class="mw-value">{{ data.approver }}</p>
            <span class="mw-key">服务信息</span><p class="mw-value">{{ form.serviceType }} · {{ form.serviceMethod }}</p>
          </div>
          <WorkFlowSelect
            v-else-if="action === '强结' || action === '关闭工单'" v-model="data.approver" name="approver"
            :label="action === '强结' ? '审批人' : '审核组'" :error="fieldError('approver')"
            :options="action === '强结' ? approvers : approvalGroups"
          />
        </template>
        <WorkFlowSelect
          v-else-if="action === '转单'" v-model="data.target" name="target" label="转入工单类型"
          :options="destinations" :error="fieldError('target')"
        />
        <template v-else-if="action === '委派'">
          <div class="task-head">
            <strong>委派任务</strong><small aria-live="polite">已添加 {{ rows.length }}/5 条</small>
          </div>
          <section v-for="(row, i) in rows" :key="row.id" class="task" :aria-label="'任务 ' + (i + 1)">
            <div v-if="rows.length > 1" class="task-head">
              <strong>任务 {{ i + 1 }}</strong>
              <button type="button" :aria-label="'删除任务 ' + (i + 1)" @click="rows.splice(i, 1)">删除</button>
            </div>
            <WorkFlowSelect
              v-model="row.target" :name="'task' + i" :label="data.second ? '协助办理组' : '协办人'"
              :options="candidates" :disabled="rows.filter(t => t.id !== row.id).map(t => t.target)"
              :error="fieldError('task' + i)" searchable @update:model-value="row.person = ''"
            />
            <WorkFlowSelect
              v-if="data.second" v-model="row.person" :name="'person' + i" searchable
              label="协助办理人" :options="membersOf(row.target)" optional
              :placeholder="row.target ? '不选则由组内认领' : '请先选择协助办理组'"
            />
            <WorkProcessText
              label="任务说明" :value="row.note" :name="'note' + i" required :limit="500"
              :placeholder="data.second ? '请填写该组的任务说明' : '请填写该人的任务说明'"
              :error="fieldError('note' + i)" @change="row.note = $event"
            />
          </section>
          <button v-if="rows.length < limit" type="button" class="add" @click="addTask">
            <PlusOutlined />添加委派任务
          </button>
          <small v-else-if="limit < 5">已添加全部可选{{ data.second ? '协助办理组' : '协办人' }}</small>
        </template>
        <WorkProcessText
          v-if="noteLabel" :label="noteLabel" :value="data.note" name="note"
          optional :limit="action === '调剂' ? 200 : undefined"
          :placeholder="toFeishu ? '补充给产研的说明，如复现步骤、影响范围…' : placeholders[action] || '请填写' + noteLabel"
          :error="fieldError('note')" @change="data.note = $event"
        />
        <p v-if="error && !invalid" role="alert">{{ error }}</p>
      </template>
    </form>
    <template v-if="!discarding && !capWarning" #footer>
      <div class="buttons footer">
        <button type="button" class="mw-secondary" @click="close">取消</button>
        <button type="submit" :form="formId" class="mw-primary" :class="{ danger: action === '强结' }" :disabled="submitting">
          {{ formIssue ? '补录处理表单' : confirmText }}
        </button>
      </div>
    </template>
  </WorkSheet>
</template>

<style scoped>
.flow, .task { font-size: var(--mw-font-body); font-weight: 400; display: flex; flex-direction: column; gap: 14px; }
.flow > *, .task > * { min-width: 0; }
.summary { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; overflow-wrap: anywhere; }
.info { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px var(--mw-pair-gap); min-width: 0; }
summary { font-size: var(--mw-font-compact); color: var(--mw-blue); min-height: 44px; line-height: 44px; cursor: pointer; }
.facts { display: grid; grid-template-columns: max-content minmax(0, 1fr); align-items: baseline; gap: 6px var(--mw-kv-gap); padding: 10px 12px; background: #f5f8fd; border-radius: 12px; overflow-wrap: anywhere; }
.facts p { white-space: pre-wrap; }
strong { font-size: var(--mw-font-title); font-weight: 600; }
small, p[role="alert"] { font-size: var(--mw-font-meta); font-weight: 400; }
small { color: var(--mw-muted); }
.tip { color: #465771; line-height: 1.6; }
.task-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.switch { display: flex; gap: 4px; padding: 3px; background: var(--mw-bg); border-radius: 12px; }
.switch button { font-size: var(--mw-font-body); font-weight: 400; flex: 1; min-width: 44px; padding: 0 4px; min-height: 44px; text-wrap: balance; border-radius: 10px; color: #455772; }
.switch [aria-pressed="true"] {
  background: white;
  color: var(--mw-blue);
  box-shadow: 0 1px 4px rgb(23 49 90 / 12%);
}
.task { gap: 10px; }
.recipient { padding-block: 10px; }
.recipient + .recipient { border-top: 1px solid var(--mw-line); }
.recipient p { margin-top: 4px; color: #465771; white-space: pre-wrap; overflow-wrap: anywhere; }
.task + .task { padding-top: 8px; border-top: 1px solid var(--mw-line); }
.task-head button, .add { font-size: var(--mw-font-compact); font-weight: 400; min-width: 44px; min-height: 44px; }
.task-head button { color: #c5303f; }
.add { display: flex; align-items: center; justify-content: center; gap: 6px; color: var(--mw-blue); }
.add .anticon { font-size: 13px; }
[role="alert"], .discard { color: #c5303f; }
.buttons { display: grid; grid-template-columns: 1fr 1.8fr; gap: 10px; }
.buttons button { min-height: 48px; padding-inline: 6px; border-radius: 12px; }
.footer { flex: none; padding: 8px 12px; background: white; box-shadow: 0 -1px rgb(32 60 105 / 6%); }
.danger { background: #dc2626; }
</style>
