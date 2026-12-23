import { IN_TRANSIT_COUNT_RULE } from '@/views/tickets/types/dispatch';
import {
  POOL_GROUPS, canTransferInQueryCenter, canTransferTicket, isDirectClosure,
  isReviewStatus, isSearchableTicket, isTransferredOut, queryCenterRowActions, TRANSFERRED_OUT_TRANSFER_TIP,
} from '@/views/tickets/types/ticket';
import { flowActions } from './mobileFlow';
import { canWorkDesk, inMobileScope, isMobileAdmin, type MobileProfile } from './mobileRoles';
import type { MobileTicket } from './model';

export const batchPerson = '王坐席';
export const batchReasonMax = 200;

// 只取 PC 演示名册中通用工单的处理组，不加载派单服务或读取其运行状态。
const members: Record<string, readonly string[]> = {
  line2: [batchPerson, '张三', '林坐席'],
  hardware: ['陈坐席', '李四'],
  general: ['徐璐', '刘洋'],
  tech: ['陈技支', '周技支'],
};
const destinations = POOL_GROUPS.filter(g => members[g.id]).map(g => ({ ...g, members: members[g.id] }));
export type BatchGroup = typeof destinations[number];

export function canBatchAdjust(fromQuery: boolean, p: MobileProfile): boolean {
  return fromQuery ? canTransferInQueryCenter(p.role) || p.role === 'team-leader' : canWorkDesk(p.role);
}

export function batchGroups(tickets: MobileTicket[], p: MobileProfile) {
  const cross = canBatchAdjust(true, p) || isMobileAdmin(p.role) || p.role === 'complaint-handler';
  if (cross) return destinations;
  const home = destinations.find(g => g.id === p.groupId);
  if (!home || !tickets.every(t => t.groupId === home.id)) return [];
  // 二线本人调剂沿用原演示去向，调度角色可选择更完整的组内名册。
  return [{ ...home, members: p.role === 'agent-l2' && home.id === 'line2' ? [batchPerson] : home.members.filter(name => name !== p.name) }];
}

export function batchSource(t: MobileTicket) {
  return t.groupNames?.[0] || POOL_GROUPS.find(g => g.id === t.groupId)?.label || '未分组';
}

// PC 退池会进入重新派送。H5 仅能置为未认领，不能把未结束的子流程改成待领取。
// 限制只作用于到池，查询中心仍可在原节点更换处理人。
export function batchPoolError(t: MobileTicket): string {
  if (isReviewStatus(t.nodeStatus) || t.flowNode === '挂起审批' || t.flowNode === '强结审批') {
    return '审批尚未结束，不能退回工单池';
  }
  if (t.nodeStatus === '已委派' || t.mobileTasks?.length) return '委派尚未结束，不能退回工单池';
  if (t.nodeStatus === '调研中' || t.flowNode === '调研回访') return '调研回访尚未结束，不能退回工单池';
  return '';
}

export function batchAdjustError(t: MobileTicket, fromQuery: boolean, p: MobileProfile): string {
  if (!canBatchAdjust(fromQuery, p)) return '当前账号无调剂权限';
  if (!isSearchableTicket(t)) return '草稿或归档工单不可调剂';
  if (isTransferredOut(t)) return TRANSFERRED_OUT_TRANSFER_TIP;
  if (!canTransferTicket(t) || isDirectClosure(t.closureMode) || t.escalatedToNo || t.succeededByNo || t.creationLinks?.some(link => link.tag === '转单')) {
    return '工单已结束，不可调剂';
  }
  if (t.isFlash || t.isRefund || t.isXiaozhi) return '专项工单请在 PC 端办理';
  if (fromQuery) {
    // 班组长按来源组授权，目的组不受管辖范围限制。其他查询角色沿用 PC 调度判断。
    if (p.role === 'team-leader') return inMobileScope(p, t) ? '' : '仅可调剂管辖组内工单';
    const action = queryCenterRowActions(t, p.role).find(item => item.label === '调剂');
    if (!action || action.disabled) return action?.tip || '当前工单不可调剂';
  } else if (p.role === 'complaint-handler' && (t.type !== '投诉' || t.controlledBy !== p.name)) {
    return '仅可调剂本人已管控的投诉工单';
  } else if (!flowActions(t, false, p).includes('调剂')) {
    return t.nodeStatus === '已委派' ? '委派中不可调剂' : '仅可调剂本人可办理的工单';
  } else if (!batchGroups([t], p).length) {
    return '仅可调剂本组工单';
  }
  return '';
}

export function destinationError(t: MobileTicket, group: BatchGroup, person: string) {
  if (person === '') {
    return batchPoolError(t) || (t.nodeStatus === '未认领' && t.groupId === group.id ? '工单已在目标组池' : '');
  }
  if (!group.members.includes(person)) return '请选择目标组内的处理人';
  return t.assignee === person ? '已由' + person + '处理，请重新选择' : '';
}

export interface BatchAdjustInput {
  target: string;
  person: string; // 空串表示到池，与单工单调剂一致
  reason: string;
  selection: string;
  confirmedLoad?: number;
}

// 弹层打开时锁定工单范围和归属。列表重排或工单被他人处理后，不能静默改交另一批单。
export function batchSelection(tickets: MobileTicket[], fromQuery: boolean, p: MobileProfile) {
  return JSON.stringify([p.role, p.employeeNo, fromQuery, tickets.map(t => [
    t.no, t.nodeStatus, t.assignee, t.groupId, t.groupNames, t.controlledBy, t.flowNode, t.updatedAt, t.mobileApproval?.code, t.mobileTasks,
  ])]);
}

// PC 逐单用「当前在途 + 1」判断本次是否超额。下一单看到的在途只累加实际占用容量的状态。
export function batchLoad(tickets: MobileTicket[], load: { inTransit: number; cap: number }) {
  let after = load.inTransit;
  const over = new Set<string>();
  for (const t of tickets) {
    if (after + 1 > load.cap) over.add(t.no);
    if (t.nodeStatus === '未认领' || IN_TRANSIT_COUNT_RULE[t.nodeStatus] === 'assignee') after++;
  }
  return { ...load, after, over };
}
