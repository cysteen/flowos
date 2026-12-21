<script setup lang="ts">
import { computed, watch } from 'vue';
import {
  FileTextOutlined, CheckCircleOutlined, AppstoreOutlined,
  CheckOutlined, MessageOutlined, CarOutlined,
} from '@ant-design/icons-vue';
import OpCollapsibleSection from './OpCollapsibleSection.vue';
import OpRecordFields from './OpRecordFields.vue';
import OpSupplementChipPanels from './OpSupplementChipPanels.vue';
import OpTextareaAttach from './shared/OpTextareaAttach.vue';
import FormSelect from '@/views/tickets/components/create-ticket/FormSelect.vue';
import type {
  ProcessFormDraft, SupplementChip, SectionKey,
} from '@/views/tickets/types/operation';
import {
  LOGISTICS_FIELDS, POST_CLOSE_EDITABLE_FIELDS,
  RESOLUTION_CONCLUSION_OPTIONS,
  SERVICE_SOLUTION_CONCLUSION,
  SERVICE_SOLUTION_OPTIONS,
  PROCESS_SERVICE_TYPE_OPTIONS,
  SERVICE_TYPE_TO_METHODS,
  SUGGEST_SERVICE_TYPE,
  SUGGEST_SERVICE_METHOD,
  LEAD_SERVICE_TYPE,
  LEAD_SERVICE_METHOD,
  LEAD_CATEGORY_OPTIONS,
  LEAD_STAGE_OPTIONS,
  deriveAppointmentNeeded,
  isAppointmentFilled,
} from '@/views/tickets/types/operation';
import { isComplaintCategoryComplete } from '@/views/tickets/types/createTicket';
import { FLASH_RESULT_ONLINE_SUCCESS, flashResultOptions as flashResultOptions0 } from '@/views/tickets/types/flash';

const props = defineProps<{
  form: ProcessFormDraft;
  /** 工单类型：投诉=完整表单；咨询/建议/商机=精简复用 */
  ticketType: string;
  isKeChuang?: boolean;
  /** 「刷机单」标识（1013 A1：刷机单类型为咨询，按标识出刷机处理表单） */
  isFlash?: boolean;
  expandedSections: Record<SectionKey, boolean>;
  activeChip: SupplementChip;
  filledSupplementCount: number;
  showExternal: boolean;
  /** 投诉平台（控制投诉标记扩展选项） */
  complaintPlatform?: string;
  /** 建单投诉平台列表（投诉渠道跟进按平台分行，内投/外投均含） */
  complaintPlatforms?: {
    platform: string;
    customPlatform?: string;
    complaintNo: string;
    complaintContent?: string;
  }[];
  /** 工单来源（内投/外投渠道时展示投诉渠道 chip） */
  ticketSource?: string;
  /** 当前工单号：风险 chip 面板据此回显风险监控侧对本单的核实结论 */
  ticketNo?: string;
  /**
   * 「工单处理」**这个 Tab** 对当前角色只读（矩阵 #41：① ⑦ ⑧ 只读、⑥ 条件可用暂按不可写）。
   *
   * 只是 Tab 级一档，**不是**本区逐字段的角色判据 —— 矩阵 #35–40 给处理表单区六行分别列了
   * 九列取值（例如「服务与结论」④ 三线不给），那套逐字段判据另议。
   */
  readonly?: boolean;
  /**
   * 工单已是终态：处理内容整区锁定，只留 `POST_CLOSE_EDITABLE_FIELDS`
   * （商机编号、物流信息、结案后备注）仍可编辑，随底栏「保存」提交。
   */
  postClose?: boolean;
  /** 终态下是否有结案后补充权限 */
  postCloseEditable?: boolean;
  /** 商机编号是否可编辑（非终态＝工单处理人；终态＝同 postCloseEditable）；不传按 postCloseFieldDisabled */
  leadNoEditable?: boolean;
  /**
   * 当前登录人是不是本单主责处理人（页面侧 `isPrimaryHandler`，与商机编号编辑权同一把）。
   * 本组件自己不用，原样转发给 `OpSupplementChipPanels`：风险 chip 面板那三个字段
   * （`riskFlag` / `riskLevel` / `riskDescription`）是处理人自述，按「角色 ∧ 本人」写。
   */
  isPrimaryHandler?: boolean;
  /** 刷机单处理表单的字段下方提示（刷机处理结论，PRD §5.4） */
  flashErrors?: { flashResult?: string };
  /**
   * 刷机单处理表单形态（1014）：`l1` ＝ 一线（刷机处理结论 + 刷机处理记录）；
   * `l2` ＝ 已在二线（含三线技术支持）：按普通咨询单补齐问题原因、处理结果、服务与结论，一线两项只读展示。
   */
  flashLine?: 'l1' | 'l2';
}>();

