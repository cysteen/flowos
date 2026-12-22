<script setup lang="ts">
import { nextTick, ref, useId } from 'vue';
import { CustomerServiceOutlined } from '@ant-design/icons-vue';
import { maskPhone, maskText, useMobileWork } from './model';
import WorkSheet from './WorkSheet.vue';

const props = defineProps<{ context?: string; callbackOnly?: boolean }>();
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
    :context="context && maskText(context)" @close="emit('close')"
  >
    <div v-if="!callbackOnly" class="account">
      <CustomerServiceOutlined aria-hidden="true" />
      <div>
        <strong>手机回拨</strong>
        <p>{{ work.name }} · 工号 {{ work.employeeNo }}</p>
      </div>
      <span v-if="work.signedIn" class="state"><span class="mw-online-dot"></span>已签入</span>
    </div>
    <div v-if="work.callback" class="number">
      {{ callbackOnly ? '当前回拨电话' : '回拨手机号' }}
      <strong>{{ maskPhone(work.callback) }}</strong>
      <button v-if="!callbackOnly" type="button" class="edit" :aria-expanded="editing" @click="toggleEdit">
        {{ editing ? '取消修改' : '修改' }}
      </button>
    </div>
    <template v-if="work.signedIn && !editing">
      <p>签出后，下次联系客户时需重新签入。</p>
      <div class="buttons">
        <button type="button" class="mw-secondary" @click="emit('close')">取消</button>
        <button type="button" class="mw-secondary exit" @click="signOut">确认签出</button>
      </div>
    </template>
    <form v-else @submit.prevent="confirmNumber">
      <label v-if="editing">
        {{ work.callback ? '新回拨手机号' : '回拨手机号' }}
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
.account, .number, .state { display: flex; align-items: center; gap: 6px; }
.account { gap: 12px; margin-bottom: 12px; }
.account .anticon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  color: var(--mw-blue);
  background: #edf4ff;
  font-size: 22px;
}
strong { font-weight: 600; font-variant-numeric: tabular-nums; }
.account strong { font-size: var(--mw-font-title); }
.state { flex: none; margin-left: auto; font-size: var(--mw-font-meta); color: #127759; }
.number { flex-wrap: wrap; font-size: var(--mw-font-body); }
.number strong { margin-left: auto; }
.edit { min-width: 44px; min-height: 44px; color: var(--mw-blue); font-size: var(--mw-font-compact); font-weight: 500; }
label { display: block; margin-top: 8px; font-size: var(--mw-font-body); font-weight: 500; }
input {
  display: block;
  width: 100%;
  height: 48px;
  margin-top: 8px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 11px;
  background: var(--mw-bg);
  font-size: var(--mw-font-edit);
  font-variant-numeric: tabular-nums;
}
input:focus { outline: none; background: white; border-color: var(--mw-blue); box-shadow: 0 0 0 3px #e8f1ff; }
input[aria-invalid="true"] { border-color: #cd3546; }
p { margin-top: 8px; font-size: var(--mw-font-meta); color: var(--mw-muted); }
.account p { margin-top: 1px; }
.invalid { color: #bf273a; }
.buttons { display: flex; gap: 10px; margin-top: 18px; }
.buttons button { flex: 1; min-height: 48px; font-size: var(--mw-font-compact); }
.buttons button:last-child { flex: 2; font-size: var(--mw-font-title); }
.exit { color: #dc2626; background: #fff2f2; }
.exit:active { background: #fee2e2; }
</style>
