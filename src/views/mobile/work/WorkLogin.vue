<script setup lang="ts">
import { useMobileWork } from './model';
import WorkAvatar from './WorkAvatar.vue';
import './work.css';

const emit = defineEmits<{ login: [] }>();
const work = useMobileWork();
</script>

<template>
  <div class="mw-shell">
    <main class="mw-frame login">
      <div class="content">
        <h1>移动工单</h1>
        <section aria-label="演示账号">
          <WorkAvatar class="avatar" :name="work.name" />
          <h2>{{ work.name }}</h2>
          <p class="account">
            <span>{{ work.group }}</span>
            <span>工号 {{ work.employeeNo }}</span>
          </p>
        </section>
        <button class="mw-primary" type="button" @click="emit('login')">登录</button>
        <p class="note">使用演示账号登录，操作不会影响真实工单。</p>
      </div>
    </main>
  </div>
</template>

<style scoped>
.login {
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: calc(32px + env(safe-area-inset-top, 0px)) 24px calc(32px + env(safe-area-inset-bottom, 0px));
  background: linear-gradient(180deg, #e5efff, #f8fbff 38%, var(--mw-bg) 80%);
  text-align: center;
}
.content { margin: auto 0; }
h1 { font-size: 28px; line-height: 38px; font-weight: 650; color: #10213d; }
.avatar {
  width: 76px;
  height: 76px;
  margin: clamp(28px, 6vh, 56px) auto 14px;
  box-shadow: 0 4px 14px rgb(36 81 148 / 10%);
}
h2 { font-size: var(--mw-font-title); font-weight: 600; line-height: 24px; }
.account {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 2px 16px;
  margin-top: 4px;
  color: var(--mw-muted);
  font-size: var(--mw-font-body);
  font-variant-numeric: tabular-nums;
}
.login .mw-primary {
  width: 100%;
  min-height: 48px;
  margin-top: clamp(28px, 6vh, 56px);
  border-radius: 12px;
  font-size: var(--mw-font-title);
}
.note { margin-top: 12px; font-size: var(--mw-font-meta); color: var(--mw-muted); }
@media (prefers-reduced-motion: no-preference) {
  .mw-primary { transition: transform .14s ease, background-color .14s ease; }
  .mw-primary:active { transform: scale(.985); }
}
</style>
