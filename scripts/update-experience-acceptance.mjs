import fs from 'node:fs';
import ExcelJS from 'exceljs/dist/exceljs.min.js';

const file = process.argv[2] ?? '../../PRD/【1215】工单体验优化验收清单.xlsx';
const wb = new ExcelJS.Workbook();
await wb.xlsx.load(fs.readFileSync(file));

const ws = wb.getWorksheet('【1215】UAT验收功能点');
const summary = wb.getWorksheet('需求范围与验收汇总');
const gaps = wb.getWorksheet('清单遗漏与差异');
if (!ws || !summary || !gaps) throw new Error('验收清单页签不完整');

const cases = [
  ['BD-001', '默认周期', '进入班组看板默认选择“单日、今天”；期间指标展示今日截至当前数据，重点关注和当前负载展示实时快照。', '准备：使用有班组看板权限的账号。\n步骤：进入班组看板，核对统计周期、关键指标、重点关注和负载标识。', 'P0'],
  ['BD-002', '历史单日', '选择历史单日后，新增、下送、升级、退回、质量指标、趋势、组员期间效能和工作时长同步更新，页面明确展示所选日期。', '准备：存在指定历史日数据。\n步骤：选择一个历史日期，逐区核对日期标签和数据联动。', 'P0'],
  ['BD-003', '日期区间', '区间按首尾日期均包含的闭区间汇总；首次切换区间默认最近7个自然日。', '准备：存在连续多日数据。\n步骤：切换区间，核对默认范围；再选择自定义起止日期并查询。', 'P0'],
  ['BD-004', '事件时间归属', '创建、下送、结案分别按各自业务事件时间归属，不按工单创建时间统一统计。', '准备：同一工单的创建、下送、结案发生在不同日期。\n步骤：分别查询三个日期，核对该工单只进入对应事件指标。', 'P0'],
  ['BD-005', '跨日边界', '北京时间23:59创建、次日00:01下送时，创建计入前一日新增，下送计入后一日下送。', '准备：准备跨零点事件样本。\n步骤：分别查询前后两日并核对事件归属。', 'P0'],
  ['BD-006', '当日下送去重', '同一工单同一自然日多次下送、关闭或强结只计1次，下钻明细不重复。', '准备：同一工单当日存在多次下送类动作。\n步骤：查询当日并核对卡片和明细。', 'P0'],
  ['BD-007', '跨日下送累计', '同一工单在不同自然日发生下送类动作时，按“工单＋自然日”去重，区间内各日可分别计1次。', '准备：同一工单在两个自然日均有下送类动作。\n步骤：查询覆盖两日的区间并核对合计。', 'P1'],
  ['BD-008', '升级与退回归属', '升级按升级成功时间、退回按退回成功时间归属；卡片、趋势或下钻使用同一周期。', '准备：工单在选定周期内发生升级和退回。\n步骤：查询单日及区间，核对数量与明细。', 'P0'],
  ['BD-009', '成熟队列', '24小时联络率只纳入`assigned_at+24h`成熟时间落入所选周期的样本，未满24小时的工单不进入分母。', '准备：由测试数据脚本准备3张已分派工单，其中2张在周期内成熟、1张未成熟；成熟样本中1张24小时内有效联络。\n步骤：查询对应周期，核对成熟样本为2、已联络为1、联络率为50.0%；再核对未成熟工单不在下钻明细。', 'P0'],
  ['BD-010', '首响超时率', '首响到期时间落入周期的样本中，未按时首响工单只计一次；结果＝区间总分子÷区间总分母。', '准备：存在按时、超时及重复触发样本。\n步骤：查询周期并核对分子、分母和去重。', 'P0'],
  ['BD-011', '解决超时率', '解决到期时间落入周期的样本中，未按时解决工单只计一次；结果＝区间总分子÷区间总分母。', '准备：存在按时、超时及重复触发样本。\n步骤：查询周期并核对分子、分母和去重。', 'P0'],
  ['BD-012', '区间率值重算', '联络率、首响超时率、解决超时率、参评率按区间总分子÷总分母重算，不取每日百分比平均值。', '准备：由测试数据脚本准备A日1/1、B日0/9的联络样本。\n步骤：分别核对A日100%、B日0%；查询覆盖两日的区间，期望联络率为1/10=10.0%，不得显示50.0%。', 'P0'],
  ['BD-013', '服务不满意', '服务不满意仅统计服务分1～3分，按评价提交时间归属；占比以周期内有效评价数为分母。', '准备：周期内存在1～3分及4～5分评价。\n步骤：查询周期，核对数量、占比及评价归属。', 'P1'],
  ['BD-014', '实时快照不联动', '切换单日或区间时，积压、未分派、委派、挂起、已转出、待审批、当前负载和在线状态保持实时，并显示“实时/截至HH:mm”。', '准备：页面存在实时库存与状态。\n步骤：记录实时值，切换多个历史周期并核对值和标识。', 'P0'],
  ['BD-015', '固定本周催单', '催单保持本周口径，不跟随页面统计周期，名称明确显示“本周催单”。', '准备：本周存在催单事件。\n步骤：切换历史单日和区间，核对催单名称及数值不被误重算。', 'P1'],
  ['BD-016', '趋势粒度与配平', '单日趋势固定按小时，区间趋势固定按自然日，不提供额外时/日切换；趋势各点之和与新增、下送卡片一致。', '准备：单日和区间均有流量。\n步骤：分别查询单日和区间，核对横轴粒度及汇总配平。', 'P0'],
  ['BD-017', '工作时长联动', '在岗工作时长复用页面统计周期，组件内不出现第二套时间筛选；状态段按与查询区间的交集累计。', '准备：跨查询边界存在工作状态段。\n步骤：切换周期，核对时间控件唯一性及区间切割结果。', 'P0'],
  ['BD-018', '组员列分治', '组员明细明确区分“当前负载”和“期间效能”；在办负载、当前超时不随日期变化，期间下送等指标随周期更新。', '准备：组员同时有当前库存和期间作业数据。\n步骤：切换历史周期并逐列核对。', 'P0'],
  ['BD-019', '空数据与无分母', '无期间数据时数量显示0、趋势显示空态；率值无有效分母显示“—”，不得沿用上一周期结果或显示0%。', '准备：选择无数据日期。\n步骤：查询并核对数量、率值、趋势及工作时长空态。', 'P0'],
  ['BD-020', '未来日期', '未来日期在日期组件中不可选择，不能通过输入或参数绕过。', '准备：打开单日及区间日期组件。\n步骤：尝试选择明日及更晚日期。', 'P1'],
  ['BD-021', '31天上限', '31个自然日可查询；超过31天不提交并提示“统计区间最多选择31个自然日”。', '准备：日期组件可选择历史区间。\n步骤：分别选择31天和32天区间。', 'P0'],
  ['BD-022', '班组切换与权限', '统计周期内切换授权班组时保留日期条件，只刷新新班组数据；无权班组不可选择，篡改URL或接口参数也不得返回数据。', '准备：用户管辖两个班组，另准备一个无权限班组。\n步骤：选择历史区间后切换授权班组并核对；再尝试通过URL/API参数访问无权班组，期望被拒绝且页面不展示其数据。', 'P0'],
  ['BD-023', '期间下钻', '期间指标下钻继承班组和起止时间，明细数量与卡片一致；返回后筛选条件保留。', '准备：新增、下送、升级或退回存在可下钻明细。\n步骤：筛选周期后下钻并返回。', 'P0'],
  ['BD-024', '实时下钻', '历史周期下点击实时库存指标时，不携带历史日期；下钻明确显示“实时数据/截至当前”。', '准备：已选择历史周期且存在实时库存。\n步骤：点击积压或未分派等实时指标。', 'P1'],
  ['BD-025', '失败与重试（技术验收）', '期间查询失败时只保留当前班组上一份有效期间数据并降透明；实时库存、在线状态和当前负载继续刷新。缓存按班组隔离，无本班组缓存时显示失败空态；重试成功后按当前班组和待查询周期刷新。', '准备：在联调环境用Mock开关或代理规则令统计接口返回超时/500，并准备有缓存与无缓存的两个授权班组。\n步骤：修改周期触发失败，核对缓存周期、实时区域和重试入口；失败态切换班组，核对不串用缓存；恢复接口后点击重试，核对按当前班组和待查询周期刷新。', 'P0'],
  ['BD-026', '今天截止时刻', '单日选择今天、或区间包含今天时，结束时刻截到当前时间；趋势不出现未来小时，卡片与可见趋势配平。', '准备：当前日期存在分时事件。\n步骤：查询今天及包含今天的区间，核对结束时刻、最后趋势点和卡片合计。', 'P0'],
  ['BD-027', '页面重进', '统计周期不持久化；关闭班组看板页签后重新进入，恢复“单日、今天”。', '准备：先选择历史区间。\n步骤：关闭页签并重新进入班组看板，核对默认周期。', 'P1'],
  ['BD-028', '期间事件', '转入、补充、预约分别按成功事件时间归属；新增=创建+转入，独立转入指标是新增的子集，不重复相加。', '准备：准备跨日的转入、补充和预约成功事件。\n步骤：分别查询事件发生日与相邻日期，核对期间事件、 新增拆分及下钻。', 'P0'],
  ['BD-029', '问题TOP10', 'TOP10按期间新增聚合三级分类并重新排序；占比=分类量÷期间新增量，环比比较前一等长区间，无数据时显示空态。', '准备：当前区间和前一等长区间存在分类分布不同的数据。\n步骤：切换单日、区间及空数据日期，核对排序、数量、占比、环比和空态。', 'P0'],
  ['BD-030', '组员期间效能', '下送、平均处理时长、跟进率、满意度、参评率均按所选周期和组员重算；无成熟样本显示“—”。', '准备：组员在两个周期具有不同的完成、跟进和评价数据。\n步骤：切换周期，逐列核对分子分母、平均值和无样本展示。', 'P0'],
  ['BD-031', '局部加载', '切换周期时只对关键指标、趋势、工作时长、组员期间效能和TOP10显示加载态，重点关注、派单和当前负载仍可读可操作。', '准备：在联调环境增加统计接口响应延迟。\n步骤：切换周期，在返回前核对遮罩范围和实时区域可操作性。', 'P0'],
  ['BD-032', '当前成员口径', '组员明细和人均统计按查询时当前班组成员关系计算，不伪造历史成员；页面口径说明与PRD一致。', '准备：存在查询周期后调入或调出的成员。\n步骤：查询历史周期，核对成员范围按当前组织关系展示。', 'P1'],
];

