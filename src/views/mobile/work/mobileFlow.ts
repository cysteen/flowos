import { isTechEscalateChannel, techEscalationRowPatch } from '@/views/tickets/composables/techEscalation';
import type { ProcessFormDraft } from '@/views/tickets/types/operation';
import { formatSlaClock, slaStateOf } from '@/views/tickets/utils/slaClock';
import type { MobileTicket } from './model';
import { sendErrors } from './mobileProcess';
import { TEXT_LIMIT } from './mobileText';
import { canWorkDesk, inMobileScope, mobileProfiles, type MobileProfile } from './mobileRoles';
import {
  POOL_GROUPS, WORKBENCH_HANDLER, canTransferTicket, handlerGroupOf, inMineTaskScope,
  isDirectClosure, isFirstResponded, isReviewStatus, isSearchableTicket, isTicketClosed, isTransferredOut,
  statusDisplayName, type Ticket,
} from '@/views/tickets/types/ticket';

export type FlowAction = '下送' | '升级' | '申请挂起' | '解除挂起' | '委派' | '撤销委派' | '催办'
  | '撤回' | '调剂' | '转单' | '关闭工单' | '强结';

export type FlowInput = {
  action: FlowAction;
  reason?: string;
  target?: string;
  person?: string;
  channel?: string;
  category?: string;
  approver?: string;
  /** 仅调剂到人、升级指定技术支持时，在弹层确认本次超额后传入。 */
  overCapConfirmed?: boolean;
  tasks?: { target: string; person?: string; note: string }[];
};

const group = handlerGroupOf(WORKBENCH_HANDLER)!;
const destinations = ['咨询', '建议', '商机'] as const;
const feishu = '飞书项目 · 产研反馈单';
const rdTargets = new Map([
  ['RDM 产研系统', ['RDM 硬件缺陷组', 'RDM 软件缺陷组']],
  ['TPD 技术问题单', ['TPD 受理组', 'TPD 跟进组']],
]);
// 演示中协办人可兼属多个组，只核对弹层提供的名单，不读取派单服务。
const teamMembers: Record<string, string[]> = {
  line2: ['王坐席', '林坐席', '王组长'],
  hardware: ['陈坐席', '李四', '王组长', '秦督导'], line1: ['刘一线'],
  general: ['林坐席', '徐璐', '刘洋', '王组长', '吴投诉'], tech: ['陈技支', '周技支'],
  edu: ['何教支', '王组长', '吴投诉'],
};
const reviews = {
  申请挂起: ['申请挂起中', '挂起审批', '挂起送审'],
  关闭工单: ['申请关闭中', '强结审批', '关单送审'],
  强结: ['申请强结中', '强结审批', '强结送审'],
} as const;

// opActions 同时依赖登录、审批和派单服务。这里只保留通用工单弹层使用的值域。
const reasons = {
  申请挂起: ['故障', '资源错误', '资源缺失/更新', '不可抗力因素', '外部投诉/举报', '其他'],
  解除挂起: ['客户已反馈', '问题已解决', '备件已到货', '产研已修复', '退费已到账', '其他'],
  关闭工单: ['问题已解决', '客户放弃处理', '问题无法复现', '重复工单', '无效工单', '超出服务范围', '其他'],
  强结: ['客户失联', '客户主动放弃', '诉求超出处理能力', '重复/无效工单'],
};
const approvalGroups = ['受理一组（王组长、李组长、张组长）', '受理二组（林组长、陈组长）',
  '硬件缺陷组（杨帆）', '教育支持组（吴昊）', '技术支持组（杨帆）'];

function homeGroup(t: Ticket) {
  return t.groupNames?.[0] || POOL_GROUPS.find(g => g.id === t.groupId)?.label || group.label;
}

// 调剂保留技术支持节点。转出技术支持组后，目标组的实际接手人可继续办理。
function transferredTech(t: Ticket, p: MobileProfile) {
  return t.flowNode === '技术支持' && !!t.myTransferAction && !!t.groupId && t.groupId !== 'tech'
    && ['已升级技术支持', '待响应', '处理中'].includes(t.nodeStatus) && inMobileScope(p, t);
}

