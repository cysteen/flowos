<script setup lang="ts">
// 坐席画像：概览条 → 筛选 → 左侧坐席列表 → 右侧个人技能与派单配置详情。
// 「去编辑」打开统一派单设置抽屉；批量设置仅调整熟练度和接收派单开关。
import { computed, reactive, ref, watch } from 'vue';
import { EditOutlined, SearchOutlined, TeamOutlined, IdcardOutlined, WarningOutlined, ThunderboltOutlined, HistoryOutlined } from '@ant-design/icons-vue';
import { useDispatchStore } from '@/stores/dispatch';
import { stdPagination } from '@/config/adminUi';
import { DISPATCH_ROLES, PROFICIENCIES, SIGN_IN_STATUSES, normalizeProficiency, type DispatchRole } from '@/views/tickets/types/dispatch';
import PersonalSkillsEditor from './PersonalSkillsEditor.vue';
import { opts, useClock } from './dispatchUi';
import DispatchSettingsDrawer from './DispatchSettingsDrawer.vue';
import BatchProfileModal from './BatchProfileModal.vue';
import './dispatchTheme.css';

const store = useDispatchStore();
const clock = useClock();

const f = reactive<{ group?: string; role?: string; signIn?: string; proficiency?: string; loadMark?: string; unconfigured: boolean; personal?: string; kw: string }>({
  group: undefined, role: undefined, signIn: undefined, proficiency: undefined, loadMark: undefined, unconfigured: false, personal: undefined, kw: '',
});
const groupOpts = computed(() => [{ value: 'all', label: '全部处理组' }, ...store.groups.map((g) => ({ value: g.id, label: g.label }))]);
const personalOpts = [{ value: 'on', label: '个人开关开启' }, { value: 'off', label: '个人开关关闭' }];
const loadMarkOpts = ['正常', '满载', '超限'].map((value) => ({ value, label: value }));
const PROFILE_AUDIT_KINDS = ['个人技能', '人员画像', '熟练度', '个人上限', '个人开关'];

function latestProfileUpdate(name: string) {
  const records = store.audits;
  for (let i = records.length - 1; i >= 0; i -= 1) {
    const record = records[i];
    if (record.target === name && PROFILE_AUDIT_KINDS.includes(record.kind)) return record.at;
  }
  return '—';
}

function viewOf(name: string) {
  const a = store.agentOf(name)!;
  const v = store.agentView(name)!;
  return {
    name: a.name,
    staffNo: a.staffNo,
    roles: a.roles.join('、'),
    roleKeys: a.roles,
    skillLabels: !Array.isArray(a.profile.skills) ? ['全部技能'] : !a.profile.skills.length ? ['不指定技能']
      : a.profile.skills.map((skill) => skill.businessType + ' / ' + skill.productCategory),
    groupLabels: a.groupIds.map((g) => store.groupOf(g)?.label ?? g),
    groups: a.groupIds.map((g) => store.groupOf(g)?.label ?? g).join('、'),
    signIn: a.signIn,
    proficiency: normalizeProficiency(a.proficiency),
    inTransit: v.inTransit,
    cap: v.cap,
    capCustom: a.capOverride != null,
    defaultCapText: v.defaultCapText,
    personalSwitch: a.personalSwitch,
    updatedAt: latestProfileUpdate(a.name),
    skillProfile: a.profile,
    configured: v.profileConfigured,
    overLimit: v.overLimit,
    overAssigned: v.overAssigned,
    full: v.full,
    loadFactor: v.cap ? v.inTransit / v.cap : 0,
    loadMark: v.overLimit ? '超限' : v.full ? '满载' : '正常',
  };
}
type Row = ReturnType<typeof viewOf>;

