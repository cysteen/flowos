/** 工单操作页 · 处理 Tab 与侧栏展示类型 */

import dayjs from 'dayjs';
import type { RoleKey } from '@/config/roles';
import { RISK_LEVELS, RISK_LEVEL_SELECT_OPTIONS, type RiskLevel } from '@/config/risk';
import type { ProcessComplaintCategoryRow } from './complaintCategoryTree';
import { attachmentCountLabel, emptyAttachmentCountSummary, type OperationTabData } from './operationTabs';

/** 附件主 Tab 与两处子页签共用文件计数口径。 */
export function attachmentHistoryTabLabel(data: Pick<OperationTabData, 'attachmentCount'>): string {
  const counts = data.attachmentCount ?? emptyAttachmentCountSummary();
  return `附件历史（${attachmentCountLabel(counts.total, counts.status)}）`;
}

export interface ContactItem {
  type: 'phone' | 'email';
  value: string;
}

export interface AgentInfo {
  name: string;
  relation: string;
  contacts: ContactItem[];
}

export interface ComplaintInfo {
  /** 投诉分类：**成对多组**——一类+二类为一组，一次投诉可命中多个问题（与升级弹窗同结构）。 */
  categories: { cat1: string; cat2: string }[];
  /** 投诉类型：建单页独立可选字段（投诉/举报/信访件/督办件/监测线索/监管同步/其他） */
  complaintType: string;
  /**
   * 投诉渠道记录：**一平台一组三项**——平台 + 投诉编号 + 投诉内容（830 由两项扩为三项）。
   * 建单时填，也可由「新建补充 · 补充投诉信息」追加（只追加、不覆盖）。
   */
  platforms: {
    platform: string;
    customPlatform?: string;
    complaintNo: string;
    /** 该平台上的投诉内容（830 新增） */
    complaintContent?: string;
    /** 由补充追加进来的标记：明细里可标「补充追加」，便于区分建单时填的 */
    fromSupplement?: boolean;
  }[];
  /** 投诉接收时间（非必填） */
  receivedAt: string;
  priorFeedback: string;
  /** 服务回溯：自由文本，篇幅可能较长 */
  serviceReview: string;
}

/** 顶部速览带 · AI 对客户与工单的联合洞察 */
export interface AiTicketInsight {
  customerBrief: string;
  ticketBrief: string;
  suggestion: string;
  /** 风险提示标签，无则省略 */
  riskTag?: string;
}

export interface InsightStats {
  contactCount: number;
  historyCount: number;
  complaintCount: number;
  /** 该客户「与当前工单同类型」的工单数（投诉单看投诉数、咨询单看咨询数…） */
  sameTypeCount: number;
  recent30Count: number;
  dunningCount: number;
  supplementCount: number;
  /** 催单 / 补充 已读条数（坐席已查看） */
  dunningReadCount?: number;
  supplementReadCount?: number;
  relatedCount: number;
}

/** 统计宫格「弹窗下钻」明细表（客户维度：联系/历史/投诉/近30天） */
export interface InsightDetailTable {
  title: string;
  columns: string[];
  /** 每行单元格，与 columns 对齐；ticketNo 存在时编号列渲染为可点链接 */
  rows: { cells: string[]; ticketNo?: string }[];
}

/** 走弹窗下钻的统计项 key（其余项跳对应 Tab） */
export type InsightModalKey = 'contact' | 'history' | 'complaint' | 'recent30';

/** 顶部「最新处理」聚合留言（多处理人，最新在前） */
export interface LatestHandlingItem {
  who: string;
  /** @deprecated 展示改用 action；保留供回写与兼容 */
  role: string;
  when: string;
  text: string;
  /** 处理动作文案（如「提交工单处理结果」），优先于 role 展示 */
  action?: string;
  /** 运行态来源：处理表单 / 技术支持表单回写，用于 upsert，不污染历史记录 */
  source?: 'process' | 'tech';
}

/** 统计宫格点击后的下钻动作：弹窗看明细 或 跳对应处理 Tab */
export type InsightAction =
  | { kind: 'modal'; modalKey: InsightModalKey }
  | { kind: 'tab'; tab: 'related' | 'customerHistory' };

/** 预约回访 · 单条记录（日期 + 时分秒） */
export interface AppointmentRecord {
  id: string;
  scheduledAt: string;
  /** 已完成（已与客户电话沟通） */
  done?: boolean;
  /** 标记已沟通时刻（YYYY-MM-DD HH:mm:ss） */
  doneAt?: string;
  /** 已取消（保留记录、不再计入待回访） */
  cancelled?: boolean;
  /** 预约人（入口前移后，需记录发起预约的坐席/人员） */
  booker?: string;
  /** 预约需求（枚举：预约联系用户 / 联系后端确认） */
  demand?: string;
  /** 草稿态：点「添加预约」后未点「保留」 */
  draft?: boolean;
}

