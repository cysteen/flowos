export type RecordingScopedRecord<T extends { recording?: unknown; asr?: unknown }> =
  | (T & { recordingAccess: 'visible' })
  | (Omit<T, 'recording' | 'asr'> & {
    recordingAccess: 'masked';
    recording?: never;
    asr?: never;
  });

/**
 * 录音权限在数据进入展示组件前完成裁剪，避免页面根据字段是否存在推断录音资源。
 */
export function scopeRecordsForRecordingAccess<T extends { recording?: unknown; asr?: unknown }>(
  records: readonly T[],
  canAccessRecording: boolean,
): RecordingScopedRecord<T>[] {
  if (canAccessRecording) {
    return records.map((record) => ({ ...record, recordingAccess: 'visible' as const }));
  }
  return records.map((record) => {
    const { recording: _recording, asr: _asr, ...safeRecord } = record;
    return { ...safeRecord, recordingAccess: 'masked' as const };
  });
}

export interface ManualRecordingSyncCandidate {
  kind: string;
  channel?: string;
  recordingAccess: 'visible' | 'masked';
  recording?: { recordingId?: string };
}

/**
 * 仅当外呼记录已有本地录音、用户有录音权限且尚未取得录音 ID 时，
 * 才提供人工“同步录音”入口。
 */
export function canManuallySyncRecording(record: ManualRecordingSyncCandidate): boolean {
  return record.kind === 'call'
    && record.channel !== '热线'
    && record.channel !== 'IM'
    && record.recordingAccess === 'visible'
    && !!record.recording
    && !record.recording.recordingId;
}
