import { ref } from 'vue';
import { message } from 'ant-design-vue';

type Cell = string | number;
type Column = [title: string, width: number, numberFormat?: string];

export function useMonitorExport(title: string, columns: Column[], getRows: () => Cell[][], groupScope?: () => string) {
  const exporting = ref(false);
  async function download() {
    if (exporting.value) return;
    exporting.value = true;
    try {
      // 加载 Excel 库之前固定筛选结果，避免自动刷新改变导出内容。
      const rows = getRows();
      const scope = groupScope?.();
      const capturedAt = new Date();
      const stamp = capturedAt.toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }).replace(/\D/g, '');
      const { default: ExcelJS } = await import('exceljs');
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet(scope ? '班组总览' : title);
      const headerRow = scope ? 2 : 1;
      sheet.columns = columns.map(([header, width]) => ({ header, width }));
      if (scope) sheet.insertRow(1, ['班组总览', scope, '导出时间', capturedAt.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })]);
      sheet.addRows(rows);
      columns.forEach(([, , format], index) => {
        if (format) sheet.getColumn(index + 1).numFmt = format;
      });
      sheet.getRow(headerRow).font = { bold: true };
      sheet.views = [{ state: 'frozen', ySplit: headerRow }];
      sheet.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: rows.length + headerRow, column: columns.length } };
      const buffer = await workbook.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = `${title}_${stamp}.xlsx`;
        link.click();
        if (scope) message.success(`已导出 ${rows.length} 个班组`);
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      message.error('导出失败，请重试');
    } finally {
      exporting.value = false;
    }
  }
  return { exporting, download };
}
