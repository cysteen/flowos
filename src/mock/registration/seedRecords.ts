import {
  WIRELESS_REGISTRATION_GROUP_ID,
  WIRELESS_REGISTRATION_GROUP_NAME,
  WIRELESS_REGISTRATION_TEMPLATE_ID,
  type RegistrationContact,
  type RegistrationRecord,
  type RegistrationReminder,
  type RegistrationValues,
} from '@/views/tickets/types/businessRegistration';

export const REGISTRATION_DEMO_REMINDER_PACK_VERSION = 1;
export const REGISTRATION_DEMO_REMINDER_TICKET_NO = 'IFLYZJ-20261113-00002';
export type RegistrationSeedRecord = RegistrationRecord & { demoReminderPackVersion?: number };

/** A stable overdue sequence for walking through a queue of reminders. */
export const REGISTRATION_DEMO_REMINDER_PACK: RegistrationReminder[] = [
  {
    id: 'seed-reminder-00002', at: '2026-11-13 15:00:00',
    note: '运营商承诺 15:00 前反馈核查结果', recipient: '张三',
  },
  ...[
    '跟进咪咕侧局数据核查进度', '确认铃音配置是否已同步生效', '核实用户侧彩铃试听结果',
    '跟进运营商补充的业务核查材料', '确认异常播放问题的处理方案', '核对渠道反馈与系统订购记录',
    '跟进处理方案执行结果', '确认客户回访结论', '整理最终核查结果并回复运营商',
  ].map((note, index) => ({
    id: `seed-reminder-00002-${String(index + 2).padStart(2, '0')}`,
    at: `2026-11-13 15:${String(index + 1).padStart(2, '0')}:00`,
    note, recipient: '张三',
  })),
];

type SeedSpec = {
  no: string;
  status: RegistrationRecord['status'];
  builder: string;
  handler: string;
  createdAt: string;
  updatedAt: string;
  closedAt?: string;
  values: Partial<RegistrationValues>;
  reminders?: RegistrationRecord['reminders'];
  contacts?: RegistrationContact[];
  demoReminderPackVersion?: number;
};

function fullValues(patch: Partial<RegistrationValues>): RegistrationValues {
  const base: RegistrationValues = {
    businessPhone: '',
    contactPhone: '',
    feedback: '',
    specificSource: '',
    channelDetail: '',
    accessTime: '',
    timeLimit: '24小时',
    upstreamNo: '',
    businessLine: '数字娱乐业务部',
    productCategory: '',
    productName: '',
    operator: '移动',
    province: '安徽省',
    orderTime: '',
    problemL1: '不知情订购',
    problemL2: '退订+退费',
    requestType: '',
    complaintType: '普通投诉',
    closedLoop: '待运营商回访确认',
    description: '',
    processResult: '',
    refundPhone: '',
    refundAmount: '',
    replyTime: '',
  };
  return { ...base, ...patch };
}

function recordOf(spec: SeedSpec): RegistrationSeedRecord {
  const values = fullValues(spec.values);
  if (!values.replyTime) values.replyTime = spec.updatedAt;
  if (!values.accessTime) values.accessTime = spec.createdAt.replace(' ', 'T');
  return {
    no: spec.no,
    revision: 0,
    templateId: WIRELESS_REGISTRATION_TEMPLATE_ID,
    values,
    status: spec.status,
    groupId: WIRELESS_REGISTRATION_GROUP_ID,
    groupName: WIRELESS_REGISTRATION_GROUP_NAME,
    builder: spec.builder,
    handler: spec.handler,
    createdAt: spec.createdAt,
    updatedAt: spec.updatedAt,
    closedAt: spec.closedAt,
    history: [
      {
        id: `seed-hist-${spec.no}`,
        action: spec.status === '已结案' ? '结案' : '创建工单',
        actor: spec.builder,
        at: spec.createdAt,
        detail: spec.status === '已结案' ? values.processResult || '演示结案' : '无线音乐运营商登记演示数据',
      },
    ],
    attachments: [],
    contacts: spec.contacts ?? [],
    notifications: [],
    reminders: spec.reminders,
    ...(spec.demoReminderPackVersion ? { demoReminderPackVersion: spec.demoReminderPackVersion } : {}),
  };
}

