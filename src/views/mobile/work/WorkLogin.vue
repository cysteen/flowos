<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { DownOutlined, EyeInvisibleOutlined, EyeOutlined, LockOutlined, UserOutlined } from '@ant-design/icons-vue';
import { DEFAULT_BRAND_LOGO_URL } from '@/constants/brand';
import { DEMO_PASSWORD, LOGIN_ACCOUNTS, type LoginAccount } from '@/mock/loginAccounts';
import type { AgentPost } from '@/config/roles';
import { mobileProfiles, type MobileRole } from './mobileRoles';
import './work.css';

const emit = defineEmits<{ login: [role: MobileRole, post?: AgentPost] }>();
// 只复用 PC 演示账号表，按移动端开放的角色筛选，保留二线的两个分岗。
const accounts = LOGIN_ACCOUNTS.filter((item): item is LoginAccount & { roleKey: MobileRole } =>
  mobileProfiles.some(profile => profile.role === item.roleKey));
const rememberKey = 'flowos-mobile-work-remembered-account';
function recalledAccount() {
  try {
    const saved = localStorage.getItem(rememberKey);
    return accounts.find(item => item.account === saved)?.account ?? '';
  } catch { return ''; }
}

const account = ref(recalledAccount());
const remember = ref(!!account.value);
const password = ref('');
const revealed = ref(false);
const message = ref('');
const field = ref<'account' | 'password'>();
const accountBox = ref<HTMLElement>();
const accountInput = ref<HTMLInputElement>();
const passwordInput = ref<HTMLInputElement>();
const options = ref<HTMLElement>();
const open = ref(false);
const highlighted = ref(-1);
const keyword = ref('');
const candidates = computed(() => accounts.filter(item =>
  item.account.includes(keyword.value) || item.label.includes(keyword.value)));
const expanded = computed(() => open.value && candidates.value.length > 0);

function saveAccount(value: string) {
  try {
    if (value) localStorage.setItem(rememberKey, value);
    else localStorage.removeItem(rememberKey);
  } catch { /* 禁用本地存储时仍可登录。 */ }
}

function resetMessage() {
  message.value = '';
  field.value = undefined;
}

function showAccounts(filter = '') {
  resetMessage();
  keyword.value = filter;
  highlighted.value = -1;
  open.value = true;
  if (options.value) options.value.scrollTop = 0;
  nextTick(fitKeyboard);
}

function selectAccount(value: string) {
  account.value = value;
  open.value = false;
  resetMessage();
  passwordInput.value?.focus();
}

function toggleAccounts() {
  if (expanded.value) open.value = false;
  else {
    accountInput.value?.focus();
    showAccounts();
  }
}

function moveOption(step: number) {
  if (!open.value) showAccounts();
  const total = candidates.value.length;
  if (!total) return;
  highlighted.value = highlighted.value < 0 ? (step > 0 ? 0 : total - 1)
    : (highlighted.value + step + total) % total;
  nextTick(() => options.value?.children[highlighted.value]?.scrollIntoView({ block: 'nearest' }));
}

function nextField(event: KeyboardEvent) {
  if (event.isComposing) return;
  event.preventDefault();
  const item = candidates.value[highlighted.value];
  if (expanded.value && item) selectAccount(item.account);
  else passwordInput.value?.focus();
}

function smsNotice() {
  open.value = false;
  field.value = undefined;
  message.value = '短信登录暂未开放';
}

function submit() {
  open.value = false;
  const value = account.value.trim();
  const found = accounts.find(item => item.account === value);
  if (!found) {
    field.value = 'account';
    message.value = value ? '账号不可用，请从下拉列表选择演示账号' : '请输入账号';
  } else if (password.value.trim() !== DEMO_PASSWORD) {
    field.value = 'password';
    message.value = password.value.trim() ? '密码错误，请重新输入' : '请输入密码';
  } else {
    saveAccount(remember.value ? found.account : '');
    emit('login', found.roleKey, found.post);
  }
}

// 软键盘占用高度时，保持账号及候选或密码框在可视区域内。
const viewport = window.visualViewport;
const height = ref('100dvh');
function fitKeyboard() {
  height.value = viewport ? viewport.height + 'px' : '100dvh';
  nextTick(() => {
    if (expanded.value) accountBox.value?.scrollIntoView({ block: 'nearest' });
    else if (document.activeElement === passwordInput.value) passwordInput.value?.scrollIntoView({ block: 'nearest' });
  });
}
onMounted(() => {
  fitKeyboard();
  viewport?.addEventListener('resize', fitKeyboard);
});
onBeforeUnmount(() => viewport?.removeEventListener('resize', fitKeyboard));
</script>

