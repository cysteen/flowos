<script setup lang="ts">
import { computed, nextTick, provide, ref } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, type RouteLocationNormalized, useRoute, useRouter } from 'vue-router';
import {
  CalendarOutlined, DownOutlined, PaperClipOutlined, HistoryOutlined,
  LeftOutlined, RightOutlined, PhoneOutlined, MessageOutlined,
} from '@ant-design/icons-vue';
import { ROLES } from '@/config/roles';
import { isOpenStatus } from '@/stores/riskShared';
import { isProcessTabVisible } from '@/views/tickets/types/operation';
import type { SimpleRecord } from '@/views/tickets/types/operationTabs';
import { isTicketClosed } from '@/views/tickets/types/ticket';
import WorkSmsSheet from './WorkSmsSheet.vue';
import WorkTicketFacts from './WorkTicketFacts.vue';
import { useMobileApprovals } from './mobileApprovals';
import { latestResultsFromTimeline } from '@/views/tickets/utils/ticketOverview';
import { MOBILE_ROLE, maskPhone, maskText, mobileStatus, useMobileWork, type MobileTicket } from './model';
import { openContactKey, useWorkContacts, type ContactTarget } from './workContacts';
import { relatedTickets, visibleTickets } from './workRelations';
import WorkAttachments from './WorkAttachments.vue';
import WorkAttachmentHistory from './WorkAttachmentHistory.vue';
import { trackSavedAttachments } from './mobileAttachmentHistory';
import { mobileSla } from './mobileSla';
import TicketMarks from './TicketMarks.vue';
import TicketOrigin from './TicketOrigin.vue';
import WorkSheet from './WorkSheet.vue';
import { processChanges } from './mobileProcess';
import WorkProcessForm from './WorkProcessForm.vue';
import WorkHistory from './WorkHistory.vue';
import WorkClaim from './WorkClaim.vue';
import WorkDetailActions from './WorkDetailActions.vue';
import WorkDetailText from './WorkDetailText.vue';
import WorkCustomerEvent from './WorkCustomerEvent.vue';
import { formatOpTime } from '@/views/tickets/utils/opTime';

const route = useRoute();
const router = useRouter();
const work = useMobileWork();
const approvals = useMobileApprovals();
const contacts = useWorkContacts();
const visible = computed(() => visibleTickets(work.rows));
const ticket = computed<MobileTicket | undefined>(() => route.query.from === 'approvals'
  ? approvals.source(String(route.params.no)) : visible.value.get(String(route.params.no)));
const related = computed(() => ticket.value ? relatedTickets(ticket.value, visible.value) : []);
const customer = computed(() => ticket.value && contacts.recipient(ticket.value, 'customer'));
const fromQuery = computed(() => route.query.from === 'query' || route.query.source === 'query');
const fromRelated = computed(() => route.query.from === 'related' || route.query.from === 'transfer');
const group = computed(() => ticket.value?.groupNames?.[0] || '二线技术支持组');
const editor = ref<InstanceType<typeof WorkProcessForm>>();
const controller = ref<InstanceType<typeof WorkDetailActions>>();
const form = ref(ticket.value ? work.editForm(ticket.value) : undefined);
const editable = computed(() => ticket.value && work.canEdit(ticket.value));
const dirty = computed(() => !!(editable.value && ticket.value && form.value
  && processChanges(work.editForm(ticket.value), form.value).length));
const leaving = ref('');
const scrolled = ref(false);

function onReadingScroll(event: Event) {
  // 缩放时回顶可能保留不足 1px 的偏移，避免阴影残留。
  scrolled.value = (event.currentTarget as HTMLElement).scrollTop > 1;
}

function guard(to: RouteLocationNormalized) {
  if (!dirty.value || to.fullPath === route.fullPath) return;
  // 弹层已注册自己的返回保护，先让它关闭，不能同时触发退出填写。
  if (document.querySelector('.mw-sheet[open]')) return;
  leaving.value = to.fullPath;
  return false;
}
onBeforeRouteLeave(guard);
onBeforeRouteUpdate(guard);

