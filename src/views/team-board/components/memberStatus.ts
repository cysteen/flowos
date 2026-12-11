import type { FlowSegment } from '@/stores/ctiFlow';
export const MEMBER_STATUS_OPTIONS = [
  { key: '空闲', color: '#22c55e' }, { key: '通话', color: '#3b82f6' },
  { key: 'ACW', color: '#8b5cf6' }, { key: '培训', color: '#f97316' },
  { key: '开会', color: '#6366f1' }, { key: '远程', color: '#06b6d4' },
  { key: '小休', color: '#eab308' },
] as const;
export type MemberWorkStatus = (typeof MEMBER_STATUS_OPTIONS)[number]['key'];
export function classifyMemberStatus(flow: FlowSegment | undefined, fallback: string): MemberWorkStatus {
  if (flow?.status === 'busy') return '通话';
  if (flow?.status === 'acw') return 'ACW';
  if (flow?.status === 'break' && flow.sub === 'training') return '培训';
  if (flow?.status === 'break' && flow.sub === 'meeting') return '开会';
  if (flow?.status === 'break') return '小休';
  if (flow?.status === 'ready' && flow.sub === 'remote_assist') return '远程';
  return !flow && fallback === '小休' ? '小休' : '空闲';
}