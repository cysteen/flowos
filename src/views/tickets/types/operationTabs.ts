/** Tab②~⑧ 展示数据类型 */

export interface TechProcessDraft {
  problemCause: string;
  processResult: string;
  problemCauseAttachments: string[];
  processResultAttachments: string[];
}

/**
 * 「风险报备」Tab 的本地字段。
 *
 * **风险标记三件套（是否有风险 / 风险等级 / 风险描述）不在这里**——它们只有一份，
 * 存在 `ProcessFormDraft.riskFlag / riskLevel / riskDescription`（+ Attachments）里，
 * 由本 Tab 与「补充处理 → 风险」面板共用。各存一份的话，同一张单在两个地方能填出两个
 * 不同的风险结论；而风险监控页的核实回传只往 ProcessFormDraft 写，另一份永远收不到。
 */
export interface RiskMonitorDraft {
  processConclusion: string;
  processReply: string;
  processReplyAttachments: string[];
}
/*
 * ⚠️ 已删除的三个字段：reportModule / reportTarget / assistContent（+ remark / remarkAttachments）。
 * 它们属于 8 月的「报备与协助」——**向产研 · 质量部求助**的旧链路，与风险无关。
 * 本 Tab 2026-09-09 整块改造为「风险报备」（《【930】》§4.2 / D12），旧三字段作废，
 * 报备单本身不进这个 draft，见 `stores/riskReports.ts`（它有两个消费方，必须跨页共享）。
 */

export interface FlowHistoryNode {
  id: string;
  title: string;
  operator: string;
  when: string;
  desc: string;
  active?: boolean;
}

export interface ProcessInfoEntry {
  who: string;
  when: string;
  content: string;
  attachments?: string[];
}

export interface RelatedTicketCard {
  no: string;
  title: string;
  status: string;
  statusColor: string;
  type: string;
  typeColor: string;
  typeBgColor?: string;
  createdAt: string;
  /** 完整建单时间（表格展示） */
  createdAtFull?: string;
  builder: string;
  demand: string;
  attachments?: string[];
  processRecords?: ProcessInfoEntry[];
  /** @deprecated 使用 processRecords */
  processInfo?: string;
  /** 卡片来源系统；默认客服（本系统），售后=外部单、点击深链跳转不站内打开 */
  source?: '客服' | '售后';
  /** 售后单等外部单：客服侧只读，跳转入口在「转售后 / 关联售后」的悬浮卡片上（附件也走跳转，不内嵌，D6） */
  externalLink?: boolean;
  /**
   * 两张客服单之间的「承接」关系（《【1025】》§4.5 支二：售后再次转客服新建的单 ⇄ 已结案原单）：
   * 只读一行，双向可跳（点卡片站内打开对侧单）。
   */
  succession?: 'from' | 'to';
  /** 弱关联（关联投诉 / 关联刷机单等）的对侧客服单：点卡片站内打开 */
  weakLink?: boolean;
}

export interface SimpleRecord {
  id: string;
  who: string;
  when: string;
  /** 补充类型（仅补充记录使用） */
  supplementType?: string;
  content: string;
  attachments?: string[];
  /** 仅「补充投诉信息」：本次补录的投诉分类（只追加一组） */
  complaintCategories?: { cat1: string; cat2: string }[];
  /** 仅「补充投诉信息」：本次补录的投诉渠道记录（可多条） */
  complaintChannels?: { platform: string; complaintNo: string; complaintContent: string }[];
  /** 坐席是否已知晓（催单/补充明细，原 read） */
  read?: boolean;
  /** 标记已知晓时刻（YYYY-MM-DD HH:mm:ss，对齐预约 Tab「已沟通」） */
  readAt?: string;
  /** 该次催补之后是否已有对客联系（系统自动，无手动入口） */
  contacted?: boolean;
}

/** 取消工单原因枚举 */
export const CANCEL_REASON_OPTIONS = [
  '客户来电取消',
  '建单信息错误',
  '重复建单',
  '客户问题已自行解决',
  '其他',
] as const;

/** 坐席新建补充时的分类枚举（全类型工单通用） */
export const SUPPLEMENT_TYPE_OPTIONS = [
  '修改信息',
  '补充信息',
  '取消服务',
  '其他',
] as const;

/**
 * 「补充投诉信息」——830 新增的第 5 项分类，**仅投诉单出现**（基线 §4 ※22）。
 * 它是投诉补录字段（投诉一类/二类、投诉平台+编号+内容）的**唯一触发开关**：
 * 选中才展开，切走则收起并清空已填。
 * 刻意单列在 SUPPLEMENT_TYPE_OPTIONS 之外——非投诉单直接取不到这一项。
 */
export const COMPLAINT_SUPPLEMENT_TYPE = '补充投诉信息' as const;

/** 投诉单下拉顺序：补充投诉信息排在「其他」之前 */
export const COMPLAINT_TICKET_SUPPLEMENT_OPTIONS = [
  '修改信息',
  '补充信息',
  '取消服务',
  COMPLAINT_SUPPLEMENT_TYPE,
  '其他',
] as const;

