/**
 * 智能派单（【1215】智能派单 PRD，P0）—— 类型与常量。
 *
 * 只放数据形状与口径常量；运行时状态、种子与派单引擎在 `stores/dispatch.ts`。
 * 章节号均指《【1215】智能派单 产品需求文档(PRD)》。
 */
import type { Priority, TicketStatus, TicketType } from './ticket';

/* ------------------------------------------------------------------ */
/* 基础枚举                                                             */
/* ------------------------------------------------------------------ */

/** 派单方式（第 5 章）。取较严者，严格程度：自动派单 < 混合派单 < 人工派单 */
export type PoolMode = '自动派单' | '混合派单' | '人工派单';
export const POOL_MODES: PoolMode[] = ['自动派单', '混合派单', '人工派单'];
const MODE_RANK: Record<PoolMode, number> = { 自动派单: 0, 混合派单: 1, 人工派单: 2 };
/** 取较严者（5.1） */
export function stricterMode(...modes: PoolMode[]): PoolMode {
  return modes.reduce<PoolMode>((a, b) => (MODE_RANK[b] > MODE_RANK[a] ? b : a), '自动派单');
}

/** 留池工单的派单状态（2.5 / 4.5）：只有自动派单没人可接时为排队中；混合派单、人工派单下为空 */
export type DispatchStatus = '排队中';

/**
 * 坐席状态（5.5）：与顶栏话务条联动。系统自动分派只判断是否已签入，签出以外的状态均可参与；
 * 人工领取仍要求“就绪”。
 */
export type SignInStatus = '未就绪' | '就绪' | '小休' | '签出';
export const SIGN_IN_STATUSES: SignInStatus[] = ['就绪', '未就绪', '小休', '签出'];

/** 熟练度（6.4）。正式产品取值统一为新手、熟练、专家；新增坐席默认新手。 */
export type Proficiency = '新手' | '熟练' | '专家';
export const PROFICIENCIES: Proficiency[] = ['新手', '熟练', '专家'];
export const DEFAULT_PROFICIENCY: Proficiency = '新手';
/** 仅用于读取历史缓存；不得作为新配置或界面选项写入。 */
export type LegacyProficiency = '初级';
export type StoredProficiency = Proficiency | LegacyProficiency;
export function normalizeProficiency(value: StoredProficiency | null | undefined): Proficiency {
  if (value === '初级' || value == null) return DEFAULT_PROFICIENCY;
  return value;
}

/**
 * 可派单角色（1.1 / 7.1）。用 PRD 的角色名而不是 RoleKey：
 * 「小智工单处理人」「二线刷机处理人」不是系统角色，是在对应组里的二线专员岗位。
 */
export type DispatchRole =
  | '二线专员'
  | '小智工单处理人'
  | '二线刷机处理人'
  | '技术支持'
  | '班组长'
  | '客诉专员'
  | '督导'
  | '运营'
  | '管理员';
export const DISPATCH_ROLES: DispatchRole[] = [
  '二线专员', '小智工单处理人', '二线刷机处理人', '技术支持', '班组长', '客诉专员', '督导', '运营', '管理员',
];
/** 二线工单处理角色（除技术支持外的全部派单角色）：原处理人只认这些角色（4.3）；技术支持组池另只认技术支持 */
export const SECOND_LINE_ROLES: DispatchRole[] = DISPATCH_ROLES.filter((r) => r !== '技术支持');
/** 管理角色：个人开关默认关闭（8.1 / 澄清 #68） */
export const MANAGEMENT_ROLES: DispatchRole[] = ['班组长', '客诉专员', '督导', '运营', '管理员'];