const emit = defineEmits<{
  toggleSection: [key: SectionKey];
  selectChip: [chip: SupplementChip];
  'update:form': [form: ProcessFormDraft];
  closingNoteFilesAdded: [files: { name: string; size: number }[]];
}>();

/** 处理内容是否锁定（角色只读 或 终态） */
const contentLocked = computed(() => !!props.readonly || !!props.postClose);
/** 角色只读，或终态下无结案后编辑权 */
const postCloseFieldDisabled = computed(
  () => !!props.readonly || (!!props.postClose && !props.postCloseEditable),
);

const leadNoDisabled = computed(() => (
  props.leadNoEditable === undefined ? postCloseFieldDisabled.value : !!props.readonly || !props.leadNoEditable
));
const logisticsDisabled = computed(() =>
  postCloseFieldDisabled.value || (!props.postClose && !props.isPrimaryHandler),
);

const isComplaint = computed(() => props.ticketType === '投诉');
/**
 * 刷机单（1013 A15 / A16 / A18；1014，PRD §5.4）：
 * - 一线：「处理记录」区出「刷机处理结论」下拉 + 「刷机处理记录」正文；「已线上刷机成功」由系统写入，不在下拉里出，本单已是该值时只回显；
 * - 二线（含三线技术支持）：按普通咨询单出问题原因、处理结果、服务与结论；一线两项不在表单里出，
 *   在速览带「最新处理」卡的「刷机处理记录」块查看（PRD §5.2）。
 */
const isFlash = computed(() => !!props.isFlash);
const isFlashL1 = computed(() => isFlash.value && props.flashLine !== 'l2');
const isFlashL2 = computed(() => isFlash.value && props.flashLine === 'l2');
const isConsult = computed(() => props.ticketType === '咨询' && (!isFlash.value || isFlashL2.value));
const isSuggest = computed(() => props.ticketType === '建议');
const isLead = computed(() => props.ticketType === '商机');
const flashResultOptions = computed(() => {
  // 刷机处理结论只在一线形态可选（1014）
  const opts: string[] = flashResultOptions0();
  const cur = props.form.flashResult;
  if (cur && !opts.includes(cur)) opts.unshift(cur);
  return opts.map((r) => ({ label: r, value: r, disabled: r === FLASH_RESULT_ONLINE_SUCCESS }));
});
function onFlashResultChange(v: unknown) {
  patch({ flashResult: v == null ? '' : String(v) });
}
/** 投诉渠道 chip：建单登记了平台，或来源为内投/外投渠道（PRD：投诉渠道记录） */
const showComplaintChannel = computed(() => {
  if ((props.complaintPlatforms ?? []).some((p) => p.platform)) return true;
  const src = props.ticketSource ?? '';
  if (src === '内投渠道' || src === '外投渠道') return true;
  return props.showExternal;
});

/** 单一写出口：只读态在此统一拦一道，本区所有字段的回写都经过这里 */
function patch(part: Partial<ProcessFormDraft>) {
  if (props.readonly) return;
  if (props.postClose) {
    if (!props.postCloseEditable) return;
    const keys = Object.keys(part) as (keyof ProcessFormDraft)[];
    if (!keys.every((k) => (POST_CLOSE_EDITABLE_FIELDS as readonly string[]).includes(k))) return;
  }
  emit('update:form', { ...props.form, ...part });
}

