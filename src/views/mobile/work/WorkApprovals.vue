<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { CheckOutlined, CloseCircleFilled, DownOutlined, InboxOutlined, RightOutlined, SearchOutlined } from '@ant-design/icons-vue';
import { useMobileApprovals, approvalTypes, type Approval } from './mobileApprovals';
import { maskText } from './model';
import WorkSheet from './WorkSheet.vue';
import WorkApprovalSheet from './WorkApprovalSheet.vue';

const emit = defineEmits<{ ticket: [no: string] }>();
const store = useMobileApprovals();
const tabs = [
  { key: 'todo', label: '待我审批' },
  { key: 'done', label: '我已审批' },
  { key: 'mine', label: '我的申请' },
  { key: 'team', label: '团队审批' },
  { key: 'cc', label: '抄送我的' },
] as const;
type Scope = typeof tabs[number]['key'];
const scope = ref<Scope>('todo');
const route = useRoute();
const resumeId = ref<string>();
watch(() => route.name, (name, previous) => {
  if (name === 'm-approvals' && previous === 'm-ticket-detail') selectedId.value = resumeId.value;
  if (name !== 'm-ticket-detail') resumeId.value = undefined;
});
const type = ref('');
const typeOpen = ref(false);
const keyword = ref('');
const controls = ref<HTMLElement>();
const search = ref<HTMLInputElement>();
const selectedId = ref<string>();
const confirmExemption = ref(false);
const selected = computed(() => store.rows.find(row => row.id === selectedId.value && row[scope.value]));
const filtering = computed(() => !!(type.value || keyword.value.trim()));

watch(() => store.viewer, () => {
  selectedId.value = resumeId.value = undefined;
  confirmExemption.value = typeOpen.value = false;
  keyword.value = type.value = '';
  scope.value = 'todo';
}, { flush: 'sync' });

// 一张申请可同时属于多个范围。先应用公共筛选，再按各自标识统计。
const matches = computed(() => {
  const key = keyword.value.trim().toLowerCase();
  return store.rows.filter((row: Approval) => {
    if (type.value && row.type !== type.value) return false;
    return !key || [row.id, row.no, row.title, row.applicant, row.type, row.node, row.status, row.group, row.decision ?? '']
      .some(text => maskText(text).toLowerCase().includes(key));
  });
});
const ranges = computed(() => tabs.filter(tab => store.scopes.includes(tab.key)).map(tab => ({
  ...tab, count: matches.value.filter(row => row[tab.key]).length,
})));
const results = computed(() => matches.value.filter(row => row[scope.value])
  .sort((a, b) => b.time.localeCompare(a.time)));

watch([scope, type, keyword], () => {
  controls.value?.closest('.mw-main')?.scrollTo({ top: 0 });
});

function switchScope(key: Scope, event: MouseEvent) {
  scope.value = key;
  (event.currentTarget as HTMLButtonElement).scrollIntoView({ inline: 'nearest', block: 'nearest' });
}

function clearSearch() {
  keyword.value = '';
  search.value?.focus();
}

function openApproval(row: Approval, exempt = false) {
  if (selectedId.value || (exempt && (scope.value !== 'todo' || !store.canReview(row, '免审')))) return;
  confirmExemption.value = exempt;
  selectedId.value = row.id;
}

async function openTicket(row: Approval) {
  const viewer = store.viewer;
  if (!viewer || !row.canViewTicket || !store.source(row.no)) return;
  resumeId.value = selectedId.value;
  selectedId.value = undefined;
  // WorkSheet 卸载后再跳转，避免弹层的返回保护拦住本次导航。
  await nextTick();
  if (store.viewer === viewer && store.source(row.no)) emit('ticket', row.no);
}
</script>

