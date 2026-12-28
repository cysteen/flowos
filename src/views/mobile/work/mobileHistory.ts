import type { TimelineEntry, TimelineFieldChange, TlAction } from '@/views/tickets/types/ticketDetail';
import { LOGISTICS_FIELDS } from '@/views/tickets/types/operation';
import { formatOpTime } from '@/views/tickets/utils/opTime';
import { replacePathNames } from '@/views/admin/dispatch/dispatchLabels';
import { attachmentLine, type AttachmentGroup } from './mobileAttachment';
import { useMobileWork, type MobileTicket } from './model';
import { relatedTickets, visibleTickets } from './workRelations';

export type Event = Pick<TimelineEntry, 'category' | 'how' | 'who' | 'when' | 'what'> & {
  source?: TimelineEntry;
  files?: string[];
  recordId?: string;
  attachments?: AttachmentGroup[];
  legacyFiles?: boolean;
};

type Work = Pick<ReturnType<typeof useMobileWork>, 'logs' | 'rows'>;
type Log = ReturnType<Work['logs']>[number];

function asEvent(source: TimelineEntry): Event {
  return {
    category: source.category, source, who: source.who,
    how: source.how + (source.dunningTimes ? ' · 第' + source.dunningTimes + '次' : ''),
    when: source.slaClose?.closedAt || source.when,
    what: source.how === '系统派单' ? replacePathNames(source.what) : source.what,
    files: source.attachment ? [source.attachment] : undefined,
    legacyFiles: source.changes?.some(c => c.field.endsWith('附件') && !!c.to && c.to !== '（已清空）'),
  };
}

function mergeFiles(entry: Event, files?: string[]) {
  if (files?.length) entry.files = [...new Set([...(entry.files ?? []), ...files])];
}

// 只给移动课程恢复样例补过程。PC 同号为退款投诉，共用 TIMELINE 又是另一张音箱单。
// 以下为固定演示时刻，建单、最近登记、催补仍用 model 中的原记录。派给个人后先回池才能领取。
function courseHistory(t: MobileTicket): TimelineEntry[] {
  if (t.no !== 'IFLYTS-20260716-00002' || t.id !== 'mw-' + t.no || t.title !== '换机后已购课程仍未恢复'
    || t.createdAt !== '2026-07-16 09:02:00') return [];
  const first = '2026-07-16 09:12:00';
  return [
    {
      id: 'mw-course-dispatch', category: 'node', action: 'transfer', who: '系统', role: '系统', systemActor: true,
      how: '系统派单', when: '2026-07-16 09:03:00', what: '系统派单 → 王坐席（二线技术支持组），跟进换机后课程权益未同步问题。',
    },
    {
      id: 'mw-course-response', category: 'comm', action: 'phone', who: '王坐席', role: '二线专员',
      how: '电话外呼', when: first, what: '家长确认新旧设备使用同一账号，原设备可查看数学同步课，新设备仍提示购买。',
    },
    {
      id: 'mw-course-first', category: 'sla', action: 'slaClose', who: '系统', role: '系统', systemActor: true,
      how: '首响时钟关闭', when: first, what: '已联系家长，首响计时结束。', slaClose: { clock: '首响', closedAt: first },
    },
    {
      id: 'mw-course-handle', category: 'handle', action: 'handle', who: '王坐席', role: '二线专员',
      how: '工单处理', when: '2026-07-16 09:16:00', what: '已登记换机前后的课程差异，需核对购课订单和设备绑定关系。',
      changes: [{ field: '处理结果', kind: '补充', to: '原账号可登录，新设备未同步数学课程权益，待核对订单。' }],
    },
    {
      id: 'mw-course-pool', category: 'node', action: 'transfer', who: '王坐席', role: '二线专员',
      how: '调剂到池', when: '2026-08-18 11:35:00', what: '调剂至二线技术支持组池。家长反馈孩子今晚要上课，请接手同事优先核对数学同步课。',
    },
    {
      id: 'mw-course-claim', category: 'node', action: 'accept', who: '张三', role: '二线专员',
      how: '领取', when: '2026-08-18 11:40:00', what: '从二线技术支持组池领取，继续核对原订单和新旧设备号。',
    },
  ];
}

