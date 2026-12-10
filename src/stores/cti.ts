import { defineStore } from 'pinia';
import { DEFAULT_WORK_TYPE, OUTBOUND_SUB, workTypeOf } from '@/mock/ctiWorkTypes';
import { useCtiFlowStore } from '@/stores/ctiFlow';

// 软电话(CTI) —— 对齐 iFLY-FlowOS-坐席视角.pen · ropW8 双层状态模型（workStatus + callSession）。

export type WorkStatus = 'offline' | 'logged_in' | 'ready' | 'break' | 'busy' | 'acw';
/** 签入通道：SIP 话机 / 浏览器 WebRTC */
export type SignInChannel = 'sip' | 'browser';
/** 签入号码模式：软号单呼 / 手机号双呼 */
export type SignInNumberMode = 'soft' | 'mobile';
/**
 * 就绪子态：坐席当前工作类型 key，取自按班组配置的工作类型字典（mock/ctiWorkTypes.ts）。
 * 外呼不是子态：外呼自动进入忙碌（busy），通话结束后进入 ACW。
 */
export type ReadyMode = string;
export type BreakReason = 'meeting' | 'training' | 'tea' | 'meal';
export type CallStatus = 'dialing' | 'ringing' | 'connected';

export interface CallSession {
  ticketId: string;
  contactLabel: string;
  phone: string;
  outboundNumber: string;
  status: CallStatus;
  startedAt: number;
  connectedAt: number | null;
  /** 坐席麦克风静音（仅影响本端发送，对方仍可说话） */
  muted: boolean;
  /** 保持通话：客户侧听等待音，链路不断（与静音不同） */
  held: boolean;
  /** 当前这次保持开始时刻；接回后置 null */
  holdSince: number | null;
  /** 累计保持时长（毫秒），挂断后可写入联系记录 */
  holdAccumMs: number;
  /** 当前会话的二次按键记录；纯模拟 CTI，不代表已向电话线路发送 DTMF */
  dtmfDigits: string;
}

export const BREAK_LABELS: Record<BreakReason, string> = {
  meeting: '开会中',
  training: '培训中',
  tea: '小休中',
  meal: '用餐中',
};

let phaseTimer: ReturnType<typeof setTimeout> | undefined;
let clock: ReturnType<typeof setInterval> | undefined;

export function maskPhone(num: string): string {
  const n = num.replace(/\s/g, '');
  return n.length >= 7 ? `${n.slice(0, 3)}****${n.slice(-4)}` : n;
}

export function formatCallDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

/** 联系记录 Tab · 外呼卡片摘要（接通展示通话时长，未接通展示振铃时长） */
export function buildCallContactSummary(
  phone: string,
  session: Pick<CallSession, 'status' | 'connectedAt' | 'startedAt' | 'holdAccumMs' | 'held' | 'holdSince'>,
  endedAt: number = Date.now(),
): string {
  const connected = session.status === 'connected' && session.connectedAt != null;
  if (connected) {
    const holdMs = (session.holdAccumMs ?? 0)
      + (session.held && session.holdSince ? endedAt - session.holdSince : 0);
    const holdPart = holdMs > 0 ? ` | 保持: ${formatCallDuration(holdMs)}` : '';
    return `呼叫号码: ${phone} | 状态: 接通 | 时长: ${formatCallDuration(endedAt - session.connectedAt!)}${holdPart}`;
  }
  /* 振铃时长在联系记录一行里按时刻段展示为「振铃」，摘要仅存号码与状态 */
  return `呼叫号码: ${phone} | 状态: 未接通`;
}

/** 签入号码记忆：跨刷新保留，故落 localStorage 而非仅存内存 */
const SIGN_IN_NUMBERS_KEY = 'flowos-cti-signin-numbers';

export type SignInNumbers = { sip: string; mobile: string };

function loadLastSignInNumbers(): SignInNumbers {
  try {
    const raw = localStorage.getItem(SIGN_IN_NUMBERS_KEY);
    if (raw) {
      const v = JSON.parse(raw) as Partial<SignInNumbers>;
      return { sip: v.sip ?? '', mobile: v.mobile ?? '' };
    }
  } catch {
    /* 隐私模式 / storage 被禁时静默回落为空，不影响签入 */
  }
  return { sip: '', mobile: '' };
}