/** 角色基准值默认值（7.1） */
export const DEFAULT_ROLE_BASE: Record<DispatchRole, number> = {
  二线专员: 10, 小智工单处理人: 10, 二线刷机处理人: 10,
  技术支持: 8,
  班组长: 5, 客诉专员: 5, 督导: 5, 运营: 5, 管理员: 5,
};
/** 熟练度系数默认值（7.1）；历史“初级”键仅用于兼容旧缓存读取。 */
export type ProficiencyCoefficientMap = Record<Proficiency, number> & Record<LegacyProficiency, number>;
export const DEFAULT_PROFICIENCY_COEF: ProficiencyCoefficientMap = { 新手: 0.6, 熟练: 1, 专家: 1.3, 初级: 0.6 };
export function normalizeProficiencyCoefficients(raw: Partial<Record<StoredProficiency, number>> | null | undefined): ProficiencyCoefficientMap {
  const beginner = Number(raw?.新手 ?? raw?.初级);
  const skilled = Number(raw?.熟练);
  const expert = Number(raw?.专家);
  const normalized = {
    新手: Number.isFinite(beginner) ? beginner : DEFAULT_PROFICIENCY_COEF.新手,
    熟练: Number.isFinite(skilled) ? skilled : DEFAULT_PROFICIENCY_COEF.熟练,
    专家: Number.isFinite(expert) ? expert : DEFAULT_PROFICIENCY_COEF.专家,
  };
  return { ...normalized, 初级: normalized.新手 };
}

/** 客户类型（3.3 / 6.1 七项） */
export const DISPATCH_CUSTOMER_TYPES = ['个人用户', '家长', '学生', '经销商', '内部员工', '老师', '终端用户'];
/** 工单类型（PRD 含「表扬」；原型建单只有四类，表扬留作取值） */
export const DISPATCH_TICKET_TYPES: (TicketType | '表扬')[] = ['咨询', '投诉', '建议', '商机', '表扬'];
/** 工单优先级 → PRD 口径（紧急 / 高 / 中 / 低），入池规则与选单次序共用 */
export const PRIORITY_LEVEL: Record<Priority, '紧急' | '高' | '中' | '低'> = { P0: '紧急', P1: '高', P2: '中', P3: '低' };

/* ------------------------------------------------------------------ */
/* 维度取值                                                             */
/* ------------------------------------------------------------------ */

/**
 * 产品取值：可混选产品分类与产品名称（3.1 / 6.1）。`name` 为空＝选了整个分类（含其下全部产品）。
 */
export interface ProductPick {
  category: string;
  name?: string;
}

/**
 * 问题分类取值：节点路径，一级 / 二级 / 三级，用两侧带空格的「 / 」连接（`PROBLEM_PATH_SEP`，分类名本身可含「/」），
 * 如 `功能异常 / 播放问题`；分类只读引用问题分类管理（`stores/problemTags`）。
 * 选上级节点即含其全部下级（3.1 / 6.1）。
 */
export type ProblemPath = string;

/**
 * 人员画像单维取值（6.1）：`null`＝未设（画像未配置），`'any'`＝不限，数组＝指定值集合（至少一项）。
 */
export type DimSel<T> = null | 'any' | T[];

/** 派单能力配置。`skills` 为本期个人技能；其余五维仅用于兼容历史缓存。 */
export interface AgentProfile {
  skills?: 'any' | { businessType: string; productCategory: string }[];
  businessTypes: DimSel<string>;
  ticketTypes: DimSel<string>;
  products: DimSel<ProductPick>;
  problems: DimSel<ProblemPath>;
  customerTypes: DimSel<string>;
}
export type ProfileDimKey = keyof AgentProfile;
export const PROFILE_DIMS: { key: ProfileDimKey; label: string }[] = [
  { key: 'businessTypes', label: '业务类型' },
  { key: 'ticketTypes', label: '工单类型' },
  { key: 'products', label: '产品' },
  { key: 'problems', label: '问题分类' },
  { key: 'customerTypes', label: '客户类型' },
];
/** 新增坐席：五维均为空，即未配置（6.3） */
export function emptyProfile(): AgentProfile {
  return { businessTypes: null, ticketTypes: null, products: null, problems: null, customerTypes: null };
}
/** 派单能力已配置：新口径判断个人技能；旧数据仍兼容五维画像。 */
export function isProfileConfigured(p: AgentProfile): boolean {
  if (p.skills !== undefined) return p.skills === 'any' || p.skills.length > 0;
  return PROFILE_DIMS.every((d) => p[d.key] !== null);
}

