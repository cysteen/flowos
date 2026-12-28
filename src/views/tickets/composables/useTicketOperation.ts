import { refundMonitorExamples } from '@/mock/refund/seedTickets';
import { flashSubmitterName, isFlashTicket } from '@/views/tickets/types/flash';
import { ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { message, Modal } from 'ant-design-vue';
import { TICKET_DETAIL, TIMELINE, SAMPLE_HANDLE_ENTRY_ID, applyKeChuangBusinessType, productHasAfterSaleService, isKeChuangProduct } from '@/mock/ticketDetail';
import type { TicketDetailMeta, ChildTicket, SlaClock } from '@/mock/ticketDetail';
import type { TimelineEntry } from '@/views/tickets/types/ticketDetail';
import type { TicketFlash } from '@/views/tickets/types/flash';
import {
  isFirstResponded, isSlaPaused, isTicketClosed, resolveStoppedClockStatus, ticketStatusDisplayName,
} from '@/views/tickets/types/ticket';
import { useFlashStore } from '@/stores/flash';
import { useXiaozhiStore } from '@/stores/xiaozhi';
import { XIAOZHI_CONFIRM_ACTOR, isXiaozhiTicket, type TicketXiaozhi } from '@/views/tickets/types/xiaozhi';
import { useRefundStore } from '@/stores/refund';
import { REFUND_STATUS_SYSTEM, isRefundTicket, type TicketRefund } from '@/views/tickets/types/refund';
import type { FeishuRecord } from '@/mock/ticketDetail';
import type { Ticket, Channel, TicketType, Priority, TicketStatus } from '@/views/tickets/types/ticket';
import { SEED_CLAIMED_TICKET_NOS, SEED_TICKET_NOS, TICKETS } from '@/mock/tickets';
import { TYPE_SAMPLES, typeSampleKey } from '@/mock/ticketTypeSamples';
import { buildCustomerInsight, daysBefore, type CustomerContactRow } from '@/mock/customerInsight';
import { sameMarkOf, sameMarkTickets } from './sameMarkTickets';

/** 客户全景「联系明细」联系方式列（客户全景页联系记录的类型 → 下钻表文案） */
const CONTACT_KIND_LABEL: Record<CustomerContactRow['kind'], string> = {
  call: '热线', im: '在线', sms: '短信', email: '邮件',
};
import { useUserStore } from '@/stores/user';
import { creationRevision } from '@/stores/creationLedger';
import { observeOperationDetail } from './createWorkSubmission';
import { useDerivedTicketStore } from '@/stores/derivedTickets';
import { useHandleLogStore } from '@/stores/handleLog';
import { delegateTargetLabel, useDelegateTaskStore } from '@/stores/delegateTasks';
import {
  ticketLatestHandlingItems,
  ticketProductIssue,
} from '@/views/tickets/utils/ticketOverview';
import { isSlaVoidStop } from '@/views/tickets/utils/ticketListCells';
import { flashSlaClocks } from '@/views/tickets/utils/slaClock';
import {
  currentSlaHold,
  ensureSlaLedger,
  reconcileTicketSlaScene,
  registerSlaTicketRows,
  slaLedgerRevision,
  syncDetailFromLedger,
} from '@/stores/slaLedger';
import { parseSlaBusinessEventAt } from '@/stores/slaLedgerState';
import { CAL_STANDARD_ID, calendarById } from '@/config/slaCalendars';
import {
  inferComplaintChannelSource,
  normalizeComplaintType,
  resolveTicketSourceForList,
} from '@/views/tickets/types/createTicket';
import { slaPauseSceneForStatus } from '@/config/slaTimingAdjustments';
import {
  applyOpAction,
  isAftersaleInbound,
  mapUserRole,
  nowWhen,
  pushEntry,
  type OpActionPayload,
  type SuspendInfo,
  type TicketOpState,
} from './opActions';
import { aftersaleInboundOperator, isAftersaleChainTicket, migrateAftersaleLink } from './aftersaleEvents';

/**
 * 同一售后单另一位上的活跃客服单（《【1025】》§5.2 / §5.4）：本单在来源位就找派生位，反之亦然。
 * hover 卡片只露单号 + 状态（页面展示名），不露内容。
 */
function findAftersalePeer(
  asNo: string,
  selfNo: string,
  selfSlot: 'source' | 'derived',
): { no: string; status: string } | undefined {
  const peer = TICKETS.find((x) => x.no !== selfNo
    && (selfSlot === 'source' ? x.aftersaleOriginNo === asNo : x.linkedAftersaleNo === asNo));
  return peer ? { no: peer.no, status: ticketStatusDisplayName(peer) } : undefined;
}

interface SlaBusinessEventRef {
  at: number;
  id: string;
}

function persistedEventAt(raw: string | undefined, referenceAt?: number): number | undefined {
  if (!raw?.trim()) return undefined;
  const absolute = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (absolute) {
    const [, y, m, d, h, min, s = '0'] = absolute;
    const parsed = new Date(Number(y), Number(m) - 1, Number(d), Number(h), Number(min), Number(s), 0);
    if (parsed.getFullYear() !== Number(y) || parsed.getMonth() !== Number(m) - 1
      || parsed.getDate() !== Number(d) || parsed.getHours() !== Number(h)
      || parsed.getMinutes() !== Number(min) || parsed.getSeconds() !== Number(s)) return undefined;
    return parsed.getTime();
  }
  if (!Number.isFinite(referenceAt)) return undefined;
  const parsed = parseSlaBusinessEventAt(raw, referenceAt!);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function matchesPauseBusinessEvent(status: string, entry: TimelineEntry): boolean {
  const text = `${entry.how} ${entry.what}`;
  if (status === '已挂起') return entry.action === 'hold' || /挂起.*审批通过|审批通过.*挂起/.test(text);
  if (status === '已升级产研') return entry.action === 'escalate' && /产研/.test(text);
  if (status === '已升级技术支持') return entry.action === 'escalate' && /技术支持/.test(text);
  if (status === '已转出') return entry.action === 'transfer' && /转售后|已转售后/.test(text);
  return false;
}

/** 详情补建暂停只能使用已持久化业务时间；取不到就保持现状，禁止用打开页面时间代替。 */
function persistedPauseBusinessEvent(
  ticket: Ticket | undefined,
  status: string,
  entries: TimelineEntry[],
): SlaBusinessEventRef | undefined {
  if (!ticket || !slaPauseSceneForStatus(status)) return undefined;
  const updatedAt = persistedEventAt(ticket.updatedAt);
  if (status === '已挂起') {
    const suspendedAt = persistedEventAt(ticket.suspendedAt, updatedAt);
    if (suspendedAt != null) return { at: suspendedAt, id: `hold:${ticket.no}:${ticket.suspendedAt}` };
  }
  const entry = [...entries].reverse().find((item) => matchesPauseBusinessEvent(status, item));
  const entryAt = persistedEventAt(entry?.when, updatedAt);
  if (entry && entryAt != null) return { at: entryAt, id: entry.id };
  return undefined;
}

// ---- 列表行 SLA 摘要 → 操作页时钟（保证工作台 ↔ 操作页状态一致，PRD §8.1/§8.2）----

/** 解析 'HH:MM:SS' / 'HH:MM' 为秒；解析失败返回 null */
function parseHms(text: string): number | null {
  const m = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text.trim());
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0);
}

/** 列表摘要剩余秒（'已超 HH:MM' → 负值；'已暂停'/'—' → null） */
function summaryRemainSec(t: Ticket): number | null {
  if (t.slaText.startsWith('已超')) {
    const s = parseHms(t.slaText.replace('已超', ''));
    return s == null ? null : -s;
  }
  return parseHms(t.slaText);
}

/** 按剩余秒 + 列表状态调校 total/warn，使表盘视觉态（正常/临期/超时）与列表一致 */
function tuneClock(c: SlaClock, rem: number, state: Ticket['slaState']): void {
  c.remainSec = rem;
  if (state === 'soon') {
    c.warnSec = Math.max(rem + 60, 900);
    c.totalSec = Math.max(rem * 3, 3600);
  } else if (state === 'overdue') {
    c.warnSec = 900;
    c.totalSec = Math.max(-rem * 2, 3600);
  } else {
    c.warnSec = Math.max(300, Math.min(1800, Math.floor(rem / 4)));
    c.totalSec = Math.max(rem * 2, 3600);
  }
}

