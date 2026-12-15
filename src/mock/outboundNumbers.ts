/** 外显号码（呼叫中心同步 · 班组授权 · 备注） */

import type { RoleKey } from '@/config/roles';

export interface ServiceTeamOption {
  key: string;
  name: string;
}

/** 可选业务班组（与「用户分组」中业务班组同源） */
export const SERVICE_TEAM_OPTIONS: ServiceTeamOption[] = [
  { key: 'g1', name: '一线客服组' },
  { key: 'g2', name: '二线技术支持组' },
  { key: 'g3', name: '售后服务组' },
  { key: 'g4', name: '商机跟进组' },
  { key: 'g5', name: '综合处理组' },
  { key: 'g6', name: '教育刷机处理组' },
  { key: 'g7', name: '硬件缺陷处理组' },
  { key: 'g8', name: '无线音乐处理组' },
  { key: 'g9', name: '投诉升级组' },
  { key: 'g10', name: '渠道协同组' },
  { key: 'g11', name: '小智工单处理组' },
  { key: 'g12', name: '合肥窗启处理组' },
  ...Array.from({ length: 40 }, (_, index) => ({
    key: `g${index + 13}`,
    name: `业务处理组${String(index + 13).padStart(2, '0')}`,
  })),
];

export interface OutboundBusinessNode {
  key: string;
  title: string;
  nodeType: 'business' | 'category' | 'product';
  children?: OutboundBusinessNode[];
}

/** 工单选号的业务层级：业务类型 → 产品分类 → 产品。 */
export const OUTBOUND_BUSINESS_TREE: OutboundBusinessNode[] = [
  { key: 'education', title: '教育', nodeType: 'business', children: [
    { key: 'education/learning-hardware', title: '学习硬件', nodeType: 'category', children: [
      { key: 'education/learning-hardware/ai-learning-machine', title: 'AI 学习机', nodeType: 'product' },
      { key: 'education/learning-hardware/dictionary-pen', title: '词典笔', nodeType: 'product' },
      { key: 'education/learning-hardware/translator', title: '翻译机', nodeType: 'product' },
    ] },
    { key: 'education/software-service', title: '软件服务', nodeType: 'category', children: [
      { key: 'education/software-service/ifly-classroom', title: '讯飞课堂', nodeType: 'product' },
      { key: 'education/software-service/spark-teacher', title: '星火教师助手', nodeType: 'product' },
    ] },
    { key: 'education/smart-hardware', title: '智能硬件', nodeType: 'category', children: [
      { key: 'education/smart-hardware/smart-screen', title: '教育智慧屏', nodeType: 'product' },
      { key: 'education/smart-hardware/smart-notebook', title: '智能办公本', nodeType: 'product' },
    ] },
  ] },
  { key: 'wireless-music', title: '无线音乐', nodeType: 'business', children: [
    { key: 'wireless-music/ringtone', title: '彩铃', nodeType: 'category', children: [
      { key: 'wireless-music/ringtone/personal', title: '个人彩铃', nodeType: 'product' },
      { key: 'wireless-music/ringtone/enterprise', title: '企业彩铃', nodeType: 'product' },
    ] },
    { key: 'wireless-music/video-ringtone', title: '视频彩铃', nodeType: 'category', children: [
      { key: 'wireless-music/video-ringtone/standard', title: '视频彩铃标准版', nodeType: 'product' },
    ] },
  ] },
  { key: 'hefei-window', title: '合肥窗启', nodeType: 'business', children: [
    { key: 'hefei-window/enterprise-service', title: '企业服务', nodeType: 'category', children: [
      { key: 'hefei-window/enterprise-service/window-service', title: '窗启企业服务', nodeType: 'product' },
    ] },
  ] },
  { key: 'smart-hardware', title: '智能硬件', nodeType: 'business', children: [
    { key: 'smart-hardware/consumer-electronics', title: '消费电子', nodeType: 'category', children: [
      { key: 'smart-hardware/consumer-electronics/notebook', title: '智能办公本', nodeType: 'product' },
      { key: 'smart-hardware/consumer-electronics/recorder', title: '智能录音笔', nodeType: 'product' },
    ] },
  ] },
  { key: 'learning-machine', title: '学习机', nodeType: 'business', children: [
    { key: 'learning-machine/learning-hardware', title: '学习硬件', nodeType: 'category', children: [
      { key: 'learning-machine/learning-hardware/t20', title: 'AI 学习机 T20', nodeType: 'product' },
      { key: 'learning-machine/learning-hardware/x3', title: 'AI 学习机 X3', nodeType: 'product' },
    ] },
  ] },
  { key: 'hearing', title: '听见', nodeType: 'business' },
  { key: 'taoyun', title: '淘云', nodeType: 'business' },
  { key: 'open-platform', title: '开放平台', nodeType: 'business' },
  { key: 'government-law', title: '政法', nodeType: 'business' },
  { key: 'medical', title: '医疗', nodeType: 'business' },
  { key: 'other', title: '其他', nodeType: 'business' },
];

