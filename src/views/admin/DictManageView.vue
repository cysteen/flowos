<script setup lang="ts">
import { ref, reactive, computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useTenantStore } from '@/stores/tenant';
import { useFormCatalogsStore, formCatalogFields, formCatalogParentField } from '@/stores/formCatalogs';
import { REGISTRATION_TEMPLATES, type RegistrationFieldKey } from '@/views/tickets/types/businessRegistration';
import { message, Modal } from 'ant-design-vue';
import { PlusOutlined, ImportOutlined, EditOutlined, DeleteOutlined, InboxOutlined } from '@ant-design/icons-vue';

// 字典管理（PRD-52）：左字典类型 + 右字典数据 二级联动；配色；Excel 导入。
interface DictType { dictType: string; name: string; app: string; status: '启用' | '停用'; }
interface DictData { code: string; label: string; value: string; sort: number; status: '启用' | '停用'; colorType: string; remark: string; parentValue?: string; minutes?: number; }

const props = defineProps<{ templateId?: string; fieldKey?: RegistrationFieldKey; embedded?: boolean }>();

const route = useRoute();
const catalogs = useFormCatalogsStore();
const tenant = useTenantStore();
const catalogTemplateId = ref(props.templateId ?? (typeof route.query.template === 'string' ? route.query.template : ''));
const catalogSeed = computed(() => REGISTRATION_TEMPLATES.find((template) => template.id === catalogTemplateId.value));
const scopeOptions = [{ value: '', label: '平台通用字典' }, ...REGISTRATION_TEMPLATES.map((template) => ({ value: template.id, label: template.name }))];

const types = ref<DictType[]>([
  { dictType: 'workorder_status', name: '工单状态', app: '客服系统', status: '启用' },
  { dictType: 'priority', name: '工单优先级', app: '客服系统', status: '启用' },
  { dictType: 'channel_type', name: '渠道类型', app: '客服系统', status: '启用' },
  { dictType: 'customer_level', name: '客户等级', app: '客服系统', status: '启用' },
  { dictType: 'action_type', name: '操作类型', app: '客服系统', status: '启用' },
]);
const selected = ref<string>('workorder_status');
const visibleTypes = computed<DictType[]>(() => catalogSeed.value
  ? formCatalogFields(catalogSeed.value).map((field) => ({ dictType: field.key, name: field.label, app: catalogSeed.value!.name, status: '启用' }))
  : types.value);
watch(catalogTemplateId, () => { selected.value = props.fieldKey ?? visibleTypes.value[0]?.dictType ?? 'workorder_status'; }, { immediate: true });
watch(() => props.fieldKey, (field) => { if (field) selected.value = field; });
watch(() => props.templateId, (template) => { if (template) catalogTemplateId.value = template; });
watch(() => route.query.template, (template) => { if (!props.templateId) catalogTemplateId.value = typeof template === 'string' ? template : ''; });
const parentField = computed(() => catalogSeed.value ? formCatalogParentField(selected.value as RegistrationFieldKey) : undefined);
const parentLabel = computed(() => catalogSeed.value?.fields.find((field) => field.key === parentField.value)?.label ?? '上级选项');
const parentOptions = computed(() => catalogSeed.value && parentField.value ? catalogs.optionRows(catalogSeed.value, parentField.value, true).map((row) => ({ value: row.value, label: row.label })) : []);

