<script setup lang="ts">
import { computed } from 'vue';
import { DownOutlined, PlusOutlined } from '@ant-design/icons-vue';
import { riskLevelText } from '@/config/risk';
import type { Ticket } from '@/views/tickets/types/ticket';
import {
  BACKEND_PUSH_OPTIONS, COMPLAINT_MARK_BASE_OPTIONS, COMPLAINT_MARK_REGULATOR_OPTIONS,
  RISK_FLAG_OPTIONS, RISK_LEVEL_SELECT_OPTIONS, type ProcessFormDraft, type RiskFlag, type RiskLevel,
} from '@/views/tickets/types/operation';
import {
  COMPLAINT_L1_OPTIONS, COMPLAINT_L2_MAP, COMPLAINT_L3_MAP, COMPLAINED_ROLE_OPTIONS,
  EMPTY_COMPLAINT_CATEGORY_ROW, isComplaintCategoryComplete, needsComplainedRole,
  type ProcessComplaintCategoryRow,
} from '@/views/tickets/types/complaintCategoryTree';
import { confirmedRisk, type SendErrors } from './mobileProcess';
import WorkProcessSelect from './WorkProcessSelect.vue';
import WorkProcessText from './WorkProcessText.vue';
import WorkReadField from './WorkReadField.vue';

const props = defineProps<{ form: ProcessFormDraft; ticket: Ticket; readonly?: boolean; errors: SendErrors }>();
const emit = defineEmits<{ patch: [fields: Partial<ProcessFormDraft>] }>();
function patch(fields: Partial<ProcessFormDraft>) {
  if (!props.readonly) emit('patch', fields);
}

const channelSource = computed(() => ['内投渠道', '外投渠道'].includes(props.ticket.ticketSource ?? ''));
const marks = computed(() => channelSource.value
  ? [...COMPLAINT_MARK_BASE_OPTIONS, ...COMPLAINT_MARK_REGULATOR_OPTIONS] : COMPLAINT_MARK_BASE_OPTIONS);
const classified = computed(() => props.form.complaintMark && isComplaintCategoryComplete(props.form));
const hasReply = computed(() => props.form.complaintChannelReply.trim() && props.form.complaintChannelReconcile);
const grade = computed(() => confirmedRisk(props.ticket));
const riskFilled = computed(() => props.form.riskFlag === '有风险'
  ? props.form.riskLevel && props.form.riskDescription.trim() : props.form.riskFlag);

const rows = computed(() => props.form.complaintCategoryRows.length
  ? props.form.complaintCategoryRows : [EMPTY_COMPLAINT_CATEGORY_ROW]);
const needsRole = (row: ProcessComplaintCategoryRow) => needsComplainedRole(row.cat3);
function setRows(complaintCategoryRows: ProcessComplaintCategoryRow[]) {
  patch({ complaintCategoryRows, complainedRole: complaintCategoryRows.some(needsRole) ? props.form.complainedRole : [] });
}
function changeRow(index: number, field: keyof ProcessComplaintCategoryRow, value: string) {
  const next = rows.value.slice();
  const row = { ...next[index], [field]: value };
  if (field === 'cat1') row.cat2 = '';
  if (field !== 'cat3') row.cat3 = '';
  next[index] = row;
  setRows(next);
}
function toggleRole(role: string) {
  const roles = props.form.complainedRole;
  patch({ complainedRole: roles.includes(role) ? roles.filter(r => r !== role) : [...roles, role] });
}
function setChannel(index: number, complaintContent: string) {
  patch({ platformFollowups: props.form.platformFollowups.map((p, i) => i === index ? { ...p, complaintContent } : p) });
}
function setRisk(riskFlag: RiskFlag) {
  patch(riskFlag === '有风险' ? { riskFlag } :
    { riskFlag, riskLevel: '', riskDescription: '', riskDescriptionAttachments: [] });
}
</script>

