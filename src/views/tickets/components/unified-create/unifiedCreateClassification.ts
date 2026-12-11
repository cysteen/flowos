export type UnifiedCreateBranch = 'ticket' | 'aftersale';

export interface UnifiedClassificationInput {
  businessType: string;
  productCategory: string;
  productName: string;
  problemL1: string;
  problemL2: string;
  problemL3: string;
  requiresL3: boolean;
}

export interface UnifiedClassificationRow {
  key: string;
  productName: string;
  tagL1: string;
  tagL2: string;
  tagL3: string;
  exclusive: string;
  status: string;
  maintainedAt?: string;
}

export type UnifiedClassificationResolution =
  | { ok: true; branch: UnifiedCreateBranch; signature: string; configKey: string; configVersion: string }
  | { ok: false; message: string };

export function classificationInputSignature(input: UnifiedClassificationInput) {
  return JSON.stringify([
    input.businessType.trim(), input.productCategory.trim(), input.productName.trim(), input.problemL1.trim(),
    input.problemL2.trim(), input.problemL3.trim(),
  ]);
}

/**
 * 统一建单只接受唯一、启用且可用于建单的分类配置。
 * 售后由专属类型明确标识；其余有效分类进入非售后客服工单分支。
 */
export function resolveUnifiedCreateClassification(
  rows: readonly UnifiedClassificationRow[],
  input: UnifiedClassificationInput,
): UnifiedClassificationResolution {
  if (!input.businessType.trim() || !input.productCategory.trim() || !input.productName.trim()
    || !input.problemL1.trim() || !input.problemL2.trim()
    || (input.requiresL3 && !input.problemL3.trim())) {
    return { ok: false, message: '请先选择业务类型、产品和完整问题分类。' };
  }
  const matches = rows.filter((row) => row.status === '启用'
    && row.productName === input.productName
    && row.tagL1 === input.problemL1
    && row.tagL2 === input.problemL2
    && (row.tagL3 || '') === input.problemL3);
  if (!matches.length) return { ok: false, message: '当前问题分类已停用或与产品不匹配，请重新选择。' };
  if (matches.length > 1) return { ok: false, message: '当前问题分类存在多条有效配置，请联系管理员处理后重试。' };
  const row = matches[0]!;
  if (row.exclusive === '小结') return { ok: false, message: '当前问题分类仅用于通话小结，不能用于新建工单。' };
  return {
    ok: true,
    branch: row.exclusive === '售后' ? 'aftersale' : 'ticket',
    signature: classificationInputSignature(input),
    configKey: row.key,
    configVersion: JSON.stringify([row.key, row.exclusive, row.status, row.maintainedAt || '']),
  };
}