/** 已保留（正式落盘）且未取消的预约 */
export function isCommittedAppointment(r: AppointmentRecord): boolean {
  return !r.draft && !r.cancelled;
}

/** 是否存在有效预约（已保留且未全部取消） */
export function deriveAppointmentNeeded(records: AppointmentRecord[]): boolean {
  return records.some(isCommittedAppointment);
}

/** 预约 chip / Tab 是否已填齐（有效预约均含时间与需求） */
export function isAppointmentFilled(records: AppointmentRecord[]): boolean {
  return records.some(
    (r) => isCommittedAppointment(r) && !!r.scheduledAt?.trim() && !!r.demand?.trim(),
  );
}

/** 预约需求枚举 */
export const APPOINTMENT_DEMAND_OPTIONS = [
  '预约联系用户',
  '联系后端确认',
] as const;

export const APPOINTMENT_DATE_TIME_FORMAT = 'YYYY-MM-DD HH:mm:ss';

/** 预约时间是否已过期（当前时刻晚于 scheduledAt） */
export function isAppointmentExpired(r: AppointmentRecord, now = dayjs()): boolean {
  if (!r.scheduledAt?.trim()) return false;
  const scheduled = dayjs(r.scheduledAt, APPOINTMENT_DATE_TIME_FORMAT);
  return scheduled.isValid() && scheduled.isBefore(now);
}

export interface ProcessFormDraft {
  problemCause: string;
  processResult: string;
  /** 刷机单 · 刷机处理结论（一线下拉，PRD §5.4）；二线只读；其他类型不出 */
  flashResult?: string;
  /** 刷机单 · 刷机处理记录（一线正文框，PRD §5.4）；二线只读；其他类型不出 */
  flashRecord?: string;
  flashRecordAttachments?: string[];
  problemCauseAttachments: string[];
  processResultAttachments: string[];
  serviceMethod: string;
  serviceType: string;
  /** 问题解决结论（独立枚举，不随服务类型/方式级联） */
  conclusion: string;
  /** 非投诉单的投诉化解标识，选填，留空表示未填写 */
  complaintResolved?: string;
  /** 解决方案（结论=已解决：服务方案解决 时必选） */
  serviceSolution: string;
  /** @deprecated 历史字段，新结论枚举不再使用 */
  concessionPlan: string;
  /** 投诉分类（可多组：一类 / 二类 / 三类） */
  complaintCategoryRows: ProcessComplaintCategoryRow[];
  /** 被投诉角色（投诉分类三 = 服务态度差 时必填，可多选） */
  complainedRole: string[];
  /** 投诉标记（有效/无效/未证实/暂缓；市场监管平台另含有责/无责等） */
  complaintMark: string;
  /** 需后端推动（非必填） */
  backendPush: string;
  /** 需推动问题描述（选了需后端推动时可填，非必填） */
  backendPushProgress: string;
  backendPushProgressAttachments: string[];
  complaintNote: string;
  complaintNoteAttachments: string[];
  /**
   * 投诉渠道跟进 · 已登记平台列表（与建单 platforms 对齐；平台/编号只读，投诉内容可编辑）。
   */
  platformFollowups: {
    platform: string;
    customPlatform?: string;
    complaintNo?: string;
    complaintContent?: string;
  }[];
  /** 投诉渠道 · 平台回复结果（多平台共用一份） */
  complaintChannelReply: string;
  /** 投诉渠道 · 是否和解（多平台共用一份） */
  complaintChannelReconcile: '' | '是' | '否';
  /**
   * 是否有风险。`''` ＝ **坐席从没碰过这个字段**，与明确选了「无风险」是两回事——
   * 风险监控的核实结论只填空，不覆盖坐席已表过的态，判据就是这个空串。
   * 面板上 `''` 一律不选中任何一项，不给它兜底显示成「无风险」：
   * 显示成已选、存的却是空，人和代码会对同一个状态得出两种结论。
   */
  riskFlag: RiskFlag | '';
  /** 风险等级。与风险监控同一把刻度（存 高/中/低，界面显示 高危/中危/低危） */
  riskLevel: RiskLevel | '';
  riskDescription: string;
  riskDescriptionAttachments: string[];
  appointmentNeeded: boolean;
  /** 预约回访记录（每条一个预约时间点） */
  appointmentRecords: AppointmentRecord[];
  /** 建议专属 · 是否采纳（建议服务结论；默认空 ＝ 两项都不选中，无下级字段） */
  suggestAccepted: boolean | null;
  /** 商机专属 · 商机分类 */
  leadCategory: string;
  /** 商机专属 · 商机解决结论 */
  leadStage: 'resolved' | 'unresolvedRejected' | 'noContact' | 'invalid' | 'toSales';
  /** 商机编号（CRM 商机单号）。终态仍可编辑，随「保存」提交 */
  leadNo: string;
  /** 科创咨询单物流信息，允许在一个文本框内记录多次发货。 */
  trackingNumber: string;
  logisticsCompany: string;
  shippingManufacturer: string;
  /** 结案后备注（四类型通用）。仅终态展示与编辑，随「保存」提交 */
  closingNote: string;
  /** 结案后备注附件（文件名）；提交后同步进「附件历史」 */
  closingNoteAttachments: string[];
  /** 结案后备注最近一次提交人 / 时间（YYYY-MM-DD HH:mm） */
  closingNoteUpdatedBy?: string;
  closingNoteUpdatedAt?: string;
}
export const LOGISTICS_FIELDS = [
  { key: 'trackingNumber', label: '物流单号' },
  { key: 'logisticsCompany', label: '物流公司' },
  { key: 'shippingManufacturer', label: '发货厂家' },
] as const satisfies readonly { key: keyof ProcessFormDraft; label: string }[];