/** 全部补充分类（含仅投诉单可选的那一项），用于记录展示与计数口径 */
export const ALL_SUPPLEMENT_TYPES = [
  '修改信息',
  '补充信息',
  '取消服务',
  COMPLAINT_SUPPLEMENT_TYPE,
  '其他',
] as const;

export type SupplementType = (typeof ALL_SUPPLEMENT_TYPES)[number];

/** 仅用于展示话务记录已明确的结束原因，系统中断须可明确识别。 */
export const CALL_END_REASONS = ['客户挂机', '话务员挂机', '系统断线'] as const;

export interface ContactRecord {
  id: string;
  kind: 'call' | 'sms' | 'email' | 'im';
  title: string;
  emoji: string;
  operator: string;
  when: string;
  /** 元信息前缀，默认「操作人」；邮件为「发送人」 */
  metaPrefix?: string;
  summary: string;
  /** 容联云返回的录音资源；recordingId 与录音播放受同一权限控制。 */
  recording?: { recordingId?: string; progress: string; progressPercent: number };
  asr?: { speaker: string; text: string }[];
  smsContent?: string;
  emailLines?: { text: string; bold?: boolean; muted?: boolean }[];
  /** 记录来源：一线（关联沟通）/ 二线（本席产生）/ 自建单；默认二线 */
  source?: '一线' | '二线' | '自建单';
  /** 一线关联沟通的渠道：热线 / IM */
  channel?: '热线' | 'IM';
  /** 一线小结（热线卡片，可展开查看全文）；替代二线的文本转写 */
  note?: string;
  /** IM 会话元信息（消息条数、会话时长） */
  im?: { sessionDuration: string; messageCount: number };
  callEndReason?: (typeof CALL_END_REASONS)[number] | null;
  /** 平台先回拨手机坐席，客户振铃只取客户线路事件。 */
  mobileCallback?: boolean;
  /**
   * 通话时刻。外呼用开始 / 接通 / 挂机；客户呼入热线只用开始（呼入）和挂机。
   * 未接通时 `connectedAt` 为空；历史记录、未结束会话允许缺项，不使用记录时间补事件时间。
   * ringingAt 仅接收实际振铃时刻；缺省时按既有口径使用 startedAt。
   */
  callSpan?: {
    startedAt?: string | null;
    ringingAt?: string | null;
    connectedAt?: string | null;
    endedAt?: string | null;
  };
  /** 客户呼入 IM：接入时间、离线时间 */
  imSpan?: { joinedAt?: string | null; offlineAt?: string | null };
}

export type NotifyKind =
  | 'upgrade'
  | 'timeout'
  | 'transfer'
  | 'dunning'
  | 'accepted'
  | 'assign'
  | 'delegate'
  | 'supplement'
  | 'urge'
  | 'return'
  | 'approval'
  | 'mention'
  | 'hold'
  | 'risk'
  | 'cancel'
  | 'appointment'
  | 'group';

export interface NotifyRecord {
  id: string;
  kind: NotifyKind;
  title: string;
  receiver: string;
  when: string;
  channel: string;
  status: string;
  content: string;
}

export interface SurveyRecord {
  id: string;
  title: string;
  sentAt: string;
  evaluated: boolean;
  linkLabel?: string;
  conclusion?: string;
}

/** 坐席侧上传的附件。客户经短链接上传的附件不入平铺表，走「客户上传」子页签 */
export interface AttachmentHistoryRecord {
  id: string;
  name: string;
  size: string;
  uploadedAt: string;
  uploadedBy: string;
  /** 登录账号用于校验归属，姓名仅用于展示。 */
  uploadedByAccount?: string;
  /** 有 url 时「查看/下载」走真实链接，否则为原型占位提示 */
  url?: string;
  /** 已删除的历史占位记录；物理移除的记录自然不参与计数。 */
  deleted?: boolean;
}

/** 上传链接的发出渠道（这条短链接是从哪个渠道发给客户的） */
export type AttachmentLinkSource = '工单短信' | '热线短信' | '在线短信';

/** 短链接下客户上传的单个文件 */
export interface AttachmentLinkFile {
  id: string;
  name: string;
  /** 文件备注 */
  note: string;
  uploadedAt: string;
  /**
   * 客户是否已把这个已上传的文件撤回（弹窗「是否删除」＝ 是）。
   * 记录仍保留并标出；查看、下载置灰，也不能勾进底部批量下载。
   */
  revoked: boolean;
}

/** 下发给客户的附件上传短链接（一条链接对应一次下发，客户可在有效期内上传多个文件） */
export interface AttachmentLinkRecord {
  id: string;
  /** 完整短链接 URL */
  url: string;
  /** 接收号码 */
  phone: string;
  /** 发送人姓名 */
  senderName: string;
  /** 发送人域账号 */
  senderAccount: string;
  sentAt: string;
  /** 该链接的发出渠道 */
  source: AttachmentLinkSource;
  /** 失效状态 */
  expired: boolean;
  /** 上传状态 */
  uploaded: boolean;
  /** 更新时间；未上传时为空 */
  updatedAt: string;
  /** 该链接下客户上传的文件 */
  files: AttachmentLinkFile[];
  /** 本链接下文件清单是否完整；未提供时沿用工单客户附件的加载范围。 */
  filesLoadState?: AttachmentLoadState;
}

