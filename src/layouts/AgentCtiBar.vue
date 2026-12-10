<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { message } from 'ant-design-vue';
import {
  AppstoreOutlined, CoffeeOutlined, CustomerServiceOutlined, DownOutlined,
} from '@ant-design/icons-vue';
import CallSessionBar from '@/components/cti/CallSessionBar.vue';
import CtiAuthIcon from '@/components/cti/CtiAuthIcon.vue';
import DialPadPopover from '@/components/cti/DialPadPopover.vue';
import SignInModal from '@/components/cti/SignInModal.vue';
import { useOutboundCall } from '@/composables/useOutboundCall';
import { useCtiStore, type BreakReason } from '@/stores/cti';
import {
  useCtiFlowStore, workstateGroupOf,
} from '@/stores/ctiFlow';
import { useDispatchStore } from '@/stores/dispatch';
import { useTenantStore } from '@/stores/tenant';
import { useUserStore } from '@/stores/user';
import { syncSignInFromCti } from '@/views/tickets/composables/dispatchUi';
import { DEFAULT_WORK_TYPE, workTypeOf } from '@/mock/ctiWorkTypes';

const OTHER_MENU: { key: 'remote_assist' | Extract<BreakReason, 'training' | 'meeting'>; label: string }[] = [
  { key: 'remote_assist', label: '远程' },
  { key: 'training', label: '培训' },
  { key: 'meeting', label: '开会' },
];

const cti = useCtiStore();
const user = useUserStore();
const tenant = useTenantStore();
const dispatch = useDispatchStore();
const flow = useCtiFlowStore();
const { requestOutboundCall, checkCanCall } = useOutboundCall();

const route = useRoute();
/**
 * 当前激活的工单：工作区页签由路由驱动（stores/workspaceTabs 的页签切换即路由跳转），
 * 故以当前路由为准——处于工单处理页（ticket-operation）时取其单号，否则为空。
 */
const activeTicketNo = computed(() =>
  (route.name === 'ticket-operation' ? String(route.params.ticketNo ?? '') : ''),
);
/** 进行中的流水段定时落盘，刷新后以此收尾 */
const heartbeat = window.setInterval(() => { if (cti.isSignedIn) flow.heartbeat(); }, 30_000);
/** 仅补浏览器边界留痕；CTI本身的状态机与外呼接线仍由cti.ts维护。 */
function captureFlow() {
  const status = cti.workStatus;
  const sub = status === 'ready' ? cti.readyMode : status === 'break' ? cti.breakReason : status === 'busy' ? 'outbound' : null;
  const ticketNo = status === 'ready' ? cti.readyTicketNo : status === 'busy' ? cti.callSession?.ticketId ?? null : null;
  flow.transition(status, sub, ticketNo);
}
const onOffline = () => flow.interrupt('connection_lost');
const onPageHide = () => flow.interrupt('page_exit');
window.addEventListener('offline', onOffline);
window.addEventListener('online', captureFlow);
window.addEventListener('pagehide', onPageHide);
window.addEventListener('pageshow', captureFlow);
watch(
  () => [user.name, user.roleKey, tenant.currentTenantId,
    workstateGroupOf(user.name), dispatch.agentOf(user.name)?.staffNo],
  captureFlow,
  { immediate: true },
);
onBeforeUnmount(() => {
  window.clearInterval(heartbeat);
  window.removeEventListener('offline', onOffline);
  window.removeEventListener('online', captureFlow);
  window.removeEventListener('pagehide', onPageHide);
  window.removeEventListener('pageshow', captureFlow);
  flow.interrupt('page_exit');
});

/**
 * 【1215】话务条状态联动派单坐席状态（11.5）：签入后未点就绪＝未就绪，不被派单、不可领取；点就绪后才派单（就绪即在班）。
 * 以话务条为准：挂载（刷新、重新登录）时即按话务条当前状态回写派单侧，之后跟随变化，两边始终一致（G1）。
 * 点就绪后由派单 store 先看预留给本人的单、再选排队单。
 */
watch(
  () => [user.name, cti.workStatus] as const,
  ([name, s]) => syncSignInFromCti(name, s, cti.workStatusBeforeCall),
  { immediate: true },
);

const readyActive = computed(() => (
  cti.workStatus === 'ready'
  || (cti.workStatus === 'break' && (cti.breakReason === 'training' || cti.breakReason === 'meeting'))
));
const breakActive = computed(() => cti.workStatus === 'break' && cti.breakReason === 'tea');
const disabled = computed(() => cti.workButtonsDisabled);

/**
 * 页头只展示当前状态事实，不参与状态切换。
 * 状态切换仍由前面的就绪、小休和下拉菜单完成，避免把“信息”误看成“按钮”。
 */