/** 终态下处理表单仍可编辑的字段 */
export const POST_CLOSE_EDITABLE_FIELDS = [
  'leadNo', 'closingNote', 'closingNoteAttachments', ...LOGISTICS_FIELDS.map(({ key }) => key),
] as const;

/** 处理表单可折叠区块 key（含各工单类型专属区） */
export type SectionKey =
  | 'record'
  | 'logistics'
  | 'service'
  | 'supplement'
  | 'external'
  | 'suggest'
  | 'lead'
  | 'appointment'
  | 'closingNote';

export const PROCESS_TABS = [
  { key: 'process', label: '工单处理' },
  { key: 'feishu', label: '产研反馈' },
  { key: 'tech', label: '技术支持处理' },
  { key: 'risk', label: '风险报备' },
  { key: 'history', label: '处理履历' },
  { key: 'appointment', label: '预约' },
  { key: 'related', label: '关联/补充/催单' },
  { key: 'contact', label: '联系记录' },
  { key: 'notify', label: '通知记录' },
  { key: 'survey', label: '调研记录' },
  { key: 'attachments', label: '附件历史' },
  { key: 'customerHistory', label: '客户历史工单' },
] as const;

export type ProcessTabKey = (typeof PROCESS_TABS)[number]['key'];

/** 各 Tab 的适用工单类型白名单；未列出的 Tab = 所有类型可见。 */
const TAB_TYPE_RESTRICTION: Partial<Record<ProcessTabKey, string[]>> = {
  tech: ['投诉', '咨询'],
  // 风险报备 **只在非投诉单**（基线 v1.20 §4「风险报备」行类型集 ＝ 咨 建 商，※29）。
  // 判据与《【915】风险监控》§1.1 同源：风险 ＝ 这张单**有概率**演变为投诉；已经是投诉单的，
  // 那叫事实不叫风险 —— 它本就在投诉流程里、客诉专员本就在办，再报一次不产生新信息，
  // 只会把评估队列灌满已在处理的单。与「关联售后 ＝ 投」正好互补，两条合起来覆盖四类不重不漏。
  // ⚠️ 原取值 ['投诉'] 是 8 月「报备与协助」（向产研·质量部求助）旧链路留下的，与本 Tab 现在的
  // 业务含义正好相反，2026-09-09 随《【930】》§1.2a 改。
  //
  // 🔴 **本行已整条移除，risk 不再限类型**（2026-09-10，基线 v1.23）。限的是**动作**不是 **Tab**：
  // 「风险报备」这个**动作**的类型集仍是 咨 建 商（登记在 opActionRegistry 的形态表里），
  // 但这个 **Tab** 现在还装着**投诉单专属**的内容 —— **打标入口**（投诉单由客诉专员在
  // 工单处理页自行打标，§3.1；2026-09-20 起它并在「风险标记」块的上半）与**协同记录**
  // （《【930】》§3.3 明写落点是「「风险报备」Tab「协同记录」块」）。
  // 按类型把投诉单挡在外面，这些内容就没有地方放。
  // Tab 内各块自己按类型分岔：报备与评估两块只在非投诉单出，风险处理建议只在投诉单出；
  // 「风险标记」块四类型都出。
  //
  // 🔴 **不要收成"只给客诉专员"**：本轮不发通知（口径变更），处理人**唯一**能读到
  // 处理意见与风险备注的地方就是这个 Tab。给它关上，页头风险处理建议行上的
  // 「查看风险处理建议」会指向一个不存在的 Tab，点了没有任何反应。
  // 调研记录：四类型均保留（拍板 2026-06-20），不设类型限制
};