const all = computed<Row[]>(() => {
  void clock.value;
  return store.agents.map((a) => viewOf(a.name));
});
const rows = computed(() => all.value
  .filter((r) => !f.group || f.group === 'all' || store.agentOf(r.name)!.groupIds.includes(f.group))
  .filter((r) => !f.role || r.roleKeys.includes(f.role as DispatchRole))
  .filter((r) => !f.signIn || r.signIn === f.signIn)
  .filter((r) => !f.proficiency || r.proficiency === f.proficiency)
  .filter((r) => !f.personal || (f.personal === 'on') === r.personalSwitch)
  .filter((r) => !f.loadMark || r.loadMark === f.loadMark)
  .filter((r) => !f.kw.trim() || `${r.name}${r.staffNo}`.includes(f.kw.trim()))
  .filter((r) => !f.unconfigured || !r.configured)
  .sort((a, b) => b.loadFactor - a.loadFactor));

/** 概览数字默认中性；超限 / 超额指派有人时均按风险色强调 */
const OV_ACCENT: Record<string, { accent: string; iconBg: string }> = {
  all: { accent: '#1a6fff', iconBg: '#eff6ff' },
  cfg: { accent: '#0ea5e9', iconBg: '#f0f9ff' },
  over: { accent: '#ef4444', iconBg: '#fef2f2' },
  oa: { accent: '#6366f1', iconBg: '#eef2ff' },
};
const overview = computed(() => {
  const over = all.value.filter((r) => r.overLimit).length;
  const oa = all.value.filter((r) => r.overAssigned).length;
  return [
    { key: 'all', label: '坐席数', value: all.value.length, icon: TeamOutlined, tone: '' },
    { key: 'cfg', label: '已配置技能', value: all.value.filter((r) => r.configured).length, icon: IdcardOutlined, tone: '' },
    { key: 'over', label: '超限', value: over, icon: WarningOutlined, tone: over ? 'is-bad' : '' },
    { key: 'oa', label: '超额指派', value: oa, icon: ThunderboltOutlined, tone: oa ? 'is-bad' : '' },
  ].map((o) => ({ ...o, ...OV_ACCENT[o.key] }));
});

const cols = [
  { title: '姓名', key: 'name', width: 108 },
  { title: '在途 / 上限', key: 'load', width: 80 },
  { title: '负载', key: 'factor', width: 72, align: 'right' as const },
  { title: '负载标记', key: 'loadMark', width: 88 },
  { title: '接收派单', key: 'personalSwitch', width: 82 },
  { title: '熟练度', key: 'proficiency', width: 72 },
  { title: '坐席状态', key: 'signIn', width: 84 },
  { title: '所属组', key: 'groups', width: 140 },
  { title: '技能', key: 'skills', width: 180 },
];

const currentPage = ref(1);
const pageSize = ref(10);
const pagination = computed(() => stdPagination({
  current: currentPage.value,
  pageSize: pageSize.value,
  onChange: (page: number, size: number) => { currentPage.value = page; pageSize.value = size; },
}));
/** 筛选变化回第 1 页；当前页没有数据时退回最后一页 */
watch(f, () => { currentPage.value = 1; });
watch([() => rows.value.length, pageSize], ([n, size]) => {
  currentPage.value = Math.min(currentPage.value, Math.max(1, Math.ceil(n / size)));
});

const selected = ref<string | null>(null);
watch(rows, (rs) => {
  if (!rs.some((r) => r.name === selected.value)) selected.value = rs[0]?.name ?? null;
}, { immediate: true });
const cur = computed(() => (selected.value ? all.value.find((r) => r.name === selected.value) ?? null : null));

const loadPct = (r: Row) => (r.cap ? Math.min(100, Math.round((r.inTransit / r.cap) * 100)) : 0);
const loadStateClass = (r: Row) => ({
  'load-full': r.inTransit === r.cap,
  'load-over': r.inTransit > r.cap,
});
function loadFactorColor(f: number) {
  if (f > 1) return '#ef4444';
  if (f === 1) return '#f59e0b';
  return '#10b981';
}
const SIGN_COLOR: Record<string, string> = { 就绪: '#10b981', 未就绪: '#f97316', 小休: '#f59e0b', 签出: '#9ca3af' };

