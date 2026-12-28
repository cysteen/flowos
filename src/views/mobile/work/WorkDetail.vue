<script setup lang="ts">
import { computed, nextTick, provide, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, type RouteLocationNormalized, useRoute, useRouter } from 'vue-router';
import {
  DownOutlined, PaperClipOutlined, HistoryOutlined, BellOutlined, LinkOutlined,
  LeftOutlined, RightOutlined, PhoneOutlined, MessageOutlined,
} from '@ant-design/icons-vue';
import { isOpenStatus } from '@/stores/riskShared';
import { isProcessTabVisible } from '@/views/tickets/types/operation';
import type { SimpleRecord } from '@/views/tickets/types/operationTabs';
import { isTicketClosed } from '@/views/tickets/types/ticket';
import WorkSmsSheet from './WorkSmsSheet.vue';
import WorkTicketFacts from './WorkTicketFacts.vue';
import { useMobileApprovals } from './mobileApprovals';
import { latestResultsFromTimeline } from '@/views/tickets/utils/ticketOverview';
import { maskPhone, maskText, mobileStatus, useMobileWork, type MobileTicket } from './model';
import { openContactKey, useWorkContacts, type ContactTarget } from './workContacts';
import { relatedAftersale, relatedTickets, visibleTickets } from './workRelations';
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
const visible = computed(() => visibleTickets(work.rows, work));
const fromApproval = computed(() => route.query.from === 'approvals' || route.query.source === 'approvals');
const ticket = computed<MobileTicket | undefined>(() => {
  if (!work.loggedIn) return;
  const no = String(route.params.no);
  if (route.query.from === 'approvals') {
    // 审批中心按当前身份校验来源单，不能回退到按工单号查找。
    return work.hasApproval ? approvals.source(no) : undefined;
  }
  return visible.value.get(no);
});
// 审批中查看的客户资料不传入可办理的工单原件，联系人组件沿用原单身份校验。
const facts = computed(() => fromApproval.value && ticket.value ? { ...ticket.value } : ticket.value);
const related = computed(() => ticket.value ? relatedTickets(ticket.value, visible.value) : []);
const aftersale = computed(() => ticket.value && relatedAftersale(ticket.value));
const relatedCount = computed(() => related.value.length + (aftersale.value ? 1 : 0));
const customer = computed(() => ticket.value && contacts.recipient(ticket.value, 'customer'));
const fromQuery = computed(() => route.query.from === 'query' || route.query.source === 'query');
const fromRelated = computed(() => route.query.from === 'related' || route.query.from === 'transfer');
const group = computed(() => ticket.value?.groupNames?.[0] || work.group);
const editor = ref<InstanceType<typeof WorkProcessForm>>();
const controller = ref<InstanceType<typeof WorkDetailActions>>();
const editable = computed(() => !fromApproval.value && ticket.value && work.canEdit(ticket.value));
const canContact = computed(() => !fromApproval.value && ticket.value && contacts.canContact(ticket.value));
const form = ref<ReturnType<typeof work.processForm>>();
const dirty = computed(() => !!(editable.value && ticket.value && form.value
  && processChanges(work.processForm(ticket.value), form.value).length));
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

async function exitEditor(save: boolean) {
  const target = leaving.value;
  if (!target || !ticket.value || !form.value) return;
  leaving.value = '';
  if (save && !work.saveProcess(ticket.value, form.value)) return;
  if (!save) form.value = work.processForm(ticket.value);
  await nextTick();
  if (target === router.options.history.state.back) router.back();
  else if (router.resolve(target).query.from === 'related') await router.push(target);
  else await router.replace(target);
}

