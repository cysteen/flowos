import { computed, reactive } from 'vue';
import { makeTicketNo } from '@/constants/ticketNo';
import type { AftersaleOrder } from '@/mock/aftersaleWorkbench';
import { TICKETS } from '@/mock/tickets';
import { routeAftersaleEvent, type AftersaleEvent } from '@/views/tickets/composables/aftersaleEvents';
import { isFlashTicket } from '@/views/tickets/types/flash';
import { isTicketClosed, type Ticket } from '@/views/tickets/types/ticket';
import type { TimelineEntry } from '@/views/tickets/types/ticketDetail';
import { opTimeNow } from '@/views/tickets/utils/opTime';
import { creationRevision, localAftersaleOrders, persistCreatedRows } from './creationLedger';
import { useFlashStore } from './flash';
import { useUserStore } from './user';
import { aftersaleStatusTier } from '@/views/tickets/composables/aftersaleButtonForm';

export interface TransferOrder extends AftersaleOrder {
  ticketNo: string;
  ticketTitle: string;
  settled: boolean;
  canReturn: boolean;
  history: { direction: '客服转售后' | '售后转客服'; operator: string; at: string; note: string }[];
}

/** 两端按售后单号读取同一笔转交。客服单承接后沿用原售后单的交接记录。 */
export const transferOrders = computed(() => {
  creationRevision.value;
  const flash = useFlashStore();
  const records = new Map<string, TransferOrder['history']>();
  const active = new Map<string, Ticket>();
  for (const t of TICKETS) {
    const no = t.linkedAftersaleNo ?? t.aftersaleOriginNo;
    const entries = isFlashTicket(t) && no ? flash.timelineOf(t.no) : t.eventTimeline;
    // 同秒交接按原单履历顺序倒排。承接新单排在旧单之前，不能再把整条链反转。
    for (let i = (entries?.length ?? 0) - 1; i >= 0; i--) {
      const entry = entries![i];
      const info = entry.aftersaleTransfer;
      if (!info) continue;
      const history = records.get(info.asNo) ?? [];
      history.push({ direction: info.direction, operator: entry.who, at: entry.when, note: info.note });
      records.set(info.asNo, history);
    }
    if (!no || t.succeededByNo || t.escalatedToNo || t.aftersaleRelation === 'escalated') continue;
    // 关联售后、升级投诉回传不属于二次互转。
    if (t.linkedAftersaleNo && t.type === '投诉' && !t.returnedFromAftersale) continue;
    active.set(no, t);
  }
  const orders: TransferOrder[] = [];
  for (const [no, t] of active) {
    const history = (records.get(no) ?? []).sort((a, b) => b.at.localeCompare(a.at));
    const settled = isTicketClosed(t.nodeStatus) || t.tab === 'done';
    const waiting = t.nodeStatus === '已转出'
      || (!!t.linkedAftersaleNo && settled && !t.returnedFromAftersale && !isFlashTicket(t));
    if (!waiting && !history.length) continue;
    const local = localAftersaleOrders.value.find((o) => o.no === no);
    const status = reactive(t).linkedAftersaleStatus ?? t.aftersaleOriginStatus ?? '处理中';
    const canReturn = (waiting || history[0]?.direction === '客服转售后')
      && status !== '已转回客服' && aftersaleStatusTier(status) === 'open';
    if (!canReturn && !history.length && settled) continue;
    orders.push({
      id: 'handover-' + no, no, tab: 'outlet', ticketNo: t.no, ticketTitle: t.title,
      customer: local?.customer ?? t.customer,
      phone: local?.phone ?? t.customerPhone?.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2') ?? '—',
      serviceType: local?.serviceType ?? t.linkedAftersaleServiceType ?? t.aftersaleOriginServiceType ?? '—',
      product: local?.product ?? t.product, address: local?.address ?? t.customerAddress ?? '—',
      status, statusColor: canReturn ? '#1a6fff' : '#64748b', statusBg: canReturn ? '#edf4ff' : '#f1f5f9',
      createdAt: local?.createdAt ?? t.createdAt ?? '—', history, canReturn,
      settled,
    });
  }
  return orders.sort((a, b) => (b.history[0]?.at ?? b.createdAt).localeCompare(a.history[0]?.at ?? a.createdAt));
});

/** 仅在激活成功并已写入本单履历时更新关联单。 */
export function recordActivation(ticket: Ticket, entry: TimelineEntry, status: string) {
  const info = entry.aftersaleTransfer;
  if (info?.direction !== '客服转售后' || ticket.eventTimeline?.some((e) => e.id === entry.id)) return;
  const derived = ticket.aftersaleOriginNo === info.asNo;
  if (!derived && ticket.linkedAftersaleNo !== info.asNo) return;
  const next = {
    ...ticket,
    ...(derived ? { aftersaleOriginStatus: status, aftersaleOriginClosedAt: undefined } : { linkedAftersaleStatus: status }),
    eventTimeline: [...(ticket.eventTimeline ?? []), entry], updatedAt: entry.when,
  };
  persistCreatedRows([next]);
}

/** 售后工作台本地交互复用已有回传路由，沿用原单、重派、承接均由路由判定。 */
export function returnToService(no: string, note: string, operator: string) {
  if (!useUserStore().canAccess('aftersale')) throw new Error('当前账号无权转回客服。');
  const order = transferOrders.value.find((o) => o.no === no);
  const ticket = TICKETS.find((t) => t.no === order?.ticketNo);
  if (!order?.canReturn || !ticket || ![ticket.aftersaleOriginNo, ticket.linkedAftersaleNo].includes(no)) {
    throw new Error('售后单状态已变化，请核对关联工单。');
  }
  const now = new Date();
  const e: AftersaleEvent = {
    type: 'AS_RETURNED', asNo: no, eventId: no + '-return-' + now.getTime(), at: opTimeNow(now),
    operator, transferNote: note.trim(), status: '已转回客服',
  };
  if (isFlashTicket(ticket)) {
    const result = useFlashStore().receiveAftersaleEvent(e);
    if (!result.ok) throw new Error(result.message);
    return ticket.no;
  }
  if (order.settled) {
    let seq = 1;
    while (TICKETS.some((t) => t.no === makeTicketNo('咨询', seq, now))) seq++;
    const newNo = makeTicketNo('咨询', seq, now);
    e.inbound = {
      id: 'as-' + newNo, no: newNo, title: ticket.title, customer: ticket.customer,
      product: ticket.product, customerPhone: ticket.customerPhone, sn: ticket.sn,
      productCategory: ticket.productCategory, businessLine: ticket.businessLine,
      problemDesc: ticket.problemDesc, groupId: ticket.groupId, asTitle: ticket.aftersaleOriginTitle,
      asServiceType: order.serviceType,
    };
  }
  const { rows, created, outcome } = routeAftersaleEvent([ticket], e);
  if (!['redispatched', 'returned-again', 'succeeded'].includes(outcome)) {
    throw new Error('当前工单无法转回，请核对关联工单。');
  }
  persistCreatedRows(created ? [...rows, created] : rows);
  return created?.no ?? ticket.no;
}