/* 派单设置抽屉、批量设置与个人配置变更记录。 */
const settingsOpen = ref(false);
const settingsName = ref<string | null>(null);
function goEdit(name: string) { settingsName.value = name; settingsOpen.value = true; }

const selectedKeys = ref<string[]>([]);
const rowSelection = computed(() => ({
  selectedRowKeys: selectedKeys.value,
  onChange: (keys: (string | number)[]) => { selectedKeys.value = keys.map(String); },
}));
const batchOpen = ref(false);

const recordOpen = ref(false);
const profileAudits = computed(() => [...store.audits].filter((a) => PROFILE_AUDIT_KINDS.includes(a.kind)).reverse());
const recordCols = [
  { title: '时间', dataIndex: 'at', key: 'at', width: 160 },
  { title: '操作人', dataIndex: 'operator', key: 'operator', width: 90 },
  { title: '坐席', dataIndex: 'target', key: 'target', width: 90 },
  { title: '修改内容', dataIndex: 'kind', key: 'kind', width: 90 },
  { title: '变更前', dataIndex: 'before', key: 'before', ellipsis: true },
  { title: '变更后', dataIndex: 'after', key: 'after', ellipsis: true },
];
function rowClass(name: string) {
  const c = ['profile-row'];
  if (name === selected.value) c.push('profile-row-active');
  return c.join(' ');
}
</script>