const dataMap: Record<string, DictData[]> = reactive({
  // 工单状态字典＝基线 §1 的 25 个可落库子状态 + 刷机单「自动刷机中」（D26，930 教育刷机单），顺序与 BASELINE_STATUSES 一致；
  // colorType 按基线第二列的粗粒度分组给：初始 warning / 处理中 primary / 调研中 info /
  // 审核中 warning / 终态 success（被新单接管的五个终态用 default）。
  workorder_status: [
    { code: 'D01', label: '草稿', value: 'DRAFT', sort: 1, status: '启用', colorType: 'warning', remark: '' },
    { code: 'D02', label: '未认领', value: 'UNCLAIMED', sort: 2, status: '启用', colorType: 'warning', remark: '' },
    { code: 'D03', label: '待响应', value: 'PENDING_RESPONSE', sort: 3, status: '启用', colorType: 'warning', remark: '' },
    { code: 'D04', label: '处理中', value: 'PROCESSING', sort: 4, status: '启用', colorType: 'primary', remark: '' },
    { code: 'D05', label: '调研中', value: 'SURVEYING', sort: 5, status: '启用', colorType: 'info', remark: '' },
    { code: 'D06', label: '申请挂起中', value: 'SUSPEND_APPROVING', sort: 6, status: '启用', colorType: 'warning', remark: '' },
    { code: 'D07', label: '申请关闭中', value: 'CLOSE_APPROVING', sort: 7, status: '启用', colorType: 'warning', remark: '' },
    { code: 'D08', label: '申请强结中', value: 'FORCE_CLOSE_APPROVING', sort: 8, status: '启用', colorType: 'warning', remark: '' },
    { code: 'D09', label: '业务动作审核中', value: 'BIZ_ACTION_APPROVING', sort: 9, status: '启用', colorType: 'warning', remark: '' },
    { code: 'D10', label: '已挂起', value: 'SUSPENDED', sort: 10, status: '启用', colorType: 'primary', remark: 'SLA继续计时' },
    { code: 'D11', label: '已升级技术支持', value: 'ESCALATED_TECH', sort: 11, status: '启用', colorType: 'primary', remark: 'SLA继续计时' },
    { code: 'D12', label: '已升级产研', value: 'ESCALATED_RD', sort: 12, status: '启用', colorType: 'primary', remark: 'SLA继续计时' },
    { code: 'D13', label: '已升级投诉', value: 'ESCALATED_COMPLAINT', sort: 13, status: '启用', colorType: 'default', remark: '' },
    { code: 'D14', label: '已升级外投', value: 'ESCALATED_EXTERNAL', sort: 14, status: '启用', colorType: 'default', remark: '' },
    { code: 'D15', label: '已委派', value: 'DELEGATED', sort: 15, status: '启用', colorType: 'primary', remark: '' },
    { code: 'D16', label: '已退回', value: 'RETURNED', sort: 16, status: '启用', colorType: 'primary', remark: '' },
    { code: 'D17', label: '已转出', value: 'TRANSFERRED_OUT', sort: 17, status: '启用', colorType: 'primary', remark: 'SLA按配置暂停' },
    { code: 'D26', label: '自动刷机中', value: 'AUTO_FLASHING', sort: 18, status: '启用', colorType: 'primary', remark: '刷机单 · SLA继续计时' },
    { code: 'D18', label: '已结案', value: 'SETTLED', sort: 19, status: '启用', colorType: 'success', remark: '' },
    { code: 'D19', label: '已关闭', value: 'CLOSED', sort: 20, status: '启用', colorType: 'success', remark: '' },
    { code: 'D20', label: '已强结', value: 'FORCE_CLOSED', sort: 21, status: '启用', colorType: 'success', remark: '' },
    { code: 'D21', label: '已转咨询', value: 'TRANSFERRED_CONSULT', sort: 22, status: '启用', colorType: 'default', remark: '' },
    { code: 'D22', label: '已转建议', value: 'TRANSFERRED_SUGGESTION', sort: 23, status: '启用', colorType: 'default', remark: '' },
    { code: 'D23', label: '已转商机', value: 'TRANSFERRED_LEAD', sort: 24, status: '启用', colorType: 'default', remark: '' },
    { code: 'D24', label: '已取消', value: 'CANCELLED', sort: 25, status: '启用', colorType: 'success', remark: '' },
    { code: 'D25', label: '直接结案', value: 'DIRECT_SETTLED', sort: 26, status: '启用', colorType: 'success', remark: '' },
  ],
  priority: [
    { code: 'P0', label: 'P0 紧急', value: 'P0', sort: 1, status: '启用', colorType: 'danger', remark: 'VIP+紧急' },
    { code: 'P1', label: 'P1 高', value: 'P1', sort: 2, status: '启用', colorType: 'warning', remark: '' },
    { code: 'P2', label: 'P2 中', value: 'P2', sort: 3, status: '启用', colorType: 'primary', remark: '' },
    { code: 'P3', label: 'P3 低', value: 'P3', sort: 4, status: '启用', colorType: 'default', remark: '' },
  ],
  channel_type: [
    { code: 'C1', label: '在线客服', value: 'web_chat', sort: 1, status: '启用', colorType: 'primary', remark: '' },
    { code: 'C2', label: '电话', value: 'phone', sort: 2, status: '启用', colorType: 'success', remark: '' },
    { code: 'C3', label: '邮件', value: 'email', sort: 3, status: '启用', colorType: 'warning', remark: '' },
  ],
  customer_level: [
    { code: 'L1', label: 'VIP', value: 'vip', sort: 1, status: '启用', colorType: 'danger', remark: '' },
    { code: 'L2', label: '普通', value: 'normal', sort: 2, status: '启用', colorType: 'default', remark: '' },
  ],
  action_type: [
    { code: 'A1', label: '下送', value: 'FORWARD', sort: 1, status: '启用', colorType: 'primary', remark: '→调研中' },
    { code: 'A2', label: '强结', value: 'FORCE_CLOSE', sort: 2, status: '启用', colorType: 'danger', remark: '申请强结中→审批通过→已强结' },
    { code: 'A3', label: '转售后', value: 'TO_AFTERSALE', sort: 3, status: '启用', colorType: 'warning', remark: '→已转出（咨/建/商）' },
  ],
});
const datas = computed<DictData[]>(() => catalogSeed.value
  ? catalogs.optionRows(catalogSeed.value, selected.value as RegistrationFieldKey).map((row) => ({ code: row.id, label: row.label, value: row.value, sort: row.sort, status: row.enabled ? '启用' : '停用', colorType: 'primary', remark: '', parentValue: row.parentValue, minutes: row.minutes ?? catalogSeed.value!.timeLimitMinutes?.[row.value] }))
  : dataMap[selected.value] ?? []);