/* ------------------------------------------------------------------ */
/* 入池规则（第 3 章）                                                   */
/* ------------------------------------------------------------------ */

/** 入池规则七维度：每维为空数组即不限（3.1） */
export interface PoolRuleConditions {
  businessTypes: string[];
  ticketTypes: string[];
  problems: ProblemPath[];
  products: ProductPick[];
  ticketSources: string[];
  customerTypes: string[];
  priorities: Priority[];
}
export function emptyPoolRuleConditions(): PoolRuleConditions {
  return { businessTypes: [], ticketTypes: [], problems: [], products: [], ticketSources: [], customerTypes: [], priorities: [] };
}

export interface PoolRule {
  /** 数据所属租户；规则优先级和名称只在租户内判重 */
  tenantId: string;
  id: string;
  /** 最多 30 字；租户内不重复 */
  name: string;
  /** 正整数 1–999，数值小者优先，不可重复 */
  priority: number;
  conditions: PoolRuleConditions;
  /** 目标池（工单池 id；只可选启用中的池，3.3） */
  poolId: string;
  enabled: boolean;
  /** 迁移来源（3.4）；人工新增为空 */
  migratedFrom?: '问题分类处理组' | '规则引擎派单';
  updatedBy: string;
  updatedAt: string;
}

/** 默认池：综合处理组池（3.1 未命中落默认池，也是兜底池） */
export const DEFAULT_POOL_ID = 'general';
export const DEFAULT_POOL_LABEL = '综合处理组';

/**
 * 固定落点池及「停用」悬停提示：不可停用，处理组不能移出最后一名成员；这些组的固定落点始终是初始池，同组新建的池不作固定落点。
 */
export const PROTECTED_POOL_TIP: Record<string, string> = {
  [DEFAULT_POOL_ID]: '默认池是未匹配入池规则工单的落点，不可停用',
  tech: '技术支持组池是升级三线的落点，不可停用',
  xiaozhi: '小智工单处理组池是小智工单的落点，不可停用',
  'edu-flash': '教育刷机处理组池是二线刷机单的落点，不可停用',
  edu: '教育支持组池是个册退费工单的落点，不可停用',
};
export function isProtectedPool(id: string): boolean {
  return id in PROTECTED_POOL_TIP;
}

/** 工单池扫描间隔（分钟）：固定，不可配 */
export const SCAN_INTERVAL_MINUTES = 5;
/** 未领取工单滞留超过此时长（小时）汇总提醒班组长 */
export const STALL_REMIND_HOURS = 4;

/* ------------------------------------------------------------------ */
/* 人 · 组 · 池                                                          */
/* ------------------------------------------------------------------ */

/** 派单侧的处理组（用户分组中的派单组，沿用 `POOL_GROUPS`）：候选成员、归属组与班组长取自这里 */
export interface DispatchGroup {
  /** 数据所属租户；读取、变更和导出必须与当前 actor.tenantId 一致 */
  tenantId: string;
  id: string;
  label: string;
  /** 班组长姓名（滞留提醒、指派权限） */
  leaders: string[];
}

/** 工单池状态（14.3）：无启用中入池规则指向且池内无未领取工单时可停用，可再启用 */
export type PoolStatus = '启用' | '停用';
/** 池名称最多 20 字（14.3） */
export const POOL_NAME_MAX = 20;

/**
 * 工单池（14.3）：在工单池管理里新建，建池时选处理组；一个处理组可有多个池。
 * 派单只在池所属处理组的成员中选人，工单归属组＝所在池的处理组；派单方式按池设置，与全局取较严者（5.1）。
 * 初始 7 个池的 id 与原组 id 相同（小智 / 刷机 / 退费 / 售后转回的落池点按 id 接线）。
 */
