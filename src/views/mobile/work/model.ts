import dayjs from 'dayjs';
import { defineStore } from 'pinia';
import { computed, onScopeDispose, ref, watch } from 'vue';
import { useMobileCallbacks } from '@/mock/mobileCallbacks';
import { PROTOTYPE_TODAY } from '@/config/prototypeDate';
import { LIST_PROCESS_RESULT_TEXT, SPEAKER_PROBLEM } from '@/mock/ticketListHandlingTrail';
import type { RiskLevel } from '@/config/risk';
import { makeTicketNo, ticketTypeFromNo, TICKET_NO_PREFIX } from '@/constants/ticketNo';
import { isFlashTicket } from '@/views/tickets/types/flash';
import { isRefundTicket } from '@/views/tickets/types/refund';
import { isXiaozhiTicket } from '@/views/tickets/types/xiaozhi';
import { attachCreationSla } from '@/views/tickets/composables/createWorkSla';
import type { TicketDetailMeta } from '@/mock/ticketDetail';
import { TICKET_DEMO_TAB_OVERRIDES } from '@/mock/ticketDemoTabOverrides';
import type { ProcessFormDraft } from '@/views/tickets/types/operation';
import { DEFAULT_PROFICIENCY, DEFAULT_PROFICIENCY_COEF, DEFAULT_ROLE_BASE, IN_TRANSIT_COUNT_RULE } from '@/views/tickets/types/dispatch';
import type { SimpleRecord } from '@/views/tickets/types/operationTabs';
import { makeProcess, processChanges, processLengthError } from './mobileProcess';
import { TEXT_LIMIT } from './mobileText';
import { attachmentLine, savedAttachments, type AttachmentGroup } from './mobileAttachment';
import { flowActions, flowError, applyFlow, canAdjust, type FlowAction, type FlowInput } from './mobileFlow';
import {
  batchAdjustError, batchLoad, batchPerson, batchSelection, canBatchAdjust,
  batchGroups, batchSource, destinationError, type BatchAdjustInput, type BatchGroup,
} from './mobileBatch';
import type { RiskAdviceItem } from '@/stores/riskCollab';
import type { ReportOnlyStatus } from '@/stores/riskShared';
import {
  inDoneScope, inMineTaskScope, isFirstResponded,
  isDirectClosure, isReviewStatus, isSearchableTicket, isTicketClosed, isTransferredOut, matchMineChip, slaUrgencyCompare,
  statusDisplayName, type Ticket,
} from '@/views/tickets/types/ticket';
import { formatSlaClock, slaStateOf } from '@/views/tickets/utils/slaClock';
import {
  canWorkDesk, canUseApproval, canUseVoice, mobileProfiles, inMobileScope, inMobilePool, afterSalesProfile, mobileAccountKey,
  type MobileRole,
} from './mobileRoles';


// 仅保留样例中各风险条目最新的有效等级。待核实、误报和无等级不写入。
export type MobileTicket = Ticket & {
  // 已在 PC 取得管控权的客诉专员。移动端不提供管控操作。
  controlledBy?: string;
  builderShort?: string;
  /** PC 客户档案的客户类型，独立于工单的身份标签 customerTags。 */
  customerTypes?: string[];
  mobileTasks?: FlowInput['tasks'];
  mobileApproval?: {
    action: '申请挂起' | '关闭工单' | '强结';
    code: string;
    approver: string;
    reason: string;
    submittedAt: string;
    previousNodeStatus: Ticket['nodeStatus'];
    service?: { type: string; method: string };
  };
  dunningRecords?: SimpleRecord[];
  supplementRecords?: SimpleRecord[];
  mobileRisk?: {
    confirmedLevels?: RiskLevel[];
    handlerLevel?: RiskLevel;
    report?: ReportOnlyStatus;
    advice?: RiskAdviceItem[];
  };
};

const mobile = /^1[3-9]\d{9}$/;
const today = dayjs(PROTOTYPE_TODAY);
const stamp = 'YYYY-MM-DD HH:mm:ss';
type Log = {
  kind: '处理' | '外呼' | '短信' | FlowAction; text: string; by: string; time: string;
  callbackEntry?: import('@/views/tickets/types/ticketDetail').TimelineEntry;
  resultChanged?: boolean;
  attachments?: AttachmentGroup[];
};

// 表单和催补样例只有可序列化字段，附件、分类和渠道也要独立复制。
function snapshot<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

// 固定样例不查询 PC 派单池的实时排队状态。
export function mobileStatus(t: Ticket): string {
  return t.nodeStatus === '未认领' ? '待领取' : statusDisplayName(t.nodeStatus);
}

export function maskPhone(phone = ''): string {
  const digits = phone.trim().replace(/[ \t　-]/g, '');
  return mobile.test(digits) ? digits.slice(0, 3) + '****' + digits.slice(-4) : '—';
}

export function maskText(text: string): string {
  return text.replace(/(^|\D)(1[ \t　-]*[3-9](?:[ \t　-]*\d){9})(?!\d)/g,
    (_, prefix, phone) => prefix + maskPhone(phone));
}