const actions: Partial<Record<Log['kind'], TlAction>> = {
  处理: 'handle', 外呼: 'phone', 短信: 'sms', 下送: 'resolved', 升级: 'escalate',
  申请挂起: 'hold', 解除挂起: 'hold', 强结: 'hold',
};
const operations: Partial<Record<Log['kind'], string>> = {
  处理: '工单处理', 下送: '下送 · 标记已解决', 申请挂起: '提交挂起申请', 关闭工单: '提交关闭审核', 强结: '提交强结审批',
};

function logEntry(t: MobileTicket, log: Log, index: number): Event {
  if (log.callbackEntry) return asEvent(log.callbackEntry);
  const action = actions[log.kind] ?? 'transfer';
  const lines = log.attachments?.map(attachmentLine);
  const what = lines?.length ? log.text.split('\n').filter(line => !lines.includes(line)).join('\n') : log.text;
  const how = log.kind === '外呼' ? (log.text.startsWith('本机拨打') ? '本机拨打' : '手机回拨')
    : operations[log.kind] ?? log.kind;
  const event = asEvent({
    id: `mw-${t.no}-log-${index}`, action, how, who: log.by, role: '处理人员', when: log.time, what,
    category: action === 'handle' ? 'handle' : action === 'phone' || action === 'sms' ? 'comm' : 'node',
  });
  // 附件名单的引用关联本次保存的原件，不能复制名单或用文件名重建。
  event.attachments = log.attachments;
  event.legacyFiles = log.kind === '处理' && /(?:^|\n)[^\n：]+附件：(?!（已清空）)/.test(what);
  return event;
}

// 催补按原 ID 优先、同人同刻同文其次，一条时间线只能匹配一次。
function mergeRecords(t: MobileTicket, items: Event[]) {
  for (const [category, records] of [['dunning', t.dunningRecords], ['customer', t.supplementRecords]] as const) {
    if (!records?.length) continue;
    const remaining = new Set(items.filter(i => i.category === category && i.source));
    const recordIds = new Set(records.map(r => r.id));
    for (const r of records) {
      const match = [...remaining].find(i => i.source?.id === r.id)
        ?? [...remaining].find(i => formatOpTime(i.when) === formatOpTime(r.when) && i.who === r.who
          && i.what === r.content && !recordIds.has(i.source!.id));
      if (match) {
        mergeFiles(match, r.attachments);
        match.recordId = r.id;
        remaining.delete(match);
      } else {
        items.push({ category, how: category === 'dunning' ? '客户催办' : r.supplementType || '客户补充',
          when: r.when, who: r.who, what: r.content, files: r.attachments, recordId: r.id });
      }
    }
  }
}

// 只识别 mobileProcess.processChanges 输出的字段，避免把正文里的「客户：…」拆成变更。
const recordedFields = new Set([
  '问题原因', '处理结果', '服务类型', '服务方式', '问题解决结论', '退让方案', '商机分类', '商机编号',
  ...LOGISTICS_FIELDS.map(f => f.label), '投诉标记', '需后端推动', '需推动问题描述', '投诉备注',
  '平台回复结果', '平台和解', '风险标记', '风险描述', '结案后备注', '是否采纳', '商机解决结论',
  '投诉分类', '被投诉角色', '投诉渠道', '风险等级', '问题原因附件', '处理结果附件', '需推动问题描述附件',
  '投诉备注附件', '风险描述附件', '结案后备注附件',
]);

// 处理表单按「字段名：新值」登记。保留多行正文，只从此前的登记恢复旧值。
function showChanges(items: Event[], registrations: Map<Event, Log>) {
  const values = new Map<string, string>();
  for (const event of items) {
    if (event.category !== 'handle' || !event.source) continue;
    const log = registrations.get(event);
    if (log && log.resultChanged === undefined) {
      // 初始登记只存了处理结果正文。已有上一次处理结果时，展示本次修改前后值。
      const from = values.get('处理结果');
      if (from && from !== log.text) {
        event.source.changes = [{ field: '处理结果', kind: '修改', from, to: log.text }];
        event.what = event.source.what = '已更新处理结果。';
      }
      values.set('处理结果', log.text);
    } else if (log && event.what) {
      const changes: TimelineFieldChange[] = [];
      for (const line of event.what.split('\n')) {
        const field = line.match(/^([^：\s]{1,20})：(.*)$/);
        if (!field || !recordedFields.has(field[1])) {
          if (!changes.length) break;
          changes[changes.length - 1].to += '\n' + line;
          continue;
        }
        const from = values.get(field[1]);
        changes.push({ field: field[1], kind: from ? '修改' : '补充', from, to: field[2] });
      }
      if (changes.length) {
        event.source.changes = changes;
        event.what = event.source.what = '已保存处理内容。';
      }
    }
    for (const c of event.source.changes ?? []) {
      values.set(c.field, c.to === '（已清空）' && !c.literalText ? '' : c.to);
    }
  }
}

