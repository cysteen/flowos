// 工单工作台类型与配色映射。配色值全部取自 iFLY-FlowOS-坐席视角.pen 画板 SJpgc 实测，
// 业务规则对齐 PRD-02。

import type { BusinessType, CreateFormTicketType, TicketSource } from '@/views/tickets/types/createTicket';
import type { CreationSla } from '../composables/createWorkSla';
import type { TimelineEntry } from '@/views/tickets/types/ticketDetail';
import { FLASH_POOLS, FLASH_TIP_AUTO_FLASHING, isFlashTicket, type TicketFlash } from '@/views/tickets/types/flash';
import {
  XIAOZHI_POOL_GROUP_ID, XIAOZHI_POOL_GROUP_NAME,
  isXiaozhiPooledRecord, type TicketXiaozhi,
} from '@/views/tickets/types/xiaozhi';
import {
  REFUND_POOL_GROUP_ID, REFUND_POOL_GROUP_NAME, REFUND_STATUS_SYSTEM, REFUND_TIP,
  isRefundTicket, type TicketRefund,
} from '@/views/tickets/types/refund';
import { readSla, slaStateOf } from '@/views/tickets/utils/slaClock';

/**
 * 工作台主 Tab。
 * - `pool`        = 本组 · 待领取
 * - `poolPending` = 催补待回（独立主 Tab，紧挨「本组」；PRD-915 补充与催单 §9.3）
 */
export type TabKey = 'mine' | 'done' | 'pool' | 'poolPending' | 'cc' | 'review';

/** 风险报备池页签的键。单独给个常量，判据里少写一次裸字符串 */
export const RISK_REPORT_TAB = 'riskReport';

/**
 * 工作台**页签栏**的键 ＝ 工单页签（`TabKey`）+ 风险报备池。
 *
 * 【为什么不并进 TabKey】`TabKey` 回答的是"**这张工单**归哪个页签"——它是 `Ticket.tab`
 * 的类型，也是工作台按 Tab 取工单、按 Tab 计数那一整套的取数键。而风险报备池装的
 * **不是工单，是报备单**（`stores/riskReports.ts` 的 `RiskReport`）：一条报备只带一个工单号，
 * 工单本人仍好端端待在「我的任务」或本组池里，不会、也不该被挪进第六个工单数据域。
 *
 * 并进去会当场长出两个假命题：① `Ticket.tab = 'riskReport'` 变成合法赋值；
 * ② 工作台按 `TabKey` 建的各 Tab 工单计数表会多出一格**永远为 0** 的计数
 * （报备单不在工单数组里，那一格数不出任何东西）。
 * 分成两个类型之后，"页签栏有几枚"与"工单能落在哪几枚上"各自回答各自的问题。
 */
export type WorkbenchTabKey = TabKey | typeof RISK_REPORT_TAB | typeof FLASH_POOL_TAB | typeof DELEGATE_POOL_TAB | typeof GROUP_DELEGATE_TAB;

/**
 * 一线坐席工作台「刷机池」页签的键（930 教育刷机单 §9.2 / M30）。
 * 与风险报备池同形，不并进 `TabKey`：池内的单 `Ticket.tab` 仍是 `pool`，
 * 页签只是按「一线刷机池 · 未认领」另切出来的一片，由工作台单独取数。
 */
export const FLASH_POOL_TAB = 'flashPool';

/** 「委派任务池」「本组委派任务」页签的键。同刷机池：`Ticket.tab` 不变，由工作台按委派子任务单独取数 */
export const DELEGATE_POOL_TAB = 'delegatePool';
export const GROUP_DELEGATE_TAB = 'groupDelegate';

/**
 * 页签栏的键是不是一枚**工单页签** —— 是的才能喂给按 `TabKey` 取数的那一套。
 * 类型谓词而不是布尔：调用处 `if (isTicketTab(k)) setTab(k)` 直接把 k 收窄成 TabKey。
 */
export function isTicketTab(key: WorkbenchTabKey): key is TabKey {
  return key !== RISK_REPORT_TAB && key !== FLASH_POOL_TAB && key !== DELEGATE_POOL_TAB && key !== GROUP_DELEGATE_TAB;
}

/** 工单列表（全量库）视图 Tab */
export type ListViewKey = 'all' | 'mine' | 'team' | 'pool' | 'archived';

/** 我的任务 Tab 子筛选（PRD-02 v1.2） */
export type MineChipKey =
  | 'all'
  | 'unresponded'
  | 'processing'
  | 'appointment'
  | 'myUpgrade'
  | 'delegate'
  | 'supplement'
  | 'dunning'
  | 'returned'
  | 'suspended'
  | 'soon'
  | 'overdue';

/** 已办 Tab 子筛选（PRD-02 v1.2 §7④） */
export type DoneChipKey =
  | 'all'
  | 'myUpgrade'
  | 'transfer'
  | 'delegate'
  | 'closed'
  | 'forceClose';

/** @我的工单 Tab 子筛选（PRD-02 v1.2 §7⑥） */
export type MentionChipKey = 'all' | 'unread';

/** 待审核 · 子筛选 chips（按送审原因） */
export type ReviewChipKey =
  | 'all'
  | 'suspendReview'
  | 'forceCloseReview'
  | 'closeReview';

/** 本组 · 催补待回 · 子筛选（PRD-915 补充与催单 §9.3） */
export type PoolPendingChipKey = 'all' | 'dunning' | 'supplement' | 'escalated';

/** @deprecated 兼容旧引用；待审核请用 ReviewChipKey */
export type LegacyChipKey = ReviewChipKey;

export type ChipKey = MineChipKey | DoneChipKey | MentionChipKey | ReviewChipKey | PoolPendingChipKey;

/** 待审核 · 送审原因 */
export type ReviewReason = '挂起送审' | '强结送审' | '关单送审';

/**
 * 种子单的演示二线处理人（与 mock 工单 assignee 对齐）：二线专员演示账号「张三」
 * （【1215】演示身份统一：登录人、处理人、派单坐席三者同一人；「王坐席」是另一位二线坐席）。
 * 只作种子口径与 `upgradedByMe` 主责回落用；运行时判「我」一律取登录人姓名。
 */
export const WORKBENCH_HANDLER = '张三';

export type TicketType = CreateFormTicketType;
export type Channel = '在线客服' | '电话' | '邮件' | '小程序' | 'APP';
export type SmartMark = '升级' | '情绪' | '相似' | '知识';
/** 客户身份标签（列表展示，替代 VIP） */
export type CustomerTag = '记者' | '老师' | '校长' | '自媒体';
export type Priority = 'P0' | 'P1' | 'P2' | 'P3';
/**
 * 工单**子状态**（对齐《00-基线-工单状态与动作》§1，一律中文状态名）。
 *
 * 基线 §1「这张表怎么读」把状态分成两层：
 * - **子状态**＝落库值，也是动作矩阵、权限判断的依据，一格一个、不可再拆；
 * - **状态**＝粗粒度分组（初始 / 处理中 / 调研中 / 审核中 / 终态），只给看板、筛选、状态徽章用，见 STATUS_GROUP。
 *
 * **代码里做状态判断一律用子状态**，别拿分组去判动作可用性。
 * 字段仍名 nodeStatus，类型即基线子状态。
 */
export type TicketStatus =
  | '草稿'
  | '未认领'
  | '待响应'
  | '处理中'
  | '调研中'
  | '申请挂起中'
  | '申请关闭中'
  | '申请强结中'
  | '业务动作审核中'
  | '已挂起'
  /** 升级 · 三线技术支持：单落三线组池、**处理人为空**等回传（基线 §1 ※14） */
  | '已升级技术支持'
  /** 升级 · 产研（飞书项目 / TPD / RDM / 磐石）：产研是**服务节点**、处理人不转移、不进池（※14a） */
  | '已升级产研'
  /**
   * 升阶**第一跳**：非投诉单升级为投诉单。原单关闭、新单继续跑。
   * 基线 §1 v1.13 起「一跳一态、一去向一态」——第二跳另有「已升级外投」，
   * 不再靠 externalAppeal 字段在运行时拼名。
   */
  | '已升级投诉'
  /** 升阶**第二跳**：内投升级为外投。外投平台（12315 / 黑猫等）仍挂投诉渠道字段，**不拆状态** */
  | '已升级外投'
  | '已委派'
  | '已退回'
  | '已转出'
  /**
   * 刷机单专属（930 教育刷机单 M9）：推送已发出、等硬件平台回传。分组归「处理中」；
   * 期间冻结语义同「已转出」（底栏只留保存、联系客户），催补可做但**不拉回**（同「已升级产研」）；
   * 已起算的 SLA 照常计时（1130 PRD §4.3，1021）。**基线待同步项**：基线 §1 尚无此子状态。
   */
  | '自动刷机中'
  /**
   * 个册退费单专属（1120）：校园经理提交退费、产线受理后等结果。分组归「处理中」，处理人「系统」；
   * 底栏冻结（只留保存），催补可做、不拉回。
   */
  | '系统退费中'
  /** 结案方式＝**正常流程**的单走完调研后到这里（基线 §1 该行） */
  | '已结案'
  /**
   * 关闭工单，审核通过后即为已关闭（基线 §1 该行）。
   * 【注意】它是一个**具体的可落库子状态**，**不是**"全部关闭类终态"的分类伞——
   * 别拿它去泛指已强结 / 已结案 / 已转咨询，那几个各有各的名字。
   */
  | '已关闭'
  | '已强结'
  /** 转单的三个去向各占一个子状态（基线 §1「一去向一态」），不靠 transferredToType 拼名 */
  | '已转咨询'
  | '已转建议'
  | '已转商机'
  | '已取消'
  /** 结案方式＝**直接结案**：建单即结案、从未进流程，不支持催补（基线 §1 ※25） */
  | '直接结案';

/** @deprecated 沿用历史字段名，与 TicketStatus 同义 */
/** 流程节点（列表「当前节点 / 上一个节点」枚举） */
export type FlowNode =
  | '工单处理'
  | '技术支持'
  | '调研回访'
  | '挂起审批'
  | '强结审批'
  /** 刷机单系统自动环节（子状态「自动刷机中」，930 教育刷机单 M9） */
  | '自动刷机';

export type NodeStatus = TicketStatus;

/**
 * 全部子状态（筛选项 / 校验用）：基线 §1 的 25 行 + 刷机单「自动刷机中」（930 M9）= 26 个可落库子状态。
 * 基线部分顺序与基线 §1 表一致；「自动刷机中」归「处理中」分组，排在已转出之后。
 */
export const BASELINE_STATUSES: TicketStatus[] = [
  '草稿', '未认领', '待响应', '处理中', '调研中',
  '申请挂起中', '申请关闭中', '申请强结中', '业务动作审核中',
  '已挂起', '已升级技术支持', '已升级产研', '已升级投诉', '已升级外投',
  '已委派', '已退回', '已转出', '自动刷机中', '系统退费中',
  '已结案', '已关闭', '已强结', '已转咨询', '已转建议', '已转商机', '已取消', '直接结案',
];

/** 两类升级的子状态集合（基线 §1「转出去等回传」表：都是**非终态**） */
export const ESCALATED_STATUSES: TicketStatus[] = ['已升级技术支持', '已升级产研'];

/** 转单三个去向的子状态集合（基线 §1「一去向一态」） */
export const TRANSFERRED_STATUSES: TicketStatus[] = ['已转咨询', '已转建议', '已转商机'];

/**
 * 粗粒度**状态**分组（基线 §1 第二列）——只给看板、筛选、状态徽章用。
 *
 * 「处理中」既是状态也是子状态：状态＝处理中且子状态＝处理中，表示"就在处理、没有更具体的情况"；
 * 已挂起 / 已升级技术支持 / 已升级产研 / 已委派 / 已退回 / 已转出 都是它的细分。
 * 「调研中」独立成一个分组：单不在我方手上（在回访环节等客户反馈），SLA 口径与「处理中」不同、看板须能单独筛。
 *
 * ⚠️ **动作可用性、权限、拦截一律按子状态判**，不要拿本分组当判据。
 */
export type StatusGroup = '初始' | '处理中' | '调研中' | '审核中' | '终态';

/** 依据基线 §1 第二列：25 个子状态各归一组，终态共 10 个 */
export const STATUS_GROUP: Record<TicketStatus, StatusGroup> = {
  草稿: '初始',
  未认领: '初始',
  待响应: '初始',
  处理中: '处理中',
  调研中: '调研中',
  申请挂起中: '审核中',
  申请关闭中: '审核中',
  申请强结中: '审核中',
  业务动作审核中: '审核中',
  已挂起: '处理中',
  已升级技术支持: '处理中',
  已升级产研: '处理中',
  已升级投诉: '终态',
  已升级外投: '终态',
  已委派: '处理中',
  已退回: '处理中',
  已转出: '处理中',
  自动刷机中: '处理中',
  系统退费中: '处理中',
  已结案: '终态',
  已关闭: '终态',
  已强结: '终态',
  已转咨询: '终态',
  已转建议: '终态',
  已转商机: '终态',
  已取消: '终态',
  直接结案: '终态',
};