// 对应 mock/tickets.ts 的 fd-d2。仅引用静态催补数据，避免加载 PC 工单库及其关联服务。
function externalComplaintSample(): MobileTicket {
  const no = 'IFLYTS-20260817-00001';
  const createdAt = '2026-08-17 08:30:44';
  const date = createdAt.slice(0, 10);
  const { dunningRecords = [], supplementRecords = [] } = snapshot(TICKET_DEMO_TAB_OVERRIDES[no]);
  // 此单的「今天」指建单当天，PC 旧样例的已知晓日期跨月。仅在副本中对齐日期，保留时分秒。
  for (const record of [...dunningRecords, ...supplementRecords]) {
    if (!record.when.startsWith('今天 ')) continue;
    record.when = date + record.when.slice(2) + ':00';
    if (record.readAt) record.readAt = date + record.readAt.slice(10);
  }
  return {
    id: 'fd-d2', no, type: '投诉', channel: '在线客服', serviceScore: 2,
    title: '黑猫平台投诉：售后承诺未兑现', smartMarks: ['升级', '情绪'],
    customer: '吴强', vip: true, customerTags: ['自媒体'], product: '智能音箱 X1',
    ticketSource: '外投渠道', complaintType: '投诉',
    nodeStatus: '处理中', nodeStep: 3, nodeTotal: 5, priority: 'P0',
    slaText: '00:35:00', slaSub: '距超时', slaState: 'soon', slaMinutes: 35,
    assignee: '张三', tab: 'mine', groupNames: ['受理一组'],
    customerPhone: '13622223333', productCategory: '智能硬件',
    createdAt, updatedAt: '2026-08-17 10:40:36', responded: true,
    feishuSync: 'none', synced: false, lastHandler: '张三', lastHandlerGroup: '技术支持',
    upgradeCount: 0, supplementPendingCount: 1, supplementDoneCount: 0, riskWeight: 90,
    builderShort: '李一线', mobileRisk: { confirmedLevels: ['高'] },
    problemDesc: '客户在黑猫投诉售后承诺未兑现，要求今日内书面回复',
    hasDunning: !!dunningRecords.length, dunningUnread: dunningRecords.some(r => !r.read), dunningRecords,
    hasSupplement: !!supplementRecords.length, supplementUnread: supplementRecords.some(r => !r.read), supplementRecords,
  };
}

