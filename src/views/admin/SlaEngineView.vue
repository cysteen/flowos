<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import { message, Modal } from 'ant-design-vue';
import dayjs, { type Dayjs } from 'dayjs';
import { PlusOutlined, ImportOutlined, CopyOutlined } from '@ant-design/icons-vue';
import AdminPageHeader from '@/components/admin/AdminPageHeader.vue';
import {
  CAL_STANDARD_ID,
  addCalendar,
  bumpCalendarVersion,
  deactivateCalendar,
  isCalendarReferenced,
  removeCalendar,
  renameCalendar,
  slaCalendars,
  type SlaCalendar,
} from '@/config/slaCalendars';
import { addWorkingMs, applySlaRuntimeConfig, retrySlaScheduler, slaResumeTasks } from '@/stores/slaLedger';
import { useUserStore } from '@/stores/user';
import SlaNotifyRuleList from '@/views/admin/components/sla/SlaNotifyRuleList.vue';
import SlaPreAlertList from '@/views/admin/components/sla/SlaPreAlertList.vue';
import { adminNavActiveKey } from '@/config/adminNav';
import { SERVICE_TYPE_OPTIONS, SERVICE_TYPE_TO_METHODS } from '@/views/tickets/types/operation';

// SLA 引擎非策略子页（PRD-55/56/57）：双层计时 / 挂起规则 / 预警配置 / 升级链 / 达标统计 / 监控看板 / 工作日历。
const route = useRoute();
const activeKey = computed(() => adminNavActiveKey(route.path));
const user = useUserStore();
const canManage = computed(() => ['system-admin', 'ops-admin', 'tenant-admin'].includes(user.roleKey));
const saveBusy = ref(false);
const saveError = ref('');

// 平台固定「双层 SLA（整单 + 节点并行）」，不提供计时模式开关（伪动作，已移除）。
// 节点级时限 = 轻量 OLA（P1），在 SLA 策略内配，不在此页。
// 交互原型使用持久化 mock 配置；正式环境由配置服务下发，并由 SLA 账本服务消费。
function readStoredEngineConfig(): Record<string, any> {
  try {
    const raw = localStorage.getItem('flowos-sla-engine:v1');
    return raw ? JSON.parse(raw) as Record<string, any> : {};
  } catch {
    saveError.value = '历史配置读取失败，当前展示默认配置';
    return {};
  }
}
const storedEngineConfig = readStoredEngineConfig();
const storedMaxSuspendHours = Number(storedEngineConfig.maxSuspendHours);
const maxSuspendHours = ref(Number.isFinite(storedMaxSuspendHours) && storedMaxSuspendHours > 0
  ? Math.min(720, Math.max(1, storedMaxSuspendHours))
  : 168);
const autoResumeEnabled = ref(true);
const demoApproval = ref<'pending' | 'approved' | 'overdue'>('approved');
const demoPlannedHours = ref(48);
const demoElapsedHours = ref(6);
const demoRemainingHours = ref(4);
const demoApprovalOpts = [
  { value: 'pending', label: '申请挂起中（审批中）' },
  { value: 'approved', label: '已挂起（审批通过）' },
  { value: 'overdue', label: '已超时后挂起' },
];
const suspendDemo = computed(() => {
  const paused = demoApproval.value !== 'pending';
  const effectiveHours = Math.max(0, Math.min(demoPlannedHours.value, maxSuspendHours.value));
  const trigger = demoPlannedHours.value <= maxSuspendHours.value ? '预计恢复时间' : '本段最长挂起';
  const resumeAt = dayjs().add(effectiveHours, 'hour');
  const autoAt = resumeAt.format('YYYY-MM-DD HH:mm');
  const accumulated = paused ? demoElapsedHours.value : 0;
  return {
    paused,
    effectiveHours,
    trigger,
    autoAt,
    accumulated,
    deadline: dayjs(addWorkingMs((paused ? resumeAt : dayjs()).valueOf(), demoRemainingHours.value * 3_600_000, CAL_STANDARD_ID)).format('YYYY-MM-DD HH:mm'),
  };
});
const resumeTaskRows = computed(() => Object.values(slaResumeTasks).sort((a, b) => b.updatedAt - a.updatedAt));
const resumeTaskCols = [
  { title: '任务', dataIndex: 'id', key: 'id', width: 230 },
  { title: '工单号', dataIndex: 'ticketNo', key: 'ticketNo', width: 190 },
  { title: '状态', dataIndex: 'status', key: 'status', width: 100 },
  { title: '尝试', dataIndex: 'attempts', key: 'attempts', width: 70 },
  { title: '下次执行', key: 'nextAttemptAt', width: 170 },
  { title: '失败/补偿', dataIndex: 'lastError', key: 'lastError' },
];

// —— 预警与升级：按时效维度配置（整单 + 节点，各时效独立）——
type DueJudgeMode = 'percent' | 'countdown';
type DueCountUnit = '分钟' | '小时';
type ClockKind = 'resp' | 'proc' | 'solve';

interface PreAlertRow {
  id: number;
  minutesBefore: number;
  targets: string[];
  channel: string;
  template: string;
}

interface NotifyRuleRow {
  id: number;
  targets: string[];
  channel: string;
  template: string;
  /** 超时后第 N 分钟提醒一次（0=刚超时；非周期） */
  minutesAfter?: number;
}

interface ClockAlertConfig {
  enabled: boolean;
  dueJudge: { mode: DueJudgeMode; value: number; unit: DueCountUnit };
  preAlertEnabled: boolean;
  preAlerts: PreAlertRow[];
  dueAlertEnabled: boolean;
  dueAlerts: NotifyRuleRow[];
  timeoutEnabled: boolean;
  timeoutAlerts: NotifyRuleRow[];
}

interface ClockDim {
  key: string;
  group: '整单' | '节点';
  label: string;
  kind: ClockKind;
  node?: string;
}

const CHANNELS = ['i讯飞', '短信', '邮件'];
const TARGETS = ['处理人', '班组长'];
const COUNT_UNIT_OPTS: DueCountUnit[] = ['分钟', '小时'];
const NODE_CLOCK_NAMES = ['工单处理', '技术支持'] as const;

const CLOCK_DIMS: ClockDim[] = [
  { key: 'global:resp', group: '整单', label: '整单响应', kind: 'resp' },
  { key: 'global:solve', group: '整单', label: '整单解决', kind: 'solve' },
  ...NODE_CLOCK_NAMES.flatMap((node) => [
    { key: `node:${node}:resp`, group: '节点' as const, label: `${node} · 响应`, kind: 'resp' as const, node },
    { key: `node:${node}:proc`, group: '节点' as const, label: `${node} · 处理`, kind: 'proc' as const, node },
  ]),
];