export const useCtiStore = defineStore('cti', {
  state: () => ({
    agentNo: '10041',
    extension: '',
    signInChannel: null as SignInChannel | null,
    signInNumberMode: null as SignInNumberMode | null,
    /**
     * 各签入方式上次用过的号码，按方式分开记。
     * 分开记是因为两者不通用：SIP 填分机、手机回拨填 11 位手机号，
     * 共用一个槽会在切换方式时把上次的号码冲掉。
     */
    lastSignInNumbers: loadLastSignInNumbers(),
    workStatus: 'offline' as WorkStatus,
    workStatusSince: 0,
    readyMode: DEFAULT_WORK_TYPE as ReadyMode,
    /** 验证测试 / 远程协助等可关联工单的子态：切换那一刻激活的工单，之后不随页签改写；不在工单处理页时为空 */
    readyTicketNo: null as string | null,
    breakReason: 'training' as BreakReason,
    workStatusBeforeCall: null as WorkStatus | null,
    callSession: null as CallSession | null,
    now: 0,
  }),
  getters: {
    isSignedIn: (s): boolean => s.workStatus !== 'offline',
    inCall: (s): boolean => s.callSession !== null,
    workButtonsDisabled: (s): boolean => s.workStatus === 'busy',
    dropdownLabel(state): string {
      if (state.workStatus === 'busy') return '忙碌';
      if (state.workStatus === 'ready') {
        const capsule = workTypeOf(state.readyMode)?.capsule ?? '工单处理中';
        return state.readyTicketNo ? `${capsule} · ${state.readyTicketNo}` : capsule;
      }
      if (state.workStatus === 'break') return BREAK_LABELS[state.breakReason];
      if (state.workStatus === 'acw') return 'ACW';
      if (state.workStatus === 'logged_in') return '未准备好';
      return '未准备好';
    },
    callTimerMs(state): number {
      const s = state.callSession;
      if (!s) return 0;
      if (s.status === 'connected' && s.connectedAt) return state.now - s.connectedAt;
      return state.now - s.startedAt;
    },
    /** 当前保持段已持续毫秒（仅 held=true 时有意义） */
    holdTimerMs(state): number {
      const s = state.callSession;
      if (!s?.held || !s.holdSince) return 0;
      return state.now - s.holdSince;
    },
  },
  actions: {
    ensureClock() {
      if (clock) return;
      this.now = Date.now();
      clock = setInterval(() => { this.now = Date.now(); }, 1000);
    },
    touchWorkStatus(status: WorkStatus) {
      this.workStatus = status;
      this.workStatusSince = Date.now();
      this.ensureClock();
      this.logFlow();
    },
    /** 当前状态写入状态流水（同状态同子态同关联单不重复记） */
    logFlow() {
      const s = this.workStatus;
      let sub: string | null = null;
      let ticketNo: string | null = null;
      if (s === 'ready') {
        sub = this.readyMode;
        ticketNo = this.readyTicketNo;
      } else if (s === 'break') sub = this.breakReason;
      else if (s === 'busy') {
        sub = OUTBOUND_SUB;
        ticketNo = this.callSession?.ticketId || null;
      }
      useCtiFlowStore().transition(s, sub, ticketNo);
    },
    signIn() {
      this.touchWorkStatus('logged_in');
    },
    signInWith(payload: {
      extension: string;
      password: string;
      channel: SignInChannel;
      numberMode?: SignInNumberMode | null;
    }) {
      this.extension = payload.extension;
      this.signInChannel = payload.channel;
      this.signInNumberMode = payload.numberMode ?? null;
      // 本次用的号码存进对应槽位，下次打开签入弹窗直接带出来
      if (payload.extension && payload.numberMode) {
        this.lastSignInNumbers = {
          ...this.lastSignInNumbers,
          [payload.numberMode === 'mobile' ? 'mobile' : 'sip']: payload.extension,
        };
        try {
          localStorage.setItem(SIGN_IN_NUMBERS_KEY, JSON.stringify(this.lastSignInNumbers));
        } catch {
          /* 存不下不影响本次签入 */
        }
      }
      this.touchWorkStatus('logged_in');
    },
    signOut(): boolean {
      if (this.inCall) return false;
      this.workStatus = 'offline';
      this.workStatusSince = 0;
      this.signInChannel = null;
      this.signInNumberMode = null;
      this.logFlow();
      return true;
    },
    // mode 不写默认值 —— 默认参数里引用 this 会让 TS 推不出 this 类型（TS2683）
    setReady(mode?: ReadyMode) {
      if (this.workButtonsDisabled) return;
      if (mode && mode !== this.readyMode) this.readyTicketNo = null;
      this.readyMode = mode ?? this.readyMode;
      if (!workTypeOf(this.readyMode)?.linkTicket) this.readyTicketNo = null;
      this.touchWorkStatus('ready');
    },
    /** 切换就绪子态；可关联工单的子态可带一张关联工单（不选传 null） */
    setReadyMode(mode: ReadyMode, ticketNo: string | null = null) {
      if (this.workButtonsDisabled) return;
      this.readyMode = mode;
      this.readyTicketNo = workTypeOf(mode)?.linkTicket ? ticketNo : null;
      if (this.workStatus !== 'ready') this.touchWorkStatus('ready');
      else {
        this.workStatusSince = Date.now();
        this.logFlow();
      }
    },
    setLoggedIn() {
      if (this.workButtonsDisabled) return;
      this.touchWorkStatus('logged_in');
    },
    // 同上：默认值移到函数体内
    setBreak(reason?: BreakReason) {
      if (this.workButtonsDisabled) return;
      this.breakReason = reason ?? this.breakReason;
      this.touchWorkStatus('break');
    },
    clearPhaseTimer() {
      if (phaseTimer) clearTimeout(phaseTimer);
      phaseTimer = undefined;
    },
    schedulePhaseTransitions() {
      this.clearPhaseTimer();
      phaseTimer = setTimeout(() => {
        if (this.callSession?.status === 'dialing') {
          this.callSession.status = 'ringing';
          this.schedulePhaseTransitions();
        } else if (this.callSession?.status === 'ringing') {
          this.callSession.status = 'connected';
          this.callSession.connectedAt = Date.now();
        }
      }, 2000);
    },
    startCall(payload: { ticketId: string; phone: string; contactLabel: string; outboundNumber: string }) {
      const { ticketId, phone, contactLabel, outboundNumber } = payload;
      if (!phone) return false;
      // 外呼可从「准备好」或 ACW 发起；签出、未准备好、小休、通话中均不可外呼。
      if (this.workStatus !== 'ready' && this.workStatus !== 'acw') return false;
      if (this.callSession) return false;

      this.workStatusBeforeCall = this.workStatus;
      this.workStatus = 'busy';
      this.workStatusSince = Date.now();
      this.ensureClock();

      const startedAt = Date.now();
      this.callSession = {
        ticketId,
        contactLabel,
        phone,
        outboundNumber,
        status: 'dialing',
        startedAt,
        connectedAt: null,
        muted: false,
        held: false,
        holdSince: null,
        holdAccumMs: 0,
        dtmfDigits: '',
      };
      this.logFlow();
      this.schedulePhaseTransitions();
      return true;
    },
    /** 模拟当前通话的单个 DTMF 按键，不发起外呼，不改变号码、计时或工作状态。 */
    sendDtmf(digit: string): boolean {
      const s = this.callSession;
      if (!s || s.status !== 'connected' || s.held
        || typeof digit !== 'string' || digit.length !== 1 || !/^[0-9*#]$/.test(digit)) return false;
      s.dtmfDigits = (s.dtmfDigits ?? '') + digit;
      return true;
    },
    cancelCall() {
      if (this.callSession?.status !== 'dialing') return;
      this.endCall(this.workStatusBeforeCall ?? 'ready');
    },
    hangup() {
      if (!this.callSession) return;
      if (this.callSession.status === 'dialing') return;
      this.endCall('acw');
    },
    /** 静音/取消静音 —— 仅接通后可用；与 Hold 不同，对方仍可说话 */
    toggleMute() {
      const s = this.callSession;
      if (s?.status !== 'connected') return;
      this.callSession = { ...s, muted: !s.muted };
    },
    /** 保持 / 接回 —— 客户听等待音，通话链路不断 */
    toggleHold() {
      const s = this.callSession;
      if (s?.status !== 'connected') return;
      if (s.held) {
        const extra = s.holdSince ? Date.now() - s.holdSince : 0;
        this.callSession = {
          ...s,
          held: false,
          holdSince: null,
          holdAccumMs: s.holdAccumMs + extra,
        };
        return;
      }
      this.callSession = { ...s, held: true, holdSince: Date.now() };
    },
    endCall(nextStatus?: WorkStatus) {
      this.clearPhaseTimer();
      this.callSession = null;
      const restore = nextStatus ?? this.workStatusBeforeCall ?? 'ready';
      this.workStatusBeforeCall = null;
      this.touchWorkStatus(restore);
    },
  },
});
