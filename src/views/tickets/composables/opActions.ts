import { isFlashTicket } from '@/views/tickets/types/flash';
import { isXiaozhiTicket } from '@/views/tickets/types/xiaozhi';
import type { TlRole, TimelineEntry, TimelineFieldChange } from '@/views/tickets/types/ticketDetail';
import { TICKET_DETAIL } from '@/mock/ticketDetail';
import type { TicketDetailMeta, FeishuRecord, LinkedAftersale } from '@/mock/ticketDetail';
import { TICKETS } from '@/mock/tickets';
import { SUPERIOR_CHAIN } from '@/mock/notifyRules';
import { useDerivedTicketStore } from '@/stores/derivedTickets';
import type { RoleKey } from '@/config/roles';
import { AFTERSALE_INBOUND_SOURCE, normalizeTicketSource } from '@/views/tickets/types/createTicket';
import { handlerGroupOf, resolveTicketGroupNames, type TicketStatus } from '@/views/tickets/types/ticket';
import { useUserStore } from '@/stores/user';
import { useTenantStore } from '@/stores/tenant';
import { useFlashStore } from '@/stores/flash';
import { useDispatchStore } from '@/stores/dispatch';
// 终态判定单一实现：与头部按钮、只读锁同源，避免两处各写一份正则再漂
import { isTicketTerminated } from './complaintEscalation';
import { aftersaleLinkDemotedEntry } from './aftersaleEvents';
import { opTimeNow } from '@/views/tickets/utils/opTime';
import { formatResumeNow } from '@/views/tickets/utils/holdAutoResume';
import {
  applyTransferDispatch, scheduleEscalateDispatch, techPoolLabel,
} from '@/views/tickets/components/operation/dispatch/transferDispatch';
import { APPROVALS, createHoldApproval } from '@/mock/approvalCenter';
import { ensureSlaLedger, resumeTicketSla, slaLedgerPersistError, syncDetailFromLedger } from '@/stores/slaLedger';

/** 升级通道 · 飞书项目（消费者BG专属，走 OpenAPI 推送产研反馈单） */
export const FEISHU_ESCALATE_CHANNEL = '飞书项目 · 产研反馈单';

// 操作页内部的轻量处理态枚举，**不是**工单状态机。
// 工单子状态的唯一真源是基线 §1 的 25 个子状态（见 `types/ticket.ts` 的 BASELINE_STATUSES）。
// 下面每个枚举后的中文只是它在 UI 上的近似呈现，其中「待审核」不是基线子状态名
// （基线对应的是四个审核态），落库与对外呈现一律取基线名，不要拿这里的中文当状态值用。
// `closed` 一档对应的基线子状态是「已关闭」——它已是可落库子状态（基线 §1 该行
// 「友好沟通后关闭」），但本枚举仍只是操作页的呈现态，粒度比子状态粗。
export type TicketOpState =
  | 'processing'  // 处理中
  | 'suspended'   // 已挂起
  | 'review'      // 待审核（下送后）
  | 'resolved'    // 调研中（下送 / 标记已解决后）
  | 'settled'     // 已结案（强结/正常结案后）
  | 'transferred' // 已转出（非诉转售后后的等待态：原单不关闭、客服侧冻结，等售后回传终态）
  | 'closed'      // 已关闭
  | 'cancelled';  // 已取消

export interface SuspendInfo {
  reason: string;
  detail: string;
  resumeAt: string;
  operator: string;
  at: string;
}

/*
 * 规范的 9 子流程操作 + 常驻（保存/标记已解决）+ 管理类（关闭/取消）。
 *
 * ⚠️ 「**归档工单**」已移除（按基线核对）：基线「动作 × 状态」与「动作 × 角色」两张表里
 * **没有这个动作**，操作页按钮对照表的底栏与头部两行也都没有它；关闭类动作只有「关闭」与
 * 「强结」，且**两个都走审批**。原实现却让它一键直落终态「已关闭」，等于给关闭开了条
 * 绕过审批的后门；它也从来没进过底栏展示顺序（BAR_ORDER），界面上点不到。
 * 「归档」本身是**与状态正交的留存维度**（工单上的 archived 标记 + 工单列表「已归档」视图），
 * 不是状态、也不需要工单页的按钮，那部分保留不动。
 */
export type OpActionType =
  | '保存草稿' | '标记已解决'
  | '调剂' | '委派' | '下送' | '撤回' | '强结' | '转单'
  | '挂起' | '恢复' | '退回' | '升级' | '同步飞书' | '转售后' | '升级投诉' | '撤销委派' | '催办' | '风险报备'
  // 「关联售后」：投诉单在工单头建关联售后单（①格，本单状态不变）。1025 起与「转售后」（②格，
  // 非诉单进「已转出」）拆成两个独立动作——履历、门控、置灰文案各走各的，不再复用转售后分支
  | '关联售后'
  // 「协同处理」是基线 v1.23 新收进动作矩阵的第 28 个动作（§2 一列 / §4 一行）：
  // 它**改工单**（挂建议标记、写履历、发通知），够得上独立动作；报备与评估只改队列条目故不进表。
  // ⚠️ 它同时是风险那一枚按钮的第三种形态（基线 ※29），**不在 BAR_ORDER 里另开一枚按钮** ——
  // 它落在**页头「风险管控」**上（2026-09-28 裁决，与评估结论合成一枚），
  // 形态判定见 opActionRegistry.ts 的 resolveRiskActionForm / resolveRiskControlForm。
  | '协同处理'
  | '激活飞书' | '激活售后'
  | '关闭工单' | '取消工单'
  // 「转校园经理」：只对个册退费单（1120，用户 10-27 方案 B），落库走个册退费服务，不进通用分支
  | '转校园经理';

/**
 * 调剂（【1215】PRD 9.4）：`mode` 到人 / 到池。`scope` 保留给按旧形态读取的入口（到池＝cross）；
 * 到人时 `target` 为处理人姓名、`poolId` 为调剂后归属池（归属组随池）；到池时 `poolId` 为目标池。
 */
export interface TransferPayload {
  scope: 'same' | 'cross';
  target: string;
  reason: string;
  mode?: 'person' | 'pool';
  poolId?: string;
}
/** 委派到人：逐人任务说明 */
export interface DelegateAssigneeTask { name: string; task: string; }
/** 委派到组：逐组任务说明；协助办理人可不选，由组内认领 */
export interface DelegateGroupTask { groupId: string; groupName: string; assignee?: string; task: string; }
export interface DelegatePayload {
  mode: 'person' | 'group';
  /** 协办对象文本：到人＝姓名，到组＝组名（指定了人时「组名(姓名)」），多条顿号拼接 */
  target: string;
  /** 到人时：多人 + 逐人任务说明 */
  assignees?: DelegateAssigneeTask[];
  /** 到组时：多组 + 逐组任务说明 */
  groups?: DelegateGroupTask[];
}
/**
 * 下送 = 送到下一个节点，落点取决于当前所在节点：
 * 普通处理节点 → 标记已解决·正常结案（进「调研中」）；委派节点 → 回到委派节点（不结案）。
 */
export interface ForwardPayload { ticketTitle: string; backToDelegator?: boolean; }
/**
 * 强结 = 走审批（基线「动作 × 角色」表：强结与关闭工单同属"走审批"的动作）。
 * 字段与 ClosePayload 对齐：都是"选原因 + 选审批组 + 留说明"，由该组接单审批。
 *
 * 原先这里是 `approver`（单点审批人）而落库却直接进终态，等于表单在说审批、行为没审批；
 * 现统一走 APPROVAL_GROUPS（该常量本来就注明「挂起 / 关闭工单 / 强结 共用」）。
 */
/**
 * 🔴 弹窗（`OpActionDialogs.vue` 的 `forceClose`）落的字段名是 `approver`，不是 `approvalGroup` ——
 * 上面那次「统一走 APPROVAL_GROUPS」只改了本文件，表单那一侧没跟着改，于是提交时
 * `approvalGroup` 恒为 `undefined`，下面的 `.replace` 直接抛 TypeError、整个动作落不了库。
 * 两个字段都收，取到哪个用哪个，表单形态不动。
 */
export interface ForceClosePayload { reason: string; approvalGroup?: string; approver?: string; detail: string; }
/**
 * 转单 = **原单关闭、新单继续跑**（基线 §1 转单三态、§4「转单（原单关闭，新单跑）」※16）。
 * 新单在建单弹窗里落库，本 payload 只带回新单标识，用于原单收口与写履历。
 *
 * 依据基线 §1「一去向一态」：原单落哪个终态由**新单类型**决定
 * （咨询→已转咨询 / 建议→已转建议 / 商机→已转商机），故 newType 必带。
 */
export interface TransferTicketPayload {
  /** 承接业务的新单单号 */
  newNo: string;
  /** 新单标题，写履历用 */
  newTitle: string;
  /** 新单类型 —— 决定原单落哪个「已转…」终态 */
  newType: TransferDestType;
}

