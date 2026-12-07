export interface JudgedFilters {
  scope: 'live'|'all'; ticketTimeType: 'created'|'updated'; ticketFrom:string; ticketTo:string;
  from: string; to: string; keyword: string; statuses: string[]; types: string[];
  priorities: string[]; groups: string[]; channels: string[]; taggers: string[]; sources: string[];
}
export const emptyJudgedFilters = (): JudgedFilters => ({ scope:'live',ticketTimeType:'created',ticketFrom:'',ticketTo:'',from: '', to: '', keyword: '', statuses: [], types: [], priorities: [], groups: [], channels: [], taggers: [], sources: [] });
export interface JudgedFilterRow {
  createdAt?:string;updatedAt?:string;
  no: string; title: string; status: string; type: string; priority: string; group: string;
  channel: string; currentAgent: string; tagger: string; source: string; markedAt: string;
}
export function matchesJudgedFilters(row: JudgedFilterRow, filter: JudgedFilters) {
  const keyword = filter.keyword.trim().toLocaleLowerCase();
  // 工单编号精确匹配，标题关键词模糊匹配。
  if (keyword && row.no.toLocaleLowerCase() !== keyword && !row.title.toLocaleLowerCase().includes(keyword)) return false;
  const date = row.markedAt.slice(0, 10);
  if ((filter.from || filter.to) && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  if (filter.from && date < filter.from || filter.to && date > filter.to) return false;
  const ticketDate = (filter.ticketTimeType==='updated'?row.updatedAt:row.createdAt)?.slice(0,10)??'';
  if ((filter.ticketFrom||filter.ticketTo) && (!/^\d{4}-\d{2}-\d{2}$/.test(ticketDate) || (filter.ticketFrom && ticketDate<filter.ticketFrom) || (filter.ticketTo && ticketDate>filter.ticketTo))) return false;
  const fields = { statuses: row.status, types: row.type, priorities: row.priority, groups: row.group, channels: row.channel, taggers: row.tagger, sources: row.source };
  return Object.entries(fields).every(([key, value]) => !filter[key as keyof typeof fields].length || filter[key as keyof typeof fields].includes(value));
}
export function judgedListCsv(rows: unknown[][]) {
  const cell = (value: unknown) => {
    let text = String(value ?? '');
    if (/^[\s]*[=+@\-]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n');
}

export type JudgedSelectionMode = 'merge' | 'replace' | 'clear';

export function updateJudgedSelection(
  current: ReadonlySet<string>,
  mode: JudgedSelectionMode,
  ids: Iterable<string> = [],
): Set<string> {
  if (mode === 'clear') return new Set();
  const next = mode === 'merge' ? new Set(current) : new Set<string>();
  for (const id of ids) next.add(id);
  return next;
}

export function selectedJudgedRows<T extends { id: string }>(
  rows: readonly T[],
  selected: ReadonlySet<string>,
): T[] {
  return rows.filter(row => selected.has(row.id));
}
