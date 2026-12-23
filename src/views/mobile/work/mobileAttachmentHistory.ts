import { shallowReactive, toRaw, watchSyncEffect, type Ref } from 'vue';
import { formatOpTime, opTimeNow } from '@/views/tickets/utils/opTime';
import { dataUrlToPreviewBlob } from '@/views/tickets/utils/attachmentPreview';
import type { AttachmentHistoryRecord, AttachmentLinkRecord } from '@/views/tickets/types/operationTabs';
import { originalFiles } from './mobileAttachment';
import { courseAttachments, courseTicketNo } from './mobileAttachmentDemo';
import { useMobileWork, type MobileTicket } from './model';

type Work = ReturnType<typeof useMobileWork>;
type HistoryTicket = MobileTicket & {
  attachmentHistory?: AttachmentHistoryRecord[];
  attachmentLinks?: AttachmentLinkRecord[];
};
export type HistoryFile = {
  name: string;
  source: string;
  when: string;
  who?: string;
  size?: string;
  file?: File;
};

// 会话内按原单对象隔离。只保存 File 引用，不把文件内容写入可序列化的表单。
const uploads = new WeakMap<MobileTicket, HistoryFile[]>();
const versions = new WeakMap<readonly string[], ReadonlyMap<string, File>>();
const maxBytes = 200 * 1024 * 1024;

function uploaded(t: MobileTicket) {
  const key = toRaw(t);
  let list = uploads.get(key);
  if (!list) {
    list = shallowReactive<HistoryFile[]>([]);
    uploads.set(key, list);
  }
  return list;
}

// 表单控件卸载或换文件时会释放原件映射。只在本单履历写入后留存这一版，不读取编辑副本。
export function trackSavedAttachments(ticket: Readonly<Ref<MobileTicket | undefined>>) {
  const work = useMobileWork();
  watchSyncEffect(() => {
    const t = ticket.value;
    if (!t || !work.rows.includes(t)) return;
    for (const log of work.logs(t.no)) {
      for (const group of log.attachments ?? []) {
        const key = toRaw(group.files);
        const files = originalFiles(key);
        if (files?.size && !versions.has(key)) versions.set(key, new Map(files));
      }
    }
  });
}

export function uploadAttachments(work: Work, t: MobileTicket, files: File[]) {
  if (!work.canUpload(t)) return '当前工单不可上传附件';
  const valid = files.filter(file => file.size <= maxBytes);
  const when = opTimeNow();
  uploaded(t).unshift(...valid.map(file => ({ name: file.name, source: '附件历史', when, who: work.name, file })));
  const skipped = files.length - valid.length;
  return [valid.length && `已保存 ${valid.length} 个附件`, skipped && `已跳过 ${skipped} 个超过 200 MB 的文件`].filter(Boolean).join('，');
}

