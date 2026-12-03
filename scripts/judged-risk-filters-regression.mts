import { strict as assert } from 'node:assert';
import {
  emptyJudgedFilters,
  matchesJudgedFilters,
  judgedListCsv,
  selectedJudgedRows,
  updateJudgedSelection,
} from '../src/views/ops-monitor/judgedRiskFilters.ts';

const row = { no: 'IFLY-001', title: '设备无法开机', status: '处理中', type: '投诉', priority: 'P1', group: '技术组', channel: '电话', currentAgent: '张三', tagger: '李监控', source: '实时监控', markedAt: '2026-12-02 23:59:59' };
const base = emptyJudgedFilters();
assert(matchesJudgedFilters(row, base), '默认不限时间');
assert(matchesJudgedFilters(row, { ...base, from: '2026-12-02', to: '2026-12-02' }), '结束日包括当日最后一秒');
assert(!matchesJudgedFilters(row, { ...base, to: '2026-12-01' }));
assert(!matchesJudgedFilters({ ...row, markedAt: '' }, { ...base, from: '2026-12-01' }), '日期缺失不满足指定范围');
assert(matchesJudgedFilters(row, { ...base, statuses: ['处理中', '待处理'], groups: ['技术组'] }), '同项并集、跨项交集');
assert(!matchesJudgedFilters(row, { ...base, groups: ['其他组'], channels: ['电话'] }));
assert(matchesJudgedFilters(row, { ...base, keyword: '无法开机' }), '标题模糊匹配');
assert(matchesJudgedFilters(row, { ...base, keyword: 'ifly-001' }), '工单编号精确匹配、不区分大小写');
assert(!matchesJudgedFilters(row, { ...base, keyword: 'IFLY-00' }), '编号不做部分匹配');
assert(matchesJudgedFilters(row, { ...base, taggers: ['李监控'], sources: ['实时监控'] }), '标记人按风险判定记录匹配');
assert(!matchesJudgedFilters(row, { ...base, taggers: ['张三'] }), '标记人筛选不得误用当前处理人');
assert(!matchesJudgedFilters(row, { ...base, priorities: ['P0'] }));
const csv = judgedListCsv([['=1+1', '含,逗号', '含"引号', '换\n行']]);
assert(csv.startsWith('\uFEFF'), 'Excel 中文编码');
assert(csv.includes('"\'=1+1"'), '公式内容转为文本');
assert(csv.includes('"含,逗号"') && csv.includes('"含""引号"') && csv.includes('"换\n行"'), 'CSV 特殊字符转义');

let selected = updateJudgedSelection(new Set(['page-1']), 'merge', ['page-2-a', 'page-2-b']);
assert.deepEqual([...selected], ['page-1', 'page-2-a', 'page-2-b'], '全选本页应增量保留其他页选择');
selected = updateJudgedSelection(selected, 'replace', ['filtered-a', 'filtered-b']);
assert.deepEqual([...selected], ['filtered-a', 'filtered-b'], '全选筛选结果应覆盖旧选择');
selected = updateJudgedSelection(selected, 'clear');
assert.equal(selected.size, 0, '筛选结果变化时应清空旧选择');
const exportRows = selectedJudgedRows(
  [{ id: 'a', no: 'IFLY-001' }, { id: 'b', no: 'IFLY-002' }, { id: 'c', no: 'IFLY-003' }],
  new Set(['b', 'missing']),
);
assert.deepEqual(exportRows.map(item => item.no), ['IFLY-002'], '导出只保留当前结果中的所选行');
console.log('已判筛选与导出回归检查通过');