<template>
  <div class="mw-shell" :style="{ height, '--login-height': height }"
    @pointerdown="!accountBox?.contains($event.target as Node) && (open = false)">
    <main class="mw-frame login">
      <form autocomplete="off" @submit.prevent="submit">
        <header>
          <img :src="DEFAULT_BRAND_LOGO_URL" alt="讯飞工单系统" width="44" height="44" />
          <h1>欢迎回来</h1>
        </header>
        <div class="tabs" role="group" aria-label="登录方式">
          <button type="button" aria-pressed="true" @click="resetMessage">账号登录</button>
          <button type="button" aria-pressed="false" @click="smsNotice">短信登录</button>
        </div>

        <div ref="accountBox" class="account" :class="{ expanded }" @keydown.esc="open = false">
          <label for="mw-account">账号</label>
          <div class="control" :class="{ invalid: field === 'account' }">
            <UserOutlined aria-hidden="true" />
            <input
              id="mw-account" ref="accountInput" v-model="account" type="text" placeholder="请输入账号"
              autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next"
              role="combobox" aria-autocomplete="list" aria-controls="mw-accounts" :aria-expanded="expanded"
              :aria-activedescendant="expanded && highlighted >= 0 ? 'mw-option-' + highlighted : undefined"
              :aria-invalid="field === 'account'"
              @focus="showAccounts()" @click="!open && showAccounts()" @input="showAccounts(($event.target as HTMLInputElement).value.trim())"
              @keydown.down.prevent="moveOption(1)" @keydown.up.prevent="moveOption(-1)"
              @keydown.enter="nextField" @keydown.tab="open = false"
            />
            <button type="button" aria-label="演示账号列表" :aria-expanded="expanded" @mousedown.prevent @click="toggleAccounts">
              <DownOutlined :class="{ flipped: expanded }" aria-hidden="true" />
            </button>
          </div>
          <div v-show="expanded" id="mw-accounts" ref="options" role="listbox" aria-label="演示账号" class="options">
            <div v-for="(item, i) in candidates" :id="'mw-option-' + i" :key="item.account" role="option"
              :aria-selected="highlighted === i" @mousedown.prevent @click="selectAccount(item.account)">
              <span>{{ item.account }}</span><span>{{ item.label }}</span>
            </div>
          </div>
        </div>

        <label for="mw-password">密码</label>
        <div class="control" :class="{ invalid: field === 'password' }">
          <LockOutlined aria-hidden="true" />
          <input id="mw-password" ref="passwordInput" v-model="password" :type="revealed ? 'text' : 'password'"
            :placeholder="'请输入密码（演示：' + DEMO_PASSWORD + '）'" autocomplete="off" enterkeyhint="go"
            :aria-invalid="field === 'password'" @focus="open = false" @input="resetMessage" />
          <button type="button" :aria-label="revealed ? '隐藏密码' : '显示密码'" :aria-pressed="revealed"
            @mousedown.prevent @click="revealed = !revealed">
            <EyeOutlined v-if="revealed" aria-hidden="true" /><EyeInvisibleOutlined v-else aria-hidden="true" />
          </button>
        </div>
        <label class="remember">
          <input v-model="remember" type="checkbox" class="mw-checkbox"
            @change="!($event.target as HTMLInputElement).checked && saveAccount('')" />
          记住账号
        </label>
        <p v-if="message" role="status" :class="{ error: field }">{{ message }}</p>
        <button type="submit" class="mw-primary">登录</button>
      </form>
    </main>
  </div>
</template>

<style scoped>
.login {
  display: flex; flex-direction: column; overflow-y: auto; overscroll-behavior: contain;
  padding: calc(20px + env(safe-area-inset-top, 0px)) clamp(20px, 7vw, 32px) calc(24px + env(safe-area-inset-bottom, 0px));
  background: linear-gradient(160deg, #e9f2ff, #fff 36%, #fff 84%, #f5f8ff);
  scroll-padding-block: 12px;
}
form { flex: none; margin-block: auto; padding-bottom: clamp(0px, 10vh, 88px); }
header { display: flex; align-items: center; gap: 12px; margin-bottom: 28px; }
h1 { font-size: var(--mw-font-page); font-weight: 600; }
.tabs { display: flex; padding: 3px; background: #f0f3f8; border-radius: 12px; margin-bottom: 22px; }
.tabs button { flex: 1; min-height: 44px; border-radius: 9px; color: var(--mw-muted); font-size: var(--mw-font-tab); font-weight: 500; }
.tabs [aria-pressed="true"] { background: white; color: var(--mw-blue); box-shadow: 0 2px 5px #193e7212; }
label, .control input, .options [role="option"] { font-size: var(--mw-font-body); font-weight: 400; }
label { display: block; margin-bottom: 7px; }
.account { position: relative; margin-bottom: 18px; --menu-height: clamp(92px, calc(var(--login-height) - 122px), 228px); }
.account.expanded { scroll-margin-bottom: calc(var(--menu-height) + 6px); }
.control {
  display: flex; align-items: center; gap: 10px; background: #fafbfd; color: var(--mw-muted);
  border: 1px solid #dee5ef; border-radius: 11px; padding-left: 13px;
}
.control:focus-within { background: white; border-color: var(--mw-blue); box-shadow: 0 0 0 3px #1a6fff13; }
.control.invalid { border-color: #dc4545; }
.control input {
  flex: 1; min-width: 0; height: 48px; border: 0; outline: none; background: transparent;
  color: var(--mw-text); scroll-margin-block: 12px;
}
.control button { display: grid; place-items: center; flex: none; width: 44px; height: 48px; }
.control .anticon { font-size: 18px; }
.account button .anticon { font-size: 14px; }
.flipped { transform: rotate(180deg); }
.options {
  position: absolute; z-index: 1; inset: calc(100% + 5px) 0 auto;
  max-height: var(--menu-height); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin;
  border-radius: 11px; background: white; border: 1px solid var(--mw-line); box-shadow: 0 8px 24px #132e4a1a;
}
.options [role="option"] {
  display: flex; justify-content: space-between; align-items: center; gap: 8px; min-height: 46px;
  padding: 8px 12px; font-variant-numeric: tabular-nums; cursor: pointer;
}
.options [role="option"] span + span { color: var(--mw-muted); text-align: right; }
.options [aria-selected="true"], .options [role="option"]:active { background: #edf4ff; color: var(--mw-blue); }
.remember { display: flex; align-items: center; gap: 8px; width: fit-content; min-height: 44px; color: var(--mw-muted); }
[role="status"] { color: var(--mw-muted); margin-bottom: 10px; font-size: var(--mw-font-meta); font-weight: 400; }
.error { color: #c92d32; }
.login .mw-primary { width: 100%; min-height: 48px; border-radius: 12px; }
button:active { opacity: .75; }
</style>
