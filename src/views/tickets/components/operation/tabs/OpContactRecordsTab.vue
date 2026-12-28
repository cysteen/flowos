<script setup lang="ts">
import { reactive } from 'vue';
import {
  AudioOutlined,
  CopyOutlined,
  DownOutlined,
  SyncOutlined,
  UpOutlined,
  PhoneOutlined,
  MessageOutlined,
  MailOutlined,
  CommentOutlined,
  ExportOutlined,
} from '@ant-design/icons-vue';
import { message } from 'ant-design-vue';
import { CALL_END_REASONS, type ContactRecord } from '@/views/tickets/types/operationTabs';
import { formatCallDuration } from '@/stores/cti';
import {
  canManuallySyncRecording,
  type RecordingScopedRecord,
} from '@/views/tickets/utils/recordingAccess';
import { formatOpTime } from '@/views/tickets/utils/opTime';
import RecordingPlayer from '../RecordingPlayer.vue';

type ScopedContactRecord = RecordingScopedRecord<ContactRecord>;

const props = defineProps<{ records: ScopedContactRecord[]; showCallEndReason?: boolean }>();

const expandedAsr = reactive<Record<string, boolean>>({});
const expandedNote = reactive<Record<string, boolean>>({});
const syncingRecording = reactive<Record<string, boolean>>({});

const TITLE_ICON = {
  call: PhoneOutlined,
  sms: MessageOutlined,
  email: MailOutlined,
  im: CommentOutlined,
} as const;

function toggleAsr(id: string) {
  expandedAsr[id] = !expandedAsr[id];
}

function toggleNote(id: string) {
  expandedNote[id] = !expandedNote[id];
}

function jumpFirstline() {
  message.info('前往一线工作台查看 IM 记录');
}

async function copyRecordingId(recordingId: string) {
  try {
    await navigator.clipboard.writeText(recordingId);
    message.success('录音ID已复制');
  } catch {
    message.warning('复制失败，请手动复制');
  }
}

function canSyncRecording(r: ScopedContactRecord): boolean {
  return canManuallySyncRecording(r);
}

function syncRecording(r: ScopedContactRecord) {
  if (!canSyncRecording(r) || syncingRecording[r.id]) return;
  syncingRecording[r.id] = true;
  const key = `sync-recording-${r.id}`;
  message.loading({ content: '正在提交录音同步请求', key, duration: 0 });
  window.setTimeout(() => {
    syncingRecording[r.id] = false;
    message.info({ content: '录音同步请求已提交', key, duration: 2 });
  }, 600);
}

/**
 * 卡头右端那一行 ——〔`操作人: 王坐席 | 2026-06-17 15:08:22`〕。
 * 2026-10-07 裁决拿它当全页签时刻展示的**参照样式**，故格式与位置都保持不变；
 * 时刻仍过一道 formatOpTime，让精度不齐的那几条（只到分钟的）也排进同一个宽度。
 */
/** 与短信 / 邮件摘要一致：`字段: 值 | 字段: 值` */
const DETAIL_SEP = ' | ';

function joinDetailLine(...segments: string[]): string {
  return segments.filter(Boolean).join(DETAIL_SEP);
}

function summaryFields(summary: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of summary.split('|')) {
    const m = part.trim().match(/^([^:：]+)[:：]\s*(.+)$/);
    if (m) map.set(m[1].trim(), m[2].trim());
  }
  return map;
}

