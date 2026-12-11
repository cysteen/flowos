<script setup lang="ts">
import { computed, nextTick, provide, ref, watch } from 'vue';
import { Modal } from 'ant-design-vue';
import { useRouter } from 'vue-router';
import { CloseOutlined, RightOutlined } from '@ant-design/icons-vue';
import type { CreateTicketPrefill } from '@/views/tickets/types/ticket';
import { BUSINESS_TYPES, PRODUCT_CATEGORIES } from '@/views/tickets/types/createTicket';
import { useCreateTicketForm } from '@/views/tickets/composables/useCreateTicketForm';
import type { AftersaleContext } from '@/views/tickets/composables/opActions';
import { copy, workInput, workPath, CREATE_WORK_LABELS, type CreateWorkItem } from '../../types/createWork';
import { useProblemTagsStore } from '@/stores/problemTags';
import { useUserStore } from '@/stores/user';
import { useWorkspaceTabsStore } from '@/stores/workspaceTabs';
import CreateTicketPartCard from '../create-ticket/CreateTicketPartCard.vue';
import FormSelect from '../create-ticket/FormSelect.vue';
import {
  classificationInputSignature,
  resolveUnifiedCreateClassification,
  type UnifiedClassificationInput,
} from './unifiedCreateClassification';

const props = defineProps<{ item: CreateWorkItem }>();
const emit = defineEmits<{
  next: [payload: { branch: 'ticket' | 'aftersale'; ticketPrefill: CreateTicketPrefill; aftersaleContext: AftersaleContext }];
}>();
const item = props.item;
const restoring = ref(true);
const supportsUnifiedCreate = item.context.action === 'create';
const classificationRequired = supportsUnifiedCreate;

const router = useRouter();
const tabs = useWorkspaceTabsStore();
const userStore = useUserStore();
const problemTags = useProblemTagsStore();

const prefill: CreateTicketPrefill | null = item.context.prefill ?? (item.context.scene === 'xiaozhi' ? { xiaozhiScene: true } : null);
const ctx = useCreateTicketForm(() => prefill, { twoLevelProblem: true, preserveSourceFields: false });
const {
  form,
  errors,
  problemL1Options,
  productProblemTree,
  productNameOptions,
  onProductNameChange,
  applyPrefill,
  applyDraft,
} = ctx;

provide('create-ticket-select-popup-class', 'uc-select-dropdown');

if (prefill) {
  applyPrefill(prefill);
}

/* ---------------- 问题分类：支持逐级选择，也支持从任一级直接反带完整路径 ---------------- */

// 同步执行：要赶在表单内部「分类回落首项」的监听之前把下级清掉
watch(() => form.productName, () => { if (!restoring.value) form.problemL1 = ''; }, { flush: 'sync' });
watch(() => form.problemL1, () => { if (!restoring.value) form.problemL2 = ''; }, { flush: 'sync' });
watch(() => form.problemL2, () => { if (!restoring.value) form.problemL3 = ''; }, { flush: 'sync' });

const PROBLEM_PATH_SEPARATOR = '\u001f';
type ProblemPathOption = { value: string; label: string; l1: string; l2: string; l3?: string; disabled?: boolean };

function problemPathValue(...parts: string[]) {
  return parts.join(PROBLEM_PATH_SEPARATOR);
}