export interface DispatchPool {
  /** 数据所属租户；池 id 仅在租户内唯一 */
  tenantId: string;
  id: string;
  /** 池名称：必填、最多 20 字、全局唯一 */
  name: string;
  /** 处理组：创建后不可改 */
  groupId: string;
  /** 本池派单方式（管理员 / 班组长切换，5.4） */
  mode: PoolMode;
  status: PoolStatus;
  /** 默认池：未命中任何入池规则时落入，不可停用 */
  isDefault: boolean;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

/** 坐席（参与派单的处理人） */
export interface DispatchAgent {
  /** 数据所属租户；人员派单设置按租户隔离 */
  tenantId: string;
  /** 姓名（＝工单处理人名，唯一键） */
  name: string;
  /** 工号 */
  staffNo: string;
  /** 所任角色（多角色取基准值最高者，7.1） */
  roles: DispatchRole[];
  /** 所在组（一人可属多组，2.1） */
  groupIds: string[];
  signIn: SignInStatus;
  /** 账号停用 */
  disabled: boolean;
  profile: AgentProfile;
  proficiency: StoredProficiency;
  /** 个人上限个人值（7.1）；null＝按默认值 */
  capOverride: number | null;
  /** 个人开关（8.1） */
  personalSwitch: boolean;
  /** 上一次被分配的时刻（ms，同分规则「距上次分配时长」） */
  lastTakenAt: number | null;
  /** 今日接单时刻（ms；系统派单与人工拿单计入，跨日清零） */
  todayTakes: number[];
  /** 本次就绪起点（ms）；非就绪为 null，用于状态持续时长和历史统计。 */
  signInSince?: number | null;
  /** 当前坐席状态的最近切换时间 */
  statusChangedAt?: number;
  /** 当日已累计在岗时长（ms，不含本次就绪中的时长） */
  onDutyMs?: number;
  /** `onDutyMs` 所属日期（YYYY-MM-DD），跨日清零 */
  onDutyDay?: string;
}

/* ------------------------------------------------------------------ */
/* 配置（14.2）                                                          */
/* ------------------------------------------------------------------ */

/** 综合打分两个维度（4.4）：熟练度、工作负载；每项 0–100 的整数，两项之和为 100。 */
export type ScoreDimensionKey = 'proficiency' | 'load';
export type ScoreWeights = Record<ScoreDimensionKey, number>;
/** 旧缓存读取边界；`balance` 不属于正式评分维度，归一化后会被丢弃。 */
export type LegacyCompatibleScoreWeights = ScoreWeights & { balance?: number };
export const DEFAULT_SCORE_WEIGHTS: ScoreWeights = { proficiency: 20, load: 80 };
/** 历史三维权重读取时统一迁移为当前两维默认权重；新两维配置仅在合计为 100 时生效。 */
export function normalizeScoreWeights(raw: unknown): ScoreWeights {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SCORE_WEIGHTS };
  const legacy = raw as Record<string, unknown>;
  if ('balance' in legacy) return { ...DEFAULT_SCORE_WEIGHTS };
  const proficiency = Number(legacy.proficiency);
  const load = Number(legacy.load);
  if (!Number.isInteger(proficiency) || !Number.isInteger(load) || proficiency < 0 || load < 0 || proficiency > 100 || load > 100 || proficiency + load !== 100) {
    return { ...DEFAULT_SCORE_WEIGHTS };
  }
  return { proficiency, load };
}
/** 熟练度得分取值（附录 A.2）；历史“初级”只在读取旧缓存时映射为新手。 */
export const PROFICIENCY_SCORE: Record<StoredProficiency, number> = { 专家: 1, 熟练: 0.6, 新手: 0.3, 初级: 0.3 };
/** @deprecated 旧演示数据兼容；今日接单强度不再参与综合打分。 */
export function takeIntensity(takesToday: number, onDutyHours: number, cap: number): number {
  return cap > 0 ? takesToday / Math.max(1, onDutyHours) / cap : 0;
}
/** 综合打分（附录 A.2）：引擎与演示种子共用。取值留四位小数，综合得分按未取整的取值计算，保留一位小数 */
export function computeScore(input: {
  proficiency: StoredProficiency; inTransit: number; cap: number;
  /** 判定时的权重；不传按默认值（演示种子） */
  weights?: ScoreWeights;
  /** 允许旧调用方携带已废弃字段，但不参与计算。 */
  [legacyField: string]: unknown;
}): { total: number; values: Record<ScoreDimensionKey, number> } {
  const proficiency = normalizeProficiency(input.proficiency);
  const raw: Record<ScoreDimensionKey, number> = {
    proficiency: PROFICIENCY_SCORE[proficiency],
    load: input.cap > 0 ? Math.max(0, 1 - input.inTransit / input.cap) : 0,
  };
  const keys = Object.keys(DEFAULT_SCORE_WEIGHTS) as ScoreDimensionKey[];
  const weights = normalizeScoreWeights(input.weights);
  const total = keys.reduce((s, k) => s + weights[k] * raw[k], 0);
  return {
    total: Math.round(total * 10) / 10,
    values: Object.fromEntries(keys.map((k) => [k, Math.round(raw[k] * 10000) / 10000])) as Record<ScoreDimensionKey, number>,
  };
}
/** 扫描选单次序里的优先级高低（4.1）：数值大的在前 */
export const PRIORITY_RANK: Record<Priority, number> = { P0: 4, P1: 3, P2: 2, P3: 1 };