const currentStatusLabel = computed(() => {
  if (cti.workStatus === 'busy') {
    if (cti.callSession?.status === 'connected') return '通话中';
    return '拨号中';
  }
  if (cti.workStatus === 'acw') return 'ACW';
  if (cti.workStatus === 'logged_in') return '未准备好';
  if (cti.workStatus === 'ready') return cti.readyMode === 'remote_assist' ? '远程' : '准备好';
  if (cti.workStatus === 'break') {
    if (cti.breakReason === 'tea') return '小休';
    if (cti.breakReason === 'training') return '培训';
    if (cti.breakReason === 'meeting') return '开会';
  }
  return cti.dropdownLabel;
});

function formatStatusDuration(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainSeconds = seconds % 60;
  return [hours, minutes, remainSeconds].map((value) => String(value).padStart(2, '0')).join(':');
}

const currentStatusDurationMs = computed(() => {
  if (cti.workStatus === 'busy') return cti.callTimerMs;
  if (!cti.workStatusSince) return 0;
  return Math.max(0, cti.now - cti.workStatusSince);
});
const currentStatusDuration = computed(() => formatStatusDuration(currentStatusDurationMs.value));

/** 小休额度一期按业务现行 45 分钟展示；后续接配置中心时只替换额度来源。 */
const DAILY_BREAK_LIMIT_MS = 45 * 60_000;
const todayBreakUsedMs = computed(() => {
  const now = cti.now || Date.now();
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const from = dayStart.getTime();
  const to = from + 24 * 60 * 60_000;
  return flow.segments.reduce((total, segment) => {
    if (
      segment.source !== 'prototype_live'
      || segment.who !== user.name
      || segment.status !== 'break'
      || segment.sub !== 'tea'
    ) return total;
    const start = Math.max(segment.start, from);
    const end = Math.min(segment.end ?? now, to, now);
    return total + Math.max(0, end - start);
  }, 0);
});
const breakBalance = computed(() => {
  const balance = DAILY_BREAK_LIMIT_MS - todayBreakUsedMs.value;
  if (balance >= 0) return { text: `余${Math.ceil(balance / 60_000)}分`, exceeded: false };
  return { text: `超${Math.ceil(Math.abs(balance) / 60_000)}分`, exceeded: true };
});

// 签入弹窗 · 拨号盘
const signInOpen = ref(false);
const dialPadOpen = ref(false);
const callBlocked = computed(() => checkCanCall());

function closeDialPad() {
  dialPadOpen.value = false;
}

function onDial(phone: string, outboundNumber: string, contactLabel?: string) {
  requestOutboundCall(
    { phone, contactLabel: contactLabel || phone },
    { outboundNumber, onSuccess: closeDialPad },
  );
}

const dropdownTone = computed(() => {
  if (cti.workStatus === 'busy') return 'busy';
  if (cti.workStatus === 'ready') return 'ready';
  if (cti.workStatus === 'break') return 'break';
  return 'unready';
});

const menuSelectedKeys = computed(() => {
  if (cti.workStatus === 'busy') return ['busy'];
  if (cti.workStatus === 'ready') return [cti.readyMode];
  if (cti.workStatus === 'break') return [cti.breakReason];
  return ['logged_in'];
});

const otherButtonLabel = computed(() => {
  if (cti.workStatus === 'ready' && cti.readyMode === 'remote_assist') return '远程';
  if (cti.workStatus === 'break' && cti.breakReason === 'training') return '培训';
  if (cti.workStatus === 'break' && cti.breakReason === 'meeting') return '开会';
  return '其他';
});

function openSignIn() {
  signInOpen.value = true;
}
function signOut() {
  if (cti.signOut()) message.info('已签出');
  else message.warning('通话进行中，请先挂断');
}
function onMenuClick({ key }: { key: string | number }) {
  const k = String(key);
  if (k === 'busy' || k === 'logged_in') return;
  if (k === 'remote_assist') {
    // 可关联工单的子态：切换那一刻取当前激活的工单（不在工单处理页则不关联）；之后切换页签不改写
    cti.setReadyMode(k, workTypeOf(k)?.linkTicket ? activeTicketNo.value || null : null);
    return;
  }
  if (k === 'meeting' || k === 'training') {
    cti.setBreak(k as BreakReason);
  }
}
</script>