/**
 * 商机解决结论：a-select 的 update:value 按 antd 声明给出 SelectValue（含 LabeledValue / 数组），
 * 但该 select 的 options 固定为 LEAD_STAGE_OPTIONS（单选、未开 labelInValue），
 * 取值只可能是 leadStage 的字面量之一，故收窄。
 */
function onLeadCategoryChange(v: unknown) {
  patch({ leadCategory: String(v ?? '') });
}

function onLeadStageChange(v: unknown) {
  patch({ leadStage: v as ProcessFormDraft['leadStage'] });
}

function onConclusionChange(v: string) {
  const next = v ?? '';
  patch({
    conclusion: next,
    // 退让方案只在投诉单「服务方案解决」时有；其余情况一律清空
    serviceSolution: isComplaint.value && next === SERVICE_SOLUTION_CONCLUSION ? props.form.serviceSolution : '',
  });
}

function onServiceTypeChange(type: string) {
  const methods = SERVICE_TYPE_TO_METHODS[type] ?? [];
  const nextMethod = methods.includes(props.form.serviceMethod)
    ? props.form.serviceMethod
    : (methods[0] ?? '');
  patch({ serviceType: type, serviceMethod: nextMethod });
}

function onServiceMethodChange(method: string) {
  patch({ serviceMethod: method });
}

const conclusionOptions = RESOLUTION_CONCLUSION_OPTIONS.map((v) => ({ label: v, value: v }));
const serviceSolutionOptions = SERVICE_SOLUTION_OPTIONS.map((v) => ({ label: v, value: v }));
const serviceTypeOptions = PROCESS_SERVICE_TYPE_OPTIONS.map((v) => ({ label: v, value: v }));
/** 退让方案：仅投诉单选「已解决：服务方案解决」时出现 */
const showServiceSolution = computed(
  () => isComplaint.value && props.form.conclusion === SERVICE_SOLUTION_CONCLUSION,
);
/** 旧枚举残留（如「代金券」）不在新清单内时清空，避免下拉显示脏值 */
watch(
  () => props.form.serviceSolution,
  (v) => {
    if (v && !(SERVICE_SOLUTION_OPTIONS as readonly string[]).includes(v)) {
      patch({ serviceSolution: '' });
    }
  },
  { immediate: true },
);
const serviceMethodOptions = computed(() => {
  const methods = SERVICE_TYPE_TO_METHODS[props.form.serviceType] ?? [];
  return methods.map((v) => ({ label: v, value: v }));
});
// 补充处理 chip：只有投诉单有（投诉定性 / 投诉渠道 / 风险标记）；咨询 / 建议 / 商机不出补充处理区。
// 预约已迁出为独立「预约」Tab（处理履历之后），不再作为补充处理 chip。
const supplementChips = computed<{ key: SupplementChip; label: string }[]>(() => {
  if (!isComplaint.value) return [];
  const chips: { key: SupplementChip; label: string }[] = [
    { key: 'complaint', label: '投诉定性' },
    { key: 'risk', label: '风险标记' },
  ];
  if (showComplaintChannel.value) chips.splice(1, 0, { key: 'external', label: '投诉渠道' });
  return chips;
});

/** activeChip 不在当前类型 chip 集合时兜底到首个 chip */
const effectiveChip = computed<SupplementChip>(() =>
  supplementChips.value.some((c) => c.key === props.activeChip)
    ? props.activeChip
    : (supplementChips.value[0]?.key ?? 'complaint'),
);

function complaintCategoryFilled(f: ProcessFormDraft): boolean {
  return isComplaintCategoryComplete(f);
}

