import assert from 'node:assert/strict';
import { defaultDispatchConfig, resolveDispatchCapacity } from '../src/views/tickets/types/dispatch.ts';

const policy = defaultDispatchConfig().highPriorityOverflow;

assert.deepEqual(policy, { enabled: true, priorities: ['P0', 'P1'], multiplier: 1.5 });
assert.deepEqual(resolveDispatchCapacity(10, 'P1', policy), {
  normalLimit: 10,
  hardLimit: 15,
  highPriorityApplied: true,
  applicableLimit: 15,
});
assert.equal(resolveDispatchCapacity(9, 'P0', policy).hardLimit, 13, '硬上限应向下取整');
assert.equal(resolveDispatchCapacity(10, 'P2', policy).applicableLimit, 10, '未选优先级不得突破普通上限');
assert.equal(resolveDispatchCapacity(10, 'P1', { ...policy, enabled: false }).applicableLimit, 10, '关闭策略后应使用普通上限');
assert.equal(resolveDispatchCapacity(1, 'P0', { ...policy, multiplier: 1 }).applicableLimit, 1, '硬上限不得低于普通上限');

console.log('dispatch capacity regression: 6/6 passed');
