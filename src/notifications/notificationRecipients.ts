import { recipientTypeOf, type RuleRecipient } from '@/mock/notifyRules';
import { useDispatchStore } from '@/stores/dispatch';
import { FLASH_POOLS } from '@/views/tickets/types/flash';
import type { EventData } from './notificationEngine';

export function isManagedNotificationEvent(event?: string): boolean {
  return ['risk.report.submitted', 'risk.report.dueSoon', 'risk.report.overdue', 'flash.created', 'ticket.escalateComplaint', 'ticket.escalateExternal'].includes(event ?? '');
}
export function flashNotificationMembers(): string[] {
  return useDispatchStore().agents.filter((a) => !a.disabled && a.groupIds.includes(FLASH_POOLS.l2.groupId)).map((a) => a.name);
}
/** 规则预览与运行时同源解析；名单缺失返回空集，不把角色文本当已解析到的用户。 */
export function resolveNotificationRecipient(r: RuleRecipient, data: EventData): { recipients: string[]; how: string } {
  const directory = useDispatchStore();
  const type = recipientTypeOf(r.type);
  let recipients: string[] = [], how = '';
  if (type?.kind === 'field' && type.requires) {
    const value = data[type.requires];
    recipients = Array.isArray(value) ? value : typeof value === 'string' && value.trim()
      ? (r.type === 'flashSkillMembers' ? value.split(/[、,;\n]/).map((x) => x.trim()).filter(Boolean) : [value]) : [];
    how = '取事件属性 ' + type.requires;
  } else if (r.type === 'fixed') {
    const value = r.fixedValue ?? '';
    if (value.startsWith('角色·')) {
      recipients = directory.agents.filter((a) => !a.disabled && a.roles.some((role) => role === value.slice(3))).map((a) => a.name);
    } else if (value.startsWith('用户·')) {
      recipients = directory.agents.filter((a) => !a.disabled && a.name === value.slice(3)).map((a) => a.name);
    }
    how = '按现有组织解析 ' + value;
  } else if (r.type === 'groupMembers') {
    const group = directory.groups.find((g) => g.id === data.groupId || g.label === data.groupName);
    recipients = group ? [...group.leaders, ...directory.agents.filter((a) => !a.disabled && a.groupIds.includes(group.id)).map((a) => a.name)] : [];
    how = '按现有处理组成员及组长解析';
  } else if (r.type === 'leader' || (r.type === 'superior' && (r.level ?? 1) === 1)) {
    const agent = directory.agents.find((a) => !a.disabled && a.name === data.assigneeId);
    recipients = (agent?.groupIds ?? []).flatMap((id) => directory.groups.find((g) => g.id === id)?.leaders ?? []);
    how = '按现有处理人所属组的组长解析';
  }
  return { recipients: [...new Set(recipients)], how };
}
