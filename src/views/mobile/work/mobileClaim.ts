import dayjs from 'dayjs';
import { PROTOTYPE_TODAY } from '@/config/prototypeDate';
import { POOL_GROUPS, isDirectClosure, isFirstResponded, isSearchableTicket } from '@/views/tickets/types/ticket';
import type { TlRole } from '@/views/tickets/types/ticketDetail';
import { inMobilePool, type MobileRole } from './mobileRoles';
import type { MobileTicket, useMobileWork } from './model';

type Work = ReturnType<typeof useMobileWork>;
const started = Date.now();

const claimRoles: Partial<Record<MobileRole, TlRole>> = {
  'agent-l2': '二线专员', 'tech-support': '技术支持', 'team-leader': '二线班组长',
  'complaint-handler': '客诉专员', 'complaint-supervisor': '投诉督导',
  'ops-admin': '管理员', 'tenant-admin': '管理员', 'system-admin': '管理员',
};

// 列表和详情均按当前登录人的实际工单池判断领取权限。
export function claimState(work: Work, t: MobileTicket, fromApproval = false): 'hidden' | 'claimable' {
  if (!work.loggedIn || !work.hasDesk || !claimRoles[work.roleKey] || fromApproval
    || !t || t.mobileApproval || !inMobilePool(work.profile, t) || !work.pool.includes(t)
    || !isSearchableTicket(t) || t.isFlash || t.isRefund || t.isXiaozhi || isDirectClosure(t.closureMode)
    || t.escalatedToNo || t.succeededByNo || t.creationLinks?.some(link => link.tag === '转单')) return 'hidden';
  const group = POOL_GROUPS.find(g => g.id === t.groupId);
  if (group && t.groupNames?.[0] && t.groupNames[0] !== group.label) return 'hidden';
  return 'claimable';
}

export function claimTicket(work: Work, t: MobileTicket, fromApproval = false): boolean {
  // 点击时再次核对当前池内原单。同步移出池后，重复点击和旧详情都不能再次领取。
  if (claimState(work, t, fromApproval) !== 'claimable') return false;
  const now = dayjs(PROTOTYPE_TODAY).add(Date.now() - started, 'ms').format('YYYY-MM-DD HH:mm:ss');
  const at = t.updatedAt && t.updatedAt > now ? t.updatedAt : now;
  const who = work.name;
  // 对齐 PC claimPoolTicket 和售后回流分支。领取本身不算首次响应。
  t.responded = !!t.returnedFromAftersale || isFirstResponded(t);
  t.assignee = who;
  t.tab = 'mine';
  t.nodeStatus = t.returnedFromAftersale ? '处理中' : '待响应';
  t.poolEnteredAt = undefined;
  t.updatedAt = at;
  t.eventTimeline = [...(t.eventTimeline ?? []), {
    id: `tl-${t.no}-claim-${(t.eventTimeline?.length ?? 0) + 1}`,
    category: 'node', action: 'accept', who, role: claimRoles[work.roleKey]!, how: '领取', what: '领取', when: at,
  }];
  return true;
}