/**
 * 「在办」判据 —— **全站唯一一份**。两条腿：
 *   ① 基线 §1 的十个终态子状态（`STATUS_GROUP` 判「终态」）；
 *   ② **本次会话里升级派生出去的**那一张单：落库的 `escalatedToNo`，
 *      外加派生库现推出来的那一批（「已升级投诉」是 `loadDetail` 现推的，
 *      只读 `nodeStatus` 的话，同一张单在工单详情页是终态、在别处却还算在办）。
 *
 * 🔴 **第二条腿要调用方把派生库的查询函数传进来**：这个模块是纯类型 + 纯函数，
 * 不引 pinia store（引了就成环）。调用方一律传 `useDerivedTicketStore().escalatedToNoOf`。
 * 🔴 **不要再抄第二份**：风险监控页那条漏斗（待判 / 已判 / 评估处置工作面）、
 * 页头「重点工单」那一块，以及工单列表按"在办"下钻那一路，必须同取它 ——
 * 各写一份的话，页头卡上写 38、点进去的列表躺着 47，那正是本仓反复踩过的坑。
 */
export function isLiveTicket(
  t: Pick<Ticket, 'nodeStatus' | 'no' | 'escalatedToNo'>,
  escalatedToNoOf: (no: string) => string | undefined,
): boolean {
  if (STATUS_GROUP[t.nodeStatus] === '终态') return false;
  return !t.escalatedToNo && !escalatedToNoOf(t.no);
}

/**
 * 落库子状态 → **页面展示名称**（基线 §1 第三列），**25 个逐个给死值**。
 *
 * 界面文案与落库值可以不同（落库「已转出」、界面「已转售后」）；
 * **逻辑判断、动作矩阵、权限一律用子状态**，两列不得混用。
 *
 * ⚠️ 依据基线 §1「一跳一态、一去向一态」：展示名与子状态**一一对应**，
 * 不再靠 transferredToType / externalAppeal 这类字段在运行时拼名——
 * 拼出来的名字既进不了筛选器，也进不了状态机。
 */
export const STATUS_DISPLAY_NAME: Record<TicketStatus, string> = {
  草稿: '草稿',
  未认领: '待领取',
  待响应: '待响应',
  处理中: '处理中',
  调研中: '调研中',
  申请挂起中: '挂起审核中',
  申请关闭中: '关闭审核中',
  申请强结中: '强结审核中',
  业务动作审核中: '业务审核中',
  已挂起: '已挂起',
  已升级技术支持: '已升级技术支持',
  已升级产研: '已升级产研',
  已升级投诉: '已升级投诉',
  已升级外投: '已升级外投',
  已委派: '已委派',
  已退回: '已退回',
  已转出: '已转售后',
  自动刷机中: '刷机申请中',
  系统退费中: '系统退费中',
  已结案: '已结案',
  已关闭: '已关闭',
  已强结: '已强结',
  已转咨询: '已转咨询',
  已转建议: '已转建议',
  已转商机: '已转商机',
  已取消: '已取消',
  直接结案: '直接结案',
};

/**
 * 取某个落库值的**页面展示名称**（基线 §1 第三列）——**纯查表，无上下文**。
 *
 * 入参放宽到 string：处理页的 detail.status 是自由文本，除基线子状态外还会出现
 * 售后单状态等非基线字面值——那些原样返回，不硬套映射。
 */
export function statusDisplayName(status: string): string {
  return STATUS_DISPLAY_NAME[status as TicketStatus] ?? status;
}

/**
 * 未认领工单的展示名（【1215】9.2）：自动派单池「排队中」，混合派单、人工派单池「待领取」；
 * 不属于派单范围的工单按原表。判据在派单侧，由 `stores/dispatch` 建立时登记；只改显示，不改子状态。
 */
type UnclaimedLabelResolver = (t: Pick<Ticket, 'no' | 'groupId'>) => string | null;
let unclaimedLabelResolver: UnclaimedLabelResolver | null = null;
export function registerUnclaimedStatusLabel(fn: UnclaimedLabelResolver) {
  unclaimedLabelResolver = fn;
}
export function unclaimedDisplayName(t: Pick<Ticket, 'no' | 'groupId'>): string {
  return unclaimedLabelResolver?.(t) ?? statusDisplayName('未认领');
}

/** 列表行取状态展示名的收口（调用处不必自己拼）：未认领单按派单方式区分，其余同 statusDisplayName */
export function ticketStatusDisplayName(t: Ticket): string {
  return t.nodeStatus === '未认领' && !t.assignee ? unclaimedDisplayName(t) : statusDisplayName(t.nodeStatus);
}

/**
 * 结案方式（基线 §1「结案方式」小节）——**建单时选定、此后不可改**，与工单类型正交
 * （工单类型为咨询 / 建议 / 投诉 / 商机 / 刷机五类（含刷机，见 930 教育刷机单））。
 *
 * - 正常流程：进流程办理，走完调研回访后结案 → 落「已结案」
 * - 直接结案：一次性解答完、当场收口，从未进流程 → 落「直接结案」；**不下送、不升级、不挂起、不转派**
 *
 * 统计口径与 SLA 都按本维度切（解决率、平均处理时长、满意度参评率），不靠状态反推。
 */
export type ClosureMode = '正常流程' | '直接结案';

export const CLOSURE_MODES: ClosureMode[] = ['正常流程', '直接结案'];

/** 缺省视为「正常流程」：历史单没有这个字段，按走过流程处理更安全（不会误收窄动作集） */
export function resolveClosureMode(mode?: ClosureMode): ClosureMode {
  return mode ?? '正常流程';
}

/** 直接结案单：动作集极简（基线「结案方式」小节「动作集」一条） */
export function isDirectClosure(mode?: ClosureMode): boolean {
  return resolveClosureMode(mode) === '直接结案';
}

export type StatusTone = 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'auto';

/** 列表状态标签配色（待处理 / 已完成 / 处理中 / 强结·取消 / 默认 / 系统自动环节） */
export const STATUS_COLOR_MAP: Record<StatusTone, { color: string; bg: string }> = {
  primary: { color: '#1a6fff', bg: '#1a6fff18' },
  success: { color: '#10b981', bg: '#10b98118' },
  warning: { color: '#f59e0b', bg: '#f59e0b18' },
  danger: { color: '#ef4444', bg: '#ef444418' },
  info: { color: '#6b7280', bg: '#6b728018' },
  // 刷机单「自动刷机中」：单在系统自动环节、不在人手上，与「处理中」一族的橙色区分开（930 M9）
  auto: { color: '#0891b2', bg: '#0891b218' },
};

/**
 * 「自动刷机中」徽章色。
 * ⚠️ 原注释写「列表 statusTone 与操作页头 **statusHex** 共用」—— `statusHex` 那个平行实现
 * 已随 1130 一·补 B23 删除（操作页头改走 `statusStyle`），这里不再有第二个消费方；
 * 本常量现在只给需要**纯色值**（而非 `{color,background}`）的地方用。
 * 色值本身与 `STATUS_COLOR_MAP.auto` 同源，改一处要两处一起改。
 */
export const AUTO_FLASH_STATUS_HEX = '#0891B2';

const REVIEW_STATUSES: TicketStatus[] = [
  '申请挂起中', '申请关闭中', '申请强结中', '业务动作审核中',
];

/**
 * 状态徽章配色。非终态直接按**粗粒度分组**取色（基线 §1 第二列就是给状态徽章用的）；
 * 终态内部再按子状态分：正常收口=绿、异常终止=红、业务转到别的单上=中性。
 */
export function statusTone(status: TicketStatus): StatusTone {
  if (status === '自动刷机中') return 'auto';
  // 个册退费单「系统退费中」：同为系统自动环节、不在人手上（1120）
  if (status === REFUND_STATUS_SYSTEM) return 'auto';
  if (STATUS_GROUP[status] !== '终态') {
    return STATUS_GROUP[status] === '初始' ? 'primary' : 'warning';
  }
  switch (status) {
    // 正常收口一族：走完流程的「已结案」、建单即结的「直接结案」、
    // 以及审批通过后友好收口的「已关闭」（依据基线 §1；小智单按 1130 一·补 B32 免审批、同落此态）
    case '已结案':
    case '直接结案':
    case '已关闭':
      return 'success';
    case '已强结':
    case '已取消':
      return 'danger';
    // 转单三态 / 升阶两态：原单关闭、业务转到新单上，既非正常收口也非异常终止
    case '已转咨询':
    case '已转建议':
    case '已转商机':
    case '已升级投诉':
    case '已升级外投':
      return 'info';
    default:
      return 'warning';
  }
}

export function statusStyle(status: TicketStatus): { color: string; background: string } {
  const { color, bg } = STATUS_COLOR_MAP[statusTone(status)];
  return { color, background: bg };
}

export function isReviewStatus(status: TicketStatus): boolean {
  return REVIEW_STATUSES.includes(status);
}

/** 是否处在两类升级态之一（依据基线 §1：升级目标已进状态，不再靠独立字段区分） */
export function isEscalatedStatus(status: TicketStatus): boolean {
  return status === '已升级技术支持' || status === '已升级产研';
}
/** SLA 倒计时结果：充足/临期/超时；paused 仅用于兼容旧的冻结快照。 */
export type SlaState = 'ok' | 'soon' | 'overdue' | 'paused';

/**
 * SLA **停钟判据**：优先读取统一账本同步出的独立阶段标记，不得由业务状态猜测。
 * `slaState === 'paused'` 仅兼容账本接入前的演示数据。
 * 所有工单统一按全局规则停表；「自动刷机中」照常计时，不再按子状态判停。
 */
export function isSlaPaused(t: Pick<Ticket, 'slaState' | 'slaPaused'>): boolean {
  return t.slaPaused === true || t.slaState === 'paused';
}