// 独立样例，每个 Pinia 实例重新生成。不加载工单库、账号或派单服务。
function samples() {
  const { name, group } = mobileProfiles[0];
  // 演示用建单信息独立于当前处理人，移交后仍以建单时的信息为准。
  const builders: Record<string, string> = {
    '00002': '刘一线', '00003': '王雪', '00004': '李晓晨', '00005': '吴敏',
    '00006': '张三', '00007': '李晓晨', '00008': '王雪', '00009': '刘一线',
    '00010': '杨明', '00011': '宋佳', '00012': '张三', '00013': '王雪', '00014': '吴敏', '00015': '刘一线',
  };
  const history: Record<string, Log[]> = Object.create(null);
  function row(no: string, customer: string, product: string, title: string, problemDesc: string,
    latestHandling: string, minutes: number, seed: Partial<MobileTicket> & Pick<Log, 'by' | 'time'>): MobileTicket {
    const { by, time, ...extra } = seed;
    history[no] = [{ kind: '处理', text: latestHandling, by, time }];
    const { nodeStatus = '处理中', assignee = name } = extra;
    const responded = nodeStatus !== '待响应' && nodeStatus !== '未认领';
    const closed = isTicketClosed(nodeStatus);
    const slaState = closed ? 'ok' : slaStateOf(minutes * 60000);
    const seq = Number(no.slice(-5));
    const created = dayjs(no.slice(7, 15)).hour(9).minute(seq);
    const updatedAt = extra.updatedAt ?? time;
    const learning = product.includes('学习机');
    return {
      id: 'mw-' + no, no, type: ticketTypeFromNo(no)!, channel: '电话', ticketSource: '电话',
      builderShort: builders[no.slice(-5)],
      customer, customerPhone: '1390000' + String(6100 + seq), vip: false, product, title, problemDesc, latestHandling,
      customerTypes: ['G个人用户'], customerTags: [],
      businessType: learning ? '教育' : '智能硬件',
      businessLine: learning ? '学习机业务线' : /录音笔|翻译机/.test(product) ? '翻录业务线' : '智能硬件业务线',
      productCategory: learning ? '学习硬件' : '智能硬件',
      smartMarks: [], priority: 'P2', nodeStep: 1, nodeTotal: 2, flowNode: '工单处理',
      assignee, tab: assignee === name ? 'mine' : assignee ? 'done' : 'pool', handledByMe: !!assignee && responded,
      groupId: 'line2', groupNames: [group], createdAt: created.format(stamp), updatedAt,
      poolEnteredAt: assignee ? undefined : updatedAt, nodeStatus, responded, slaState, slaMinutes: minutes,
      slaText: closed ? '—' : formatSlaClock(minutes * 60000),
      slaSub: closed ? '已停止' : minutes < 0 ? '已超时' : '距超时',
      ...(!responded && { resolveSlaText: '06:00:00', resolveSlaState: 'ok' as const }),
      ...extra,
    };
  }
  // 沿用 PC 问题分类层级，字典未覆盖的具体场景按本单描述补充。试用等未采集设备号的样例留空。
  const rows = [
    row('IFLYTS-20260716-00002', '陈女士', '讯飞 AI 学习机 T30', '换机后已购课程仍未恢复',
      '换机后用原账号登录，数学同步课仍提示购买。家长已向消协投诉。\n孩子今晚要上课，希望恢复课程并保留学习进度。',
      '已核对订单和新旧设备号，正在补发课程权益，需在午休前回电。', -12,
      { problemL1: '账号问题', problemL2: '权益', problemL3: '订单未同步', sn: 'SN-T30-861702',
        by: name, time: '2026-08-18 11:54:00', updatedAt: '2026-08-18 11:58:00', priority: 'P0',
        hasDunning: true, dunningUnread: true, hasSupplement: true, supplementUnread: true,
        dunningRecords: [
          { id: 'mw-d-00002-2', who: '刘一线', when: '2026-08-18 11:58:00', read: false, contacted: false,
            content: '家长再次来电，想确认付款凭证是否收到。中午十二点半后不方便接电话，请在此之前告知预计恢复时间。' },
          { id: 'mw-d-00002-1', who: '刘一线', when: '2026-08-18 11:55:00', read: false, contacted: false,
            content: '家长担心耽误晚上的课，请优先核对数学同步课能否先开通，其他科目可以稍后处理。' },
        ],
        supplementRecords: [
          { id: 'mw-s-00002-1', who: '刘一线', when: '2026-08-18 11:56:00', read: false, contacted: false,
            supplementType: '补充信息', content: '家长提供了原设备购课时的微信支付凭证，订单商品为五年级数学同步课，请按截图中的交易单号核对。',
            attachments: ['数学同步课扣款凭证.png'] },
        ],
        mobileRisk: { confirmedLevels: ['中', '高'] } }),
    row('IFLYZX-20260818-00003', '周老师', '讯飞智能录音笔 SR502', '录音已保存，电脑端找不到文件',
      '上午的教研会议录音在笔上能播放，电脑端看不到。老师下午要整理纪要，希望先导出原音频。',
      '一线已确认录音文件仍在设备上，提醒老师保留原件，待二线指导导出。', 8,
      { problemL1: '我的文件', problemL2: '操作指导', problemL3: '如何导出原录音', customerTags: ['老师'], sn: 'SN-SR502-864503',
        by: '刘一线', time: '2026-08-18 11:45:00', updatedAt: '2026-08-18 11:51:00', nodeStatus: '待响应', priority: 'P1' }),
    row('IFLYZX-20260818-00004', '何先生', '讯飞翻译机 4.0', '离线翻译包反复提示下载',
      '已下载日语离线包，断网后仍提示重新下载。客户希望在没有网络时也能正常翻译。',
      '已查看催办留言，计划 12:15 回拨，协助客户核对离线语种设置。', 26,
      { problemL1: '语音翻译', problemL2: '软件问题', problemL3: '离线包反复下载', sn: 'SN-FY40-812604',
        aftersaleOriginNo: 'AS-20260817-91004', aftersaleOriginTitle: '翻译机离线包无法下载', aftersaleOriginStatus: '处理中',
        by: name, time: '2026-08-18 11:48:00', hasAppointment: true, appointmentAt: '2026-08-18 12:15', appointmentText: '00:15:00',
        hasDunning: true, dunningUnread: false, dunningContacted: false, contactedAfterUrge: false,
        dunningRecords: [
          { id: 'mw-d-00004-1', who: '李晓晨', when: '2026-08-18 11:42:00', read: true, readAt: '2026-08-18 11:47:00',
            contacted: false, content: '客户下午要带翻译机出差，午休时设备在身边，希望 12:15 回电，现场指导检查离线包。' },
        ] }),
    row('IFLYTS-20260817-00005', '方先生', '讯飞智能办公本 X3', '手写笔记同步后缺少最后两页',
      '本地笔记共十页，云端只显示八页。缺页涉及合同修改意见，客户希望找回最后两页。',
      '已请研发核对上传日志，客诉专员建议每天向客户反馈恢复进度。', 68,
      { problemL1: '云空间', problemL2: '软件问题', problemL3: '笔记同步缺页', sn: 'SN-X3-864905',
        by: name, time: '2026-08-18 11:45:00', nodeStatus: '已升级产研', upgradedByMe: true, upgradeCount: 1,
        hasSupplement: true, supplementUnread: true, mobileRisk: { confirmedLevels: ['中'], advice: ['转交专员', '每日跟进'] },
        supplementRecords: [
          { id: 'mw-s-00005-2', who: '吴敏', when: '2026-08-18 11:44:00', read: false, contacted: false,
            supplementType: '补充信息', content: '电脑端重新登录后仍停在第八页，截图右上角显示最后同步时间为 10:36。',
            attachments: ['电脑端同步状态.png'] },
          { id: 'mw-s-00005-1', who: '吴敏', when: '2026-08-18 11:41:00', read: false, contacted: false,
            supplementType: '补充信息', content: '办公本上第九、十页都能打开，最后一页有手写批注。客户已保留原笔记，未执行覆盖同步。',
            attachments: ['办公本笔记缩略图.png'] },
        ] }),
    row('IFLYJY-20260818-00006', '秦女士', '讯飞 AI 学习机 T20', '希望错题本支持按章节打印',
      '目前按日期整理错题，复习时要反复勾选。家长希望按教材章节直接打印。',
      '已记录期末复习场景，委派课程组核对章节标签的覆盖范围。', 105,
      { problemL1: '错题本', problemL2: '需求建议', problemL3: '按章节打印', customerTypes: ['J家长'],
        by: name, time: '2026-08-18 11:42:00', priority: 'P3', hasDelegateHistory: true, nodeStatus: '已委派',
        mobileTasks: [{ target: '课程组', note: '核对章节标签的覆盖范围' }] }),
    row('IFLYSJ-20260817-00007', '宋老师', '讯飞智能录音笔 SR302', '学校批量采购需确认试用安排',
      '教研组计划采购二十台录音笔，希望先试用两台，并了解学校开票流程。',
      '已查看老师补发的收件信息，待与校方确认寄送时间。', 157,
      { problemL1: '商务合作', problemL2: '批量采购', problemL3: '学校试用申请', customerTypes: ['终端客户'], customerTags: ['老师'],
        by: name, time: '2026-08-18 11:39:00', hasReturnAction: true, returnCount: 1, nodeStatus: '已退回',
        hasSupplement: true, supplementUnread: false, supplementContacted: false,
        supplementRecords: [
          { id: 'mw-s-00007-1', who: '李晓晨', when: '2026-08-18 11:32:00', read: true, readAt: '2026-08-18 11:38:00',
            contacted: false, supplementType: '补充信息', content: '宋老师补充收件安排，两台试用机请寄到学校教务处，由教研组签收。工作日下午四点前可收件，寄出后请告知运单号。' },
        ] }),
    row('IFLYZX-20260817-00008', '韩先生', '讯飞智能办公本 Air', '更换手机后无法同步日程',
      '旧手机仍能同步，新手机授权后日程为空。客户出差未带办公本，明天可配合排查。',
      '已确认手机端账号一致，等客户拿到办公本后核对同步开关。', 230,
      { problemL1: '云空间', problemL2: '软件问题', problemL3: '日程同步异常',
        by: name, time: '2026-08-18 11:32:00', updatedAt: '2026-08-18 11:36:00',
        nodeStatus: '已挂起', suspendedByMe: true, suspendedAt: '2026-08-18 11:36' }),
    row('IFLYZX-20260817-00009', '吴女士', '讯飞翻译机 4.0', '海外流量包未生效',
      '出发前已购买流量包，抵达后无法联网。客户已产生额外漫游费用，要求赔付。', '已报备费用争议，请王坐席继续核对当地网络覆盖。', 52,
      { problemL1: '网络', problemL2: '海外流量', problemL3: '流量包未生效', sn: 'SN-FY40-862309',
        by: name, time: '2026-08-18 11:29:00', updatedAt: '2026-08-18 11:33:00', assignee: '王坐席',
        myTransferAction: true, mobileRisk: { report: '评估中' } }),
    row('IFLYTS-20260816-00010', '许先生', '讯飞 AI 学习机 T30', '英语跟读多次无法评分',
      '能回放录音，但提交后一直显示评分中，希望恢复跟读练习。', '技术支持已复现，正在比对两次请求的返回记录。', 86,
      { problemL1: '功能异常', problemL2: '英语跟读', problemL3: '评分无结果', sn: 'SN-T30-810510',
        by: '陈技支', time: '2026-08-18 11:30:00', assignee: '陈技支', groupId: 'tech', groupNames: ['技术支持组'],
        flowNode: '技术支持', nodeStatus: '已升级技术支持', myUpgradeAction: true, mobileRisk: { confirmedLevels: ['低'] } }),
    row('IFLYJY-20260815-00011', '邱女士', '讯飞智能办公本 X3', '希望增加横向会议模板',
      '客户需要在一页内分栏记录议题和结论，建议增加横向模板。', '模板组已收录建议，客户确认无需后续回访。', 0,
      { problemL1: '我的文件', problemL2: '需求建议', problemL3: '增加横向会议模板',
        by: name, time: '2026-08-18 11:27:00', assignee: '王坐席', nodeStatus: '已关闭', myDelegateAction: true, myCloseAction: true }),
    row('IFLYZX-20260814-00012', '高先生', '讯飞翻译机 4.0', '出境前如何更新语言包',
      '客户咨询离线语言包的更新步骤，约定电话说明。', '多次回拨未能联系到客户，已留存操作指引并通过强结审核。', 0,
      { problemL1: '语音翻译', problemL2: '操作指导', problemL3: '如何更新离线语言包',
        by: name, time: '2026-08-18 11:24:00', assignee: '王坐席', nodeStatus: '已强结', myForceCloseAction: true }),
    row('IFLYZX-20260818-00013', '赵先生', '讯飞智能录音笔 SR302', '录音转写如何区分发言人',
      '会议有四人发言，客户希望按人导出文字稿。', '已确认使用多方会议模式，需指导客户编辑发言人名称。', 11,
      { problemL1: '录音转写', problemL2: '操作指导', problemL3: '如何按发言人导出', sn: 'SN-SR302-831613',
        by: '刘一线', time: '2026-08-18 11:20:00', updatedAt: '2026-08-18 11:21:00', assignee: null, nodeStatus: '未认领' }),
    row('IFLYTS-20260818-00014', '林女士', '讯飞 AI 学习机 T20', '家长端使用时长与设备不一致',
      '家长端显示超时，设备端仍能使用，希望核对管控设置。', '已收到家长端截图，待核对课内学习时长是否单独计入。', 35,
      { problemL1: '设置/系统', problemL2: '软件问题', problemL3: '家长端时长统计不一致', customerTypes: ['J家长'], sn: 'SN-T20-860514',
        by: '刘一线', time: '2026-08-18 11:16:00', updatedAt: '2026-08-18 11:18:00', assignee: null, nodeStatus: '未认领' }),
  ];
  rows.push(row('IFLYJY-20260818-00015', '胡先生', '讯飞 AI 学习机 T30', '希望支持错题按知识点导出',
    '希望导出错题时能按知识点分组，方便孩子周末复习。', '已核对导出场景，待确认产品规划。', 240,
    { problemL1: '错题本', problemL2: '需求建议', problemL3: '按知识点导出', customerTypes: ['J家长'],
      by: name, time: '2026-08-18 11:03:00', priority: 'P3' }));
  const external = externalComplaintSample();
  rows.push(external);
  history[external.no] = [];
  // 共用一份样例工单，切换后可核对领取或调剂后的归属。
  const handoffs: [string, string, string, string, string | null, boolean?][] = [
    ['IFLYZX-20260818-00016', '投屏中断后如何恢复连接', 'tech', '技术支持组', '陈技支'],
    ['IFLYZX-20260818-00017', '离线识别模型更新失败', 'tech', '技术支持组', null],
    ['IFLYTS-20260818-00018', '换货进度未及时反馈', 'line2', group, '吴投诉', true],
    ['IFLYTS-20260818-00019', '二次返修仍无法开机', 'hardware', '硬件缺陷组', null],
    ['IFLYZX-20260818-00020', '导出课程报告后出现空白', 'line2', group, '王组长'],
    ['IFLYTS-20260818-00021', '承诺的延保服务未生效', 'hardware', '硬件缺陷组', '秦督导'],
  ];
  for (const [no, title, groupId, label, assignee, controlled] of handoffs) {
    const t = row(no, '李女士', '讯飞 AI 学习机 T30', title, title + '，请核实后联系客户。', '', 40, {
      builderShort: '刘一线', groupId, groupNames: [label], assignee, tab: assignee ? 'mine' : 'pool', handledByMe: false,
      nodeStatus: assignee ? '处理中' : '未认领', controlledBy: controlled && assignee || undefined,
      by: '刘一线', time: '2026-08-18 10:40:00',
    });
    history[no] = [];
    rows.push(t);
  }
  const speakerNo = 'IFLYTS-20260610-00002';
  rows.push(row(speakerNo, '张小凡', '智能音箱 X1', '无线音乐播放跳过歌曲异常',
    SPEAKER_PROBLEM, LIST_PROCESS_RESULT_TEXT[speakerNo], 42, {
      id: 't1', channel: '在线客服', ticketSource: '外投渠道', complaintType: '投诉', customerTags: ['记者'], vip: true,
      customerPhone: '13800138000', sn: 'SN-X1-20260301', priority: 'P0', createdAt: '2026-06-10 08:12:23',
      by: '张三', time: '2026-06-12 11:03:44',
    }));
  return { rows, history };
}

