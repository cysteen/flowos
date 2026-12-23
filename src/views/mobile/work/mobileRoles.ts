import { ROLES, type RoleKey } from '@/config/roles';
import { MOCK_USERS, mockUserFor } from '@/mock/users';
import { POOL_GROUPS, type Ticket } from '@/views/tickets/types/ticket';

export type MobileRole = Exclude<RoleKey, 'agent-l1' | 'xiaozhi-agent'>;
export type MobileProfile = Readonly<{
  role: MobileRole;
  label: string;
  name: string;
  employeeNo: string;
  group: string;
  groupId: string;
  groupIds: readonly string[];
  section: string;
}>;

// 演示切换的是完整身份，姓名、角色沿用 PC。移动样例组按工单池 ID 管辖。
function profile(role: MobileRole, employeeNo: string, section: string, groupIds: string[], label?: string): MobileProfile {
  const groupId = groupIds[0] ?? '';
  const group = POOL_GROUPS.find(g => g.id === groupId)?.label ?? '工单中心';
  return Object.freeze({
    role, employeeNo, section, groupId, group, label: label ?? ROLES[role].name,
    name: MOCK_USERS[role].name, groupIds: Object.freeze(groupIds),
  });
}

export const mobileProfiles: readonly MobileProfile[] = Object.freeze([
  profile('agent-l2', '82002', '坐席与班组', ['line2']),
  profile('tech-support', '83001', '坐席与班组', ['tech']),
  profile('team-leader', '82101', '坐席与班组', ['line2', 'hardware']),
  profile('complaint-handler', '84001', '投诉与运营', ['line2']),
  profile('complaint-supervisor', '84101', '投诉与运营', ['line2', 'hardware']),
  profile('ops-monitor', '85001', '投诉与运营', []),
  profile('qa', '86001', '投诉与运营', []),
  profile('system-admin', '89001', '管理', [], '管理员 · 平台'),
  profile('ops-admin', '89002', '管理', [], '管理员 · 运营'),
  profile('tenant-admin', '89003', '管理', [], '管理员 · 租户'),
]);

// 售后岗与客服岗共用二线角色，账号归属、工单池及个人任务不同。
export const afterSalesProfile: MobileProfile = Object.freeze({
  ...profile('agent-l2', '82008', '坐席与班组', ['hardware'], '二线专员 · 售后岗'),
  name: mockUserFor('agent-l2', 'as').name,
});
export const mobileAccountKey = (p: MobileProfile) => p === afterSalesProfile ? 'agent-l2:as' : p.role;
export const isMobileAdmin = (role: MobileRole) => ['system-admin', 'ops-admin', 'tenant-admin'].includes(role);
export const canWorkDesk = (role: MobileRole) => ROLES[role].menus.includes('tickets');
// 移动审批中心对全部移动角色开放，数据范围和审批动作按申请单单独判断。
export const canUseApproval = (role: MobileRole) => mobileProfiles.some(p => p.role === role);
// 「我的」按本人授权。话务签入不授予工作台、工单领取或联系客户权限。
export const canUseVoice = (role: MobileRole) => mobileProfiles.some(p => p.role === role);

/** 管辖范围不直接授予办理权。工单运营和质检可查看详情，但没有工作台。 */
export function inMobileScope(p: MobileProfile, t: Ticket) {
  if (isMobileAdmin(p.role) || ['ops-monitor', 'qa', 'complaint-handler'].includes(p.role)) return true;
  const group = POOL_GROUPS.find(g => g.id === t.groupId);
  return !!group && p.groupIds.includes(group.id) && (!t.groupNames?.length || t.groupNames.includes(group.label));
}

export function inMobilePool(p: MobileProfile, t: Ticket) {
  if (!canWorkDesk(p.role) || !t.groupId || t.nodeStatus !== '未认领' || t.assignee !== null || t.tab !== 'pool'
    || t.archived || t.isFlash || t.isRefund || t.isXiaozhi) return false;
  if (p.role === 'complaint-handler') return t.type === '投诉';
  if (p.role === 'complaint-supervisor' || isMobileAdmin(p.role)) return true;
  return inMobileScope(p, t);
}
