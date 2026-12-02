import assert from 'node:assert/strict';
import {
  attachmentCountLabel,
  emptyAttachmentCountSummary,
} from '../src/views/tickets/types/operationTabs.ts';
import {
  attachmentCountFromTicketDetail,
  attachmentCountScenarioFromSearch,
  clearAttachmentCountMemoryCacheForTest,
  commitMockAttachmentUpload,
  fetchAttachmentCount,
  setAttachmentCountMockScenario,
} from '../src/mock/attachmentCount.ts';

class MemoryStorage implements Storage {
  private readonly data = new Map<string, string>();
  get length() { return this.data.size; }
  clear() { this.data.clear(); }
  getItem(key: string) { return this.data.get(key) ?? null; }
  key(index: number) { return [...this.data.keys()][index] ?? null; }
  removeItem(key: string) { this.data.delete(key); }
  setItem(key: string, value: string) { this.data.set(key, String(value)); }
}

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: new MemoryStorage(),
});

const errorSummary = {
  ...emptyAttachmentCountSummary('error'),
  agent: { loaded: 7, complete: true, known: true },
  customer: { loaded: 5, complete: true, known: true },
  total: { loaded: 12, complete: true, known: true },
};
assert.equal(attachmentCountLabel(errorSummary.agent, errorSummary.status), '—');
assert.equal(attachmentCountLabel(errorSummary.customer, errorSummary.status), '—');
assert.equal(attachmentCountLabel(errorSummary.total, errorSummary.status), '—');

assert.equal(attachmentCountScenarioFromSearch('?attachmentCountScenario=partial'), 'partial');
assert.equal(attachmentCountScenarioFromSearch('?attachmentCountScenario=error'), 'error');
assert.equal(attachmentCountScenarioFromSearch('?attachmentCountScenario=ready'), null);

const demoTicket = 'AT-REGRESSION-QUERY';
setAttachmentCountMockScenario(demoTicket, 'ready');
Object.defineProperty(globalThis, 'location', {
  configurable: true,
  value: { search: '?attachmentCountScenario=partial' },
});
assert.equal(attachmentCountFromTicketDetail(demoTicket).status, 'partial');
Object.defineProperty(globalThis, 'location', {
  configurable: true,
  value: { search: '' },
});
assert.equal(attachmentCountFromTicketDetail(demoTicket).status, 'ready');

const partialTicket = 'AT-REGRESSION-PARTIAL';
setAttachmentCountMockScenario(partialTicket, 'partial');
const partial = await fetchAttachmentCount({ ticketNo: partialTicket, reason: 'tab-enter' });
assert.equal(partial.status, 'partial');
assert.match(attachmentCountLabel(partial.total, partial.status), /^已加载 \d+$/);

const persistedTicket = 'AT-REGRESSION-PERSISTED';
setAttachmentCountMockScenario(persistedTicket, 'ready');
const before = attachmentCountFromTicketDetail(persistedTicket).total.loaded;
commitMockAttachmentUpload(persistedTicket, 2);
clearAttachmentCountMemoryCacheForTest();
const afterReload = attachmentCountFromTicketDetail(persistedTicket);
assert.equal(afterReload.status, 'ready');
assert.equal(afterReload.total.loaded, before + 2);
const afterRefetch = await fetchAttachmentCount({ ticketNo: persistedTicket, reason: 'full-refresh' });
assert.equal(afterRefetch.total.loaded, before + 2);

const errorTicket = 'AT-REGRESSION-ERROR';
setAttachmentCountMockScenario(errorTicket, 'error');
await assert.rejects(
  fetchAttachmentCount({ ticketNo: errorTicket, reason: 'tab-enter' }),
  /attachment-count-mock-error/,
);

class ThrowingStorage implements Storage {
  get length() { throw new Error('storage-disabled'); }
  clear() { throw new Error('storage-disabled'); }
  getItem() { throw new Error('storage-disabled'); }
  key() { throw new Error('storage-disabled'); }
  removeItem() { throw new Error('storage-disabled'); }
  setItem() { throw new Error('storage-disabled'); }
}

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: new ThrowingStorage(),
});
clearAttachmentCountMemoryCacheForTest();
const fallbackTicket = 'AT-REGRESSION-STORAGE-FALLBACK';
const fallbackBefore = attachmentCountFromTicketDetail(fallbackTicket).total.loaded;
commitMockAttachmentUpload(fallbackTicket, 1);
const fallbackAfter = await fetchAttachmentCount({ ticketNo: fallbackTicket, reason: 'upload' });
assert.equal(fallbackAfter.total.loaded, fallbackBefore + 1);

console.log('attachment count regression: 15/15 checks passed');