function validateSend() {
  return editor.value?.validateSend() ?? false;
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
  if (!t?.mobileRisk || !isProcessTabVisible('risk', t.type, work.roleKey, t)) return;
  const { report, advice } = t.mobileRisk;
  return {
    stage: report && isOpenStatus(report) ? (report === '待分派' ? '待领取' : report) : '',
    advice: isTicketClosed(t.nodeStatus) ? '' : [...new Set(advice)].join('、'),
  };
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
  if (typeof back === 'string' && (/^\/m\/query\/?(?:[?#]|$)/.test(back)
    || work.hasDesk && /^\/m\/tickets\/?(?:[?#]|$)/.test(back)
    || work.hasApproval && /^\/m\/approvals\/?(?:[?#]|$)/.test(back)
    || fromRelated.value && back.startsWith('/m/tickets/'))) router.back();
  else if (fromApproval.value && work.hasApproval) router.replace('/m/approvals');
  else router.replace(fromQuery.value || !work.hasDesk ? '/m/query' : '/m/tickets');
}

async function openRelated(no: string) {
  if (!related.value.some(link => link.ticket.no === no)) return;
  panel.value = undefined;
  // 先卸载关系面板的返回守卫，再由工单本身处理未保存的表单。
  await nextTick();
  const back = router.options.history.state.back;
  const path = router.resolve({ name: 'm-ticket-detail', params: { no } }).path;
  if (fromRelated.value && typeof back === 'string' && back.split('?')[0] === path) router.back();
  else await router.push({ path, query: { from: 'related', source: fromApproval.value ? 'approvals' : fromQuery.value ? 'query' : undefined } });
}

const dunningCount = computed(() => reminders.value.filter(item => item.kind === 'dunning').length);
const supplementCount = computed(() => reminders.value.length - dunningCount.value);
const unreadCount = computed(() => reminders.value.filter(item => item.unread).length);
const smsTarget = ref<ContactTarget>();
function openContact(target: ContactTarget, channel: 'phone' | 'sms') {
  const t = ticket.value;
  if (!t || !canContact.value) return work.notice('当前工单只可查看');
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
watch([ticket, fromApproval, () => work.roleKey], ([t, readonly]) => {
  form.value = t && !readonly ? work.processForm(t) : undefined;
  leaving.value = '';
  panel.value = undefined;
  smsTarget.value = undefined;
}, { immediate: true });

function adjusted() {
  if (!ticket.value) return goBack();
  form.value = work.processForm(ticket.value);
}
trackSavedAttachments(ticket);

const logs = computed(() => ticket.value && work.rows.includes(ticket.value) ? work.logs(ticket.value.no) : []);
const timeline = computed(() => ticket.value?.eventTimeline ?? []);
const original = computed(() => latestResultsFromTimeline(timeline.value));
const savedForm = computed(() => ticket.value && !editable.value ? work.processForm(ticket.value) : undefined);
const resultMeta = computed(() => {
  const t = ticket.value;
  if (!t || !savedForm.value?.processResult.trim()) return '';
  // 回拨、调剂也会更新工单时间，处理人和时间只取处理记录。
  const saved = logs.value.find(item => item.kind === '处理' && item.resultChanged !== false);
  return (saved ? [saved.by, saved.time] : [original.value.process?.who, original.value.process?.when])
    .filter(Boolean).join(' · ');
});

</script>

<template>
  <div :key="work.roleKey" class="work-detail">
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
          <span class="customer-label mw-key">客户</span>
          <button class="customer" type="button" aria-haspopup="dialog" @click="panel = '客户全景'">
            <span class="mw-customer">{{ customer?.name || '未填写' }}</span>
            <span v-if="customerBadge" class="tag" :class="{ vip: ticket.vip }">{{ maskText(customerBadge) }}</span>
          </button>
          <span class="phone mw-value">{{ customer?.phone }}</span>
          <div v-if="canContact && customer?.phone !== '—'" class="contact-actions" role="group" aria-label="联系客户">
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
          <span v-if="fromApproval" class="meta">审批来源工单 · 仅供查看</span>
          <span v-else-if="work.roleKey === 'complaint-handler' && ticket.type === '投诉' && ticket.controlledBy !== work.name" class="meta">未管控，仅可查看工单内容</span>
          <WorkTicketFacts v-if="facts" :key="String(fromApproval)" :ticket="facts" />
          <div class="clocks" aria-label="工单时限">
            <div v-for="clock in clocks" :key="clock.label">
              <span class="mw-key">{{ clock.label }}</span>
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
          <nav v-if="reminders.length || relatedCount" class="customer-summary" aria-label="催补与关联">
            <button v-if="reminders.length" class="mw-secondary" type="button" aria-haspopup="dialog" @click="panel = '催办与补充'">
              <BellOutlined class="summary-icon" aria-hidden="true" />
              <span class="summary-counts">
                <span v-if="dunningCount">催办 {{ dunningCount }}</span>
                <span v-if="supplementCount">补充 {{ supplementCount }}</span>
                <span v-if="unreadCount" class="unread">{{ unreadCount }} 未读</span>
              </span>
              <RightOutlined class="summary-arrow" aria-hidden="true" />
            </button>
            <button v-if="relatedCount" class="mw-secondary" type="button" aria-haspopup="dialog" @click="panel = '关联工单'">
              <LinkOutlined class="summary-icon" aria-hidden="true" />
              <span>关联工单 {{ relatedCount }}</span>
              <RightOutlined class="summary-arrow" aria-hidden="true" />
            </button>
          </nav>
          <section v-if="original.tech" class="content">
            <div class="headline">
              <h2 class="mw-section-title">技术支持处理结果</h2>
              <span class="mw-meta-value">{{ maskText(original.tech.who) }} · {{ original.tech.when }}</span>
            </div>
            <WorkDetailText :text="original.tech.text" />
          </section>
          <div v-if="risk?.stage || risk?.advice" class="reminders">
            <div v-if="risk?.stage" class="reminder">
              <span class="mw-key">风险报备</span>
              <span class="report">{{ risk.stage }}</span>
            </div>
            <div v-if="risk?.advice" class="reminder">
              <span class="mw-key">协同建议</span>
              <span class="advice">{{ maskText(risk.advice) }}</span>
            </div>
          </div>
          <section class="inline-process" aria-label="工单处理">
            <WorkProcessForm v-if="editable && form" ref="editor" v-model="form" :ticket="ticket" />
            <WorkProcessForm v-else-if="savedForm" readonly :model-value="savedForm" :ticket="ticket" :result-meta="resultMeta" />
          </section>
        </div>
      </main>

      <WorkClaim v-if="!fromApproval" :ticket="ticket" @claimed="form = work.processForm(ticket)" />
      <WorkDetailActions v-if="form && !fromApproval" ref="controller" :ticket="ticket" :group="group" :form="form"
        @adjusted="adjusted" :validate-send="validateSend" />
      <WorkSmsSheet v-if="smsTarget && canContact" :ticket="ticket" :target="smsTarget" @close="smsTarget = undefined" />
      <WorkSheet v-if="leaving" title="退出填写？" @close="leaving = ''">
        <div class="leave-actions">
          <p>本次修改尚未保存，是否保存后退出？</p>
          <button type="button" class="mw-primary" @click="leaving = ''">继续编辑</button>
          <button type="button" class="mw-secondary" @click="exitEditor(true)">保存后退出</button>
          <button type="button" class="discard" @click="exitEditor(false)">放弃本次修改</button>
        </div>
      </WorkSheet>

      <WorkSheet v-if="panel" :title="panel" @close="panel = undefined">
        <p v-if="panel === '工单标题'" class="full-subject">{{ maskText(ticket.title) }}</p>
        <section v-else-if="panel === '催办与补充'" aria-label="催办与补充">
          <WorkCustomerEvent v-for="item in reminders" :key="item.kind + '-' + item.record?.id"
            :kind="item.kind" :record="item.record" :unread="item.unread" :contacted="item.contacted"
            :can-acknowledge="!fromApproval && work.canHandle(ticket)" @acknowledge="!fromApproval && work.acknowledge(ticket, item.kind, item.record?.id)" />
        </section>
        <nav v-else-if="panel === '关联工单'" aria-label="关联工单">
          <button v-for="link in related" :key="link.ticket.no" type="button" class="related-row" @click="openRelated(link.ticket.no)">
            <span class="related-info">
              <span class="meta">{{ link.label }} · {{ link.ticket.type }} · {{ mobileStatus(link.ticket) }}</span>
              <strong>{{ maskText(link.ticket.title) }}</strong>
              <span class="mw-meta-value">{{ link.ticket.no }}</span>
            </span>
            <RightOutlined aria-hidden="true" />
          </button>
          <button v-if="aftersale" type="button" class="related-row"
            @click="work.notice('移动端暂不支持查看售后工单，请前往 PC 端查看。')">
            <span class="related-info">
              <span class="meta">关联售后<template v-if="aftersale.status"> · {{ aftersale.status }}</template></span>
              <strong>{{ maskText(aftersale.title) }}</strong>
              <span class="mw-meta-value">{{ aftersale.no }}</span>
            </span>
            <RightOutlined aria-hidden="true" />
          </button>
        </nav>
        <nav v-else-if="panel === '查看更多'" class="mw-action-grid more-info" aria-label="更多工单信息">
          <button type="button" @click="panel = '附件历史'"><PaperClipOutlined aria-hidden="true" />附件历史</button>
          <button type="button" @click="panel = '处理履历'"><HistoryOutlined />处理履历</button>
        </nav>
        <WorkAttachmentHistory v-else-if="panel === '附件历史'" :key="ticket.no" :ticket="ticket" :readonly="fromApproval" />
        <dl v-else-if="panel === '客户全景'" class="profile">
          <dt class="mw-key">客户</dt>
          <dd><span class="mw-customer">{{ maskText(ticket.customer) }}</span> <span v-if="ticket.vip" class="tag">VIP</span></dd>
          <dt class="mw-key">客户性别</dt><dd class="mw-value">{{ ticket.customerGender || '—' }}</dd>
          <template v-if="ticket.customerTypes?.length">
            <dt class="mw-key">客户类型</dt><dd class="mw-value">{{ maskText(ticket.customerTypes.join('、')) }}</dd>
          </template>
          <dt class="mw-key">联系电话</dt><dd class="mw-value">{{ maskPhone(ticket.customerPhone) }}</dd>
          <template v-if="ticket.customerTags?.length">
            <dt class="mw-key">客户标签</dt><dd class="mw-value">{{ maskText(ticket.customerTags.join('、')) }}</dd>
          </template>
          <template v-if="ticket.customerRegion">
            <dt class="mw-key">所在地区</dt><dd class="mw-value">{{ maskText(ticket.customerRegion) }}</dd>
          </template>
          <template v-if="ticket.customerAddress">
            <dt class="mw-key">详细地址</dt><dd class="mw-value">{{ maskText(ticket.customerAddress) }}</dd>
          </template>
          <dt class="mw-key">服务渠道</dt><dd class="mw-value">{{ ticket.channel }}</dd>
          <dt class="mw-key">产品</dt><dd class="mw-value">{{ maskText(ticket.product) || '未填写' }}</dd>
          <template v-if="ticket.productCategory && ticket.productCategory !== ticket.product">
            <dt class="mw-key">产品分类</dt><dd class="mw-value">{{ maskText(ticket.productCategory) }}</dd>
          </template>
          <template v-if="ticket.sn">
            <dt class="mw-key">设备 SN</dt><dd class="mw-value">{{ ticket.sn }}</dd>
          </template>
        </dl>
        <WorkHistory v-else-if="panel === '处理履历'" :ticket="ticket" :related="related.map(item => item.ticket.no)" @open="openRelated" />
      </WorkSheet>
    </template>

    <div v-else class="missing">
      <h2>无法查看这张工单</h2>
      <span class="meta">工单不存在或当前角色无查看权限</span>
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
  font-weight: 400;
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
.top :deep(.copy-number .anticon) { color: #8494ac; }
.top > button { display: grid; place-items: center; width: 44px; height: 44px; color: inherit; }
.top > button .anticon { font-size: 18px; }
h1, h2 { margin: 0; font-weight: 600; }
strong, b { font-weight: inherit; }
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
.headline, .clocks, .clocks > div, .reminder {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.headline { justify-content: space-between; gap: 4px 8px; }
.meta, .tag { color: var(--mw-muted); font-size: var(--mw-font-meta); line-height: 18px; }
.tag { max-width: 100%; background: var(--mw-bg); padding: 1px 7px; border-radius: 5px; }
.identity {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 4px;
  padding-bottom: 10px;
}
.title-line, .contact-line {
  display: flex; grid-column: 1 / -1; min-width: 0; padding-left: 16px;
  align-items: center;
}
.title-line { gap: 8px; }
.title-line :deep(.ticket-marks) { flex: none; max-width: 60%; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; gap: 3px; }
.title-line :deep(.mark) { min-height: 19px; padding-inline: 3px; border-radius: 4px; }
.subject { flex: 1; min-width: 44px; font-size: var(--mw-font-title); line-height: 24px; color: #101e34; }
.subject button, .customer .mw-customer, .customer .tag {
  display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
}
.subject button { width: 100%; min-height: 44px; text-align: left; }
.full-subject { line-height: 1.65; font-size: var(--mw-font-title); font-weight: 600; }
.contact-line { min-height: 44px; gap: var(--mw-kv-gap); }
.customer-label { flex: none; white-space: nowrap; }
.customer { display: flex; align-items: center; min-height: 44px; gap: 4px; min-width: 44px; }
.customer .mw-customer { min-width: 0; }
.customer .mw-customer:has(+ .tag) { flex: none; max-width: calc(100% - 26px); }
.customer .tag { min-width: 0; max-width: 80px; padding: 0 3px; color: #5e708b; background: #f1f4f8; }
.phone { flex: none; white-space: nowrap; }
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
.work-detail :deep(.contact-actions button) { position: relative; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 16px; }
.work-detail :deep(.contact-actions .anticon) { font-size: 18px; }
@container (max-width: 343px) {
  .contact-line:has(.contact-actions) .customer .tag:not(.vip) { display: none; }
  .contact-line:has(.contact-actions) .customer .mw-customer:not(:has(+ .vip)) { max-width: 100%; }
}
.clocks {
  gap: 2px var(--mw-pair-gap);
  padding-top: 2px;
  min-height: 44px;
  margin-block: -6px -8px;
}
.clocks > div { align-items: baseline; gap: 2px var(--mw-kv-gap); max-width: 100%; font-size: var(--mw-font-meta); }
.clocks > div + div { position: relative; }
.clocks > div + div::before {
  content: '';
  position: absolute;
  inset: 0 auto 0 calc(var(--mw-pair-gap) / -2);
  border-left: 1px solid var(--mw-line);
}
.clocks strong { word-break: keep-all; }
.related-row { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 44px; padding: 10px 0; text-align: left; }
.related-info { display: grid; flex: 1; min-width: 0; gap: 4px; overflow-wrap: anywhere; }
.related-info strong { font-size: var(--mw-font-title); font-weight: 600; }
.related-row + .related-row { border-top: 1px solid var(--mw-line); }
.related-row .anticon { font-size: 14px; color: var(--mw-muted); }
.content { display: flex; flex-direction: column; gap: 7px; scroll-margin-top: 10px; }
.more-info { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.overview > * + * { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--mw-line); }
.reminders { display: grid; gap: 4px; }
.reminder { gap: 2px var(--mw-kv-gap); }
.overview .customer-summary {
  display: flex; gap: 8px;
  padding: 0; margin-top: 8px; border-top: 0;
}
.customer-summary button {
  flex: 1 1 auto; gap: 5px; padding: 4px 8px;
  color: #165fca; font-size: var(--mw-font-compact); line-height: 18px; text-align: left;
  font-variant-numeric: tabular-nums;
}
/* 双入口时给关联工单留出完整标签，催补按计数项换行。 */
.customer-summary button + button { flex-shrink: 0; max-width: 45%; }
.summary-icon { flex: none; font-size: 16px; color: var(--mw-blue); }
.summary-arrow { flex: none; margin-left: auto; font-size: 11px; }
.summary-counts { display: flex; flex-wrap: wrap; align-items: center; min-width: 0; gap: 1px var(--mw-kv-gap); }
.summary-counts > span { flex: none; max-width: 100%; }
.customer-summary .unread {
  padding-inline: 4px; border-radius: 5px; background: #fff0f1;
  color: #c5303f; font-size: var(--mw-font-meta); line-height: 17px;
}
.overview .customer-summary + * { margin-top: 0; border-top: 0; }
.reminder .report { color: #c2410c; font-size: var(--mw-font-meta); }
.reminder .advice { color: #4338ca; font-size: var(--mw-font-body); }
.view-more { display: flex; align-items: center; gap: 4px; min-height: 44px; margin-left: auto; color: var(--mw-blue); font-size: var(--mw-font-compact); }
.clocks .view-more .anticon { font-size: 11px; color: inherit; }
.leave-actions { display: grid; gap: 10px; }
.leave-actions p { margin-bottom: 6px; color: #475569; }
.leave-actions .discard { min-height: 44px; color: #dc2626; font-size: var(--mw-font-body); font-weight: 500; }
.top button:active { opacity: .55; }
@media (prefers-reduced-motion: no-preference) {
  .top button { transition: transform .14s, opacity .14s; }
  .top button:active { transform: scale(.96); }
}
.hint { text-align: center; padding-bottom: env(safe-area-inset-bottom, 0px); }
.profile {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: var(--mw-pair-gap) var(--mw-kv-gap);
  align-items: baseline;
  margin: 0 0 8px;
}
.profile dd { min-width: 0; margin: 0; overflow-wrap: anywhere; }
.missing { display: grid; justify-items: center; gap: 10px; margin: auto; padding: 12px; }
.missing button { margin-top: 8px; min-width: 132px; }
@media (max-width: 359px) {
  .summary-counts { column-gap: 4px; }
  .customer-summary .unread { padding-inline: 3px; }
}
@media (max-width: 359px), (max-height: 600px) {
  .identity, .content { gap: 4px; }
  .overview .customer-summary { gap: 6px; }
  .customer-summary button { gap: 4px; padding-inline: 6px; }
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
