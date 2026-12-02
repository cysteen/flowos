import type { CreateTicketFormState } from '../../types/createTicket';
import type { AftersaleContext } from '../../composables/opActions';

export interface AftersaleProblemTag {
  exclusive?: string;
  productName: string;
  tagL1: string;
  tagL2: string;
  tagL3?: string;
}

export function matchesAftersaleClassification(
  rows: readonly AftersaleProblemTag[],
  selection: Pick<CreateTicketFormState, 'productName' | 'problemL1' | 'problemL2' | 'problemL3'>,
): boolean {
  return rows.some((row) => row.exclusive === '售后'
    && row.productName === selection.productName
    && row.tagL1 === selection.problemL1
    && row.tagL2 === selection.problemL2
    && (row.tagL3 ?? '') === selection.problemL3);
}

export function buildYuemengSourceContext(
  form: Pick<CreateTicketFormState, 'businessType' | 'problemL1' | 'problemL2' | 'problemL3' | 'reporters'>,
): Pick<AftersaleContext, 'sourceBusinessType' | 'sourceProblemPath' | 'sourceReporters'> {
  return {
    sourceBusinessType: form.businessType,
    sourceProblemPath: [form.problemL1, form.problemL2, form.problemL3].filter(Boolean).join(' / '),
    sourceReporters: form.reporters
      .map((row) => ({ name: row.name.trim(), phone: row.phone.trim(), relation: row.relation.trim() }))
      .filter((row) => row.name || row.phone),
  };
}