<template>
  <div class="cti-bar" :class="{ 'is-in-call': cti.inCall }">
    <template v-if="!cti.isSignedIn">
      <button class="cti-work-btn cti-work-btn--signin" type="button" @click="openSignIn">
        <span class="cti-work-btn__icon"><CtiAuthIcon kind="sign-in" /></span>
        <span class="cti-work-btn__label">签入</span>
      </button>
      <span class="hint">签入后开始处理工单</span>
      <SignInModal v-model:open="signInOpen" />
    </template>

    <template v-else>
      <div class="actions" :class="{ 'is-covered': cti.inCall }">
        <button
          class="cti-work-btn cti-work-btn--ready"
          type="button"
          :class="{ 'is-active': readyActive, 'is-disabled': disabled }"
          :disabled="disabled"
          @click="cti.setReady(DEFAULT_WORK_TYPE)"
        >
          <span class="cti-work-btn__icon"><CustomerServiceOutlined /></span>
          <span class="cti-work-btn__label">就绪</span>
        </button>

        <button
          class="cti-work-btn cti-work-btn--break"
          type="button"
          :class="{ 'is-active': breakActive, 'is-disabled': disabled }"
          :disabled="disabled"
          @click="cti.setBreak('tea')"
        >
          <span class="cti-work-btn__icon"><CoffeeOutlined /></span>
          <span class="cti-work-btn__label">小休</span>
          <span
            class="cti-work-btn__meta"
            :class="{ 'is-exceeded': breakBalance.exceeded }"
          >· {{ breakBalance.text }}</span>
        </button>

        <a-dropdown :disabled="disabled" placement="bottomLeft" trigger="click">
          <button
            class="status-dd"
            type="button"
            :disabled="disabled"
          >
            <span class="dd-text">{{ otherButtonLabel }}</span>
            <DownOutlined class="dd-arr" />
          </button>
          <template #overlay>
            <a-menu :selected-keys="menuSelectedKeys" @click="onMenuClick">
              <template v-if="disabled">
                <a-menu-item key="busy" disabled>忙碌（外呼通话中）</a-menu-item>
              </template>
              <template v-else>
                <a-menu-item v-for="item in OTHER_MENU" :key="item.key">
                  {{ item.label }}
                </a-menu-item>
              </template>
            </a-menu>
          </template>
        </a-dropdown>

        <button
          class="cti-work-btn cti-work-btn--out"
          type="button"
          :class="{ 'is-disabled': cti.workButtonsDisabled }"
          :disabled="cti.workButtonsDisabled"
          @click="signOut"
        >
          <span class="cti-work-btn__icon"><CtiAuthIcon kind="sign-out" :size="16" /></span>
          <span class="cti-work-btn__label">签出</span>
        </button>

        <DialPadPopover v-model:open="dialPadOpen" placement="bottomRight" @call="onDial">
          <button
            class="cti-work-btn cti-work-btn--call"
            type="button"
            :class="{ 'is-disabled': !!callBlocked, 'is-active': dialPadOpen }"
            aria-label="拨号盘 · 外呼"
            :aria-expanded="dialPadOpen"
          >
            <span class="cti-work-btn__icon"><AppstoreOutlined /></span>
          </button>
        </DialPadPopover>

        <div
          class="current-state"
          :class="dropdownTone"
          :title="`状态：${currentStatusLabel}；已持续 ${currentStatusDuration}`"
        >
          <span class="current-state__prefix">状态：</span>
          <span class="current-state__value">{{ currentStatusLabel }}</span>
          <span class="current-state__dot">·</span>
          <span class="current-state__time">{{ currentStatusDuration }}</span>
        </div>

        <!-- 通话中：仅盖住 CTI 按钮区，不撑满整条 flex 槽 -->
        <div v-if="cti.inCall" class="call-overlay">
          <CallSessionBar variant="overlay" :show-status="false" />
          <div
            class="current-state busy"
            :title="`状态：${currentStatusLabel}；已持续 ${currentStatusDuration}`"
          >
            <span class="current-state__prefix">状态：</span>
            <span class="current-state__value">{{ currentStatusLabel }}</span>
            <span class="current-state__dot">·</span>
            <span class="current-state__time">{{ currentStatusDuration }}</span>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.cti-bar {
  flex: 1; min-width: 0; height: 100%;
  display: flex; align-items: center; gap: 12px;
  padding: 0 8px; overflow: hidden;
  position: relative;
}
.cti-bar.is-in-call {
  overflow: visible;
}

