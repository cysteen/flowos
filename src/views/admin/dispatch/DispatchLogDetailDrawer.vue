<script setup lang="ts">
// 派单日志详情：判定结论 → 工单信息 → 五步判定过程。
import { computed } from 'vue';
import { CheckOutlined, CloseOutlined } from '@ant-design/icons-vue';
import { useDispatchStore } from '@/stores/dispatch';
import { DEFAULT_SCORE_WEIGHTS, GATE_ORDER, PRIORITY_LEVEL, type DispatchLogEntry, type OriginalRelation } from '@/views/tickets/types/dispatch';
import { EXCLUSION_LABEL, GATE_LABEL, LOG_RESULT_TONE, SCORE_DIMENSION_ROWS, capacityMarkOf, hitRuleOf, judgeOrdinals, logResult, logSummary, triggerLabel } from './dispatchLabels';

const props = defineProps<{ open: boolean; log: DispatchLogEntry | null }>();
const emit = defineEmits<{ 'update:open': [v: boolean] }>();
const store = useDispatchStore();

const result = computed(() => (props.log ? logResult(props.log) : '待领取'));

const handlerText = computed(() => {
  const l = props.log;
  if (!l?.chosen) return '—';
  const base = `${l.chosen.name}（${l.chosen.staffNo}）`;
  return l.chosen.groupLabel ? `${base} · ${l.chosen.groupLabel}` : base;
});

const ticketItems = computed(() => {
  const s = props.log?.snapshot;
  if (!s) return [];
  return [
    ['工单标题', s.title],
    ['业务类型', s.businessType], ['工单类型', s.ticketType], ['产品分类', s.productCategory], ['产品名称', s.product],
    ['问题分类', s.problem], ['工单来源', s.ticketSource], ['客户类型', s.customerType], ['优先级', PRIORITY_LEVEL[s.priority]],
    ['首次响应 SLA 剩余', s.firstRespRemainMin == null ? '无首次响应 SLA' : `${s.firstRespRemainMin} 分钟`],
  ].map(([k, v]) => ({ k: k as string, v: (v as string | undefined) || '—' }));
});

/* ---------------- 判定过程 ---------------- */
const stepGate = computed(() => {
  const l = props.log;
  if (!l || l.candidateCount == null) return null;
  return { count: l.candidateCount };
});
/** 第一个没人满足的条件之前为勾、该条件为叉、其后为「—」 */
const gateRows = computed(() => {
  const l = props.log;
  if (!stepGate.value) return [];
  const currentGates = GATE_ORDER;
  const matchedFailedIdx = l?.gateFailedAt ? currentGates.findIndex((g) => g === l.gateFailedAt) : -1;
  const failedIdx = matchedFailedIdx >= 0 ? matchedFailedIdx : currentGates.length;
  return currentGates.map((g, i) => ({
    gate: GATE_LABEL[g],
    state: i < failedIdx ? 'pass' : i === failedIdx ? 'fail' : 'skip',
  }));
});

type StepStatus = '已执行' | '跳过' | '未进入';
interface RelationStep {
  relation: OriginalRelation;
  title: string;
  status: StepStatus;
  summary: string;
  rows: { k: string; v: string }[];
}

const RELATION_STEPS: { relation: OriginalRelation; title: string }[] = [
  { relation: '本单退回', title: '原处理人' },
  { relation: '关联单', title: '关联工单处理人' },
  { relation: '同客户近期', title: '客户近期处理人' },
];

