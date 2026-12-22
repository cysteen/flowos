import { isFirstResponded, isSlaPaused, SLA_COLOR, type Ticket } from '@/views/tickets/types/ticket';
import { slaFirstLine, slaResolveLine, type SlaLine } from '@/views/tickets/utils/ticketListCells';

/** 与 PC 共用首响、解决两个计时结果。移动端增加文字提示，不单独定义阈值或色值。 */
export function mobileSla(t: Ticket, kind: 'first' | 'resolve'): SlaLine {
  const line = kind === 'first' ? slaFirstLine(t) : slaResolveLine(t);
  // 转单时尚未首响，不能补记达标。已发生的超时仍保留结论。
  if (kind === 'first' && !isFirstResponded(t) && t.slaText === '—' && t.slaSub === '转单中止') {
    return t.firstRespBreached ? { text: '未达标', color: SLA_COLOR.overdue } : { text: '已停表', color: SLA_COLOR.paused };
  }
  // 运行中的计时异常不覆盖已确定的首响或解决结果。
  if (kind === 'first' ? isFirstResponded(t) : t.slaText === '—') return line;
  if (t.slaAnomaly) return { text: '计时异常', color: SLA_COLOR.paused };
  // 未首响时解决钟独立，关闭、强结送审只冻结解决钟。
  if (kind === 'resolve' && !isFirstResponded(t) && t.resolveSlaState === 'paused') {
    return { text: '已暂停', color: SLA_COLOR.paused };
  }
  if (isSlaPaused(t) && t.slaText !== '—' && (kind === 'resolve' || !isFirstResponded(t))) {
    return { text: '已暂停', color: SLA_COLOR.paused };
  }
  if (line.color === SLA_COLOR.soon) return { ...line, text: '临期 ' + line.text };
  if (line.color === SLA_COLOR.overdue) {
    // 与 PC 剩余时长一致，整分钟按「小时:分钟」显示，保留非零秒和「未达标」结论。
    const text = line.text.replace(/^超\s*/, '已超时 ').replace(/(\d+:\d{2}):00$/, '$1');
    return { ...line, text };
  }
  return line;
}