/** 完整日期支持 ISO Z / 偏移；与系统时间工具一致按本地时区展示，保留来源精度。 */
function contactTimeParts(raw?: string | null): { date: Date; hasSeconds: boolean; fraction?: string } | null {
  const match = raw?.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})?$/i);
  if (!match) return null;
  const [, year, month, day, hour, minute, second, fraction, zone] = match;
  const y = Number(year), m = Number(month), d = Number(day), hh = Number(hour);
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (m < 1 || m > 12 || d < 1 || d > monthDays[m - 1]
    || hh > 24 || Number(minute) > 59 || Number(second ?? 0) > 59
    || (hh === 24 && (Number(minute) !== 0 || Number(second ?? 0) !== 0 || Number(fraction ?? 0) !== 0))) return null;
  const normalizedZone = zone?.toUpperCase().replace(/([+-]\d{2})(\d{2})$/, '$1:$2') ?? '';
  if (normalizedZone !== '' && normalizedZone !== 'Z'
    && (Number(normalizedZone.slice(1, 3)) > 23 || Number(normalizedZone.slice(4)) > 59)) return null;
  // 先校验日历值，避免 Date 将 2 月 30 日自动归一化；无偏移日期按系统本地时间解析。
  const date = new Date(`${year}-${month}-${day}T${hour}:${minute}${second === undefined ? '' : `:${second}`}${fraction ? `.${fraction.padEnd(3, '0')}` : ''}${normalizedZone}`);
  return Number.isFinite(date.getTime()) ? { date, hasSeconds: second !== undefined, fraction } : null;
}

