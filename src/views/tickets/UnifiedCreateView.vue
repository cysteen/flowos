<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useCreateWorkItemsStore } from '@/stores/createWorkItems';
import { useWorkspaceTabsStore } from '@/stores/workspaceTabs';
import { useProblemTagsStore } from '@/stores/problemTags';
import type { Ticket, CreateTicketPrefill } from './types/ticket';
import type { AftersaleContext } from './composables/opActions';
import { workTitle, workPath } from './types/createWork';
import UnifiedCreateForm from './components/unified-create/UnifiedCreateForm.vue';
import CreateTicketModal from './components/CreateTicketModal.vue';
import WorkAftersaleModal from './components/unified-create/WorkAftersaleModal.vue';
import { resolveUnifiedCreateClassification, type UnifiedClassificationInput } from './components/unified-create/unifiedCreateClassification';

defineOptions({ name: 'UnifiedCreateView' });
const route = useRoute();
const router = useRouter();
// Capture identity at mount: a cached instance must never follow a different active route.
const workId = String(route.params.workId || '');
const works = useCreateWorkItemsStore();
const tabs = useWorkspaceTabsStore();
const problemTags = useProblemTagsStore();
const item = computed(() => works.get(workId));
if (item.value) {
  tabs.updateTitle(workPath(workId), workTitle(item.value.context));
  if (item.value.context.action === 'create') item.value.routingStage = 'classification';
}

type Stage = 'classification' | 'ticket' | 'aftersale';
const stage = ref<Stage>('classification');
const ticketOpen = ref(false);
const ticketPrefill = ref<CreateTicketPrefill | null>(null);
const aftersaleContext = ref<AftersaleContext | null>(null);

async function onNext(payload: { branch: 'ticket' | 'aftersale'; ticketPrefill: CreateTicketPrefill; aftersaleContext: AftersaleContext }) {
  if (!item.value) return;
  ticketPrefill.value = payload.ticketPrefill;
  aftersaleContext.value = payload.aftersaleContext;
  stage.value = payload.branch;
  item.value.routingStage = payload.branch;
  if (payload.branch === 'ticket') {
    ticketOpen.value = false;
    await nextTick();
    ticketOpen.value = true;
    return;
  }
  item.value.aftersalePrefill = JSON.parse(JSON.stringify(payload.aftersaleContext));
  item.value.modalHost = 'unified';
  item.value.aftersaleOpen = true;
}

function onTicketOpen(open: boolean) {
  ticketOpen.value = open;
  const current = item.value;
  if (!open && current && current.status !== 'complete') {
    stage.value = 'classification';
    current.routingStage = 'classification';
  }
}

function guardCustomerClassification(input: UnifiedClassificationInput) {
  const resolution = resolveUnifiedCreateClassification(problemTags.enabledRows, input);
  if (!resolution.ok) throw new Error(resolution.message);
  if (resolution.branch === 'aftersale') {
    throw new Error('当前问题分类对应售后工单，请取消本页并返回分类页，点击“下一步”进入售后工单建单页面。');
  }
}

function guardAftersaleClassification() {
  const prefill = ticketPrefill.value;
  if (!prefill) throw new Error('问题分类信息已失效，请返回分类页重新选择。');
  const requiresL3 = problemTags.enabledRows.some((row) => row.status === '启用'
    && row.productName === prefill.product
    && row.tagL1 === prefill.problemL1
    && row.tagL2 === prefill.problemL2
    && !!row.tagL3);
  const resolution = resolveUnifiedCreateClassification(problemTags.enabledRows, {
    businessType: prefill.businessType || '',
    productCategory: prefill.productCategory || '',
    productName: prefill.product || '',
    problemL1: prefill.problemL1 || '',
    problemL2: prefill.problemL2 || '',
    problemL3: prefill.problemL3 || '',
    requiresL3,
  });
  if (!resolution.ok) throw new Error(resolution.message);
  if (resolution.branch !== 'aftersale') throw new Error('当前问题分类已不再对应售后工单，请取消本页并返回分类页重新分流。');
}

async function finish(path: string) {
  await router.push(path);
  await nextTick();
  await tabs.close(workPath(workId));
}

function customerCreated(ticket: Ticket) {
  if (!item.value) return;
  works.complete(item.value, ticket.no);
  void finish(`/tickets/${ticket.no}`);
}

function aftersaleCompleted(no: string) {
  if (!item.value) return;
  works.complete(item.value, no);
  void finish('/aftersale');
}

function aftersaleClosed() {
  const current = item.value;
  if (current && current.status !== 'complete') {
    stage.value = 'classification';
    current.routingStage = 'classification';
  }
}
</script>
<template>
  <template v-if="item">
    <div v-show="stage === 'classification'">
      <UnifiedCreateForm :key="item.id" :item="item" @next="onNext" />
    </div>
    <CreateTicketModal
      v-if="ticketPrefill"
      :open="ticketOpen"
      :prefill="ticketPrefill"
      :before-submit="guardCustomerClassification"
      @update:open="onTicketOpen"
      @created="customerCreated"
    />
    <WorkAftersaleModal
      v-if="stage === 'aftersale' && aftersaleContext"
      :item="item"
      :context="aftersaleContext"
      :before-submit="guardAftersaleClassification"
      @closed="aftersaleClosed"
      @completed="aftersaleCompleted"
    />
  </template>
  <a-result v-else title="该办理事项已关闭或无权访问"><template #extra><a-button @click="router.push('/tickets')">返回工作台</a-button></template></a-result>
</template>
