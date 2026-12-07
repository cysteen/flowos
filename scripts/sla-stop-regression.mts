import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  closePausedSlaState,
  closeSlaClockStates,
  completeSlaPauseCompensation,
  createSlaPauseCompensationScheduler,
  createSlaPauseCompensation,
  executeSlaPauseCompensationGuard,
  failSlaPauseCompensation,
  freezeSlaClockAtEvent,
  markSlaEventProcessed,
  parseSlaBusinessEventAt,
  planSlaSceneTransition,
  recordSlaAnomaly,
  selectSlaClockClosures,
  stableSlaEventId,
  type ClosableSlaLedger,
  type SlaStateAnomaly,
} from '../src/stores/slaLedgerState.ts';

async function source(path: string): Promise<string> {
  return readFile(new URL(path, import.meta.url), 'utf8');
}

const [
  config, ledgerSource, slaBar, operation, ticketType, homeOverview, opActions, notificationEngine, mainSource,
  approvalSource, approvalView, dictView, ticketSeeds, teamBoard, flashStore, flashSeeds, slaEngine,
  createWorkSubmission,
] = await Promise.all([
  source('../src/config/slaTimingAdjustments.ts'),
  source('../src/stores/slaLedger.ts'),
  source('../src/views/tickets/components/operation/OpSlaBar.vue'),
  source('../src/views/tickets/composables/useTicketOperation.ts'),
  source('../src/views/tickets/types/ticket.ts'),
  source('../src/mock/homeOverview.ts'),
  source('../src/views/tickets/composables/opActions.ts'),
  source('../src/notifications/notificationEngine.ts'),
  source('../src/main.ts'),
  source('../src/mock/approvalCenter.ts'),
  source('../src/views/admin/ApprovalCenterView.vue'),
  source('../src/views/admin/DictManageView.vue'),
  source('../src/mock/tickets.ts'),
  source('../src/mock/teamBoard.ts'),
  source('../src/stores/flash.ts'),
  source('../src/mock/flash/seedTickets.ts'),
  source('../src/views/admin/SlaEngineView.vue'),
  source('../src/views/tickets/composables/createWorkSubmission.ts'),
]);

let passed = 0;
function test(name: string, run: () => void): void {
  run();
  passed += 1;
  console.log(`  ok ${passed} - ${name}`);
}

const startedAt = Date.parse('2026-12-02T09:00:00+08:00');
const closedAt = Date.parse('2026-12-02T11:30:00+08:00');
const ledger: ClosableSlaLedger = {
  holds: [{ startedAt, scene: 'hold' }],
  clocks: [
    {
      phase: 'paused', remainingAtAnchorMs: 30 * 60_000, totalPausedMs: 10 * 60_000,
      frozenAt: startedAt, frozenRemainingMs: 30 * 60_000, frozenDueAt: closedAt + 30 * 60_000,
    },
    {
      phase: 'paused', remainingAtAnchorMs: -5 * 60_000, totalPausedMs: 0,
      frozenAt: startedAt, frozenRemainingMs: -5 * 60_000, frozenDueAt: startedAt - 5 * 60_000,
    },
    {
      phase: 'stopped', remainingAtAnchorMs: 5 * 60_000, totalPausedMs: 0,
      closedAt: startedAt - 60_000, stopOutcome: 'met',
    },
  ],
};

test('暂停期间关单直接关闭全部活跃时钟', () => {
  assert.equal(closePausedSlaState(ledger, closedAt), 2);
  assert.deepEqual(ledger.clocks.map((clock) => clock.phase), ['stopped', 'stopped', 'stopped']);
});

test('关单以成功时间结束暂停段且不进入恢复态', () => {
  assert.equal(ledger.holds[0].endedAt, closedAt);
  assert.equal(ledger.holds[0].resumeCause, 'ticket-closed');
  assert.equal(ledger.clocks.some((clock) => clock.phase === 'running' || clock.phase === 'paused'), false);
});