function isChipFilled(key: SupplementChip): boolean {
  const f = props.form;
  switch (key) {
    // 投诉备注选填：只看投诉标记与投诉分类
    case 'complaint': return !!(f.complaintMark && complaintCategoryFilled(f));
    case 'external': {
      const rows = f.platformFollowups;
      const plats = (props.complaintPlatforms ?? []).filter((p) => p.platform);
      const hasReply = !!f.complaintChannelReply.trim() && !!f.complaintChannelReconcile;
      if (!plats.length) return rows.length > 0 && hasReply;
      return plats.length === rows.length && hasReply;
    }
    case 'risk': {
      if (f.riskFlag === '有风险') return !!(f.riskLevel && f.riskDescription.trim());
      // 「疑似风险」不要求风险描述，选了即算填齐；空 ＝ 还没判断过（面板上一个选项都不选中），与明确选「无风险」不是一回事
      return !!f.riskFlag;
    }
    case 'appointment': return deriveAppointmentNeeded(f.appointmentRecords) && isAppointmentFilled(f.appointmentRecords);
    default: return false;
  }
}

/** 可见 chip 中必填未齐的数量（用于标题强提示） */
const incompleteChipCount = computed(
  () => supplementChips.value.filter((c) => !isChipFilled(c.key)).length,
);
/** 只读（查看态）不出缺填提醒，填齐照常标「已填齐」 */
const supplementBadge = computed(() => {
  if (incompleteChipCount.value === 0) return '已填齐';
  return contentLocked.value ? '' : `待填 ${incompleteChipCount.value} 项`;
});
const supplementBadgeVariant = computed(() =>
  (incompleteChipCount.value > 0 ? 'warn' : 'count') as 'warn' | 'count',
);

function chipActiveClass(key: SupplementChip): string {
  if (effectiveChip.value !== key) return '';
  const map: Record<SupplementChip, string> = {
    complaint: 'active',
    external: 'active-external',
    risk: 'active-risk',
    appointment: 'active-appointment',
  };
  return map[key];
}
</script>