const allL2Paths = computed<ProblemPathOption[]>(() => Object.entries(productProblemTree.value).flatMap(([l1, l2Map]) =>
  Object.keys(l2Map).map((l2) => ({ value: problemPathValue(l1, l2), label: l2, l1, l2 })),
));
const l2PathOptions = computed(() => {
  const rows = form.problemL1 ? allL2Paths.value.filter((row) => row.l1 === form.problemL1) : allL2Paths.value;
  const options = rows.map((row) => ({ ...row, label: form.problemL1 ? row.l2 : `${row.l1} / ${row.l2}` }));
  const value = problemPathValue(form.problemL1, form.problemL2);
  return form.problemL1 && form.problemL2 && !options.some((row) => row.value === value)
    ? [{ value, label: form.problemL2, l1: form.problemL1, l2: form.problemL2, disabled: true }, ...options] : options;
});
const allL3Paths = computed<ProblemPathOption[]>(() => Object.entries(productProblemTree.value).flatMap(([l1, l2Map]) =>
  Object.entries(l2Map).flatMap(([l2, l3s]) => l3s.filter(Boolean).map((l3) => ({
    value: problemPathValue(l1, l2, l3), label: l3, l1, l2, l3,
  }))),
));
const l3PathOptions = computed(() => {
  const rows = allL3Paths.value.filter((row) => {
    if (form.problemL1 && row.l1 !== form.problemL1) return false;
    if (form.problemL2 && row.l2 !== form.problemL2) return false;
    return true;
  });
  const options = rows.map((row) => ({
    ...row,
    label: form.problemL1 && form.problemL2
      ? row.l3!
      : form.problemL1 ? `${row.l2} / ${row.l3}` : `${row.l1} / ${row.l2} / ${row.l3}`,
  }));
  const value = problemPathValue(form.problemL1, form.problemL2, form.problemL3);
  return form.problemL1 && form.problemL2 && form.problemL3 && !options.some((row) => row.value === value)
    ? [{ value, label: form.problemL3, l1: form.problemL1, l2: form.problemL2, l3: form.problemL3, disabled: true }, ...options] : options;
});

const problemL2Path = computed<string | undefined>({
  get: () => form.problemL1 && form.problemL2 ? problemPathValue(form.problemL1, form.problemL2) : undefined,
  set: (value) => {
    const row = allL2Paths.value.find((item) => item.value === value);
    if (!row) { form.problemL2 = ''; return; }
    form.problemL1 = row.l1;
    form.problemL2 = row.l2;
  },
});
const problemL3Path = computed<string | undefined>({
  get: () => form.problemL1 && form.problemL2 && form.problemL3
    ? problemPathValue(form.problemL1, form.problemL2, form.problemL3)
    : undefined,
  set: (value) => {
    const row = allL3Paths.value.find((item) => item.value === value);
    if (!row) { form.problemL3 = ''; return; }
    form.problemL1 = row.l1;
    form.problemL2 = row.l2;
    form.problemL3 = row.l3 ?? '';
  },
});

const exactL3Options = computed(() => form.problemL1 && form.problemL2
  ? (productProblemTree.value[form.problemL1]?.[form.problemL2] ?? []).filter(Boolean)
  : []);
/** 选到二级后，该路径有没有三级（无线音乐类分类只到二级） */
const hasL3 = computed(() => exactL3Options.value.length > 0);

/* ---------------- 统一建单分流：本页只收集公共信息和完整问题分类 ---------------- */

const classificationInput = computed<UnifiedClassificationInput>(() => ({
  businessType: form.businessType,
  productCategory: form.productCategory,
  productName: form.productName,
  problemL1: form.problemL1,
  problemL2: form.problemL2,
  problemL3: form.problemL3,
  requiresL3: hasL3.value,
}));
const classificationSignature = computed(() => classificationInputSignature(classificationInput.value));
const classificationResolution = computed(() => resolveUnifiedCreateClassification(problemTags.enabledRows, classificationInput.value));
const canContinue = computed(() => classificationRequired
  && item.status !== 'complete'
  && !!form.businessType && !!form.productCategory && !!form.productName && !!form.problemL1 && !!form.problemL2
  && (!hasL3.value || !!form.problemL3));

function invalidateClassification() {
  if (!classificationRequired || item.classification?.status !== 'confirmed') return;
  item.classification = {
    status: 'editing', signature: classificationSignature.value,
    previousBranch: item.classification.branch,
  };
  item.aftersaleOpen = false;
}

watch(classificationSignature, (signature) => {
  if (restoring.value || !classificationRequired || item.classification?.status !== 'confirmed'
    || item.classification.signature === signature) return;
  invalidateClassification();
});