test('暂停时长累计但不消耗冻结剩余时间', () => {
  const pausedMs = closedAt - startedAt;
  assert.equal(ledger.clocks[0].remainingAtAnchorMs, 30 * 60_000);
  assert.equal(ledger.clocks[0].totalPausedMs, 10 * 60_000 + pausedMs);
  assert.equal(ledger.clocks[1].remainingAtAnchorMs, -5 * 60_000);
  assert.equal(ledger.clocks[1].totalPausedMs, pausedMs);
});

test('暂停前已超时事实保留', () => {
  assert.equal(ledger.clocks[0].stopOutcome, 'met');
  assert.equal(ledger.clocks[1].stopOutcome, 'breached');
  assert.equal(ledger.clocks[0].closedAt, closedAt);
  assert.equal(ledger.clocks[1].closedAt, closedAt);
});

test('已关闭时钟不被重复改写', () => {
  assert.equal(ledger.clocks[2].closedAt, startedAt - 60_000);
  assert.equal(ledger.clocks[2].totalPausedMs, 0);
  assert.equal(closePausedSlaState(ledger, closedAt + 60_000), 0);
});

test('当前暂停场景关单规划为直接关闭', () => {
  assert.deepEqual(planSlaSceneTransition({
    currentScene: 'hold', previousScene: 'hold', nextStatusTerminal: true, currentSceneEnabled: true,
  }), { action: 'close' });
});

test('错误场景退出不会恢复当前暂停', () => {
  const transition = planSlaSceneTransition({
    currentScene: 'product-rd', previousScene: 'hold', nextStatusTerminal: false, currentSceneEnabled: true,
  });
  assert.equal(transition.action, 'invalid');
});

test('暂停场景直接切换被判为无效事件', () => {
  const transition = planSlaSceneTransition({
    currentScene: 'hold', previousScene: 'hold', nextScene: 'tech-support', nextStatusTerminal: false, currentSceneEnabled: true,
  });
  assert.equal(transition.action, 'invalid');
});

test('重复进入当前暂停场景不改变状态', () => {
  assert.deepEqual(planSlaSceneTransition({
    currentScene: 'hold', nextScene: 'hold', nextStatusTerminal: false, currentSceneEnabled: true,
  }), { action: 'none' });
});

test('正常退出当前场景才允许恢复', () => {
  assert.deepEqual(planSlaSceneTransition({
    currentScene: 'hold', previousScene: 'hold', nextStatusTerminal: false, currentSceneEnabled: true,
  }), { action: 'resume' });
});

test('事件幂等键来自业务事件而非临时时间', () => {
  assert.equal(stableSlaEventId('T-1', '已挂起', '处理中', 'approval-1001'), 'T-1:event:approval-1001');
});

test('相同事件只标记处理一次', () => {
  const processed: string[] = [];
  assert.equal(markSlaEventProcessed(processed, 'event-1'), true);
  assert.equal(markSlaEventProcessed(processed, 'event-1'), false);
  assert.deepEqual(processed, ['event-1']);
});

test('无效事件记录异常且同一事件不重复记录', () => {
  const anomalies: SlaStateAnomaly[] = [];
  assert.equal(recordSlaAnomaly(anomalies, 'event-2', closedAt, '已挂起', '处理中', '错误场景退出'), true);
  assert.equal(recordSlaAnomaly(anomalies, 'event-2', closedAt + 1000, '已挂起', '处理中', '错误场景退出'), false);
  assert.equal(anomalies.length, 1);
});

const compensationEventAt = Date.parse('2026-12-02T13:00:00+08:00');
const compensation = createSlaPauseCompensation({
  eventId: 'T-2:event:approval-2001',
  ticketNo: 'T-2',
  scene: 'product-rd',
  previousStatus: '处理中',
  nextStatus: '已升级产研',
  eventAt: compensationEventAt,
  error: 'SLA日历计算失败',
  now: compensationEventAt + 10_000,
});