<template>
  <details open>
    <summary>
      <h3 class="mw-section-title">投诉定性</h3>
      <small v-if="!readonly">{{ classified ? '已填齐' : '待填写' }}</small>
      <DownOutlined />
    </summary>
    <div class="group">
      <WorkProcessSelect
        :readonly="readonly" label="投诉标记" :options="marks" required :value="form.complaintMark"
        :missing="!!errors.complaintMark" @change="patch({ complaintMark: $event })"
      />
      <div v-for="(row, i) in rows" :key="i" class="group">
        <div v-if="rows.length > 1" class="row-title">
          分类 {{ i + 1 }}
          <button v-if="!readonly" type="button" :aria-label="'移除分类 ' + (i + 1)" @click="setRows(rows.filter((_, j) => j !== i))">移除</button>
        </div>
        <WorkProcessSelect
          :readonly="readonly" label="投诉分类一" :value="row.cat1" :options="COMPLAINT_L1_OPTIONS" required
          :missing="!!errors[`cat1-${i}`]"
          @change="changeRow(i, 'cat1', $event)"
        />
        <WorkProcessSelect
          :readonly="readonly" label="投诉分类二" :value="row.cat2" :options="COMPLAINT_L2_MAP[row.cat1] ?? []"
          required :missing="!!errors[`cat2-${i}`]" @change="changeRow(i, 'cat2', $event)"
        />
        <WorkProcessSelect
          v-if="COMPLAINT_L3_MAP[row.cat2]?.length" :readonly="readonly" label="投诉分类三"
          :value="row.cat3" :options="COMPLAINT_L3_MAP[row.cat2]" required
          :missing="!!errors[`cat3-${i}`]" @change="changeRow(i, 'cat3', $event)"
        />
      </div>
      <button v-if="!readonly" type="button" class="add" @click="setRows([...rows, { ...EMPTY_COMPLAINT_CATEGORY_ROW }])">
        <PlusOutlined /> 添加分类
      </button>
      <template v-if="rows.some(needsRole)">
        <WorkReadField v-if="readonly" label="被投诉角色" :value="form.complainedRole.join('、')" />
        <div v-else class="mw-field-row role-field" role="group" aria-label="被投诉角色" :aria-invalid="!!errors.complainedRole">
          <span>被投诉角色<b aria-hidden="true">*</b><small>（多选）</small></span>
          <div class="roles">
            <button
              v-for="role in COMPLAINED_ROLE_OPTIONS" :key="role" type="button"
              :aria-pressed="form.complainedRole.includes(role)" @click="toggleRole(role)"
            >{{ role }}</button>
          </div>
          <small v-if="errors.complainedRole" class="error">{{ errors.complainedRole }}</small>
        </div>
      </template>
      <WorkProcessSelect
        :readonly="readonly" label="需后端推动" :value="form.backendPush" :options="BACKEND_PUSH_OPTIONS" placeholder="请选择（选填）"
        @change="patch($event ? { backendPush: $event } : { backendPush: '', backendPushProgress: '', backendPushProgressAttachments: [] })"
      />
      <WorkProcessText
        v-if="form.backendPush" :readonly="readonly" label="需推动问题描述" :value="form.backendPushProgress"
        :files="form.backendPushProgressAttachments" @change="patch({ backendPushProgress: $event })"
        @files="patch({ backendPushProgressAttachments: $event })"
      />
      <WorkProcessText
        :readonly="readonly" label="投诉备注" :value="form.complaintNote" :files="form.complaintNoteAttachments"
        @change="patch({ complaintNote: $event })" @files="patch({ complaintNoteAttachments: $event })"
      />
    </div>
  </details>
  <details v-if="channelSource || form.platformFollowups.length" :open="readonly">
    <summary>
      <h3 class="mw-section-title">投诉渠道</h3>
      <small v-if="!readonly">{{ hasReply ? '已填齐' : '待填写' }}</small>
      <DownOutlined />
    </summary>
    <div v-if="form.platformFollowups.length" class="group">
      <div v-for="(item, i) in form.platformFollowups" :key="i" class="group">
        <WorkReadField label="投诉平台" :value="item.customPlatform || item.platform" />
        <WorkReadField v-if="item.complaintNo" label="投诉编号" :value="item.complaintNo" />
        <WorkProcessText :readonly="readonly" label="投诉内容" :value="item.complaintContent ?? ''" @change="setChannel(i, $event)" />
      </div>
      <WorkReadField v-if="readonly" label="平台回复结果" :value="form.complaintChannelReply" />
      <label v-else class="mw-field-row"><span>平台回复结果<b aria-hidden="true">*</b></span>
        <input class="mw-field-input"
          :value="form.complaintChannelReply" aria-required="true" :aria-invalid="!!errors.complaintChannelReply" placeholder="填写平台回复结果"
          @input="patch({ complaintChannelReply: ($event.target as HTMLInputElement).value })"
        />
        <small v-if="errors.complaintChannelReply" class="error">{{ errors.complaintChannelReply }}</small>
      </label>
      <WorkProcessSelect
        :readonly="readonly" label="平台和解" :value="form.complaintChannelReconcile" :options="['是', '否']" required
        :missing="!!errors.complaintChannelReconcile" @change="patch({ complaintChannelReconcile: $event as ProcessFormDraft['complaintChannelReconcile'] })"
      />
    </div>
    <WorkReadField v-else-if="readonly" label="投诉平台" />
    <p v-else>暂无投诉平台，请先在 PC 端补充工单信息。</p>
  </details>
  <details :open="readonly || form.riskFlag === '有风险'">
    <summary>
      <h3 class="mw-section-title">风险标记</h3>
      <small v-if="!readonly">{{ riskFilled ? form.riskFlag : '待填写' }}</small>
      <DownOutlined />
    </summary>
    <div class="group">
      <WorkReadField v-if="grade" label="当前工单风险等级" :value="riskLevelText(grade)" />
      <WorkReadField v-if="readonly" label="风险标记" :value="form.riskFlag" />
      <div v-else class="mw-field-row" role="group" aria-label="风险标记" :aria-invalid="!!errors.riskFlag">
        <span>风险标记<b aria-hidden="true">*</b></span>
        <div class="flags">
          <button
            v-for="flag in RISK_FLAG_OPTIONS" :key="flag" type="button"
            :aria-pressed="form.riskFlag === flag" @click="setRisk(flag)"
          >{{ flag }}</button>
        </div>
        <small v-if="errors.riskFlag" class="error">{{ errors.riskFlag }}</small>
      </div>
      <template v-if="form.riskFlag === '有风险'">
        <WorkProcessSelect
          :readonly="readonly" label="风险等级" :value="form.riskLevel" :options="RISK_LEVEL_SELECT_OPTIONS"
          required :missing="!!errors.riskLevel" @change="patch({ riskLevel: $event as RiskLevel | '' })"
        />
        <WorkProcessText
          :readonly="readonly" label="风险描述" required :missing="!!errors.riskDescription" :value="form.riskDescription"
          :files="readonly ? form.riskDescriptionAttachments : undefined"
          placeholder="描述风险点、影响范围与建议处置" @change="patch({ riskDescription: $event })"
        />
      </template>
    </div>
  </details>
