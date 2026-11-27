import type { RoleKey } from '@/config/roles';
import type { RiskLevel } from '@/config/risk';
import type { MonitorSource } from '@/stores/riskShared';

export type JudgedRiskConclusion = '有风险' | '无风险';

export interface JudgedRiskOrgSnapshot {
  businessLine: string;
  groupId: string;
  groupName: string;
}

/** 已判风险历史台账记录。字段均为判定时快照，不依赖当前风险池或现组织信息。 */
export interface JudgedRiskHistoryRow {
  id: string;
  entryId: string;
  tenantId: string;
  businessLine: string;
  groupId: string;
  groupName: string;
  judgeVersion: number;
  effective: boolean;
  orgSnapshot: JudgedRiskOrgSnapshot;
  changeReason: string;
  ticketNo: string;
  ticketTitle: string;
  ticketStatus: string;
  customer: string;
  product: string;
  conclusion: JudgedRiskConclusion;
  level: RiskLevel | null;
  source: MonitorSource;
  sourceText: string;
  judgeBy: string;
  judgeRole: string;
  decidedAt: string;
  note: string;
  /** 交互原型用于验收历史工单跳转分支；正式值由工单查询服务返回。 */
  ticketAccessState?: 'active' | 'archived' | 'deleted' | 'forbidden';
}

export interface JudgedRiskHistoryFilter {
  keyword: string;
  from: string;
  to: string;
  includeSuperseded: boolean;
  conclusions: JudgedRiskConclusion[];
  levels: RiskLevel[];
  sources: MonitorSource[];
  groupNames: string[];
  judges: string[];
}

/** 查询、筛选项、列表与导出共用的数据权限快照。两个维度均为空时为无权限。 */
export interface JudgedRiskHistoryScope {
  authorizedTenantIds: string[];
  managedGroupNames: string[];
}

/** 保存风险判定时提交的事实。工单与组织字段由调用方在提交成功的同一时点取快照。 */
export interface JudgedRiskDecisionInput {
  entryId: string;
  tenantId: string;
  orgSnapshot: JudgedRiskOrgSnapshot;
  changeReason: string;
  ticketNo: string;
  ticketTitle: string;
  ticketStatus: string;
  customer: string;
  product: string;
  conclusion: JudgedRiskConclusion;
  level: RiskLevel | null;
  source: MonitorSource;
  sourceText: string;
  judgeBy: string;
  judgeRole: string;
  decidedAt: string;
  note: string;
  ticketAccessState?: JudgedRiskHistoryRow['ticketAccessState'];
}

export type JudgedRiskExportResult = '成功' | '失败' | '已取消';

export interface JudgedRiskExportAudit {
  id: string;
  startedAt: string;
  completedAt: string;
  operator: string;
  operatorRole: string;
  tenantId: string;
  scopeSnapshot: JudgedRiskHistoryScope;
  filterSnapshot: JudgedRiskHistoryFilter;
  fileId: string;
  rowCount: number;
  result: JudgedRiskExportResult;
  errorMessage?: string;
}

const ADMIN_ROLES: RoleKey[] = ['system-admin', 'ops-admin', 'tenant-admin'];

/** 查询含业务处理角色；批量导出仅给督导和管理员。 */
export const JUDGED_RISK_VIEW_ROLES: RoleKey[] = [
  'complaint-handler',
  'complaint-supervisor',
  ...ADMIN_ROLES,
];
export const JUDGED_RISK_EXPORT_ROLES: RoleKey[] = [
  'complaint-supervisor',
  ...ADMIN_ROLES,
];

export const JUDGED_RISK_EXPORT_FIELDS = [
  '结论时间',
  '工单号',
  '工单标题',
  '当前状态',
  '客户',
  '产品',
  '结论',
  '风险等级',
  '风险来源',
  '班组',
  '判定人',
  '判定人角色',
  '判定版本',
  '是否生效',
  '变更原因',
  '结论备注',
] as const;

function historyRow(
  row: Omit<JudgedRiskHistoryRow, 'orgSnapshot'>,
): JudgedRiskHistoryRow {
  return {
    ...row,
    orgSnapshot: {
      businessLine: row.businessLine,
      groupId: row.groupId,
      groupName: row.groupName,
    },
  };
}