async function exitEditor(keep: boolean) {
  const target = leaving.value;
  if (!target || !ticket.value || !form.value) return;
  if (keep) work.keepProcess(ticket.value, form.value);
  // 放弃只回退到本次填写前的状态，保留上一次暂存。
  else form.value = work.editForm(ticket.value);
  leaving.value = '';
  await nextTick();
  if (target === router.options.history.state.back) router.back();
  else if (router.resolve(target).query.from === 'related') await router.push(target);
  else await router.replace(target);
}

async function focusEditor(field: 'cause' | 'service' | 'result') {
  await nextTick();
  editor.value?.focusField(field);
}

const reminders = computed(() => {
  const t = ticket.value;
  if (!t) return [];
  // 旧工单只有汇总标记时仍保留提示，不从问题描述或别的工单拼接留言。
  function events(kind: 'dunning' | 'supplement', records: SimpleRecord[] | undefined,
    hasRecords: boolean | undefined, unread: boolean | undefined, contacted: boolean | undefined) {
    const rows = records?.length ? records : hasRecords ? [undefined] : [];
    return rows.map(record => ({
      kind, record, when: record?.when ? formatOpTime(record.when) : '',
      unread: record?.read === undefined ? unread : !record.read,
      contacted: record?.contacted ?? contacted,
    }));
  }
  return [
    ...events('dunning', t.dunningRecords, t.hasDunning, t.dunningUnread, t.dunningContacted),
    ...events('supplement', t.supplementRecords, t.hasSupplement, t.supplementUnread, t.supplementContacted),
  ].sort((a, b) => b.when.localeCompare(a.when));
});

// 风险等级已在 TicketMarks 中展示。这里补充可见的报备进度和具体建议。
const risk = computed(() => {
  const t = ticket.value;
  if (!t?.mobileRisk || ROLES[MOBILE_ROLE].frontline || !isProcessTabVisible('risk', t.type, MOBILE_ROLE, t)) return;
  const { report, advice } = t.mobileRisk;
  return {
    stage: report && isOpenStatus(report) ? (report === '待分派' ? '待领取' : report) : '',
    advice: isTicketClosed(t.nodeStatus) ? '' : [...new Set(advice)].join('、'),
  };
});

const appointment = computed(() => {
  const t = ticket.value;
  if (t?.appointmentAt) return '预约时间 ' + t.appointmentAt;
  if (!t?.hasAppointment) return '';
  const remaining = t.appointmentText?.trim();
  if (!remaining) return '已预约';
  return (/^\d+:\d{2}(:\d{2})?$/.test(remaining) ? '预约剩 ' : '预约 ') + remaining;
});

const clocks = computed(() => {
  const t = ticket.value;
  if (!t) return [];
  return [
    { label: '解决', ...mobileSla(t, 'resolve') },
    { label: '首响', ...mobileSla(t, 'first') },
  ];
});