function relationStepStatus(relation: OriginalRelation): RelationStep {
  const l = props.log!;
  const title = RELATION_STEPS.find((x) => x.relation === relation)!.title;
  if (l.effectiveMode === '人工派单') return { relation, title, status: '未进入', summary: '人工派单不执行系统规则', rows: [] };
  if (l.failReason === '系统异常') return { relation, title, status: '未进入', summary: '系统异常，未执行后续规则', rows: [] };
  if ((l.candidateCount ?? 0) === 0) return { relation, title, status: '未进入', summary: '接单资格无候选人', rows: [] };

  const currentIndex = RELATION_STEPS.findIndex((x) => x.relation === relation);
  const hitIndex = RELATION_STEPS.findIndex((x) => x.relation === l.originalRelation);
  if (l.path === '原处理人' && hitIndex >= 0 && currentIndex > hitIndex) {
    return { relation, title, status: '未进入', summary: '前序规则已分派', rows: [] };
  }

  const rule = l.originalChain?.find((x) => x.relation === relation);
  if (rule?.enabled === false) return { relation, title, status: '跳过', summary: '该优先规则未启用', rows: [] };

  const excluded = (l.originalExcluded ?? []).filter((x) => x.relation === relation);
  if (excluded.length) {
    return {
      relation,
      title,
      status: '跳过',
      summary: '候选人不满足优先派回条件',
      rows: excluded.map((x) => ({ k: `${x.name}（${x.relation}）`, v: EXCLUSION_LABEL[x.reason] })),
    };
  }
  if (l.path === '原处理人' && l.originalRelation === relation && l.chosen) {
    return {
      relation,
      title,
      status: '已执行',
      summary: `已分派给 ${l.chosen.name}`,
      rows: [{ k: '命中关系', v: relation }, { k: '处理人', v: `${l.chosen.name}（${l.chosen.staffNo}）` }],
    };
  }
  return { relation, title, status: '已执行', summary: '未命中，进入下一步', rows: [] };
}

const relationSteps = computed(() => (props.log ? RELATION_STEPS.map((x) => relationStepStatus(x.relation)) : []));

const scoreStep = computed(() => {
  const l = props.log;
  if (!l) return { status: '未进入' as StepStatus, summary: '无日志记录' };
  if (l.effectiveMode === '人工派单') return { status: '未进入' as StepStatus, summary: '人工派单不执行综合打分' };
  if (l.failReason === '系统异常') return { status: '未进入' as StepStatus, summary: '系统异常，未执行综合打分' };
  if ((l.candidateCount ?? 0) === 0) return { status: '未进入' as StepStatus, summary: '接单资格无候选人' };
  if (l.path === '原处理人') return { status: '未进入' as StepStatus, summary: '优先规则已分派' };
  if ((l.capacityCandidateCount ?? 0) === 0) return { status: '已执行' as StepStatus, summary: '容量筛选后无候选人进入综合打分' };
  if (l.path === '加权评分') return { status: '已执行' as StepStatus, summary: l.chosen ? `已分派给 ${l.chosen.name}` : '已完成综合打分' };
  return { status: '已执行' as StepStatus, summary: '综合打分后无可分派人选' };
});

const capacityRows = computed(() => (props.log?.candidateSnapshot ?? []).map((candidate) => ({
  ...candidate,
  skillText: candidate.skills == null
    ? '—'
    : candidate.skills === 'any'
      ? '不限制'
    : candidate.skills.map((skill) => `${skill.businessType} / ${skill.productCategory}`).join('、'),
  capacityText: `${candidate.inTransit}/${candidate.normalLimit}/${candidate.applicableLimit}`,
  highPriorityText: candidate.highPriorityApplied ? '是' : '否',
  resultText: candidate.eligible === false
    ? `未通过接单资格：${candidate.gateFailure ? GATE_LABEL[candidate.gateFailure] : '—'}`
    : candidate.withinCapacity ? '进入评分' : '达到本次适用上限',
})));

const capacitySummary = computed(() => {
  const l = props.log;
  if (!l || l.candidateCount == null || l.path === '原处理人') return '';
  return `容量筛选：${l.candidateCount} 人中 ${l.capacityCandidateCount ?? 0} 人进入综合打分`;
});

function stepClass(status: StepStatus) {
  return status === '已执行' ? 'is-run' : status === '跳过' ? 'is-skip' : 'is-off';
}

