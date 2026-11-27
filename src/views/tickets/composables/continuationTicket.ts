import type { TicketDetailMeta } from '@/mock/ticketDetail';
import type { Ticket } from '../types/ticket';
import type { CreateWorkItem } from '../types/createWork';
import { copy } from '../types/createWork';
import { currentHandlerName } from '../types/ticket';
import { useUserStore } from '@/stores/user';
import { inheritedText } from './inheritedSourceFields';

/** 承接补充复用标准建单字段；原单只作关联，新单独立入池。 */
export function prepareContinuation(item: CreateWorkItem, ticket: Ticket, row: Ticket, detail: TicketDetailMeta) {
  const text = String(item.form?.continuationSupplement ?? '').trim();
  if (!text) throw new Error('请填写本次补充内容。');
  const attachments = copy((item.form?.continuationAttachments ?? []) as string[]);
  const user = useUserStore();
  const originalDescription = ticket.problemDesc || inheritedText(row.problemDesc, detail.demand);
  Object.assign(ticket, {
    problemDesc: [originalDescription, text].filter(Boolean).join('\n\n'),
    problemDescAttachments: [...(ticket.problemDescAttachments ?? []), ...attachments],
    nodeStatus: '未认领', tab: 'pool', assignee: null, groupId: row.groupId ?? detail.groupId,
    groupNames: copy(row.groupNames ?? detail.groupNames ?? []), poolEnteredAt: ticket.createdAt, responded: false,
    supplementUnread: true, supplementContacted: false, supplementPendingCount: 1,
    creationSupplements: [{ id: `cw-${item.id}-supplement`, who: currentHandlerName(user.roleKey, user.name), when: ticket.createdAt!, content: text, supplementType: '问题描述补充', attachments, read: false, contacted: false }],
  });
}