/* ------------------------------------------------------------------ */
/* 原处理人优先＝有序关系链（4.2，11-02 拍板方案 B）                        */
/* ------------------------------------------------------------------ */

/** 原处理人关系（P0 次序固定、不可调）：本单退回 → 关联单 → 同客户近期 */
export type OriginalRelation = '本单退回' | '关联单' | '同客户近期';
export const ORIGINAL_RELATIONS: OriginalRelation[] = ['本单退回', '关联单', '同客户近期'];

/** 关系链一行 */
export interface OriginalRelationRule {
  relation: OriginalRelation;
  enabled: boolean;
  /** 有效期（天，1–30）：以历史工单最近一次处理时间起算；本单退回不限，为 null */
  days: number | null;
  /** 仅限同一问题分类（只挂在「同客户近期」一行） */
  sameProblem?: boolean;
}

/** 不派回的情况（4.3 例外清单）；不在岗＝原处理人未签入或已签出 */
export type OriginalExclusion = '不在归属组或已停用' | '小智退回' | '不在岗' | '不满足接单资格';

export function defaultOriginalChain(): OriginalRelationRule[] {
  return [
    { relation: '本单退回', enabled: true, days: null },
    { relation: '关联单', enabled: true, days: 15 },
    { relation: '同客户近期', enabled: true, days: 7, sameProblem: false },
  ];
}

/**
 * 旧配置读入：出池规则 ② 旧五项（开关 / 时间窗两项 / 同一问题分类 / 投诉预留两项）转为关系链，
 * 关系链上已取消的「人不在时」字段（保留策略、分钟、比例）一律不读入。
 */
export function migrateOriginalChain(raw: Record<string, unknown> | null | undefined): OriginalRelationRule[] {
  const chain = defaultOriginalChain();
  if (!raw) return chain;
  if (Array.isArray(raw.originalChain)) {
    return chain.map((d) => {
      const hit = (raw.originalChain as Partial<OriginalRelationRule>[]).find((x) => x?.relation === d.relation);
      if (!hit) return d;
      return {
        relation: d.relation,
        enabled: hit.enabled ?? d.enabled,
        days: d.relation === '本单退回' ? null : hit.days ?? d.days,
        ...(d.relation === '同客户近期' ? { sameProblem: hit.sameProblem ?? d.sameProblem } : {}),
      };
    });
  }
  const num = (k: string) => (typeof raw[k] === 'number' ? raw[k] as number : undefined);
  const on = raw.originalFirst !== false;
  return chain.map((d) => ({
    ...d,
    enabled: on,
    ...(d.relation === '关联单' && num('windowComplaintDays') != null ? { days: num('windowComplaintDays')! } : {}),
    ...(d.relation === '同客户近期' && num('windowConsultDays') != null ? { days: num('windowConsultDays')! } : {}),
    ...(d.relation === '同客户近期' && typeof raw.originalSameProblem === 'boolean' ? { sameProblem: raw.originalSameProblem } : {}),
  }));
}

