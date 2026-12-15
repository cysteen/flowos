<script setup lang="ts">
import { ref, reactive, computed, watch } from 'vue';
import { message, Modal } from 'ant-design-vue';
import {
  SettingOutlined,
  ArrowDownOutlined,
  ArrowUpOutlined,
  QuestionCircleOutlined,
  ReloadOutlined,
  SearchOutlined,
  SyncOutlined,
} from '@ant-design/icons-vue';
import OpActionModal from '@/views/tickets/components/operation/OpActionModal.vue';
import AdminPageHeader from '@/components/admin/AdminPageHeader.vue';
import { stdPagination } from '@/config/adminUi';
import {
  NUMBER_STATUS_META,
  OUTBOUND_BUSINESS_RULES,
  OUTBOUND_BUSINESS_TREE,
  OUTBOUND_NUMBERS,
  RONGLIAN_NUMBER_SNAPSHOT,
  SERVICE_TEAM_OPTIONS,
  formatDateTime,
  teamNamesOf,
  type OutboundBusinessNode,
  type OutboundBusinessRule,
  type OutboundNumberRow,
  type OutboundNumberStatus,
} from '@/mock/outboundNumbers';

const rows = ref<OutboundNumberRow[]>(OUTBOUND_NUMBERS.map((row) => ({
  ...row,
  teamKeys: [...row.teamKeys],
})));
const syncing = ref(false);
const lastSyncAt = ref('2026-09-08 14:20:00');

const filter = reactive({
  keyword: '',
  teamKey: undefined as string | undefined,
  numberStatus: 'all' as 'all' | OutboundNumberStatus,
});

const orderedRows = computed(() => [...rows.value].sort((a, b) => {
  if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
  return a.sortOrder - b.sortOrder;
}));

const filtered = computed(() => orderedRows.value.filter((row) => {
  const keyword = filter.keyword.trim().toLowerCase();
  if (keyword && ![row.number, row.displayName, row.remark].some((value) => value.toLowerCase().includes(keyword))) return false;
  if (filter.teamKey && !row.teamKeys.includes(filter.teamKey)) return false;
  if (filter.numberStatus !== 'all' && row.status !== filter.numberStatus) return false;
  return true;
}));

const list = computed(() => filtered.value.map((row) => ({
  ...row,
  teamNames: teamNamesOf(row.teamKeys),
})));

const cols = [
  { title: '顺序', key: 'sequence', width: 56, align: 'center' as const },
  { title: '外显号码', dataIndex: 'number', key: 'number', width: 140 },
  { title: '状态', key: 'status', width: 68 },
  { title: '展示名称', dataIndex: 'displayName', key: 'displayName', width: 156, ellipsis: true },
  { title: '授权处理组', key: 'teams', width: 88, align: 'center' as const },
  { title: '备注', dataIndex: 'remark', key: 'remark', width: 180, ellipsis: true },
  { title: '更新时间', dataIndex: 'updatedAt', key: 'updatedAt', width: 156 },
  { title: '操作', key: 'op', width: 160, align: 'center' as const },
];

const tablePage = reactive({ current: 1, pageSize: 10 });
const pagination = computed(() => stdPagination({
  current: tablePage.current,
  pageSize: tablePage.pageSize,
  total: filtered.value.length,
  onChange: (page: number, pageSize: number) => {
    tablePage.current = page;
    tablePage.pageSize = pageSize;
  },
}));
watch([() => filter.keyword, () => filter.teamKey, () => filter.numberStatus], () => { tablePage.current = 1; });

const teamFilterOptions = SERVICE_TEAM_OPTIONS.map((team) => ({ value: team.key, label: team.name }));
const numberStatusOptions = [
  { value: 'all', label: '全部' },
  { value: 'active', label: '有效' },
  { value: 'expired', label: '失效' },
];

function resetFilter() {
  filter.keyword = '';
  filter.teamKey = undefined;
  filter.numberStatus = 'all';
}

function moveNumber(rowId: string, offset: -1 | 1) {
  const activeRows = orderedRows.value.filter((row) => row.status === 'active');
  const index = activeRows.findIndex((row) => row.id === rowId);
  const target = activeRows[index + offset];
  const current = activeRows[index];
  if (!current || !target) return;
  [current.sortOrder, target.sortOrder] = [target.sortOrder, current.sortOrder];
  current.updatedAt = target.updatedAt = formatDateTime();
  message.success('顺序已更新');
}

function canMoveNumber(rowId: string, offset: -1 | 1) {
  const activeRows = orderedRows.value.filter((row) => row.status === 'active');
  const index = activeRows.findIndex((row) => row.id === rowId);
  return index >= 0 && index + offset >= 0 && index + offset < activeRows.length;
}

const editOpen = ref(false);
const editTab = ref('basic');
const editing = ref<OutboundNumberRow | null>(null);
const form = reactive({
  teamKeys: [] as string[],
  displayName: '',
  remark: '',
});

const teamKeyword = ref('');
const onlyAuthorized = ref(false);
const visibleTeams = computed(() => SERVICE_TEAM_OPTIONS.filter((team) =>
  team.name.toLowerCase().includes(teamKeyword.value.trim().toLowerCase()) &&
  (!onlyAuthorized.value || form.teamKeys.includes(team.key))
));
const allVisibleSelected = computed(() => visibleTeams.value.length > 0 && visibleTeams.value.every((team) => form.teamKeys.includes(team.key)));
const someVisibleSelected = computed(() => visibleTeams.value.some((team) => form.teamKeys.includes(team.key)));
function toggleTeam(key: string, checked: boolean) {
  if (checked && !form.teamKeys.includes(key)) form.teamKeys.push(key);
  if (!checked) form.teamKeys = form.teamKeys.filter((item) => item !== key);
}
function toggleVisibleTeams(checked: boolean) {
  const keys = visibleTeams.value.map((team) => team.key);
  form.teamKeys = checked ? [...new Set([...form.teamKeys, ...keys])] : form.teamKeys.filter((key) => !keys.includes(key));
}