function tplPair(dim: ClockDim): [string, string] {
  if (dim.kind === 'solve') return ['SLA-解决临期前提醒', 'SLA-解决临期提醒'];
  if (dim.kind === 'proc') return [`SLA-${dim.node}-处理临期前提醒`, `SLA-${dim.node}-处理临期提醒`];
  if (dim.node) return [`SLA-${dim.node}-响应临期前提醒`, `SLA-${dim.node}-响应临期提醒`];
  return ['SLA-响应临期前提醒', 'SLA-响应临期提醒'];
}

function timeoutTpl(dim: ClockDim): string {
  if (dim.kind === 'solve') return 'SLA-解决超时通知';
  if (dim.kind === 'proc') return `SLA-${dim.node}-处理超时通知`;
  if (dim.node) return `SLA-${dim.node}-响应超时通知`;
  return 'SLA-响应超时通知';
}

function defClockConfig(dim: ClockDim): ClockAlertConfig {
  const [preTpl, dueTpl] = tplPair(dim);
  return {
    enabled: dim.group === '整单',
    dueJudge: { mode: 'percent', value: 25, unit: '分钟' },
    preAlertEnabled: true,
    preAlerts: [
      { id: 1, minutesBefore: 20, targets: ['处理人', '班组长'], channel: 'i讯飞', template: preTpl },
      { id: 2, minutesBefore: 10, targets: ['处理人', '班组长'], channel: 'i讯飞', template: preTpl },
    ],
    dueAlertEnabled: true,
    dueAlerts: [
      { id: 1, targets: ['处理人', '班组长'], channel: 'i讯飞', template: dueTpl },
    ],
    timeoutEnabled: true,
    timeoutAlerts: [
      { id: 1, targets: ['班组长'], channel: '短信', template: timeoutTpl(dim), minutesAfter: 0 },
    ],
  };
}

const alertConfigs = ref<Record<string, ClockAlertConfig>>(
  Object.fromEntries(CLOCK_DIMS.map((d) => [d.key, defClockConfig(d)])),
);
const selectedClockKey = ref('global:resp');
const clockSearch = ref('');

const selectedDim = computed(() => CLOCK_DIMS.find((d) => d.key === selectedClockKey.value) ?? CLOCK_DIMS[0]);
const currentClock = computed(() => alertConfigs.value[selectedClockKey.value]);
const currentTemplates = computed(() => tplPair(selectedDim.value));
const timeoutTemplateOpts = computed(() => [{ value: timeoutTpl(selectedDim.value), label: timeoutTpl(selectedDim.value) }]);

const clockGroups = computed(() => {
  const q = clockSearch.value.trim();
  const filtered = q ? CLOCK_DIMS.filter((d) => d.label.includes(q) || d.node?.includes(q)) : CLOCK_DIMS;
  return (['整单', '节点'] as const).map((g) => ({
    group: g,
    items: filtered.filter((d) => d.group === g),
  })).filter((g) => g.items.length);
});

function isClockEnabled(key: string) {
  return alertConfigs.value[key]?.enabled ?? false;
}

function addPreAlert() {
  const cfg = currentClock.value;
  cfg.preAlerts.push({
    id: Date.now(),
    minutesBefore: 5,
    targets: ['处理人', '班组长'],
    channel: 'i讯飞',
    template: currentTemplates.value[0],
  });
}
function delPreAlert(id: number) {
  const cfg = currentClock.value;
  cfg.preAlerts = cfg.preAlerts.filter((r) => r.id !== id);
}

function addDueAlert() {
  const cfg = currentClock.value;
  const dueTpl = currentTemplates.value[1];
  cfg.dueAlerts.push({
    id: Date.now(),
    targets: ['处理人', '班组长'],
    channel: 'i讯飞',
    template: dueTpl,
  });
}
function delDueAlert(id: number) {
  const cfg = currentClock.value;
  cfg.dueAlerts = cfg.dueAlerts.filter((r) => r.id !== id);
}

function addTimeoutAlert() {
  const cfg = currentClock.value;
  const tpl = timeoutTpl(selectedDim.value);
  cfg.timeoutAlerts.push({
    id: Date.now(),
    targets: ['班组长'],
    channel: 'i讯飞',
    template: tpl,
    minutesAfter: 30,
  });
}
function delTimeoutAlert(id: number) {
  const cfg = currentClock.value;
  cfg.timeoutAlerts = cfg.timeoutAlerts.filter((r) => r.id !== id);
}

const channelOpts = CHANNELS.map((c) => ({ value: c, label: c }));
const targetOpts = TARGETS.map((t) => ({ value: t, label: t }));
const preTemplateOpts = computed(() => [{ value: currentTemplates.value[0], label: currentTemplates.value[0] }]);
const dueTemplateOpts = computed(() => [{ value: currentTemplates.value[1], label: currentTemplates.value[1] }]);

// 监控看板（达标统计）已移出 SLA 配置：完整看板归运营看板/数据总览、班组看板（单一算法源）；
// SLA 策略列表页保留轻量达成概览。