/** 派单配置（14.2 出池规则 / 个人上限，全部为后台可配默认值）与全局派单方式 */
export interface DispatchConfig {
  /** 全局派单方式（5.4，管理员在分派监控手动切换；人工派单＝全局不派单） */
  globalMode: PoolMode;
  /* 出池规则 */
  /** 步骤 ② 优先派回原处理人：关系链三行（4.2） */
  originalChain: OriginalRelationRule[];
  /** 步骤 ③ 综合打分两项权重（4.4） */
  scoreWeights: LegacyCompatibleScoreWeights;
  /** 统一容量策略：指定优先级可突破个人普通上限，但不得超过硬上限 */
  highPriorityOverflow: {
    enabled: boolean;
    priorities: Priority[];
    multiplier: number;
  };
  /* 个人上限 */
  capVisibleRoles?: DispatchRole[];
  roleBase: Record<DispatchRole, number>;
  proficiencyCoef: ProficiencyCoefficientMap;
}

/**
 * 计算某张工单本次适用的个人容量上限。
 * 普通上限已包含个人覆盖值；高优硬上限统一向下取整，且不得低于普通上限。
 */
export function resolveDispatchCapacity(
  normalLimit: number,
  priority: Priority,
  policy: DispatchConfig['highPriorityOverflow'],
) {
  const highPriorityApplied = policy.enabled && policy.priorities.includes(priority);
  const hardLimit = Math.max(normalLimit, Math.floor(normalLimit * policy.multiplier));
  return {
    normalLimit,
    hardLimit,
    highPriorityApplied,
    applicableLimit: highPriorityApplied ? hardLimit : normalLimit,
  };
}

export function defaultDispatchConfig(): DispatchConfig {
  return {
    globalMode: '人工派单',
    originalChain: defaultOriginalChain(),
    scoreWeights: { ...DEFAULT_SCORE_WEIGHTS },
    highPriorityOverflow: { enabled: true, priorities: ['P0', 'P1'], multiplier: 1.5 },
    roleBase: { ...DEFAULT_ROLE_BASE },
    proficiencyCoef: { ...DEFAULT_PROFICIENCY_COEF },
  };
}

/* ------------------------------------------------------------------ */
/* 在途计数（7.2 / 澄清 #43）                                            */
/* ------------------------------------------------------------------ */

/**
 * 逐状态口径：`assignee`＝计当前处理人；`none`＝不计任何人。
 * - 已委派：计工单处理人（主责），不计协办人 —— 原型工单行上的处理人即主责；
 * - 已升级技术支持：计三线当前处理人（工单行处理人）；三线池待领时处理人为空，自然不计；二线主责不计；
 * - 草稿与终态一律不计。
 */
export const IN_TRANSIT_COUNT_RULE: Record<TicketStatus, 'assignee' | 'none'> = {
  草稿: 'none',
  未认领: 'none',
  待响应: 'assignee',
  处理中: 'assignee',
  已退回: 'assignee',
  申请挂起中: 'assignee',
  申请关闭中: 'assignee',
  申请强结中: 'assignee',
  业务动作审核中: 'assignee',
  已委派: 'assignee',
  已升级技术支持: 'assignee',
  调研中: 'none',
  已挂起: 'none',
  已转出: 'none',
  已升级产研: 'none',
  自动刷机中: 'none',
  系统退费中: 'none',
  已结案: 'none',
  已关闭: 'none',
  已强结: 'none',
  已转咨询: 'none',
  已转建议: 'none',
  已转商机: 'none',
  已升级投诉: 'none',
  已升级外投: 'none',
  已取消: 'none',
  直接结案: 'none',
};

/* ------------------------------------------------------------------ */
/* 派单判定与日志（13.1）                                                */
/* ------------------------------------------------------------------ */

/**
 * 派单日志「时机」（A.1）。进池事件当场判定一次；自动派单池的其余判定都在每 5 分钟一轮的工单池扫描里：
 * 补单扫描、切为自动派单（生效方式变为自动派单后的第一轮）。跨班次回收为 P1，类型先列出。
 */
export type DispatchTrigger =
  | '新单'
  | '补单扫描'
  | '切为自动派单'
  | '跨班次回收'
  | '调剂到池'
  | '升级三线'
  | '售后转回'
  | '回访打回'
  | '重新进池';