function goBack() {
  const back = router.options.history.state.back;
  if (typeof back === 'string' && (/^\/m\/(tickets|query|approvals)\/?(?:[?#]|$)/.test(back)
    || fromRelated.value && back.startsWith('/m/tickets/'))) router.back();
  else router.replace(route.query.from === 'approvals' ? '/m/approvals' : '/m/tickets');
}

async function openRelated(no: string) {
  if (!related.value.some(link => link.ticket.no === no)) return;
  panel.value = undefined;
  // 先卸载关系面板的返回守卫，再由工单本身处理未保存的表单。
  await nextTick();
  const back = router.options.history.state.back;
  const path = router.resolve({ name: 'm-ticket-detail', params: { no } }).path;
  if (fromRelated.value && typeof back === 'string' && back.split('?')[0] === path) router.back();
  else await router.push({ path, query: { from: 'related', source: fromQuery.value ? 'query' : undefined } });
}

const dunningCount = computed(() => reminders.value.filter(item => item.kind === 'dunning').length);
const supplementCount = computed(() => reminders.value.length - dunningCount.value);
const unreadCount = computed(() => reminders.value.filter(item => item.unread).length);
const smsTarget = ref<ContactTarget>();
function openContact(target: ContactTarget, channel: 'phone' | 'sms') {
  const t = ticket.value;
  if (!t || !work.canHandle(t)) return work.notice('当前工单只可查看');
  if (contacts.recipient(t, target).phone === '—') return work.notice('联系信息已变化，请重新选择');
  if (channel === 'phone') controller.value?.contact(target);
  else smsTarget.value = target;
}
provide(openContactKey, openContact);
const customerBadge = computed(() => {
  const t = ticket.value;
  return t?.vip ? 'VIP' : t?.customerTypes?.[0] || t?.customerTags?.[0];
});
const panel = ref<'工单标题' | '催办与补充' | '关联工单' | '查看更多' | '客户全景' | '附件历史' | '处理履历'>();
trackSavedAttachments(ticket);

const logs = computed(() => ticket.value ? work.logs(ticket.value.no) : []);
const timeline = computed(() => ticket.value?.eventTimeline ?? []);
const original = computed(() => latestResultsFromTimeline(timeline.value));
const latest = computed(() => {
  const t = ticket.value;
  if (!t) return null;
  // 回拨、调剂也会更新工单时间，处理人和时间只取处理记录。
  const saved = logs.value.find(item => item.kind === '处理' && item.resultChanged !== false);
  if (!saved && original.value.process) return original.value.process;
  const text = t.latestHandling?.trim();
  return text ? { text, who: saved?.by, when: saved?.time } : null;
});

</script>

<template>
  <div class="work-detail">
    <header class="top" :class="{ scrolled }">
      <button type="button" aria-label="返回" @click="goBack"><LeftOutlined /></button>
      <template v-if="ticket">
        <TicketOrigin :ticket="ticket" part="number" />
        <TicketMarks :ticket="ticket" part="status" />
        <div class="title-line">
          <TicketMarks :ticket="ticket" part="badges" />
          <h1 class="subject">
            <button type="button" aria-haspopup="dialog" @click="panel = '工单标题'">{{ maskText(ticket.title) }}</button>
          </h1>
        </div>
        <div class="contact-line" aria-label="客户信息">
          <button class="customer" type="button" aria-haspopup="dialog" @click="panel = '客户全景'">
            <strong>{{ customer?.name || '未填写' }}</strong>
            <span v-if="customerBadge" class="tag">{{ maskText(customerBadge) }}</span>
          </button>
          <span class="phone">{{ customer?.phone }}</span>
          <div v-if="work.canHandle(ticket) && customer?.phone !== '—'" class="contact-actions" role="group" aria-label="联系客户">
            <button class="call" type="button" aria-label="拨打客户电话" title="拨打电话" aria-haspopup="dialog" @click="openContact('customer', 'phone')"><PhoneOutlined aria-hidden="true" /></button>
            <button class="sms" type="button" aria-label="向客户发送短信" title="发送短信" aria-haspopup="dialog" @click="openContact('customer', 'sms')"><MessageOutlined aria-hidden="true" /></button>
          </div>
        </div>
      </template>
      <h1 v-else>工单详情</h1>
    </header>

    <template v-if="ticket">
      <main class="mw-stack reading" @scroll.passive="onReadingScroll">
        <section class="identity" aria-label="工单信息">
          <WorkTicketFacts :ticket="ticket" />
          <span v-if="appointment" class="appointment">
            <CalendarOutlined aria-hidden="true" />{{ maskText(appointment) }}
          </span>
          <div class="clocks" aria-label="工单时限">
            <div v-for="clock in clocks" :key="clock.label">
              <span>{{ clock.label }}</span>
              <strong :style="{ color: clock.color }">{{ clock.text }}</strong>
            </div>
            <button type="button" class="view-more" aria-haspopup="dialog" @click="panel = '查看更多'">
              查看更多<DownOutlined aria-hidden="true" />
            </button>
          </div>
        </section>

        <div class="overview">
          <section class="content problem">
            <h2 class="mw-section-title">问题与诉求</h2>
            <WorkDetailText
              v-if="ticket.problemDesc?.trim() && ticket.problemDesc.trim() !== ticket.title.trim()"
              :text="ticket.problemDesc"
            />
            <span v-else class="meta">暂无更多问题描述</span>
            <WorkAttachments v-if="ticket.problemDescAttachments?.length" :files="ticket.problemDescAttachments" />
          </section>
          <nav v-if="reminders.length || related.length" class="customer-summary" aria-label="催补与关联">
            <button v-if="reminders.length" type="button" aria-haspopup="dialog" @click="panel = '催办与补充'">
              <span v-if="dunningCount">催办 <b>{{ dunningCount }}</b></span>
              <span v-if="supplementCount">补充 <b>{{ supplementCount }}</b></span>
              <span v-if="unreadCount" class="unread">{{ unreadCount }} 未读</span>
              <RightOutlined aria-hidden="true" />
            </button>
            <button v-if="related.length" type="button" aria-haspopup="dialog" @click="panel = '关联工单'">
              <span>关联工单 <b>{{ related.length }}</b></span>
              <RightOutlined aria-hidden="true" />
            </button>
          </nav>
          <section v-if="!editable && latest" class="content">
            <div class="headline">
              <h2 class="mw-section-title">处理结果</h2>
              <span class="meta">{{ maskText([latest.who, latest.when].filter(Boolean).join(' · ')) }}</span>
            </div>
            <WorkDetailText :text="latest.text" />
          </section>
          <section v-if="original.tech" class="content">
            <div class="headline">
              <h2 class="mw-section-title">技术支持处理结果</h2>
              <span class="meta">{{ maskText(original.tech.who) }} · {{ original.tech.when }}</span>
            </div>
            <WorkDetailText :text="original.tech.text" />
          </section>
          <div v-if="risk?.stage || risk?.advice" class="reminders">
            <div v-if="risk?.stage" class="reminder">
              <strong>风险报备</strong>
              <span class="report">{{ risk.stage }}</span>
            </div>
            <div v-if="risk?.advice" class="reminder">
              <strong>协同建议</strong>
              <span class="advice">{{ maskText(risk.advice) }}</span>
            </div>
          </div>
          <section v-if="editable && form" class="inline-process" aria-label="工单处理">
            <WorkProcessForm ref="editor" v-model="form" :ticket="ticket" />
          </section>
        </div>
      </main>

      <WorkClaim :ticket="ticket" @claimed="form = work.editForm(ticket)" />
      <WorkDetailActions v-if="form" ref="controller" :ticket="ticket" :group="group" :form="form"
        :from-query="fromQuery" @focus="focusEditor" />
      <WorkSmsSheet v-if="smsTarget" :ticket="ticket" :target="smsTarget" @close="smsTarget = undefined" />
      <WorkSheet v-if="leaving" title="退出填写？" @close="leaving = ''">
        <div class="leave-actions">
          <p>本次修改尚未保存。暂存后可在本单继续填写，刷新或退出账号会清除暂存。</p>
          <button type="button" class="mw-primary" @click="leaving = ''">继续编辑</button>
          <button type="button" class="mw-secondary" @click="exitEditor(true)">暂存后退出</button>
          <button type="button" class="discard" @click="exitEditor(false)">放弃本次修改</button>
        </div>
      </WorkSheet>

      <WorkSheet v-if="panel" :title="panel" @close="panel = undefined">
        <p v-if="panel === '工单标题'" class="full-subject">{{ maskText(ticket.title) }}</p>
        <section v-else-if="panel === '催办与补充'" aria-label="催办与补充">
          <WorkCustomerEvent v-for="item in reminders" :key="item.kind + '-' + item.record?.id"
            :kind="item.kind" :record="item.record" :unread="item.unread" :contacted="item.contacted"
            :can-acknowledge="work.canHandle(ticket)" @acknowledge="work.acknowledge(ticket, item.kind, item.record?.id)" />
        </section>
        <nav v-else-if="panel === '关联工单'" aria-label="关联工单">
          <button v-for="link in related" :key="link.ticket.no" type="button" class="related-row" @click="openRelated(link.ticket.no)">
            <span class="related-info">
              <span class="meta">{{ link.label }} · {{ link.ticket.type }} · {{ mobileStatus(link.ticket) }}</span>
              <strong>{{ maskText(link.ticket.title) }}</strong>
              <span class="meta">{{ link.ticket.no }}</span>
            </span>
            <RightOutlined aria-hidden="true" />
          </button>
        </nav>
        <nav v-else-if="panel === '查看更多'" class="mw-action-grid more-info" aria-label="更多工单信息">
          <button type="button" @click="panel = '附件历史'"><PaperClipOutlined aria-hidden="true" />附件历史</button>
          <button type="button" @click="panel = '处理履历'"><HistoryOutlined />处理履历</button>
        </nav>
        <WorkAttachmentHistory v-else-if="panel === '附件历史'" :key="ticket.no" :ticket="ticket" />
        <dl v-else-if="panel === '客户全景'" class="profile">
          <dt>客户</dt>
          <dd>{{ maskText(ticket.customer) }} <span v-if="ticket.vip" class="tag">VIP</span></dd>
          <dt>客户性别</dt><dd>{{ ticket.customerGender || '—' }}</dd>
          <dt v-if="ticket.customerTypes?.length">客户类型</dt><dd v-if="ticket.customerTypes?.length">{{ maskText(ticket.customerTypes.join('、')) }}</dd>
          <dt>联系电话</dt><dd>{{ maskPhone(ticket.customerPhone) }}</dd>
          <template v-if="ticket.customerTags?.length">
            <dt>客户标签</dt><dd>{{ maskText(ticket.customerTags.join('、')) }}</dd>
          </template>
          <template v-if="ticket.customerRegion">
            <dt>所在地区</dt><dd>{{ maskText(ticket.customerRegion) }}</dd>
          </template>
          <template v-if="ticket.customerAddress">
            <dt>详细地址</dt><dd>{{ maskText(ticket.customerAddress) }}</dd>
          </template>
          <dt>服务渠道</dt><dd>{{ ticket.channel }}</dd>
          <dt>产品</dt><dd>{{ maskText(ticket.product) || '未填写' }}</dd>
          <template v-if="ticket.productCategory && ticket.productCategory !== ticket.product">
            <dt>产品分类</dt><dd>{{ maskText(ticket.productCategory) }}</dd>
          </template>
          <template v-if="ticket.sn">
            <dt>设备 SN</dt><dd>{{ ticket.sn }}</dd>
          </template>
        </dl>
        <WorkHistory v-else-if="panel === '处理履历'" :ticket="ticket" :related="related.map(item => item.ticket.no)" @open="openRelated" />
      </WorkSheet>
    </template>

    <div v-else class="missing">
      <h2>未找到这张工单</h2>
      <span class="meta">请核对工单号或返回列表查看其他工单</span>
      <button class="mw-primary" type="button" @click="goBack">返回列表</button>
    </div>
  </div>
</template>

<style scoped>
.work-detail {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 480px;
  height: 100%;
  margin-inline: auto;
  padding-inline: env(safe-area-inset-left, 0px) env(safe-area-inset-right, 0px);
  background: var(--mw-bg);
  color: var(--mw-text);
  font-size: var(--mw-font-body);
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.top {
  z-index: 1;
  container-type: inline-size;
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) auto;
  align-items: center;
  flex: none;
  min-height: calc(46px + env(safe-area-inset-top, 0px));
  padding-right: 16px;
  padding-top: env(safe-area-inset-top, 0px);
  color: var(--mw-text);
  background: #fff;
}
.top.scrolled {
  border-radius: 0 0 14px 14px;
  box-shadow: 0 1px 2px rgb(26 50 86 / 6%), 0 6px 16px -4px rgb(26 50 86 / 15%);
}
@media (prefers-reduced-motion: no-preference) {
  .top { transition: border-radius 160ms ease, box-shadow 160ms ease; }
}
.top :deep(.origin-number .info) { color: #53647c; }
.top :deep(.copy-number .anticon) { color: #8494ac; }
.top > button { display: grid; place-items: center; width: 44px; height: 44px; font-size: 18px; color: inherit; }
h1, h2, strong { margin: 0; font-weight: 600; }
.top > h1 { font-size: var(--mw-font-page); line-height: 24px; }
h2 { font-size: var(--mw-font-title); line-height: 23px; }
.reading {
  flex: 1;
  min-height: 0;
  padding: 0 0 12px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: rgb(87 111 153 / 24%) transparent;
}
.reading > * { flex: none; min-width: 0; }
.identity, .overview {
  padding-inline: 16px;
  background: white;
}
.overview { padding-block: 12px; }
.headline, .appointment, .clocks, .clocks > div, .reminder {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.headline { justify-content: space-between; gap: 4px 8px; }
.meta, .tag, dt { color: var(--mw-muted); font-size: var(--mw-font-meta); line-height: 18px; }
.tag { max-width: 100%; background: var(--mw-bg); padding: 1px 7px; border-radius: 5px; }
.identity {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 4px;
  padding-bottom: 10px;
}
.title-line, .contact-line {
  display: flex; grid-column: 1 / -1; min-width: 0; padding-left: 16px;
  align-items: center; gap: 6px;
}
.title-line { min-height: 26px; gap: 8px; }
.title-line :deep(.ticket-marks) { flex: none; max-width: 60%; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; gap: 3px; }
.title-line :deep(.mark) { min-height: 19px; padding-inline: 3px; border-radius: 4px; }
.subject { flex: 1; min-width: 0; font-size: var(--mw-font-page); font-weight: 650; line-height: 24px; color: #101e34; }
.subject button, .customer strong, .customer .tag {
  display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
}
.subject button { width: 100%; text-align: left; }
.full-subject { line-height: 1.65; font-size: var(--mw-font-title); }
.contact-line { min-height: 44px; gap: 0; }
.customer { display: flex; align-items: center; min-height: 44px; gap: 6px; min-width: 0; }
.customer strong { font-size: var(--mw-font-body); }
.customer .tag { flex: none; max-width: 80px; padding: 0 5px; color: #5e708b; background: #f1f4f8; }
.phone { margin-inline: 10px 6px; color: #53647c; font-size: var(--mw-font-body); white-space: nowrap; }
.work-detail :deep(.contact-actions) {
  position: relative;
  display: flex;
  margin-left: auto;
  flex: none;
  color: var(--mw-blue);
}
.work-detail :deep(.contact-actions::before), .work-detail :deep(.contact-actions::after) {
  content: '';
  position: absolute;
  pointer-events: none;
}
.work-detail :deep(.contact-actions::before) { inset: 6px 0; border-radius: 18px; background: #eff5ff; }
.work-detail :deep(.contact-actions::after) { inset: 15px auto 15px 50%; width: 1px; background: #cedef7; }
.work-detail :deep(.contact-actions button) { position: relative; display: grid; place-items: center; width: 44px; height: 44px; font-size: 18px; border-radius: 16px; }
@container (max-width: 365px) {
  .customer { flex-direction: column; align-items: flex-start; justify-content: center; gap: 1px; }
  .customer strong, .customer .tag { max-width: 100%; }
  .phone { margin-inline: 6px; }
}
.clocks {
  gap: 2px 16px;
  padding-top: 2px;
}
.clocks > div { align-items: baseline; gap: 2px 6px; max-width: 100%; }
.clocks > div + div { border-left: 1px solid var(--mw-line); padding-left: 16px; }
.clocks span { font-size: var(--mw-font-meta); color: var(--mw-muted); }
.clocks strong { word-break: keep-all; }
.related-row { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 44px; padding: 10px 0; text-align: left; }
.related-info { display: grid; flex: 1; min-width: 0; gap: 4px; overflow-wrap: anywhere; }
.related-info strong { font-size: var(--mw-font-title); font-weight: 600; }
.related-row + .related-row { border-top: 1px solid var(--mw-line); }
.related-row .anticon { color: var(--mw-muted); }
.appointment {
  max-width: 100%;
  gap: 4px;
  color: #d97706;
  font-size: var(--mw-font-meta);
  font-weight: 500;
}
.appointment .anticon { font-size: 14px; }
.content { display: flex; flex-direction: column; gap: 7px; scroll-margin-top: 10px; }
.more-info { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.overview > * + * { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--mw-line); }
.reminders { display: grid; gap: 4px; }
.reminder { gap: 2px 10px; }
.reminder span { color: var(--mw-muted); font-size: var(--mw-font-meta); }
.overview .customer-summary {
  display: flex; align-items: center; gap: 8px;
  padding: 0; margin-top: 8px; color: #354761; font-size: var(--mw-font-body); font-weight: 500;
}
.customer-summary button {
  display: flex; align-items: center; gap: 2px 6px; flex-wrap: wrap;
  min-height: 44px; flex: 1; min-width: 0; color: inherit; font-size: inherit;
}
.customer-summary button + button { flex: none; padding-left: 10px; position: relative; }
.customer-summary button + button::before { content: ''; position: absolute; inset: 12px auto 12px 0; border-left: 1px solid var(--mw-line); }
.customer-summary button span { white-space: nowrap; }
.customer-summary b { color: var(--mw-blue); font-variant-numeric: tabular-nums; }
.customer-summary .unread { font-size: var(--mw-font-meta); color: #dc2626; }
.customer-summary .anticon { font-size: 12px; color: var(--mw-muted); margin-left: auto; }
.overview .customer-summary + * { margin-top: 0; }
.reminder .report { color: #c2410c; }
.reminder .advice { color: #4338ca; font-size: var(--mw-font-body); }
.clocks { min-height: 44px; margin-block: -6px -8px; }
.view-more { display: flex; align-items: center; gap: 4px; min-height: 44px; margin-left: auto; color: var(--mw-blue); font-size: var(--mw-font-compact); }
.clocks .view-more .anticon { font-size: 11px; color: inherit; }
.leave-actions { display: grid; gap: 10px; }
.mw-primary { font-size: var(--mw-font-title); }
.leave-actions .mw-secondary, .leave-actions .discard { font-size: var(--mw-font-compact); }
.leave-actions p { margin-bottom: 6px; color: #475569; }
.leave-actions .discard { min-height: 44px; color: #dc2626; }
@media (max-width: 389px) {
  .clocks { column-gap: 8px; }
  .clocks > div + div { padding-left: 8px; }
}
.top button:active { opacity: .55; }
@media (prefers-reduced-motion: no-preference) {
  .top button { transition: transform .14s, opacity .14s; }
  .top button:active { transform: scale(.96); }
}
.hint { text-align: center; padding-bottom: env(safe-area-inset-bottom, 0px); }
.profile { display: grid; grid-template-columns: 5em minmax(0, 1fr); gap: 16px 8px; align-items: baseline; margin: 0 0 8px; }
.profile dt { font-size: var(--mw-font-body); }
.profile dd { text-align: right; font-weight: 500; }
dd { margin: 0; }
.missing { display: grid; justify-items: center; gap: 10px; margin: auto; padding: 12px; }
.missing button { margin-top: 8px; min-width: 132px; }
@media (max-width: 359px), (max-height: 600px) {
  .identity, .content { gap: 4px; }
  .overview .customer-summary { gap: 6px; }
  .clocks { gap: 2px 10px; }
  .clocks > div + div { padding-left: 10px; }
  .appointment .anticon { display: none; }
  .overview > * + *:not(.customer-summary) { margin-top: 8px; padding-top: 8px; }
  .problem { position: relative; }
  .problem h2 { padding-right: 88px; }
  .problem :deep(.folded) { -webkit-line-clamp: 2; }
  .problem :deep(button[aria-expanded="false"]) {
    position: absolute;
    top: -10px;
    right: 0;
    margin: 0;
  }
}
</style>
