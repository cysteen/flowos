<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { message } from 'ant-design-vue';
import { useTicketDraftStore } from '@/stores/ticketDrafts';
import { useUserStore } from '@/stores/user';
import { useDispatchStore } from '@/stores/dispatch';
import { directToInitiator } from '@/views/tickets/composables/dispatchUi';
import {
  SearchOutlined,
  PlusOutlined,
  CloseOutlined,
  WarningOutlined,
  UserAddOutlined,
  FileAddOutlined,
  SwapOutlined,
  ReloadOutlined,
  ArrowUpOutlined,
} from '@ant-design/icons-vue';
import type { Ticket, CreateTicketPrefill, Priority } from '@/views/tickets/types/ticket';
import { isTicketClosed } from '@/views/tickets/types/ticket';
import type { CreateFormTicketType } from '@/views/tickets/types/createTicket';
import {
  BUSINESS_TYPES,
  CREATE_TICKET_TYPES,
  PRODUCT_CATEGORIES,
  PRIORITY_OPTIONS,
  ticketSourceOptionsForRole,
  COMPLAINT_TYPE_OPTIONS,
  BUSINESS_LINE_OPTIONS,
  PRODUCT_LINES_BY_BUSINESS_LINE,
  complaintPlatformsBySource,
  PRIOR_FEEDBACK_OPTIONS,
  SERVICE_REVIEW_OPTIONS,
  CUSTOM_PLATFORM_OPTION,
  formatCustomerSubline,
  maskPhone,
} from '@/views/tickets/types/createTicket';
import {
  CREATE_COMPLAINT_L1_OPTIONS,
  CREATE_COMPLAINT_L2_MAP,
  SERVICE_COMPLAINT_CATEGORY_OPTIONS,
} from '@/views/tickets/types/complaintCreateCategory';
import { useCreateTicketForm } from '@/views/tickets/composables/useCreateTicketForm';
import { ESCALATE_COMPLAINT_SOURCES, ESCALATE_EXTERNAL_SOURCES } from '@/views/tickets/composables/complaintEscalation';
import OpTextareaAttach from '@/views/tickets/components/operation/shared/OpTextareaAttach.vue';
import { TICKETS } from '@/mock/tickets';
import CreateTicketPartCard from './create-ticket/CreateTicketPartCard.vue';
import CustomerInfoModal from './create-ticket/CustomerInfoModal.vue';
import FormSelect from './create-ticket/FormSelect.vue';
import FlashInfoPart from './create-ticket/FlashInfoPart.vue';
import XiaozhiInfoPart from './create-ticket/XiaozhiInfoPart.vue';
import RefundInfoPart from './create-ticket/RefundInfoPart.vue';
import { XIAOZHI_MARK_LABEL, XIAOZHI_TIP, XIAOZHI_TOAST } from '@/views/tickets/types/xiaozhi';
import { useRouter } from 'vue-router';
import type { UnifiedClassificationInput } from './unified-create/unifiedCreateClassification';

const props = defineProps<{
  open: boolean;
  prefill?: CreateTicketPrefill | null;
  /** 从草稿箱「继续编辑」时传入草稿 id，提交/再次存草稿按此回写 */
  draftId?: string | null;
  /**
   * 原工单派生动作由外层提交服务统一落库。
   * 传入时，本弹窗只负责表单、校验和构建目标工单，不再自行派单或写入工单库。
   */
  submitHandler?: (ticket: Ticket, processAfter: boolean) => void | Promise<void>;
  /** 统一建单分流进入客服建单页时，提交前复核当前分类仍属于客服工单。 */
  beforeSubmit?: (classification: UnifiedClassificationInput) => void | Promise<void>;
}>();

const draftStore = useTicketDraftStore();
const userStore = useUserStore();
const activeDraftId = ref<string | null>(null);
/** 从草稿恢复时小智身份只认草稿记录的标识，不看上一次打开遗留的预填；null ＝ 不是草稿，照预填 */
const restoredDraftScene = ref<'xiaozhi' | 'general' | null>(null);
const XIAOZHI_DRAFT_PREFILL: CreateTicketPrefill = { xiaozhiScene: true };

const emit = defineEmits<{
  'update:open': [v: boolean];
  created: [t: Ticket, processAfter?: boolean];
}>();

const {
  form,
  submitting,
  customerModalOpen,
  editingCustomer,
  customerSearchOpen,
  customerSearchHits,
  customerSearchTooMany,
  errors,
  problemL1Options,
  problemL2Options,
  problemL3Options,
  productNameOptions,
  showTypePart,
  typePartSubtitle,
  hidesDeviceSn,
  showChannelComplaintFields,
  showServiceComplaintCategory,
  reset,
  applyPrefill,
  applyDraft,
  onTitleInput,
  onProductCategoryChange,
  onProductNameChange,
  onProblemL1Change,
  onProblemL2Change,
  searchCustomer,
  onCustomerQueryInput,
  closeCustomerSearch,
  selectCustomer,
  clearCustomer,
  openCreateCustomer,
  openEditCustomer,
  saveCustomer,
  validate,
  buildTicket,
  syncTitle,
  isFlashType,
  flashErrors,
  flashPhoneError,
  flashBlock,
  submitFlash,
  isXiaozhiType,
  xiaozhiErrors,
  submitXiaozhi,
  applyXiaozhiFrontlineDefault,
  isRefundType,
  refundErrors,
  submitRefund,
} = useCreateTicketForm(() => {
  if (restoredDraftScene.value === 'xiaozhi') return XIAOZHI_DRAFT_PREFILL;
  return restoredDraftScene.value === 'general' ? null : props.prefill;
});

const router = useRouter();

/** 小智单勾「升级 TPD」时主按钮文案（一·补 B27） */
const createPrimaryLabel = computed(() =>
  (isXiaozhiType.value && form.xiaozhi.escalateTpd ? '创建并流转TPD' : '创建'),
);

/** 在途单号链接：新页签打开该单（PRD §2.4） */
function ticketHref(no: string): string {
  return router.resolve(`/tickets/${no}`).href;
}

/**
 * 疑似重复工单：工单库里同客户手机号、同产品名称、未到终态的单（发起本次建单的原单除外）。
 * 客户或产品未选时不判。
 */
const duplicateTickets = computed<Ticket[]>(() => {
  const phone = (form.customer?.phone ?? '').replace(/\s/g, '');
  const product = form.productName;
  if (!phone || !product) return [];
  const parentNo = props.prefill?.parentNo;
  return TICKETS.filter((t) => t.no !== parentNo
    && (t.customerPhone ?? '').replace(/\s/g, '') === phone
    && t.product === product
    && !t.archived
    && !isTicketClosed(t.nodeStatus));
});

/**
 * 「+ 新建客户」的联系方式预填：搜索只按联系方式，故搜索框里的原始输入必是一条联系方式。
 * 选中客户后搜索框会被改写成「姓名 · 号码」，带 ` · ` 的不是原始输入，不预填。
 */
const newCustomerPrefill = computed(() => {
  const q = form.customerQuery.trim();
  return q && !q.includes(' · ') ? q : '';
});

const isChildMode = computed(() => props.prefill?.mode === 'child');
const isReopenMode = computed(() => props.prefill?.mode === 'reopen');
/** 升级投诉 / 升级外投：本弹窗即新建投诉单 / 外投单，已知字段预填，提交即建新单 + 原单改状态 + 双向关联 */
const isEscalateMode = computed(() => props.prefill?.mode === 'escalate');
const isEscalateExternal = computed(() => isEscalateMode.value && props.prefill?.escalateTarget === 'external');
/** 字段标签：升级弹窗按升级口径取名并带冒号，其余入口原样 */
function lb(normal: string, escalate?: string): string {
  return isEscalateMode.value ? `${escalate ?? normal}:` : normal;
}
const modalTitle = computed(() => {
  if (isChildMode.value) return '转单';
  if (isReopenMode.value) return '重新建单';
  if (isEscalateMode.value) return isEscalateExternal.value ? '升级外投 · 新建外投单' : '升级投诉 · 新建投诉单';
  // 小智入口（1130 D3）：标题带标识，与通用「新建工单」区分
  if (isXiaozhiType.value) return `新建工单 · ${XIAOZHI_MARK_LABEL}`;
  return '新建工单';
});
/** 标题左侧图标徽标：规格同 OpActionModal（32px 圆角块 + 配色），按入口取图标 */
const headIcon = computed(() => {
  if (isChildMode.value) return SwapOutlined;
  if (isReopenMode.value) return ReloadOutlined;
  if (isEscalateMode.value) return ArrowUpOutlined;
  return FileAddOutlined;
});
const headTone = computed(() => (isEscalateMode.value ? 'warn' : 'primary'));
const parentMetaLabel = computed(() => {
  if (isReopenMode.value) return '原单';
  if (isEscalateMode.value) return '升级自原单';
  return '关联主单';
});
const showParentInTitle = computed(
  () => (isChildMode.value || isReopenMode.value || isEscalateMode.value) && !!props.prefill?.parentNo,
);