/** 稳定的演示历史台账。包含跨租户、跨班组和同条目修订版本，用于验证隔离与追溯。 */
export const JUDGED_RISK_HISTORY_MOCK: JudgedRiskHistoryRow[] = [
  historyRow({
    id: 'jh-t1-001-v1', entryId: 'risk-entry-001', tenantId: 't1', businessLine: '受理线',
    groupId: 'cs-1', groupName: '受理一组', judgeVersion: 1, effective: false,
    changeReason: '首次判定', ticketNo: 'IFLYZX-20261020-00005',
    ticketTitle: '会员自动续费未提醒即扣款，客户投诉', ticketStatus: '处理中',
    customer: '贺洁', product: '会员服务', conclusion: '有风险', level: '中',
    source: '实时监控', sourceText: '实时监控', judgeBy: '吴投诉', judgeRole: '客诉专员',
    decidedAt: '2026-11-18 09:36:12', note: '客户明确表达将向监管平台投诉。',
  }),
  historyRow({
    id: 'jh-t1-001-v2', entryId: 'risk-entry-001', tenantId: 't1', businessLine: '受理线',
    groupId: 'cs-1', groupName: '受理一组', judgeVersion: 2, effective: true,
    changeReason: '补充录音后上调风险等级', ticketNo: 'IFLYZX-20261020-00005',
    ticketTitle: '会员自动续费未提醒即扣款，客户投诉', ticketStatus: '处理中',
    customer: '贺洁', product: '会员服务', conclusion: '有风险', level: '高',
    source: '实时监控', sourceText: '实时监控', judgeBy: '秦督导', judgeRole: '投诉督导',
    decidedAt: '2026-11-18 10:08:45', note: '复核录音后确认客户已准备投诉材料。',
  }),
  historyRow({
    id: 'jh-t1-002-v1', entryId: 'risk-entry-002', tenantId: 't1', businessLine: '受理线',
    groupId: 'cs-2', groupName: '受理二组', judgeVersion: 1, effective: true,
    changeReason: '首次判定', ticketNo: 'IFLYZX-20260610-00004',
    ticketTitle: '扫地机器人维修后再次故障，要求退换', ticketStatus: '处理中',
    customer: '高婷', product: '扫地机器人 R2', conclusion: '有风险', level: '中',
    source: '重点工单', sourceText: '重点工单', judgeBy: '吴投诉', judgeRole: '客诉专员',
    decidedAt: '2026-11-16 15:21:03', note: '重复维修且客户要求升级投诉处理。',
  }),
  historyRow({
    id: 'jh-t1-003-v1', entryId: 'risk-entry-003', tenantId: 't1', businessLine: '教育服务',
    groupId: 'edu', groupName: '教育支持组', judgeVersion: 1, effective: true,
    changeReason: '首次判定', ticketNo: 'IFLYZX-20260921-00039',
    ticketTitle: '学习机连不上家庭网络咨询', ticketStatus: '已结案',
    customer: '江楠', product: '讯飞学习机 T20', conclusion: '无风险', level: null,
    source: '实时监控', sourceText: '实时监控', judgeBy: '吴投诉', judgeRole: '客诉专员',
    decidedAt: '2026-11-14 11:05:30', note: '情绪平稳，已接受排障方案。', ticketAccessState: 'archived',
  }),
  historyRow({
    id: 'jh-t1-004-v1', entryId: 'risk-entry-004', tenantId: 't1', businessLine: '专项支持',
    groupId: 'hardware', groupName: '硬件缺陷组', judgeVersion: 1, effective: true,
    changeReason: '二线报备后首次判定', ticketNo: 'IFLYTS-20260920-00036',
    ticketTitle: '智能音箱检测结论争议投诉', ticketStatus: '处理中',
    customer: '陶然', product: '智能音箱 X1', conclusion: '有风险', level: '低',
    source: '二线报备', sourceText: '风险报备', judgeBy: '秦督导', judgeRole: '投诉督导',
    decidedAt: '2026-11-12 17:42:18', note: '检测结论存在争议，持续跟进客户反馈。', ticketAccessState: 'forbidden',
  }),
  historyRow({
    id: 'jh-t1-005-v1', entryId: 'risk-entry-005', tenantId: 't1', businessLine: '受理线',
    groupId: 'cs-1', groupName: '受理一组', judgeVersion: 1, effective: true,
    changeReason: '首次判定', ticketNo: 'IFLYZX-20261118-00005',
    ticketTitle: '会员权益说明争议', ticketStatus: '已删除', customer: '赵晨', product: '会员服务',
    conclusion: '无风险', level: null, source: '实时监控', sourceText: '实时监控',
    judgeBy: '吴投诉', judgeRole: '客诉专员', decidedAt: '2026-11-18 08:20:00',
    note: '客户已理解规则。', ticketAccessState: 'deleted',
  }),
  historyRow({
    id: 'jh-t1-006-v1', entryId: 'risk-entry-006', tenantId: 't1', businessLine: '受理线',
    groupId: 'cs-2', groupName: '受理二组', judgeVersion: 1, effective: true,
    changeReason: '首次判定', ticketNo: 'IFLYZX-20261117-00006',
    ticketTitle: '路由器升级后频繁断线', ticketStatus: '处理中', customer: '钱磊', product: '智能路由器',
    conclusion: '有风险', level: '中', source: '重点工单', sourceText: '重点工单',
    judgeBy: '秦督导', judgeRole: '投诉督导', decidedAt: '2026-11-17 16:05:00',
    note: '客户要求书面说明，并表示“无法接受”当前处理结果。',
  }),
  historyRow({
    id: 'jh-t1-007-v1', entryId: 'risk-entry-007', tenantId: 't1', businessLine: '教育服务',
    groupId: 'edu', groupName: '教育支持组', judgeVersion: 1, effective: true,
    changeReason: '首次判定', ticketNo: 'IFLYZX-20261117-00007',
    ticketTitle: '学习机课程内容加载失败', ticketStatus: '处理中', customer: '孙可', product: '讯飞学习机 T20',
    conclusion: '有风险', level: '低', source: '实时监控', sourceText: '实时监控',
    judgeBy: '吴投诉', judgeRole: '客诉专员', decidedAt: '2026-11-17 16:05:00',
    note: '同一时刻样本，用于验证工单号升序。',
  }),
  historyRow({
    id: 'jh-t1-008-v1', entryId: 'risk-entry-008', tenantId: 't1', businessLine: '专项支持',
    groupId: 'hardware', groupName: '硬件缺陷组', judgeVersion: 1, effective: true,
    changeReason: '补充检测报告', ticketNo: 'IFLYTS-20261116-00008',
    ticketTitle: '录音笔无法开机', ticketStatus: '处理中', customer: '周洁', product: '智能录音笔 SR302',
    conclusion: '有风险', level: '高', source: '二线报备', sourceText: '风险报备',
    judgeBy: '秦督导', judgeRole: '投诉督导', decidedAt: '2026-11-16 14:30:20',
    note: '特殊字符样本：逗号, 双引号"以及\n换行均须保持在同一CSV单元格。',
  }),
  historyRow({
    id: 'jh-t1-009-v1', entryId: 'risk-entry-009', tenantId: 't1', businessLine: '受理线',
    groupId: 'cs-1', groupName: '受理一组', judgeVersion: 1, effective: true,
    changeReason: '首次判定', ticketNo: 'IFLYTS-20261115-00009', ticketTitle: '发票重开进度投诉',
    ticketStatus: '已结案', customer: '郑宇', product: '电子发票', conclusion: '无风险', level: null,
    source: '重点工单', sourceText: '重点工单', judgeBy: '吴投诉', judgeRole: '客诉专员',
    decidedAt: '2026-11-15 10:12:11', note: '已完成重开，客户确认无进一步诉求。', ticketAccessState: 'archived',
  }),
  historyRow({
    id: 'jh-t1-010-v1', entryId: 'risk-entry-010', tenantId: 't1', businessLine: '受理线',
    groupId: 'cs-2', groupName: '受理二组', judgeVersion: 1, effective: true,
    changeReason: '首次判定', ticketNo: 'IFLYTS-20261113-00010', ticketTitle: '上门服务两次改期',
    ticketStatus: '处理中', customer: '冯琳', product: '扫地机器人 R2', conclusion: '有风险', level: '中',
    source: '重点工单', sourceText: '重点工单', judgeBy: '吴投诉', judgeRole: '客诉专员',
    decidedAt: '2026-11-13 18:06:45', note: '客户要求当天明确最终上门时间。',
  }),
  historyRow({
    id: 'jh-t1-011-v1', entryId: 'risk-entry-011', tenantId: 't1', businessLine: '教育服务',
    groupId: 'edu', groupName: '教育支持组', judgeVersion: 1, effective: true,
    changeReason: '首次判定', ticketNo: 'IFLYTS-20261111-00011', ticketTitle: '学校账号无法批量导入',
    ticketStatus: '处理中', customer: '林老师', product: '智学网', conclusion: '有风险', level: '低',
    source: '二线报备', sourceText: '风险报备', judgeBy: '秦督导', judgeRole: '投诉督导',
    decidedAt: '2026-11-11 09:41:08', note: '学校开课前需完成导入。',
  }),
  historyRow({
    id: 'jh-t1-012-v1', entryId: 'risk-entry-012', tenantId: 't1', businessLine: '受理线',
    groupId: 'cs-1', groupName: '受理一组', judgeVersion: 1, effective: true,
    changeReason: '首次判定', ticketNo: 'IFLYTS-20261110-00012', ticketTitle: '会员退款到账时间咨询',
    ticketStatus: '已结案', customer: '胡宁', product: '会员服务', conclusion: '无风险', level: null,
    source: '实时监控', sourceText: '实时监控', judgeBy: '吴投诉', judgeRole: '客诉专员',
    decidedAt: '2026-11-10 11:22:32', note: '已告知到账周期并获得认可。', ticketAccessState: 'archived',
  }),
  historyRow({
    id: 'jh-t2-001-v1', entryId: 'risk-entry-t2-001', tenantId: 't2', businessLine: '教育服务',
    groupId: 'edu', groupName: '教育支持组', judgeVersion: 1, effective: true,
    changeReason: '首次判定', ticketNo: 'IFLYTS-20260927-00033',
    ticketTitle: '学习机二次维修未修复，要求升级处理', ticketStatus: '处理中',
    customer: '谢磊', product: '讯飞学习机 T20', conclusion: '有风险', level: '高',
    source: '重点工单', sourceText: '重点工单', judgeBy: '秦督导', judgeRole: '投诉督导',
    decidedAt: '2026-11-20 14:16:09', note: '教育事业部租户演示记录，不应出现在其他租户。',
  }),
  historyRow({
    id: 'jh-t4-001-v1', entryId: 'risk-entry-t4-001', tenantId: 't4', businessLine: '教育服务',
    groupId: 'edu', groupName: '教育支持组', judgeVersion: 1, effective: true,
    changeReason: '首次判定', ticketNo: 'IFLYTS-20260928-00034',
    ticketTitle: '录音笔寄修检测超期，客户投诉', ticketStatus: '处理中',
    customer: '孙倩', product: '智能录音笔 SR302', conclusion: '有风险', level: '中',
    source: '二线报备', sourceText: '风险报备', judgeBy: '赵管理', judgeRole: '管理员',
    decidedAt: '2026-11-19 16:28:55', note: '教育BG租户演示记录。',
  }),
];

