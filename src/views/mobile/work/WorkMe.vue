<script setup lang="ts">
import { computed, ref } from 'vue';
import { CustomerServiceOutlined, PhoneOutlined, RightOutlined } from '@ant-design/icons-vue';
import { maskPhone, useMobileWork } from './model';
import WorkAvatar from './WorkAvatar.vue';
import WorkSheet from './WorkSheet.vue';
import SignSheet from './SignSheet.vue';

const emit = defineEmits<{ phone: []; logout: [] }>();
const work = useMobileWork();
const editingCallback = ref(false);
const confirmingLogout = ref(false);
const draftCount = computed(() => Object.keys(work.drafts).length);

function confirmLogout() {
  if (!confirmingLogout.value) return;
  confirmingLogout.value = false;
  emit('logout');
}
</script>

<template>
  <div class="mw-stack profile">
    <section class="identity" aria-label="账号资料">
      <WorkAvatar class="avatar" :name="work.name" />
      <div>
        <h2>{{ work.name }}<span>工号 {{ work.employeeNo }}</span></h2>
        <p>{{ work.role }} · 兼班组长审批（演示）</p>
        <p class="group">所属组　{{ work.group }}</p>
      </div>
    </section>

    <section class="mw-card phone" aria-label="话务">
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
        <span class="number">{{ work.callback ? maskPhone(work.callback) : '未设置' }}</span>
        <RightOutlined aria-hidden="true" />
      </button>
    </section>

    <button type="button" class="mw-card logout" aria-haspopup="dialog" @click="confirmingLogout = true">
      退出登录
    </button>
    <p class="hint">仅供演示，操作不会同步到 PC，回拨不会实际拨出。</p>

    <SignSheet v-if="editingCallback" callback-only @close="editingCallback = false" />
    <WorkSheet v-if="confirmingLogout" title="退出登录" @close="confirmingLogout = false">
      <div class="confirmation">
        <p>确定退出当前账号（{{ work.name }}）吗？</p>
        <p v-if="work.signedIn">退出时会同步签出话务。</p>
        <p v-if="draftCount" class="warning">退出后会清除本地暂存的 {{ draftCount }} 份处理草稿，无法恢复。</p>
      </div>
      <div class="actions">
        <button type="button" class="mw-secondary" @click="confirmingLogout = false">取消</button>
        <button type="button" class="mw-primary confirm" @click="confirmLogout">确认退出</button>
      </div>
    </WorkSheet>
  </div>
</template>

<style scoped>
.profile { gap: 14px; font-size: var(--mw-font-body); font-variant-numeric: tabular-nums; }
.identity, .phone-state, .callback, h2, .state { display: flex; align-items: center; }
.identity { gap: 14px; padding: 8px 6px; }
h2 { flex-wrap: wrap; gap: 4px 8px; font-size: var(--mw-font-title); font-weight: 600; }
.identity h2 span, .hint { font-size: var(--mw-font-meta); font-weight: 400; color: var(--mw-muted); }
.identity p { margin-top: 3px; color: #495c78; }
.identity .group { color: var(--mw-muted); }
.avatar {
  width: 56px;
  height: 56px;
}
.phone { padding-block: 0; }
.phone-state { justify-content: space-between; gap: 10px; padding-block: 10px; }
.phone-state button { flex: none; min-width: 76px; }
.phone .anticon { font-size: 19px; color: var(--mw-blue); }
.state { gap: 5px; font-size: var(--mw-font-meta); font-weight: 500; color: var(--mw-muted); }
.state::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: #9ca3af; }
.state.online { color: #127759; }
.state.online::before { background: #10b981; }
.callback { width: 100%; gap: 8px; min-height: 54px; border-top: 1px solid var(--mw-line); font-size: var(--mw-font-body); }
.callback .number { margin-left: auto; color: var(--mw-muted); white-space: nowrap; }
.callback .anticon:last-child { font-size: 13px; color: #96a4b8; }
.callback:active { background: var(--mw-bg); }
.logout { min-height: 48px; margin-top: 6px; font-size: var(--mw-font-body); font-weight: 500; color: #dc2626; }
.logout:active { background: #fff1f1; }
.hint { padding: 0 6px; text-align: center; }
.confirmation { display: grid; gap: 6px; }
.warning { color: #bf273a; }
.actions { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 20px; }
.actions .mw-secondary { font-size: var(--mw-font-compact); background: var(--mw-bg); color: var(--mw-text); }
.confirm { font-size: var(--mw-font-title); background: #dc2626; }
.confirm:active { background: #b91c1c; }
</style>
