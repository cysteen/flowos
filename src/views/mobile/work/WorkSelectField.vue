<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';
import { CheckOutlined, DownOutlined } from '@ant-design/icons-vue';
import WorkSheet from './WorkSheet.vue';

const props = defineProps<{
  label: string;
  name?: string;
  value?: string;
  options: readonly { label: string; value: string }[];
  required?: boolean;
  clearable?: boolean;
  hideOptional?: boolean;
  placeholder?: string;
  emptyLabel?: string;
  disabled?: readonly string[];
  disabledControl?: boolean;
  searchable?: boolean;
  error?: string;
}>();
const emit = defineEmits<{ change: [value: string]; blur: [] }>();
const id = useId();
const trigger = ref<HTMLButtonElement>();
const open = ref(false);
const keyword = ref('');
const locked = computed(() => props.disabledControl || !props.options.length);
const selected = computed(() => props.value
  ? props.options.find(item => item.value === props.value)?.label ?? props.value
  : props.placeholder || '请选择');

const choices = computed(() => {
  const query = keyword.value.trim().toLowerCase();
  const items = props.options.filter(item => item.value && (!query || item.label.toLowerCase().includes(query)));
  if (props.clearable && !query) items.unshift({ value: '', label: props.emptyLabel || '清空选择' });
  return items;
});
const isDisabled = (value: string) => props.disabled?.includes(value);
const isSelected = (value: string) => value === props.value && (value !== '' || !isDisabled(value));
const initialChoice = computed(() => {
  const enabled = choices.value.filter(item => !isDisabled(item.value));
  return enabled.find(item => item.value === props.value) ?? enabled[0];
});

function show() {
  if (locked.value) return;
  // 触屏点击按钮不一定会聚焦，先让原生 dialog 记住正确的返回位置。
  trigger.value?.focus({ preventScroll: true });
  keyword.value = '';
  open.value = true;
}

function close() {
  open.value = false;
  emit('blur');
}

function choose(value: string) {
  if (locked.value || isDisabled(value)) return;
  if (value !== props.value) emit('change', value);
  close();
}

function moveFocus(event: KeyboardEvent, step: number) {
  if (event.isComposing) return;
  event.preventDefault();
  const list = event.currentTarget as HTMLElement;
  const controls = Array.from(list.querySelectorAll<HTMLElement>('input, button:enabled'));
  const index = controls.indexOf(event.target as HTMLElement);
  controls[index + step]?.focus();
}

watch(locked, disabled => {
  if (disabled && open.value) close();
});
</script>

<template>
  <div class="field mw-field-row">
    <label :for="id">
      {{ label }}<span v-if="required" class="star" aria-hidden="true">*</span><small v-else-if="!hideOptional">（选填）</small>
    </label>
    <button
      :id="id" ref="trigger" type="button" class="picker" :disabled="locked"
      :name="name" :value="value ?? ''" :data-required="required || undefined"
      aria-haspopup="dialog" :aria-expanded="open" :aria-label="label + '，' + selected + (required ? '，必填' : '')"
      :aria-invalid="!!error" :aria-describedby="error ? id + '-error' : undefined"
      @click="show" @keydown.down.prevent="show" @blur="!open && emit('blur')"
    >
      <span :class="value ? 'mw-value' : 'muted'">{{ selected }}</span><DownOutlined aria-hidden="true" />
    </button>
    <small v-if="error" :id="id + '-error'" role="alert">{{ error }}</small>

    <!-- 保持在外层 WorkSheet 内，返回时由最上层 dialog 处理关闭。 -->
    <WorkSheet v-if="open" :title="'选择' + label" @close="close" @cancel.stop>
      <div @keydown.down="moveFocus($event, 1)" @keydown.up="moveFocus($event, -1)">
        <input
          v-if="searchable" v-model="keyword" type="search" autofocus
          :placeholder="'搜索' + label" :aria-label="'搜索' + label" @keydown.enter.prevent
        />
        <button
          v-for="item in choices" :key="item.value" type="button" class="choice"
          :disabled="isDisabled(item.value)" :aria-pressed="isSelected(item.value)"
          :autofocus="!searchable && item === initialChoice" @click="choose(item.value)"
        >
          <span>{{ item.label }}</span><CheckOutlined v-if="isSelected(item.value)" aria-hidden="true" />
        </button>
        <p v-if="!choices.length" class="muted" role="status">没有匹配的{{ label }}</p>
      </div>
    </WorkSheet>
  </div>
</template>

<style scoped>
.field, .picker, input, .choice { font-size: var(--mw-font-body); font-weight: 400; }
small { display: inline-block; color: var(--mw-muted); font-size: var(--mw-font-meta); }
.star { margin-left: 3px; color: #dc2626; }
[role="alert"] { grid-column: 2; color: #dc2626; }
.muted, .picker .anticon { color: var(--mw-muted); }
.picker, .choice, input {
  width: 100%;
  min-width: 44px;
  min-height: 46px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--mw-bg);
}
.picker, .choice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  text-align: left;
  overflow-wrap: anywhere;
}
.picker > span, .choice > span { min-width: 0; }
.anticon { flex: none; }
.picker .anticon { font-size: 13px; }
.picker[aria-invalid="true"] { box-shadow: inset 0 0 0 1px #dc2626; }
input { border: 0; margin-bottom: 6px; }
input:focus { outline: 1.5px solid var(--mw-blue); outline-offset: -2px; }
.choice { color: var(--mw-text); background: white; }
.choice[aria-pressed="true"] { color: var(--mw-blue); background: #edf4ff; }
.choice:enabled:active { background: #e2eeff; }
[role="status"] { padding: 16px 0; text-align: center; }
@media (max-width: 359px) {
  .picker { padding-inline: 7px; }
}
</style>