const businessRules = ref<OutboundBusinessRule[]>(OUTBOUND_BUSINESS_RULES.map((rule) => ({
  ...rule,
  overrides: { ...rule.overrides },
})));
const ruleFilter = reactive({ businessKey: undefined as string | undefined, dimension: undefined as string | undefined, numberId: undefined as string | undefined });
const businessTypeKeyword = ref('');
const activeNumberOptions = computed(() => orderedRows.value
  .filter(row => row.status === 'active')
  .map(row => ({ value: row.id, label: `${row.displayName || '未命名号码'} · ${row.number}` })));

interface BusinessNodeMeta {
  key: string;
  title: string;
  nodeType: 'category' | 'product';
  businessKey: string;
  pathKeys: string[];
  pathTitles: string[];
}

const businessNodeMeta = computed(() => {
  const map = new Map<string, BusinessNodeMeta>();
  OUTBOUND_BUSINESS_TREE.forEach((business) => {
    const walk = (nodes: OutboundBusinessNode[], pathKeys: string[], pathTitles: string[]) => {
      nodes.forEach((node) => {
        const nextKeys = [...pathKeys, node.key];
        const nextTitles = [...pathTitles, node.title];
        map.set(node.key, {
          key: node.key,
          title: node.title,
          nodeType: node.nodeType as 'category' | 'product',
          businessKey: business.key,
          pathKeys: nextKeys,
          pathTitles: nextTitles,
        });
        if (node.children?.length) walk(node.children, nextKeys, nextTitles);
      });
    };
    if (business.children?.length) walk(business.children, [], []);
  });
  return map;
});

function ruleOf(businessKey: string) {
  return businessRules.value.find(rule => rule.businessKey === businessKey);
}

function overrideCount(businessKey: string) {
  return Object.keys(ruleOf(businessKey)?.overrides ?? {}).length;
}

const configuredBusinessTypes = computed(() => {
  const keyword = businessTypeKeyword.value.trim();
  return OUTBOUND_BUSINESS_TREE.filter((business) => {
    if (!keyword) return true;
    if (business.title.includes(keyword)) return true;
    return Object.keys(ruleOf(business.key)?.overrides ?? {}).some(key => (
      businessNodeMeta.value.get(key)?.pathTitles.some(title => title.includes(keyword))
    ));
  });
});

function exactRuleRows(businessKey: string) {
  const overrides = ruleOf(businessKey)?.overrides ?? {};
  return Object.entries(overrides).flatMap(([key, numberId]) => {
    const meta = businessNodeMeta.value.get(key);
    return meta ? [{ ...meta, numberId }] : [];
  }).sort((a, b) => a.pathTitles.join('/').localeCompare(b.pathTitles.join('/'), 'zh-CN'));
}

function numberRuleReferenceCount(numberId: string) {
  return businessRules.value.reduce((total, rule) => (
    total
    + (rule.defaultNumberId === numberId ? 1 : 0)
    + Object.values(rule.overrides).filter(id => id === numberId).length
  ), 0);
}

const exactRuleOpen = ref(false);
const editingExactNodeKey = ref('');
const exactRuleForm = reactive({ businessKey: '', nodePath: [] as string[], numberId: '' });
const businessTypeOptions = computed(() => OUTBOUND_BUSINESS_TREE.map(node => ({ value: node.key, label: node.title })));
const exactNodeOptions = computed(() => {
  const business = OUTBOUND_BUSINESS_TREE.find(node => node.key === exactRuleForm.businessKey);
  const rule = ruleOf(exactRuleForm.businessKey);
  const build = (nodes: OutboundBusinessNode[]): Array<Record<string, unknown>> => nodes.map(node => ({
    value: node.key,
    label: node.title,
    disabled: !!rule?.overrides[node.key] && node.key !== editingExactNodeKey.value,
    children: node.children?.length ? build(node.children) : undefined,
  }));
  return business?.children?.length ? build(business.children) : [];
});

function openExactRule(businessKey?: string, nodeKey?: string) {
  const business = businessKey
    ? OUTBOUND_BUSINESS_TREE.find(node => node.key === businessKey)
    : OUTBOUND_BUSINESS_TREE.find(node => node.children?.length);
  if (!business) return;
  editingExactNodeKey.value = nodeKey ?? '';
  exactRuleForm.businessKey = business.key;
  exactRuleForm.nodePath = nodeKey ? [...(businessNodeMeta.value.get(nodeKey)?.pathKeys ?? [])] : [];
  exactRuleForm.numberId = nodeKey
    ? (ruleOf(business.key)?.overrides[nodeKey] ?? '')
    : (ruleOf(business.key)?.defaultNumberId ?? activeNumberOptions.value[0]?.value ?? '');
  exactRuleOpen.value = true;
}

function changeExactBusiness(businessKey: string) {
  exactRuleForm.businessKey = businessKey;
  exactRuleForm.nodePath = [];
  exactRuleForm.numberId = ruleOf(businessKey)?.defaultNumberId ?? activeNumberOptions.value[0]?.value ?? '';
}

