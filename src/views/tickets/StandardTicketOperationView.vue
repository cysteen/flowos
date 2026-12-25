<script setup lang="ts">
import { computed, defineAsyncComponent, onActivated, onBeforeUnmount, onDeactivated, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { message, Modal } from 'ant-design-vue';
import { useWorkspaceTabsStore, resolveTicketTabTitle } from '@/stores/workspaceTabs';
import { useCtiStore, buildCallContactSummary } from '@/stores/cti';
import { useUserStore } from '@/stores/user';
import OpHeader from './components/operation/OpHeader.vue';
import OpOverviewBand from './components/operation/OpOverviewBand.vue';
import OpStatDetailModal from './components/operation/OpStatDetailModal.vue';
import OpSupplementModal from './components/operation/OpSupplementModal.vue';
import OpDunningModal from './components/operation/OpDunningModal.vue';
import OpCancelModal from './components/operation/OpCancelModal.vue';
// 页头「风险管控」：评估结论（非投诉单）与协同处理（投诉单）两支合成的一枚弹窗
import OpRiskControlModal from './components/operation/OpRiskControlModal.vue';
import OpSmsModal from './components/operation/OpSmsModal.vue';
import OpEmailModal from './components/operation/OpEmailModal.vue';
import TicketEventToastStack from './components/operation/TicketEventToastStack.vue';
import OpProcessTabs from './components/operation/OpProcessTabs.vue';
import OpSidePanel from './components/operation/OpSidePanel.vue';
import OpActionBar from './components/OpActionBar.vue';
import OpFlashResultCard from './components/operation/OpFlashResultCard.vue';
import OpFlashInfoBlock from './components/operation/OpFlashInfoBlock.vue';
import OpFlashInfoEditModal from './components/operation/OpFlashInfoEditModal.vue';
import OpFlashEscalateModal from './components/operation/OpFlashEscalateModal.vue';
import OpRefundInfoBlock from './components/operation/OpRefundInfoBlock.vue';
import {
  REFUND_POOL_GROUP_ID, REFUND_STATUS_SYSTEM, REFUND_TIP, inflightRefundRun, isRefundTicket, refundLinkComplaintDesc,
} from './types/refund';
import { useRefundStore } from '@/stores/refund';
import { ALL_REFUND_MANAGERS, campusManagerOf, schoolsOfManager } from '@/mock/refund/managers';
import {
  FLASH_RESULT_ESCALATE_L2, FLASH_TIP_RESULT_REQUIRED,
  FLASH_POOLS, isFlashTicket, normalizeFlashResult, type FlashActor, type FlashResult,
} from './types/flash';
import {
  XIAOZHI_CANCELLABLE_STATUSES, XIAOZHI_RD_RETURNED_STATUS,
  XIAOZHI_TIP, XIAOZHI_TOAST,
  isXiaozhiTicket, type XiaozhiRdPriority,
} from './types/xiaozhi';
import { useXiaozhiStore } from '@/stores/xiaozhi';
import { typeSampleKey } from '@/mock/ticketTypeSamples';
import { commitMockAttachmentDelete, commitMockAttachmentUpload } from '@/mock/attachmentCount';
import type { FlashActionResult, FlashInfoChanges } from '@/stores/flash';
import type { SmsTemplateKind } from '@/mock/notifyTemplates';
import { useTicketOperation } from './composables/useTicketOperation';
import { submitWorkTicket } from './composables/createWorkSubmission';
import { creationReceipt } from '@/stores/creationLedger';
import { receiveUpgradeReturn } from './composables/upgradeReturnRouting';
import {
  ESCALATE_CHANNEL_TPD, FEISHU_ESCALATE_CHANNEL, mapUserRole, pushEntry, isAftersaleSettled, trimEndPunct,
} from './composables/opActions';
import { AFTERSALE_INBOUND_SOURCE, normalizeTicketSource } from './types/createTicket';
import { aftersaleInboundOperator, aftersaleLinkJoinedEntry, applyAftersaleResult, isAftersaleChainTicket } from './composables/aftersaleEvents';
import { submitAftersaleResult } from '@/api/aftersaleResult';
import { recordActivation } from '@/stores/aftersaleTransfers';
import OpAftersaleResultModal from './components/operation/OpAftersaleResultModal.vue';
import {
  aftersaleStatusTier, aftersaleTierStyle, LINK_HIDDEN_STATUSES, resolveAftersaleButtonForm,
} from './composables/aftersaleButtonForm';
import { useProcessForm } from './composables/useProcessForm';
import { useOperationTabs } from './composables/useOperationTabs';
import { useTicketLiveNotify } from './composables/useTicketLiveNotify';
import { formatTicketRecordWho, MOCK_FIRST_LINE_AGENTS } from './utils/ticketRecordWho';
import { TECH_RESULT_FIELD, latestHandlingFrom, latestHandlingPreviewOf } from './utils/ticketOverview';
import { opTimeNow } from './utils/opTime';
import { isFlashSlaCounted } from './utils/slaClock';
import { isTechEscalateChannel, techEscalationRowPatch, techReturnRowPatch } from './composables/techEscalation';
import { SEED_TICKET_NOS, TICKETS } from '@/mock/tickets';
import { useDispatchStore } from '@/stores/dispatch';
import { canAutoClaim, claimTicketByType, inVisiblePool, isPoolEntry, unclaimedGateOf, withoutPoolEntry } from './composables/poolClaim';
import { useRiskTagStore } from '@/stores/riskTags';
import { useRiskReportStore } from '@/stores/riskReports';
import { useRiskQueueStore } from '@/stores/riskQueue';
import { REPORT_ASSESS_LIMIT_MIN, isOpenStatus, isPooledStatus } from '@/stores/riskShared';
import { LOGISTICS_FIELDS, POST_CLOSE_EDITABLE_FIELDS, isProcessTabVisible, tabWritableFor } from './types/operation';
import { useRiskCollabStore } from '@/stores/riskCollab';
import { useRiskHistoryStore, type RiskHistoryKind, type RiskHistoryRecord } from '@/stores/riskHistory';
import { useRiskPoolStore } from '@/stores/riskPool';
import { useDerivedTicketStore } from '@/stores/derivedTickets';
import { resumeTicketSla, syncDetailFromLedger } from '@/stores/slaLedger';
import type { TlAction, TlRole } from './types/ticketDetail';
import { pullbackOnCsEvent, headerActionsByRole, handlerGroupOf, currentHandlerName, isCurrentHandler, STATUS_GROUP, WORKBENCH_HANDLER, statusStyle, ticketStatusDisplayName, type TicketStatus } from './types/ticket';
import { buildChildTicketPrefill, buildReopenTicketPrefill } from './composables/childTicketPrefill';
import {
  buildEscalatePrefill, isTicketTerminated, type EscalateTarget,
  buildFlashLinkComplaintPrefill, flashLinkComplaintBlockTip,
} from './composables/complaintEscalation';
import {
  ESCALATE_VIA_HANDLER_REPORT_TIP, escalateComplaintBlockTip,
  resolveRiskBarForm, resolveRiskControlForm, canTagRiskOnTicketPage, NO_AFTERSALE_LINK_TIP,
} from './composables/opActionRegistry';
import {
  flashEditInfoGate, flashHeaderEscalateVisible, flashStageOf, resolveFlashView,
  FLASH_ADMIN_ROLE_KEYS, FLASH_GATE_TIPS, type FlashView,
} from './composables/flashGate';
import { useFlashStore } from '@/stores/flash';
import { useHandleLogStore } from '@/stores/handleLog';
import { delegateTargetLabel, useDelegateTaskStore } from '@/stores/delegateTasks';
import { useNotifyLogStore } from '@/stores/notifyLog';
import OpDelegatePanel from './components/operation/OpDelegatePanel.vue';
import type { DelegatePayload } from './composables/opActions';
import type { TimelineEntry } from './types/ticketDetail';
import { useFlashConfigStore } from '@/stores/flashConfig';
import { buildTicketRelations, resolveSupersededBy, WEAK_RELATION_KINDS, type TicketRelation } from './composables/ticketRelations';
import type { CreateTicketPrefill, Ticket } from './types/ticket';
import type { ProcessFormDraft, InsightAction, InsightModalKey } from './types/operation';
import type { ProcessTabKey } from './types/operation';
import type { OperationTabData } from './types/operationTabs';
import type { TicketLiveEventType, TicketLiveToast } from './types/ticketLiveNotify';
import { copy, type CreateWorkAction, type CreateWorkContext, type CreateWorkItem } from './types/createWork';

// 原工单派生动作恢复为页内弹窗；按需加载，避免增加操作页首屏体积。
const CreateTicketModal = defineAsyncComponent(() => import('./components/CreateTicketModal.vue'));

const route = useRoute();
const router = useRouter();
const {
  detail: d, timeline, opState, suspendInfo, draftSavedAt,
  dispatch, confirmWithdraw, reloadDetail,
} = useTicketOperation();
const {
  form, activeChip, expandedSections, filledSupplementCount,
  toggleSection, selectChip,
} = useProcessForm(() => typeSampleKey(d.value), () => d.value.no);
const { tabData, refreshAttachmentCount } = useOperationTabs(() => typeSampleKey(d.value), () => d.value.no);
const {
  toasts: liveToasts,
  push: pushLiveToast,
  dismiss: dismissLiveToast,
  dismissAll: dismissAllLiveToasts,
} = useTicketLiveNotify();

/** keep-alive 下仅当前激活的工单操作 Tab 展示实时通知 */
const pageActive = ref(false);

/**
 * 刷机单（930 教育刷机单）：「工单处理」Tab 顶部出「自动刷机结果」卡与「刷机信息」区块（PRD §5.1）。
 * 判据＝「刷机单」标识且带刷机字段组（1013 A1）；其余工单恒为 false，页面不变。
 */
const isFlash = computed(() => isFlashTicket(d.value) && !!d.value.flash);

/**
 * 小智工单（1130 小智工单 D1）：处理页、处理表单、动作集一律沿用通用咨询单（D27），
 * 本标识只用来①关风险报备三个界面位（D18）、②底栏走小智动作集（D16）、
 * ③把「升级」的目标收到产研一个（一·补 B10：本轮不做技术支持路径）。
 *
 * ⚠️ 原先还有一条「④驳回后开二次提交」—— **已随 B5 / T1 去掉**，本页在小智单上没有写入口了。
 */
const isXiaozhi = computed(() => isXiaozhiTicket(d.value));

/**
 * 个册退费单（1120）：处理页、处理表单、动作集同咨询单；本标识只用来
 * ①「工单处理」Tab 顶部出「退费信息」区块；②「系统退费中」底栏冻结（只留保存）、取消工单置灰；
 * ③ 页头出「关联投诉」不出「升级投诉」；④ 底栏多「转校园经理」，调剂只限本组成员；⑤ 下送 / 调剂 / 转校园经理落库走个册退费服务。
 */
const isRefund = computed(() => isRefundTicket(d.value) && !!d.value.refund);
const refundStore = useRefundStore();
const refundInProgress = computed(() => isRefund.value && d.value.status === REFUND_STATUS_SYSTEM);
/**
 * 个册退费单只读查看（1120 PRD 5.4）：处理人是外部处理人（校园经理 / 城市经理，只在移动工单 H5 处理）
 * 或「系统」（系统退费中）时，PC 端任何人打开都只读 —— 底栏不渲染、各写 Tab 只读（同刷机单「只读查看」）；
 * 页头关联投诉 / 新建补充照常。教育支持组领取后（外部处理人已清）照常处理。
 */
const refundReadonlyView = computed(() => isRefund.value && (!!d.value.refund?.state.manager || refundInProgress.value));
/**
 * 「转校园经理」（用户 10-27 方案 B）：个册退费单在教育支持组组员名下处理中时出，排在「调剂」之后；
 * 工单池未认领、外部处理人 / 系统名下（只读）、调研中及已结束不出；本单有在途退费时置灰。
 * 个册退费单的「调剂」只剩本组成员，不再含校园经理、城市经理。
 */
const refundToManager = computed<{ tip?: string } | null>(() => {
  if (!isRefund.value || !d.value.refund || refundReadonlyView.value) return null;
  const s = d.value.status;
  if (s === '未认领' || s === '调研中' || isTicketTerminated(s)) return null;
  return inflightRefundRun(d.value.refund) ? { tip: REFUND_TIP.inProgress } : {};
});
/** 候选按「姓名-域账号」展示，所属学校或经理类型用于悬停提示及搜索。 */
const refundManagerOptions = ALL_REFUND_MANAGERS.map((manager) => {
  const schools = schoolsOfManager(manager.account);
  const scope = schools.length ? schools.join('、') : manager.kind;
  return {
    value: manager.account,
    label: `${manager.name}-${manager.account}`,
    title: `${manager.name}（${scope}）`,
  };
});
/** 默认处理人：最近一次在 H5 保存 / 下送 / 提交退费的校园经理、城市经理；没有按学校带出；都无为空 */
const refundManagerDefault = computed(() => {
  const r = d.value.refund;
  if (!isRefund.value || !r) return undefined;
  return (r.state.lastManager ?? campusManagerOf(r.info.schoolId))?.account;
});

const ticketNo = computed(() => (route.params.ticketNo as string) || d.value.no);
const processTabsRef = ref<InstanceType<typeof OpProcessTabs> | null>(null);
const actionBarRef = ref<{ openEscalate: () => void; openAftersale: () => void; openActivate: () => void } | null>(null);

const tabsStore = useWorkspaceTabsStore();
const cti = useCtiStore();
const user = useUserStore();

const overviewExpanded = ref(false);
const supplementModalOpen = ref(false);
const dunningModalOpen = ref(false);
const cancelModalOpen = ref(false);

// 联系客户：短信 / 邮件弹窗
const smsModalOpen = ref(false);
const smsPhone = ref('');
const emailModalOpen = ref(false);
const emailTo = ref('');
const notifyCtx = computed(() => ({
  no: ticketNo.value,
  name: d.value.customer.name || '',
  product: d.value.product.name || '',
  agent: user.name || '当前坐席',
}));

/** 工单操作页加载后，用标题同步 Tab（避免仅显示工单号） */
watch(
  [ticketNo, () => d.value.title, () => d.value.no],
  ([no, title, detailNo]) => {
    if (!no) return;
    tabsStore.updateTitle(`/tickets/${no}`, resolveTicketTabTitle(no, title, detailNo));
  },
  { immediate: true },
);

/** 风险监控页「领取」后带 tab=risk 跳转，直达风险监控 Tab */
watch(
  () => route.query.tab,
  (tab) => {
    if (tab === 'risk') processTabsRef.value?.switchTab('risk');
  },
  { immediate: true },
);

// ---- 风险监控核实结论 → 工单风险字段（回传） ----
//
// 🔴 **只有命中核实这一路**（915 §7.3）。风险报备的评估**不进这条链路** ——
// 2026-09-09 业务第二轮拍板（《【930】》N1）把评估决策改回二选一，v1.23 定名「不升级 / 升级」，
// 没有"确认有风险 + 定级"这一档了：「不升级」往工单一字不写，「升级」的产出是**一张新单**
// （走《【830】》已有的第一跳派生），不是往原单的风险字段里落值。
// 此前这里把两路结论合流成一份再统一写入，那份合流已随之整块拆掉。
//
// 【回传什么】只回传**工单级风险等级**与由核实结论**推导**出的「是否有风险」。
// 「命中判定（成立/误报）」**不回传**：它判的是"这条规则这次命中得准不准"，喂的是规则准确率；
// 写进工单会让坐席把「误报」读成"这单没风险"，而误报的真正结论是"规则捞错了"，
// 这单危不危险监控根本没说。
//
// 【写入优先级】工单侧优先，只填空。判"空"的口径是**坐席从没碰过这个字段**（`''`），
// 不是"界面上看着像无风险"——把明确选过的「无风险」也当成空，等于系统可以推翻坐席的判断；
// 反过来把没碰过的空当成已填，回传就永远写不进去，这个功能等于没做。
const riskTags = useRiskTagStore();
const riskReports = useRiskReportStore();
/** A 线（自动识别 → 实时监控 → 打标 → 风险工单池）。工单页要读它的打标结论与在池条目 */
const riskQueue = useRiskQueueStore();
/** 协同处理记录（工单头部的**建议标记**从它来），见 `stores/riskCollab.ts` */
const riskCollab = useRiskCollabStore();
/**
 * 第八类「风险结论」履历的**唯一记录源**，见 `stores/riskHistory.ts`。
 * 本页只**读它、投影成履历条目**；写入在四个产出点的 store 侧，本页一件也不落库。
 */
const riskHistory = useRiskHistoryStore();
/**
 * 两条线的合并层。**本页不调它的任何动作**（只读它的 `items`，见 `escalateAdviceOf`），
 * 实例化它还为触发一件事：它在初始化时把**种子里那批已有结论的条目**
 * 回填进第八类履历（`backfillSeedRiskHistory`）——
 * 否则打开一张种子高危单，页头挂着「风险打标 高危」而履历里一条也没有。
 */
const riskPool = useRiskPoolStore();
/**
 * 运行时派生出来的那批新投诉单。第 2 类「关联单」卡片要摆新单的标题与当前状态，
 * 而现场升级刚派生出来的单**不在 `TICKETS` 里**（那是静态样本），只能问它。
 */
const derivedTickets = useDerivedTicketStore();
const riskMonitorVerify = computed(() => riskTags.ticketVerificationOf(ticketNo.value));

/**
 * 五件 → 履历图标位（《【720】》§5.1）。**共用 `risk` 色条、图标各不相同** ——
 * 图例点开「风险结论」之后，靠它区分哪一条是报备、哪一条是打标。
 */
const RISK_TL_ACTION: Record<RiskHistoryKind, TlAction> = {
  report: 'riskReport',
  tag: 'riskTag',
  assess: 'riskAssess',
  collab: 'collab',
  grade: 'riskGrade',
};

/** 履历角色徽章的取值集（`TlRole`）。落款角色名对得上就原样用 */
const TL_ROLES: readonly TlRole[] = [
  '客户', '一线坐席', '二线专员', '技术支持', '二线班组长',
  '客诉专员', '投诉督导', '工单运营', '质检', '管理员', '系统',
];
/**
 * 记录里的落款角色名 → 履历角色徽章。
 *
 * 🔴 **不再写死成「客诉专员」**：此前协同处理那一条投影把角色硬编码成 `mapUserRole('complaint-handler')`，
 * 而两个池的兜底角色是**管理员**（基线 v1.24 ※29「客诉专员与管理员同权」）——
 * 管理员做的协同处理会在履历上顶着「客诉专员」的徽章，那是记错了人。
 * 对不上取值集时回落「系统」而不是猜一个角色：宁可说不清是谁，也不冒名。
 */
function toTlRole(byRole: string): TlRole {
  return (TL_ROLES as string[]).includes(byRole) ? (byRole as TlRole) : '系统';
}

/*
 * ⚠️ 这里曾有两把"数越大越重"的刻度（`flagRank` / `levelRank`），**给回传那道防回退棘轮用**。
 * 2026-10-08 拍板把 930 回传路径的棘轮整条拆掉（覆盖处理人自填、可升可降、取空即清空），
 * 两把尺在本页再无调用方，故一并删除 —— 留着一把没人用的比大小，下一个人只会以为棘轮还在。
 * 🔴 **《【915】》那本与棘轮在别处的落点一个字未动**，删的只是本页回传这一条路上的判据。
 */

/**
 * 本单的风险等级**有没有人判过** —— 回传敢不敢落笔全看它。
 *
 * 两个来源，有其一即算判过：
 *   · **打标**（A 线条目的 `tag`）—— 「风险管控」弹窗四选一走的就是它，含「无风险」那一档；
 *   · **命中核实**（`verify.latest`）—— 成立 / 误报那一路。
 *
 * 🔴 **它不是"有没有等级"**：判成「无风险」之后等级为空，但这单**是判过的** ——
 * 「取空则清空」那条口径正要靠这个区分，见 `riskConclusion` 与下方回传 watch。
 */
const riskGradeJudged = computed(() => {
  if (riskQueue.entriesOf(ticketNo.value).some((e) => !!e.tag)) return true;
  return !!riskMonitorVerify.value?.latest;
});

/**
 * 要写进工单的那一份结论 —— **只有命中核实一路**（915）。
 * 报备评估那一路已整块拆除（930 N1：二选一之后评估不再回传风险字段）。
 */
const riskConclusion = computed(() => {
  const verify = riskMonitorVerify.value;
  /*
   * 🔴 **等级单独取一次，不从 `verify` 里拿**（2026-09-10 收口）：`ticketVerificationOf`
   * 在**本单没有任何命中记录时返回 null** —— 那是它的本意（"没命中"不等于"没风险"，
   * 监控对这单没话可说）。但工单级等级的新口径含**打标结论**，而「重点工单」那一路的单
   * 根本不产生命中记录：走 `verify` 这条路，它们打了标也永远回写不进工单。
   * 故等级直接问 `ticketGradeOf`（它自己已经把两个来源取过 max 了）。
   */
  const grade = riskTags.ticketGradeOf(ticketNo.value);
  /*
   * 🔴 **判空不能只看 `verify` 与 `grade`**（2026-10-08 新增）：风险处理人把本单改判成
   * 「无风险」之后 `ticketGradeOf` 回 null，「重点工单」那一路又本来就没有命中记录 ——
   * 两者皆空时整条返回 null，下面那个 watch 直接跳过，「取空则清空」便永远走不到。
   * 故再问一次"有没有人判过"：判过而没有等级的那一档，就是「无风险」。
   *
   * 🔴 **反过来，没人判过时一个字都不许写**：那种情形（如本单只有未核实的命中）
   * 不是"判成了无风险"，而是**没有人判过** —— 拿它去清空处理人自己填的等级就是无中生有。
   */
  const judged = riskGradeJudged.value;
  if (!verify && !grade && !judged) return null;
  return {
    ticketNo: ticketNo.value,
    /*
     * **有等级即「有风险」**（2026-10-08 把这条优先级摆正）：打标四选一里"低 / 中 / 高"
     * 三档的含义就是**人看过并判定有风险**，它比"本单还有命中没核实"
     * （`verify.flag` ＝「疑似风险」）更近、更确定。
     * 🔴 **这条优先级不能反**：风险等级那一格只在「是否有风险」＝「有风险」时才渲染
     * （`OpSupplementChipPanels.vue`），反了就会出现"等级写进去了、面板上看不见"。
     * 全部误报（`verify.flag` 为 null）且没有打标等级时保持 null —— 误报是规则问题，
     * 不是"这单没风险"，「无风险」那一档只有处理人自己有资格下。
     */
    flag: grade ? ('有风险' as const) : (verify?.flag ?? null),
    grade,
    judged,
  };
});

/* ---------------- 风险那两枚按钮：形态 × 出现条件（基线 ※29） ----------------
 *
 * 三种形态落在**两个界面位**上（2026-09-28 裁决，判据表仍在 `opActionRegistry`）：
 * - 底栏「**风险报备**」——本单处理人的动作，`showRiskReport` / `riskReportPending`；
 * - 页头右上角「**风险管控**」（「新建补充」旁）——评估结论与协同处理两支合成的一枚，
 *   是**非处理人**（客诉专员 / 管理员）的权限，`showRiskControl` / `riskControlBlocked`。
 *   出现条件与置灰判据是原底栏那两枚**各自判据的合并**，一条都没有新定。
 */

/**
 * 本单的**在队报备**（B 线）。
 *
 * 🔴 **不用 `riskReports.pendingOf`**：那个读口把 A 线（自动识别进池）的条目也算进来。
 * 本轮拆线之后，A 线的条目在这张页面上要另说一句话 —— 它不是谁报上来的，
 * 说成「风险报备待评估」既不实、也会把二线的报备入口白白锁上
 * （报备形态的出现条件是"本单无**在队报备**"，A 线条目不占这个名额）。
 * 判据取 `source` 而不是 `by === '系统'`：来源是条目自带的身份标，比落款稳。
 */
const riskReportPendingItem = computed(
  () => riskReports.reportsOf(ticketNo.value)
    .find((r) => r.source === '二线报备' && isOpenStatus(r.status)) ?? null,
);
/** 本单**未出结论**的风险条目（两条线合起来看）：评估形态的出现条件读它 */
const riskOpenItem = computed(
  () => riskReports.reportsOf(ticketNo.value).find((r) => isOpenStatus(r.status)) ?? null,
);
/** 本单在**风险工单池**里的那条 A 线条目（一张单至多一条，《【930】》§3.1） */
const riskPoolEntry = computed(
  () => riskQueue.entriesOf(ticketNo.value).find((e) => isPooledStatus(e.status)) ?? null,
);

/**
 * 本单在工单页**标不标记得动**（判据 `canTagRiskOnTicketPage`，与页头弹窗上半、
 * 「风险报备」Tab 空态那句共用同一份）。页头「风险管控」的投诉支拿它放宽出现条件：
 * 未入池（尚未标记 / 已标成无风险）的投诉单也要点得开，否则块内那枚按钮撤走之后
 * 工单页上一个标记入口都没有了。
 */
const riskTagBlockReason = computed(() => riskQueue.tagBlockReasonOf(ticketNo.value));
const canTagRisk = computed(
  () => canTagRiskOnTicketPage(d.value.type, user.roleKey, riskTagBlockReason.value),
);

/**
 * 底栏那一格取到的形态：只剩 `report` 一种；null ＝ 底栏这一格不给。小智单恒为 null（1130 D18）；
 * 个册退费单恒为 null（不做风险报备，风险直接关联投诉；用户 10-27 评审）
 */
const riskBarForm = computed(() => (isRefund.value
  ? null
  : resolveRiskBarForm(user.roleKey, d.value.type, isXiaozhi.value, isFlash.value)?.form ?? null));
/** 页头「风险管控」取到的形态：`assess`（非投诉单）/ `collab`（投诉单）；null ＝ 整枚不出 */
const riskControlForm = computed(
  () => resolveRiskControlForm(user.roleKey, d.value.type, isXiaozhi.value, isFlash.value)?.form ?? null,
);

/**
 * 本单的**主责处理人**（基线 ※14 / ※14a / ※1）：工单当前处理人；
 * 单在三线技术支持、产研或协办人手上时，主责仍是原二线。
 *
 * 取数：
 * - 基准取 `d.lastHandler`（加载时取自工单行 `assignee`）。本页内的「升级」「委派」只改状态 /
 *   `delegateInfo`、不改它，故本页内升级 / 委派之后它仍是原二线；
 *   已升级产研（※14a）、已委派（※1）的种子单 `assignee` 本就是原二线。
 * - 种子单落「已升级技术支持」时 `assignee` 可能已是三线（※14），主责二线只剩工单行
 *   `upgradedByMe`（「我发起过升级 —— 即我是主责」）可认，它相对的「我」是 `WORKBENCH_HANDLER`。
 *   不是本工作台坐席升级的技术支持单，工单行上没有记原二线的字段，只能回落 `assignee`。
 */
const primaryHandlerName = computed(() => {
  const row = TICKETS.find((x) => x.no === d.value.no);
  // 催补待回领取换过二线主责（`primaryOwner`）时以它为准
  if (row?.primaryOwner && row.nodeStatus === '已升级技术支持') return row.primaryOwner;
  if (row?.upgradedByMe && row.nodeStatus === '已升级技术支持') return WORKBENCH_HANDLER;
  return d.value.lastHandler ?? null;
});
/** 当前登录用户是不是本单主责处理人（`isCurrentHandler`：登录人姓名） */
const isPrimaryHandler = computed(
  () => isCurrentHandler(primaryHandlerName.value, user.roleKey, user.name),
);

/* ---------------- 刷机单门控（930 教育刷机单 PRD §5.5 / §1.2 / §9.4，判据见 composables/flashGate.ts） ---------------- */

const flashStore = useFlashStore();
const handleLogStore = useHandleLogStore();
const flashConfig = useFlashConfigStore();

/* ---------------- 小智单（1130 小智工单 / 一·补） ---------------- */

const xiaozhiStore = useXiaozhiStore();

/**
 * 小智单在本页有写入口的只有两枚：**领取**（D21，`onXiaozhiClaim`）与
 * **升级 · 产研**（PRD §5.4，`onXiaozhiAction`）。
 *
 * **确认链路没有任何坐席入口**（一·补 B5 / 待沟通项 T1）：
 * - 产研办结后要不要关单，由**提报人**在小智工单应用里确认（B5），确认未解决后的回传是
 *   **系统动作** —— 故**没有「二次提交产研」按钮**，「二次激活」在小智单上也整枚不渲染，
 *   两者都不要再加回来；
 * - TPD 的「产研驳回」本轮只写处理履历、不驱动状态、无按钮（T1 待沟通）。
 *
 * 确认与驳回的写口都在小智服务 `stores/xiaozhi.ts`（`receiveReporterConfirm` /
 * `receiveRdReject`），由接口层调用，本页只读结果。
 */

/**
 * 当前登录人在本刷机单上的视角：一线 / 二线 / 可领取 / 只读查看 / 客诉专员。四类老工单为 null。
 * 一线坐席的四处门控（底栏、工单处理 Tab 写权、联系客户、主责处理人）都从这一个取值派生，不各判一次（D2）。
 */
const flashView = computed<FlashView | null>(() => {
  if (!isFlash.value) return null;
  const assignee = d.value.lastHandler ?? null;
  return resolveFlashView({
    roleKey: user.roleKey,
    handlerName: currentHandlerName(user.roleKey, user.name),
    assignee,
    status: d.value.status,
    pool: d.value.flash?.state.pool,
    assigneeGroupId: handlerGroupOf(assignee)?.id,
  });
});
/** 表二的列 */
const flashStage = computed(() => flashStageOf(d.value.status, !!d.value.delegateInfo));
/** 刷机信息区块头「修改刷机信息」：null ＝ 不出 */
const flashEditInfo = computed(() =>
  (flashView.value ? flashEditInfoGate(flashView.value, flashStage.value, isPrimaryHandler.value) : null),
);
/**
 * 页头「关联投诉」门控（1013 A21 / B5）：弱关联，不受自动刷机中、调研中等子状态影响，只在终态置灰。
 * 老工单不传，页头沿用「升级投诉」的判定。
 */
const flashLinkGate = computed(() => {
  // 个册退费单同刷机单：弱关联投诉，只在终态置灰（1120 第 6 章）
  // 小智单同上（用户 2026-10-26「小智工单和刷机单一样，都只有关联投诉」）：本单不落终态，
  // 故给「关联投诉」、仍不给「升级投诉」（推翻原 D19 的「不做关联」，见 types/xiaozhi.ts）
  if (!isFlash.value && !isRefund.value && !isXiaozhi.value) return null;
  const tip = flashLinkComplaintBlockTip(d.value.status);
  return tip ? { forbidden: true, tip } : { forbidden: false };
});
/** 逐 Tab 写权覆盖：一线处理人放开「工单处理」「联系记录」；待领取 / 只读查看各写 Tab 只读 */
const flashTabWritable = computed<Partial<Record<ProcessTabKey, boolean>> | undefined>(() => {
  if (!flashView.value) return undefined;
  if (flashView.value === 'l1') return { process: true, contact: true };
  if (flashView.value === 'claim' || flashView.value === 'readonly') {
    // 终态结案后补充（基线 ※30，X28）：最后处理组成员保留「工单处理」写权，表单内只放开结案后两字段
    return { process: postCloseEditable.value, contact: false, appointment: false, risk: false, feishu: false, tech: false };
  }
  return undefined;
});
/** 侧栏联系客户：一线处理人与待领取（PRD §5.5 表二「未认领」列可用，一线二线同值）放出；只读查看收起；其余按角色 */
const flashContactActions = computed<'show' | 'hide' | undefined>(() => {
  if (flashView.value === 'l1' || flashView.value === 'claim') return 'show';
  if (flashView.value === 'readonly') return 'hide';
  return undefined;
});

/**
 * 小智单可领取（1130 PRD §1.2 / §5.3 / §6；D21「一个大组、进池自己领」）。
 *
 * 🔴 **判据在这里算，不在底栏组件里算** —— 底栏只拿一个布尔。条件三道：
 * 是小智单 ∧ 本单在工单池里无人认领 ∧ **本单此刻在当前角色可见的工单池里**。
 * 直通产研那批虽然落在工单池页签里，但状态是「已升级产研」、处理人是系统，
 * `ticketUnclaimed` 为假，故不会出「领取」—— 池里留的是记录不是待领任务（一·补 B2）。
 *
 * 🔴 **角色维不要写死**（基线 §4「领取」行）：原先这里是 `roleKey === 'xiaozhi-agent'`，
 * 于是**二线班组长与管理员打开小智工单池里的未认领单，底栏根本没有「领取」** ——
 * 而基线那一行给的是「小智坐席 可用（小智工单处理组池）/ 二线班组长 可用 / 管理员 可用」。
 * 改走与老四类同一套数据范围机制 `inVisiblePool()`：它背后的 `XIAOZHI_POOL_ROLES`
 * （`types/ticket.ts`）已经就是基线那一行的角色集，**角色集只此一份**，不在这里另抄一遍。
 * 同形问题刚在刷机单上修过（`75da1225` 把刷机领取扩到二线班组长与管理员），小智这枚补上。
 */
const xiaozhiClaimable = computed(() => {
  if (!isXiaozhi.value || !ticketUnclaimed.value) return false;
  if (user.hiddenTabs.includes('pool') || user.role.readonlyTickets) return false;
  const row = TICKETS.find((x) => x.no === d.value.no);
  return inVisiblePool(row, user.roleKey);
});

/**
 * 本单是**产研退回后待重新提交**的小智单（1130 一·补 B31 / B33）。
 *
 * 底栏「升级」的那道置灰（`feishuEscalateBlocked`）判的是 `rdSync ∈ {synced, feedback, closed}`，
 * 代理的是"已经升过、别再升"；而「已退回」的语义是"这次升级已经结束、等补料重提"，
 * 两者方向相反。故**本单的 `rdSync` 保留真实值**（产研反馈 Tab 与历史记录继续可见，
 * 创建人正要照着它补信息），开闸由这一枚**按子状态**给。
 *
 * ⚠️ 判据算在这里、底栏只拿布尔（与 `xiaozhiClaimable` 同形制）；且**只对小智单成立** ——
 * 通用单的「已退回」是技术支持退回给处理人，与飞书那条升级链路无关，不能跟着放开。
 */
const xiaozhiRdReturned = computed(
  () => isXiaozhi.value && d.value.status === XIAOZHI_RD_RETURNED_STATUS,
);

/**
 * 本单已推给产研、还在等提报人确认（子状态「已升级产研」）—— **B5 闸门的判据**（PRD §5.3）。
 *
 * 成立时底栏 `XIAOZHI_RD_PENDING_BLOCKED` 那四枚（关闭工单 / 调剂 / 委派 / 转单）置灰：
 * 产研还在办、提报人一次没确认，这期间把单关掉就绕过了「确认完才关单」，把单交出去则
 * 确认链路上那个"本单绑定的人"会对不上。
 *
 * ⚠️ **只对小智单**（带 `isXiaozhi`）：通用单在「已升级产研」态照基线 §2 的「可用」走 ——
 * 那是二线自己决定关单，合法，不能被小智这条例外一起收掉。
 */
const xiaozhiRdPending = computed(
  () => isXiaozhi.value && d.value.status === '已升级产研',
);

/**
 * 领取总入口（底栏「领取」与从工单池进入的自动领取）：按类型分派走 `poolClaim.ts` 的 `claimTicketByType`，
 * 与工作台行内「领取」同一个口子 —— 小智单走小智服务、刷机单走刷机服务、其余走工单池共用件，
 * 同一张单不论在哪里领，落库一致。刷机 / 小智由各自 store 的修订号驱动本页刷新；老四类按工单库现值重载。
 */
function onClaim() {
  const row = TICKETS.find((x) => x.no === d.value.no);
  if (!row) {
    message.warning('该工单已不在工单池中');
    return;
  }
  const res = claimTicketByType(row, user.roleKey, user.name);
  if (!res.ok) {
    message.warning(res.message);
    return;
  }
  if (!isFlash.value && !isXiaozhi.value) reloadDetail();
  message.success(res.message);
}

/**
 * 小智单的底栏动作拦截 —— 两枚：**关闭工单**（一·补 B32）与 **升级 · 产研**（PRD §5.4 / §11.2）。
 * 返回 true ＝ 本函数已处理，`onAction` 不再往下走通用分支。
 *
 * 🔴 **为什么必须拦**：`escalateToRd` 原先**全仓只有 store 自己调**，人工点「升级 · 产研」
 * 走的是通用升级分支（`opActions.ts` 的 `case '升级'`），于是三件事同时错：
 * ① 弹窗采不到产研五项（已在 `OpActionDialogs` 补上）；
 * ② 履历写成「升级至 TPD 技术问题单」，不是 PRD §11.2 要的「升级 · 产研（…）；产研单标题：…」；
 * ③ 通用分支**不写 `rdSync`**，本单的 `feishuSync` 还是 `none` → `feishuActive` 为假 →
 *    **「产研反馈」Tab 根本打不开**，人工升级产研的单看不到任何产研协同信息。
 */
function onXiaozhiAction(payload: Record<string, unknown>): boolean {
  /**
   * 「关闭工单」**不走审批**，点完直落终态「已关闭」（一·补 B32）。
   * 通用分支落的是「申请关闭中」+ 提交审批组，整条与小智口径相反，故必须在这里拦下。
   */
  if (payload.type === '关闭工单') {
    const data = (payload.data ?? {}) as Record<string, unknown>;
    const ok = xiaozhiStore.closeByAgent(
      d.value.no,
      { name: currentHandlerName(user.roleKey, user.name), role: mapUserRole(user.roleKey) },
      String(data.reason ?? ''),
      String(data.note ?? ''),
    );
    if (!ok) {
      message.warning('关闭失败，请稍后重试');
      return true;
    }
    d.value.status = '已关闭';
    opState.value = 'closed';
    message.success(XIAOZHI_TOAST.closed(d.value.no));
    return true;
  }
  if (payload.type !== '升级') return false;
  const data = (payload.data ?? {}) as Record<string, unknown>;
  // 非产研通道（理论上小智单只剩产研一档，B10）交回通用分支，不在这里吞掉
  if (!data.xiaozhiRd) return false;
  const ok = xiaozhiStore.escalateToRd(
    d.value.no,
    { name: currentHandlerName(user.roleKey, user.name), role: mapUserRole(user.roleKey) },
    false,
    {
      module: String(data.rdModule ?? ''),
      receiver: String(data.rdReceiver ?? ''),
      priority: String(data.rdPriority ?? '') as XiaozhiRdPriority,
      frontlineAccount: String(data.frontlineAccount ?? '').trim(),
      attachments: Array.isArray(data.attachments) ? (data.attachments as string[]) : [],
    },
  );
  if (!ok) {
    message.warning('升级产研失败，请稍后重试');
    return true;
  }
  d.value.status = '已升级产研';
  message.success(`已升级 · 产研（${ESCALATE_CHANNEL_TPD}）`);
  // 产研协同信息都在那个 Tab 上，升完直接切过去（与飞书升级同体例）
  processTabsRef.value?.switchTab('feishu');
  return true;
}

/** 刷机服务的操作人：当前登录人在工单数据源里的处理人名 + 履历角色（一线坐席判一线重推） */
function flashActor(): FlashActor {
  return { name: currentHandlerName(user.roleKey, user.name), role: mapUserRole(user.roleKey) };
}

/* ---- 修改刷机信息弹窗（PRD §5.6 / §5.8）与升级二线确认（§5.7） ---- */

const flashInfoModalOpen = ref(false);
const flashEscalateOpen = ref(false);

/** 下送且处理结果＝升级二线：先出确认（1013 A18） */
function onFlashEscalateL2() {
  flashEscalateOpen.value = true;
}
function onFlashEditInfo() {
  flashInfoModalOpen.value = true;
}

/**
 * 修改刷机信息弹窗的提交（1013 A12 / B1 / B8）：所选产品为自研机型 → 「重新推送」（判定 + 校验 + 推送，唯一的推送入口）；
 * 其他机型 → 「保存」（只存不推）。
 */
function flashInfoSubmitter(changes: FlashInfoChanges, push: boolean): FlashActionResult {
  return push
    ? flashStore.repush(d.value.no, flashActor(), changes)
    : flashStore.saveFlashInfo(d.value.no, flashActor(), changes);
}
function onFlashInfoDone(res: FlashActionResult) {
  if (!res.ok || res.code === 'unchanged') return;
  if (res.code === 'pushError') message.warning(res.message);
  else message.success(res.message);
}

/** 升级二线确认后：进教育刷机处理组池，履历带最近一条处理记录（1013 A18） */
function onFlashEscalateSubmit() {
  // 最近一条刷机处理记录：取刷机处理记录正文的最后一行；全文落库，二线只读展示（1014）
  const full = form.value.flashRecord ?? '';
  const record = full.trim().split('\n').filter((s) => s.trim()).pop();
  const res = flashStore.escalateToL2(d.value.no, flashActor(), record, full);
  if (res.ok) {
    processBaseline = snapshotProcess();
    message.success(res.message);
  } else {
    message.warning(res.message);
  }
}

/** 撤回（刷机单调研中）：限本次下送发起人（X30）；审核中撤回申请沿用通用口径 */
const flashIsInitiator = computed(() => {
  if (!isFlash.value) return isPrimaryHandler.value;
  if (flashStage.value === '调研中') {
    const by = d.value.flash?.state.forwardedBy;
    return isCurrentHandler(by, user.roleKey, user.name);
  }
  return isPrimaryHandler.value;
});
/** 调研中本单有无下送发起人：自动刷机成功直进回访的单没有，撤回悬停「当前无可撤回的操作」（M99） */
const flashHasForwarder = computed(() => !!d.value.flash?.state.forwardedBy);

/**
 * 刷机单处理表单形态（1014）：单子已在二线（教育刷机处理组池，含升级三线技术支持）或当前为二线 / 技术支持视角 → `l2`，
 * 按普通咨询单补齐处理要素，一线的刷机处理结论、刷机处理记录只读；其余 → `l1`。
 */
const flashFormLine = computed<'l1' | 'l2' | undefined>(() => {
  if (!isFlash.value) return undefined;
  if (flashView.value === 'l2' || flashView.value === 'tech') return 'l2';
  return d.value.flash?.state.pool === 'l2' ? 'l2' : 'l1';
});

/** 刷机单下送校验（PRD §5.4）：一线未选刷机处理结论拦下；二线按咨询单校验；空串＝通过 */
const flashForwardTip = computed(() => {
  if (!isFlash.value || flashFormLine.value === 'l2') return '';
  return form.value.flashResult ? '' : FLASH_TIP_RESULT_REQUIRED;
});
/** 处理结果＝需升级二线（仅一线）：下送改走升级二线确认（1013 A18） */
const flashForwardEscalate = computed(
  () => isFlash.value && flashView.value === 'l1' && form.value.flashResult === FLASH_RESULT_ESCALATE_L2,
);
/** 下送确认主按钮：本单已产生过回访结论＝「下送并结案」（M58） */
const flashForwardOkText = computed(() => (d.value.flash?.state.surveyConcluded ? '下送并结案' : '确认下送'));

/** 处理表单刷机字段的字段下方提示（下送被拦时写入，改动即清） */
const flashFormErrors = ref<{ flashResult?: string }>({});
watch(
  () => form.value.flashResult,
  () => { flashFormErrors.value = {}; },
);
/** 一线下送因未选刷机处理结论被拦：字段下方同步出提示（PRD §5.4「下送必填校验」） */
function onFlashForwardBlocked(tip: string) {
  if (tip === FLASH_TIP_RESULT_REQUIRED) flashFormErrors.value = { flashResult: tip };
}

/**
 * **底栏**那一枚按钮出不出 —— 只剩报备形态这一条出现条件（基线 ※29）：
 * 只给**本单主责处理人**，不跨数据范围（班组长看得到本组单、管理员看得到全租户，
 * 也只在自己是主责处理人时出）；非主责处理人不展示。本单未认领时照出、置灰
 * （见 riskUnclaimedBlocked）。有在队报备时按钮仍出，改为置灰 + 提示（见 riskReportPending）。
 */
const showRiskReport = computed(() => {
  if (riskBarForm.value !== 'report') return false;
  // M95：二线班组长可对本组刷机单发起风险报备（组员名下的单同样出，本组范围由刷机视角 l2 判定）
  if (isFlash.value && user.roleKey === 'team-leader' && flashView.value === 'l2') return true;
  return ticketUnclaimed.value || isPrimaryHandler.value;
});

/**
 * **页头「风险管控」**那一枚出不出。两支各带原来那一枚的出现条件，一条未改：
 * - **评估结论**（非投诉单）：本单有未出结论的条目，且**还没人领**或**就是我领的**
 *   （已被别人领走的由领取人给结论，不设改派 —— 「分派 / 改派」两个动作已取消）；
 * - **协同处理**（投诉单）：本单在风险工单池里，**不论该条目是否已结论**（§3.1 末行）。
 *
 * 两支都不满足就整枚不出。
 *
 * 🔴 **终态整枚不展示**（《【930】》§4.5「工单状态」行：非终态可用、终态不展示）。
 * 判据取本页既有的 `isTicketTerminated(d.status)` —— 底栏隐藏（`hideActionBar`）与
 * 结案后补充（`postClose`）读的是同一个，页头不另立一份终态表。
 * 少了这一道，终态投诉单上还点得开协同弹窗，要到提交时才被共享件的 `isRiskTicketEnded`
 * 拦回来 —— "界面允许 → 落库兜底"正是 §4.5 要避免的那一档。
 */
const showRiskControl = computed(() => {
  const form = riskControlForm.value;
  if (!form) return false;
  if (isTicketTerminated(d.value.status)) return false;
  /*
   * 投诉支 ＝ **本单在风险工单池里 ∨ 本单标记得动**（2026-09-29 补裁决）。
   * 后一支是本轮补上的：「风险标记」块里那枚「标记 / 重新标记」按钮已撤，标记改由页头承担，
   * 而池内条目只有被标成低 / 中 / 高才有 —— 只判入池的话，尚未标记与已标成「无风险」的
   * 投诉单在工单页会一个标记入口都没有。弹窗内容按数据有无分层（见 OpRiskControlModal）：
   * 没有池内条目时只出上半「风险等级」段，标完进池，下次打开自然是完整形态。
   */
  if (form === 'collab') return !!riskPoolEntry.value || canTagRisk.value;
  const item = riskOpenItem.value;
  if (!item) return false;
  // 「待分派」是 store 侧尚未改名的存储值，界面一律写「待领取」（见 OpRiskDecision.ts）
  return item.status === '待分派' || item.assignee === (user.name || '当前用户');
});

/**
 * 风险按钮的置灰条件。
 * ① **未认领**：报备形态（底栏）与协同处理形态（页头）置灰（基线 §2，见 `ticketUnclaimed`）；
 * ② **本单已有在队报备**：只对报备形态成立 —— 评估与协同两形态的出现条件不成立时按钮直接不出
 * （上面那两个 computed 已收），在这里返回 true 会让它们顶着一条说的是别的事的提示置灰在那儿。
 *
 * 🔴 **判据与 `riskReportPendingItem` 已经对齐**（2026-09-10 收口）：`riskReports.canSubmitFor`
 * 本轮收成只看 B 线，与这里那个 B 线专用的在队报备是同一批条目了。此前两者分家 ——
 * 按钮跟着合并口径的 store 走、横幅跟着 B 线走，于是一张挂着 A 线在池条目的单子
 * 会顶着「本单已有报备待评估」置灰，而 Tab 里一条报备都找不到。那道缝已经消掉。
 */
/**
 * 本单是否处于子状态「**未认领**」。
 * 基线 §2 状态 × 动作矩阵「未认领」行：「风险报备」「协同处理」两列均为 **置灰 ※29**
 * （※29：无处理人 —— 报备侧先领取再报；协同处理侧没有可承接建议的处理人，先领取或指派再协同）。
 * 「风险报备」列只管报备形态的逐状态取值，评估形态不受这一格约束。
 *
 * 取数：详情页现值（跨组调剂后落「未认领」）或工单库里的原始子状态（工单池里无人领的单）。
 */
const ticketUnclaimed = computed(() => {
  if (d.value.status === '未认领') return true;
  const row = TICKETS.find((x) => x.no === d.value.no);
  if (!!row && row.nodeStatus === '未认领' && !row.assignee) return true;
  // 930 教育刷机单：刷机单在「自动刷机中」「调研中」也可能无处理人（首推成功直进调研中、
  // 自动刷机中未落人）。《【930】风险报备》2.1 五维表「数据范围」维：本单无处理人时按未认领置灰。
  // 有处理人而当前登录人不是主责的单不走这一支 —— 那一档是「不展示」，由 showRiskReport 收。
  if (!isFlash.value) return false;
  if (STATUS_GROUP[d.value.status as TicketStatus] === '终态') return false;
  return !primaryHandlerName.value && !row?.assignee;
});
/**
 * 老四类工单可领取（用户 10-19）：本单在当前角色可见的工单池里无人认领，当前角色能进工单池且不是只读角色。
 * 只用于从工单池进入时的自动领取；处理页底栏不出「领取」（老四类未认领整条底栏不渲染，见 `hideActionBar`）。
 */
const generalClaimable = computed(() => {
  if (isFlash.value || isXiaozhi.value) return false;
  if (user.hiddenTabs.includes('pool') || user.role.readonlyTickets) return false;
  const row = TICKETS.find((x) => x.no === d.value.no);
  return inVisiblePool(row, user.roleKey);
});
/** 本页此刻「待领取」：刷机单领取视角 ∨ 小智单可领取 ∨ 老四类可领取 —— 三类共用一个出口 */
const pageClaimable = computed(() => {
  // 【1215】自动派单池的单由系统派出，处理页不提供领取
  const row = TICKETS.find((x) => x.no === d.value.no);
  if (row && !useDispatchStore().inClaimablePool(row)) return false;
  return flashView.value === 'claim' || xiaozhiClaimable.value || generalClaimable.value;
});

/**
 * 未认领共用门控（F5，判据见 `poolClaim.ts` 的 `unclaimedGateOf`）：能领取的小智 / 刷机单底栏只出「领取」，
 * 其余未认领一律不渲染底栏；两种情形处理表单都只读。刷机单只认子状态「未认领」且无处理人（无主的自动刷机中 / 调研中不在此列）。
 */
const unclaimedGate = computed(() => unclaimedGateOf({
  unclaimed: isFlash.value ? d.value.status === '未认领' && !d.value.lastHandler : ticketUnclaimed.value,
  claimable: pageClaimable.value,
  claimOnPage: isFlash.value || isXiaozhi.value,
}));
/** 未认领时各写 Tab 只读（F5）；其余沿用刷机视角的逐 Tab 写权 */
const UNCLAIMED_TAB_WRITABLE: Partial<Record<ProcessTabKey, boolean>> = {
  process: false, contact: false, appointment: false, risk: false, feishu: false, tech: false,
};
const tabWritableOverride = computed(() => (unclaimedGate.value || refundReadonlyView.value ? UNCLAIMED_TAB_WRITABLE : flashTabWritable.value));

/** 底栏报备形态的未认领置灰 */
const riskUnclaimedBlocked = computed(
  () => riskBarForm.value === 'report' && ticketUnclaimed.value,
);

const riskReportPending = computed(
  () => riskUnclaimedBlocked.value
    || (riskBarForm.value === 'report' && !riskReports.canSubmitFor(ticketNo.value)),
);

/**
 * 置灰的**原因原文**，交给底栏呈现（底栏自己不写死，见 OpActionBar 的 `riskForbiddenTip`）。
 * 未认领先于在队报备判（《【930】》§4.4 置灰提示语）。
 * 在队报备分两态写：**待领取**＝还没人接，等的是队列；**已领取**＝活在某个客诉专员手上，该找的是这个人。
 * 一句笼统的「已有报备待评估」把这两件事说成一件，二线不知道该等还是该催、催谁。
 */
const riskForbiddenTip = computed(() => {
  if (riskUnclaimedBlocked.value) return '本单尚未认领，领取后可发起报备';
  const r = riskReportPendingItem.value;
  if (!r) return '';
  return r.status === '评估中'
    ? `本单报备已由 ${r.assignee || '客诉专员'} 领取，评估中，出结论后可再发起`
    : '本单已有报备待评估，出结论后可再发起';
});

/**
 * 页头「风险管控」的置灰与悬停原文 —— **沿用原底栏协同形态那两条**（《【930】》§4.5
 * 「工单状态」行：未认领、已转出置灰）：
 * ① **未认领** —— 基线 §2「未认领」行的「协同处理」格 ※29：没有可承接建议的处理人，
 *    先领取或指派再协同；
 * ② **已转出** —— 单子在售后手上、客服侧冻结，判据读的就是底栏 `isTransferred`
 *    那个值（`opState === 'transferred'`，由 `useTicketOperation` 一处产出），
 *    悬停原文取共享的 `FLASH_GATE_TIPS.transferred`，与底栏逐字同一句。
 *
 * 评估那一支不设置灰：它的出现条件不成立时按钮直接不出。
 * 终态更不在这里 —— 那一档是「不展示」，由 `showRiskControl` 收。
 */
const riskControlTransferred = computed(() => opState.value === 'transferred');
const riskControlBlocked = computed(
  () => riskControlForm.value === 'collab'
    && (ticketUnclaimed.value || riskControlTransferred.value),
);
const riskControlTip = computed(() => {
  if (!riskControlBlocked.value) return '';
  // 未认领先于已转出判：与底栏「未认领先于在队报备」同一个先后次序
  if (ticketUnclaimed.value) return '本单尚未认领，领取或指派后可协同处理';
  return FLASH_GATE_TIPS.transferred;
});
/** 页头「风险管控」弹窗的开关 */
const riskControlOpen = ref(false);

/** 风险侧统一的时刻格式（`YYYY-MM-DD HH:mm`），四个风险 store 与履历记录共用这一把 */
function riskNowStamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

function onRiskReport(payload: {
  reason: string;
  category: string | null;
  desc: string;
  attachments: string[];
}) {
  const at = riskNowStamp();
  const created = riskReports.submit({
    ticketNo: ticketNo.value,
    reason: payload.reason as import('@/stores/riskReports').ReportReason,
    category: payload.category as import('@/stores/riskReports').RiskCategory | null,
    desc: payload.desc,
    attachments: payload.attachments,
    by: user.name || '当前用户',
    byRole: user.role.name || '二线专员',
    at,
  });
  if (!created) {
    // 走到这里只剩一种可能：本单已有一条**在队报备**（门控收成只看 B 线之后，
    // A 线的在池条目不再挡这条路）。提示与底栏置灰用同一句，两处不各说一套
    message.warning(riskForbiddenTip.value || '本单已有报备待评估，出结论后可再发起');
    return;
  }
  const limitText = REPORT_ASSESS_LIMIT_MIN % 60 === 0
    ? `${REPORT_ASSESS_LIMIT_MIN / 60} 小时`
    : `${REPORT_ASSESS_LIMIT_MIN} 分钟`;
  message.success(`已提交报备，客诉专员将在 ${limitText} 内给出结论`);
  processTabsRef.value?.switchTab('risk');
}

/**
 * 当前角色在这张单上**看不看得到「风险报备」Tab** —— 标题行两枚风险状态标、
 * 风险处理建议行与 Tab 圆点的渲染门控。
 *
 * 🔴 **入口与正文必须同一个判据**（2026-09-11 D-23 / D-24）：风险处理建议行上的
 * 「查看风险处理建议」是 `switchTab('risk')`，而 Tab 条上这一枚
 * 对**一线坐席**与**工单运营**根本不渲染（`TAB_ROLE_DENY.risk`，真源＝基线 §3.1
 * 「打标结果…**一线坐席仍不可见**」与「**工单运营不给** —— 它连风险词命中页都看不到」）。
 * 页头这几处此前只判 `user.role.frontline`（只挡住一线）或干脆不判角色，
 * 于是这两个角色能从页头把风险报备正文整块调出来：报备人、风险类型、风险描述全文、
 * 附件、打标备注全部可见。标题行两枚标同走这道门 —— 它们本身不是入口，
 * 但等级与「报备中」也是基线 §3.1 点名这两个角色不可见的信息。
 *
 * 判据不在这里另写一张角色表 —— 直接问 `isProcessTabVisible`，与 Tab 条同源；
 * 另写一张迟早与 `TAB_ROLE_DENY` 分家，那就是同一个洞换个地方再开一次。
 *
 * ⚠️ 这是**入口层**那一道；根上那一道在 `OpProcessTabs.switchTab`（拒绝切到不可见 Tab），
 * 两层都要 —— 只有入口层挡不住 `?tab=risk` 深链。
 */
// 🔴 `isXiaozhi` 必须传：本函数与 Tab 条同源，Tab 条那边小智单的 risk 是**单维**关掉的（D18）。
// 不传就又回到「Tab 条上没有这一枚、页头却给了个按钮把正文调出来」那个绕过口 —— 这里的
// 角色黑名单只挡得住小智坐席，二线班组长 / 管理员打开小智单照样拿得到入口。
const canViewRiskTab = computed(
  () => isProcessTabVisible('risk', d.value.type, user.roleKey, { isXiaozhi: isXiaozhi.value, isFlash: isFlash.value, isRefund: isRefund.value }),
);

/* ==================== 标题行的两枚风险状态标（《【930】》§5A.3 / §3.2 可见性） ====================
 *
 * 落点＝**页头标题行**（状态 · 类型 · 优先级 之后、标题文本之前），两枚：
 * 风险等级（高危 / 中危 / 低危）· 报备中。详情（标记人 / 标记时间 / 风险备注 /
 * 报备正文 / 风险处理建议）一律去「风险报备」Tab 的「风险标记」块看，那里本就完整。
 *
 * 🔴 **判据与文案整套复用工单列表的行内标**（`TicketRichList.riskGradeOf` /
 * `riskReportingOf`），不在这里另写一份：等级走 `riskTags.ticketGradeOf`
 * （§6.1 跨条目取最高、同一条改判以最新为准），报备中走 `riskReports.isReporting`
 * （纯派生＝本单有没有一条在队报备）。两处各算一次的话，同一张单会在列表与工单页
 * 显示两个等级 —— 那是本仓库为「等级四处各存一份字面量」栽过的同一个坑。
 *
 * 【「无风险」不出】与列表一致：标题行只承担"有等级 / 在报备"这两种要喊一声的态；
 * "有人看过、判定没风险"这一档仍在「风险标记」块里看得到，不占标题行的横向空间。
 *
 * 【可见性】一线坐席不可见（基线 §3.1，一线的列表、详情与通知里都不出现风险等级），
 * **工单运营也不给**（§3.1「它连风险词命中页都看不到」）—— 后者靠 `canViewRiskTab`
 * 与 Tab 条同源，不另写角色表；与下面的风险处理建议行逐条同一道门控。
 */
const showTitleRiskTags = computed(() => !user.role.frontline && canViewRiskTab.value);

/** 工单级风险等级；口径整条走 store，本页不自己比大小 */
const titleRiskGrade = computed(
  () => (showTitleRiskTags.value ? riskTags.ticketGradeOf(ticketNo.value) : null),
);

/** 「报备中」＝ 本单有一条在队报备（待领取 / 评估中），出结论后自动撤下 */
const titleRiskReporting = computed(
  () => showTitleRiskTags.value && riskReports.isReporting(ticketNo.value),
);

/**
 * 工单上的「建议标记」（《【930】》§3.3）：历次协同处理勾选项的并集，人不直接摘。
 *
 * 【两道渲染门控】
 *   · **一线不可见**（基线 §3.1）：一线的工单列表、详情与通知里都不出现风险侧的标记；
 *   · 🔴 **工单进终态即不再渲染**（PRD §6.5 G3 写的唯一撤下时机，2026-09-11 补）。
 *     标记的语义是"**接下来要做的事**"，而终态单没有接下来 —— 挂着「转交专员 / 每日跟进」
 *     的已结案单，读的人分不出那是一件没做完的活还是一条历史留痕，
 *     而这条标记本身**没有回执动作**（G3），谁也摘不掉它。
 *
 * 🔴 **只改渲染门控，不动数据**：`riskCollab` 里那几条协同记录一条不删 ——
 * 建议事项是历次协同的痕迹，终态单的「风险报备」Tab 里协同记录块照常查得到，
 * 撤下的只是页头这条常驻提示行。
 */
const riskAdviceMarks = computed(() => {
  if (user.role.frontline) return [];
  // 🔴 与上面两条横幅同一道门控：看不到「风险报备」Tab 的角色不渲染这条 ——
  // 它上面的「查看协同记录」同样是通向该 Tab 正文的入口（基线 §3.1）。
  if (!canViewRiskTab.value) return [];
  if (isTicketTerminated(d.value.status)) return [];
  return riskCollab.marksOf(ticketNo.value);
});

/**
 * 「风险报备」Tab 上的状态圆点 —— **"报备中"在页头的唯一表达**（基线 ※29 / 《【930】》§3.2）。
 *
 * 报备是**正交标记**、不落子状态：本单状态一格不动、SLA 不停钟、处理人照常处理。
 * 正因为工单本身"看不出任何变化"，「报备中」必须在页面上有落点，否则报备人切回这张单
 * 会以为自己没报成功，于是重复报或直接打电话催。
 *
 * 🔴 页头原本还有一条「风险报备待领取 · 已等待 N」的提示行，已整行删除：
 * 这件事在本页已有四处承担（本圆点、Tab 内的在队只读卡与等待时长、底栏「风险报备」按钮
 * 置灰 + 悬停提示、工单列表行内标），再占页头一行只是重复。**报备超时也收在这一枚点上**
 * —— 点转红即"已超处置时限"，别再往页头加第二个表达。
 *
 * 判据与那条提示行同源，一处不改：`canViewRiskTab` + `riskReportPendingItem`。
 *   · 看不到「风险报备」Tab 的角色（一线坐席 / 工单运营，`TAB_ROLE_DENY.risk`）
 *     连这枚点都不出 —— 否则点得亮、切不进去；
 *   · **只认 B 线的报备**（`riskReportPendingItem` 判 `source === '二线报备'`）：
 *     A 线自动进池的条目不是谁报上来的，让它点亮这枚点等于说一件没发生的事，
 *     A 线的情况由下面的「风险打标」行呈现。
 *
 * 报备超时最急（红），其次是有在队报备或有新的风险处理建议（橙）。
 * 无在队报备时给空对象而不是 undefined：Tab 侧只认"有没有这个 key"，空对象即一个点都不出。
 */
const processTabDots = computed<Partial<Record<ProcessTabKey, 'warn' | 'danger'>>>(() => {
  const r = canViewRiskTab.value ? riskReportPendingItem.value : null;
  if (r) return { risk: riskReports.isOverdue(r) ? 'danger' : 'warn' };
  if (riskAdviceMarks.value.length) return { risk: 'warn' };
  return {};
});

/**
 * 第八类「风险结论」的**五件 → 工单处理履历**（《【720】》§3.2 / §4.4，《【930】》§6.3）。
 *
 * 【为什么是"投影"而不是提交时直接 push】五件里没有一件是"当前处理人自己做的"：
 * 报备是二线报的、打标与评估与协同是客诉专员做的，而要读这几条履历的往往是**另一个人**
 * —— 两端天然是两次登录。履历（`timeline`）是按工单现搭的**内存态**，换一次登录就回到种子；
 * 风险结论落在 `stores/riskHistory.ts` 那份持久化记录里，故让履历**从记录投影**，
 * 换谁登录、刷新几次都补得回来。
 *
 * 🔴 **这里只投影、不落库**。落库口全仓只有一个：`riskHistory.recordRiskHistory()`，
 * 由四个产出点（`riskQueue.recordTag` / `riskReports.submit` / `riskPool.assess` /
 * `riskPool.coordinate`）调用。此前这一段是"协同处理专用"的投影，于是第八类只收到了
 * **五件里的一件**，另外四件一条都没有 —— 文档说收五件、代码只收一件。
 * **不要在别处再写第二个 `category: 'risk'` 的 `pushEntry`**，散着写下次仍然会漏。
 *
 * 【幂等】按记录 id 认（`riskRecordId`），投影多少次结果都一样；
 * 不再按"数已有几条"补差额 —— 五类混排之后那个判据会数错。
 */
/**
 * 这一跳的**升级说明**（评估弹窗里那段自由文本）。
 *
 * 【为什么要绕去池里取】第八类的记录**故意不存自由文本**（《【720】》§4.4 第 3 条：
 * 升级说明留在评估记录里、不进风险结论正文）。但第 2 类「关联单」是另一类，
 * 《【830】》既有口径的那句话里带着「升级原因：…」（见 `useTicketOperation.addEscalatedComplaint`）——
 * 两类口径不同，故这里按单号 + 派生单号回池里认领那条评估记录，取它的 `advice`。
 * 认不到就整段省掉那半句，**不编一个理由**。
 */
function escalateAdviceOf(ticketNo_: string, derivedNo: string): string {
  return riskPool.items.find(
    (i) => i.ticketNo === ticketNo_ && i.assessment?.escalatedToNo === derivedNo,
  )?.assessment?.advice?.trim() ?? '';
}

/**
 * 「升级」派生新投诉单那一跳的**第 2 类「关联单」履历**。
 *
 * 🔴 **这一条此前只有注释、没有代码**：`riskPool.assess` 里写着「照《【830】》既有口径另落一条」，
 * 而全仓 `category: 'relate'` 的产出点只有 `useTicketOperation.addEscalatedComplaint` 一个 ——
 * 它挂在工单页底栏的「升级投诉」按钮上，**风险评估这条路根本走不到它**。
 * 于是现场评估判「升级」派生出的新单，第 8 类有可点跳的单号 chip、第 2 类一张卡都没有，
 * 《【720】》验收 T4「新投诉单号两处一致且都可点跳」在**现场产生的升级上只有一处存在**。
 * 种子单看不出来，是因为种子履历（`mock/ticketDetail.ts` 的 `er1` / `er2`）自带两张 relate 卡。
 *
 * 【为什么落在投影里而不是落在 `riskPool.assess` 里】履历（`timeline`）是**按工单现搭的内存态**，
 * 而评估最常发生在风险监控页 —— 那一刻原单的工单页可能根本没打开，`assess` 里 push 进去的
 * 那一条没有落点。第 8 类为此走的就是"落持久化记录 → 工单页投影"这条路，
 * 关联单这一条**同源投影**才能保证两处的单号必然是同一个值（都取 `r.derivedNo`），
 * 不会再出现一处有、一处没有。
 *
 * 【幂等】按 `${记录 id}-relate` 认，与第 8 类那一条各认各的，投影多少次结果都一样。
 */
function pushEscalationRelateEntry(r: RiskHistoryRecord, derivedNo: string) {
  // 新单可能是静态样本里的（种子那批已评估条目），也可能是本次会话现场派生的
  const t = TICKETS.find((x) => x.no === derivedNo) ?? derivedTickets.find(derivedNo);
  const advice = escalateAdviceOf(r.ticketNo, derivedNo);
  pushEntry(timeline.value, {
    category: 'relate',
    action: 'relate',
    who: r.by,
    role: toTlRole(r.byRole),
    // How 徽章与 830 那一处同词：读的人分不出"谁点的按钮"，也不该被要求分得出
    how: '升级投诉',
    when: r.at,
    what: `原单升级为投诉，已生成新投诉单并双向关联。${advice ? `升级原因：${advice}` : ''}`,
    riskRecordId: `${r.id}-relate`,
    relatedTicket: {
      no: derivedNo,
      // 派生单全量继承原单信息，故标题与原单同；解析不到时也只回落到原单标题，不编一个
      title: t?.title ?? d.value.title,
      type: '投诉',
      typeColor: '#EF4444',
      status: t?.nodeStatus ?? '未认领',
      statusColor: '#1A6FFF',
      builder: r.by,
      createdAt: r.at,
    },
  });
}

function syncRiskTimeline() {
  const seen = new Set(timeline.value.map((e) => e.riskRecordId).filter(Boolean));
  riskHistory.recordsOf(ticketNo.value).forEach((r) => {
    /*
     * 一条记录最多投影出两条履历：第 8 类那一条恒有，第 2 类「关联单」只在
     * **真派生了新单**时才有（见 `pushEscalationRelateEntry`）。两条**各认各的幂等键**，
     * 不共用一个 —— 共用的话，先有其一的历史缓存会把另一条永久挡在门外。
     */
    if (r.derivedNo && !seen.has(`${r.id}-relate`)) pushEscalationRelateEntry(r, r.derivedNo);
    if (seen.has(r.id)) return;
    pushEntry(timeline.value, {
      category: 'risk',
      action: RISK_TL_ACTION[r.kind],
      who: r.by,
      role: toTlRole(r.byRole),
      how: r.how,
      when: r.at,
      what: r.what,
      riskRecordId: r.id,
      /*
       * 《【720】》§5.1 的**四样 chip**，取值在落库时已由 `riskHistory.renderChips` 固化，
       * 这里只做改名搬运（`conclusion` → `riskConclusion` …）：`TimelineEntry` 是八类共用的
       * 一张扁平结构，风险这一类的字段必须带 `risk` 前缀才不会和别的类撞名。
       * 🔴 **不在这里算 chip 取值**：一算就成了"落库一份、投影再算一份"，两处必然分叉。
       */
      ...(r.conclusion ? { riskConclusion: r.conclusion } : {}),
      ...(r.gradeFrom && r.gradeTo ? { riskGradeFrom: r.gradeFrom, riskGradeTo: r.gradeTo } : {}),
      ...(r.advices?.length ? { riskAdvices: [...r.advices] } : {}),
      ...(r.derivedNo ? { riskDerivedNo: r.derivedNo } : {}),
    });
  });
}
watch(
  [ticketNo, () => riskHistory.countOf(ticketNo.value)],
  () => syncRiskTimeline(),
  { immediate: true },
);
/**
 * 回传上次写进表单的值。
 *
 * 🔴 **它已经不是写入门控**（2026-10-08 拍板拆掉三道门之后）：回传按最新结论写，
 * 不再拿"字段里躺着的是不是我上次写的那个"做判据。**留着它只为一件事** ——
 * 《【720】》第八类 ⑤ 分得清"这一格是回传写的还是坐席自己填的"
 * （见 `recordAgentRiskLevelChange` 的判据 ②）：没有它，回传写进去的那个值
 * 会在下一次保存时被记成「坐席在工单侧填写」，等于把系统写的字记到人头上。
 * 故**不能删**，`level` 的 `undefined`（回传没写过）与 `''`（回传写了空）两态也必须分开。
 *
 * 【局限】记忆随页签存活（前端内存态，页签关闭或整页刷新即丢），届时回传自己写进去的那一格
 * 会在下一次保存时被误记成坐席填写；落地时须把「上次回传值」随工单持久化。
 */
const riskWriteBack = ref<{ ticketNo: string; flag?: ProcessFormDraft['riskFlag']; level?: ProcessFormDraft['riskLevel'] }>({ ticketNo: '' });
watch(
  // 监听结论本身而不是只在挂载时跑一次：工作区里工单页与风险监控页是两个常驻页签，
  // 在监控页打完标再切回来，这一单的核实结论已经变了，只在挂载时读会停在旧结论上。
  riskConclusion,
  (v) => {
    // 步 1 · 有没有核实结论要写：没有 → 整条跳过
    if (!v) return;
    const f = form.value;
    // 工单号变了记忆整块重置——记忆是按单持有的，串单就成了拿另一张单的值做判据
    const mem = riskWriteBack.value.ticketNo === v.ticketNo ? riskWriteBack.value : { ticketNo: v.ticketNo };
    const patch: Partial<ProcessFormDraft> = {};
    /*
     * 步 2 · **按最新结论写**（2026-10-08 用户拍板，整条替掉原来那三道门：
     * ⒜「空才可写」、⒝「只覆盖自己上次写的那个值」、⒞「不回退棘轮」）。
     * 现行口径一句话：**覆盖处理人自填、可升可降、取空即清空**。
     *
     * 🔴 **这是 930 回传路径专属的例外，不是把棘轮全局废了**：《【915】》那本与它在别处的
     * 落点（含 `riskQueue` / `riskTags` 两侧的算法）一个字未动，只有"风险处理人的结论
     * 回写到工单侧风险字段"这一下不再走棘轮。
     * 【为什么敢不回退】非投诉单的工单侧风险等级本来就是风险处理人写的，他改判成更低一档
     * 就是他现在的结论，拿上一次的自己把这一次挡住没有道理。降级也不是悄悄发生 ——
     * 门拆掉之后工单侧那一格**恒等于最新的标记结论**，那条爬坡由「风险报备」Tab ·
     * 「风险识别」块的**标记记录**完整记着（谁、什么时候、从哪一档改到哪一档）。
     */
    if (v.flag && v.flag !== f.riskFlag) {
      patch.riskFlag = v.flag;
    }
    /*
     * 等级：`v.grade` 为空即**清空**（风险处理人改判「无风险」那一路）。
     *
     * 🔴 **原来那道「只在 nextFlag ＝ 有风险 时才写」已拆掉**，理由分两头：
     *   · 「取空则清空」这条新口径恰恰要走「无风险」这一档，把它拴在 flag 上就永远清不掉；
     *   · 那道门当初是防"等级字段在面板上不渲染、塞进去就成了看不见也改不掉的脏数据"
     *     —— 该隐患已由上方 `riskConclusion` 的落笔处理掉：**有等级即判「有风险」**，
     *     凡是写得进等级的那一次，面板上那一格必然同时被打开。清空那一次不产生任何
     *     看不见的值，自然也无须这道门。
     */
    const nextLevel: ProcessFormDraft['riskLevel'] = v.grade ?? '';
    // 🔴 没人判过时一个字都不写：那不是"判成了无风险"，见 `riskConclusion`
    if (v.judged && nextLevel !== f.riskLevel) {
      patch.riskLevel = nextLevel;
    }
    // 步 5 的只读提示行不在这里落笔：它是风险面板（补充处理 · 风险）上的一行只读文字，
    // 由面板自己按单从 store 取（riskTags.ticketVerificationOf），不进 form、不参与必填校验。
    // 写在这里就成了"表单里躺着一行不是字段的字"，它恰恰必须在被挡住时也照常显示。
    // ⚠️ 报备评估**没有**对应的第二行了：二选一之后评估不回传风险字段（930 N1），
    // 结论全文改在「风险监控」Tab · 评估结果区块呈现。
    riskWriteBack.value = {
      ticketNo: v.ticketNo,
      // 本次没写进去则沿用上一次的记忆：这一次被挡住，不代表上一次写的那个值也不是我写的
      flag: patch.riskFlag ?? mem.flag,
      level: patch.riskLevel ?? mem.level,
    };
    if (!Object.keys(patch).length) return;
    form.value = { ...f, ...patch };
  },
  { immediate: true },
);


function onContact(type: 'call' | 'sms' | 'email', value: string) {
  if (type === 'sms') {
    smsPhone.value = value;
    smsModalOpen.value = true;
    return;
  }
  emailTo.value = value;
  emailModalOpen.value = true;
}

function onSmsSubmit(payload: {
  phone: string;
  templateName: string;
  templateKind: SmsTemplateKind;
  content: string;
}) {
  // 上传邀请：链接由容联云生成并持有，工单侧不落库、不接收推送；
  // 客户上传的文件在打开「附件历史」·「客户上传」子页签时按关联 ID 拉取呈现
  let tail = '';
  if (payload.templateKind === 'attachRequest') {
    tail = ' | 已发送附件上传链接';
  }
  tabData.value.contactRecords.unshift({
    id: `c-${Date.now()}`,
    kind: 'sms',
    title: '短信发送',
    emoji: '💬',
    operator: user.name || '当前坐席',
    when: formatNow(),
    metaPrefix: '发送人',
    summary: `接收号码: ${payload.phone} | 状态: 发送成功 | 模板: ${payload.templateName}${tail}`,
    smsContent: payload.content,
  });
  syncContactedAfterOutreach();
  processTabsRef.value?.switchTab('contact');
  message.success(`短信已发送至 ${payload.phone}`);
}

/** 电话挂断后写入联系记录并解锁关闭（PRD-915 补充与催单 §10.1：对客联系自动置已联系） */
watch(
  () => cti.callSession,
  (cur, prev) => {
    if (!prev || cur || prev.ticketId !== ticketNo.value) return;
    // 拨号阶段取消不落记录；振铃未接 / 接通后挂断均写入联系记录
    if (prev.status === 'dialing') return;
    const endedAt = Date.now();
    const connected = prev.status === 'connected' && prev.connectedAt != null;
    const stamp = (ms: number) => {
      const d = new Date(ms);
      const p = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    };
    tabData.value.contactRecords.unshift({
      id: `c-${Date.now()}`,
      kind: 'call',
      title: connected ? '外呼联系' : '外呼',
      emoji: '📞',
      operator: user.name || '当前坐席',
      when: formatNow(),
      summary: buildCallContactSummary(prev.phone, prev, endedAt),
      callSpan: {
        startedAt: stamp(prev.startedAt),
        connectedAt: connected && prev.connectedAt ? stamp(prev.connectedAt) : undefined,
        endedAt: stamp(endedAt),
      },
    });
    syncContactedAfterOutreach();
    processTabsRef.value?.switchTab('contact');
  },
);

function onEmailSubmit(payload: { to: string; subject: string }) {
  tabData.value.contactRecords.unshift({
    id: `c-${Date.now()}`,
    kind: 'email',
    title: '邮件发送',
    emoji: '📧',
    operator: user.name || '当前坐席',
    when: formatNow(),
    metaPrefix: '发送人',
    summary: `收件邮箱: ${payload.to} | 状态: 发送成功 | 主题: ${payload.subject}`,
  });
  syncContactedAfterOutreach();
  processTabsRef.value?.switchTab('contact');
  message.success(`邮件「${payload.subject}」已发送至 ${payload.to}`);
}

// —— 顶部速览带：统计宫格双层下钻 ——
const statModalKey = ref<InsightModalKey | null>(null);
const statTable = computed(() =>
  statModalKey.value ? d.value.insightDetails[statModalKey.value] : null,
);
// 弹窗「查看完整记录」跳向的 Tab + 文案
const STAT_VIEW_ALL: Record<Exclude<InsightModalKey, 'contact'>, { tab: ProcessTabKey; label: string }> = {
  history: { tab: 'customerHistory', label: '在「客户历史工单」中查看全部' },
  complaint: { tab: 'customerHistory', label: '在「客户历史工单」中查看全部' },
  recent30: { tab: 'customerHistory', label: '在「客户历史工单」中查看全部' },
};
const statViewAllLabel = computed(() => {
  if (!statModalKey.value || statModalKey.value === 'contact') return '';
  return STAT_VIEW_ALL[statModalKey.value].label;
});
const statModalWidth = computed(() => (statModalKey.value === 'contact' ? 960 : 760));

function onOverviewSelect(action: InsightAction) {
  if (action.kind === 'modal') {
    statModalKey.value = action.modalKey;
  } else {
    processTabsRef.value?.switchTab(action.tab);
  }
}
function onStatViewAll() {
  // contact 无「查看完整记录」跳转，其余三类才有对应 Tab
  if (!statModalKey.value || statModalKey.value === 'contact') return;
  processTabsRef.value?.switchTab(STAT_VIEW_ALL[statModalKey.value].tab);
  statModalKey.value = null;
}
function onStatOpenTicket(no: string) {
  message.info(`打开工单 ${no}`);
}

const createOpen = ref(false);
const createPrefill = ref<CreateTicketPrefill | null>(null);
const activeCreateWork = ref<CreateWorkItem | null>(null);

function buildOperationWork(context: CreateWorkContext): CreateWorkItem {
  const id = `op-${crypto.randomUUID()}`;
  return {
    id,
    owner: user.account || `role:${user.roleKey}`,
    identity: `${context.action}:${context.source?.no || context.scene}`,
    context: copy(context),
    aftersaleOpen: false,
    savedInput: '',
    status: 'editing',
  };
}

function openOperationCreate(
  action: Exclude<CreateWorkAction, 'create' | 'aftersale'>,
  prefill: CreateTicketPrefill,
  extra: Partial<CreateWorkContext> = {},
) {
  const context: CreateWorkContext = {
    action,
    scene: 'general',
    source: copy(d.value),
    prefill: copy(prefill),
    ...extra,
  };
  activeCreateWork.value = buildOperationWork(context);
  createPrefill.value = context.prefill ?? null;
  createOpen.value = true;
}

async function submitOperationCreate(ticket: Ticket, processAfter: boolean, alreadyDispatched = false) {
  const item = activeCreateWork.value;
  if (!item) throw new Error('本次办理上下文已失效，请关闭弹窗后重新发起。');
  if (item.status === 'submitting') throw new Error('正在提交，请勿重复操作。');
  item.status = 'submitting';
  item.error = undefined;
  try {
    const result = submitWorkTicket(item, ticket, processAfter, alreadyDispatched);
    item.resultNo = result.no;
    item.status = result.phase === 'complete' ? 'complete' : 'unknown';
    if (item.status !== 'complete') throw new Error(`工单 ${result.no} 已生成，结果待核对，请勿重复创建。`);
    if (processAfter) await router.push(`/tickets/${encodeURIComponent(result.no)}`);
  } catch (error) {
    const receipt = creationReceipt(item.id);
    item.resultNo = receipt?.no;
    item.status = receipt ? receipt.phase === 'complete' ? 'complete' : 'unknown' : 'editing';
    item.error = error instanceof Error ? error.message : '创建失败，当前输入已保留。';
    throw error;
  }
}

/**
 * 刷机、个册退费和小智由 CreateTicketModal 的专属服务先完成建单及派单，再发出 created。
 * 普通派生工单已经由 submitHandler 完成公共编排，状态为 complete，此处直接跳过；
 * 专属工单则补齐原单状态、双向关系、SLA、升级通知和幂等回执，并明确禁止重复派单。
 */
async function onOperationCreated(ticket: Ticket, processAfter = false) {
  if (!activeCreateWork.value || activeCreateWork.value.status === 'complete') return;
  try {
    await submitOperationCreate(ticket, processAfter, true);
  } catch (error) {
    message.error(error instanceof Error ? error.message : '派生工单已创建，原单编排失败，请核对后重试');
  }
}

function openChildCreate() {
  openOperationCreate('transfer', buildChildTicketPrefill(d.value));
}

function openReopenCreate() {
  openOperationCreate('reopen', buildReopenTicketPrefill(d.value));
}

/**
 * 被接管：本单已因升级而关闭，业务已转到新单。
 * 按 Zendesk 合并口径**整页锁只读**——底部操作栏不出、Tab 只读、头部动作禁用，
 * 只留横幅上的「打开新单」。不这么做，催单/补充/再投诉就可能落在这张作废的旧单上。
 */
const supersededBy = computed(() => resolveSupersededBy(d.value));
/** 被接管子状态（已转 / 已升级）：业务已由新单承接，关联未写入时同样整页只读 */
const SUPERSEDED_STATUSES = ['已转咨询', '已转建议', '已转商机', '已升级投诉', '已升级外投'];
const supersededLocked = computed(() => !!supersededBy.value || SUPERSEDED_STATUSES.includes(d.value.status));
/**
 * 只读态（**整页冻结**）：一线视角 / **已转…**（业务转到新单）/ **只读角色**（工单运营）。
 * 注意**关闭类终态不在此列**——已结案 / 已关闭 / 已强结的单仍保留头部动作
 * （升级投诉 / 关联售后 / 新建补充；催单不给），
 * 补充/催单走 §5.2「建新单承接」。
 */
/**
 * **整页锁死**：已转咨询 / 已转建议 / 已转商机（业务已转到新单）/ 只读角色（工单运营）。
 *
 * ⚠️ **一线视角不在此列**（2026-08-18 修正）——它锁的是**底栏的二线流转动作**
 * （下送/升级/调剂/委派/挂起/关闭/强结），由 hideActionBar 单独管。
 * 头部那一排一线本来就有权限：**升级投诉**一线可升非投诉单、**取消工单**给一线坐席 + 小智坐席
 * （1130 D20a，基线原写「一线唯一」）、
 * **新建补充 / 催单**是一线主动作。之前把一线视角接进来，导致整排按钮
 * 在一线视角下全被置灰、提示还错成"本单已被新单接管"。
 */
const pageReadonly = computed(
  () => supersededLocked.value || !!user.role.readonlyTickets,
);

/**
 * 一线视角：底栏不出、Tab 只读，但**头部的客户侧两枚照常可用** ——
 * 「新建补充」「催单」正是一线的主动作，跟着 pageReadonly 一起置灰是错的。
 *
 * 判据是**当前角色**，不是当前工单。此前读工单上的 `frontlineDemo` 字段，
 * 而 12 张 mock 单里 11 张带着它 —— 于是任何角色打开这些单都被当成一线，
 * 底栏整条不出、Tab 全只读，头部六枚也因走一线分支而四角色完全相同。
 */
const isFrontlineView = computed(() => !!user.role.frontline);

/**
 * 客户侧录入（新建补充 / 催单）什么时候被锁：
 * 只有**转单三态**（本单已作废、业务在新单上）与**只读角色**（工单运营）会锁。
 * 一线视角**不锁** —— 它锁的是流转，不是客户诉求录入。
 */
const customerEntryLocked = computed(
  () => !!supersededBy.value || !!user.role.readonlyTickets,
);

/**
 * 客户侧两枚的角色可见性（PRD-915 补充与催单 §4.1，基线 §4 ※21a）：
 * - 新建补充：**一线 + 二线**（二线自己也联系客户，客户在电话里补的东西他就地录入）
 * - 催单：**一线坐席 + 小智坐席**（1130 D20a，基线原写「一线唯一」）——
 *   登记的是"客户来催"这个进线事件；二线是处理人，不必自己给自己记，
 *   小智坐席同样在 IM 上接进线，故与一线同档
 * - 新建补充：除工单运营 / 质检外都给（※21a 0826 放开）
 */
// 第二个参数是**单维**（1130 PRD §5.1 / §9）：小智单上不出升级投诉，与「谁在看」无关
const headerRoleGate = computed(() => headerActionsByRole(user.roleKey, isXiaozhi.value));
// 技术支持只接手升级到本组的刷机单（沿用咨询单）；其余刷机单只读查看，页头不出新建补充（M92 / M104）
const canSupplement = computed(() => headerRoleGate.value.supplement
  && !(isFlash.value && user.roleKey === 'tech-support' && flashView.value !== 'tech'));
const canDunning = computed(() => headerRoleGate.value.dunning);
// 刷机单只读查看：二线只出新建补充，一线出催单 / 新建补充 / 关联投诉（M71 / M83）
const canEscalateComplaint = computed(
  () => headerRoleGate.value.escalateComplaint
    && (!flashView.value || flashHeaderEscalateVisible(flashView.value, user.roleKey)),
);
/**
 * 本单底栏上有没有「风险报备」按钮（※8a 拦截提示二选一的判据）。
 * 刷机单只在二线视角出（待领取 / 只读查看不出办理按钮）；老工单照旧。
 */
const riskReportButtonShown = computed(
  () => riskBarForm.value === 'report' && showRiskReport.value
    && (!isFlash.value || flashView.value === 'l2'),
);
/**
 * 基线 ※8a：**非投诉单 → 投诉单**这一跳，二线专员 / 二线班组长不再自主发起，
 * 入口改为「风险报备」，由客诉专员评为「升级」时代为发起（「升级」只指转投诉单，※29）。
 * 有值 ＝ 该拦，值就是提示原文；null ＝ 放行（第二跳内投→外投、客诉专员 / 投诉督导 / 管理员均放行）。
 * 当前用户在本单上没有「风险报备」入口（不是主责处理人）时照拦，提示改指向本单处理人。
 */
const escalateReportFirstTip = computed(() => {
  const tip = escalateComplaintBlockTip(user.roleKey, d.value.type);
  if (!tip) return null;
  return riskReportButtonShown.value ? tip : ESCALATE_VIA_HANDLER_REPORT_TIP;
});
const canLinkAftersale = computed(() => headerRoleGate.value.linkAftersale);
// 刷机单取消工单的角色与门控沿用咨询单（1013 B4）
// 售后转回重派后仍「未认领」的回流单：一线坐席不展示取消（1025 口径定稿 §4-6a）
// 刷机单只读查看与客诉专员：页头只出催单 / 新建补充 / 关联投诉，不出取消工单；管理员照二线视角（PRD §5.5「只读查看」「其他」行）
const canCancelTicket = computed(() => headerRoleGate.value.cancelTicket
  && !(d.value.returnedFromAftersale && ticketUnclaimed.value)
  && !(isFlash.value && (flashView.value === 'other'
    || (flashView.value === 'readonly' && !FLASH_ADMIN_ROLE_KEYS.has(user.roleKey))))
  // 个册退费单只读查看同刷机单「只读查看」：不出取消工单，管理员照常
  && !(refundReadonlyView.value && !FLASH_ADMIN_ROLE_KEYS.has(user.roleKey)));
/**
 * 「取消工单」置灰原因。
 * - 刷机单「自动刷机中」（PRD §5.5）；
 * - 🔴 **小智单：已开始处理的状态一律置灰**（1130 一·补 B13 / PRD §5.3 表二）——
 *   B13 是「照基线 ※5 **不放宽**，仅未认领 / 待响应可用，不为小智开专属例外」。
 *   此前这个 computed 只认刷机单那一档，于是小智单在「处理中」「已升级产研」「调研中」上
 *   取消按钮**可点** —— B13 整条在代码里不生效，拍的是「不放宽」，实现却比基线更宽。
 * - 通用规则，**不分工单类型**（基线 §2 / ※5）：仅未认领 / 待响应可用，处理中及之后置灰，
 *   悬停「工单已开始处理，不可取消」。小智单不另开一档（PRD §5.5「照基线 ※5 不放宽」）。
 *   终态由 OpHeader 的 `isTerminal` 整枚不展示，不走这条提示。
 */
// 门控直接读 d.status：「待响应」已随 ROW_GRAY_STATUSES 进页头状态（useTicketOperation）
const CANCELLABLE_STATUSES = XIAOZHI_CANCELLABLE_STATUSES;
const cancelBlockedTip = computed(() => {
  if (isFlash.value && d.value.status === '自动刷机中') return FLASH_GATE_TIPS.autoFlashing;
  if (refundInProgress.value) return REFUND_TIP.inProgress;
  if (!CANCELLABLE_STATUSES.includes(d.value.status)) return XIAOZHI_TIP.cancelAfterStarted;
  return undefined;
});

/**
 * 底部流转操作栏隐藏：只读态，**或原单已是终态**——
 * 基线 §1 状态分组为「终态」的十个子状态（已结案 / 已关闭 / 已强结 / 已升级投诉 /
 * 已升级外投 / 已转咨询 / 已转建议 / 已转商机 / 已取消 / 直接结案）
 * 不该再出现 下送/升级/调剂/委派/挂起/关闭/强结。
 */
/**
 * 底栏（二线流转动作条）什么时候整条不出：
 * ① **一线视角** —— 下送/升级/调剂/委派/挂起/关闭/强结属二线权限，一线不该看到；
 * ② 整页锁死（转单三态 / 只读角色）；
 * ③ 原单已是终态 —— 已结案/已强结/已转咨询等不该再出现流转动作。
 * ⚠️ 一线视角在这里显式列出，**不要**再合回 pageReadonly —— 头部那排按钮一线有权限。
 */
/**
 * Tab 区（处理表单）只读：**一线视角**（F17：一线只看不填）+ 整页锁死。
 * 与头部按钮分开 —— 头部那排一线有权限、Tab 区里的写操作没有。
 */
/**
 * Tab 区的**整区**只读：只保留与角色无关的锁 —— 转单三态（本单作废、业务已在新单上）。
 *
 * 角色相关的只读**不在这里**判：一线视角与只读角色的差别已由 `tabWritableFor(tab, roleKey)`
 * 逐 Tab 按权限矩阵 #46–56 的「只读 vs 可用」落全。混在一起会压掉矩阵明确给出的两格：
 * ⑦ 工单运营虽整体只读，但矩阵写明「只读约束的是**工单内容**，打标不受此限」；
 * ① 一线坐席在「关联/补充/催单」Tab 上是「可用」（唯一写动作「已知晓」）。
 */
const tabsReadonly = computed(() => supersededLocked.value);

/**
 * 结案后补充：终态（已转/已升级的被接管单整页已锁，按关联或子状态判，均不在此列）处理表单锁定；
 * 已取消以外的终态，最后处理组内有「工单处理」写权限的成员可补充商机编号、物流信息、结案后备注。
 * 不改状态、不重算 SLA、不触发调研，只记履历。
 */
const postClose = computed(() => isTicketTerminated(d.value.status) && !supersededLocked.value);
const postCloseEditable = computed(() => {
  if (!postClose.value || d.value.status === '已取消') return false;
  // 刷机单一线坐席可处理本单（D2）：一线角色本身无「工单处理」写权，最后处理组＝一线客服组时照样可补
  const flashL1 = isFlash.value && user.roleKey === 'agent-l1';
  if (!flashL1 && !tabWritableFor('process', user.roleKey)) return false;
  // 同组＝当前用户属于工单的最后处理组（groupId，唯一）；无最后处理组（如直接结案未分组）本期不支持
  const gid = d.value.groupId;
  if (!gid) return false;
  // 刷机单最后处理组＝教育刷机处理组时：该组即二线专员承接刷机单的组（与工作台本组池、刷机门控同一口径，X28）
  if (isFlash.value && gid === FLASH_POOLS.l2.groupId && user.roleKey === 'agent-l2') return true;
  // 个册退费单最后处理组＝教育支持组时：该组即二线专员承接退费单的组（1120，与工单池可见口径一致）
  if (isRefund.value && gid === REFUND_POOL_GROUP_ID && user.roleKey === 'agent-l2') return true;
  // 小智单（用户 10-28）：二线专员同小智坐席，可补结案后备注
  if (isXiaozhi.value && user.roleKey === 'agent-l2') return true;
  return handlerGroupOf(currentHandlerName(user.roleKey, user.name))?.id === gid;
});

/** 商机编号编辑权：非终态＝工单处理人本人；终态＝结案后编辑权（同组 + 写权限） */
const leadNoEditable = computed(() => (postClose.value ? postCloseEditable.value : isPrimaryHandler.value));

const hideActionBar = computed(
  // 刷机单按视角判（只读查看不渲染；一线处理人放出，D2），老工单仍按一线视角整条隐藏
  () => (flashView.value ? flashView.value === 'readonly' && !postCloseEditable.value : isFrontlineView.value) || pageReadonly.value
    // 客诉专员在刷机单上底栏只可能有「风险报备」那一枚（风险管控在页头，M153）：不出现时整条不出
    || (flashView.value === 'other' && !showRiskReport.value)
    || (isTicketTerminated(d.value.status) && !postCloseEditable.value)
    // 未认领共用门控（F5）：老四类未认领、不能领取的小智 / 刷机单，底栏整条不渲染（用户 10-19）；
    // 能领取的小智 / 刷机单底栏只出「领取」
    || unclaimedGate.value === 'hidden'
    // 个册退费单只读查看：外部处理人 / 系统名下，PC 底栏整条不渲染
    || refundReadonlyView.value,
);

/**
 * 单子是否正在**三线技术支持**手上 —— 底栏「退回」是三线专属动作，只在这时出现。
 *
 * 依据基线 §1（※14b）：升级两类目标各占一个子状态，产研态处理人仍是二线、不给「退回」，
 * 故判据就是子状态本身，不再读 escalateTarget 字段。
 */
const atTechSupport = computed(() => d.value.status === '已升级技术支持');

/** 关系跳转：售后单是外部系统走深链，客服单站内打开 */
function openRelation(rel: TicketRelation) {
  if (rel.href) { window.open(rel.href, '_blank'); return; }
  router.push(`/tickets/${rel.no}`);
}

function openEscalate(target: EscalateTarget) {
  const origin = copy(d.value);
  const open = () => openOperationCreate(
    target === 'external' ? 'escalateExternal' : 'escalateComplaint',
    buildEscalatePrefill(origin, target),
    { source: origin, confirmedUpgradeStatus: ['已升级技术支持', '已升级产研'].includes(origin.status) ? origin.status : undefined },
  );
  if (['已升级技术支持', '已升级产研'].includes(origin.status)) Modal.confirm({ title: '确认升级投诉', content: `升级投诉将关闭本单，${origin.status === '已升级技术支持' ? '三线技术支持组' : '产研'}的回传改投新单。确认继续？`, okText: '确认继续', cancelText: '取消', onOk: () => { open(); } });
  else open();
}

function nowFullText(): string {
  const dt = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())} ${p(dt.getHours())}:${p(dt.getMinutes())}:${p(dt.getSeconds())}`;
}

/**
 * 升级到飞书项目入口：所有工单均开放（不再限消费者BG）—— **小智单除外**（1130 一·补 B10）。
 *
 * 🔴 B10 是「升级只保留**产研一个**目标」。只在 `escalateChannelOptions` 里砍掉技术支持那档
 * 还不够：这个常真的 `feishuEligible` 会把「飞书项目 · 产研反馈单」也插进去，
 * 于是小智单上仍有**两个**产研目标，而且 `resetForms` 会把它选成默认值 ——
 * 小智单整条产研链路（产品模块 → 接收人、产研单标题、办结回传）都按 TPD 的字典走（W2 / W3），
 * 默认落飞书那档等于默认走一条对不上接收人的路。
 *
 * 刷机单同样不开（10-20 E1）：二线只升级技术支持，飞书项目产研反馈单属升级产研。
 */
const feishuEligible = computed(() => !isXiaozhi.value && !isFlash.value);

/** 转售后上下文：投诉分流 + 客户/产品预填 + 已有关联售后单（有关联则封口，按是否结案给不同提示） */
const aftersaleContext = computed(() => ({
  isComplaint: d.value.type === '投诉',
  customerName: d.value.customer.name,
  customerPhone: d.value.customer.contacts.find((c) => c.type === 'phone')?.value ?? '',
  region: d.value.customer.region,
  address: d.value.customer.address,
  productCategory: d.value.product.category,
  productName: d.value.product.name,
  sn: d.value.product.sn,
  fault: d.value.demand,
  existing: d.value.linkedAftersale
    ? {
        no: d.value.linkedAftersale.no,
        title: d.value.linkedAftersale.title,
        serviceType: d.value.linkedAftersale.serviceType,
        status: d.value.linkedAftersale.status,
        settled: isAftersaleSettled(d.value.linkedAftersale.status),
        slot: d.value.linkedAftersale.slot,
        peer: d.value.linkedAftersale.peer,
      }
    : undefined,
}));

/** 共用弹窗按实际入口取形态，避免把投诉单的激活或回传当成新建。 */
const aftersaleForm = computed(() => {
  const complaint = d.value.type === '投诉';
  const linkLocked = complaint && (!canLinkAftersale.value || LINK_HIDDEN_STATUSES.includes(d.value.status));
  return resolveAftersaleButtonForm(d.value, {
    position: complaint ? 'link' : 'transfer',
    unclaimed: ticketUnclaimed.value,
    isFlash: isFlash.value,
    lockTip: pageReadonly.value || linkLocked ? '当前不可操作售后单' : undefined,
  });
});
const canCreateAftersale = computed(() => !d.value.linkedAftersale && aftersaleForm.value.shape === 'create' && aftersaleForm.value.enabled);
const canActivateAftersale = computed(() => aftersaleForm.value.shape === 'activate' && aftersaleForm.value.enabled);
// 查最后一笔转交再判断是否有备注，不能跳过本次空值去找更早的记录。
const incomingTransfer = computed(() => {
  const no = d.value.linkedAftersale?.no;
  if (!no || d.value.no !== ticketNo.value) return;
  const entry = [...timeline.value].reverse().find((e) => e.aftersaleTransfer?.asNo === no);
  const transfer = entry?.aftersaleTransfer;
  if (entry && transfer?.direction === '售后转客服' && transfer.note) {
    return { operator: entry.who, at: entry.when, note: transfer.note };
  }
});

function isFeishuEscalate(payload: Record<string, unknown>): boolean {
  if (payload.type !== '升级') return false;
  const data = payload.data as { channel?: string } | undefined;
  return data?.channel === FEISHU_ESCALATE_CHANNEL;
}

// 工单处理 Tab 参与变更登记的字段（键 + 展示名）
const BASE_PROCESS_FIELDS: { key: keyof ProcessFormDraft; label: string }[] = [
  { key: 'problemCause', label: '问题原因' },
  { key: 'processResult', label: '处理结果' },
  ...LOGISTICS_FIELDS,
  // 刷机单处理表单（PRD §5.4）：一线的刷机处理结论、刷机处理记录；四类老工单恒为空，不产生差异
  { key: 'flashResult', label: '刷机处理结论' },
  { key: 'flashRecord', label: '刷机处理记录' },
  { key: 'serviceType', label: '服务类型' },
  { key: 'serviceMethod', label: '服务方式' },
  { key: 'conclusion', label: '问题解决结论' },
  { key: 'serviceSolution', label: '退让方案' },
  { key: 'leadCategory', label: '商机分类' },
  { key: 'leadNo', label: '商机编号' },
  { key: 'closingNote', label: '结案后备注' },
];
const PROCESS_FIELDS_PROXY = () => BASE_PROCESS_FIELDS;

/** 处理表单快照（含各字段值 + 附件数），作为变更 diff 的基线 */
function snapshotProcess(): Record<string, string> {
  const f = form.value;
  const snap: Record<string, string> = {};
  for (const { key } of PROCESS_FIELDS_PROXY()) snap[key] = String(f[key] ?? '').trim();
  snap.__att = String([...(f.processResultAttachments ?? []), ...(f.problemCauseAttachments ?? []), ...(f.flashRecordAttachments ?? [])].length);
  snap.__cnAtt = JSON.stringify(f.closingNoteAttachments ?? []);
  // 技术支持 Tab 的处理结果随同一个「保存」落库，记入处理履历（速览带「最新处理」据此取处理人与时间）
  snap.__tech = (tabData.value.techDraft?.processResult ?? '').trim();
  return snap;
}

let processBaseline: Record<string, string> = snapshotProcess();
/**
 * 「风险等级」字段的**独立基线**（不并进 `processBaseline`）。
 *
 * 【为什么单开一份】① 它**不进 `PROCESS_FIELDS`** —— 那张表是「工单处理」类履历的字段级 diff，
 * 风险等级的去处是**第八类**，混进去会让同一次变更在两类里各记一遍；
 * ② `processBaseline` 只在**产出了处理登记时**才刷新（`if (log)`），而只改了风险等级、
 * 别的字段一字未动那一次拿不到 `log` —— 共用一份基线的话，此后每次保存都会重复落一条 ⑤。
 */
let riskLevelBaseline: ProcessFormDraft['riskLevel'] = form.value.riskLevel;
// 缓存页共享路由参数，等本页实际单据和表单切换完成后再重置基线。
watch(() => d.value.no, () => {
  processBaseline = snapshotProcess();
  riskLevelBaseline = form.value.riskLevel;
}, { flush: 'post' });
// 刷机单：刷机处理结论、刷机处理记录按工单库回填表单（切单时），并以之为变更基线
watch(
  [() => d.value.no, isFlash],
  () => {
    if (!isFlash.value) return;
    const st = d.value.flash?.state;
    form.value = { ...form.value, flashResult: normalizeFlashResult(st?.result), flashRecord: st?.record ?? '' };
    processBaseline = snapshotProcess();
  },
  { immediate: true },
);
/**
 * 表单回放「最新一次保存的值」：刷新后表单与速览带「最新处理」、处理履历一致。
 * - 普通单：取处理履历缓存（stores/handleLog）里各次保存的字段变更，按先后覆盖到 Tab① 表单与技术支持 Tab；
 * - 刷机单：取刷机履历里的保存登记（刷机处理结论 / 刷机处理记录以刷机字段组为准，不在此回放）；
 *   种子里二线的处理条目只有正文，正文即处理结果。
 * 没有保存记录的单仍走种子预填。
 */
const PROCESS_FIELD_KEY = new Map(BASE_PROCESS_FIELDS.map((f) => [f.label, f.key]));
const FLASH_STATE_FIELDS = new Set(['刷机处理结论', '刷机处理记录']);
function replaySavedProcess() {
  const saved = isFlash.value
    ? flashStore.timelineOf(d.value.no).filter((e) => e.category === 'handle')
    : handleLogStore.entriesOf(d.value.no);
  if (!saved.length) return;
  const next: Record<string, unknown> = { ...form.value };
  let tech: string | undefined;
  for (const e of saved) {
    if (!e.changes?.length) {
      if (isFlash.value && e.how === '工单处理' && e.role !== '一线坐席' && e.what?.trim()) next.processResult = e.what.trim();
      continue;
    }
    for (const c of e.changes) {
      const v = c.to === '（已清空）' && !c.literalText ? '' : (c.to ?? '');
      if (c.field === TECH_RESULT_FIELD) tech = v;
      if (isFlash.value && FLASH_STATE_FIELDS.has(c.field)) continue;
      const key = PROCESS_FIELD_KEY.get(c.field);
      if (key) next[key] = v;
    }
  }
  form.value = next as unknown as ProcessFormDraft;
  if (tech !== undefined) {
    tabData.value = { ...tabData.value, techDraft: { ...tabData.value.techDraft, processResult: tech } };
  }
  processBaseline = snapshotProcess();
}
watch(() => d.value.no, replaySavedProcess, { immediate: true, flush: 'post' });

// 系统改写刷机处理结论 / 刷机处理记录（重新推送接收成功写入「已线上刷机成功」、升级二线落库）时同步回表单
watch(
  () => [d.value.flash?.state.result, d.value.flash?.state.record] as const,
  ([v, rec]) => {
    if (!isFlash.value) return;
    const next = normalizeFlashResult(v);
    const nextRec = rec ?? form.value.flashRecord ?? '';
    if (form.value.flashResult === next && form.value.flashRecord === nextRec) return;
    form.value = { ...form.value, flashResult: next, flashRecord: nextRec };
    processBaseline = snapshotProcess();
  },
);

/**
 * 第八类 ⑤「风险等级变更」的**第二个上游 —— 坐席在工单侧填写**（《【720】》§4.4 ⑤：
 * "核实结论回传，**或坐席在工单侧填写**"）。第一个上游（打标回传）落在
 * `stores/riskQueue.ts` 的 `recordTag` 里，两条上游写的是同一种行文、只是 `source` 不同。
 *
 * 三道门，缺一条就会记出假账：
 *   ① **值真的变了才写**（§6 采集 ⑤ 原话）—— 每次保存都写的话，这一类会被同一个值刷屏；
 *   ② **被「工单侧优先」写进去的那一格不算坐席填的** —— 命中核实的回传会往这个字段落笔
 *      （见 `riskWriteBack`），那一次的履历早已由打标那一侧以「核实结论回传」落过，
 *      在这里再记一条「坐席在工单侧填写」就是**把系统写的字记到人头上**；
 *   ③ **基线无论写不写都要推进** —— 否则被 ② 挡住的那次会在下一次保存时又被判成变更。
 */
function recordAgentRiskLevelChange() {
  const cur = form.value.riskLevel;
  const prev = riskLevelBaseline;
  riskLevelBaseline = cur;
  if (cur === prev) return;
  /*
   * ② 的判据对**清空**也要成立（2026-10-08「取空则清空」）：原来写的是
   * `cur && cur === …`，`cur` 为空串时整条短路 —— 回传把等级清掉的那一次会被记成
   * 「坐席在工单侧填写」。故改判"回传在这张单上写过"（`level !== undefined`）＋值相等；
   * 🔴 回传没写过时不许走这一支，否则坐席自己清空等级那一次会被白白吞掉。
   */
  const back = riskWriteBack.value;
  if (back.ticketNo === ticketNo.value && back.level !== undefined && cur === back.level) return;
  riskHistory.recordRiskHistory({
    kind: 'grade',
    ticketNo: ticketNo.value,
    by: user.name || '当前用户',
    byRole: user.role.name || '二线专员',
    at: riskNowStamp(),
    from: prev || null,
    to: cur || null,
    source: '坐席在工单侧填写',
  });
}

/** 结案后备注附件相对基线的增删（按文件名比对） */
function closingNoteAttachmentDiff(): { added: string[]; removed: string[] } {
  const before: string[] = JSON.parse(processBaseline.__cnAtt ?? '[]');
  const now = form.value.closingNoteAttachments ?? [];
  return {
    added: now.filter((n) => !before.includes(n)),
    removed: before.filter((n) => !now.includes(n)),
  };
}

/** 结案后备注附件的文件大小（字节），选文件时记下，同步「附件历史」时取用 */
const closingNoteFileSizes = new Map<string, number>();
function onClosingNoteFilesAdded(files: { name: string; size: number }[]) {
  files.forEach((f) => closingNoteFileSizes.set(f.name, f.size));
}
function formatFileSize(bytes?: number): string {
  if (bytes == null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 手动补传和备注同步共用同一份上传人信息。 */
function pushAttachmentHistory(files: { name: string; size: string }[]) {
  if (!files.length) return;
  const uploadedAt = opTimeNow();
  const records = files.map((file) => ({
    ...file,
    id: `att-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`,
    uploadedAt,
    uploadedBy: user.name || '当前坐席',
    uploadedByAccount: user.account,
  }));
  commitMockAttachmentUpload(ticketNo.value, records);
  tabData.value.attachmentHistory.push(...records);
  void refreshAttachmentCount('upload');
}

function onAttachmentTabUpload(files: { name: string; size: number }[]) {
  pushAttachmentHistory(
    files.map((f) => ({ name: f.name, size: formatFileSize(f.size) })),
  );
}

function onAttachmentTabDelete(id: string) {
  const records = tabData.value.attachmentHistory;
  const index = records.findIndex((file) => file.id === id);
  if (index < 0 || !commitMockAttachmentDelete(ticketNo.value, id, user.account)) {
    message.warning('附件已删除或无权删除，请刷新后重试');
    return;
  }
  records.splice(index, 1);
  void refreshAttachmentCount('delete');
  message.success('附件已删除');
}

/** 结案后备注新增的附件同步进「附件历史」（只追加；移除附件不删历史记录） */
function syncClosingNoteAttachmentsToHistory(names: string[]) {
  pushAttachmentHistory(
    names.map((name) => ({ name, size: formatFileSize(closingNoteFileSizes.get(name)) })),
  );
}

/** 保存并登记：对处理字段做前后 diff，产出「补充/修改」变更（无变更则不登记） */
function buildProcessLog() {
  const f = form.value;
  const changes: import('./types/ticketDetail').TimelineFieldChange[] = [];
  for (const { key, label } of PROCESS_FIELDS_PROXY()) {
    const before = (processBaseline[key] ?? '').trim();
    const after = String(f[key] ?? '').trim();
    if (before === after) continue;
    if (!after) {
      // 终态可编辑的字段清空也要留痕；其余字段沿用「清空不登记」
      if ((POST_CLOSE_EDITABLE_FIELDS as readonly string[]).includes(key)) {
        changes.push({ field: label, kind: '修改', from: before, to: '（已清空）' });
      }
      continue;
    }
    const value = after === '（已清空）' ? { to: after, literalText: true } : { to: after };
    changes.push(before ? { field: label, kind: '修改', from: before, ...value } : { field: label, kind: '补充', ...value });
  }
  const techBefore = processBaseline.__tech ?? '';
  const techAfter = (tabData.value.techDraft?.processResult ?? '').trim();
  if (techAfter && techAfter !== techBefore) {
    changes.push(techBefore
      ? { field: TECH_RESULT_FIELD, kind: '修改', from: techBefore, to: techAfter }
      : { field: TECH_RESULT_FIELD, kind: '补充', to: techAfter });
  }
  const attArr = [...(f.processResultAttachments ?? []), ...(f.problemCauseAttachments ?? []), ...(f.flashRecordAttachments ?? [])];
  const attAdded = attArr.length - Number(processBaseline.__att ?? '0');
  if (attAdded > 0) changes.push({ field: '附件', kind: '补充', to: `新增 ${attAdded} 个（${attArr[attArr.length - 1]}）` });
  const cn = closingNoteAttachmentDiff();
  if (cn.added.length) changes.push({ field: '结案后备注附件', kind: '补充', to: `新增 ${cn.added.length} 个（${cn.added.join('、')}）` });
  if (cn.removed.length) changes.push({ field: '结案后备注附件', kind: '修改', from: cn.removed.join('、'), to: '（已移除）' });
  if (!changes.length) return undefined;
  const add = changes.filter((c) => c.kind === '补充').length;
  const mod = changes.filter((c) => c.kind === '修改').length;
  const seg: string[] = [];
  if (add) seg.push(`补充 ${add} 项`);
  if (mod) seg.push(`修改 ${mod} 项`);
  return {
    summary: `登记处理进展（${seg.join('，')}）`,
    attachment: attAdded > 0 ? attArr[attArr.length - 1] : undefined,
    changes,
  };
}

/**
 * 刷机单保存的附加动作（PRD §5.4；1014）：一线交刷机服务落刷机处理结论与刷机处理记录，不追加系统文案；
 * 二线按咨询单保存，不动一线两项。返回 false ＝ 拦下、不保存。
 */
function onFlashSave(): boolean {
  const f = form.value;
  const l1 = flashFormLine.value !== 'l2';
  const res = flashStore.saveProcess(d.value.no, flashActor(), l1
    ? { result: (f.flashResult ?? '') as FlashResult | '', record: f.flashRecord ?? '' }
    : {});
  if (!res.ok) {
    if (res.message) message.warning(res.message);
    return false;
  }
  return true;
}

/**
 * 刷机单底栏动作（PRD §5.5 / §7.3 / §8）：下送、转售后走刷机服务落工单库；其余沿用通用动作，
 * 执行后把子状态同步回工单库。返回 true ＝ 已接管。
 */
function onFlashAction(payload: Record<string, unknown>): boolean {
  const no = d.value.no;
  const type = payload.type as string;
  const data = (payload.data ?? {}) as Record<string, unknown>;
  if (type === '下送' && !data.backToDelegator) {
    // 二线按咨询单下送（1014），不带刷机处理结论
    const res = flashStore.forward(no, flashActor(), flashFormLine.value === 'l2' ? undefined : form.value.flashResult as FlashResult);
    if (res.ok) message.success(res.message);
    else message.warning(res.message);
    return true;
  }
  if (type === '转售后') {
    const p = payload.data as import('./composables/opActions').AftersalePayload;
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const asNo = `AS-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${String(Math.floor(Date.now() % 90000) + 10000)}`;
    const region = [p.province, p.city, p.district].filter(Boolean).join(' ');
    const facts = [
      `客户 ${p.customerName}${p.customerPhone ? `（${p.customerPhone}）` : ''}`,
      [region, p.address].filter(Boolean).join(' ') ? `地址 ${[region, p.address].filter(Boolean).join(' ')}` : '',
      p.sn ? `SN ${p.sn}` : '',
      p.fault ? `故障 ${p.fault}` : '',
    ].filter(Boolean).join(' ｜ ');
    const what = `新建售后单 ${asNo}（${p.serviceType}·${p.serviceMethod}），与本单建立关联。${facts ? `${trimEndPunct(facts)}。` : ''}${p.detail ? `说明：${p.detail}` : ''}`;
    const res = flashStore.transferAftersale(no, flashActor(), asNo, what, p.serviceType);
    if (!res.ok) {
      message.warning(res.message);
      return true;
    }
    d.value.linkedAftersale = {
      no: asNo, status: '待接单', serviceType: p.serviceType, serviceMethod: p.serviceMethod,
      createdAt: nowFullText(), fromComplaint: false,
    };
    syncAftersaleRelatedCard();
    message.success(res.message);
    return true;
  }
  const atTechSupportBefore = d.value.status === '已升级技术支持';
  dispatch(payload);
  // 委派 / 撤销委派 / 协办回送：通用动作只改 `delegateInfo`，子状态由这里落库
  // （基线 §1 「已委派」子状态 · PRD §5.5 表二），页头徽章与查询中心才跟着走、重开也在
  if (type === '委派') d.value.status = '已委派';
  else if (type === '撤销委派' || (type === '下送' && data.backToDelegator)) d.value.status = '处理中';
  // 升级 · 三线技术支持 / 技术支持退回：工单行按咨询单同一份口径落库（进技术支持组池 / 回二线主责，F13）
  if (type === '升级' && isTechEscalateChannel(data.channel)) {
    flashStore.escalateToTechSupport(no, typeof data.group === 'string' ? data.group : undefined);
    return true;
  }
  if (type === '退回' && atTechSupportBefore) {
    flashStore.returnFromTechSupport(no);
    return true;
  }
  const cross = type === '调剂' && data.scope === 'cross';
  flashStore.syncStatus(no, d.value.status, { clearAssignee: cross });
  return true;
}

/**
 * 个册退费单底栏动作（1120 PRD §5.3 / 第 4 章）：其余同咨询单。返回 true ＝ 已接管。
 * - 调剂（同组内）：走个册退费服务落库（清外部处理人）；
 * - 转校园经理：走个册退费服务落库（待响应 + 待办通知 + 履历带转交原因）；
 * - 下送：通用下送照跑（校验、履历、Toast），再由个册退费服务落「调研中」并发调研短信（不经工单运营审核）。
 */
function onRefundAction(payload: Record<string, unknown>): boolean {
  const no = d.value.no;
  const type = payload.type as string;
  const data = (payload.data ?? {}) as Record<string, unknown>;
  const actor = { name: currentHandlerName(user.roleKey, user.name), role: mapUserRole(user.roleKey) };
  // 个册退费单调剂只限本组成员（校园经理、城市经理改走「转校园经理」）
  if (type === '调剂' && data.scope !== 'cross') {
    const row = TICKETS.find((x) => x.no === no);
    const fromPool = !!row && !row.assignee && row.tab === 'pool';
    const res = refundStore.assignToMember(no, String(data.target ?? ''), actor, String(data.reason ?? ''));
    // 【1215】调剂到人写人工记录（结束排队、超额指派）
    if (res.ok && row?.assignee) useDispatchStore().recordManualTake(row, row.assignee, '调剂到人', actor.name, String(data.reason ?? ''), { fromPool });
    if (res.ok) message.success(res.message);
    else if (res.message) message.warning(res.message);
    return true;
  }
  // 转校园经理：处理人＝所选、待响应、处理组「—」、待办通知；成功后关闭处理页回工作台
  if (type === '转校园经理') {
    const m = ALL_REFUND_MANAGERS.find((x) => x.account === data.account);
    if (!m) return true;
    const res = refundStore.assignToManager(no, m, actor, String(data.reason ?? ''));
    if (!res.ok) {
      if (res.message) message.warning(res.message);
      return true;
    }
    message.success(res.message);
    const here = route.path;
    // 关闭本页签、回工单工作台
    void router.push('/tickets').then(() => tabsStore.close(here));
    return true;
  }
  if (type === '下送' && !data.backToDelegator) {
    dispatch(payload);
    refundStore.forwardToSurvey(no, actor);
    return true;
  }
  return false;
}

/**
 * 老四类「升级 · 三线技术支持」/ 技术支持「退回」的工单行落库（F13）：通用动作只改本页详情，
 * 这里把同一笔写回工单库，单子才进技术支持组工单池、退回后回二线主责名下。
 */
function syncTechEscalationRow(type: string, data: Record<string, unknown>, wasAtTech: boolean) {
  const row = TICKETS.find((x) => x.no === d.value.no);
  if (!row) return;
  const at = nowFullText();
  if (type === '升级' && isTechEscalateChannel(data.channel)) {
    Object.assign(reactive(row), techEscalationRowPatch(row, typeof data.group === 'string' ? data.group : undefined, at));
  } else if (type === '退回' && wasAtTech) {
    const owner = row.primaryOwner ?? row.assignee;
    Object.assign(reactive(row), techReturnRowPatch(row, { groupId: handlerGroupOf(owner)?.id }, at));
  }
}

/**
 * 撤回：刷机单调研中＝撤回本次下送（限发起人，X30 / PRD §8）；审核中＝撤回本次申请（回处理中）；
 * 四类老工单沿用通用确认。
 */
function onWithdraw() {
  // 个册退费单：撤回同咨询单，子状态同步回工单库（调研中挂段随之并入 SLA 账本）
  if (isRefund.value) {
    Modal.confirm({
      title: '撤回操作',
      content: '将撤回上一流转操作，工单回到上一处理节点。确定撤回？',
      okText: '确认撤回',
      cancelText: '取消',
      onOk: () => {
        dispatch({ type: '撤回' });
        refundStore.syncStatus(d.value.no, d.value.status);
      },
    });
    return;
  }
  if (!isFlash.value) {
    confirmWithdraw();
    return;
  }
  const no = d.value.no;
  Modal.confirm({
    title: '撤回操作',
    content: '将撤回上一流转操作，工单回到上一处理节点。确定撤回？',
    okText: '确认撤回',
    cancelText: '取消',
    onOk: () => {
      if (flashStage.value === '调研中') {
        const res = flashStore.withdrawForward(no, flashActor());
        if (res.ok) message.success(res.message);
        else message.warning(res.message);
        return;
      }
      dispatch({ type: '撤回' });
      d.value.status = '处理中';
      flashStore.syncStatus(no, '处理中');
    },
  });
}

/* ---------------- 委派：子任务、面板、协办人视角 ---------------- */

const delegateTasks = useDelegateTaskStore();
const notifyLog = useNotifyLogStore();
const delegateAllTasks = computed(() => delegateTasks.tasksOf(d.value.no));
const delegateCurrentBatch = computed(() => delegateTasks.currentBatchOf(d.value.no));
const delegateMyTasks = computed(() => delegateTasks.myTasksOf(d.value.no, user.name));
const delegatePendingTargets = computed(() => delegateTasks.pendingOf(d.value.no).map(delegateTargetLabel).join('、'));
/** 协办人视角：有委派给我的子任务、且我不是本单主责 */
const isDelegateeView = computed(() => delegateMyTasks.value.length > 0 && !isPrimaryHandler.value);
/** 主责视角面板：委派中才出，且只给看得到底栏的人 */
const showDelegatePanel = computed(() => isDelegateeView.value || (!!d.value.delegateInfo && !hideActionBar.value));

function notifyDelegate(event: string, title: string, receivers: (string | null)[], content: string) {
  notifyLog.emit({ ticketNo: d.value.no, event, kind: 'delegate', title, receivers, content, channel: 'IM' });
}

/** 把本次动作新写的履历也落进委派记录（刷新后仍在） */
function persistDelegateLogs(seenIds: Set<string>) {
  delegateTasks.appendLogs(d.value.no, timeline.value.filter((e) => !seenIds.has(e.id)));
}

/** 委派类动作：子任务先落库，再走原有动作分派 */
function onDelegateAction(payload: Record<string, unknown>) {
  const no = d.value.no;
  const seenIds = new Set(timeline.value.map((e) => e.id));
  const data = (payload.data ?? {}) as Record<string, unknown>;
  if (payload.type === '委派') {
    const p = payload.data as DelegatePayload;
    delegateTasks.createBatch(no, p, user.name);
    (p.mode === 'person' ? p.assignees ?? [] : p.groups ?? []).forEach((x) => {
      const who = 'name' in x ? x.name : (x.assignee ?? `${x.groupName}全体成员`);
      notifyDelegate('ticket.delegate', '【工单委派通知】您有一条委派工单', [who], `工单 ${no} 已委派您协助处理，主责仍为 ${user.name}。任务说明：${x.task}`);
    });
  } else if (payload.type === '撤销委派') {
    delegateTasks.revoke(no);
  } else if (payload.type === '下送' && data.backToDelegator) {
    delegateTasks.completeAll(no, user.name);
  } else if (payload.type === '催办') {
    delegateTasks.pendingOf(no).forEach((t) => {
      notifyDelegate('ticket.delegate.urge', '【工单委派催办】您有一条委派任务待处理', [t.assignee ?? `${t.groupName}全体成员`], `工单 ${no} 的委派任务待处理，请尽快处理。任务说明：${t.task}`);
    });
  }
  routeAction(payload);
  persistDelegateLogs(seenIds);
}

/** 协办人提交子任务：全部完成后回到主责，工单回处理中 */
function onDelegateTaskHandle(taskId: string, result: string) {
  const task = delegateTasks.complete(taskId, result, user.name);
  if (!task) return;
  const seenIds = new Set(timeline.value.map((e) => e.id));
  pushEntry(timeline.value, {
    category: 'node', action: 'transfer', who: user.name, role: mapUserRole(user.roleKey),
    how: '协办完成', what: `完成委派任务「${task.task}」。处理结果：${result}`,
  });
  const allDone = !delegateTasks.pendingOf(d.value.no).length;
  if (allDone) {
    pushEntry(timeline.value, {
      category: 'node', action: 'transfer', who: '系统', role: '系统', systemActor: true,
      how: '委派任务全部完成', what: '各委派任务已完成，工单回到主责处理人。',
    });
    notifyDelegate('ticket.delegate.done', '【工单委派通知】委派任务已全部完成', [task.operator], `工单 ${d.value.no} 的委派任务已全部完成，请继续处理。`);
  }
  persistDelegateLogs(seenIds);
  message.success(allDone ? '已提交，委派任务已全部完成，工单回到主责处理人' : '已提交委派处理结果');
}

function onAction(payload: Record<string, unknown>) {
  const type = payload.type as string;
  const backToDelegator = type === '下送' && !!(payload.data as { backToDelegator?: boolean } | undefined)?.backToDelegator;
  if (type === '委派' || type === '撤销委派' || type === '催办' || backToDelegator) {
    onDelegateAction(payload);
    return;
  }
  routeAction(payload);
}

function routeAction(payload: Record<string, unknown>) {
  if (payload.type === '激活售后' && (!canActivateAftersale.value
    || (payload.data as { no?: string } | undefined)?.no !== d.value.linkedAftersale?.no)) return;
  if ((payload.type === '转售后' || payload.type === '关联售后') && !canCreateAftersale.value) return;
  const recorded = TICKETS.find((row) => row.no === d.value.no);
  if (payload.type === '退回' && recorded?.upgradeReturnToNo) {
    const target = receiveUpgradeReturn(recorded.no, { id: `upgrade-return-${recorded.no}-${Date.now()}`, kind: 'tech-return', content: String((payload.data as { note?: string })?.note ?? '技术支持退回'), at: nowFullText() });
    message.success(`回传已记录到承接工单 ${target}`); return;
  }
  if (payload.type === '保存草稿') {
    const log = buildProcessLog();
    if (log?.changes?.some((c) => c.field.startsWith('结案后备注'))) {
      form.value = {
        ...form.value,
        closingNoteUpdatedBy: user.name || '当前坐席',
        closingNoteUpdatedAt: riskNowStamp(),
      };
    }
    if (postClose.value) {
      // 结案后补充商机编号、物流信息或备注时，单独记录本次变更。
      if (!postCloseEditable.value) return;
      if (!log) {
        message.info('内容未变更，无需保存');
        return;
      }
      const postCloseEntry: Omit<TimelineEntry, 'id' | 'when'> = {
        category: 'handle', action: 'handle', who: user.name || '当前坐席', role: mapUserRole(user.roleKey),
        how: '结案后补充',
        what: `更新${[...new Set(log.changes.map((c) => c.field))].join('、')}`,
        changes: log.changes,
      };
      // 与「工单处理」登记同一套持久化：刷机单进刷机履历，其余单进处理履历缓存
      if (isFlash.value) flashStore.logProcess(d.value.no, flashActor(), postCloseEntry);
      else handleLogStore.append(d.value.no, pushEntry(timeline.value, postCloseEntry));
      syncClosingNoteAttachmentsToHistory(closingNoteAttachmentDiff().added);
      processBaseline = snapshotProcess();
      message.success('已保存，变更已记入处理履历');
      return;
    }
    if (isFlash.value && !onFlashSave()) return;
    // 刷机单：改为线下登记时保存会往刷机处理记录追加一行，登记取追加后的值，与表单、刷机字段组一致
    dispatch({ type: '保存草稿', process: isFlash.value ? buildProcessLog() : log });
    // 小智单：保存属首次响应动作集 → 「待响应」转「处理中」（基线 §1 L25 / §7 L728）。
    // 刷机单那一下在 `flashStore.saveProcess` 里做（见 flash.ts 的 `if (nodeStatus === '待响应')`）。
    if (isXiaozhi.value) {
      xiaozhiStore.markResponded(d.value.no);
      // 保存＝编辑本单：产研退回时处理人优先交回最后编辑人（一·补 B31 / B33）
      xiaozhiStore.markEdited(d.value.no, currentHandlerName(user.roleKey, user.name));
    }
    // 个册退费单：二线保存属首次响应动作集（兜底进池、校园经理未保存过的单在此记整单首响）
    if (isRefund.value) refundStore.markRespondedOnPage(d.value.no);
    // 风险等级落第八类、不落「工单处理」的字段 diff，故与 log 分开走，见 `recordAgentRiskLevelChange`
    recordAgentRiskLevelChange();
    if (log || isFlash.value) processBaseline = snapshotProcess(); // 登记后更新基线，下次 diff 以此为准
    return;
  }
  if (isFlash.value && onFlashAction(payload)) return;
  // 小智单的「升级 · 产研」必须走小智服务（1130 PRD §5.4 / §11.2），不能落进通用升级分支
  if (isXiaozhi.value && onXiaozhiAction(payload)) return;
  // 系统退费中底栏已冻结，键盘 / 程序调用兜底给同一句（1120 PRD §5.4）
  if (refundInProgress.value) {
    message.warning(REFUND_TIP.inProgress);
    return;
  }
  if (isRefund.value && onRefundAction(payload)) return;
  const toFeishu = isFeishuEscalate(payload);
  const wasAtTech = d.value.status === '已升级技术支持';
  const before = timeline.value.length;
  dispatch(payload);
  syncTechEscalationRow(String(payload.type), (payload.data ?? {}) as Record<string, unknown>, wasAtTech);
  if (toFeishu) {
    processTabsRef.value?.switchTab('feishu');
  }
  if (payload.type === '转售后' || payload.type === '关联售后') syncAftersaleRelatedCard();
  // 激活售后单成功：售后单重开，卡片回写售后侧返回状态（工单行同步，关联位不变）
  if (payload.type === '激活售后' && recorded && timeline.value.length > before) {
    try {
      recordActivation(recorded, timeline.value[before], (payload.data as { status: string }).status);
    } catch {
      message.warning('售后单已激活，本地转交记录未能保存，请核对售后工单。');
    }
  }
}

/**
 * 把 1:1 关联售后单同步进「关联单」列表（售后来源卡片，点击打开售后工单详情）。
 * 转售后后调用，工单本身就带关联单（如「已转出」态）时于载入后调用。
 * @param focus 是否切到关联单 Tab——转售后是动作反馈要切，载入时不抢用户视线
 */
function syncAftersaleRelatedCard(focus = true) {
  const la = d.value.linkedAftersale;
  if (!la) return;
  const cards = tabData.value.relatedTickets;
  const existed = cards.find((c) => c.no === la.no);
  // 关联单 Tab 只画本单所占那一位上的售后单（§5.4），状态按三档配色
  const card = {
    no: la.no,
    title: `${la.serviceType} · ${d.value.product.name}`,
    status: la.status,
    statusColor: aftersaleTierStyle(aftersaleStatusTier(la.status)).color,
    type: la.serviceType,
    typeColor: '#0EA5A4',
    createdAt: la.createdAt,
    createdAtFull: la.createdAt,
    builder: '售后系统',
    demand: d.value.demand,
    source: '售后' as const,
    externalLink: true,
  };
  if (existed) Object.assign(existed, card);
  else cards.unshift(card);
  syncAftersaleHistoryRow();
  if (focus) processTabsRef.value?.switchTab('related');
}

/**
 * 把 1:1 关联售后单同步进「客户历史工单」列表（D10）。
 * 售后单是该客户名下的一段独立服务处理，**独立成行计入总数、不去重**；
 * channel='售后' 即来源标记，现有筛选（处理中/已关闭/投诉）自动覆盖。
 */
function syncAftersaleHistoryRow() {
  const la = d.value.linkedAftersale;
  if (!la) return;
  const hist = tabData.value.customerHistory;
  if (hist.tickets.some((t) => t.no === la.no)) return;
  const processing = !isAftersaleSettled(la.status);
  hist.tickets.unshift({
    id: `h-${la.no}`,
    no: la.no,
    title: `${la.serviceType} · ${d.value.product.name}`,
    status: la.status,
    statusColor: processing ? '#1A6FFF' : '#10B981',
    type: la.serviceType,
    typeColor: '#0EA5A4',
    typeBgColor: '#0EA5A41F',
    channel: '售后',
    date: la.createdAt.slice(0, 10),
    summary: d.value.demand,
    isProcessing: processing,
    isClosed: !processing,
    isComplaint: false,
  });
  hist.totalCount += 1;
  if (processing) hist.processingCount += 1;
  else hist.closedCount += 1;
}

/**
 * 「承接」关系（《【1025】》§4.5 支二）：售后再次转客服新建的单与已结案原单之间，关联单 Tab 各出只读一行、双向可跳。
 * 不占售后单的任何关联位，不参与按钮形态判定。
 */
function syncSuccessionCard() {
  const row = TICKETS.find((x) => x.no === d.value.no);
  const peerNo = row?.succeedsFromNo ?? row?.succeededByNo;
  if (!row || !peerNo) return;
  const peer = TICKETS.find((x) => x.no === peerNo);
  const cards = tabData.value.relatedTickets;
  if (!peer || cards.some((c) => c.no === peer.no)) return;
  const statusText = ticketStatusDisplayName(peer);
  cards.unshift({
    no: peer.no,
    title: peer.title,
    status: statusText,
    statusColor: statusStyle(peer.nodeStatus).color,
    type: peer.type,
    typeColor: '#1A6FFF',
    createdAt: peer.createdAt ?? '',
    createdAtFull: peer.createdAt ?? '',
    builder: (normalizeTicketSource(peer.ticketSource) === AFTERSALE_INBOUND_SOURCE
      ? aftersaleInboundOperator(peer) : peer.eventTimeline?.[0]?.who) ?? '—',
    demand: peer.problemDesc ?? '',
    succession: row.succeedsFromNo ? 'from' : 'to',
  });
}
watch(() => d.value.no, () => syncSuccessionCard(), { immediate: true });

/**
 * 弱关联（关联投诉 / 关联刷机单等，用户 10-28）：关联单 Tab 与页头「关联 N」同源，
 * 取 buildTicketRelations 的弱关联那几条逐条挂出，单号站内可点。
 */
function syncWeakLinkCards() {
  const cards = tabData.value.relatedTickets;
  for (const r of buildTicketRelations(d.value)) {
    if (!WEAK_RELATION_KINDS.includes(r.kind) || cards.some((c) => c.no === r.no)) continue;
    const peer = TICKETS.find((x) => x.no === r.no);
    cards.push({
      no: r.no,
      title: peer?.title ?? r.title ?? r.no,
      status: peer ? ticketStatusDisplayName(peer) : '',
      statusColor: peer ? statusStyle(peer.nodeStatus).color : '#6b7280',
      type: peer?.type ?? '',
      typeColor: peer?.type === '投诉' ? '#EF4444' : '#1A6FFF',
      createdAt: peer?.createdAt ?? '',
      createdAtFull: peer?.createdAt ?? '',
      builder: peer?.eventTimeline?.[0]?.who ?? '—',
      demand: peer?.problemDesc ?? '',
      weakLink: true,
    });
  }
}
watch(
  [() => tabData.value, () => buildTicketRelations(d.value).map((r) => r.no).join(',')],
  () => syncWeakLinkCards(),
  { immediate: true },
);

// 工单本身带关联售后单（「已转出」态）：载入即把售后单挂进关联单列表与客户历史，
// 否则坐席在冻结的底栏之外找不到那张在跑的售后单。
watch(
  [() => d.value.linkedAftersale?.no, () => d.value.linkedAftersale?.status],
  ([no]) => { if (no) syncAftersaleRelatedCard(false); },
  { immediate: true },
);

// 客服⇄售后链路上的单（1025）：客户全景「关联」计数取关联单 Tab 实际挂出的行数（含关联售后后新挂上的那一行）
watch(
  [() => tabData.value.relatedTickets.length, () => d.value.no],
  ([n]) => {
    if (isAftersaleChainTicket(TICKETS.find((x) => x.no === d.value.no))) d.value.insight.relatedCount = n;
  },
  { immediate: true },
);

/** 产研反馈 Tab · 二次激活 */
function onFeishuActivate(reason: string) {
  dispatch({ type: '激活飞书', data: { reason } });
}

/** 产研反馈 Tab · 关联失败后重新发起升级 */
function onFeishuRetry() {
  actionBarRef.value?.openEscalate();
}

function toast(name: string) {
  message.info(`「${name}」`);
}

/**
 * 运行态落在页签上的时刻（联系记录 / 补充 / 催单等）。
 *
 * 🔴 原来出的是「今天 HH:mm:ss」。2026-10-07 裁决把全部页签的时刻统一成绝对时间，
 * 展示那一道虽然已把「今天」换算掉，但落库的取值也一并写成绝对的 ——
 * 这样新写的记录与预置样本在同一个口径上，排序与比对不必先认一遍相对日。
 */
function formatNow() {
  return opTimeNow();
}

/** 标记已知晓 / 已沟通类时刻（与上面同一口径：YYYY-MM-DD HH:mm:ss） */
function formatAckNow() {
  return opTimeNow();
}

function onIncomingTicketEvent(
  type: TicketLiveEventType,
  content: string,
  who: string,
  options?: { supplementType?: string; notify?: boolean },
) {
  const when = formatNow();
  const recordId = `${type === 'urge' ? 'd' : 's'}-${Date.now()}`;
  if (type === 'urge') {
    tabData.value.dunningRecords.unshift({
      id: recordId,
      who,
      when,
      content,
      read: false,
      contacted: false,
    });
    d.value.insight.dunningCount += 1;
  } else {
    tabData.value.supplementRecords.unshift({
      id: recordId,
      who,
      when,
      supplementType: options?.supplementType ?? '问题描述补充',
      content,
      read: false,
      contacted: false,
    });
    d.value.insight.supplementCount += 1;
  }

  // 两处都要落记录（PRD-915 补充与催单 §5.4 / §6.2、《【720】工单处理履历》§6）：
  // 「关联/补充/催单」Tab 记录（上面）**与**「处理履历」时间线条目（下面），缺一不可。
  pushEntry(timeline.value, {
    category: type === 'urge' ? 'dunning' : 'customer',
    action: type === 'urge' ? 'dunning' : 'supplement',
    who,
    role: mapUserRole(user.roleKey),
    how: type === 'urge' ? '客户催单' : '客户补充',
    when,
    what: content,
    ...(type === 'urge' ? { dunningTimes: d.value.insight.dunningCount } : {}),
  });

  if (options?.notify !== false && pageActive.value) {
    pushLiveToast(type, content, who, when, options?.supplementType, recordId);
  }
}

/** 标记催单/补充为已知晓，并同步统计宫格计数 */
function markRecordAcknowledged(rec: { read?: boolean; readAt?: string }, isDunning: boolean) {
  if (rec.read) return;
  rec.read = true;
  rec.readAt = formatAckNow();
  const ins = d.value.insight;
  if (isDunning) ins.dunningReadCount = (ins.dunningReadCount ?? 0) + 1;
  else ins.supplementReadCount = (ins.supplementReadCount ?? 0) + 1;
}

/** 对客联系后自动置已联系，并连带已知晓（PRD §10.1） */
function syncContactedAfterOutreach() {
  // 刷机单处理人在「待响应」外呼 / 发短信 / 发邮件 → 转「处理中」（930 教育刷机单 PRD §6 / §7.1，M102）
  if (isFlash.value && (flashView.value === 'l1' || flashView.value === 'l2')) {
    flashStore.markRespondedByContact(d.value.no);
  }
  // 小智单同理（基线 §1 L25 / §7 L728：电话 / 短信 / 邮件属首次响应动作集）
  if (isXiaozhi.value) xiaozhiStore.markResponded(d.value.no);
  if (isRefund.value && !refundReadonlyView.value) refundStore.markRespondedOnPage(d.value.no);
  let touchedDunning = false;
  let touchedSupplement = false;
  for (const rec of tabData.value.dunningRecords) {
    if (!rec.contacted) {
      rec.contacted = true;
      markRecordAcknowledged(rec, true);
      touchedDunning = true;
    }
  }
  for (const rec of tabData.value.supplementRecords) {
    if (!rec.contacted) {
      rec.contacted = true;
      markRecordAcknowledged(rec, false);
      touchedSupplement = true;
    }
  }
  // 操作页内的记录置了还不够 —— 列表行的标记也要同步，否则列表 Tag 永远停在「待回」强调态、
  // 「催补待回」永远不出列（PRD-915 补充与催单 §9.2 / §10.1）。
  const row = TICKETS.find((x) => x.no === d.value.no);
  if (row && (touchedDunning || touchedSupplement)) {
    row.contactedAfterUrge = true;
    if (touchedDunning) { row.dunningContacted = true; row.dunningUnread = false; }
    if (touchedSupplement) { row.supplementContacted = true; row.supplementUnread = false; }
  }
}

function onMarkRecordRead(id: string) {
  const dRec = tabData.value.dunningRecords.find((r) => r.id === id);
  const rec = dRec ?? tabData.value.supplementRecords.find((r) => r.id === id);
  if (!rec || rec.read) return;
  markRecordAcknowledged(rec, !!dRec);
  syncUnreadToListRow();
}

/**
 * 该侧记录全部已知晓时，把列表行的「未知晓」标记置掉 —— Tag 靠它转降噪灰。
 * 只影响 Tag：「催补待回」出列另认 contactedAfterUrge（§10.1）。
 */
function syncUnreadToListRow() {
  const row = TICKETS.find((x) => x.no === d.value.no);
  if (!row) return;
  if (tabData.value.dunningRecords.every((r) => r.read)) row.dunningUnread = false;
  if (tabData.value.supplementRecords.every((r) => r.read)) row.supplementUnread = false;
}

function onToastMarkRead(item: TicketLiveToast) {
  if (item.recordId) onMarkRecordRead(item.recordId);
  dismissLiveToast(item.id);
}

function onLiveToastClick() {
  processTabsRef.value?.switchTab('related');
}

/** 原型演示：刷新后每 5 秒推送 1 条，共 3 条后停止（联调前替代 WebSocket） */
const DEMO_MAX_COUNT = 3;
const DEMO_INTERVAL_MS = 5_000;
let incomingDemoInterval: ReturnType<typeof setInterval> | null = null;
let incomingDemoTimeout: ReturnType<typeof setTimeout> | null = null;
let demoFiredCount = 0;

const DEMO_INCOMING_EVENTS: Array<{
  type: TicketLiveEventType;
  content: string;
  supplementType?: string;
}> = [
  { type: 'supplement', content: '设备插电后指示灯不亮,疑似主板供电模块故障', supplementType: '问题描述补充' },
  { type: 'urge', content: '要求今日内安排上门处理' },
  { type: 'supplement', content: '客户补充：已尝试更换电源线，问题依旧', supplementType: '问题描述补充' },
];

function stopIncomingDemo() {
  if (incomingDemoInterval) {
    clearInterval(incomingDemoInterval);
    incomingDemoInterval = null;
  }
  if (incomingDemoTimeout) {
    clearTimeout(incomingDemoTimeout);
    incomingDemoTimeout = null;
  }
}

function fireDemoEvent() {
  const item = DEMO_INCOMING_EVENTS[demoFiredCount % DEMO_INCOMING_EVENTS.length];
  const who = MOCK_FIRST_LINE_AGENTS[demoFiredCount % MOCK_FIRST_LINE_AGENTS.length];
  onIncomingTicketEvent(item.type, item.content, who, {
    supplementType: item.supplementType,
  });
  demoFiredCount += 1;
  if (demoFiredCount >= DEMO_MAX_COUNT) {
    stopIncomingDemo();
  }
}

function startIncomingDemo() {
  stopIncomingDemo();
  if (demoFiredCount >= DEMO_MAX_COUNT) return;
  // 刷机单的催补只来自页头催单 / 新建补充，不推送其他类型的样例进线事件（X7）
  if (isFlash.value) return;
  // 客服⇄售后链路上的单同理：补充 / 催单只画本单真实的记录（1025）
  if (isAftersaleChainTicket(TICKETS.find((x) => x.no === ticketNo.value))) return;
  // 种子以外的单（本会话新建、关联投诉建出的单）：只有本单真实提交的补充 / 催单，不推样例进线事件
  const no = ticketNo.value;
  if (!SEED_TICKET_NOS.has(no) && (TICKETS.some((x) => x.no === no) || derivedTickets.find(no))) return;

  incomingDemoTimeout = setTimeout(() => {
    incomingDemoTimeout = null;
    if (!pageActive.value || demoFiredCount >= DEMO_MAX_COUNT) return;
    fireDemoEvent();
    if (demoFiredCount < DEMO_MAX_COUNT) {
      incomingDemoInterval = setInterval(() => {
        if (!pageActive.value) return;
        fireDemoEvent();
      }, DEMO_INTERVAL_MS);
    }
  }, DEMO_INTERVAL_MS);
}

function pauseLiveNotify() {
  pageActive.value = false;
  stopIncomingDemo();
  dismissAllLiveToasts();
}

function resumeLiveNotify() {
  pageActive.value = true;
  startIncomingDemo();
}

watch(ticketNo, () => {
  demoFiredCount = 0;
  if (pageActive.value) startIncomingDemo();
});

onActivated(() => {
  resumeLiveNotify();
});

onDeactivated(() => {
  pauseLiveNotify();
});

onBeforeUnmount(() => {
  pauseLiveNotify();
});

/**
 * 客户侧催补落单后的**共同副作用**（PRD-915 补充与催单 §7.2 拉回 + §9 计数标识）。
 * 新建补充与催单都走这里 —— 两者副作用一致，差别只在记录去向与文案。
 *
 * 做三件事：
 * 1. **拉回处理节点**：调研中→撤回本次下送 / 审核中4态→撤回本次申请 / 已挂起→解除挂起，
 *    都回「处理中」，并写一条履历说明原因（不写的话坐席看不出状态为什么自己变了）。
 *    两个已升级态 / 已委派 / 已转出**不拉回**。
 * 2. **置行内 Tag 与催补待回标记**：hasDunning / hasSupplement 供列表行标识；
 *    contactedAfterUrge 复位为 false —— 新的一次催补必须重新联系一次才算回应。
 * 3. 客户催单或补充材料命中已挂起时幂等解挂；其他状态只续走原时钟，不重置、不回拨。
 */
function applyCsEventSideEffects(kind: 'supplement' | 'urge') {
  // ① 拉回
  const statusBefore = d.value.status as TicketStatus;
  if (statusBefore === '已挂起') {
    const resume = resumeTicketSla(d.value.no, 'customer-contact', Date.now(), timeline.value);
    if (!resume.ok) {
      message.error('客户事件已记录，但 SLA 恢复失败；工单保持挂起，请稍后重试');
      return;
    }
    syncDetailFromLedger(d.value);
    d.value.status = '处理中';
  }
  const pull = pullbackOnCsEvent(d.value.status as TicketStatus);
  // 刷机单（930 PRD §3.1 / §8）：调研中拉回（有处理人回处理中 / 无处理人进一线刷机池）与自动刷机中的催补通知由刷机服务落库
  if (isFlash.value && (d.value.status === '调研中' || d.value.status === '自动刷机中')) {
    flashStore.onCustomerUrge(d.value.no, kind);
  } else if (pull) {
    const from = d.value.status;
    d.value.status = pull.to;
    // 刷机单 SLA 未起算（一线名下、从未进教育刷机处理组池）的不提解决钟（PRD §4.3，F16）
    const slaCounted = !isFlash.value || (!!d.value.flash && isFlashSlaCounted(d.value.flash.state));
    pushEntry(timeline.value, {
      category: 'node',
      action: 'handle',
      who: '系统',
      role: '系统',
      how: pull.why,
      what: `${pull.why}：${from} → ${pull.to}。${slaCounted ? 'SLA 解决钟接着跑，不重置。' : ''}`,
    });
    // 刷机单审核中 / 已挂起照基线拉回，子状态同步回工单库
    if (isFlash.value) flashStore.syncStatus(d.value.no, pull.to);
    // 个册退费单调研中拉回同咨询单，子状态同步回工单库（调研中挂段随之并入账本）
    if (isRefund.value) {
      refundStore.syncStatus(d.value.no, pull.to, { how: pull.why, what: `${pull.why}：${from} → ${pull.to}。SLA 解决钟接着跑，不重置。` });
    }
  }
  // 个册退费单（1120 第 6 章）：外部处理人名下 / 系统退费中发催补通知（系统退费中不拉回，发最近一次提交退费的校园经理）
  if (isRefund.value) {
    const detail = kind === 'urge'
      ? tabData.value.dunningRecords[0]?.content || '坐席发起催单'
      : tabData.value.supplementRecords[0]?.supplementType ?? '';
    refundStore.onCustomerUrge(d.value.no, kind, detail);
  }
  // 刷机单落在审核中四态 / 已委派时，`onCustomerUrge` 不接管，站内催补通知在这里补发
  // （基线 ※19：收件＝当前处理人，无处理人发归属组；协办人不另发）
  if (isFlash.value && (STATUS_GROUP[statusBefore] === '审核中' || statusBefore === '已委派')) {
    flashStore.notifyCsEvent(d.value.no, kind);
  }
  // ② 行内 Tag + 催补待回：新的一次催补 → 复位为「未联系」
  const row = TICKETS.find((t) => t.no === d.value.no);
  if (row) {
    // 新的一次催补 → 该侧重新回到「待回」：hasXxx 置上、对应的"已联系"复位。
    // 只复位这一侧 —— 另一侧若早已联系过，不该被这次事件拖回待回态。
    if (kind === 'urge') {
      row.hasDunning = true;
      row.dunningContacted = false;
      row.dunningUnread = true;
    } else {
      row.hasSupplement = true;
      row.supplementContacted = false;
      row.supplementUnread = true;
    }
    row.contactedAfterUrge = false;
  }
}

function onSupplementSubmit(payload: {
  supplementType: string;
  content: string;
  attachments: string[];
  complaintCategories?: { cat1: string; cat2: string }[];
  complaintChannels?: { platform: string; complaintNo: string; complaintContent: string }[];
}) {
  onIncomingTicketEvent('supplement', payload.content, formatTicketRecordWho(user.name, user.roleKey), {
    supplementType: payload.supplementType,
    notify: false,
  });
  const record = tabData.value.supplementRecords[0];
  if (record && payload.attachments.length) {
    record.attachments = payload.attachments;
  }
  if (record && payload.complaintCategories?.length) {
    record.complaintCategories = payload.complaintCategories;
  }
  if (record && payload.complaintChannels?.length) {
    record.complaintChannels = payload.complaintChannels;
  }

  // 「补充投诉信息」的两项补录：投诉分类只追加一组，投诉渠道记录逐条追加。
  // 都是**只追加、不覆盖**——原有记录一条不动（PRD-915 补充与催单 §5.3）。
  if (payload.complaintCategories?.length) {
    d.value.complaint.categories = [
      ...d.value.complaint.categories,
      ...payload.complaintCategories,
    ];
  }
  if (payload.complaintChannels?.length) {
    d.value.complaint.platforms = [
      ...d.value.complaint.platforms,
      ...payload.complaintChannels.map((c) => ({
        platform: c.platform,
        complaintNo: c.complaintNo,
        complaintContent: c.complaintContent,
        fromSupplement: true,
      })),
    ];
  }

  applyCsEventSideEffects('supplement');
  processTabsRef.value?.switchTab('related');
  message.success(
    payload.complaintChannels?.length
      ? `补充信息已提交，已追加 ${payload.complaintChannels.length} 条投诉渠道记录`
      : '补充信息已提交',
  );
}

function onDunningSubmit(payload: { content: string; attachments: string[] }) {
  const who = formatTicketRecordWho(user.name, user.roleKey);
  onIncomingTicketEvent('urge', payload.content, who, { notify: false });
  const record = tabData.value.dunningRecords[0];
  if (record && payload.attachments.length) {
    record.attachments = payload.attachments;
  }
  /**
   * 已关联产研反馈：与「关联/补充/催单」同步写一条到产研反馈时间线。
   *
   * 🔴 **小智单不写这一条**（1130 一·补 B26）：催单与新建补充在小智单上**保留**，
   * 但内容**不同步产研** —— 只落工单系统的工单与处理履历（上面 `onIncomingTicketEvent`
   * 那一笔已经落了）。这条记录的 `side` 是「客服工单」、标题写「请产研尽快跟进」，
   * 正是"把催单推给产研"的那一笔，小智单必须跳过。
   */
  const sync = d.value.feishuSync;
  if (!isXiaozhi.value && sync && sync !== 'none' && sync !== 'failed') {
    const when = record?.when ?? formatNow();
    d.value.feishuRecords = [
      ...(d.value.feishuRecords ?? []),
      {
        id: `fs-dunning-${Date.now()}`,
        kind: 'dunning',
        title: '催单 · 请产研尽快跟进',
        content: payload.content || '坐席发起催单',
        who,
        side: '客服工单',
        when,
        meta: '催单',
      },
    ];
  }
  processTabsRef.value?.switchTab('related');
  applyCsEventSideEffects('urge');
  message.success('催单信息已提交');
}

function formatCancelReason(reason: string, remark: string) {
  return remark ? `${reason}：${remark}` : reason;
}

function onCancelSubmit(payload: { reason: string; remark: string }) {
  dispatch({ type: '取消工单', reason: formatCancelReason(payload.reason, payload.remark) });
  // 刷机单（1013 B4）：子状态写回工单库、SLA 中止停表，刷新与工作台读到同一个状态
  if (isFlash.value) {
    flashStore.stopSla(d.value.no, true);
    flashStore.syncStatus(d.value.no, d.value.status, { clearAssignee: false });
  }
}

/**
 * 原单已终态（含升级投诉后的关闭）时，补充/催单不能直接落在原单上——
 * 按《【815】关联投诉 PRD》§5.2：基于原单建新单（新单号）+ 新单关联原单，再在新单上补充/催单。
 * @returns true = 已接管本次点击（走建新单），调用方不再打开原单弹窗
 */
function confirmCarryOnNewTicket(kind: '补充' | '催单'): boolean {
  if (!isTicketTerminated(d.value.status)) return false;
  const source = TICKETS.find((row) => row.no === d.value.no);
  const childNo = source?.continuationChildNo || d.value.childTickets[0]?.no;
  if (childNo) {
    const child = TICKETS.find((row) => row.no === childNo);
    message.info(child && !isTicketTerminated(child.nodeStatus) ? `请在承接工单 ${childNo} 追加本次补充` : `本次补充已有承接工单 ${childNo}，请在该单上处理`);
    void router.push(`/tickets/${childNo}`); return true;
  }
  // 因**升级**而关闭 → 业务在新单上，引导过去，不再建第三张单（Zendesk 合并口径）
  if (supersededBy.value) {
    const target = supersededBy.value;
    Modal.confirm({
      title: `本单已升级为 ${target.no}`,
      content: `${kind}信息应落在新单上，避免落到已作废的旧单。是否前往新单？`,
      okText: '前往新单',
      cancelText: '取消',
      onOk: () => openRelation(target),
    });
    return true;
  }
  Modal.confirm({
    title: '本单已结束，将新建一张承接工单来处理本次补充，是否继续？',
    content: `将基于原单 ${d.value.no} 新建工单（新单号）并关联原单。请将${kind}信息填写在问题描述中。`,
    okText: '基于原单建新单',
    cancelText: '取消',
    onOk: () => openReopenCreate(),
  });
  return true;
}

/* ---------------- 回传处理结果（③，《【1025】》§4.2） ---------------- */

const resultModalOpen = ref(false);
const resultSubmitting = ref(false);
const resultError = ref('');

/**
 * 回传落库：本单状态、处理人不变；第一次回传使售后单解冻（卡片取售后侧返回状态），其后标「补充回传」。
 * 工单行与本页同步写，来源位上的客服单只刷售后卡片、不改状态。
 */
async function onAftersaleResultConfirm(p: { conclusion: string; note: string }) {
  const la = d.value.linkedAftersale;
  const row = TICKETS.find((x) => x.no === d.value.no);
  if (!la || !row || resultSubmitting.value) return;
  const first = (row.aftersaleResultCount ?? 0) === 0;
  resultSubmitting.value = true;
  resultError.value = '';
  const res = await submitAftersaleResult({
    no: la.no, ticketNo: d.value.no, conclusion: p.conclusion, note: p.note,
    operator: user.name || '当前坐席', at: nowFullText(), first,
  });
  resultSubmitting.value = false;
  if (!res.ok) {
    resultError.value = `回传失败：${res.error ?? ''}`;
    return;
  }
  const applied = applyAftersaleResult(row, {
    conclusion: p.conclusion, note: p.note,
    who: user.name || '当前坐席', role: mapUserRole(user.roleKey), at: nowFullText(),
    unfrozenStatus: res.status,
  });
  Object.assign(row, applied.ticket);
  const entry = applied.ticket.eventTimeline?.[applied.ticket.eventTimeline.length - 1];
  if (entry) timeline.value.push({ ...entry });
  la.resultCount = row.aftersaleResultCount;
  if (applied.first && row.aftersaleOriginStatus) {
    la.status = row.aftersaleOriginStatus;
    // 解冻后售后单状态同步到来源位上的客服单卡片（售后侧随后以 AS_PROGRESS 推送，客服单状态不变）
    const srcRow = TICKETS.find((x) => x.linkedAftersaleNo === la.no);
    if (srcRow) reactive(srcRow).linkedAftersaleStatus = row.aftersaleOriginStatus;
  }
  resultModalOpen.value = false;
  message.success('已回传处理结果');
}

/** 页头「关联售后」：只给投诉单（转售后在底栏，只给非诉单） */
function openLinkAftersale() {
  if (d.value.type !== '投诉' || !canLinkAftersale.value) return;
  if (!d.value.product.afterSaleEnabled) {
    message.warning(NO_AFTERSALE_LINK_TIP);
    return;
  }
  if (canCreateAftersale.value) actionBarRef.value?.openAftersale();
}

function onHeaderAction(name: string) {
  switch (name) {
    case '升级投诉':
    case '升级外投':
      // 基线 ※8a：二线第一跳的自主发起权已收回，改走风险报备。
      // 拦在这里而不是把按钮藏掉——藏掉只会让坐席以为入口没了，不知道该改走哪条路。
      if (escalateReportFirstTip.value) {
        message.warning(escalateReportFirstTip.value);
        // 本单给了「风险报备」入口时顺手带到那个 Tab，少一次自己找
        if (isFlash.value ? riskReportButtonShown.value : showRiskReport.value) processTabsRef.value?.switchTab('risk');
        return;
      }
      openEscalate(name === '升级外投' ? 'external' : 'complaint');
      break;
    case '关联投诉': // 刷机单（1013 A21 / B5）：打开新建投诉单，预填客户与产品，提交后与本单弱关联
      if (flashLinkGate.value?.forbidden) {
        message.warning(flashLinkGate.value.tip ?? '');
        return;
      }
      openOperationCreate('linkComplaint', isRefund.value
        ? { ...buildFlashLinkComplaintPrefill(d.value), desc: refundLinkComplaintDesc(d.value.no) }
        : buildFlashLinkComplaintPrefill(d.value));
      break;
    case '关联售后': // 投诉工单：独立动作（1025），打开售后建单弹窗，提交落 applyOpAction 的「关联售后」分支
      openLinkAftersale();
      break;
    case '激活售后单': // ④ 咨询单升级投诉而来的投诉单：「关联售后」位的激活形态，与底栏共用同一个确认弹窗（口径定稿 6d）
      if (d.value.type === '投诉' && canActivateAftersale.value) actionBarRef.value?.openActivate();
      break;
    case '回传处理结果': // 售后升级投诉转入的投诉单：「关联售后」位的回传形态（《【1025】》§4.2）
      resultError.value = '';
      resultModalOpen.value = true;
      break;
    case '新建补充':
      if (confirmCarryOnNewTicket('补充')) return;
      supplementModalOpen.value = true;
      break;
    case '催单':
      if (confirmCarryOnNewTicket('催单')) return;
      dunningModalOpen.value = true;
      break;
    case '取消工单':
      cancelModalOpen.value = true;
      break;
    case '风险管控':
      // 置灰态的键盘 / 程序调用兜底走同一句提示，与按钮悬停文案一处不分叉
      if (riskControlBlocked.value) {
        message.warning(riskControlTip.value);
        return;
      }
      riskControlOpen.value = true;
      break;
    default:
      toast(name);
  }
}

function updateForm(next: ProcessFormDraft) {
  form.value = next;
}

function updateTabData(next: OperationTabData) {
  tabData.value = next;
}

/**
 * 速览带「最新处理」：取处理履历里最近一次保存的处理结果与技术支持处理结果，
 * 处理人、时间随履历条目；领取、升级、流转等事件不进这张卡。
 * 刷机单另有「刷机处理记录」一块排在前面（PRD §5.2），刷机处理记录不再并进处理结果。
 */
/** 「最新处理」整卡取数：与列表「最新」格同一个函数（`latestHandlingFrom`，D4） */
const latestSnapshot = computed(() => {
  const st = isFlash.value ? d.value.flash?.state : undefined;
  return latestHandlingFrom(
    timeline.value,
    isFlash.value
      ? { record: st?.record, result: normalizeFlashResult(st?.result), assignee: TICKETS.find((t) => t.no === d.value.no)?.assignee }
      : undefined,
  );
});
/** 速览带「最新处理」· 刷机处理记录块（刷机单）：正文、刷机处理结论取工单库现值 */
const latestFlashRecord = computed(() => latestSnapshot.value.flashRecord);
watch(
  latestSnapshot,
  (snap) => {
    d.value.latestHandling = snap.items;
    // 老四类列表行的「最新」仍读工单行摘要：同步为同一份取数里最近的一条（刷机单列表直接按同一函数现算）
    const listTicket = TICKETS.find((t) => t.no === d.value.no);
    const preview = latestHandlingPreviewOf(snap);
    if (listTicket && preview) listTicket.latestHandling = preview.text;
  },
  { immediate: true },
);
// 切单后技术支持 Tab 按新单重建，变更基线跟着取新单的值（post：等 Tab 数据重建完）
watch(() => d.value.no, () => {
  processBaseline.__tech = (tabData.value.techDraft?.processResult ?? '').trim();
}, { flush: 'post' });

/**
 * 从工单池进入即自动领取（用户 10-19：不区分工单类型；刷机池与其他入口不自动领取）。
 * 三道同时成立才领：带工单池入口标记 ∧ 本单自身「未认领、在池里、处理人为空」（`canAutoClaim`）∧ 当前登录人此刻可领取。
 * 入口标记读到即从地址栏去掉，刷新不再领；任一道不成立按原样打开（待领取视角照常出「领取」）。
 * 进来时已被他人领走的，照手动领取的提示告知。
 */
watch(
  () => [d.value.no, route.query] as const,
  () => {
    if (!isPoolEntry(route.query)) return;
    void router.replace({ query: withoutPoolEntry(route.query) });
    const row = TICKETS.find((x) => x.no === d.value.no);
    if (!canAutoClaim(row)) {
      const holder = row?.assignee?.trim();
      if (holder && holder !== '系统' && holder !== currentHandlerName(user.roleKey, user.name)) {
        message.warning(`该工单已被 ${holder} 领取`);
      }
      return;
    }
    if (!pageClaimable.value) return;
    onClaim();
  },
  { immediate: true, flush: 'post' },
);
</script>

<template>
  <div class="op-page">
    <OpHeader
      :detail="d"
      :ticket-no="ticketNo"
      :readonly="pageReadonly"
      :can-supplement="canSupplement"
      :can-dunning="canDunning"
      :can-escalate-complaint="canEscalateComplaint"
      :can-link-aftersale="canLinkAftersale"
      :can-cancel-ticket="canCancelTicket"
      :ticket-unclaimed="ticketUnclaimed"
      :show-risk-control="showRiskControl"
      :risk-control-blocked="riskControlBlocked"
      :risk-control-tip="riskControlTip"
      :customer-entry-locked="customerEntryLocked"
      :superseded-by="supersededBy"
      :escalate-gate="flashLinkGate"
      :link-complaint="isFlash || isRefund || isXiaozhi"
      :cancel-blocked-tip="cancelBlockedTip"
      :risk-grade="titleRiskGrade"
      :risk-reporting="titleRiskReporting"
      @action="onHeaderAction"
      @open-relation="openRelation"
      @open-superseded="supersededBy && openRelation(supersededBy)"
    />

    <!--
      风险等级 / 报备中两枚状态标落在 OpHeader 的**标题行**里（优先级之后、标题之前），
      判据与文案复用工单列表行内标那一套，见 `titleRiskGrade` / `titleRiskReporting`。

      🔴 页头常驻行**只剩下面的风险处理建议条**：原来的「风险标记」行（标记人 / 标记时间 /
      标记备注 +「查看标记」入口）与更早的「报备中」提示行都已整行删除 ——
      标记结论与报备中收进标题行两枚标，明细去「风险报备」Tab 的「风险标记」块；
      报备中另有 Tab 状态圆点 + Tab 内在队只读卡 + 底栏按钮置灰提示承担
      （见 `processTabDots` 上的说明）。**不要再往页头加回这两条提示行。**
    -->

    <!--
      建议标记（《【930】》§3.3）：协同处理挂上来的正交标记，装历次勾选的建议事项。
      **状态不变、处理人不变**，它不是子状态、不进动作矩阵判据 —— 摆在页头是因为
      这几项恰恰是"接下来要处理人做的事"，收在 Tab 里等于让人自己去翻。人不直接摘，
      工单进终态时随页头一起消失。
    -->
    <div v-if="riskAdviceMarks.length" class="risk-report-banner risk-advice-banner">
      <span class="rrb-text">风险处理建议</span>
      <span v-for="a in riskAdviceMarks" :key="a" class="rrb-advice">{{ a }}</span>
      <button type="button" class="rrb-link" @click="processTabsRef?.switchTab('risk')">
        查看风险处理建议
      </button>
    </div>

    <!-- 顶部通栏速览带：客户诉求 | 客户全景宫格 | 最新处理（关注信息一屏） -->
    <div class="op-overview-wrap" :class="{ elevated: overviewExpanded }">
      <OpOverviewBand
        :detail="d"
        :flash="isFlash ? d.flash : undefined"
        :flash-record="latestFlashRecord"
        @select="onOverviewSelect"
        @expand-change="overviewExpanded = $event"
      >
        <template #live-notify>
          <TicketEventToastStack
            v-if="pageActive"
            embedded
            :items="liveToasts"
            @dismiss="dismissLiveToast"
            @click="onLiveToastClick"
            @mark-read="onToastMarkRead"
          />
        </template>
      </OpOverviewBand>
    </div>

    <div v-if="showDelegatePanel" class="op-delegate-wrap">
      <OpDelegatePanel
        :tasks="delegateAllTasks"
        :current-batch="delegateCurrentBatch"
        :my-tasks="isDelegateeView ? delegateMyTasks : []"
        @handle="onDelegateTaskHandle"
      />
    </div>

    <div class="op-body">
      <div class="op-main">
        <OpProcessTabs
          ref="processTabsRef"
          :detail="d"
          :ticket-no="ticketNo"
          :tab-data="tabData"
          :form="form"
          :risk-verification="riskMonitorVerify"
          :risk-report-entry-visible="riskBarForm === 'report' && showRiskReport"
          :timeline="timeline"
          :expanded-sections="expandedSections"
          :active-chip="activeChip"
          :filled-supplement-count="filledSupplementCount"
          :tab-dots="processTabDots"
          :readonly="tabsReadonly"
          :post-close="postClose"
          @closing-note-files-added="onClosingNoteFilesAdded"
          :post-close-editable="postCloseEditable"
          :lead-no-editable="leadNoEditable"
          :is-primary-handler="isPrimaryHandler"
          :tab-writable-override="tabWritableOverride"
          :flash-errors="flashFormErrors"
          :flash-line="flashFormLine"
          @toggle-section="toggleSection"
          @select-chip="selectChip"
          @update:form="updateForm"
          @update:tab-data="updateTabData"
          @mark-read="onMarkRecordRead"
          @feishu-activate="onFeishuActivate"
          @feishu-retry="onFeishuRetry"
          @dunning="dunningModalOpen = true"
          @attachment-upload="onAttachmentTabUpload"
          @attachment-delete="onAttachmentTabDelete"
          @attachment-count-refresh="refreshAttachmentCount('tab-enter')"
        >
          <template v-if="incomingTransfer || (isFlash && d.flash) || (isRefund && d.refund)" #process-top>
            <section v-if="incomingTransfer" class="transfer-note">
              <div><strong>本次转交备注</strong><span>售后转客服</span>
                <span>{{ incomingTransfer.operator }}</span><time>{{ incomingTransfer.at }}</time>
              </div>
              <p>{{ incomingTransfer.note }}</p>
            </section>
            <template v-if="isFlash && d.flash">
              <OpFlashResultCard :flash="d.flash" />
              <OpFlashInfoBlock :info="d.flash.info">
                <template v-if="flashEditInfo" #actions>
                  <button
                    type="button"
                    class="flash-edit-btn"
                    :disabled="flashEditInfo.forbidden"
                    :title="flashEditInfo.forbidden ? flashEditInfo.tip : undefined"
                    @click="onFlashEditInfo"
                  >修改刷机信息</button>
                </template>
              </OpFlashInfoBlock>
            </template>
            <OpRefundInfoBlock v-else-if="isRefund && d.refund" :refund="d.refund" :customer="d.customer.name" />
          </template>
        </OpProcessTabs>
      </div>

      <OpSidePanel
        :detail="d"
        :ticket-id="ticketNo"
        :contact-actions="flashContactActions"
        @contact="onContact"
        @action="toast"
      />
    </div>

    <!--
      一线视角演示单：隐藏底部流转操作栏（下送/升级/调剂/委派/挂起/关闭/强结属二线权限）。
      组件本身仍挂载——头部「关联售后」等动作复用它内部的弹窗。
    -->
    <OpActionBar
      ref="actionBarRef"
      :hide-bar="hideActionBar"
      :save-only="postCloseEditable || isDelegateeView"
      :ticket-no="ticketNo"
      :ticket-title="d.title"
      :ticket-type="d.type"
      :is-flash="isFlash"
      :is-xiaozhi="isXiaozhi"
      :claimable="xiaozhiClaimable"
      :frontline-account="d.xiaozhi?.frontlineAccount"
      :closure-mode="d.closureMode"
      :after-sale-enabled="d.product.afterSaleEnabled"
      :op-state="opState"
      :suspend-info="suspendInfo"
      :draft-saved-at="draftSavedAt"
      :return-count="d.returnCount ?? 0"
      :feishu-eligible="feishuEligible"
      :feishu-sync="d.feishuSync"
      :xiaozhi-rd-returned="xiaozhiRdReturned"
      :xiaozhi-rd-pending="xiaozhiRdPending"
      :aftersale-context="aftersaleContext"
      :aftersale-form="aftersaleForm"
      :service-type="form.serviceType"
      :service-method="form.serviceMethod"
      :problem-cause="form.problemCause"
      :process-result="form.processResult"
      :group-names="d.groupNames"
      :group-id="d.groupId"
      :last-handler="d.lastHandler"
      :delegate-targets="d.delegateInfo?.targets"
      :delegate-pending-targets="delegatePendingTargets"
      :at-tech-support="atTechSupport"
      :show-risk-report="showRiskReport"
      :risk-report-pending="riskReportPending"
      :risk-forbidden-tip="riskForbiddenTip"
      :flash-view="flashView"
      :flash-stage="flashStage"
      :flash-is-initiator="flashIsInitiator"
      :flash-has-forwarder="flashHasForwarder"
      :flash-forward-tip="flashForwardTip"
      :flash-forward-escalate="flashForwardEscalate"
      :flash-forward-ok-text="flashForwardOkText"
      :flash-consult-forward="flashFormLine === 'l2'"
      :frozen-tip="refundInProgress ? REFUND_TIP.inProgress : undefined"
      :refund-to-manager="refundToManager"
      :refund-manager-options="refundManagerOptions"
      :refund-manager-default="refundManagerDefault"
      @flash-escalate="onFlashEscalateL2"
      @flash-forward-blocked="onFlashForwardBlocked"
      @claim="onClaim"
      @action="onAction"
      @cancel="cancelModalOpen = true"
      @withdraw="onWithdraw"
      @transfer-ticket="openChildCreate"
      @risk-report="onRiskReport"
    />

    <OpAftersaleResultModal
      v-if="d.linkedAftersale"
      v-model:open="resultModalOpen"
      :no="d.linkedAftersale.no"
      :title="d.linkedAftersale.title"
      :loading="resultSubmitting"
      :error="resultError"
      @confirm="onAftersaleResultConfirm"
    />

    <CreateTicketModal
      v-model:open="createOpen"
      :prefill="createPrefill"
      :submit-handler="submitOperationCreate"
      @created="onOperationCreated"
    />

    <OpStatDetailModal
      :open="statModalKey !== null"
      :table="statTable"
      :width="statModalWidth"
      :view-all-label="statViewAllLabel"
      @update:open="(v) => { if (!v) statModalKey = null; }"
      @open-ticket="onStatOpenTicket"
      @view-all="onStatViewAll"
    />

    <OpSupplementModal
      v-model:open="supplementModalOpen"
      :ticket-type="d.type"
      :complaint-type="d.complaint.complaintType"
      :ticket-source="d.source"
      :existing-platforms="d.complaint.platforms"
      :existing-categories="d.complaint.categories"
      :is-external-appeal="d.isExternalAppeal"
      @submit="onSupplementSubmit"
    />

    <OpDunningModal
      v-model:open="dunningModalOpen"
      @submit="onDunningSubmit"
    />

    <!--
      页头右上角「风险管控」点开的东西。**只在按钮出得来时挂载**：
      非投诉支一打开就会自动领取本单那条在队条目（原底栏「风险评估」那条，照旧），
      恒挂的话在没有入口的单上也会跟着跑领取那一步。
    -->
    <OpRiskControlModal
      v-if="showRiskControl"
      v-model:open="riskControlOpen"
      :ticket-no="ticketNo"
      :ticket-type="d.type"
    />

    <OpCancelModal
      v-model:open="cancelModalOpen"
      @submit="onCancelSubmit"
    />

    <OpFlashInfoEditModal
      v-if="isFlash && d.flash"
      v-model:open="flashInfoModalOpen"
      :info="d.flash.info"
      :submitter="flashInfoSubmitter"
      :customer-region="d.customer.region && d.customer.region !== '—' ? d.customer.region : undefined"
      @done="onFlashInfoDone"
    />

    <OpFlashEscalateModal
      v-if="isFlash"
      v-model:open="flashEscalateOpen"
      @submit="onFlashEscalateSubmit"
    />

    <OpSmsModal
      v-model:open="smsModalOpen"
      :phone="smsPhone"
      :ctx="notifyCtx"
      @submit="onSmsSubmit"
    />

    <OpEmailModal
      v-model:open="emailModalOpen"
      :email="emailTo"
      :ctx="notifyCtx"
      @submit="onEmailSubmit"
    />

  </div>
</template>

<style scoped>
.transfer-note {
  padding: 10px 12px; border: 1px solid #dbe9ff; border-radius: 6px;
  background: #f3f8ff; font-size: 13px; overflow-wrap: anywhere;
}
.transfer-note > div {
  display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px;
  color: #64748b; font-size: 12px;
}
.transfer-note strong { color: #165bce; font-size: 13px; }
.transfer-note p { white-space: pre-wrap; margin: 5px 0 0; line-height: 1.65; color: #172b4d; }
/* 填满外壳滚动容器，头部 + 速览带常驻，主体区独立滚动 → 关注信息一屏 */
.op-page {
  --op-block-gap: var(--flowos-page-gap);
  display: flex; flex-direction: column; height: 100%; overflow: hidden;
  background: #f9fafb;
}
/* 刷机信息区块头「修改刷机信息」（PRD §5.3），与区块外链同一行 */
.flash-edit-btn {
  height: 24px;
  padding: 0 10px;
  font-size: 12px;
  color: #1a6fff;
  background: #fff;
  border: 1px solid #1a6fff;
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
}
.flash-edit-btn:hover:not(:disabled) { background: #eef4ff; }
.flash-edit-btn:disabled { color: #9ca3af; border-color: #d1d5db; background: #f9fafb; cursor: not-allowed; }
.op-overview-wrap {
  flex: none;
  padding: 0;
  position: relative;
  z-index: 1;
}
/*
  页头提示行的共用骨架（刷机回传条 / 风险处理建议条两家共用这一副）：
  一行细文本，不是色块 —— 无底色、无边框、无圆角，只用一枚 6px 圆点带状态色。
  高度压到 22px 上下，让位给下方的速览带：那里才是坐席处理这张单要看的东西。
  类名沿用 `risk-report-banner` 是历史名（报备提示行已删），当骨架读即可。
*/
.risk-report-banner {
  flex: none;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin: 6px 20px 0;
  padding: 2px 12px;
  font-size: 12px;
}
.rrb-dot {
  width: 6px; height: 6px; border-radius: 50%; flex: none;
  background: #f97316;
}
.rrb-text { font-weight: 600; color: #4b5563; }
.rrb-link {
  margin-left: auto;
  padding: 0;
  font-size: 12px;
  font-family: inherit;
  color: #1a6fff;
  background: none;
  border: none;
  cursor: pointer;
}
.rrb-link:hover { text-decoration: underline; }
/* 建议标记：一排小标，不带点 —— 它不是"等结论"的状态，是"要去做"的清单 */
.risk-advice-banner .rrb-text { color: #9a3412; }
.rrb-advice {
  padding: 1px 8px;
  font-size: 11px;
  font-weight: 600;
  color: #9a3412;
  background: #fff7ed;
  border: 1px solid #fed7aa;
  border-radius: 999px;
}
.op-overview-wrap.elevated { z-index: 50; }
.op-delegate-wrap { flex: none; padding: 0; }
.op-body {
  display: flex;
  gap: var(--op-block-gap);
  padding: 0;
  flex: 1;
  min-height: 0;
  align-items: stretch;
}
.op-main {
  flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column;
}
</style>
