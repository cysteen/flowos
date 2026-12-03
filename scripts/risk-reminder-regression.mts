import assert from 'node:assert/strict';
import { createServer } from 'vite';

interface Rule {
  id: string;
}

interface Envelope {
  ruleId: string;
  dedupeKey: string;
}

const server = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
});

try {
  const engine = await server.ssrLoadModule('/src/notifications/notificationEngine.ts');
  const rulesModule = await server.ssrLoadModule('/src/mock/notifyRules.ts');
  const recipients = await server.ssrLoadModule('/src/notifications/notificationRecipients.ts');
  const experience = await server.ssrLoadModule('/src/domain/experienceOptimization.ts');

  const rules = (rulesModule.NOTIFY_RULES as Rule[]).filter((rule) => rule.id.startsWith('RR-'));
  assert.deepEqual(
    rules.map((rule) => rule.id),
    ['RR-ENTRY', 'RR-NEAR', 'RR-OVERDUE'],
    'risk reminders must remain three independent rules',
  );
  assert.equal(recipients.isManagedNotificationEvent('risk.report'), true, 'risk.report must use managed preview and delivery safeguards');
  assert.equal(recipients.isManagedNotificationEvent('risk.report.dueSoon'), false, 'removed risk event codes must not remain authoritative');

  const baseData = {
    ticketNo: 'IFLYZX-RISK-001',
    title: '风险报备回归工单',
    reporterName: '测试坐席',
    reportTime: '2026-12-03 09:00:00',
    assessDueTime: '2026-12-03 11:00:00',
    remainingDuration: '30分钟',
  };
  const resolve = () => ['complaint-agent-1'];
  const evaluate = (occurrence: string, data: Record<string, string | number>) =>
    engine.evaluateNotifications(rules, 'risk.report', occurrence, { ...baseData, ...data }, resolve) as Envelope[];

  const entry = evaluate('risk-entry', {
    reminderTrigger: '进池', elapsedRatio: 0, remainingMinutes: 120,
  });
  assert.deepEqual(entry.map((item) => item.ruleId), ['RR-ENTRY'], 'entry must only match RR-ENTRY');

  const nearBoundary = evaluate('risk-near-75', {
    reminderTrigger: '定扫', elapsedRatio: 0.75, remainingMinutes: 30,
  });
  assert.deepEqual(nearBoundary.map((item) => item.ruleId), ['RR-NEAR'], '75% boundary must match near reminder');

  const dueBoundary = evaluate('risk-near-zero', {
    reminderTrigger: '定扫', elapsedRatio: 1, remainingMinutes: 0,
  });
  assert.deepEqual(dueBoundary.map((item) => item.ruleId), ['RR-NEAR'], 'remainingMinutes=0 must still be near, not overdue');

  const overdue = evaluate('risk-overdue', {
    reminderTrigger: '定扫', elapsedRatio: 1.01, remainingMinutes: -1,
  });
  assert.deepEqual(overdue.map((item) => item.ruleId), ['RR-OVERDUE'], 'negative remaining time must only match overdue reminder');

  assert.equal(engine.riskReminderPhase('2026-12-03 09:00:00', Date.parse('2026-12-03 10:30:00'), 120), 'near');
  assert.equal(engine.riskReminderPhase('2026-12-03 09:00:00', Date.parse('2026-12-03 11:00:00'), 120), 'near');
  assert.equal(engine.riskReminderPhase('2026-12-03 09:00:00', Date.parse('2026-12-03 11:00:01'), 120), 'overdue');

  const nearRule = rules.find((rule) => rule.id === 'RR-NEAR');
  assert.ok(nearRule, 'near rule must exist');
  const duplicateRuleResult = engine.evaluateNotifications(
    [nearRule, { ...nearRule, id: 'RR-NEAR-DUPLICATE' }],
    'risk.report',
    'risk-near-dedupe',
    { ...baseData, reminderTrigger: '定扫', elapsedRatio: 0.75, remainingMinutes: 30 },
    resolve,
  ) as Envelope[];
  assert.equal(duplicateRuleResult.length, 1, 'same stage, receiver and channel must be deduplicated across matching rules');

  const occurrence = experience.riskReminderOccurrence('t1', 'report-1', 'IFLYZX-RISK-001', '2026-12-03 09:00:00');
  const firstNear = evaluate(`${occurrence}:near`, {
    reminderTrigger: '定扫', elapsedRatio: 0.75, remainingMinutes: 30,
  });
  const repeatedNear = evaluate(`${occurrence}:near`, {
    reminderTrigger: '定扫', elapsedRatio: 0.9, remainingMinutes: 12,
  });
  assert.equal(firstNear[0]?.dedupeKey, repeatedNear[0]?.dedupeKey, 'repeated scans in the same stage must produce a stable dedupe key');

  const nextStage = evaluate(`${occurrence}:overdue`, {
    reminderTrigger: '定扫', elapsedRatio: 1.01, remainingMinutes: -1,
  });
  assert.notEqual(firstNear[0]?.dedupeKey, nextStage[0]?.dedupeKey, 'near and overdue stages must use different occurrence keys');

  console.log('risk reminder regression: 14/14 checks passed');
} finally {
  await server.close();
}
