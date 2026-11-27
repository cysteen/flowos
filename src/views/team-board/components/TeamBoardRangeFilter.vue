<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import dayjs, { type Dayjs } from 'dayjs';
import { useCloseOnDeactivate } from '@/composables/useCloseOnDeactivate';

export type TeamBoardRangeKey = 'today' | 'yesterday' | 'week' | 'month' | 'last7' | 'last30' | 'custom';
export type TeamBoardDateRange = [Dayjs, Dayjs];

const props = withDefaults(defineProps<{
  modelValue: TeamBoardRangeKey;
  range?: TeamBoardDateRange;
  options: { value: TeamBoardRangeKey; label: string }[];
  maxDays?: number;
  label?: string;
}>(), {
  maxDays: 31,
  label: '时间',
});

const emit = defineEmits<{
  'update:modelValue': [value: TeamBoardRangeKey];
  'update:range': [value: TeamBoardDateRange | undefined];
}>();

const pickerOpen = ref(false);
useCloseOnDeactivate(pickerOpen);

type PickingDates = [Dayjs | null, Dayjs | null] | [];
const pickingDates = ref<PickingDates>([]);
const pickerValue = computed(() => (pickerOpen.value ? pickingDates.value : props.range) as TeamBoardDateRange | undefined);

watch(() => props.modelValue, (key) => {
  if (key !== 'custom') {
    pickerOpen.value = false;
    return;
  }
  if (!props.range) {
    emit('update:range', [dayjs().subtract(6, 'day').startOf('day'), dayjs().endOf('day')]);
  }
  pickerOpen.value = true;
});

watch(pickerOpen, () => { pickingDates.value = []; });

function onRangeKeyChange(value: string | number) {
  emit('update:modelValue', String(value) as TeamBoardRangeKey);
}

function onCalendarChange(dates: unknown) {
  pickingDates.value = (dates ?? []) as PickingDates;
}

function onRangeChange(dates: unknown) {
  if (!dates) return;
  emit('update:range', dates as TeamBoardDateRange);
  setTimeout(() => { pickerOpen.value = false; }, 0);
}

function disabledRangeDate(current: Dayjs) {
  if (!current) return false;
  if (current.isAfter(dayjs().endOf('day'))) return true;
  const [start, end] = pickingDates.value;
  const maxDiff = props.maxDays - 1;
  if (start && Math.abs(current.diff(start, 'day')) > maxDiff) return true;
  if (end && Math.abs(current.diff(end, 'day')) > maxDiff) return true;
  return false;
}
</script>

<template>
  <div class="team-range-filter">
    <span class="filter-label">{{ label }}</span>
    <div class="range-segments" role="radiogroup" aria-label="时间范围">
      <button
        v-for="option in options"
        :key="option.value"
        type="button"
        role="radio"
        :aria-checked="modelValue === option.value"
        :class="{ selected: modelValue === option.value }"
        @click="onRangeKeyChange(option.value)"
      >
        {{ option.label }}
      </button>
    </div>
    <a-range-picker
      v-if="modelValue === 'custom'"
      :value="pickerValue"
      v-model:open="pickerOpen"
      size="small"
      :allow-clear="false"
      :disabled-date="disabledRangeDate"
      format="MM-DD"
      class="range-picker"
      @calendar-change="onCalendarChange"
      @change="onRangeChange"
    />
  </div>
</template>

<style scoped>
.team-range-filter {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.filter-label {
  flex: none;
  font-size: 12px;
  font-weight: 500;
  color: #9ca3af;
  line-height: 1;
}
.range-segments {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 1px;
  padding: 2px;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
}
.range-segments button {
  min-height: 22px;
  padding: 0 9px;
  color: #6b7280;
  font-size: 12px;
  font-weight: 500;
  line-height: 22px;
  white-space: nowrap;
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}
.range-segments button:hover { color: #1a6fff; background: #f8fafc; }
.range-segments button.selected {
  color: #1a6fff;
  font-weight: 600;
  background: #fff;
  box-shadow: 0 1px 2px rgba(26, 111, 255, 0.12);
}
.range-picker { flex: none; width: 168px; }
.range-picker :deep(.ant-picker) { height: 28px; border-radius: 8px; }
.range-picker :deep(.ant-picker-input > input) {
  color: #374151;
  font-size: 12px;
  font-weight: 500;
}
@media (max-width: 1180px) {
  .range-segments button { padding: 0 7px; }
}
</style>