export interface OutboundBusinessRule {
  businessKey: string;
  /** 每个业务类型必配的默认外显号码。 */
  defaultNumberId: string;
  /** 产品分类或产品的精确指定；未配置时逐级继承父节点。 */
  overrides: Record<string, string>;
}

export const OUTBOUND_BUSINESS_RULES: OutboundBusinessRule[] = OUTBOUND_BUSINESS_TREE.map((node) => ({
  businessKey: node.key,
  defaultNumberId: node.key === 'hefei-window' ? 'n2' : 'n1',
  overrides: node.key === 'education'
    ? {
      'education/software-service': 'n3',
      'education/smart-hardware/smart-screen': 'n3',
    }
    : {},
}));

/** 号码状态：有效=呼叫中心仍下发；失效=同步后已不在号码队列 */
export type OutboundNumberStatus = 'active' | 'expired';

export interface OutboundNumberRow {
  id: string;
  number: string;
  displayName: string;
  sortOrder: number;
  teamKeys: string[];
  remark: string;
  syncedAt: string;
  status: OutboundNumberStatus;
  createdAt: string;
  updatedAt: string;
}

export const NUMBER_STATUS_META: Record<OutboundNumberStatus, { label: string; color: string }> = {
  active: { label: '有效', color: 'green' },
  expired: { label: '失效', color: 'default' },
};

export const OUTBOUND_NUMBERS: OutboundNumberRow[] = [
  {
    id: 'n1',
    number: '055166161914',
    displayName: '科大讯飞',
    sortOrder: 1,
    teamKeys: SERVICE_TEAM_OPTIONS.slice(0, 38).map((team) => team.key),
    remark: '科大讯飞统一外显号',
    syncedAt: '2026-09-08 14:20:00',
    status: 'active',
    createdAt: '2026-09-01 09:00:00',
    updatedAt: '2026-09-08 16:45:00',
  },
  {
    id: 'n2',
    number: '66161914',
    displayName: '合肥窗启专用',
    sortOrder: 2,
    teamKeys: SERVICE_TEAM_OPTIONS.slice(1, 13).map((team) => team.key),
    remark: '合肥窗启专用',
    syncedAt: '2026-09-08 14:20:00',
    status: 'active',
    createdAt: '2026-09-01 09:00:00',
    updatedAt: '2026-09-05 11:20:00',
  },
  {
    id: 'n3',
    number: '66161918',
    displayName: '教育智慧屏专用',
    sortOrder: 3,
    teamKeys: SERVICE_TEAM_OPTIONS.slice(5, 11).map((team) => team.key),
    remark: '教育智慧屏专用',
    syncedAt: '2026-09-08 14:20:00',
    status: 'active',
    createdAt: '2026-09-01 09:00:00',
    updatedAt: '2026-09-08 14:20:00',
  },
  /** 演示：已在本地但呼叫中心侧已下线 */
  {
    id: 'n0',
    number: '055166161900',
    displayName: '学习机售后专用',
    sortOrder: 99,
    teamKeys: ['g1'],
    remark: '学习机售后专用（已下线）',
    syncedAt: '2026-09-07 10:00:00',
    status: 'expired',
    createdAt: '2026-08-20 10:00:00',
    updatedAt: '2026-09-07 10:00:00',
  },
];

/** 呼叫中心 Open API 快照（同步时全量覆盖有效号码集合） */
export const RONGLIAN_NUMBER_SNAPSHOT: Pick<OutboundNumberRow, 'id' | 'number' | 'syncedAt'>[] = [
  { id: 'n1', number: '055166161914', syncedAt: '2026-09-09 15:30:00' },
  { id: 'n2', number: '66161914', syncedAt: '2026-09-09 15:30:00' },
  { id: 'n3', number: '66161918', syncedAt: '2026-09-09 15:30:00' },
  { id: 'n4', number: '055166161920', syncedAt: '2026-09-09 15:30:00' },
];

export function teamNamesOf(keys: string[]): string[] {
  return keys
    .map((k) => SERVICE_TEAM_OPTIONS.find((t) => t.key === k)?.name)
    .filter(Boolean) as string[];
}

export function formatDateTime(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 外呼选号弹窗展示项 */
export interface OutboundNumberOption {
  id: string;
  number: string;
  displayName: string;
  remark: string;
}

/** 演示：角色 → 业务班组（与「用户分组」同源） */
export function resolveAgentTeamKey(roleKey: RoleKey): string {
  const MAP: Partial<Record<RoleKey, string>> = {
    'agent-l1': 'g1',
    'agent-l2': 'g2',
    'team-leader': 'g2',
    'complaint-handler': 'g2',
    'complaint-supervisor': 'g2',
    'tech-support': 'g3',
    'qa': 'g1',
  };
  return MAP[roleKey] ?? 'g2';
}

/** 坐席可选外显号：有效且已授权给所属班组 */
export function getOutboundNumbersForTeam(teamKey: string): OutboundNumberOption[] {
  return OUTBOUND_NUMBERS
    .filter((r) => r.status === 'active' && r.teamKeys.includes(teamKey))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(({ id, number, displayName, remark }) => ({ id, number, displayName, remark }));
}