function saveExactRule() {
  const nodeKey = exactRuleForm.nodePath.at(-1);
  const candidateRules = businessRules.value.map(rule => ({ ...rule, overrides: { ...rule.overrides } }));
  const rule = candidateRules.find(item => item.businessKey === exactRuleForm.businessKey);
  if (!rule || !nodeKey || !exactRuleForm.numberId) {
    message.warning('请选择产品分类或产品，并指定外显号码');
    return;
  }
  if (editingExactNodeKey.value && editingExactNodeKey.value !== nodeKey) {
    delete rule.overrides[editingExactNodeKey.value];
  }
  rule.overrides[nodeKey] = exactRuleForm.numberId;
  if (saveBusinessRules(candidateRules)) exactRuleOpen.value = false;
}

function removeExactRule(businessKey: string, nodeKey: string) {
  const candidateRules = businessRules.value.map(rule => ({ ...rule, overrides: { ...rule.overrides } }));
  const rule = candidateRules.find(item => item.businessKey === businessKey);
  if (rule) {
    delete rule.overrides[nodeKey];
    saveBusinessRules(candidateRules);
  }
}

const defaultRuleOpen = ref(false);
const defaultRuleForm = reactive({ businessKey: '', numberId: '' });
function openDefaultRule(key: string) {
  defaultRuleForm.businessKey = key;
  defaultRuleForm.numberId = ruleOf(key)?.defaultNumberId ?? '';
  defaultRuleOpen.value = true;
}
function saveDefaultRule() {
  if (!defaultRuleForm.numberId) { message.warning('请选择外显号码'); return; }
  const candidateRules = businessRules.value.map(rule => ({ ...rule, overrides: { ...rule.overrides } }));
  const rule = candidateRules.find(item => item.businessKey === defaultRuleForm.businessKey);
  if (rule) rule.defaultNumberId = defaultRuleForm.numberId;
  if (saveBusinessRules(candidateRules)) defaultRuleOpen.value = false;
}
const ruleColumns = [
  { title: '业务类型', dataIndex: 'businessTitle', width: 120 },
  { title: '规则维度', dataIndex: 'type', key: 'dimension', width: 110 },
  { title: '适用范围', dataIndex: 'scope', key: 'scope' },
  { title: '外显号码', key: 'number', width: 270 },
  { title: '操作', key: 'actions', width: 180 },
];
const ruleTableRows = computed(() => configuredBusinessTypes.value.flatMap(business => [
  { id: business.key, businessKey: business.key, businessTitle: business.title, type: '业务类型', scope: business.title.endsWith('业务') ? business.title : `${business.title}业务`, numberId: ruleOf(business.key)?.defaultNumberId, nodeKey: '' },
  ...exactRuleRows(business.key).map(exact => ({ id: exact.key, businessKey: business.key, businessTitle: business.title, type: exact.nodeType === 'category' ? '产品分类' : '产品', scope: [business.title.endsWith('业务') ? business.title : `${business.title}业务`, ...exact.pathTitles].join('/'), numberId: exact.numberId, nodeKey: exact.key })),
]).filter(row => (!ruleFilter.businessKey || row.businessKey === ruleFilter.businessKey) && (!ruleFilter.dimension || row.type === ruleFilter.dimension) && (!ruleFilter.numberId || row.numberId === ruleFilter.numberId)));
const rulePage = reactive({ current: 1, pageSize: 10 });
const rulePagination = computed(() => stdPagination({
  current: rulePage.current,
  pageSize: rulePage.pageSize,
  total: ruleTableRows.value.length,
  onChange: (page: number, pageSize: number) => {
    rulePage.current = page;
    rulePage.pageSize = pageSize;
  },
}));
watch([businessTypeKeyword, () => ruleFilter.businessKey, () => ruleFilter.dimension, () => ruleFilter.numberId], () => { rulePage.current = 1; });
watch(() => ruleTableRows.value.length, (total) => {
  rulePage.current = Math.min(rulePage.current, Math.max(1, Math.ceil(total / rulePage.pageSize)));
});
function numberLabel(id: string) { return activeNumberOptions.value.find(option => option.value === id)?.label ?? '号码已失效或未配置'; }

function saveBusinessRules(candidateRules = businessRules.value) {
  const missingBusiness = OUTBOUND_BUSINESS_TREE.find(node => !candidateRules.find(rule => rule.businessKey === node.key)?.defaultNumberId);
  if (missingBusiness) {
    message.warning('请先为每个业务类型配置默认外显号码');
    return false;
  }
  const activeIds = new Set(rows.value.filter(row => row.status === 'active').map(row => row.id));
  const hasUnavailableNumber = candidateRules.some(rule => (
    !activeIds.has(rule.defaultNumberId)
    || Object.values(rule.overrides).some(numberId => !activeIds.has(numberId))
  ));
  if (hasUnavailableNumber) {
    message.warning('存在已失效的外显号码，请调整对应业务规则后再保存');
    return false;
  }
  businessRules.value = candidateRules.map(rule => ({ ...rule, overrides: { ...rule.overrides } }));
  OUTBOUND_BUSINESS_RULES.splice(0, OUTBOUND_BUSINESS_RULES.length, ...candidateRules.map(rule => ({
    ...rule,
    overrides: { ...rule.overrides },
  })));
  message.success('工单选号规则已保存');
  return true;
}

function openEdit(row: OutboundNumberRow, tab = 'basic') {
  if (row.status === 'expired') return;
  editing.value = row;
  editTab.value = tab;
  teamKeyword.value = '';
  onlyAuthorized.value = false;
  form.teamKeys = [...row.teamKeys];
  form.displayName = row.displayName;
  form.remark = row.remark;
  editOpen.value = true;
}