const existingBoardRows = [];
for (let rowNo = 2; rowNo <= ws.actualRowCount; rowNo += 1) {
  if (/^BD-\d+$/.test(ws.getCell(rowNo, 4).text)) existingBoardRows.push(rowNo);
}
const existingStart = existingBoardRows.length ? Math.min(...existingBoardRows) : null;
const existingEnd = existingBoardRows.length ? Math.max(...existingBoardRows) : null;
const lastDetailRow = Array.from({ length: ws.actualRowCount - 1 }, (_, i) => i + 2)
  .filter((rowNo) => ws.getCell(rowNo, 4).text || ws.getCell(rowNo, 5).text)
  .at(-1) ?? 1;
const detailStart = existingStart ?? lastDetailRow + 1;
const templateSource = ws.getRow(existingStart ?? Math.max(2, detailStart - 1));
const template = {
  height: templateSource.height,
  cells: Array.from({ length: ws.columnCount }, (_, i) => {
    const cell = templateSource.getCell(i + 1);
    return {
      style: { ...cell.style },
      dataValidation: cell.dataValidation ? JSON.parse(JSON.stringify(cell.dataValidation)) : null,
    };
  }),
};

for (const range of [...(ws.model.merges ?? [])]) {
  const match = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(range);
  if (!match || existingStart == null || existingEnd == null) continue;
  const fromRow = Number(match[2]);
  const toRow = Number(match[4]);
  if (fromRow <= existingEnd && toRow >= existingStart) ws.unMergeCells(range);
}
if (existingStart != null && existingEnd != null) {
  ws.spliceRows(existingStart, existingEnd - existingStart + 1, ...cases.map(() => []));
} else {
  ws.spliceRows(detailStart, 0, ...cases.map(() => []));
}
const detailEnd = detailStart + cases.length - 1;
for (const [i, item] of cases.entries()) {
  const row = ws.getRow(detailStart + i);
  row.height = template.height;
  for (let col = 1; col <= template.cells.length; col += 1) {
    const dst = row.getCell(col);
    dst.style = { ...template.cells[col - 1].style };
    if (template.cells[col - 1].dataValidation) dst.dataValidation = template.cells[col - 1].dataValidation;
  }
  row.getCell(1).value = null;
  row.getCell(2).value = '班组看板日期筛选';
  row.getCell(3).value = item[1];
  row.getCell(4).value = item[0];
  row.getCell(5).value = item[2];
  row.getCell(6).value = item[3];
  row.getCell(7).value = null;
  row.getCell(8).value = null;
  row.getCell(9).value = item[4];
  row.getCell(10).value = null;
}
ws.mergeCells(`B${detailStart}:B${detailEnd}`);
ws.getCell(`B${detailStart}`).alignment = { ...ws.getCell(`B${detailStart}`).alignment, vertical: 'middle' };
ws.autoFilter = { from: 'B1', to: `I${detailEnd}` };

