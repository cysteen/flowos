import { defineStore } from 'pinia';
import { ref, watch, type InjectionKey } from 'vue';
import dayjs from 'dayjs';
import { PROTOTYPE_TODAY } from '@/config/prototypeDate';
import type { Ticket } from '@/views/tickets/types/ticket';
import { maskPhone, maskText, useMobileWork } from './model';
import { TEXT_LIMIT } from './mobileText';

type Contact = { name: string; phone: string };
export type ContactTarget = 'customer' | 'final';
export const openContactKey: InjectionKey<(target: ContactTarget, channel: 'phone' | 'sms') => void> = Symbol('openContact');

// 最终联系人只属于本工单，独立于客户档案和坐席签入号码。
export const useWorkContacts = defineStore('mobile-ticket-contacts', () => {
  const work = useMobileWork();
  const saved = ref<Record<string, Contact>>({});
  const started = Date.now();
  watch(() => work.loggedIn, loggedIn => {
    if (!loggedIn) saved.value = {};
  }, { flush: 'sync' });

  // 同一演示会话可往返切换身份，联系人按登录人和工单分别保留。
  function keyOf(t: Ticket) {
    return work.roleKey + ':' + work.employeeNo + ':' + t.no;
  }

  function canContact(t: Ticket) {
    return work.hasVoice && work.canHandle(t);
  }

  function recipient(t: Ticket, target: ContactTarget = 'customer') {
    if (target === 'customer') {
      return { label: '客户', name: maskText(t.customer), phone: maskPhone(t.customerPhone), final: false };
    }
    // 指定的联系人已被清除时，保留目标类型，禁止改用客户号码。
    const contact = target === 'final' && work.loggedIn && work.canView(t) && saved.value[keyOf(t)];
    return contact
      ? { label: '最终联系人', name: Array.from(contact.name)[0] + '**', phone: maskPhone(contact.phone), final: true }
      : { label: '最终联系人', name: '', phone: '—', final: false };
  }

  function save(t: Ticket, name: string, phone: string, clear = false): string {
    if (!work.canEdit(t)) return '当前工单不可修改联系人';
    const key = keyOf(t);
    if (clear) {
      delete saved.value[key];
      work.notice('已清除最终联系人');
      return '';
    }
    const original = saved.value[key];
    const nextName = name.trim() || original?.name;
    const nextPhone = (phone.trim() || original?.phone || '').replace(/[ \t　-]/g, '');
    if (!nextName) return '请填写最终联系人';
    if (maskPhone(nextPhone) === '—') return '请填写有效的 11 位手机号';
    saved.value[key] = { name: nextName, phone: nextPhone };
    work.notice('最终联系人已保存');
    return '';
  }

  // 原有 call / sendSms 固定取客户档案号码。指定联系人时直接记录本次模拟联系，避免临时改写档案。
  function record(t: Ticket, kind: '外呼' | '短信', text: string) {
    const time = dayjs(PROTOTYPE_TODAY).add(Date.now() - started, 'millisecond').format('YYYY-MM-DD HH:mm:ss');
    work.logs(t.no).unshift({ kind, by: work.name, time, text: maskText(text) });
  }

  function dialLocal(t: Ticket, target: ContactTarget = 'customer') {
    const to = recipient(t, target);
    if (!canContact(t) || work.signedIn || to.phone === '—') {
      work.notice('联系信息或话务状态已变化，请重新选择');
      return false;
    }
    record(t, '外呼', `本机拨打 · 已模拟打开手机拨号盘，${to.label} ${to.name} ${to.phone}。未实际拨出，通话结果未知。`);
    return true;
  }

  function call(t: Ticket, target: ContactTarget = 'customer') {
    if (!canContact(t)) return work.notice('当前工单只可查看');
    if (target === 'customer') return work.call(t);
    const to = recipient(t, target);
    if (to.phone === '—') return work.notice('最终联系人已失效，请重新选择');
    if (!work.signedIn || maskPhone(work.callback) === '—') return work.notice('手机回拨需先签入');
    record(t, '外呼', `已发起模拟回拨至最终联系人 ${to.name} ${to.phone}，未实际拨出`);
    work.notice('已发起模拟回拨，不会实际拨出');
  }

  function sendSms(t: Ticket, template: string, content: string, target: ContactTarget = 'customer') {
    if (!canContact(t)) { work.notice('当前工单只可查看'); return false; }
    if (target === 'customer') return work.sendSms(t, template, content);
    const to = recipient(t, target);
    if (to.phone === '—') { work.notice('最终联系人已失效，请重新选择'); return false; }
    if (!content.trim()) { work.notice('请填写短信内容'); return false; }
    if (content.length > TEXT_LIMIT) { work.notice(`短信内容最多 ${TEXT_LIMIT} 字`); return false; }
    record(t, '短信', `模拟发送至最终联系人 ${to.name} ${to.phone}【${template}】${content.trim()}`);
    work.notice('短信模拟发送成功，未实际发送');
    return true;
  }

  return { recipient, save, canContact, call, dialLocal, sendSms };
});
