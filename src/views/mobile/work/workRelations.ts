import { useMobileWork, type MobileTicket } from './model';

// 只读来源单仅用于详情走查，不加入工作台、查询或派单数据。
const examples = [
  { current: 'IFLYTS-20260716-00002', no: 'IFLYZX-20260715-91002', type: '咨询', title: '换机后如何恢复已购同步课程',
    description: '原账号登录新设备后仍提示购买数学课，家长希望继续学习。', date: '2026-07-15' },
  { current: 'IFLYZX-20260818-00004', no: 'IFLYJY-20260817-91004', type: '建议', title: '建议优化日语离线包下载提示',
    description: '已下载的日语包反复提示下载，客户需要指导离线使用。', date: '2026-08-17' },
] as const;

export function visibleTickets(rows: MobileTicket[], work = useMobileWork()) {
  // 详情、关联和处理履历沿用查询中心的可见范围，审批来源单由审批中心单独授权。
  const visible = new Map(rows.filter(work.canView).map(t => [t.no, t]));
  for (const sample of examples) {
    const t = visible.get(sample.current);
    if (!t || rows.some(r => r.no === sample.no)) continue;
    const upgraded = sample.type === '咨询';
    const source: MobileTicket = {
      id: 'mw-source-' + sample.no, no: sample.no, type: sample.type, title: sample.title, problemDesc: sample.description,
      customer: t.customer, customerPhone: t.customerPhone, customerTypes: t.customerTypes, vip: t.vip,
      product: t.product, productCategory: t.productCategory, businessType: t.businessType, businessLine: t.businessLine,
      channel: t.channel, ticketSource: t.ticketSource, priority: t.priority, smartMarks: [],
      createdAt: sample.date + ' 16:20:00', updatedAt: t.createdAt, assignee: null, tab: 'done',
      nodeStatus: upgraded ? '已升级投诉' : '已转咨询', nodeStep: 1, nodeTotal: 1,
      slaMinutes: 0, slaText: '—', slaSub: '已停止', slaState: 'ok',
      creationLinks: [{ no: t.no, title: t.title, tag: upgraded ? '升级投诉' : '转单', meta: t.createdAt ?? '' }],
    };
    if (work.canView(source)) visible.set(sample.no, source);
  }
  return visible;
}

// PC ticketRelations 会引入派单与登录模块。这里读取同一组工单字段及关系标签，不跨系统加载详情。
function links(t: MobileTicket) {
  const result = [...(t.creationLinks ?? [])].map(({ tag, no }) => ({ tag, no }));
  function add(tag: string, no?: string) {
    if (no) result.push({ tag, no });
  }
  add('升级自', t.escalatedFromNo);
  add('升级投诉', t.escalatedToNo ?? t.escalatedLinkNo);
  add('承接自', t.continuationFromNo ?? t.succeedsFromNo);
  add('转单子单', t.continuationChildNo ?? t.succeededByNo);
  return result;
}

// 售后单只展示本单携带的关联信息，不纳入移动端的可打开工单集合。
export function relatedAftersale(t: MobileTicket) {
  const no = t.linkedAftersaleNo || t.aftersaleOriginNo;
  if (!no) return;
  const origin = no === t.aftersaleOriginNo;
  return {
    no,
    title: (origin ? t.aftersaleOriginTitle : undefined) || '售后工单',
    status: t.linkedAftersaleStatus || (origin ? t.aftersaleOriginStatus : undefined),
  };
}

const directions: Record<string, [string, string]> = {
  转单: ['已转单为', '转单自'], 转单自: ['转单自', '已转单为'],
  升级投诉: ['已升级为', '升级自'], 升级自: ['升级自', '已升级为'],
  重新建单自: ['承接自', 'Reopen'], Reopen: ['Reopen', '承接自'],
  转单子单: ['转单子单', '承接自'], 承接自: ['承接自', '转单子单'],
};

export function relatedTickets(t: MobileTicket, visible: Map<string, MobileTicket>) {
  const related = new Map<string, { label: string; ticket: MobileTicket }>();
  function add(no: string, tag: string, reverse: boolean) {
    const ticket = visible.get(no);
    if (!ticket || no === t.no || related.has(no)) return;
    const label = directions[tag]?.[reverse ? 1 : 0] || (reverse ? '关联工单' : tag);
    related.set(no, { label, ticket });
  }
  for (const link of links(t)) add(link.no, link.tag, false);
  for (const other of visible.values()) {
    for (const link of links(other)) {
      if (link.no === t.no) add(other.no, link.tag, true);
    }
  }
  return [...related.values()];
}