const selName = computed(() => visibleTypes.value.find((t) => t.dictType === selected.value)?.name ?? '');

const TONE: Record<string, string> = { default: 'default', primary: 'blue', success: 'green', warning: 'orange', danger: 'red', info: 'cyan' };
const baseDataCols = [
  { title: '字典编码', dataIndex: 'code', key: 'code', width: 90 },
  { title: '字典标签', dataIndex: 'label', key: 'label', width: 130 },
  { title: '字典键值', dataIndex: 'value', key: 'value', width: 160 },
  { title: '排序', dataIndex: 'sort', key: 'sort', width: 70 },
  { title: '配色', dataIndex: 'colorType', key: 'colorType', width: 100 },
  { title: '状态', dataIndex: 'status', key: 'status', width: 80 },
  { title: '备注', dataIndex: 'remark', key: 'remark' },
  { title: '操作', key: 'op', width: 110 },
];
const dataCols = computed(() => {
  const columns = baseDataCols.filter((column) => !catalogSeed.value || !['colorType', 'remark'].includes(column.key)).map((column) => catalogSeed.value && column.key === 'code' ? { ...column, ellipsis: true } : column);
  if (catalogSeed.value && parentField.value) columns.splice(3, 0, { title: parentLabel.value, dataIndex: 'parentValue', key: 'parentValue', width: 180 });
  if (catalogSeed.value && selected.value === 'timeLimit') columns.splice(3, 0, { title: '时长（分钟）', dataIndex: 'minutes', key: 'minutes', width: 120 });
  return columns;
});
function pick(t: DictType) { selected.value = t.dictType; }

const COLOR_OPTS = ['default', 'primary', 'success', 'warning', 'danger', 'info'];

// —— 新增字典类型 ——
const typeModalOpen = ref(false);
const tform = reactive({ name: '', dictType: '', app: '客服系统' });
function openAddType() { Object.assign(tform, { name: '', dictType: '', app: '客服系统' }); typeModalOpen.value = true; }
function saveType() {
  if (!tform.name || !tform.dictType) { message.error('请填写类型名称与编码'); return; }
  if (types.value.some((t) => t.dictType === tform.dictType)) { message.error('字典编码已存在'); return; }
  types.value.push({ dictType: tform.dictType, name: tform.name, app: tform.app, status: '启用' });
  dataMap[tform.dictType] = [];
  selected.value = tform.dictType;
  message.success(`字典类型「${tform.name}」已新增`);
  typeModalOpen.value = false;
}

