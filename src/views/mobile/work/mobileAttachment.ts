import { toRaw } from 'vue';
import type { ProcessFormDraft } from '@/views/tickets/types/operation';

const attachmentFields = [
  ['problemCauseAttachments', '问题原因附件'],
  ['processResultAttachments', '处理结果附件'],
  ['backendPushProgressAttachments', '需推动问题描述附件'],
  ['complaintNoteAttachments', '投诉备注附件'],
  ['riskDescriptionAttachments', '风险描述附件'],
  ['closingNoteAttachments', '结案后备注附件'],
] as const;

export type AttachmentGroup = { label: string; files: string[] };
export const attachmentLine = (group: AttachmentGroup) => group.label + '：' + group.files.join('、');

// 每次选择产生新的名单。原件只在该字段挂载期间有效，履历副本仅关联保存当时的名单。
const originals = new WeakMap<readonly string[], ReadonlyMap<string, File>>();
const recorded = new WeakSet<File>();
export function bindOriginals(names: string[], files: Map<string, File>) {
  originals.set(toRaw(names), files);
  return () => files.clear();
}

export function originalFiles(names: readonly string[]) {
  return originals.get(toRaw(names));
}

export function savedAttachments(before: ProcessFormDraft, form: ProcessFormDraft) {
  const groups: AttachmentGroup[] = [];
  for (const [key, label] of attachmentFields) {
    const names = form[key];
    if (!names.length) continue;
    const local = originalFiles(names);
    const changed = names.length !== before[key].length || names.some((name, i) => name !== before[key][i]);
    // 移除再添加同名文件时，表单的文件名比较识别不了这次替换。
    if (!changed && !names.some(name => {
      const file = local?.get(name);
      return file && !recorded.has(file);
    })) continue;
    const files = names.slice();
    if (local) {
      originals.set(files, local);
      for (const file of local.values()) recorded.add(file);
    }
    groups.push({ label, files });
  }
  return groups;
}

// 处理履历混有多种来源，必须同时核对原始催补记录和文件名。
export const attachmentSamples = new Map([
  ['黑猫追加截图.png', { id: 's830-ext', kind: 'complaint' }],
  ['数学同步课扣款凭证.png', { id: 'mw-s-00002-1', kind: 'payment' }],
  ['电脑端同步状态.png', { id: 'mw-s-00005-2', kind: 'desktop' }],
  ['办公本笔记缩略图.png', { id: 'mw-s-00005-1', kind: 'notebook' }],
]);

// 文件名不作为地址，也不信任文件自报的 MIME。
const imageTypes = new Map([
  ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['png', 'image/png'],
  ['webp', 'image/webp'], ['gif', 'image/gif'], ['bmp', 'image/bmp'], ['avif', 'image/avif'],
]);

export function attachmentType(name: string) {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();
  if (ext === 'pdf') return 'application/pdf';
  return ext && imageTypes.get(ext);
}

// 只读取文件头和 PDF 尾部。实际解码交给图片控件或内置 PDF 阅读器。
export async function localPreviewBlob(file: File): Promise<Blob | undefined> {
  const type = attachmentType(file.name);
  if (!type || !file.size) return;
  const head = String.fromCharCode(...new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  if (type === 'application/pdf') {
    if (!/^%PDF-\d\.\d/.test(head) || !(await file.slice(-1024).text()).includes('%%EOF')) return;
  } else {
    const image = (type === 'image/png' && head.startsWith('\x89PNG\r\n\x1a\n'))
      || (type === 'image/jpeg' && head.startsWith('\xff\xd8\xff'))
      || (type === 'image/webp' && /^RIFF[\s\S]{4}WEBP/.test(head))
      || (type === 'image/gif' && /^GIF8[79]a/.test(head))
      || (type === 'image/bmp' && head.startsWith('BM'))
      || (type === 'image/avif' && /^ftypavi[fs]/.test(head.slice(4)));
    if (!image) return;
  }
  return file.slice(0, file.size, type);
}