/* ---------------- 下游页面预填 ---------------- */
const aftersaleContext = computed<AftersaleContext>(() => {
  return {
    isComplaint: true,
    customerName: '', customerPhone: '', region: '', address: '',
    productCategory: form.productCategory || '',
    productName: form.productName || '',
    sn: '', fault: '', faultAttachments: [],
  };
});
const customerCreatePrefill = computed<CreateTicketPrefill>(() => ({
  routedFromUnified: true,
  businessType: form.businessType,
  productCategory: form.productCategory,
  product: form.productName,
  problemL1: form.problemL1,
  problemL2: form.problemL2,
  problemL3: form.problemL3,
  ...(item.context.scene === 'xiaozhi' ? { xiaozhiScene: true } : {}),
}));
function confirmDialog(title: string, content: string) {
  return new Promise<boolean>((resolve) => Modal.confirm({
    title, content, okText: '确认切换', cancelText: '取消',
    onOk: () => resolve(true), onCancel: () => resolve(false),
  }));
}

function clearAftersaleBranchFields() {
  item.aftersaleForm = undefined;
  item.aftersalePrefill = undefined;
  item.aftersaleDismissed = undefined;
  item.aftersaleOpen = false;
}

async function onNext() {
  if (!classificationRequired || item.status === 'complete' || item.status === 'submitting') return;
  item.error = undefined;
  const resolution = classificationResolution.value;
  if (!resolution.ok) { item.error = resolution.message; return; }
  const previous = item.classification?.status === 'confirmed'
    ? item.classification.branch
    : item.classification?.previousBranch;
  if (previous && previous !== resolution.branch) {
    const target = resolution.branch === 'aftersale' ? '售后工单' : '客服工单';
    const accepted = await confirmDialog('确认切换建单类型', `修改后的问题分类将进入${target}建单页面，另一建单页面中未提交的内容不会带入。是否继续？`);
    if (!accepted) return;
  }
  if (resolution.branch === 'ticket' && previous !== 'ticket') clearAftersaleBranchFields();
  item.classification = {
    status: 'confirmed', signature: resolution.signature, branch: resolution.branch,
    configKey: resolution.configKey, configVersion: resolution.configVersion,
  };
  item.surface = resolution.branch;
  item.error = undefined;
  emit('next', {
    branch: resolution.branch,
    ticketPrefill: customerCreatePrefill.value,
    aftersaleContext: aftersaleContext.value,
  });
}

function onCancel() { void tabs.close(workPath(item.id)); }
function returnToSource() {
  const sourceNo = item.context.source?.no;
  if (!sourceNo) return;
  void router.push(`/tickets/${encodeURIComponent(sourceNo)}`);
}
const savedForm = item.form ? copy(item.form) : null;
if (savedForm) applyDraft(savedForm);
void nextTick(() => {
  item.form = copy(form) as unknown as Record<string, unknown>;
  if (classificationRequired && !item.classification) {
    item.classification = {
      status: 'editing', signature: classificationSignature.value,
      previousBranch: item.surface === 'aftersale' && !!item.aftersaleForm ? 'aftersale' : undefined,
    };
  }
  if (!item.savedInput) item.savedInput = workInput(item);
  restoring.value = false;
});
watch(form, () => { if (!restoring.value) item.form = copy(form) as unknown as Record<string, unknown>; }, { deep: true, flush: 'sync' });

</script>