/** 无线音乐自建单工作台演示数据（本地缓存为空时注入） */
export const REGISTRATION_SEED_RECORDS: RegistrationSeedRecord[] = [
  recordOf({
    no: 'IFLYZJ-20261113-00001',
    status: '处理中',
    builder: '张三',
    handler: '张三',
    createdAt: '2026-11-13 09:12:08',
    updatedAt: '2026-11-13 10:45:30',
    values: {
      businessPhone: '13857985858',
      contactPhone: '13857985858',
      feedback: '微信反馈',
      specificSource: '江苏移动微信投诉群',
      channelDetail: '个彩铃投诉处理协同',
      productCategory: '个彩音频',
      productName: '个性化彩铃',
      province: '江苏省',
      operator: '移动',
      description: '客户称未主动订购彩铃包月，要求核实并退费。',
      processResult: '已联系运营商核实订购轨迹，待回单。',
      upstreamNo: 'MG-DEMO-20261113-01',
    },
    contacts: [
      {
        id: 'seed-contact-00001-1',
        phone: '13857985858',
        actor: '张三',
        at: '2026-11-13 09:38:32',
        result: '未接通',
        summary: '呼叫号码: 13857985858 | 状态: 未接通',
        callSpan: {
          startedAt: '2026-11-13 09:38:10',
          endedAt: '2026-11-13 09:38:32',
        },
      },
      {
        id: 'seed-contact-00001-2',
        phone: '13857985858',
        actor: '张三',
        at: '2026-11-13 10:12:47',
        result: '接通',
        summary: '呼叫号码: 13857985858 | 状态: 接通 | 时长: 02:18',
        callSpan: {
          startedAt: '2026-11-13 10:10:22',
          connectedAt: '2026-11-13 10:10:29',
          endedAt: '2026-11-13 10:12:47',
        },
        recording: { recordingId: 'RL-20261120-100900-2001', progress: '00:45 / 02:18', progressPercent: 34 },
      },
    ],
  }),
  recordOf({
    no: 'IFLYZJ-20261113-00002',
    status: '处理中',
    builder: '张三',
    handler: '张三',
    createdAt: '2026-11-13 08:20:11',
    updatedAt: '2026-11-13 11:02:00',
    values: {
      businessPhone: '13912345001',
      contactPhone: '13912345001',
      feedback: 'QQ反馈',
      specificSource: '科大QQ-（2482417583）',
      channelDetail: '科大400-电信客服群协同',
      productCategory: '个彩音频',
      productName: '乐响铃声',
      province: '安徽省',
      operator: '电信',
      problemL1: '业务咨询',
      problemL2: '铃音无法使用',
      complaintType: '咨询',
      description: '铃音设置后无法播放，需排查局数据。',
      processResult: '已登记并推送咪咕侧核查。',
    },
    reminders: REGISTRATION_DEMO_REMINDER_PACK.map((reminder) => ({ ...reminder })),
    demoReminderPackVersion: REGISTRATION_DEMO_REMINDER_PACK_VERSION,
  }),
  recordOf({
    no: 'IFLYZJ-20261112-00003',
    status: '处理中',
    builder: '王组长',
    handler: '王组长',
    createdAt: '2026-11-12 16:33:44',
    updatedAt: '2026-11-12 18:10:22',
    values: {
      businessPhone: '13788880003',
      contactPhone: '13788880003',
      feedback: '微信反馈',
      specificSource: '安徽视频彩铃投诉处理群',
      channelDetail: '安徽渠道客诉转派',
      productCategory: '个彩视频',
      productName: '咪咕音乐明星闹铃经济版',
      province: '安徽省',
      operator: '移动',
      problemL1: '用户类',
      problemL2: '用户诉求',
      description: '用户对视频彩铃扣费有疑问，需解释计费规则。',
      processResult: '待组内复核后回复渠道。',
    },
  }),
  recordOf({
    no: 'IFLYZJ-20261112-00004',
    status: '处理中',
    builder: '张三',
    handler: '王组长',
    createdAt: '2026-11-12 14:05:00',
    updatedAt: '2026-11-12 17:30:18',
    values: {
      businessPhone: '13600001234',
      contactPhone: '13600001234',
      feedback: '微信反馈',
      specificSource: '5G新通话-彩铃投诉处理群',
      channelDetail: '5G 新通话专项群',
      productCategory: '天籁会员',
      productName: '咪咕音乐天籁VIP',
      province: '广东省',
      operator: '移动',
      problemL1: '不知情订购',
      problemL2: '退订+退费+联系用户',
      description: '已调剂至班组长跟进，需今日内回单。',
      processResult: '班组长处理中。',
    },
  }),
  recordOf({
    no: 'IFLYZJ-20261111-00005',
    status: '已结案',
    builder: '张三',
    handler: '张三',
    createdAt: '2026-11-11 10:00:00',
    updatedAt: '2026-11-11 15:22:18',
    closedAt: '2026-11-11 15:22:18',
    values: {
      businessPhone: '13566778899',
      contactPhone: '13566778899',
      feedback: '微信反馈',
      specificSource: '陕西个彩客服群',
      channelDetail: '陕西移动渠道',
      productCategory: '个彩音频',
      productName: '会员畅听包',
      province: '陕西省',
      operator: '移动',
      closedLoop: '已闭环',
      description: '客户申请退订并确认无后续扣费。',
      processResult: '已退订并完成退费，运营商回访确认闭环。',
      replyTime: '2026-11-11 15:20:00',
    },
  }),
  recordOf({
    no: 'IFLYZJ-20261110-00006',
    status: '已结案',
    builder: '王组长',
    handler: '王组长',
    createdAt: '2026-11-10 09:18:33',
    updatedAt: '2026-11-10 14:40:55',
    closedAt: '2026-11-10 14:40:55',
    values: {
      businessPhone: '13400005678',
      contactPhone: '13400005678',
      feedback: 'QQ反馈',
      specificSource: '科大-安徽电信客服群',
      channelDetail: '电信省侧工单转录',
      productCategory: '商彩-音频',
      productName: '商务炫铃',
      province: '安徽省',
      operator: '电信',
      complaintType: '升级投诉',
      closedLoop: '已闭环',
      description: '商务彩铃资质材料补齐后开通。',
      processResult: '材料已审核通过，客户确认满意结案。',
      replyTime: '2026-11-10 14:38:00',
    },
  }),
  recordOf({
    no: 'IFLYZJ-20261109-00007',
    status: '处理中',
    builder: '张三',
    handler: '张三',
    createdAt: '2026-11-09 11:11:11',
    updatedAt: '2026-11-13 08:05:00',
    values: {
      businessPhone: '13399887766',
      contactPhone: '13399887766',
      feedback: '微信反馈',
      specificSource: '（爱音乐）江苏前置支撑群',
      channelDetail: '江苏前置支撑',
      productCategory: '个彩音频',
      productName: '沃阅读',
      province: '江苏省',
      operator: '联通',
      problemL1: '非我司业务',
      problemL2: '派单错误',
      complaintType: '咨询',
      description: '渠道误派至讯飞侧，需退回并说明归属。',
      processResult: '已与渠道确认改派路径。',
    },
  }),
  recordOf({
    no: 'IFLYZJ-20261108-00008',
    status: '已结案',
    builder: '张三',
    handler: '张三',
    createdAt: '2026-11-08 13:25:00',
    updatedAt: '2026-11-08 17:05:44',
    closedAt: '2026-11-08 17:05:44',
    values: {
      businessPhone: '13211223344',
      contactPhone: '13211223344',
      feedback: '微信反馈',
      specificSource: '彩铃包月投诉口径',
      channelDetail: '包月口径专项',
      productCategory: '个彩音频',
      productName: '白金会员',
      province: '浙江省',
      operator: '移动',
      closedLoop: '三次联系未接通，待运营商再次反馈',
      description: '多次外呼未接通，按口径先行结案登记。',
      processResult: '已按三次未接通规则结案，待运营商二次反馈补录。',
      replyTime: '2026-11-08 17:00:00',
    },
  }),
];
