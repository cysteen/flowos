<script setup lang="ts">
import OpActionModal from '@/views/tickets/components/operation/OpActionModal.vue';
import { PRIORITY_OPTIONS } from '@/views/tickets/types/createTicket';
// 分派规则：处理组分派方式 + 组内选人规则链。
import { computed, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { message } from 'ant-design-vue';
import { CheckCircleFilled, SearchOutlined, SettingOutlined } from '@ant-design/icons-vue';
import type { Dayjs } from 'dayjs';
import { stdPagination } from '@/config/adminUi';
import { useDispatchStore } from '@/stores/dispatch';
import { TICKETS } from '@/mock/tickets';
import { maxPoolWaitMinutes, poolTicketsOfPool } from '@/views/team-board/components/dispatchPoolTickets';
import {
  DISPATCH_ROLES, GATE_ORDER, POOL_MODES, PROFICIENCIES, defaultDispatchConfig, isProfileConfigured,
  stricterMode, type DispatchConfig, type DispatchRole, type PoolMode, type Proficiency,
} from '@/views/tickets/types/dispatch';
import { GATE_LABEL, SCORE_DIMENSION_ROWS, SCORE_TIE_RULE } from './dispatchLabels';
import { configFieldsText, opts, rangeError } from './dispatchUi';
import { parseAt } from './dispatchMetrics';
import './dispatchForm.css';
import './dispatchTheme.css';

const props = defineProps<{ tab?: string }>();
const emit = defineEmits<{ 'update:tab': [v: string] }>();
const route = useRoute();
const store = useDispatchStore();
const TABS = [
  { key: 'groups', label: '处理组设置' },
  { key: 'rules', label: '分派规则' },
  { key: 'cap', label: '个人上限' },
  { key: 'audit', label: '变更记录' },
];
const active = ref(TABS.some((t) => t.key === props.tab) ? props.tab! : 'groups');
watch(() => props.tab, (v) => { if (v && TABS.some((t) => t.key === v)) active.value = v; });
watch(active, (v) => emit('update:tab', v));

/* ---------------- 处理组设置 ---------------- */
const groupKeyword = ref('');
const groupMode = ref('all');
const selectedGroupIds = ref<string[]>([]);
const groupRows = computed(() => store.groups.map((g) => {
  const groupPools = store.pools.filter((p) => p.groupId === g.id);
  const pool = [...groupPools].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const members = store.agents.filter((a) => !a.disabled && a.groupIds.includes(g.id));
  const enabled = members.filter((a) => a.personalSwitch).length;
  const configured = members.filter((a) => isProfileConfigured(a.profile)).length;
  const available = members.filter((a) => {
    const v = store.agentView(a.name);
    return a.signIn === '就绪' && a.personalSwitch && isProfileConfigured(a.profile) && !!v && !v.full;
  }).length;
  const tickets = pool ? poolTicketsOfPool(pool.id, TICKETS) : [];
  const mode = groupPools.length
    ? groupPools.reduce<PoolMode>((current, item) => stricterMode(current, item.mode), '自动派单')
    : '人工派单';
  return {
    id: g.id, label: g.label, leaders: g.leaders.join('、') || '—',
    mode,
    configuredMode: mode, members: members.length, enabled, configured, available,
    pending: mode === '自动派单' ? tickets.length : 0,
    claimable: mode === '自动派单' ? 0 : tickets.length,
    maxWait: maxPoolWaitMinutes(tickets) ?? 0,
    updatedAt: pool?.updatedAt ?? '—', updatedBy: pool?.updatedBy ?? '—',
  };
}).filter((x) => (!groupKeyword.value.trim() || `${x.label}${x.leaders}`.includes(groupKeyword.value.trim()))
  && (groupMode.value === 'all' || x.mode === groupMode.value)));
const groupCols = [
  { title: '处理组', dataIndex: 'label', key: 'label', width: 150, ellipsis: true },
  { title: '班组长', dataIndex: 'leaders', key: 'leaders', width: 150, ellipsis: true },
  { title: '分派方式', key: 'mode', width: 94 },
  { title: '画像配置', key: 'configured', width: 80, align: 'center' as const },
  { title: '可接单/成员', key: 'members', width: 96, align: 'center' as const },
  { title: '待分派', key: 'pending', width: 68, align: 'center' as const },
  { title: '待领取', key: 'claimable', width: 68, align: 'center' as const },
  { title: '更新时间', dataIndex: 'updatedAt', key: 'updatedAt', width: 156 },
  { title: '更新人', dataIndex: 'updatedBy', key: 'updatedBy', width: 72, ellipsis: true },
  { title: '操作', key: 'action', width: 64, fixed: 'right' as const },
];
const modeOpen = ref(false);
const modeTargets = ref<string[]>([]);
const modeTargetLabels = computed(() => modeTargets.value
  .map((id) => store.groupOf(id)?.label)
  .filter((label): label is string => !!label));
const modeDraft = reactive<{ mode: PoolMode; reason: string }>({ mode: '自动派单', reason: '' });
function openMode(ids: string[], current: PoolMode = '自动派单') {
  modeTargets.value = ids;
  modeDraft.mode = current;
  modeDraft.reason = '';
  modeOpen.value = true;
}
function saveModes() {
  if (!modeDraft.reason.trim()) { message.error('请填写调整原因'); return; }
  let success = 0;
  let error = '';
  for (const groupId of modeTargets.value) {
    const pools = store.pools.filter((p) => p.groupId === groupId);
    for (const pool of pools) {
      if (pool.mode === modeDraft.mode) { success += 1; continue; }
      const result = store.setPoolMode(pool.id, modeDraft.mode, modeDraft.reason);
      if (result.ok) success += 1; else error ||= result.message;
    }
  }
  if (error) message.warning(error); else message.success(`已更新 ${success} 个处理组的分派方式`);
  modeOpen.value = false;
  selectedGroupIds.value = [];
}

/* ---------------- 选人规则 ---------------- */
type RuleForm = Pick<DispatchConfig, 'originalChain' | 'scoreWeights'>;
const readableConfig = () => store.config ?? defaultDispatchConfig();
const rules = reactive<RuleForm>({
  originalChain: JSON.parse(JSON.stringify(readableConfig().originalChain)),
  scoreWeights: { ...readableConfig().scoreWeights },
});
const gates = GATE_ORDER.map((g) => GATE_LABEL[g]);
const relation = (index: number) => rules.originalChain[index];
function resetRules() {
  const d = defaultDispatchConfig();
  rules.originalChain = JSON.parse(JSON.stringify(d.originalChain));
  rules.scoreWeights = { ...d.scoreWeights };
}
function saveRules() {
  for (const row of rules.originalChain.filter((x) => x.days != null)) {
    const error = rangeError(row.days, 1, 30);
    if (error) { message.error(error); return; }
  }
  for (const item of SCORE_DIMENSION_ROWS) {
    const error = rangeError(rules.scoreWeights[item.key], 0, 100);
    if (error) { message.error(error); return; }
  }
  const total = SCORE_DIMENSION_ROWS.reduce((sum, item) => sum + rules.scoreWeights[item.key], 0);
  if (total !== 100) { message.error(`三项权重之和须为 100，当前为 ${total}`); return; }
  const result = store.updateConfig(JSON.parse(JSON.stringify(rules)) as Partial<DispatchConfig>);
  result.ok ? message.success('分派规则已保存，对此后的分派生效') : message.error(result.message);
}

/* ---------------- 个人上限 ---------------- */
const cap = reactive({
  roleBase: { ...readableConfig().roleBase } as Record<DispatchRole, number>,
  proficiencyCoef: { ...readableConfig().proficiencyCoef } as Record<Proficiency, number>,
  highPriorityOverflow: JSON.parse(JSON.stringify(readableConfig().highPriorityOverflow)) as DispatchConfig['highPriorityOverflow'],
});
const defaultCapRoles: DispatchRole[] = ['二线专员', '小智工单处理人', '二线刷机处理人', '技术支持'];
const capVisibleRoles = ref<DispatchRole[]>([...(readableConfig().capVisibleRoles ?? defaultCapRoles)]);
const addCapRoleOpen = ref(false);
const capRoleDraft = ref<DispatchRole[]>([]);
const capRoleOptions = computed(() => DISPATCH_ROLES.filter(role => !capVisibleRoles.value.includes(role)).map(role => ({ value: role, label: role })));
function openAddCapRole() { capRoleDraft.value = []; addCapRoleOpen.value = true; }
function addCapRoles() {
  if (!capRoleDraft.value.length) { message.warning('请选择适用角色'); return; }
  capVisibleRoles.value.push(...capRoleDraft.value.filter(role => !capVisibleRoles.value.includes(role)));
  addCapRoleOpen.value = false;
}
function removeCapRole(role: DispatchRole) { capVisibleRoles.value = capVisibleRoles.value.filter(item => item !== role); }
function resetCap() { capVisibleRoles.value = [...defaultCapRoles]; const d = defaultDispatchConfig(); cap.roleBase = { ...d.roleBase }; cap.proficiencyCoef = { ...d.proficiencyCoef }; cap.highPriorityOverflow = JSON.parse(JSON.stringify(d.highPriorityOverflow)); }
function previewOf(role: DispatchRole, proficiency: Proficiency) { return Math.round(cap.roleBase[role] * cap.proficiencyCoef[proficiency]); }
function saveCap() {
  for (const role of DISPATCH_ROLES) { const e = rangeError(cap.roleBase[role], 1, 50); if (e) { message.error(e); return; } }
  for (const p of PROFICIENCIES) { const e = rangeError(cap.proficiencyCoef[p], 0.1, 3, true); if (e) { message.error(e); return; } }
  if (cap.highPriorityOverflow.enabled && !cap.highPriorityOverflow.priorities.length) { message.error('请至少选择一个适用优先级'); return; }
  const overflowError = rangeError(cap.highPriorityOverflow.multiplier, 1, 2, true);
  if (overflowError) { message.error('高优硬上限倍数请输入 1.0–2.0'); return; }
  const result = store.updateConfig({ capVisibleRoles: [...capVisibleRoles.value], roleBase: { ...cap.roleBase }, proficiencyCoef: { ...cap.proficiencyCoef }, highPriorityOverflow: JSON.parse(JSON.stringify(cap.highPriorityOverflow)) });
  result.ok ? message.success(result.message) : message.error(result.message);
}

/* ---------------- 变更记录 ---------------- */
const af = reactive<{ range: [Dayjs, Dayjs] | undefined; operator?: string; target: string; kind?: string }>({ range: undefined, operator: undefined, target: '', kind: undefined });
const auditKinds = ['派单方式', '个人开关', '人员画像', '熟练度', '个人上限', '派单策略'];
const operatorOpts = computed(() => opts([...new Set(store.audits.map((a) => a.operator))]));
const auditRows = computed(() => [...store.audits].reverse().filter((a) => {
  if (af.kind && a.kind !== af.kind) return false;
  if (af.operator && a.operator !== af.operator) return false;
  if (af.target.trim() && !a.target.includes(af.target.trim())) return false;
  if (af.range) { const t = parseAt(a.at); if (t < af.range[0].startOf('day').valueOf() || t > af.range[1].endOf('day').valueOf()) return false; }
  return !['入池规则', '工单池'].includes(a.kind);
}));
const auditCols = [
  { title: '时间', dataIndex: 'at', key: 'at', width: 160 }, { title: '操作人', dataIndex: 'operator', key: 'operator', width: 90 },
  { title: '类型', dataIndex: 'kind', key: 'kind', width: 100 }, { title: '对象', dataIndex: 'target', key: 'target', width: 180, ellipsis: true },
  { title: '变更前', key: 'before', ellipsis: true }, { title: '变更后', key: 'after', ellipsis: true }, { title: '原因', key: 'reason', width: 160, ellipsis: true },
];
const auditBefore = (a: Record<string, unknown>) => {
  const before = String(a.before ?? '');
  if (a.kind === '派单方式' && a.target === '全局') return before === '人工派单' ? '已关闭' : '已启用';
  return a.kind === '派单策略' ? configFieldsText(before) : before;
};
const auditAfter = (a: Record<string, unknown>) => {
  const after = String(a.after ?? '');
  return a.kind === '派单方式' && a.target === '全局' ? (after === '人工派单' ? '已关闭' : '已启用') : after;
};
const auditTarget = (a: Record<string, unknown>) => String(a.target ?? '').replace(/组池$/, '组');
const auditReason = (a: Record<string, unknown>) => String(a.reason ?? '')
  .replace(/不再排队重试/g, '不再由系统尝试')
  .replace(/暂停排队重试/g, '暂停系统自动选人')
  .replace(/派不出的/g, '未命中的')
  .replace(/排队重试/g, '系统再次尝试')
  .replace(/未命中的单/g, '未命中的工单')
  .replace(/工单池/g, '处理组');
const auditKindLabel = (kind: string) => kind === '派单策略' ? '分派规则' : kind;
function clearAuditFilters() { af.range = undefined; af.operator = undefined; af.target = ''; af.kind = undefined; }

watch(() => store.config, (c) => {
  if (!c) return;
  rules.originalChain = JSON.parse(JSON.stringify(c.originalChain)); rules.scoreWeights = { ...c.scoreWeights };
  cap.roleBase = { ...c.roleBase }; cap.proficiencyCoef = { ...c.proficiencyCoef };
  cap.highPriorityOverflow = JSON.parse(JSON.stringify(c.highPriorityOverflow));
  capVisibleRoles.value = [...(c.capVisibleRoles ?? defaultCapRoles)];
});
watch(() => route.query.group, (id) => {
  if (typeof id === 'string' && store.groups.some((g) => g.id === id)) groupKeyword.value = store.groupOf(id)?.label ?? '';
}, { immediate: true });
</script>

<template>
  <a-config-provider :theme="{ token: { fontSize: 13 }, components: { Button: { fontSize: 12, fontSizeSM: 12 } } }">
  <section class="rules-shell block" :class="{ 'is-group-list': active === 'groups', 'is-cap-list': active === 'cap' }">
    <a-tabs v-model:active-key="active" class="rules-tabs"><a-tab-pane v-for="item in TABS" :key="item.key" :tab="item.label" /></a-tabs>

    <div v-if="active === 'groups'" class="tab-pane group-pane">
      <div class="toolbar">
        <a-input v-model:value="groupKeyword" allow-clear placeholder="搜索处理组或班组长" style="width: 240px"><template #prefix><SearchOutlined /></template></a-input>
        <a-select v-model:value="groupMode" style="width: 130px" :options="[{ value: 'all', label: '全部方式' }, ...POOL_MODES.map((x) => ({ value: x, label: x }))]" />
        <a-button :disabled="!selectedGroupIds.length" @click="openMode(selectedGroupIds)">批量设置分派方式</a-button>
        <span class="toolbar-meta">共 {{ groupRows.length }} 个处理组</span>
      </div>
      <a-table :row-selection="{ columnWidth: 40, selectedRowKeys: selectedGroupIds, onChange: (keys: (string | number)[]) => selectedGroupIds = keys.map(String) }" :columns="groupCols" :data-source="groupRows" row-key="id" size="middle" :pagination="stdPagination({ defaultPageSize: 20, pageSize: undefined })" :scroll="{ x: 1038, y: 'calc(100vh - 330px)' }">
        <template #bodyCell="{ column, record }">
          <span v-if="column.key === 'label'" class="strong">{{ record.label }}</span>
          <a-tag v-else-if="column.key === 'mode'" :color="record.mode === '自动派单' ? 'blue' : record.mode === '混合派单' ? 'gold' : 'default'">{{ record.mode }}</a-tag>
          <span v-else-if="column.key === 'configured'"><b>{{ record.configured }}</b> / {{ record.members }}</span>
          <span v-else-if="column.key === 'members'"><b>{{ record.available }}</b> / {{ record.members }}</span>
          <span v-else-if="column.key === 'pending'" :class="{ 'count-alert': record.pending > 0 }">{{ record.pending }}</span>
          <span v-else-if="column.key === 'claimable'" :class="{ 'count-alert': record.claimable > 0 }">{{ record.claimable }}</span>
          <a-button v-else-if="column.key === 'action'" type="link" size="small" @click="openMode([record.id], record.configuredMode)">设置</a-button>
        </template>
      </a-table>
    </div>

    <div v-else-if="active === 'rules'" class="tab-pane rule-pane">
      <div class="rule-intro"><div><b>规则按顺序执行</b><span>前一条未命中或候选人不满足条件时，继续执行下一条。</span></div><a-tag color="blue">指定到个人时绕过规则；指定到处理组时执行规则</a-tag></div>
      <div class="chain">
        <article class="chain-row"><span class="seq">1</span><div class="chain-main"><div class="chain-head"><b>接单资格</b><span class="chain-description">先筛出当前处理组内可以接单的人员。</span><a-tag color="green">固定启用</a-tag></div><div class="chips"><span v-for="gate in gates" :key="gate">{{ gate }}</span></div></div></article>
        <article class="chain-row"><span class="seq">2</span><div class="chain-main"><div class="chain-head"><b>原处理人</b><span class="chain-description">售后转回、回访打回时，优先选择本单上一处理人；不满足接单资格则跳过。</span><a-switch v-model:checked="relation(0).enabled" /></div></div></article>
        <article class="chain-row"><span class="seq">3</span><div class="chain-main"><div class="chain-head"><b>关联工单处理人</b><span class="chain-description">承接、升级投诉等关联场景，优先选择原工单处理人。</span><a-switch v-model:checked="relation(1).enabled" /></div><label class="inline-field">关系有效期<a-input-number :value="relation(1).days ?? undefined" :min="1" :max="30" @update:value="(v) => relation(1).days = v == null ? null : Number(v)" />天</label></div></article>
        <article class="chain-row"><span class="seq">4</span><div class="chain-main"><div class="chain-head"><b>客户近期处理人</b><span class="chain-description">优先选择近期服务过该客户的处理人；不满足接单资格则继续下一条。</span><a-switch v-model:checked="relation(2).enabled" /></div><div class="inline-fields"><label class="inline-field">关系有效期<a-input-number :value="relation(2).days ?? undefined" :min="1" :max="30" @update:value="(v) => relation(2).days = v == null ? null : Number(v)" />天</label><a-checkbox v-model:checked="relation(2).sameProblem">仅同一问题分类</a-checkbox></div></div></article>
        <article class="chain-row"><span class="seq">5</span><div class="chain-main"><div class="chain-head"><b>综合打分</b><span class="chain-description">以上优先关系均未命中时，从符合接单资格的人员中按综合得分选择。</span><a-tag color="green">固定启用</a-tag></div><div class="weights"><label v-for="item in SCORE_DIMENSION_ROWS" :key="item.key"><span>{{ item.dimension }}</span><a-input-number v-model:value="rules.scoreWeights[item.key]" :min="0" :max="100" /><em>%</em></label></div><div class="tie-rule">{{ SCORE_TIE_RULE }}</div></div></article>
        <article class="chain-row"><span class="seq">6</span><div class="chain-main"><div class="chain-head"><b>未命中处理</b><span class="chain-description">按处理组的分派方式承接未命中的工单。</span><a-tag>按处理组分派方式执行</a-tag></div><div class="fallback-grid"><span><b>自动派单</b>进入待分派，系统后续重新尝试</span><span><b>混合派单</b>系统尝试一次，未命中后待领取</span><span><b>人工派单</b>不执行分派规则，直接待领取</span></div></div></article>
      </div>
      <div class="footer-actions"><a-button @click="resetRules">恢复默认</a-button><a-button type="primary" @click="saveRules">保存规则</a-button></div>
    </div>

    <div v-else-if="active === 'cap'" class="tab-pane cap-pane">
      <div class="capacity-coefficients">
        <div class="capacity-coefficient-title"><b>熟练度系数</b><span>统一作用于下方所有角色</span></div>
        <div class="capacity-coefficient-controls"><label v-for="p in PROFICIENCIES" :key="p"><span>{{ p }}</span><a-input-number v-model:value="cap.proficiencyCoef[p]" :min="0.1" :max="3" :step="0.1" /><span class="coefficient-unit">倍</span></label></div>
      </div>
      <section class="priority-cap-strategy">
        <div class="priority-cap-heading"><div><b>高优工单个人上限策略</b></div><span>处理人达到个人上限后，适用优先级仍可继续分派，但不得超过统一硬上限；其他接单资格保持不变。</span></div>
        <div class="priority-cap-controls"><label :class="{ disabled: !cap.highPriorityOverflow.enabled }"><span>适用优先级</span><a-checkbox-group v-model:value="cap.highPriorityOverflow.priorities" :disabled="!cap.highPriorityOverflow.enabled" :options="PRIORITY_OPTIONS" /></label><label :class="{ disabled: !cap.highPriorityOverflow.enabled }"><span>最高可达</span><a-input-number v-model:value="cap.highPriorityOverflow.multiplier" :disabled="!cap.highPriorityOverflow.enabled" :min="1" :max="2" :step="0.1" :precision="1" /><em>倍个人上限</em></label><a-switch class="priority-cap-switch" v-model:checked="cap.highPriorityOverflow.enabled" checked-children="启用" un-checked-children="关闭" /></div>
      </section>
      <div class="capacity-matrix-title"><b>角色上限配置</b><span>个人上限 = 角色基准值 × 熟练度系数，四舍五入取整；坐席可单独覆盖。</span><a-button class="add-cap-role" type="primary" :disabled="!capRoleOptions.length" @click="openAddCapRole">新增适用角色</a-button></div>
      <a-table class="capacity-matrix" :columns="[{ title: '角色', dataIndex: 'role', key: 'role', width: '28%' }, { title: '基准值（单）', key: 'base', width: '24%' }, ...PROFICIENCIES.map(p => ({ title: `${p}上限（单）`, key: p, align: 'center' as const })), { title: '操作', key: 'action', width: 70 }]" :data-source="capVisibleRoles.map(role => ({ role }))" row-key="role" :pagination="false" size="middle" :scroll="{ x: 680, y: 'calc(100vh - 510px)' }">
        <template #bodyCell="{ column, record }">
          <a-input-number v-if="column.key === 'base'" v-model:value="cap.roleBase[record.role as DispatchRole]" :min="1" :max="50" />
          <a-button v-else-if="column.key === 'action'" type="link" size="small" @click="removeCapRole(record.role)">移除</a-button>
          <span v-else-if="column.key !== 'role'" class="capacity-calculated">{{ previewOf(record.role as DispatchRole, column.key as Proficiency) }}</span>
        </template>
      </a-table>
      <div class="footer-actions"><a-button @click="resetCap">恢复默认</a-button><a-button type="primary" @click="saveCap">保存设置</a-button></div>
    </div>

    <div v-else class="tab-pane audit-pane">
      <div class="toolbar"><a-range-picker v-model:value="af.range" /><a-select v-model:value="af.operator" allow-clear placeholder="操作人" style="width: 120px" :options="operatorOpts" /><a-select v-model:value="af.kind" allow-clear placeholder="变更类型" style="width: 130px" :options="auditKinds.map((value) => ({ value, label: auditKindLabel(value) }))" /><a-input v-model:value="af.target" allow-clear placeholder="对象" style="width: 180px" /><a-button @click="clearAuditFilters">重置</a-button></div>
      <a-table :columns="auditCols" :data-source="auditRows" row-key="id" size="middle" :pagination="stdPagination()"><template #bodyCell="{ column, record }"><span v-if="column.key === 'kind'">{{ auditKindLabel(record.kind) }}</span><span v-else-if="column.key === 'target'">{{ auditTarget(record) }}</span><span v-else-if="column.key === 'before'">{{ auditBefore(record) }}</span><span v-else-if="column.key === 'after'">{{ auditAfter(record) }}</span><span v-else-if="column.key === 'reason'">{{ auditReason(record) || '—' }}</span></template></a-table>
    </div>

    <a-modal v-model:open="addCapRoleOpen" title="新增适用角色" ok-text="添加" @ok="addCapRoles">
      <a-form layout="vertical"><a-form-item label="适用角色" required><a-select v-model:value="capRoleDraft" mode="multiple" show-search :options="capRoleOptions" placeholder="请选择角色，可多选" /></a-form-item></a-form>
    </a-modal>
    <OpActionModal :icon="SettingOutlined" :width="480" modal-class="dispatch-mode-modal" v-model:open="modeOpen" :title="modeTargets.length > 1 ? `批量设置分派方式（${modeTargets.length} 个处理组）` : '设置分派方式'" ok-text="确认设置" @ok="saveModes">
      <a-form layout="vertical"><a-form-item v-if="modeTargetLabels.length > 1" label="受影响处理组"><div class="target-groups">{{ modeTargetLabels.join('、') }}</div></a-form-item><a-form-item label="分派方式" required><a-radio-group v-model:value="modeDraft.mode" class="mode-options"><a-radio-button v-for="mode in POOL_MODES" :key="mode" :value="mode">{{ mode }}</a-radio-button></a-radio-group></a-form-item><div class="mode-help"><p><b>自动派单：</b>系统持续尝试，直至找到处理人。</p><p><b>混合派单：</b>系统尝试一次，未命中后由组内人员领取。</p><p><b>人工派单：</b>不执行分派规则，直接由组内人员领取。</p></div><a-form-item label="调整原因" required><a-textarea v-model:value="modeDraft.reason" :rows="3" :maxlength="200" show-count placeholder="请输入调整原因" /></a-form-item></a-form>
    </OpActionModal>
  </section>
  </a-config-provider>
</template>

<style scoped>
.rules-shell.is-group-list { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.group-pane { flex: 1; min-height: 0; display: flex; flex-direction: column; padding-bottom: 0; }
.group-pane .toolbar { flex: none; }
.group-pane :deep(.ant-table-wrapper),
.group-pane :deep(.ant-spin-nested-loading),
.group-pane :deep(.ant-spin-container) { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.group-pane :deep(.ant-table) { flex: 1; min-height: 0; }
.group-pane :deep(.ant-table-body) { height: calc(100vh - 330px); }
.group-pane :deep(.ant-table-tbody > tr > td) { padding-top: 6px; padding-bottom: 6px; }
.group-pane :deep(.ant-table-pagination) { flex: none; margin: 0 !important; padding: 10px 0; border-top: 1px solid #f0f0f0; }
/* 标题 14、正文 13、控件及辅助信息 12；页标题沿用标准页头 18。 */
.rules-shell { font-size: 13px; line-height: 1.6; }
.rules-shell :deep(.ant-btn) { font-size: 12px; }
.rules-shell :deep(.ant-table-tbody > tr > td) { font-size: 13px; }
.rules-shell :deep(.ant-tabs-tab) { font-size: 14px; }
.rules-shell :deep(.ant-tag), .rules-shell :deep(.ant-pagination) { font-size: 12px; }
.rules-shell :deep(.ant-table-cell b) { font-weight: 600; }
.rule-intro b, .section-copy > b { font-size: 14px; font-weight: 600; }
.rules-shell { padding: 0; overflow: hidden; }.rules-tabs { padding: 0 20px; }.rules-tabs :deep(.ant-tabs-nav) { margin-bottom: 0; }.tab-pane { padding: 18px 20px 22px; }
.count-alert { color: #f53f3f; font-weight: 600; }
.toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }.toolbar-meta { margin-left: auto; color: #86909c; font-size: 12px; }
.strong { color: #111827; font-weight: 500; }.status-ok { display: inline-flex; align-items: center; gap: 5px; color: #16a34a; font-size: 12px; }
.rule-intro { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 14px; padding: 12px 14px; border: 1px solid #dbeafe; border-radius: 8px; background: #f8fbff; }.rule-intro div { display: flex; flex-direction: column; gap: 4px; }.rule-intro b { color: #1f2329; }.rule-intro span { color: #6b7280; font-size: 12px; }
.chain { display: flex; flex-direction: column; gap: 10px; }.chain-row { display: flex; gap: 14px; padding: 15px 16px; border: 1px solid #eef0f3; border-radius: 8px; background: #fff; }.seq { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; flex: none; border-radius: 50%; background: #eff6ff; color: #1a6fff; font-weight: 600; }
.chain-main { flex: 1; min-width: 0; }.chain-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }.chain-head b { color: #111827; font-size: 14px; }.chain-main p { margin: 5px 0 0; color: #6b7280; font-size: 12px; line-height: 20px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }.chips span { padding: 3px 9px; border-radius: 4px; background: #f3f4f6; color: #4e5969; font-size: 12px; }
.priority-cap-strategy { display: flex; align-items: center; justify-content: space-between; gap: 18px; margin-bottom: 10px; padding: 12px 14px; border: 1px solid #dbeafe; border-radius: 8px; background: #f8fbff; }
.priority-cap-heading { min-width: 0; }.priority-cap-heading > div { display: flex; align-items: center; gap: 8px; }.priority-cap-heading b { color: #1f2329; font-size: 14px; font-weight: 600; }.priority-cap-heading > span { display: block; margin-top: 3px; color: #6b7280; font-size: 12px; line-height: 18px; }.priority-cap-heading :deep(.ant-tag) { margin: 0; }
.priority-cap-controls { display: flex; align-items: center; flex: none; gap: 18px; }.priority-cap-controls label { display: flex; align-items: center; gap: 8px; color: #4e5969; font-size: 12px; }.priority-cap-controls label.disabled { color: #c1c7d0; }.priority-cap-controls :deep(.ant-input-number) { width: 72px; }.priority-cap-controls em { color: #86909c; font-style: normal; white-space: nowrap; }
.inline-fields,.inline-field { display: flex; align-items: center; gap: 8px; }.inline-fields { gap: 20px; margin-top: 10px; }.inline-field { color: #4e5969; font-size: 12px; }.inline-field :deep(.ant-input-number) { width: 78px; }
.weights { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 12px; }.weights label { display: flex; align-items: center; gap: 7px; padding: 9px 10px; border-radius: 6px; background: #f7f8fa; }.weights label span { flex: 1; color: #4e5969; font-size: 12px; }.weights :deep(.ant-input-number) { width: 76px; }.weights em { color: #86909c; font-style: normal; }
.tie-rule { margin-top: 8px; color: #86909c; font-size: 12px; }.fallback-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-top: 10px; }.fallback-grid span { padding: 9px 10px; border-radius: 6px; background: #f7f8fa; color: #6b7280; font-size: 12px; line-height: 18px; }.fallback-grid b { display: block; color: #374151; }
.footer-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 16px; padding-top: 14px; border-top: 1px solid #eef0f3; }
.section-copy { display: flex; flex-direction: column; gap: 5px; margin-bottom: 16px; }.section-copy span { color: #6b7280; font-size: 12px; }.cap-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }.cap-grid section { padding: 16px; border: 1px solid #eef0f3; border-radius: 8px; }.cap-grid h3 { margin: 0 0 12px; font-size: 14px; }.cap-grid label { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 38px; color: #4e5969; font-size: 13px; }.cap-grid :deep(.ant-input-number) { width: 100px; }.preview { margin-top: 12px; padding: 10px; border-radius: 6px; background: #f5f9ff; color: #1d4ed8; font-size: 12px; }
.mode-options { display: flex; width: 100%; }.mode-options :deep(.ant-radio-button-wrapper) { flex: 1; text-align: center; }.mode-help { margin: -8px 0 16px; padding: 10px 12px; border-radius: 6px; background: #f7f8fa; }.mode-help p { margin: 0; color: #6b7280; font-size: 12px; line-height: 20px; }.mode-help b { color: #374151; }
.target-groups { max-height: 72px; overflow: auto; padding: 8px 10px; border-radius: 6px; background: #f7f8fa; color: #4e5969; font-size: 12px; line-height: 20px; }
:deep(.ant-table-thead > tr > th) { background: #f7f8fa; color: #6b7280; font-size: 12px; }
@media (max-width: 1100px) { .priority-cap-strategy { align-items: flex-start; flex-direction: column; }.priority-cap-controls { width: 100%; flex-wrap: wrap; } }
@media (max-width: 900px) { .weights,.fallback-grid,.cap-grid { grid-template-columns: 1fr; }.rule-intro { align-items: flex-start; flex-direction: column; } }
/* 规则配置采用紧凑标题行，说明紧邻标题，状态与开关右对齐。 */
.rule-pane { padding-top: 12px; }
.rule-pane .rule-intro { padding: 0 0 10px; margin-bottom: 10px; border: 0; border-bottom: 1px solid #eef0f3; border-radius: 0; background: transparent; flex-wrap: wrap; gap: 6px 16px; }
.rule-pane .rule-intro > div { flex-direction: row; align-items: baseline; flex-wrap: wrap; gap: 10px; }
.rule-pane .rule-intro > .ant-tag { margin: 0; border: 0; background: transparent; color: #86909c; padding: 0; }
.rule-pane .chain { gap: 8px; }
.rule-pane .chain-row { gap: 10px; padding: 10px 12px; }
.rule-pane .seq { width: 24px; height: 24px; font-size: 12px; }
.rule-pane .chain-head { justify-content: flex-start; flex-wrap: wrap; gap: 6px 12px; min-height: 24px; }
.rule-pane .chain-head > b { flex: none; font-size: 14px; font-weight: 600; }
.rule-pane .chain-description { flex: 1; min-width: 180px; color: #6b7280; font-size: 12px; line-height: 20px; }
.rule-pane .chain-head > .ant-tag, .rule-pane .chain-head > .ant-switch { flex: none; margin: 0 0 0 auto; }
.rule-pane .chips { margin-top: 8px; }
.rule-pane .chips span { padding: 2px 8px; }
.rule-pane .inline-fields, .rule-pane .chain-main > .inline-field { margin-top: 8px; }
.rule-pane .weights { margin-top: 8px; gap: 10px; }
.rule-pane .weights label { padding: 6px 10px; }
.rule-pane .fallback-grid { margin-top: 8px; }
.rule-pane .fallback-grid span { padding: 6px 10px; }
@media (max-width: 900px) {
  .rule-pane .rule-intro { align-items: flex-start; }
  .rule-pane .chain-description { flex-basis: calc(100% - 180px); }
}
.capacity-coefficients { display: flex; align-items: center; flex-wrap: wrap; gap: 20px 32px; padding: 14px 16px; background: #f7f8fa; border-radius: 6px; margin-bottom: 20px; }
.capacity-coefficient-title { display: flex; flex-direction: column; gap: 3px; margin-right: auto; }
.capacity-coefficient-title b, .capacity-matrix-title b { font-size: 14px; font-weight: 600; }
.capacity-coefficient-title > span, .capacity-matrix-title > span { font-size: 12px; color: #86909c; }
.capacity-coefficients label { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.capacity-coefficients :deep(.ant-input-number) { width: 80px; }
.coefficient-unit { color: #86909c; font-size: 12px; }
.capacity-matrix-title { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px 16px; margin-bottom: 12px; }
.capacity-matrix :deep(.ant-input-number) { width: 96px; }
.capacity-matrix :deep(.ant-table-tbody > tr > td) { padding: 8px 16px; }
.capacity-calculated { color: #4e5969; font-variant-numeric: tabular-nums; }
.rules-shell.is-cap-list { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.cap-pane { flex: 1; min-height: 0; display: flex; flex-direction: column; padding-top: 10px; padding-bottom: 0; }
.cap-pane .capacity-coefficients { flex: none; padding: 8px 12px; gap: 8px 24px; margin-bottom: 10px; }
.cap-pane .priority-cap-strategy { flex: none; margin-bottom: 10px; padding: 8px 12px; }
.cap-pane .capacity-coefficient-title { flex-direction: row; align-items: baseline; gap: 10px; }
.cap-pane .capacity-matrix-title { flex: none; margin-bottom: 8px; }
.cap-pane .capacity-matrix, .cap-pane :deep(.ant-spin-nested-loading), .cap-pane :deep(.ant-spin-container) { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.cap-pane :deep(.ant-table-body) { height: calc(100vh - 370px); }
.cap-pane .capacity-matrix :deep(.ant-table-tbody > tr > td) { padding: 4px 12px; }
.cap-pane .capacity-matrix :deep(.ant-table-thead > tr > th) { padding: 8px 12px; }
.cap-pane :deep(.ant-input-number-input) { height: 24px; }
.cap-pane .footer-actions { flex: none; margin-top: 0; padding: 10px 0; background: #fff; }
.add-cap-role { margin-left: auto; }
/* 与角色上限配置保持统一的白底分区样式。 */
.cap-pane .priority-cap-strategy { flex-direction: column; align-items: stretch; gap: 10px; padding: 0 0 12px; margin-bottom: 12px; border: 0; border-bottom: 1px solid #eef0f3; border-radius: 0; background: transparent; }
.priority-cap-heading { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px 16px; }
.priority-cap-heading b { color: inherit; font-size: 14px; font-weight: 600; }
.priority-cap-heading > span { margin-top: 0; color: #86909c; font-size: 12px; }
.priority-cap-controls { flex-wrap: wrap; }
/* 三个配置分区统一：白底、标题说明同行、控件另起一行。 */
.cap-pane .capacity-coefficients, .cap-pane .priority-cap-strategy { display: flex; flex-direction: column; align-items: stretch; gap: 10px; padding: 0 0 14px; margin-bottom: 14px; border: 0; border-bottom: 1px solid #eef0f3; border-radius: 0; background: #fff; }
.cap-pane .capacity-coefficient-title, .cap-pane .priority-cap-heading, .cap-pane .capacity-matrix-title { display: flex; flex-direction: row; align-items: baseline; flex-wrap: wrap; gap: 6px 12px; margin-right: 0; }
.cap-pane .capacity-coefficient-title b, .cap-pane .priority-cap-heading b, .cap-pane .capacity-matrix-title b { color: #111827; font-size: 14px; font-weight: 600; }
.cap-pane .capacity-coefficient-title > span, .cap-pane .priority-cap-heading > span, .cap-pane .capacity-matrix-title > span { margin: 0; color: #86909c; font-size: 12px; line-height: 20px; }
.capacity-coefficient-controls, .cap-pane .priority-cap-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 24px; }
.cap-pane .capacity-coefficient-controls label { gap: 8px; font-size: 12px; color: #4e5969; }
.cap-pane .priority-cap-controls :deep(.ant-input-number), .cap-pane .capacity-coefficient-controls :deep(.ant-input-number) { width: 80px; }
.cap-pane :deep(.ant-table-body) { height: calc(100vh - 510px); min-height: 130px; }
.cap-pane .capacity-matrix :deep(.ant-table-thead th) { white-space: nowrap; }
@media (max-width: 1100px) { .cap-pane .capacity-matrix-title > span { flex-basis: 100%; order: 3; } .cap-pane .add-cap-role { margin-left: auto; } }
.priority-cap-controls .priority-cap-switch { margin-left: auto; flex: none; }
.priority-cap-controls :deep(.ant-checkbox-group) { display: flex; flex-wrap: wrap; gap: 6px 12px; }
.mode-help { margin: 0 0 16px; padding: 10px 12px; border: 1px solid #bfdbfe; border-radius: 6px; background: #eff6ff; }
.mode-help p { color: #1a6fff; font-size: 12px; line-height: 20px; }
.mode-help b { color: #1a6fff; font-weight: 600; }
</style>
