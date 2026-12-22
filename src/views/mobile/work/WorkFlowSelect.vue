<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { CheckOutlined, DownOutlined } from '@ant-design/icons-vue';
import WorkSheet from './WorkSheet.vue';

const value = defineModel<string>({ required: true });
const props = defineProps<{
  name: string;
  label: string;
  options: readonly string[];
  optionLabel?: (item: string) => string;
  disabled?: readonly string[];
  placeholder?: string;
  searchable?: boolean;
  optional?: boolean;
  error?: string;
}>();
const hintId = useId();
const open = ref(false);
const keyword = ref('');
const placeholder = computed(() => props.placeholder || (props.optional ? '不指定' : '请选择' + props.label));
const display = (item: string) => props.optionLabel?.(item) ?? item;
const selected = computed(() => value.value ? display(value.value) : placeholder.value);
const matches = computed(() => props.options.filter(item => display(item).toLowerCase().includes(keyword.value.trim().toLowerCase())));

function choose(item: string) {
  if (item !== value.value) value.value = item;
  open.value = false;
}
</script>

<template>
  <div class="field">
    <label :for="hintId + '-field'">{{ label }}<small v-if="optional">（选填）</small><span v-else class="star" aria-hidden="true">*</span></label>
    <button
      v-if="searchable && options.length > 2" :id="hintId + '-field'" type="button" class="picker"
      :name="name" :value="value" :data-required="!optional || undefined" aria-haspopup="dialog"
      :aria-label="label + '，' + selected" :aria-invalid="!!error" :aria-describedby="error ? hintId : undefined"
      @click="keyword = ''; open = true"
    >
      <span :class="{ empty: !value }">{{ selected }}</span><DownOutlined aria-hidden="true" />
    </button>
    <span v-else class="picker">
      <!-- 展示值可换行，触摸与键盘选择交给系统原生控件。 -->
      <span aria-hidden="true" :class="{ empty: !value }">{{ selected }}</span>
      <DownOutlined aria-hidden="true" />
      <select
        :id="hintId + '-field'" v-model="value" :name="name" :required="!optional" :aria-label="label" :disabled="!options.length"
        :aria-invalid="!!error" :aria-describedby="error ? hintId : undefined"
      >
        <option value="" :disabled="!optional">{{ placeholder }}</option>
        <option v-for="item in options" :key="item" :value="item" :disabled="disabled?.includes(item)">{{ display(item) }}</option>
      </select>
    </span>
    <small v-if="error" :id="hintId" role="alert">{{ error }}</small>
    <WorkSheet v-if="open" :title="'选择' + label" @close="open = false">
      <input v-model="keyword" type="search" :placeholder="'搜索' + label" :aria-label="'搜索' + label" @keydown.enter.prevent />
      <button v-if="optional && !keyword" type="button" class="choice" @click="choose('')">{{ placeholder }}</button>
      <button
        v-for="item in matches" :key="item" type="button" class="choice"
        :disabled="disabled?.includes(item)" :aria-pressed="value === item" @click="choose(item)"
      >
        {{ display(item) }}<CheckOutlined v-if="value === item" aria-hidden="true" />
      </button>
      <p v-if="!matches.length" class="empty" role="status">没有匹配的{{ label }}</p>
    </WorkSheet>
  </div>
</template>

<style scoped>
.field { font-size: var(--mw-font-body); min-width: 0; font-weight: 500; }
.star, [role="alert"] { color: #dc2626; }
.star { margin-left: 3px; }
small { font-size: var(--mw-font-meta); font-weight: 400; }
.empty, small:not([role="alert"]), .anticon { color: var(--mw-muted); }
.picker {
  width: 100%;
  text-align: left;
  overflow-wrap: anywhere;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 46px;
  padding: 10px 12px;
  margin-top: 6px;
  border-radius: 12px;
  background: var(--mw-bg);
  font-size: var(--mw-font-body);
  font-weight: 400;
}
.anticon { flex: none; font-size: 13px; }
select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.picker:focus-within { box-shadow: inset 0 0 0 1.5px var(--mw-blue); }
.picker[aria-invalid="true"], .picker:has([aria-invalid="true"]) { box-shadow: inset 0 0 0 1px #dc2626; }
.picker:has(select:disabled), .choice:disabled { opacity: .55; }
input, .choice { width: 100%; min-height: 46px; }
select, option, .choice { font-size: var(--mw-font-body); font-weight: 400; }
input { padding: 8px 12px; border: 0; border-radius: 12px; background: var(--mw-bg); margin-bottom: 6px; }
input:focus { outline: 1.5px solid var(--mw-blue); outline-offset: -2px; }
.choice { display: flex; justify-content: space-between; align-items: center; padding: 8px 4px; text-align: left; }
.choice[aria-pressed="true"], .choice .anticon { color: var(--mw-blue); }
.choice:active { background: var(--mw-bg); }
p.empty { padding: 16px 0; text-align: center; }
</style>