/** 转单去向：基线 §1 只有这三个（升级投诉走「升级投诉」动作，不走转单） */
export type TransferDestType = '咨询' | '建议' | '商机';
export interface SuspendPayload {
  reason: string;
  detail: string;
  resumeAt: string;
  /** 服务类型（恢复后按「服务方式×优先级」矩阵续算解决时限，故挂起前必须有值） */
  serviceType: string;
  /** 服务方式（同上） */
  serviceMethod: string;
  /** 审批组：挂起停表须经审批，由该组接单审批 */
  approvalGroup: string;
}
export interface EscalatePayload {
  channel: string;
  group: string;
  member: string;
  /** 升级 · 三线技术支持的方式（【1215】PRD 9.5）：到技术支持池 / 指定技术支持（`member` 为所选技术支持） */
  techMode?: 'pool' | 'person';
  detail: string;
  /** 飞书项目通道必选：问题反馈分类 */
  feedbackCategory?: string;
}
export interface FeishuActivatePayload { reason: string; }
/**
 * 升级投诉（文档名「关联投诉」）：原单升级为更高阶投诉新单后，关闭原单。
 * 目标类型/同步/关联规则见《【815】关联投诉 PRD》，判定逻辑在 composables/complaintEscalation.ts。
 */
export interface EscalateComplaintPayload {
  /** 目标投诉类型：人员投诉 / 业务投诉 / 外投 */
  target: string;
  /** 新投诉单单号 */
  newNo: string;
  /** 升级原因 */
  note: string;
}
/** 处理登记（保存并登记）：坐席本次处理内容摘要 + 字段级变更，写入处理履历 */
export interface ProcessLogData { summary: string; attachment?: string; changes?: TimelineFieldChange[]; }
export interface SyncFeishuPayload { space: string; message: string; }
/**
 * 转售后＝在售后侧**建一张真单**，所以建单页收的字段必须整体交出去，
 * 不能只留服务类型 / 方式 / 说明三项 —— 客户、地址、故障描述、SN 丢了，售后侧接到的是张空单。
 * 字段与 AftersaleCreateForm 的表单项一一对应。
 */
export interface AftersalePayload {
  /** Local creation receipt; no external create request is made by this prototype. */
  createdNo?: string;
  /* —— 客户信息 —— */
  customerName: string;
  customerPhone: string;
  /** 省 / 市 / 区，建单页按三级下拉收，落库仍是三个字段 */
  province: string;
  city: string;
  district: string;
  address: string;
  /** 故障描述（售后侧的必填项，与客服工单的问题描述不是同一个字段） */
  fault: string;
  /** 故障描述内上传的图片或视频附件 */
  faultAttachments?: string[];
  /* —— 产品信息 —— */
  productCategory: string;
  productName: string;
  /** 售后服务类型（坐席在售后建单页选） */
  serviceType: string;
  /** 售后服务方式 */
  serviceMethod: string;
  /** 品牌（按产品自动带出，只读） */
  brand: string;
  /** 产品属性（按产品自动带出，只读） */
  productAttr: string;
  /** 设备 SN */
  sn: string;
  /* —— 上门信息：仅服务方式＝上门时收 —— */
  visitTime?: string;
  visitNote?: string;
  /* —— 取件 / 回寄信息：仅服务方式＝寄修时收 —— */
  pickName?: string;
  pickPhone?: string;
  pickProvince?: string;
  pickCity?: string;
  pickDistrict?: string;
  pickAddress?: string;
  backName?: string;
  backPhone?: string;
  backProvince?: string;
  backCity?: string;
  backDistrict?: string;
  backAddress?: string;
  /** 转出说明 */
  detail: string;
}

/**
 * 售后单终态集合——判"是否结案"的唯一依据。
 * 结案与否决定坐席还能不能在线推进：未结案可跳售后系统补充/催单，已结案只能线下联系售后。
 * ⚠️ 该集合需与售后侧的状态枚举对齐（PRD §待讨论 5）。
 */
const AFTERSALE_SETTLED_STATUS = ['已完成', '已关闭', '已取消'];

export function isAftersaleSettled(status: string): boolean {
  return AFTERSALE_SETTLED_STATUS.includes(status);
}

/**
 * 售后转入判据（同升级投诉门禁①，判据＝工单来源）。
 * 这类单的「转售后」不建新单，改为激活来源售后单——1:1 关联位已被它占着，
 * 再建一张就会产生一张与原售后单无法建联的孤单（同 D12 的理由）。
 */
export function isAftersaleInbound(detail: { source?: string }): boolean {
  return normalizeTicketSource(detail.source) === AFTERSALE_INBOUND_SOURCE;
}

/**
 * 售后系统深链前缀。关联ID（售后工单号）拼进 URL 即得该单详情页地址，
 * 展示在关联单卡片上供坐席点击跳转；完整 URL 规范与鉴权待与售后侧对齐（PRD §待讨论 3）。
 */
export const AFTERSALE_DEEPLINK_BASE = 'https://aftersale.iflytek.com/ticket/detail';

export function aftersaleDeepLink(no: string): string {
  return `${AFTERSALE_DEEPLINK_BASE}?no=${no}`;
}

/** 转售后弹窗上下文：投诉分流 + 预填字段 + 已有关联售后单（有关联则封口，不再建单） */
export interface AftersaleContext {
  faultAttachments?: string[];
  /** 投诉工单：建关联单、投诉单独立跑（状态不变）；非诉：原单进「已转出」等待售后终态 */
  isComplaint: boolean;
  customerName: string;
  customerPhone?: string;
  region: string;
  address: string;
  productCategory: string;
  productName: string;
  sn?: string;
  /** 客服单问题描述：预填售后建单页「故障描述」（§2.2） */
  fault?: string;
  /**
   * 已有 1:1 关联售后单 → 入口封口、不再建单（D2 改写，激活动作取消）。
   * `settled` 决定提示与出路：false=引导去关联单 Tab 跳售后跟进；true=只能线下联系售后。
   */
  existing?: {
    no: string; title?: string; serviceType: string; status: string; settled: boolean;
    /** 本单所占关联位与对侧客服单（hover 卡片，《【1025】》§5.4） */
    slot?: 'source' | 'derived';
    peer?: { no: string; status: string };
  };
}
/** 售后转入单再点「转售后」＝激活原关联售后单，不建第二张（见 api/aftersaleActivate.ts） */
export interface AftersaleActivatePayload {
  /** 被激活的售后工单号 */
  no: string;
  /** 售后单标题，写履历用 */
  title?: string;
  /** 激活后的售后状态，由售后接口回传 */
  status: string;
}
export interface ResolvePayload { solution: string; createCallback: boolean; }
/** 关闭工单 = 异常结案，须审核通过后才真正关闭 */
export interface ClosePayload {
  /** 关闭原因（为什么关，区别于「处理结果」） */
  reason: string;
  /** 审核组：由该组接单审批 */
  approvalGroup: string;
  /** 备注，供审核人判断 */
  note: string;
}
export interface ResumePayload { reason: string; detail: string; }
/** 退回：技术支持把升级过来的工单退回给工单处理人（唯一方向，无目标节点可选） */
export interface ReturnPayload { reason: string; note: string; }

export type OpActionPayload =
  | { type: '保存草稿'; process?: ProcessLogData }
  | { type: '调剂'; data: TransferPayload }
  | { type: '委派'; data: DelegatePayload }
  | { type: '撤销委派' }
  | { type: '催办'; data: { targets: string } }
  | { type: '下送'; data: ForwardPayload }
  | { type: '强结'; data: ForceClosePayload }
  | { type: '转单'; data: TransferTicketPayload }
  | { type: '挂起'; data: SuspendPayload }
  | { type: '升级'; data: EscalatePayload }
  | { type: '同步飞书'; data: SyncFeishuPayload }
  | { type: '激活飞书'; data: FeishuActivatePayload }
  | { type: '转售后'; data: AftersalePayload }
  | { type: '关联售后'; data: AftersalePayload }
  | { type: '激活售后'; data: AftersaleActivatePayload }
  | { type: '升级投诉'; data: EscalateComplaintPayload }
  | { type: '标记已解决'; data: ResolvePayload }
  | { type: '撤回' }
  | { type: '恢复'; data: ResumePayload }
  | { type: '退回'; data: ReturnPayload }
  | { type: '关闭工单'; data: ClosePayload }
  | { type: '取消工单'; reason: string };

