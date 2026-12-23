<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { CheckOutlined, CloseCircleFilled, DownOutlined, InboxOutlined, SearchOutlined } from '@ant-design/icons-vue';
import {
  POOL_GROUPS, resolveTicketGroupNames, slaUrgencyCompare, type Ticket,
} from '@/views/tickets/types/ticket';
import type { MineSortOption } from '@/views/tickets/types/mineQuery';
import { matchesNodeStatus, NODE_STATUS_OPTIONS } from '@/views/tickets/types/ticketStatusQuery';
import { TICKET_NO_PREFIX } from '@/constants/ticketNo';
import { maskText, mobileStatus, useMobileWork, type MobileTicket } from './model';
import { batchAdjustError, canBatchAdjust } from './mobileBatch';
import WorkBatchAdjust from './WorkBatchAdjust.vue';
import TicketCard from './TicketCard.vue';
import WorkSheet from './WorkSheet.vue';

const props = defineProps<{ queryMode: boolean }>();
const work = useMobileWork();
const router = useRouter();
const route = useRoute();

const tabs = [
  { key: 'mine', label: '我的任务' },
  { key: 'done', label: '已办' },
  { key: 'pool', label: '工单池' },
] as const;
type Tab = typeof tabs[number]['key'];
const tab = ref<Tab>('mine');
const mine = computed(() => !props.queryMode && tab.value === 'mine');
const header = ref<HTMLElement>();
const keyword = ref('');
const input = ref<HTMLInputElement>();
const placeholder = '客户手机号或工单编号';

// 仅复用 PC 类型，移动端的排序范围由以下选项决定。
const sortOptions = [
  { key: 'sla_urgency', label: 'SLA 紧急度优先', shortLabel: 'SLA 紧急度优先' },
  { key: 'priority_desc', label: '优先级从高到低（P0→P3）', shortLabel: '优先级 ↓' },
  { key: 'priority_asc', label: '优先级从低到高（P3→P0）', shortLabel: '优先级 ↑' },
  { key: 'created_desc', label: '创建时间从新到旧', shortLabel: '创建时间 ↓' },
  { key: 'updated_desc', label: '更新时间从新到旧', shortLabel: '更新时间 ↓' },
] satisfies MineSortOption[];
type MobileSortOption = typeof sortOptions[number];
const sortOpen = ref(false);
const sort = ref(sortOptions[0]);

function timestamp(value?: string) {
  return value ? Date.parse(value.replace(' ', 'T')) || 0 : 0;
}
function compareMine(a: Ticket, b: Ticket, rule: MobileSortOption['key']) {
  switch (rule) {
    case 'sla_urgency': return slaUrgencyCompare(a, b);
    case 'priority_desc': return Number(a.priority[1]) - Number(b.priority[1]);
    case 'priority_asc': return Number(b.priority[1]) - Number(a.priority[1]);
    case 'created_desc': return timestamp(b.createdAt) - timestamp(a.createdAt);
    case 'updated_desc': return timestamp(b.updatedAt) - timestamp(a.updatedAt);
  }
}

function defaults() {
  return { groupName: '', assignee: '', businessType: '', type: '', nodeStatus: '' };
}
type Filters = ReturnType<typeof defaults>;
const filters = ref(defaults());
// 查询中心只用上一次提交的条件生成列表，编辑时保留原结果和勾选。
const submitted = shallowRef<Filters & { keyword: string }>();
const expanded = ref(false);
const filterBar = ref<HTMLElement>();
const picker = ref<keyof Filters>();
const optionSearch = ref('');
const source = computed(() => props.queryMode ? work.rows.filter(work.canView) : work[tab.value]);

function groupName(t: Ticket) {
  return POOL_GROUPS.find(g => g.id === t.groupId)?.label ?? resolveTicketGroupNames(t)[0];
}

// PC 搜索模块和 mineQuery 初始化时都会加载工单库，移动端只检索 model 的独立样例。
function compactSearchText(value: string) {
  return value.toLowerCase().replace(/[\s-]/g, '');
}