export function fileSize(bytes?: number) {
  if (bytes == null) return '—';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

const newest = (a: HistoryFile, b: HistoryFile) => formatOpTime(b.when).localeCompare(formatOpTime(a.when));

// 上传链接是记录来源。只读取文件条目自身明确关联的原件，外部地址不在演示中发起请求。
function linkedFile(entry: { name: string; file?: File; url?: string }) {
  if (entry.file instanceof File) return entry.file;
  if (!entry.url || !/^data:/i.test(entry.url)) return;
  try {
    const blob = dataUrlToPreviewBlob(entry.url);
    return new File([blob], entry.name, { type: blob.type });
  } catch {
    return undefined;
  }
}

export function attachmentHistory(work: Work, t: HistoryTicket) {
  const agent: HistoryFile[] = [...uploaded(t)];
  const demo = t.no === courseTicketNo && work.rows.includes(t) ? courseAttachments(t.customerPhone ?? '') : undefined;
  const records = t.attachmentHistory ?? demo?.records ?? [];
  const seen = new Set(records.filter(r => r.deleted).map(r => r.id));
  for (const r of records) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    agent.push({ name: r.name, source: '坐席上传', when: r.uploadedAt, who: r.uploadedBy, size: r.size, file: linkedFile(r) });
  }

  // 处理记录保存的是字段的整份名单。追加新文件不重复计入旧文件，同名更换原件保留两版。
  const previous = new Map<string, Map<string, File | undefined>>();
  function saved(label: string, names: string[], who: string, when: string) {
    const prior = previous.get(label);
    const files = versions.get(toRaw(names)) ?? originalFiles(names);
    const current = new Map<string, File | undefined>();
    for (const name of names) {
      const file = files?.get(name);
      current.set(name, file ?? prior?.get(name));
      if (prior?.has(name) && (!file || prior.get(name) === file)) continue;
      agent.push({ name, source: label, file, when, who });
    }
    previous.set(label, current);
  }
  const timeline = t.eventTimeline ?? [];
  const creation = timeline.find(e => e.action === 'create' || (e.category === 'node' && /建单|创建工单/.test(e.how)));
  const creationNames = new Set(t.problemDescAttachments ?? []);
  if (creation?.attachment) creationNames.add(creation.attachment);
  for (const name of creationNames) {
    agent.push({ name, source: '建单', when: creation?.when || t.createdAt || '', who: creation?.who || t.builderShort,
      file: t.problemDescAttachments && originalFiles(t.problemDescAttachments)?.get(name) });
  }
  // 催补和客户时间线附件仍从原记录查看。客户上传只认本单的上传链接。
  for (const e of timeline) {
    if (e === creation || e.category === 'customer' || e.category === 'dunning') continue;
    if (e.attachment) agent.push({ name: e.attachment, source: e.how, when: e.when, who: e.who });
    for (const c of e.changes ?? []) {
      if (c.field.endsWith('附件')) saved(c.field, !c.to || c.to === '（已清空）' ? [] : c.to.split('、'), e.who, e.when);
    }
  }
  if (work.rows.includes(t)) {
    for (const log of [...work.logs(t.no)].reverse()) {
      if (log.kind !== '处理') continue;
      for (const group of log.attachments ?? []) saved(group.label, group.files, log.by, log.time);
      for (const line of log.text.split('\n')) {
        const match = /^(问题原因附件|处理结果附件|需推动问题描述附件|投诉备注附件|风险描述附件|结案后备注附件)：(.+)$/.exec(line);
        if (!match || log.attachments?.some(group => group.label === match[1])) continue;
        saved(match[1], match[2] === '（已清空）' ? [] : match[2].split('、'), log.by, log.time);
      }
    }
  }

  // 只接收本单明确携带的上传链接，不从通用 PC 页签样例补齐。
  const links = [...(t.attachmentLinks ?? demo?.links ?? [])].sort((a, b) => b.sentAt.localeCompare(a.sentAt));
  const revoked = new Set(links.flatMap(link => link.files.filter(f => f.revoked).map(f => f.id)));
  const linked = new Set<string>();
  const groups = links.map(link => ({
    link,
    files: !link.uploaded ? [] : link.files.filter(f => {
      if (linked.has(f.id)) return false;
      linked.add(f.id);
      return true;
    }).map(f => {
      const removed = revoked.has(f.id);
      const file = removed ? undefined : linkedFile(f);
      return { id: f.id, name: f.name, note: f.note, uploadedAt: f.uploadedAt, revoked: removed, file };
    }),
  }));
  const count = groups.reduce((n, group) => n + group.files.filter(f => !f.revoked).length, 0);
  return { agent: agent.sort(newest), groups, count };
}

export type UploadGroup = ReturnType<typeof attachmentHistory>['groups'][number];

// 多文件合成一份 ZIP，避免手机拦截连续下载。项目的 ExcelJS 已引入 JSZip。
export async function attachmentArchive(files: UploadGroup['files']) {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  let index = 0;
  for (const item of files) {
    if (item.revoked || !item.file) continue;
    const name = item.name.replace(/[\\/\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '_');
    zip.file(++index + '-' + name, await item.file.arrayBuffer());
  }
  if (!index) throw new Error('没有可下载的附件');
  return zip.generateAsync({ type: 'blob' });
}

export function downloadAttachment(file: Blob, name: string) {
  const url = URL.createObjectURL(file.slice(0, file.size, 'application/octet-stream'));
  const a = document.createElement('a');
  a.href = url;
  a.download = name.replace(/[\\/\u202a-\u202e\u2066-\u2069]/g, '_');
  try {
    a.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