/**
 * Tab × 角色：取值为「无」的格子 —— 该角色**整个 Tab 不渲染**。
 *
 * 取自《用户角色与权限矩阵 · 运行工作区》#41–51 的九列取值（0830 角色口径，见基线 §3.0）：
 * - **技术支持处理**：客诉专员、工单运营、质检；二线专员可见但只读
 * - **风险监控**：一线坐席（该 Tab 不在它的页面上）、工单运营（0830 起风险监控整块不给它）
 * - **预约**：一线坐席、技术支持（预约是对客动作；本 Tab 对技术支持无业务意义，暂行「无」）
 *
 * 其余格子是「只读」或「可用 / 条件可用」，**Tab 都可见** —— 本表只管"看不看得到"，
 * "能不能改"由 tabWritableFor（逐 Tab 逐角色）与 tabsReadonly（整区一档）共同决定。
 *
 * **产研反馈**（`feishu`）在矩阵协同信息区没有单独一行，矩阵在 #41 的门控说明里给了口径：
 * 「取值随行 56『同步飞书』」。该行的「无」是 一线坐席 / 技术支持 / 工单运营 / 质检。
 *
 * 🔴 0830 调整：`risk` 增加 `ops-monitor` —— 基线 §3.1「工单运营不给（风险词命中页）」，
 * 它连风险监控菜单都撤了，工单页的风险 Tab 自然也不该出。
 */
const TAB_ROLE_DENY: Partial<Record<ProcessTabKey, string[]>> = {
  // 小智坐席**不在 feishu 的 deny 里**：小智单直通产研走 TPD，产研反馈 Tab 是它的主战场（1130 D6）
  feishu: ['agent-l1', 'tech-support', 'ops-monitor', 'qa'],
  // 技术支持处理：小智坐席不接手技术侧处理。
  // ⚠️ 原注释写「升级技术支持的口子仍在，由技术支持办，**D15**」—— **D15 已被一·补 B10 推翻**
  // （本轮不做技术支持路径），该断言作废；这一行留下小智坐席只是因为它本来就不接技术侧处理。
  // 🔴 **光靠这条角色黑名单挡不住小智单** —— 见下面 `visibleProcessTabs` 里的单维那一道。
  tech: ['complaint-handler', 'ops-monitor', 'qa', 'xiaozhi-agent'],
  // 1130 D18：小智工单不涉及风险报备，故小智坐席整个 Tab 不渲染
  risk: ['agent-l1', 'ops-monitor', 'xiaozhi-agent'],
  appointment: ['agent-l1', 'tech-support'],
};

/**
 * 按工单类型 **+ 当前角色**过滤可见处理 Tab（商机/建议精简，仅保留通用 Tab）。
 * 「产研反馈」Tab：关联中 / 关联失败 / 已回进展 / 已结案时出现。
 *
 * `roleKey` 是**必需参数**，故意不做可选 —— 可选的话调用方忘了传就等于全 Tab 放行，
 * 而这个函数此前正是全文不读角色，11 个 Tab 对所有角色一视同仁（2026-08-20 补角色维度）。
 *
 * 「产研反馈」是第 12 个 Tab，矩阵协同信息区只单列了 11 行，它的取值随「同步飞书」行 —— 见
 * TAB_ROLE_DENY 上方说明。**角色黑名单先判、feishuActive 后判**：反过来写的话 feishu 会在
 * 角色检查之前就 return，deny 永远命不中。
 */
