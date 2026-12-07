import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  canManuallySyncRecording,
  scopeRecordsForRecordingAccess,
} from '../src/views/tickets/utils/recordingAccess.ts';

function verifyPermissionMasking() {
  const source = [
    { id: 'with', kind: 'call', recording: { recordingId: 'RL-001' }, asr: [{ text: 'secret' }] },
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

  const visible = scopeRecordsForRecordingAccess(source, true);
  assert.equal(visible[0].recordingAccess, 'visible');
  assert.equal(visible[0].recording?.recordingId, 'RL-001');
}

function verifyManualSyncGate() {
  const eligible = {
    kind: 'call',
    channel: '外呼',
    recordingAccess: 'visible' as const,
    recording: { progress: '00:30 / 01:00' },
  };
  assert.equal(canManuallySyncRecording(eligible), true);
  assert.equal(canManuallySyncRecording({ ...eligible, recording: { recordingId: 'RL-001' } }), false);
  assert.equal(canManuallySyncRecording({ ...eligible, recording: undefined }), false);
  assert.equal(canManuallySyncRecording({ ...eligible, recordingAccess: 'masked' }), false);
  assert.equal(canManuallySyncRecording({ ...eligible, channel: '热线' }), false);
  assert.equal(canManuallySyncRecording({ ...eligible, channel: 'IM' }), false);
  assert.equal(canManuallySyncRecording({ ...eligible, kind: 'sms' }), false);
}

async function verifyContactRecordContract() {
  const source = await readFile(
    new URL('../src/views/tickets/components/operation/tabs/OpContactRecordsTab.vue', import.meta.url),
    'utf8',
  );
  assert.match(source, /录音ID：\{\{ r\.recording\.recordingId \}\}/);
  assert.match(source, /@click\.stop="copyRecordingId\(r\.recording\.recordingId\)"/);
  assert.match(source, /v-else-if="canSyncRecording\(r\)"/);
  assert.match(source, /同步录音/);
  assert.doesNotMatch(source, /外呼互通核对详情|外呼录音互通/);
}

verifyPermissionMasking();
verifyManualSyncGate();
await verifyContactRecordContract();
console.log('outbound-interop regression: 3/3 passed');