<template>
  <div class="uc-page">
    <header class="uc-header">
      <button type="button" class="uc-back" @click="onCancel">‹ 返回</button>
      <div class="uc-heading-line">
        <strong class="uc-page-title">{{ item.context.scene === 'xiaozhi' ? '小智工单登记' : '统一建单' }}</strong>
        <div class="uc-heading-meta">
          <span class="uc-meta-divider" aria-hidden="true">|</span>
          <span class="uc-creator"><span class="uc-meta-label">建单人</span><span class="uc-creator-name" :title="userStore.name">{{ userStore.name }}</span></span>
          <span class="uc-meta-divider" aria-hidden="true">|</span>
          <span class="uc-heading-scene">{{ CREATE_WORK_LABELS[item.context.action] }}</span>
        </div>
      </div>
    </header>
    <a-alert
      v-if="!supportsUnifiedCreate"
      type="warning"
      show-icon
      message="该操作已恢复为原工单内独立办理，请返回原工单继续。"
    >
      <template v-if="item.context.source?.no" #action>
        <a-button type="primary" size="small" @click="returnToSource">返回原工单继续办理</a-button>
      </template>
    </a-alert>
    <a-alert v-if="item.status === 'complete' && item.resultNo" type="success" :message="`工单 ${item.resultNo} 已创建`">
      <template #action><a-button type="link" @click="router.push(`/tickets/${item.resultNo}`)">打开工单</a-button></template>
    </a-alert>
    <a-alert v-if="item.error" :message="item.error" type="error" show-icon />
    <div v-if="supportsUnifiedCreate" class="uc-body">
      <CreateTicketPartCard title="业务、产品与问题分类">
        <div class="row-3">
          <div class="inline-field">
            <label class="inline-label xl"><span class="req">*</span>业务类型</label>
            <FormSelect
              v-model:value="form.businessType"
              class="inline-control field-control"
              :status="errors.businessType ? 'error' : ''"
              :options="BUSINESS_TYPES.map((v) => ({ value: v, label: v }))"
            />
          </div>
          <div class="inline-field">
            <label class="inline-label xl"><span class="req">*</span>产品分类</label>
            <FormSelect
              v-model:value="form.productCategory"
              class="inline-control field-control"
              :status="errors.productCategory ? 'error' : ''"
              :options="[...new Set([...(form.productCategory ? [form.productCategory] : []), ...PRODUCT_CATEGORIES])].map((v) => ({ value: v, label: v }))"
            />
          </div>
          <div class="inline-field">
            <label class="inline-label xl"><span class="req">*</span>产品名称</label>
            <FormSelect
              :key="form.productCategory"
              v-model:value="form.productName"
              class="inline-control field-control"
              :status="errors.productName ? 'error' : ''"
              :disabled="!productNameOptions.length"
              :placeholder="productNameOptions.length ? '请选择' : '请先选分类'"
              :options="productNameOptions.map((v) => ({ value: v, label: v }))"
              @change="onProductNameChange"
            />
          </div>
        </div>

        <div class="row-3">
          <div class="inline-field">
            <label class="inline-label xl"><span class="req">*</span>问题一类</label>
            <FormSelect
              v-model:value="form.problemL1"
              class="inline-control field-control"
              :disabled="!form.productName"
              :status="errors.problemL1 ? 'error' : ''"
              :placeholder="form.productName ? '请选择' : '请先选产品'"
              :options="problemL1Options.map((v) => ({ value: v, label: v }))"
            />
          </div>
          <div class="inline-field">
            <label class="inline-label xl"><span class="req">*</span>问题二类</label>
            <FormSelect
              v-model:value="problemL2Path"
              class="inline-control field-control"
              :disabled="!form.productName || !l2PathOptions.length"
              :status="errors.problemL2 ? 'error' : ''"
              :placeholder="form.problemL1 ? '请选择' : '可直接选择二级'"
              :options="l2PathOptions.map(({ value, label, disabled }) => ({ value, label, disabled }))"
            />
          </div>
          <div class="inline-field">
            <label class="inline-label xl"><span v-if="hasL3 || !form.problemL2" class="req">*</span>问题三类</label>
            <FormSelect
              v-model:value="problemL3Path"
              class="inline-control field-control"
              :disabled="!form.productName || !l3PathOptions.length"
              :status="errors.problemL3 ? 'error' : ''"
              :placeholder="form.problemL2 ? '请选择' : '可直接选择三级'"
              :options="l3PathOptions.map(({ value, label, disabled }) => ({ value, label, disabled }))"
            />
          </div>
        </div>

      </CreateTicketPartCard>

    </div>

    <div v-if="supportsUnifiedCreate" class="uc-footer-wrap">
      <div class="uc-footer">
        <div class="footer-btns">
          <button type="button" class="uc-action" @click="onCancel">
            <CloseOutlined />
            <span>取消</span>
          </button>
          <button type="button" class="uc-action is-process" :disabled="!canContinue" @click="onNext">
            <span>下一步</span>
            <RightOutlined />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style src="./unified-create.css"></style>

<style scoped>
.uc-text-count { color: #6b7280; font-size: 12px; line-height: 20px; text-align: right; }
.uc-text-count.is-over-limit { color: #ff4d4f; }
.uc-page-title { min-width: 0; overflow: hidden; color: #111827; font-size: 14px; line-height: 32px; text-overflow: ellipsis; white-space: nowrap; }
</style>