/** 建议在 setup 取得 work，计算属性内调用 mobileHistory(ticket, work)。不写回工单与日志。 */
export function mobileHistory(ticket: MobileTicket, work: Work = useMobileWork()): Event[] {
  const t = ticket;
  const timeline = new Map((t.eventTimeline ?? []).map(e => [e.id, e]));
  const items = [...timeline.values()].map(asEvent);
  const creation = items.find(i => i.source?.action === 'create' || (i.category === 'node' && /建单|创建工单/.test(i.how)));
  if (creation) mergeFiles(creation, t.problemDescAttachments);
  else if (t.createdAt || t.problemDescAttachments?.length) {
    const entry = asEvent({
      id: 'tl-' + t.no + '-create', category: 'node', action: 'create', how: '创建工单',
      who: t.builderShort || '—', role: '处理人员', when: t.createdAt || '', what: t.problemDesc || t.title,
    });
    mergeFiles(entry, t.problemDescAttachments);
    items.unshift(entry);
  }
  // 手机后来领取的记录不能覆盖本单此前的交接过程。
  if (!items.some(e => e.how === '系统派单' || e.source?.slaClose?.clock === '首响' || e.category === 'handle'
    || (e.source?.action === 'accept' && !e.source.id.startsWith(`tl-${t.no}-claim-`)) || e.source?.id.startsWith('mw-course-'))) {
    items.push(...courseHistory(t).map(asEvent));
  }
  if (t.suspendedAt && !items.some(e => e.source?.action === 'hold' && formatOpTime(e.when) === formatOpTime(t.suspendedAt))) {
    items.push(asEvent({
      id: 'mw-' + t.no + '-suspended', action: 'hold', category: 'node', who: '系统', role: '系统', systemActor: true,
      how: '挂起生效', what: '工单进入已挂起状态。', when: t.suspendedAt,
    }));
  }
  const registrations = new Map<Event, Log>();
  const originals = new Set(items.filter(i => i.source));
  const local = work.rows.find(row => row.no === t.no);
  const sameTicket = !local || local.id === t.id;
  const logs = sameTicket ? [...work.logs(t.no)].reverse() : [];
  logs.forEach((log, index) => {
    const event = logEntry(t, log, index);
    const prior = [...originals].find(i => i.category === event.category && i.who === event.who
      && formatOpTime(i.when) === formatOpTime(event.when) && i.what === event.what
      && (i.how === event.how || i.how === log.kind));
    if (prior) {
      originals.delete(prior);
      if (event.attachments) prior.attachments = event.attachments;
      return;
    }
    if (log.kind === '处理') registrations.set(event, log);
    items.push(event);
  });
  mergeRecords(t, items);
  const links = sameTicket ? relatedTickets(t, visibleTickets(work.rows)) : [];
  for (const event of items) {
    const source = event.source;
    if (!source || source.relatedTicket) continue;
    const related = links.find(link => source.action === 'create'
      ? link.label === '升级自' || link.label === '承接自'
        || (link.label === '转单自' && !logs.some(log => log.kind === '转单' && log.text.includes(link.ticket.no)))
      : source.how === '转单' && source.what.includes(link.ticket.no));
    if (related) {
      const { no, title, type, nodeStatus: status, createdAt } = related.ticket;
      event.source = { ...source, relatedTicket: { no, title, type, status, createdAt } };
    }
  }
  // 同秒时沿用原始登记顺序，最后统一按 PC 履历倒序展示。
  items.sort((a, b) => (a.when ? formatOpTime(a.when) : '').localeCompare(b.when ? formatOpTime(b.when) : ''));
  showChanges(items, registrations);
  return items.reverse();
}
