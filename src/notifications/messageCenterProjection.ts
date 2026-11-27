import type { NotifyRule } from '@/mock/notifyRules';
import type { RuntimeNotifyRecord } from '@/stores/notifyLog';
import { isManagedNotificationEvent } from './notificationRecipients';

export interface InAppTemplateRow {
  id: string | number; code: string; name: string; content: string; status: string;
  prototypeOnly?: boolean; ruleId?: string;
}
export interface InAppRecordRow {
  id: string; time: string; to: string; tpl: string; read?: boolean;
  content?: string; title?: string; ticketNo?: string; targetTicketNo?: string; prototypeOnly?: boolean;
}
export function runtimeInAppTemplates(rules: NotifyRule[]): InAppTemplateRow[] {
  return rules.filter((r) => isManagedNotificationEvent(r.event) && r.channels.includes('站内信')).map((r) => ({
    id: 'rule-' + r.id, code: r.id, name: r.name, content: r.contents.站内信?.body ?? '',
    status: r.enabled ? '启用' : '停用', prototypeOnly: true, ruleId: r.id,
  }));
}
export function runtimeInAppRecords(records: RuntimeNotifyRecord[], rules: NotifyRule[]): InAppRecordRow[] {
  return records.filter((r) => r.prototypeOnly && r.channel === '站内信').map((r) => ({
    id: r.id, time: r.when, to: r.receiver,
    tpl: rules.find((x) => x.id === r.ruleId)?.name ?? r.ruleId ?? r.title,
    content: r.content, title: r.title, ticketNo: r.ticketNo, targetTicketNo: r.targetTicketNo, prototypeOnly: true,
    // 本地留痕没有真实收件箱阅读回执，不能补造已读/未读。
  }));
}
export function filterInAppTemplates(rows: InAppTemplateRow[], keyword: string) {
  const k = keyword.trim().toLowerCase();
  return rows.filter((r) => !k || [r.code, r.name, r.content].join(' ').toLowerCase().includes(k));
}
export function filterInAppRecords(rows: InAppRecordRow[], keyword: string, state = 'all') {
  const k = keyword.trim().toLowerCase();
  return rows.filter((r) => (!k || [r.to, r.tpl, r.ticketNo, r.content].join(' ').toLowerCase().includes(k))
    && (state === 'all' || (state === 'prototype' ? r.prototypeOnly
      : !r.prototypeOnly && (state === 'read' ? r.read === true : r.read === false))));
}