<template>
  <div class="ap">
    <section class="block stat-block">
      <div class="stat-row">
        <div v-for="o in overview" :key="o.key" class="stat-card" :style="{ '--accent': o.accent }">
          <div class="stat-card-inner">
            <div class="stat-main">
              <div class="s-label">{{ o.label }}</div>
              <div class="s-value" :class="o.tone">{{ o.value }}</div>
            </div>
            <div class="stat-icon" :style="{ background: o.iconBg, color: o.accent }">
              <component :is="o.icon" />
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="block profile-split">
      <header class="profile-top-bar">
        <div class="profile-top-lead">
          <h3 class="profile-split-name">坐席画像</h3>
          <span class="profile-split-meta">共 <b>{{ rows.length }}</b> 人 · 负载降序</span>
        </div>
        <div class="pf-filter-grid">
          <a-input v-model:value="f.kw" class="pf-ctl pf-search" placeholder="姓名 / 工号" allow-clear>
            <template #prefix><SearchOutlined class="pf-search-icon" /></template>
          </a-input>
          <a-select v-model:value="f.group" class="pf-ctl pf-sel" :options="groupOpts" placeholder="所属组" allow-clear />
          <a-select v-model:value="f.role" class="pf-ctl pf-sel" :options="opts(DISPATCH_ROLES)" placeholder="角色" allow-clear />
          <a-select v-model:value="f.signIn" class="pf-ctl pf-sel" :options="opts(SIGN_IN_STATUSES)" placeholder="坐席状态" allow-clear />
          <a-select v-model:value="f.proficiency" class="pf-ctl pf-sel" :options="opts(PROFICIENCIES)" placeholder="熟练度" allow-clear />
          <a-select v-model:value="f.loadMark" class="pf-ctl pf-sel" :options="loadMarkOpts" placeholder="负载标记" allow-clear />
          <a-select v-model:value="f.personal" class="pf-ctl pf-sel" :options="personalOpts" placeholder="个人开关" allow-clear />
          <a-checkbox v-model:checked="f.unconfigured" class="pf-unconfigured">技能未配置</a-checkbox>
        </div>
        <div class="ap-hd-btns">
          <a-button size="small" @click="recordOpen = true"><template #icon><HistoryOutlined /></template>变更记录</a-button>
          <a-button size="small" type="primary" :disabled="!selectedKeys.length" @click="batchOpen = true"><template #icon><TeamOutlined /></template>批量设置</a-button>
        </div>
      </header>

      <div class="profile-layout">
        <aside class="profile-list-panel">
          <div class="profile-table-wrap table-shell">
            <a-table
              :columns="cols"
              :data-source="rows"
              row-key="name"
              size="middle"
              :pagination="pagination"
              :row-selection="rowSelection"
              :scroll="{ x: 974 }"
              :row-class-name="(r: Row) => rowClass(r.name)"
              :custom-row="(r: Row) => ({ onClick: () => { selected = r.name; } })"
            >
              <template #bodyCell="{ column, record }">
                <template v-if="column.key === 'name'">
                  <span class="agent-nm">{{ record.name }}</span>
                  <span class="text-muted staff-no">{{ record.staffNo }}</span>
                </template>
                <a-tooltip v-else-if="column.key === 'groups' || column.key === 'skills'" :title="column.key === 'groups' ? record.groups : record.skillLabels.join('、')">
                  <span class="compact-membership"><span class="compact-membership-name">{{ (column.key === 'groups' ? record.groupLabels : record.skillLabels)[0] || '—' }}</span><span v-if="(column.key === 'groups' ? record.groupLabels : record.skillLabels).length > 1" class="compact-membership-count">+{{ (column.key === 'groups' ? record.groupLabels : record.skillLabels).length - 1 }}</span></span>
                </a-tooltip>
                <span v-else-if="column.key === 'load'" class="mono cap-text" :class="loadStateClass(record as Row)">
                  {{ record.inTransit }}/{{ record.cap }}
                </span>
                <span v-else-if="column.key === 'factor'" class="mono factor" :style="{ color: loadFactorColor((record as Row).loadFactor) }">
                  {{ (record as Row).loadFactor.toFixed(2) }}
                </span>
                <a-tag v-else-if="column.key === 'loadMark'" :color="record.loadMark === '正常' ? 'green' : record.loadMark === '超限' ? 'red' : 'orange'" class="cell-tag">
                  {{ record.loadMark }}
                </a-tag>
                <span
                  v-else-if="column.key === 'profileSummary'"
                  class="profile-summary"
                  :class="{ unconfigured: !record.configured }"
                  :title="record.profile"
                >{{ record.profile }}</span>
                <a-tag v-else-if="column.key === 'personalSwitch'" :color="record.personalSwitch ? 'green' : 'default'" class="cell-tag">
                  {{ record.personalSwitch ? '开启' : '关闭' }}
                </a-tag>
                <span v-else-if="column.key === 'proficiency'" class="ap-prof">{{ record.proficiency }}</span>
                <span v-else-if="column.key === 'signIn'" class="status-cell compact">
                  <span class="status-dot" :style="{ background: SIGN_COLOR[record.signIn] ?? '#9ca3af' }" />
                  <span :style="{ color: SIGN_COLOR[record.signIn] ?? '#6b7280' }">{{ record.signIn }}</span>
                </span>
              </template>
            </a-table>
          </div>
        </aside>

        <main class="profile-detail-panel">
          <div v-if="cur" class="pd-body">
            <div class="pd-hd">
              <span class="pd-av">{{ cur.name.slice(0, 1) }}</span>
              <div class="pd-tt">
                <div class="pd-nm">{{ cur.name }}<span class="text-muted">{{ cur.staffNo }}</span></div>
                <div class="pd-grp" :title="cur.groups">{{ cur.groups || '—' }}</div>
              </div>
              <span class="status-cell">
                <span class="status-dot" :style="{ background: SIGN_COLOR[cur.signIn] ?? '#9ca3af' }" />
                <span :style="{ color: SIGN_COLOR[cur.signIn] ?? '#6b7280' }">{{ cur.signIn }}</span>
              </span>
            </div>

            <div class="pd-kpis">
              <div class="pd-kpi blue">
                <div class="pd-kpi-val" :class="{ full: cur.inTransit === cur.cap, over: cur.inTransit > cur.cap }">{{ cur.inTransit }}<small> / {{ cur.cap }}</small></div>
                <div class="pd-kpi-lb">在途 / 上限</div>
              </div>
              <div class="pd-kpi green"><div class="pd-kpi-val">{{ cur.proficiency }}</div><div class="pd-kpi-lb">熟练度</div></div>
              <div class="pd-kpi orange">
                <div class="pd-kpi-val" :class="{ off: !cur.personalSwitch }">{{ cur.personalSwitch ? '开启' : '关闭' }}</div>
                <div class="pd-kpi-lb">个人开关</div>
              </div>
            </div>

            <div class="pd-section pd-section-last">
              <h4 class="pd-sec-title">个人技能</h4>
              <PersonalSkillsEditor :key="cur.staffNo" class="pd-skills" :model-value="cur.skillProfile" readonly />
            </div>

            <div class="pd-foot">
              <a-button type="link" size="small" @click="goEdit(cur.name)"><template #icon><EditOutlined /></template>去编辑 →</a-button>
            </div>
          </div>
          <a-empty v-else description="暂无坐席" class="pd-empty" />
        </main>
      </div>
    </section>

    <DispatchSettingsDrawer v-model:open="settingsOpen" :name="settingsName" />
    <BatchProfileModal v-model:open="batchOpen" :names="selectedKeys" @done="selectedKeys = []" />
    <a-modal v-model:open="recordOpen" title="个人配置变更记录" :width="900" :footer="null">
      <a-table :columns="recordCols" :data-source="profileAudits" row-key="id" size="middle" :pagination="stdPagination()" :locale="{ emptyText: '暂无记录' }">
        <template #bodyCell="{ column, record }">
          <span v-if="column.key === 'before' || column.key === 'after'" :title="record[column.key as string]">{{ record[column.key as string] }}</span>
        </template>
      </a-table>
    </a-modal>
  </div>