export const useMobileWork = defineStore('mobile-work', () => {
  const seed = samples();
  const rows = ref<MobileTicket[]>(seed.rows);
  // 初始“已办”是二线账号的快照。后续转交按操作人判断，不能用接手人的当前页签覆盖。
  const initialDone = new Set(seed.rows.filter(t => inDoneScope(t, mobileProfiles[0].name)).map(t => t.no));
  for (const t of seed.rows) {
    if (t.tab === 'done' && !isTicketClosed(t.nodeStatus) && mobileProfiles.some(p => p.name === t.assignee)) t.tab = 'mine';
  }
  // 本原型不建单，也不读取 PC 登录账号的私有草稿。独立演示账号初始没有建单草稿。
  const creationDrafts: { id: string; title: string; typeLabel: string; savedAt: string }[] = [];
  const savedForms = ref<Record<string, ProcessFormDraft>>({});
  function processForm(t: Ticket) {
    const saved = savedForms.value[t.no];
    const form = snapshot(saved ?? makeProcess(t));
    // 已保存的处理记录早于平台补录时，仍须展示新登记的投诉渠道。
    if (saved && t.type === '投诉' && t.complaintPlatforms?.length) {
      for (const item of t.complaintPlatforms) {
        if (item.platform && !form.platformFollowups.some(p => p.platform === item.platform && p.complaintNo === item.complaintNo)) {
          form.platformFollowups.push({ ...item });
        }
      }
    }
    return form;
  }
  const history = ref(seed.history);
  // 演示的移动账号、话务是两种状态。页面刷新只恢复账号，不复用 PC 登录和话务。
  const sessionKey = 'flowos-mobile-work-demo-session';
  function hasSession() {
    if (typeof window === 'undefined') return false;
    try { return window.sessionStorage.getItem(sessionKey) === '1'; }
    catch { return false; }
  }
  const loggedIn = ref(hasSession());
  const roleStorageKey = sessionKey + '-role';
  function savedRole() {
    try {
      if (loggedIn.value && typeof window !== 'undefined') {
        const value = window.sessionStorage.getItem(roleStorageKey);
        return value === mobileAccountKey(afterSalesProfile) ? afterSalesProfile : mobileProfiles.find(p => p.role === value);
      }
    } catch { /* 无存储时使用默认演示身份。 */ }
    return undefined;
  }
  const profile = ref(savedRole() ?? mobileProfiles[0]);
  const roleKey = computed(() => profile.value.role);
  const name = computed(() => profile.value.name);
  const group = computed(() => profile.value.group);
  const role = computed(() => profile.value.label);
  const employeeNo = computed(() => profile.value.employeeNo);
  const hasDesk = computed(() => canWorkDesk(roleKey.value));
  const hasApproval = computed(() => canUseApproval(roleKey.value));
  const hasVoice = computed(() => canUseVoice(roleKey.value));
  const signedIn = ref(false);
  const defaultPhone = () => !hasVoice.value ? '' : profile.value === mobileProfiles[0] ? '13900008202' : '139000' + employeeNo.value;
  const callback = ref(loggedIn.value ? defaultPhone() : '');
  function switchRole(next: MobileRole, post?: 'cs' | 'as') {
    const target = next === 'agent-l2' && post === 'as' ? afterSalesProfile : mobileProfiles.find(p => p.role === next);
    if (!loggedIn.value || !target) return false;
    if (profile.value === target) return true;
    signedIn.value = false;
    clearTimeout(timer);
    toast.value = '';
    profile.value = target;
    callback.value = defaultPhone();
    try { window.sessionStorage.setItem(roleStorageKey, mobileAccountKey(target)); } catch { /* 当前页面仍可切换 */ }
    return true;
  }
  const toast = ref('');
  let timer: ReturnType<typeof setTimeout>;
  function notice(text: string) {
    clearTimeout(timer);
    toast.value = text;
    timer = setTimeout(() => { toast.value = ''; }, 2200);
  }
  onScopeDispose(() => clearTimeout(timer));

  function setCallback(phone: string) {
    if (!loggedIn.value || !hasVoice.value) return false;
    const number = phone.replace(/\s/g, '');
    if (!mobile.test(number)) {
      notice('请输入正确的回拨手机号');
      return false;
    }
    callback.value = number;
    return true;
  }

  function setSignedIn(value: boolean, phone = callback.value) {
    if (!loggedIn.value || (value && !setCallback(phone))) return;
    signedIn.value = value;
  }

  function login() {
    if (loggedIn.value) return;
    callback.value = defaultPhone();
    loggedIn.value = true;
    try { window.sessionStorage.setItem(sessionKey, '1'); } catch { /* 仅本页生效 */ }
  }

  function logout() {
    signedIn.value = false;
    callback.value = '';
    clearTimeout(timer);
    toast.value = '';
    loggedIn.value = false;
    profile.value = mobileProfiles[0];
    try { window.sessionStorage.removeItem(roleStorageKey); } catch { /* 仅本页生效 */ }
    try { window.sessionStorage.removeItem(sessionKey); } catch { /* 仅本页生效 */ }
  }

  // 定制单也可能使用“咨询”等通用类型，工作台和查询需同时核对类型和业务标记。
  function isGeneralTicket(t: Ticket) {
    return Object.prototype.hasOwnProperty.call(TICKET_NO_PREFIX, t.type)
      && !isFlashTicket(t) && !isRefundTicket(t) && !isXiaozhiTicket(t);
  }
  const mine = computed(() => hasDesk.value ? rows.value.filter(t => isGeneralTicket(t) && inMineTaskScope(t, name.value)).sort(slaUrgencyCompare) : []);
  // PC 的 mineQuery 会加载工单库，这里仅复用原型日期，按相同的更新时间窗口筛选。
  const start = today.subtract(29, 'day').startOf('day');
  const end = today.endOf('day');
  const done = computed(() => rows.value.filter(t => {
    const at = dayjs(t.updatedAt || t.createdAt);
    if (!hasDesk.value || !isGeneralTicket(t) || !(at >= start && at <= end)) return false;
    if (t.archived || !t.assignee || t.assignee === name.value) return false;
    return (profile.value === mobileProfiles[0] && initialDone.has(t.no))
      || !!history.value[t.no]?.some(e => e.by === name.value && !['短信', '外呼'].includes(e.kind));
  }).sort(slaUrgencyCompare));
  const pool = computed(() => rows.value.filter(t => inMobilePool(profile.value, t) && canView(t)).sort(slaUrgencyCompare));
  const inScope = (t: Ticket) => inMobileScope(profile.value, t);
  // 本租户可查询的工单均可查看。组范围只参与领取、调剂、审批等操作的判断。
  function canView(t: Ticket) {
    return loggedIn.value && isGeneralTicket(t) && isSearchableTicket(t);
  }

  function canHandle(t: Ticket) {
    return canView(t) && hasDesk.value && rows.value.includes(t) && inMineTaskScope(t, name.value)
      && (roleKey.value !== 'complaint-handler' || (t.type === '投诉' && (t as MobileTicket).controlledBy === name.value))
      && !isDirectClosure(t.closureMode)
      && !t.escalatedToNo && !t.succeededByNo && !t.creationLinks?.some(link => link.tag === '转单')
      && !isTicketClosed(t.nodeStatus) && !isTransferredOut(t);
  }
  function canEdit(t: Ticket) {
    return canHandle(t) && !isReviewStatus(t.nodeStatus) && t.nodeStatus !== '调研中';
  }
  function canUpload(t: Ticket) {
    return canEdit(t) || (roleKey.value === 'qa' && rows.value.includes(t) && canView(t));
  }
  function actionsFor(t: Ticket, fromQuery: boolean): FlowAction[] {
    return canHandle(t) ? flowActions(t, fromQuery, profile.value) : [];
  }
  function canTransfer(t: Ticket, fromQuery: boolean) {
    return canHandle(t) && canAdjust(t, fromQuery, profile.value);
  }

  // PC 演示王坐席上限为 3，其余按岗位默认值折算。仅统计本会话在途。
  function workload(person: string) {
    const base = person === '陈技支' || person === '周技支' ? DEFAULT_ROLE_BASE.技术支持 : DEFAULT_ROLE_BASE.二线专员;
    const cap = person === batchPerson ? 3 : Math.round(base * DEFAULT_PROFICIENCY_COEF[DEFAULT_PROFICIENCY]);
    const inTransit = rows.value.filter(t => t.assignee === person && !t.isDraft && !t.archived
      && IN_TRANSIT_COUNT_RULE[t.nodeStatus] === 'assignee').length;
    return { inTransit, cap };
  }
  const batchCapacity = (tickets: MobileTicket[], person = batchPerson) => batchLoad(tickets, workload(person));
  function overCapOf(person?: string) {
    if (person !== batchPerson && person !== '陈技支' && person !== '周技支') return null;
    const load = workload(person);
    return load.inTransit + 1 > load.cap ? load : null;
  }

  const callbacks = useMobileCallbacks();
  const now = () => callbacks.now();

  // 旧入口整类知晓，明细入口只能操作本单、本类的指定记录。两者都不改变联系状态。
  function acknowledge(t: MobileTicket, kind: 'dunning' | 'supplement', recordId?: string): void {
    if (!canHandle(t)) return;
    // 明细与列表汇总可能不同步，按 ID 知晓时以记录本身为准。
    if (recordId === undefined && !matchMineChip(t, kind)) return;
    const dunning = kind === 'dunning';
    if (!(dunning ? t.hasDunning : t.hasSupplement)) return;
    const records = (dunning ? t.dunningRecords : t.supplementRecords) ?? [];
    const targets = recordId === undefined ? records : records.filter(r => r.id === recordId);
    if (recordId !== undefined && !targets.length) return;
    const readAt = now();
    for (const record of targets) {
      if (record.read) continue;
      record.read = true;
      record.readAt = readAt < record.when ? record.when : readAt;
    }
    const unread = records.some(r => !r.read);
    if (dunning) t.dunningUnread = unread;
    else t.supplementUnread = unread;
  }

  const logs = (no: string): Log[] => history.value[no] ?? [];
  function append(t: Ticket, kind: Log['kind'], text: string, resultChanged?: boolean, attachments?: AttachmentGroup[]) {
    const time = now();
    // 模拟短信只写履历，保留工单原更新时间和列表顺序。
    if (kind !== '短信') t.updatedAt = time;
    const log: Log = { kind, text, by: name.value, time, resultChanged };
    if (attachments?.length) log.attachments = attachments;
    logs(t.no).unshift(log);
  }
  function saveProcess(t: Ticket, form: ProcessFormDraft): boolean {
    if (!canEdit(t)) { notice('当前工单只可查看'); return false; }
    const before = processForm(t);
    const lengthError = processLengthError(before, form);
    if (lengthError) { notice(lengthError); return false; }
    const changes = processChanges(before, form);
    const attachments = savedAttachments(before, form);
    if (!changes.length && !attachments.length) {
      notice('处理内容未变更');
      return true;
    }
    savedForms.value[t.no] = snapshot(form);
    const result = form.processResult.trim();
    const resultChanged = before.processResult.trim() !== result;
    if (resultChanged) t.latestHandling = result;
    if (before.riskLevel !== form.riskLevel || before.riskFlag !== form.riskFlag) {
      const row = t as MobileTicket;
      // 处理人补充的风险判断不覆盖监控已核实的等级。
      row.mobileRisk = { ...row.mobileRisk, handlerLevel: form.riskFlag === '有风险' && form.riskLevel || undefined };
    }
    t.handledByMe = true;
    // 保留原日志文字，同名替换也要有变更说明。
    for (const line of attachments.map(attachmentLine)) {
      if (!changes.includes(line)) changes.push(line);
    }
    append(t, '处理', changes.join('\n'), resultChanged, attachments);
    notice('处理内容已保存');
    return true;
  }
  function record(t: Ticket, cause: string, result: string) {
    if (!canEdit(t)) return notice('当前工单只可查看');
    if (!result.trim()) return notice('请填写处理结果');
    saveProcess(t, { ...processForm(t), problemCause: cause.trim(), processResult: result.trim() });
  }
  // 转单仅在当前演示会话建单。按 PC 建单字段复制，不带原单的处理结果、风险、催补和审批。
  function makeSuccessor(source: MobileTicket, type: '咨询' | '建议' | '商机', at: string): MobileTicket {
    const day = dayjs(at);
    const date = day.format('YYYYMMDD');
    const seq = rows.value.reduce((max, row) => row.no.slice(7, 15) === date
      ? Math.max(max, Number(row.no.slice(-5)) || 0) : max, 0) + 1;
    const no = makeTicketNo(type, seq, day.toDate());
    const ticket: MobileTicket = {
      id: 'mw-' + no, no, type, title: source.title, builderShort: name.value, createdAt: at, updatedAt: at,
      channel: source.channel, ticketSource: source.ticketSource, priority: source.priority, smartMarks: [],
      customer: source.customer, customerPhone: source.customerPhone, vip: source.vip,
      customerTypes: source.customerTypes?.slice(), customerTags: source.customerTags?.slice(),
      businessType: source.businessType, businessLine: source.businessLine, productCategory: source.productCategory,
      product: source.product, productLine: source.productLine, productBg: source.productBg, sn: source.sn,
      problemL1: source.problemL1, problemL2: source.problemL2, problemL3: source.problemL3,
      problemDesc: source.problemDesc, problemDescAttachments: source.problemDescAttachments?.slice(),
      creationLinks: [{ no: source.no, title: source.title, tag: '转单自', meta: source.createdAt ?? '' }],
      // 不运行 PC 派单，承接单先进入演示组池。
      nodeStatus: '未认领', tab: 'pool', assignee: null, groupId: profile.value.groupId, groupNames: [group.value], poolEnteredAt: at,
      flowNode: '工单处理', nodeStep: 1, nodeTotal: 5,
      slaText: source.slaText, slaSub: source.slaSub, slaMinutes: source.slaMinutes, slaState: source.slaState,
      resolveSlaState: source.resolveSlaState, resolveSlaText: source.resolveSlaText,
      solveBreached: source.solveBreached, slaAnomaly: source.slaAnomaly,
    };
    // H5 只有列表双钟，PC 纯函数只需详情中的时钟与建单时间。对客起点继承，考核从新单起算。
    const detail = { slaClocks: source.creationSla?.customer.clocks ?? [], createdAtFull: source.createdAt } as TicketDetailMeta;
    attachCreationSla(ticket, { row: source, detail }, true);
    return ticket;
  }
  let approvalSequence = 0;
  function submitFlow(t: MobileTicket, form: ProcessFormDraft, input: FlowInput, fromQuery = false): boolean {
    if (!actionsFor(t, fromQuery).includes(input.action)) {
      notice('当前工单状态已变化，请重新确认可用操作');
      return false;
    }
    const error = flowError(t, form, input, profile.value);
    if (error) { notice(error); return false; }
    if (input.action === '调剂') {
      const before = t.assignee;
      transfer(t, input.target || group.value, input.person || '', input.reason || '', input.overCapConfirmed);
      return t.assignee !== before;
    }
    const over = input.action === '升级' && input.channel === '技术支持组' ? overCapOf(input.person) : null;
    if (over && input.overCapConfirmed !== true) {
      notice('指定技术支持将超出个人上限，请确认超额指派');
      return false;
    }
    // 流转前只提交本次确认关联的处理内容，撤回、催办等独立操作不写入未提交的草稿。
    if (canEdit(t) && ['下送', '申请挂起'].includes(input.action) && !saveProcess(t, form)) return false;
    const at = now();
    const { action, target } = input;
    const successor = action === '转单' && (target === '咨询' || target === '建议' || target === '商机')
      ? makeSuccessor(t, target, at) : undefined;
    const approval: MobileTicket['mobileApproval'] = action === '申请挂起' || action === '关闭工单' || action === '强结'
      ? {
          action, code: `${action === '申请挂起' ? 'HOLD' : 'APR'}-${dayjs(at).format('YYYYMMDD-HHmmss')}-${++approvalSequence}`,
          approver: input.approver!.trim(), reason: input.reason!.trim(), submittedAt: at, previousNodeStatus: t.nodeStatus,
          service: action === '申请挂起' ? { type: form.serviceType, method: form.serviceMethod } : undefined,
        } : undefined;
    const message = applyFlow(t, input, { at, successor, approval }, profile.value);
    if (!message) { notice('当前工单状态已变化，请重新确认可用操作'); return false; }
    if (successor) {
      history.value[successor.no] = [{ kind: '转单', by: name.value, time: at, text: `由原单 ${t.no} 转入，等待分配。` }];
      rows.value.unshift(successor);
    }
    append(t, input.action, message + (over ? '（超额指派）' : ''));
    if (successor) notice(`已转单至 ${successor.no}，原单已关闭`);
    else if (approval) notice(`${action}已提交，等待${approval.approver}审批`);
    else notice(input.action + '已提交');
    return true;
  }
  function batchAdjust(tickets: MobileTicket[], fromQuery: boolean, input: BatchAdjustInput): boolean {
    const reject = (message: string) => { notice(message); return false; };
    const actor = profile.value;
    if (!loggedIn.value || typeof fromQuery !== 'boolean' || !canBatchAdjust(fromQuery, actor)) return reject('当前账号无调剂权限');
    if (!tickets.length) return reject('请选择工单');
    const note = typeof input.reason === 'string' ? input.reason.trim() : '';
    if (note.length > TEXT_LIMIT) return reject(`调剂原因最多 ${TEXT_LIMIT} 字`);
    const person = input.person;
    const target = batchGroups(tickets, actor).find(g => g.label === input.target);
    if (!target) return reject('请选择有权调剂的目标处理组');

    // 仅接收当前会话的原单。整批校验通过后再写入，避免部分成功后重复调剂。
    const selected = [...tickets];
    const seen = new Set<string>();
    for (const t of selected) {
      if (!rows.value.includes(t) || seen.has(t.no)) return reject('所选工单已变化，请重新选择');
      seen.add(t.no);
      const error = batchAdjustError(t, fromQuery, actor)
        || (!fromQuery && !canTransfer(t, false) ? '当前工单不可调剂' : '')
        || destinationError(t, target, person);
      if (error) return reject(t.no + '：' + error);
    }
    if (input.selection !== batchSelection(selected, fromQuery, actor)) return reject('角色、工单状态或归属已变化，请重新选择');
    const load = person ? batchCapacity(selected, person) : undefined;
    if (load?.over.size && input.confirmedLoad !== load.inTransit) return reject('调剂将超出个人上限，请重新确认超额指派');
    for (const t of selected) writeAdjustment(t, target, person, note, !!load?.over.has(t.no));
    notice(`已将 ${selected.length} 张工单调剂至${person || target.label + '池'}`);
    return true;
  }

  function transfer(t: Ticket, target: string, person: string, reason: string, overCapConfirmed = false) {
    return batchAdjust([t], false, {
      target, person, reason, selection: batchSelection([t], false, profile.value),
      confirmedLoad: overCapConfirmed === true && person ? workload(person).inTransit : undefined,
    });
  }

  function writeAdjustment(t: MobileTicket, target: BatchGroup, person: string, note: string, over: boolean) {
    const source = batchSource(t);
    const prior = source + (t.assignee ? ' · ' + t.assignee : '工单池');
    const context = person && isReviewStatus(t.nodeStatus)
      ? `，保留原审批（${t.nodeStatus}${t.mobileApproval?.code ? ' · ' + t.mobileApproval.code : ''}）`
      : person && t.nodeStatus === '已委派' ? '，原委派继续有效'
      : person && t.nodeStatus === '调研中' ? '，原调研回访继续有效' : '';
    if (t.assignee) {
      t.lastHandler = t.assignee;
      t.lastHandlerGroup = source;
    }
    t.handledByMe = t.myTransferAction = true;
    t.responded = isFirstResponded(t);
    t.groupId = target.id;
    t.groupNames = [target.label];
    t.assignee = person || null;
    // 切换演示身份后，接收人必须能在“我的任务”中继续办理。
    t.tab = !person ? 'pool' : person === afterSalesProfile.name || mobileProfiles.some(p => p.name === person) ? 'mine' : 'done';
    const reason = note ? '。原因：' + note : '';
    append(t, '调剂', `从${prior}调剂至${target.label}${person ? ' · ' + person : '工单池'}${over ? '（超额指派）' : ''}${context}${reason}`);
    if (person) {
      if (t.nodeStatus === '未认领') t.nodeStatus = '待响应';
      t.poolEnteredAt = undefined;
    } else {
      if (t.nodeStatus === '已挂起') {
        t.suspendedByMe = false;
        t.suspendedAt = undefined;
      }
      t.nodeStatus = '未认领';
      t.poolEnteredAt = t.updatedAt;
    }
  }
  watch(() => callbacks.records, records => {
    for (const { ticketId, ticketNo, entry } of records) {
      if (!rows.value.some(t => t.id === ticketId && t.no === ticketNo)) continue;
      const list = logs(ticketNo);
      const index = list.findIndex(log => log.callbackEntry?.id === entry.id);
      const log: Log = { kind: '外呼', by: entry.who, text: entry.what, time: entry.when, callbackEntry: entry };
      if (index < 0) list.unshift(log);
      else if (list[index].callbackEntry !== entry) list[index] = log;
    }
  }, { immediate: true, flush: 'sync' });

  function call(t: Ticket, finalPhone?: string) {
    if (!canHandle(t)) return notice('当前工单只可查看');
    if (!signedIn.value || !mobile.test(callback.value)) return notice('手机回拨需先签入');
    const phone = finalPhone ?? maskPhone(t.customerPhone);
    if (!/^1\d{2}\*{4}\d{4}$/.test(phone)) return notice('暂无可用的客户号码');
    callbacks.start({ ticketId: t.id, ticketNo: t.no, operator: name.value,
      recipient: finalPhone ? '最终联系人' : '客户', phone });
    notice('回拨请求已记录');
  }
  function sendSms(t: Ticket, templateName: string, content: string): boolean {
    if (!canHandle(t)) { notice('当前工单只可查看'); return false; }
    if (!mobile.test(t.customerPhone ?? '')) { notice('暂无可用的客户号码'); return false; }
    const message = content.trim();
    if (!message) { notice('请填写短信内容'); return false; }
    if (message.length > TEXT_LIMIT) { notice(`短信内容最多 ${TEXT_LIMIT} 字`); return false; }
    const template = templateName.trim() || '自定义';
    append(t, '短信', maskText(`短信发送请求 · 客户 ${maskPhone(t.customerPhone)}【${template}】${message}`));
    notice('短信发送请求已记录');
    return true;
  }

  return {
    name, employeeNo, role, group, rows, mine, done, pool, profile, roleKey, switchRole,
    hasDesk, hasApproval, hasVoice, inScope, canView, canUpload,
    batchCapacity, batchAdjust,
    loggedIn, hasSession, login, logout, creationDrafts,
    canEdit, processForm, saveProcess, actionsFor, submitFlow, overCapOf,
    signedIn, callback, setCallback, setSignedIn, toast, notice, canHandle, canTransfer, acknowledge, record, transfer, call, sendSms, logs,
  };
});