// —— 字典数据 增/改/删 ——
const dataModalOpen = ref(false);
const editingCode = ref<string | null>(null);
const catalogEditingRevision = ref(0);
const dform = reactive<DictData>({ code: '', label: '', value: '', sort: 1, status: '启用', colorType: 'primary', remark: '', parentValue: '' });
watch([catalogTemplateId, selected, () => tenant.currentTenantId], () => { dataModalOpen.value = false; });
function openAddData() {
  if (catalogSeed.value) catalogEditingRevision.value = catalogs.catalogOf(catalogSeed.value).revision;
  editingCode.value = null;
  Object.assign(dform, { code: '', label: '', value: '', sort: datas.value.length + 1, status: '启用', colorType: 'primary', remark: '', parentValue: '', minutes: undefined });
  dataModalOpen.value = true;
}
function openEditData(d: DictData) { if (catalogSeed.value) catalogEditingRevision.value = catalogs.catalogOf(catalogSeed.value).revision; editingCode.value = d.code; Object.assign(dform, { ...d }); dataModalOpen.value = true; }
function saveData() {
  if (catalogSeed.value) {
    const result = catalogs.saveOption(catalogSeed.value, { id: editingCode.value ?? undefined, field: selected.value as RegistrationFieldKey, value: dform.value, label: dform.label, parentValue: dform.parentValue, minutes: dform.minutes, enabled: dform.status === '启用', sort: dform.sort, expectedRevision: catalogEditingRevision.value });
    if (!result.ok) { message.warning(result.message); return; }
    message.success(result.message); dataModalOpen.value = false; return;
  }
  if (!dform.label || !dform.value) { message.error('请填写字典标签与键值'); return; }
  const arr = dataMap[selected.value];
  if (editingCode.value) {
    const i = arr.findIndex((x) => x.code === editingCode.value);
    if (i >= 0) arr[i] = { ...dform };
    message.success('字典数据已更新');
  } else {
    arr.push({ ...dform, code: dform.code || `${selected.value.slice(0, 2).toUpperCase()}${arr.length + 1}` });
    message.success('字典数据已新增');
  }
  dataModalOpen.value = false;
}
function delData(d: DictData) {
  if (catalogSeed.value) { message.info('业务字典保留历史引用，请使用停用'); return; }
  Modal.confirm({
    title: '删除字典数据', icon: null, content: `确定删除「${d.label}」？`,
    okText: '确认删除', okType: 'danger', cancelText: '取消',
    onOk: () => { const arr = dataMap[selected.value]; const i = arr.findIndex((x) => x.code === d.code); if (i >= 0) arr.splice(i, 1); message.success('已删除'); },
  });
}
function toggleCatalogData(d: DictData) {
  if (!catalogSeed.value) return;
  const result = catalogs.setOptionEnabled(catalogSeed.value, d.code, d.status !== '启用');
  if (result.ok) message.success(result.message); else message.warning(result.message);
}

// —— 导入 ——
const importOpen = ref(false);
const importN = ref(0);
function openImport() { importN.value = 0; importOpen.value = true; }
function onImportFile(e: Event) { const f = (e.target as HTMLInputElement).files?.[0]; if (f) { importN.value = Math.max(1, Math.round(f.size / 60)); message.success(`已解析「${f.name}」，识别 ${importN.value} 条`); } }
function doImport() { if (!importN.value) { message.warning('请先选择 Excel/CSV 文件'); return; } message.success(`已导入 ${importN.value} 条字典数据`); importOpen.value = false; }
</script>

