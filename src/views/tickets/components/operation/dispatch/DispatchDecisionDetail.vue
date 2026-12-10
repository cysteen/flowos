<script setup lang="ts">
/**
 * 处理履历「系统派单」节点的派单明细（【1215】PRD 13.1）：派单路径、派单原因、综合得分；打分明细可折叠。
 * 取值来自派单日志（同一工单、同一中选坐席、判定时刻相同的那条判定）；找不到日志时不渲染。
 */
import { computed, ref } from 'vue';
import { DownOutlined, RightOutlined } from '@ant-design/icons-vue';
import { useDispatchStore } from '@/stores/dispatch';
import { DEFAULT_SCORE_WEIGHTS, type DispatchLogEntry } from '@/views/tickets/types/dispatch';
import { EXCLUSION_LABEL, SCORE_DIMENSION_ROWS, pathWithRelation, replacePathNames } from '@/views/admin/dispatch/dispatchLabels';
import type { TimelineEntry } from '@/views/tickets/types/ticketDetail';

const props = defineProps<{ entry: TimelineEntry }>();
const store = useDispatchStore();

function ms(s?: string): number {
  const m = s ? /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s) : null;
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)).getTime() : NaN;
}

/** 履历正文「系统派单 → 〈姓名〉（〈路径〉）」里的中选坐席 */
const chosenName = computed(() => /系统派单\s*→\s*([^（(；\s]+)/.exec(props.entry.what ?? '')?.[1]);

const log = computed<DispatchLogEntry | undefined>(() => {
  const name = chosenName.value;
  const at = ms(props.entry.when);
  if (!name || !Number.isFinite(at)) return undefined;
  // 引擎写的履历 id 为「dispatch-〈工单号〉-…」：按工单号对上，避免同一秒派给同一人的别的工单串号
  const id = String(props.entry.id ?? '');
  const sameTicket = (no: string) => !id.startsWith('dispatch-') || id.startsWith(`dispatch-${no}-`);
  return [...store.logs].reverse().find((x) => x.kind === '判定' && x.chosen?.name === name
    && sameTicket(x.ticketNo) && Math.abs(ms(x.at) - at) <= 2000);
});

const factors = computed(() => {
  const s = log.value?.chosenScore;
  if (!s) return [];
  // 权重取该条记录判定时的权重
  const w = log.value?.scoreWeights ?? DEFAULT_SCORE_WEIGHTS;
  return SCORE_DIMENSION_ROWS.map((x) => ({
    key: x.key,
    label: x.dimension,
    weight: w[x.key],
    value: s.values[x.key].toFixed(2),
  }));
});

/** 派单原因：触发类型 ＋ 归属池（命中的入池规则）＋ 候选人数 */
const reasonText = computed(() => {
  const l = log.value;
  if (!l) return '';
  const parts = [`${l.trigger ?? '新单'}进入${l.poolLabel}（${l.ruleName}）`];
  if (l.path === '原处理人') parts.push(`历史处理人${l.originalRelation ? `（${l.originalRelation}）` : ''}已签入，优先派给此人`);
  else if (l.candidateCount != null) parts.push(`接单资格通过 ${l.candidateCount} 人，容量筛选后 ${l.capacityCandidateCount ?? 0} 人`);
  return parts.join('；');
});

/** 因例外不优先派给的历史处理人：「林坐席（同客户近期）：上次回访不满意」 */
const excludedText = computed(() => (log.value?.originalExcluded ?? [])
  .map((x) => `${x.name}（${x.relation}）：${EXCLUSION_LABEL[x.reason]}`).join('；'));

const open = ref(false);

/** 正文：明细里已列出得分时去掉正文里的得分串 */
const whatText = computed(() => {
  const w = replacePathNames(props.entry.what ?? '');
  return log.value?.chosenScore ? w.replace(/；综合得分[\s\S]*$/, '') : w;
});
</script>

<template>
  <div v-if="whatText" class="what">{{ whatText }}</div>
  <div v-if="log" class="dd">
    <div class="dd-row"><span class="dd-k">派单路径</span><span class="dd-v">{{ pathWithRelation(log.path, log.originalRelation) }}</span></div>
    <div class="dd-row"><span class="dd-k">派单原因</span><span class="dd-v">{{ reasonText }}</span></div>
    <div v-if="excludedText" class="dd-row"><span class="dd-k">不优先派给</span><span class="dd-v">{{ excludedText }}</span></div>
    <div v-if="log.chosenScore" class="dd-row">
      <span class="dd-k">综合得分</span>
      <span class="dd-v dd-score">{{ log.chosenScore.total.toFixed(1) }}</span>
      <button type="button" class="dd-toggle" @click="open = !open">
        <component :is="open ? DownOutlined : RightOutlined" />打分明细
      </button>
    </div>
    <div v-if="open && log.chosenScore" class="dd-factors">
      <div v-for="f in factors" :key="f.key" class="dd-factor">
        <span class="dd-f-label">{{ f.label }}</span>
        <span class="dd-f-weight">权重 {{ f.weight }}</span>
        <span class="dd-f-val">{{ f.value }}</span>
      </div>
      <div v-if="log.top3?.length" class="dd-top3">
        得分前三：<span v-for="(t, i) in log.top3" :key="t.name">{{ i ? '、' : '' }}{{ t.name }} {{ t.total.toFixed(1) }}</span>
      </div>
      <div v-if="log.chosenScore.proficiency" class="dd-top3">
        熟练度 {{ log.chosenScore.proficiency }}；在途 {{ log.chosenScore.inTransit }}；普通上限 {{ log.chosenScore.normalLimit ?? '—' }}；本次适用上限 {{ log.chosenScore.applicableLimit ?? '—' }}；使用高优硬上限 {{ log.chosenScore.highPriorityApplied ? '是' : '否' }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.what { font-size: 13px; color: #374151; line-height: 1.6; }
.dd {
  display: flex; flex-direction: column; gap: 4px;
  background: #fff; border: 1px solid #e5e7eb; border-radius: 6px; padding: 8px 10px;
  font-size: 12px; line-height: 1.5;
}
.dd-row { display: flex; align-items: baseline; gap: 8px; }
.dd-k { color: #6b7280; flex: none; width: 56px; }
.dd-v { color: #374151; min-width: 0; }
.dd-score { font-weight: 600; color: #111827; font-variant-numeric: tabular-nums; }
.dd-toggle {
  display: inline-flex; align-items: center; gap: 3px;
  margin: 0 0 0 4px; padding: 0; border: none; background: none;
  font-family: inherit; font-size: 12px; color: #1a6fff; cursor: pointer;
}
.dd-toggle :deep(.anticon) { font-size: 10px; }
.dd-factors {
  display: flex; flex-direction: column; gap: 2px;
  margin-left: 64px; padding-top: 2px;
}
.dd-factor { display: flex; gap: 10px; }
.dd-f-label { color: #374151; width: 110px; }
.dd-f-weight { color: #9ca3af; width: 56px; }
.dd-f-val { color: #111827; font-variant-numeric: tabular-nums; }
.dd-top3 { color: #6b7280; margin-top: 2px; }
</style>
