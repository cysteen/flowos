import { reactive } from 'vue';
import dayjs from 'dayjs';
import { TICKETS } from '@/mock/tickets';
import { pauseTicketSla, rollbackApprovedPause } from '@/stores/slaLedger';
import type { RoleKey } from '@/config/roles';
import type { TicketStatus } from '@/views/tickets/types/ticket';

export type ApprovalStatus = '待审批' | '已批准' | '已驳回';
export type ApprovalKind = '配置变更' | '挂起申请';
export type RiskLevel = '高' | '中' | '低';

export interface ApprovalItem {
  id: string;
  code: string;
  kind: ApprovalKind;
  typeName: string;
  applicant: string;
  applicantAccount?: string;
  applicantGroups?: string[];
  tenantId?: string;
  time: string;
  changeType: string;
  risk: RiskLevel;
  status: ApprovalStatus;
  ticketNo?: string;
  approvalGroup?: string;
  ticketGroups?: string[];
  ticketAssignee?: string;
  previousNodeStatus?: TicketStatus;
  reason?: string;
  detail?: string;
  plannedResumeAt?: string;
  decidedAt?: string;
  decidedBy?: string;
  decisionComment?: string;
  operationError?: string;
}

const STORAGE_KEY = 'flowos-approval-center:v2';

const SEEDS: ApprovalItem[] = [
  { id: 'seed-1', code: 'APR-2026-001', kind: '配置变更', typeName: '退费工单V2.0发布', applicant: '王运营', time: '2026-04-21 09:30:36', changeType: '流程变更', risk: '高', status: '待审批' },
  { id: 'seed-2', code: 'APR-2026-002', kind: '配置变更', typeName: '咨询工单字段调整', applicant: '李运营', time: '2026-04-20 16:20:14', changeType: '实体定义变更', risk: '中', status: '待审批' },
  { id: 'seed-3', code: 'APR-2026-003', kind: '配置变更', typeName: '投诉工单新增节点', applicant: '赵运营', time: '2026-04-20 14:10:55', changeType: '流程变更', risk: '中', status: '待审批' },
  { id: 'seed-4', code: 'APR-2026-004', kind: '配置变更', typeName: '技术故障工单文案修改', applicant: '李运营', time: '2026-04-19 11:00:11', changeType: '界面调整', risk: '低', status: '已批准' },
  { id: 'seed-5', code: 'APR-2026-005', kind: '配置变更', typeName: '售后工单SLA调整', applicant: '王运营', time: '2026-04-18 15:30:03', changeType: 'SLA变更', risk: '高', status: '已驳回' },
];

function readApprovals(): ApprovalItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) as ApprovalItem[] : SEEDS;
  } catch {
    return SEEDS;
  }
}

export const APPROVALS = reactive<ApprovalItem[]>(readApprovals());

function persistApprovals(): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(APPROVALS));
    return true;
  } catch {
    return false;
  }
}

export interface CreateHoldApprovalResult {
  ok: boolean;
  code: 'created' | 'duplicate' | 'invalid-resume-time' | 'persist-failed';
  message: string;
  item?: ApprovalItem;
}