export function visibleProcessTabs(
  ticketType: string,
  roleKey: string,
  opts?: { feishuActive?: boolean; isXiaozhi?: boolean; isFlash?: boolean; isRefund?: boolean },
) {
  return PROCESS_TABS.filter((t) => {
    const deny = TAB_ROLE_DENY[t.key];
    if (deny && deny.includes(roleKey)) return false;
    // 🔴 **小智单上「风险报备」Tab 整个不出**（1130 小智工单 D18：不涉及风险报备）。
    // 这一道必须另加：`risk` Tab 本身**不限工单类型**（见 TAB_TYPE_RESTRICTION 上方说明，
    // 2026-09-10 整条移除），而小智单的工单类型是咨询 —— 光在动作侧不登记「风险报备」
    // 只关掉底栏与页头两个按钮位，Tab 条上那一枚照样出得来。
    if (t.key === 'risk' && opts?.isXiaozhi) return false;
    // 刷机单同理：不进行风险报备与风险管控（用户 10-26），「风险报备」Tab 整个不出
    if (t.key === 'risk' && opts?.isFlash) return false;
    // 个册退费单同理：不做风险报备，风险直接关联投诉（用户 10-27 评审），「风险报备」Tab 整个不出
    if (t.key === 'risk' && opts?.isRefund) return false;
    /**
     * 🔴 **小智单上「技术支持处理」Tab 整个不渲染**（1130 一·补 B10 / PRD §5.1：本轮不做技术支持路径）。
     *
     * 与 `risk` 同病同治：`TAB_ROLE_DENY.tech` 是**角色**黑名单，只挡住小智坐席、二线专员、
     * 客诉专员、运营、质检 —— **二线班组长 / 管理员 / 技术支持本人打开小智单时，这枚 Tab 照渲染**。
     * B10 说的是「小智单上没有技术支持这条路」，那是**单维**，必须在这里另加一道。
     */
    if (t.key === 'tech' && opts?.isXiaozhi) return false;
    /**
     * 🔴 **小智单上「调研记录」Tab 整个不渲染**（1130 一·补 B28）：小智工单**全程无调研环节** ——
     * 不发调研短信、不进「调研中」、没有满意度评价。产研办结后对客只有一条**完成通知**
     * （B34：有客户域账号走 IM，否则走短信），它落在「通知记录」Tab 与处理履历里，不是调研。
     *
     * 与 `risk` / `tech` 同病同治：`survey` 在 `TAB_ROLE_DENY` 里是空数组（九个角色全可见、只读）、
     * `TAB_TYPE_RESTRICTION` 里也没有它（四类型均保留，2026-06-20 拍板），
     * 故这一道**必须按「是不是小智单」单维另加**，否则 Tab 条上照样出得来、点开是一张空表。
     */
    if (t.key === 'survey' && opts?.isXiaozhi) return false;
    if (t.key === 'feishu') return !!opts?.feishuActive;
    const allow = TAB_TYPE_RESTRICTION[t.key];
    return !allow || allow.includes(ticketType);
  });
}

/**
 * 单个 Tab 对「当前类型 + 当前角色」可不可见 —— 与 `visibleProcessTabs` **同一个判据**。
 *
 * 给**页面上指向某个 Tab 的入口**用（页头风险处理建议行上的「查看风险处理建议」等）：
 * 入口该不该渲染，answer 必须与 Tab 条自己算出来的那一份严格一致，
 * 否则就会出现"Tab 条上没有这一枚、页头却给了一个按钮把正文调出来"的绕过口
 * （2026-09-11 D-24）。故这里**不另写一张表**，只是把同一个过滤跑一遍取 some。
 */
export function isProcessTabVisible(
  tabKey: ProcessTabKey,
  ticketType: string,
  roleKey: string,
  opts?: { feishuActive?: boolean; isXiaozhi?: boolean; isFlash?: boolean; isRefund?: boolean },
): boolean {
  return visibleProcessTabs(ticketType, roleKey, opts).some((t) => t.key === tabKey);
}

/**
 * 矩阵「管理员」一列对应的三个角色 —— 前台只有一个「管理员」，代码里是三个 RoleKey
 * （platform / tenant / ops 的差异只在管理后台内部生效，基线 §3.0 末行）。
 * 下方判据表凡出现管理员的格子都展开成这三个。
 */
const MATRIX_ADMIN_ROLES: readonly RoleKey[] = ['system-admin', 'ops-admin', 'tenant-admin'];