test('暂停失败持久保留唯一事件ID和原事件时间', () => {
  assert.equal(compensation.eventId, 'T-2:event:approval-2001');
  assert.equal(compensation.eventAt, compensationEventAt);
  assert.equal(compensation.status, 'pending');
  assert.equal(compensation.attempts, 0);
});

test('补偿重试按退避周期推进且不改原事件时间', () => {
  failSlaPauseCompensation(compensation, '第一次补偿失败', compensationEventAt + 20_000);
  assert.equal(compensation.status, 'retry');
  assert.equal(compensation.attempts, 1);
  assert.equal(compensation.nextRetryAt, compensationEventAt + 80_000);
  assert.equal(compensation.eventAt, compensationEventAt);
});

test('长期失败保留技术异常', () => {
  for (let attempt = compensation.attempts; attempt < 5; attempt += 1) {
    failSlaPauseCompensation(compensation, `第${attempt + 1}次补偿失败`, compensationEventAt + attempt * 60_000);
  }
  assert.equal(compensation.status, 'technical-exception');
  assert.equal(compensation.attempts, 5);
  assert.equal(compensation.nextRetryAt, Number.MAX_SAFE_INTEGER);
  assert.match(compensation.lastError ?? '', /补偿失败/);
});

test('人工重试成功后补偿状态完成', () => {
  completeSlaPauseCompensation(compensation, closedAt);
  assert.equal(compensation.status, 'completed');
  assert.equal(compensation.completedAt, closedAt);
  assert.equal(compensation.lastError, undefined);
});

test('补偿按原业务事件时间冻结时钟', () => {
  const clock = { phase: 'running' as const, remainingAtAnchorMs: 60 * 60_000, totalPausedMs: 0 };
  freezeSlaClockAtEvent(clock, compensationEventAt, 45 * 60_000, compensationEventAt + 45 * 60_000);
  assert.equal(clock.phase, 'paused');
  assert.equal(clock.frozenAt, compensationEventAt);
  assert.equal(clock.frozenRemainingMs, 45 * 60_000);
});

test('正常首次响应只关闭首响钟并保留整单解决钟', () => {
  const normalLedger: ClosableSlaLedger = {
    holds: [],
    clocks: [
      { kind: 'first', phase: 'running', remainingAtAnchorMs: 10_000, totalPausedMs: 0 },
      { kind: 'whole', phase: 'running', remainingAtAnchorMs: 20_000, totalPausedMs: 0 },
    ],
  };
  assert.equal(closeSlaClockStates(normalLedger, [{ clock: normalLedger.clocks[0], outcome: 'met' }], closedAt), 1);
  assert.equal(normalLedger.clocks[0].phase, 'stopped');
  assert.equal(normalLedger.clocks[0].closedAt, closedAt);
  assert.equal(normalLedger.clocks[1].phase, 'running');
});

test('同 kind 多只首响时钟一次全部关停且不误关节点钟', () => {
  const multiClockLedger: ClosableSlaLedger = {
    holds: [],
    clocks: [
      { kind: 'first', phase: 'running', remainingAtAnchorMs: 10_000, totalPausedMs: 0 },
      { kind: 'first', phase: 'paused', remainingAtAnchorMs: -1_000, frozenRemainingMs: -1_000, frozenAt: startedAt, totalPausedMs: 0 },
      { kind: 'node', phase: 'running', remainingAtAnchorMs: 20_000, totalPausedMs: 0 },
    ],
  };
  const firstClosures = selectSlaClockClosures(multiClockLedger.clocks, [{ kind: 'first', outcome: 'met' }]);
  assert.equal(firstClosures.length, 2);
  assert.equal(closeSlaClockStates(multiClockLedger, firstClosures, closedAt), 2);
  assert.deepEqual(multiClockLedger.clocks.map((clock) => clock.phase), ['stopped', 'stopped', 'running']);
  assert.equal(multiClockLedger.clocks[1].stopOutcome, 'breached');
});