function saveEdit() {
  if (!editing.value) return;
  const row = rows.value.find((item) => item.id === editing.value!.id);
  if (!row) return;
  row.teamKeys = [...form.teamKeys];
  row.displayName = form.displayName.trim();
  row.remark = form.remark.trim();
  row.updatedAt = formatDateTime();
  message.success('外显号码配置已保存');
  editOpen.value = false;
}

function deleteRow(row: OutboundNumberRow) {
  const referenceCount = numberRuleReferenceCount(row.id);
  if (referenceCount) {
    message.warning(`该号码正在被 ${referenceCount} 条工单选号规则使用，请先替换对应号码`);
    return;
  }
  const isExpired = row.status === 'expired';
  Modal.confirm({
    title: isExpired ? '删除失效号码' : '删除外显号码',
    content: isExpired
      ? `外显号码「${row.number}」已不在呼叫中心队列，确定从本系统删除？删除后不可恢复。`
      : `外显号码「${row.number}」仍在呼叫中心队列中，删除后下次同步将重新入库，相关配置需重新维护。确定删除？`,
    okText: '删除',
    okType: 'danger',
    cancelText: '取消',
    onOk: () => {
      rows.value = rows.value.filter((item) => item.id !== row.id);
      message.success('已删除');
    },
  });
}

async function syncFromRonglian() {
  syncing.value = true;
  await new Promise((resolve) => setTimeout(resolve, 900));
  const syncTime = RONGLIAN_NUMBER_SNAPSHOT[0]?.syncedAt ?? formatDateTime();
  const snapshotNumbers = new Set(RONGLIAN_NUMBER_SNAPSHOT.map((item) => item.number));
  const byNumber = new Map(rows.value.map((row) => [row.number, row]));
  let added = 0;
  let expired = 0;

  for (const snapshot of RONGLIAN_NUMBER_SNAPSHOT) {
    const existing = byNumber.get(snapshot.number);
    if (existing) {
      existing.syncedAt = snapshot.syncedAt;
      if (existing.status !== 'active') {
        existing.status = 'active';
        existing.updatedAt = snapshot.syncedAt;
      }
    } else {
      const maxOrder = Math.max(0, ...rows.value.filter((row) => row.status === 'active').map((row) => row.sortOrder));
      rows.value.push({
        id: snapshot.id,
        number: snapshot.number,
        displayName: '',
        sortOrder: maxOrder + 1,
        teamKeys: [],
        remark: '',
        syncedAt: snapshot.syncedAt,
        status: 'active',
        createdAt: snapshot.syncedAt,
        updatedAt: snapshot.syncedAt,
      });
      added += 1;
    }
  }

  for (const row of rows.value) {
    if (!snapshotNumbers.has(row.number) && row.status === 'active') {
      row.status = 'expired';
      row.updatedAt = syncTime;
      expired += 1;
    }
  }
  lastSyncAt.value = syncTime;
  syncing.value = false;
  const summary = [`共同步 ${RONGLIAN_NUMBER_SNAPSHOT.length} 个有效号码`];
  if (added) summary.push(`新增 ${added} 个`);
  if (expired) summary.push(`${expired} 个标为失效`);
  message.success(`同步完成：${summary.join('，')}`);
}
</script>

