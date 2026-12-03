<script setup lang="ts">
import { reactive, ref } from 'vue';
import type { Dayjs } from 'dayjs';
import { SearchOutlined, ReloadOutlined } from '@ant-design/icons-vue';
import { emptyJudgedFilters as empty, type JudgedFilters } from './judgedRiskFilters';
const props = defineProps<{ options: Record<string, { value: string; label: string }[]>; total: number; level: string }>();
const emit = defineEmits<{ apply: [filters: JudgedFilters]; reset: []; export: []; level: [value: string] }>();
const draft = reactive(empty());
const range = ref<[Dayjs, Dayjs]>();
const first = [{ key: 'sources', label: '监控来源' }, { key: 'statuses', label: '工单状态' }, { key: 'channels', label: '工单来源' }, { key: 'types', label: '工单类型' }, { key: 'priorities', label: '优先级' }] as const;
const second = [{ key: 'groups', label: '当前处理组' }, { key: 'agents', label: '当前处理人' }] as const;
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
      <label class="risk-level-field"><span>风险等级</span><a-select :value="level" size="small" :options="[{ value: 'all', label: '全部' }, { value: '高', label: '高危' }, { value: '中', label: '中危' }, { value: '低', label: '低危' }]" @update:value="value => emit('level', String(value))" /></label>
      <div class="filter-actions"><a-button size="small" type="primary" @click="apply"><SearchOutlined />查询</a-button><a-button size="small" @click="reset"><ReloadOutlined />重置</a-button><a-button size="small" :disabled="!total" @click="emit('export')">导出</a-button></div>
    </div>
  </div>
</template>

<style scoped>
.judged-filters { container-type: inline-size; padding: 6px; border: 1px solid #f0f1f3; border-radius: 6px; background: #f9fafb; margin-bottom: 12px; }
.filter-line { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; }
.filter-line + .filter-line { margin-top: 8px; }
.filter-line label { display: flex; align-items: center; gap: 6px; min-width: 0; flex: none; }
.filter-line label > span { flex: none; font-size: 12px; color: #6b7280; }
.filter-line :deep(.ant-select) { width: 120px; flex: none; }
.filter-line > label:nth-child(3) :deep(.ant-select) { width: 100px; }
.filter-line > label:nth-child(4) :deep(.ant-select) { width: 90px; }
.date-field :deep(.ant-picker) { width: 260px; }
.keyword-field :deep(.ant-input-affix-wrapper) { width: 200px; }
.second-line > label:nth-child(2) :deep(.ant-select) { width: 150px; }
.second-line > label:nth-child(3) :deep(.ant-select) { width: 120px; }
.extra-line :deep(.ant-select) { width: 150px; }
.extra-line > label:nth-child(2) :deep(.ant-select) { width: 150px; }
.filter-actions { display: flex; align-items: center; gap: 8px; white-space: nowrap; margin-left: auto; }
.filter-actions :deep(.ant-btn) { font-size: 12px; }
@media (max-width: 720px) { .filter-line label { max-width: 100%; } .filter-actions { margin-left: 0; } }
.judged-filters :deep(.ant-select-selector) { min-height: 28px !important; border-radius: 6px; border-color: #d1d5db; background: #fff; }
.judged-filters :deep(.ant-input-affix-wrapper), .judged-filters :deep(.ant-picker) { height: 28px; border-radius: 6px; border-color: #d1d5db; background: #fff; }
.judged-filters :deep(.ant-select-selection-placeholder) { color: #374151; }
.filter-actions :deep(.ant-btn) { display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 28px; padding: 0 10px; border-radius: 6px; }
.filter-actions :deep(.ant-btn-primary) { background: #1a6fff; border-color: #1a6fff; }
.filter-line label > span { line-height: 28px; }
.filter-line > label:nth-child(2) :deep(.ant-select) { width: 130px; }
.filter-line > label:nth-child(3) :deep(.ant-select) { width: 120px; }
.filter-line > label:nth-child(4) :deep(.ant-select) { width: 120px; }
.second-line > label:nth-child(2) :deep(.ant-select) { width: 140px; }
.second-line > label:nth-child(3) :deep(.ant-select) { width: 120px; }
.filter-actions :deep(.filter-toggle) { border-color: #d1d5db; color: #374151; background: #fff; }
.filter-actions :deep(.filter-toggle:hover), .filter-actions :deep(.filter-toggle.active) { border-color: #1a6fff; color: #1a6fff; background: #eff6ff; }
/* 六项常驻于第一行，按内容分配空间。 */
.filter-line:first-child { display: grid; grid-template-columns: minmax(250px, 1.7fr) minmax(135px, 1fr) minmax(125px, .9fr) minmax(125px, .9fr) minmax(125px, .9fr) minmax(95px, .65fr); gap: 6px 10px; }
.filter-line:first-child label { min-width: 0; }
.filter-line:first-child :deep(.ant-select), .filter-line:first-child :deep(.ant-picker) { width: 0; min-width: 0; flex: 1; }
.filter-line:first-child label > span { white-space: nowrap; }
.second-line { display: grid; grid-template-columns: minmax(180px, 1.4fr) repeat(3, minmax(120px, 1fr)) auto; gap: 8px 10px; }
.second-line label { width: 100%; }
.second-line .keyword-field :deep(.ant-input-affix-wrapper),
.second-line :deep(.ant-select) { width: 0; min-width: 0; flex: 1; }
.second-line .filter-actions { margin-left: 0; justify-self: end; }
@container (max-width: 960px) {
  .filter-line:first-child { grid-template-columns: minmax(250px, 1.7fr) repeat(2, minmax(135px, 1fr)); }
}
@container (max-width: 760px) {
  .filter-line:first-child { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .filter-line:first-child .date-field { grid-column: 1 / -1; }
  .second-line { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .second-line .filter-actions { grid-column: 1 / -1; }
}
</style>
