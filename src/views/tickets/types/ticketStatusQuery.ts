import {
  BASELINE_STATUSES, statusDisplayName, ticketStatusDisplayName, type NodeStatus, type Ticket,
} from './ticket';
import { REFUND_STATUS_SYSTEM } from './refund';

// PC 与 H5 筛选均保留子状态值，只在展示时转换名称。
export const NODE_STATUS_OPTIONS = BASELINE_STATUSES
  .filter(s => s !== '自动刷机中' && s !== REFUND_STATUS_SYSTEM)
  .flatMap((s): (NodeStatus | '排队中')[] => {
    if (s === '未认领') return [s, '排队中'];
    if (s === '处理中') return [s, '自动刷机中', REFUND_STATUS_SYSTEM];
    return [s];
  })
  .map(value => ({ value, label: statusDisplayName(value) }));

// 排队中与待领取同属未认领，按当前列表的展示口径区分。
export function matchesNodeStatus(t: Ticket, value: string, display = ticketStatusDisplayName): boolean {
  if (!value) return true;
  if (value === '排队中') return display(t) === value;
  return t.nodeStatus === value && display(t) !== '排队中';
}
