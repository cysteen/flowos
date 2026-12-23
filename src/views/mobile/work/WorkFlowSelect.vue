<script setup lang="ts">
import { computed } from 'vue';
import WorkSelectField from './WorkSelectField.vue';

// 调剂时 undefined 表示尚未选择，主动选择回池才写入空串。
const value = defineModel<string | undefined>({ required: true });
const props = defineProps<{
  name: string;
  label: string;
  options: readonly string[];
  optionLabel?: (item: string) => string;
  disabled?: readonly string[];
  disabledControl?: boolean;
  placeholder?: string;
  searchable?: boolean;
  optional?: boolean;
  emptyLabel?: string;
  hideOptional?: boolean;
  error?: string;
}>();
const choices = computed(() => props.options.map(item => ({
  value: item, label: item ? props.optionLabel?.(item) ?? item : '',
})));
const hint = computed(() => props.placeholder || (props.optional ? '不指定' : '请选择' + props.label));
</script>

<template>
  <WorkSelectField
    :name="name" :label="label" :value="value" :options="choices"
    :required="!optional" :clearable="optional" :hide-optional="hideOptional"
    :placeholder="hint" :empty-label="emptyLabel || hint" :error="error"
    :disabled="disabled" :disabled-control="disabledControl" :searchable="searchable && options.length > 2"
    @change="value = $event"
  />
</template>