<template>
  <a-config-provider
    :component-disabled="contentLocked"
    :theme="{ components: { Select: { controlHeight: 24 } } }"
  >
  <div class="process-form">

    <!-- 处理记录（所有工单类型共用核心区） -->
    <OpCollapsibleSection
      title="处理记录"
      :icon="FileTextOutlined"
      :expanded="expandedSections.record"
      @toggle="emit('toggleSection', 'record')"
    >
      <template v-if="isFlashL1">
        <div class="field-row field-row--flash">
          <div class="field inline">
            <label>刷机处理结论</label>
            <FormSelect
              :value="form.flashResult || undefined"
              :options="flashResultOptions"
              :placeholder="contentLocked ? '' : '请选择'"
              style="width: 100%"
              :status="flashErrors?.flashResult ? 'error' : ''"
              @update:value="onFlashResultChange"
            />
            <div v-if="flashErrors?.flashResult" class="flash-err">{{ flashErrors.flashResult }}</div>
          </div>
        </div>
        <div class="field">
          <label>刷机处理记录</label>
          <OpTextareaAttach
            :model-value="form.flashRecord ?? ''"
            :attachments="form.flashRecordAttachments ?? []"
            :readonly="contentLocked"
            :shell-background="contentLocked ? '#f5f5f5' : '#fff'"
            placeholder="描述核实、联系与处理过程…"
            @update:model-value="(v: string) => patch({ flashRecord: v })"
            @update:attachments="(v: string[]) => patch({ flashRecordAttachments: v })"
          />
        </div>
      </template>
      <OpRecordFields
        v-if="!isFlashL1"
        :problem-cause="form.problemCause"
        :process-result="form.processResult"
        :problem-cause-attachments="form.problemCauseAttachments"
        :process-result-attachments="form.processResultAttachments"
        :readonly="contentLocked"
        :show-problem-cause="!isSuggest && !isLead"
        :required="!contentLocked"
        @update:problem-cause="(v) => patch({ problemCause: v })"
        @update:process-result="(v) => patch({ processResult: v })"
        @update:problem-cause-attachments="(v) => patch({ problemCauseAttachments: v })"
        @update:process-result-attachments="(v) => patch({ processResultAttachments: v })"
      />
    </OpCollapsibleSection>

    <!-- ===== 服务与结论：投诉 + 咨询（均支持服务方式 / 服务类型 / 问题解决结论） ===== -->
    <OpCollapsibleSection
      v-if="isComplaint || isConsult"
      title="服务与结论"
      :icon="CheckCircleOutlined"
      :expanded="expandedSections.service"
      @toggle="emit('toggleSection', 'service')"
    >
      <div class="field-row field-row--service">
        <div class="field inline">
          <label><span v-if="!contentLocked" class="req">*</span>服务类型</label>
          <FormSelect
            :value="form.serviceType || undefined"
            :options="serviceTypeOptions"
            :placeholder="contentLocked ? '' : '请选择'"
            style="width: 100%"
            @update:value="(v) => onServiceTypeChange(String(v ?? ''))"
          />
        </div>
        <div class="field inline">
          <label><span v-if="!contentLocked" class="req">*</span>服务方式</label>
          <FormSelect
            :value="form.serviceMethod || undefined"
            :options="serviceMethodOptions"
            :placeholder="contentLocked ? '' : '请选择'"
            style="width: 100%"
            @update:value="(v) => onServiceMethodChange(String(v ?? ''))"
          />
        </div>
        <div class="field inline">
          <label><span v-if="!contentLocked" class="req">*</span>问题解决结论</label>
          <FormSelect
            :value="form.conclusion || undefined"
            :options="conclusionOptions"
            :placeholder="contentLocked ? '' : '请选择'"
            style="width: 100%"
            @update:value="(v) => onConclusionChange(String(v ?? ''))"
          />
        </div>
        <div v-if="!isComplaint" class="field inline" title="客户已表达投诉诉求，经本次处理后是否已化解；未涉及投诉诉求请选择不涉及。">
          <label>是否化解投诉</label>
          <FormSelect
            :value="form.complaintResolved || undefined"
            :options="['是', '否', '不涉及'].map(value => ({ label: value, value }))"
            :placeholder="contentLocked ? '' : '请选择（选填）'"
            style="width: 100%"
            @update:value="(v) => patch({ complaintResolved: String(v ?? '') })"
          />
        </div>
        <div v-if="showServiceSolution" class="field inline">
          <label><span v-if="!contentLocked" class="req">*</span>退让方案</label>
          <FormSelect
            :value="form.serviceSolution || undefined"
            :options="serviceSolutionOptions"
            :placeholder="contentLocked ? '' : '请选择'"
            style="width: 100%"
            @update:value="(v) => patch({ serviceSolution: String(v ?? '') })"
          />
        </div>
      </div>
    </OpCollapsibleSection>

    <OpCollapsibleSection
      v-if="ticketType === '咨询' && isKeChuang"
      title="物流信息"
      :icon="CarOutlined"
      :expanded="expandedSections.logistics"
      @toggle="emit('toggleSection', 'logistics')"
    >
      <div class="field-row field-row--logistics">
        <div v-for="{ key, label } in LOGISTICS_FIELDS" :key="key" class="field inline">
          <label :for="`logistics-${ticketNo}-${key}`">{{ label }}</label>
          <a-input
            :id="`logistics-${ticketNo}-${key}`"
            :value="form[key]"
            :disabled="logisticsDisabled"
            :placeholder="logisticsDisabled ? '' : `请输入${label}`"
            :title="form[key] || undefined"
            @update:value="(v: string) => patch({ [key]: v })"
          />
        </div>
      </div>
    </OpCollapsibleSection>

    <!-- ===== 建议：服务与结论(服务类型/服务方式自动填充只读 + 问题解决结论 + 是否采纳) ===== -->
    <template v-if="isSuggest">
      <OpCollapsibleSection
        title="服务与结论"
        :icon="CheckCircleOutlined"
        :expanded="expandedSections.service"
        @toggle="emit('toggleSection', 'service')"
      >
        <div class="field-row field-row--service field-row--cols3">
          <div class="field inline">
            <label><span v-if="!contentLocked" class="req">*</span>服务类型</label>
            <FormSelect
              :value="form.serviceType || SUGGEST_SERVICE_TYPE"
              :options="[{ label: SUGGEST_SERVICE_TYPE, value: SUGGEST_SERVICE_TYPE }]"
              disabled
              style="width: 100%"
            />
          </div>
          <div class="field inline">
            <label><span v-if="!contentLocked" class="req">*</span>服务方式</label>
            <FormSelect
              :value="form.serviceMethod || SUGGEST_SERVICE_METHOD"
              :options="[{ label: SUGGEST_SERVICE_METHOD, value: SUGGEST_SERVICE_METHOD }]"
              disabled
              style="width: 100%"
            />
          </div>
          <div class="field inline">
            <label><span v-if="!contentLocked" class="req">*</span>问题解决结论</label>
            <FormSelect
              :value="form.conclusion || undefined"
              :options="conclusionOptions"
              :placeholder="contentLocked ? '' : '请选择'"
              style="width: 100%"
              @update:value="(v) => onConclusionChange(String(v ?? ''))"
            />
          </div>
          <div class="field inline">
            <label>是否采纳</label>
            <a-radio-group
              class="accept-radios"
              :value="form.suggestAccepted ?? undefined"
              @update:value="(v: boolean) => patch({ suggestAccepted: v })"
            >
              <a-radio :value="true">是</a-radio>
              <a-radio :value="false">否</a-radio>
            </a-radio-group>
          </div>
        </div>
      </OpCollapsibleSection>
    </template>

    <!-- ===== 商机：服务与结论(服务类型/服务方式自动填充只读；商机分类 + 商机解决结论 + 商机编号) ===== -->
    <template v-if="isLead">
      <OpCollapsibleSection
        title="服务与结论"
        :icon="CheckCircleOutlined"
        :expanded="expandedSections.service"
        @toggle="emit('toggleSection', 'service')"
      >
        <div class="field-row field-row--service field-row--cols3">
          <div class="field inline">
            <label><span v-if="!contentLocked" class="req">*</span>服务类型</label>
            <FormSelect
              :value="form.serviceType || LEAD_SERVICE_TYPE"
              :options="[{ label: LEAD_SERVICE_TYPE, value: LEAD_SERVICE_TYPE }]"
              disabled
              style="width: 100%"
            />
          </div>
          <div class="field inline">
            <label><span v-if="!contentLocked" class="req">*</span>服务方式</label>
            <FormSelect
              :value="form.serviceMethod || LEAD_SERVICE_METHOD"
              :options="[{ label: LEAD_SERVICE_METHOD, value: LEAD_SERVICE_METHOD }]"
              disabled
              style="width: 100%"
            />
          </div>
          <div class="field inline">
            <label><span v-if="!contentLocked" class="req">*</span>商机分类</label>
            <FormSelect
              :value="form.leadCategory || undefined"
              :options="LEAD_CATEGORY_OPTIONS"
              :placeholder="contentLocked ? '' : '请选择或搜索'"
              style="width: 100%"
              @update:value="onLeadCategoryChange"
            />
          </div>
          <div class="field inline">
            <label><span v-if="!contentLocked" class="req">*</span>商机解决结论</label>
            <FormSelect
              :value="form.leadStage"
              :options="LEAD_STAGE_OPTIONS"
              :placeholder="contentLocked ? '' : '请选择或搜索'"
              style="width: 100%"
              @update:value="onLeadStageChange"
            />
          </div>
          <div class="field inline">
            <label>商机编号</label>
            <!-- 非终态仅工单处理人可改；终态按结案后编辑权，不继承本区终态禁用 -->
            <a-input
              :value="form.leadNo"
              :disabled="leadNoDisabled"
              :maxlength="64"
              :placeholder="leadNoDisabled ? '' : 'CRM 商机单号'"
              @update:value="(v: string) => patch({ leadNo: v })"
            />
          </div>
        </div>
      </OpCollapsibleSection>
    </template>

    <!-- ===== 补充处理（只有投诉单：投诉定性 / 投诉渠道 / 风险标记） ===== -->
    <OpCollapsibleSection
      v-if="supplementChips.length"
      title="补充处理"
      :icon="AppstoreOutlined"
      :badge="supplementBadge"
      :badge-variant="supplementBadgeVariant"
      split-head
      :expanded="expandedSections.supplement"
      @toggle="emit('toggleSection', 'supplement')"
    >
      <template #head-extra>
        <div class="chip-row">
          <button
            v-for="c in supplementChips"
            :key="c.key"
            class="chip"
            :class="[
              chipActiveClass(c.key),
              {
                filled: isChipFilled(c.key),
                'need-fill': !contentLocked && !isChipFilled(c.key),
              },
            ]"
            @click.stop="emit('selectChip', c.key)"
          >
            <span v-if="!contentLocked && !isChipFilled(c.key)" class="chip-need-dot" />
            {{ c.label }}
            <CheckOutlined v-if="isChipFilled(c.key)" class="chip-check" />
          </button>
        </div>
      </template>


      <OpSupplementChipPanels
        :active-chip="effectiveChip"
        :form="form"
        :complaint-platform="complaintPlatform"
        :complaint-platforms="complaintPlatforms"
        :show-external="showComplaintChannel"
        :readonly="contentLocked"
        :is-primary-handler="isPrimaryHandler"
        :ticket-no="ticketNo"
        :ticket-source="ticketSource"
        @update:form="emit('update:form', $event)"
      />
    </OpCollapsibleSection>

    <!-- ===== 结案后备注（四类型通用；仅终态展示） ===== -->
    <OpCollapsibleSection
      v-if="postClose"
      title="结案后备注"
      :icon="MessageOutlined"
      :expanded="expandedSections.closingNote"
      @toggle="emit('toggleSection', 'closingNote')"
    >
      <!-- 与「处理记录」同一个带附件文本框；附件随「保存」提交并同步进「附件历史」 -->
      <OpTextareaAttach
        :model-value="form.closingNote"
        :attachments="form.closingNoteAttachments ?? []"
        :readonly="postCloseFieldDisabled"
        :class="{ 'cn-disabled': postCloseFieldDisabled }"
        :shell-background="postCloseFieldDisabled ? '#f5f5f5' : '#fff'"
        :maxlength="2000"
        :max-file-size-mb="200"
        rename-duplicates
        :placeholder="postCloseFieldDisabled ? '' : '补充结案后的跟进情况、客户反馈等'"
        @update:model-value="(v: string) => patch({ closingNote: v })"
        @update:attachments="(v: string[]) => patch({ closingNoteAttachments: v })"
        @files-added="emit('closingNoteFilesAdded', $event)"
      />
      <div class="cn-foot">
        <span>{{ form.closingNoteUpdatedAt ? `最近提交：${form.closingNoteUpdatedBy} ${form.closingNoteUpdatedAt}` : '' }}</span>
        <span>{{ (form.closingNote ?? '').length }}/2000</span>
      </div>
    </OpCollapsibleSection>
  </div>
  </a-config-provider>
