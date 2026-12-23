<script setup lang="ts">
import { computed, ref } from 'vue';
import WorkReadField from './WorkReadField.vue';
import WorkSelectField from './WorkSelectField.vue';

const props = defineProps<{
  label: string;
  value?: string;
  readonly?: boolean;
  options: readonly (string | { label: string; value: string })[];
  required?: boolean;
  placeholder?: string;
  missing?: boolean;
}>();
const emit = defineEmits<{ change: [value: string] }>();
const choices = computed(() => props.options.map(o => typeof o === 'string' ? { value: o, label: o } : o));
const current = computed(() => choices.value.find(o => o.value === props.value)?.label);
const touched = ref(false);
const invalid = computed(() => props.missing || (touched.value && props.required && !props.value && !!choices.value.length));
</script>

<template>
  <WorkReadField v-if="readonly" :label="label" :value="value ? (current ?? value) : value" />
  <WorkSelectField
    v-else :label="label" :value="value" :options="choices" :required="required"
    clearable empty-label="清空选择" hide-optional :placeholder="placeholder"
    :error="invalid ? '请选择' + label : undefined"
    @change="emit('change', $event)" @blur="touched = true"
  />
</template>