/** 仅 complete 可作为全量数；调用方必须明确数据范围。 */
export type AttachmentLoadState = 'complete' | 'partial' | 'unknown' | 'loading' | 'error';

export interface AttachmentLoadScope {
  agent: AttachmentLoadState;
  customer: AttachmentLoadState;
}

export interface AttachmentFileCount {
  loaded: number;
  complete: boolean;
  /** 可确认至少已加载部分数据；未知、首次加载和失败不能当成 0。 */
  known: boolean;
}

/**
 * 工单详情附件数量聚合响应。生产由工单详情服务一次返回，不从附件明细或短链接逐条计算。
 * `loading/error` 只描述本次刷新状态；三处展示统一读取 agent/customer/total。
 */
export interface AttachmentCountSummary {
  agent: AttachmentFileCount;
  customer: AttachmentFileCount;
  total: AttachmentFileCount;
  status: 'loading' | 'ready' | 'partial' | 'error';
  refreshedAt?: string;
  errorMessage?: string;
}

export function emptyAttachmentCountSummary(
  status: AttachmentCountSummary['status'] = 'loading',
): AttachmentCountSummary {
  const unknown = (): AttachmentFileCount => ({ loaded: 0, complete: false, known: false });
  return {
    agent: unknown(),
    customer: unknown(),
    total: unknown(),
    status,
  };
}

/** 同一来源按稳定文件 ID 去重，冲突记录的删除/撤回标记优先；不同来源不合并。 */
export function countAttachmentFiles(
  records: readonly AttachmentHistoryRecord[],
  links: readonly AttachmentLinkRecord[],
  scope?: Partial<AttachmentLoadScope>,
): { agent: AttachmentFileCount; customer: AttachmentFileCount; total: AttachmentFileCount } {
  const agentFiles = new Map<string, boolean>();
  for (const file of records) {
    agentFiles.set(file.id, !!file.deleted || !!agentFiles.get(file.id));
  }
  const customerFiles = new Map<string, boolean>();
  for (const link of links) {
    for (const file of link.files) {
      customerFiles.set(file.id, file.revoked || !!customerFiles.get(file.id));
    }
  }
  const makeCount = (files: Map<string, boolean>, state?: AttachmentLoadState): AttachmentFileCount => ({
    loaded: [...files.values()].filter((removed) => !removed).length,
    complete: state === 'complete',
    known: state === 'complete' || state === 'partial',
  });
  const agent = makeCount(agentFiles, scope?.agent);
  // 链接分页与链接下文件分页任一不完整，客户文件数都只能展示已加载范围。
  const nestedIncomplete = links.some((link) => link.filesLoadState && link.filesLoadState !== 'complete');
  const customer = makeCount(customerFiles, nestedIncomplete && scope?.customer === 'complete' ? 'partial' : scope?.customer);
  return {
    agent,
    customer,
    total: {
      loaded: (agent.known ? agent.loaded : 0) + (customer.known ? customer.loaded : 0),
      complete: agent.complete && customer.complete,
      known: agent.known || customer.known,
    },
  };
}

export function attachmentCountLabel(
  count: AttachmentFileCount,
  status?: AttachmentCountSummary['status'],
): string {
  if (status === 'error') return '—';
  return count.complete ? String(count.loaded) : count.known ? `已加载 ${count.loaded}` : '—';
}

export type CustomerHistoryFilter = 'all' | 'unclaimed' | 'unresponded' | 'processing' | 'closed';

export interface CustomerHistoryTicket {
  id: string;
  no: string;
  title: string;
  status: string;
  statusColor: string;
  type: string;
  typeColor: string;
  typeBgColor: string;
  channel: string;
  date: string;
  summary: string;
  isProcessing: boolean;
  isClosed: boolean;
  isComplaint: boolean;
}

export interface CustomerHistoryData {
  customerName: string;
  totalCount: number;
  processingCount: number;
  closedCount: number;
  complaintCount: number;
  tickets: CustomerHistoryTicket[];
}

export interface OperationTabData {
  currentFlowNode: string;
  techDraft: TechProcessDraft;
  riskDraft: RiskMonitorDraft;
  flowHistory: FlowHistoryNode[];
  relatedTickets: RelatedTicketCard[];
  supplementRecords: SimpleRecord[];
  dunningRecords: SimpleRecord[];
  contactRecords: ContactRecord[];
  notifyRecords: NotifyRecord[];
  surveyRecords: SurveyRecord[];
  attachmentHistory: AttachmentHistoryRecord[];
  attachmentLinks: AttachmentLinkRecord[];
  /** 服务端聚合计数；主 Tab 与两个子页签只消费本字段，不遍历附件链接计算正式总数。 */
  attachmentCount?: AttachmentCountSummary;
  /** 当前附件清单范围；未提供时数量未知，禁止把空数组解释为全量 0。 */
  attachmentLoadScope?: Partial<AttachmentLoadScope>;
  customerHistory: CustomerHistoryData;
}