<template>
  <div v-if="store.viewer" ref="controls" class="controls">
    <div class="tabs" role="group" aria-label="审批范围">
      <button
        v-for="item in ranges" :key="item.key" type="button" :aria-pressed="scope === item.key"
        :aria-label="item.label + '，' + item.count + ' 条'" @click="switchScope(item.key, $event)"
      >{{ item.label }}<small>{{ item.count }}</small></button>
    </div>
    <form class="filters" role="search" aria-label="筛选审批" @submit.prevent="search?.blur()">
      <div class="search">
        <SearchOutlined aria-hidden="true" />
        <input
          ref="search" v-model="keyword" type="search" enterkeyhint="search" autocomplete="off"
          placeholder="单号、标题、申请人" aria-label="搜索申请单号、工单号、标题或申请人"
          @keydown.esc.prevent="keyword = ''"
        />
        <button v-if="keyword" type="button" aria-label="清空关键词" @click="clearSearch">
          <CloseCircleFilled aria-hidden="true" />
        </button>
      </div>
      <button type="button" class="picker" :class="{ chosen: type }" aria-haspopup="dialog"
        :aria-expanded="typeOpen" :aria-label="'审批类型，' + (type || '全部类型')" @click="typeOpen = true">
        {{ type || '全部类型' }}<DownOutlined aria-hidden="true" />
      </button>
    </form>
  </div>

  <div v-if="results.length" class="mw-stack cards">
    <article v-for="row in results" :key="row.id" class="mw-card approval">
      <button type="button" class="summary" aria-haspopup="dialog" @click="openApproval(row)">
        <span class="headline">
          <span class="kind">{{ row.type }}</span>
          <strong class="title">{{ maskText(row.title) }}</strong>
          <span class="status" :data-status="row.status">{{ row.status }}</span>
        </span>
        <span class="line">
          <span class="mw-pair"><span class="mw-key">申请人</span><span class="mw-value">{{ maskText(row.applicant) }}</span></span>
          <span class="mw-pair"><span class="mw-key">提交时间</span><time class="mw-meta-value">{{ row.time }}</time></span>
        </span>
        <span class="line">
          <span class="mw-pair"><span class="mw-key">申请单号</span><span class="mw-meta-value">{{ row.id }}</span></span>
          <span class="mw-pair"><span class="mw-key">当前节点</span><span class="mw-value">{{ row.node }}</span></span>
          <span v-if="row.decision === '免审'" class="mw-pair"><span class="mw-key">审批方式</span><span class="mw-value">免审</span></span>
        </span>
        <span class="mw-pair reason">
          <span class="mw-key">申请理由</span><span class="mw-value">{{ maskText(row.reason) || '未填写' }}</span>
        </span>
      </button>
      <div class="card-footer">
        <button v-if="row.canViewTicket && row.no" type="button" class="source" @click="openTicket(row)">
          <span class="mw-pair"><span class="mw-key">来源工单</span><span class="mw-meta-value">{{ row.no }}</span></span>
          <RightOutlined aria-hidden="true" />
        </button>
        <div v-else class="source mw-pair"><span class="mw-key">来源工单</span><span class="mw-meta-value">{{ row.no || '—' }}</span></div>
        <button
          v-if="scope === 'todo' && store.canReview(row, '免审')" type="button" class="exempt"
          aria-haspopup="dialog" :aria-label="'免审 ' + row.id" @click="openApproval(row, true)"
        >免审</button>
      </div>
    </article>
  </div>
  <div v-else-if="store.viewer" class="empty" role="status">
    <InboxOutlined aria-hidden="true" />
    <p>{{ filtering ? '没有匹配的申请' : '暂无数据' }}</p>
    <button v-if="filtering" type="button" class="mw-secondary" @click="type = ''; keyword = ''">清空筛选</button>
  </div>

  <WorkSheet v-if="typeOpen" title="审批类型" @close="typeOpen = false">
    <div class="type-options">
      <button v-for="option in ['', ...approvalTypes]" :key="option" type="button" :aria-pressed="type === option"
        @click="type = option; typeOpen = false">
        {{ option || '全部类型' }}<CheckOutlined v-if="type === option" aria-hidden="true" />
      </button>
    </div>
  </WorkSheet>
  <WorkApprovalSheet
    v-if="selected" :key="selected.id" :approval="selected" :scope="scope" :confirm-exemption="confirmExemption"
    @close="selectedId = undefined" @ticket="openTicket(selected)"
  />
</template>