/** 判定路径（13.1） */
export type DispatchPath = '原处理人' | '加权评分' | '排队' | '留池';

/** 未派出原因（13.1）：排队原因与系统异常 */
export type DispatchFailReason = '组内暂无已签入成员' | '无画像匹配成员' | '无可接单成员' | '均达个人上限' | '系统异常';

/** 门槛（4.1 P0 项），按此次序逐条判定 */
export type GateKey = '候选范围' | '个人开关' | '角色' | '在班' | '画像已配置' | '画像匹配';
export const GATE_ORDER: GateKey[] = ['候选范围', '个人开关', '角色', '在班', '画像已配置', '画像匹配'];

/** 单个候选的评分明细（4.4） */
export interface ScoreDetail {
  name: string;
  staffNo: string;
  /** 综合得分，0–100，一位小数 */
  total: number;
  /** 两个维度取值（0–1） */
  values: Record<ScoreDimensionKey, number>;
  /** 同分规则用：上次分配时刻（null＝没有分配过，视为最久）、在途、工号 */
  lastTakenAt: number | null;
  inTransit: number;
  /** 判定时熟练度及容量快照，用于解释高优工单扩容与负载得分。 */
  proficiency?: Proficiency;
  normalLimit?: number;
  applicableLimit?: number;
  highPriorityApplied?: boolean;
}

/** 当前处理组人员的接单资格与容量快照；用于解释技能排除和容量过滤结果。 */
export interface DispatchCandidateSnapshot {
  name: string;
  staffNo: string;
  proficiency: Proficiency;
  /** 判定时个人技能快照；旧日志没有该字段时页面展示“—”。 */
  skills?: 'any' | { businessType: string; productCategory: string }[];
  /** 是否通过全部接单资格；旧日志缺失时按已通过兼容。 */
  eligible?: boolean;
  /** 未通过时的首个接单资格条件。 */
  gateFailure?: GateKey;
  inTransit: number;
  normalLimit: number;
  applicableLimit: number;
  highPriorityApplied: boolean;
  withinCapacity: boolean;
}

/** 人工动作（13.1「人工动作」列） */
export type ManualAction = '班组长指派' | '改派' | '调剂到人' | '调剂到池' | '升级三线指定人' | '二线领取' | '升级投诉直派';

/** 派单日志条目（13.1） */
export interface DispatchLogEntry {
  /** 数据所属租户；日志详情与导出按此字段做数据层校验 */
  tenantId: string;
  id: string;
  ticketNo: string;
  /** 同一工单按判定先后编号，从 1 起 */
  seq: number;
  /** 年-月-日 时:分:秒 */
  at: string;
  kind: '判定' | '人工';
  trigger?: DispatchTrigger;
  /** 归属池 */
  poolId: string;
  poolLabel: string;
  /** 判定时的处理组名称；历史日志不回查当前组织数据 */
  groupLabel?: string;
  /** 命中的入池规则名；未命中记「默认池」 */
  ruleName: string;
  globalMode: PoolMode;
  /** 归属池派单方式（字段名沿用） */
  groupMode: PoolMode;
  /** 生效派单方式（较严者） */
  effectiveMode: PoolMode;
  path?: DispatchPath;
  /** 派回原处理人时命中的关系（4.3） */
  originalRelation?: OriginalRelation;
  /** 关系链上因例外或不在岗不派回的原处理人（4.3） */
  originalExcluded?: { relation: OriginalRelation; name: string; reason: OriginalExclusion }[];
  /** 第一个没人满足的接单条件；都有人满足时不记 */
  gateFailedAt?: GateKey;
  /** 通过六项接单资格的人数，不含容量过滤。 */
  candidateCount?: number;
  /** 容量过滤后可进入综合打分的人数。 */
  capacityCandidateCount?: number;
  /** 判定时当前处理组成员的接单资格与容量快照。 */
  candidateSnapshot?: DispatchCandidateSnapshot[];
  /** 中选坐席 */
  chosen?: { name: string; staffNo: string; groupLabel: string };
  chosenScore?: ScoreDetail;
  /** 判定时的综合打分权重；旧记录没有时按默认值显示 */
  scoreWeights?: LegacyCompatibleScoreWeights;
  /** 判定时的优先规则快照，含开关和有效期 */
  originalChain?: OriginalRelationRule[];
  /** 得分前三名候选：含两个维度取值及容量解释快照。 */
  top3?: Pick<ScoreDetail, 'name' | 'staffNo' | 'total' | 'values' | 'proficiency' | 'normalLimit' | 'applicableLimit' | 'highPriorityApplied'>[];
  failReason?: DispatchFailReason;
  /** 判定后派单状态 */
  status?: DispatchStatus | null;
  /** 工单快照 */
  snapshot: {
    title?: string;
    businessType?: string;
    ticketType: string;
    productCategory?: string;
    product?: string;
    problem?: string;
    ticketSource?: string;
    customerType?: string;
    priority: Priority;
    /** 首响 SLA 剩余（分钟）；无首响 SLA 为空 */
    firstRespRemainMin?: number;
  };
  /** 人工动作（kind＝人工）；`fromPool`：调剂到人时本单还在工单池里未领取（计入出池方式「人工指派」） */
  manual?: { action: ManualAction; operator: string; target?: string; reason?: string; fromPool?: boolean };
  /** 超额指派 / 超限标记 */
  overCap?: '超额指派' | '超限';
}

