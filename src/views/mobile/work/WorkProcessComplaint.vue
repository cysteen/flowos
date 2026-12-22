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
  EMPTY_COMPLAINT_CATEGORY_ROW, isComplaintCategoryComplete, isComplaintCategoryRowFieldsComplete, needsComplainedRole,
  type ProcessComplaintCategoryRow,
} from '@/views/tickets/types/complaintCategoryTree';
import { confirmedRisk } from './mobileProcess';
import { maskText } from './model';
import WorkProcessSelect from './WorkProcessSelect.vue';
import WorkProcessText from './WorkProcessText.vue';

const props = defineProps<{ form: ProcessFormDraft; ticket: Ticket }>();
const emit = defineEmits<{ patch: [fields: Partial<ProcessFormDraft>] }>();
function patch(fields: Partial<ProcessFormDraft>) { emit('patch', fields); }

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
const hasCategory = computed(() => rows.value.some(isComplaintCategoryRowFieldsComplete));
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
      <small>{{ classified ? '已填齐' : '待填写' }}</small>
      <DownOutlined />
    </summary>
    <div class="group">
      <WorkProcessSelect
        label="投诉标记" :options="marks" required :value="form.complaintMark"
        :missing="!form.complaintMark" @change="patch({ complaintMark: $event })"
      />
      <div v-for="(row, i) in rows" :key="i" class="group">
        <div v-if="rows.length > 1" class="row-title">
          分类 {{ i + 1 }}
          <button type="button" :aria-label="'移除分类 ' + (i + 1)" @click="setRows(rows.filter((_, j) => j !== i))">移除</button>
        </div>
        <div class="pair">
          <WorkProcessSelect
            label="投诉分类一" :value="row.cat1" :options="COMPLAINT_L1_OPTIONS" required
            :missing="!i && !row.cat1 && !hasCategory"
            @change="changeRow(i, 'cat1', $event)"
          />
          <WorkProcessSelect
            label="投诉分类二" :value="row.cat2" :options="COMPLAINT_L2_MAP[row.cat1] ?? []"
            required :missing="!!row.cat1 && !row.cat2" @change="changeRow(i, 'cat2', $event)"
          />
        </div>
        <WorkProcessSelect
          v-if="COMPLAINT_L3_MAP[row.cat2]?.length" label="投诉分类三"
          :value="row.cat3" :options="COMPLAINT_L3_MAP[row.cat2]" required
          :missing="!row.cat3" @change="changeRow(i, 'cat3', $event)"
        />
      </div>
      <button type="button" class="add" @click="setRows([...rows, { ...EMPTY_COMPLAINT_CATEGORY_ROW }])">
        <PlusOutlined /> 添加分类
      </button>
      <div v-if="rows.some(needsRole)" role="group" aria-label="被投诉角色">
        被投诉角色（多选）
        <div class="roles">
          <button
            v-for="role in COMPLAINED_ROLE_OPTIONS" :key="role" type="button"
            :aria-pressed="form.complainedRole.includes(role)" @click="toggleRole(role)"
          >{{ role }}</button>
        </div>
        <small v-if="!form.complainedRole.length" class="error">请至少选择一个被投诉角色</small>
      </div>
      <WorkProcessSelect
        label="需后端推动" :value="form.backendPush" :options="BACKEND_PUSH_OPTIONS" placeholder="请选择（选填）"
        @change="patch($event ? { backendPush: $event } : { backendPush: '', backendPushProgress: '', backendPushProgressAttachments: [] })"
      />
      <WorkProcessText
        v-if="form.backendPush" label="需推动问题描述" :value="form.backendPushProgress" :limit="500"
        :files="form.backendPushProgressAttachments" @change="patch({ backendPushProgress: $event })"
        @files="patch({ backendPushProgressAttachments: $event })"
      />
      <WorkProcessText
        label="投诉备注" :value="form.complaintNote" :limit="2000" :files="form.complaintNoteAttachments"
        @change="patch({ complaintNote: $event })" @files="patch({ complaintNoteAttachments: $event })"
      />
    </div>
  </details>
  <details v-if="channelSource || form.platformFollowups.length">
    <summary>
      <h3 class="mw-section-title">投诉渠道</h3>
      <small>{{ hasReply ? '已填齐' : '待填写' }}</small>
      <DownOutlined />
    </summary>
    <div v-if="form.platformFollowups.length" class="group">
      <div v-for="(item, i) in form.platformFollowups" :key="i">
        <strong>{{ maskText(item.customPlatform || item.platform) }}</strong>
        <small v-if="item.complaintNo"> · {{ maskText(item.complaintNo) }}</small>
        <WorkProcessText label="投诉内容" :value="item.complaintContent ?? ''" @change="setChannel(i, $event)" />
      </div>
      <label>平台回复结果
        <input
          :value="form.complaintChannelReply" aria-required="true" placeholder="填写平台回复结果"
          @input="patch({ complaintChannelReply: ($event.target as HTMLInputElement).value })"
        />
      </label>
      <WorkProcessSelect
        label="平台和解" :value="form.complaintChannelReconcile" :options="['是', '否']" required
        @change="patch({ complaintChannelReconcile: $event as ProcessFormDraft['complaintChannelReconcile'] })"
      />
      <small v-if="!hasReply" class="error">请填写平台回复结果并选择平台和解</small>
    </div>
    <p v-else>暂无投诉平台，请先在 PC 端补充工单信息。</p>
  </details>
  <details :open="form.riskFlag === '有风险'">
    <summary>
      <h3 class="mw-section-title">风险标记</h3>
      <small>{{ riskFilled ? form.riskFlag : '待填写' }}</small>
      <DownOutlined />
    </summary>
    <div class="group">
      <p v-if="grade">当前工单风险等级为{{ riskLevelText(grade) }}</p>
      <div class="flags" role="group" aria-label="风险标记">
        <button
          v-for="flag in RISK_FLAG_OPTIONS" :key="flag" type="button"
          :aria-pressed="form.riskFlag === flag" @click="setRisk(flag)"
        >{{ flag }}</button>
      </div>
      <template v-if="form.riskFlag === '有风险'">
        <WorkProcessSelect
          label="风险等级" :value="form.riskLevel" :options="RISK_LEVEL_SELECT_OPTIONS"
          required :missing="!form.riskLevel" @change="patch({ riskLevel: $event as RiskLevel | '' })"
        />
        <WorkProcessText
          label="风险描述" required :missing="!form.riskDescription.trim()" :value="form.riskDescription"
          placeholder="描述风险点、影响范围与建议处置" @change="patch({ riskDescription: $event })"
        />
      </template>
    </div>
  </details>