const boardSummaryTitle = '【1215】工单体验优化 · 班组看板日期筛选';
if (summary.getRow(11).getCell(3).value !== boardSummaryTitle) summary.insertRow(11, []);
const newSummary = summary.getRow(11);
newSummary.height = summary.getRow(10).height;
for (let col = 1; col <= summary.columnCount; col += 1) newSummary.getCell(col).style = { ...summary.getRow(10).getCell(col).style };
newSummary.getCell(1).value = '1215版本';
newSummary.getCell(2).value = null;
newSummary.getCell(3).value = boardSummaryTitle;
newSummary.getCell(4).value = '待验收';

const total = summary.getRow(12);
total.getCell(1).value = '1215版本';
total.getCell(2).value = null;
total.getCell(3).value = '【1215】工单体验优化 · 合计';
total.getCell(4).value = '待验收';

// 明细页G为验证结果、I为优先级；汇总页E为条数、F:J为验收状态、K为结论、L:N为优先级。
// 模块边界从明细页B列动态定位，避免前序模块增删用例后公式静默漂移。
const moduleRanges = new Map();
for (let rowNo = 2; rowNo <= detailEnd; rowNo += 1) {
  const moduleName = ws.getCell(rowNo, 2).text;
  if (!moduleName) continue;
  const range = moduleRanges.get(moduleName) ?? { from: rowNo, to: rowNo };
  range.to = rowNo;
  moduleRanges.set(moduleName, range);
}
for (let rowNo = 2; rowNo <= 11; rowNo += 1) {
  const row = summary.getRow(rowNo);
  const moduleName = row.getCell(3).text.split(' · ').at(-1);
  const range = moduleRanges.get(moduleName);
  if (!range) throw new Error(`未找到验收模块：${moduleName}`);
  const { from, to } = range;
  row.getCell(5).value = { formula: `COUNTA(【1215】UAT验收功能点!E${from}:E${to})`, result: to - from + 1 };
  row.getCell(6).value = { formula: `COUNTIF(【1215】UAT验收功能点!G${from}:G${to},"通过")`, result: 0 };
  row.getCell(7).value = { formula: `COUNTIF(【1215】UAT验收功能点!G${from}:G${to},"不通过")`, result: 0 };
  row.getCell(8).value = { formula: `COUNTIF(【1215】UAT验收功能点!G${from}:G${to},"阻塞")`, result: 0 };
  row.getCell(9).value = { formula: `COUNTIF(【1215】UAT验收功能点!G${from}:G${to},"不适用")`, result: 0 };
  row.getCell(10).value = { formula: `COUNTIF(【1215】UAT验收功能点!G${from}:G${to},"待补测")`, result: 0 };
  row.getCell(11).value = { formula: `IF(G${rowNo}>0,"不通过",IF(H${rowNo}>0,"阻塞",IF(SUM(F${rowNo}:J${rowNo})=0,"未验收",IF(I${rowNo}=E${rowNo},"不适用",IF(F${rowNo}+I${rowNo}=E${rowNo},"通过","部分待验")))))`, result: '未验收' };
  const priorityCount = (priority) => Array.from({ length: to - from + 1 }, (_, i) => ws.getCell(from + i, 9).text).filter((x) => x === priority).length;
  row.getCell(12).value = { formula: `COUNTIF(【1215】UAT验收功能点!I${from}:I${to},"P0")`, result: priorityCount('P0') };
  row.getCell(13).value = { formula: `COUNTIF(【1215】UAT验收功能点!I${from}:I${to},"P1")`, result: priorityCount('P1') };
  row.getCell(14).value = { formula: `COUNTIF(【1215】UAT验收功能点!I${from}:I${to},"P2")`, result: priorityCount('P2') };
  row.getCell(15).value = null;
}
const totalCases = detailEnd - 1;
for (let col = 5; col <= 10; col += 1) total.getCell(col).value = { formula: `SUM(${String.fromCharCode(64 + col)}2:${String.fromCharCode(64 + col)}11)`, result: col === 5 ? totalCases : 0 };
total.getCell(11).value = { formula: 'IF(G12>0,"不通过",IF(H12>0,"阻塞",IF(SUM(F12:J12)=0,"未验收",IF(I12=E12,"不适用",IF(F12+I12=E12,"通过","部分待验")))))', result: '未验收' };
const totalPriority = (priority) => Array.from({ length: totalCases }, (_, i) => ws.getCell(i + 2, 9).text).filter((x) => x === priority).length;
total.getCell(12).value = { formula: 'SUM(L2:L11)', result: totalPriority('P0') };
total.getCell(13).value = { formula: 'SUM(M2:M11)', result: totalPriority('P1') };
total.getCell(14).value = { formula: 'SUM(N2:N11)', result: totalPriority('P2') };
total.getCell(15).value = null;