/** 工单在派单侧的状态（按工单号存，不写进工单行） */
export interface TicketDispatchState {
  /** 数据所属租户；同号工单在不同租户下互不覆盖 */
  tenantId: string;
  ticketNo: string;
  poolId: string;
  /** 命中的入池规则 id；默认池为 null */
  ruleId: string | null;
  /** 进入派单时刻（ms） */
  enteredAt: number;
  status: DispatchStatus | null;
  /** 首响时限（分钟）：工单 SLA 规则配置的完整时限，首响剩余比例的分母（4.4）；无首响 SLA 为空 */
  firstRespTotalMin?: number;
  /** 首响截止时刻（ms）：进入派单时刻 ＋ 当时的首响剩余；已超时的单早于进入派单时刻 */
  firstRespDueAt?: number;
  /** 经调剂到池、升级三线指定池进入（命中规则记「指定池」，13.1） */
  designatedPool?: boolean;
  /** 售后转回 / 回访打回：本单上一处理人（关系「本单退回」） */
  prevHandler?: string;
  /** 承接子单、升级投诉的原单号（关系「关联单」；外投单读工单行「升级自」） */
  relatedNo?: string;
  /** 判定序号 */
  seq: number;
  /** 已首次派到人（受理短信只发一次） */
  everAssigned?: boolean;
}

/* ------------------------------------------------------------------ */
/* 审计（3.1 / 5.4 / 6.5 / 7.5 / 8.3）                                   */
/* ------------------------------------------------------------------ */

export type DispatchAuditKind = '个人开关' | '派单方式' | '入池规则' | '工单池' | '组成员' | '个人技能' | '人员画像' | '熟练度' | '个人上限' | '派单策略';
export interface DispatchAuditEntry {
  /** 数据所属租户 */
  tenantId: string;
  id: string;
  at: string;
  /** 操作方：姓名或「系统」 */
  operator: string;
  kind: DispatchAuditKind;
  /** 对象：全局 / 组名 / 姓名 / 规则名 */
  target: string;
  before: string;
  after: string;
  reason?: string;
}

/** 派单结果（引擎对外返回） */
export interface DispatchResult {
  /** 派到的人；留池为 null */
  assignee: string | null;
  poolId: string;
  poolLabel: string;
  path: DispatchPath;
  status: DispatchStatus | null;
  /** 履历 / 提示用的一句话 */
  reason: string;
  /** 人工派单或全局暂停时不执行系统判定，因此无判定日志 */
  log?: DispatchLogEntry;
}

/** 占用（先到先得）结果 */
export interface OccupyResult {
  ok: boolean;
  message: string;
}
export const TAKEN_MESSAGE = '该工单已被领取';
/** 非本人所在组的池只读（10.1） */
export const NOT_OWN_POOL_MESSAGE = '非本组工单池，不可领取';