const term = computed(() => (props.queryMode ? submitted.value?.keyword ?? '' : keyword.value).trim().toLowerCase());
const compact = computed(() => compactSearchText(term.value));
const queryReady = computed(() => !props.queryMode || !!submitted.value);

function matchesKeyword(t: Ticket) {
  if (!term.value) return true;
  return [t.no, t.customerPhone].some(value => value && (value.toLowerCase().includes(term.value)
    || (compact.value && compactSearchText(value).includes(compact.value))));
}

// 工作台角标统计各页签的工单总量，关键词只检索当前页签。
function tabCount(key: Tab) {
  return work[key].length;
}
const results = computed(() => {
  if (!queryReady.value) return [];
  const rows = source.value.filter(matchesKeyword);
  if (props.queryMode && submitted.value) {
    const { groupName, assignee, businessType, type, nodeStatus } = submitted.value;
    return rows.filter(t => (!groupName || resolveTicketGroupNames(t).includes(groupName))
      && (!assignee || t.assignee === assignee)
      && (!businessType || t.businessType === businessType)
      && (!type || t.type === type)
      && matchesNodeStatus(t, nodeStatus, mobileStatus))
      .sort((a, b) => (b.updatedAt ?? b.no).localeCompare(a.updatedAt ?? a.no));
  }
  if (mine.value) rows.sort((a, b) => compareMine(a, b, sort.value.key));
  return rows;
});

const selecting = ref(false);
const batchOpen = ref(false);
const singleTicket = shallowRef<MobileTicket>();
const selected = ref(new Set<string>());
const errors = computed(() => new Map(results.value.map(t => [t.no, batchAdjustError(t, props.queryMode, work.profile)])));
const eligible = computed(() => results.value.filter(t => errors.value.get(t.no) === ''));
const batchAvailable = computed(() => (props.queryMode || mine.value)
  && queryReady.value && canBatchAdjust(props.queryMode, work.profile) && eligible.value.length > 0);
const selectedTickets = computed(() => selecting.value ? eligible.value.filter(t => selected.value.has(t.no)) : []);
const allSelected = computed(() => eligible.value.length > 0 && selectedTickets.value.length === eligible.value.length);

function endBatch() {
  singleTicket.value = undefined;
  batchOpen.value = selecting.value = false;
  selected.value.clear();
}
function toggleBatch() {
  if (singleTicket.value || batchOpen.value || !batchAvailable.value) return;
  if (selecting.value) endBatch();
  else selecting.value = true;
}
function adjustOne(t: MobileTicket) {
  if (!props.queryMode || selecting.value || singleTicket.value || !batchAvailable.value
    || !results.value.includes(t) || errors.value.get(t.no) !== '') return;
  singleTicket.value = t;
}
// 工作台仍随输入即时检索。查询中心在提交和重置时退出批量选择。
watch([() => route.name, tab, () => props.queryMode ? '' : keyword.value, batchAvailable], endBatch);
watch(() => work.roleKey, () => {
  endBatch();
  tab.value = 'mine';
  sortOpen.value = false;
  expanded.value = false;
  reset();
});
watch(selectedTickets, tickets => {
  if (tickets.length !== selected.value.size) endBatch();
});
function selectAll() {
  selected.value = new Set(allSelected.value ? [] : eligible.value.map(t => t.no));
}
function openTicket(t: MobileTicket) {
  if (singleTicket.value) return;
  if (selecting.value) {
    if (!batchAvailable.value || batchOpen.value || errors.value.get(t.no) !== '') return;
    if (selected.value.has(t.no)) selected.value.delete(t.no);
    else selected.value.add(t.no);
    return;
  }
  if (!work.canView(t)) return work.notice('工单已不在查询范围内，请重新查询');
  router.push({ path: '/m/tickets/' + t.no, query: { from: props.queryMode ? 'query' : 'tickets' } });
}

