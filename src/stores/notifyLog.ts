import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { useTenantStore } from '@/stores/tenant';
import type { NotifyKind, NotifyRecord } from '@/views/tickets/types/operationTabs';
import { canReadPersonalNotice } from '@/domain/complaintEscalationNotice';

export interface RuntimeNotifyRecord extends NotifyRecord {
  ticketNo: string;
  targetTicketNo?: string;
  tenantId: string;
  receiverIds: string[];
  readByIds?: string[];
  dedupeKey?: string;
  occurrence?: string;
  ruleId?: string;
  prototypeOnly?: boolean;
  deliveryState?: 'stored' | 'memory-only';
  event: string;
}

export interface RuntimeNotifyDiagnostic {
  id: string;
  tenantId: string;
  event: string;
  ticketNo: string;
  targetTicketNo?: string;
  occurrence?: string;
  status: 'sent' | 'skipped' | 'delivery-failed';
  reason: string;
  at: string;
}

function nowStamp(at = Date.now()) {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export interface EmitNotifyInput {
  ticketNo: string;
  targetTicketNo?: string;
  tenantId?: string;
  receiverIds?: string[];
  dedupeKey?: string;
  occurrence?: string;
  ruleId?: string;
  prototypeOnly?: boolean;
  at?: number;
  event: string;
  kind: NotifyKind;
  title: string;
  receivers: (string | null | undefined)[];
  content: string;
  channel?: string;
  status?: string;
}

interface SavedNotifyLog {
  records: RuntimeNotifyRecord[];
  seq: number;
}

const KEY_PREFIX = 'flowos-notify-log:';
const DIAGNOSTIC_KEY_PREFIX = 'flowos-notify-diagnostics:';
const MAX_RECORDS_PER_TENANT = 500;
const MAX_DIAGNOSTICS_PER_TENANT = 200;

export const useNotifyLogStore = defineStore('notifyLog', () => {
  const tenant = useTenantStore();
  const activeTenantId = computed(() => tenant.currentTenantId ?? 't1');
  const records = ref<RuntimeNotifyRecord[]>([]);
  const diagnostics = ref<RuntimeNotifyDiagnostic[]>([]);
  const seq = ref(0);
  const tabId = Math.random().toString(36).slice(2, 8);
  let hydrating = false;

  const storageKey = (tenantId: string) => `${KEY_PREFIX}${tenantId}`;
  const diagnosticStorageKey = (tenantId: string) => `${DIAGNOSTIC_KEY_PREFIX}${tenantId}`;

  function readSaved(tenantId = activeTenantId.value): SavedNotifyLog {
    try {
      const raw = localStorage.getItem(storageKey(tenantId));
      if (!raw) return { records: [], seq: 0 };
      const saved = JSON.parse(raw) as Partial<SavedNotifyLog>;
      const tenantRecords = Array.isArray(saved.records)
        ? saved.records.filter((record) => record.tenantId === tenantId)
        : [];
      return {
        records: tenantRecords,
        seq: typeof saved.seq === 'number' ? saved.seq : tenantRecords.length,
      };
    } catch {
      return { records: [], seq: 0 };
    }
  }

  function hydrate(tenantId = activeTenantId.value) {
    hydrating = true;
    const saved = readSaved(tenantId);
    records.value = saved.records;
    seq.value = saved.seq;
    try {
      const raw = JSON.parse(localStorage.getItem(diagnosticStorageKey(tenantId)) ?? '[]') as RuntimeNotifyDiagnostic[];
      diagnostics.value = Array.isArray(raw) ? raw.filter((item) => item.tenantId === tenantId) : [];
    } catch {
      diagnostics.value = [];
    }
    queueMicrotask(() => { hydrating = false; });
  }

  function persist(): boolean {
    if (hydrating) return true;
    try {
      const tenantId = activeTenantId.value;
      const mine = new Set(records.value.map((record) => record.id));
      const otherTabs = readSaved(tenantId).records.filter((record) => !mine.has(record.id));
      const merged = [...records.value, ...otherTabs]
        .filter((record) => record.tenantId === tenantId)
        .sort((a, b) => a.when.localeCompare(b.when))
        .slice(-MAX_RECORDS_PER_TENANT);
      localStorage.setItem(storageKey(tenantId), JSON.stringify({ records: merged, seq: seq.value }));
      return true;
    } catch {
      return false;
    }
  }

  hydrate();
  watch(() => activeTenantId.value, (tenantId) => hydrate(tenantId));
  watch([records, seq], persist, { deep: true });

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (event) => {
      if (event.key !== storageKey(activeTenantId.value) || !event.newValue) return;
      const saved = readSaved();
      const merged = new Map(records.value.map((record) => [record.id, record]));
      saved.records.forEach((record) => merged.set(record.id, record));
      records.value = [...merged.values()]
        .sort((a, b) => a.when.localeCompare(b.when))
        .slice(-MAX_RECORDS_PER_TENANT);
      seq.value = Math.max(seq.value, saved.seq);
    });
  }

  function emit(input: EmitNotifyInput): RuntimeNotifyRecord | null {
    const tenantId = input.tenantId ?? activeTenantId.value;
    const receivers = [...new Set(input.receivers.map((value) => (value ?? '').trim()).filter(Boolean))];
    const receiverIds = [...new Set((input.receiverIds ?? []).map((value) => value.trim()).filter(Boolean))];
    if (!receivers.length) return null;
    const dedupeId = input.dedupeKey ? `managed-${encodeURIComponent(input.dedupeKey)}` : undefined;
    const saved = readSaved(tenantId);
    const activeRecords = tenantId === activeTenantId.value ? records.value : [];
    if (dedupeId && [...activeRecords, ...saved.records].some((record) => record.id === dedupeId)) return null;
    const nextSeq = tenantId === activeTenantId.value ? seq.value + 1 : saved.seq + 1;
    if (tenantId === activeTenantId.value) seq.value = nextSeq;
    const record: RuntimeNotifyRecord = {
      id: dedupeId ?? `nl-${tabId}-${nextSeq}`,
      ticketNo: input.ticketNo,
      targetTicketNo: input.targetTicketNo,
      tenantId,
      receiverIds,
      readByIds: [],
      event: input.event,
      kind: input.kind,
      title: input.title,
      receiver: receivers.join('、'),
      when: nowStamp(input.at),
      channel: input.channel ?? '站内信 + i讯飞',
      status: input.status ?? '未读',
      content: input.content,
      ...(input.dedupeKey ? {
        dedupeKey: input.dedupeKey,
        occurrence: input.occurrence,
        ruleId: input.ruleId,
        prototypeOnly: input.prototypeOnly,
        deliveryState: 'stored',
      } : {}),
    };
    if (tenantId === activeTenantId.value) {
      records.value.push(record);
      if (records.value.length > MAX_RECORDS_PER_TENANT) {
        records.value = records.value.slice(-MAX_RECORDS_PER_TENANT);
      }
      if (input.dedupeKey && !persist()) {
        // A failed managed delivery must remain retryable. Do not leave a
        // memory-only record that would consume the business dedupe key.
        records.value = records.value.filter((item) => item.id !== record.id);
        seq.value = Math.max(0, seq.value - 1);
        record.deliveryState = 'memory-only';
      }
    } else {
      try {
        const merged = [...saved.records, record]
          .filter((item) => item.tenantId === tenantId)
          .sort((a, b) => a.when.localeCompare(b.when))
          .slice(-MAX_RECORDS_PER_TENANT);
        localStorage.setItem(storageKey(tenantId), JSON.stringify({ records: merged, seq: nextSeq }));
      } catch {
        record.deliveryState = 'memory-only';
      }
    }
    return record;
  }

  function recordDiagnostic(input: Omit<RuntimeNotifyDiagnostic, 'id' | 'tenantId' | 'at'> & { tenantId?: string; at?: number }) {
    const tenantId = input.tenantId ?? activeTenantId.value;
    const diagnostic: RuntimeNotifyDiagnostic = {
      ...input,
      id: `nd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      tenantId,
      at: nowStamp(input.at),
    };
    let targetDiagnostics = diagnostics.value;
    if (tenantId !== activeTenantId.value) {
      try {
        const raw = JSON.parse(localStorage.getItem(diagnosticStorageKey(tenantId)) ?? '[]') as RuntimeNotifyDiagnostic[];
        targetDiagnostics = Array.isArray(raw) ? raw : [];
      } catch {
        targetDiagnostics = [];
      }
    }
    const nextDiagnostics = [diagnostic, ...targetDiagnostics]
      .filter((item) => item.tenantId === tenantId)
      .slice(0, MAX_DIAGNOSTICS_PER_TENANT);
    if (tenantId === activeTenantId.value) diagnostics.value = nextDiagnostics;
    try {
      localStorage.setItem(diagnosticStorageKey(tenantId), JSON.stringify(nextDiagnostics));
    } catch {
      // 诊断留在当前会话内；不得反向影响已经完成的工单事务。
    }
    return diagnostic;
  }

  function recordsOf(ticketNo: string): RuntimeNotifyRecord[] {
    return records.value
      .filter((record) => record.tenantId === activeTenantId.value && record.ticketNo === ticketNo)
      .slice()
      .sort((a, b) => b.when.localeCompare(a.when));
  }

  function hasOccurrence(event: string, occurrence: string, tenantId = activeTenantId.value): boolean {
    const current = tenantId === activeTenantId.value ? records.value : [];
    return [...current, ...readSaved(tenantId).records]
      .some((record) => record.tenantId === tenantId && record.event === event && record.occurrence === occurrence);
  }

  function inboxFor(tenantId: string, recipientId: string): RuntimeNotifyRecord[] {
    return records.value
      .filter((record) => canReadPersonalNotice({
        activeTenantId: activeTenantId.value,
        requestedTenantId: tenantId,
        recordTenantId: record.tenantId,
        recipientId,
        receiverIds: record.receiverIds,
      }))
      .slice()
      .sort((a, b) => b.when.localeCompare(a.when));
  }

  function markRead(id: string, tenantId: string, recipientId: string): boolean {
    const record = records.value.find((item) => item.id === id && canReadPersonalNotice({
      activeTenantId: activeTenantId.value,
      requestedTenantId: tenantId,
      recordTenantId: item.tenantId,
      recipientId,
      receiverIds: item.receiverIds,
    }));
    if (!record) return false;
    record.readByIds = [...new Set([...(record.readByIds ?? []), recipientId])];
    record.status = '已读';
    persist();
    return true;
  }

  function unreadCount(tenantId: string, recipientId: string): number {
    return inboxFor(tenantId, recipientId).filter((record) => !(record.readByIds ?? []).includes(recipientId)).length;
  }

  return { records, diagnostics, emit, recordDiagnostic, recordsOf, hasOccurrence, inboxFor, markRead, unreadCount };
});