/** 调剂候选 · 同组内：目标是「人」，从本组成员中选 */
export const TRANSFER_TARGETS_SAME = [
  '赵六',
  '王八',
];
/** 调剂候选 · 跨组：目标是「组」，不指定组内具体的人，转入后由该组领取 */
export const TRANSFER_TARGET_GROUPS = [
  '大客户专属组',
  '二线技术支持组',
  '售后服务组',
  '退费处理组',
];
/**
 * 可跨组调剂的角色（基线 §4「调剂 · 跨组」行）：二线班组长、客诉专员、投诉督导、管理员；
 * 二线专员仅限同组内（它那一格是「不展示」）。
 *
 * `tech-support`（技术支持）按 §G4.4 只做保存 / 联系客户 / 退回，不参与流转类动作；
 * 此前在列与文档相反，0923 按文档收回。
 *
 * `complaint-handler` 必须在列：它的作用域是**全中心**，管控来的单常常不属于本组，
 * 而基线把「释放管控」寄生在调剂上（※9）—— 缺了跨组权限，它管控了别组的单就还不回去。
 *
 * `ops-monitor`（工单运营）同理：它的职责就是"不办单，只调剂 / 指派"（roles.ts ⑥），
 * 作用域全租户，调剂的对象天然是别组的单。此前不在列只因它够不着任何一个调剂入口
 * （无工单工作台菜单、查询中心也没有动作列）；入口开出来后这一格必须跟着给，
 * 否则它点开弹窗看到的「跨组」是灰的。
 */
export const CROSS_GROUP_TRANSFER_ROLES = [
  'team-leader',
  'complaint-handler',
  'complaint-supervisor',
  'ops-monitor',
  'ops-admin',
  'system-admin',
  'tenant-admin',
];
/** 自建单已结案 → 处理中（组长退回重开）；非标准工单「已退回」子状态 */
export const REGISTRATION_REOPEN_ROLES = ['team-leader'] as const;
export const REGISTRATION_REOPEN_REASONS = [
  '结案质量不达标',
  '需补充联系客户',
  '运营商反馈需跟进',
  '信息填写有误需更正',
  '其他',
] as const;
/** 委派子任务条数上限 */
export const DELEGATE_TASK_MAX = 5;
/** 委派任务说明字数上限 */
export const DELEGATE_TASK_TEXT_MAX = 500;
export const REVIEWERS = ['班组长 · 王经理', '质检审核 · 李审核', '上级主管 · 张总监'];
export const FORCE_CLOSE_REASONS = ['客户失联', '客户主动放弃', '诉求超出处理能力', '重复/无效工单'];
export const APPROVERS = ['班组长 · 王经理', '客服主管 · 张总监'];

/** 五个处理组（与列表 groupNames 首项 / QUERY_GROUP_OPTIONS 同源） */
export const PROCESSING_GROUPS = [
  '受理一组',
  '受理二组',
  '硬件缺陷组',
  '教育支持组',
  '技术支持组',
] as const;

/** 各处理组班组长（原型 Mock；一组可配多名，展示时用顿号连接） */
export const PROCESSING_GROUP_LEADERS: Record<string, string | string[]> = {
  受理一组: ['王组长', '李组长', '张组长'],
  受理二组: ['林组长', '陈组长'],
  硬件缺陷组: ['杨帆'],
  教育支持组: ['吴昊'],
  技术支持组: ['杨帆'],
  一线客服组: ['王芳'],
  二线技术支持组: ['李强'],
};

function formatLeaderNames(leaders?: string | string[]): string {
  if (!leaders) return '';
  return Array.isArray(leaders) ? leaders.join('、') : leaders;
}

const GROUP_ID_TO_PROCESSING: Record<string, string> = {
  line1: '受理一组',
  line2: '受理二组',
  hardware: '硬件缺陷组',
  'cs-1': '受理一组',
  'cs-2': '受理二组',
  tech: '技术支持组',
  edu: '教育支持组',
};

/** 展示格式：组名（班组长名1、班组长名2）；提交时 strip 括号段取组名路由审批 */
export function formatApprovalGroupLabel(groupName: string, leader?: string | string[]): string {
  const names = formatLeaderNames(leader ?? PROCESSING_GROUP_LEADERS[groupName]);
  return names ? `${groupName}（${names}）` : groupName;
}

/** 审批组候选项（挂起 / 关闭工单 共用）：各处理组 + 班组长 */
export const APPROVAL_GROUP_OPTIONS = PROCESSING_GROUPS.map((g) => formatApprovalGroupLabel(g));

/** @deprecated 请用 APPROVAL_GROUP_OPTIONS；保留别名避免旧引用断裂 */
export const APPROVAL_GROUPS = APPROVAL_GROUP_OPTIONS;

/** 按工单归属解析挂起/关单默认审批组 */
export function resolveDefaultApprovalGroup(input: {
  groupNames?: string[];
  groupId?: string;
  lastHandler?: string | null;
}): string {
  let groupName = input.groupNames?.[0];
  if (!groupName && input.groupId) {
    groupName = GROUP_ID_TO_PROCESSING[input.groupId];
  }
  if (!groupName && input.lastHandler) {
    groupName = handlerGroupOf(input.lastHandler)?.label;
  }
  if (!groupName) {
    return APPROVAL_GROUP_OPTIONS[0] ?? formatApprovalGroupLabel(PROCESSING_GROUPS[0]);
  }
  const leaders = PROCESSING_GROUP_LEADERS[groupName]
    ?? (input.lastHandler ? SUPERIOR_CHAIN[input.lastHandler] : undefined);
  return formatApprovalGroupLabel(groupName, leaders);
}
export const SUSPEND_REASONS = [
  '故障',
  '资源错误',
  '资源缺失/更新',
  '不可抗力因素',
  '外部投诉/举报',
  '其他',
];
/**
 * TPD 技术问题单通道。**1130 小智工单直接复用这一条**（D6：小智走 TPD），不新增通道；
 * 常量化只是为了让小智链路与本表引用同一个字面量，不是另开一条。
 */
export const ESCALATE_CHANNEL_TPD = 'TPD 技术问题单';
export const ESCALATE_CHANNELS = ['技术支持组', 'RDM 产研系统', ESCALATE_CHANNEL_TPD];
export const ESCALATE_GROUPS = ['硬件技术支持组', '软件技术支持组', '账号与权益组'];
export const ESCALATE_MEMBERS = ['陈伟', '林涛', '赵敏'];
/** 升级到飞书项目 · 问题反馈分类（对齐飞书客户反馈单） */
export const FEISHU_FEEDBACK_CATEGORIES = ['软件问题', '硬件问题', '效果问题', '其他问题'];
export const FEISHU_SPACES = ['飞书项目 · 售后协同', '飞书群 · 二线技术支持', '飞书群 · 产品反馈'];
export const AFTERSALE_GROUPS = ['售后维修组', '退换货处理组', '上门服务组'];
/** 售后服务类型 / 方式（数据字典，与售后建单页对齐，表1/表5） */
export const AFTERSALE_SERVICE_TYPES = ['维修', '投诉', '咨询', '展示样机拆装', '安装', '巡检', '培训', '变更信息'];
export const AFTERSALE_SERVICE_METHODS = ['上门', '送修', '寄修', '沟通调解', '远程指导'];
/**
 * ⚠️ **本常量零消费方**（2026-10-19 全仓 grep 核实：除本行定义外只有紧随其后那句注释提到它）。
 *
 * 它的语义是「**处理结果**」（这张单办成什么样），**不是关闭原因**（为什么关），两者不要合并、
 * 也不要拿它当关闭原因的值域用 —— 它首项「已解决」与 `CLOSE_REASONS` 的「问题已解决」
 * 看着像同一件事，实则一个在说结果、一个在说关单理由。本轮**只加注记、不删**
 * （删共享死常量超出本轮范围）。
 */
export const CLOSE_RESULTS = ['已解决', '未解决-客户放弃', '未解决-无法复现', '重复工单', '无效工单'];

/**
 * 关闭原因「问题已解决」（1130 一·补 B38）—— **全类型共用的那一项**。
 *
 * 🔴 **措辞沿用既有的「问题已解决」**，不新造「已解决」：这个词在
 * `mock/notifyRules.ts` 的 `DICT_CLOSE_REASON`（关闭 / 强结事件的 `closeReason` 值域声明）里
 * 本来就有，再造一个近义词就是第三种写法。
 *
 * 常量化是因为它有**两个消费方**：坐席在关闭弹窗里选的那一项，与小智单两条自动关单路径
 * （提报人确认已解决 / 超 N 天视为已解决）落库时自动填的那一项（见 `stores/xiaozhi.ts`）。
 */
export const CLOSE_REASON_RESOLVED = '问题已解决';

/**
 * 关闭原因（「为什么关」，与偏"处理结果"的 CLOSE_RESULTS 语义不同，不要混用）。
 *
 * 🔴 **「问题已解决」是 1130 一·补 B38 补的，补在通用列表里、全类型可用** ——
 * 缺口本就在通用列表：原六项（客户放弃处理 / 问题无法复现 / 重复工单 / 无效工单 /
 * 超出服务范围 / 其他）**无一项表示"解决了"**，通用单被正常解决后关掉也只能落「其他」。
 * 不给小智另起一套。排序上置首（最常用），「其他」仍殿后（本数组原有的唯一排序约定）。
 *
 * ⚠️ **`FORCE_CLOSE_REASONS`（强结）不跟着加** —— 强结是「办不下去了强行收口」，不是解决了。
 */
