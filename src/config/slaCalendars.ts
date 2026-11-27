import { reactive } from 'vue';

export interface CalWorkDay {
  day: string;
  on: boolean;
  amStart: string; amEnd: string;
  pmStart: string; pmEnd: string;
}

export type SlaCalendarStatus = 'active' | 'inactive';

export interface SlaCalendar {
  id: string;
  version: number;
  status: SlaCalendarStatus;
  name: string;
  builtin?: boolean;
  is724: boolean;
  workDays: CalWorkDay[];
  closedDates?: string[];
  workingDates?: string[];
}

export interface SlaCalendarSnapshot {
  id: string;
  version: number;
  name: string;
  is724: boolean;
  workDays: CalWorkDay[];
  closedDates: string[];
  workingDates: string[];
}

export const CAL_STANDARD_ID = 'cal-standard';
export const CAL_724_ID = 'cal-724';
export const CAL_AFTERSALE_ID = 'cal-aftersale';

function defWeek(): CalWorkDay[] {
  return [
    { day: '周一', on: true, amStart: '09:00', amEnd: '12:00', pmStart: '13:30', pmEnd: '18:00' },
    { day: '周二', on: true, amStart: '09:00', amEnd: '12:00', pmStart: '13:30', pmEnd: '18:00' },
    { day: '周三', on: true, amStart: '09:00', amEnd: '12:00', pmStart: '13:30', pmEnd: '18:00' },
    { day: '周四', on: true, amStart: '09:00', amEnd: '12:00', pmStart: '13:30', pmEnd: '18:00' },
    { day: '周五', on: true, amStart: '09:00', amEnd: '12:00', pmStart: '13:30', pmEnd: '18:00' },
    { day: '周六', on: false, amStart: '09:00', amEnd: '12:00', pmStart: '13:30', pmEnd: '17:00' },
    { day: '周日', on: false, amStart: '10:00', amEnd: '12:00', pmStart: '13:30', pmEnd: '17:00' },
  ];
}

export const CAL_STANDARD = '标准工作日历(9:00-18:00)';
export const CAL_724 = '7×24 自然时间';

const DEFAULT_CALENDARS: SlaCalendar[] = [
  { id: CAL_STANDARD_ID, version: 1, status: 'active', name: CAL_STANDARD, builtin: true, is724: false, workDays: defWeek() },
  { id: CAL_724_ID, version: 1, status: 'active', name: CAL_724, builtin: true, is724: true, workDays: defWeek() },
  {
    id: CAL_AFTERSALE_ID, version: 1, status: 'active', name: '售后工作日历', is724: false,
    workDays: defWeek().map((day) => ['周六', '周日'].includes(day.day) ? { ...day, on: true } : day),
  },
];

function cloneCalendar(calendar: SlaCalendar): SlaCalendar {
  return JSON.parse(JSON.stringify(calendar)) as SlaCalendar;
}

function normalizeCalendar(calendar: Partial<SlaCalendar>, index: number): SlaCalendar {
  const fallback = DEFAULT_CALENDARS[index] ?? DEFAULT_CALENDARS[0];
  return {
    ...cloneCalendar(fallback),
    ...calendar,
    id: String(calendar.id || `cal-migrated-${index + 1}`),
    version: Math.max(1, Number(calendar.version) || 1),
    status: calendar.status === 'inactive' ? 'inactive' : 'active',
    workDays: calendar.workDays?.length ? calendar.workDays : defWeek(),
    closedDates: [...(calendar.closedDates ?? [])],
    workingDates: [...(calendar.workingDates ?? [])],
  };
}

function initialCalendars(): SlaCalendar[] {
  try {
    const raw = localStorage.getItem('flowos-sla-engine:v1');
    const saved = raw ? (JSON.parse(raw) as { calendars?: Partial<SlaCalendar>[] }).calendars : undefined;
    return saved?.length ? saved.map(normalizeCalendar) : DEFAULT_CALENDARS.map(cloneCalendar);
  } catch {
    return DEFAULT_CALENDARS.map(cloneCalendar);
  }
}