/**
 * Tab × 角色：**该 Tab 内可写**的角色白名单（矩阵取值为「可用」的格子）。
 *
 * 取自《用户角色与权限矩阵 · 运行工作区》协同信息区 11 行（#41–51）的九列取值。
 * 三档取值在这里的落法：
 * - **可用** → 进白名单，Tab 内的写动作放出；
 * - **只读** → 不进白名单，Tab 可见但写动作收掉；
 * - **无** → 也不进白名单，且该 Tab 整个不渲染（另见 TAB_ROLE_DENY）；
 * - **条件可用** → **按不可写处理**，理由见下方「客诉专员」。
 *
 * 矩阵列 → RoleKey（0830 九角色）：一线坐席 agent-l1、二线专员 agent-l2、技术支持 tech-support、
 * 二线班组长 team-leader、客诉专员 complaint-handler、工单运营 ops-monitor、
 * 投诉督导 complaint-supervisor、质检 qa、管理员 MATRIX_ADMIN_ROLES。
 * **质检在 11 行里全是「只读」**，故一格都不进白名单。
 * **投诉督导按"办单角色"落**：基线 §3.1 给它「工单可写 · 管辖组」，协同区取值与二线班组长同形。
 *
 * ⚠️ **客诉专员（complaint-handler）一律不进白名单**。矩阵在 #41 #45 #46 #47 给它
 * 「条件可用」，条件是**已管控**（点过「工单管控」把单拿到自己名下）。但「工单管控」这个功能
 * **全库未落地** —— `writableAfterTakeover` 只在角色定义里声明、零消费方，运行时拿不到"是否已管控"
 * 这个状态，判不出条件成立与否。故此处按**不可写**处理（保守侧：宁可少给，不可未经管控就放开
 * 全中心任意单的写权）。**待「工单管控」落地后**，把管控态接进 tabWritableFor 的入参，
 * 这四个 Tab 对该角色在"已管控"时应转为可写。#43 风险监控给它的是无条件「可用」，已在表内。
 *
 * 全空数组的 5 个 Tab（history / notify / survey / attachments / customerHistory）对应矩阵
 * #44 #48 #49 #50 #51 —— 九格全「只读」，纯读留痕、无写动作，含 ⑨ 管理员也不给写。
 *
 * `feishu`（产研反馈）不在协同信息区 11 行里，矩阵在 #41 门控说明中给了口径「取值随行 56
 * 同步飞书」：该行 ② ③ ⑤ ⑨ 可用、⑥ 条件可用、① ④ ⑦ ⑧ 无，故白名单与预约同形。
 *
 * 用 `Record`（非 `Partial`）是故意的：新增 Tab 忘了给判据会直接编译不过，
 * 不会静悄悄退化成"全角色可写"。
 */
const TAB_ROLE_WRITABLE: Record<ProcessTabKey, readonly RoleKey[]> = {
  // #41 工单处理：① 只读 ② 可用 ③ 可用 ④ 可用 ⑤ 可用 ⑥ 条件可用 ⑦ 只读 ⑧ 只读 ⑨ 可用
  // 小智坐席（1130 D20）：它要把单办到结案，处理 Tab 必须可写
  process: ['xiaozhi-agent', 'agent-l2', 'tech-support', 'team-leader', 'complaint-supervisor', ...MATRIX_ADMIN_ROLES],
  // 行 56 同步飞书：① 无 ② 可用 ③ 可用 ④ 无 ⑤ 可用 ⑥ 条件可用 ⑦ 无 ⑧ 无 ⑨ 可用
  // 小智坐席：催产研在这个 Tab 上做。⚠️ 这里**没有「二次提交产研」** —— 产研办结后由提报人确认，
  // 确认未解决的回传是系统动作（1130 一·补 B5）；TPD 驳回本轮只留痕不给动作（T1）。
  feishu: ['xiaozhi-agent', 'agent-l2', 'team-leader', 'complaint-supervisor', ...MATRIX_ADMIN_ROLES],
  // #42 技术支持处理：① 只读 ② 只读 ③ 无 ④ 可用 ⑤ 可用 ⑥ 无 ⑦ 无 ⑧ 只读 ⑨ 可用
  tech: ['tech-support', 'team-leader', 'complaint-supervisor', ...MATRIX_ADMIN_ROLES],
  // #43 风险报备：**本 Tab 整块是"发起报备"这一件事**，写动作只有一个，故只需一套判据、
  // 不必拆 canReport / canTag（2026-09-09 拍板）。可写 ＝ 基线 v1.20 §4「风险报备」行取「可用」
  // 的三格：**二线专员 + 二线班组长 + 管理员**（※29）。
  // **客诉专员 / 投诉督导只读** —— 它们是**评估方**，报给自己没有意义；要标风险走风险监控页的
  // 核实打标。**技术支持只读** —— 三线在单上时主责仍是二线（※14 / ※14a），由主责二线报，
  // 是否要给见基线 §7 R16。**质检只读**。一线坐席与工单运营整个 Tab 不渲染（见 TAB_ROLE_DENY）。
  // ⚠️ 原取值 [客诉专员, 投诉督导, 管理员] 对应的是旧口径"写动作＝风险词打标"，那时本 Tab 上
  // 没有报备；改造后打标不在这里，故整体换成报备角色。
  risk: ['agent-l2', 'team-leader', ...MATRIX_ADMIN_ROLES],
  // #44 处理履历：九格全「只读」——完整事件时间线，纯读无写动作
  history: [],
  // #45 预约：① 无 ② 可用 ③ 可用 ④ 无 ⑤ 可用 ⑥ 条件可用 ⑦ 只读 ⑧ 只读 ⑨ 可用
  // 写动作＝新增/保留/取消预约、标记已沟通，属对客动作
  appointment: ['agent-l2', 'team-leader', 'complaint-supervisor', ...MATRIX_ADMIN_ROLES],
  // #46 关联/补充/催单：① 可用 ② 可用 ③ 可用 ④ 可用 ⑤ 可用 ⑥ 条件可用 ⑦ 只读 ⑧ 只读 ⑨ 可用
  // Tab 内唯一写动作是「已知晓（标记已读）」；催单/补充记录本身任何角色都不可改不可删
  // 小智坐席：催单 / 补充必须支持且线上留痕（1130 D17）
  related: ['agent-l1', 'xiaozhi-agent', 'agent-l2', 'tech-support', 'team-leader', 'complaint-supervisor', ...MATRIX_ADMIN_ROLES],
  // #47 联系记录：① 只读 ② 可用 ③ 可用 ④ 只读 ⑤ 可用 ⑥ 条件可用 ⑦ 只读 ⑧ 只读 ⑨ 可用
  // 写动作＝「标记已沟通」，属联系客户类，④ 三线不接触客户故只读
  contact: ['xiaozhi-agent', 'agent-l2', 'team-leader', 'complaint-supervisor', ...MATRIX_ADMIN_ROLES],
  // #48 通知记录：九格全「只读」——系统发出的通知留痕
  notify: [],
  // #49 调研记录：九格全「只读」——回访调研结果留痕
  survey: [],
  // #50 附件历史：九格全「只读」——Tab 内不做记录编辑；「上传附件」栏仍在「坐席上传」子页签（PRD §5.1）
  attachments: [],
  // #51 客户历史工单：九格全「只读」
  customerHistory: [],
};

