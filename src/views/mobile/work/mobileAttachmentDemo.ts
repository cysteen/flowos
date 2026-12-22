import type { AttachmentHistoryRecord, AttachmentLinkFile, AttachmentLinkRecord } from '@/views/tickets/types/operationTabs';

type CourseFile = AttachmentLinkFile & { file?: File };
type CourseLink = Omit<AttachmentLinkRecord, 'files'> & { files: CourseFile[] };
type AgentRecord = AttachmentHistoryRecord & { file: File };

export const courseTicketNo = 'IFLYTS-20260716-00002';

// 只在打开课程恢复工单时构建。预览和下载均取这份本地文件，不请求演示短链。
export function courseAttachments(phone: string) {
  const date = '2026-08-18 ';
  function document(name: string, body: string) {
    return new File(['\ufeff', '移动工单演示件 · 五年级数学同步课\n\n', body], name, { type: 'text/plain;charset=utf-8' });
  }
  function agent(id: string, name: string, time: string, who: string, body: string): AgentRecord {
    return { id, name, uploadedAt: date + time, uploadedBy: who, size: '', file: document(name, body) };
  }
  const records = [
    agent('course-check', '购课权益核对单.txt', '11:37:16', '刘一线',
      '课程　五年级数学同步课\n订单状态　已支付\n原设备　已开通\n新设备　提示重新购买\n\n原账号登录正常，请核对换机后的课程授权。'),
    agent('course-devices', '新旧设备核对记录.txt', '11:49:05', '张三',
      '产品　讯飞 AI 学习机 T30\n新设备尾号　1702\n登录账号　与原设备一致\n\n已核对换机前后设备信息，需保留原账号学习进度。'),
    agent('course-reissue', '课程补发跟进单.txt', '11:54:00', '张三',
      '当前进展　已提交课程权益补发，等待同步。\n\n回访安排\n午休前联系陈女士，确认能否打开同步课，以及学习进度是否保留。'),
  ];
  function customer(id: string, name: string, time: string, note: string, body?: string): CourseFile {
    return { id, name, note, uploadedAt: date + time, revoked: !body, file: body ? document(name, body) : undefined };
  }
  function link(id: string, source: CourseLink['source'], senderName: string, sent: string, updated: string,
    expired: boolean, files: CourseFile[]): CourseLink {
    return {
      id, source, senderName, senderAccount: '', phone, url: 'https://upload.example.invalid/f/' + id,
      sentAt: date + sent, expired, uploaded: !!files.length, updatedAt: updated ? date + updated : '', files,
    };
  }
  const links = [
    link('T30k2', '工单短信', '张三', '11:45:00', '11:51:10', false, [
      customer('new-course', '新设备课程列表.txt', '11:48:20', '换机后仍提示购买',
        '我的课程\n五年级数学同步课　立即购买\n\n已使用购课时的账号重新登录，课程列表未恢复。'),
      customer('old-progress', '原设备学习进度.txt', '11:50:12', '希望从原来的章节继续学习',
        '上次学习　分数的意义\n已完成　12 课时\n下一课　分数与除法\n\n换机后请保留已完成的课时。'),
      customer('duplicate', '重复提交的设备记录.txt', '11:51:10', '客户撤回重复文件'),
    ]),
    link('T30h8', '热线短信', '刘一线', '11:26:00', '', false, []),
    link('T30a5', '在线短信', '刘一线', '09:05:00', '09:12:08', true, [
      customer('order', '同步课订单明细.txt', '09:12:08', '原账号已购课程',
        '商品　五年级数学同步课\n购买状态　已支付\n使用设备　原学习机\n\n换机后未能在新设备找到已购课程。'),
    ]),
  ];
  return { records, links };
}