function includesText(value: string, keyword: string): boolean {
  return value.toLocaleLowerCase().includes(keyword);
}

export function cloneJudgedRiskRow(row: JudgedRiskHistoryRow): JudgedRiskHistoryRow {
  return {
    ...row,
    orgSnapshot: { ...row.orgSnapshot },
  };
}

export function cloneJudgedRiskFilter(filter: JudgedRiskHistoryFilter): JudgedRiskHistoryFilter {
  return {
    ...filter,
    conclusions: [...filter.conclusions],
    levels: [...filter.levels],
    sources: [...filter.sources],
    groupNames: [...filter.groupNames],
    judges: [...filter.judges],
  };
}

export function filterJudgedRiskRows(
  rows: JudgedRiskHistoryRow[],
  filter: JudgedRiskHistoryFilter,
): JudgedRiskHistoryRow[] {
  const keyword = filter.keyword.trim().toLocaleLowerCase();
  return rows
    .filter((row) => {
      const date = row.decidedAt.slice(0, 10);
      if (filter.from && date < filter.from) return false;
      if (filter.to && date > filter.to) return false;
      if (!filter.includeSuperseded && !row.effective) return false;
      if (filter.conclusions.length && !filter.conclusions.includes(row.conclusion)) return false;
      if (filter.levels.length && (!row.level || !filter.levels.includes(row.level))) return false;
      if (filter.sources.length && !filter.sources.includes(row.source)) return false;
      if (filter.groupNames.length && !filter.groupNames.includes(row.groupName)) return false;
      if (filter.judges.length && !filter.judges.includes(row.judgeBy)) return false;
      if (!keyword) return true;
      return [
        row.ticketNo, row.ticketTitle, row.customer, row.product, row.note,
        row.changeReason, row.businessLine, row.groupName, row.judgeBy,
      ].some((value) => includesText(value, keyword));
    })
    .sort((a, b) => (
      b.decidedAt.localeCompare(a.decidedAt)
      || a.ticketNo.localeCompare(b.ticketNo)
      || b.judgeVersion - a.judgeVersion
    ));
}