function submitSearch() {
  input.value?.blur();
  if (!props.queryMode || batchOpen.value || singleTicket.value) return;
  closePicker();
  endBatch();
  const text = keyword.value.trim();
  const key = compactSearchText(text);
  submitted.value = key || filterCount.value ? { ...filters.value, keyword: key ? text : '' } : undefined;
  returnToTop();
  if (!key) return;
  // 同 PC detectQueryKind，先识别客户手机号，避免将其当作工单尾号。
  if (/^1[3-9]\d{9}$/.test(key)) return;
  const suffix = /^\d{4,}$/.test(key);
  if (!suffix && !key.startsWith('ifly')) return;

  // 只跳转到当前结果中的唯一匹配项，返回后仍能找到这张工单。
  const hits = results.value.filter(t => suffix ? t.no.endsWith(key) : compactSearchText(t.no) === key);
  if (hits.length === 1) openTicket(hits[0]);
}

function reset() {
  keyword.value = '';
  if (!props.queryMode) return;
  closePicker();
  filters.value = defaults();
  submitted.value = undefined;
  endBatch();
  returnToTop();
}
watch(keyword, () => { if (!props.queryMode) returnToTop(); });

function switchTab(key: Tab) {
  if (key === tab.value) return;
  tab.value = key;
  reset();
  returnToTop();
}

function returnToTop() {
  header.value?.closest('main')?.scrollTo({ top: 0 });
}
function chooseSort(option: MobileSortOption) {
  const changed = sort.value.key !== option.key;
  sort.value = option;
  sortOpen.value = false;
  if (changed) returnToTop();
}
const filterFields = [
  { key: 'businessType', label: '业务类型' },
  { key: 'type', label: '工单类型' },
  { key: 'nodeStatus', label: '工单状态' },
  { key: 'groupName', label: '处理组' },
  { key: 'assignee', label: '处理人' },
] as const;
const filterCount = computed(() => filterFields.filter(item => filters.value[item.key]).length);
const pending = computed(() => {
  const last = submitted.value;
  return last && (keyword.value.trim() !== last.keyword || filterFields.some(({ key }) => filters.value[key] !== last[key]));
});
const pickerLabel = computed(() => filterFields.find(item => item.key === picker.value)?.label);
const searchHint = computed(() => picker.value === 'assignee' ? '搜索处理人姓名'
  : picker.value === 'nodeStatus' ? '搜索工单状态' : '搜索处理组');
function optionLabel(field: keyof Filters, value: string) {
  if (field === 'nodeStatus') return NODE_STATUS_OPTIONS.find(o => o.value === value)?.label ?? '';
  return maskText(value);
}

// 下拉候选取自全部可查工单，与已提交的结果集相互独立。
const groups = computed(() => [...new Set(source.value.flatMap(resolveTicketGroupNames).filter(Boolean))]);
const people = computed(() => [...new Set(source.value.flatMap(t => t.assignee ? [t.assignee] : []))]);
const businesses = computed(() => [...new Set(source.value.flatMap(t => t.businessType ? [t.businessType] : []))]);
const ticketTypes = Object.keys(TICKET_NO_PREFIX);
const options = computed(() => {
  if (picker.value === 'businessType') return businesses.value;
  if (picker.value === 'type') return ticketTypes;
  const text = optionSearch.value.trim().toLowerCase();
  if (picker.value === 'nodeStatus') return NODE_STATUS_OPTIONS.filter(o => o.label.includes(text)).map(o => o.value);
  const names = picker.value === 'groupName' ? groups.value : people.value;
  return names.filter(name => name.toLowerCase().includes(text));
});

function closePicker() {
  picker.value = undefined;
  optionSearch.value = '';
}
function togglePicker(key: keyof Filters) {
  const open = picker.value !== key;
  closePicker();
  if (open) picker.value = key;
}
function chooseOption(value: string) {
  if (!picker.value) return;
  filters.value[picker.value] = value;
  closePicker();
}
watch(() => route.name, () => {
  closePicker();
  expanded.value = false;
});
watch(picker, (key, _, onCleanup) => {
  if (!key) return;
  const outside = (event: Event) => {
    if (!filterBar.value?.contains(event.target as Node)) closePicker();
  };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('focusin', outside);
  onCleanup(() => {
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('focusin', outside);
  });
});
const emptyMessage = computed(() => {
  if (props.queryMode) return pending.value ? '上次搜索没有匹配的工单' : '未找到匹配的工单';
  if (keyword.value.trim()) return '未找到匹配的工单';
  if (keyword.value) return '没有符合筛选条件的工单';
  return { mine: '暂无待处理任务', done: '近 30 天暂无已办工单', pool: '工单池暂无待领取工单' }[tab.value];
});
</script>