export const CLOSE_REASONS = [
  CLOSE_REASON_RESOLVED,
  '客户放弃处理',
  '问题无法复现',
  '重复工单',
  '无效工单',
  '超出服务范围',
  '其他',
];
export const ROOT_CAUSES = ['产品缺陷', '使用不当', '配置问题', '第三方问题', '需求变更'];
export const RESUME_REASONS = ['客户已反馈', '问题已解决', '备件已到货', '产研已修复', '退费已到账', '其他'];
export const RETURN_REASONS = ['信息不全', '分类错误', '不属于本组', '需补充调查'];
export const MAX_RETURN_COUNT = 3;

/**
 * 运行态写入履历 / 协同记录 / 流转信息的时刻。
 *
 * 🔴 原来出的是「今天 HH:mm」。2026-10-07 裁决把工单处理页全部页签的时刻统一成
 * **绝对时间带秒**，相对日一律不再出现；落库取值一并跟上，新写的记录与预置样本
 * 从此在同一个口径上（展示那一道的共享函数见 `utils/opTime`）。
 */
export function nowWhen(): string {
  return opTimeNow();
}

/**
 * RoleKey → 处理履历上的角色徽章文案（0830 九角色 + 1130 小智坐席，基线 §3.0）。
 *
 * 🔴 原实现只认 `team-leader` / `agent-cs` / `agent-as` 三个 key，**其余一律返回「二线专员」**——
 * 一线坐席、技术支持、客诉专员、管理员写的履历全被冒名成二线，履历的"谁做的"这一列失真。
 * 现在九个角色逐个映射，管理员三个 key 合并成一个「管理员」（前台只有一个管理员角色）。
 */
const ROLE_TL_LABEL: Record<RoleKey, TlRole> = {
  'agent-l1': '一线坐席',
  'xiaozhi-agent': '小智坐席',
  'agent-l2': '二线专员',
  'tech-support': '技术支持',
  'team-leader': '二线班组长',
  'complaint-handler': '客诉专员',
  'complaint-supervisor': '投诉督导',
  'ops-monitor': '工单运营',
  'qa': '质检',
  'system-admin': '管理员',
  'ops-admin': '管理员',
  'tenant-admin': '管理员',
};

export function mapUserRole(roleKey: string): TlRole {
  // 未知 key 兜底到二线专员：履历必须有个角色，且主力处理人就是它
  return ROLE_TL_LABEL[roleKey as RoleKey] ?? '二线专员';
}

export function nextTimelineId(list: TimelineEntry[]): string {
  return `e${list.length + 1}-${Date.now()}`;
}

/** 生成飞书项目模拟反馈单号 */
function feishuFeedbackNo(): string {
  return `FS-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}${String(new Date().getDate()).padStart(2, '0')}-${String(Math.floor(Date.now() % 9000) + 1000)}`;
}

/** 飞书项目工作项编号：详情链接末段，8 位纯数字，如 20252642 */
function feishuWorkItemId(): string {
  return String(20000000 + Math.floor(Math.random() * 8000000));
}

/** 生成模拟售后工单号（售后系统回传，AS = After-Sales） */
function aftersaleNo(): string {
  const d = new Date();
  return `AS-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(Math.floor(Date.now() % 90000) + 10000)}`;
}

/** 完整时间戳（关联卡片展示）——与全页签口径同一把，带秒 */
function nowFull(): string {
  return opTimeNow();
}

/** 升级到飞书：演示完整协同时间线（建关联 → 预反馈 → 关单） */
function buildFeishuSeedRecords(detail: TicketDetailMeta, operator: string, feedbackNo: string): FeishuRecord[] {
  const now = nowWhen();
  const owner = '张三（技术支持）';
  return [
    {
      id: `fs-push-${Date.now()}`,
      kind: 'push',
      title: '已创建产研反馈单',
      content: `已带入本单标题「${detail.title}」、优先级 ${detail.priority}、产品「${detail.product.name}」等建单信息，并挂上反馈单号。`,
      who: operator,
      side: '客服工单',
      when: now,
      meta: `反馈单号 ${feedbackNo}`,
    },
    {
      id: `fs-feedback-${Date.now() + 1}`,
      kind: 'feedback',
      title: '产研已回处理进展',
      content: '已受理反馈单并复现问题，定位为固件调度模块缺陷，正在准备修复方案。',
      who: owner,
      side: '产研侧',
      when: now,
      meta: '原因分析已明确 · 计划今日内给出方案',
      cause: '固件 v2.4 在线歌单调度模块缺陷，离线场景下歌单调度异常导致跳歌。',
      result: '拟方案：远程降级固件至 v2.3.1 并清理歌单缓存后复测验证。',
      planDate: '今天',
    },
    {
      id: `fs-result-${Date.now() + 2}`,
      kind: 'result',
      title: '产研反馈已结案',
      content: '已完成修复并通过验收，将于下个固件版本随包发布，建议引导用户升级后验证。',
      who: owner,
      side: '产研侧',
      when: now,
      meta: '处理结论 已解决 · 待用户验证',
      cause: '固件 v2.4 在线歌单调度模块缺陷（离线歌单调度异常）。',
      result: '远程降级固件至 v2.3.1 并清理歌单缓存，复测 30 分钟未再复现；根因修复将随下个固件版本随包发布。',
      conclusion: '已解决 · 待用户验证',
    },
  ];
}

export function pushEntry(
  list: TimelineEntry[],
  partial: Omit<TimelineEntry, 'id' | 'when'> & { when?: string },
): TimelineEntry {
  const entry: TimelineEntry = { id: nextTimelineId(list), when: partial.when ?? nowWhen(), ...partial };
  list.push(entry);
  return entry;
}

/**
 * 【1120】预计恢复时间到点 · 系统自动解除挂起（PRD §14.4）。
 * 不写挂起原因弹窗；处理意见格式与操作人展示与产品定稿一致。
 */
export function applyHoldExpiryAutoResume(
  detail: TicketDetailMeta,
  timeline: TimelineEntry[],
  plannedResumeAt: string,
  currentSuspendInfo: SuspendInfo | null,
): { ok: boolean; opState: TicketOpState; suspendInfo: SuspendInfo | null; message: string } {
  const actualAt = formatResumeNow();
  const ledgerResult = resumeTicketSla(detail.no, 'planned');
  if (!ledgerResult.ok) {
    return { ok: false, opState: 'suspended', suspendInfo: currentSuspendInfo, message: '自动解挂失败，工单保持挂起；恢复任务已进入重试' };
  }
  if (ledgerResult.code === 'already-running') {
    return { ok: true, opState: 'processing', suspendInfo: null, message: '该工单已解除挂起' };
  }
  detail.status = '处理中';
  const row = TICKETS.find((t) => t.no === detail.no);
  if (row) {
    row.nodeStatus = '处理中';
    row.slaState = 'ok';
    if (row.slaMinutes != null && row.slaMinutes < 0) {
      row.slaSub = '已超时';
      row.slaState = 'overdue';
    } else if (row.slaMinutes != null && row.slaMinutes <= 30) {
      row.slaSub = '距超时';
      row.slaState = 'soon';
    } else {
      row.slaSub = '充足';
    }
    delete row.suspendedAt;
    delete row.suspendResumeAt;
    row.suspendedByMe = false;
  }
  const flashNo = flashTicketNo(detail);
  if (flashNo) useFlashStore().resumeSla(flashNo);
  syncDetailFromLedger(detail);
  const what =
    `预计恢复时间：${plannedResumeAt}。实际解挂时间：${actualAt}。预计恢复时间已到，系统自动解除挂起。`;
  pushEntry(timeline, {
    category: 'node',
    action: 'accept',
    who: '系统自动',
    role: '系统',
    systemActor: true,
    how: '系统自动解除挂起',
    what,
    when: actualAt,
    resumeAt: plannedResumeAt,
  });
  return { ok: true, opState: 'processing', suspendInfo: null, message: '已到预计恢复时间，系统自动解除挂起' };
}

export function statusLabel(state: TicketOpState): string {
  const map: Record<TicketOpState, string> = {
    processing: '处理中',
    suspended: '已挂起',
    review: '待审核',
    resolved: '调研中',
    settled: '已结案',
    transferred: '已转出',
    closed: '已关闭',
    cancelled: '已取消',
  };
  return map[state];
}

/** SLA 关钟时刻。**关钟时刻是时间点**，不是倒计时 / 剩余时长，故与全页签同一个口径 */
function nowCloseTime(): string {
  return opTimeNow();
}

