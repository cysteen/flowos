import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import dayjs from 'dayjs';
import { PROTOTYPE_TODAY } from '@/config/prototypeDate';
import { APPROVAL_ACTION_ROLES, type RoleKey } from '@/config/roles';
import { useMobileWork, type MobileTicket } from './model';

export const approvalTypes = ['申请挂起', '申请关闭', '工单强结审批', '升级', '调剂'];
export type ApprovalDecision = '通过' | '免审' | '驳回' | '撤回';
export interface Approval {
  id: string;
  no: string;
  title: string;
  type: string;
  applicant: string;
  node: string;
  status: '审批中' | '已通过' | '已驳回' | '已撤回';
  time: string;
  reason: string;
  group: string;
  actor?: string;
  decision?: ApprovalDecision;
  opinion?: string;
  handledAt?: string;
  mine: boolean;
  team: boolean;
  cc: boolean;
  todo: boolean;
  done: boolean;
  canViewTicket: boolean;
}
const reviewTypes = { 申请挂起: '申请挂起', 关闭工单: '申请关闭', 强结: '工单强结审批' } as const;
const states = {
  申请挂起: ['申请挂起中', '已挂起'],
  申请关闭: ['申请关闭中', '已关闭'],
  工单强结审批: ['申请强结中', '已强结'],
} as const;

// 免审和驳回必填只看申请类型，工单标题可能提及其他业务。
export function isForceCloseApproval(row: Pick<Approval, 'type'>) {
  return row.type === reviewTypes.强结;
}