<style scoped>
.controls {
  container-type: inline-size;
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 0 12px 10px;
  background: white;
  box-shadow: 0 2px 8px rgb(24 52 93 / 4%);
}
.tabs {
  display: flex;
  margin: 0 -8px 10px;
  overflow-x: auto;
  scrollbar-width: none;
  overscroll-behavior-inline: contain;
}
.tabs button {
  position: relative;
  display: inline-flex;
  flex: 1 0 auto;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 44px;
  padding: 0 3px 4px;
  white-space: nowrap;
  color: #323840;
  font-size: var(--mw-font-tab);
  font-weight: 500;
}
.tabs small {
  padding-inline: 4px;
  min-width: 17px;
  line-height: 17px;
  border-radius: 9px;
  background: #f1f4f8;
  color: var(--mw-muted);
  font-size: var(--mw-font-meta);
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}
.tabs [aria-pressed="true"] { color: var(--mw-blue); }
.tabs [aria-pressed="true"] small { background: var(--mw-blue); color: white; }
.tabs [aria-pressed="true"]::after {
  content: '';
  position: absolute;
  bottom: 0;
  width: 24px;
  height: 3px;
  border-radius: 2px;
  background: currentColor;
}
@container (max-width: 420px) {
  .tabs button { gap: 3px; }
  .tabs small { min-width: 16px; line-height: 16px; padding-inline: 3px; }
}
@container (max-width: 390px) {
  .tabs { margin-inline: -12px; }
  .tabs button { gap: 2px; padding-inline: 0; }
  .tabs small { min-width: 15px; }
}
@container (max-width: 360px) {
  .tabs button { gap: 3px; }
  .tabs button small { min-width: 0; padding: 0; background: none; color: inherit; }
}
.filters, .search, .picker, .headline { display: flex; align-items: center; gap: 6px; }
.filters { gap: 8px; }
.picker, .search { min-height: 44px; border-radius: 13px; background: #eaf0f8; }
.picker { flex: none; padding: 0 10px; color: #40516b; font-size: var(--mw-font-compact); font-weight: 400; white-space: nowrap; }
.picker.chosen { color: var(--mw-blue); background: #edf4ff; }
.picker .anticon { font-size: 12px; }
.search { flex: 1; min-width: 0; padding-left: 12px; color: #73849c; }
.search .anticon { flex: none; font-size: 18px; }
.search:focus-within {
  background: white;
  box-shadow: 0 0 0 2px #1a6fff29, 0 2px 8px #1a6fff0d;
  color: var(--mw-blue);
}
.search input {
  flex: 1;
  min-width: 44px;
  height: 44px;
  border: 0;
  outline: 0;
  appearance: none;
  background: transparent;
}
.search input::-webkit-search-cancel-button { display: none; }
.search button { flex: none; width: 44px; height: 44px; color: #8393a9; }
.type-options { display: grid; gap: 6px; }
.type-options button {
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 50px;
  padding-inline: 14px;
  border-radius: 12px;
  font-size: var(--mw-font-body);
  font-weight: 400;
}
.type-options .anticon { flex: none; font-size: 14px; }
.type-options [aria-pressed="true"] { background: #e9f2ff; color: var(--mw-blue); }
.cards { padding-top: 10px; }
.approval {
  padding: 0;
  border-radius: 14px;
  box-shadow: 0 2px 8px rgb(24 52 93 / 4%), 0 1px 2px rgb(24 52 93 / 3%);
  font-variant-numeric: tabular-nums;
}
.summary {
  display: block;
  width: 100%;
  padding: 12px 14px 10px;
  border-radius: 14px 14px 0 0;
  text-align: left;
  overflow-wrap: anywhere;
}
.headline { margin-bottom: 5px; }
.kind, .status {
  flex: none;
  display: inline-flex;
  align-items: center;
  padding-inline: 5px;
  border-radius: 5px;
  font-size: var(--mw-font-meta);
  font-weight: 400;
  line-height: 20px;
}
.kind { color: #1a65dd; background: #edf4ff; }
.title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--mw-font-title);
  line-height: 22px;
  font-weight: 600;
}
.status { gap: 4px; padding-inline: 6px; color: #627188; background: #f3f4f6; }
.status::before { content: ''; width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
.status[data-status="审批中"] { color: #d97706; background: #fff7e8; }
.status[data-status="已通过"] { color: #07845e; background: #eaf9f3; }
.status[data-status="已驳回"] { color: #dc2626; background: #fff1f0; }
.line { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: var(--mw-pair-gap); }
.reason { margin-top: 4px; }
.reason .mw-value {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
.card-footer {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-inline: 14px;
  border-top: 1px solid var(--mw-line);
}
.source {
  display: flex;
  flex: 1;
  align-items: center;
  min-width: 44px;
  min-height: 44px;
  text-align: left;
}
button.source { gap: 4px; }
.source .anticon { flex: none; margin-left: auto; color: var(--mw-blue); font-size: 12px; }
.exempt { flex: none; min-width: 48px; min-height: 44px; color: var(--mw-blue); font-size: var(--mw-font-compact); font-weight: 400; }
.summary:active, button.source:active, .exempt:active, .tabs button:active { background: #f0f5ff; }
.empty { display: grid; justify-items: center; gap: 10px; padding: 56px 16px; color: var(--mw-muted); }
.empty .anticon { font-size: 30px; color: #879bb9; }
@media (max-width: 359px) {
  .summary { padding-inline: 12px; }
  .headline { gap: 4px; }
  .card-footer { margin-inline: 12px; gap: 4px; }
  .card-footer:has(.exempt) { margin-inline-end: 4px; }
  .picker { padding: 0 6px; gap: 4px; }
  .search { padding-left: 8px; gap: 4px; }
}
</style>
