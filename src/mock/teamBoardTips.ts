/**
 * 班组长看板 · 指标口径提示
 * 内容对齐【915】班组长看板 PRD §8 指标口径总表「提示文案」列，
 * 并按原型现行口径修订（积压＝超解决时效）。
 */
import type { KpiTip } from '@/mock/homeOverview';

export type { KpiTip };

/** 提示统一说明指标含义，必要时补充统计范围、计算方式与边界；使用简洁业务语言。 */
export const BOARD_METRIC_TIPS: Record<string, KpiTip> = {
  /* ── 重点关注 · 主盯 ── */
  'backlog': {
    define: '当前已超过解决时效、仍未解决的本班组工单。',
  },
  'unassigned': {
    define: '当前尚未分配处理人的本班组工单。',
  },
  'delegated': {
    define: '当前已委派、尚未完成处理的本班组工单。',
  },
  'suspended': {
    define: '当前处于挂起状态、等待外部反馈的本班组工单。',
  },
  'transferredOut': {
    define: '当前已转出本班组、等待对方回传的工单。',
  },
  'returned': {
    define: '今天退回本班组、尚待重新处理的工单。',
  },
  'transferIn': {
    define: '今天调入本班组、尚待处理的工单。',
  },

  /* ── 关注事件 ── */
  'urge': {
    define: '本周本班组未结案工单收到的催单次数。',
    rule: '按催单次数统计，同一工单可被多次催单。',
  },
  'supplement': {
    define: '今天本班组收到的补充记录数。',
  },
  'appointment': {
    define: '本班组工单中登记的待沟通预约条数。',
  },

  /* ── 今日指标 · 数量 ── */
  'inbound': {
    define: '今天进入本班组的工单。',
    formula: '创建进入 + 其他班组转入',
    rule: '同一工单同一自然日最多计 1 次。',
  },
  'forward': {
    define: '今天本班组完成下送的工单。',
    formula: '下送 + 关闭工单 + 强结',
    rule: '同一工单同一自然日最多计 1 次。',
  },
  'escalated': {
    define: '今天本班组升级处理的工单。',
    formula: '升级技术支持 + 升级产研',
  },
  'returnedToday': {
    define: '今天本班组发生退回的工单。',
    formula: '技术支持退回 + 回访退回',
    rule: '同一工单同一自然日最多计 1 次。',
  },

  /* ── 今日指标 · 率值 ── */
  'contact-rate-24h': {
    define: '进入本班组满 24 小时的工单中，已完成联络的比例。',
    formula: '已联络工单数 ÷ 满 24 小时工单数 × 100%',
  },
  'first-response-overdue': {
    define: '今天新增工单中，首次响应超时的比例。',
    formula: '首响超时工单数 ÷ 今日新增工单数 × 100%',
  },
  'resolution-overdue': {
    define: '今天新增工单中，解决时效超时的比例。',
    formula: '解决超时工单数 ÷ 今日新增工单数 × 100%',
  },
  'service-bad': {
    define: '今天收到的服务评分为 1–3 分的工单数。',
  },

  /* ── 负载分布 ── */
  'loadDist': {
    define: '按当前在办工单量统计各负载档位的组员人数。',
    rule: '空闲：不足 15 单；适中：15–30 单；满载：超过 30 单。',
  },

  /* ── 组员明细列（与【815】个人门户同名同值） ── */
  'member.workload': {
    define: '该组员当前仍在办理的工单数。',
  },
  'member.forwardToday': {
    define: '该组员今天完成下送、关闭或强结的工单数。',
  },
  'member.avgHandle': {
    define: '工单分配给该组员至下送的平均耗时。',
  },
  'member.overdue': {
    define: '该组员当前未结案且已超过解决时效的工单数。',
  },
  'member.followRate': {
    define: '分配给该组员满 24 小时的工单中，已完成联络的比例。',
  },
  'member.csat': {
    define: '客户对该组员的平均评分，满分 5 分。',
  },
  'member.resolveRate': {
    define: '该组员下送的工单中，已解决工单的比例。',
  },
  'member.reviewRate': {
    define: '该组员发出的调研中，收到评价的比例。',
  },
  'member.online': {
    define: '该组员当前的工作状态。',
  },

  /* ── 问题 TOP10（逐列） ── */
  'problemTop10': {
    define: '今天工单量最多的 10 个三级问题分类。',
  },
  'top10.count': {
    define: '今天该问题分类的工单数。',
  },
  'top10.ratio': {
    define: '今天该问题分类工单数占新增工单总数的比例。',
  },
  'top10.delta': {
    define: '该问题分类今日工单量与昨日的变化。',
  },
  'top10.solution': {
    define: '该问题分类是否已有可复用的处理方案。',
  },

  /* ── 次级待办 ── */
  'approve': {
    define: '当前等待本人审批的事项数。',
  },
};

export function boardTip(key: string): KpiTip | undefined {
  return BOARD_METRIC_TIPS[key];
}
