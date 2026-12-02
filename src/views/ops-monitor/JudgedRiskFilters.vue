<script setup lang="ts">
import { reactive, ref } from 'vue';
import type { Dayjs } from 'dayjs';
import { emptyJudgedFilters as empty, type JudgedFilters } from './judgedRiskFilters';
const props = defineProps<{ options: Record<string, { value: string; label: string }[]>; total: number }>();
const emit = defineEmits<{ apply: [filters: JudgedFilters]; reset: []; export: [] }>();
const draft = reactive(empty());
const range = ref<[Dayjs, Dayjs]>();
const more = ref(false);
const first = [{ key: 'statuses', label: '工单状态' }, { key: 'types', label: '工单类型' }, { key: 'priorities', label: '优先级' }] as const;
const second = [{ key: 'groups', label: '当前处理组' }, { key: 'channels', label: '工单来源' }] as const;
const extra = [{ key: 'agents', label: '当前处理人' }, { key: 'sources', label: '监控来源' }] as const;
function apply() { emit('apply', JSON.parse(JSON.stringify({ ...draft, from: range.value?.[0].format('YYYY-MM-DD') ?? '', to: range.value?.[1].format('YYYY-MM-DD') ?? '' }))); }
function reset() { Object.assign(draft, empty()); range.value = undefined; emit('reset'); }
</script>

<template>
  <div class="judged-filters">
    <div class="filter-line">
      <label class="date-field"><span>风险标记时间</span><a-range-picker v-model:value="range" size="small" :placeholder="['不限开始日期', '不限结束日期']" /></label>
      <label v-for="field in first" :key="field.key"><span>{{ field.label }}</span><a-select v-model:value="draft[field.key]" mode="multiple" size="small" allow-clear show-search option-filter-prop="label" :max-tag-count="1" placeholder="全部" :options="props.options[field.key]" /></label>
    </div>
    <div class="filter-line second-line">
      <label class="keyword-field"><span>工单编号／标题</span><a-input v-model:value="draft.keyword" size="small" allow-clear placeholder="完整工单编号或标题关键词" @press-enter="apply" /></label>
      <label v-for="field in second" :key="field.key"><span>{{ field.label }}</span><a-select v-model:value="draft[field.key]" mode="multiple" size="small" allow-clear show-search option-filter-prop="label" :max-tag-count="1" placeholder="全部" :options="props.options[field.key]" /></label>
      <div class="filter-actions"><a-button size="small" type="primary" @click="apply">查询</a-button><a-button size="small" @click="reset">重置</a-button><a-button size="small" type="link" @click="more = !more">{{ more ? '收起筛选' : '更多筛选' }}</a-button><a-button size="small" :disabled="!total" @click="emit('export')">导出（{{ total }}）</a-button></div>
    </div>
    <div v-show="more" class="filter-line extra-line"><label v-for="field in extra" :key="field.key"><span>{{ field.label }}</span><a-select v-model:value="draft[field.key]" mode="multiple" size="small" allow-clear show-search option-filter-prop="label" :max-tag-count="1" placeholder="全部" :options="props.options[field.key]" /></label><span class="export-hint">导出已查询条件下的全部结果</span></div>
  </div>
</template>

<style scoped>
.judged-filters { padding: 10px 0; border-bottom: 1px solid #eef0f3; margin-bottom: 12px; }
.filter-line { display: grid; grid-template-columns: minmax(280px, 1.5fr) repeat(3, minmax(130px, 1fr)); gap: 8px 14px; align-items: center; }
.filter-line + .filter-line { margin-top: 8px; }
.filter-line label { display: flex; align-items: center; gap: 6px; min-width: 0; }
.filter-line label > span { flex: none; font-size: 12px; color: #6b7280; }
.filter-line :deep(.ant-select), .filter-line :deep(.ant-input-affix-wrapper), .filter-line :deep(.ant-picker) { flex: 1; min-width: 0; width: 0; }
.second-line { grid-template-columns: minmax(280px, 1.5fr) minmax(170px, 1fr) minmax(140px, 1fr) auto; }
.filter-actions { display: flex; align-items: center; gap: 6px; }
.filter-actions :deep(.ant-btn) { font-size: 12px; }
.extra-line { grid-template-columns: minmax(240px, 1fr) minmax(240px, 1fr) 1fr; }
.export-hint { color: #86909c; font-size: 12px; }
@media (max-width: 1200px) { .filter-line, .second-line, .extra-line { grid-template-columns: repeat(2, minmax(0, 1fr)); } .filter-actions { justify-content: flex-end; } }
@media (max-width: 720px) { .filter-line, .second-line, .extra-line { grid-template-columns: 1fr; } }
</style>