export const slaCalendars = reactive<SlaCalendar[]>(initialCalendars());

const referenceSources = new Map<string, () => string[]>();

registerCalendarReferenceSource('sla-policy-storage', () => {
  try {
    const raw = localStorage.getItem('flowos-sla-policies:v1');
    const policies = raw ? JSON.parse(raw) as Array<{
      calendar?: string; respCalendar?: string; solveCalendar?: string;
      nodeSla?: Array<{ respCal?: string; procCal?: string }>;
    }> : [];
    return policies.flatMap((policy) => [
      policy.calendar,
      policy.respCalendar,
      policy.solveCalendar,
      ...(policy.nodeSla ?? []).flatMap((node) => [node.respCal, node.procCal]),
    ].filter((id): id is string => !!id));
  } catch {
    return [];
  }
});

export function registerCalendarReferences(getReferences: () => string[]): void {
  registerCalendarReferenceSource('sla-policy', getReferences);
}

export function registerCalendarReferenceSource(key: string, getReferences: () => string[]): void {
  referenceSources.set(key, getReferences);
}

export function calendarReferenceReasons(id: string): string[] {
  const reasons: string[] = [];
  referenceSources.forEach((read, key) => {
    try {
      if (read().includes(id)) reasons.push(key);
    } catch {
      reasons.push(`${key}:读取失败`);
    }
  });
  return reasons;
}

export function isCalendarReferenced(id: string): boolean {
  return calendarReferenceReasons(id).length > 0;
}

export function calendarById(id: string): SlaCalendar | undefined {
  return slaCalendars.find((calendar) => calendar.id === id);
}

export function calendarSnapshot(id: string): SlaCalendarSnapshot | undefined {
  const calendar = calendarById(id);
  if (!calendar) return undefined;
  return {
    id: calendar.id,
    version: calendar.version,
    name: calendar.name,
    is724: calendar.is724,
    workDays: JSON.parse(JSON.stringify(calendar.workDays)) as CalWorkDay[],
    closedDates: [...(calendar.closedDates ?? [])],
    workingDates: [...(calendar.workingDates ?? [])],
  };
}

/** Missing values stay missing. Runtime must surface the configuration error. */
export function calendarIdOf(idOrName?: string): string {
  if (!idOrName) return '';
  return slaCalendars.find((calendar) => calendar.id === idOrName || calendar.name === idOrName)?.id ?? '';
}

function stableCalendarId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `cal-${uuid}`;
  return `cal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function addCalendar(): SlaCalendar {
  const existing = new Set(slaCalendars.map((calendar) => calendar.name));
  let suffix = 1;
  let name = '新工作日历';
  while (existing.has(name)) { suffix += 1; name = `新工作日历 ${suffix}`; }
  const calendar: SlaCalendar = {
    id: stableCalendarId(), version: 1, status: 'active', name, is724: false, workDays: defWeek(),
    closedDates: [], workingDates: [],
  };
  slaCalendars.push(calendar);
  return calendar;
}

export function bumpCalendarVersion(id: string): boolean {
  const calendar = calendarById(id);
  if (!calendar) return false;
  calendar.version += 1;
  return true;
}

export function deactivateCalendar(id: string): boolean {
  const calendar = calendarById(id);
  if (!calendar || calendar.builtin) return false;
  calendar.status = 'inactive';
  calendar.version += 1;
  return true;
}

export function removeCalendar(id: string): boolean {
  const index = slaCalendars.findIndex((calendar) => calendar.id === id);
  if (index < 0 || slaCalendars[index].builtin || isCalendarReferenced(id)) return false;
  slaCalendars.splice(index, 1);
  return true;
}

export function renameCalendar(id: string, name: string): boolean {
  const calendar = calendarById(id);
  if (!calendar || calendar.builtin) return false;
  const normalized = name.trim();
  if (!normalized || slaCalendars.some((item) => item.id !== id && item.name === normalized)) return false;
  calendar.name = normalized;
  calendar.version += 1;
  return true;
}

export function calendarNames(): string[] {
  return slaCalendars.filter((calendar) => calendar.status === 'active').map((calendar) => calendar.name);
}