const complaintL2Options = computed(
  () => CREATE_COMPLAINT_L2_MAP[form.complaintL1] ?? [],
);

/**
 * 工单来源可选项按角色收窄：内投 / 外投渠道**仅一线坐席选不到**，二线及以上不受限
 * （《【紧急需求】内投外投渠道可选范围与对客短信抑制-需求说明》§二 规则 A，入口①建单）。
 * 本弹窗同时承载「转单」「重新建单」「升级投诉·新建投诉单」，这些入口一并按同一判据收窄；
 * 原单来源被预填为内投 / 外投时按当前值回显（置灰不可再选）。
 */
const ticketSourceOptions = computed(() => {
  if (isEscalateMode.value) {
    return (isEscalateExternal.value ? ESCALATE_EXTERNAL_SOURCES : ESCALATE_COMPLAINT_SOURCES)
      .map((v) => ({ value: v, label: v }));
  }
  return ticketSourceOptionsForRole(userStore.roleKey, form.ticketSource);
});

/** 产品名称选项：升级带入的原单产品不在当前分类选项里时一并列出，回显原值 */
const productNameSelectOptions = computed(() => {
  const names = isEscalateMode.value && form.productName && !productNameOptions.value.includes(form.productName)
    ? [form.productName, ...productNameOptions.value]
    : productNameOptions.value;
  return names.map((v) => ({ value: v, label: v }));
});

/** 归属产品线：随归属业务线联动，未选业务线时无选项 */
const productLineOptions = computed(
  () => (PRODUCT_LINES_BY_BUSINESS_LINE[form.businessLine] ?? []).map((v) => ({ value: v, label: v })),
);
watch(
  () => form.businessLine,
  () => {
    if (form.productLine && !productLineOptions.value.some((o) => o.value === form.productLine)) form.productLine = '';
  },
);

/** 投诉平台字典随来源切换：外投渠道=外部平台，内投渠道=公司前台/官网监督举报/其他 */
const complaintPlatformOptions = computed(
  () => complaintPlatformsBySource(form.ticketSource).map((v) => ({ value: v, label: v })),
);

/** 平台与编号成对：一个平台对应一个编号，多渠道投诉就加多组 */
function addComplaintPlatform() {
  form.complaintPlatforms.push({ platform: '', complaintNo: '' });
}
function removeComplaintPlatform(i: number) {
  form.complaintPlatforms.splice(i, 1);
  if (!form.complaintPlatforms.length) addComplaintPlatform();
}
/**
 * 来源切换 → 平台字典跟着变，**只清掉在新字典里不存在的平台**。
 * 不能无条件重置：applyPrefill 是"先设来源、后设平台"，watcher 异步触发会把预填的平台/编号冲掉。
 */
watch(
  () => form.ticketSource,
  () => {
    const allowed = complaintPlatformsBySource(form.ticketSource);
    const stillValid = form.complaintPlatforms.every(
      (r) => !r.platform || allowed.includes(r.platform),
    );
    if (!stillValid) form.complaintPlatforms = [{ platform: '', complaintNo: '' }];
  },
);

function onCancel() {
  emit('update:open', false);
}

/** 「创建并处理」选定的工单归属组。多个工单组时由按钮悬停菜单写入，只有一个时直接用那一组 */
const needsOwnerGroupPick = computed(
  () => !isFlashType.value && userStore.groups.length > 1,
);
const ownerGroupForCreate = ref('');
const chosenGroup = ref('');

function applyOwnerGroup(ticket: Ticket, groupName: string) {
  if (!groupName) return;
  const rest = (ticket.groupNames ?? []).filter((name) => name !== groupName);
  ticket.groupNames = [groupName, ...rest];
  const created = ticket.eventTimeline?.[0];
  if (created && !created.what.includes('归属组')) {
    created.what = `${created.what.replace(/。$/, '')}，归属组为「${groupName}」。`;
  }
}

function onCreateAndProcess() {
  if (isFlashType.value || isXiaozhiType.value || isRefundType.value) {
    onCreate(true);
    return;
  }
  if (needsOwnerGroupPick.value) {
    if (!chosenGroup.value) {
      message.warning('请选择本单的归属组');
      return;
    }
    if (!validate()) return;
    ownerGroupForCreate.value = chosenGroup.value;
    chosenGroup.value = '';
    onCreate(true);
    return;
  }
  if (!validate()) return;
  ownerGroupForCreate.value = userStore.groups.length === 1 ? userStore.groups[0] : '';
  onCreate(true);
}

function pickOwnerGroup(name: string) {
  chosenGroup.value = name;
}

/** 刷机单提交：校验与建单都走刷机服务（PRD §2.3 / §2.4），不走 buildTicket */
function onCreateFlash(processAfter: boolean) {
  submitting.value = true;
  const result = submitFlash();
  submitting.value = false;
  if (!result) {
    scrollToFirstFlashError();
    return;
  }
  const { ticket, evaluation } = result;
  emit('created', ticket, processAfter);
  // 按建单后的实际去向出 Toast：首推接口同步报错已转人工的，同样是「已转人工处理」（M87）
  message.success(
    evaluation.route === 'auto' && ticket.nodeStatus === '自动刷机中'
      ? `已创建刷机单 ${ticket.no}，正在自动刷机`
      : `已创建刷机单 ${ticket.no}，已转人工处理`,
  );
  if (activeDraftId.value) { draftStore.remove(activeDraftId.value); activeDraftId.value = null; }
  emit('update:open', false);
  reset();
}

/** 个册退费单提交（1120 PRD §3.2）：校验、建单与按学校派单都走个册退费服务，不走 buildTicket */
function onCreateRefund(processAfter: boolean) {
  submitting.value = true;
  const result = submitRefund();
  submitting.value = false;
  if (!result) {
    scrollToFirstFlashError();
    return;
  }
  emit('created', result.ticket, processAfter);
  message.success(result.message);
  if (activeDraftId.value) { draftStore.remove(activeDraftId.value); activeDraftId.value = null; }
  emit('update:open', false);
  reset();
}