// —— 工作日历 ——
interface WorkDay {
  day: string;
  on: boolean;
  amStart: string;
  amEnd: string;
  pmStart: string;
  pmEnd: string;
}
// —— 多套工作日历（共享单一真源；策略下拉同源引用）——
const currentCalId = ref(slaCalendars[0].id);
const selectedCal = computed<SlaCalendar>(() => slaCalendars.find((c) => c.id === currentCalId.value) ?? slaCalendars[0]);
const calSelectOpts = computed(() => slaCalendars.map((c) => ({ value: c.id, label: c.name })));
const workDays = computed(() => selectedCal.value.workDays);
const is724 = computed({
  get: () => selectedCal.value.is724,
  set: (v: boolean) => { if (canManage.value) selectedCal.value.is724 = v; },
});
function onAddCal() {
  if (!canManage.value) { message.warning('当前角色无 SLA 日历维护权限'); return; }
  const cal = addCalendar();
  currentCalId.value = cal.id;
  message.success('已新增日历，请编辑其工作时段并命名');
}
function onDeleteCal() {
  const cal = selectedCal.value;
  if (!canManage.value) { message.warning('当前角色无 SLA 日历维护权限'); return; }
  if (cal.builtin) { message.info('内置日历不可删除'); return; }
  if (isCalendarReferenced(cal.id)) {
    Modal.confirm({
      title: '停用被引用日历',
      content: `「${cal.name}」仍被策略、活跃时钟或未结挂起段引用，不能删除。停用后既有账本继续使用其版本快照，新策略不可再选。`,
      okText: '停用日历',
      onOk: () => { if (deactivateCalendar(cal.id)) message.success('日历已停用，既有运行账本不受影响'); },
    });
    return;
  }
  Modal.confirm({
    title: '删除日历',
    content: `确定删除「${cal.name}」？删除后不可恢复。`,
    okType: 'danger',
    onOk: () => { if (removeCalendar(cal.id)) { currentCalId.value = slaCalendars[0].id; message.success('已删除'); } },
  });
}
const renaming = ref(false);
const renameInput = ref('');
function openRename() {
  if (!canManage.value) { message.warning('当前角色无 SLA 日历维护权限'); return; }
  if (selectedCal.value.builtin) { message.info('内置日历不可重命名'); return; }
  renameInput.value = selectedCal.value.name;
  renaming.value = true;
}
function confirmRename() {
  if (renameCalendar(currentCalId.value, renameInput.value)) { renaming.value = false; message.success('已重命名'); }
  else message.warning('名称不能为空或与其他日历重复');
}
const TIME_OPTS = (() => {
  const opts: { value: string; label: string }[] = [];
  for (let h = 0; h < 24; h++) {
    for (let m = 0; m < 60; m += 15) {
      const t = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      opts.push({ value: t, label: t });
    }
  }
  return opts;
})();
function applyMondayToAll() {
  if (!canManage.value) return;
  const mon = workDays.value.find((d) => d.day === '周一');
  if (!mon) return;
  workDays.value.forEach((d) => {
    d.amStart = mon.amStart;
    d.amEnd = mon.amEnd;
    d.pmStart = mon.pmStart;
    d.pmEnd = mon.pmEnd;
  });
  message.success('已将以周一工作时段应用到全部 7 天');
}
// 节假日按年维护：名称固定，日期/调休逐年不同；可一键导入国务院当年安排。
const holidayYear = ref('2026');
const HOLIDAY_YEARS = ['2026', '2027', '2028'];
let holidaySeq = 0;
interface Holiday { id: number; calendarId: string; name: string; range: [Dayjs, Dayjs] | null; makeup: (Dayjs | null)[]; count: boolean }
function hd(md: string): Dayjs { return dayjs(`${holidayYear.value}-${md}`); }
const defaultHolidays: Holiday[] = [
  { id: ++holidaySeq, calendarId: CAL_STANDARD_ID, name: '元旦', range: [hd('01-01'), hd('01-03')], makeup: [], count: false },
  { id: ++holidaySeq, calendarId: CAL_STANDARD_ID, name: '春节', range: [hd('02-16'), hd('02-22')], makeup: [hd('02-14'), hd('02-28')], count: false },
  { id: ++holidaySeq, calendarId: CAL_STANDARD_ID, name: '清明节', range: [hd('04-04'), hd('04-06')], makeup: [], count: false },
  { id: ++holidaySeq, calendarId: CAL_STANDARD_ID, name: '劳动节', range: [hd('05-01'), hd('05-05')], makeup: [hd('04-26'), hd('05-09')], count: false },
  { id: ++holidaySeq, calendarId: CAL_STANDARD_ID, name: '端午节', range: [hd('06-19'), hd('06-21')], makeup: [], count: false },
  { id: ++holidaySeq, calendarId: CAL_STANDARD_ID, name: '中秋节', range: [hd('09-25'), hd('09-27')], makeup: [], count: false },
  { id: ++holidaySeq, calendarId: CAL_STANDARD_ID, name: '国庆节', range: [hd('10-01'), hd('10-07')], makeup: [hd('09-27'), hd('10-11')], count: false },
];
const storedHolidays = Array.isArray(storedEngineConfig.holidays)
  ? storedEngineConfig.holidays.map((holiday: any): Holiday => ({
    id: Number(holiday.id) || ++holidaySeq,
    calendarId: String(holiday.calendarId || CAL_STANDARD_ID),
    name: String(holiday.name || ''),
    range: Array.isArray(holiday.range) && holiday.range.length === 2
      ? [dayjs(holiday.range[0]), dayjs(holiday.range[1])]
      : null,
    makeup: Array.isArray(holiday.makeup) ? holiday.makeup.map((date: string | null) => date ? dayjs(date) : null) : [],
    count: Boolean(holiday.count),
  }))
  : [];
holidaySeq = Math.max(holidaySeq, ...storedHolidays.map((holiday) => holiday.id), 0);
const holidays = ref<Holiday[]>(storedHolidays.length ? storedHolidays : defaultHolidays);
const visibleHolidays = computed(() => holidays.value.filter((holiday) => holiday.calendarId === currentCalId.value));
// —— 整单解决·服务方式动态调整（全局、独立于标准策略：选定服务方式后动态覆盖策略的优先级默认解决时限）——
type PriK = 'P0' | 'P1' | 'P2' | 'P3';
const PRI_KEYS: PriK[] = ['P0', 'P1', 'P2', 'P3'];
const PRI_COEFF: Record<PriK, number> = { P0: 0.75, P1: 1, P2: 1.25, P3: 1.5 };
const SVC_P1_HOURS: Record<string, number> = {
  与需求人建立联系: 24, 处理人直接解决: 48, 再次流转及后台处理: 72, 需产研侧升级修复: 72, 上门处理: 72,
  首响人直接办理退费: 24, 审核退费: 72, '渠道/第三方退费': 72, '业务线/电商/门店售后': 168,
};
function svcSpread(p1: number): Record<PriK, number> {
  return { P0: Math.ceil(p1 * PRI_COEFF.P0), P1: p1, P2: Math.ceil(p1 * PRI_COEFF.P2), P3: Math.ceil(p1 * PRI_COEFF.P3) };
}
const svcAdjust = ref(false);
let svcRowSeq = 0;
const svcSolve = ref(
  SERVICE_TYPE_OPTIONS.flatMap((serviceType) =>
    (SERVICE_TYPE_TO_METHODS[serviceType] ?? []).map((serviceMethod) => ({
      id: ++svcRowSeq, serviceType, serviceMethod, limits: svcSpread(SVC_P1_HOURS[serviceMethod] ?? 48),
    })),
  ),
);
const svcTypeOpts = SERVICE_TYPE_OPTIONS.map((t) => ({ value: t, label: t }));
function svcMethodOpts(serviceType: string) {
  return (SERVICE_TYPE_TO_METHODS[serviceType] ?? []).map((m) => ({ value: m, label: m }));
}
/** 改服务类型后，若原服务方式不属于新类型则重置为该类型首项 */
function onSvcTypeChange(row: { serviceType: string; serviceMethod: string }) {
  if (!canManage.value) return;
  const methods = SERVICE_TYPE_TO_METHODS[row.serviceType] ?? [];
  if (!methods.includes(row.serviceMethod)) row.serviceMethod = methods[0] ?? '';
}
function addSvcRow() {
  if (!canManage.value) return;
  const serviceType = SERVICE_TYPE_OPTIONS[0];
  const serviceMethod = (SERVICE_TYPE_TO_METHODS[serviceType] ?? [])[0] ?? '';
  svcSolve.value.push({ id: ++svcRowSeq, serviceType, serviceMethod, limits: svcSpread(SVC_P1_HOURS[serviceMethod] ?? 48) });
}
function delSvcRow(id: number) { if (canManage.value) svcSolve.value = svcSolve.value.filter((r) => r.id !== id); }
function recalcSvc() {
  if (!canManage.value) return;
  svcSolve.value.forEach((r) => { r.limits = svcSpread(r.limits.P1); });
  message.success('已按 P1 重算 P0/P2/P3（系数 0.75/1/1.25/1.5）');
}