/**
 * 服务端生产实现应在数据查询层执行同一判据。原型把它抽成纯函数，避免页面数量、
 * 下拉选项、列表和导出各自解释租户或班组权限。
 */
export function scopeJudgedRiskRows(
  rows: JudgedRiskHistoryRow[],
  scope: JudgedRiskHistoryScope,
): JudgedRiskHistoryRow[] {
  const tenantIds = new Set(scope.authorizedTenantIds);
  const groupNames = new Set(scope.managedGroupNames);
  if (!tenantIds.size || !groupNames.size) return [];
  return rows.filter((row) => tenantIds.has(row.tenantId) && groupNames.has(row.groupName));
}

/** 列表与导出的唯一查询口径：先鉴权，再应用业务筛选和排序。 */
export function queryJudgedRiskRows(
  rows: JudgedRiskHistoryRow[],
  scope: JudgedRiskHistoryScope,
  filter: JudgedRiskHistoryFilter,
): JudgedRiskHistoryRow[] {
  return filterJudgedRiskRows(scopeJudgedRiskRows(rows, scope), filter);
}

/** 导出确认时重新执行同一查询，并深拷贝为本次导出的冻结快照。 */
export function freezeJudgedRiskExportRows(
  rows: JudgedRiskHistoryRow[],
  scope: JudgedRiskHistoryScope,
  filter: JudgedRiskHistoryFilter,
): JudgedRiskHistoryRow[] {
  return queryJudgedRiskRows(rows, scope, filter).map(cloneJudgedRiskRow);
}