const gapTemplate = gaps.getRow(gaps.rowCount);
const gapRows = [
  ['班组看板日期筛选', '正式统计依赖', 'BD-G001 · 历史聚合与成熟队列', '原型期间数据由演示快照派生，尚未接入按业务事件时间、成熟时间和状态时间段聚合的正式统计服务。', '正式实现按PRD 4.2～4.4建立统计接口，提供分子分母、时区边界、权限和下钻明细。'],
  ['班组看板日期筛选', '历史组织边界', 'BD-G002 · 历史成员人数', '本期统计人数沿用当前组织关系，不能据此还原历史日期当时的班组成员。', '若业务需要历史人数和历史归属，另建带生效时间的组织快照；本期页面明确当前成员口径。'],
];
for (const values of gapRows) {
  let row = Array.from({ length: gaps.rowCount }, (_, i) => gaps.getRow(i + 1))
    .find((candidate) => candidate.getCell(4).text === values[2] || candidate.getCell(5).text === values[2]);
  if (!row) row = gaps.addRow([]);
  row.height = gapTemplate.height;
  for (let col = 1; col <= gaps.columnCount; col += 1) row.getCell(col).style = { ...gapTemplate.getCell(col).style };
  row.getCell(1).value = null;
  row.getCell(2).value = values[0];
  row.getCell(3).value = values[1];
  row.getCell(4).value = values[2];
  row.getCell(5).value = values[3];
  row.getCell(6).value = values[4];
  row.getCell(7).value = null;
}

wb.calcProperties.fullCalcOnLoad = true;
wb.calcProperties.forceFullCalc = true;
const output = await wb.xlsx.writeBuffer();
fs.writeFileSync(file, Buffer.from(output));
console.log(`updated ${file}: ${totalCases} cases, ${summary.rowCount - 2} modules`);
