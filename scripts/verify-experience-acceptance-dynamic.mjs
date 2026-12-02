import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

async function loadArtifactTool() {
  try {
    return await import('@oai/artifact-tool');
  } catch {
    const runtimeEntry = path.join(
      os.homedir(),
      '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/@oai/artifact-tool/dist/artifact_tool.mjs',
    );
    if (!fs.existsSync(runtimeEntry)) {
      throw new Error('Node workbook runtime is unavailable. Set up @oai/artifact-tool before verification.');
    }
    return import(pathToFileURL(runtimeEntry).href);
  }
}

const workbookPath = path.resolve('../../PRD/【1215】工单体验优化验收清单.xlsx');
const expectedCaseCount = 183;
const { FileBlob, SpreadsheetFile } = await loadArtifactTool();
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(workbookPath));
const detail = workbook.worksheets.getItem('【1215】UAT验收功能点');
const summary = workbook.worksheets.getItem('需求范围与验收汇总');
if (!detail || !summary) throw new Error('Acceptance workbook sheets are incomplete.');

const detailValues = detail.getUsedRange().values;
const summaryRange = summary.getUsedRange();
const summaryValues = summaryRange.values;
const summaryFormulas = summaryRange.formulas;

const moduleCounts = new Map();
const ids = [];
let currentModule = '';
for (let index = 1; index < detailValues.length; index += 1) {
  const row = detailValues[index] ?? [];
  const moduleName = String(row[1] ?? '').trim();
  if (moduleName) currentModule = moduleName;
  const id = String(row[3] ?? '').trim();
  if (!id) continue;
  if (!currentModule) throw new Error(`Case ${id} has no module.`);
  ids.push(id);
  moduleCounts.set(currentModule, (moduleCounts.get(currentModule) ?? 0) + 1);
}

const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index);
if (ids.length !== expectedCaseCount || new Set(ids).size !== expectedCaseCount) {
  throw new Error(`Case count mismatch: total=${ids.length}, unique=${new Set(ids).size}, duplicates=${[...new Set(duplicateIds)].join(',') || 'none'}`);
}

let totalRowIndex = -1;
let moduleSummaryRows = 0;
let moduleSummaryTotal = 0;
for (let index = 1; index < summaryValues.length; index += 1) {
  const title = String(summaryValues[index]?.[2] ?? '').trim();
  if (!title) continue;
  if (title.endsWith('· 合计')) {
    totalRowIndex = index;
    continue;
  }
  const moduleName = title.split(' · ').at(-1);
  const expected = moduleCounts.get(moduleName);
  if (expected === undefined) continue;
  const displayed = Number(summaryValues[index]?.[4] ?? NaN);
  if (displayed !== expected) throw new Error(`Summary count mismatch for ${moduleName}: ${displayed} != ${expected}`);
  moduleSummaryRows += 1;
  moduleSummaryTotal += displayed;
}

if (moduleSummaryRows !== moduleCounts.size || moduleSummaryTotal !== expectedCaseCount) {
  throw new Error(`Module summary mismatch: rows=${moduleSummaryRows}/${moduleCounts.size}, total=${moduleSummaryTotal}`);
}
if (totalRowIndex < 0) throw new Error('Total summary row is missing.');

const totalDisplayed = Number(summaryValues[totalRowIndex]?.[4] ?? NaN);
const totalFormula = String(summaryFormulas[totalRowIndex]?.[4] ?? '').replace(/^=/, '');
const excelTotalRow = totalRowIndex + 1;
const expectedFormula = `SUM(E2:E${excelTotalRow - 1})`;
if (totalDisplayed !== expectedCaseCount || totalFormula !== expectedFormula) {
  throw new Error(`Total summary mismatch: value=${totalDisplayed}, formula=${totalFormula || 'none'}, expected=${expectedFormula}`);
}

const forbiddenTerms = ['主会话', '隔离主审'];
const leakedTerms = [];
for (const worksheet of workbook.worksheets.items) {
  const values = worksheet.getUsedRange()?.values ?? [];
  for (const row of values) {
    for (const value of row) {
      if (typeof value !== 'string') continue;
      for (const term of forbiddenTerms) if (value.includes(term)) leakedTerms.push(`${worksheet.name}:${term}`);
    }
  }
}
if (leakedTerms.length) throw new Error(`Internal collaboration terms remain: ${[...new Set(leakedTerms)].join(', ')}`);

console.log(JSON.stringify({
  status: 'passed',
  cases: ids.length,
  uniqueCases: new Set(ids).size,
  modules: moduleCounts.size,
  summaryTotal: totalDisplayed,
  summaryFormula: totalFormula,
}));