/**
 * 当前角色在指定 Tab 内**能不能写**。
 *
 * 与 `visibleProcessTabs` 分工：那个管"看不看得到"（矩阵取值「无」的格子整个不渲染），
 * 这个管"看得到之后能不能改"（矩阵「只读」vs「可用」）。
 *
 * 调用方仍须与整区开关取或/与：`tabsReadonly`（一线视角 / 只读角色整区禁用）是**更强的约束**，
 * 命中时无论本函数返回什么都不可写。
 */
export function tabWritableFor(tabKey: ProcessTabKey, roleKey: RoleKey): boolean {
  return TAB_ROLE_WRITABLE[tabKey].includes(roleKey);
}

/**
 * 「附件历史 · 坐席上传」是否出「上传附件」栏（与 Tab 矩阵 #50「只读」不矛盾：只读指 Tab 内不改历史行）。
 * 质检（基线 §3.1）在此 Tab 可手工上传；其余角色与「工单处理」Tab 写权同形。
 */
export function tabAttachmentUploadEnabled(roleKey: RoleKey): boolean {
  if (roleKey === 'qa') return true;
  return tabWritableFor('process', roleKey);
}

export type SupplementChip = 'complaint' | 'risk' | 'appointment' | 'external';

/** 服务类型（先选，驱动服务方式级联） */
export const SERVICE_TYPE_OPTIONS = [
  '商务合作',
  '软件问题/其他',
  '退费处理',
  '硬件维修/退换货',
] as const;

/** 服务方式（随服务类型级联过滤） */
export const SERVICE_TYPE_TO_METHODS: Record<string, readonly string[]> = {
  商务合作: ['与需求人建立联系'],
  '软件问题/其他': [
    '处理人直接解决',
    '再次流转及后台处理',
    '需产研侧升级修复',
    '上门处理',
  ],
  退费处理: ['首响人直接办理退费', '审核退费', '渠道/第三方退费'],
  '硬件维修/退换货': ['业务线/电商/门店售后'],
};

/** 处理表单 · 咨询 / 投诉单可选的服务类型（不含「商务合作」，商机单固定该值） */
export const PROCESS_SERVICE_TYPE_OPTIONS = SERVICE_TYPE_OPTIONS.filter((t) => t !== '商务合作');

/** 建议单服务类型 / 服务方式：系统按工单类型自动填充，不可改 */
export const SUGGEST_SERVICE_TYPE = '需求建议';
export const SUGGEST_SERVICE_METHOD = '短信/电话回复';
/** 商机单服务类型 / 服务方式：系统按工单类型自动填充，不可改 */
export const LEAD_SERVICE_TYPE = '商务合作';
export const LEAD_SERVICE_METHOD = '与需求人建立联系';

/** 问题解决结论（独立平铺，不级联） */
export const RESOLUTION_CONCLUSION_OPTIONS = [
  '已解决：技术方案解决',
  '已解决：服务方案解决',
  '已解决：处理人解决',
  '未解决：已给方案，用户未操作/未验证',
  '未解决：有方案，用户对方案不认可',
  '未解决：联系不上用户',
  '未解决：无解决方案',
  '转销售渠道处理',
  '转售后网点处理',
  '需求待评估（仅学习机使用）',
] as const;

