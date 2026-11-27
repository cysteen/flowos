import { onMounted, onScopeDispose } from 'vue';
import { useRiskReportStore } from '@/stores/riskReports';
import { useDerivedTicketStore } from '@/stores/derivedTickets';
import { REPORT_ASSESS_LIMIT_MIN, useRiskClock } from '@/stores/riskShared';
import { TICKETS } from '@/mock/tickets';
import { isLiveTicket } from '@/views/tickets/types/ticket';
import { createRiskReminderScheduler } from './notificationEngine';
import { notifyRiskReminder } from './managedNotifications';

/** App级安装，与路由无关；卸载/HMR均销毁本轮新增的扫描器。 */
export function useGlobalNotificationScheduler() {
  const reports = useRiskReportStore();
  const derived = useDerivedTicketStore();
  const clock = useRiskClock();
  const scheduler = createRiskReminderScheduler({
    syncClock: (now) => { clock.nowTick.value = now; },
    entries: () => reports.reports,
    limitMinutes: () => REPORT_ASSESS_LIMIT_MIN,
    isEnded: (no) => {
      const ticket = TICKETS.find((t) => t.no === no) ?? derived.find(no);
      return !ticket || !isLiveTicket(ticket, derived.escalatedToNoOf);
    },
    deliver: (r, phase, now) => {
      const report = reports.findById(r.id, r.tenantId);
      if (report) notifyRiskReminder(report, phase, now);
    },
  });
  onMounted(scheduler.start);
  onScopeDispose(scheduler.dispose);
  if (import.meta.hot) import.meta.hot.dispose(scheduler.dispose);
  return scheduler;
}