export interface Ticket {
  id: string;
  no: string;
  type: TicketType;
  channel: Channel;
  title: string;
  smartMarks: SmartMark[];
  customer: string;
  vip: boolean;
  /** 客户手机号（筛选） */
  customerPhone?: string;
  /** 客户省市区（「省 / 市 / 区」），处理页客户信息与售后建单预填取它 */
  customerRegion?: string;
  /** 客户详细地址 */
  customerAddress?: string;
  /** 客户性别 */
  customerGender?: string;
  /** 代报人列表；统一建单允许同一工单登记多名代报人。 */
  reporters?: Array<{
    name: string;
    phone: string;
    relation: string;
  }>;
  /** 设备 SN（筛选） */
  sn?: string;
  /** 业务类型（新建工单 · 工单基础） */
  businessType?: string;
  /** 工单来源（与 channel 互补，列表列展示） */
  ticketSource?: string;
  /**
   * 投诉类型（仅投诉单有值：投诉 / 举报 / 信访件 / 督办件 / 监测线索 / 监管同步 / 其他）。
   */
  complaintType?: string;
  /*
   * 投诉分类（仅投诉单有值）。风险评估判「升级」派生新投诉单时在评估弹窗里补这两项
   * （`composables/useEscalateComplaintFields.ts`）。
   * 处理页的 `ComplaintInfo`（types/operation.ts）由 `useTicketOperation.loadDetail` 从这里取。
   * 其余投诉要素（平台 / 编号、投诉类型、归属业务线、前期是否反馈、接收时间、服务回溯）
   * 不落工单行，由接手人在新单上走「补充投诉信息」补录。
   */
  /** 投诉一类 */
  complaintL1?: string;
  /** 投诉二类 */
  complaintL2?: string;
  /** 服务投诉分类（淘云投诉单 · 二类「对人员服务态度不满」时建单必填） */
  serviceComplaintCategory?: string;
  /** 问题分类（新建工单 · 产品问题） */
  problemL1?: string;
  problemL2?: string;
  problemL3?: string;
  /** 产品分类（筛选） */
  productCategory?: string;
  /** 存量问题发生时间，仅保留历史数据兼容；建单不采集，页面不展示。 */
  problemOccurredAt?: string;
  /** 产品线（五级产品体系 · 查询筛选） */
  productLine?: string;
  /**
   * 业务线。列表筛选的三个维度之一（BG/BU · 业务线 · 产品线），
   * ⚠️ **mock 数据尚未落这个值**，所以「按业务线筛选」目前筛不出任何单 —— 补 mock 后即生效。
   * 早先这个字段只在 CreateTicketPrefill（建单预填）上有，筛选器却按 Ticket 取，属类型漏配。
   */
  businessLine?: string;
  /** 所属 BG（消费者BG 门控飞书项目集成通道） */
  productBg?: string;
  /** 客户身份标签，如记者/老师/校长/自媒体 */
  customerTags?: CustomerTag[];
  product: string;
  /** 问题描述（列表行速览） */
  problemDesc?: string;
  /** 问题描述附件（建单时随问题描述上传，文件名列表；处理页「问题与诉求」卡问题描述下方展示） */
  problemDescAttachments?: string[];
  /** 最新处理结果（列表行速览） */
  latestHandling?: string;
  /**
   * 关联售后单号（客服来源位：非诉转售后 / 投诉关联售后后，已办行可见、可跳转）。
   * 非诉单有它且未办结＝「已转出」；**投诉单有它不冻结**（1025），只挂关联卡片。
   */
  linkedAftersaleNo?: string;
  /** 关联售后单当前状态（售后回传 AS_PROGRESS 刷新；缺省按「处理中」展示） */
  linkedAftersaleStatus?: string;
  /** 关联售后单服务类型 */
  linkedAftersaleServiceType?: string;
  /**
   * **售后回传回流标记**（1025 N16 / D10）：本单曾因 `AS_RETURNED` 从「已转出」被唤醒、重新派单。
   * 被领取 / 被指派时据此**直落「处理中」、首响不重计**（领取 / 指派流转只对这条链路开例外）；
   * 回流后处于「未认领」时一线坐席不展示「取消工单」。由 `aftersaleEvents.ts` 置位，此后不清。
   */
  returnedFromAftersale?: boolean;
  /** 关闭原因（售后回传 AS_CLOSED 落「已关闭」时为「售后已完成」，不走关闭审批） */
  closeReason?: string;
  /**
   * 本单由售后回传与关联迁移产生的处理履历（`aftersaleEvents.ts` 写入），处理页载入时并入履历。
   * 只追加、不改写。
   */
  eventTimeline?: TimelineEntry[];
  /** Persisted links from unified creation, projected identically on both detail pages. */
  continuationChildNo?: string;
  continuationFromNo?: string;
  creationSupplements?: import('./operationTabs').SimpleRecord[];
  upgradeReturnToNo?: string;
  inheritedEscalation?: { fromNo: string; status: string; feishuSync?: import('@/mock/ticketDetail').FeishuSyncState; feishuFeedbackNo?: string; feishuWorkItemId?: string; feishuRecords?: import('@/mock/ticketDetail').FeishuRecord[]; groupId?: string; primaryOwner?: string | null };
  externalComplaintCategories?: { cat1: string; cat2: string }[];
  creationLinks?: { no: string; title: string; tag: string; meta: string }[];
  /** 已处理过的售后终态事件 id（幂等：同一事件重复到达直接丢弃） */
  aftersaleEventIds?: string[];
  /**
   * 售后转入的来源售后单（`ticketSource='售后系统'` 时有值）。
   * 与 linkedAftersaleNo 分开存：那个表示"本单已转出去、在售后手上"，会把状态压成「已转出」；
   * 这个表示"售后把球踢回客服"，本单正常在跑，1:1 关联位仍指向同一张售后单。
   */
  aftersaleOriginNo?: string;
  aftersaleOriginTitle?: string;
  /** 来源售后单当前状态（激活确认弹窗要展示） */
  aftersaleOriginStatus?: string;
  /**
   * 派生位关联的关系类型（口径定稿 6d）：`escalated`＝③ 升级投诉转入、`converted`＝④ 转咨询转入。
   * 随单迁移时保留（④ 咨询单升级投诉后，投诉新单的派生位关联仍是 converted）。按钮形态按它判，不看来源字段。
   */
  aftersaleRelation?: 'escalated' | 'converted';
  /** 来源售后单服务类型（hover 卡片） */
  aftersaleOriginServiceType?: string;
  /** 来源售后单结案时刻（售后侧关闭时回传；激活时售后侧据此判可重开窗口） */
  aftersaleOriginClosedAt?: string;
  /** 已向派生位售后单回传处理结果的次数（③；第一次回传使售后单解冻，其后为补充回传） */
  aftersaleResultCount?: number;
  /** 售后单转客服落到本单的次数（④：建单那次计 1；② 回流单：转出后第一次 AS_RETURNED 计 1；此后每次「售后再次转客服」累加） */
  aftersaleReturnCount?: number;
  /** 本单承接自哪张已结案的客服单（④ 支二：售后再次转客服新建，§4.5） */
  succeedsFromNo?: string;
  /** 本单已被哪张新单承接（④ 支二，原单侧） */
  succeededByNo?: string;
  nodeStatus: NodeStatus;
  /**
   * 结案方式（基线 §1「结案方式」小节）：建单时选定、此后不可改，与工单类型正交。
   * 统计口径、SLA 计不计时、动作集宽窄都按它切，不靠状态反推。
   * 缺省（历史单）视为「正常流程」，见 resolveClosureMode。
   */
  closureMode?: ClosureMode;
  // ⚠️ 依据基线 §1（v1.13「一跳一态、一去向一态」）：
  // 原先的 escalateTarget（三线技术支持 / 产研）与 transferredToType（转单去向）
  // 已随「已升级技术支持 / 已升级产研」「已转咨询 / 已转建议 / 已转商机」进状态，
  // 两个字段随之删除 —— 同一件事不留第二个真源。
  nodeStep: number;
  nodeTotal: number;
  priority: Priority;
  /** 倒计时文本，如 "00:42:10" 或 "已暂停" */
  slaText: string;
  /** 下标，如 "距超时" / "挂起中" / "已超时" / "充足" */
  slaSub: string;
  /** 统一账本阶段是否暂停；与正常/临期/超时结果分开存储。 */
  slaPaused?: boolean;
  /** SLA 运行账本异常；异常期间不展示动态剩余，也不进入通知和考核统计。 */
  slaAnomaly?: boolean;
  slaState: SlaState;
  /** 处理人姓名；null = 工单池待领 */
  assignee: string | null;
  /** 距超时分钟数，用于 SLA 智能排序（超时为负） */
  slaMinutes: number;
  /** 是否已做过首次响应 */
  creationSla?: CreationSla;
  responded?: boolean;
  /** 未首响时：解决钟剩余文本（此时 slaText/slaState 为首响钟＝最急钟摘要）；已首响后解决钟即 slaText */
  resolveSlaText?: string;
  /** 未首响时：解决钟状态 */
  resolveSlaState?: SlaState;
  /** 首响超时后才完成 → 首响终态「未达标」（红）；缺省＝时限内达标（绿） */
  firstRespBreached?: boolean;
  /** 仅**终态**单：解决超时后才收口 → 解决终态「未达标」（红）；缺省＝达标（绿） */
  solveBreached?: boolean;
  /** 是否存在预约记录 */
  hasAppointment?: boolean;
  /** 预约倒计时文案 */
  appointmentText?: string;
  /**
   * 我发起过升级 —— 即**我是主责**。
   * 不等于「仍在我名下」：升级到三线后处理人已转出（※14），但主责不转移（※19）。
   * 催补待回的「已升级」chip 靠它扩域，见 inPoolPendingScope()。
   */
  upgradedByMe?: boolean;
  /**
   * 二线主责处理人姓名（仅「已升级技术支持」单）：处理人 `assignee` 已在三线时记原二线主责。
   * 由「催补待回」领取写入；缺省时按 `upgradedByMe`（主责＝`WORKBENCH_HANDLER`）回落，再回落 `assignee`。
   */
  primaryOwner?: string;
  /** 历史存在委派动作（含委派返回） */
  hasDelegateHistory?: boolean;
  /** 补充信息未知晓 */
  supplementUnread?: boolean;
  /** 催单未知晓 */
  dunningUnread?: boolean;
  /** 历史存在退回动作 */
  hasReturnAction?: boolean;
  /**
   * 调研回访中客户对**人员服务**的打分（1–5）。
   * 1–3 计为「服务不满意」（班组看板今日指标区同名卡的口径，2026-08-05 业务定）；
   * 未评价 / 未发调研为 undefined。
   */
  serviceScore?: 1 | 2 | 3 | 4 | 5;
  /** 累计退回次数（上限 3 次） */
  returnCount?: number;
  /** 我申请挂起且挂起生效 */
  suspendedByMe?: boolean;
  /** 挂起生效时间（YYYY-MM-DD HH:mm） */
  suspendedAt?: string;
  /** 存在催单记录（行标识「催」） */
  /**
   * **完成通知没发出去、待人工联系客户**（1130 一·补 B40）。
   *
   * 产研办结后工单系统要给提报人发一条完成通知，通道二选一（有客户域账号走 IM、
   * 否则走客户手机号短信，B28）。**两者都没有**时通知发不出，本单会静默走到超时自动关单 ——
   * 故在工单上置这一枚，列表行出「通」字徽标提示坐席跟进。
   *
   * ⚠️ 与 `hasDunning` / `hasSupplement` **不是一回事**：那两枚是"客户催了 / 客户补充了"，
   * 判据进「催补待回」页签与班组看板；这一枚是"我们没通知到客户"，不进那套口径。
   */
  hasPendingNotice?: boolean;
  hasDunning?: boolean;
  /** 存在补充记录（行标识「补」） */
  hasSupplement?: boolean;
  /**
   * 该次催补之后**已对客联系**（PRD-915 补充与催单 §10.1「已联系」判据）。
   * 系统自动置位，无手动入口；缺省 undefined 视为**未联系**。
   * 它决定「催补待回」是否出列、以及关闭 / 强结是否解锁 —— 与「已知晓」（未读）是两套判据。
   */
  contactedAfterUrge?: boolean;
  /** 客户催单均已联系（false/undefined 且 hasDunning → 列表 Tag 待回强调态） */
  dunningContacted?: boolean;
  /** 客户补充均已联系（false/undefined 且 hasSupplement → 列表 Tag 待回强调态） */
  supplementContacted?: boolean;
  /** 已办：我发起过升级（已转出） */
  myUpgradeAction?: boolean;
  /** 已办：我做过转办 */
  myTransferAction?: boolean;
  /** 已办：我做过委派 */
  myDelegateAction?: boolean;
  /** 已办：我做过关闭工单 */
  myCloseAction?: boolean;
  /** 已办：我做过强结 */
  myForceCloseAction?: boolean;
  /** 历史上我处理过（已办数据域标记） */
  handledByMe?: boolean;
  /** 归属用户分组（本组工单池） */
  groupId?: string;
  /** 路由/技能分组名称（可多选，列表「分组名称」列） */
  groupNames?: string[];
  /** @/抄送 未知晓 */
  mentionUnread?: boolean;
  /** 待审核 · 送审原因（挂起送审 / 强结送审 / 关单送审） */
  reviewReason?: ReviewReason;
  tab: TabKey;
  /** 工单列表：是否已归档 */
  archived?: boolean;
  /**
   * 草稿单（建单弹窗「存草稿」的产物）。
   *
   * 草稿目前落在 `stores/ticketDrafts`、不进 `TICKETS`，所以本字段常态为空；
   * 留着是给**检索侧一个显式判据**（PRD-915 §8 规则 6「草稿不进检索结果」，C5）——
   * 草稿是"还没提交的东西"，不是工单，不该被别人搜出来。
   * 哪天草稿改成落工单表（带 `nodeStatus: '草稿'`），检索侧不用再改一次。
   */
  isDraft?: boolean;
  /** 更新时间（列表默认排序） */
  updatedAt?: string;
  /** 创建时间（排序） */
  createdAt?: string;
  /** 进池时间（未经派单进池的单，池内等待时长从这里起算）；没有取建单时间 */
  poolEnteredAt?: string;
  /** 列表 · 是否已同步产研/飞书 */
  synced?: boolean | '是' | '否';
  /** 列表 · 产研/飞书同步状态 */
  feishuSync?: 'none' | 'failed' | 'synced' | 'feedback' | 'closed';
  /** 列表 · 上次处理人 */
  lastHandler?: string;
  /** 列表 · 上次处理组 */
  lastHandlerGroup?: string;
  /** 列表 · 当前流程节点 */
  flowNode?: FlowNode;
  /** 列表 · 上一流程节点 */
  prevFlowNode?: FlowNode;
  /** 列表 · 升级次数 */
  upgradeCount?: number;
  /** 列表 · 预约时间（展示用） */
  appointmentAt?: string;
  /** 列表 · 风险权重 0–100 */
  riskWeight?: number;
  /** 列表 · 补充信息未处理条数 */
  supplementPendingCount?: number;
  /** 列表 · 补充信息已处理条数 */
  supplementDoneCount?: number;
  /** 本单由哪张单升级而来（升级投诉派生的新单带此值，供「↑升级自」关系回溯） */
  escalatedFromNo?: string;
  /**
   * 本单**已升级为**该单——原单因升级而关闭，业务转到新单。
   * 处理页据此判定「被接管」：整页只读 + 接管横幅（PRD §5.6.3）。
   */
  escalatedToNo?: string;
  /** 投诉渠道字段（升级外投随单落库，处理页带出） */
  complaintPlatforms?: { platform: string; customPlatform?: string; complaintNo: string; complaintContent?: string }[];
  priorFeedback?: string;
  serviceReview?: string;
  complaintReceiveTime?: string;
  /** 本单经「升级外投」升级（内投、外投两个来源都算）：原单落「已升级外投」 */
  escalatedToExternal?: boolean;
  /** 终态原单升级：状态不变，只留指向新单的关联 */
  escalatedLinkNo?: string;
  /**
   * 「刷机单」标识（1013 A1）：刷机单的工单类型是咨询，靠本标识区分。
   * 建单时由刷机服务写入（产品支持刷机 ∧ 问题分类专属类型＝刷机），此后不可修改。
   * 读取一律走 `isFlashTicket(t)`（types/flash.ts），不要再按类型 / 单号 / 标题判断。
   */
  isFlash?: boolean;
  /**
   * 刷机单字段组（仅刷机单有值，见 `isFlash`）：刷机信息 + 自动刷机状态 + 推送记录。
   * 列表与处理页读同一份；写口只有刷机服务 `stores/flash.ts`。
   */
  flash?: TicketFlash;
  /**
   * 「小智工单」标识（1130 小智工单 D1）：小智工单的工单类型是咨询，靠本标识区分。
   * 建单时由小智建单入口写入，此后不可修改。
   * 读取一律走 `isXiaozhiTicket(t)`（types/xiaozhi.ts），不要再按类型 / 单号 / 标题判断。
   */
  isXiaozhi?: boolean;
  /**
   * 小智单字段组（仅小智单有值，见 `isXiaozhi`）：产研流转信息 + 办结结果 + 校代确认状态。
   * 列表与处理页读同一份；写口只有小智服务 `stores/xiaozhi.ts`。
   */
  xiaozhi?: TicketXiaozhi;
  /**
   * 「个册退费」标识（1120 个册退费工单）：个册退费单的工单类型是咨询，靠本标识区分。
   * 读取一律走 `isRefundTicket(t)`（types/refund.ts）。
   */
  isRefund?: boolean;
  /** 个册退费字段组（仅个册退费单有值）：退费信息 + 移动工单 H5 处理值 + 退费记录；写口只有 `stores/refund.ts` */
  refund?: TicketRefund;
}

