import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const store = read('src/stores/dispatch.ts');
const types = read('src/views/tickets/types/dispatch.ts');
const labels = read('src/views/admin/dispatch/dispatchLabels.ts');
const demo = read('src/mock/dispatchDemo.ts');

assert.match(store, /candidateCount: g\.passed\.length[\s\S]*capacityCandidateCount: capacityCandidates\.length/,
  '日志必须分别记录六项接单资格通过人数和容量过滤后人数');
assert.match(store, /candidateSnapshotOf\(t, g\.evaluated\)/,
  '日志必须保存当前处理组成员的接单资格与容量快照');
assert.match(store, /eligible: gateFailure == null,[\s\S]*gateFailure \? \{ gateFailure \} : \{\}/,
  '资格与容量快照必须保留资格结果及首个失败条件');
assert.match(types, /normalLimit: number;[\s\S]*applicableLimit: number;[\s\S]*highPriorityApplied: boolean;/,
  '候选快照必须包含普通上限、本次适用上限及高优硬上限标记');
assert.match(store, /仅限同一问题分类：\$\{row\.sameProblem \? '是' : '否'\}/,
  '历史优先规则审计必须显式记录 sameProblem 状态');
assert.match(store, /Number\(b\.overdue\) - Number\(a\.overdue\) \|\| b\.rank - a\.rank \|\| a\.ratio - b\.ratio \|\| a\.at - b\.at/,
  '超时队列必须先按超时状态、再按优先级/剩余比例/进入时间排序');
assert.equal(labels.includes("无画像匹配成员: '无技能匹配成员'"), true, '失败原因展示文案必须统一为个人技能口径');
assert.equal(store.includes('lastSurveyBad'), false, '不得保留“上次回访不满意”隐藏排除函数');
assert.equal(store.includes('上次回访不满意'), false, '引擎不得把“上次回访不满意”作为选人条件');
assert.equal(types.includes("'上次回访不满意'"), false, '排除原因类型不得保留未确认规则');
assert.equal(demo.includes('上次回访不满意'), false, '演示数据不得继续注入未确认规则');

console.log('dispatch second-review regression: 11/11 passed');