.hint { font-size: 12px; color: #9ca3af; flex: none; white-space: nowrap; }

.actions {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
/* 通话中取消定位，让浮层以整条 .cti-bar 为宽度基准，内容不被按钮区宽度截断 */
.actions.is-covered { visibility: hidden; pointer-events: none; position: static; }

.call-overlay {
  position: absolute;
  inset: 0 8px;
  z-index: 95;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 8px;
  min-width: 0;
  pointer-events: none;
  /* 父级 .actions.is-covered 为 hidden，须显式恢复，否则通话条一并被隐藏 */
  visibility: visible;
}
.call-overlay :deep(.call-bar) {
  pointer-events: auto;
}
.call-overlay .current-state { flex: none; }

/* 横排胶囊：左图标 + 右文案，高度 36px */
.cti-work-btn {
  box-sizing: border-box;
  display: inline-flex;
  flex-direction: row;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 36px;
  padding: 0 12px;
  border-radius: 12px;
  border: 1px solid transparent;
  cursor: pointer;
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  transition: all 0.12s;
  flex: none;
  width: auto;
  min-width: 0;
}
.cti-work-btn__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  line-height: 0;
}
.cti-work-btn__icon :deep(.anticon) { font-size: 16px; display: block; }
.cti-work-btn__label { flex: none; line-height: 1.2; }
.cti-work-btn__meta {
  flex: none;
  padding: 2px 5px;
  border-radius: 8px;
  background: rgba(217, 119, 6, 0.1);
  color: #b45309;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.2;
}
.cti-work-btn__meta.is-exceeded { background: #fee2e2; color: #dc2626; }

.cti-work-btn:disabled,
.cti-work-btn.is-disabled { opacity: 0.55; cursor: not-allowed; }
.cti-work-btn:not(:disabled):not(.is-disabled):hover { filter: brightness(0.97); }

.cti-work-btn--signin {
  border-color: #2563eb;
  background: #eff6ff;
  color: #2563eb;
}
.cti-work-btn--signin:hover { background: #dbeafe; }

.cti-work-btn--ready { border-color: #d1fae5; background: #ecfdf5; color: #059669; }
.cti-work-btn--ready.is-active {
  background: #d1fae5;
  border-color: #10b981;
  box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.12);
}
.cti-work-btn--break { border-color: #fde68a; background: #fffbeb; color: #b45309; }
.cti-work-btn--break.is-active {
  background: #fef3c7;
  border-color: #d97706;
  box-shadow: 0 0 0 2px rgba(217, 119, 6, 0.12);
}
.cti-work-btn--out { border-color: #e2e8f0; background: #f8fafc; color: #64748b; font-weight: 500; }
.cti-work-btn--out:not(:disabled):not(.is-disabled):hover { background: #e2e8f0; }

/* 当前状态为只读信息胶囊：与前面的操作按钮分层，状态与时长保持相邻。 */
.current-state {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 36px;
  min-width: 0;
  max-width: 230px;
  padding: 0 8px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #f8fafc;
  color: #64748b;
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
  flex: none;
  overflow: hidden;
}
.current-state::before {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #94a3b8;
  content: '';
  flex: none;
}
.current-state.ready::before { background: #10b981; }
.current-state.break::before { background: #f59e0b; }
.current-state.busy::before { background: #3b82f6; }
.current-state__prefix { flex: none; color: #94a3b8; }
.current-state__value {
  min-width: 0;
  max-width: 92px;
  overflow: hidden;
  color: #334155;
  font-weight: 600;
  text-overflow: ellipsis;
}
.current-state__dot { flex: none; color: #cbd5e1; }
.current-state__time {
  flex: none;
  width: 58px;
  color: #475569;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum';
}

/* 呼叫（拨号盘）：实心绿动作按钮，区别于浅底状态钮 */
.cti-work-btn--call { width: 36px; padding: 0; border-color: #16a34a; background: #16a34a; color: #fff; box-shadow: 0 1px 3px rgba(22, 163, 74, 0.25); }
.cti-work-btn--call:not(:disabled):not(.is-disabled):hover { background: #15803d; filter: none; }
.cti-work-btn--call.is-active { background: #15803d; }
.cti-work-btn--call .cti-work-btn__icon :deep(.anticon) { font-size: 15px; }

.status-dd {
  display: inline-flex; align-items: center; justify-content: space-between; gap: 8px;
  height: 36px; width: 76px; padding: 0 10px; border-radius: 12px; cursor: pointer; flex: none;
  border: 1px solid #dbe2ea; background: #fff; font-size: 13px; font-weight: 500;
  color: #475569; font-family: inherit; transition: border-color 0.12s, background 0.12s, color 0.12s;
}
.status-dd:not(:disabled):hover { border-color: #cbd5e1; background: #f8fafc; color: #1f2937; }
.status-dd .dd-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--flowos-control-font-size); }
.status-dd[disabled] { opacity: 0.55; cursor: not-allowed; }
.status-dd .dd-arr { font-size: 10px; color: #9ca3af; }

@media (max-width: 1440px) {
  .actions { gap: 6px; }
  .cti-work-btn { gap: 4px; padding-right: 10px; padding-left: 10px; }
  .cti-work-btn__meta { padding-right: 3px; padding-left: 3px; }
  .status-dd { width: 68px; gap: 4px; padding-right: 8px; padding-left: 8px; }
  .current-state {
    min-width: 0;
    max-width: 150px;
    gap: 3px;
    padding-right: 6px;
    padding-left: 6px;
  }
  .current-state__prefix { display: none; }
  .current-state__value { max-width: 60px; }
}
</style>