function formatContactTime(raw?: string | null): string {
  const parts = contactTimeParts(raw);
  if (!parts) return '—';
  const { date, hasSeconds, fraction } = parts;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}${hasSeconds ? `:${pad(date.getSeconds())}` : ''}${fraction ? `.${fraction}` : ''}`;
}

function spanRingDuration(startedAt?: string | null, endedAt?: string | null): string {
  const start = contactTimeParts(startedAt);
  const end = contactTimeParts(endedAt);
  if (!start?.hasSeconds || !end?.hasSeconds) return '—';
  const ms = end.date.getTime() - start.date.getTime();
  return Number.isFinite(ms) && ms >= 0 ? formatCallDuration(ms) : '—';
}

function isOutboundCallRecord(r: ScopedContactRecord): boolean {
  return r.kind === 'call' && r.channel !== '热线' && r.channel !== 'IM';
}

/** 明确未接通的记录不展示矛盾的接通时刻或通话时长。 */
function isUnconnected(r: ScopedContactRecord): boolean {
  return /未接通|未接听|无人接听|忙线|拒接|取消|失败/.test(summaryFields(r.summary).get('状态') ?? '');
}

function outboundRingDuration(r: ScopedContactRecord): string {
  const span = r.callSpan;
  const seg = summaryFields(r.summary);
  const ringEnd = !isUnconnected(r) && span?.connectedAt?.trim() ? span.connectedAt : span?.endedAt;
  return (
    seg.get('振铃时长')
    ?? spanRingDuration(r.mobileCallback ? span?.ringingAt : span?.ringingAt || span?.startedAt, ringEnd)
  );
}

function outboundTalkDuration(r: ScopedContactRecord): string {
  if (isUnconnected(r)) return '—';
  const span = r.callSpan;
  const seg = summaryFields(r.summary);
  const fromSummary = seg.get('时长') ?? seg.get('通话时长');
  if (fromSummary) return fromSummary;
  if (span?.connectedAt) return spanRingDuration(span.connectedAt, span.endedAt);
  return '—';
}

/** 外呼第一行：呼叫号码 | 状态 | 振铃时长 | 通话时长 */
function callOutboundLine1(r: ScopedContactRecord): string {
  const seg = summaryFields(r.summary);
  const parts = [
    `呼叫号码: ${seg.get('呼叫号码') ?? '—'}`,
    `状态: ${seg.get('状态') ?? '—'}`,
    `振铃时长: ${outboundRingDuration(r)}`,
    `通话时长: ${outboundTalkDuration(r)}`,
  ];
  const hold = seg.get('保持');
  if (hold) parts.push(`保持: ${hold}`);
  return joinDetailLine(...parts);
}

/** 热线和外呼共用末尾字段，未接通也只读话务记录的明确值。 */
function callTimeFields(r: ScopedContactRecord): string[] {
  const span = r.callSpan;
  const started = formatContactTime(span?.startedAt);
  const reason = r.callEndReason;
  const end = joinDetailLine(
    `挂机时间: ${formatContactTime(span?.endedAt)}`,
    props.showCallEndReason ? `结束原因: ${reason && CALL_END_REASONS.includes(reason) ? reason : '—'}` : '',
  );
  if (r.channel === '热线') return [r.summary, `呼入时间: ${started}`, end].filter(Boolean);
  return [
    `呼叫时间: ${started}`,
    `振铃时间: ${formatContactTime(r.mobileCallback ? span?.ringingAt : span?.ringingAt || span?.startedAt)}`,
    `接通时间: ${isUnconnected(r) ? '—' : formatContactTime(span?.connectedAt)}`,
    end,
  ];
}

/** 联系记录卡：摘要 + 时刻（短信 / 邮件仍只用 summary） */
function contactDetailLine(r: ScopedContactRecord): string {
  if (r.kind === 'im' || r.channel === 'IM') {
    return joinDetailLine(
      r.summary,
      `上线时间: ${formatContactTime(r.imSpan?.joinedAt)}`,
      `离线时间: ${formatContactTime(r.imSpan?.offlineAt)}`,
    );
  }
  if (r.kind !== 'call') return r.summary;
  const times = joinDetailLine(...callTimeFields(r));
  return isOutboundCallRecord(r) ? `${callOutboundLine1(r)}\n${times}` : times;
}

function metaLabel(r: ScopedContactRecord) {
  const prefix = r.metaPrefix ?? '操作人';
  let s = `${prefix}: ${r.operator} | ${formatOpTime(r.when)}`;
  if (r.im) s += ` | 会话 ${r.im.sessionDuration} · ${r.im.messageCount} 条`;
  return s;
}
</script>

<template>
  <div class="contact-tab">
    <template v-if="props.records.length">
      <div
        v-for="r in props.records"
        :key="r.id"
        class="record-card"
      >
      <div class="card-head">
        <div class="title-left">
          <component :is="TITLE_ICON[r.kind]" class="kind-icon" />
          <span class="title-text">{{ r.title }}</span>
          <span
            v-if="r.channel"
            class="tag"
            :class="r.channel === '热线' ? 'tag-hotline' : 'tag-im'"
          >{{ r.channel }}</span>
          <span
            class="tag"
            :class="r.source === '一线' ? 'tag-source' : 'tag-source-self'"
          >{{ r.source || '二线' }}</span>
        </div>
        <div class="card-meta">
          <span
            v-if="r.recordingAccess === 'visible' && r.recording?.recordingId"
            class="recording-ref"
          >
            <span class="recording-ref-text" :title="`录音ID：${r.recording.recordingId}`">
              录音ID：{{ r.recording.recordingId }}
            </span>
            <button
              class="copy-recording-id"
              type="button"
              aria-label="复制录音ID"
              title="复制录音ID"
              @click.stop="copyRecordingId(r.recording.recordingId)"
            ><CopyOutlined /></button>
            <span class="meta-divider">|</span>
          </span>
          <span v-else-if="canSyncRecording(r)" class="recording-sync">
            <button
              class="sync-recording-btn"
              type="button"
              :disabled="syncingRecording[r.id]"
              @click.stop="syncRecording(r)"
            >
              <SyncOutlined :spin="syncingRecording[r.id]" />
              {{ syncingRecording[r.id] ? '同步中' : '同步录音' }}
            </button>
            <span class="meta-divider">|</span>
          </span>
          <span>{{ metaLabel(r) }}</span>
        </div>
      </div>
      <div v-if="r.kind === 'im'" class="summary summary-im">
        <span class="summary-text" :title="contactDetailLine(r)">{{ contactDetailLine(r) }}</span>
        <button class="im-detail" type="button" @click="jumpFirstline">
          查看详情<ExportOutlined />
        </button>
      </div>
      <div
        v-else-if="r.kind === 'call' && r.channel !== 'IM'"
        class="summary summary-call-metrics"
        :title="contactDetailLine(r)"
      >
        <div v-if="isOutboundCallRecord(r)" class="summary-line summary-oneline">{{ callOutboundLine1(r) }}</div>
        <div class="summary-line" :class="props.showCallEndReason ? 'summary-call-times' : 'summary-oneline'">
          <span v-for="(field, index) in callTimeFields(r)" :key="index">{{ index ? DETAIL_SEP : '' }}{{ field }}</span>
        </div>
      </div>
      <div v-else class="summary summary-oneline" :title="contactDetailLine(r)">
        {{ contactDetailLine(r) }}
      </div>

      <!-- 通话：录音 + 转写 -->
      <template v-if="r.kind === 'call' && (r.recordingAccess === 'masked' || r.recording)">
        <div class="media-block">
          <template v-if="r.recordingAccess === 'visible' && r.recording">
            <RecordingPlayer
              :progress="r.recording.progress"
              :percent="r.recording.progressPercent"
              :name="r.title"
            />
            <div v-if="r.asr?.length" class="asr-box">
              <div class="asr-head">
                <span class="sub-label">文本转写</span>
                <span class="asr-toggle" @click="toggleAsr(r.id)">
                  {{ expandedAsr[r.id] ? '收起' : '点击展开' }}
                  <component :is="expandedAsr[r.id] ? UpOutlined : DownOutlined" class="asr-chevron" />
                </span>
              </div>
              <div v-if="expandedAsr[r.id]" class="asr-lines">
                <div v-for="(line, i) in r.asr" :key="i" class="asr-line">
                  <span class="speaker">{{ line.speaker }}:</span> {{ line.text }}
                </div>
              </div>
            </div>
          </template>
          <div v-else class="recording-unavailable">
            <AudioOutlined />
            <span>当前账号无录音查询权限，录音资源状态已隐藏。</span>
          </div>

          <!-- 一线关联热线：小结（可展开），替代二线的文本转写 -->
          <div v-if="r.note" class="note-box">
            <div class="note-head">
              <span class="sub-label">一线小结</span>
              <span class="note-toggle" @click="toggleNote(r.id)">
                {{ expandedNote[r.id] ? '收起' : '展开' }}
                <component :is="expandedNote[r.id] ? UpOutlined : DownOutlined" class="asr-chevron" />
              </span>
            </div>
            <div class="note-text" :class="{ clamp: !expandedNote[r.id] }">{{ r.note }}</div>
          </div>
        </div>
      </template>

      <!-- 短信 -->
      <template v-else-if="r.kind === 'sms' && r.smsContent">
        <div class="content-block">
          <div class="sub-label">短信内容</div>
          <div class="content-box">{{ r.smsContent }}</div>
        </div>
      </template>

      <!-- 邮件 -->
      <template v-else-if="r.kind === 'email' && r.emailLines?.length">
        <div class="content-block">
          <div class="sub-label">邮件内容</div>
          <div class="content-box email-body">
            <p
              v-for="(line, i) in r.emailLines"
              :key="i"
              class="email-line"
              :class="{ bold: line.bold, muted: line.muted }"
            >
              {{ line.text }}
            </p>
          </div>
        </div>
      </template>
      </div>
    </template>
    <a-empty v-else class="contact-empty" description="暂无联系记录" />
  </div>
</template>

<style scoped>
/* sFxFw：Tab 内容 padding 16/16/24，卡片 gap 12 */
.contact-tab { display: flex; flex-direction: column; gap: 8px; width: 100%; }

.record-card {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.record-card:hover {
  border-color: #d1d5db;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.title-left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1;
}
.kind-icon {
  font-size: 14px;
  color: #6b7280;
  flex: none;
}
.title-text {
  font-size: 14px;
  font-weight: 600;
  color: #111827;
  line-height: 20px;
  min-width: 0;
}
.summary-call-metrics {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.summary-call-times { font-variant-numeric: tabular-nums; }
.summary-call-times > span {
  display: inline-block;
  max-width: 100%;
  vertical-align: top;
  white-space: pre-wrap;
  word-break: keep-all;
}
.summary-oneline {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}
.card-meta {
  display: flex;
  align-items: center;
  min-width: 0;
  font-size: 11px;
  color: #9ca3af;
  flex: none;
  white-space: nowrap;
  line-height: 20px;
}
.recording-ref {
  display: inline-flex;
  align-items: center;
  min-width: 0;
}
.recording-ref-text {
  max-width: 230px;
  overflow: hidden;
  color: #6b7280;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.copy-recording-id {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 4px;
  padding: 0;
  background: transparent;
  color: #9ca3af;
  cursor: pointer;
}
.copy-recording-id:hover {
  background: #f3f4f6;
  color: #2563eb;
}
.recording-sync { display: inline-flex; align-items: center; }
.sync-recording-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  height: 22px;
  border: 1px solid #91caff;
  border-radius: 4px;
  padding: 0 7px;
  background: #fff;
  color: #1677ff;
  font-size: 11px;
  line-height: 20px;
  cursor: pointer;
}
.sync-recording-btn:hover:not(:disabled) { border-color: #1677ff; background: #e6f4ff; }
.sync-recording-btn:disabled { cursor: default; opacity: 0.65; }
.meta-divider { margin: 0 6px; color: #d1d5db; }

.summary { font-size: 12px; color: #6b7280; line-height: 1.5; }
.recording-unavailable {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 30px;
  color: #6b7280;
  background: #f9fafb;
  padding: 0 8px;
  font-size: 11px;
}
.contact-empty { padding: 28px 0; }
.media-block,
.content-block { display: flex; flex-direction: column; gap: 8px; }
.content-block { gap: 6px; }

.sub-label { font-size: 11px; font-weight: 600; color: #9ca3af; }

.asr-box {
  background: #f9fafb;
  border: 1px solid #f0f0f0;
  border-radius: 6px;
  padding: 6px 8px;
}
.asr-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 20px;
}
.asr-head .sub-label { line-height: 20px; margin: 0; }
.asr-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: #9ca3af;
  cursor: pointer;
  flex: none;
  line-height: 20px;
}
.asr-chevron { font-size: 12px; line-height: 0; }
.asr-lines {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid #e5e7eb;
}
.asr-line { font-size: 12px; color: #374151; line-height: 1.5; }
.speaker { font-weight: 600; color: #6b7280; }

/* 一线关联标签：渠道 + 来源 */
.tag {
  flex: none;
  font-size: 10px;
  font-weight: 600;
  line-height: 16px;
  padding: 0 6px;
  border-radius: 4px;
}
.tag-hotline { color: #059669; background: #ecfdf5; border: 1px solid #a7f3d0; }
.tag-im { color: #7c3aed; background: #f5f3ff; border: 1px solid #ddd6fe; }
.tag-source { color: #6b7280; background: #f3f4f6; border: 1px solid #e5e7eb; }
.tag-source-self { color: #2563eb; background: #eff6ff; border: 1px solid #bfdbfe; }

/* 一线小结（关联热线卡片） */
.note-box {
  background: #f9fafb;
  border: 1px solid #f0f0f0;
  border-radius: 6px;
  padding: 6px 8px;
}
.note-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 20px;
}
.note-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: #9ca3af;
  cursor: pointer;
  flex: none;
  line-height: 20px;
}
.note-text { font-size: 12px; color: #374151; line-height: 1.5; margin-top: 6px; }
.note-text.clamp {
  display: -webkit-box;
  -webkit-line-clamp: 1;
  line-clamp: 1;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* IM 记录：摘要（首条消息）右侧「查看详情」入口 */
.summary-im {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.summary-text {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.im-detail {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: none;
  background: transparent;
  color: #7c3aed;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  font-family: inherit;
  padding: 0;
}
.im-detail:hover { color: #6d28d9; }
.im-detail :deep(.anticon) { font-size: 11px; }

.content-box {
  background: #f9fafb;
  border: 1px solid #f0f0f0;
  border-radius: 6px;
  padding: 10px;
  font-size: 12px;
  color: #6b7280;
  line-height: 1.6;
}
.email-body { display: flex; flex-direction: column; gap: 6px; }
.email-line { margin: 0; }
.email-line.bold { font-weight: 600; color: #374151; }
.email-line.muted { font-size: 11px; color: #9ca3af; }

@media (max-width: 900px) {
  .card-head { align-items: flex-start; }
  .card-meta { max-width: 44%; overflow: hidden; text-overflow: ellipsis; }
}
</style>