<template>
  <div class="outbound-number-view">
    <AdminPageHeader
      title="外显号码配置"
      subtitle="统一维护号码顺序、处理组权限及业务维度选号规则"
    >
      <template #actions>
        <span class="sync-meta">
          <span class="sync-time">上次同步 {{ lastSyncAt }}</span>
          <a-tooltip title="从呼叫中心同步外显号码；不在同步结果中的号码将标为失效">
            <QuestionCircleOutlined class="sync-help" />
          </a-tooltip>
        </span>
        <a-button :loading="syncing" @click="syncFromRonglian">
          <template #icon><SyncOutlined /></template>
          同步号码
        </a-button>
      </template>
    </AdminPageHeader>

    <div class="table-card">
      <div class="list-toolbar">
        <div class="fi">
          <span class="fl">号码状态</span>
          <a-select v-model:value="filter.numberStatus" class="tb-ctl sel-w-sm" size="small" :options="numberStatusOptions"  />
        </div>
        <div class="fi">
          <span class="fl">处理组</span>
          <a-select v-model:value="filter.teamKey" class="tb-ctl sel-w-lg" size="small" allow-clear show-search option-filter-prop="label" placeholder="全部" :options="teamFilterOptions"  />
        </div>
        <div class="tb-search">
          <SearchOutlined class="tb-search-ic" />
          <input v-model="filter.keyword" class="tb-search-input" placeholder="搜索外显号码 / 名称 / 备注"  @keyup.enter="tablePage.current = 1" />
        </div>
        <button type="button" class="tb-btn"  @click="resetFilter">
          <ReloadOutlined />
          <span>重置</span>
        </button>
      </div>

      <a-table
        :columns="cols"
        :data-source="list"
        row-key="id"
        :pagination="pagination"
        :scroll="{ x: 1084 }"
        size="middle"
        :row-class-name="(row: OutboundNumberRow) => row.status === 'expired' ? 'row-expired' : ''"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'sequence'">
            <span v-if="record.status === 'active'" class="sequence-cell">
              <b>{{ record.sortOrder }}</b>

            </span>
            <span v-else class="muted">—</span>
          </template>
          <span v-else-if="column.key === 'number'" class="mono" :class="{ 'num-expired': record.status === 'expired' }">{{ record.number }}</span>
          <a-tag v-else-if="column.key === 'status'" :color="NUMBER_STATUS_META[record.status as OutboundNumberStatus].color">{{ NUMBER_STATUS_META[record.status as OutboundNumberStatus].label }}</a-tag>
          <template v-else-if="column.key === 'teams'">
            <a-tooltip color="#fffbeb" :mouse-enter-delay="0.1" :overlay-style="{ maxWidth: '340px' }" :overlay-inner-style="{ maxWidth: '340px', color: '#713f12', fontSize: '12px', lineHeight: '1.6', padding: '10px 12px' }" :title="record.teamNames.length ? record.teamNames.join('、') : '暂未授权处理组'">
              <a-tag :color="record.teamKeys.length ? 'blue' : 'default'">{{ record.teamKeys.length }} 个</a-tag>
            </a-tooltip>
          </template>
          <span v-else-if="column.key === 'remark'" :class="{ muted: !record.remark }">{{ record.remark || '未设置' }}</span>
          <span v-else-if="column.key === 'updatedAt'" class="time-cell">{{ record.updatedAt }}</span>
          <template v-else-if="column.key === 'op'">
            <span v-if="record.status === 'active'" class="sequence-actions">
              <a-tooltip title="上移"><a-button type="text" size="small" aria-label="上移" :disabled="!canMoveNumber(record.id, -1)" @click="moveNumber(record.id, -1)"><ArrowUpOutlined /></a-button></a-tooltip>
              <a-tooltip title="下移"><a-button type="text" size="small" aria-label="下移" :disabled="!canMoveNumber(record.id, 1)" @click="moveNumber(record.id, 1)"><ArrowDownOutlined /></a-button></a-tooltip>
            </span>
            <span v-if="record.status === 'active'" class="act primary" @click="openEdit(record as OutboundNumberRow)">编辑配置</span>
            <span class="act danger" @click="deleteRow(record as OutboundNumberRow)">删除</span>
          </template>
        </template>
        <template #emptyText>
          <a-empty description="暂无匹配号码">
            <a-button v-if="filter.keyword || filter.teamKey || filter.numberStatus !== 'all'" @click="resetFilter">清除筛选</a-button>
          </a-empty>
        </template>
      </a-table>
    </div>

    <div class="rule-card">
      <div class="rule-card-head">
        <div>
          <h3>业务维度选号规则</h3>
          <p>每个业务类型必须配置默认外显号码；产品分类、产品未精确指定时，逐级继承父节点号码。</p>
        </div>
        <div class="rule-head-actions">
          <a-button type="primary" @click="openExactRule()">新增规则</a-button>
        </div>
      </div>

      <div class="list-toolbar rule-list-toolbar">
        <div class="fi"><span class="fl">业务类型</span><a-select class="tb-ctl" v-model:value="ruleFilter.businessKey" size="small" allow-clear show-search option-filter-prop="label" placeholder="全部" :options="businessTypeOptions" style="width: 130px" /></div>
        <div class="fi"><span class="fl">规则维度</span><a-select class="tb-ctl" v-model:value="ruleFilter.dimension" size="small" allow-clear placeholder="全部" :options="['业务类型', '产品分类', '产品'].map(value => ({ value, label: value }))" style="width: 110px" /></div>
        <div class="fi"><span class="fl">外显号码</span><a-select class="tb-ctl" v-model:value="ruleFilter.numberId" size="small" allow-clear show-search option-filter-prop="label" placeholder="全部" :options="activeNumberOptions" style="width: 220px" /></div>
        <div class="tb-search">
          <SearchOutlined class="tb-search-ic" />
          <input v-model="businessTypeKeyword" class="tb-search-input" placeholder="搜索业务 / 分类 / 产品" />
        </div>
        <button type="button" class="tb-btn" @click="ruleFilter.businessKey = undefined; ruleFilter.dimension = undefined; ruleFilter.numberId = undefined; businessTypeKeyword = ''"><ReloadOutlined /><span>重置</span></button>
      </div>

      <a-table class="rules-table" :columns="ruleColumns" :data-source="ruleTableRows" row-key="id" size="middle" :pagination="rulePagination" :scroll="{ x: 950 }">
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'dimension'">
            <span class="rule-dimension" :class="{ exact: !!record.nodeKey }">{{ record.type }}</span>
          </template>
          <template v-else-if="column.key === 'scope'">
            <span class="rule-path"><template v-for="(part, index) in record.scope.split('/')" :key="index"><span v-if="index" class="path-separator">/</span><span :class="{ 'path-leaf': index === record.scope.split('/').length - 1 }">{{ part }}</span></template></span>
          </template>
          <template v-else-if="column.key === 'number'">
            <div class="rule-number" :class="{ unavailable: rows.find(row => row.id === record.numberId)?.status !== 'active' }">
              <span>{{ rows.find(row => row.id === record.numberId)?.displayName || '未命名号码' }}</span>
              <span class="rule-number-divider">·</span>
              <span class="rule-number-value">{{ rows.find(row => row.id === record.numberId)?.number || '号码已失效或未配置' }}</span>
              <a-tag v-if="rows.find(row => row.id === record.numberId)?.status !== 'active'" color="error">号码已失效</a-tag>
            </div>
          </template>
          <template v-else-if="column.key === 'actions'">
            <template v-if="!record.nodeKey">
              <a-button type="link" size="small" @click="openDefaultRule(record.businessKey)">修改</a-button>
            </template>
            <template v-else>
              <a-button type="link" size="small" @click="openExactRule(record.businessKey, record.nodeKey)">修改</a-button>
              <a-button type="link" size="small" danger @click="removeExactRule(record.businessKey, record.nodeKey)">删除</a-button>
            </template>
          </template>
        </template>
      </a-table>
    </div>

    <OpActionModal modal-class="outbound-config-modal" :icon="SettingOutlined" v-model:open="defaultRuleOpen" title="修改默认号码" :width="520" ok-text="保存" cancel-text="取消" @ok="saveDefaultRule">
      <div class="number-context"><span class="context-label">业务类型</span><strong>{{ businessTypeOptions.find(item => item.value === defaultRuleForm.businessKey)?.label }}</strong><span class="context-note">业务类型默认规则</span></div>
      <a-form layout="vertical" class="default-number-form">
        <a-form-item label="外显号码" required extra="该业务下未单独配置的产品分类、产品，将逐级继承此号码。"><a-select v-model:value="defaultRuleForm.numberId" :options="activeNumberOptions" show-search option-filter-prop="label" placeholder="请选择外显号码" /></a-form-item>
      </a-form>
    </OpActionModal>

    <OpActionModal :icon="SettingOutlined"
      v-model:open="exactRuleOpen"
      :title="editingExactNodeKey ? '修改精确选号规则' : '新增规则'"
      :width="560"
      ok-text="保存"
      cancel-text="取消"
      @ok="saveExactRule"
    >
      <a-form layout="vertical">
        <a-form-item label="业务类型" required>
          <a-select
            :value="exactRuleForm.businessKey"
            :options="businessTypeOptions"
            :disabled="!!editingExactNodeKey"
            @change="changeExactBusiness"
          />
        </a-form-item>
        <a-form-item label="产品分类或产品" required extra="选择产品分类时，其下未单独配置的产品将继承该规则。">
          <a-cascader
            v-model:value="exactRuleForm.nodePath"
            :options="exactNodeOptions"
            :disabled="!!editingExactNodeKey"
            change-on-select
            show-search
            placeholder="请选择产品分类或产品"
          />
        </a-form-item>
        <a-form-item label="外显号码" required>
          <a-select v-model:value="exactRuleForm.numberId" :options="activeNumberOptions" placeholder="请选择外显号码" />
        </a-form-item>
      </a-form>
    </OpActionModal>

    <OpActionModal
      modal-class="outbound-config-modal"
      v-model:open="editOpen"
      title="编辑外显号码"
      :subtitle="editing?.number"
      :icon="SettingOutlined"
      :width="editTab === 'groups' ? 820 : 640"
      ok-text="保存"
      cancel-text="取消"
      destroy-on-close
      @ok="saveEdit"
    >
      <a-tabs v-model:active-key="editTab" class="edit-tabs">
        <a-tab-pane key="basic" tab="基础信息">
          <div class="number-context"><span class="context-label">外显号码</span><strong>{{ editing?.number }}</strong><a-tag :color="editing?.status === 'active' ? 'green' : 'default'">{{ editing?.status === 'active' ? '有效' : '失效' }}</a-tag></div>
          <a-form layout="horizontal" :label-col="{ flex: '80px' }" :wrapper-col="{ flex: '1' }" label-align="left" class="edit-form">
            <a-form-item label="展示名称" extra="用于页面顶部号码选择；未设置时直接展示号码"><a-input v-model:value="form.displayName" :maxlength="30" placeholder="如：科大讯飞" /></a-form-item>
            <a-form-item label="备注"><a-textarea v-model:value="form.remark" placeholder="如：合肥本地号、投诉专线" :rows="3" :maxlength="100" show-count /></a-form-item>
          </a-form>
        </a-tab-pane>

        <a-tab-pane key="groups" tab="处理组">
          <div class="tab-summary">
            <div><b>批量授权处理组</b><span>坐席所属任一处理组被授权后，即可在页面顶部选择该号码。</span></div>
            <a-tag color="blue">已选 {{ form.teamKeys.length }}/{{ SERVICE_TEAM_OPTIONS.length }}</a-tag>
          </div>
          <div class="team-picker">
            <div class="team-picker-toolbar">
              <a-input v-model:value="teamKeyword" allow-clear placeholder="搜索处理组名称" style="width: 260px">
                <template #prefix><SearchOutlined /></template>
              </a-input>
              <a-checkbox v-model:checked="onlyAuthorized">仅看已授权（{{ form.teamKeys.length }}）</a-checkbox>
            </div>
            <div class="team-picker-batch">
              <a-checkbox :checked="allVisibleSelected" :indeterminate="someVisibleSelected && !allVisibleSelected" :disabled="!visibleTeams.length" @change="toggleVisibleTeams($event.target.checked)">全选当前结果</a-checkbox>
              <span class="muted">共 {{ visibleTeams.length }} 个处理组</span>
            </div>
            <div class="team-picker-grid">
              <label v-for="team in visibleTeams" :key="team.key" class="team-option" :class="{ selected: form.teamKeys.includes(team.key) }">
                <a-checkbox :checked="form.teamKeys.includes(team.key)" @change="toggleTeam(team.key, $event.target.checked)" />
                <span>{{ team.name }}</span>
              </label>
              <a-empty v-if="!visibleTeams.length" class="team-empty" description="暂无匹配处理组" />
            </div>
          </div>
        </a-tab-pane>

      </a-tabs>
    </OpActionModal>
  </div>
