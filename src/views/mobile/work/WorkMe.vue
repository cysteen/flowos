<script setup lang="ts">
import { ref } from 'vue';
import { CustomerServiceOutlined, PhoneOutlined, RightOutlined, SwapOutlined } from '@ant-design/icons-vue';
import { maskPhone, useMobileWork } from './model';
import WorkAvatar from './WorkAvatar.vue';
import WorkSheet from './WorkSheet.vue';
import SignSheet from './SignSheet.vue';

const emit = defineEmits<{ phone: []; logout: []; account: [] }>();
const work = useMobileWork();
const editingCallback = ref(false);
const confirmingLogout = ref(false);

function confirmLogout() {
  if (!confirmingLogout.value) return;
  confirmingLogout.value = false;
  emit('logout');
}
</script>

<template>
  <div class="mw-stack profile">
    <button class="identity" type="button" aria-haspopup="dialog" @click="emit('account')">
      <WorkAvatar class="avatar" :name="work.name" />
      <span class="details">
        <span class="name">
          <strong>{{ work.name }}</strong>
          <span class="mw-pair"><span class="mw-key">工号</span><span class="mw-value">{{ work.employeeNo }}</span></span>
        </span>
      </span>
      <span class="switch"><SwapOutlined aria-hidden="true" />切换账号</span>
    </button>

    <section v-if="work.hasVoice" class="mw-card phone" aria-label="话务">
      <div class="phone-state">
        <h2>
          <CustomerServiceOutlined aria-hidden="true" />话务
          <span class="state" :class="{ online: work.signedIn }">
            {{ work.signedIn ? '已签入' : '未签入' }}
          </span>
        </h2>
        <button
          type="button" :class="work.signedIn ? 'mw-secondary' : 'mw-primary'"
          aria-haspopup="dialog" @click="emit('phone')"
        >
          {{ work.signedIn ? '签出' : '签入' }}
        </button>
      </div>
      <button type="button" class="callback" aria-haspopup="dialog" @click="editingCallback = true">
        <PhoneOutlined aria-hidden="true" />设置回拨电话
        <span class="number mw-value">{{ work.callback ? maskPhone(work.callback) : '未设置' }}</span>
        <RightOutlined aria-hidden="true" />
      </button>
    </section>

    <button type="button" class="mw-card logout" aria-haspopup="dialog" @click="confirmingLogout = true">
      退出登录
    </button>
    <p class="hint">仅供演示，操作不会同步到 PC{{ work.hasVoice ? '，回拨不会实际拨出' : '' }}。</p>

    <SignSheet v-if="work.hasVoice && editingCallback" callback-only @close="editingCallback = false" />
    <WorkSheet v-if="confirmingLogout" title="退出登录" @close="confirmingLogout = false">
      <div class="confirmation">
        <p>确定退出当前账号（{{ work.name }}）吗？</p>
        <p v-if="work.signedIn">退出时会同步签出话务。</p>
      </div>
      <div class="actions">
        <button type="button" class="mw-secondary" @click="confirmingLogout = false">取消</button>
        <button type="button" class="mw-primary confirm" @click="confirmLogout">确认退出</button>
      </div>
    </WorkSheet>
  </div>
</template>

<style scoped>
.profile { gap: 14px; font-size: var(--mw-font-body); font-weight: 400; font-variant-numeric: tabular-nums; }
.identity, .phone-state, .callback, h2, .state { display: flex; align-items: center; }
.identity { gap: 12px; padding: 8px 4px; text-align: left; border-radius: 12px; }
.identity:active { background: #eaf1fc; }
.details { display: grid; flex: 1; min-width: 0; gap: 2px; }
.name { display: flex; align-items: baseline; flex-wrap: wrap; min-width: 0; gap: 0 var(--mw-pair-gap); }
h2, .name strong { font-size: var(--mw-font-title); font-weight: 600; color: var(--mw-text); }
h2 { flex-wrap: wrap; gap: 4px 8px; }
.hint, .confirmation p + p { font-size: var(--mw-font-meta); color: var(--mw-muted); }
.switch { display: flex; align-items: center; gap: 4px; color: var(--mw-blue); font-size: var(--mw-font-compact); white-space: nowrap; }
.switch .anticon { font-size: 16px; }
.avatar {
  width: clamp(46px, 14vw, 56px);
  height: auto;
}
.phone { padding-block: 0; }
.phone-state { justify-content: space-between; gap: 10px; padding-block: 10px; }
.phone-state button { flex: none; min-width: 76px; }
.phone .anticon { font-size: 19px; color: var(--mw-blue); }
.state { gap: 5px; font-size: var(--mw-font-meta); font-weight: 400; color: var(--mw-muted); }
.state::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: #9ca3af; }
.state.online { color: #127759; }
.state.online::before { background: #10b981; }
.callback { width: 100%; gap: 8px; min-height: 54px; border-top: 1px solid var(--mw-line); font-size: var(--mw-font-body); }
.callback .number { margin-left: auto; white-space: nowrap; }
.callback .anticon:last-child { font-size: 13px; color: #96a4b8; }
.callback:active { background: var(--mw-bg); }
.logout { min-height: 48px; margin-top: 6px; font-size: var(--mw-font-body); font-weight: 500; color: #dc2626; }
.logout:active { background: #fff1f1; }
.hint { padding: 0 6px; text-align: center; }
.confirmation { display: grid; gap: 6px; }
.actions { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 20px; }
.actions .mw-secondary { background: var(--mw-bg); color: var(--mw-text); }
.confirm { background: #dc2626; }
.confirm:active { background: #b91c1c; }
</style>
