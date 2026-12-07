import dayjs, { type Dayjs } from 'dayjs';
export function buildPresetRange(days: number): [Dayjs, Dayjs] {
  return [dayjs().subtract(days - 1, 'day').startOf('day'), dayjs().endOf('day')];
}
export function buildDateRangePresets() {
  return [
    { label: '最近一周', value: buildPresetRange(7) },
    { label: '最近一个月', value: buildPresetRange(30) },
    { label: '最近三个月', value: buildPresetRange(90) },
  ];
}