/** 新建工单弹窗预填（子单 / reopen 场景从原单继承客户/产品/渠道等） */
export interface CreateTicketPrefill {
  /** escalate = 升级投诉 / 升级外投（走建单页，已知字段预填；提交即建新单 + 原单改状态 + 双向关联） */
  mode?: 'normal' | 'child' | 'reopen' | 'escalate';
  /** 升级目标（mode=escalate）：complaint＝升级投诉 / external＝升级外投 */
  escalateTarget?: 'complaint' | 'external';
  parentNo?: string;
  parentTitle?: string;
  descAttachments?: string[];
  customerName?: string;
  customerPhone?: string;
  /** 客户标识：业务类型变更后按它重取档案 */
  customerId?: string;
  /** 客户地区 */
  customerRegion?: string;
  /** 客户地址 */
  customerAddress?: string;
  /** 客户类型（多选） */
  customerTypes?: string[];
  vip?: boolean;
  product?: string;
  /** 产品分类（与产品名成对带入，先落分类再落名称） */
  productCategory?: string;
  sn?: string;
  channel?: Channel;
  /** 列表侧工单类型（旧枚举，兼容 Mock） */
  type?: TicketType;
  /** 新建弹窗表单工单类型（投诉/建议/商机/咨询） */
  formTicketType?: CreateFormTicketType;
  /** 本次建单的工单类型由入口固定（升级投诉 / 刷机单关联投诉建投诉单）：不做刷机单识别，选到刷机问题分类也不切刷机表单 */
  noFlashScene?: boolean;
  /**
   * 本次建单走**小智工单入口**（1130 D1 / D3）：切小智表单，工单类型锁「咨询」、
   * 业务类型锁「教育」、工单来源锁「IM」，并在「小智工单信息」卡上出「升级 TPD」勾选框。
   * 由入口置位，不按产品 / 问题分类识别。
   */
  xiaozhiScene?: boolean;
  /** 由统一建单分流进入；只预填公共信息，不替下游预选工单类型等业务字段。 */
  routedFromUnified?: boolean;
  priority?: Priority;
  /** 投诉类型（建单页独立可选） */
  complaintType?: string;
  /** 投诉一类 */
  complaintL1?: string;
  /** 投诉二类 */
  complaintL2?: string;
  /** 服务投诉分类（仅淘云 · 二类「对人员服务态度不满」时带入） */
  serviceComplaintCategory?: string;
  /** 投诉平台（目标=外投时带入） */
  complaintPlatform?: string;
  /** 外部投诉编号（目标=外投时带入） */
  complaintNo?: string;
  /** 工单来源（不传则由渠道映射推导） */
  ticketSource?: TicketSource;
  businessType?: BusinessType | string;
  businessLine?: string;
  /** 问题分类三级（仅当能落在现有问题树上时才带入） */
  problemL1?: string;
  problemL2?: string;
  problemL3?: string;
  desc?: string;
}

// ---- 配色映射 ----
// 工作台列表：PRIORITY_COLOR、SLA_COLOR、STATUS_COLOR_MAP（状态标签）；
//   类型/客户标签一律中性灰 — 见 PRD-02 §7⑨。
export const TYPE_COLOR: Record<TicketType, string> = {
  投诉: '#EF4444',
  建议: '#10B981',
  商机: '#F59E0B',
  咨询: '#1A6FFF',
};

/** 「刷机」标识色（1013 A1：刷机单类型徽章为「咨询」，旁边另挂「刷机」标识） */
export const FLASH_MARK_COLOR = '#7C3AED';

/** 「小智」标识色（1130 D1：小智单类型徽章为「咨询」，旁边另挂「小智」标识） */
export const XIAOZHI_MARK_COLOR = '#0D9488';

export const SMART_MARK_COLOR: Record<SmartMark, string> = {
  升级: '#EF4444',
  情绪: '#F97316',
  相似: '#1A6FFF',
  知识: '#10B981',
};

export const CUSTOMER_TAG_COLOR: Record<CustomerTag, string> = {
  记者: '#DC2626',
  老师: '#2563EB',
  校长: '#D97706',
  自媒体: '#9333EA',
};

/**
 * 优先级的**业务口径标签**（0803 业务确认）：P0 紧急 / P1 重要 / P2 普通加急 / P3 普通。
 * 单一真源——建单页下拉、班组看板下钻、规则引擎枚举都从这里取，避免各写一份再漂。
 */
export const PRIORITY_LABEL: Record<Priority, string> = {
  P0: '紧急',
  P1: '重要',
  P2: '普通加急',
  P3: '普通',
};

export const PRIORITY_COLOR: Record<Priority, string> = {
  P0: '#EF4444',
  P1: '#F59E0B',
  P2: '#1A6FFF',
  P3: '#9CA3AF',
};


export const SLA_COLOR: Record<SlaState, string> = {
  ok: '#10B981',
  soon: '#F59E0B',
  overdue: '#EF4444',
  paused: '#6B7280',
};

// ---- SLA 两钟归约（PRD §8.2）----

/** 是否已完成首次响应（未显式标注时：未认领 / 待响应 = 未响） */
export function isFirstResponded(t: Ticket): boolean {
  // 个册退费单：整单首响一经记下即算已响（转办 / 调剂 / 驳回回退后 `responded` 复位不重开首响）
  if (isRefundTicket(t) && t.refund?.state.firstRespAt) return true;
  return t.responded ?? (t.nodeStatus !== '未认领' && t.nodeStatus !== '待响应');
}

/** 'HH:MM:SS' / 'HH:MM' → 分钟；非倒计时文本 → null */
function slaTextToMinutes(text: string): number | null {
  const m = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]) + Number(m[3] ?? 0) / 60;
}

const SLA_STATE_RANK: Record<SlaState, number> = { overdue: 0, soon: 1, ok: 2, paused: 3 };

/**
 * SLA 排序键（PRD §8.2②）：每单两只对客钟（整单解决 + 整单首响）**归约取最急**——
 * 已停的钟（达标/未达标/中止）不参与；挂起单保留冻结瞬间的超时/临期/正常组；**终态**排最后。
 * group：0 已超时 / 1 临期 / 2 正常 / 4 终态；minutes：组内距超时分钟升序。
 */
export function slaSortKey(t: Ticket): { group: number; minutes: number } {
  // 刷机单按 SLA 账本的剩余排（D-01）：与列表那一格、处理页页头同一份计算，不再解析快照字符串。
  // 未起算的刷机单与老四类一律落到下方现有实现。
  const led = readSla(t);
  if (led) {
    if (led.status === 'stopped') return { group: 4, minutes: Number.MAX_SAFE_INTEGER };
    // 暂停只冻结读数，不改变紧迫度分组；冻结剩余仍按超时/临期/正常排序。
    const remains = isFirstResponded(t) ? [led.remainMs] : [led.remainMs, led.firstRemainMs];
    const worst = remains
      .map((ms) => ({ state: slaStateOf(ms), minutes: ms / 60_000 }))
      .sort((a, b) => SLA_STATE_RANK[a.state] - SLA_STATE_RANK[b.state] || a.minutes - b.minutes)[0];
    return { group: SLA_STATE_RANK[worst.state], minutes: worst.minutes };
  }
  // 刷机单未计 SLA（一线、未进教育刷机处理组池，1013 A26）：无活跃钟，与终态同组
  if (isFlashTicket(t)) return { group: 4, minutes: Number.MAX_SAFE_INTEGER };
  // 个册退费单无账本读数（建单即起算，仅缺起算时刻的异常数据）：无活跃钟，与终态同组
  if (isRefundTicket(t)) return { group: 4, minutes: Number.MAX_SAFE_INTEGER };
  if (t.slaText === '—') return { group: 4, minutes: Number.MAX_SAFE_INTEGER }; // 终态：无活跃钟
  if (isSlaPaused(t)) {
    // 暂停不改变业务紧迫度：超时/临期/正常分别留在原组，组内使用冻结剩余。
    if (t.slaState === 'overdue' || t.slaMinutes < 0) return { group: 0, minutes: t.slaMinutes };
    if (t.slaState === 'soon') return { group: 1, minutes: t.slaMinutes };
    return { group: 2, minutes: t.slaMinutes };
  }
  // 活跃钟集合：扁平摘要（已响=解决钟 / 未响=首响钟）+ 未响时的解决钟独立字段
  const clocks: { state: SlaState; minutes: number }[] = [
    { state: t.slaState, minutes: t.slaMinutes },
  ];
  if (!isFirstResponded(t) && t.resolveSlaText) {
    const m = slaTextToMinutes(t.resolveSlaText);
    if (m != null) clocks.push({ state: t.resolveSlaState ?? 'ok', minutes: m });
  }
  clocks.sort((a, b) => SLA_STATE_RANK[a.state] - SLA_STATE_RANK[b.state] || a.minutes - b.minutes);
  return { group: SLA_STATE_RANK[clocks[0].state], minutes: clocks[0].minutes };
}

const SLA_PRIORITY_RANK: Record<Priority, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };

/**
 * SLA 紧急度排序（PRD §8.2②）：①状态组（暂停保留冻结时的超时/临期/正常组，关闭置底）
 * ②组内距超时升序 ③优先级 P0→P3 ④创建时间早建在前。
 * 排序作用于筛选后的全量结果集，分页仅为展示切片（跨页全局有序）。
 *
 * 放在类型层（而不是工作台 composable 私有）是为了让**个人门户的「待办 Top5」复用同一函数**：
 * 口径规定门户不自建排序，那门户就不能存在第二份实现，否则两处会各自漂移。
 */
export function slaUrgencyCompare(a: Ticket, b: Ticket): number {
  const ka = slaSortKey(a);
  const kb = slaSortKey(b);
  if (ka.group !== kb.group) return ka.group - kb.group;
  if (ka.minutes !== kb.minutes) return ka.minutes - kb.minutes;
  const p = SLA_PRIORITY_RANK[a.priority] - SLA_PRIORITY_RANK[b.priority];
  if (p !== 0) return p;
  return (a.createdAt ?? '9999').localeCompare(b.createdAt ?? '9999');
}

/** 12% 透明背景（.pen 用 1F = 约 12%） */
export function softBg(hex: string): string {
  return `${hex}1F`;
}

// ---- Tab / Chip 元信息 ----
export interface TabMeta {
  key: WorkbenchTabKey;
  label: string;
  /** 计数徽章激活前的语义色 */
  badge: string;
}
/**
 * 主 Tab（PRD-02 + PRD-915 补充与催单 + 【930】风险报备）：
 * 我的任务 / 已办 / 工单池 / **催补待回** / **风险报备池** / 待审核
 *
 * ⚠️ 不含 `cc`（抄送我的）：抄送单已并入「我的任务」承接
 * （setTab 收到 cc 会改判为 mine，inListView 的「我的」视图同时收 mine 与 cc）。
 * `TabKey` 里保留 cc 供那几处历史分支使用，但它**不是一个 Tab**，
 * 角色配置的 hiddenTabs 里不要再写它 —— 过滤的是这个数组，写了也过滤不到东西。
 *
 * 「风险报备池」紧挨「催补待回」是有意的：两枚都是**本组共有、谁领谁办**的池子，
 * 与前三枚"已经在我名下"的页签分属两段。它只对**客诉专员 + 投诉督导 + 三个管理员 scope**
 * 渲染（基线 ※29「仅客诉专员 + 投诉督导 + 管理员可见」；管理员那三个是 v1.24 的两池兜底，
 * 与 `canClaimRiskReport` 的取值一致），门控走 `config/roles.ts` 的 hiddenTabs，
 * 不在组件里判角色。
 */
export const TABS: TabMeta[] = [
  { key: 'mine', label: '我的任务', badge: '#1A6FFF' },
  { key: 'done', label: '已办', badge: '#9CA3AF' },
  { key: 'pool', label: '工单池', badge: '#06B6D4' },
  // 930 教育刷机单 §9.2：只对一线坐席渲染（门控见 config/roles.ts 的 FLASH_POOL_TAB_ROLES）
  { key: FLASH_POOL_TAB, label: '刷机池', badge: '#7C3AED' },
  { key: 'poolPending', label: '催补待回', badge: '#6366F1' },
  { key: RISK_REPORT_TAB, label: '风险报备池', badge: '#F97316' },
  { key: DELEGATE_POOL_TAB, label: '委派任务池', badge: '#1A6FFF' },
  { key: GROUP_DELEGATE_TAB, label: '本组委派任务', badge: '#1A6FFF' },
  { key: 'review', label: '待审核', badge: '#F59E0B' },
];

/** 本组列表域与催补待回列表域（批量领取 / 结构化筛选 variant 等共用 pool 口径） */
export function isPoolFamily(tab: TabKey): boolean {
  return tab === 'pool' || tab === 'poolPending';
}