/**
 * 刷机单单号（930 教育刷机单 D-01）：刷机单的 SLA 真源在账本里（`stores/flash.ts`），
 * 本文件那几条通用动作改的是页面上的钟对象 —— 刷机单还须把同一笔记进账本，
 * 否则页头钟停了、列表那一格还在走。老四类返回 `null`，一行不动。
 */
function flashTicketNo(detail: TicketDetailMeta): string | null {
  return isFlashTicket(detail) && detail.flash ? detail.no : null;
}

/**
 * 计时终止（结案/关闭/取消）：关闭所有活跃钟。
 * 首响与整单分别新增一条独立关钟履历。
 */
function terminateClocks(
  detail: TicketDetailMeta,
  timeline: TimelineEntry[],
  voidStop = false,
): void {
  const flashNo = flashTicketNo(detail);
  if (flashNo) useFlashStore().stopSla(flashNo, voidStop);
  const closedAt = nowCloseTime();
  const closedTargets: Array<{ clock: '首响' | '整单'; closedAt: string }> = [];
  detail.slaClocks.forEach((c) => {
    if (c.phase !== 'stopped') {
      c.stopOutcome = voidStop ? 'void' : c.remainSec >= 0 ? 'met' : 'breached';
      c.closedAt = closedAt;
      if (c.kind === 'first') closedTargets.push({ clock: '首响', closedAt });
      if (c.kind === 'whole') closedTargets.push({ clock: '整单', closedAt });
    }
    c.phase = 'stopped';
    c.reviewSubmitAtMs = undefined; // 终态：清理待审核标记
  });

  closedTargets.forEach(({ clock, closedAt: targetClosedAt }) => {
    pushEntry(timeline, {
      category: 'sla',
      action: 'slaClose',
      who: '系统',
      role: '系统',
      how: `${clock}时钟关闭`,
      what: '',
      when: targetClosedAt,
      slaClose: { clock, closedAt: targetClosedAt },
    });
  });
}

/** 去掉自由文本末尾的句读，供履历再拼「。」时不出「。。」 */
export function trimEndPunct(s: string): string {
  return s.replace(/[。．.！!？?；;，,\s]+$/, '');
}

/**
 * 首次响应收口：首响钟仍在走（或随挂起冻结）时按此刻剩余判达标 / 未达标并停表，记一条首响关钟履历；
 * 工单行同步记为已响应。已停表的首响钟不动。
 */
function respondFirstClock(detail: TicketDetailMeta, timeline: TimelineEntry[]): void {
  const row = TICKETS.find((t) => t.no === detail.no);
  const first = detail.slaClocks.find((c) => c.kind === 'first');
  if (first && first.phase !== 'stopped') {
    const closedAt = nowCloseTime();
    first.stopOutcome = first.remainSec >= 0 ? 'met' : 'breached';
    first.closedAt = closedAt;
    first.phase = 'stopped';
    if (row && first.stopOutcome === 'breached') row.firstRespBreached = true;
    pushEntry(timeline, {
      category: 'sla', action: 'slaClose', who: '系统', role: '系统',
      how: '首响时钟关闭', what: '', when: closedAt,
      slaClose: { clock: '首响', closedAt },
    });
  }
  if (row) row.responded = true;
}

/**
 * 提交审核/调研（下送）：冻结解决钟显示并记录提交时刻。
 * 通过→后续 terminateClocks 停表达标；驳回/退回→ reopenSolveOnReject 扣减审核时长后续走。
 * 首响钟若已达标(stopped)不动；仍在走(running)的解决钟才冻结。
 */
function freezeSolveForReview(detail: TicketDetailMeta): void {
  const flashNo = flashTicketNo(detail);
  if (flashNo) useFlashStore().holdSla(flashNo, '审核中');
  detail.slaClocks.forEach((c) => {
    if (c.kind === 'whole' && c.phase === 'running') {
      c.reviewSubmitAtMs = Date.now(); // 提交时刻，供驳回时计入等待时长
      c.phase = 'paused'; // 冻结显示（乐观：待审核结果）
    }
  });
}

/**
 * 审核/调研驳回（退回/撤回）：解决钟续走，并把「已过审核时长」计入 SLA
 * ——即剩余按提交到此刻的耗时扣减（remainSec -= 审核经过秒），再置 running。
 * 审批/调研时间计入 SLA，不因走审核而免除这段耗时。
 */
function reopenSolveOnReject(detail: TicketDetailMeta): boolean {
  const flashNo = flashTicketNo(detail);
  if (flashNo) useFlashStore().resumeSla(flashNo);
  let reopened = false;
  detail.slaClocks.forEach((c) => {
    if (c.kind === 'whole' && c.reviewSubmitAtMs != null) {
      const elapsedSec = Math.max(0, Math.floor((Date.now() - c.reviewSubmitAtMs) / 1000));
      c.remainSec -= elapsedSec; // 审核等待时长计入（可为负=已超时）
      c.reviewSubmitAtMs = undefined;
      c.phase = 'running'; // 重新计时
      reopened = true;
    }
  });
  return reopened;
}

/** 关联售后 / 转售后共用：按建单表单在本单上挂 1:1 关联售后单（客服来源位） */
function linkAftersaleFromPayload(
  detail: TicketDetailMeta,
  data: AftersalePayload,
  fromComplaint: boolean,
): LinkedAftersale {
  const la: LinkedAftersale = {
    no: data.createdNo ?? aftersaleNo(),
    status: '待接单',
    serviceType: data.serviceType,
    serviceMethod: data.serviceMethod,
    createdAt: nowFull(),
    fromComplaint,
  };
  detail.linkedAftersale = la;
  return la;
}