<template>
  <div ref="header" class="list-controls" :class="{ query: queryMode }">
    <div v-if="!queryMode" class="tabs" role="group" aria-label="工单范围">
      <button
        v-for="item in tabs" :key="item.key" type="button"
        :aria-pressed="tab === item.key" @click="switchTab(item.key)"
      >
        <svg class="tab-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <g v-if="item.key === 'mine'">
            <path d="M8 4.5H6a2 2 0 0 0-2 2V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6.5a2 2 0 0 0-2-2h-2" />
            <rect x="8" y="2.5" width="8" height="4" rx="1.5"/>
            <path d="M8 11h8m-8 5h5" />
          </g>
          <path v-else-if="item.key === 'done'" d="M18.5 12v6a2 2 0 0 1-2 2H5.8a2 2 0 0 1-2-2V6.8a2 2 0 0 1 2-2h8.4M8.5 11l4.1 4L21 5" />
          <g v-else>
            <path d="M3 11.5 5 5.8A2 2 0 0 1 6.9 4.5h10.2A2 2 0 0 1 19 5.8l2 5.7v6.2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            <path d="M3 12h5l1.4 2.7h5.2L16 12h5M9 8.5h6" />
          </g>
        </svg>
        <span>{{ item.label }}</span><small>{{ tabCount(item.key) }}</small>
      </button>
    </div>

    <form class="search task-search" role="search" @submit.prevent="submitSearch">
      <div class="search-field">
        <SearchOutlined aria-hidden="true" />
        <input
          ref="input" v-model="keyword" type="search" enterkeyhint="search" autocomplete="off"
          :aria-label="placeholder" :placeholder="placeholder"
          @keydown.esc.prevent="keyword = ''"
        />
        <button v-if="keyword" class="clear" type="button" aria-label="清空搜索" @click="keyword = ''; input?.focus()">
          <CloseCircleFilled aria-hidden="true" />
        </button>
      </div>
      <button
        v-if="queryMode" type="button" class="more" :class="{ filtered: filterCount }"
        :aria-expanded="expanded" @click="closePicker(); expanded = !expanded"
      >
        {{ expanded ? '收起' : '更多' }}
        <small v-if="!expanded && filterCount">{{ filterCount }}</small>
        <DownOutlined v-else aria-hidden="true" />
      </button>
      <button
        v-else-if="mine" type="button" class="sort" aria-haspopup="dialog" :aria-expanded="sortOpen"
        :class="{ changed: sort.key !== 'sla_urgency' }" :title="sort.label"
        :aria-label="'当前排序，' + sort.label" @click="sortOpen = true"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <path d="M3.5 5h17m-14 7h11m-8 7h5" />
        </svg>
      </button>
      <template v-if="queryMode">
        <button type="button" class="reset" @click="reset">重置</button>
        <button type="submit" class="submit"><span>搜索</span></button>
      </template>
      <button v-else-if="mine && batchAvailable" type="button" class="batch-trigger" :aria-pressed="selecting" @click="toggleBatch">
        {{ selecting ? '取消选择' : '批量调剂' }}
      </button>
    </form>
    <div v-if="queryMode && expanded" ref="filterBar" class="query-filters" @keydown.esc.prevent="closePicker">
      <button
        v-for="item in filterFields" :key="item.key" type="button" class="picker"
        :aria-label="item.label + '，' + (optionLabel(item.key, filters[item.key]) || '全部')"
        :aria-expanded="picker === item.key"
        :class="{ filtered: filters[item.key], 'status-value': item.key === 'nodeStatus' && filters.nodeStatus }"
        @click="togglePicker(item.key)"
      >
        <span>{{ optionLabel(item.key, filters[item.key]) || item.label }}</span><DownOutlined aria-hidden="true" />
      </button>
      <div v-if="picker" :key="picker" class="dropdown" role="group" :aria-label="'选择' + pickerLabel">
        <div v-if="picker === 'assignee' || picker === 'groupName' || picker === 'nodeStatus'" class="option-search">
          <SearchOutlined aria-hidden="true" />
          <input
            v-model="optionSearch" type="search" :placeholder="searchHint" :aria-label="searchHint"
            autocomplete="off" enterkeyhint="search"
          />
          <button v-if="optionSearch" type="button" class="clear" :aria-label="'清空' + pickerLabel + '搜索'" @click="optionSearch = ''">
            <CloseCircleFilled aria-hidden="true" />
          </button>
        </div>
        <div class="options">
          <button
            v-for="value in ['', ...options]" :key="value" type="button"
            :aria-pressed="filters[picker] === value" @click="chooseOption(value)"
          >
            {{ optionLabel(picker, value) || '全部' }}<CheckOutlined v-if="filters[picker] === value" aria-hidden="true" />
          </button>
          <p v-if="!options.length" role="status">未找到匹配的{{ pickerLabel }}</p>
        </div>
      </div>
    </div>
    <div v-if="queryMode && results.length" class="result-tools">
      <span role="status">{{ pending ? '上次搜索' : '共' }} {{ results.length }} 单</span>
      <button v-if="batchAvailable" type="button" class="batch-trigger" :aria-pressed="selecting" @click="toggleBatch">
        {{ selecting ? '取消选择' : '批量调剂' }}
      </button>
    </div>
  </div>

  <div v-if="!queryReady" class="no-results" role="status">
    <SearchOutlined aria-hidden="true" />
    <p>输入客户手机号或工单编号，或选择条件后搜索</p>
  </div>
  <div v-else-if="results.length" class="mw-stack cards ticket-rows">
    <TicketCard
      v-for="t in results" :key="t.no" :ticket="t" :query-mode="queryMode"
      :pool="!queryMode && tab === 'pool'"
      :owner="!queryMode && !mine ? t.assignee || groupName(t) : undefined"
      :selecting="selecting" :selected="selected.has(t.no)" :disabled-reason="selecting ? errors.get(t.no) : undefined"
      :can-adjust="queryMode && !selecting && errors.get(t.no) === ''"
      @activate="openTicket(t)" @adjust="adjustOne(t)"
    />
  </div>
  <div v-else class="no-results" role="status">
    <InboxOutlined aria-hidden="true" />
    <p>{{ emptyMessage }}</p>
    <button v-if="!queryMode && keyword" type="button" class="mw-secondary" @click="reset">清空搜索</button>
  </div>

  <div v-if="selecting && batchAvailable" class="batch-actions" role="group" aria-label="批量调剂">
    <label class="check-all">
      <input
        class="mw-checkbox" type="checkbox" :disabled="!eligible.length" :checked="allSelected"
        :indeterminate="!allSelected && selectedTickets.length > 0" @change="selectAll"
      />全选
    </label>
    <small role="status">已选 {{ selectedTickets.length }} / {{ eligible.length }} 单</small>
    <button type="button" class="cancel" @click="endBatch">取消</button>
    <button type="button" class="mw-primary" :disabled="!selectedTickets.length" aria-haspopup="dialog" @click="batchOpen = true">调剂</button>
  </div>
  <WorkBatchAdjust
    v-if="singleTicket" single :tickets="[singleTicket]" :from-query="true"
    @close="endBatch" @done="endBatch"
  />
  <WorkBatchAdjust
    v-else-if="batchOpen && batchAvailable && selectedTickets.length" :tickets="selectedTickets" :from-query="queryMode"
    @close="batchOpen = false" @done="endBatch"
  />

  <WorkSheet v-if="sortOpen" title="排序方式" @close="sortOpen = false">
    <div class="sort-options">
      <button
        v-for="option in sortOptions" :key="option.key" type="button"
        :aria-pressed="sort.key === option.key" @click="chooseSort(option)"
      >
        {{ option.label }}<CheckOutlined v-if="sort.key === option.key" aria-hidden="true" />
      </button>
    </div>
  </WorkSheet>