/**
 * 工作台主 Tab：支持快捷搜索 + 结构化筛选（与「待领取」同套工具栏）。
 */
export function isWorkbenchSearchTab(tab: TabKey): boolean {
  return tab === 'mine' || tab === 'done' || tab === 'pool' || tab === 'poolPending';
}

export interface ListViewMeta {
  key: ListViewKey;
  label: string;
}
/** 工作台多视图（我的/本组/工单池等）；全量工单列表页不使用，仅筛选器查询 */
export const LIST_VIEWS: ListViewMeta[] = [
  { key: 'all', label: '全部' },
  { key: 'mine', label: '我的' },
  { key: 'team', label: '本组' },
  { key: 'pool', label: '工单池' },
  { key: 'archived', label: '已归档' },
];

/** 工单列表视图范围 */
export function inListView(t: Ticket, view: ListViewKey): boolean {
  if (view === 'archived') return !!t.archived;
  if (t.archived) return false;
  switch (view) {
    case 'all':
      return true;
    case 'mine':
      return t.tab === 'mine' || t.tab === 'cc';
    case 'team':
      return t.tab === 'done' || t.tab === 'review';
    case 'pool':
      return t.tab === 'pool';
    default:
      return true;
  }
}

export interface ChipMeta {
  /** 内置 chip 或已保存筛选器 `sf:{id}` */
  key: ChipKey | string;
  label: string;
  /** hover 说明（如催补待回子筛选的可重叠计数） */
  title?: string;
  /** 临期/超时为 SLA 维度，唯一保留彩色（临期=warn 橙 / 超时=danger 红）；其余为状态分类，中性。见 PRD-02 §7⑨ */
  tone?: 'warn' | 'danger';
}

/** 我的任务 · 子筛选 chips（PRD-02 v1.2 §7②） */
export const MINE_CHIPS: ChipMeta[] = [
  { key: 'all', label: '全部' },
  { key: 'unresponded', label: '待响应' },
  { key: 'processing', label: '处理中' },
  { key: 'appointment', label: '预约' },
  { key: 'myUpgrade', label: '已升级' },
  { key: 'delegate', label: '委派' },
  { key: 'supplement', label: '新补充' },
  { key: 'dunning', label: '被催办' },
  { key: 'returned', label: '被退回' },
  { key: 'suspended', label: '已挂起' },
  { key: 'soon', label: '临期', tone: 'warn' },
  { key: 'overdue', label: '已超时', tone: 'danger' },
];

/** 已办 · 子筛选 chips（PRD-02 v1.2 §7④） */
export const DONE_CHIPS: ChipMeta[] = [
  { key: 'all', label: '全部' },
  { key: 'myUpgrade', label: '已升级' },
  { key: 'transfer', label: '调剂' },
  { key: 'delegate', label: '委派' },
  // 判据是**我做过「关闭工单」这个动作**（myCloseAction），不是按状态筛；
  // 该动作审批通过后落的子状态恰好同名（基线 §1「已关闭」＝友好沟通后关闭）。
  { key: 'closed', label: '已关闭' },
  { key: 'forceClose', label: '强结' },
];

/** @我的工单 · 子筛选 chips（PRD-02 v1.2 §7⑥） */
export const MENTION_CHIPS: ChipMeta[] = [
  { key: 'all', label: '全部' },
  { key: 'unread', label: '未知晓' },
];

/** 待审核 · 子筛选 chips（按送审原因） */
export const REVIEW_CHIPS: ChipMeta[] = [
  { key: 'all', label: '全部' },
  { key: 'suspendReview', label: '挂起送审' },
  { key: 'forceCloseReview', label: '强结送审' },
  { key: 'closeReview', label: '关单送审' },
];

/** 本组 · 催补待回 · 子筛选（PRD-915 补充与催单 §9.3：同一张单两类都有则两处都计） */
export const POOL_PENDING_CHIPS: ChipMeta[] = [
  { key: 'all', label: '全部', title: '本组待联系回话的工单总数' },
  { key: 'dunning', label: '被催办', title: '含仅被催办与「催+补兼有」；与「新补充」可重叠，故不与全部简单相加' },
  { key: 'supplement', label: '新补充', title: '含仅新补充与「催+补兼有」；与「被催办」可重叠，故不与全部简单相加' },
  // 0903 新增（PRD-915 §9.3.1）：按**状态**切的一片，与前两个按**催补类型**切的正交。
  // 收「已升级技术支持」（单落三线组池、归属组已变，靠 inPoolPendingScope 扩域补进来）
  // 与「已升级产研」（处理人仍是二线、本就在域内）—— 二者对二线的意义相同：单推不动，只能等上游回传。
  { key: 'escalated', label: '已升级', title: '已升级技术支持 / 已升级产研：单不在我手上，但客户在催我。能回话、不能办单' },
];

/** @deprecated 使用 REVIEW_CHIPS / chipsForTab */
export const LEGACY_CHIPS = REVIEW_CHIPS;

/** @deprecated 使用 chipsForTab */
export const CHIPS = REVIEW_CHIPS;

/** 本组工单池 · 用户分组（原型 Mock，对齐 BPM 用户分组） */
export interface PoolGroupMeta {
  id: string;
  label: string;
}

export const POOL_GROUPS: PoolGroupMeta[] = [
  { id: 'line1', label: '一线客服组' },
  { id: 'line2', label: '二线技术支持组' },
  { id: 'hardware', label: '硬件缺陷组' },
  // 930 教育刷机单 M15：二线「教育刷机处理组池」。一线刷机池复用 line1（一线客服组），见 types/flash.ts FLASH_POOLS
  { id: 'edu-flash', label: '教育刷机处理组' },
  // 1130 小智工单 D21：一个大组、进池自己领，不按产品 / 优先级细分、不直派到个人
  { id: XIAOZHI_POOL_GROUP_ID, label: XIAOZHI_POOL_GROUP_NAME },
  // 通用「教育」业务处理组（教育支持组）。1120 个册退费单（10-27）：兜底、退费成功 / 部分完成自动下送、
  // 校园经理选「否」下送都进本组工单池，与本组其他待领取工单同池，不单设退费池
  { id: REFUND_POOL_GROUP_ID, label: REFUND_POOL_GROUP_NAME },
  // 【1215】智能派单：入池规则未命中的默认池（综合处理组池，PRD 3.1）
  { id: 'general', label: '综合处理组' },
  // 【1215】三线技术支持组（技术支持池，PRD 9.5 / 12.5）：升级三线进本组池，成员为技术支持
  { id: 'tech', label: '技术支持组' },
];

/**
 * 处理人 → 所属分组（原型 Mock，名册对齐工单数据源的处理人）。
 * 终态「结案后补充」按「最后处理人所在组」判编辑权，见 `handlerGroupOf`。
 */
const HANDLER_GROUP: Record<string, string> = {
  王坐席: 'line2',
  // 二线专员演示账号的登录名（现场动作记它，见 `currentHandlerName`）
  张三: 'line2',
  林坐席: 'line2',
  王组长: 'line2',
  陈坐席: 'hardware',
  // 930 教育刷机单：一线刷机池的一线坐席、教育刷机处理组的二线专员
  刘一线: 'line1',
  许文静: 'edu-flash',
  // 1130 小智工单：小智工单处理组的小智坐席
  谭小智: XIAOZHI_POOL_GROUP_ID,
  // 【1215】三线技术支持组的技术支持
  陈技支: 'tech',
  周技支: 'tech',
};

/** 处理人所在分组；不在名册内返回 undefined（按无权处理，fail-closed） */
export function handlerGroupOf(name?: string | null): PoolGroupMeta | undefined {
  const id = name ? HANDLER_GROUP[name] : undefined;
  return id ? POOL_GROUPS.find((g) => g.id === id) : undefined;
}

/**
 * 当前登录人在现场动作里记的处理人名：一律取登录人姓名，与顶栏一致（F12：领取、下送、重推、保存等同一人一个名字）。
 * 「是不是本人」的判定不直接拿它比，走 `isCurrentHandler`（要认得历史样例里的处理人名）。
 */
export function currentHandlerName(_roleKey: string, userName: string): string {
  return userName;
}

/**
 * 工单上的处理人名是不是当前登录人：只认登录人姓名（【1215】B1：与派单坐席同一身份口径；
 * 种子单里的 `WORKBENCH_HANDLER` 是另一位二线坐席，不再等于当前登录人）。
 */
export function isCurrentHandler(name: string | null | undefined, _roleKey: string, userName: string): boolean {
  if (!name) return false;
  return name === userName;
}

/**
 * 老四类工单落库（领取 / 换主责）记的处理人名：登录人姓名（【1215】B1，与 `currentHandlerName` 同口径）。
 */
export function legacyHandlerName(_roleKey: string, userName: string): string {
  return userName;
}

/* ---- 930 教育刷机单 · 工作台池可见性（§4.2 / §9.2–9.4，M15 / M71 / M72） ---- */

/** 教育刷机处理组的分组 id（与 types/flash.ts `FLASH_POOLS.l2.groupId` 同值） */
const EDU_FLASH_GROUP_ID = 'edu-flash';
/** 一线刷机池复用的分组 id（与 `FLASH_POOLS.l1.groupId` 同值） */
const FLASH_L1_GROUP_ID = 'line1';

/**
 * 「工单池 / 催补待回」里能看到教育刷机处理组的角色：
 * 二线专员、二线班组长（管辖该组）、管理员（沿用基线）。技术支持不涉及刷机单。
 */
const EDU_FLASH_POOL_ROLES = new Set(['agent-l2', 'team-leader', 'system-admin', 'ops-admin', 'tenant-admin']);

/**
 * 「工单池 / 催补待回」里能看到小智工单处理组的角色（1130 D20 / D21）：
 * 小智坐席（本组成员，进池自己领）、二线班组长（管辖该组）、管理员（沿用基线）。
 */
const XIAOZHI_POOL_ROLES = new Set(['xiaozhi-agent', 'team-leader', 'system-admin', 'ops-admin', 'tenant-admin']);

/**
 * 按角色取「工单池 / 催补待回」的可见分组。
 * 四类老工单的分组（一线客服组 / 二线技术支持组 / 硬件缺陷组）维持演示态全给，计数不变；
 * 教育刷机处理组只给 `EDU_FLASH_POOL_ROLES`、小智工单处理组只给 `XIAOZHI_POOL_ROLES`。
 */
export function visiblePoolGroupsFor(roleKey: string): PoolGroupMeta[] {
  return POOL_GROUPS.filter((g) => {
    if (g.id === EDU_FLASH_GROUP_ID) return EDU_FLASH_POOL_ROLES.has(roleKey);
    if (g.id === XIAOZHI_POOL_GROUP_ID) return XIAOZHI_POOL_ROLES.has(roleKey);
    // 教育支持组：二线专员、二线班组长、管理员（同教育刷机处理组）
    if (g.id === REFUND_POOL_GROUP_ID) return EDU_FLASH_POOL_ROLES.has(roleKey);
    return true;
  });
}

/**
 * 某张单在「工单池 / 催补待回」里适用的可见分组：
 * 刷机单去掉一线刷机池（它只在一线坐席的「刷机池」页签里出现，二线专员 / 二线班组长都看不到，M72）。
 */
export function poolGroupIdsForTicket(t: Pick<Ticket, 'isFlash'>, groupIds: string[]): string[] {
  return isFlashTicket(t) ? groupIds.filter((id) => id !== FLASH_L1_GROUP_ID) : groupIds;
}

/** 一线刷机池（未认领）：一线坐席「刷机池」页签的数据域（§9.2） */
export function inFlashL1PoolScope(t: Ticket): boolean {
  return (
    isFlashTicket(t)
    && t.flash?.state.pool === 'l1'
    // 跨组调剂到别组后归属组已改（1014）：不再留在一线刷机池
    && (!t.groupId || t.groupId === FLASH_L1_GROUP_ID)
    && t.nodeStatus === '未认领'
    && t.assignee === null
    && !t.archived
  );
}

/** 「我的任务」加「本人建的刷机单」的角色（一线坐席 §9.4；二线专员 M71，只读） */
const FLASH_MINE_CREATOR_ROLES = new Set(['agent-l1', 'agent-l2']);

/**
 * 刷机单在「我的任务」的数据域：处理人为本人；一线坐席 / 二线专员另含本人建的单。
 * `creatorName` 由调用方按刷机履历取（建单事件的操作人）。
 */
export function inFlashMineScope(t: Ticket, roleKey: string, userName: string, creatorName?: string): boolean {
  if (!isFlashTicket(t) || t.archived || t.isDraft) return false;
  if (t.tab === 'mine' && isCurrentHandler(t.assignee, roleKey, userName)) return true;
  return FLASH_MINE_CREATOR_ROLES.has(roleKey) && isCurrentHandler(creatorName, roleKey, userName);
}