/** 必填提示落在字段下方；首个提示不在可视区时滚过去 */
function scrollToFirstFlashError() {
  requestAnimationFrame(() => {
    const el = document.querySelector('.create-ticket-modal .fi-error, .create-ticket-modal .ri-error, .create-ticket-modal .xz-error, .create-ticket-modal .customer-empty.error, .create-ticket-modal .cust-phone-error, .create-ticket-modal .flash-block-tip');
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
}

/**
 * 小智单提交（1130 小智工单 D5 / D6）。出口只有一枚「创建」，走哪条路看「小智工单信息」卡上的
 * 「升级 TPD」勾选框（一·补 B27）：
 * - 未勾 → 落工单池，小智团队领单处理结案；
 * - 勾上 → 落池留记录后由**系统自动流转**推产研，本单置「已升级产研」、处理人＝系统。
 * 校验与建单都走小智服务（`stores/xiaozhi.ts`），不走 buildTicket。
 */
function onCreateXiaozhi(processAfter = false) {
  submitting.value = true;
  const res = submitXiaozhi();
  submitting.value = false;
  if (!res) {
    scrollToFirstFlashError();
    return;
  }
  const { ticket, degraded, escalated } = res;
  emit('created', ticket, processAfter);
  /**
   * 三句分开（PRD §2）：
   * ① 未勾「升级 TPD」→ 已创建；② 勾上且流转成了 → 已创建并已流转产研；
   * ③ 勾上但产研平台不可用 → **工单已创建、留在工单池**，原样出那句降级提示。
   * ③ 用 warning 不用 success —— 它是「成了一半」，报成功会让人以为已经推给产研了。
   */
  if (degraded) message.warning(XIAOZHI_TIP.rdPlatformDownOnCreate);
  else message.success(
    escalated ? XIAOZHI_TOAST.createdAndEscalated(ticket.no) : XIAOZHI_TOAST.created(ticket.no),
  );
  if (activeDraftId.value) { draftStore.remove(activeDraftId.value); activeDraftId.value = null; }
  emit('update:open', false);
  reset();
}

async function runBeforeSubmit() {
  if (!props.beforeSubmit) return true;
  try {
    await props.beforeSubmit({
      businessType: form.businessType,
      productCategory: form.productCategory,
      productName: form.productName,
      problemL1: form.problemL1,
      problemL2: form.problemL2,
      problemL3: form.problemL3,
      requiresL3: problemL3Options.value.length > 0,
    });
    return true;
  } catch (error) {
    message.warning(error instanceof Error ? error.message : '当前问题分类已变化，请返回分类页重新分流。');
    return false;
  }
}

async function onCreate(processAfter = false) {
  if (!await runBeforeSubmit()) return;
  if (isXiaozhiType.value) {
    onCreateXiaozhi(processAfter);
    return;
  }
  if (isFlashType.value) {
    onCreateFlash(processAfter);
    return;
  }
  if (isRefundType.value) {
    onCreateRefund(processAfter);
    return;
  }
  if (!validate()) return;
  submitting.value = true;
  const ticket = buildTicket();
  if (processAfter) applyOwnerGroup(ticket, ownerGroupForCreate.value);
  ownerGroupForCreate.value = '';
  if (props.submitHandler) {
    try {
      await props.submitHandler(ticket, processAfter);
    } catch (error) {
      submitting.value = false;
      message.error(error instanceof Error ? error.message : '创建失败，已保留当前输入，请重试');
      return;
    }
  } else {
    // 【1215】「创建」进入派单（新单）；「创建并处理」由建单人自行处理，不进入派单。
    // 升级投诉（11.2）：一线发起、客诉专员代客户发起（「创建」）的新投诉单进入派单、按出池规则派出；
    // 自主发起（非一线「创建并处理」，发起人本人处理）直派发起人，计入在途、超出记超额指派并写派单日志
    const selfInitiated = isEscalateMode.value && processAfter && useUserStore().roleKey !== 'agent-l1';
    if (!selfInitiated && (!processAfter || isEscalateMode.value)) {
      // 原处理人「关联单」（4.2）：升级投诉、承接子单（原单已到终态）带原单号；转单不算
      const parentNo = props.prefill?.parentNo;
      const parentRow = parentNo ? TICKETS.find((x) => x.no === parentNo) : undefined;
      const parentDone = !!parentRow && isTicketClosed(parentRow.nodeStatus);
      const relatedNo = isEscalateMode.value || (isChildMode.value && parentDone) ? parentNo : undefined;
      useDispatchStore().dispatchNewTicket(ticket, relatedNo ? { relatedNo } : {});
    }
    // 新单落工单库：打开处理页取得到本单的问题描述与附件（调用方已自行落库的不重复写入）
    if (!TICKETS.some((x) => x.no === ticket.no)) TICKETS.unshift(ticket);
    if (selfInitiated) directToInitiator(TICKETS.find((x) => x.no === ticket.no) ?? ticket);
  }
  emit('created', ticket, processAfter);
  let msg = `工单 ${ticket.no} 已创建${processAfter ? '，进入处理页' : ''}`;
  if (isChildMode.value) msg = `子工单 ${ticket.no} 已创建${processAfter ? '，进入处理页' : ''}`;
  else if (isReopenMode.value) msg = `重新建单 ${ticket.no} 已创建${processAfter ? '，进入处理页' : ''}`;
  else if (isEscalateMode.value) msg = `${isEscalateExternal.value ? '外投单' : '投诉单'} ${ticket.no} 已创建，已与原单双向关联`;
  message.success(msg);
  // 由草稿提交 → 从草稿箱移除
  if (activeDraftId.value) { draftStore.remove(activeDraftId.value); activeDraftId.value = null; }
  submitting.value = false;
  emit('update:open', false);
  reset();
}

function onDraft() {
  // 原工单派生动作的草稿必须连同动作、原单快照和幂等事项一起恢复。
  // 当前草稿模型只保存表单，因此受控提交场景禁止保存，避免恢复后退化成普通新建。
  if (props.submitHandler) return;
  const id = activeDraftId.value || 'draft-' + Date.now();
  activeDraftId.value = id;
  const saved = draftStore.save({
    id,
    // 刷机单标题已随产品与问题分类同步为「刷机 · …」（1013 A3）
    title: form.title || '未命名草稿',
    typeLabel: form.ticketType || '工单',
    customerName: form.customer?.name || '未选择客户',
    savedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
    form: JSON.parse(JSON.stringify(form)),
    ...(isXiaozhiType.value ? { xiaozhiScene: true } : {}),
  });
  if (!saved) { message.error('草稿保存失败，已保留输入，请重试'); return; }
  message.success('已存草稿，可在工作台「草稿箱」继续编辑');
  emit('update:open', false);
}

function toggleReporter() {
  form.showReporter = !form.showReporter;
}

watch(
  () => props.open,
  (v) => {
    if (!v) return;
    chosenGroup.value = '';
    const draft = props.draftId ? draftStore.get(props.draftId) : null;
    restoredDraftScene.value = draft ? (draft.xiaozhiScene ? 'xiaozhi' : 'general') : null;
    if (draft) {
      // 从草稿箱继续编辑：恢复表单快照
      applyDraft(draft.form);
      // 旧草稿里的投诉分类不在建单投诉分类字典里：置空由坐席重选
      if (!(CREATE_COMPLAINT_L1_OPTIONS as readonly string[]).includes(form.complaintL1)) {
        form.complaintL1 = '';
        form.complaintL2 = '';
      }
      // 服务投诉分类：草稿不满足淘云服务投诉条件或取值不在字典内即置空
      if (!showServiceComplaintCategory.value
        || !(SERVICE_COMPLAINT_CATEGORY_OPTIONS as readonly string[]).includes(form.serviceComplaintCategory ?? '')) {
        form.serviceComplaintCategory = '';
      }
      syncTitle();
      activeDraftId.value = draft.id;
    } else if (props.prefill) {
      applyPrefill(props.prefill);
      activeDraftId.value = null;
    } else {
      reset();
      syncTitle();
      activeDraftId.value = null;
    }
    void nextTick(() => {
      if (isXiaozhiType.value && !draft) applyXiaozhiFrontlineDefault(true);
    });
  },
);

/** 投诉一类变更 → 二类联动；二类原本为空（原单旧分类被置空）时保持为空，由坐席选 */
watch(
  () => form.complaintL1,
  () => {
    const opts = CREATE_COMPLAINT_L2_MAP[form.complaintL1] ?? [];
    if (!opts.includes(form.complaintL2)) form.complaintL2 = form.complaintL2 ? (opts[0] ?? '') : '';
  },
);

/**
 * 优先级 → 工单类型联动（**单向**）。
 *
 * 口径：紧急 / 重要的必然是投诉；**反之不成立——投诉单四档优先级都可以有**。
 * 见《【紧急需求】建单优先级与工单类型联动-需求说明》。
 */
const HIGH_PRIORITIES: Priority[] = ['P0', 'P1'];
const LOW_PRIORITIES: Priority[] = ['P2', 'P3'];
const RULED_TYPES: CreateFormTicketType[] = ['投诉', '建议', '商机', '咨询'];

/** 该工单类型允许的优先级；null = 不限（投诉单） */
function prioritiesFor(type: CreateFormTicketType | ''): Priority[] | null {
  if (!type || type === '投诉' || !RULED_TYPES.includes(type)) return null;
  return LOW_PRIORITIES;
}

/** 该优先级允许的工单类型；空值不参与约束，必填由 validate() 兜 */
function typesFor(priority: Priority | ''): CreateFormTicketType[] {
  if (!priority) return [...CREATE_TICKET_TYPES];
  return HIGH_PRIORITIES.includes(priority)
    ? ['投诉']
    : [...CREATE_TICKET_TYPES];
}

const ticketTypeOptions = computed(() =>
  typesFor(form.priority).map((v) => ({ value: v, label: v })),
);

const priorityOptions = computed(() => {
  const allowed = prioritiesFor(form.ticketType);
  // 选项顺序沿用 PRIORITY_OPTIONS（P3→P0 倒序），过滤不重排
  return PRIORITY_OPTIONS.filter((p) => !allowed || allowed.includes(p.value))
    .map((p) => ({ value: p.value, label: p.label }));
});

/*
 * 两个 watch 互为对方兜底，但不会来回打架：各自只在**对方取值已非法**时才写，
 * 改完一次后另一边即合法，第二轮不再触发。
 */
watch(
  () => form.priority,
  () => {
    if (!form.priority || !form.ticketType) return;
    const types = typesFor(form.priority);
    if (!types.includes(form.ticketType)) form.ticketType = types[0];
  },
);

watch(
  () => form.ticketType,
  () => {
    if (!form.priority || !form.ticketType) return;
    const allowed = prioritiesFor(form.ticketType);
    if (allowed && !allowed.includes(form.priority)) {
      // 落到可选范围内的首项：选项是 P3→P0 倒序，首项即该档最低优先级
      form.priority = priorityOptions.value[0]?.value ?? allowed[allowed.length - 1];
    }
  },
);
</script>

<template>
  <a-modal
    :open="open"
    :width="isEscalateMode ? 640 : 800"
    :footer="null"
    :closable="false"
    class="create-ticket-modal"
    destroy-on-close
    @cancel="onCancel"
  >
    <div class="modal-header" :class="{ 'is-escalate': isEscalateMode }">
      <div v-if="isEscalateMode" class="cw-header">
        <span class="cw-header__title">{{ modalTitle }}</span>
        <span class="cw-header__source">升级自原单<a
          class="cw-header__no"
          :href="ticketHref(prefill?.parentNo ?? '')"
          target="_blank"
          rel="noopener"
        >{{ prefill?.parentNo }}</a><span class="cw-header__subject">{{ prefill?.parentTitle }}</span></span>
      </div>
      <div v-else class="modal-title-row">
        <span class="modal-icon" :class="`tone-${headTone}`"><component :is="headIcon" /></span>
        <span class="modal-title">{{ modalTitle }}</span>
        <template v-if="showParentInTitle">
          <span class="title-sep">·</span>
          <span class="title-parent" :class="{ reopen: isReopenMode, escalate: isEscalateMode }">
            <span class="tp-label">{{ parentMetaLabel }}</span>
            <span class="tp-no">{{ prefill?.parentNo }}</span>
            <span v-if="prefill?.parentTitle" class="tp-title">{{ prefill.parentTitle }}</span>
          </span>
        </template>
      </div>
      <CloseOutlined class="modal-close" @click="onCancel" />
    </div>

    <div class="modal-body" :class="{ 'is-escalate': isEscalateMode }">
      <!-- ① 工单基础（对齐 .pen yTou1 / m8cXVW）
           优先级排在工单类型之前：P0/P1 选定后类型只出「投诉」，先后顺序即联动顺序 -->
      <CreateTicketPartCard title="工单基础">
        <div class="row-3" :class="{ 'basic-row': !isEscalateMode }">
          <div class="inline-field basic-field">
            <label class="inline-label xl"><span class="req">*</span>{{ lb('业务类型') }}</label>
            <FormSelect
              v-model:value="form.businessType"
              class="inline-control field-control"
              size="middle"
              :disabled="isFlashType || isXiaozhiType || isRefundType || isEscalateMode"
              :status="errors.businessType ? 'error' : ''"
              :options="BUSINESS_TYPES.map((v) => ({ value: v, label: v }))"
            />
          </div>
          <div v-if="!isEscalateMode" class="inline-field basic-field">
            <label class="inline-label xl"><span class="req">*</span>优先级</label>
            <FormSelect
              v-model:value="form.priority"
              class="inline-control field-control"
              size="middle"
              allow-clear
              :status="errors.priority ? 'error' : ''"
              :options="priorityOptions"
            />
          </div>
          <div class="inline-field basic-field">
            <label class="inline-label xl"><span class="req">*</span>{{ lb('工单类型') }}</label>
            <FormSelect
              v-model:value="form.ticketType"
              class="inline-control field-control"
              size="middle"
              allow-clear
              :disabled="isFlashType || isXiaozhiType || isRefundType || isEscalateMode"
              :status="errors.ticketType ? 'error' : ''"
              :options="ticketTypeOptions"
            />
          </div>
          <div class="inline-field basic-field">
            <label class="inline-label xl"><span class="req">*</span>{{ lb('工单来源') }}</label>
            <FormSelect
              v-model:value="form.ticketSource"
              class="inline-control field-control"
              size="middle"
              :disabled="isXiaozhiType"
              :options="ticketSourceOptions"
            />
          </div>
        </div>
      </CreateTicketPartCard>

      <!-- ② 客户信息（对齐 .pen tvmVK / i67UL） -->
      <CreateTicketPartCard title="客户信息">
        <div class="customer-body">
          <label v-if="isEscalateMode" class="inline-label xl"><span class="req">*</span>客户:</label>
          <div class="customer-toolbar">
            <div class="search-wrap">
              <div class="search-box" @keyup.enter="searchCustomer">
                <SearchOutlined v-if="!isEscalateMode" :style="{ color: '#9CA3AF', fontSize: '15px' }" />
                <input
                  v-model="form.customerQuery"
                  class="search-input"
                  placeholder="请输入客户联系方式进行搜索"
                  @input="onCustomerQueryInput"
                />
              </div>
              <!-- 搜索下拉：手机号脱敏展示，选中后才在客户卡里给完整号码 -->
              <div v-if="customerSearchOpen" class="search-drop">
                <button
                  v-for="c in customerSearchHits"
                  :key="c.id"
                  type="button"
                  class="drop-item"
                  @click="selectCustomer(c)"
                >
                  <span class="drop-name">{{ c.name }}</span>
                  <span v-if="c.vip" class="vip-tag sm">VIP</span>
                  <span class="drop-phone">{{ maskPhone(c.phone) }}</span>
                  <span class="drop-meta">{{ [c.customerType, c.region].filter(Boolean).join(' · ') }}</span>
                </button>
                <div v-if="!customerSearchHits.length" class="drop-empty">
                  未找到匹配客户
                  <span class="drop-link" @click="openCreateCustomer">+ 新建客户</span>
                </div>
                <div v-else-if="customerSearchTooMany" class="drop-tip">
                  结果过多，请输入完整联系方式
                </div>
                <div class="drop-close" @click="closeCustomerSearch">收起</div>
              </div>
            </div>
            <button type="button" class="btn-outline" @click="openCreateCustomer">
              <PlusOutlined />
              新建客户
            </button>
            <button type="button" class="btn-outline" @click="toggleReporter">
              <UserAddOutlined />
              新增代报人
            </button>
          </div>

          <div v-if="form.showReporter" class="reporter-row">
            <a-input v-model:value="form.reporter.name" placeholder="代报人姓名" />
            <a-input v-model:value="form.reporter.phone" placeholder="代报人手机" />
            <FormSelect
              v-model:value="form.reporter.relation"
              :options="['校园代理', '家属', '同事', '朋友', '其他'].map((v) => ({ value: v, label: v }))"
            />
          </div>

          <div
            v-if="form.customer"
            class="customer-card"
          >
            <div class="cust-avatar">{{ form.customer.name.slice(0, 1) }}</div>
            <div class="cust-info">
              <div class="cust-line1">
                <span class="cust-name">{{ form.customer.name }}</span>
                <span v-if="form.customer.vip" class="vip-tag">VIP</span>
                <span class="cust-phone">{{ form.customer.phone }}</span>
              </div>
              <div class="cust-line2">
                {{ isEscalateMode ? form.customer.customerType : formatCustomerSubline(form.customer, form.businessType) }}
              </div>
            </div>
            <div class="cust-actions">
              <span class="link" @click="openEditCustomer">编辑</span>
              <span class="link" @click="clearCustomer">更换</span>
            </div>
          </div>
          <div v-if="form.customer && isFlashType && flashPhoneError" class="cust-phone-error">
            {{ flashPhoneError }}
          </div>
          <!--
            未绑定空态：撑住高度避免选中客户时布局跳动，并在校验失败时承载报错。
            文案不重复搜索框占位（那句已经在教怎么操作），这里只说状态与后果。
          -->
          <div v-if="!form.customer" class="customer-empty" :class="{ error: errors.customer }">
            {{ errors.customer ? '请先选择客户，未绑定客户不可提交工单' : '未绑定客户 · 客户为建单必填项' }}
          </div>
        </div>
      </CreateTicketPartCard>

      <!--
        ③ 产品问题（对齐 .pen BaY72 / OKN77）。刷机单同样在这里选产品分类 + 产品名称与问题分类（1013 A4 / A5），
        两者命中「支持刷机」∧「专属类型＝刷机」即切到刷机接单表单；设备SN改在「刷机信息」卡填
      -->
      <CreateTicketPartCard title="产品问题">
        <div class="product-body">
          <div class="row-3">
            <div class="inline-field">
              <label class="inline-label xl"><span class="req">*</span>{{ lb('产品分类') }}</label>
              <FormSelect
                v-model:value="form.productCategory"
                class="inline-control field-control"
                size="middle"
                :status="errors.productCategory ? 'error' : ''"
                :options="PRODUCT_CATEGORIES.map((v) => ({ value: v, label: v }))"
                @change="onProductCategoryChange"
              />
            </div>
            <!-- 刷机单不出设备SN（改在「刷机信息」卡填）、建议 / 商机单不采集设备SN：产品名称占满剩下两列，长产品名整段可见 -->
            <div class="inline-field" :class="{ 'span-2': isFlashType || hidesDeviceSn }">
              <label class="inline-label xl"><span class="req">*</span>{{ lb('产品名称') }}</label>
              <FormSelect
                :key="form.productCategory"
                v-model:value="form.productName"
                class="inline-control field-control"
                size="middle"
                :status="errors.productName ? 'error' : ''"
                :disabled="!isEscalateMode && !productNameOptions.length"
                :placeholder="productNameOptions.length ? '请选择' : '请先选分类'"
                :options="productNameSelectOptions"
                @change="onProductNameChange"
              />
            </div>
            <div v-if="!isFlashType && !hidesDeviceSn" class="inline-field">
              <label class="inline-label xl">{{ lb('设备SN') }}</label>
              <a-input
                v-model:value="form.deviceSn"
                class="inline-control field-control"
                size="middle"
                placeholder="请输入设备SN"
              />
            </div>
          </div>

          <div class="row-3">
            <div class="inline-field">
              <label class="inline-label xl"><span class="req">*</span>{{ lb('问题一类', '问题分类一级') }}</label>
              <FormSelect
                v-model:value="form.problemL1"
                class="inline-control field-control"
                size="middle"
                :status="errors.problemL1 ? 'error' : ''"
                :options="problemL1Options.map((v) => ({ value: v, label: v }))"
                @change="onProblemL1Change"
              />
            </div>
            <div class="inline-field">
              <label class="inline-label xl"><span class="req">*</span>{{ lb('问题二类', '问题分类二级') }}</label>
              <FormSelect
                v-model:value="form.problemL2"
                class="inline-control field-control"
                size="middle"
                :status="errors.problemL2 ? 'error' : ''"
                :options="problemL2Options.map((v) => ({ value: v, label: v }))"
                @change="onProblemL2Change"
              />
            </div>
            <div class="inline-field">
              <label class="inline-label xl"><span class="req">*</span>{{ lb('问题三类', '问题分类三级') }}</label>
              <FormSelect
                v-model:value="form.problemL3"
                class="inline-control field-control"
                size="middle"
                :status="errors.problemL3 ? 'error' : ''"
                :options="problemL3Options.map((v) => ({ value: v, label: v }))"
              />
            </div>
            <!-- 升级弹窗：优先级落在产品问题卡（问题分类之后、问题描述之前） -->
            <div v-if="isEscalateMode" class="inline-field">
              <label class="inline-label xl"><span class="req">*</span>{{ lb('优先级') }}</label>
              <FormSelect
                v-model:value="form.priority"
                class="inline-control field-control"
                size="middle"
                :status="errors.priority ? 'error' : ''"
                :options="priorityOptions"
              />
            </div>
          </div>

          <!-- 公共问题描述及附件：整行收尾 -->
          <div class="inline-field desc-field">
            <label class="inline-label xl"><span class="req">*</span>{{ lb('问题描述') }}</label>
            <!-- 带附件文本框：与处理页问题原因、处理结果同一组件；小智单附件亦在此上传，不放在「小智工单信息」卡 -->
            <div class="inline-control field-control desc-attach" :class="{ 'has-error': errors.description }">
              <OpTextareaAttach
                v-model="form.description"
                v-model:attachments="form.descriptionAttachments"
                :min-input-height="60"
                :maxlength="isEscalateMode ? 2000 : undefined"
                :placeholder="isXiaozhiType ? '请描述问题与诉求，可上传截图或文档' : '请描述客户反馈的问题与诉求'"
              />
              <div v-if="isEscalateMode" class="desc-count">{{ form.description.length }}/2000</div>
            </div>
          </div>
        </div>
      </CreateTicketPartCard>

      <!-- ④ 类型专属 -->
      <CreateTicketPartCard
        v-if="showTypePart"
        :title="isEscalateMode ? typePartSubtitle : undefined"
        :subtitle="isEscalateMode ? undefined : typePartSubtitle"
        :body-gap="10"
      >
        <template v-if="form.ticketType === '投诉'">
          <!--
            来源门控（0803）：仅 工单来源=内投渠道 / 外投渠道 时展示投诉渠道台账字段；
            其余来源（热线/IM/小程序）的投诉单不涉及渠道台账，整段不出。
          -->
          <template v-if="showChannelComplaintFields">
            <!-- 投诉平台 + 投诉编号：成对多组，标签与控件同一行 -->
            <div class="cp-group">
              <label v-if="isEscalateMode" class="inline-label xl"><span class="req">*</span>投诉平台/编号:</label>
              <div
                v-for="(row, i) in form.complaintPlatforms"
                :key="`cp-${i}`"
                class="cp-row"
              >
                <template v-if="!isEscalateMode">
                  <label v-if="i === 0" class="inline-label xl">投诉平台/编号</label>
                  <span v-else class="inline-label xl cp-label-spacer" aria-hidden="true" />
                </template>
                <FormSelect
                  v-model:value="row.platform"
                  class="field-control cp-cell"
                  :options="complaintPlatformOptions"
                  :status="isEscalateMode && errors.complaintPlatform && !row.platform ? 'error' : ''"
                  :placeholder="isEscalateMode ? '请选择投诉平台' : '投诉平台'"
                />
                <a-input
                  v-if="row.platform === CUSTOM_PLATFORM_OPTION"
                  v-model:value="row.customPlatform"
                  class="field-control cp-cell"
                  placeholder="填写平台名称"
                />
                <a-input
                  v-model:value="row.complaintNo"
                  class="field-control cp-cell"
                  placeholder="投诉编号，可留空"
                />
                <a-textarea v-model:value="row.complaintContent" class="field-control cp-cell" placeholder="该平台投诉内容" :auto-size="{ minRows: 1, maxRows: 4 }" :status="errors.complaintPlatform ? 'error' : ''" />
                <button
                  v-if="!isEscalateMode || form.complaintPlatforms.length > 1"
                  type="button"
                  class="cp-del"
                  title="移除该组"
                  :disabled="form.complaintPlatforms.length === 1 && !row.platform"
                  @click="removeComplaintPlatform(i)"
                >
                  <CloseOutlined />
                </button>
                <!-- 首行放「添加平台」；后续行用等宽占位，保证平台/编号列对齐 -->
                <button
                  v-if="i === 0"
                  type="button"
                  class="cp-add"
                  @click="addComplaintPlatform"
                >
                  <PlusOutlined />添加平台
                </button>
                <span v-else class="cp-add-spacer" aria-hidden="true" />
              </div>
            </div>
            <div v-if="errors.complaintPlatform" style="color:#ef4444">请逐组选择平台、填写投诉内容；“其他”须填写平台名称，编号可留空。</div>

            <div class="row-3">
              <div class="inline-field">
                <label class="inline-label xl">{{ lb('投诉类型') }}</label>
                <FormSelect
                  v-model:value="form.complaintType"
                  class="inline-control field-control"
                  :status="errors.complaintType ? 'error' : ''"
                  :options="COMPLAINT_TYPE_OPTIONS.map((v) => ({ value: v, label: v }))"
                />
              </div>
              <div class="inline-field">
                <label class="inline-label xl"><span class="req">*</span>{{ lb('归属业务线') }}</label>
                <FormSelect
                  v-model:value="form.businessLine"
                  class="inline-control field-control"
                  :status="errors.businessLine ? 'error' : ''"
                  :options="BUSINESS_LINE_OPTIONS.map((v) => ({ value: v, label: v }))"
                />
              </div>
              <div v-if="isEscalateMode" class="inline-field">
                <label class="inline-label xl"><span class="req">*</span>{{ lb('归属产品线') }}</label>
                <FormSelect
                  v-model:value="form.productLine"
                  class="inline-control field-control"
                  :status="errors.productLine ? 'error' : ''"
                  :options="productLineOptions"
                />
              </div>
              <div v-else class="inline-field">
                <label class="inline-label xl"><span class="req">*</span>前期是否反馈</label>
                <FormSelect
                  v-model:value="form.priorFeedback"
                  class="inline-control field-control"
                  :options="PRIOR_FEEDBACK_OPTIONS.map((v) => ({ value: v, label: v }))"
                />
              </div>
            </div>
          </template>

          <!-- 投诉一类/二类：所有投诉单必填；投诉接收时间仅内投/外投渠道展示（非必填） -->
          <div class="row-3">
            <div class="inline-field">
              <label class="inline-label xl"><span class="req">*</span>{{ lb('投诉一类', '投诉分类一级') }}</label>
              <FormSelect
                v-model:value="form.complaintL1"
                class="inline-control field-control"
                :status="errors.complaintL1 ? 'error' : ''"
                :options="CREATE_COMPLAINT_L1_OPTIONS.map((v) => ({ value: v, label: v }))"
              />
            </div>
            <div class="inline-field">
              <label class="inline-label xl"><span class="req">*</span>{{ lb('投诉二类', '投诉分类二级') }}</label>
              <FormSelect
                v-model:value="form.complaintL2"
                class="inline-control field-control"
                :status="errors.complaintL2 ? 'error' : ''"
                :options="complaintL2Options.map((v) => ({ value: v, label: v }))"
              />
            </div>
            <div v-if="showServiceComplaintCategory" class="inline-field">
              <label class="inline-label xl"><span class="req">*</span>{{ lb('服务投诉分类') }}</label>
              <FormSelect
                v-model:value="form.serviceComplaintCategory"
                class="inline-control field-control"
                :status="errors.serviceComplaintCategory ? 'error' : ''"
                :options="SERVICE_COMPLAINT_CATEGORY_OPTIONS.map((v) => ({ value: v, label: v }))"
              />
            </div>
            <div v-if="showChannelComplaintFields" class="inline-field">
              <label class="inline-label xl">{{ lb('投诉接收时间') }}</label>
              <a-date-picker
                v-model:value="form.complaintReceiveTime"
                class="inline-control field-control"
                :show-time="{ format: 'HH:mm' }"
                format="YYYY-MM-DD HH:mm"
                value-format="YYYY-MM-DD HH:mm"
                placeholder="请选择接收时间"
              />
            </div>
          </div>

          <!-- 升级外投：前期是否反馈单列一行 -->
          <div v-if="isEscalateMode && showChannelComplaintFields" class="row-3">
            <div class="inline-field">
              <label class="inline-label xl"><span class="req">*</span>{{ lb('前期是否反馈') }}</label>
              <FormSelect
                v-model:value="form.priorFeedback"
                class="inline-control field-control"
                :status="errors.priorFeedback ? 'error' : ''"
                :options="PRIOR_FEEDBACK_OPTIONS.map((v) => ({ value: v, label: v }))"
              />
            </div>
          </div>

          <!-- 服务回溯是自由文本、篇幅长，独占整行收尾 -->
          <div v-if="showChannelComplaintFields" class="inline-field review-field">
            <label class="inline-label xl">{{ lb('服务回溯') }}</label>
            <a-textarea
              v-model:value="form.serviceReview"
              placeholder="手动填写回溯说明"
              class="inline-control field-control"
              :auto-size="{ minRows: isEscalateMode ? 3 : 2, maxRows: 6 }"
            />
          </div>
        </template>
      </CreateTicketPartCard>

      <!-- ④′ 刷机专属：「刷机信息」卡（930 教育刷机单 PRD §2.4；1013 A2 识别后切入） -->
      <FlashInfoPart v-if="isFlashType" v-model:info="form.flash" :errors="flashErrors" :customer-region="form.customer?.region" />

      <!-- ④″ 小智专属：「小智工单信息」卡（1130 小智工单 D5 / D27；由小智入口切入） -->
      <XiaozhiInfoPart v-if="isXiaozhiType" v-model:info="form.xiaozhi" :errors="xiaozhiErrors" />

      <!-- ④‴ 个册退费专属：「退费信息」卡（1120 PRD §3.1；产品与问题分类识别后切入） -->
      <RefundInfoPart v-if="isRefundType" v-model:info="form.refund" :errors="refundErrors" :customer-region="form.customer?.region" />

      <!-- ⑤ 工单标题（无分区大标题，对齐 SlSwt）；刷机单隐藏本卡，标题由系统生成（PRD §2.4） -->
      <CreateTicketPartCard v-if="!isFlashType" :compact="!isEscalateMode" :title="isEscalateMode ? '工单标题' : undefined">
        <div class="inline-field">
          <label class="inline-label title-label"><span v-if="isEscalateMode" class="req">*</span>{{ lb('工单标题') }}</label>
          <a-input
            v-model:value="form.title"
            class="inline-control field-control"
            :status="errors.title ? 'error' : ''"
            :placeholder="isXiaozhiType ? '小智 · 产品名称 + 问题三级 + 工单来源' : '产品名称 + 问题三级 + 工单来源'"
            @input="onTitleInput"
          />
        </div>
      </CreateTicketPartCard>

      <!-- 升级弹窗：SLA 预览 -->
      <div v-if="isEscalateMode" class="cw-sla">
        <span class="cw-sla-label">SLA 预览</span>
        <span class="cw-sla-tag">响应 ≤4h · 解决 ≤24h</span>
        <span class="cw-sla-note">按优先级预估，最终以 SLA 策略为准</span>
      </div>
    </div>

    <!-- 刷机单拦截提示：弹窗底栏上方，行内红字（机型不支持 / 同 SN 在途 / 系统繁忙） -->
    <div v-if="isFlashType && flashBlock" class="flash-block-tip" role="alert">
      <template v-if="flashBlock.code === 'A2' && flashBlock.inflightNo">
        该设备已有在途刷机单
        <a
          class="flash-block-link"
          :href="ticketHref(flashBlock.inflightNo)"
          target="_blank"
          rel="noopener"
        >{{ flashBlock.inflightNo }}</a>，请勿重复提交
      </template>
      <template v-else>{{ flashBlock.message }}</template>
    </div>

    <div class="modal-footer" :class="{ 'is-escalate': isEscalateMode }">
      <div
        v-if="!isEscalateMode && !isChildMode && !isFlashType && !isXiaozhiType && (isReopenMode || duplicateTickets.length)"
        class="footer-hint"
      >
        <WarningOutlined :style="{ color: '#F59E0B', fontSize: '13px' }" />
        <span v-if="isReopenMode">新建工单将自动关联原工单，原单状态不变</span>
        <span v-else>
          检测到疑似重复工单 {{ duplicateTickets.length }} 张：<template v-for="(t, i) in duplicateTickets.slice(0, 3)" :key="t.no"
          ><template v-if="i">、</template><a
            class="flash-block-link"
            :href="ticketHref(t.no)"
            target="_blank"
            rel="noopener"
          >{{ t.no }}</a></template><template v-if="duplicateTickets.length > 3"> 等</template>，请确认
        </span>
      </div>
      <div class="footer-btns">
        <button type="button" class="btn-ghost" @click="onCancel">取消</button>
        <button v-if="!isEscalateMode && !submitHandler" type="button" class="btn-ghost" @click="onDraft">存草稿</button>
        <!-- 主操作是「创建」：建完回列表是常态，建完立刻处理是少数场景 -->
        <button type="button" class="btn-primary" :disabled="submitting" @click="onCreate(false)">
          {{ isEscalateMode ? '升级' : createPrimaryLabel }}
        </button>
        <!--
          小智单底栏**只留「取消 / 存草稿 / 创建」三枚**（一·补 B27，**推翻 B11** 的两枚建单按钮）：
          「落池自领」与「直通产研」两条路径（D5）改由「小智工单信息」卡上的「升级 TPD」
          勾选框分叉，故底栏不再有第二枚建单按钮；「创建并处理」本就不给小智单出。
          非小智单照旧三枚，行为未变。
          个册退费单同样不出「创建并处理」，只留「创建」（用户 10-27 拍板）。
        -->
        <!-- 多个工单组：悬停本按钮选择归属组，不再另开弹窗 -->
        <a-popover
          v-if="needsOwnerGroupPick"
          placement="topRight"
          trigger="hover"
          :mouse-enter-delay="0.1"
          :z-index="1300"
          overlay-class-name="owner-group-pop"
        >
          <template #content>
            <p class="og-tip">请选择本单的归属组</p>
            <button
              v-for="name in userStore.groups"
              :key="name"
              type="button"
              class="og-item"
              :class="{ on: chosenGroup === name }"
              :disabled="submitting"
              @click.stop="pickOwnerGroup(name)"
            >
              <span class="og-radio" />
              <span>{{ name }}</span>
            </button>
          </template>
          <button type="button" class="btn-ghost" :disabled="submitting" @click="onCreateAndProcess">创建并处理</button>
        </a-popover>
        <button v-else-if="!isXiaozhiType && !isRefundType && !isEscalateMode" type="button" class="btn-ghost" :disabled="submitting" @click="onCreateAndProcess">
          创建并处理
        </button>
      </div>
    </div>

    <CustomerInfoModal
      :key="form.businessType"
      v-model:open="customerModalOpen"
      :editing="editingCustomer"
      :business-type="form.businessType"
      :initial="form.customer"
      :prefill-contact="newCustomerPrefill"
      @save="saveCustomer"
    />
  </a-modal>
</template>

<style scoped>
:global(.create-ticket-modal .ant-modal-content) {
  padding: 0;
  border-radius: 10px;
  overflow: hidden;
}
/* 弹窗整体不超出视口（顶距 100px + 底部留白 24px）：页头、底栏固定，中间内容区滚动 */
:global(.create-ticket-modal .ant-modal-body) {
  padding: 0;
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - 124px);
}

.modal-header {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px 16px 14px;
  border-bottom: 1px solid #f0f0f0;
}
.modal-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
  padding-right: 12px;
}
.modal-icon {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  font-size: 16px;
}
.modal-icon.tone-primary { background: #eff6ff; color: #1a6fff; }
.modal-icon.tone-warn { background: #fff7ed; color: #ea580c; }
.modal-title {
  flex: none;
  font-size: 16px;
  font-weight: 600;
  color: #111827;
}
.title-sep {
  flex: none;
  color: #d1d5db;
  font-size: 14px;
}
.title-parent {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 13px;
  color: #6b7280;
}
.tp-label { flex: none; color: #6d28d9; font-weight: 600; }
.tp-no { flex: none; color: #7c3aed; font-weight: 600; }
.tp-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #4b5563;
}
.title-parent.reopen .tp-label { color: #dc2626; }
.title-parent.reopen .tp-no { color: #ef4444; }
.title-parent.escalate .tp-label { color: #b45309; }
.title-parent.escalate .tp-no { color: #ea580c; }
.modal-close {
  font-size: 16px;
  color: #909399;
  cursor: pointer;
}

.modal-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px 20px 20px 14px;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}

.modal-body :deep(.part-card) {
  padding-left: 10px;
  padding-right: 12px;
}
.modal-body :deep(.part-card.compact) {
  padding-left: 10px;
  padding-right: 12px;
}

.inline-field {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.inline-field.flex1 { flex: 1; }
.inline-label {
  flex: none;
  width: 72px;
  font-size: 12px;
  font-weight: 500;
  color: #374151;
  text-align: left;
  white-space: nowrap;
  line-height: 32px;
}
.inline-label.xl { width: 76px; font-size: 12px; }
.inline-label.title-label { width: 68px; font-size: 12px; }
.inline-label.base {
  width: 72px;
  font-size: 13px;
}
.inline-label .req { margin-right: 1px; }
.field-control :deep(.ant-select-selector),
.field-control.ant-input {
  min-height: 32px;
}
.field-control :deep(.ant-select-selector) {
  align-items: center;
}
.inline-field :deep(.ant-picker.field-control) {
  width: 100%;
  min-height: 32px;
}
.row-3.basic-row {
  /*
   * 业务类型 / 优先级 / 工单类型 / 工单来源 四项同一行（覆盖 .row-3 的三列）。
   * 按各项最长取值分宽：优先级「P2（普通加急）」、工单来源「客户服务小程序」、业务类型四字、工单类型两字，弹窗常规宽度下都整段可见
   */
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) minmax(0, 0.92fr) minmax(0, 1.27fr);
  gap: 10px;
  align-items: center;
}
.basic-row .basic-field {
  min-width: 0;
  width: 100%;
  gap: 4px;
}
.basic-row .inline-label {
  width: auto;
  flex-shrink: 0;
  white-space: nowrap;
}
.basic-row :deep(.ant-select-single) {
  height: 32px;
}
.basic-row :deep(.ant-select-selector) {
  height: 32px !important;
  min-height: 32px !important;
}
.inline-control { flex: 1; min-width: 0; }
.req { color: #f56c6c; margin-right: 2px; }

.row-2 {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 14px;
}
/* 投诉平台/编号 成对多组：标签 + 平台 + 编号 同一行 */
.cp-group { display: flex; flex-direction: column; gap: 8px; }
.cp-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
.cp-label-spacer { visibility: hidden; }
.cp-cell { flex: 1; min-width: 0; }
.cp-add {
  flex: none;
  box-sizing: border-box;
  width: 86px;
  display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  height: 32px; padding: 0;
  border: 1px dashed #dcdfe6; border-radius: 4px;
  background: #fff; color: #1a6fff; font-size: 12px; cursor: pointer; font-family: inherit;
  white-space: nowrap;
}
.cp-add:hover { border-color: #1a6fff; background: #f5f9ff; }
/* 与 .cp-add 同宽，保证多组行平台/编号列对齐 */
.cp-add-spacer {
  flex: none;
  box-sizing: border-box;
  width: 86px;
  height: 32px;
}
.cp-del {
  flex: none;
  display: inline-flex; align-items: center; justify-content: center;
  width: 26px; height: 26px; padding: 0;
  border: none; border-radius: 4px; background: transparent;
  color: #b0b4bb; cursor: pointer; font-size: 11px;
}
.cp-del:hover:not(:disabled) { color: #f56c6c; background: #fef2f2; }
.cp-del:disabled { color: #e4e7ed; cursor: not-allowed; }

.row-3 {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14px;
}
.row-3 > .span-2 { grid-column: span 2; }
/* 服务回溯：整行长文本，标签与首行对齐 */
.review-field { align-items: flex-start; }
.review-field .inline-label { line-height: 32px; }
.review-field :deep(textarea.ant-input) {
  min-height: 32px;
  padding-top: 4px;
  padding-bottom: 4px;
  resize: none;
}
.row-bottom { align-items: end; }

.product-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.customer-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.customer-toolbar {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: nowrap;
}

.search-wrap {
  position: relative;
  flex: 1;
  min-width: 0;
}
.search-drop {
  position: absolute;
  top: 39px;
  left: 0;
  right: 0;
  z-index: 20;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
  box-shadow: 0 6px 18px rgba(17, 24, 39, 0.12);
  overflow: hidden;
}
.drop-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 8px 12px;
  border: none;
  background: #fff;
  text-align: left;
  cursor: pointer;
}
.drop-item + .drop-item { border-top: 1px solid #f3f4f6; }
.drop-item:hover { background: #f0f7ff; }
.drop-name { font-size: var(--flowos-control-font-size); font-weight: 600; color: #111827; flex: none; }
.drop-phone { font-size: 12px; color: #4b5563; flex: none; }
.drop-meta {
  font-size: 11px;
  color: #9ca3af;
  flex: 1;
  min-width: 0;
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.drop-empty {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  font-size: 12px;
  color: #9ca3af;
}
.drop-link { color: #1a6fff; cursor: pointer; font-weight: 500; }
.drop-tip {
  padding: 6px 12px;
  font-size: 11px;
  color: #b45309;
  background: #fffbeb;
  border-top: 1px solid #fde68a;
}
.drop-close {
  padding: 6px 12px;
  font-size: 11px;
  color: #9ca3af;
  text-align: right;
  cursor: pointer;
  border-top: 1px solid #f3f4f6;
}
.vip-tag.sm { font-size: 9px; padding: 0 4px; }

.search-box {
  width: 100%;
  min-width: 0;
  height: 35px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  background: #fff;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  box-sizing: border-box;
}
.search-input {
  flex: 1;
  border: none;
  outline: none;
  font-size: 13px;
  color: #374151;
  background: transparent;
}
.search-input::placeholder { color: #9ca3af; }
.btn-outline {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
  height: 35px;
  font-size: 13px;
  color: #1a6fff;
  background: #fff;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  padding: 0 12px;
  cursor: pointer;
  white-space: nowrap;
  box-sizing: border-box;
}

.reporter-row {
  display: grid;
  grid-template-columns: 1fr 1fr 120px;
  gap: 8px;
}

.customer-card {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 58px;
  padding: 10px;
  background: #f0f7ff;
  border: 1px solid #bfdbfe;
  border-radius: 6px;
  box-sizing: border-box;
}
.customer-empty {
  padding: 10px 12px;
  font-size: 12px;
  color: #9ca3af;
  border: 1px dashed #d1d5db;
  border-radius: 6px;
}
.customer-empty.error {
  border-color: #fca5a5;
  color: #ef4444;
  background: #fef2f2;
}
.cust-avatar {
  width: 34px;
  height: 34px;
  border-radius: 17px;
  background: #1a6fff22;
  color: #1a6fff;
  font-size: 14px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
.cust-avatar.sm { width: 34px; height: 34px; }
.cust-info { flex: 1; min-width: 0; }
.cust-line1 {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.cust-name { font-size: 13px; font-weight: 600; color: #111827; }
.cust-phone { font-size: 12px; color: #6b7280; }
.vip-tag {
  font-size: 10px;
  font-weight: 600;
  color: #b45309;
  background: #fef3c7;
  padding: 1px 6px;
  border-radius: 3px;
  line-height: 1.4;
}
.cust-line2 {
  font-size: 11px;
  color: #9ca3af;
  margin-top: 3px;
  line-height: 1.4;
}
.cust-actions {
  display: flex;
  flex-direction: row;
  gap: 12px;
  align-items: center;
  justify-content: flex-end;
  flex: none;
  align-self: stretch;
}
.link {
  font-size: 12px;
  font-weight: 500;
  color: #1a6fff;
  cursor: pointer;
  flex: none;
}

/* 问题描述：整行长文本，标签与首行对齐 */
.desc-field { align-items: flex-start; }
.desc-field .inline-label { line-height: 32px; }
.desc-attach { min-width: 0; }
.desc-attach.has-error :deep(.textarea-shell) { border-color: #ff4d4f; }
.desc-field :deep(textarea.ant-input) {
  font-size: 13px;
  padding-top: 5px;
  padding-bottom: 5px;
  resize: none;
}

.cust-phone-error {
  font-size: 12px;
  line-height: 18px;
  color: #ef4444;
}
.flash-block-tip {
  flex: none;
  padding: 8px 20px 0 14px;
  font-size: 12px;
  line-height: 18px;
  color: #ef4444;
  border-top: 1px solid #f0f0f0;
}
.flash-block-tip + .modal-footer {
  border-top: none;
}
.flash-block-link {
  margin: 0 2px;
  color: #1a6fff;
  text-decoration: underline;
}
.modal-footer {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 20px 14px 14px;
  border-top: 1px solid #f0f0f0;
}
.footer-hint {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 12px;
  color: #9ca3af;
}
.footer-btns {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
  margin-left: auto;
}
.btn-ghost {
  font-size: 13px;
  color: #374151;
  background: #fff;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  padding: 9px 18px;
  cursor: pointer;
}
.btn-ghost:disabled { opacity: 0.6; cursor: not-allowed; }
.btn-primary {
  font-size: 13px;
  font-weight: 600;
  color: #fff;
  background: #1a6fff;
  border: 1px solid #1a6fff;
  border-radius: 6px;
  padding: 9px 18px;
  cursor: pointer;
}
.btn-primary:disabled { opacity: 0.6; cursor: not-allowed; }

/* —— 升级投诉 / 升级外投弹窗：取值照真实系统 —— */
.modal-header.is-escalate {
  align-items: flex-start;
  padding: 16px 16px 16px 16px;
  border-bottom: none;
}
.cw-header { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1; padding-right: 32px; }
.cw-header__title { font-size: 16px; font-weight: 600; line-height: 24px; color: #303133; }
.cw-header__source { font-size: 13px; line-height: 1.5; color: #909399; word-break: break-all; }
.cw-header__no { margin: 0 4px; font-weight: 500; color: #5d87ff; }
.cw-header__no:hover { color: #5d87ff; text-decoration: underline; }
.cw-header__subject { color: #909399; }
.modal-body.is-escalate { gap: 12px; padding: 0 16px 16px; }
.modal-body.is-escalate :deep(.part-card) {
  padding: 0;
  gap: 0;
  background: #fff;
  border: 1px solid #ebeef5;
  border-radius: 8px;
}
.modal-body.is-escalate :deep(.part-head) {
  padding: 10px 12px;
  border-bottom: 1px solid #ebeef5;
}
.modal-body.is-escalate :deep(.part-bar) { width: 2px; height: 14px; background: #5d87ff; }
.modal-body.is-escalate :deep(.part-title) { font-size: 14px; font-weight: 600; color: #303133; }
.modal-body.is-escalate :deep(.part-body) { padding: 12px; gap: 10px; }
.modal-body.is-escalate .row-3 { gap: 10px 8px; align-items: start; }
.modal-body.is-escalate .inline-field {
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  width: 100%;
}
.modal-body.is-escalate .inline-label,
.modal-body.is-escalate .inline-label.xl,
.modal-body.is-escalate .inline-label.title-label {
  width: auto;
  font-size: 14px;
  font-weight: 400;
  line-height: 20px;
  color: #606266;
}
.modal-body.is-escalate .inline-label .req { margin-right: 4px; }
.modal-body.is-escalate .inline-control { flex: none; width: 100%; }
.modal-body.is-escalate :deep(.ant-select-single),
.modal-body.is-escalate :deep(.ant-select-selector) { height: 36px !important; }
.modal-body.is-escalate :deep(.ant-select-selector) { border-radius: 6px !important; font-size: var(--flowos-control-font-size); }
.modal-body.is-escalate :deep(.ant-select-selection-item),
.modal-body.is-escalate :deep(.ant-select-selection-placeholder) { line-height: 34px !important; font-size: var(--flowos-control-font-size); }
.modal-body.is-escalate :deep(input.ant-input),
.modal-body.is-escalate :deep(.ant-picker) { height: 36px; border-radius: 6px; font-size: var(--flowos-control-font-size); }
.modal-body.is-escalate .search-box,
.modal-body.is-escalate .btn-outline { height: 36px; }
.modal-body.is-escalate .search-input { font-size: var(--flowos-control-font-size); color: #606266; }
.modal-body.is-escalate .btn-outline { color: #606266; font-size: 14px; border-color: #dcdfe6; }
.modal-body.is-escalate .customer-card { background: #eef3ff; border-color: #c9d7ff; padding: 12px 14px; }
.modal-body.is-escalate .cust-avatar { background: #dfe7ff; color: #5d87ff; }
.modal-body.is-escalate .link { color: #5d87ff; }
.modal-body.is-escalate .cp-add {
  width: auto;
  height: 36px;
  padding: 0 4px;
  border: none;
  background: transparent;
  color: #5d87ff;
  font-size: 14px;
}
.modal-body.is-escalate .cp-add:hover { background: transparent; opacity: 0.85; }
.modal-body.is-escalate .cp-add-spacer { width: 90px; }
.desc-count { margin-top: 4px; font-size: 12px; line-height: 18px; color: #909399; text-align: right; }
.cw-sla { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding-top: 4px; }
.cw-sla-label { font-size: 13px; font-weight: 600; line-height: 20px; color: #303133; }
.cw-sla-tag {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 9px;
  font-size: 12px;
  font-weight: 500;
  color: #e6a23c;
  background: #fdf6ec;
  border: 1px solid #faecd8;
  border-radius: 4px;
  white-space: nowrap;
}
.cw-sla-note { font-size: 12px; line-height: 18px; color: #909399; }
.modal-footer.is-escalate { padding: 16px; border-top: none; }
.modal-footer.is-escalate .footer-btns { gap: 12px; }
.modal-footer.is-escalate .btn-ghost,
.modal-footer.is-escalate .btn-primary {
  height: 36px;
  padding: 8px 15px;
  font-size: 14px;
  font-weight: 400;
  line-height: 18px;
  border-radius: 6px;
}
.modal-footer.is-escalate .btn-ghost { color: #606266; border-color: #dcdfe6; }
.modal-footer.is-escalate .btn-primary { background: #5d87ff; border-color: #5d87ff; }

@media (max-width: 768px) {
  .row-3,
  .row-2,
  .reporter-row {
    grid-template-columns: 1fr;
  }
  .row-3 > .span-2 { grid-column: auto; }
}
</style>

<style>
.owner-group-pop .ant-popover-inner {
  padding: 8px;
}
.owner-group-pop .og-tip {
  margin: 0 4px 4px;
  font-size: 12px;
  line-height: 1.5;
  color: #6b7280;
}
.owner-group-pop .og-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 148px;
  padding: 6px 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  font-size: 13px;
  color: #111827;
  text-align: left;
  cursor: pointer;
}
.owner-group-pop .og-item:hover { background: #f3f4f6; }
.owner-group-pop .og-radio {
  width: 14px;
  height: 14px;
  border: 1px solid #d1d5db;
  border-radius: 50%;
  flex: none;
  position: relative;
  background: #fff;
}
.owner-group-pop .og-item.on {
  background: #eff6ff;
  color: #1a6fff;
}
.owner-group-pop .og-item.on .og-radio { border-color: #1a6fff; }
.owner-group-pop .og-item.on .og-radio::after {
  content: '';
  position: absolute;
  inset: 3px;
  border-radius: 50%;
  background: #1a6fff;
}
</style>