/** 导出或失败重试前复核当前权限，防止权限收窄后继续下载旧快照。 */
export function areJudgedRiskRowsStillAuthorized(
  rows: JudgedRiskHistoryRow[],
  scope: JudgedRiskHistoryScope,
): boolean {
  if (!rows.length) return false;
  const authorizedIds = new Set(scopeJudgedRiskRows(rows, scope).map((row) => row.id));
  return rows.every((row) => authorizedIds.has(row.id));
}

/**
 * 新增一次判定版本。旧版本只改变“是否生效”，其余工单、组织、人员和结论字段保持原快照。
 * 正式服务端应以事务完成旧版本失效与新版本插入，并以唯一键防重复提交。
 */
export function commitJudgedRiskDecision(
  rows: JudgedRiskHistoryRow[],
  input: JudgedRiskDecisionInput,
): { rows: JudgedRiskHistoryRow[]; record: JudgedRiskHistoryRow } {
  const previous = rows.filter(
    (row) => row.tenantId === input.tenantId && row.entryId === input.entryId,
  );
  const judgeVersion = previous.reduce((max, row) => Math.max(max, row.judgeVersion), 0) + 1;
  const nextRows = rows.map((row) => (
    row.tenantId === input.tenantId && row.entryId === input.entryId && row.effective
      ? { ...row, effective: false }
      : row
  ));
  const record: JudgedRiskHistoryRow = {
    id: `${input.tenantId}-${input.entryId}-v${judgeVersion}-${input.decidedAt.replace(/\D/g, '')}`,
    entryId: input.entryId,
    tenantId: input.tenantId,
    businessLine: input.orgSnapshot.businessLine,
    groupId: input.orgSnapshot.groupId,
    groupName: input.orgSnapshot.groupName,
    judgeVersion,
    effective: true,
    orgSnapshot: { ...input.orgSnapshot },
    changeReason: input.changeReason,
    ticketNo: input.ticketNo,
    ticketTitle: input.ticketTitle,
    ticketStatus: input.ticketStatus,
    customer: input.customer,
    product: input.product,
    conclusion: input.conclusion,
    level: input.conclusion === '有风险' ? input.level : null,
    source: input.source,
    sourceText: input.sourceText,
    judgeBy: input.judgeBy,
    judgeRole: input.judgeRole,
    decidedAt: input.decidedAt,
    note: input.note,
    ...(input.ticketAccessState ? { ticketAccessState: input.ticketAccessState } : {}),
  };
  return { rows: [...nextRows, record], record: cloneJudgedRiskRow(record) };
}

function csvCell(value: string): string {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function judgedRiskCsv(rows: JudgedRiskHistoryRow[]): string {
  const body = rows.map((row) => [
    row.decidedAt,
    row.ticketNo,
    row.ticketTitle,
    row.ticketStatus,
    row.customer,
    row.product,
    row.conclusion,
    row.level ? `${row.level}危` : '',
    row.sourceText,
    row.groupName,
    row.judgeBy,
    row.judgeRole,
    `V${row.judgeVersion}`,
    row.effective ? '是' : '否',
    row.changeReason,
    row.note,
  ]);
  return `\uFEFF${[JUDGED_RISK_EXPORT_FIELDS, ...body]
    .map((cells) => cells.map((cell) => csvCell(String(cell))).join(','))
    .join('\r\n')}`;
}