/** 绝对时刻文案（今日 HH:MM / M/D HH:MM） */
function whenAt(ms: number): string {
  const d = new Date(ms);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? `今日 ${hm}` : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

/** 由起算时刻 + 总时限推算绝对截止文案（固定承诺截止点） */
function dueByFromStart(startMs: number, totalSec: number): string {
  return whenAt(startMs + totalSec * 1000);
}

/**
 * 由列表行 SLA 字段构建操作页双钟：
 * 已首响 → 摘要即解决钟、首响钟达标停表；未首响 → 摘要即首响钟（最急）、解决钟走独立字段；
 * 命中当前全局暂停规则（仅转售后）→ 未关闭的钟冻结；终态 → 双钟停表。
 */
function buildSlaClocks(t: Ticket): SlaClock[] {
  const responded = isFirstResponded(t);
  const solve: SlaClock = {
    label: '整单解决', kind: 'whole', phase: 'running',
    remainSec: 4 * 3600, totalSec: 8 * 3600, warnSec: 1800, dueBy: '',
  };
  const first: SlaClock = {
    label: '整单首响', kind: 'first', phase: 'running',
    remainSec: 12 * 60, totalSec: 1800, warnSec: 900, dueBy: '',
  };
  const summary = summaryRemainSec(t);

  // 首响终态：达标（绿）或超时后才响的未达标（红）
  const stopFirst = (wholeStart: number) => {
    first.phase = 'stopped';
    first.stopOutcome = t.firstRespBreached ? 'breached' : 'met';
    first.remainSec = t.firstRespBreached ? -300 : 300;
    first.closedAt = whenAt(wholeStart + (first.totalSec - first.remainSec) * 1000);
  };

  if (t.slaText === '—') {
    // 终态：双钟停表，按结果亮色（达标绿 / 未达标红 / 中止深灰）
    // 🔴 中止（升级派生、转出待回传、取消）**不是达标** —— 钟被掐断，本单从未被解决。
    //    判据取列表那一份 `isSlaVoidStop`，否则同一张单会在列表说「已停表」、在本页说「已达标」。
    solve.phase = 'stopped';
    solve.stopOutcome = t.solveBreached ? 'breached' : isSlaVoidStop(t) ? 'void' : 'met';
    if (t.solveBreached) solve.remainSec = -1800;
  } else if (isSlaPaused(t)) {
    // 命中已启用的计时调整场景：仅冻结仍在走的钟，已关闭的首响钟保持原结果。
    solve.phase = 'paused';
    solve.remainSec = 2 * 3600;
    solve.totalSec = 8 * 3600;
    solve.pausedAt = t.suspendedAt ?? t.updatedAt;
    if (!responded) {
      first.phase = 'paused';
      first.remainSec = 10 * 60;
      first.pausedAt = t.suspendedAt ?? t.updatedAt;
    }
  } else if (responded) {
    // 已首响：扁平摘要即解决钟
    if (summary != null) tuneClock(solve, summary, t.slaState);
  } else {
    // 未首响：扁平摘要即首响钟（最急钟）；解决钟走独立字段
    if (summary != null) tuneClock(first, summary, t.slaState);
    const rs = t.resolveSlaText ? parseHms(t.resolveSlaText) : null;
    if (rs != null) tuneClock(solve, rs, t.resolveSlaState ?? 'ok');
  }
  const wholeStart = Date.now() - (solve.totalSec - solve.remainSec) * 1000;
  if (responded || t.slaText === '—') stopFirst(wholeStart);
  if (solve.phase === 'stopped') {
    solve.closedAt = whenAt(wholeStart + (solve.totalSec - solve.remainSec) * 1000);
  }
  solve.dueBy = dueByFromStart(wholeStart, solve.totalSec);
  first.dueBy = dueByFromStart(wholeStart, first.totalSec);
  if (t.creationSla?.inheritedFromNo && t.creationSla.customer.clocks.length && t.slaText !== '—') {
    const inherited = JSON.parse(JSON.stringify(t.creationSla.customer.clocks)) as SlaClock[];
    for (const clock of inherited) clock.phase = clock.kind === 'first' && responded ? 'stopped' : isSlaPaused(t) ? 'paused' : 'running';
    return inherited;
  }
  return [solve, first];
}

type RuntimeNodePolicy = {
  no?: string;
  status?: string;
  priority?: number;
  types?: string[];
  channels?: string[];
  levels?: string[];
  products?: string[];
  templates?: string[];
  calendar?: string;
  respCalendar?: string;
  solveCalendar?: string;
  nodeSla?: Array<{
    node?: string;
    procLimit?: number;
    procUnit?: '分钟' | '小时' | '自然日';
    procCal?: string;
    procStart?: string;
    procEnd?: string;
  }>;
};

registerSlaTicketRows(TICKETS);

function scopeMatches(configured: string[] | undefined, actual: readonly string[]): boolean {
  if (!configured?.length || configured.includes('全部')) return true;
  return actual.some((value) => !!value && configured.includes(value));
}

function policyMatchesTicket(policy: RuntimeNodePolicy, ticket: Ticket, detail: TicketDetailMeta): boolean {
  const productValues = [ticket.businessType, ticket.productCategory, ticket.productLine, ticket.product, detail.businessType, detail.product.category, detail.product.name];
  return scopeMatches(policy.types, [ticket.type, detail.type])
    && scopeMatches(policy.channels, [ticket.channel, ticket.ticketSource ?? '', detail.channel, detail.source])
    && scopeMatches(policy.levels, ticket.customerTags ?? [])
    && scopeMatches(policy.products, productValues.filter((value): value is string => !!value))
    // A concrete template condition cannot be proven from the current ticket contract.
    // Treat it as non-matching rather than silently applying the wrong policy.
    && (!policy.templates?.length || policy.templates.includes('全部'));
}

function unitSeconds(value: number, unit: '分钟' | '小时' | '自然日' = '小时'): number {
  if (unit === '分钟') return value * 60;
  if (unit === '自然日') return value * 24 * 3600;
  return value * 3600;
}

/**
 * Processing-page runtime projection. The node clock is constructed here and then persisted by the ledger.
 * A node clock is created only from the first enabled policy whose configured dimensions
 * all match this ticket. Missing/invalid policy data never manufactures a fallback clock.
 */
function prepareRuntimeSlaClocks(detail: TicketDetailMeta, ticket: Ticket): void {
  let policy: RuntimeNodePolicy | undefined;
  try {
    const raw = localStorage.getItem('flowos-sla-policies:v1');
    const policies = raw ? JSON.parse(raw) as RuntimeNodePolicy[] : [];
    policy = policies
      .filter((item) => item.status === '启用' && item.nodeSla?.some((node) => node.node === '工单处理'))
      .sort((a, b) => (a.priority ?? Number.MAX_SAFE_INTEGER) - (b.priority ?? Number.MAX_SAFE_INTEGER))
      .find((item) => policyMatchesTicket(item, ticket, detail));
  } catch {
    policy = undefined;
  }
  // Whole-ticket clocks are contractual defaults and must enter the unified ledger
  // even in a clean session with no locally saved policy. Policy matching controls
  // only whether an additional node clock is created.
  const wholeCalendar = policy?.solveCalendar || policy?.calendar || CAL_STANDARD_ID;
  const firstCalendar = policy?.respCalendar || policy?.calendar || CAL_STANDARD_ID;
  detail.slaClocks.forEach((clock) => {
    const matchedCalendar = clock.kind === 'first' ? firstCalendar : wholeCalendar;
    if (clock.kind === 'first' || clock.kind === 'whole') clock.calendarName = matchedCalendar;
  });
  if (!policy) return;
  if (detail.slaClocks.some((clock) => clock.kind === 'node')) return;
  const configured = policy.nodeSla?.find((node) => node.node === '工单处理');
  if (!configured?.procLimit || configured.procLimit <= 0 || !configured.procCal || !calendarById(configured.procCal)) return;
  const calendarId = configured.procCal;
  const totalSec = unitSeconds(configured.procLimit, configured.procUnit ?? '小时');
  const whole = detail.slaClocks.find((clock) => clock.kind === 'whole');
  const phase = whole?.phase ?? 'running';
  const remainSec = phase === 'stopped' ? 0 : Math.min(totalSec, Math.max(0, whole?.remainSec ?? totalSec));
  detail.slaClocks.push({
    label: '工单处理 · 节点处理',
    kind: 'node',
    phase,
    remainSec,
    totalSec,
    warnSec: Math.max(15 * 60, Math.floor(totalSec / 4)),
    dueBy: whole?.dueBy ?? '',
    calendarName: calendarId,
    startEvent: configured.procStart || '节点领取',
    endEvent: configured.procEnd || '离开节点',
    stopOutcome: phase === 'stopped' ? whole?.stopOutcome : undefined,
  });
}

/** 工单行上这几种在办子状态直接同步到详情（置灰判定依赖它们） */
const ROW_GRAY_STATUSES: TicketStatus[] = ['未认领', '待响应', '调研中', '申请挂起中', '申请关闭中', '申请强结中', '业务动作审核中', '已委派'];

export function useTicketOperation() {
  const user = useUserStore();
  const route = useRoute();
  const derivedTickets = useDerivedTicketStore();
  const flash = useFlashStore();
  const xiaozhi = useXiaozhiStore();
  xiaozhi.hydrate();
  const refund = useRefundStore();
  const handleLog = useHandleLogStore();
  const delegateTasks = useDelegateTaskStore();
  const detail = ref<TicketDetailMeta>(JSON.parse(JSON.stringify(TICKET_DETAIL)));
  const timeline = ref<TimelineEntry[]>([...TIMELINE]);
  const opState = ref<TicketOpState>('processing');
  const suspendInfo = ref<SuspendInfo | null>(null);
  /** 上一次载入的工单号（区分换单与同单重载） */
  let loadedNo = '';

  /** 按列表点击的工单号解析对应工单，覆盖样例 detail 的头部与类型，
   *  使处理页（Tab① 表单结构）随工单类型而变。匹配不到则回退样例。 */
  function loadDetail(no: string) {
    // 换单（不是同一张单的重载）：本页时间线须按新单重起，见下方样例履历那一支
    const switched = no !== loadedNo;
    loadedNo = no;
    const base = JSON.parse(JSON.stringify(TICKET_DETAIL)) as TicketDetailMeta;
    /** 载入时现算出的履历（如升级后的关联降级），取代工单行上那份 */
    let eventTimelineOverride: TimelineEntry[] | undefined;
    // 静态数据源优先；查不到再问运行时派生的那批（风险评估判「升级」派生出的新投诉单）。
    // 两处不互相覆盖：派生单只补静态那批没有的号。
    const found = TICKETS.find((x) => x.no === no) ?? derivedTickets.find(no) ?? refundMonitorExamples.find(x => x.no === no);
    /*
     * **本次会话里被升级派生走的原单**：把升级台账那一笔叠回工单对象上。
     *
     * 【为什么要叠】评估判「升级」会造出一张新投诉单，可原单那一头此前一个字都没写回去 ——
     * 打开原单仍是「处理中」、可编辑、没有接管横幅，而同一页「评估结果」区块写着
     * 「原单落『已升级投诉』」。一页之内两种说法，且实际状态是错的那一种。
     *
     * 【为什么叠在这里而不是改 TICKETS】`TICKETS` 是静态样本，改它会把样本改脏且刷新即回滚。
     * 叠成一个**本地副本**之后，下面 `t.escalatedToNo` 那一支（830 的既有链路）
     * 原封不动就把状态、关联位、接管横幅、整页只读全部走完，本函数不必再写一行状态逻辑。
     *
     * 🔴 **同时把 SLA 摘要按停表写**：升级投诉是终态，钟要停（与 `mock/tickets.ts` 里
     * 那张预置的已升级单同一副写法）。只改状态不停钟，页头会出现「已升级投诉 + 剩 3 小时」。
     */
    const runtimeEscalatedNo = found && !found.escalatedToNo
      ? derivedTickets.escalatedToNoOf(found.no)
      : undefined;
    const t: Ticket | undefined = runtimeEscalatedNo && found
      ? {
        ...found,
        escalatedToNo: runtimeEscalatedNo,
        slaText: '—',
        slaSub: '已升级投诉·停表',
        slaState: 'ok',
      }
      : found;
    // 回退样例是**静默的**：页面照常渲染演示单，只有地址栏还留着那个查不到的号，
    // 于是"多行点开是同一张单"这种配错很难被发现。开发态先把它喊出来。
    // 不做用户可见提示：班组看板 / 运营监控 / 客户视图的下钻明细目前也有大量非真实单号，
    // 弹提示会在那些页面刷屏 —— 要报错得先把那几份 mock 一起对齐真单。
    if (!t && import.meta.env.DEV) {
      console.warn(`[useTicketOperation] 工单号 ${no} 不在工单数据源中，已回退演示单`);
    }
    if (t) {
      base.no = t.no;
      base.title = t.title;
      base.type = t.type;
      base.channel = t.channel;
      base.priority = t.priority;
      base.lastHandler = t.assignee;
      base.groupId = t.groupId;
      base.groupNames = t.groupNames;
      base.customer.name = t.customer;
      base.product.name = t.product;
      // 售后能力取产品属性，科创标识单独按本单业务线判断。
      base.product.afterSaleEnabled = productHasAfterSaleService(t.product);
      base.product.isKeChuang = isKeChuangProduct(t.businessLine);
      base.productBg = t.productBg;
      // 非样例工单：不继承 TICKET_DETAIL 的投诉台账/外投标记（否则任意单都会显示 12315 等样例字段）
      if (t.no !== TICKET_DETAIL.no) {
        base.complaint = {
          categories: [],
          complaintType: '',
          platforms: [],
          receivedAt: '',
          priorFeedback: '',
          serviceReview: '',
        };
        base.isExternalAppeal = false;
        if (t.productCategory) base.product.category = t.productCategory;
        if (t.sn) base.product.sn = t.sn;
      }
      // 工单来源：与列表同一解析口径（优先 ticketSource，缺省由接入渠道反推）
      base.source = resolveTicketSourceForList(t);
      base.isExternalAppeal = base.source === '外投渠道';
      // 结案方式随列表行带入：底栏动作集按它收窄（直接结案＝不下送、不升级、不挂起、不转派）
      base.closureMode = t.closureMode;
      // 列表未带来源但已有外投/内投平台台账 → 反推来源，避免补充弹窗缺「平台/编号」区
      const inferredSource = inferComplaintChannelSource(
        base.source,
        base.complaint.platforms,
        base.isExternalAppeal,
      );
      if (inferredSource) {
        base.source = inferredSource;
        if (inferredSource === '外投渠道') base.isExternalAppeal = true;
      }
      if (t.complaintType) base.complaint.complaintType = normalizeComplaintType(t.complaintType);
      if (t.complaintPlatforms?.length) {
        base.complaint.platforms = t.complaintPlatforms.map((r) => ({ ...r, complaintContent: r.complaintContent ?? '' }));
      }
      if (t.priorFeedback) base.complaint.priorFeedback = t.priorFeedback;
      if (t.serviceReview) base.complaint.serviceReview = t.serviceReview;
      if (t.complaintReceiveTime) base.complaint.receivedAt = t.complaintReceiveTime;
      /*
       * 建单投诉一类 / 二类（含风险评估判「升级」时评估弹窗里补的那两项，
       * 见 `composables/useEscalateComplaintFields.ts`）是建单分类，与处理页投诉分类三级树不是一套：
       * 只读带到「工单信息」卡，不写进 `complaint.categories`，处理页分类由处理人自选。
       */
      base.createComplaintL1 = t.complaintL1 ?? '';
      base.createComplaintL2 = t.complaintL2 ?? '';
      if (t.externalComplaintCategories?.length) base.complaint.categories = JSON.parse(JSON.stringify(t.externalComplaintCategories));
      base.serviceComplaintCategory = t.serviceComplaintCategory ?? '';
      // D3 外投演示单：投诉渠道记录 + 分类与 PRD 附录一致，便于验「补充投诉信息」全字段
      if (t.no === 'IFLYTS-20260817-00001') {
        base.complaint.categories = [
          { cat1: '服务与运营问题', cat2: '服务质量' },
        ];
        base.complaint.platforms = [
          {
            platform: '黑猫消费者服务平台',
            complaintNo: 'HM20260817001',
            complaintContent: '客户在黑猫投诉售后承诺未兑现，要求今日内书面回复',
          },
          {
            platform: '市场监管12315平台',
            complaintNo: 'AH12315-20260817088',
            complaintContent: '同步向 12315 提交产品质量投诉，要求书面答复',
          },
          {
            platform: '全国消协智慧315平台',
            complaintNo: '',
            complaintContent: '消协平台已登记，暂未下发编号',
          },
        ];
      }
      base.escalatedFromNo = t.escalatedFromNo; // 升级派生单：回溯「升级自」来源
      // 依据基线 §1：升级目标已进状态（已升级技术支持 / 已升级产研），
      // 「在不在三线手上」（决定「退回」出不出）直接读状态，不再另带 escalateTarget 字段
      /*
       * 关联关系**按列表行重建，不继承样例工单**。
       * 之前直接沿用 TICKET_DETAIL 的 childTickets/linkedRecords，导致随便点开一张单
       * 都显示「关联 3」——而关联位是 1:1，一张单最多一个父单 + 一个子单。
       */
      base.childTickets = [];
      base.linkedRecords = [];
      base.linkedAftersale = undefined;
      /*
       * 停表单（列表 SLA 摘要为「—」）：详情状态要同步成**终态子状态**，
       * 否则处理页仍显示「处理中」，补充/催单的承接分流（§5.2）判不出来。
       *
       * ⚠️ 这里**不能一律写「已关闭」**。「已关闭」在基线 §1 里是一个具体子状态
       * ——关闭工单审批通过，只对做过「关闭工单」的单成立；强结的单是「已强结」、
       * 跑完流程正常收口的是「已结案」。按动作标记反推，见 resolveStoppedClockStatus。
       */
      if (t.slaText === '—' && !t.escalatedToNo) {
        base.status = isTicketClosed(t.nodeStatus)
          ? t.nodeStatus
          : resolveStoppedClockStatus(t);
        opState.value = 'closed';
      }
      // 因升级投诉而关闭：状态置「已升级投诉」+ 只留指向新单的关联 → 处理页整页只读 + 接管横幅
      if (t.escalatedToNo) {
        base.childTickets = [];
        base.linkedRecords = [{
          no: t.escalatedToNo,
          // 前缀按**这一跳落的是哪一态**写，与下面那行状态同一条判据：
          // 第一跳（非投诉 → 投诉）派生的是内投单，硬写「外投·」会让关联卡上出现
          // 「已升级为 … 外投·xxx」而状态栏写着「已升级投诉」，一屏两说
          title: `${t.ticketSource === '外投渠道' ? '外投' : '投诉'}·${t.title}`,
          tag: '升级投诉',
          meta: `${(t.updatedAt ?? '').slice(5, 10)} ${t.assignee ?? ''} 升级`,
        }];
        base.linkedAftersale = undefined;
        // 基线 ※26：本单所占那一位（来源位 / ④ 的派生位）的关联已随升级迁到新投诉单，
        // 原单只留「关联降级」履历（不静默丢）
        if (t.linkedAftersaleNo || t.aftersaleOriginNo) {
          eventTimelineOverride = migrateAftersaleLink(t, t.escalatedToNo, {
            who: '系统', role: '系统', at: t.updatedAt ?? '',
          }).from.eventTimeline;
        }
        // 依据基线 §1「一跳一态」：原单是外投单则是第二跳（已升级外投），否则是第一跳
        base.status = t.escalatedToExternal || t.ticketSource === '外投渠道' ? '已升级外投' : '已升级投诉';
        opState.value = 'closed';
      }
      // 终态原单升级过：状态不变，只留指向新单的关联
      if (t.escalatedLinkNo && !t.escalatedToNo) {
        const linked = TICKETS.find((x) => x.no === t.escalatedLinkNo);
        base.linkedRecords = [{
          no: t.escalatedLinkNo,
          title: linked?.title ?? t.escalatedLinkNo,
          tag: '升级投诉',
          meta: `${(linked?.createdAt ?? '').slice(5, 10)} 升级`,
        }];
      }
      base.feishuSync = 'none';
      base.feishuRecords = [];
      base.productIssue = ticketProductIssue(t);
      // 刷机单走 SLA 账本（D-01：页头与列表同源）；历史快照仍可由列表行摘要反推构造。
      base.slaClocks = flashSlaClocks(t) ?? buildSlaClocks(t);
      if (t.nodeStatus === '自动刷机中') {
        // 刷机单推送后等待回传（930 M9）：仅操作区冻结，SLA 继续计时。
        base.status = '自动刷机中';
        opState.value = 'transferred';
      } else if (isSlaPaused(t)) {
        base.status = '已挂起';
        opState.value = 'suspended';
      } else {
        opState.value = 'processing';
        // 未认领 / 待响应 / 调研中 / 审核中四态 / 已委派：页头与按钮判定取工单行子状态，
        // 不落样例的「处理中」（《【1025】》§2.1 置灰列，验收 #3；待响应＝基线 ※5 取消门控）。
        // `slaText !== '—'`：停表单已在上面落成终态，不能拿行上残留的在办子状态覆写回去
        // （刷机 / 小智单另由 applyFlashRow / applyXiaozhiRow 按工单行直写，不受此限）
        if (ROW_GRAY_STATUSES.includes(t.nodeStatus) && !t.escalatedToNo && t.slaText !== '—') base.status = t.nodeStatus;
      }
      suspendInfo.value = null;
      // 已转出：非诉转售后后原单不关闭，留在「我的任务」等售后终态回传（D11）。
      // 🔴 **投诉单永不冻结**（1025）：投诉单有关联售后＝①格「关联售后」，保持原状态、照常可操作，
      // 只挂关联卡片；只有非诉单才因关联售后进「已转出」。
      // 结案后关联照常展示、照常参与按钮判定（§2.3，基线 ※7）
      if (t.linkedAftersaleNo && !t.escalatedToNo) {
        const isComplaint = t.type === '投诉';
        base.linkedAftersale = {
          no: t.linkedAftersaleNo,
          status: t.linkedAftersaleStatus ?? '处理中',
          serviceType: t.linkedAftersaleServiceType ?? '寄修检测',
          serviceMethod: '寄修',
          createdAt: t.updatedAt ?? t.createdAt ?? '',
          fromComplaint: isComplaint,
          slot: 'source',
          relation: 'source',
          peer: findAftersalePeer(t.linkedAftersaleNo, t.no, 'source'),
        };
        if (!isComplaint && t.nodeStatus === '已转出') {
          base.status = '已转出';
          opState.value = 'transferred';
        }
      }
      // 售后转回后重派（AS_RETURNED，见 aftersaleEvents.ts）：子状态取工单行（未认领 / 处理中），关联位保持活跃
      base.returnedFromAftersale = !!t.returnedFromAftersale;
      // 售后转入（③④）的新单同样取工单行子状态：未认领进池时页头不能落样例的「处理中」（§4.1 / §4.3）
      if ((t.returnedFromAftersale || isAftersaleInbound(base)) && t.tab !== 'done') base.status = t.nodeStatus;
      // 售后转入（③④）：本单占该售后单的客服派生位，正常在跑，不进「已转出」
      if (t.aftersaleOriginNo && !t.escalatedToNo) {
        base.linkedAftersale = {
          no: t.aftersaleOriginNo,
          title: t.aftersaleOriginTitle,
          status: t.aftersaleOriginStatus ?? '已转回客服',
          serviceType: t.aftersaleOriginServiceType ?? '寄修检测',
          serviceMethod: '寄修',
          createdAt: t.createdAt ?? '',
          fromComplaint: t.type === '投诉',
          slot: 'derived',
          // 存量单没写关系类型时按工单类型兜底（投诉＝③ 升级投诉转入，其余＝④ 转咨询转入）
          relation: t.aftersaleRelation ?? (t.type === '投诉' ? 'escalated' : 'converted'),
          peer: findAftersalePeer(t.aftersaleOriginNo, t.no, 'derived'),
          resultCount: t.aftersaleResultCount ?? 0,
        };
      }
      // 售后转入的单页头「建单人」显示售后侧操作人（§4.1 / §4.3）
      const asOperator = isAftersaleInbound(base) ? aftersaleInboundOperator(t) : undefined;
      if (asOperator) {
        base.builder = asOperator;
        base.builderShort = asOperator;
      }
      // 建单时间取工单行（售后转入＝事件到达建单的时刻），与履历首条「创建工单」一致，不落样例时刻
      if ((isAftersaleInbound(base) || isAftersaleChainTicket(t)) && t.createdAt) {
        base.createdAt = t.createdAt;
        base.createdAtFull = t.createdAt;
      }
      if (t.flash) applyFlashRow(base, t);
      if (isXiaozhiTicket(t)) applyXiaozhiRow(base, t);
      if (isRefundTicket(t) && t.refund) applyRefundRow(base, t);
      // 与刷机单弱关联的投诉单（1013 A21）：关联卡指回刷机单
      const flashNo = t.type === '投诉' ? flash.flashNoLinkedTo(t.no) : undefined;
      if (flashNo) {
        const src = TICKETS.find((x) => x.no === flashNo);
        base.linkedRecords = [
          ...base.linkedRecords,
          { no: flashNo, title: src?.title ?? flashNo, tag: '关联刷机单', meta: `${(t.createdAt ?? '').slice(5, 16)} 关联` },
        ];
      }
      // 与个册退费单弱关联的投诉单（1120 第 6 章）：关联卡指回个册退费单，点开只读查看退费进度
      const refundNo = t.type === '投诉' ? refund.refundNoLinkedTo(t.no) : undefined;
      if (refundNo) {
        const src = TICKETS.find((x) => x.no === refundNo);
        base.linkedRecords = [
          ...base.linkedRecords,
          { no: refundNo, title: src?.title ?? refundNo, tag: '关联个册退费单', meta: `${(t.createdAt ?? '').slice(5, 16)} 关联` },
        ];
      }
      // 与小智工单弱关联的投诉单（用户 2026-10-26）：关联卡指回小智工单，两单各自流转
      const xiaozhiNo = t.type === '投诉' ? xiaozhi.xiaozhiNoLinkedTo(t.no) : undefined;
      if (xiaozhiNo) {
        const src = TICKETS.find((x) => x.no === xiaozhiNo);
        base.linkedRecords = [
          ...base.linkedRecords,
          { no: xiaozhiNo, title: src?.title ?? xiaozhiNo, tag: '关联小智工单', meta: `${(t.createdAt ?? '').slice(5, 16)} 关联` },
        ];
      }
      if (t.problemDesc?.trim()) {
        base.demand = t.problemDesc.trim();
      }
      base.demandAttachments = t.problemDescAttachments?.length ? [...t.problemDescAttachments] : [];
      base.latestHandling = ticketLatestHandlingItems(t);
    }
    // 委派：有待处理子任务即委派中（主责不变）
    const delegatePending = t ? delegateTasks.pendingOf(t.no) : [];
    if (delegatePending.length) {
      const batch = delegateTasks.currentBatchOf(t!.no);
      base.delegateInfo = {
        mode: batch[0].mode,
        targets: batch.map(delegateTargetLabel).join('、'),
        operator: batch[0].operator,
        at: batch[0].batchAt,
      };
      base.status = '已委派';
    }
    // 按类型覆盖概要（无工单级文案时回退类型样例）
    const sample = TYPE_SAMPLES[typeSampleKey(base)]?.detail;
    if (!t?.problemDesc?.trim() && sample?.demand) base.demand = sample.demand;
    if (sample?.insight) base.insight = sample.insight;
    if (sample?.aiInsight) base.aiInsight = sample.aiInsight;
    // 客服⇄售后链路上的单：问题描述与 AI 洞察的工单摘要取本单，不落类型样例（客户维度的摘要保留）
    if (isAftersaleChainTicket(t)) {
      if (!t.problemDesc?.trim()) base.demand = t.title;
      base.product.issueTags = base.product.isKeChuang && t.type === '咨询' && t.aftersaleRelation === 'converted'
        ? [t.problemL1, t.problemL2, t.problemL3].filter((s): s is string => !!s?.trim())
        : [];
      if (t.createdAt) base.issueOccurredAt = t.createdAt;
      base.aiInsight = {
        customerBrief: base.aiInsight.customerBrief,
        ticketBrief: `${t.type}单，${t.title}`,
        suggestion: t.linkedAftersaleNo || t.aftersaleOriginNo ? '结合关联售后单状态跟进处理' : '核实诉求后跟进处理',
      };
      if (!t.flash) applyChainOwnProfile(base, t);
    }
    // 种子以外的单（新建、关联投诉建出的投诉单等）：页头、侧栏、客户全景、AI 洞察只取本单，不并入样例单
    if (t && !t.flash && !isXiaozhiTicket(t) && !SEED_TICKET_NOS.has(t.no)) applyOwnTicket(base, t);
    if (t?.flash) applyFlashOverview(base, t);
    if (t && isXiaozhiTicket(t)) applyXiaozhiOverview(base, t);
    // 个册退费单页头建单时间到秒（1120，同刷机单取值）：取建单履历的秒级时刻，取不到回落工单行
    if (t && isRefundTicket(t) && t.refund) {
      base.createdAtFull = t.eventTimeline?.find((e) => e.action === 'create')?.when ?? base.createdAtFull;
    }
    // 客户全景「同类单」格（10-23）：刷机 / 小智 / 个册退费单按标识计该客户名下的同标识单，不按工单类型「咨询」计
    if (t && sameMarkOf(t)) base.insight = { ...base.insight, sameTypeCount: sameMarkTickets(t).length };
    if (t?.creationLinks?.length) base.linkedRecords = [...base.linkedRecords.filter((link) => !t.creationLinks?.some((r) => r.no === link.no && r.tag === link.tag)), ...JSON.parse(JSON.stringify(t.creationLinks))];
    if (t?.inheritedEscalation) {
      base.feishuSync = t.feishuSync ?? t.inheritedEscalation.feishuSync ?? 'none';
      base.feishuFeedbackNo = t.inheritedEscalation.feishuFeedbackNo;
      base.feishuWorkItemId = t.inheritedEscalation.feishuWorkItemId;
      base.feishuRecords = JSON.parse(JSON.stringify(t.inheritedEscalation.feishuRecords ?? []));
    }
    if (t?.creationSupplements) base.insight.supplementCount = t.creationSupplements.length;
    applyKeChuangBusinessType(base);
    if (t) prepareRuntimeSlaClocks(base, t);
    ensureSlaLedger(base);
    const persistedEntries = eventTimelineOverride ?? t?.eventTimeline ?? [];
    const persistedSceneEvent = persistedPauseBusinessEvent(t, base.status, persistedEntries);
    if (persistedSceneEvent) {
      reconcileTicketSlaScene(
        base.no,
        '',
        base.status,
        persistedEntries,
        persistedSceneEvent.at,
        persistedSceneEvent.id,
      );
    } else if (slaPauseSceneForStatus(base.status) && import.meta.env.DEV) {
      console.warn(`[useTicketOperation] ${base.no} 缺少 ${base.status} 的真实业务事件时间，未补建 SLA 暂停`);
    }
    syncDetailFromLedger(base);
    const persistedHold = currentSlaHold(base.no);
    if (persistedHold?.scene === 'hold') {
      opState.value = 'suspended';
      suspendInfo.value = {
        reason: '审批通过',
        detail: '',
        operator: base.lastHandler ?? '—',
        at: new Date(persistedHold.startedAt).toLocaleString('zh-CN', { hour12: false }),
      };
    }
    detail.value = base;
    if (t?.flash) projectFlashTimeline(t.no, true);
    // 小智单：履历以小智链路为准（建单 / 自动流转 / 回传），不沿用类型样例履历
    else if (t && isXiaozhiTicket(t)) projectXiaozhiTimeline(t.no, true);
    // 售后回传 / 关联迁移写在工单行上的履历（aftersaleEvents.ts），并入本页履历
    else {
      const entries = eventTimelineOverride ?? t?.eventTimeline ?? [];
      // 客服⇄售后链路上的单（1025）：履历只取本单自己的事件，不沿用样例单的履历，
      // 否则别的单的「升级售后」「升级投诉」等样例条目会混进来，与本单的关联位自相矛盾
      // （含关联已被同位降级 / 迁走、只剩售后履历的旧单：履历条目 id 以 `as-` 起头，见 aftersaleEvents.ts）
      // 处理表单保存落下的「工单处理」履历（刷新后仍在，见 stores/handleLog.ts）
      const saved = t ? [...handleLog.entriesOf(t.no), ...delegateTasks.logsOf(t.no)] : [];
      // 只有种子里已有处理人的单才并入样例履历（含样例「工单处理」条目）；待领种子单、本会话新建 / 关联建出的单
      // 只取本单事件（D3：「最新处理」不出样例处理内容，与处理表单空白一致）
      const ownOnly = !!t && !SEED_CLAIMED_TICKET_NOS.has(t.no);
      const hasSlaScenarioHistory = entries.some((entry) => entry.action === 'slaPause' || entry.action === 'slaResume');
      if (t && (ownOnly || hasSlaScenarioHistory || isAftersaleChainTicket(t) || entries.some((e) => e.id.startsWith('as-')))) {
        const own = [...entries, ...saved].map((e) => ({ ...e }));
        const hasCreate = own.some((e) => e.action === 'create');
        timeline.value = hasCreate || !t.createdAt ? own : [{
          id: `tl-${t.no}-create`, category: 'node', action: 'create', who: '系统', role: '系统', systemActor: true,
          how: '创建工单', what: `客户经${t.channel}渠道反馈问题，系统生成工单。`, when: t.createdAt,
        }, ...own];
        return;
      }
      // 换单即按新单重起样例履历（F11）：同一页签切单时不带上一张单的履历条目（刷机 / 小智 / 链路单已各自重置）
      if (switched) timeline.value = [...TIMELINE];
      alignSampleHandleEntry(typeSampleKey(base));
      const seen = new Set(timeline.value.map((e) => e.id));
      [...entries, ...saved].forEach((e) => { if (!seen.has(e.id)) timeline.value.push({ ...e }); });
    }
  }

  /**
   * 样例履历里那条「工单处理」种子（`SAMPLE_HANDLE_ENTRY_ID`）是四类型共用的，
   * 其问题原因 / 处理结果按本单类型的表单预填对齐 —— 「最新处理」卡与 Tab① 表单同一段文字。
   */
  function alignSampleHandleEntry(key: string) {
    const draft = TYPE_SAMPLES[key]?.processDraft;
    if (!draft) return;
    timeline.value = timeline.value.map((e) => (e.id !== SAMPLE_HANDLE_ENTRY_ID ? e : {
      ...e,
      changes: e.changes?.map((c) => {
        if (c.field === '处理结果' && draft.processResult) return { ...c, to: draft.processResult };
        if (c.field === '问题原因' && draft.problemCause) return { ...c, to: draft.problemCause };
        return c;
      }),
    }));
  }

  /**
   * 刷机单的页头 / 速览带 / 侧栏取值与刷机种子单自洽（X5 / X7）：建单人取刷机履历的建单操作人，
   * 建单时间取工单行，客户与产品取工单行与刷机信息，不沿用投诉样例的台账。
   */
  function applyFlashOverview(base: TicketDetailMeta, t: Ticket) {
    const f = t.flash!;
    // 用户提报单页头建单人显示提报用户信息（PRD §5.1，1021）；坐席代建显示建单坐席
    const creatorName = f.state.creator === '用户提报' ? flashSubmitterName(t) : (flash.creatorNameOf(t.no) ?? '—');
    const createdAt = t.createdAt ?? '';
    // 页面展示的时刻统一「年-月-日 时:分:秒」（1021）：取建单履历的秒级时刻，取不到回落工单行
    const createdAtSec = flash.timelineOf(t.no).find((e) => e.action === 'create')?.when ?? createdAt;
    base.builder = creatorName;
    base.builderShort = creatorName;
    base.createdAt = createdAt;
    base.createdAtFull = createdAtSec;
    base.issueOccurredAt = createdAtSec;
    base.businessType = t.businessType ?? '教育';
    base.businessLine = '教育业务线';
    base.attachments = [];
    base.product.name = f.info.productModel;
    if (t.productCategory) base.product.category = t.productCategory;
    base.product.sn = f.info.sn;
    base.product.tags = [];
    // 问题标签取工单行上的问题分类三级（1013 A5）
    base.product.issueTags = [t.problemL1, t.problemL2, t.problemL3].filter((s): s is string => !!s?.trim());
    const phone = (t.customerPhone ?? '').replace(/^(\d{3})(\d{4})(\d{4})$/, '$1 $2 $3');
    // 客户信息卡取客户档案（PRD §5.1 侧栏沿用客户信息卡，F10）；学校所在地区只在刷机信息里出现
    base.customer = {
      name: t.customer,
      types: ['G个人用户'],
      gender: t.customerGender ?? '—',
      contacts: phone ? [{ type: 'phone', value: phone }] : [],
      region: t.customerRegion ?? '—',
      address: t.customerAddress ?? '—',
    };
    base.agent = null;
    // 客户全景下钻：本客户名下只有这一张刷机单；类型列取工单类型（刷机单＝咨询，1013 A1）
    const selfRow = { cells: [t.no, t.type, createdAt, t.nodeStatus, t.nodeStatus], ticketNo: t.no };
    base.insightDetails = {
      contact: { ...base.insightDetails.contact, rows: [] },
      history: { ...base.insightDetails.history, rows: [selfRow] },
      complaint: { ...base.insightDetails.complaint, rows: [] },
      recent30: { ...base.insightDetails.recent30, rows: [selfRow] },
    };
    const similar = TICKETS.find((x) => isFlashTicket(x) && x.no !== t.no && x.nodeStatus === '已结案');
    base.similarTicket = similar
      ? { no: similar.no, title: similar.title, similarity: '相似 90%·已解决', solution: '方案：自动刷机接收成功，回访确认已解决' }
      : base.similarTicket;
    base.knowledge = ['教育刷机单处理指引', '刷机包接收失败排查（未开机 / 未联网 / 版本不符）'];
    base.aiSummary = `${f.info.studentType}${f.info.studentName}（${f.info.schoolName}）申请刷机，刷机原因：${f.info.reason}；设备 ${f.info.productModel}，SN ${f.info.sn}。`;
    base.aiInsight = {
      customerBrief: '教育用户，首次提报刷机申请',
      ticketBrief: f.state.handoffReason
        ? `${f.info.studentType}刷机申请，转人工原因：${f.state.handoffReason}`
        : `${f.info.studentType}刷机申请，按自动刷机结果跟进`,
      suggestion: '核对刷机信息与失败原因后处理',
    };
  }

  /**
   * 右侧栏客户信息卡只取本单工单行的客户与联系手机号，不并入样例单的客户档案与代报人。
   * 种子以外的单（本会话新建、关联投诉 / 升级等建出的单）与客服⇄售后链路单都走这里。
   */
  function applyOwnCustomer(base: TicketDetailMeta, t: Ticket) {
    const phone = (t.customerPhone ?? '').replace(/^(\d{3})(\d{4})(\d{4})$/, '$1 $2 $3');
    base.customer = {
      name: t.customer,
      types: ['G个人用户'],
      gender: t.customerGender ?? '—',
      contacts: phone ? [{ type: 'phone', value: phone }] : [],
      region: t.customerRegion ?? '—',
      address: t.customerAddress ?? '—',
    };
    base.agent = null;
  }

  /**
   * 种子以外的单（本会话新建、关联投诉 / 升级等建出的单）：除客户卡外，页头建单人 / 建单时间、
   * 侧栏「工单信息」、客户全景计数与下钻、AI 洞察一律取本单工单行，不落样例单（TICKET_DETAIL / 类型样例）。
   * - 建单人取本单履历首条「创建工单」的操作人，建单时间取工单行；
   * - 客户全景按本单手机号从工单库现算（与客户全景页同一份索引）；
   * - AI 洞察由本单字段生成，没有样例文案。
   */
  function applyOwnTicket(base: TicketDetailMeta, t: Ticket) {
    applyOwnCustomer(base, t);
    const creator = t.eventTimeline?.find((e) => e.action === 'create')?.who ?? '—';
    const createdAt = t.createdAt ?? '—';
    base.builder = creator;
    base.builderShort = creator;
    base.createdAt = createdAt;
    base.createdAtFull = createdAt;
    base.issueOccurredAt = t.problemOccurredAt || '—';
    base.businessType = t.businessType || '—';
    base.businessLine = t.businessLine || '—';
    base.attachments = [];
    base.product.name = t.product || '—';
    base.product.category = t.productCategory || '—';
    base.product.sn = t.sn || '—';
    base.product.tags = [];
    base.product.issueTags = [t.problemL1, t.problemL2, t.problemL3].filter((s): s is string => !!s?.trim());
    base.demand = t.problemDesc?.trim() || t.title;

    // 客户全景：按本单手机号从工单库现算；号码查不到时只计本单
    const insight = buildCustomerInsight((t.customerPhone ?? '').replace(/\D/g, ''));
    const ownRow = { no: t.no, type: t.type as string, createdAt: t.createdAt ?? '', statusText: ticketStatusDisplayName(t) };
    const rows = insight?.tickets.length
      ? insight.tickets.map((r) => ({ no: r.no, type: r.type, createdAt: r.createdAt, statusText: r.statusText }))
      : [ownRow];
    const toRow = (r: typeof ownRow) => ({ cells: [r.no, r.type, r.createdAt, r.statusText, r.statusText], ticketNo: r.no });
    const recent = rows.filter((r) => !!r.createdAt && daysBefore(r.createdAt) <= 30);
    const complaints = rows.filter((r) => r.type === '投诉');
    const contacts = insight?.contacts ?? [];
    base.insight = {
      contactCount: contacts.length,
      historyCount: rows.length,
      complaintCount: complaints.length,
      sameTypeCount: rows.filter((r) => r.type === t.type).length,
      recent30Count: recent.length,
      dunningCount: 0,
      supplementCount: 0,
      dunningReadCount: 0,
      supplementReadCount: 0,
      relatedCount: base.childTickets.length + base.linkedRecords.length + (base.linkedAftersale ? 1 : 0),
    };
    base.insightDetails = {
      contact: {
        ...base.insightDetails.contact,
        rows: contacts.map((c) => ({
          cells: [CONTACT_KIND_LABEL[c.kind], c.when, '—', c.operator, '—', '—', '—', c.summary],
          ...(c.ticketNo ? { ticketNo: c.ticketNo } : {}),
        })),
      },
      history: { ...base.insightDetails.history, rows: rows.map(toRow) },
      complaint: { ...base.insightDetails.complaint, rows: complaints.map(toRow) },
      recent30: { ...base.insightDetails.recent30, rows: recent.map(toRow) },
    };

    // AI 洞察 / AI 助手：只由本单字段生成，不带样例单的相似单与知识条目
    base.similarTicket = undefined;
    base.knowledge = [];
    base.aiSummary = base.demand;
    base.aiInsight = {
      customerBrief: rows.length > 1
        ? `名下共 ${rows.length} 张工单${complaints.length ? `，其中投诉 ${complaints.length} 张` : ''}`
        : '首次来单',
      ticketBrief: `${t.type}单，${t.title}`,
      suggestion: '核实诉求后跟进处理',
    };
  }

  /**
   * 客服⇄售后链路上的单（1025）：右侧栏客户信息、代报人、工单信息与客户全景的本单计数取本单工单行，
   * 不落样例单的客户档案。售后建单弹窗的联系人预填读的就是这里（《【1025】》§2.2）。
   */
  function applyChainOwnProfile(base: TicketDetailMeta, t: Ticket) {
    applyOwnCustomer(base, t);
    base.businessType = t.businessType ?? '—';
    base.businessLine = t.businessLine ?? '—';
    base.product.name = t.product;
    base.product.category = t.productCategory ?? '—';
    base.product.sn = t.sn ?? '—';
    base.product.tags = [];
    // 本单维度计数：补充 / 催单取本单记录（链路单不推样例进线事件，起始为 0）；
    // 关联取关联单 Tab 实际挂出的行数，由处理页随 Tab 同步（TicketOperationView）
    base.insight = {
      ...base.insight,
      dunningCount: 0,
      supplementCount: 0,
      dunningReadCount: 0,
      supplementReadCount: 0,
      relatedCount: (t.linkedAftersaleNo || t.aftersaleOriginNo ? 1 : 0) + (t.succeedsFromNo || t.succeededByNo ? 1 : 0),
    };
  }

  /**
   * 刷机单：把工单库那一行的状态 / 处理人 / 刷机字段组同步到详情（930 教育刷机单）。
   * 状态直接取子状态；轻量态按冻结语义映射：自动刷机中 / 已转出 → transferred，调研中 → resolved。
   */
  function applyFlashRow(base: TicketDetailMeta, t: Ticket) {
    base.lastHandler = t.assignee;
    base.groupId = t.groupId;
    base.groupNames = t.groupNames;
    base.isFlash = isFlashTicket(t);
    base.flash = JSON.parse(JSON.stringify(t.flash)) as TicketFlash;
    // 售后回传刷新的关联售后卡片状态（售后处理完唤起原单后为「已完成」，PRD §7.1）
    if (base.linkedAftersale && t.linkedAftersaleStatus && base.linkedAftersale.no === t.linkedAftersaleNo) {
      base.linkedAftersale = { ...base.linkedAftersale, status: t.linkedAftersaleStatus };
    }
    // 关联投诉（弱关联，1013 A21）：关联卡按刷机字段组上的投诉单号重建，两单各自流转
    const linkedNos = t.flash?.state.linkedComplaintNos ?? [];
    if (linkedNos.length) {
      base.linkedRecords = [
        ...base.linkedRecords.filter((r) => r.tag !== '关联投诉'),
        ...linkedNos.map((no) => {
          const c = TICKETS.find((x) => x.no === no);
          return { no, title: c?.title ?? no, tag: '关联投诉', meta: `${(c?.createdAt ?? '').slice(5, 16)} 关联` };
        }),
      ];
    }
    // 已升级派生走了的单：终态与只读态由 `t.escalatedToNo` 那一支判定（见上）。
    // 工单行的子状态还停在在办态时**不能拿它覆写回去** —— 那正是「已升级投诉」被写回
    // 「待响应」、底栏跟着放出来的由来；已写到终态的照常同步。
    if (t.escalatedToNo) {
      if (isTicketClosed(t.nodeStatus)) {
        base.status = t.nodeStatus;
        opState.value = 'closed';
      }
      return;
    }
    base.status = t.nodeStatus;
    if (t.nodeStatus === '自动刷机中' || t.nodeStatus === '已转出') opState.value = 'transferred';
    else if (t.nodeStatus === '调研中') opState.value = 'resolved';
    // 审核中三态 / 已挂起（通用动作经刷机服务同步回工单库后，M4b-2）
    else if (['申请挂起中', '申请关闭中', '申请强结中'].includes(t.nodeStatus)) opState.value = 'review';
    else if (t.nodeStatus === '已挂起') opState.value = 'suspended';
    else if (isTicketClosed(t.nodeStatus)) opState.value = 'closed';
    else opState.value = 'processing';
  }

  /**
   * 个册退费单：工单库那一行的状态 / 处理人 / 退费字段组同步到详情（1120）。
   * 「系统退费中」冻结语义同「已转出」（底栏只留保存）；调研中 → resolved；终态 → closed。
   */
  function applyRefundRow(base: TicketDetailMeta, t: Ticket) {
    base.lastHandler = t.assignee;
    base.groupId = t.groupId;
    base.groupNames = t.groupNames;
    base.isRefund = true;
    base.refund = JSON.parse(JSON.stringify(t.refund)) as TicketRefund;
    const linkedNos = t.refund?.state.linkedComplaintNos ?? [];
    if (linkedNos.length) {
      base.linkedRecords = [
        ...base.linkedRecords.filter((r) => r.tag !== '关联投诉'),
        ...linkedNos.map((no) => {
          const c = TICKETS.find((x) => x.no === no);
          return { no, title: c?.title ?? no, tag: '关联投诉', meta: `${(c?.createdAt ?? '').slice(5, 16)} 关联` };
        }),
      ];
    }
    base.status = t.nodeStatus;
    if (t.nodeStatus === REFUND_STATUS_SYSTEM) opState.value = 'transferred';
    else if (t.nodeStatus === '调研中') opState.value = 'resolved';
    else if (isTicketClosed(t.nodeStatus)) opState.value = 'closed';
    else opState.value = 'processing';
  }

  /**
   * 小智单的产研链路映射进详情（1130 小智工单 D6 / 一·补 B5）。
   *
   * 「产研反馈」Tab 复用的是 `feishuSync` / `feishuRecords` 那一套（05 原型落点 §三），
   * 故小智单的 `rdSync` / `rdRecords` 在这里投到同一对字段上 —— Tab 组件不必认两套数据源。
   *
   * ⚠️ `rdSync = 'closed'` 只说明**产研那张反馈单**办结了，**本单可能还没结** ——
   * 要等校代确认（B5）。故本单的开 / 结一律看 `nodeStatus`，不要拿 `feishuSync` 反推。
   */
  function applyXiaozhiRow(base: TicketDetailMeta, t: Ticket) {
    base.lastHandler = t.assignee;
    base.groupId = t.groupId;
    base.groupNames = t.groupNames;
    base.isXiaozhi = true;
    base.xiaozhi = JSON.parse(JSON.stringify(t.xiaozhi)) as TicketXiaozhi;
    base.feishuSync = t.xiaozhi?.rdSync ?? 'none';
    base.feishuRecords = JSON.parse(JSON.stringify(t.xiaozhi?.rdRecords ?? [])) as FeishuRecord[];
    base.feishuFeedbackNo = t.xiaozhi?.rdFeedbackNo;
    // 关联投诉（弱关联，用户 2026-10-26）：关联卡按小智字段组上的投诉单号重建，写法同刷机 / 个册退费
    const linkedNos = t.xiaozhi?.linkedComplaintNos ?? [];
    if (linkedNos.length) {
      base.linkedRecords = [
        ...base.linkedRecords.filter((r) => r.tag !== '关联投诉'),
        ...linkedNos.map((no) => {
          const c = TICKETS.find((x) => x.no === no);
          return { no, title: c?.title ?? no, tag: '关联投诉', meta: `${(c?.createdAt ?? '').slice(5, 16)} 关联` };
        }),
      ];
    }
    base.status = t.nodeStatus;
    if (isTicketClosed(t.nodeStatus)) opState.value = 'closed';
  }

  /**
   * 小智单的页头 / 速览带 / 侧栏取值与小智种子单自洽（形制同 `applyFlashOverview`）：
   * 建单人取小智履历的建单操作人、建单时间取工单行、业务类型取工单行（教育，D4）、
   * 产品与问题分类取工单行、工单来源 IM（D24）—— 不沿用类型样例的台账，
   * 否则页头会出现「建单人：李一线 / 业务类型：学习机」这类与本单对不上的取值。
   */
  function applyXiaozhiOverview(base: TicketDetailMeta, t: Ticket) {
    const createEvent = xiaozhi.timelineOf(t.no).find((e) => e.action === 'create');
    const creatorName = createEvent?.who ?? '—';
    const createdAt = t.createdAt ?? '';
    // 页面展示的时刻统一「年-月-日 时:分:秒」（1021）：取建单履历的秒级时刻，取不到回落工单行。
    // 工单行的 `createdAt` 只到分（种子与 `inferCreatedAtFromNo` 都是 16 位），直接拿它填页头会丢秒。
    const createdAtSec = createEvent?.when ?? createdAt;
    base.builder = creatorName;
    base.builderShort = creatorName;
    base.createdAt = createdAt;
    base.createdAtFull = createdAtSec;
    base.issueOccurredAt = createdAtSec;
    // 「期望解决时间」字段已随 main 的 `ce5b668b` 从 `TicketDetailMeta` 整个清掉，这里原本那行
    // `base.expectedResolve = '—'` 随之删除 —— 字段没了，置值也无处可落。
    base.businessType = t.businessType ?? '教育';
    base.businessLine = '教育业务线';
    base.attachments = [];
    base.product.name = t.product ?? '';
    if (t.productCategory) base.product.category = t.productCategory;
    base.product.sn = t.sn ?? '';
    base.product.tags = [];
    base.product.issueTags = [t.problemL1, t.problemL2, t.problemL3].filter((s): s is string => !!s?.trim());
    const phone = (t.customerPhone ?? '').replace(/^(\d{3})(\d{4})(\d{4})$/, '$1 $2 $3');
    base.customer = {
      name: t.customer,
      types: ['G个人用户'],
      gender: '—',
      contacts: phone ? [{ type: 'phone', value: phone }] : [],
      region: '—',
      address: '—',
    };
    base.agent = null;
    const selfRow = { cells: [t.no, t.type, createdAt, t.nodeStatus, t.nodeStatus], ticketNo: t.no };
    base.insightDetails = {
      contact: { ...base.insightDetails.contact, rows: [] },
      history: { ...base.insightDetails.history, rows: [selfRow] },
      complaint: { ...base.insightDetails.complaint, rows: [] },
      recent30: { ...base.insightDetails.recent30, rows: [selfRow] },
    };
    base.knowledge = ['小智工单处理指引', '产研问题单提交要素与办结确认流程'];
    base.aiSummary = t.problemDesc ?? t.title;
    base.aiInsight = {
      customerBrief: '教育用户（校代 / 渠道商），经小智在线进线',
      ticketBrief: t.title,
      // 待提报人确认期间本单仍在「已升级产研」，但该跟进的是确认而不是产研（一·补 B5；称谓照 B19）
      suggestion: t.xiaozhi?.confirmState === '未确认'
        ? `产研已办结，待${XIAOZHI_CONFIRM_ACTOR}确认是否解决`
        : '按产研反馈进度跟进',
    };
    base.latestHandling = xiaozhiLatestHandling(t.no);
  }

  /** 「最新处理」取小智履历里的处理登记，不落类型样例 */
  function xiaozhiLatestHandling(no: string): TicketDetailMeta['latestHandling'] {
    return xiaozhi.timelineOf(no)
      .filter((e) => e.category === 'handle' || e.category === 'node')
      .slice(-2)
      .reverse()
      .map((e) => ({ who: e.who, role: e.role, action: e.how, when: e.when, text: e.what }));
  }

  /**
   * 小智链路履历投影进本页时间线（记录源 `stores/xiaozhi.ts`）。按条目 id 幂等，形制同刷机。
   */
  function projectXiaozhiTimeline(no: string, reset = false) {
    const entries = xiaozhi.timelineOf(no).map((e) => (e.role === '系统' ? { ...e, systemActor: true } : { ...e }));
    if (reset) {
      timeline.value = entries;
      return;
    }
    const seen = new Set(timeline.value.map((e) => e.id));
    entries.forEach((e) => { if (!seen.has(e.id)) timeline.value.push(e); });
  }

  /**
   * 刷机链路履历投影进本页时间线（记录源 `stores/flash.ts`）。按条目 id 幂等：
   * 首次打开刷机单时以刷机履历为准（不沿用其他类型的样例履历），之后只追加新条目。
   */
  function projectFlashTimeline(no: string, reset = false) {
    // 操作人为「系统」的刷机事件卡片头显示系统头像（PRD §11.2）
    // 用户提报单的建单事件操作人与页头建单人同口径（PRD §5.1 / 附录 B，1021）；记录源里仍存姓名，建单人判定不受影响
    const row = TICKETS.find((x) => x.no === no);
    const byUser = row?.flash?.state.creator === '用户提报';
    const entries = flash.timelineOf(no).map((e) => {
      if (e.role === '系统') return { ...e, systemActor: true };
      if (byUser && row && e.action === 'create') return { ...e, who: flashSubmitterName(row) };
      return { ...e };
    });
    if (reset) {
      timeline.value = entries;
      return;
    }
    const seen = new Set(timeline.value.map((e) => e.id));
    entries.forEach((e) => { if (!seen.has(e.id)) timeline.value.push(e); });
  }

  watch(
    () => route.params.ticketNo as string,
    (no) => { if (no) loadDetail(no); },
    { immediate: true },
  );

  // 刷机服务写回工单库后（回传结果、转人工、重推），本页同步状态与履历，不整页重载
  watch(
    () => flash.revisionOf(detail.value.no),
    () => {
      const t = TICKETS.find((x) => x.no === detail.value.no);
      if (!t?.flash) return;
      applyFlashRow(detail.value, t);
      detail.value.slaClocks = flashSlaClocks(t) ?? buildSlaClocks(t);
      projectFlashTimeline(t.no);
    },
  );

  // 个册退费服务写回工单库后（移动工单 H5 提交、产线结果回写、调剂、下送），本单按工单库现值重载
  watch(
    () => refund.revisionOf(detail.value.no),
    () => {
      const t = TICKETS.find((x) => x.no === detail.value.no);
      if (!t || !isRefundTicket(t)) return;
      loadDetail(t.no);
    },
  );

  // 小智服务写回工单库后（自动流转、产研回传、校代确认、超时自动结案），本页同步状态与履历，不整页重载
  watch(
    () => xiaozhi.revisionOf(detail.value.no),
    () => {
      const t = TICKETS.find((x) => x.no === detail.value.no);
      if (!t || !isXiaozhiTicket(t)) return;
      applyXiaozhiRow(detail.value, t);
      projectXiaozhiTimeline(t.no);
    },
  );
  // 子任务全部处理完或被撤销：本单回处理中（协办人提交、其他视角撤销都走这里）
  watch(
    () => delegateTasks.pendingOf(detail.value.no).length,
    (n) => {
      if (n || !detail.value.delegateInfo) return;
      detail.value.delegateInfo = null;
      if (detail.value.status === '已委派') detail.value.status = '处理中';
    },
  );

  watch(detail, (value) => observeOperationDetail(value), { deep: true, immediate: true, flush: 'sync' });
  watch(
    () => detail.value.status,
    (nextStatus, previousStatus) => {
      if (!detail.value.no || !previousStatus || nextStatus === previousStatus) return;
      const ticket = TICKETS.find((item) => item.no === detail.value.no);
      const persistedSceneEvent = persistedPauseBusinessEvent(ticket, nextStatus, timeline.value);
      const sourceEntry = [...timeline.value].reverse().find((entry) => entry.category !== 'sla');
      const eventAt = persistedSceneEvent?.at ?? persistedEventAt(sourceEntry?.when, Date.now());
      const eventId = persistedSceneEvent?.id ?? sourceEntry?.id;
      if (slaPauseSceneForStatus(nextStatus) && !persistedSceneEvent) {
        if (import.meta.env.DEV) console.warn(`[useTicketOperation] ${detail.value.no} 的 ${nextStatus} 状态缺少可验证业务事件，未创建 SLA 暂停`);
        return;
      }
      if (eventAt == null || !eventId) {
        if (import.meta.env.DEV) console.warn(`[useTicketOperation] ${detail.value.no} 的 ${previousStatus} -> ${nextStatus} 缺少可验证业务事件，未调整 SLA`);
        return;
      }
      const result = reconcileTicketSlaScene(
        detail.value.no,
        previousStatus,
        nextStatus,
        timeline.value,
        eventAt,
        eventId,
      );
      if (result && !result.ok) {
        message.error(nextStatus === '处理中' ? 'SLA 恢复失败，请稍后重试' : 'SLA 暂停失败，请稍后重试');
        return;
      }
      if (result?.code === 'compensation-pending') {
        message.warning('业务操作已成功，SLA 暂停失败，系统正在补偿');
      } else if (result?.code === 'technical-exception') {
        message.error('业务操作已成功，SLA 暂停补偿长期失败，已记录技术异常');
      }
      syncDetailFromLedger(detail.value);
    },
    { flush: 'post' },
  );
  watch(slaLedgerRevision, () => {
    if (!detail.value.no || !syncDetailFromLedger(detail.value)) return;
    const row = TICKETS.find((ticket) => ticket.no === detail.value.no);
    row?.eventTimeline
      ?.filter((entry) => entry.action === 'slaPause' || entry.action === 'slaResume')
      .forEach((entry) => {
        if (!timeline.value.some((current) => current.id === entry.id)) timeline.value.push({ ...entry });
      });
    const hold = currentSlaHold(detail.value.no);
    if (hold?.scene === 'hold') {
      opState.value = 'suspended';
      suspendInfo.value = {
        reason: '审批通过',
        detail: '',
        operator: detail.value.lastHandler ?? '—',
        at: new Date(hold.startedAt).toLocaleString('zh-CN', { hour12: false }),
      };
    } else if (!hold && opState.value === 'suspended') {
      opState.value = isTicketClosed(detail.value.status as TicketStatus) ? 'closed' : 'processing';
      suspendInfo.value = null;
    }
  });
  watch(creationRevision, () => { if (loadedNo) loadDetail(loadedNo); });

  const draftSavedAt = ref<string | null>(null);

  function dispatch(raw: Record<string, unknown>) {
    const payload = raw as OpActionPayload;
    const operator = user.name;
    const role = mapUserRole(user.roleKey);

    if (payload.type === '保存草稿') {
      const now = new Date();
      draftSavedAt.value = `${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`;
      // 保存并登记：若已填写处理内容，追加一条「处理登记」进处理履历
      if (payload.process?.summary) {
        const handle: Omit<TimelineEntry, 'id' | 'when'> = {
          category: 'handle', action: 'handle', who: operator, role,
          how: '工单处理', what: payload.process.summary,
          attachment: payload.process.attachment,
          changes: payload.process.changes,
        };
        // 持久化：刷机单写进刷机履历（随刷机缓存落库，处理页经版本号重投影）；其余单落处理履历缓存
        if (detail.value.isFlash) flash.logProcess(detail.value.no, { name: operator, role }, handle);
        else handleLog.append(detail.value.no, pushEntry(timeline.value, handle));
        message.success('已保存并登记处理进展');
      } else {
        message.success('已保存，可稍后继续处理');
      }
      return;
    }

    const result = applyOpAction(
      detail.value, timeline.value, opState.value, suspendInfo.value,
      payload, operator, role,
    );
    if (result.refused) {
      message.warning(result.message);
      return;
    }
    opState.value = result.opState;
    suspendInfo.value = result.suspendInfo;
    message.success(result.message);
  }

  function confirmWithdraw() {
    Modal.confirm({
      title: '撤回操作',
      content: '将撤回上一流转操作，工单回到上一处理节点。确定撤回？',
      okText: '确认撤回',
      cancelText: '取消',
      onOk: () => dispatch({ type: '撤回' }),
    });
  }

  function addChildTicket(ticket: Ticket) {
    const operator = user.name;
    const role = mapUserRole(user.roleKey);
    const now = new Date();
    const child: ChildTicket = {
      no: ticket.no,
      title: ticket.title,
      time: `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${operator}`,
      typeTag: '子单',
      statusTag: '未认领',
      typeColor: '#A855F7',
      statusColor: '#1A6FFF',
    };
    detail.value.childTickets.unshift(child);
    pushEntry(timeline.value, {
      category: 'node',
      action: 'create',
      who: operator,
      role,
      how: '创建子单',
      what: `创建子工单 ${ticket.no}「${ticket.title}」，关联主单 ${detail.value.no}。`,
    });
  }

  /**
   * 升级投诉：把升级生成的新投诉单登记为关联单 + 写「关联单」履历（PRD §4.3/§5.1）。
   * 原单的关闭与状态流转走 dispatch({ type: '升级投诉' })。
   */
  function addEscalatedComplaint(ticket: Ticket, target: string, note: string) {
    const operator = user.name;
    const role = mapUserRole(user.roleKey);
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    detail.value.linkedRecords.unshift({
      no: ticket.no,
      title: ticket.title,
      tag: '升级投诉',
      meta: `${month}-${day} ${operator} 升级为${target}`,
    });
    pushEntry(timeline.value, {
      category: 'relate',
      action: 'relate',
      who: operator,
      role,
      how: '升级投诉',
      what: `原单升级为${target}，已生成新投诉单并双向关联。升级原因：${note}`,
      relatedTicket: {
        no: ticket.no,
        title: ticket.title,
        type: '投诉',
        typeColor: '#EF4444',
        status: '未认领',
        statusColor: '#1A6FFF',
        builder: operator,
        createdAt: nowWhen(),
      },
    });
  }

  function addReopenTicket(ticket: Ticket) {
    const operator = user.name;
    const role = mapUserRole(user.roleKey);
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    detail.value.linkedRecords.unshift({
      no: ticket.no,
      title: ticket.title,
      tag: 'Reopen',
      meta: `${month}-${day} ${operator} reopen`,
    });
    pushEntry(timeline.value, {
      category: 'node',
      action: 'create',
      who: operator,
      role,
      how: '重新建单',
      what: `Reopen 创建工单 ${ticket.no}「${ticket.title}」，关联原单 ${detail.value.no}。`,
    });
  }

  /** 按工单库现值重载本单（处理页内领取老四类工单后用） */
  function reloadDetail() {
    loadDetail(detail.value.no);
  }

  return {
    detail, timeline, opState, suspendInfo, draftSavedAt,
    dispatch, confirmWithdraw, addChildTicket, addReopenTicket, addEscalatedComplaint, reloadDetail,
  };
}