export function createHoldApproval(input: {
  ticketNo: string;
  applicant: string;
  approvalGroup: string;
  reason: string;
  detail?: string;
  plannedResumeAt: string;
  applicantAccount?: string;
  applicantGroups?: string[];
  tenantId?: string;
  ticketGroups?: string[];
  ticketAssignee?: string;
  previousNodeStatus: TicketStatus;
}): CreateHoldApprovalResult {
  const existing = APPROVALS.find((item) => item.kind === '挂起申请' && item.ticketNo === input.ticketNo && item.status === '待审批');
  if (existing) {
    return {
      ok: false,
      code: 'duplicate',
      message: `该工单已有待审批挂起申请（${existing.code}），请勿重复提交`,
      item: existing,
    };
  }
  const now = Date.now();
  const plannedAt = dayjs(input.plannedResumeAt).valueOf();
  const item: ApprovalItem = {
    id: `hold-${input.ticketNo}-${now}`,
    code: `HOLD-${dayjs(now).format('YYYYMMDD-HHmmss')}`,
    kind: '挂起申请',
    typeName: `工单挂起 · ${input.ticketNo}`,
    applicant: input.applicant,
    applicantAccount: input.applicantAccount,
    applicantGroups: input.applicantGroups,
    tenantId: input.tenantId,
    time: dayjs(now).format('YYYY-MM-DD HH:mm:ss'),
    changeType: '挂起停表',
    risk: '中',
    status: '待审批',
    ticketNo: input.ticketNo,
    approvalGroup: input.approvalGroup,
    ticketGroups: input.ticketGroups,
    ticketAssignee: input.ticketAssignee,
    previousNodeStatus: input.previousNodeStatus,
    reason: input.reason,
    detail: input.detail,
    plannedResumeAt: input.plannedResumeAt,
  };
  if (!Number.isFinite(plannedAt) || plannedAt <= now || plannedAt > now + 720 * 3_600_000) {
    return {
      ok: false,
      code: 'invalid-resume-time',
      message: '预计恢复时间须晚于当前时刻，且不得超过 720 小时',
    };
  }
  APPROVALS.unshift(item);
  if (!persistApprovals()) {
    APPROVALS.splice(APPROVALS.indexOf(item), 1);
    return {
      ok: false,
      code: 'persist-failed',
      message: '审批申请保存失败，请重试',
    };
  }
  return { ok: true, code: 'created', message: '挂起申请已创建', item };
}

export interface ApprovalActor {
  name: string;
  account: string;
  roleKey: RoleKey;
  groups: string[];
  tenantId?: string;
}

const APPROVER_ROLES: RoleKey[] = ['team-leader', 'complaint-supervisor', 'system-admin', 'ops-admin', 'tenant-admin'];

export function canDecideApproval(item: ApprovalItem, actor: ApprovalActor): { allowed: boolean; reason: string } {
  if (!APPROVER_ROLES.includes(actor.roleKey)) return { allowed: false, reason: '当前角色无审批操作权限' };
  if (item.applicantAccount && actor.account && item.applicantAccount === actor.account) {
    return { allowed: false, reason: '申请人与审批人不能为同一账号' };
  }
  if (!item.applicantAccount && item.applicant === actor.name) {
    return { allowed: false, reason: '申请人与审批人不能为同一人' };
  }
  if (item.tenantId && item.tenantId !== actor.tenantId && actor.roleKey !== 'system-admin') {
    return { allowed: false, reason: '该申请不在当前租户范围内' };
  }
  if (item.kind === '挂起申请' && ['team-leader', 'complaint-supervisor'].includes(actor.roleKey)) {
    const targetGroups = item.ticketGroups?.length ? item.ticketGroups : item.approvalGroup ? [item.approvalGroup] : [];
    if (!targetGroups.length || !targetGroups.some((group) => actor.groups.includes(group))) {
      return { allowed: false, reason: '该工单不在当前审批人的组织范围内' };
    }
  }
  return { allowed: true, reason: '' };
}

/** Read scope is enforced before rows reach the table, not only when an action is clicked. */
export function canReadApproval(item: ApprovalItem, actor: ApprovalActor): boolean {
  if (actor.roleKey === 'system-admin') return true;
  if (!item.tenantId || !actor.tenantId || item.tenantId !== actor.tenantId) return false;
  if (['ops-admin', 'tenant-admin'].includes(actor.roleKey)) return true;
  if (item.kind === '挂起申请' && ['team-leader', 'complaint-supervisor'].includes(actor.roleKey)) {
    const targetGroups = item.ticketGroups?.length ? item.ticketGroups : item.approvalGroup ? [item.approvalGroup] : [];
    return targetGroups.some((group) => actor.groups.includes(group));
  }
  return !!actor.account && item.applicantAccount === actor.account;
}

