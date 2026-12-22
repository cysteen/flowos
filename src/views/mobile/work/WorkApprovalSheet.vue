<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { RightOutlined } from '@ant-design/icons-vue';
import { isForceCloseApproval, useMobileApprovals, type Approval, type ApprovalDecision } from './mobileApprovals';
import { maskText } from './model';
import WorkProcessText from './WorkProcessText.vue';
import WorkSheet from './WorkSheet.vue';

const props = defineProps<{
  approval: Approval;
  scope: 'todo' | 'done' | 'mine' | 'team' | 'cc';
  confirmExemption?: boolean;
}>();
const emit = defineEmits<{ close: []; ticket: [] }>();
const store = useMobileApprovals();
const action = ref<ApprovalDecision | undefined>(props.confirmExemption && allowed(props.approval, '免审') ? '免审' : undefined);
const opinion = ref('');
const editor = ref<HTMLElement>();
const error = ref('');
const discarding = ref(false);
const submitting = ref(false);
const title = computed(() => discarding.value ? '放弃填写？' : action.value ? '确认' + action.value : '审批详情');

// 同一申请可能也在团队、抄送列表中，操作权要同时核对当前入口和最新记录。
function allowed(row: Approval | undefined, decision: ApprovalDecision) {
  if (!row || row.status !== '审批中') return false;
  if (decision === '撤回') return props.scope === 'mine' && store.canWithdraw(row);
  return props.scope === 'todo' && store.canReview(row, decision);
}

async function start(decision: ApprovalDecision) {
  if (submitting.value || action.value || !allowed(props.approval, decision)) return;
  if (decision === '驳回' && !isForceCloseApproval(props.approval)) {
    submit(decision);
    return;
  }
  action.value = decision;
  if (decision === '驳回') {
    await nextTick();
    editor.value?.querySelector('textarea')?.focus();
  }
}

function back() {
  discarding.value = false;
  action.value = undefined;
  opinion.value = error.value = '';
}
async function cancel() {
  if (discarding.value) {
    discarding.value = false;
    await nextTick();
    editor.value?.querySelector('textarea')?.focus();
  } else if (!action.value || props.confirmExemption) emit('close');
  else if (opinion.value.trim()) discarding.value = true;
  else back();
}

function submit(decision: ApprovalDecision | undefined) {
  if (!decision || submitting.value || discarding.value) return;
  const id = props.approval.id;
  const current = store.rows.find(row => row.id === id);
  if (!current || !allowed(current, decision)) {
    error.value = '申请状态已变化，请返回详情核对。';
    return;
  }
  const text = opinion.value.trim();
  if (decision === '驳回' && isForceCloseApproval(current) && !text) {
    error.value = '请填写驳回理由';
    editor.value?.querySelector('textarea')?.focus();
    return;
  }
  submitting.value = true;
  if (store.decide(id, decision, text || undefined)) emit('close');
  else {
    submitting.value = false;
    error.value = '未能提交，请返回详情核对审批状态。';
  }
}
</script>

<template>
  <WorkSheet :title="title" :protect-close="!!action" @close="cancel">
    <p v-if="discarding">返回详情后，已填写的驳回理由将丢失。</p>
    <div v-else class="content" :data-status="approval.status">
      <header>
        <div class="title-line">
          <h3><span class="type">{{ approval.type }}</span>{{ maskText(approval.title) }}</h3>
          <span class="status">{{ approval.status }}</span>
        </div>
        <div class="meta">
          <span><small>申请单号</small>{{ approval.id }}</span>
          <span><small>申请人</small>{{ maskText(approval.applicant) }}</span>
        </div>
      </header>

      <template v-if="action">
        <p v-if="action === '免审'" class="question">确认免审此申请？审批将记为已通过，来源工单将强制结案。</p>
        <p v-else class="question">确认{{ action }}此申请？</p>
        <div v-if="action === '驳回'" ref="editor" class="editor">
          <WorkProcessText
            label="驳回理由" name="opinion" required :value="opinion" :limit="500" :error="error"
            placeholder="请说明驳回原因" @change="opinion = $event; error = ''"
          />
        </div>
        <p v-else-if="error" class="error" role="alert">{{ error }}</p>
      </template>
      <template v-else>
        <button v-if="approval.canViewTicket && approval.no" type="button" class="source link" @click="emit('ticket')">
          <span>来源工单</span><span>{{ approval.no }}</span><RightOutlined aria-hidden="true" />
        </button>
        <p v-else class="source"><span>来源工单</span><span>{{ approval.no || '—' }}</span></p>
        <section>
          <h4 class="mw-section-title">申请理由</h4>
          <p class="text reason">{{ maskText(approval.reason) || '未填写' }}</p>
        </section>
        <section>
          <h4 class="mw-section-title">审批进度</h4>
          <ol>
            <li>
              <strong>提交申请</strong>
              <time>{{ approval.time }}</time>
            </li>
            <li>
              <strong>{{ approval.node }}<template v-if="approval.actor"> · {{ maskText(approval.actor) }}</template></strong>
              <time v-if="approval.handledAt">{{ approval.handledAt }}</time>
              <dl>
                <dt>审批组</dt><dd>{{ maskText(approval.group) || '—' }}</dd>
                <template v-if="approval.decision === '免审'">
                  <dt>审批方式</dt><dd>免审</dd>
                </template>
                <template v-else-if="approval.status !== '已驳回' || approval.opinion">
                  <dt>{{ approval.status === '已驳回' ? '驳回理由' : '审批意见' }}</dt>
                  <dd class="text">{{ maskText(approval.opinion || '') || '暂无' }}</dd>
                </template>
              </dl>
            </li>
          </ol>
        </section>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
      </template>
    </div>

    <template #footer>
      <div v-if="discarding" class="actions confirm">
        <button type="button" class="mw-secondary danger" @click="back">放弃填写</button>
        <button type="button" class="mw-primary" @click="cancel">继续填写</button>
      </div>
      <div v-else-if="action" class="actions confirm">
        <button type="button" class="mw-secondary" @click="cancel">取消</button>
        <button
          type="button" class="mw-primary" :class="{ danger: action === '驳回' || action === '撤回' }"
          :disabled="submitting" @click="submit(action)"
        >确认{{ action }}</button>
      </div>
      <div v-else-if="allowed(approval, '通过')" class="actions">
        <button v-if="allowed(approval, '免审')" type="button" class="mw-secondary" :disabled="submitting" @click="start('免审')">免审</button>
        <button type="button" class="mw-secondary danger" :disabled="submitting" @click="start('驳回')">驳回</button>
        <button type="button" class="mw-primary" :disabled="submitting" @click="start('通过')">通过</button>
      </div>
      <div v-else-if="allowed(approval, '撤回')" class="actions">
        <button type="button" class="mw-secondary" @click="start('撤回')">撤回申请</button>
      </div>
    </template>
  </WorkSheet>