</template>

<style scoped>
details { min-width: 0; border-top: 1px solid var(--mw-line); }
summary, .row-title { display: flex; align-items: center; min-height: 44px; gap: 8px; }
.row-title { font-weight: 600; }
summary { cursor: pointer; list-style: none; }
summary::-webkit-details-marker { display: none; }
summary .anticon { color: var(--mw-muted); font-size: 12px; }
[open] > summary .anticon { transform: rotate(180deg); }
small, p { font-size: var(--mw-font-meta); font-weight: 400; color: var(--mw-muted); }
summary small, .row-title button { margin-left: auto; }
.row-title button, .add { font-size: var(--mw-font-compact); }
summary:active, button:active { opacity: .65; }
.error { color: #c5303f; }
.group, .roles, .flags, .pair { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
details > .group, details > p { margin-top: 2px; }
.roles, .pair { grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: 8px; }
.roles { margin: 6px 0; }
.flags { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
button { min-height: 44px; min-width: 44px; color: var(--mw-blue); }
.roles button, .flags button { background: var(--mw-bg); color: var(--mw-text); padding: 4px; border-radius: 10px; }
button[aria-pressed="true"] { color: var(--mw-blue); background: #eaf2ff; font-weight: 600; }
.add { justify-self: start; margin-block: -4px; }
input { display: block; margin-top: 4px; width: 100%; min-height: 44px; border: 0; background: var(--mw-bg); border-radius: 10px; padding: 8px 10px; font-size: var(--mw-font-edit); }
input:focus { outline: 1px solid var(--mw-blue); background: white; }
</style>
