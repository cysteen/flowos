import type {
  AttachmentCountSummary,
  AttachmentFileCount,
  AttachmentHistoryRecord,
} from '@/views/tickets/types/operationTabs';

export type AttachmentCountRefreshReason = 'tab-enter' | 'upload' | 'delete' | 'full-refresh';
export type AttachmentCountMockScenario = 'ready' | 'partial' | 'error';

export interface AttachmentCountRequest {
  ticketNo: string;
  reason: AttachmentCountRefreshReason;
}

interface AttachmentCountServerFixture {
  agent: number;
  /** 与计数一起保存坐席附件元数据，刷新后仍可按 ID 和上传账号校验。 */
  agentFiles?: AttachmentHistoryRecord[];
  customer: number;
  scenario: AttachmentCountMockScenario;
}

const serverWarehouse = new Map<string, AttachmentCountServerFixture>();
const STORAGE_KEY = 'flowos:mock-server:attachment-count:v1';

function isFixture(value: unknown): value is AttachmentCountServerFixture {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<AttachmentCountServerFixture>;
  return Number.isInteger(item.agent)
    && (item.agentFiles === undefined || Array.isArray(item.agentFiles))
    && Number.isInteger(item.customer)
    && (item.scenario === 'ready' || item.scenario === 'partial' || item.scenario === 'error');
}

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function readStoredFixture(ticketNo: string): AttachmentCountServerFixture | null {
  try {
    const raw = storage()?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const warehouse = JSON.parse(raw) as Record<string, unknown>;
    const fixture = warehouse[ticketNo];
    return isFixture(fixture) ? { ...fixture } : null;
  } catch {
    return null;
  }
}

function persistFixture(ticketNo: string, fixture: AttachmentCountServerFixture): void {
  try {
    const target = storage();
    if (!target) return;
    let warehouse: Record<string, unknown> = {};
    try {
      const raw = target.getItem(STORAGE_KEY);
      if (raw) warehouse = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      warehouse = {};
    }
    warehouse[ticketNo] = { ...fixture };
    target.setItem(STORAGE_KEY, JSON.stringify(warehouse));
  } catch {
    // localStorage can be unavailable or full; the in-memory mock remains usable.
  }
}

function stableHash(input: string): number {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function fixtureFor(ticketNo: string): AttachmentCountServerFixture {
  const key = ticketNo || 'DEMO-TICKET-UNKNOWN';
  const existing = serverWarehouse.get(key);
  if (existing) return existing;
  const stored = readStoredFixture(key);
  if (stored) {
    serverWarehouse.set(key, stored);
    return stored;
  }
  const hash = stableHash(key);
  const created = {
    agent: 1 + (hash % 4),
    customer: (hash >>> 3) % 5,
    scenario: 'ready' as const,
  };
  serverWarehouse.set(key, created);
  persistFixture(key, created);
  return created;
}

export function attachmentCountScenarioFromSearch(search: string): AttachmentCountMockScenario | null {
  try {
    const scenario = new URLSearchParams(search).get('attachmentCountScenario');
    return scenario === 'partial' || scenario === 'error' ? scenario : null;
  } catch {
    return null;
  }
}

function effectiveScenario(fixture: AttachmentCountServerFixture): AttachmentCountMockScenario {
  const search = typeof globalThis.location?.search === 'string' ? globalThis.location.search : '';
  return attachmentCountScenarioFromSearch(search) ?? fixture.scenario;
}

function count(value: number, complete: boolean): AttachmentFileCount {
  return { loaded: value, complete, known: true };
}

function responseFromFixture(
  fixture: AttachmentCountServerFixture,
  scenario = effectiveScenario(fixture),
): AttachmentCountSummary {
  const complete = scenario === 'ready';
  const agent = count(fixture.agent, complete);
  const customer = count(fixture.customer, complete);
  return {
    agent,
    customer,
    total: count(fixture.agent + fixture.customer, complete),
    status: complete ? 'ready' : 'partial',
    refreshedAt: new Date().toISOString(),
  };
}

/** Simulates attachmentCount returned directly by the ticket detail endpoint. */
export function attachmentCountFromTicketDetail(ticketNo: string): AttachmentCountSummary {
  const fixture = fixtureFor(ticketNo);
  const scenario = effectiveScenario(fixture);
  if (scenario === 'error') {
    return {
      agent: { loaded: 0, complete: false, known: false },
      customer: { loaded: 0, complete: false, known: false },
      total: { loaded: 0, complete: false, known: false },
      status: 'error',
      errorMessage: '附件数量加载失败',
    };
  }
  return responseFromFixture(fixture, scenario);
}

/**
 * Simulates GET /tickets/{ticketNo}/attachments/count.
 * The request contains no attachment details; aggregation belongs to the server fixture warehouse.
 */
export async function fetchAttachmentCount(
  request: AttachmentCountRequest,
): Promise<AttachmentCountSummary> {
  await new Promise((resolve) => setTimeout(resolve, 80));
  const fixture = fixtureFor(request.ticketNo);
  const scenario = effectiveScenario(fixture);
  if (scenario === 'error') throw new Error('attachment-count-mock-error');
  return responseFromFixture(fixture, scenario);
}

/** 初始化本单的模拟服务端明细。已有聚合可能还包含未加载的附件。 */
export function mockAgentAttachmentHistory(
  ticketNo: string,
  seed: readonly AttachmentHistoryRecord[],
): AttachmentHistoryRecord[] {
  const fixture = fixtureFor(ticketNo);
  if (!fixture.agentFiles) {
    fixture.agentFiles = seed.filter((file) => !file.deleted).map((file) => ({ ...file }));
    fixture.agent = Math.max(fixture.agent, fixture.agentFiles.length);
  }
  return fixture.agentFiles.map((file) => ({ ...file }));
}

/** 数量演示可只传数量，实际上传同时记下文件元数据。 */
export function commitMockAttachmentUpload(ticketNo: string, added: number | AttachmentHistoryRecord[]): void {
  const addedCount = typeof added === 'number' ? added : added.length;
  if (addedCount <= 0) return;
  const fixture = fixtureFor(ticketNo);
  if (typeof added !== 'number') {
    (fixture.agentFiles ??= []).push(...added.map((file) => ({ ...file })));
  }
  fixture.agent += addedCount;
  persistFixture(ticketNo || 'DEMO-TICKET-UNKNOWN', fixture);
}

export function isOwnAttachment(file: AttachmentHistoryRecord, account: string): boolean {
  return !!account && !file.deleted && file.uploadedByAccount === account;
}

/** 仅允许按本单坐席附件 ID 删除一次，客户短链接不进入此仓。 */
export function commitMockAttachmentDelete(ticketNo: string, id: string, account: string): boolean {
  const fixture = fixtureFor(ticketNo);
  const files = fixture.agentFiles;
  if (!files) return false;
  const index = files.findIndex((file) => file.id === id);
  if (index < 0 || !isOwnAttachment(files[index], account)) return false;
  files.splice(index, 1);
  fixture.agent -= 1;
  persistFixture(ticketNo, fixture);
  return true;
}

/** Test/demo control for partial and error responses. */
export function setAttachmentCountMockScenario(
  ticketNo: string,
  scenario: AttachmentCountMockScenario,
): void {
  const fixture = fixtureFor(ticketNo);
  fixture.scenario = scenario;
  persistFixture(ticketNo || 'DEMO-TICKET-UNKNOWN', fixture);
}

/** Regression helper: simulates a new page process while retaining mock server storage. */
export function clearAttachmentCountMemoryCacheForTest(): void {
  serverWarehouse.clear();
}