</template>

<style scoped>
.content {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  font-size: var(--mw-font-body);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
  --tone: #d97706;
  --tint: #fff7e8;
}
[data-status="已通过"] { --tone: #07845e; --tint: #eaf9f3; }
[data-status="已驳回"] { --tone: #dc2626; --tint: #fff1f0; }
[data-status="已撤回"] { --tone: var(--mw-muted); --tint: #f3f4f6; }
.title-line { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 8px; }
h3 { font-size: var(--mw-font-title); line-height: 24px; font-weight: 600; text-wrap: balance; }
.type, .status {
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
  border-radius: 5px;
  font-size: var(--mw-font-meta);
  line-height: 20px;
  font-weight: 600;
}
.type { margin-right: 6px; vertical-align: 1px; background: #edf4ff; color: #1a65dd; }
.status { margin-top: 2px; gap: 4px; white-space: nowrap; color: var(--tone); background: var(--tint); }
.status::before { content: ''; width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
.meta { display: flex; flex-wrap: wrap; gap: 2px 16px; margin-top: 5px; color: #485972; }
.meta small { margin-right: 6px; font-size: var(--mw-font-meta); color: var(--mw-muted); }
.source {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--mw-bg);
  color: #485972;
  text-align: left;
}
.source > :first-child { flex: none; font-size: var(--mw-font-meta); color: var(--mw-muted); }
.source > :nth-child(2) { min-width: 0; overflow-wrap: anywhere; }
.link {
  min-height: 44px;
  color: var(--mw-blue);
  background: #f2f7ff;
  font-weight: 500;
}
.link .anticon { margin-left: auto; flex: none; font-size: 12px; }
.link:active { background: #e4efff; }
.text { white-space: pre-wrap; color: #354761; }
.reason { margin-top: 5px; line-height: 1.55; }
ol { list-style: none; margin-top: 8px; }
li {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: 3px 8px;
  padding-left: 18px;
}
li:first-child { padding-bottom: 10px; --tone: var(--mw-blue); }
li:first-child::after {
  content: '';
  position: absolute;
  inset: 14px auto -6px 5px;
  border-left: 1px solid #cbd9eb;
}
li::before {
  content: '';
  position: absolute;
  top: 6px;
  left: 1px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--tone);
}
li strong { font-weight: 600; }
time { color: var(--mw-muted); font-size: var(--mw-font-meta); }
dl { width: 100%; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 3px 10px; }
dt { color: var(--mw-muted); font-size: var(--mw-font-meta); }
dd, .question { color: #354761; }
.editor { min-width: 0; }
.editor :deep(.fullscreen) { margin-block: -4px; }
.editor :deep(textarea[aria-invalid="true"]) { border-color: #e68089; }
.error { color: #c5303f; }
.actions {
  flex: none;
  display: flex;
  gap: 10px;
  padding: 8px 12px;
  background: white;
  box-shadow: 0 -1px rgb(32 60 105 / 6%), 0 -5px 20px rgb(41 71 121 / 4%);
}
.actions button { flex: 1; min-height: 48px; padding-inline: 6px; border-radius: 12px; font-size: var(--mw-font-compact); }
.actions .mw-primary, .actions button:only-child { font-size: var(--mw-font-title); }
.confirm .mw-primary { flex: 1.8; }
.mw-secondary.danger { color: #cf3030; background: #fff1f1; }
.mw-primary.danger { background: #dc2626; }
.actions button:active { opacity: .82; }
@media (max-width: 359px) {
  .actions { gap: 6px; }
  .source { gap: 6px; padding-inline: 8px; }
}
</style>