</template>

<style scoped>
.list-controls, .sort-options {
  font-size: var(--mw-font-body);
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
button { min-width: 44px; min-height: 44px; }
small { font-size: var(--mw-font-meta); font-weight: 400; }
.list-controls {
  position: sticky;
  top: 0;
  z-index: 3;
  padding: 1px 12px 0;
  background: white;
}
.tabs {
  display: grid;
  grid-template-columns: 1.19fr .88fr 1fr;
  align-items: center;
}
.tabs button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  white-space: nowrap;
  color: #323840;
  font-size: var(--mw-font-tab);
  font-weight: 500;
  line-height: 22px;
  border-radius: 12px;
}
.tab-icon { flex: none; width: 20px; height: 20px; }
.tabs small { color: #818995; }
.tabs [aria-pressed="true"] { color: var(--mw-blue); }
.tabs [aria-pressed="true"] small { color: inherit; }
.tabs button:active { background: #f4f6f9; }

.search, .search-field, .clear, .more, .sort, .picker, .option-search, .options button {
  display: flex;
  align-items: center;
}
.task-search {
  margin-inline: -12px;
  padding: 8px 12px;
  gap: 4px;
  background: linear-gradient(110deg, #dce8ff 0%, #eef3ff 85%);
}
.search-field {
  flex: 1;
  min-width: 0;
  padding-left: 12px;
  gap: 6px;
  background: white;
  border-radius: 24px;
}
.search-field > .anticon, .option-search > .anticon, .clear .anticon { flex: none; font-size: 16px; }
.search-field > .anticon { color: #8491a5; }
.search-field:focus-within {
  background: white;
  box-shadow: 0 0 0 2px #1a6fff29, 0 2px 8px #1a6fff0d;
  color: var(--mw-blue);
}
.search input, .option-search input {
  flex: 1;
  min-width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  outline: none;
  appearance: none;
  background: transparent;
}
.search input::-webkit-search-cancel-button, .option-search input::-webkit-search-cancel-button { appearance: none; }
.clear { justify-content: center; color: #93a2b7; }
.cancel, .batch-trigger, .query .reset, .query .submit { font-size: var(--mw-font-body); font-weight: 500; }
.cancel, .batch-trigger { color: var(--mw-blue); }
.batch-trigger { flex: none; white-space: nowrap; }
.sort {
  justify-content: center;
  border-radius: 50%;
  color: #606870;
}
.sort svg { width: 20px; height: 20px; }
.sort.changed { color: var(--mw-blue); background: #e8f2ff; }
.query .reset, .query .submit {
  flex: none;
  padding: 0;
  white-space: nowrap;
}
.query .reset { color: #53657f; }
.query .submit span {
  display: block;
  min-width: 52px;
  line-height: 34px;
  border-radius: 18px;
  background: var(--mw-blue);
  color: white;
}
.result-tools {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 44px;
  color: var(--mw-muted);
  font-size: var(--mw-font-meta);
}
.result-tools .batch-trigger { padding-inline: 8px 0; }
.more {
  flex: 0 0 56px;
  justify-content: center;
  gap: 3px;
  padding: 0;
  color: #42516a;
  font-size: var(--mw-font-compact);
  font-weight: 400;
}
.more .anticon { flex: none; font-size: 12px; }
.picker .anticon { flex: none; font-size: 10px; color: #8995a8; }
.more small {
  min-width: 16px;
  line-height: 16px;
  border-radius: 8px;
  background: var(--mw-blue);
  color: white;
}
.filtered, .more[aria-expanded="true"], .picker[aria-expanded="true"] { color: var(--mw-blue); }
.more[aria-expanded="true"] .anticon, .picker[aria-expanded="true"] .anticon { transform: rotate(180deg); }
.query-filters {
  position: relative;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr)) repeat(2, minmax(0, .84fr));
  gap: 0 4px;
  padding-top: 2px;
}
.picker {
  position: relative;
  isolation: isolate;
  flex: none;
  max-width: 100%;
  justify-content: center;
  gap: 2px;
  padding-inline: 4px;
  color: #5c687a;
  font-size: var(--mw-font-compact);
  font-weight: 400;
}
.picker::before {
  content: '';
  position: absolute;
  inset: 7px 0;
  z-index: -1;
  border-radius: 16px;
  background: #f2f4f7;
}
.picker span:first-child { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.picker.filtered { color: var(--mw-blue); }
.picker[aria-expanded="true"]::before, .picker.filtered::before { background: #eaf2ff; }
.picker.status-value { padding-inline: 2px; }
.picker.status-value span:first-child { white-space: normal; text-wrap: balance; line-height: 16px; }
.picker.status-value::before { inset-block: 3px; }
.dropdown {
  position: absolute;
  inset: 100% 0 auto;
  z-index: 1;
  padding: 8px;
  background: white;
  border-radius: 12px;
  box-shadow: 0 6px 24px rgb(25 49 85 / 16%);
}
.option-search {
  gap: 6px;
  padding-left: 12px;
  background: var(--mw-bg);
  border-radius: 10px;
  color: var(--mw-muted);
}
.option-search:focus-within { box-shadow: inset 0 0 0 1px var(--mw-blue); }
.options {
  max-height: min(264px, 36vh);
  max-height: min(264px, 36dvh);
  overflow-y: auto;
  overscroll-behavior: contain;
}
.options button {
  width: 100%;
  font-size: var(--mw-font-body);
  justify-content: space-between;
  gap: 8px;
  padding: 6px 12px;
  border-radius: 8px;
  text-align: left;
  overflow-wrap: anywhere;
}
.options button:active { background: var(--mw-bg); }
.options button[aria-pressed="true"] { color: var(--mw-blue); }
.options .anticon { flex: none; font-size: 14px; }
.options p { margin: 10px 0; text-align: center; color: var(--mw-muted); font-size: var(--mw-font-meta); }
@media (max-width: 359px) {
  .tabs button { gap: 4px; }
  .tab-icon { width: 18px; height: 18px; }
  .task-search { gap: 0; padding-inline: 9px; }
  .search-field { gap: 4px; padding-left: 10px; }
  .more { flex-basis: 48px; }
  .query .submit span { min-width: 48px; }
}
@media (max-width: 389px) {
  .query-filters { grid-template-columns: repeat(6, minmax(0, 1fr)); column-gap: 6px; }
  .picker { grid-column: span 2; }
  .picker:nth-child(n+4) { grid-column: span 3; }
}
@media (max-width: 379px) {
  .query .task-search { gap: 0; }
  .query .search-field > .anticon { display: none; }
}

.cards { padding-top: 10px; }
.ticket-rows { padding-inline: 0; gap: 8px; }
.no-results {
  display: grid;
  justify-items: center;
  gap: 12px;
  padding: 48px 12px;
  color: var(--mw-muted);
  font-size: var(--mw-font-body);
}
.no-results .anticon { font-size: 30px; color: #879bb9; }
.batch-actions {
  position: sticky;
  bottom: 0;
  z-index: 3;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;
  background: white;
  box-shadow: 0 -2px 12px #233e6212;
  padding: 8px 12px;
}
.batch-actions small { color: var(--mw-muted); font-variant-numeric: tabular-nums; }
.batch-actions .mw-primary { min-width: 72px; }
.check-all { display: flex; align-items: center; gap: 6px; min-width: 44px; min-height: 44px; font-size: var(--mw-font-body); font-weight: 400; }

.sort-options { display: grid; gap: 4px; }
.sort-options button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 50px;
  padding: 0 14px;
  border-radius: 12px;
  text-align: left;
  color: #344662;
  font-size: var(--mw-font-body);
}
.sort-options .anticon { font-size: 16px; }
.sort-options [aria-pressed="true"] {
  background: #e9f2ff;
  color: var(--mw-blue);
}

@media (prefers-reduced-motion: no-preference) {
  .search-field { transition: box-shadow .16s; }
  button:not(.ticket-card) { transition: color .16s, background-color .16s; }
}
button:not(.ticket-card):active { opacity: .74; }
</style>
