<script setup lang="ts">
import FilterToggleButton from '@/components/FilterToggleButton.vue';
import { computed, reactive, ref } from 'vue';
import type { Dayjs } from 'dayjs';
import { buildDateRangePresets } from '@/utils/dateRangePresets';
import { STATUS_GROUP, type TicketStatus } from '@/views/tickets/types/ticket';

import { emptyJudgedFilters as empty, type JudgedFilters } from './judgedRiskFilters';
const props = defineProps<{ options: Record<string, { value: string; label: string }[]>; total: number; level: string }>();
const emit = defineEmits<{ apply: [filters: JudgedFilters]; reset: []; export: []; level: [value: string] }>();
const draft = reactive(empty());
const rangePresets = computed(buildDateRangePresets);
const range = ref<[Dayjs, Dayjs]>();
const ticketRange = ref<[Dayjs, Dayjs]>();
const expanded = ref(false);
const extraFields = [{key:'statuses',label:'工单状态'},{key:'types',label:'工单类型'},{key:'channels',label:'工单来源'},{key:'priorities',label:'优先级'}] as const;
const extraCount = computed(()=>extraFields.reduce((n,f)=>n+draft[f.key].length,0)+(draft.keyword?1:0)+(ticketRange.value?1:0));
function statusChanged(){draft.scope=draft.statuses.length?'all':'live';}
function scopeChanged(){if(draft.scope==='live')draft.statuses=draft.statuses.filter(s=>STATUS_GROUP[s as TicketStatus]!=='终态');}
const first = [{key:'sources',label:'监控来源'},{key:'taggers',label:'标记人'},{key:'groups',label:'当前处理组'}] as const;
function apply(){statusChanged();emit('apply',JSON.parse(JSON.stringify({...draft,from:range.value?.[0].format('YYYY-MM-DD')??'',to:range.value?.[1].format('YYYY-MM-DD')??'',ticketFrom:ticketRange.value?.[0].format('YYYY-MM-DD')??'',ticketTo:ticketRange.value?.[1].format('YYYY-MM-DD')??''})));}
function reset(){Object.assign(draft,empty());range.value=undefined;ticketRange.value=undefined;emit('reset');}
</script>