/** 表头权重取该条记录判定时的权重 */
const scoreColumns = computed(() => {
  const w = props.log?.scoreWeights ?? DEFAULT_SCORE_WEIGHTS;
  return SCORE_DIMENSION_ROWS.map((x) => ({ key: x.key, label: x.dimension, weight: w[x.key] }));
});
const scoreRows = computed(() => {
  const l = props.log;
  if (l?.path !== '加权评分') return [];
  return (l.top3 ?? []).map((t, i) => ({
    rank: i + 1,
    name: t.name,
    staffNo: t.staffNo,
    chosen: t.name === l.chosen?.name,
    total: t.total.toFixed(1),
    proficiency: t.proficiency ?? '—',
    capacityText: t.normalLimit == null || t.applicableLimit == null ? '—' : `${t.normalLimit}/${t.applicableLimit}`,
    highPriorityText: t.highPriorityApplied == null ? '—' : (t.highPriorityApplied ? '是' : '否'),
    values: Object.fromEntries(SCORE_DIMENSION_ROWS.map((c) => [c.key, t.values[c.key].toFixed(2)])),
  }));
});
</script>

<template>
  <a-drawer :open="open" title="派单详情" :width="720" placement="right" @update:open="emit('update:open', $event)">
    <div v-if="log" class="dd">
      <section class="dd-sec">
        <div class="b-title">判定结论</div>
        <div class="dd-verdict">
          <a-tag :color="LOG_RESULT_TONE[result]" class="dd-tag">{{ result }}</a-tag>
          <span class="dd-verdict-text">{{ logSummary(log) }}</span>
          <a-tag v-if="capacityMarkOf(log)" color="orange" class="dd-tag">{{ capacityMarkOf(log) }}</a-tag>
          <a-tag v-if="log.overCap" :color="log.overCap === '超额指派' ? 'red' : 'orange'" class="dd-tag">{{ log.overCap }}</a-tag>
        </div>
        <a-descriptions bordered size="small" :column="2" class="dd-desc">
          <a-descriptions-item label="工单号">{{ log.ticketNo }}</a-descriptions-item>
          <a-descriptions-item label="处理人">{{ handlerText }}</a-descriptions-item>
          <a-descriptions-item label="判定时间">{{ log.at }}</a-descriptions-item>
          <a-descriptions-item label="判定次序">第 {{ judgeOrdinals(store.logs).get(log.id) ?? log.seq }} 次判定</a-descriptions-item>
          <a-descriptions-item label="触发" :span="2">{{ triggerLabel(log.trigger) }}</a-descriptions-item>
          <a-descriptions-item label="处理组">{{ log.groupLabel || log.chosen?.groupLabel || log.poolLabel.replace(/池$/, '') }}</a-descriptions-item>
          <a-descriptions-item label="命中规则">{{ hitRuleOf(log) }}</a-descriptions-item>
          <a-descriptions-item label="全局开关状态">{{ log.globalMode === '人工派单' ? '已暂停' : '已启用' }}</a-descriptions-item>
          <a-descriptions-item label="处理组分派方式">{{ log.groupMode }}</a-descriptions-item>
        </a-descriptions>
      </section>

      <section class="dd-sec">
        <div class="b-title">工单信息</div>
        <a-descriptions bordered size="small" :column="2" class="dd-desc">
          <a-descriptions-item v-for="x in ticketItems" :key="x.k" :label="x.k">{{ x.v }}</a-descriptions-item>
        </a-descriptions>
      </section>

      <section class="dd-sec">
        <div class="b-title">判定过程</div>
        <div class="dd-steps">
          <div class="dd-step">
            <div class="dd-step-hd">
              <span class="dd-seq">1</span>
              <span class="dd-step-name">接单资格</span>
              <a-tag v-if="stepGate" color="green" class="dd-state">已执行</a-tag>
              <a-tag v-else class="dd-state">未进入</a-tag>
              <span v-if="stepGate" class="dd-step-res">可接单 <b>{{ stepGate.count }}</b> 人</span>
              <span v-else class="dd-step-off">本次记录无候选人判定明细</span>
            </div>
            <div v-if="stepGate && gateRows.length" class="dd-step-bd">
              <div class="dd-gates">
                <div v-for="g in gateRows" :key="g.gate" class="dd-kv">
                  <span>{{ g.gate }}</span>
                  <CheckOutlined v-if="g.state === 'pass'" class="dd-gate-pass" />
                  <CloseOutlined v-else-if="g.state === 'fail'" class="dd-gate-fail" />
                  <b v-else class="dd-gate-skip">—</b>
                </div>
              </div>
            </div>
          </div>

          <div v-for="(step, index) in relationSteps" :key="step.relation" class="dd-step">
            <div class="dd-step-hd">
              <span class="dd-seq">{{ index + 2 }}</span>
              <span class="dd-step-name">{{ step.title }}</span>
              <a-tag :class="['dd-state', stepClass(step.status)]">{{ step.status }}</a-tag>
              <span :class="step.status === '未进入' ? 'dd-step-off' : 'dd-step-res'">{{ step.summary }}</span>
            </div>
            <div v-if="step.rows.length" class="dd-step-bd">
              <div v-for="x in step.rows" :key="x.k" class="dd-kv"><span>{{ x.k }}</span><b>{{ x.v }}</b></div>
            </div>
          </div>

          <div class="dd-step">
            <div class="dd-step-hd">
              <span class="dd-seq">5</span>
              <span class="dd-step-name">综合打分</span>
              <a-tag :class="['dd-state', stepClass(scoreStep.status)]">{{ scoreStep.status }}</a-tag>
              <span :class="scoreStep.status === '未进入' ? 'dd-step-off' : 'dd-step-res'">{{ scoreStep.summary }}</span>
            </div>
            <div v-if="capacitySummary" class="dd-cap-summary">{{ capacitySummary }}</div>
            <div v-if="scoreRows.length" class="dd-step-bd">
              <table class="dd-score">
                <thead>
                  <tr>
                    <th class="dd-rank">名次</th>
                    <th>坐席</th>
                    <th>熟练度</th>
                    <th class="dd-num">普通/适用上限</th>
                    <th class="dd-num">使用高优硬上限</th>
                    <th v-for="c in scoreColumns" :key="c.key" class="dd-num">{{ c.label }}<span class="dd-weight">权重 {{ c.weight }}</span></th>
                    <th class="dd-num">综合得分</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="r in scoreRows" :key="r.name" :class="{ 'is-chosen': r.chosen }">
                    <td class="dd-rank">{{ r.rank }}</td>
                    <td>
                      <span class="dd-name">{{ r.name }}</span><span class="dd-staff">{{ r.staffNo }}</span>
                      <a-tag v-if="r.chosen" color="blue" class="dd-chosen">中选</a-tag>
                    </td>
                    <td>{{ r.proficiency }}</td>
                    <td class="dd-num">{{ r.capacityText }}</td>
                    <td class="dd-num">{{ r.highPriorityText }}</td>
                    <td v-for="c in scoreColumns" :key="c.key" class="dd-num">{{ r.values[c.key] }}</td>
                    <td class="dd-num dd-total">{{ r.total }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div v-if="capacityRows.length" class="dd-step-bd">
              <div class="dd-subtitle">接单资格与容量快照 <span>在途/普通上限/本次适用上限</span></div>
              <table class="dd-score">
                <thead><tr><th>坐席</th><th>个人技能</th><th>熟练度</th><th class="dd-num">在途/普通/适用</th><th class="dd-num">使用高优硬上限</th><th>容量结果</th></tr></thead>
                <tbody>
                  <tr v-for="r in capacityRows" :key="r.staffNo">
                    <td><span class="dd-name">{{ r.name }}</span><span class="dd-staff">{{ r.staffNo }}</span></td>
                    <td>{{ r.skillText }}</td><td>{{ r.proficiency }}</td><td class="dd-num">{{ r.capacityText }}</td><td class="dd-num">{{ r.highPriorityText }}</td><td>{{ r.resultText }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

        </div>
      </section>
    </div>
  </a-drawer>
</template>

<style scoped>
.dd { display: flex; flex-direction: column; gap: 24px; }
.dd-sec .b-title { margin-bottom: 12px; }

.dd-verdict {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px;
  padding: 12px 14px; margin-bottom: 12px; background: #f9fafb; border: 1px solid #eef0f3; border-radius: 8px;
}
.dd-verdict-text { font-size: 14px; font-weight: 600; color: #111827; min-width: 0; overflow-wrap: anywhere; }
.dd-cap-summary { margin: 0 14px 10px 44px; color: #6b7280; font-size: 12px; }
.dd-subtitle { margin-bottom: 8px; color: #374151; font-weight: 600; }
.dd-subtitle span { margin-left: 8px; color: #9ca3af; font-weight: 400; }
.dd-tag { margin-inline-end: 0; }

.dd-desc :deep(.ant-descriptions-view table) { table-layout: fixed; }
.dd-desc :deep(th.ant-descriptions-item-label),
.dd-desc :deep(td.ant-descriptions-item-content) { padding: 8px 12px; font-size: 13px; }
.dd-desc :deep(.ant-descriptions-item-label) { background: #f9fafb; color: #6b7280; white-space: nowrap; width: 140px; }
.dd-desc :deep(.ant-descriptions-item-content) { color: #374151; overflow-wrap: anywhere; }

.dd-steps { display: flex; flex-direction: column; gap: 8px; }
.dd-step { border: 1px solid #eef0f3; border-radius: 8px; padding: 12px 14px; background: #fff; }
.dd-step-hd { display: flex; align-items: center; gap: 10px; min-height: 22px; }
.dd-seq {
  width: 22px; height: 22px; border-radius: 50%; flex: none;
  display: inline-flex; align-items: center; justify-content: center;
  background: #eff6ff; color: #1a6fff; font-size: 12px; font-weight: 600;
}
.dd-step-name { font-size: 13px; font-weight: 600; color: #111827; }
.dd-state { margin-inline-end: 0; border: 0; background: #f3f4f6; color: #6b7280; }
.dd-state.is-run { background: #ecfdf5; color: #047857; }
.dd-state.is-skip { background: #fff7ed; color: #c2410c; }
.dd-state.is-off { background: #f3f4f6; color: #6b7280; }
.dd-step-res { margin-left: auto; font-size: 13px; color: #374151; }
.dd-step-res b { font-weight: 600; color: #111827; font-variant-numeric: tabular-nums; }
.dd-step-off { margin-left: auto; font-size: 13px; color: #9ca3af; }
.dd-step-bd { margin: 10px 0 0 32px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }

.dd-gates { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 24px; }
.dd-kv { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; font-size: 13px; line-height: 20px; }
.dd-kv span { color: #6b7280; min-width: 0; }
.dd-kv b { color: #374151; font-weight: 500; text-align: right; font-variant-numeric: tabular-nums; }
.dd-kv .dd-gate-pass { color: #16a34a; flex: none; }
.dd-kv .dd-gate-fail { color: #dc2626; flex: none; }
.dd-kv .dd-gate-skip { color: #9ca3af; font-weight: 400; flex: none; }

.dd-score { width: 100%; border-collapse: collapse; font-size: 13px; }
.dd-score th { background: #f3f4f6; color: #6b7280; font-size: 12px; font-weight: 600; text-align: left; padding: 6px 10px; line-height: 16px; vertical-align: top; }
.dd-score td { padding: 8px 10px; border-bottom: 1px solid #f0f0f0; color: #374151; }
.dd-score tr.is-chosen td { background: #eff6ff; }
.dd-score .dd-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dd-rank { width: 44px; white-space: nowrap; }
.dd-weight { display: block; font-weight: 400; color: #9ca3af; }
.dd-name { color: #111827; font-weight: 500; }
.dd-staff { margin-left: 6px; font-size: 12px; color: #9ca3af; }
.dd-chosen { margin: 0 0 0 6px; }
.dd-total { font-weight: 600; color: #111827 !important; }
</style>
