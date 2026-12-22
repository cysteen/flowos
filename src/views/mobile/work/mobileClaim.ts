import dayjs from 'dayjs';
import { PROTOTYPE_TODAY } from '@/config/prototypeDate';
import { handlerGroupOf, isDirectClosure, isFirstResponded, isSearchableTicket } from '@/views/tickets/types/ticket';
import type { MobileTicket, useMobileWork } from './model';

type Work = ReturnType<typeof useMobileWork>;
const started = Date.now();

// H5 只有本组的演示待领取池，签入即就绪。work.pool 已按 PC inGroupPoolScope 筛选。
export function claimState(work: Work, t: MobileTicket, fromApproval = false): 'hidden' | 'sign-in' | 'ready' {
  const home = handlerGroupOf(work.name);
  if (!work.loggedIn || fromApproval || t.mobileApproval || !home || t.groupId !== home.id
    || (t.groupNames?.[0] && t.groupNames[0] !== home.label)
    || t.tab !== 'pool' || t.nodeStatus !== '未认领' || t.assignee !== null || !work.pool.includes(t)
    || !isSearchableTicket(t) || t.isFlash || t.isRefund || t.isXiaozhi || isDirectClosure(t.closureMode)
    || t.escalatedToNo || t.succeededByNo || t.creationLinks?.some(link => link.tag === '转单')) return 'hidden';
  return work.signedIn ? 'ready' : 'sign-in';
}

export function claimTicket(work: Work, t: MobileTicket, fromApproval = false): boolean {
  // 点击时再次核对当前池内原单。同步移出池后，重复点击和旧详情都不能再次领取。
  if (claimState(work, t, fromApproval) !== 'ready') return false;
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
    category: 'node', action: 'accept', who, role: '二线专员', how: '领取', what: '领取', when: at,
  }];
  return true;
}