<template>
  <div class="dict-manage" :class="{ 'dict-manage--embedded': embedded }">
    <div v-if="!embedded" class="catalog-scope"><span>适用范围</span><a-select v-model:value="catalogTemplateId" :options="scopeOptions" style="width:300px" /><span v-if="catalogSeed" class="scope-note">本表单选项与实体字典共用数据；新增、启停后与业务表单同步</span></div>
    <!-- 左：字典类型 -->
    <div v-if="!embedded" class="left">
      <div class="panel-head"><span>字典类型</span><a-button v-if="!catalogSeed" type="primary" size="small" @click="openAddType"><template #icon><PlusOutlined /></template>新增</a-button></div>
      <div class="type-list">
        <div v-for="t in visibleTypes" :key="t.dictType" class="type-item" :class="{ on: t.dictType === selected }" @click="pick(t)">
          <div class="ti-name">{{ t.name }}</div>
          <div class="ti-code">{{ t.dictType }}</div>
        </div>
      </div>
    </div>

    <!-- 右：字典数据 -->
    <div class="right">
      <div class="panel-head">
        <span>{{ selName }} · 字典数据</span>
        <div class="head-btns">
          <a-button v-if="!catalogSeed" size="small" @click="openImport"><template #icon><ImportOutlined /></template>导入</a-button>
          <a-button type="primary" size="small" @click="openAddData"><template #icon><PlusOutlined /></template>新增数据</a-button>
        </div>
      </div>
      <a-table :columns="dataCols" :data-source="datas" row-key="code" :pagination="false" size="middle">
        <template #bodyCell="{ column, record }">
          <a-tag v-if="column.key === 'colorType'" :color="TONE[(record as DictData).colorType]">{{ (record as DictData).label }}</a-tag>
          <span v-else-if="column.key === 'status'" class="status" :class="(record as DictData).status === '启用' ? 'on' : 'off'">● {{ (record as DictData).status }}</span>
          <template v-else-if="column.key === 'op'">
            <EditOutlined class="op-ic" @click="openEditData(record as DictData)" /><a v-if="catalogSeed" @click="toggleCatalogData(record as DictData)">{{ (record as DictData).status === '启用' ? '停用' : '启用' }}</a><DeleteOutlined v-else class="op-ic danger" @click="delData(record as DictData)" />
          </template>
        </template>
      </a-table>
      <div class="tip">{{ catalogSeed ? '已有字典标签与键值只读；改名时新增选项并停用旧项。上级、排序、时长和状态可维护。停用项不供新选择，历史工单保留已存业务值及归属，可原样保存、结案或修订。产品名称及归属从实体字典的“产品名称”字段配置，与产品管理共用数据。' : '配色所见即所得：业务页标签/徽章按 colorType 渲染。停用项新建时不可选，历史已用值仍正常显示。删除被引用字典项会拦截。' }}</div>
    </div>

    <!-- 新增字典类型 -->
    <a-modal v-model:open="typeModalOpen" title="新增字典类型" :width="460" ok-text="创建" cancel-text="取消" @ok="saveType">
      <a-form layout="vertical" class="d-form">
        <a-form-item label="类型名称" required class="half"><a-input v-model:value="tform.name" placeholder="如：工单状态" /></a-form-item>
        <a-form-item label="字典编码" required class="half"><a-input v-model:value="tform.dictType" placeholder="workorder_status" /></a-form-item>
        <a-form-item label="所属应用" class="full"><a-input v-model:value="tform.app" /></a-form-item>
      </a-form>
    </a-modal>

    <!-- 新增 / 编辑字典数据 -->
    <a-modal v-model:open="dataModalOpen" :title="editingCode ? '编辑字典数据' : '新增字典数据'" :width="520" :ok-text="editingCode ? '保存' : '创建'" cancel-text="取消" @ok="saveData">
      <a-form layout="vertical" class="d-form">
        <a-form-item label="字典标签" required class="half"><a-input v-model:value="dform.label" :disabled="!!catalogSeed && !!editingCode" placeholder="展示文案" /></a-form-item>
        <a-form-item label="字典键值" required class="half"><a-input v-model:value="dform.value" :disabled="!!catalogSeed && !!editingCode" placeholder="存储值 / 枚举码" /></a-form-item>
        <a-form-item v-if="catalogSeed && parentField" :label="parentLabel" required class="full"><a-select v-model:value="dform.parentValue" :options="parentOptions" placeholder="请选择上级选项" /></a-form-item>
        <a-form-item v-if="catalogSeed && selected === 'timeLimit'" label="时长（分钟）" required class="full"><a-input-number v-model:value="dform.minutes" :min="1" :precision="0" placeholder="正整数分钟数，如 30、60、120、1440" style="width:100%" /><div class="scope-note">工单保存时记录时长快照；修改配置不追溯改变已有工单。</div></a-form-item>
        <a-form-item v-if="!catalogSeed" label="编码" class="half"><a-input v-model:value="dform.code" placeholder="留空自动生成" /></a-form-item>
        <a-form-item label="排序" class="half"><a-input-number v-model:value="dform.sort" :min="0" style="width:100%" /></a-form-item>
        <a-form-item v-if="!catalogSeed" label="配色" class="half"><a-select v-model:value="dform.colorType" :options="COLOR_OPTS.map((c)=>({value:c,label:c}))" /></a-form-item>
        <a-form-item label="状态" class="half"><a-radio-group v-model:value="dform.status" button-style="solid"><a-radio-button value="启用">启用</a-radio-button><a-radio-button value="停用">停用</a-radio-button></a-radio-group></a-form-item>
        <a-form-item v-if="!catalogSeed" label="备注" class="full"><a-input v-model:value="dform.remark" placeholder="可选" /></a-form-item>
      </a-form>
    </a-modal>

    <!-- 导入 -->
    <a-modal v-model:open="importOpen" title="导入字典数据" :width="460" ok-text="开始导入" cancel-text="取消" @ok="doImport">
      <label class="dropzone">
        <InboxOutlined class="dz-ic" />
        <div class="dz-main">点击选择 Excel / CSV 文件</div>
        <div class="dz-sub">{{ importN ? `已识别 ${importN} 条` : '首行为表头：标签 / 键值 / 配色 / 备注' }}</div>
        <input type="file" accept=".xlsx,.xls,.csv" hidden @change="onImportFile" />
      </label>
    </a-modal>
  </div>