</template>

<style scoped>
.ap { display: flex; flex-direction: column; gap: 16px; container-type: inline-size; min-width: 0; }

/* 紧凑概览条，保留异常数字强调。 */
.stat-block { padding: 10px 20px; margin-bottom: 0; }
.stat-row { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0; }
.stat-card { min-width: 0; padding: 0 20px; border-right: 1px solid #eef0f3; }
.stat-card:first-child { padding-left: 0; }
.stat-card:last-child { border-right: 0; }
.stat-card-inner { display: flex; align-items: center; }
.stat-main { display: flex; align-items: baseline; gap: 12px; min-width: 0; }
.stat-icon { display: none; }
.s-label { font-size: 12px; color: #6b7280; line-height: 24px; }
.s-value { font-size: 20px; font-weight: 600; color: #111827; line-height: 28px; font-variant-numeric: tabular-nums; }
.s-value.is-warn { color: #ff7d00; }
.s-value.is-bad { color: #f53f3f; }

/* 主区块 · 左右分栏 */
.profile-split { padding: 16px 20px; margin-bottom: 0; }

.profile-top-bar {
  display: flex; align-items: center; gap: 10px 12px;
  flex-wrap: nowrap;
  overflow-x: auto;
  padding-bottom: 12px;
  margin-bottom: 0;
  border-bottom: 1px solid #f0f2f5;
}
.profile-top-lead {
  display: flex; align-items: baseline; gap: 8px; flex: none;
  padding-right: 4px;
}
.profile-split-name {
  margin: 0;
  font-size: 14px; font-weight: 600; color: #1f2329; line-height: 20px;
  padding-left: 10px; border-left: 3px solid #1a6fff; white-space: nowrap;
}
.profile-split-meta { font-size: 12px; color: #86909c; line-height: 20px; white-space: nowrap; }
.profile-split-meta b { font-weight: 600; color: #1f2329; font-variant-numeric: tabular-nums; }

.pf-filter-grid {
  flex: 1; min-width: 0;
  display: flex; flex-wrap: nowrap; align-items: center; gap: 8px;
}
.pf-search { flex: 0 1 128px; min-width: 96px; }
.pf-sel { flex: 0 1 102px; min-width: 76px; }
.pf-unconfigured { margin: 0; flex: none; font-size: 12px; color: #4e5969; white-space: nowrap; }
.pf-unconfigured :deep(.ant-checkbox + span) { padding-inline-end: 0; }
.pf-search-icon { color: #c9cdd4; font-size: 13px; }

.profile-top-bar :deep(.ant-select-selector),
.profile-top-bar :deep(.ant-input-affix-wrapper) {
  border-radius: 6px !important;
  border-color: #e5e7eb !important;
  background: #fff !important;
  font-size: 12px !important;
}
.profile-top-bar :deep(.ant-select-selector) {
  height: 28px !important;
  padding-inline: 8px !important;
  align-items: center;
}
.profile-top-bar :deep(.ant-input-affix-wrapper) {
  height: 28px !important;
  padding-inline: 8px !important;
}
.profile-top-bar :deep(.ant-input-affix-wrapper > input.ant-input) {
  font-size: 12px !important;
}
.profile-top-bar :deep(.ant-select-selection-item),
.profile-top-bar :deep(.ant-select-selection-placeholder) {
  font-size: 12px !important;
  line-height: 26px !important;
}

.profile-layout {
  display: flex; gap: 12px; margin-top: 12px; align-items: stretch;
  min-height: 480px;
}
.profile-list-panel {
  flex: 1; min-width: 0;
  border: 1px solid #eef0f3; border-radius: 8px; padding: 12px;
  background: #fafbfc; display: flex; flex-direction: column; overflow: hidden;
}

.profile-table-wrap { flex: 1; min-height: 0; overflow: auto; border: 1px solid #eef0f3; border-radius: 8px; background: #fff; }
.profile-list-panel :deep(.ant-table) { font-size: 13px; }
.profile-list-panel :deep(.ant-table-thead > tr > th),
.profile-list-panel :deep(.ant-table-tbody > tr > td) { padding: 10px 12px !important; }
/* 横向滚动表的测量行只用于定列宽，不占高度 */
.profile-list-panel :deep(.ant-table-tbody > tr.ant-table-measure-row > td) { padding: 0 !important; border: 0 !important; }
.profile-list-panel :deep(.ant-table-row) { cursor: pointer; }
.profile-list-panel :deep(.profile-row-active > td) { background: #eff6ff !important; }

.ap-hd-btns { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.ap-hd-btns :deep(.ant-btn) { font-size: 12px; height: 28px; padding-inline: 10px; border-radius: 6px; }
.staff-no { font-size: 12px; margin-left: 4px; color: #9ca3af; }
.ap-prof { font-size: 13px; color: #374151; }
.profile-summary { display: block; max-width: 100%; overflow: hidden; color: #374151; text-overflow: ellipsis; white-space: nowrap; }
.profile-summary.unconfigured { color: #9ca3af; }
.flag-muted { color: #9ca3af; }
.cap-text { font-size: 13px; }
.load-full { color: #ff7d00; font-weight: 600; }
.load-over { color: #f53f3f; font-weight: 600; }
.status-cell.compact { font-size: 13px; gap: 6px; }

.profile-detail-panel {
  flex: 0 0 280px; min-width: 0; min-height: 0; display: flex; flex-direction: column;
  border: 1px solid #e5e7eb; border-radius: 10px; background: #fff; overflow: hidden;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.04);
}
/* 双栏时由左侧表格决定行高，技能数量不撑高整张卡片。 */
@container (width > 1080px) {
  .profile-detail-panel { contain: size; }
}
.pd-body { flex: 1; min-height: 0; padding: 16px 14px 12px; display: flex; flex-direction: column; }
.pd-hd { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; min-width: 0; }
.pd-av { width: 44px; height: 44px; border-radius: 50%; background: #eff6ff; color: #1a6fff; font-size: 16px; font-weight: 600; display: flex; align-items: center; justify-content: center; flex: none; }
.pd-tt { flex: 1; min-width: 0; }
.pd-nm { font-size: 15px; font-weight: 600; color: #111827; }
.pd-grp { font-size: 12px; color: #6b7280; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.pd-kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 16px; }
.pd-kpi { text-align: center; padding: 12px 6px; border-radius: 8px; }
.pd-kpi-val { font-size: 22px; font-weight: 700; line-height: 1.2; }
.pd-kpi-val small { font-size: 13px; font-weight: normal; color: #6b7280; }
.pd-kpi.blue .pd-kpi-val.full { color: #d97706; }
.pd-kpi.blue .pd-kpi-val.over { color: #dc2626; }
.pd-kpi-val.off { color: #9ca3af; }
.pd-kpi-lb { font-size: 12px; color: #6b7280; margin-top: 6px; }
.pd-kpi.blue { background: #eff6ff; } .pd-kpi.blue .pd-kpi-val { color: #1a6fff; }
.pd-kpi.green { background: #ecfdf5; } .pd-kpi.green .pd-kpi-val { color: #059669; }
.pd-kpi.orange { background: #fffbeb; } .pd-kpi.orange .pd-kpi-val { color: #d97706; }

.pd-section { margin-bottom: 16px; }
.pd-section-last { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; margin-bottom: 8px; }
.pd-skills {
  flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior-y: contain;
}
.pd-skills::-webkit-scrollbar { width: 6px; }
.pd-skills::-webkit-scrollbar-track { background: #f3f5f8; border-radius: 4px; }
.pd-skills::-webkit-scrollbar-thumb { background: #b4bfce; border-radius: 4px; }
.pd-skills::-webkit-scrollbar-thumb:hover { background: #8695aa; }
.pd-skills :deep(.ant-tag) { max-width: 100%; overflow-wrap: anywhere; }
.pd-sec-title { font-size: 13px; font-weight: 600; color: #374151; margin: 0 0 12px; }
.kv { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-size: 13px; line-height: 28px; }
.k { color: #6b7280; flex: none; }
.v { color: #111827; text-align: right; }
.kv-tag { margin-left: 8px; font-size: 12px; color: #9ca3af; }
.ld-bar.lg { max-width: none; height: 6px; border-radius: 3px; margin-top: 8px; }
.pd-flags { display: flex; gap: 12px; margin-top: 12px; font-size: 13px; }
.dim { display: flex; gap: 12px; padding: 8px 0; border-bottom: 1px solid #f3f4f6; font-size: 13px; }
.dim:last-child { border-bottom: none; }
.dim-k { width: 64px; flex: none; color: #6b7280; line-height: 22px; }
.dim-v { flex: 1; display: flex; flex-wrap: wrap; gap: 8px; min-width: 0; }
.pd-skill-tag { display: inline-block; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 500; background: #f3f4f6; color: #374151; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dim-any { color: #111827; line-height: 22px; }
.dim-unset { color: #9ca3af; line-height: 22px; }
.pd-foot { text-align: right; border-top: 1px solid #eef0f3; padding-top: 12px; margin-top: auto; }
.pd-empty { padding: 48px 0; }

.profile-list-panel :deep(.ant-table-thead > tr > th) {
  background: #f3f4f6; color: #6b7280; font-size: 12px; font-weight: 600;
}

@container (max-width: 1080px) {
  .profile-layout { flex-direction: column; min-height: 0; }
  .profile-list-panel { flex: none; }
  .profile-detail-panel { flex: none; width: 100%; min-height: 360px; max-height: clamp(360px, 60vh, 600px); }
}
@container (max-width: 560px) {
  .stat-row { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.compact-membership { display: inline-flex; align-items: center; gap: 6px; width: 100%; max-width: 100%; vertical-align: middle; }.compact-membership-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }.compact-membership-count { flex: none; color: #1a6fff; background: #eef4ff; border: 1px solid #c7daff; border-radius: 4px; padding: 0 5px; min-width: 22px; text-align: center; line-height: 18px; font-weight: 500; font-size: 12px; }
</style>