/** 触发「退让方案」枚举的结论（仅投诉单） */
export const SERVICE_SOLUTION_CONCLUSION = '已解决：服务方案解决';

/** 退让方案（投诉单 · 服务方案解决时） */
export const SERVICE_SOLUTION_OPTIONS = [
  '免费维修',
  '折扣维修',
  '礼品赠送',
  '权益赠送',
  '免费换新',
  '其他',
] as const;

/** 商机分类 */
export const LEAD_CATEGORY_OPTIONS: { label: string; value: string }[] = [
  { label: '大区商机', value: '大区商机' },
  { label: '机器人商机', value: '机器人商机' },
  { label: '开放平台商机', value: '开放平台商机' },
  { label: '工业智能商机', value: '工业智能商机' },
  { label: 'AI交互商机', value: 'AI交互商机' },
  { label: '海外商机', value: '海外商机' },
  { label: '听见商机', value: '听见商机' },
  { label: '录音笔商机', value: '录音笔商机' },
];

/** 商机解决结论 */
export const LEAD_STAGE_OPTIONS: { label: string; value: ProcessFormDraft['leadStage'] }[] = [
  { label: '已解决：处理人解决', value: 'resolved' },
  { label: '未解决：有方案，用户对方案不认可', value: 'unresolvedRejected' },
  { label: '未解决：联系不上用户', value: 'noContact' },
  { label: '无效商机', value: 'invalid' },
  { label: '转销售渠道处理', value: 'toSales' },
];

/** 投诉标记 · 常驻选项 */
export const COMPLAINT_MARK_BASE_OPTIONS = [
  '有效投诉',
  '无效投诉',
  '未证实投诉',
  '暂缓判定',
] as const;

/** 投诉标记 · 仅市场监管 12345/12315 平台可见 */
export const COMPLAINT_MARK_REGULATOR_OPTIONS = [
  '有责投诉',
  '无责投诉',
  '无责可改善投诉',
] as const;

/** 可展示「有责/无责」类投诉标记的平台 */
export const REGULATOR_COMPLAINT_PLATFORMS = [
  '市场监管12345平台',
  '市场监管12315平台',
] as const;

export function isRegulatorComplaintPlatform(platform?: string): boolean {
  if (!platform) return false;
  return (REGULATOR_COMPLAINT_PLATFORMS as readonly string[]).includes(platform)
    || platform === '12345'
    || platform === '12315';
}

export function complaintMarkOptions(platform?: string): string[] {
  const base = [...COMPLAINT_MARK_BASE_OPTIONS];
  if (isRegulatorComplaintPlatform(platform)) {
    return [...base, ...COMPLAINT_MARK_REGULATOR_OPTIONS];
  }
  return base;
}

/** 需后端推动（非必填） */
export const BACKEND_PUSH_OPTIONS = [
  '产品问题',
  '业务规则问题',
  '服务问题',
  '销售宣传问题',
  '其他',
] as const;

/** 风险标记（投诉 · 风险管理）：有风险才需选风险等级；顺序由轻到重 */
export const RISK_FLAG_OPTIONS = ['无风险', '疑似风险', '有风险'] as const;
export type RiskFlag = (typeof RISK_FLAG_OPTIONS)[number];

/**
 * 风险等级（仅「有风险」可选）。
 * **不在这里另立一份字面量**：这把刻度与风险监控页、词表预设等级、PRD 的工单级等级
 * 是同一把——各存各的（此前工单侧存的是「低风险/中风险/高风险」）会让监控判出来的
 * 「高」在工单页对不上任何一个选项，回传就无从落地。取值与展示口一律走 @/config/risk。
 */
/** 存储值（高/中/低），由重到轻 */
export const RISK_LEVEL_OPTIONS = RISK_LEVELS;
/** 下拉/单选直接用这个：value 存 `高`，label 显示「高危」，各页面不要再自己拼 label */
export { RISK_LEVEL_SELECT_OPTIONS };
export type { RiskLevel };

/** 客户全景宫格：与当前工单类型对齐的统计标签（投诉/建议/商机/咨询/刷机 → ××单） */
const SAME_TYPE_STAT_LABEL: Record<string, string> = {
  投诉: '投诉单',
  建议: '建议单',
  商机: '商机单',
  咨询: '咨询单',
};

export function insightSameTypeLabel(ticketType: string): string {
  return SAME_TYPE_STAT_LABEL[ticketType] ?? `${ticketType}单`;
}