</template>

<style scoped>
.dict-manage { display: flex; gap: 16px; padding: 16px 24px; min-height: 100%; align-items: flex-start; }
.dict-manage--embedded { padding:0; min-height:0; }
.dict-manage { flex-wrap:wrap; }
.catalog-scope { flex-basis:100%; display:flex; align-items:center; gap:12px; color:#65758c; font-size:13px; }
.scope-note { font-size:12px; color:#94a0b1; }
.left { width: 280px; flex: none; background: #fff; border: 1px solid #e5e7eb; border-radius: 8px; }
.right { flex: 1; min-width: 0; background: #fff; border: 1px solid #e5e7eb; border-radius: 8px; }
.panel-head { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; border-bottom: 1px solid #e5e7eb; font-size: 14px; font-weight: 600; color: #111827; }
.d-form { display: grid; grid-template-columns: 1fr 1fr; gap: 0 18px; }
.d-form .full { grid-column: 1 / -1; }
.d-form :deep(.ant-form-item) { margin-bottom: 14px; }
.dropzone { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 28px; border: 1.5px dashed #d1d5db; border-radius: 10px; cursor: pointer; }
.dropzone:hover { border-color: #1a6fff; background: #f7faff; }
.dz-ic { font-size: 34px; color: #1a6fff; }
.dz-main { font-size: 14px; font-weight: 600; color: #374151; }
.dz-sub { font-size: 12px; color: #9ca3af; }
.head-btns { display: flex; gap: 8px; }
.type-list { padding: 8px; }
.type-item { padding: 10px 12px; border-radius: 6px; cursor: pointer; }
.type-item:hover { background: #f9fafb; }
.type-item.on { background: #eff6ff; }
.ti-name { font-size: 13px; font-weight: 600; color: #374151; }
.type-item.on .ti-name { color: #1a6fff; }
.ti-code { font-size: 11px; color: #9ca3af; margin-top: 2px; font-family: ui-monospace, monospace; }
.status { font-size: 13px; } .status.on { color: #10b981; } .status.off { color: #9ca3af; }
.op-ic { color: #6b7280; cursor: pointer; margin-right: 12px; } .op-ic.danger { color: #ef4444; } .op-ic:hover { opacity: 0.7; }
.tip { font-size: 12px; color: #6b7280; background: #f9fafb; border-top: 1px solid #f0f0f0; padding: 10px 16px; line-height: 1.6; }
:deep(.ant-table-thead > tr > th) { background: #f3f4f6; color: #6b7280; font-size: 12px; font-weight: 600; }
</style>