function importHolidays() { if (canManage.value) message.success(`已导入 ${holidayYear.value} 年国务院法定节假日与调休安排`); }
function addHoliday() { if (canManage.value) holidays.value.push({ id: ++holidaySeq, calendarId: currentCalId.value, name: '', range: null, makeup: [], count: false }); }
function delHoliday(id: number) { if (canManage.value) holidays.value = holidays.value.filter((h) => h.id !== id); }
// 下面两个入参来自节假日表 a-table 的 #bodyCell 插槽，其声明类型是 Record<string, any>，
// 函数体内收窄回本表行类型 Holiday（data-source 即 holidays: Holiday[]）。
function addMakeup(row: Record<string, any>) { if (canManage.value) (row as Holiday).makeup.push(null); }
function delMakeup(row: Record<string, any>, idx: number) { if (canManage.value) (row as Holiday).makeup.splice(idx, 1); }

// 配置短表列（spec §3：a-table size middle + :pagination=false）
const holidayCols = [
  { title: '节日', dataIndex: 'name', key: 'name', width: 120 },
  { title: '放假日期', dataIndex: 'range', key: 'range', width: 230 },
  { title: '调休补班日', dataIndex: 'makeup', key: 'makeup' },
  { title: '是否计时', key: 'count', width: 110 },
  { title: '操作', key: 'op', width: 90 },
];
const calCols = [
  { title: '星期', dataIndex: 'day', key: 'day', width: 72 },
  { title: '是否工作日', key: 'on', width: 100 },
  { title: '工作时段（上午 / 下午）', key: 'time' },
];

async function save() {
  if (!canManage.value) { message.warning('当前角色无 SLA 配置维护权限'); return; }
  saveBusy.value = true;
  saveError.value = '';
  await new Promise((resolve) => window.setTimeout(resolve, 250));
  const calendarsBeforeSave = JSON.stringify(slaCalendars);
  const engineConfigBeforeSave = localStorage.getItem('flowos-sla-engine:v1');
  try {
    slaCalendars.forEach((calendar) => {
      const related = holidays.value.filter((holiday) => holiday.calendarId === calendar.id);
      const closed = new Set<string>();
      const working = new Set<string>();
      related.forEach((holiday) => {
        if (holiday.range && !holiday.count) {
          let cursor = holiday.range[0].startOf('day');
          const end = holiday.range[1].startOf('day');
          while (!cursor.isAfter(end)) {
            closed.add(cursor.format('YYYY-MM-DD'));
            cursor = cursor.add(1, 'day');
          }
        }
        holiday.makeup.forEach((date) => { if (date) working.add(date.format('YYYY-MM-DD')); });
      });
      calendar.closedDates = [...closed];
      calendar.workingDates = [...working];
    });
    bumpCalendarVersion(selectedCal.value.id);
    localStorage.setItem('flowos-sla-engine:v1', JSON.stringify({
      maxSuspendHours: maxSuspendHours.value,
      autoResumeEnabled: true,
      calendars: slaCalendars,
      holidays: holidays.value,
    }));
    if (!applySlaRuntimeConfig(maxSuspendHours.value)) throw new Error('SLA_LEDGER_CONFIG_PERSIST_FAILED');
    message.success('已保存并应用到原型账本计算');
  } catch {
    slaCalendars.splice(0, slaCalendars.length, ...JSON.parse(calendarsBeforeSave) as SlaCalendar[]);
    try {
      if (engineConfigBeforeSave == null) localStorage.removeItem('flowos-sla-engine:v1');
      else localStorage.setItem('flowos-sla-engine:v1', engineConfigBeforeSave);
    } catch {
      // The visible error below remains the retry surface when storage is unavailable.
    }
    saveError.value = '配置保存失败，请检查浏览器存储后重试';
    message.error(saveError.value);
  } finally {
    saveBusy.value = false;
  }
}
</script>