<template>
  <div class="judged-filters">
    <div class="filter-line">
      <label class="date-field"><span>风险更新时间</span><a-range-picker :presets="rangePresets" v-model:value="range" size="small" :placeholder="['不限开始日期', '不限结束日期']" /></label>
      <label v-for="field in first" :key="field.key"><span>{{ field.label }}</span><a-select v-model:value="draft[field.key]" mode="multiple" size="small" allow-clear show-search option-filter-prop="label" :max-tag-count="1" placeholder="全部" :options="props.options[field.key]" /></label>
      <div class="filter-actions"><a-button size="small" type="primary" @click="apply">查询</a-button><a-button size="small" @click="reset">重置</a-button><FilterToggleButton :expanded="expanded" compact @toggle="expanded = !expanded" /><a-button size="small" :disabled="!total" @click="emit('export')">导出</a-button></div>
    </div>
    <div v-if="expanded" class="extra-fields">
      <label class="ticket-date"><span>工单时间</span><a-select v-model:value="draft.ticketTimeType" size="small" :options="[{value:'created',label:'创建时间'},{value:'updated',label:'更新时间'}]" /><a-range-picker :presets="rangePresets" v-model:value="ticketRange" size="small" :placeholder="['开始日期','结束日期']" /></label>
      <label class="keyword-field"><span>工单编号／标题</span><a-input v-model:value="draft.keyword" size="small" allow-clear placeholder="完整工单编号或标题关键词" @press-enter="apply" /></label>
      <label v-for="field in extraFields" :key="field.key"><span>{{field.label}}</span><a-select v-model:value="draft[field.key]" size="small" mode="multiple" allow-clear show-search option-filter-prop="label" :max-tag-count="1" :placeholder="field.key==='statuses'&&draft.scope==='live'?'全部在办状态':'全部'" :options="props.options[field.key]" @change="field.key==='statuses'&&statusChanged()" /></label>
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
.filter-line:first-child{display:grid;grid-template-columns:minmax(320px,1.6fr) minmax(180px,1fr) minmax(170px,1fr);gap:8px 16px;}
.scope-control{display:flex;align-items:center;gap:8px;font-size:12px;color:#6b7280;}
.scope-control :deep(.ant-radio-group){display:flex;gap:8px;}
.scope-control :deep(.ant-radio-wrapper){display:inline-flex!important;flex-direction:row!important;gap:0!important;white-space:nowrap;font-size:12px;margin:0;}
.extra-fields{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 16px;margin:10px 0;}
.extra-fields label{display:flex;align-items:center;gap:6px;min-width:0;font-size:12px;color:#6b7280;}
.extra-fields label>span{flex:none;white-space:nowrap;}
.extra-fields :deep(.ant-select),.extra-fields :deep(.ant-input-affix-wrapper){flex:1;min-width:0;width:0;}
.ticket-date{grid-column:1/-1;justify-self:start;}
.ticket-date :deep(.ant-select){flex:none;width:110px;}.ticket-date :deep(.ant-picker){width:260px;}
@container (max-width:750px){.filter-line:first-child{grid-template-columns:repeat(2,minmax(0,1fr));}.date-field{grid-column:1/-1;}.extra-fields{grid-template-columns:repeat(2,minmax(0,1fr));}}
/* 操作行仅两组内容，覆盖旧版五列布局及其 label 宽度。 */
.second-line{display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px 16px;}
.second-line .scope-control{flex:0 0 auto;min-width:max-content;}
.second-line .scope-control>span{white-space:nowrap;}
.second-line .scope-control :deep(.ant-radio-group){flex:0 0 auto;display:flex;align-items:center;gap:16px;}
.second-line .scope-control :deep(.ant-radio-wrapper){width:auto!important;flex:0 0 auto!important;align-items:center!important;line-height:28px;}
.second-line .scope-control :deep(.ant-radio-wrapper>span){line-height:normal;}
.second-line .filter-actions{flex:0 0 auto;margin-left:auto;justify-self:auto;}
/* 控件沿用参考图的紧凑宽度，不随容器等分拉长。 */
.filter-line:first-child{display:flex;flex-wrap:wrap;gap:8px 12px;}
.filter-line:first-child .date-field{flex:0 0 auto;}
.filter-line:first-child .date-field :deep(.ant-picker){width:248px;flex:none;}
.filter-line:first-child label:not(.date-field) :deep(.ant-select){width:145px;flex:none;}
.extra-fields{display:flex;flex-wrap:wrap;gap:8px 12px;margin:8px 0;}
.extra-fields label{flex:0 0 auto;}
.extra-fields label :deep(.ant-select){width:130px;flex:none;}
.extra-fields .keyword-field :deep(.ant-input-affix-wrapper){width:215px;flex:none;}
.extra-fields label:has(.ant-select) {min-width:0;}
.extra-fields .ticket-date :deep(.ant-select){width:100px;}
.extra-fields .ticket-date :deep(.ant-picker){width:248px;}
.second-line{justify-content:flex-end;}
.filter-line:first-child{flex-wrap:nowrap;gap:8px 10px;}
.filter-line:first-child .date-field :deep(.ant-picker){width:220px;}
.filter-line:first-child label:not(.date-field) :deep(.ant-select){width:120px;}
.filter-line:first-child .filter-actions{margin-left:auto;flex:none;gap:6px;}
@container (max-width:900px){.filter-line:first-child{flex-wrap:wrap;}.filter-line:first-child .filter-actions{margin-left:auto;}}
.filter-line:first-child label:not(.date-field) :deep(.ant-select){width:100px;}
.filter-line:first-child .date-field :deep(.ant-picker){width:200px;}
/* 空间不足时整组换行，保证操作区始终处于面板内。 */
.filter-line:first-child { flex-wrap: wrap; min-width: 0; }
.filter-line:first-child .filter-actions { max-width: 100%; flex-wrap: wrap; }
.filter-actions :deep(.ant-btn-link) { padding-inline: 4px; border-color: transparent; background: transparent; color: #1a6fff; }
</style>
