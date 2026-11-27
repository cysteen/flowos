import { ref, watch } from 'vue';
import { defineStore } from 'pinia';
import {
  JUDGED_RISK_HISTORY_MOCK,
  cloneJudgedRiskRow,
  commitJudgedRiskDecision,
  queryJudgedRiskRows,
  scopeJudgedRiskRows,
  type JudgedRiskDecisionInput,
  type JudgedRiskHistoryFilter,
  type JudgedRiskHistoryRow,
  type JudgedRiskHistoryScope,
} from '@/views/ops-monitor/riskJudgedHistory';

const STORAGE_KEY = 'flowos-judged-risk-history:v1';

function cloneRows(rows: JudgedRiskHistoryRow[]): JudgedRiskHistoryRow[] {
  return rows.map(cloneJudgedRiskRow);
}

function readRows(): JudgedRiskHistoryRow[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as JudgedRiskHistoryRow[];
    if (Array.isArray(parsed) && parsed.length) return cloneRows(parsed);
  } catch {
    // 本地缓存损坏时回到稳定演示台账；正式服务端不依赖浏览器缓存。
  }
  return cloneRows(JUDGED_RISK_HISTORY_MOCK);
}

/**
 * 已判风险历史台账的原型数据服务。
 *
 * 页面只通过 query/authorizedRows 读取，保存判定只通过 saveDecision 写入。正式生产必须把
 * 这些边界迁到服务端：不可变历史表、事务版本、租户/班组鉴权、导出任务与审计持久化。
 */
export const useJudgedRiskHistoryStore = defineStore('judgedRiskHistory', () => {
  const rows = ref<JudgedRiskHistoryRow[]>(readRows());

  watch(
    rows,
    (value) => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
      } catch {
        // 禁用浏览器存储时保留当前会话，不伪装成服务端持久化成功。
      }
    },
    { deep: true },
  );

  function saveDecision(input: JudgedRiskDecisionInput): JudgedRiskHistoryRow {
    const committed = commitJudgedRiskDecision(rows.value, input);
    rows.value = committed.rows;
    return committed.record;
  }

  function authorizedRows(scope: JudgedRiskHistoryScope): JudgedRiskHistoryRow[] {
    return cloneRows(scopeJudgedRiskRows(rows.value, scope));
  }

  function query(
    scope: JudgedRiskHistoryScope,
    filter: JudgedRiskHistoryFilter,
  ): JudgedRiskHistoryRow[] {
    return cloneRows(queryJudgedRiskRows(rows.value, scope, filter));
  }

  return { rows, saveDecision, authorizedRows, query };
});