<template>
  <div class="sla-page">
    <!-- ===== 计时规则 ===== -->
    <div v-if="activeKey === 'sla-timing'" class="admin-page">
      <AdminPageHeader
        title="计时规则"
        subtitle="计时规则 = 工作日历底座：定义工作时段、节假日/调休，供全部 SLA 策略共用。"
      >
        <template #actions>
          <a-button v-if="canManage" type="primary" :loading="saveBusy" @click="save">保存</a-button>
        </template>
      </AdminPageHeader>

      <a-alert v-if="saveError" type="error" show-icon :message="saveError" style="margin-bottom: 8px" />

      <div class="content-card">
          <div class="sec-h cal-h">
            <span>SLA 工作日历</span>
            <a-select v-model:value="currentCalId" size="small" style="width:200px" :options="calSelectOpts" />
            <a-button v-if="canManage" size="small" @click="onAddCal"><template #icon><PlusOutlined /></template>新建</a-button>
            <a-button v-if="canManage" size="small" :disabled="selectedCal.builtin" @click="openRename">重命名</a-button>
            <a-button v-if="canManage" size="small" danger :disabled="selectedCal.builtin" @click="onDeleteCal">{{ isCalendarReferenced(selectedCal.id) ? '停用' : '删除' }}</a-button>
            <span class="cal-724"><a-switch v-model:checked="is724" size="small" :disabled="!canManage" /><span class="muted">7×24 连续计时</span></span>
          </div>
          <a-table :columns="calCols" :data-source="workDays" row-key="day" :pagination="false" size="middle" :scroll="{ x: 650 }" :class="{ 'tbl-disabled': is724 }">
            <template #headerCell="{ column }">
              <template v-if="column.key === 'time'">
                <div class="cal-time-th">
                  <span>工作时段（上午 / 下午）</span>
                  <a-button size="small" :disabled="!canManage || is724" @click="applyMondayToAll"><template #icon><CopyOutlined /></template>将周一时段应用到全部 7 天</a-button>
                </div>
              </template>
            </template>
            <template #bodyCell="{ column, record }">
              <a-switch v-if="column.key === 'on'" v-model:checked="record.on" size="small" :disabled="!canManage || is724" />
              <div v-else-if="column.key === 'time'" class="time-slots" :class="{ 'time-slots--off': !record.on }">
                <span class="slot-label">上午</span>
                <a-select v-model:value="record.amStart" size="small" class="time-sel" :options="TIME_OPTS" :disabled="!canManage || is724" />
                <span class="slot-sep">—</span>
                <a-select v-model:value="record.amEnd" size="small" class="time-sel" :options="TIME_OPTS" :disabled="!canManage || is724" />
                <span class="slot-divider" />
                <span class="slot-label">下午</span>
                <a-select v-model:value="record.pmStart" size="small" class="time-sel" :options="TIME_OPTS" :disabled="!canManage || is724" />
                <span class="slot-sep">—</span>
                <a-select v-model:value="record.pmEnd" size="small" class="time-sel" :options="TIME_OPTS" :disabled="!canManage || is724" />
              </div>
            </template>
          </a-table>
          <a-modal v-model:open="renaming" title="重命名日历" ok-text="保存" cancel-text="取消" @ok="confirmRename">
            <a-input v-model:value="renameInput" placeholder="请输入日历名称" allow-clear @press-enter="confirmRename" />
          </a-modal>

          <div class="sec-h mt2">节假日 / 调休
            <span class="hd-actions">
              <span class="muted">年份</span>
              <a-select v-model:value="holidayYear" size="small" style="width:92px" :options="HOLIDAY_YEARS.map((y) => ({ value: y, label: y + ' 年' }))" />
              <a-button v-if="canManage" size="small" @click="importHolidays"><template #icon><ImportOutlined /></template>导入国务院安排</a-button>
              <a-button v-if="canManage" size="small" type="primary" @click="addHoliday"><template #icon><PlusOutlined /></template>新增假期</a-button>
            </span>
          </div>
          <a-table :columns="holidayCols" :data-source="visibleHolidays" row-key="id" :pagination="false" size="middle" :scroll="{ x: 680 }">
            <template #bodyCell="{ column, record }">
              <a-input v-if="column.key === 'name'" v-model:value="record.name" size="small" placeholder="节日名称" :disabled="!canManage" />
              <a-range-picker v-else-if="column.key === 'range'" v-model:value="record.range" size="small" format="MM-DD" :placeholder="['放假开始', '结束']" style="width:100%" :disabled="!canManage" />
              <div v-else-if="column.key === 'makeup'" class="makeup-cell">
                <span v-if="!record.makeup.length" class="muted">无补班</span>
                <span v-for="(m, idx) in record.makeup" :key="idx" class="makeup-item">
                  <a-date-picker v-model:value="record.makeup[idx]" size="small" format="MM-DD" placeholder="补班日" style="width:104px" :disabled="!canManage" />
                  <a-button v-if="canManage" type="text" size="small" danger class="makeup-del" @click="delMakeup(record, idx)">×</a-button>
                </span>
                <a-button v-if="canManage" type="link" size="small" @click="addMakeup(record)"><template #icon><PlusOutlined /></template>补班日</a-button>
              </div>
              <a-switch v-else-if="column.key === 'count'" v-model:checked="record.count" size="small" checked-children="计时" un-checked-children="休息" :disabled="!canManage" />
              <a-button v-else-if="column.key === 'op' && canManage" type="link" size="small" danger @click="delHoliday(record.id)">删除</a-button>
            </template>
          </a-table>

          <div class="sec-h mt2">挂起停表（全局）
            <span class="prototype-flag">持久化交互原型 · 正式环境需接审批、账本与调度服务</span>
          </div>
          <div class="stop-clock-grid">
            <section class="stop-rule-panel">
              <div class="rule-row"><span class="rule-label">停表触发</span><strong>审批通过，工单进入“已挂起”</strong></div>
              <div class="rule-row"><span class="rule-label">审批期间</span><span>“申请挂起中”照常计时，不提前停表</span></div>
              <div class="rule-row"><span class="rule-label">冻结范围</span><span>整单首响、整单解决及所有活跃节点钟</span></div>
              <div class="rule-row">
                <span class="rule-label">最长挂起</span>
                <a-input-number v-model:value="maxSuspendHours" :min="1" :max="720" size="small" style="width:90px" :disabled="!canManage" />
                <span>小时（全租户统一）</span>
              </div>
              <div class="rule-row">
                <span class="rule-label">自动恢复</span>
                <a-switch v-model:checked="autoResumeEnabled" size="small" disabled />
                <span>强制开启；预计恢复时间与本段最长挂起到期时间取较早者</span>
              </div>
              <div class="rule-row"><span class="rule-label">恢复重排</span><span>冻结剩余工作时长，从恢复时刻按各钟工作日历重排截止</span></div>
              <div class="rule-row"><span class="rule-label">超时再挂起</span><span>保留已超时事实与负值，追加“已暂停”标识，不重复触发超时</span></div>
            </section>

            <section class="stop-demo-panel">
              <div class="demo-title">停表计算演示</div>
              <div class="demo-fields">
                <label><span>工单状态</span><a-select v-model:value="demoApproval" size="small" :options="demoApprovalOpts" /></label>
                <label><span>预计恢复（小时后）</span><a-input-number v-model:value="demoPlannedHours" :min="1" :max="720" size="small" /></label>
                <label><span>本段已挂起</span><a-input-number v-model:value="demoElapsedHours" :min="0" :max="720" size="small" /></label>
                <label><span>冻结剩余工作时长</span><a-input-number v-model:value="demoRemainingHours" :min="0.5" :step="0.5" size="small" /></label>
              </div>
              <div class="demo-result" :class="{ 'demo-result--running': !suspendDemo.paused, 'demo-result--over': demoApproval === 'overdue' }">
                <div><span>当前钟状态</span><strong>{{ suspendDemo.paused ? (demoApproval === 'overdue' ? '已超时 · 已暂停' : '已暂停') : '计时中' }}</strong></div>
                <div><span>累计暂停</span><strong>{{ suspendDemo.accumulated }} 小时</strong></div>
                <div><span>本段上限</span><strong>{{ maxSuspendHours }} 小时（不扣历史段）</strong></div>
                <div><span>自动恢复</span><strong>{{ suspendDemo.paused ? `${suspendDemo.autoAt}（${suspendDemo.trigger}）` : '不适用' }}</strong></div>
                <div><span>日历重排截止</span><strong>{{ suspendDemo.paused ? suspendDemo.deadline : '按当前截止继续' }}</strong></div>
              </div>
              <div class="demo-note">演示按当前时间计算；正式实现应由统一 SLA 账本与工作日历服务计算。</div>
            </section>
          </div>

          <div class="sec-h mt2">自动恢复任务台账
            <span class="prototype-flag">页面进入扫描 + 持久化重试；生产环境由服务端调度器承接</span>
            <span class="hd-actions"><a-button size="small" @click="retrySlaScheduler">重试失败任务</a-button></span>
          </div>
          <a-table :columns="resumeTaskCols" :data-source="resumeTaskRows" row-key="id" :pagination="false" size="small" :scroll="{ x: 880 }">
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'nextAttemptAt'">{{ record.nextAttemptAt >= Number.MAX_SAFE_INTEGER ? '待人工补偿' : dayjs(record.nextAttemptAt).format('YYYY-MM-DD HH:mm:ss') }}</template>
              <template v-else-if="column.key === 'lastError'">{{ record.lastError || '—' }}</template>
            </template>
            <template #emptyText>暂无自动恢复任务</template>
          </a-table>

          <div class="sec-h mt2">整单解决 · 服务方式动态调整（选填）
            <a-switch v-model:checked="svcAdjust" size="small" style="margin-left:8px" :disabled="!canManage" />
            <span v-if="svcAdjust && canManage" class="hd-actions">
              <a-button size="small" type="primary" @click="addSvcRow"><template #icon><PlusOutlined /></template>新增服务方式</a-button>
              <a-button size="small" @click="recalcSvc">按 P1 重算 P0/P2/P3</a-button>
            </span>
          </div>
          <template v-if="svcAdjust">
            <div class="svc-scroll"><table class="svc-matrix">
              <thead><tr><th style="width:160px">服务类型</th><th style="width:200px">服务方式</th><th v-for="pk in PRI_KEYS" :key="pk">{{ pk }}</th><th style="width:64px">操作</th></tr></thead>
              <tbody>
                <tr v-for="row in svcSolve" :key="row.id">
                  <td><a-select v-model:value="row.serviceType" :options="svcTypeOpts" size="small" style="width:150px" :disabled="!canManage" @change="onSvcTypeChange(row)" /></td>
                  <td><a-select v-model:value="row.serviceMethod" :options="svcMethodOpts(row.serviceType)" size="small" style="width:190px" placeholder="选择服务方式" :disabled="!canManage" /></td>
                  <td v-for="pk in PRI_KEYS" :key="pk"><a-input-number v-model:value="row.limits[pk]" :min="1" size="small" style="width:56px" :disabled="!canManage" /> <span class="uh">h</span></td>
                  <td><a-button v-if="canManage" type="link" size="small" danger @click="delSvcRow(row.id)">删除</a-button></td>
                </tr>
                <tr v-if="!svcSolve.length"><td :colspan="PRI_KEYS.length + 3" class="svc-empty">暂无服务方式，点「新增服务方式」添加</td></tr>
              </tbody>
            </table></div>
          </template>
          <div v-else class="svc-off-hint">关闭时整单解决时限按策略的优先级配置执行；开启后可对各服务方式细化到 P0–P3。</div>
      </div>
    </div>

    <!-- ===== 预警与升级 ===== -->
    <div v-else-if="activeKey === 'sla-escalate'" class="admin-page">
      <AdminPageHeader
        title="预警与升级"
        subtitle="预警与升级 = 按 SLA 时效配置临期判定、临期前提醒、临期预警与超时升级；升级动作在 SLA 引擎内闭环，与规则引擎升级路由区分。"
      />

      <div class="content-card content-card--alert">
          <div class="alert-layout">
            <aside class="clock-nav">
              <a-input v-model:value="clockSearch" size="small" placeholder="搜索时效" allow-clear class="clock-search" />
              <div v-for="grp in clockGroups" :key="grp.group" class="clock-nav-group">
                <div class="clock-nav-label">{{ grp.group }}</div>
                <div
                  v-for="dim in grp.items"
                  :key="dim.key"
                  class="clock-nav-item"
                  :class="{ on: selectedClockKey === dim.key, off: !isClockEnabled(dim.key) }"
                  @click="selectedClockKey = dim.key"
                >
                  <span class="clock-nav-text">{{ dim.label }}</span>
                  <a-switch
                    v-model:checked="alertConfigs[dim.key].enabled"
                    size="small"
                    @click.stop
                  />
                </div>
              </div>
            </aside>

            <div class="alert-main">
              <div class="alert-main-h">
                <div class="alert-title-wrap">
                  <span class="alert-group-tag">{{ selectedDim.group }}</span>
                  <h3 class="alert-title">{{ selectedDim.label }}</h3>
                  <span class="alert-status" :class="currentClock.enabled ? 'on' : 'off'">
                    {{ currentClock.enabled ? '预警已启用' : '仅计时' }}
                  </span>
                </div>
                <a-button v-if="canManage" type="primary" :loading="saveBusy" @click="save">保存配置</a-button>
              </div>

              <template v-if="currentClock.enabled">
              <div class="alert-steps">
                <!-- 临期界定 -->
                <section class="step-card step-card--compact">
                  <div class="due-judge-bar">
                    <span class="due-judge-label">临期界定</span>
                    <a-radio-group v-model:value="currentClock.dueJudge.mode" size="small" class="due-radio-group">
                      <a-radio value="percent">到期百分比</a-radio>
                      <a-radio value="countdown">到期倒计时</a-radio>
                    </a-radio-group>
                    <div v-if="currentClock.dueJudge.mode === 'percent'" class="due-params">
                      <span class="due-param-text">剩余 ≤</span>
                      <a-input-number
                        v-model:value="currentClock.dueJudge.value"
                        :min="1"
                        :max="99"
                        size="small"
                        class="due-param-input"
                      />
                      <span class="due-param-text">%</span>
                    </div>
                    <div v-else class="due-params">
                      <span class="due-param-text">剩余 ≤</span>
                      <a-input-number
                        v-model:value="currentClock.dueJudge.value"
                        :min="1"
                        size="small"
                        class="due-param-input"
                      />
                      <a-select
                        v-model:value="currentClock.dueJudge.unit"
                        size="small"
                        class="due-param-unit"
                        :options="COUNT_UNIT_OPTS.map((u) => ({ value: u, label: u }))"
                      />
                    </div>
                  </div>
                </section>

                <!-- 临期前提醒 -->
                <section class="step-card">
                  <div class="step-card-head">
                    <div class="step-head-text">
                      <span class="step-title">临期前提醒</span>
                      <span class="step-desc">在到期前按时间节点逐级通知，可配置多条</span>
                    </div>
                    <div class="step-card-actions">
                      <a-button
                        v-if="currentClock.preAlertEnabled"
                        type="link"
                        size="small"
                        class="step-action"
                        @click="addPreAlert"
                      >
                        <template #icon><PlusOutlined /></template>添加提醒
                      </a-button>
                      <a-switch v-model:checked="currentClock.preAlertEnabled" size="small" class="step-switch" />
                    </div>
                  </div>
                  <div v-if="currentClock.preAlertEnabled" class="step-card-body step-card-body--flush">
                    <SlaPreAlertList
                      v-if="currentClock.preAlerts.length"
                      v-model:items="currentClock.preAlerts"
                      :target-opts="targetOpts"
                      :channel-opts="channelOpts"
                      :template-opts="preTemplateOpts"
                      @remove="delPreAlert"
                    />
                    <div v-else class="step-card-body step-card-body--muted">暂无提醒，点「添加提醒」新增</div>
                  </div>
                  <div v-else class="step-card-body step-card-body--muted">
                    已关闭临期前提醒，到期前不发送通知
                  </div>
                </section>

                <!-- 临期预警 -->
                <section class="step-card">
                  <div class="step-card-head">
                    <div class="step-head-text">
                      <span class="step-title">临期预警</span>
                      <span class="step-desc">到达临期判定时立即通知，可配置多条</span>
                    </div>
                    <div class="step-card-actions">
                      <a-button
                        v-if="currentClock.dueAlertEnabled"
                        type="link"
                        size="small"
                        class="step-action"
                        @click="addDueAlert"
                      >
                        <template #icon><PlusOutlined /></template>添加预警
                      </a-button>
                      <a-switch v-model:checked="currentClock.dueAlertEnabled" size="small" class="step-switch" />
                    </div>
                  </div>
                  <div v-if="currentClock.dueAlertEnabled" class="step-card-body step-card-body--flush">
                    <SlaNotifyRuleList
                      v-if="currentClock.dueAlerts.length"
                      v-model:items="currentClock.dueAlerts"
                      tag-prefix="预警"
                      summary="临期时通知"
                      tone="warn"
                      :target-opts="targetOpts"
                      :channel-opts="channelOpts"
                      :template-opts="dueTemplateOpts"
                      @remove="delDueAlert"
                    />
                    <div v-else class="step-card-body step-card-body--muted">暂无预警，点「添加预警」新增</div>
                  </div>
                  <div v-else class="step-card-body step-card-body--muted">
                    已关闭临期预警，到达临期判定时不发送通知
                  </div>
                </section>

                <!-- 超时升级 -->
                <section class="step-card step-card--timeout">
                  <div class="step-card-head">
                    <div class="step-head-text">
                      <span class="step-title">超时升级</span>
                      <span class="step-desc">超时后按「超时后 N 分钟」一次性通知，可配置多条（与临期前同构，非周期催办）</span>
                    </div>
                    <div class="step-card-actions">
                      <a-button
                        v-if="currentClock.timeoutEnabled"
                        type="link"
                        size="small"
                        class="step-action"
                        @click="addTimeoutAlert"
                      >
                        <template #icon><PlusOutlined /></template>添加升级
                      </a-button>
                      <a-switch v-model:checked="currentClock.timeoutEnabled" size="small" class="step-switch" />
                    </div>
                  </div>
                  <div v-if="currentClock.timeoutEnabled" class="step-card-body step-card-body--flush">
                    <SlaNotifyRuleList
                      v-if="currentClock.timeoutAlerts.length"
                      v-model:items="currentClock.timeoutAlerts"
                      tag-prefix="升级"
                      summary="超时通知"
                      tone="danger"
                      :show-after-offset="true"
                      :target-opts="targetOpts"
                      :channel-opts="channelOpts"
                      :template-opts="timeoutTemplateOpts"
                      @remove="delTimeoutAlert"
                    />
                    <div v-else class="step-card-body step-card-body--muted">暂无升级规则，点「添加升级」新增</div>
                  </div>
                  <div v-else class="step-card-body step-card-body--muted">
                    已关闭超时升级，超时后仅标记 SLA 违约，不发送通知
                  </div>
                </section>
              </div>
              </template>
              <div v-else class="alert-empty">
                <div class="alert-empty-icon">⏱</div>
                <p class="alert-empty-title">未启用预警策略</p>
                <p class="alert-empty-text">该时效仅参与 SLA 计时，不触发临期提醒与超时升级</p>
                <a-button size="small" type="primary" ghost @click="alertConfigs[selectedClockKey].enabled = true">启用预警</a-button>
              </div>
            </div>
          </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sla-page { display: flex; flex-direction: column; min-width: 0; min-height: 100%; }
