<script setup lang="ts">
import { computed } from 'vue';
import { FlagOutlined } from '@ant-design/icons-vue';
import { RISK_LEVELS, RISK_LEVEL_STYLE, riskLevelText } from '@/config/risk';
import { ROLES } from '@/config/roles';
import { isOpenStatus } from '@/stores/riskShared';
import { isProcessTabVisible } from '@/views/tickets/types/operation';
import {
  PRIORITY_COLOR, PRIORITY_LABEL, isDunningTagPending, isSupplementTagPending, softBg, statusStyle,
} from '@/views/tickets/types/ticket';
import { MOBILE_ROLE, mobileStatus, type MobileTicket } from './model';

const props = defineProps<{ ticket: MobileTicket; part?: 'status' | 'badges' }>();
const priorityColor = computed(() => PRIORITY_COLOR[props.ticket.priority]);
const status = computed(() => mobileStatus(props.ticket));

const reminders = computed(() => {
  const t = props.ticket;
  return [
    { label: '催', name: '客户催办', show: t.hasDunning, pending: isDunningTagPending(t), contacted: t.dunningContacted },
    { label: '补', name: '客户补充', show: t.hasSupplement, pending: isSupplementTagPending(t), contacted: t.supplementContacted },
  ].filter(item => item.show);
});

// 沿用 PC 详情的可见性，列表和详情仅展示本单样例已有的结论。
const risk = computed(() => {
  const t = props.ticket;
  const data = t.mobileRisk;
  if (!data || ROLES[MOBILE_ROLE].frontline || !isProcessTabVisible('risk', t.type, MOBILE_ROLE, t)) return;
  const level = RISK_LEVELS.find(value => data.confirmedLevels?.includes(value) || data.handlerLevel === value);
  const palette = level && RISK_LEVEL_STYLE[level];
  return {
    grade: level && riskLevelText(level),
    style: palette && { color: palette.color, background: palette.bg },
    reporting: data.report && isOpenStatus(data.report),
  };
});
</script>

<template>
  <component
    :is="$slots.title ? 'div' : 'span'" class="ticket-marks"
    :class="{ 'list-marks': $slots.title }"
  >
    <span v-if="part !== 'badges'" class="mark status" :style="statusStyle(ticket.nodeStatus)">
      <span class="dot" aria-hidden="true"></span>{{ status }}
    </span>
    <template v-if="part !== 'status'">
      <span class="mark type">{{ ticket.type }}</span>
      <span
        class="mark priority" :style="{ color: priorityColor, background: softBg(priorityColor) }"
        role="img" :aria-label="`优先级 ${ticket.priority}，${PRIORITY_LABEL[ticket.priority]}`"
      ><FlagOutlined aria-hidden="true" />{{ ticket.priority }}</span>
      <span v-if="risk?.grade" class="mark grade" :style="risk.style">{{ risk.grade }}</span>
      <span
        v-for="item in reminders" :key="item.label" class="mark reminder" :class="{ pending: item.pending }"
        role="img" :aria-label="item.name + (item.pending ? '，未读待联系' : item.contacted ? '，已联系' : '，已知晓')"
      >{{ item.label }}</span>
      <span v-if="risk?.reporting" class="mark reporting">报备中</span>
      <slot name="title" />
      <span v-if="$slots.meta" class="meta"><slot name="meta" /></span>
    </template>
  </component>
</template>

<style scoped>
.ticket-marks {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
  color: var(--mw-text, #16243a);
  font-size: var(--mw-font-meta);
  font-weight: 600;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}
.list-marks { margin-bottom: 4px; }
.list-marks .status { order: 1; flex: none; margin-left: auto; }
.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  order: 2;
  flex: 1 0 100%;
  font-weight: 400;
}
/* 先压缩标记间距，为标题和右侧状态留出空间。 */
@container (max-width: 310px) {
  .list-marks { gap: 3px; }
  .list-marks .mark { padding-inline: 3px; }
}
.mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 20px;
  padding: 0 4px;
  border-radius: 5px;
  white-space: nowrap;
}
.status { gap: 4px; padding-inline: 6px; }
.dot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
.priority { gap: 3px; }
.priority .anticon { font-size: 13px; }
.type { color: #4b5563; background: #f3f4f6; font-weight: 500; }
.grade, .reminder, .reporting { box-shadow: inset 0 0 0 .5px var(--edge, currentColor); }
.reminder { --edge: #e5e7eb; color: #9ca3af; background: #f3f4f6; font-weight: 500; }
.pending { --edge: #ef4444; color: #dc2626; background: #fee2e2; font-weight: 600; }
.reporting { --edge: #fdba74; color: #c2410c; background: #fff7ed; }
</style>