test('终态关闭所有种类的活跃时钟并保留已停时钟', () => {
  const terminalLedger: ClosableSlaLedger = {
    holds: [{ startedAt, scene: 'hold' }],
    clocks: [
      { kind: 'first', phase: 'paused', remainingAtAnchorMs: 10_000, frozenRemainingMs: 10_000, frozenAt: startedAt, totalPausedMs: 0 },
      { kind: 'whole', phase: 'paused', remainingAtAnchorMs: -2_000, frozenRemainingMs: -2_000, frozenAt: startedAt, totalPausedMs: 0 },
      { kind: 'node', phase: 'paused', remainingAtAnchorMs: 30_000, frozenRemainingMs: 30_000, frozenAt: startedAt, totalPausedMs: 0 },
      { kind: 'node', phase: 'stopped', remainingAtAnchorMs: 40_000, totalPausedMs: 0, closedAt: startedAt },
    ],
  };
  assert.equal(closePausedSlaState(terminalLedger, closedAt), 3);
  assert.deepEqual(terminalLedger.clocks.map((clock) => clock.phase), ['stopped', 'stopped', 'stopped', 'stopped']);
  assert.equal(terminalLedger.clocks[3].closedAt, startedAt);
});

test('过期补偿不调用暂停动作且不会创建 hold', () => {
  const holds: Array<{ scene: string }> = [];
  let pauseCalls = 0;
  const result = executeSlaPauseCompensationGuard({
    ticketRegistered: true,
    recordScene: 'product-rd',
    currentScene: undefined,
    currentStatusTerminal: false,
  }, {
    pause: () => { pauseCalls += 1; holds.push({ scene: 'product-rd' }); return 'paused'; },
    closeTerminal: () => 'closed',
  });
  assert.equal(result.disposition, 'scene-exited');
  assert.equal(pauseCalls, 0);
  assert.deepEqual(holds, []);
});

test('终态补偿只调用关钟动作且绝不补暂停', () => {
  let pauseCalls = 0;
  let closeCalls = 0;
  const result = executeSlaPauseCompensationGuard({
    ticketRegistered: true,
    recordScene: 'after-sales',
    currentScene: undefined,
    currentStatusTerminal: true,
  }, {
    pause: () => { pauseCalls += 1; return 'paused'; },
    closeTerminal: () => { closeCalls += 1; return 'closed'; },
  });
  assert.equal(result.disposition, 'ticket-terminal');
  assert.equal(pauseCalls, 0);
  assert.equal(closeCalls, 1);
});

test('业务履历时间优先于 watcher 执行时间', () => {
  const fallback = Date.parse('2026-12-02T18:00:00+08:00');
  assert.equal(parseSlaBusinessEventAt('2026-12-02 15:24:30', fallback), Date.parse('2026-12-02T15:24:30+08:00'));
  assert.equal(parseSlaBusinessEventAt('今天 16:10:05', fallback), Date.parse('2026-12-02T16:10:05+08:00'));
  assert.equal(parseSlaBusinessEventAt('无法解析', fallback), fallback);
});

test('非法日期、越界时间和无年份日期均回落显式 fallback', () => {
  const fallback = Date.parse('2026-12-02T18:00:00+08:00');
  for (const value of [
    '2026-02-31 10:00:00',
    '2026-12-02 25:00:00',
    '今天 25:00:00',
    '12-01 10:00:00',
    '2026-12-01T10:00:00+24:00',
  ]) assert.equal(parseSlaBusinessEventAt(value, fallback), fallback, value);
  assert.equal(parseSlaBusinessEventAt('2026-12-01T10:00:00+08:00', fallback), Date.parse('2026-12-01T10:00:00+08:00'));
});

test('补偿调度器按最近到期时间自动触发并重排', () => {
  let fakeNow = 1_000;
  let dueAt: number | undefined = 1_500;
  let scheduled: (() => void) | undefined;
  let delay = -1;
  const scans: number[] = [];
  const scheduler = createSlaPauseCompensationScheduler({
    now: () => fakeNow,
    nextDueAt: () => dueAt,
    scan: (now) => {
      scans.push(now);
      dueAt = 2_500;
    },
    setTimer: (run, ms) => { scheduled = run; delay = ms; return 1; },
    clearTimer: () => undefined,
  });
  scheduler.start();
  assert.equal(delay, 500);
  fakeNow = 1_500;
  scheduled?.();
  assert.deepEqual(scans, [1_500]);
  assert.equal(delay, 1_000);
  scheduler.dispose();
});

