import { RISK_LEVELS, riskLevelText } from '@/config/risk';
import type { Ticket } from '@/views/tickets/types/ticket';
import { EMPTY_COMPLAINT_CATEGORY_ROW } from '@/views/tickets/types/complaintCategoryTree';
import {
  LEAD_SERVICE_METHOD, LEAD_SERVICE_TYPE, LEAD_STAGE_OPTIONS, LOGISTICS_FIELDS,
  SERVICE_SOLUTION_CONCLUSION, SUGGEST_SERVICE_METHOD, SUGGEST_SERVICE_TYPE,
  type ProcessFormDraft,
} from '@/views/tickets/types/operation';
import type { MobileTicket } from './model';

const textFields = [
  { key: 'problemCause', label: '问题原因' },
  { key: 'processResult', label: '处理结果' },
  { key: 'serviceType', label: '服务类型' },
  { key: 'serviceMethod', label: '服务方式' },
  { key: 'conclusion', label: '问题解决结论' },
  { key: 'serviceSolution', label: '退让方案' },
  { key: 'leadCategory', label: '商机分类' },
  { key: 'leadNo', label: '商机编号' },
  ...LOGISTICS_FIELDS,
  { key: 'complaintMark', label: '投诉标记' },
  { key: 'backendPush', label: '需后端推动' },
  { key: 'backendPushProgress', label: '需推动问题描述' },
  { key: 'complaintNote', label: '投诉备注' },
  { key: 'complaintChannelReply', label: '平台回复结果' },
  { key: 'complaintChannelReconcile', label: '平台和解' },
  { key: 'riskFlag', label: '风险标记' },
  { key: 'riskDescription', label: '风险描述' },
  { key: 'closingNote', label: '结案后备注' },
] as const;

export function confirmedRisk(ticket: MobileTicket) {
  return RISK_LEVELS.find(level => ticket.mobileRisk?.confirmedLevels?.includes(level));
}

// 仅取本单数据。已保存的完整表单和暂存副本由父层按工单号管理。
export function makeProcess(t: Ticket): ProcessFormDraft {
  const complaint = t.type === '投诉';
  const level = complaint ? confirmedRisk(t) : undefined;
  const f: ProcessFormDraft = {
    problemCause: '', processResult: t.latestHandling ?? '',
    problemCauseAttachments: [], processResultAttachments: [],
    serviceType: '', serviceMethod: '', conclusion: '',
    serviceSolution: '', concessionPlan: '',
    complaintCategoryRows: [{ ...EMPTY_COMPLAINT_CATEGORY_ROW,
      cat1: complaint ? t.complaintL1 ?? '' : '', cat2: complaint ? t.complaintL2 ?? '' : '' }],
    complainedRole: [], complaintMark: '', complaintNote: '', complaintNoteAttachments: [],
    backendPush: '', backendPushProgress: '', backendPushProgressAttachments: [],
    platformFollowups: complaint ? (t.complaintPlatforms ?? []).filter(p => p.platform).map(p => ({ ...p })) : [],
    complaintChannelReply: '', complaintChannelReconcile: '',
    riskFlag: level ? '有风险' : '', riskLevel: level ?? '', riskDescription: '', riskDescriptionAttachments: [],
    appointmentNeeded: false, appointmentRecords: [], suggestAccepted: null,
    // PC 的类型只列出已选结论。初始留空，不能把未判断的商机预填为「无效商机」。
    leadStage: '' as ProcessFormDraft['leadStage'], leadCategory: '', leadNo: '',
    trackingNumber: '', logisticsCompany: '', shippingManufacturer: '',
    closingNote: '', closingNoteAttachments: [],
  };
  for (const entry of t.eventTimeline ?? []) {
    if (entry.category !== 'handle') continue;
    for (const change of entry.changes ?? []) {
      const value = change.to === '（已清空）' && !change.literalText ? '' : change.to ?? '';
      const field = textFields.find(item => item.label === change.field);
      if (field) Object.assign(f, { [field.key]: value });
      if (change.field === '是否采纳') f.suggestAccepted = value ? value === '是' : null;
      if (change.field === '商机解决结论') {
        const stage = LEAD_STAGE_OPTIONS.find(o => o.label === value || o.value === value);
        if (stage) f.leadStage = stage.value;
      }
    }
  }
  if (t.type === '建议' || t.type === '商机') {
    f.problemCause = '';
    f.serviceType = t.type === '建议' ? SUGGEST_SERVICE_TYPE : LEAD_SERVICE_TYPE;
    f.serviceMethod = t.type === '建议' ? SUGGEST_SERVICE_METHOD : LEAD_SERVICE_METHOD;
  }
  if (!complaint || f.conclusion !== SERVICE_SOLUTION_CONCLUSION) f.serviceSolution = '';
  return f;
}

function fields(f: ProcessFormDraft) {
  const values: Record<string, string> = {};
  for (const { key, label } of textFields) values[label] = f[key]?.trim() ?? '';
  values['是否采纳'] = f.suggestAccepted == null ? '' : f.suggestAccepted ? '是' : '否';
  values['商机解决结论'] = LEAD_STAGE_OPTIONS.find(o => o.value === f.leadStage)?.label ?? '';
  values['投诉分类'] = f.complaintCategoryRows.map(row =>
    [row.cat1, row.cat2, row.cat3].filter(Boolean).join(' / ')).filter(Boolean).join('、');
  values['被投诉角色'] = f.complainedRole.join('、');
  values['投诉渠道'] = f.platformFollowups.map(p =>
    [p.customPlatform || p.platform, p.complaintNo, p.complaintContent?.trim()].filter(Boolean).join(' · ')).join('\n');
  values['风险等级'] = f.riskLevel ? riskLevelText(f.riskLevel) : '';
  values['问题原因附件'] = f.problemCauseAttachments.join('、');
  values['处理结果附件'] = f.processResultAttachments.join('、');
  values['需推动问题描述附件'] = f.backendPushProgressAttachments.join('、');
  values['投诉备注附件'] = f.complaintNoteAttachments.join('、');
  values['风险描述附件'] = f.riskDescriptionAttachments.join('、');
  values['结案后备注附件'] = f.closingNoteAttachments.join('、');
  return values;
}

export function processChanges(before: ProcessFormDraft, after: ProcessFormDraft): string[] {
  const previous = fields(before);
  return Object.entries(fields(after))
    .filter(([name, value]) => previous[name] !== value)
    .map(([name, value]) => name + '：' + (value || '（已清空）'));
}
