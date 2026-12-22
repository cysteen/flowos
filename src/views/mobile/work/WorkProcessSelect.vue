<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { DownOutlined } from '@ant-design/icons-vue';

const props = defineProps<{
  label: string;
  value?: string;
  options: readonly (string | { label: string; value: string })[];
  required?: boolean;
  placeholder?: string;
  missing?: boolean;
}>();
const emit = defineEmits<{ change: [value: string] }>();
const choices = computed(() => props.options.map(o => typeof o === 'string' ? { value: o, label: o } : o));
const current = computed(() => choices.value.find(o => o.value === props.value)?.label);
const touched = ref(false);
const errorId = useId();
const invalid = computed(() => props.missing || (touched.value && props.required && !props.value && !!choices.value.length));
</script>

<template>
  <label class="choice">
    <span>{{ label }}<b v-if="required" aria-hidden="true">*</b></span>
    <span class="picker" :class="{ invalid, muted: !value }">
      <span aria-hidden="true">{{ current || value || placeholder || '请选择' }}</span>
      <DownOutlined aria-hidden="true" />
      <select
        :aria-label="label" :aria-required="required" :aria-invalid="!!invalid" :aria-describedby="invalid ? errorId : undefined"
        :value="value || ''" :disabled="!choices.length" @blur="touched = true"
        @change="emit('change', ($event.target as HTMLSelectElement).value)"
      >
        <option value="">{{ placeholder || '请选择' }}</option>
        <option v-for="o in choices" :key="o.value" :value="o.value">{{ o.label }}</option>
      </select>
    </span>
    <small v-if="invalid" :id="errorId">请选择{{ label }}</small>
  </label>
</template>

<style scoped>
.choice { display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; gap: 4px; font-size: var(--mw-font-body); font-weight: 500; }
b, small { color: #c5303f; font-size: var(--mw-font-meta); }
b { margin-left: 3px; }
.picker {
  display: flex;
  align-items: center;
  gap: 5px;
  position: relative;
  min-height: 44px;
  padding: 8px 10px;
  background: var(--mw-bg);
  border-radius: 10px;
  font-size: var(--mw-font-body);
  line-height: 22px;
  font-weight: 400;
  overflow-wrap: anywhere;
}
.picker .anticon { flex: none; margin-left: auto; color: var(--mw-muted); font-size: 12px; }
@media (max-width: 359px) {
  .picker { padding-inline: 7px; }
}
.muted { color: var(--mw-muted); }
.invalid { box-shadow: inset 0 0 0 1px #e68089; }
.picker:focus-within { box-shadow: inset 0 0 0 1px var(--mw-blue); }
.picker:active { background: #edf4ff; }
select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; font-size: var(--mw-font-body); }
</style>