// 查询列表的跨人调剂由 mobileBatch 单独校验，详情仅使用当前处理人的办理权限。
export function canAdjust(t: Ticket, fromQuery: boolean, p: MobileProfile = mobileProfiles[0]): boolean {
  return !fromQuery && canWorkDesk(p.role) && inMineTaskScope(t, p.name) && canTransferTicket(t)
    && (transferredTech(t, p) || (t.flowNode === '工单处理'
      && (inMobileScope(p, t) || p.role === 'complaint-supervisor')
      && ['待响应', '处理中', '已退回', '已升级产研', '已挂起'].includes(t.nodeStatus)));
}

// 只允许撤回本人在此演示中发起的那一次申请或下送。保留期间登记的内容与催补状态。
const pending = new WeakMap<Ticket, { applicant: string; status: Ticket['nodeStatus']; before: Partial<Ticket>; frozenAt?: number }>();

export function flowActions(t: Ticket, fromQuery: boolean, p: MobileProfile = mobileProfiles[0]): FlowAction[] {
  if (!canWorkDesk(p.role) || !inMineTaskScope(t, p.name) || !isSearchableTicket(t) || t.isFlash || t.isRefund || t.isXiaozhi
    || (p.role === 'complaint-handler' && (t.type !== '投诉' || (t as MobileTicket).controlledBy !== p.name))
    || isDirectClosure(t.closureMode) || t.escalatedToNo || t.succeededByNo
    || t.creationLinks?.some(link => link.tag === '转单')
    || isTicketClosed(t.nodeStatus) || isTransferredOut(t)) return [];

  const status = t.nodeStatus;
  if (isReviewStatus(status) || status === '调研中') {
    const request = pending.get(t);
    return request?.status === status && request.applicant === p.employeeNo ? ['撤回'] : [];
  }
  if (t.flowNode === '技术支持' && p.role === 'tech-support' && t.groupId === p.groupId
    && (status === '已升级技术支持' || status === '待响应' || status === '处理中')) return ['下送'];
  if (transferredTech(t, p)) {
    return canAdjust(t, fromQuery, p) ? ['下送', '调剂'] : ['下送'];
  }
  if (t.flowNode && t.flowNode !== '工单处理') return [];
  if (status === '已委派') return p.role === 'agent-l2' ? ['撤销委派', '催办'] : [];
  if (!['待响应', '处理中', '已退回', '已升级产研', '已挂起'].includes(status)) return [];

  // OpActionBar 按类型排位，已挂起替换挂起入口。转单另受 createWorkSubmission 的原单校验约束。
  const actions: FlowAction[] = ['下送'];
  if (p.role === 'agent-l2' && t.type !== '商机' && !['synced', 'feedback', 'closed'].includes(t.feishuSync ?? '')) actions.push('升级');
  if (canAdjust(t, fromQuery, p)) actions.push('调剂');
  if (p.role !== 'agent-l2') return actions;
  actions.push('委派');
  if (status !== '已挂起') actions.push('转单');
  if (t.type !== '商机') actions.push(status === '已挂起' ? '解除挂起' : '申请挂起');
  actions.push('关闭工单', '强结');
  return actions;
}

