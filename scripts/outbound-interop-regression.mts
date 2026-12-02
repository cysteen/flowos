import assert from 'node:assert/strict';
import {
  OUTBOUND_INTEROP_STORAGE_KEY,
  createOutboundInteropEngine,
  scopeRecordsForRecordingAccess,
  type EnsureOutboundInteropInput,
  type StorageLike,
} from '../src/stores/outboundInterop.ts';

function input(id: string): EnsureOutboundInteropInput {
  return {
    ticketNo: 'IFLYTS-20260610-00002',
    contactRecordId: id,
    tenantId: 'DEMO-TENANT-t1',
    platformScope: 'DEMO-PLATFORM-RONGLIAN',
    realCallId: `DEMO-REAL-CALL-${id}`,
    occurredAt: '2026-11-22 10:00:00',
    originEntry: 'regression',
    connected: true,
    hasRecording: true,
  };
}

function memoryStorage(): StorageLike & { writes: string[] } {
  const data = new Map<string, string>();
  const writes: string[] = [];
  return {
    writes,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); writes.push(value); },
    removeItem: (key) => { data.delete(key); },
  };
}

function verifyPermissionMasking() {
  const source = [
    { id: 'with', kind: 'call', recording: { id: 'secret' }, asr: [{ text: 'secret' }] },
    { id: 'without', kind: 'call' },
  ];
  const masked = scopeRecordsForRecordingAccess(source, false);
  assert.equal(masked.length, 2);
  for (const row of masked) {
    assert.equal(row.recordingAccess, 'masked');
    assert.equal('recording' in row, false);
    assert.equal('asr' in row, false);
  }
  assert.equal('recording' in source[0], true, 'source data must not be mutated');

  const engine = createOutboundInteropEngine(memoryStorage());
  const withResource = engine.ensure(input('with'), false);
  const withoutResource = engine.ensure({ ...input('without'), hasRecording: false }, false);
  assert.deepEqual(withResource.recording, withoutResource.recording);
  assert.equal(withResource.recording.masked, true);
}

function verifyPrototypeCannotForgeThirdPartySuccess() {
  const engine = createOutboundInteropEngine(memoryStorage(), () => '2026-11-22 10:01:00');
  const seed = input('c3');
  const before = engine.ensure(seed, true);
  const verify = engine.verifySync(before.key, 'target-exists', '人工填写已存在', true);
  const refresh = engine.refreshRecording(before.key, seed, true);
  assert.equal(verify.ok, false);
  assert.equal(refresh.ok, false);
  assert.equal(engine.get(before.key, seed, true)?.syncStatus, before.syncStatus);
  assert.equal(engine.get(before.key, seed, true)?.recording.masked, false);
}

function verifyStableIdentifiersAndNoDuplicate() {
  const storage = memoryStorage();
  const engine = createOutboundInteropEngine(storage, () => '2026-11-22 10:02:00');
  const seed = input('c-nc1');
  const before = engine.ensure(seed, true);
  const count = engine.getPersistedRecordCount();
  const action = engine.retrySync(before.key, true);
  const after = engine.get(before.key, seed, true);
  assert.equal(action.ok, false);
  assert.match(before.attemptId, /^DEMO-ATTEMPT-/);
  assert.match(before.platformCallId, /^DEMO-REAL-CALL-/);
  assert.match(before.tenantId, /^DEMO-/);
  assert.match(before.platformScope, /^DEMO-/);
  assert.match(before.realCallId, /^DEMO-/);
  assert.equal(before.key, `${seed.ticketNo}::${seed.contactRecordId}`);
  assert.equal(after?.attemptId, before.attemptId);
  assert.equal(after?.platformCallId, before.platformCallId);
  assert.equal(engine.getPersistedRecordCount(), count);

  const available = engine.ensure(input('c1'), true);
  assert.equal(available.recording.masked, false);
  if (!available.recording.masked) assert.match(available.recording.recordingId ?? '', /^DEMO-REC-/);
}

function verifyPersistenceFailureRecovery() {
  let failing = true;
  const data = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      if (failing) throw new Error('quota');
      data.set(key, value);
    },
    removeItem: (key) => { data.delete(key); },
  };
  const engine = createOutboundInteropEngine(storage);
  engine.ensure(input('persist-recovery'), true);
  assert.match(engine.getPersistenceError(), /保存失败/);
  failing = false;
  const recovered = engine.retryPersistence();
  assert.equal(recovered.ok, true);
  assert.equal(engine.getPersistenceError(), '');
  assert.ok(data.get(OUTBOUND_INTEROP_STORAGE_KEY));
}

verifyPermissionMasking();
verifyPrototypeCannotForgeThirdPartySuccess();
verifyStableIdentifiersAndNoDuplicate();
verifyPersistenceFailureRecovery();
console.log('outbound-interop regression: 4/4 passed');