.admin-page { display: flex; flex-direction: column; min-width: 0; gap: 16px; padding: 16px 24px; }
.content-card { min-width: 0; overflow: hidden; background: #fff; border: 1px solid #e5e7eb; border-radius: 8px; padding: 20px 24px; }
.content-card--alert { padding: 0; overflow: hidden; }
.admin-page :deep(.admin-page-header) { margin-bottom: 0; }
.svc-empty { text-align: center; color: #9ca3af; padding: 14px; }
.svc-scroll { width: 100%; overflow-x: auto; }
.svc-matrix { width: 100%; min-width: 700px; border-collapse: collapse; margin-bottom: 8px; }
.svc-matrix th, .svc-matrix td { border: 1px solid #e5e7eb; padding: 6px 10px; font-size: 13px; text-align: center; }
.svc-matrix th { background: #f9fafb; color: #6b7280; font-weight: 600; }
.svc-matrix .rowh { background: #f9fafb; font-weight: 600; color: #111827; }
.svc-matrix .mcell { text-align: left; color: #374151; }
.svc-matrix .uh { color: #9ca3af; font-size: 12px; }
.sec-h { font-size: 13px; font-weight: 600; color: #111827; margin-bottom: 12px; padding-left: 10px; border-left: 3px solid #1a6fff; line-height: 1.4; display: flex; align-items: center; }
.cal-h { gap: 8px; flex-wrap: wrap; }
.cal-724 { margin-left: auto; display: flex; align-items: center; gap: 6px; font-weight: 400; }
.makeup-cell { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.makeup-item { display: inline-flex; align-items: center; }
.makeup-del { padding: 0 4px; }
.sec-h.mt2 { margin-top: 24px; }
.intro { font-size: 12px; color: #6b7280; background: #f9fafb; border: 1px solid #f0f0f0; border-radius: 6px; padding: 8px 12px; margin-bottom: 14px; line-height: 1.6; }
.mb { margin-bottom: 14px; } .mt { margin-top: 14px; }
.muted { color: #9ca3af; }
.svc-off-hint { color: #9ca3af; font-size: 12px; line-height: 1.6; }
.tbl-disabled { opacity: 0.5; }
.cal-time-th { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; }
.cal-time-th :deep(.ant-btn) { font-weight: 400; }
.time-slots {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: nowrap;
  padding: 2px 0;
  white-space: nowrap;
}
.time-slots--off { opacity: 0.72; }
.slot-label { font-size: 12px; color: #6b7280; flex: none; }
.slot-sep { font-size: 12px; color: #9ca3af; flex: none; }
.slot-divider { width: 10px; flex: none; }
.time-sel { width: 76px !important; flex: none; }
.time-slots :deep(.ant-select-selector) { padding: 0 6px !important; }
.content-card--alert .alert-layout { border: none; border-radius: 0; }
.alert-layout { display: flex; gap: 0; min-height: 560px; }
.clock-nav {
  width: 200px; flex: none; background: #f8fafc; border-right: 1px solid #e5e7eb;
  padding: 12px 0; display: flex; flex-direction: column; gap: 4px; overflow-y: auto; max-height: 72vh;
}
.clock-search { margin: 0 10px 8px; width: calc(100% - 20px); }
.clock-nav-group { margin-bottom: 4px; }
.clock-nav-label { font-size: 11px; font-weight: 600; color: #9ca3af; padding: 6px 12px 4px; letter-spacing: 0.04em; text-transform: uppercase; }
.clock-nav-item {
  display: flex; align-items: center; gap: 8px; margin: 0 8px; padding: 7px 10px; font-size: 13px; color: #374151;
  border-radius: 6px; cursor: pointer; transition: background 0.15s, color 0.15s;
}
.clock-nav-item.off { color: #9ca3af; }
.clock-nav-item:hover { background: #f1f5f9; }
.clock-nav-item.on { background: #eff6ff; color: #1a6fff; box-shadow: inset 0 0 0 1px #bfdbfe; }
.clock-nav-item.on .clock-nav-text { font-weight: 600; }
.clock-nav-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.clock-nav-item :deep(.ant-switch) { flex: none; transform: scale(0.88); transform-origin: center right; }

.alert-main { flex: 1; padding: 20px 24px 24px; overflow-y: auto; background: #fafbfc; }
.alert-main-h {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  margin-bottom: 20px; padding-bottom: 16px; border-bottom: 1px solid #e5e7eb;
}
.alert-title-wrap { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; min-width: 0; }
.alert-group-tag {
  font-size: 11px; font-weight: 600; color: #1a6fff; background: #eff6ff;
  border: 1px solid #bfdbfe; border-radius: 4px; padding: 2px 8px; line-height: 1.4;
}
.alert-title { margin: 0; font-size: 16px; font-weight: 700; color: #111827; line-height: 1.3; }
.alert-status {
  font-size: 12px; font-weight: 500; padding: 2px 10px; border-radius: 999px; line-height: 1.5;
}
.alert-status.on { color: #059669; background: #ecfdf5; border: 1px solid #a7f3d0; }
.alert-status.off { color: #9ca3af; background: #f3f4f6; border: 1px solid #e5e7eb; }

.alert-steps { display: flex; flex-direction: column; gap: 14px; }
.step-card {
  background: #fff; border: 1px solid #e5e7eb; border-radius: 10px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); overflow: hidden;
}
.step-card--compact { box-shadow: none; }
.step-card--timeout { border-color: #fde68a; }

.due-judge-bar {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 16px;
  flex-wrap: wrap;
}
.due-judge-label {
  font-size: 13px;
  font-weight: 600;
  color: #111827;
  flex: none;
  white-space: nowrap;
}
.due-radio-group :deep(.ant-radio-wrapper) { font-size: 13px; margin-inline-end: 12px; }
.due-params {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.due-param-text { font-size: 13px; color: #6b7280; }
.due-param-input { width: 64px !important; }
.due-param-unit { width: 72px !important; }

.step-card-head {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
  padding: 14px 16px 0;
}
.step-card-actions {
  display: flex; align-items: center; gap: 4px; flex: none; margin-top: 1px;
}
.step-head-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.step-title { font-size: 14px; font-weight: 600; color: #111827; line-height: 1.4; }
.step-desc { font-size: 12px; color: #9ca3af; line-height: 1.5; }
.step-action { flex: none; font-weight: 500; padding: 0 4px; }
.step-switch { flex: none; }
.step-card-body { padding: 14px 16px 16px; }
.step-card-body--flush { padding-top: 12px; }
.step-card-body--muted {
  padding: 0 16px 14px; font-size: 12px; color: #9ca3af; line-height: 1.6;
}

.alert-empty {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  min-height: 360px; gap: 6px; text-align: center; padding: 40px 24px;
  background: #fff; border: 1px dashed #e5e7eb; border-radius: 10px;
}
.alert-empty-icon { font-size: 36px; line-height: 1; margin-bottom: 4px; opacity: 0.5; }
.alert-empty-title { margin: 0; font-size: 15px; font-weight: 600; color: #374151; }
.alert-empty-text { margin: 0 0 12px; font-size: 13px; color: #9ca3af; max-width: 320px; line-height: 1.6; }

@media (max-width: 960px) {
  .due-judge-bar { gap: 10px; }
  .due-params { width: 100%; padding-left: 0; }
}
.hd-actions { margin-left: auto; display: flex; align-items: center; gap: 8px; }
:deep(.ant-table-thead > tr > th) { background: #f3f4f6; color: #6b7280; font-size: 12px; font-weight: 600; }
.prototype-flag { margin-left: 8px; padding: 2px 8px; border-radius: 4px; background: #fff7e6; color: #ad6800; font-size: 11px; font-weight: 400; }
.stop-clock-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 12px; }
.stop-rule-panel, .stop-demo-panel { min-width: 0; }
.stop-rule-panel, .stop-demo-panel { border: 1px solid #e5e7eb; border-radius: 6px; padding: 14px; background: #fff; }
.stop-rule-panel { display: flex; flex-direction: column; gap: 11px; }
.rule-row { display: flex; align-items: center; gap: 8px; min-height: 24px; color: #374151; font-size: 13px; }
.rule-label { width: 78px; flex: none; color: #6b7280; }
.demo-title { margin-bottom: 10px; color: #111827; font-size: 13px; font-weight: 600; }
.demo-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 10px; }
.demo-fields label { display: grid; grid-template-columns: 1fr 130px; align-items: center; gap: 8px; color: #6b7280; font-size: 12px; }
.demo-fields :deep(.ant-select), .demo-fields :deep(.ant-input-number) { width: 130px; }
.demo-result { display: grid; grid-template-columns: 1fr 1fr; gap: 7px 12px; margin-top: 12px; padding: 10px 12px; border-left: 3px solid #9ca3af; background: #f9fafb; }
.demo-result--running { border-left-color: #16a34a; background: #f0fdf4; }
.demo-result--over { border-left-color: #ef4444; background: #fef2f2; }
.demo-result > div { display: flex; justify-content: space-between; gap: 8px; color: #6b7280; font-size: 12px; }
.demo-result strong { color: #111827; text-align: right; font-weight: 600; }
.demo-note { margin-top: 8px; color: #9ca3af; font-size: 11px; }
@media (max-width: 1120px) { .stop-clock-grid { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 720px) {
  .admin-page { padding: 8px; }
  .content-card { padding: 12px; }
  .admin-page { gap: 8px; padding: 8px; }
  .content-card { padding: 12px; }
  .sec-h { align-items: flex-start; flex-wrap: wrap; }
  .cal-724, .hd-actions { width: 100%; margin-left: 0; flex-wrap: wrap; }
  .prototype-flag { width: 100%; margin: 4px 0 0; }
  .rule-row { align-items: flex-start; flex-wrap: wrap; }
  .demo-fields, .demo-result { grid-template-columns: 1fr; }
  .demo-fields label { grid-template-columns: minmax(0, 1fr) 120px; }
  .demo-fields :deep(.ant-select), .demo-fields :deep(.ant-input-number) { width: 120px; }
}
@media (max-width: 420px) {
  .demo-fields label { grid-template-columns: minmax(0, 1fr) 104px; }
  .demo-fields :deep(.ant-select), .demo-fields :deep(.ant-input-number) { width: 104px; }
}
</style>