/** 列表「分组名称」列：优先 groupNames，否则按业务线+工单类型推断 */
export function resolveTicketGroupNames(t: Ticket): string[] {
  if (t.groupNames?.length) return t.groupNames;
  // 930 教育刷机单 §4.2：刷机单的分组取本单归属刷机池的组名，不按「业务线＋工单类型」兜底；
  // 未进池的单（首推「自动刷机中」、自动刷机成功直进「调研中」）归一线刷机池＝一线客服组。
  if (isFlashTicket(t)) {
    return [FLASH_POOLS[t.flash?.state.pool ?? 'l1'].groupName];
  }
  // 个册退费单（1120 附录 C）：外部处理人名下与「系统退费中」不计入任何班组，不按业务线兜底
  if (isRefundTicket(t)) return [];
  const names: string[] = [];
  const biz = t.businessType?.trim();
  if (biz) {
    const typeSuffix: Record<TicketType, string> = {
      咨询: '咨询',
      投诉: '投诉',
      建议: '建议',
      商机: '商机',
    };
    names.push(`${biz}${typeSuffix[t.type] ?? t.type}`);
  }
  if (isEscalatedStatus(t.nodeStatus) || t.smartMarks?.includes('升级')) {
    if (!names.includes('技术支持')) names.push('技术支持');
  }
  return names;
}

export type PoolGroupFilterKey = 'all' | string;

export function chipsForTab(tab: TabKey): ChipMeta[] {
  if (tab === 'mine') return MINE_CHIPS;
  if (tab === 'done') return DONE_CHIPS;
  if (tab === 'pool') return [];
  if (tab === 'poolPending') return POOL_PENDING_CHIPS;
  if (tab === 'cc') return MENTION_CHIPS;
  if (tab === 'review') return REVIEW_CHIPS;
  return [];
}

/** 我的任务数据域：当前处理人=我 且未归档 */
export function inMineTaskScope(t: Ticket, handler = WORKBENCH_HANDLER): boolean {
  return t.tab === 'mine' && t.assignee === handler && !t.archived;
}

/**
 * 「催补待回」父域（PRD-915 补充与催单 §9.3）：
 *   本组可见 ∧ **未结案** ∧ 有**客户侧**催补 ∧ **未联系**
 *
 * 三条要点：
 * 1. **只数客户侧** —— 我方在处理表单「处理记录」区写、靠「保存」落库的留痕
 *    不置 hasDunning / hasSupplement，进不来。
 * 2. **出列判据是"已联系"，不是"已读"** —— 坐席点开看过不算，必须有该次催补之后的联系记录。
 *    列表侧没有逐条记录，用 `dunningUnread / supplementUnread` 之外的
 *    `contactedAfterUrge` 标记；缺省（undefined）视为**未联系**（更安全：宁可多留一行）。
 * 3. **工单维度去重** —— 同一张单被催 3 次也只出 1 行（本函数按单判，天然去重）。
 *
 * ⚠️ 与「我的任务·被催办 / 新补充」chip 不是一套：那个是**我名下** + **知晓**判据。
 */
export function inPoolPendingScope(t: Ticket, visibleGroupIds?: string[]): boolean {
  if (t.archived) return false;
  if (isTicketClosed(t.nodeStatus)) return false;
  if (!t.hasDunning && !t.hasSupplement) return false;
  if (t.contactedAfterUrge) return false;
  // 本组可见：本组池内的单（无处理人）与本组成员名下的单都算「本组」。
  // **fail-closed**：给了可见分组就必须命中；没给（undefined / 空数组）也不放行 —— 数据范围
  // 未配置时应当看不到，不是全看到。单缺 groupId 时同样不放行，与 inGroupPoolScope() 的
  // 演示态兜底不同：那个 Tab 靠它显示 3 张缺组的 mock 单，这个 Tab 不依赖。
  // 本组分支：**fail-closed** —— 没给可见分组、或单缺 groupId，一律不放行。
  const inMyGroup = !!visibleGroupIds?.length && !!t.groupId && visibleGroupIds.includes(t.groupId);
  // 0903 扩域（PRD-915 §9.3.1）：升级到三线后单落三线组池、归属组已变，本组分支取不到它；
  // 但按基线 ※19「主责不转移」，催补会抄送主责二线 —— 收到通知却找不到单，就是这条要补的断点。
  // 只补「已升级技术支持」：已升级产研的单处理人仍是二线（※14a），本组分支已经能取到。
  const isMyEscalatedOut = !!t.upgradedByMe && t.nodeStatus === '已升级技术支持';
  if (!inMyGroup && !isMyEscalatedOut) return false;
  return true;
}

/**
 * 终态判定（催补待回只收未结案的单）。
 * 终态集＝基线 §1 里状态分组为「终态」的**十个**子状态：
 * 已结案 / 已关闭 / 已强结 / 已升级投诉 / 已升级外投 /
 * 已转咨询 / 已转建议 / 已转商机 / 已取消 / 直接结案。
 */
export function isTicketClosed(status: TicketStatus): boolean {
  return STATUS_GROUP[status] === '终态';
}

/**
 * 钟已停、`nodeStatus` 却还停在在办态的单（工单数据源的已知问题），按它做过的动作
 * 反推该落哪个**终态子状态**。判据顺序即业务优先级。
 *
 * 兜底给「已结案」而不是「直接结案」——基线「结案方式」小节把「直接结案」限定为
 * 建单即结案、从未进流程的单；这里的单都跑过流程，属正常流程。
 *
 * 单一实现：处理页详情与客户洞察履历都用它，别各自反推一遍，否则两处会漂。
 */
export function resolveStoppedClockStatus(t: Ticket): TicketStatus {
  // 因升级投诉而关闭：原单落升阶终态。**哪一跳看原单自己是不是外投**（基线 §1）——
  // 内投单再升一级只能升外投（第二跳），非投诉单升上来的是第一跳。
  if (t.escalatedToNo) return t.escalatedToExternal || t.ticketSource === '外投渠道' ? '已升级外投' : '已升级投诉';
  if (t.myForceCloseAction) return '已强结';
  // 「关闭工单」审批通过 → 「已关闭」（基线 §1 该行）
  if (t.myCloseAction) return '已关闭';
  return isDirectClosure(t.closureMode) ? '直接结案' : '已结案';
}

/**
 * 工单操作页**头部整排按钮**的角色门控 —— 取自基线「动作 × 角色 × 工单类型」表。
 *
 * 一次给全五枚，别一枚一枚判：之前只补了催补两枚，结果
 * 「取消工单」在二线视角照样出现（它是**一线专属**）、「新建补充」又漏给了二线。
 *
 * 判据只认 `roleKey`。此前一线额外传一个 `isFrontline` 布尔，值取自工单上的
 * `frontlineDemo` 假字段——那让带该标记的单对**所有角色**都走一线分支，
 * 门控形同虚设。一线已有 RoleKey `agent-l1`，参数随之去掉（2026-08-19）。
 *
 * 🔴 **`isXiaozhiTicket` 是单维，不是角色维**（1130，PRD §5.1 / §9）：
 * 「小智单上不出升级投诉」说的是**这张单**，不是「小智坐席这个人」。原先这里只有
 * `roleKey === 'xiaozhi-agent'` 一个判据，于是**二线班组长 / 客诉专员 / 投诉督导 / 管理员
 * 打开小智单时，页头照出「升级投诉」** —— 角色维挡的是小智坐席自己，谁都挡不住别人。
 * 对照正解在同一个文件外的 `resolveRiskControlForm(roleKey, type, isXiaozhi)`：它拿的是
 * `isXiaozhiTicket(d.value)`，单维。本函数照它补上第二个参数。
 */
export function headerActionsByRole(roleKey: string, isXiaozhiTicket = false): {
  escalateComplaint: boolean;
  linkAftersale: boolean;
  supplement: boolean;
  dunning: boolean;
  cancelTicket: boolean;
} {
  // 取值逐格对齐基线 §4（v1.17，R13 B 组 12 格已全部采纳 0830）：
  //   升级投诉 = 一线 + 二线专员 + 二线班组长 + 客诉专员 + 投诉督导 + 管理员
  //   新建补充 = 上面这组 + 技术支持（※21a 2026-08-26 放开）
  //   关联售后 = 升级投诉那组**去掉一线**、加上技术支持（※12a：建不建售后单由二线判断，一线转二线后由二线关联）
  //   催单 / 取消工单 = 一线坐席 + 小智坐席（1130 D20a，基线原写「一线坐席唯一」）
  // 工单运营与质检两行全部不展示（前者不办单，后者纯只读）。
  // 技术支持的升级投诉格 0923 按《工单动作矩阵》§G4.4 收回；关联售后格 1025 按需求分析表恢复为可用。
  const canWorkTicket = !['ops-monitor', 'qa'].includes(roleKey);
  const isL1 = roleKey === 'agent-l1';
  const isTechSupport = roleKey === 'tech-support';
  /**
   * 小智坐席（1130 D20）：一线的**催单 / 取消 / 新建补充**三枚给上 —— 这三枚是**角色维**，
   * 判的就是「谁在看」，故用 `isXiaozhiRole`。
   */
  const isXiaozhiRole = roleKey === 'xiaozhi-agent';
  return {
    /**
     * 页头这一格的**位置**（标签由处理页的 `linkComplaint` 决定：带标识的单上是「关联投诉」、
     * 其余是「升级投诉」，见 `OpHeader.vue`）。
     *
     * 🔴 **小智单 2026-10-26 起放开**（用户原话「小智工单和刷机单一样，都只有关联投诉」）：
     * 本格给上，但小智单走的是**关联投诉**那一支（弱关联、不关原单、不落终态），
     * **「升级投诉」在小智单上仍然不出** —— 原 D19「投诉单与小智工单不做关联」被推翻，
     * X4 的机制理由（升级投诉会把小智单关掉、使其不能自己结案）仍然成立，故只换这一支。
     * ⏮️ 原先这里是 `&& !isXiaozhiTicket`，整枚都不出。
     */
    escalateComplaint: canWorkTicket && !isTechSupport,
    /**
     * 关联售后。真正的判据是**类型限制** —— 基线 §4「关联售后」行的类型集 ＝「投」，
     * 小智单是**咨询**单，这一格本就不出现；D18「不涉及转售后」说的是底栏那枚「转售后」
     * （已在 `XIAOZHI_ACTION_KEYS` 里不登记），两者别混。
     * 单维那一道照 §5.1 补上；**角色维那一道同时留着**，因为基线从未给过小智坐席
     * 在通用投诉单上的这一格取值，去掉它等于替基线下一个没人拍过的结论。
     * 投诉单上一线另按阶层置灰（※8），那是类型门控、不在本函数。
     * （基线 §4 行 320；1025 需求分析表角色表「技术支持 ✅ 关联售后」，
     * 与转售后的「技术支持不展示」分开取值）
     */
    linkAftersale: canWorkTicket && !isL1 && !isXiaozhiRole && !isXiaozhiTicket,
    supplement: canWorkTicket,
    // 催单 / 取消工单：基线原写「一线坐席唯一」，1130 D20a 起改为「一线坐席 + 小智坐席」
    dunning: isL1 || isXiaozhiRole,
    cancelTicket: isL1 || isXiaozhiRole,
  };
}

/**
 * 风险报备池里**能不能动手**（领取 / 评估 / 释放）—— 判据只认 `roleKey`，与 `headerActionsByRole` 同形。
 *
 * 可执行领取 / 评估 / 释放的角色 ＝ **客诉专员 + 三类管理员兜底**（与风险监控页风险工单池同口径）。
 * ① 报备单的评估结论由**客诉专员**给出（《【930】》§5.4，评估二选一）；
 * ② **投诉督导已去权**（业务第三轮拍板）：页签可见、只看数据，行内动作列整列为「—」。
 *
 * ⚠️ **本函数同时决定报备池行内动作露不露出来**：返回 false 的角色（投诉督导）整列为「—」，
 * 待领取行也不出「领取」按钮（与 A 线风险工单池的 `canClaim` 同形，不是露出来再点一下拦截）。
 * 页签**看不看得见**不由本函数管，那是 `config/roles.ts` 的 hiddenTabs。
 */
/** 与风险监控页「风险工单池」领取权同口径：客诉专员 + 管理员兜底 */
const REPORT_POOL_ACT_ROLES = new Set([
  'complaint-handler',
  'system-admin',
  'ops-admin',
  'tenant-admin',
]);

export function canClaimRiskReport(roleKey: string): boolean {
  return REPORT_POOL_ACT_ROLES.has(roleKey);
}

/**
 * 能不能释放**别人承办**的那一条（《【930】》§5.5 ②的**管理员兜底**那一路）。
 *
 * 释放的常规口子是**承办人本人**；管理员另可释放**任意已领取条目** ——
 * 与其在两个池上与客诉专员同权一致（基线 v1.24 ※29）。少了这一路，
 * 承办人休假 / 离岗时他名下那条就**锁死在池子里**：谁也领不走、谁也退不回，
 * 而这条队列卡的正是投诉立项。
 *
 * ⚠️ **它不是「客诉专员的超集」**：客诉专员只能退自己的那条，故这里**只有三类管理员**，
 * 不是 `REPORT_POOL_ACT_ROLES` 减去谁。投诉督导本轮已去权，两个集合都不含它。
 */
const REPORT_POOL_ADMIN_ROLES = new Set(['system-admin', 'ops-admin', 'tenant-admin']);

export function canReleaseAnyRiskReport(roleKey: string): boolean {
  return REPORT_POOL_ADMIN_ROLES.has(roleKey);
}

