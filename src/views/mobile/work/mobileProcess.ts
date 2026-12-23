import { RISK_LEVELS, riskLevelText } from '@/config/risk';
import type { Ticket } from '@/views/tickets/types/ticket';
import {
  COMPLAINT_L1_OPTIONS, COMPLAINT_L2_MAP, COMPLAINT_L3_MAP, EMPTY_COMPLAINT_CATEGORY_ROW,
  complaintCategoryRowStarted, needsComplainedRole,
} from '@/views/tickets/types/complaintCategoryTree';
import {
  LEAD_SERVICE_METHOD, LEAD_SERVICE_TYPE, LEAD_STAGE_OPTIONS, LOGISTICS_FIELDS,
  PROCESS_SERVICE_TYPE_OPTIONS, SERVICE_TYPE_TO_METHODS, SERVICE_SOLUTION_CONCLUSION, SUGGEST_SERVICE_METHOD, SUGGEST_SERVICE_TYPE,
  type ProcessFormDraft,
} from '@/views/tickets/types/operation';
import type { MobileTicket } from './model';
import { RESULT_LIMIT, TEXT_LIMIT } from './mobileText';

const textFields = [
  { key: 'problemCause', label: '问题原因', limit: TEXT_LIMIT },
  { key: 'processResult', label: '处理结果', limit: RESULT_LIMIT },
  { key: 'serviceType', label: '服务类型' },
  { key: 'serviceMethod', label: '服务方式' },
  { key: 'conclusion', label: '问题解决结论' },
  { key: 'serviceSolution', label: '退让方案' },
  { key: 'leadCategory', label: '商机分类' },
  { key: 'leadNo', label: '商机编号' },
  ...LOGISTICS_FIELDS,
  { key: 'complaintMark', label: '投诉标记' },
  { key: 'backendPush', label: '需后端推动' },
  { key: 'backendPushProgress', label: '需推动问题描述', limit: TEXT_LIMIT },
  { key: 'complaintNote', label: '投诉备注', limit: TEXT_LIMIT },
  { key: 'complaintChannelReply', label: '平台回复结果' },
  { key: 'complaintChannelReconcile', label: '平台和解' },
  { key: 'riskFlag', label: '风险标记' },
  { key: 'riskDescription', label: '风险描述', limit: TEXT_LIMIT },
  { key: 'closingNote', label: '结案后备注' },
] as const;

export function confirmedRisk(ticket: MobileTicket) {
  return RISK_LEVELS.find(level => ticket.mobileRisk?.confirmedLevels?.includes(level));
}

// 历史回填内容保留原文，只校验本次修改的多行字段。
export function processLengthError(before: ProcessFormDraft, after: ProcessFormDraft): string {
  for (const field of textFields) {
    if (!('limit' in field)) continue;
    const { key, label, limit } = field;
    if (after[key] !== before[key] && after[key].length > limit) return `${label}最多 ${limit} 字`;
  }
  if (after.platformFollowups.some(({ complaintContent }, i) =>
    complaintContent !== before.platformFollowups[i]?.complaintContent && (complaintContent?.length ?? 0) > TEXT_LIMIT)) {
    return `投诉内容最多 ${TEXT_LIMIT} 字`;
  }
  return '';
}

export type SendErrors = Partial<Record<keyof ProcessFormDraft | `cat${1 | 2 | 3}-${number}`, string>>;

// 依表单顺序列出当前单型生效的必填项，保存进展不受下送校验限制。
export function sendErrors(t: Ticket, f: ProcessFormDraft): SendErrors {
  const errors: SendErrors = {};
  const complaint = t.type === '投诉';
  if ((t.type === '咨询' || complaint) && !f.problemCause.trim()) errors.problemCause = '请填写问题原因';
  if (!f.processResult.trim()) errors.processResult = '请填写处理结果';
  const canChooseService = t.type === '咨询' || complaint;
  if (!f.serviceType.trim() || (canChooseService && !PROCESS_SERVICE_TYPE_OPTIONS.some(v => v === f.serviceType))) {
    errors.serviceType = '请选择服务类型';
  }
  if (!f.serviceMethod.trim() || (canChooseService && !SERVICE_TYPE_TO_METHODS[f.serviceType]?.includes(f.serviceMethod))) {
    errors.serviceMethod = '请选择服务方式';
  }
  if (t.type === '商机') {
    if (!f.leadCategory) errors.leadCategory = '请选择商机分类';
    if (!f.leadStage) errors.leadStage = '请选择商机解决结论';
    return errors;
  }
  if (!f.conclusion) errors.conclusion = '请选择问题解决结论';
  if (!complaint) return errors;
  if (f.conclusion === SERVICE_SOLUTION_CONCLUSION && !f.serviceSolution) errors.serviceSolution = '请选择退让方案';
  if (!f.complaintMark) errors.complaintMark = '请选择投诉标记';
  const rows = f.complaintCategoryRows;
  if (!rows.some(complaintCategoryRowStarted)) errors['cat1-0'] = '请选择投诉分类一';
  rows.forEach((row, i) => {
    if (!complaintCategoryRowStarted(row)) return;
    const third = COMPLAINT_L3_MAP[row.cat2];
    if (!COMPLAINT_L1_OPTIONS.some(v => v === row.cat1)) errors[`cat1-${i}`] = '请选择投诉分类一';
    else if (!COMPLAINT_L2_MAP[row.cat1]?.includes(row.cat2)) errors[`cat2-${i}`] = '请选择投诉分类二';
    else if (third?.length && !third.includes(row.cat3)) errors[`cat3-${i}`] = '请选择投诉分类三';
  });
  if (rows.some(row => needsComplainedRole(row.cat3)) && !f.complainedRole.length) {
    errors.complainedRole = '请至少选择一个被投诉角色';
  }
  if (f.platformFollowups.length || t.complaintPlatforms?.some(item => item.platform)) {
    if (!f.complaintChannelReply.trim()) errors.complaintChannelReply = '请填写平台回复结果';
    if (!f.complaintChannelReconcile) errors.complaintChannelReconcile = '请选择平台和解';
  }
  if (!f.riskFlag) errors.riskFlag = '请选择风险标记';
  if (f.riskFlag === '有风险') {
    if (!f.riskLevel) errors.riskLevel = '请选择风险等级';
    if (!f.riskDescription.trim()) errors.riskDescription = '请填写风险描述';
  }
  return errors;
}

// 仅取本单数据。已保存的完整表单由父层按工单号管理。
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
