import { PRODUCT_CATEGORIES } from '@/views/tickets/types/createTicket';

// 仅供坐席画像演示的业务与分类组合，不扩充建单页的产品分类。
export const DEMO_SKILL_CATEGORIES = new Map<string, string[]>([
  ['听见', [
    'AI音视频硬件', '会议产品', '讯飞虚拟人', '智能录音笔', '智慧屏产品', '智能文本校对系统',
    '听见APP产品线', '充电数据坞', '其他', '会展传媒产品', '翻译机系列', 'AI眼镜系列', '轻办公产品线',
  ]],
  ['智能硬件', [
    '积分兑换系列', '耳机系列', '机器人系列', '语音遥控器系列', '学习机系列', '音响系列',
    '智能锁', '扫拖机器人系列', '英语学习硬件', '其他', '智能音箱', '生态品系列',
  ]],
  ['医疗', ['医院解决方案', '其他', '血压计系列', '助听器系列', '机器人系列', '公共卫生产品线']],
  ['政法', ['智慧平安社区', '政法产品', '其他']],
  ['其他', [
    '测试', '智能键盘', '智能鼠标', '车载系统系列', '车载信息安全', '智能耳机', '羚羊工业',
    '车载音效软件', '智能服务', '讯飞档案机', '智能语音模块', 'IFLYOS', '智能办公系列', '讯飞语记', '讯飞商城',
  ]],
]);

export function dispatchSkillCategories(business: string) {
  return [...PRODUCT_CATEGORIES, ...(DEMO_SKILL_CATEGORIES.get(business) ?? [])];
}