/**
 * 催补两枚按钮在该状态下的可用性（PRD-915 补充与催单 §4.2 全状态表的收口）。
 * 角色门控与本函数**同时生效**，任一不通过即不展示。
 *
 * 三类（依据基线 §1 状态拆细后逐个子状态铺开）：
 * - 全给：非终态且非已转出（未认领 / 待响应 / 处理中 / 已退回 / 调研中 / 审核中4态 /
 *   已挂起 / 已升级技术支持 / 已升级产研 / 已委派 / 自动刷机中）
 *   —— 「自动刷机中」催补可做、不拉回（930 M9），见 pullbackOnCsEvent
 * - 只给补充：**8 个终态**（已结案 / 已关闭 / 已强结 / 已转咨询 / 已转建议 / 已转商机 /
 *   已升级投诉 / 已升级外投）—— 客户催的是已收口的事，没有承接对象；
 *   转单与升阶两态的补充跳子单（基线 ※23）
 * - 都不给：**草稿**（只有新建相关操作）、**已转出**（客服侧冻结，去售后系统）、
 *           **直接结案**（建单即结案的一次性单，没有接着办的余地，基线 ※25）、
 *           **已取消**（业务中止）
 */
const CS_ENTRY_NONE: TicketStatus[] = ['草稿', '已转出', '直接结案', '已取消'];
const CS_ENTRY_SUPPLEMENT_ONLY: TicketStatus[] = [
  '已结案', '已关闭', '已强结',
  '已转咨询', '已转建议', '已转商机',
  '已升级投诉', '已升级外投',
];

export function csEntryAvailability(status: TicketStatus): {
  supplement: boolean;
  dunning: boolean;
} {
  if (CS_ENTRY_NONE.includes(status)) {
    return { supplement: false, dunning: false };
  }
  if (CS_ENTRY_SUPPLEMENT_ONLY.includes(status)) {
    return { supplement: true, dunning: false };
  }
  return { supplement: true, dunning: true };
}

/**
 * 收到客户催补时是否要**拉回处理节点**，以及拉回后落到哪（PRD-915 补充与催单 §7.2、基线 ※20）。
 * 返回 null = 不拉回。
 *
 * 拉回 ＝ 系统替坐席执行一次「撤回」：客户补了新信息或催了单，原来那次下送 / 申请的
 * 前提已经变了，不该继续跑。
 * **两个已升级态 / 已委派 / 已转出不拉回** —— 调研回访是系统服务、撤回没代价；三线是人、正在
 * 查问题，拉回等于让人白干；已转出的单根本不在客服侧。
 * **自动刷机中也不拉回**（930 教育刷机单 M9，参照已升级产研）：推送已发出、不可撤回，
 * 催补通知按基线 ※19 落给归属组，回传结果出来后由系统按规则落点。
 */
export function pullbackOnCsEvent(status: TicketStatus): { to: TicketStatus; why: string } | null {
  if (status === '调研中') return { to: '处理中', why: '因客户催补，自动撤回本次下送' };
  if (['申请挂起中', '申请关闭中', '申请强结中', '业务动作审核中'].includes(status)) {
    return { to: '处理中', why: '因客户催补，自动撤回本次申请' };
  }
  if (status === '已挂起') return { to: '处理中', why: '因客户催补，自动解除挂起' };
  return null;
}

/**
 * 本组工单池数据域：待领取/未分配 且归属可见分组。
 *
 * **数据范围一律 fail-closed**：没给可见分组就是看不到，不是全看到。
 * 角色管理里新建角色默认无任何权限，这里放开等于"没配数据范围＝全租户可见"。
 *
 * ⚠️ 单缺 `groupId` 时仍返回 true，是**演示态的有意兜底**：mock 里有 3 张池内单
 * （IFLYSJ-20260609-00004 / 66248 / 66510）没有归属组，收紧会让它们从「本组 · 待领取」
 * 静默消失。正确的修法在数据侧 —— 池内单必须有归属组才能被领取。接真实数据前
 * 把这一行也改成 `return false`。
 */
export function inGroupPoolScope(t: Ticket, visibleGroupIds?: string[]): boolean {
  if (t.archived) return false;
  /**
   * 🔴 **唯一的"有处理人也进池"例外：小智直通产研留下的那条记录**（1130 PRD §2.3）。
   *
   * 勾了「升级 TPD」的单落池留记录后由系统自动流转，处理人＝系统（一·补 B2 / B27）。
   * 那条记录本来就是给组里看的，不进池子就两个页签都看不见；但它**不是待领任务**。
   * 判据收在 `isXiaozhiPooledRecord()` 里（只认「小智单 ∧ 已升级产研 ∧ 处理人＝系统」
   * 这一种形态），**不放宽下面那条 `assignee !== null`** —— 那条是"池内单谁看得到谁就能领"
   * 的根基，松了会让任何有处理人的单漏进别人的池子。领取侧不受影响：`canAutoClaim`
   * 与底栏 `xiaozhiClaimable` 都要求「未认领」，判不中它。
   */
  if (t.tab !== 'pool' || (t.assignee !== null && !isXiaozhiPooledRecord(t))) return false;
  // ⚠️ **全库仅剩的一处 fail-open，只为演示态存在**：mock 里有 3 张没有 groupId 的池内单，
  // 靠这一行才显示得出来。**真实环境必须把它改成 `return false`** ——
  // 缺组的单落进任何人的组池视图都是越权，而池内单是"谁看得到谁就能领"。
  // 姊妹函数 inPoolPendingScope() 已是 fail-closed，两者不一致是有意的，别照着这里改那边。
  if (!t.groupId) return true;
  // 数据范围未配置（undefined / 空数组）时不放行 —— 没配范围应当看不到，不是全看到。
  if (!visibleGroupIds || visibleGroupIds.length === 0) return false;
  return visibleGroupIds.includes(t.groupId);
}

export function matchPoolGroup(t: Ticket, group: PoolGroupFilterKey): boolean {
  if (group === 'all') return true;
  return t.groupId === group;
}

/**
 * 是否进**检索结果**（查询中心 · 查工单）。
 *
 * 两条排除（PRD-915 §3.6 E16 + §8 规则 6）：
 * - **已归档**：`archived` 的单不进结果（E16）；
 * - **草稿**：还没提交的东西不是工单，不该被别人搜出来（C5）。判两处——
 *   显式的 `isDraft` 标记，以及落库子状态「草稿」，哪个先落地都拦得住。
 *
 * 与工作台的 `inMineTaskScope` / `inGroupPoolScope` 是**两套数据域**，别互相复用：
 * 查工单是**全租户**、工作台是**本人 + 本组池**（PRD-915 §3.3，C3）。
 */
export function isSearchableTicket(t: Ticket): boolean {
  return !t.archived && !t.isDraft && t.nodeStatus !== '草稿';
}

/** @我的工单数据域：抄送/@ 列表包含我 */
export function inMentionScope(t: Ticket): boolean {
  return t.tab === 'cc' && !t.archived;
}

export function isMentionUnread(t: Ticket): boolean {
  return t.mentionUnread !== false;
}

/** 已办数据域：当前处理人≠我 且历史上我处理过 且未归档 */
export function inDoneScope(t: Ticket, handler = WORKBENCH_HANDLER): boolean {
  return (
    t.tab === 'done'
    && t.assignee !== handler
    && t.assignee !== null
    && !t.archived
    && t.handledByMe !== false
  );
}

/** 本组工单池 · 行内动作（PRD-02 v1.2：领取） */
/**
 * 「指派」权（动作矩阵 §G4.5 d）：**班组长 / 租户运营 / 租户管理员**可跳过领取，
 * 把池中「待受理」单直接指定给人。0830 新增的**投诉督导**同权（基线 §4 ※28
 * 三行分家：工单管控不展示、审批可用、**指派可用**；roles.ts ⑦ 亦按此写）。
 *
 * 工单运营（`ops-monitor`）也有指派权，但它**没有工单工作台菜单**，入口在班组看板，
 * 故不进本集合 —— 这里管的只是工作台列表那一颗按钮。
 */
const TICKET_ASSIGN_ROLES = new Set([
  'team-leader',
  'complaint-supervisor',
  'system-admin',
  'ops-admin',
  'tenant-admin',
]);

export function canAssignTicket(roleKey?: string): boolean {
  return TICKET_ASSIGN_ROLES.has(roleKey ?? '');
}

/**
 * 查询中心列表的「调剂」权。
 *
 * **工单运营**（`ops-monitor`）没有工单工作台菜单，查询中心是它唯一能碰到工单的地方；
 * 它的职责本就是"不办单，只调剂 / 指派"（roles.ts ⑥），入口不给等于职责落不了地。
 * **投诉督导**同给（roles.ts ⑦：审批 + 指派 + 盯态势，换处理人不动工单内容）。
 *
 * 其余角色在查询中心整列不出 —— 查询中心是查询视图，动作列只为这两个"只调剂不办单"
 * 的角色而开；办单角色的调剂入口在工作台「我的任务」行内与处理页底栏，不在这里重复一份。
 */
const QUERY_CENTER_TRANSFER_ROLES = new Set([
  'ops-monitor',
  'complaint-supervisor',
]);

export function canTransferInQueryCenter(roleKey?: string): boolean {
  return QUERY_CENTER_TRANSFER_ROLES.has(roleKey ?? '');
}

/**
 * 查询中心「调剂」的状态口径【定 · 2026-09-23】：**在办单全给，只排除终态**。
 *
 * 这是**调度视角**，与工单处理页底栏那套按子状态逐格开合的门控（§G4.4 状态×动作表
 * 「调剂」列）不同口径：工单运营 / 投诉督导在查询中心做的是人力调配，
 * 挂起中、调研中、审批中的单同样可能因人员变动要换人，逐格锁反而调不动。
 *
 * 排除项只有两类：
 * - **终态**（10 个子状态，见 `STATUS_GROUP`）：单已收口，换处理人无意义；
 * - **草稿**：尚未提交，不进查询中心列表。
 */
export function canTransferTicket(t: Ticket): boolean {
  if (t.archived) return false;
  if (t.nodeStatus === '草稿') return false;
  return STATUS_GROUP[t.nodeStatus] !== '终态';
}

/**
 * 已转出：非诉单（咨询 / 建议 / 商机）转售后后等待售后回传；售后关单或转回客服后即不再是已转出。
 * 已转出的单**不支持调剂**——各列表调剂入口（查询中心行内、我的任务行内、催补待回行内、批量调剂）
 * 一律**置灰 + 悬停提示**，不隐藏。判据只读子状态，不动 `canTransferTicket` 的出不出语义。
 */
export function isTransferredOut(t: Pick<Ticket, 'nodeStatus'>): boolean {
  return t.nodeStatus === '已转出';
}

/** 已转出单行内「调剂」置灰的悬停提示 */
export const TRANSFERRED_OUT_TRANSFER_TIP = '工单已转出，不支持调剂';
/** 批量「调剂」：所选含已转出单时置灰的悬停提示 */
export const TRANSFERRED_OUT_BATCH_TRANSFER_TIP = '所选工单含已转出工单，不支持调剂';

/**
 * 置灰动作悬停提示的浮层样式：与首页 KPI「?」提示同款暖黄（`MetricTipIcon`）。
 * 用法：`<a-tooltip :color="DISABLED_TIP_COLOR" :overlay-style="DISABLED_TIP_OVERLAY_STYLE"
 * :overlay-inner-style="DISABLED_TIP_OVERLAY_INNER_STYLE">`；`color` 同时决定箭头颜色。
 * 外层 maxWidth 必须一并放宽，antd 的 .ant-tooltip 默认 250px。
 */
export const DISABLED_TIP_COLOR = '#fffbeb';
export const DISABLED_TIP_OVERLAY_STYLE = { maxWidth: '340px' };
export const DISABLED_TIP_OVERLAY_INNER_STYLE = {
  maxWidth: '340px',
  color: '#713f12',
  fontSize: '12px',
  lineHeight: '1.6',
  padding: '10px 12px',
};

/** 列表行内动作描述：`disabled` 时置灰、点击不派发，`tip` 为悬停提示 */
export interface RowActionDesc {
  label: string;
  primary?: boolean;
  disabled?: boolean;
  tip?: string;
}

/**
 * 查询中心 · 行内动作。整列由 `canTransferInQueryCenter` 决定出不出，
 * 逐行再按状态判可用性；不可用的行返回空数组（该格显示为空，不出一颗点不动的按钮）。
 * 已转出的单「调剂」照出但置灰，悬停提示 `TRANSFERRED_OUT_TRANSFER_TIP`。
 */
export function queryCenterRowActions(
  t: Ticket,
  roleKey?: string,
): RowActionDesc[] {
  if (!canTransferInQueryCenter(roleKey)) return [];
  if (!canTransferTicket(t)) return [];
  if (isFlashTicket(t)) return flashQueryCenterRowActions(t, roleKey);
  // 个册退费单「系统退费中」：同一时间只有一笔在途退费，调剂置灰（1120 PRD §5.4）
  if (isRefundTicket(t) && t.nodeStatus === REFUND_STATUS_SYSTEM) {
    return [{ label: '调剂', primary: true, disabled: true, tip: REFUND_TIP.inProgress }];
  }
  // 查询中心行内只有「调剂」、没有「指派」（1021）：池内未认领单与已有处理人的单一律「调剂」
  if (isTransferredOut(t)) {
    return [{ label: '调剂', primary: true, disabled: true, tip: TRANSFERRED_OUT_TRANSFER_TIP }];
  }
  return [{ label: '调剂', primary: true }];
}

