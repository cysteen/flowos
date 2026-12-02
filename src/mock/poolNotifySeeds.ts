import { ITERATION_NOTIFY_CONTENTS } from '@/mock/notifyTemplates';
import type { NotifyRecord } from '@/views/tickets/types/operationTabs';

/**
 * 【1025】工单池待领取提醒（规则 R18 · 事件 ticket.pooled）的种子通知记录。
 * 种子单进池发生在页面打开之前，运行时通知记录里没有这条，按工单号补在这里。
 * 收件人为分组全员，接收人展示组名（《【815】》§8.4 班组通知）。
 */
export const POOL_NOTIFY_SEEDS: Record<string, NotifyRecord[]> = {
  // 风险报备三阶段展示样例，不触发真实通知或计时。
  'IFLYTS-20260716-00002': (['riskOverdue', 'riskNear', 'riskEntry'] as const).map((phase, index) => {
    const template = ITERATION_NOTIFY_CONTENTS[phase];
    const values: Record<string, string> = {
      reporterName: '张三', reportTime: '2026-12-02 09:00:00',
      ticketNo: 'IFLYTS-20260716-00002', title: '退款迟迟未到账',
      assessDueTime: '2026-12-02 11:00:00', remainingDuration: '30分钟',
    };
    return {
      id: `risk-reminder-demo-${phase}`, kind: 'risk' as const, title: template.subject,
      receiver: '王客诉', when: ['2026-12-02 11:00:01', '2026-12-02 10:30:00', '2026-12-02 09:00:00'][index]!,
      channel: 'IM（i讯飞）', status: '原型示例',
      content: template.body.replace(/\$\{(\w+)\}/g, (_, key: string) => values[key] ?? ''),
    };
  }),
  'IFLYZX-20260610-00011': [
    {
      id: 'pool-seed-t13',
      kind: 'group',
      title: '工单池待领取提醒',
      receiver: '受理一组全体成员',
      when: '2026-06-10 09:12:05',
      channel: 'IM',
      status: '未读',
      content:
        '您所在的受理一组来了一条新工单（IFLYZX-20260610-00011），请尽快领取处理。\n\n'
        + '系统登录地址：http://xfkf.iflytek.com/ngs/SSOVerifyLogin',
    },
  ],
};

export function poolNotifySeedsOf(ticketNo: string): NotifyRecord[] {
  return POOL_NOTIFY_SEEDS[ticketNo] ?? [];
}