function inputError(t: Ticket, input: FlowInput, p: MobileProfile): string {
  const { action, tasks } = input;
  if (!flowActions(t, false, p).includes(action)) return '当前工单不可执行此操作';
  const reason = input.reason?.trim();
  switch (action) {
    case '调剂':
      if (!input.target) return '请选择目标处理组';
      if (reason && reason.length > TEXT_LIMIT) return `调剂原因最多 ${TEXT_LIMIT} 字`;
      break;
    case '升级': {
      const { channel, target, person } = input;
      if (channel === '技术支持组') {
        if (target === '指定技术支持') {
          if (handlerGroupOf(person)?.id !== 'tech') return '请选择技术支持';
        } else if (target !== '到技术支持组池' || person) return '请选择升级方式';
      } else if (channel === feishu) {
        if (!['软件问题', '硬件问题', '效果问题', '其他问题'].includes(input.category ?? '')) return '请选择问题反馈分类';
      } else {
        const options = rdTargets.get(channel ?? '');
        if (!options) return '请选择升级通道';
        if (!options.includes(target ?? '')) return '请选择目标组别';
      }
      break;
    }
    case '申请挂起':
    case '关闭工单':
    case '强结':
    case '解除挂起': {
      // 弹层用中文逗号拼接可选备注，首段必须是对应动作的原因。
      const reasonName = { 申请挂起: '挂起', 解除挂起: '解除', 关闭工单: '关闭', 强结: '强结' }[action];
      if (!reasons[action].includes(reason?.split('，', 1)[0] ?? '')) return `请选择${reasonName}原因`;
      if (action === '解除挂起') break;
      const approver = input.approver?.trim() ?? '';
      if (action === '强结') {
        if (!['班组长 · 王经理', '客服主管 · 张总监'].includes(approver)) return '请选择审批人';
        break;
      }
      const home = homeGroup(t);
      const homeApproval = home === group.label ? home + '（李强）' : home;
      const own = approver === homeApproval || (approvalGroups.includes(approver) && approver.startsWith(home + '（'));
      if (action === '申请挂起' && !own) return '请核对本单归属组的挂起审批人';
      if (!own && !approvalGroups.includes(approver)) return '请选择审核组';
      break;
    }
    case '委派': {
      if (!tasks?.length || tasks.length > 5) return '请添加 1 至 5 条委派任务';
      const seen = new Set<string>();
      const toGroup = POOL_GROUPS.some(g => g.label === tasks[0].target.trim());
      for (const [i, task] of tasks.entries()) {
        const target = task.target.trim();
        const team = POOL_GROUPS.find(g => g.label === target);
        if (!target) return `请选择任务 ${i + 1} 的协办人或协办组`;
        if (!!team !== toGroup) return '请统一选择委派到人或委派到组';
        if (team) {
          const members = teamMembers[team.id];
          if (!members || team.label === homeGroup(t)) return `请选择任务 ${i + 1} 的协办组`;
          if (task.person && !members.includes(task.person)) return `请选择任务 ${i + 1} 所属组的协办人`;
        } else if (handlerGroupOf(target)?.id !== group.id || task.person) {
          return `请选择任务 ${i + 1} 的协办人或协办组`;
        }
        if (target === p.name || task.person === p.name) return '不可委派给本人';
        if (seen.has(target)) return '请勿重复委派给同一协办对象';
        seen.add(target);
        if (!task.note.trim()) return `请填写任务 ${i + 1} 的说明`;
        if (task.note.length > TEXT_LIMIT) return `任务 ${i + 1} 的说明最多 ${TEXT_LIMIT} 字`;
      }
      break;
    }
    case '转单':
      if (!destinations.some(type => type === input.target && type !== t.type)) return '请选择其他可转入的工单类型';
      break;
  }
  return '';
}

export function flowError(t: Ticket, form: ProcessFormDraft, input: FlowInput, p: MobileProfile = mobileProfiles[0]): string {
  const error = inputError(t, input, p);
  if (error) return error;
  if (input.action === '下送') return Object.values(sendErrors(t, form))[0] ?? '';
  if (input.action === '申请挂起') {
    if (!form.serviceType.trim()) return '请选择服务类型';
    if (!form.serviceMethod.trim()) return '请选择服务方式';
  }
  return '';
}

function submit(t: Ticket, applicant: string, patch: Partial<Ticket> & Pick<Ticket, 'nodeStatus' | 'flowNode'>) {
  const changes = { ...patch, prevFlowNode: t.flowNode,
    ...(t.nodeStatus === '已挂起' && { suspendedByMe: false, suspendedAt: undefined }) };
  const keys = Object.keys(changes) as (keyof Ticket)[];
  const before = Object.fromEntries(keys.map(key => [key, t[key]]));
  const freeze = patch.nodeStatus === '申请关闭中' || patch.nodeStatus === '申请强结中';
  pending.set(t, { applicant, status: changes.nodeStatus, before, frozenAt: freeze ? Date.now() : undefined });
  Object.assign(t, changes);
}