/**
 * 查询中心 · 刷机单行内动作（1130 PRD §4.2 / §9.4）：只给工单运营。
 * 查询中心只有「调剂」、没有「指派」（1021）：
 * - 池内未认领单（一线刷机池 / 教育刷机处理组池）：「调剂」；
 * - 已有处理人的单：「调剂」；自动刷机中置灰，已转出置灰；
 * - 无处理人且不在池内（首推自动刷机中、首推成功直进调研中）：不出。
 */
function flashQueryCenterRowActions(t: Ticket, roleKey?: string): RowActionDesc[] {
  if (roleKey !== 'ops-monitor') return [];
  if (t.assignee === null || t.assignee === undefined) {
    if (t.nodeStatus !== '未认领') return [];
    return [{ label: '调剂', primary: true }];
  }
  if (t.nodeStatus === '自动刷机中') {
    return [{ label: '调剂', primary: true, disabled: true, tip: FLASH_TIP_AUTO_FLASHING }];
  }
  if (isTransferredOut(t)) {
    return [{ label: '调剂', primary: true, disabled: true, tip: TRANSFERRED_OUT_TRANSFER_TIP }];
  }
  return [{ label: '调剂', primary: true }];
}

/**
 * 工单池 · 行内动作。
 *
 * 「指派」位置在**工作台列表行、不在处理页底栏**（动作矩阵 §G4.5 d 明写）——
 * 待受理单处理页是只读的，底栏放不下这颗按钮。
 * 不传 `roleKey` 时行为逐字不变（只出「领取」），老调用点无需改。
 */
export function poolRowActions(roleKey?: string): { label: string; primary?: boolean }[] {
  const acts: { label: string; primary?: boolean }[] = [{ label: '领取', primary: true }];
  if (canAssignTicket(roleKey)) acts.push({ label: '指派' });
  return acts;
}

/** @我的工单 · 行内动作（PRD-02 v1.2：仅双击进详情） */
export function mentionRowActions(): { label: string; primary?: boolean }[] {
  return [];
}

/** 已办 · 行内动作（PRD-02 v1.2：仅双击进详情，无行内按钮） */
export function doneRowActions(): { label: string; primary?: boolean }[] {
  return [];
}

/**
 * 我的任务 · 行内动作（PRD-02 v1.2：转办 / 退回）。
 * 传入工单且其已转出时，「调剂」置灰并带悬停提示；不传时行为不变。
 */
export function mineRowActions(t?: Pick<Ticket, 'nodeStatus'>): RowActionDesc[] {
  return [
    t && isTransferredOut(t)
      ? { label: '调剂', primary: true, disabled: true, tip: TRANSFERRED_OUT_TRANSFER_TIP }
      : { label: '调剂', primary: true },
    { label: '退回' },
  ];
}

/** 行内动作：按基线状态 + Tab 推导（PRD-02 §7⑥） */
export function rowActions(t: Ticket): { label: string; primary?: boolean }[] {
  if (t.tab === 'pool') return poolRowActions();
  switch (t.nodeStatus) {
    case '未认领':
      return [{ label: '受理', primary: true }, { label: '调剂' }];
    case '待响应':
    case '处理中':
    case '已退回':
      return [{ label: '处理', primary: true }, { label: '调剂' }, { label: '挂起' }];
    // 「退回」是三线技术支持专属（基线 §1 ※14b：已升级产研不展示退回）
    case '已升级技术支持':
      return [{ label: '处理', primary: true }, { label: '退回' }];
    case '已升级产研':
      return [{ label: '处理', primary: true }, { label: '详情' }];
    case '已挂起':
      return [{ label: '恢复', primary: true }, { label: '详情' }];
    case '申请挂起中':
    case '申请关闭中':
    case '申请强结中':
    case '业务动作审核中':
      return [{ label: '审核', primary: true }, { label: '详情' }];
    default:
      return [{ label: '详情', primary: true }];
  }
}

/**
 * 「临期 / 已超时」chip 判据（930 教育刷机单 PRD §4.3 同源清单④，D-10 / R156）。
 *
 * 工作台「我的任务」与查询中心那两枚 chip 共用这一处，别再各写一份。
 *
 * 刷机单取 SLA 账本：`slaSortKey` 的刷机分支已按「本单在计钟中最紧急的那一口」归约出
 * 状态组（0 已超时 / 1 临期 / 2 正常 / 3 停钟 / 4 终态），此处直接复用它算出来的组，
 * 不另写一套 —— 列表 SLA 列、紧急度排序与这两枚 chip 因此永远给同一个结论。
 * 停钟（3）、终态（4）与未起算（无账本读数）既不算临期也不算已超时。
 *
 * 老四类一字不动，继续读工单行上的 `slaState`。
 */
export function matchSlaChip(t: Ticket, key: 'soon' | 'overdue'): boolean {
  if (t.slaAnomaly) return false;
  if (isFlashTicket(t) || isRefundTicket(t)) {
    if (!readSla(t)) return false;
    return slaSortKey(t).group === (key === 'overdue' ? 0 : 1);
  }
  return t.slaState === key;
}

/**
 * SLA 结构化筛选（查询中心筛选条「SLA」项，多选＝或关系）。
 *
 * 与 `matchSlaChip` 的区别：chip 只看「最急钟」的扁平结论，这里把**两只钟拆开**判 ——
 * 首响钟与解决钟各自出状态，一张单可同时命中「首响超时」与「解决临期」。
 *
 * 作用域：**只管在办且钟在走的单**。挂起（含自动刷机中）与终态单
 * 钟已停表，不落任何一个值 —— 它们从状态筛选去找，不占 SLA 的口径。
 *
 * 「首响超时」取**超过就算**：现在还欠着首响且已超的、以及已经响了但响的时候就超了的
 * （`firstRespBreached`），两批都命中。
 */
export type SlaFilterKey = 'ok' | 'firstSoon' | 'firstOverdue' | 'solveSoon' | 'solveOverdue';

export const SLA_FILTER_OPTIONS: { value: SlaFilterKey; label: string }[] = [
  { value: 'ok', label: '正常' },
  { value: 'firstSoon', label: '首响临期' },
  { value: 'firstOverdue', label: '首响超时' },
  { value: 'solveSoon', label: '解决临期' },
  { value: 'solveOverdue', label: '解决超时' },
];

interface TicketSlaClocks {
  /** 钟已停：挂起 / 终态 —— 不落任何筛选值 */
  stopped: boolean;
  /** 首响钟状态；null = 首响钟已停表（已首响） */
  first: SlaState | null;
  /** 解决钟状态；null = 无活跃解决钟读数 */
  solve: SlaState | null;
  /** 首响终态未达标（超时后才响） */
  firstBreached: boolean;
}

const STOPPED_CLOCKS: TicketSlaClocks = { stopped: true, first: null, solve: null, firstBreached: false };

/** 把一张单拆成两只钟的当前状态（刷机单读 SLA 账本，老四类读工单行上的扁平字段） */
function ticketSlaClocks(t: Ticket): TicketSlaClocks {
  if (t.slaAnomaly) return STOPPED_CLOCKS;
  const responded = isFirstResponded(t);
  const firstBreached = !!t.firstRespBreached;

  const led = readSla(t);
  if (led) {
    if (led.status !== 'running') return STOPPED_CLOCKS;
    return {
      stopped: false,
      first: responded ? null : slaStateOf(led.firstRemainMs),
      solve: slaStateOf(led.remainMs),
      firstBreached,
    };
  }
  // 刷机单未计 SLA（一线、未进教育刷机处理组池，1013 A26）：无钟，不落任何筛选值
  if (isFlashTicket(t)) return STOPPED_CLOCKS;
  if (isRefundTicket(t)) return STOPPED_CLOCKS;

  if (t.slaText === '—' || isSlaPaused(t)) return STOPPED_CLOCKS;

  // 扁平字段的两钟约定（见 Ticket.resolveSlaText 注释）：
  // 未首响时 slaState = 首响钟、resolveSlaState = 解决钟；已首响后首响钟停表、slaState 即解决钟。
  return responded
    ? { stopped: false, first: null, solve: t.slaState, firstBreached }
    : { stopped: false, first: t.slaState, solve: t.resolveSlaState ?? null, firstBreached };
}

/**
 * 首响钟此刻的状态（与「首响临期 / 首响超时」筛选同一份两钟判定）。
 * 已首响、挂起、终态、未起算的单没有在走的首响钟，返回 null。
 */
export function firstRespClockState(t: Ticket): SlaState | null {
  return ticketSlaClocks(t).first;
}

export function matchSlaFilter(t: Ticket, key: SlaFilterKey): boolean {
  const c = ticketSlaClocks(t);
  if (c.stopped) return false;
  switch (key) {
    case 'firstSoon':
      return c.first === 'soon';
    case 'firstOverdue':
      return c.first === 'overdue' || c.firstBreached;
    case 'solveSoon':
      return c.solve === 'soon';
    case 'solveOverdue':
      return c.solve === 'overdue';
    case 'ok':
    default:
      // 正常＝两只钟都不临期不超时，且首响没有超时过
      return !c.firstBreached
        && c.first !== 'soon' && c.first !== 'overdue'
        && c.solve !== 'soon' && c.solve !== 'overdue';
  }
}

/** 多选＝或关系；空数组＝不过滤 */
export function matchSlaFilters(t: Ticket, keys?: SlaFilterKey[]): boolean {
  if (!keys?.length) return true;
  return keys.some((k) => matchSlaFilter(t, k));
}

/** 我的任务 chip 是否命中 */
export function matchMineChip(t: Ticket, chip: MineChipKey): boolean {
  switch (chip) {
    case 'all':
      return true;
    case 'unresponded':
      return !t.responded;
    case 'processing':
      return !!t.responded;
    case 'appointment':
      return !!t.hasAppointment;
    case 'myUpgrade':
      return !!t.upgradedByMe;
    case 'delegate':
      return !!t.hasDelegateHistory;
    case 'supplement':
      return !!t.supplementUnread;
    case 'dunning':
      return !!t.dunningUnread;
    case 'returned':
      return !!t.hasReturnAction;
    case 'suspended':
      return !!t.suspendedByMe;
    case 'soon':
      return matchSlaChip(t, 'soon');
    case 'overdue':
      return matchSlaChip(t, 'overdue');
    default:
      return true;
  }
}

/** 已办 chip 是否命中 */
export function matchDoneChip(t: Ticket, chip: DoneChipKey): boolean {
  switch (chip) {
    case 'all':
      return true;
    case 'myUpgrade':
      return !!t.myUpgradeAction;
    case 'transfer':
      return !!t.myTransferAction;
    case 'delegate':
      return !!t.myDelegateAction;
    case 'closed':
      return !!t.myCloseAction;
    case 'forceClose':
      return !!t.myForceCloseAction;
    default:
      return true;
  }
}

/** @我的工单 chip 是否命中 */
export function matchMentionChip(t: Ticket, chip: MentionChipKey): boolean {
  switch (chip) {
    case 'all':
      return true;
    case 'unread':
      return isMentionUnread(t);
    default:
      return true;
  }
}

/** 待审核 chip 是否命中 */
export function matchReviewChip(t: Ticket, chip: ReviewChipKey): boolean {
  switch (chip) {
    case 'all':
      return true;
    case 'suspendReview':
      return t.reviewReason === '挂起送审';
    case 'forceCloseReview':
      return t.reviewReason === '强结送审';
    case 'closeReview':
      return t.reviewReason === '关单送审';
    default:
      return true;
  }
}

/** 本组 · 催补待回 chip 是否命中（PRD-915 补充与催单 §9.3） */
export function matchPoolPendingChip(t: Ticket, chip: PoolPendingChipKey): boolean {
  switch (chip) {
    case 'all':
      return true;
    case 'dunning':
      return !!t.hasDunning;
    case 'supplement':
      return !!t.hasSupplement;
    case 'escalated':
      // 已委派不收：主责仍在二线手上、协办只是回填；已转出不收：按 PRD §11-3 两枚入口都不给
      return t.nodeStatus === '已升级技术支持' || t.nodeStatus === '已升级产研';
    default:
      return true;
  }
}

/** chip 是否命中某工单（与 Tab 叠加） */
export function matchChip(t: Ticket, chip: ChipKey, tab: TabKey = 'mine'): boolean {
  if (tab === 'mine') {
    return matchMineChip(t, chip as MineChipKey);
  }
  if (tab === 'done') {
    return matchDoneChip(t, chip as DoneChipKey);
  }
  if (tab === 'poolPending') {
    return matchPoolPendingChip(t, chip as PoolPendingChipKey);
  }
  if (tab === 'cc') {
    return matchMentionChip(t, chip as MentionChipKey);
  }
  if (tab === 'review') {
    return matchReviewChip(t, chip as ReviewChipKey);
  }
  return true;
}

/**
 * 列表「被催办」Tag 是否待回强调态。
 * **已知晓或已联系，任一即转降噪灰**（PRD-915 补充与催单 §9.2）——
 * 与「催补待回出列」不同，那个**只认已联系**（§10.1）。
 */
export function isDunningTagPending(t: Ticket): boolean {
  return !!t.hasDunning && t.dunningContacted !== true && t.dunningUnread !== false;
}

/** 列表「新补充」Tag 是否待回强调态（口径同上） */
export function isSupplementTagPending(t: Ticket): boolean {
  return !!t.hasSupplement && t.supplementContacted !== true && t.supplementUnread !== false;
}