</template>

<style scoped>
.process-form { display: flex; flex-direction: column; gap: 12px; container-type: inline-size; }
.cn-disabled :deep(.textarea-input) { color: rgba(0, 0, 0, 0.25); cursor: not-allowed; background: transparent; }
.cn-foot {
  display: flex; justify-content: space-between; gap: 8px;
  margin-top: -4px; font-size: 12px; color: #9ca3af;
}
.field { display: flex; flex-direction: column; gap: 6px; }
.field.inline { flex: 1; min-width: 0; }
.field label { font-size: 12px; font-weight: 600; color: #374151; }
.field label .req { color: #ef4444; margin-right: 2px; }
.field-row { display: flex; gap: 8px; }
.accept-radios { min-height: 28px; align-items: center; }
.field-row--flash { align-items: flex-start; margin-bottom: 10px; }
.flash-err { font-size: 12px; line-height: 18px; color: #ef4444; }
.field-row .field.inline { flex: 1 1 0; min-width: 0; }
.field-row--service { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); align-items: flex-start; gap: 8px; }
.field-row--service .field.inline { flex: 1 1 0; min-width: 0; }
/* 建议 / 商机：与咨询同列宽的三列栅格，超出三项折行左对齐 */
.field-row--cols3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px 8px; }
.field-row--logistics { display: grid; grid-template-columns: minmax(0, 2fr) repeat(2, minmax(0, 1.5fr)); }
@container (max-width: 540px) {
  .field-row--logistics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .field-row--logistics > :first-child { grid-column: 1 / -1; }
}
.field-row :deep(.ant-select-selector) {
  height: 28px;
  min-height: 28px;
  font-size: 12px;
}
.field-row :deep(.ant-select-selection-item),
.field-row :deep(.ant-select-selection-placeholder) {
  font-size: 12px;
  line-height: 26px;
}
.field-row :deep(.ant-input) {
  height: 28px;
  font-size: 12px;
}
/* 工单处理 Tab 内单行控件统一 28px（含补充处理各面板里未单独定高的下拉 / 输入框） */
.process-form :deep(.ant-select-single .ant-select-selector) {
  height: 28px;
  min-height: 28px;
}
.process-form :deep(.ant-select-single .ant-select-selection-item),
.process-form :deep(.ant-select-single .ant-select-selection-placeholder) {
  line-height: 26px;
}
.process-form :deep(.ant-select-single .ant-select-selection-search-input) {
  height: 26px;
}
.process-form :deep(input.ant-input) {
  height: 28px;
}
.select-like {
  display: flex; align-items: center; gap: 6px;
  padding: 6px 8px; background: #fff; border: 1px solid #e5e7eb;
  border-radius: 6px; font-size: 12px; color: #111827; min-height: 28px;
}
.select-like.locked { color: #6b7280; justify-content: space-between; }
.locked-text { flex: 1; min-width: 0; }
.sel-icon { color: #9ca3af; font-size: 12px; }
.sel-arrow { color: #9ca3af; margin-left: auto; font-size: 10px; }
/* 防止单选项文字被挤断行 */
.process-form :deep(.ant-radio-wrapper) { white-space: nowrap; }
.process-form :deep(.ant-radio-group) { display: inline-flex; flex-wrap: wrap; gap: 4px 12px; }
/* 分段切换：浅灰底槽，选中项白底浮起；待填小橙点、填齐小绿勾 */
.chip-row {
  display: inline-flex; gap: 2px; flex-wrap: nowrap;
  padding: 2px; border-radius: 8px; background: #f3f4f6;
}
.chip {
  display: inline-flex; align-items: center; gap: 6px;
  height: 26px; padding: 0 12px; border-radius: 6px; font-size: 12px; font-weight: 500;
  border: none; background: transparent; color: #6b7280; cursor: pointer;
  white-space: nowrap; flex: none;
}
.chip:hover { color: #374151; }
.chip-need-dot {
  width: 5px; height: 5px; border-radius: 50%; background: #f59e0b; flex: none;
}
.chip.active,
.chip.active-external,
.chip.active-risk,
.chip.active-appointment {
  background: #fff; color: #1a6fff;
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08), 0 0 0 1px rgba(15, 23, 42, 0.04);
}
.chip-dot { width: 6px; height: 6px; border-radius: 3px; background: #f59e0b; flex: none; }
.chip-check { font-size: 11px; flex: none; color: #10b981; }
</style>