test('旧四场景字典仅用于兼容历史记录', () => {
  for (const [value, label, status] of [
    ['hold', '工单挂起', '已挂起'],
    ['product-rd', '升级产研', '已升级产研'],
    ['tech-support', '升级技术支持', '已升级技术支持'],
    ['after-sales', '转售后', '已转出'],
  ]) {
    assert.match(config, new RegExp(`value: '${value}'[\\s\\S]*label: '${label}'[\\s\\S]*statuses: \\['${status}'\\]`));
  }
  assert.match(config, /export const SLA_PAUSE_SCENES = LEGACY_SLA_PAUSE_SCENES\.filter\(scene => scene\.value === 'after-sales'\)/);
  assert.match(config, /function isPauseScene[\s\S]*SLA_PAUSE_SCENES\.some/);
});

test('新配置与当前状态映射只允许转售后暂停', () => {
  assert.match(config, /export const DEFAULT_SLA_PAUSE_SCENES[\s\S]*SLA_PAUSE_SCENES\.map/);
  assert.match(config, /export function slaPauseSceneForStatus[\s\S]*SLA_PAUSE_SCENES\.find/);
  assert.doesNotMatch(config, /export const DEFAULT_SLA_PAUSE_SCENES[^\n]*LEGACY_SLA_PAUSE_SCENES/);
});

test('挂起审批与当前演示数据均保持 SLA 继续计时', () => {
  assert.doesNotMatch(opActions, /SLA 账本初始化失败，请重试挂起申请/);
  assert.match(opActions, /申请、审批及挂起期间 SLA 均继续计时/);
  assert.doesNotMatch(opActions, /resumeResult\.code === 'already-running'[\s\S]{0,180}return/);
  assert.match(opActions, /resumeTicketSla[\s\S]*detail\.status = '处理中'/);
  assert.doesNotMatch(approvalSource, /reconcileTicketSlaScene/);
  assert.match(approvalView, /挂起期间 SLA 继续计时/);
  assert.match(dictView, /label: '已挂起'[\s\S]{0,180}remark: 'SLA继续计时'/);
  assert.doesNotMatch(ticketSeeds, /工单进入工单挂起，暂停 SLA/);
  assert.match(ticketSeeds, /挂起审批通过[\s\S]{0,180}SLA 继续计时/);
  assert.match(teamBoard, /挂起 SLA 继续计时/);
});

