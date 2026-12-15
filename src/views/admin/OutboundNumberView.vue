<script setup lang="ts">
import { ref, reactive, computed, watch } from 'vue';
import { message, Modal } from 'ant-design-vue';
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  QuestionCircleOutlined,
  ReloadOutlined,
  SearchOutlined,
  SyncOutlined,
} from '@ant-design/icons-vue';
import AdminPageHeader from '@/components/admin/AdminPageHeader.vue';
import { stdPagination } from '@/config/adminUi';
import {
  NUMBER_STATUS_META,
  OUTBOUND_BUSINESS_TREE,
  OUTBOUND_NUMBERS,
  RONGLIAN_NUMBER_SNAPSHOT,
  SERVICE_TEAM_OPTIONS,
  formatDateTime,
  teamNamesOf,
  type OutboundBusinessNode,
  type OutboundNumberRow,
  type OutboundNumberStatus,
} from '@/mock/outboundNumbers';

const rows = ref<OutboundNumberRow[]>(OUTBOUND_NUMBERS.map((row) => ({
  ...row,
  teamKeys: [...row.teamKeys],
  businessNodeKeys: [...row.businessNodeKeys],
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
  { title: '顺序', key: 'sequence', width: 104, align: 'center' as const },
  { title: '外显号码', dataIndex: 'number', key: 'number', width: 150 },
  { title: '状态', key: 'status', width: 76 },
  { title: '展示名称', dataIndex: 'displayName', key: 'displayName', width: 140, ellipsis: true },
  { title: '授权处理组', key: 'teams', width: 110, align: 'center' as const },
  { title: '直接绑定业务节点', key: 'business', width: 132, align: 'center' as const },
  { title: '工单兜底', key: 'default', width: 88, align: 'center' as const },
  { title: '备注', dataIndex: 'remark', key: 'remark', width: 130, ellipsis: true },
  { title: '更新时间', dataIndex: 'updatedAt', key: 'updatedAt', width: 142 },
  { title: '操作', key: 'op', width: 104, align: 'center' as const },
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

const sorting = ref(false);
const sortSnapshot = ref<Record<string, number>>({});

function startSorting() {
  resetFilter();
  sortSnapshot.value = Object.fromEntries(rows.value.map((row) => [row.id, row.sortOrder]));
  sorting.value = true;
}

function moveNumber(rowId: string, offset: -1 | 1) {
  const activeRows = orderedRows.value.filter((row) => row.status === 'active');
  const index = activeRows.findIndex((row) => row.id === rowId);
  const target = activeRows[index + offset];
  const current = activeRows[index];
  if (!current || !target) return;
  [current.sortOrder, target.sortOrder] = [target.sortOrder, current.sortOrder];
}

function canMoveNumber(rowId: string, offset: -1 | 1) {
  const activeRows = orderedRows.value.filter((row) => row.status === 'active');
  const index = activeRows.findIndex((row) => row.id === rowId);
  return index >= 0 && index + offset >= 0 && index + offset < activeRows.length;
}

function saveSorting() {
  const now = formatDateTime();
  orderedRows.value.filter((row) => row.status === 'active').forEach((row, index) => {
    row.sortOrder = index + 1;
    row.updatedAt = now;
  });
  sorting.value = false;
  message.success('全局展示顺序已保存');
}

function cancelSorting() {
  rows.value.forEach((row) => {
    if (sortSnapshot.value[row.id] != null) row.sortOrder = sortSnapshot.value[row.id];
  });
  sorting.value = false;
}

function setDefaultNumber(row: OutboundNumberRow) {
  if (row.status !== 'active' || row.isDefault) return;
  rows.value.forEach((item) => { item.isDefault = item.id === row.id; });
  row.updatedAt = formatDateTime();
  message.success(`已将 ${row.displayName || row.number} 设为工单兜底号码`);
}

const editOpen = ref(false);
const editTab = ref('groups');
const editing = ref<OutboundNumberRow | null>(null);
const businessKeyword = ref('');
const form = reactive({
  teamKeys: [] as string[],
  businessNodeKeys: [] as string[],
  displayName: '',
  remark: '',
});

const transferData = SERVICE_TEAM_OPTIONS.map((team) => ({ key: team.key, title: team.name }));
function renderTeam(item: { title: string }) { return item.title; }
function transferFilter(inputValue: string, item: { title: string }) {
  return item.title.toLowerCase().includes(inputValue.trim().toLowerCase());
}
function onTeamTransferChange(targetKeys: Array<string | number>) {
  form.teamKeys = targetKeys.map(String);
}

const businessOwnerMap = computed(() => {
  const map = new Map<string, OutboundNumberRow>();
  rows.value.forEach((row) => row.businessNodeKeys.forEach((key) => map.set(key, row)));
  return map;
});

const filteredBusinessTree = computed(() => {
  const keyword = businessKeyword.value.trim().toLowerCase();
  if (!keyword) return OUTBOUND_BUSINESS_TREE;
  return OUTBOUND_BUSINESS_TREE.flatMap((node) => {
    if (node.title.toLowerCase().includes(keyword)) return [node];
    const children = node.children?.filter((child) => child.title.toLowerCase().includes(keyword)) ?? [];
    return children.length ? [{ ...node, children }] : [];
  });
});

function nodeOwner(key: string) {
  return businessOwnerMap.value.get(key);
}
function nodeDisabled(key: string) {
  const owner = nodeOwner(key);
  return !!owner && owner.id !== editing.value?.id;
}
function nodeState(node: OutboundBusinessNode, parent?: OutboundBusinessNode) {
  const owner = nodeOwner(node.key);
  if (owner?.id === editing.value?.id) return '直接绑定';
  if (owner) return `已绑定 ${owner.displayName || owner.number}`;
  if (parent && form.businessNodeKeys.includes(parent.key)) return `继承 ${parent.title}`;
  return '未直接配置';
}
function toggleBusinessNode(key: string, checked: boolean) {
  if (nodeDisabled(key)) return;
  if (checked && !form.businessNodeKeys.includes(key)) form.businessNodeKeys.push(key);
  if (!checked) form.businessNodeKeys = form.businessNodeKeys.filter((item) => item !== key);
}

function openEdit(row: OutboundNumberRow, tab = 'groups') {
  if (row.status === 'expired') return;
  editing.value = row;
  editTab.value = tab;
  businessKeyword.value = '';
  form.teamKeys = [...row.teamKeys];
  form.businessNodeKeys = [...row.businessNodeKeys];
  form.displayName = row.displayName;
  form.remark = row.remark;
  editOpen.value = true;
}

function saveEdit() {
  if (!editing.value) return;
  const row = rows.value.find((item) => item.id === editing.value!.id);
  if (!row) return;
  row.teamKeys = [...form.teamKeys];
  row.businessNodeKeys = [...form.businessNodeKeys];
  row.displayName = form.displayName.trim();
  row.remark = form.remark.trim();
  row.updatedAt = formatDateTime();
  message.success('外显号码配置已保存');
  editOpen.value = false;
}

function deleteRow(row: OutboundNumberRow) {
  if (row.isDefault) {
    message.warning('请先设置其他工单兜底号码，再删除当前号码');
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
        isDefault: false,
        teamKeys: [],
        businessNodeKeys: [],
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
      subtitle="统一维护号码排序、处理组权限及工单业务适用范围"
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
          <a-select v-model:value="filter.numberStatus" class="tb-ctl sel-w-sm" size="small" :options="numberStatusOptions" :disabled="sorting" />
        </div>
        <div class="fi">
          <span class="fl">处理组</span>
          <a-select v-model:value="filter.teamKey" class="tb-ctl sel-w-lg" size="small" allow-clear show-search option-filter-prop="label" placeholder="全部" :options="teamFilterOptions" :disabled="sorting" />
        </div>
        <template v-if="sorting">
          <span class="sort-tip">使用行内箭头调整有效号码顺序</span>
          <a-button size="small" type="primary" @click="saveSorting">保存顺序</a-button>
          <a-button size="small" @click="cancelSorting">取消</a-button>
        </template>
        <a-button v-else size="small" @click="startSorting">调整顺序</a-button>
        <div class="tb-search">
          <SearchOutlined class="tb-search-ic" />
          <input v-model="filter.keyword" class="tb-search-input" placeholder="搜索外显号码 / 名称 / 备注" :disabled="sorting" @keyup.enter="tablePage.current = 1" />
        </div>
        <button type="button" class="tb-btn" :disabled="sorting" @click="resetFilter">
          <ReloadOutlined />
          <span>重置</span>
        </button>
      </div>

      <a-table
        :columns="cols"
        :data-source="list"
        row-key="id"
        :pagination="sorting ? false : pagination"
        :scroll="{ x: 1180 }"
        size="middle"
        :row-class-name="(row: OutboundNumberRow) => row.status === 'expired' ? 'row-expired' : ''"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'sequence'">
            <span v-if="record.status === 'active'" class="sequence-cell">
              <b>{{ record.sortOrder }}</b>
              <span v-if="sorting" class="sequence-actions">
                <a-button type="text" size="small" aria-label="上移" :disabled="!canMoveNumber(record.id, -1)" @click="moveNumber(record.id, -1)"><ArrowUpOutlined /></a-button>
                <a-button type="text" size="small" aria-label="下移" :disabled="!canMoveNumber(record.id, 1)" @click="moveNumber(record.id, 1)"><ArrowDownOutlined /></a-button>
              </span>
            </span>
            <span v-else class="muted">—</span>
          </template>
          <span v-else-if="column.key === 'number'" class="mono" :class="{ 'num-expired': record.status === 'expired' }">{{ record.number }}</span>
          <a-tag v-else-if="column.key === 'status'" :color="NUMBER_STATUS_META[record.status as OutboundNumberStatus].color">{{ NUMBER_STATUS_META[record.status as OutboundNumberStatus].label }}</a-tag>
          <template v-else-if="column.key === 'teams'">
            <a-tooltip :title="record.teamNames.length ? record.teamNames.join('、') : '暂未授权处理组'">
              <a-tag :color="record.teamKeys.length ? 'blue' : 'default'">{{ record.teamKeys.length }} 个</a-tag>
            </a-tooltip>
          </template>
          <template v-else-if="column.key === 'business'">
            <a-tag :color="record.businessNodeKeys.length ? 'blue' : 'default'">{{ record.businessNodeKeys.length }} 个</a-tag>
          </template>
          <template v-else-if="column.key === 'default'">
            <a-radio :checked="record.isDefault" :disabled="record.status !== 'active'" @click="setDefaultNumber(record as OutboundNumberRow)" />
          </template>
          <span v-else-if="column.key === 'remark'" :class="{ muted: !record.remark }">{{ record.remark || '未设置' }}</span>
          <span v-else-if="column.key === 'updatedAt'" class="time-cell">{{ record.updatedAt }}</span>
          <template v-else-if="column.key === 'op'">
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

    <a-modal
      v-model:open="editOpen"
      :title="editing ? `编辑外显号码 · ${editing.number}` : '编辑外显号码'"
      :width="900"
      ok-text="保存"
      cancel-text="取消"
      destroy-on-close
      @ok="saveEdit"
    >
      <a-tabs v-model:active-key="editTab" class="edit-tabs">
        <a-tab-pane key="groups" tab="处理组权限">
          <div class="tab-summary">
            <div><b>批量授权处理组</b><span>坐席所属任一处理组被授权后，即可在页面顶部选择该号码。</span></div>
            <a-tag color="blue">已选 {{ form.teamKeys.length }}/{{ SERVICE_TEAM_OPTIONS.length }}</a-tag>
          </div>
          <a-transfer
            :data-source="transferData"
            :target-keys="form.teamKeys"
            :render="renderTeam"
            :filter-option="transferFilter"
            :titles="['未授权', '已授权']"
            show-search
            :list-style="{ width: '350px', height: '330px' }"
            @change="onTeamTransferChange"
          />
        </a-tab-pane>

        <a-tab-pane key="business" tab="业务适用范围">
          <div class="tab-summary">
            <div><b>绑定业务节点</b><span>只维护直接绑定；子节点未单独配置时，自动继承最近的上级配置。</span></div>
            <a-tag color="blue">直接绑定 {{ form.businessNodeKeys.length }} 个</a-tag>
          </div>
          <a-input v-model:value="businessKeyword" class="business-search" allow-clear placeholder="搜索业务类型 / 产品大类">
            <template #prefix><SearchOutlined /></template>
          </a-input>
          <div class="business-tree">
            <template v-for="root in filteredBusinessTree" :key="root.key">
              <label class="business-row root-row" :class="{ selected: form.businessNodeKeys.includes(root.key), disabled: nodeDisabled(root.key) }">
                <a-checkbox :checked="form.businessNodeKeys.includes(root.key)" :disabled="nodeDisabled(root.key)" @change="toggleBusinessNode(root.key, $event.target.checked)" />
                <span class="business-name">{{ root.title }}</span>
                <span class="business-state">{{ nodeState(root) }}</span>
              </label>
              <label v-for="child in root.children" :key="child.key" class="business-row child-row" :class="{ selected: form.businessNodeKeys.includes(child.key), disabled: nodeDisabled(child.key) }">
                <a-checkbox :checked="form.businessNodeKeys.includes(child.key)" :disabled="nodeDisabled(child.key)" @change="toggleBusinessNode(child.key, $event.target.checked)" />
                <span class="business-name">{{ child.title }}</span>
                <span class="business-state">{{ nodeState(child, root) }}</span>
              </label>
            </template>
          </div>
        </a-tab-pane>

        <a-tab-pane key="basic" tab="基础信息">
          <a-form layout="vertical" class="edit-form">
            <a-form-item label="外显号码"><a-input :value="editing?.number" disabled /></a-form-item>
            <a-form-item label="展示名称" extra="用于页面顶部号码选择和呼叫栏展示"><a-input v-model:value="form.displayName" :maxlength="30" placeholder="如：科大讯飞" /></a-form-item>
            <a-form-item label="备注"><a-textarea v-model:value="form.remark" placeholder="如：合肥本地号、投诉专线" :rows="3" :maxlength="100" show-count /></a-form-item>
          </a-form>
        </a-tab-pane>
      </a-tabs>
    </a-modal>
  </div>
</template>

<style scoped>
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

.edit-form :deep(.ant-form-item) {
  margin-bottom: 14px;
}
.edit-form :deep(.ant-form-item:last-child) {
  margin-bottom: 0;
}

.edit-tabs :deep(.ant-tabs-content-holder) {
  min-height: 420px;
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

.business-search {
  width: 320px;
  margin-bottom: 12px;
}
.business-tree {
  max-height: 340px;
  overflow-y: auto;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
}
.business-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 0 14px;
  border-bottom: 1px solid #f0f1f3;
  cursor: pointer;
  transition: background 0.15s ease;
}
.business-row:last-child {
  border-bottom: none;
}
.business-row:hover {
  background: #f8fafc;
}
.business-row.selected {
  background: #eef5ff;
}
.business-row.disabled {
  color: #9ca3af;
  background: #fafafa;
  cursor: not-allowed;
}
.root-row {
  font-weight: 600;
}
.child-row {
  padding-left: 42px;
  font-weight: 400;
}
.business-name {
  flex: 1;
  min-width: 0;
}
.business-state {
  flex: none;
  font-size: 12px;
  font-weight: 400;
  color: #6b7280;
}
.business-row.selected .business-state {
  color: #1a6fff;
}
.business-row.disabled .business-state {
  color: #9ca3af;
}
</style>