export function applyOpAction(
  detail: TicketDetailMeta,
  timeline: TimelineEntry[],
  opState: TicketOpState,
  suspendInfo: SuspendInfo | null,
  payload: OpActionPayload,
  operator: string,
  operatorRole: TlRole,
): { opState: TicketOpState; suspendInfo: SuspendInfo | null; message: string; refused?: boolean } {
  switch (payload.type) {
    case '保存草稿':
      return { opState, suspendInfo, message: '已保存，可稍后继续处理' };

    case '调剂': {
      // 【1215】调剂到人（指定人直派）/ 调剂到池（进池重新派送），落工单行与派单日志
      if (payload.data.mode) {
        const r = applyTransferDispatch(detail, timeline, {
          mode: payload.data.mode,
          target: payload.data.target,
          poolId: payload.data.poolId,
          reason: payload.data.reason,
        }, operator, operatorRole);
        if (r.handled) return { opState, suspendInfo, message: r.message };
      }
      // 不在工单库的样例单：只记履历
      const { scope, target, reason } = payload.data;
      const isCross = scope === 'cross';
      if (isCross) {
        detail.status = '未认领';
        pushEntry(timeline, {
          category: 'node', action: 'transfer', who: operator, role: operatorRole,
          how: '跨组调剂',
          what: `跨组调剂至「${target}」（转入该组工单池待领取，不指定处理人；SLA 不停钟）。原因：${reason || '—'}`,
        });
        return { opState, suspendInfo, message: `已跨组调剂至 ${target}` };
      }
      pushEntry(timeline, {
        category: 'node', action: 'transfer', who: operator, role: operatorRole,
        how: '调剂',
        what: `同组内调剂至 ${target}（处理人变更，状态仍为处理中；SLA 不停钟）。原因：${reason || '—'}`,
      });
      return { opState, suspendInfo, message: `已同组内调剂至 ${target}` };
    }

    case '委派': {
      const { mode, target, assignees, groups } = payload.data;
      const taskLines = mode === 'person'
        ? (assignees ?? []).map((a) => `${a.name}：${a.task}`)
        : (groups ?? []).map((g) => `${g.groupName}${g.assignee ? `(${g.assignee})` : ''}：${g.task}`);
      detail.delegateInfo = { mode, targets: target, operator, at: nowWhen() };
      detail.status = '已委派';
      pushEntry(timeline, {
        category: 'node', action: 'transfer', who: operator, role: operatorRole,
        how: '委派',
        what: `委派至${mode === 'group' ? '组 ' : ' '}${target} 协办办理（主责不变）。任务：${taskLines.join('；')}`,
      });
      return { opState, suspendInfo, message: `已委派至 ${target} 协办` };
    }

    case '催办': {
      const { targets } = payload.data;
      pushEntry(timeline, {
        category: 'node', action: 'transfer', who: operator, role: operatorRole,
        how: '催办',
        what: `催办未完成的协办对象：${targets}。`,
      });
      return { opState, suspendInfo, message: `已催办 ${targets}` };
    }

    case '撤销委派': {
      // 委派锁住了几乎所有流转动作，必须留撤销口：协办未响应时可单方面撤销，立即解锁
      const targets = detail.delegateInfo?.targets ?? '';
      detail.delegateInfo = null;
      if (detail.status === '已委派') detail.status = '处理中';
      pushEntry(timeline, {
        category: 'node', action: 'transfer', who: operator, role: operatorRole,
        how: '撤销委派',
        what: `撤销对 ${targets} 的委派，工单回到本节点，已解锁流转与结案动作。`,
        internal: true,
      });
      return { opState, suspendInfo, message: '已撤销委派，工单回到本节点' };
    }

    case '下送': {
      // 下送 = 标记已解决 = 正常结案，直接进「调研中」、不经审核（审核只服务关闭/强结等异常结案）。
      // 停整单解决钟结算，回访时限起算；后续回访满意/超时 → 已结案（正常关闭）。
      const { ticketTitle, backToDelegator } = payload.data;
      // 委派节点下送：协办完成、回送委派节点，不结案、不停钟
      if (backToDelegator) {
        const targets = detail.delegateInfo?.targets ?? '';
        detail.delegateInfo = null;
        pushEntry(timeline, {
          category: 'node', action: 'transfer', who: operator, role: operatorRole,
          how: '下送 · 回到委派节点',
          what: `${targets ? `${targets} ` : ''}协办完成，工单「${ticketTitle}」送回委派节点，`
            + `已解锁流转与结案动作。SLA 未受影响，继续计时。`,
        });
        return { opState, suspendInfo, message: '协办已完成，工单回到委派节点' };
      }
      detail.status = '调研中';
      terminateClocks(detail, timeline);
      pushEntry(timeline, {
        category: 'node', action: 'resolved', who: operator, role: operatorRole,
        how: '下送 · 标记已解决',
        what: `工单「${ticketTitle}」处理完毕并标记已解决。`
          + `整单解决 SLA 已停表结算，回访时限起算；回访满意或超时未评价即结案。`,
      });
      // 提示里用基线状态名「调研中」——「待回访」是废弃状态名（基线 §9 各 PRD 重对那一节）
      return { opState: 'resolved', suspendInfo, message: '已下送，工单进入「调研中」' };
    }

    case '强结': {
      /*
       * 基线怎么规定的：强结**走审批**（§4「强结（走审批）」，与「关闭工单（走审批）」同类）。
       *   点下去只是**提交申请** → 状态进「申请强结中」（§1 四个审核中状态之一）；
       *   审批通过后才落终态「已强结」，审批在**审批中心**做，不在工单页（§2 表末注）。
       * 原先实现成什么：点一下直接 `detail.status = '已强结'` + 停表结算，**跳过了整个审批环节**，
       *   而履历文案却写「强结 · 审批通过」、提示写「强结审批通过」——文案说审批、行为没审批。
       * 为什么这样改：与「关闭工单」完全同构（提交 → 审核中 → 冻结解决钟 → 等审批），
       *   两个动作在基线里本来就是同一类；文案也跟着改成"已提交审批"，不再谎报通过。
       * 连带效果：进「申请强结中」后 ※20 拉回（pullbackOnCsEvent）与 ※2「撤回」自动生效。
       */
      const { reason, approvalGroup, approver, detail: note } = payload.data;
      detail.status = '申请强结中';
      freezeSolveForReview(detail);
      const group = (approvalGroup || approver || '').replace(/（.*?）$/, '');
      pushEntry(timeline, {
        category: 'node', action: 'hold', who: operator, role: operatorRole,
        how: '提交强结审批',
        what: `强结原因：${reason}${note ? `；${note}` : ''}。已提交 ${group} 审批，`
          + `审批通过后工单落「已强结」（绕过满意度回访）；驳回则回到本人继续处理。`
          + `解决 SLA 已冻结，驳回时审批等待时长计入。`,
      });
      return { opState: 'review', suspendInfo, message: `强结申请已提交，等待${group}审批` };
    }

    case '转单': {
      /*
       * 基线怎么规定的：转单 ＝ **原单关闭、新单继续跑**（§1 已转咨询 / 已转建议 / 已转商机、
       *   §4「转单（原单关闭，新单跑）」※16「转单 ≠ 转出去等回传」）。原单进**真终态**，
       *   与「升级 / 转售后」那种"原单还活着、等回传"的非终态明确区分。
       * 依据基线 §1「一去向一态」：三个去向各占一个子状态，落库值直接由新单类型算出，
       *   **不再落一个「已转单」再靠 transferredToType 拼展示名**——拼出来的名字进不了筛选器。
       * SLA：因业务转到新单而终止，停表结果记**中止**（不计达标/未达标）——原单没被解决也没被违约。
       */
      const { newNo, newTitle, newType } = payload.data;
      detail.status = `已转${newType}`;
      terminateClocks(detail, timeline, true);
      pushEntry(timeline, {
        category: 'node', action: 'transfer', who: operator, role: operatorRole,
        how: '转单 · 关闭原单',
        what: `已转单至新单 ${newNo}「${newTitle}」并与本单关联，原单关闭（SLA 停表·中止）。`
          + `本单转为「${detail.status}」并锁定只读，后续处理与补充请在新单进行。`,
      });
      return {
        opState: 'closed',
        suspendInfo: null,
        message: `已转单至新单 ${newNo}，原单转为「${detail.status}」`,
      };
    }

    case '挂起': {
      // 挂起会停表，须经审批：提交只进「待审核」，SLA 照常走（避免提个申请就先把表停了）；
      // 审批通过后才置「已挂起」并冻结在走的钟。
      const { reason, detail: note, resumeAt, serviceType, serviceMethod, approvalGroup } = payload.data;
      const requester = useUserStore();
      const requestRow = TICKETS.find((ticket) => ticket.no === detail.no);
      if (requestRow?.assignee && requestRow.assignee !== requester.name) {
        return { opState, suspendInfo, message: '仅当前处理人可提交挂起申请', refused: true };
      }
      const ledger = ensureSlaLedger(detail);
      if (!ledger || slaLedgerPersistError.value) {
        return { opState, suspendInfo, message: 'SLA 账本初始化失败，请重试挂起申请', refused: true };
      }
      const group = approvalGroup.replace(/（.*?）$/, '');
      const currentUser = useUserStore();
      const tenant = useTenantStore();
      const ticketRow = TICKETS.find((ticket) => ticket.no === detail.no);
      const approvalResult = createHoldApproval({
        ticketNo: detail.no,
        applicant: operator,
        applicantAccount: currentUser.domainAccount || currentUser.account,
        applicantGroups: [...currentUser.groups],
        tenantId: tenant.currentTenantId ?? undefined,
        ticketGroups: ticketRow ? resolveTicketGroupNames(ticketRow) : [group],
        ticketAssignee: ticketRow?.assignee ?? undefined,
        previousNodeStatus: ticketRow?.nodeStatus ?? detail.status as TicketStatus,
        approvalGroup: group,
        reason,
        detail: note,
        plannedResumeAt: resumeAt,
      });
      if (!approvalResult.ok || !approvalResult.item) {
        return { opState, suspendInfo, message: approvalResult.message, refused: true };
      }
      const approval = approvalResult.item;
      detail.status = '申请挂起中';
      const row = TICKETS.find((ticket) => ticket.no === detail.no);
      if (row) row.nodeStatus = '申请挂起中';
      pushEntry(timeline, {
        category: 'node', action: 'hold', who: operator, role: operatorRole,
        how: '提交挂起申请',
        what: `预计恢复时间：${resumeAt}。挂起原因：${reason}${note ? `；${trimEndPunct(note)}` : ''}。`
          + `服务类型/方式：${serviceType} · ${serviceMethod}。已提交 ${group} 审批，`
          + `审批单号：${approval.code}。审批通过后工单挂起、SLA 停表；审批期间 SLA 继续计时。`,
        resumeAt,
      });
      return { opState: 'review', suspendInfo: null, message: `挂起申请已提交，等待${group}审批` };
    }

    case '升级': {
      /*
       * 依据基线 §1（v1.13 起）：升级**两类目标各占一个子状态**——
       *   升级 · 三线技术支持 → 「已升级技术支持」，落该组池等人领、**处理人转到三线**（※14）；
       *   升级 · 产研（飞书项目 / TPD / RDM / 磐石）→ 「已升级产研」，服务节点、**处理人仍是二线**（※14a）。
       * 两者动作集只差「领取 / 指派」「退回」三格（※14b），判它们一律读状态，
       * 不再另留 escalateTarget 字段——同一件事不留第二个真源。
       */
      const { channel, group, member, detail: note, feedbackCategory, techMode } = payload.data;
      // 飞书项目通道：建关联 + 演示预反馈/关单时间线（原型默认落到 closed 以便点二次激活）
      if (channel === FEISHU_ESCALATE_CHANNEL) {
        const feedbackNo = feishuFeedbackNo();
        const workItemId = feishuWorkItemId();
        detail.feishuSync = 'closed';
        detail.feishuFeedbackNo = feedbackNo;
        detail.feishuWorkItemId = workItemId;
        detail.feishuFailReason = undefined;
        detail.feishuRecords = buildFeishuSeedRecords(detail, operator, feedbackNo);
        detail.status = '已升级产研';
        const catPart = feedbackCategory ? `，问题反馈分类：${feedbackCategory}` : '';
        pushEntry(timeline, {
          category: 'node', action: 'escalate', who: operator, role: operatorRole,
          how: '升级 · 产研反馈',
          what: `升级至产研反馈，建客户反馈单 ${feedbackNo}${catPart}${note ? `。说明：${note}` : ''}`,
        });
        return { opState, suspendInfo, message: `已升级至产研反馈 · 反馈单 ${feedbackNo}` };
      }
      // 本分支按「通道名是否含『技术支持』」二分，新通道默认落「已升级产研」。
      // 刷机单二线的「升级」与咨询单同走本分支（1013 B2）；一线的「升级二线」是处理结果之一，
      // 由刷机服务 `stores/flash.ts` 的 `escalateToL2` 落库，不经过本分支。
      const toTech = channel.includes('技术支持');
      // 小智工单没有技术支持路径（基线 ※33）：弹窗已不出该通道，这里再兜一道，详情与履历都不动
      if (toTech && isXiaozhiTicket(detail)) {
        return { opState, suspendInfo, message: '小智工单不支持升级至技术支持', refused: true };
      }
      // 升级目标直接进状态：技术支持组 → 「已升级技术支持」（处理人转到该组池、由组员领取）；
      // RDM / TPD 等产研系统 → 「已升级产研」（服务节点，处理人仍是原二线）
      detail.status = toTech ? '已升级技术支持' : '已升级产研';
      // 【1215】三线二选一：到技术支持池由引擎派出，指定技术支持直派；二线仍为主责
      if (toTech && techMode) {
        const person = techMode === 'person' && !!member;
        // 升级履历先记，并随派单落到工单行（13.1，刷新后保留）
        const escalateEntry = pushEntry(timeline, {
          category: 'node', action: 'escalate', who: operator, role: operatorRole,
          how: '升级',
          what: `${person ? `升级三线 → ${member}` : `升级三线 → ${techPoolLabel()}`}${note ? `。说明：${note}` : ''}`,
        });
        const msg = scheduleEscalateDispatch(detail, timeline, {
          mode: person ? 'person' : 'pool', member: person ? member : undefined, reason: note ?? '', escalateEntry,
        }, operator, operatorRole);
        return { opState, suspendInfo, message: msg };
      }
      const dest = toTech && group ? `${channel} · ${group}${member ? ` · ${member.split(' ')[0]}` : ''}` : channel;
      pushEntry(timeline, {
        category: 'node', action: 'escalate', who: operator, role: operatorRole,
        how: '升级', what: `升级至 ${dest}${note ? `。说明：${note}` : ''}`,
      });
      return { opState, suspendInfo, message: `已升级至 ${toTech ? group || channel : channel}` };
    }

    case '同步飞书': {
      const { space, message: msg } = payload.data;
      pushEntry(timeline, {
        category: 'node', action: 'escalate', who: operator, role: operatorRole,
        how: '同步飞书 · 协同', what: `已同步至 ${space}（不改变工单状态）。${msg ? `内容：${msg}` : ''}`,
        internal: true,
      });
      return { opState, suspendInfo, message: `已同步至 ${space}` };
    }

    case '激活飞书': {
      const { reason } = payload.data;
      detail.feishuSync = 'synced';
      const rec: FeishuRecord = {
        id: `fs-activate-${Date.now()}`,
        kind: 'activate',
        title: '二次激活 · 已重新打开产研反馈单',
        content: `二线专员二次激活，请产研继续处理。激活原因：${reason || '用户反馈未解决'}`,
        who: operator,
        side: '客服工单',
        when: nowWhen(),
        meta: `激活原因 ${reason?.split('：')[0] || '用户反馈未解决'}`,
      };
      detail.feishuRecords = [...(detail.feishuRecords ?? []), rec];
      pushEntry(timeline, {
        category: 'node', action: 'escalate', who: operator, role: operatorRole,
        how: '二次激活产研反馈',
        what: `二次激活产研反馈单，回推产研继续处理。${reason ? `原因：${reason}` : ''}`,
        internal: true,
      });
      return { opState, suspendInfo, message: '已二次激活产研反馈单' };
    }

    case '关联售后': {
      // ①格（1025）：投诉单建关联售后单，投诉单独立继续跑——状态不变、不进「已转出」、不冻结。
      // 已有 1:1 关联时按钮置灰、走不到这里。履历 how 写动作名「关联售后」，
      // what 只写操作人看得见的售后单号与服务类型（建单字段整份在售后单上，不在投诉单履历里复述）。
      const la = linkAftersaleFromPayload(detail, payload.data, true);
      pushEntry(timeline, {
        category: 'node', action: 'transfer', who: operator, role: operatorRole,
        how: '关联售后',
        what: `售后单 ${la.no} · ${la.serviceType}`,
      });
      return { opState, suspendInfo, message: `已关联售后单 ${la.no}，投诉单继续跟进` };
    }

    case '转售后': {
      // ②格：非诉单（咨询 / 建议 / 商机）转售后——原单进「已转出」等待态（D11，不关闭）。
      // 投诉单不走这里，走「关联售后」（1025 拆成独立动作）。
      // 已有 1:1 关联时按钮置灰、走不到这里，不建第二张单。
      const { serviceType, serviceMethod, detail: note } = payload.data;
      const la = linkAftersaleFromPayload(detail, payload.data, false);
      // §2.3：「转售后」：操作人 · 售后单号 · 服务类型 / 方式 · 转出说明（建单字段整份在售后单上）
      pushEntry(timeline, {
        category: 'node', action: 'transfer', who: operator, role: operatorRole,
        how: '转售后',
        what: [
          `售后单 ${la.no}`,
          `${serviceType} / ${serviceMethod}`,
          note?.trim() ? `转出说明：${note.trim()}` : '',
        ].filter(Boolean).join(' · '),
      });
      // 原单进「已转出」等待态——不关闭、客服侧冻结、SLA 不停钟（1025 N3），出态只由售后回传驱动
      // （AS_CLOSED → 原单正常关闭进已办；AS_RETURNED → 清空处理人重新派单，见 aftersaleEvents.ts）
      detail.status = '已转出';
      // 转售后视为首次响应（PRD §4.3，与刷机单 `transferAftersale` 同口径）：首响钟仍在走的，此刻收口
      respondFirstClock(detail, timeline);
      return {
        opState: 'transferred',
        suspendInfo,
        message: `已转售后 ${la.no}，等待售后处理结果`,
      };
    }

    case '激活售后': {
      // 激活形态（《【1025】》§4.4，售后转入的非诉单 / 回流单）：重新打开已关联的那张售后单，
      // 不建新单、不改关联位、不改本单状态与处理人，不进「已转出」。
      const { no, title, status } = payload.data;
      if (detail.linkedAftersale) detail.linkedAftersale.status = status;
      pushEntry(timeline, {
        category: 'node', action: 'transfer', who: operator, role: operatorRole,
        how: '激活售后单 · 重开来源售后单',
        what: [`售后单 ${no}`, title ?? '', `售后侧返回状态：${status}`].filter(Boolean).join(' · '),
      });
      return { opState, suspendInfo, message: `售后工单 ${no} 激活成功，已重回售后工单池` };
    }

    case '升级投诉': {
      // 升级成功 = 关原单 + 建新投诉单 + 双向关联（PRD §4.3.1/§4.3.2）。
      // 原单已是终态则跳过关闭步骤，只留关联（PRD §4.3.1）。
      const { target, newNo, note } = payload.data;
      // 终态集合以基线 §1「状态」列取值为「终态」的**十个**子状态为准，
      // 与 `types/ticket.ts` 的 isTicketClosed()、complaintEscalation 的 isTicketTerminated() 同源。
      // 「已归档」不在其中——它不是状态，是与状态正交的留存维度；
      // 漏掉「已结案 / 已关闭 / 已强结」会让这三种终态的单在升级时被二次改写并二次停表。
      const alreadyEnded = isTicketTerminated(detail.status);
      if (!alreadyEnded) {
        // 依据基线 §1「一跳一态」：升阶两跳各占一个子状态 ——
        // 第一跳（非投诉→投诉）落「已升级投诉」，第二跳（内投→外投）落「已升级外投」。
        // 外投平台（12315 / 黑猫等）仍挂投诉渠道字段，不拆状态。
        detail.status = target === '外投' ? '已升级外投' : '已升级投诉';
        terminateClocks(detail, timeline, true); // 因升级而终止：停表结果=中止(灰)，不计达标/未达标
      }
      pushEntry(timeline, {
        category: 'node', action: 'transfer', who: operator, role: operatorRole,
        how: '升级投诉 · 关闭原单',
        what: alreadyEnded
          ? `原单已是「${detail.status}」，跳过关闭步骤；已升级为${target}单 ${newNo}并保留双向关联。升级原因：${note}`
          : `诉求升级为${target}，已生成新投诉单 ${newNo}并双向关联，原单关闭（SLA 停表·中止）。`
            + `升级原因：${trimEndPunct(note)}。本单转为「${detail.status}」并锁定只读，后续补充/催单请在新单处理。`,
      });
      // 基线 ※26：已关联售后照常放行，客服来源位关联随升级迁到新投诉单（新单侧「关联接入」由建新单处写）。
      // 原单解除关联、只留「关联降级」履历，不做历史关联分组（Q5），不静默丢。
      // ④ 的售后转入咨询单升级时，迁的是客服派生位（口径定稿 6b），〈位名〉随位取
      const asNo = detail.linkedAftersale?.no;
      if (asNo) {
        const slot = detail.linkedAftersale?.slot ?? 'source';
        detail.linkedAftersale = undefined;
        pushEntry(timeline, aftersaleLinkDemotedEntry({
          asNo, toNo: newNo, who: operator, role: operatorRole, at: nowWhen(), slot,
        }));
      }
      return {
        opState: alreadyEnded ? opState : 'closed',
        suspendInfo: null,
        message: alreadyEnded ? `已关联${target}单 ${newNo}` : `已升级为${target}单 ${newNo}，原单转为「${detail.status}」`,
      };
    }

    case '标记已解决': {
      const { solution } = payload.data;
      detail.status = '调研中';
      pushEntry(timeline, {
        category: 'node', action: 'resolved', who: operator, role: operatorRole,
        how: '标记已解决', what: solution,
      });
      return { opState: 'resolved', suspendInfo, message: '已标记为已解决，工单进入「调研中」' };
    }

    case '撤回': {
      const reopened = reopenSolveOnReject(detail); // 撤回下送→解决钟按已过审核时长计入后续走
      pushEntry(timeline, {
        category: 'node', action: 'transfer', who: operator, role: operatorRole,
        how: '撤回',
        what: `撤回上一流转操作，工单回到操作前的状态和处理人。${reopened ? '解决 SLA 已续走（审核等待时长计入）。' : ''}`,
        internal: true,
      });
      return { opState, suspendInfo, message: '已撤回上一操作' };
    }

    case '恢复': {
      const { reason, detail: note } = payload.data;
      const actor = useUserStore();
      const tenant = useTenantStore();
      const row = TICKETS.find((ticket) => ticket.no === detail.no);
      const approval = APPROVALS.find((item) => item.kind === '挂起申请' && item.ticketNo === detail.no && item.status === '已批准');
      const sameTenant = !approval?.tenantId || approval.tenantId === tenant.currentTenantId || actor.roleKey === 'system-admin';
      const currentHandler = !!row?.assignee && row.assignee === actor.name;
      const inScopeLeader = actor.roleKey === 'team-leader'
        && !!row
        && resolveTicketGroupNames(row).some((group) => actor.groups.includes(group));
      const admin = ['system-admin', 'ops-admin', 'tenant-admin'].includes(actor.roleKey);
      if (!sameTenant || (!currentHandler && !inScopeLeader && !admin)) {
        return { opState, suspendInfo, message: '当前账号不是处理人，且不在所辖组织/租户恢复范围内', refused: true };
      }
      const resumeResult = resumeTicketSla(detail.no, 'manual');
      if (!resumeResult.ok) {
        return { opState, suspendInfo, message: '解除挂起失败，请稍后重试', refused: true };
      }
      if (resumeResult.code === 'already-running') {
        return { opState: 'processing', suspendInfo: null, message: '该工单已解除挂起' };
      }
      detail.status = '处理中';
      // 解冻续走：挂起冻结的钟按保留的剩余续算；停表钟为终态不动
      const flashNo = flashTicketNo(detail);
      if (flashNo) useFlashStore().resumeSla(flashNo);
      syncDetailFromLedger(detail);
      pushEntry(timeline, {
        category: 'node', action: 'accept', who: operator, role: operatorRole,
        how: '解除挂起', what: `解除挂起，恢复处理，SLA 按剩余续走。原因：${reason}${note ? `；${note}` : ''}`,
      });
      return { opState: 'processing', suspendInfo: null, message: '已解除挂起，SLA 继续计时' };
    }

    case '退回': {
      // 退回只有一个方向：技术支持 → 工单处理人。无目标节点可选，工单回到处理中。
      const { reason, note } = payload.data;
      const count = (detail.returnCount ?? 0) + 1;
      detail.returnCount = count;
      detail.status = '处理中';
      const reopened = reopenSolveOnReject(detail); // 退回→解决钟续走，技术支持处理期间的时长计入 SLA
      pushEntry(timeline, {
        category: 'node', action: 'transfer', who: operator, role: operatorRole,
        how: '退回',
        what: `技术支持退回给工单处理人。原因：${reason}${note ? `；说明：${note}` : ''}`
          + `（第 ${count} 次退回）${reopened ? '。解决 SLA 已续走，技术支持处理时长计入' : ''}`,
      });
      return { opState: 'processing', suspendInfo, message: '已退回给工单处理人' };
    }

    case '关闭工单': {
      // 关闭工单须审核：提交只进「申请关闭中」，解决钟冻结并记录提交时刻；
      // 审核通过 → 落终态「已关闭」（基线 §1 该行「友好沟通后关闭」，停表结算）；
      // 退回 → 解决钟按审核等待时长回拨续走。
      const { reason, approvalGroup, note } = payload.data;
      detail.status = '申请关闭中';
      freezeSolveForReview(detail);
      const group = approvalGroup.replace(/（.*?）$/, '');
      pushEntry(timeline, {
        category: 'node', action: 'transfer', who: operator, role: operatorRole,
        how: '提交关闭审核',
        what: `关闭原因：${reason}${note ? `；${note}` : ''}。已提交 ${group} 审核，`
          + `通过后工单落「已关闭」（关单后不再支持催单，补充仍可落承接子单）；退回则回到本人继续处理。`
          + `解决 SLA 已冻结，退回时审核等待时长计入。`,
      });
      return { opState: 'review', suspendInfo, message: `关闭申请已提交，等待${group}审核` };
    }

    case '取消工单': {
      detail.status = '已取消';
      // 【1215】取消工单同步撤出排队（4.1）
      useDispatchStore().withdrawTicket(detail.no);
      terminateClocks(detail, timeline, true); // 业务中止：停表结果=中止(灰)，不计达标/未达标
      pushEntry(timeline, {
        category: 'node', action: 'transfer', who: operator, role: operatorRole,
        how: '取消工单', what: payload.reason || '工单已取消。',
      });
      return { opState: 'cancelled', suspendInfo: null, message: '工单已取消' };
    }

    default:
      return { opState, suspendInfo, message: '操作已完成' };
  }
}