</template>

<style>
.outbound-config-modal .ant-modal-content { padding: 0; border-radius: 10px; overflow: hidden; }
.outbound-config-modal .ant-modal-header { padding: 18px 24px; margin: 0; border-bottom: 1px solid #edf0f4; }
.outbound-config-modal .ant-modal-body { padding: 18px 24px 22px; }
.outbound-config-modal .ant-modal-footer { padding: 12px 24px; margin: 0; border-top: 1px solid #edf0f4; background: #fafbfc; }
.outbound-config-modal .ant-form-item-label > label { font-size: 13px; color: #4b5563; }
.outbound-config-modal .ant-form-item-extra { font-size: 12px; color: #9ca3af; padding-top: 4px; }
.outbound-config-modal .ant-input, .outbound-config-modal .ant-select-selector { border-radius: 6px; }
</style>
<style scoped>
.number-context { display: flex; align-items: center; gap: 12px; padding: 12px 14px; margin: 0 0 22px; background: #f7f9fc; border: 1px solid #edf0f4; border-radius: 6px; }
.context-label { font-size: 12px; color: #8892a2; }
.number-context strong { font-size: 14px; color: #374151; font-weight: 500; font-variant-numeric: tabular-nums; }
.context-note { margin-left: auto; color: #9ca3af; font-size: 12px; }
.default-number-form { padding: 0 2px; }
.default-number-form :deep(.ant-form-item) { margin-bottom: 4px; }

.rules-table { margin: 0 16px 4px; }
.rules-table :deep(.ant-table) { padding: 0; }
.rules-table :deep(.ant-table-thead > tr > th) { background: #f3f4f6; font-size: 12px; font-weight: 600; }
.rules-table :deep(.ant-table-tbody > tr > td) { font-size: 14px; color: #374151; }

.rules-table :deep(.ant-btn-link) { padding-inline: 0; margin-right: 8px; font-size: 13px; }
.rules-table :deep(.ant-btn-link:last-child) { margin-right: 0; }
.rule-dimension { display: inline-block; padding: 1px 7px; border-radius: 4px; background: #f0f5ff; color: #4368a5; font-size: 12px; line-height: 20px; }
.rule-dimension.exact { background: #f5f3ff; color: #7860a5; }
.rule-path { color: #6b7280; line-height: inherit; overflow-wrap: anywhere; }
.path-separator { padding: 0 7px; color: #c4cbd4; }
.rule-path .path-leaf { color: #374151; }
.rule-number { display: flex; align-items: center; gap: 6px; color: #374151; white-space: nowrap; }
.rule-number-divider { color: #b8c0cc; }
.rule-number-value { color: #6b7280; font-size: 13px; font-variant-numeric: tabular-nums; }
.rule-number.unavailable { color: #cf1322; }
.rule-number.unavailable .rule-number-value { color: #cf1322; }

.rule-card {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  overflow: hidden;
}
.rule-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 14px 18px;
  border-bottom: 1px solid #edf0f4;
}
.rule-card-head h3 {
  margin: 0 0 4px;
  font-size: 15px;
  color: #1f2937;
}
.rule-card-head p {
  margin: 0;
  font-size: 12px;
  color: #6b7280;
}
.rule-head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.rule-head-actions :deep(.ant-tag) {
  margin: 0;
}
.rule-list-toolbar {
  margin: 12px;
}
.rule-list-tip {
  flex: 1;
  color: #9ca3af;
  font-size: 12px;
}
.configured-rule-tree {
  padding: 0 16px 16px;
}
.configured-rule-row {
  display: grid;
  grid-template-columns: minmax(280px, 1.4fr) 140px minmax(250px, 1fr) 150px;
  align-items: center;
  min-height: 56px;
  border-bottom: 1px solid #edf0f4;
}
.configured-rule-row > * {
  min-width: 0;
}
.configured-rule-header {
  min-height: 38px;
  background: #f5f6f8;
  color: #6b7280;
  font-size: 12px;
  font-weight: 600;
}
.configured-rule-header > span {
  padding: 0 12px;
}
.business-rule-row {
  margin-top: 8px;
  padding: 0 12px;
  border: 1px solid #e5e7eb;
  border-radius: 6px 6px 0 0;
  background: #f8fafc;
}
.exact-rule-row {
  margin: 0 12px;
  padding: 0 12px;
  background: #fff;
}
.exact-rule-row:last-of-type {
  border-bottom-color: #e5e7eb;
}
.configured-node {
  display: flex;
  align-items: center;
  gap: 8px;
}
.configured-node > div {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.configured-node b {
  overflow: hidden;
  color: #374151;
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.configured-node span {
  overflow: hidden;
  color: #9ca3af;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tree-toggle {
  color: #64748b;
  font-size: 12px;
}
.tree-branch {
  width: 18px;
  color: #cbd5e1;
  text-align: right;
}
.exact-node.product {
  padding-left: 22px;
}
.configured-rule-row :deep(.ant-select) {
  width: calc(100% - 20px);
}
.configured-rule-row :deep(.ant-tag) {
  width: fit-content;
  margin: 0;
}
.exact-rule-actions {
  display: flex;
  align-items: center;
}
.exact-rule-actions :deep(.ant-btn) {
  padding-inline: 5px;
}

.team-picker { border: 1px solid #e5e7eb; border-radius: 6px; overflow: hidden; }
.team-picker-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 12px; }
.team-picker-batch { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; background: #f9fafb; border-block: 1px solid #f0f0f0; font-size: 12px; }
.team-picker-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px 8px; max-height: 350px; overflow-y: auto; padding: 12px; }
.team-option { display: flex; align-items: center; gap: 6px; min-height: 34px; padding: 6px 8px; box-sizing: border-box; border: 1px solid #edf0f4; border-radius: 4px; cursor: pointer; font-size: 12px; line-height: 20px; color: #374151; overflow-wrap: anywhere; }
.team-option:hover { border-color: #91caff; }
.team-option.selected { background: #f5f9ff; border-color: #d6e7ff; }
.team-option :deep(.ant-checkbox-wrapper), .team-picker-toolbar :deep(.ant-checkbox-wrapper), .team-picker-batch :deep(.ant-checkbox-wrapper) { font-size: 12px; }
.team-option :deep(.ant-checkbox) { flex: none; }
.team-empty { grid-column: 1 / -1; }

.outbound-number-view {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 16px 24px;
  min-height: 100%;
}
.outbound-number-view :deep(.admin-page-header) {
  margin-bottom: 0;
}

.sync-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.sync-time {
  font-size: 12px;
  color: #9ca3af;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.sync-help {
  font-size: 14px;
  color: #9ca3af;
  cursor: help;
}
.sync-help:hover {
  color: #1a6fff;
}

.table-card {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  padding: 12px 12px 4px;
}

.list-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 12px;
  padding: 8px 12px;
  background: #f9fafb;
  border: 1px solid #f0f1f3;
  border-radius: 6px;
}
.fi {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}
.fl {
  font-size: 12px;
  color: #6b7280;
  white-space: nowrap;
}
.sel-w-sm { width: 88px !important; }
.sel-w-lg { width: 160px !important; }
.list-toolbar :deep(.tb-ctl.ant-select .ant-select-selector) {
  font-size: var(--flowos-control-font-size);
  border-radius: 6px;
  background: #fff;
}
.tb-search {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 200px;
  height: 28px;
  padding: 0 10px;
  background: #fff;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  box-sizing: border-box;
  flex: none;
  margin-left: auto;
}
.tb-search:focus-within {
  border-color: #1a6fff;
  box-shadow: 0 0 0 2px rgb(26 111 255 / 10%);
}
.tb-search-ic {
  color: #9ca3af;
  font-size: 13px;
  flex: none;
}
.tb-search-input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  font-size: var(--flowos-control-font-size);
  color: #374151;
  background: transparent;
  font-family: inherit;
}
.tb-search-input::placeholder {
  color: #9ca3af;
}
.tb-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 10px;
  background: #fff;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  font-size: 13px;
  color: #374151;
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
  flex: none;
  font-family: inherit;
}
.tb-btn:hover {
  border-color: #1a6fff;
  color: #1a6fff;
}
.tb-btn:disabled {
  color: #b8bec8;
  border-color: #e5e7eb;
  background: #f8f9fa;
  cursor: not-allowed;
}

.sort-tip {
  font-size: 12px;
  color: #1a6fff;
  white-space: nowrap;
}

.sequence-cell {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}
.sequence-cell > b {
  min-width: 16px;
  color: #1a6fff;
  font-variant-numeric: tabular-nums;
}
.sequence-actions {
  margin-right: 8px;
  vertical-align: middle;
  display: inline-flex;
  align-items: center;
}
.sequence-actions :deep(.ant-btn) {
  width: 22px;
  height: 22px;
  padding: 0;
}

.number-cell {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
}
.teams-cell {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  row-gap: 4px;
}
.teams-cell :deep(.ant-tag) {
  margin: 0;
}
.number-cell :deep(.status-tag) {
  margin: 0;
  flex: none;
}
.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 13px;
  font-weight: 500;
  color: #374151;
}
.num-expired {
  color: #9ca3af;
  text-decoration: line-through;
}
.muted {
  color: #9ca3af;
}
.time-cell {
  font-size: 13px;
  color: #6b7280;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.act {
  font-size: 13px;
  color: #6b7280;
  cursor: pointer;
  white-space: nowrap;
  margin-right: 8px;
}
.act:last-child {
  margin-right: 0;
}
.act.primary {
  color: #1a6fff;
}
.act.danger {
  color: #ef4444;
}
.act:hover {
  opacity: 0.75;
}

:deep(.ant-table) {
  padding: 0 4px;
}
:deep(.ant-table table) {
  table-layout: fixed;
}
:deep(.ant-table-thead > tr > th) {
  background: #f3f4f6;
  color: #6b7280;
  font-size: 12px;
  font-weight: 600;
}
:deep(.ant-table-tbody > tr > td) {
  font-size: 14px;
  color: #374151;
}
:deep(.ant-table-tbody > tr.row-expired > td) {
  background: #fafafa;
}
:deep(.ant-tag) {
  margin-inline-end: 4px;
}

.edit-form { padding: 8px 0 4px; margin: 0; }
.edit-form :deep(.ant-form-item) {
  margin-bottom: 14px;
}
.edit-form :deep(.ant-form-item:last-child) {
  margin-bottom: 0;
}

.edit-tabs :deep(.ant-tabs-content-holder) {
  min-height: 0;
}
.edit-tabs :deep(.ant-transfer) {
  display: flex;
  justify-content: center;
}
.edit-tabs :deep(.ant-transfer-list-header-title) {
  font-weight: 600;
}
.edit-tabs :deep(.ant-transfer-list-content-item-text) {
  font-size: 13px;
}

.tab-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
  padding: 12px 14px;
  background: #f8fafc;
  border: 1px solid #edf0f4;
  border-radius: 6px;
}
.tab-summary > div {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.tab-summary b {
  font-size: 14px;
  color: #1f2937;
}
.tab-summary span {
  font-size: 12px;
  color: #6b7280;
}
.tab-summary :deep(.ant-tag) {
  flex: none;
  margin: 0;
}

</style>
