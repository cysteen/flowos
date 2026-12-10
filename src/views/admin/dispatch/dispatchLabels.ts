/**
 * 智能分派界面名称。内部兼容字段不直接暴露给用户。
 * 只做显示映射，内部取值（门槛 key、判定路径、未派出原因、维度 key）不变。
 */
import type {
  DispatchFailReason, DispatchLogEntry, DispatchPath, DispatchTrigger, GateKey, OriginalExclusion, OriginalRelation, ScoreDimensionKey,
} from '@/views/tickets/types/dispatch';

/** 接单条件（门槛 4.1） */
export const GATE_LABEL: Record<GateKey, string> = {
  候选范围: '所属组成员',
  个人开关: '已开启接收派单',
  角色: '岗位可接此类工单',
  在班: '已签入',
  画像已配置: '已设置个人技能',
  画像匹配: '个人技能与工单相符',
};

/** 判定路径（13.1） */
export const PATH_LABEL: Record<DispatchPath, string> = {
  原处理人: '历史处理人派单',
  加权评分: '综合打分',
  排队: '排队等待',
  留池: '等待人工领取',
};

/** 未派出原因（13.1） */
export const FAIL_LABEL: Record<DispatchFailReason, string> = {
  组内暂无已签入成员: '组内暂无已签入成员',
  无画像匹配成员: '无技能匹配成员',
  无可接单成员: '无可接单成员',
  均达个人上限: '均达个人上限',
  系统异常: '系统异常',
};

/** 综合打分维度：选人规则与派单日志共用 */
export const SCORE_DIMENSION_ROWS: { key: ScoreDimensionKey; dimension: string; factor: string; meaning: string }[] = [
  { key: 'proficiency', dimension: '熟练度', factor: '技能熟练度', meaning: '熟练度越高，得分越高' },
  { key: 'load', dimension: '工作负载', factor: '当前负载', meaning: '手上工单占个人上限的比例越低，得分越高' },
];
export const SCORE_DIMENSION_LABEL = Object.fromEntries(SCORE_DIMENSION_ROWS.map((x) => [x.key, x.dimension])) as Record<ScoreDimensionKey, string>;
/** 同分时的选人次序（4.4） */
export const SCORE_TIE_RULE = '同分时：距上次分配时间长的优先，其次在途工单少的优先，再次工号小的优先。';

/** 不优先派给历史处理人的情况（4.3） */
export const EXCLUSION_LABEL: Record<OriginalExclusion, string> = {
  不在归属组或已停用: '历史处理人不在归属组或已停用',
  小智退回: '小智工单产研退回、确认未解决',
  不在岗: '历史处理人未签入',
  不满足接单资格: '历史处理人不满足当前接单资格',
};

export function pathLabel(p?: DispatchPath | null): string {
  return p ? PATH_LABEL[p] ?? p : '';
}
/** 判定路径带命中关系：「历史处理人派单 · 本单退回」 */
export function pathWithRelation(p?: DispatchPath | null, relation?: OriginalRelation | null): string {
  const base = pathLabel(p);
  if (p !== '原处理人' || !relation) return base;
  return relation === '本单退回' ? '原处理人'
    : relation === '关联单' ? '关联工单处理人'
      : '客户近期处理人';
}
export function failLabel(r?: DispatchFailReason | null): string {
  return r ? FAIL_LABEL[r] ?? r : '';
}

const TRIGGER_LABEL: Record<DispatchTrigger, string> = {
  新单: '新工单进入处理组',
  补单扫描: '定时重新分派',
  切为自动派单: '切换为自动派单',
  跨班次回收: '跨班次回收',
  调剂到池: '转入处理组',
  升级三线: '升级技术支持',
  售后转回: '售后转回',
  回访打回: '回访打回',
  重新进池: '重新分派',
};
export function triggerLabel(trigger?: DispatchTrigger | null): string {
  return trigger ? TRIGGER_LABEL[trigger] ?? trigger : '—';
}

/** 派单日志「结果」：只表示引擎判定结果，每条判定记录归入且只归入一类（8.5） */
export type LogResult = '已分派' | '待分派' | '待领取' | '系统异常';
export const LOG_RESULTS: LogResult[] = ['已分派', '待分派', '待领取', '系统异常'];
export const LOG_RESULT_TONE: Record<LogResult, string> = {
  已分派: 'green', 待分派: 'orange', 待领取: 'default', 系统异常: 'red',
};
export function logResult(l: DispatchLogEntry): LogResult {
  if (l.failReason === '系统异常') return '系统异常';
  if (l.chosen) return '已分派';
  return l.effectiveMode === '自动派单' ? '待分派' : '待领取';
}

export type HitRule = '原处理人' | '关联工单处理人' | '客户近期处理人' | '综合打分' | '未命中';
export const HIT_RULES: HitRule[] = ['原处理人', '关联工单处理人', '客户近期处理人', '综合打分', '未命中'];
export function hitRuleOf(l: DispatchLogEntry): HitRule {
  if (!l.chosen) return '未命中';
  if (l.path === '加权评分') return '综合打分';
  if (l.originalRelation === '本单退回') return '原处理人';
  if (l.originalRelation === '关联单') return '关联工单处理人';
  if (l.originalRelation === '同客户近期') return '客户近期处理人';
  return '综合打分';
}
/** 每条判定是本单第几次判定（日志 id → 次序）：人工记录不进派单日志页，不占次序 */
export function judgeOrdinals(logs: DispatchLogEntry[]): Map<string, number> {
  const count = new Map<string, number>();
  const out = new Map<string, number>();
  for (const l of [...logs].filter((x) => x.kind === '判定' && x.effectiveMode !== '人工派单').sort((a, b) => a.seq - b.seq)) {
    const n = (count.get(l.ticketNo) ?? 0) + 1;
    count.set(l.ticketNo, n);
    out.set(l.id, n);
  }
  return out;
}
/** 派单日志「说明」：一句话说清这条记录派给谁的依据或没派出的原因 */
export function logSummary(l: DispatchLogEntry): string {
  switch (logResult(l)) {
    case '已分派':
      return l.path === '加权评分' && l.chosenScore ? `综合打分 ${l.chosenScore.total.toFixed(1)} 分` : pathWithRelation(l.path, l.originalRelation);
    case '待分派':
      return failLabel(l.failReason) || pathLabel(l.path);
    case '系统异常':
      return l.effectiveMode === '自动派单' ? `${failLabel(l.failReason)}，下一轮重新判断` : `${failLabel(l.failReason)}，等待人工领取`;
    default:
      return l.failReason ? `${l.effectiveMode}，${failLabel(l.failReason)}` : `${l.effectiveMode}，${pathLabel(l.path)}`;
  }
}

/** 本次系统分派实际突破普通个人上限时的容量说明。 */
export function capacityMarkOf(l: DispatchLogEntry): '' | '历史关系' | '高优扩容' {
  const score = l.chosenScore;
  if (!l.chosen || !score || score.normalLimit == null || score.inTransit < score.normalLimit) return '';
  if (l.path === '原处理人') return '历史关系';
  return score.highPriorityApplied ? '高优扩容' : '';
}

/** 履历正文里的路径名（如「（加权评分）」「（原处理人 · 本单退回）」）换成界面名称 */
export function replacePathNames(text: string): string {
  return text.replace(/（(原处理人|加权评分|排队|留池)( · [^）]+)?）/g,
    (_, p: DispatchPath, rel?: string) => `（${PATH_LABEL[p]}${rel ?? ''}）`);
}
