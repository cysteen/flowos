<script setup lang="ts">
import { computed, ref } from 'vue';
import { CheckOutlined } from '@ant-design/icons-vue';
import { afterSalesProfile, mobileProfiles, type MobileProfile, type MobileRole } from './mobileRoles';
import { useMobileWork } from './model';
import WorkAvatar from './WorkAvatar.vue';
import WorkSheet from './WorkSheet.vue';

const props = defineProps<{ current: MobileRole }>();
const emit = defineEmits<{ close: []; select: [profile: MobileProfile] }>();
const work = useMobileWork();
const accounts = computed(() => work.profile === afterSalesProfile
  ? [afterSalesProfile, ...mobileProfiles.slice(1)] : mobileProfiles);
const pending = ref<MobileProfile>();

function choose(profile: MobileProfile) {
  if (profile.role === props.current) return emit('close');
  if (work.loggedIn && work.signedIn) pending.value = profile;
  else emit('select', profile);
}

function confirmSwitch() {
  if (pending.value) emit('select', pending.value);
}
</script>

<template>
  <WorkSheet :title="pending ? '确认切换账号' : '切换演示账号'" @close="emit('close')">
    <div v-if="pending" class="confirm">
      <p>切换到<strong>{{ pending.name }} · {{ pending.label }}</strong>？</p>
      <p v-if="work.signedIn">切换后会自动签出当前话务。</p>
      <div class="actions">
        <button class="mw-secondary" type="button" @click="pending = undefined">取消</button>
        <button class="mw-primary" type="button" @click="confirmSwitch">确认切换</button>
      </div>
    </div>
    <div v-else class="accounts">
      <template v-for="(item, i) in accounts" :key="item.role">
        <h3 v-if="item.section !== accounts[i - 1]?.section">{{ item.section }}</h3>
        <button type="button" :aria-pressed="item.role === current" @click="choose(item)">
          <WorkAvatar :name="item.name" class="avatar" />
          <span class="info">
            <span class="identity"><strong>{{ item.name }}</strong>{{ item.label }}</span>
            <span class="meta">{{ item.group }} · 工号 {{ item.employeeNo }}</span>
          </span>
          <CheckOutlined v-if="item.role === current" aria-hidden="true" />
        </button>
      </template>
    </div>
  </WorkSheet>
</template>

<style scoped>
.accounts, .confirm { text-align: left; }
.accounts h3 { margin: 12px 0 4px 6px; color: var(--mw-muted); font-size: var(--mw-font-title); font-weight: 600; }
.accounts h3:first-child { margin-top: 0; }
.accounts button {
  display: flex; align-items: center; gap: 10px; width: 100%; min-height: 60px;
  padding: 8px; text-align: left; border-radius: 10px;
}
.accounts button:active, .accounts button[aria-pressed="true"] { background: #edf4ff; }
.avatar { width: 36px; height: 36px; }
.info, .confirm p { font-size: var(--mw-font-body); font-weight: 400; }
.info { flex: 1; min-width: 0; }
.identity { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 8px; }
.identity strong, .confirm strong { font-weight: inherit; }
.meta, .confirm p + p { font-size: var(--mw-font-meta); font-weight: 400; color: var(--mw-muted); }
.meta { display: block; font-variant-numeric: tabular-nums; }
.accounts .anticon { color: var(--mw-blue); font-size: 18px; }
.confirm { display: grid; gap: 6px; }
.actions { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 14px; }
</style>