test('普通单与刷机单统一按转售后配置暂停和恢复', () => {
  assert.match(opActions, /case '转售后'[\s\S]*detail\.status = '已转出'/);
  assert.match(createWorkSubmission, /commitCreation[\s\S]*reconcileTicketSlaScene\([\s\S]*origin\.nodeStatus/);
  assert.match(ticketSeeds, /id: 't33'[\s\S]{0,500}nodeStatus: '已转出'[\s\S]{0,160}slaText: '已暂停', slaSub: '转售后', slaState: 'paused'/);
  assert.match(ticketSeeds, /sla-t33-aftersale-pause[\s\S]{0,180}工单进入转售后，暂停 SLA/);
  assert.match(flashStore, /isSlaPauseStatusEnabled\('已转出'\)[\s\S]{0,100}pauseClock\(r, now, '转售后'\)/);
  assert.match(flashStore, /function returnFromAftersale[\s\S]*resumeClock\(r, now\)/);
  assert.match(flashStore, /function reconcileAftersaleSlaPause[\s\S]*enabled && !paused[\s\S]*!enabled && paused/);
  assert.match(slaEngine, /reconcileAftersaleSlaPause\(pauseScenes\.value\.includes\('after-sales'\)\)/);
  assert.match(flashSeeds, /slaSub: '转售后'[\s\S]*parseFlashStamp\(toAs\)\.getTime\(\)/);
});

test('生产账本关单分支复用显式关钟入口且不调用恢复', () => {
  const closeStart = ledgerSource.indexOf('export function closePausedTicketSla');
  const closeEnd = ledgerSource.indexOf('function appendScenarioHistory', closeStart);
  const closeBlock = ledgerSource.slice(closeStart, closeEnd);
  assert.match(closeBlock, /closeTicketSlaClocks\(/);
  assert.doesNotMatch(closeBlock, /resumeTicketSla/);
});

test('真实首响和终态动作显式同步统一账本', () => {
  assert.match(opActions, /function terminateClocks[\s\S]*closeTicketSlaClocks\(/);
  assert.match(opActions, /function respondFirstClock[\s\S]*closeTicketSlaClocks\(/);
});

test('全局启动单实例补偿调度且通知引擎隔离异常 SLA 通知', () => {
  assert.match(mainSource, /startSlaPauseCompensationScheduler\(\)/);
  assert.match(notificationEngine, /isSlaNotification[\s\S]*isSlaEligibleForNotificationAndAssessment/);
});

test('生产账本对无效事件持久化异常记录', () => {
  assert.match(ledgerSource, /transition\.action === 'invalid'[\s\S]*recordSlaAnomaly\(ledger\.anomalies/);
  assert.doesNotMatch(ledgerSource, /scene:\$\{nextScene\.value\}:\$\{now\}/);
});

test('调用层传递业务事件ID和业务履历时间并在状态落定后协调', () => {
  assert.match(operation, /sourceEntry\?\.id/);
  assert.match(operation, /persistedEventAt\(sourceEntry\?\.when/);
  assert.match(operation, /eventAt == null \|\| !eventId/);
  assert.doesNotMatch(operation, /parseSlaBusinessEventAt\(sourceEntry\?\.when, observedAt\)/);
  assert.match(operation, /\{ flush: 'post' \}/);
});

test('暂停失败不回滚业务并进入补偿台账', () => {
  assert.match(ledgerSource, /queueSlaPauseCompensation\([\s\S]*eventAt: now/);
  assert.match(ledgerSource, /pauseTicketSla\(record\.ticketNo, record\.eventId, record\.scene, record\.eventAt, undefined, false\)/);
  assert.doesNotMatch(operation, /result\?\.code === 'compensation-pending'[\s\S]{0,300}(rollback|撤回|previousStatus)/);
});

test('补偿中禁止动态读数并排除通知与考核', () => {
  assert.match(ledgerSource, /activeSlaPauseCompensation\(ticketNo\)[\s\S]*markTicketSlaAnomaly[\s\S]*return null/);
  assert.match(ledgerSource, /row\.slaAnomaly = true[\s\S]*row\.slaText = '—'[\s\S]*row\.slaMinutes = 9999/);
  assert.match(ticketType, /if \(t\.slaAnomaly\) return false/);
  assert.match(ticketType, /if \(t\.slaAnomaly\) return STOPPED_CLOCKS/);
});

test('异常页面不显示伪暂停或动态剩余', () => {
  assert.match(homeOverview, /if \(t\.slaAnomaly\) return 'SLA异常'/);
  assert.match(homeOverview, /if \(t\.slaAnomaly\) return 'void'/);
  assert.match(operation, /业务操作已成功，SLA 暂停失败，系统正在补偿/);
});

test('补偿成功写入系统完成履历', () => {
  assert.match(ledgerSource, /how: 'SLA暂停补偿完成'/);
  assert.match(ledgerSource, /按原业务事件时间/);
});

test('关闭后页面以stopped和关闭结果展示', () => {
  assert.match(slaBar, /if \(c\.phase === 'stopped'\) vis = 'stopped'/);
  assert.match(slaBar, /terminated \? '已终止' : `已关闭/);
});

console.log(`sla-stop regression: ${passed}/${passed} passed`);
