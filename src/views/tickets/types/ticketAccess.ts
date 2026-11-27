import type { Ticket } from './ticket';
import { resolveTicketGroupNames } from './ticket';

export interface TicketViewerContext {
  roleKey: string;
  userName: string;
  groups: string[];
  canUseTickets: boolean;
  canUseQueryCenter: boolean;
  readonlyTickets?: boolean;
}

/** Data-scope gate for direct detail routes. Query-center access never grants full-detail scope. */
export function canViewTicketDetail(ticket: Ticket, viewer: TicketViewerContext): boolean {
  if (viewer.readonlyTickets) return true;
  if (!viewer.canUseTickets) return false;
  if (ticket.assignee === viewer.userName) return true;
  const ticketGroups = resolveTicketGroupNames(ticket);
  return ticketGroups.some((group) => viewer.groups.includes(group));
}

/** Whether the account may locate the ticket through the query center's own scoped result set. */
export function canLocateTicketInQueryCenter(viewer: TicketViewerContext): boolean {
  return viewer.canUseQueryCenter;
}