export const useMobileApprovals = defineStore('mobile-approvals', () => {
  const work = useMobileWork();
  // 原型账号兼任组内审批人，办理页面继续沿用二线专员权限。
  const approvalRole = ref<RoleKey>('team-leader');
  const canApprove = computed(() => work.loggedIn && APPROVAL_ACTION_ROLES.includes(approvalRole.value));
  const started = Date.now();
  const now = () => dayjs(PROTOTYPE_TODAY).add(Date.now() - started, 'ms').format('YYYY-MM-DD HH:mm:ss');
  let serial = 900;
  const rows = ref<Approval[]>([]);
  // 审批人能查看的申请附件工单不进入本人工作台，且不能从此入口取得办理权限。
  const snapshots = ref<Record<string, MobileTicket>>({});
  const visible = computed(() => work.loggedIn
    ? rows.value.filter(r => r.mine || r.cc || canApprove.value && (r.team || r.todo || r.done)) : []);
  const count = computed(() => canApprove.value ? visible.value.filter(r => r.todo && r.status === '审批中').length : 0);
  function source(no: string) {
    if (!visible.value.some(row => row.no === no && row.canViewTicket)) return;
    return work.rows.find(t => t.no === no) ?? snapshots.value[no];
  }

  function example(no: string, type: keyof typeof states, title: string, applicant: string,
    product: string, reason: string, time: string) {
    rows.value.push({
      id: 'AP-' + ++serial, no, type, title, applicant, reason, time, group: work.group,
      status: '审批中', node: '审批人', mine: false, team: true, todo: true, done: false, cc: false, canViewTicket: true,
    });
    snapshots.value[no] = {
      id: 'review-' + no, no, title, type: '咨询', product, problemDesc: title, latestHandling: reason,
      customer: '客户', vip: false, channel: '电话', ticketSource: '电话', businessType: '智能硬件',
      businessLine: '智能硬件业务线', productCategory: '智能硬件', priority: 'P1', smartMarks: [],
      tab: 'done', assignee: applicant, groupId: 'line2', groupNames: [work.group], builderShort: applicant,
      nodeStep: 2, nodeTotal: 3, nodeStatus: states[type][0], flowNode: type === '申请挂起' ? '挂起审批' : '强结审批',
      updatedAt: time, createdAt: time.slice(0, 10) + ' 08:00:00', responded: true, slaState: 'ok',
      slaMinutes: 90, slaText: '01:30:00', slaSub: '距超时', slaPaused: type !== '申请挂起',
    };
  }
  example('IFLYZX-20260818-00131', '申请挂起', '录音笔连接电脑后无法导出录音', '王坐席', '智能录音笔 SR502',
    '故障复现日志已提交，等待研发确认修复版本。已与客户约定明日回电。', '2026-08-18 11:45:00');
  example('IFLYZX-20260818-00132', '申请关闭', '同一笔翻译机维修申请重复登记', '林坐席', '翻译机 4.0',
    '客户确认同一设备已登记维修申请，原单继续跟进，本单申请关闭。', '2026-08-18 10:32:00');
  example('IFLYZX-20260817-00133', '工单强结审批', '办公本屏幕异常，客户多次未接听', '王坐席', '智能办公本 X3',
    '多次回拨未接通，已短信告知售后服务入口，申请强结。', '2026-08-17 16:20:00');

  function history(no: string, type: string, reason: string, mine: boolean, done: boolean) {
    const t = work.rows.find(item => item.no === no);
    if (!t) return;
    rows.value.push({
      id: 'AP-' + ++serial, no, type, title: t.title, applicant: mine ? work.name : '王坐席',
      node: '审批完成', status: '已通过', time: '2026-08-18 10:10:00', reason, group: work.group,
      actor: done ? work.name : '王组长', handledAt: '2026-08-18 11:00:00', opinion: '同意',
      mine, team: true, cc: !mine && !done, todo: false, done, canViewTicket: true,
    });
  }
  history('IFLYZX-20260817-00008', '申请挂起', '等待客户补充设备日志。', true, false);
  history('IFLYJY-20260815-00011', '申请关闭', '建议已合并到同类需求。', false, true);
  history('IFLYZX-20260814-00012', '工单强结审批', '客户主动放弃处理。', false, false);

  function finish(row: Approval, action: ApprovalDecision, opinion: string) {
    row.status = action === '撤回' ? '已撤回' : action === '驳回' ? '已驳回' : '已通过';
    row.node = row.status === '已通过' ? '已完成' : row.status;
    row.actor = work.name;
    row.decision = action;
    row.opinion = opinion;
    row.handledAt = now();
    row.done = action !== '撤回';
    row.todo = false;
  }

  // 两个入口共享工单流转的成功结果。撤回仍由工单本身恢复原节点和计时。
  work.$onAction(({ name, args, after }) => {
    if (name !== 'submitFlow') return;
    const [t, , input] = args;
    after(ok => {
      if (!ok) return;
      if (input.action === '撤回') {
        const row = rows.value.find(r => r.no === t.no && r.mine && r.status === '审批中');
        if (row) finish(row, '撤回', '');
        return;
      }
      if (input.action !== '申请挂起' && input.action !== '关闭工单' && input.action !== '强结') return;
      const request = t.mobileApproval;
      if (!request) return;
      rows.value.unshift({
        id: request.code, no: t.no, type: reviewTypes[input.action], title: t.title, applicant: work.name,
        reason: request.reason, time: request.submittedAt, group: request.approver, node: t.flowNode || '审批人',
        status: '审批中', mine: true, team: true, todo: false, done: false, cc: false, canViewTicket: true,
      });
    });
  }, true);

  // 列表、详情和提交均检查当前审批身份、待办归属和来源工单的实际送审状态。
  function canReview(row: Approval, action: ApprovalDecision) {
    if (!canApprove.value || !row.todo || row.done || row.mine || row.applicant === work.name
      || row.status !== '审批中' || !['通过', '免审', '驳回'].includes(action)) return false;
    const state = states[row.type as keyof typeof states];
    const ticket = snapshots.value[row.no];
    if (!state || !ticket || ticket.nodeStatus !== state[0]) return false;
    return action !== '免审' || (isForceCloseApproval(row) && ticket.nodeStatus === '申请强结中');
  }

  function canWithdraw(row: Approval) {
    const t = work.rows.find(ticket => ticket.no === row.no);
    const state = states[row.type as keyof typeof states];
    return work.loggedIn && row.mine && row.status === '审批中' && !!state
      && t?.mobileApproval?.code === row.id && t.nodeStatus === state[0] && work.actionsFor(t, false).includes('撤回');
  }

  function decide(id: string, action: ApprovalDecision, opinion = '') {
    const row = visible.value.find(item => item.id === id);
    if (!work.loggedIn || !row || row.status !== '审批中') return false;
    if (action === '撤回') {
      const t = work.rows.find(ticket => ticket.no === row.no);
      if (!t || !canWithdraw(row)) return false;
      return work.submitFlow(t, work.processForm(t), { action: '撤回' });
    }
    if (!canReview(row, action)) return false;
    const text = action === '免审' ? '' : opinion.trim();
    if (action === '驳回' && isForceCloseApproval(row)) {
      if (!text) { work.notice('请填写驳回原因'); return false; }
      if (text.length > 500) { work.notice('驳回理由最多 500 字'); return false; }
    }
    const t = snapshots.value[row.no];
    const status = states[row.type as keyof typeof states];
    finish(row, action, text);
    t.nodeStatus = action === '驳回' ? '处理中' : status[1];
    t.slaPaused = false;
    t.updatedAt = row.handledAt!;
    if (t.nodeStatus === '已挂起') t.suspendedAt = t.updatedAt;
    const ended = t.nodeStatus === '已关闭' || t.nodeStatus === '已强结';
    t.flowNode = ended ? undefined : '工单处理';
    if (ended) { t.slaText = '—'; t.slaSub = '已停表'; }
    work.notice(action === '免审' ? '已免审 ' + row.id : '审批已' + action);
    return true;
  }
  return { rows: visible, count, approvalRole, canApprove, canReview, canWithdraw, source, decide };
});