export function decideApproval(
  item: ApprovalItem,
  decision: 'approve' | 'reject',
  actor: ApprovalActor,
  comment: string,
): { ok: boolean; message: string } {
  if (item.status !== '待审批') return { ok: true, message: '该申请已处理，无需重复审批' };
  const itemBeforeDecision = { ...item };
  const ticketRow = item.kind === '挂起申请' && item.ticketNo
    ? TICKETS.find((ticket) => ticket.no === item.ticketNo)
    : undefined;
  const ticketStatusBeforeDecision = ticketRow?.nodeStatus;
  item.operationError = '';
  const permission = canDecideApproval(item, actor);
  if (!permission.allowed) return { ok: false, message: permission.reason };
  if (!comment.trim()) return { ok: false, message: '审批意见不能为空' };
  if (item.kind === '挂起申请' && !item.ticketNo) return { ok: false, message: '挂起申请缺少工单号，无法审批' };
  if (item.kind === '挂起申请') {
    const requestedAt = dayjs(item.time).valueOf();
    const plannedAt = dayjs(item.plannedResumeAt).valueOf();
    const now = Date.now();
    if (!Number.isFinite(plannedAt) || plannedAt <= requestedAt || plannedAt <= now || plannedAt > requestedAt + 720 * 3_600_000) {
      return { ok: false, message: '预计恢复时间已失效或超过 720 小时，请申请人更新后重新提交' };
    }
  }
  if (decision === 'approve' && item.kind === '挂起申请') {
    const result = pauseTicketSla(item.ticketNo!, item.id, item.plannedResumeAt);
    if (!result.ok) {
      item.operationError = result.code === 'invalid-resume-time'
        ? '预计恢复时间已失效，请申请人更新后重新提交'
        : result.code === 'calendar-error'
          ? 'SLA 日历快照异常，工单未停表'
          : result.code === 'persist-failed'
          ? 'SLA 账本保存失败，请重试审批'
          : '未找到该工单 SLA 账本';
      return { ok: false, message: item.operationError };
    }
  }
  item.status = decision === 'approve' ? '已批准' : '已驳回';
  item.decidedAt = dayjs().format('YYYY-MM-DD HH:mm:ss');
  item.decidedBy = actor.name;
  item.decisionComment = comment.trim();
  if (ticketRow && decision === 'approve') {
    ticketRow.nodeStatus = '已挂起';
  } else if (ticketRow && decision === 'reject') {
    ticketRow.nodeStatus = item.previousNodeStatus
      ?? (ticketStatusBeforeDecision === '申请挂起中' ? '处理中' : ticketStatusBeforeDecision)
      ?? '处理中';
  }
  if (!persistApprovals()) {
    let operationError = '审批结果保存失败，请重试';
    let rollbackSucceeded = true;
    if (decision === 'approve' && item.kind === '挂起申请') {
      rollbackSucceeded = rollbackApprovedPause(item.ticketNo!, item.id);
      if (!rollbackSucceeded) {
        operationError = '审批结果与 SLA 回滚均保存失败，请修复存储后重试并核对账本';
      }
    }
    if (ticketRow && (decision === 'reject' || rollbackSucceeded) && ticketStatusBeforeDecision) {
      ticketRow.nodeStatus = ticketStatusBeforeDecision;
    }
    Object.keys(item).forEach((key) => { delete (item as any)[key]; });
    Object.assign(item, itemBeforeDecision, { operationError });
    return { ok: false, message: item.operationError };
  }
  return { ok: true, message: decision === 'approve' ? '审批通过，SLA 已按通过时刻冻结' : '已驳回，SLA 持续计时' };
}

export const APPROVAL_FILTERS = ['全部', '待审批', '已批准', '已驳回'] as const;

export const APPROVAL_STATS = {
  approvedThisMonth: 12,
  approvalRate: '83.3%',
  avgDuration: '2.5h',
};
