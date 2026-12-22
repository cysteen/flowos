import type { RoleKey } from '@/config/roles';
import { IN_TRANSIT_COUNT_RULE } from '@/views/tickets/types/dispatch';
import {
  WORKBENCH_HANDLER, canTransferInQueryCenter, canTransferTicket, handlerGroupOf,
  isReviewStatus, isSearchableTicket, isTransferredOut, queryCenterRowActions, TRANSFERRED_OUT_TRANSFER_TIP,
} from '@/views/tickets/types/ticket';
import { flowActions } from './mobileFlow';
import type { MobileTicket } from './model';

// 兼任授权仅用于查询列表调剂，不切换主角色，也不授予跨组、审批或工单办理权。
export const mobileOperator = Object.freeze({ employeeNo: '82002', name: WORKBENCH_HANDLER, role: 'agent-l2' } as const);
const queryDelegates: Partial<Record<string, RoleKey>> = { '82002': 'ops-monitor' };
const queryRole = queryDelegates[mobileOperator.employeeNo] ?? mobileOperator.role;
const home = handlerGroupOf(mobileOperator.name)!;
export const batchPerson = '王坐席';
export const batchReasonMax = 200;

export function canBatchAdjust(fromQuery: boolean): boolean {
  return fromQuery ? canTransferInQueryCenter(queryRole) : mobileOperator.role === 'agent-l2';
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

export function batchAdjustError(t: MobileTicket, fromQuery: boolean): string {
  if (!canBatchAdjust(fromQuery)) return '当前账号无调剂权限';
  if (!isSearchableTicket(t)) return '草稿或归档工单不可调剂';
  if (isTransferredOut(t)) return TRANSFERRED_OUT_TRANSFER_TIP;
  if (!canTransferTicket(t) || t.escalatedToNo || t.succeededByNo || t.creationLinks?.some(link => link.tag === '转单')) {
    return '工单已结束，不可调剂';
  }
  if (t.isFlash || t.isRefund || t.isXiaozhi) return '专项工单请在 PC 端办理';
  if (t.groupId !== home.id || (t.groupNames?.[0] && t.groupNames[0] !== home.label)) return '仅支持本组工单';
  if (fromQuery) {
    // PC 查询中心按调度权限判断在办单，包含未认领单及其他处理人的单。
    const action = queryCenterRowActions(t, queryRole).find(item => item.label === '调剂');
    if (!action || action.disabled) return action?.tip || '当前工单不可调剂';
    const poolError = batchPoolError(t);
    if (poolError && t.assignee === batchPerson) return poolError + '，本组暂无其他可选处理人';
  } else if (!flowActions(t, false).includes('调剂')) {
    return t.nodeStatus === '已委派' ? '委派中不可调剂' : '仅可调剂本人可办理的工单';
  }
  return '';
}

export interface BatchAdjustInput {
  target: string;
  person: string; // 空串表示到池，与单工单调剂一致
  reason: string;
  selection: string;
  confirmedLoad?: number;
}

// 弹层打开时锁定工单范围和归属。列表重排或工单被他人处理后，不能静默改交另一批单。
export function batchSelection(tickets: MobileTicket[], fromQuery: boolean) {
  return JSON.stringify([fromQuery, tickets.map(t => [
    t.no, t.nodeStatus, t.assignee, t.groupId, t.flowNode, t.updatedAt, t.mobileApproval?.code, t.mobileTasks,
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