// 同 PC reopenSolveOnReject，送审只是冻结显示。撤回扣除等待整秒，未首响时只改独立解决钟。
function resumeSolve(t: Ticket, frozenAt: number) {
  const seconds = Math.max(0, Math.floor((Date.now() - frozenAt) / 1000));
  if (!seconds || t.slaAnomaly) return;
  const responded = isFirstResponded(t);
  const text = responded ? t.slaText : t.resolveSlaText;
  const parts = text?.match(/^(已超时?\s*)?(\d+):(\d{2})(?::(\d{2}))?$/);
  if (!parts) return;
  const abs = Number(parts[2]) * 3600 + Number(parts[3]) * 60 + Number(parts[4] ?? 0);
  const overdue = parts[1] || (responded ? t.slaState : t.resolveSlaState) === 'overdue';
  const ms = ((overdue ? -abs : abs) - seconds) * 1000;
  if (responded) {
    t.slaMinutes = ms / 60000;
    t.slaText = formatSlaClock(ms);
    t.slaState = slaStateOf(ms);
    t.slaSub = ms < 0 ? '已超时' : '距超时';
  } else {
    t.resolveSlaText = formatSlaClock(ms);
    t.resolveSlaState = slaStateOf(ms);
  }
  if (ms < 0) t.solveBreached = true;
}

function taskTargets(t: MobileTicket) {
  return t.mobileTasks?.map(task => [task.target, task.person].filter(Boolean).join(' · ')).join('、');
}

// 未首响时主计时字段属于首响，解决钟有独立的状态。停表保留已经发生的超时。
function stopClocks(t: Ticket, voidStop: boolean): Partial<Ticket> {
  const responded = isFirstResponded(t);
  const solveState = responded ? t.slaState : t.resolveSlaState;
  return {
    responded: responded || !voidStop,
    firstRespBreached: !!t.firstRespBreached || (!responded && t.slaState === 'overdue'),
    solveBreached: !!t.solveBreached || solveState === 'overdue',
    slaText: '—', slaSub: voidStop ? '转单中止' : '已停表', slaPaused: false,
    slaState: 'ok', resolveSlaState: undefined, resolveSlaText: undefined,
  };
}

// 仅由移动 store 注入本次生成的承接单、审批记录和提交时间，不接受弹层指定新单号。
type FlowContext = { successor?: Ticket; approval?: MobileTicket['mobileApproval']; at: string };