/*
 * ⚠️ **协同处理的记录与建议标记已整块搬去 `stores/riskCollab.ts`**（2026-09-10 收口）。
 *
 * 它此前落在本文件的一个模块级 ref + 自建的一份 localStorage 上，那是"风险 store 那一路
 * 正在改、先不撞车"的临时安置。搬完之后风险侧四个 store 的边界才是齐的：
 * A 线条目（`riskQueue`）/ B 线报备（`riskReports`）/ 两线合并（`riskPool`）/ 协同记录（`riskCollab`），
 * 持久化也统一走 `riskShared` 的 `readRiskCache` / `writeRiskCache` 与同一份保质期。
 *
 * 原来的四个读写口对应搬成：`riskCollabOf` → `recordsOf`、`riskAdviceMarksOf` → `marksOf`、
 * `riskCollabCountOf` → `countOf`、`recordRiskCollab` → `record`。
 * 🔴 **落条目状态那一步不在协同 store 里**：转「已结论」要动池内条目，走
 * `stores/riskPool.ts` 的 `coordinate`（只有合并层拿得到两条线的条目）。
 */

/* ==================== 工单速查（形态判定与弹窗抬头共用） ==================== */

/**
 * 按单号取工单行。**取数顺序必须与 `useTicketOperation.loadDetail` 一致**：
 * 静态工单库 → 运行时派生的那批 → 回退演示单。
 *
 * 【为什么要有它】风险那一枚按钮的形态是「角色 × **工单类型**」两维定的（基线 ※29）。
 * 底栏拿的是操作页算好的 `detail.type`，而弹窗侧只拿得到一个单号 —— 两边各查各的，
 * 一旦某个单号不在静态工单库里（操作页会**静默回退**到演示单），两边就会得出不同的类型：
 * 按钮上写着「协同处理」、点开却是报备表单。故收成一个函数，两处读同一条链。
 */
export function resolveTicketRowFor(no: string) {
  return TICKETS.find((t) => t.no === no) ?? useDerivedTicketStore().find(no) ?? null;
}

/** 同上，只要类型那一格。查不到时与操作页一样回退演示单的类型 */
export function resolveTicketTypeFor(no: string): string {
  return resolveTicketRowFor(no)?.type ?? TICKET_DETAIL.type;
}