</template>

<style scoped>
details { min-width: 0; border-top: 1px solid var(--mw-line); }
summary, .row-title { display: flex; align-items: center; min-height: 44px; gap: 8px; }
.row-title { font-size: var(--mw-font-title); font-weight: 600; }
summary { cursor: pointer; list-style: none; }
summary::-webkit-details-marker { display: none; }
/* 标题使用状态和箭头以外的空间，避免手机端按文字宽度取整后末字换行。 */
summary > .mw-section-title { flex: 1 0 auto; white-space: nowrap; }
summary > small, summary > .anticon { flex: none; white-space: nowrap; }
summary .anticon { color: var(--mw-muted); font-size: 12px; }
[open] > summary .anticon { transform: rotate(180deg); }
small, p { font-size: var(--mw-font-meta); font-weight: 400; color: var(--mw-muted); }
.row-title button { margin-left: auto; }
.row-title button, .add { font-size: var(--mw-font-compact); font-weight: 400; }
.add .anticon { font-size: 14px; }
summary:active, button:active { opacity: .65; }
.error, b { color: #c5303f; }
b { margin-left: 3px; font-size: var(--mw-font-meta); font-weight: 400; }
.mw-field-row > .mw-field-input { font-size: var(--mw-font-body); font-weight: 400; }
.mw-field-row > .error { grid-column: 2; }
input[aria-invalid="true"] { box-shadow: inset 0 0 0 1px #e68089; }
.group, .roles, .flags { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
details > .group, details > p { margin-top: 2px; }
.role-field { align-items: start; }
.role-field span small { display: block; }
.roles { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.flags { grid-template-columns: 3fr 4fr 3fr; gap: 4px; }
button { min-height: 44px; min-width: 44px; color: var(--mw-blue); }
.roles button, .flags button { font-size: var(--mw-font-body); font-weight: 400; background: var(--mw-bg); color: var(--mw-text); padding: 4px 2px; border-radius: 10px; }
button[aria-pressed="true"] { color: var(--mw-blue); background: #eaf2ff; }
.add { justify-self: start; margin-block: -4px; }
</style>
