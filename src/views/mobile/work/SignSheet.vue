<script setup lang="ts">
import { nextTick, ref, useId } from 'vue';
import { CustomerServiceOutlined } from '@ant-design/icons-vue';
import { maskPhone, maskText, useMobileWork } from './model';
import WorkSheet from './WorkSheet.vue';

const props = defineProps<{
  context?: { no: string; label: string; name: string; phone: string; final: boolean };
  callbackOnly?: boolean;
}>();
const emit = defineEmits<{ signed: []; close: [] }>();
const work = useMobileWork();
const editing = ref(props.callbackOnly || !work.callback);
const phone = ref('');
const field = ref<HTMLInputElement>();
const error = ref('');
const hintId = useId();

async function toggleEdit() {
  editing.value = !editing.value;
  phone.value = error.value = '';
  if (editing.value) {
    await nextTick();
    field.value?.focus();
  }
}

function confirmNumber() {
  const wasSignedIn = work.signedIn;
  const number = (editing.value ? phone.value : work.callback).replace(/\s/g, '');
  if (!/^1[3-9]\d{9}$/.test(number)) {
    error.value = number ? '请输入正确的 11 位手机号' : '请输入回拨手机号';
    field.value?.focus();
    return;
  }
  if (props.callbackOnly || wasSignedIn) {
    if (!work.setCallback(number)) return;
    work.notice('回拨电话已保存');
    emit('close');
    return;
  }
  work.setSignedIn(true, number);
  if (!work.signedIn) return;
  work.notice('话务已签入');
  emit('signed');
  emit('close');
}

function signOut() {
  work.setSignedIn(false);
  work.notice('话务已签出');
  emit('close');
}
</script>

<template>
  <WorkSheet
    :title="callbackOnly ? '设置回拨电话' : work.signedIn ? '话务设置' : '话务签入'"
    @close="emit('close')"
  >
    <div v-if="context" class="context">
      <div class="mw-pair"><span class="mw-key">工单</span><span class="mw-meta-value">{{ maskText(context.no) }}</span></div>
      <div class="info">
        <span class="mw-pair">
          <span class="mw-key">{{ context.label }}</span>
          <span :class="context.final ? 'mw-value' : 'mw-customer'">{{ maskText(context.name) }}</span>
        </span>
        <span class="mw-value">{{ maskText(context.phone) }}</span>
      </div>
    </div>
    <div v-if="!callbackOnly" class="account">
      <CustomerServiceOutlined aria-hidden="true" />
      <div>
        <strong>手机回拨</strong>
        <div class="info">
          <span class="mw-value">{{ work.name }}</span>
          <span class="mw-pair"><span class="mw-key">工号</span><span class="mw-value">{{ work.employeeNo }}</span></span>
        </div>
      </div>
      <span v-if="work.signedIn" class="state"><span class="mw-online-dot"></span>已签入</span>
    </div>
    <div v-if="work.callback" class="number">
      <span class="mw-key">{{ callbackOnly ? '当前回拨电话' : '回拨手机号' }}</span>
      <span class="mw-value">{{ maskPhone(work.callback) }}</span>
      <button v-if="!callbackOnly" type="button" class="edit" :aria-expanded="editing" @click="toggleEdit">
        {{ editing ? '取消修改' : '修改' }}
      </button>
    </div>
    <template v-if="work.signedIn && !editing">
      <p>签出后，再次使用平台回拨时需重新签入。本机拨打和短信不受影响。</p>
      <div class="buttons">
        <button type="button" class="mw-secondary" @click="emit('close')">取消</button>
        <button type="button" class="mw-secondary exit" @click="signOut">确认签出</button>
      </div>
    </template>
    <form v-else @submit.prevent="confirmNumber">
      <label v-if="editing" class="mw-field-row">
        <span>{{ work.callback ? '新回拨手机号' : '回拨手机号' }}</span>
        <input
          ref="field" v-model="phone" type="tel" inputmode="numeric" autocomplete="off" enterkeyhint="done"
          placeholder="请输入 11 位手机号" :aria-invalid="!!error" :aria-describedby="error ? hintId : undefined"
          @input="error = ''"
        />
      </label>
      <p v-if="error" :id="hintId" role="alert" class="invalid">{{ error }}</p>
      <p v-if="callbackOnly">保存后，下次回拨将使用此号码。话务签入状态保持不变。</p>
      <p v-else>{{ context ? '签入后需确认回拨。' : '' }}模拟回拨不会实际拨出。</p>
      <div class="buttons">
        <button type="button" class="mw-secondary" @click="emit('close')">取消</button>
        <button class="mw-primary" type="submit">{{ callbackOnly ? '保存' : work.signedIn ? '保存修改' : '确认签入' }}</button>
      </div>
    </form>
  </WorkSheet>
</template>

<style scoped>
.context { display: grid; gap: 2px; margin-bottom: 14px; }
.info { display: flex; flex-wrap: wrap; align-items: baseline; min-width: 0; gap: 2px var(--mw-pair-gap); }
.account, .number, .state { display: flex; align-items: center; gap: 6px; }
.account { gap: 12px; margin-bottom: 12px; }
.account > div { min-width: 0; }
.account .anticon {
  flex: none;
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  color: var(--mw-blue);
  background: #edf4ff;
  font-size: 22px;
}
.account strong { font-size: var(--mw-font-title); font-weight: 600; }
.state { flex: none; margin-left: auto; font-size: var(--mw-font-meta); font-weight: 400; color: #127759; }
label, input { font-size: var(--mw-font-body); font-weight: 400; }
.number { flex-wrap: wrap; gap: 2px var(--mw-kv-gap); }
.number .mw-value { font-variant-numeric: tabular-nums; }
.edit { flex: none; margin-left: auto; min-width: 44px; min-height: 44px; color: var(--mw-blue); font-size: var(--mw-font-compact); font-weight: 400; }
label { margin-top: 8px; }
input {
  display: block;
  width: 100%;
  height: 48px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 11px;
  background: var(--mw-bg);
  font-variant-numeric: tabular-nums;
}
input:focus { outline: none; background: white; border-color: var(--mw-blue); box-shadow: 0 0 0 3px #e8f1ff; }
input[aria-invalid="true"] { border-color: #cd3546; }
p { margin-top: 8px; font-size: var(--mw-font-meta); font-weight: 400; color: var(--mw-muted); }
.account .info { margin-top: 1px; }
.invalid { margin-left: calc(var(--mw-label-width) + var(--mw-kv-gap)); color: #bf273a; }
.buttons { display: flex; gap: 10px; margin-top: 18px; }
.buttons button { flex: 1; min-height: 48px; }
.buttons button:last-child { flex: 2; }
.exit { color: #dc2626; background: #fff2f2; }
.exit:active { background: #fee2e2; }
</style>