export function applyFlow(t: MobileTicket, input: FlowInput, context?: FlowContext, p: MobileProfile = mobileProfiles[0]): string {
  const { action, channel, target, tasks } = input;
  if (action === '调剂' || inputError(t, input, p)) return '';
  const next = context?.successor;
  if (action === '转单' && (!next || next.type !== target || next.no === t.no)) return '';
  const reason = input.reason?.trim();
  const note = reason ? `。说明：${reason}` : '';
  t.handledByMe = true;
  // 升级、委派直接进入新状态。可撤回的操作由 submit 保存原挂起标记，供撤回时还原。
  if (t.nodeStatus === '已挂起' && (action === '升级' || action === '委派')) {
    t.suspendedByMe = false;
    t.suspendedAt = undefined;
  }
  switch (action) {
    case '下送':
      submit(t, p.employeeNo, { ...stopClocks(t, false), nodeStatus: '调研中', flowNode: '调研回访' });
      return '下送后进入调研中，解决时效已停表。';
    case '申请挂起':
    case '关闭工单':
    case '强结': {
      const [nodeStatus, flowNode, reviewReason] = reviews[action];
      // 挂起申请与挂起生效都继续计时。关闭、强结送审只冻结解决钟。
      const freeze = action === '申请挂起' ? {}
        : isFirstResponded(t) ? { slaPaused: true } : { resolveSlaState: 'paused' as const };
      submit(t, p.employeeNo, { nodeStatus, flowNode, reviewReason, ...freeze });
      t.mobileApproval = context?.approval;
      const service = t.mobileApproval?.service;
      const details = service ? `。服务类型/方式：${service.type} · ${service.method}。审批单号：${t.mobileApproval?.code}` : '';
      const timing = action === '申请挂起' ? '审批通过后挂起，期间继续计时' : '审核期间冻结解决时效';
      return `${reviewReason}，等待${input.approver?.trim()}审批。原因：${reason}${details}。${timing}。`;
    }
    case '撤回': {
      const { before, frozenAt } = pending.get(t)!;
      pending.delete(t);
      const label = t.nodeStatus === '调研中' ? '下送' : t.reviewReason;
      Object.assign(t, before);
      delete t.mobileApproval;
      if (frozenAt !== undefined) resumeSolve(t, frozenAt);
      return `已撤回${label}，恢复为「${statusDisplayName(t.nodeStatus)}」。`
        + (frozenAt === undefined ? '' : '解决时效继续计时，已计入审核等待时长。');
    }
    case '解除挂起':
      t.nodeStatus = '处理中';
      t.flowNode = '工单处理';
      t.suspendedByMe = false;
      t.suspendedAt = undefined;
      t.reviewReason = undefined;
      t.slaPaused = false;
      return `解除挂起，继续处理。原因：${reason}`;
    case '升级': {
      t.upgradedByMe = t.myUpgradeAction = true;
      if (isTechEscalateChannel(channel)) {
        const person = input.person?.trim();
        const patch = techEscalationRowPatch(t, undefined, context?.at ?? t.updatedAt ?? '');
        t.lastHandler = t.assignee!;
        t.lastHandlerGroup = t.groupNames?.[0];
        t.prevFlowNode = t.flowNode;
        t.flowNode = '技术支持';
        Object.assign(t, patch);
        t.poolEnteredAt = person ? undefined : t.updatedAt;
        if (person) {
          t.assignee = person;
          t.tab = mobileProfiles.some(profile => profile.name === person) ? 'mine' : 'done';
        }
        return `升级至${person ? '技术支持 · ' + person : '技术支持池'}，二线主责不变${note}`;
      }
      t.nodeStatus = '已升级产研';
      t.upgradeCount = (t.upgradeCount ?? 0) + 1;
      if (channel === feishu) {
        t.feishuSync = 'synced';
        t.synced = true;
      }
      const destination = [channel, target, input.category].filter(Boolean).join(' · ');
      return `模拟升级至产研（${destination}），处理人不变${note}`;
    }
    case '委派':
      t.nodeStatus = '已委派';
      t.hasDelegateHistory = t.myDelegateAction = true;
      t.mobileTasks = tasks!.map(task => ({
        target: task.target.trim(), person: task.person?.trim(), note: task.note.trim(),
      }));
      return '委派协办，主责不变。' + t.mobileTasks.map(task =>
        [task.target, task.person].filter(Boolean).join(' · ') + '：' + task.note).join('；');
    case '催办':
      return '已模拟催办：' + (taskTargets(t) || '尚未完成的协办任务');
    case '撤销委派': {
      const targets = taskTargets(t);
      delete t.mobileTasks;
      t.nodeStatus = '处理中';
      return `已撤销${targets ? '对' + targets + '的' : ''}委派，工单回到主责处理人。`;
    }
    case '转单': {
      const type = destinations.find(value => value === target)!;
      t.creationLinks = [...(t.creationLinks ?? []), { no: next!.no, title: next!.title, tag: '转单', meta: next!.createdAt ?? '' }];
      t.lastHandler = t.assignee!;
      t.lastHandlerGroup = t.groupNames?.[0];
      Object.assign(t, stopClocks(t, true));
      t.nodeStatus = `已转${type}`;
      t.prevFlowNode = t.flowNode;
      t.flowNode = undefined;
      t.tab = 'done';
      t.assignee = null;
      return `已转单至新单 ${next!.no}「${next!.title}」，原单已转${type}并停表，后续请在新单处理${note}`;
    }
  }
}
