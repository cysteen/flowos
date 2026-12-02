import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs/dist/exceljs.min.js';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDir, '..');
const sourcePath = path.join(projectRoot, '.agent-deliverables', '工单监控一期验收用例矩阵.md');
const outputDir = path.join(projectRoot, 'outputs', 'ops-monitor-1215');
const outputPath = path.join(outputDir, '【1215】工单监控一期验收清单.xlsx');

const markdown = await fs.readFile(sourcePath, 'utf8');

function parseMarkdownRow(line) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim().replace(/<br\s*\/?>/gi, '\n'));
}

const sourceRows = markdown
  .split(/\r?\n/)
  .filter((line) => /^\|\s*MON-\d+/i.test(line))
  .map(parseMarkdownRow);

if (sourceRows.length === 0) {
  throw new Error(`未从 ${sourcePath} 解析到验收用例`);
}

const columns = [
  ['编号', 14],
  ['模块', 18],
  ['优先级', 10],
  ['前置条件', 26],
  ['操作步骤', 42],
  ['预期结果', 46],
  ['口径依据', 26],
  ['验收结果', 12],
  ['问题记录', 28],
  ['验收人', 12],
];

const workbook = new ExcelJS.Workbook();
workbook.creator = 'iFLY.FlowOS';
workbook.lastModifiedBy = 'iFLY.FlowOS';
workbook.created = new Date('2026-11-21T00:00:00+08:00');
workbook.modified = new Date();
workbook.calcProperties.fullCalcOnLoad = true;

const sheet = workbook.addWorksheet('验收清单', {
  views: [{ state: 'frozen', ySplit: 4, xSplit: 1, showGridLines: false }],
  pageSetup: {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    paperSize: 9,
    margins: { left: 0.25, right: 0.25, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 },
  },
});

sheet.mergeCells('A1:J1');
sheet.getCell('A1').value = '【1215】工单监控一期验收清单';
sheet.getCell('A1').font = { name: '微软雅黑', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
sheet.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
sheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF174EA6' } };
sheet.getRow(1).height = 34;

sheet.mergeCells('A2:J2');
sheet.getCell('A2').value = '迭代：1215  |  版本：V1.0  |  日期：2026-11-21  |  状态：待验收';
sheet.getCell('A2').font = { name: '微软雅黑', size: 10, color: { argb: 'FF475569' } };
sheet.getCell('A2').alignment = { horizontal: 'left', vertical: 'middle' };
sheet.getCell('A2').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
sheet.getRow(2).height = 24;

sheet.mergeCells('A3:J3');
sheet.getCell('A3').value = '执行说明：按编号顺序验收；“验收结果”选择未执行、通过、不通过或阻塞；问题需记录现象、复现步骤及截图。';
sheet.getCell('A3').font = { name: '微软雅黑', size: 10, color: { argb: 'FF64748B' } };
sheet.getCell('A3').alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
sheet.getRow(3).height = 28;

const headerRow = sheet.getRow(4);
columns.forEach(([name, width], index) => {
  const column = sheet.getColumn(index + 1);
  column.width = width;
  const cell = headerRow.getCell(index + 1);
  cell.value = name;
  cell.font = { name: '微软雅黑', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
  cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
  cell.border = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };
});
headerRow.height = 28;

sourceRows.forEach((source, index) => {
  const rowNumber = index + 5;
  const row = sheet.getRow(rowNumber);
  const normalized = source.slice(0, 7);
  while (normalized.length < 7) normalized.push('');
  row.values = [...normalized, '未执行', '', ''];
  row.height = 52;

  row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
    cell.font = { name: '微软雅黑', size: 10, color: { argb: 'FF1E293B' } };
    cell.alignment = {
      horizontal: [1, 3, 8, 10].includes(columnNumber) ? 'center' : 'left',
      vertical: 'top',
      wrapText: true,
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    };
    if (index % 2 === 1) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    }
  });

  const priority = String(row.getCell(3).value ?? '').toUpperCase();
  if (priority === 'P0') {
    row.getCell(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
    row.getCell(3).font = { name: '微软雅黑', size: 10, bold: true, color: { argb: 'FFB91C1C' } };
  } else if (priority === 'P1') {
    row.getCell(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
    row.getCell(3).font = { name: '微软雅黑', size: 10, bold: true, color: { argb: 'FFB45309' } };
  }

  row.getCell(8).dataValidation = {
    type: 'list',
    allowBlank: false,
    formulae: ['"未执行,通过,不通过,阻塞"'],
    showErrorMessage: true,
    errorTitle: '请选择验收结果',
    error: '验收结果仅支持：未执行、通过、不通过、阻塞',
  };
});

sheet.autoFilter = { from: 'A4', to: `J${sourceRows.length + 4}` };
sheet.getColumn(1).eachCell((cell, rowNumber) => {
  if (rowNumber >= 5) cell.font = { ...cell.font, color: { argb: 'FF174EA6' }, bold: true };
});
sheet.getColumn(8).eachCell((cell, rowNumber) => {
  if (rowNumber >= 5) {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    cell.font = { name: '微软雅黑', size: 10, color: { argb: 'FF475569' } };
  }
});

sheet.headerFooter.oddFooter = '&L&"微软雅黑"&9iFLY.FlowOS&C&"微软雅黑"&9第 &P / &N 页&R&"微软雅黑"&9【1215】工单监控一期';

await fs.mkdir(outputDir, { recursive: true });
const workbookBuffer = await workbook.xlsx.writeBuffer();
await fs.writeFile(outputPath, Buffer.from(workbookBuffer));

const verificationWorkbook = new ExcelJS.Workbook();
await verificationWorkbook.xlsx.load(workbookBuffer);
const verificationSheet = verificationWorkbook.getWorksheet('验收清单');
const expectedRowCount = sourceRows.length + 4;
if (!verificationSheet || verificationSheet.rowCount !== expectedRowCount) {
  throw new Error(`工作簿校验失败：预期 ${expectedRowCount} 行，实际 ${verificationSheet?.rowCount ?? 0} 行`);
}
if (verificationSheet.getCell('H5').dataValidation?.type !== 'list') {
  throw new Error('工作簿校验失败：验收结果下拉未写入');
}

console.log(JSON.stringify({
  outputPath,
  caseCount: sourceRows.length,
  worksheet: verificationSheet.name,
  rowCount: verificationSheet.rowCount,
  resultValidation: verificationSheet.getCell('H5').dataValidation.type,
}, null, 2));
