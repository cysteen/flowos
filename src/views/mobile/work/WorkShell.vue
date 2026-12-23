<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch, watchPostEffect } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { CustomerServiceOutlined, DownOutlined } from '@ant-design/icons-vue';
import { useMobileWork } from './model';
import type { MobileProfile } from './mobileRoles';
import WorkAvatar from './WorkAvatar.vue';
import WorkRoleSheet from './WorkRoleSheet.vue';
import WorkList from './WorkList.vue';
import WorkDetail from './WorkDetail.vue';
import WorkApprovals from './WorkApprovals.vue';
import { useMobileApprovals } from './mobileApprovals';
import WorkMe from './WorkMe.vue';
import SignSheet from './SignSheet.vue';
import './work.css';

const route = useRoute();
const router = useRouter();
const work = useMobileWork();
const approvals = useMobileApprovals();
const tabs = computed(() => [
  ...(work.hasDesk ? [{ name: 'm-tickets', label: '工作台' }] : []),
  { name: 'm-query', label: '查询中心' },
  ...(work.hasApproval ? [{ name: 'm-approvals', label: '审批' }] : []),
  { name: 'm-me', label: '我的' },
]);
const detail = computed(() => route.name === 'm-ticket-detail');
const isWorkbench = computed(() => route.name === 'm-tickets');
const visited = reactive(new Set<string>());
const choosing = ref(false);
const phoneOpen = ref(false);
const pages = ref<HTMLElement[]>([]);

watch(() => route.name, name => visited.add(String(name)), { immediate: true });

async function selectAccount(profile: MobileProfile) {
  // 详情只能经原有离开保护返回一级页，不能在编辑或确认期间直接换人。
  if (!choosing.value || detail.value) return;
  choosing.value = false;
  if (!work.switchRole(profile.role)) return;
  phoneOpen.value = false;
  visited.clear();
  const home = work.hasDesk ? 'm-tickets' : 'm-query';
  visited.add(home);
  // 先卸载面板和旧账号的缓存页，再替换路由。同一首页切换也要重建列表。
  await nextTick();
  await router.replace({ name: home });
}

async function logout() {
  work.logout();
  // 先卸载确认面板，避免其返回保护拦截已确认的退出。
  await nextTick();
  await router.replace({ name: 'm-login' });
}

function scrollToTop(event: MouseEvent) {
  event.preventDefault();
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  pages.value.find(page => !page.inert)?.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
}

// 面板打开时，提示也要显示在原生对话框上方。
const toast = ref<HTMLElement>();
watchPostEffect(() => toast.value?.showPopover?.());
</script>

<template>
  <div v-if="work.loggedIn" class="mw-shell">
    <div :key="work.roleKey" class="mw-frame">
      <div class="mw-pages" :inert="detail">
        <header class="mw-top" :aria-label="isWorkbench ? '工作台' : undefined">
          <h1 v-if="!isWorkbench">{{ route.meta.title }}</h1>
          <button
            v-if="isWorkbench || (!work.hasDesk && route.name === 'm-query')"
            class="mw-identity" :class="{ 'mw-compact-account': !isWorkbench }"
            type="button" aria-haspopup="dialog" :aria-expanded="choosing"
            :aria-label="work.name + '，切换演示账号'"
            @click="choosing = true"
          >
            <WorkAvatar class="mw-avatar" :name="work.name" />
            <span class="mw-name">
              <strong>{{ work.name }}</strong>
              <DownOutlined aria-hidden="true" />
            </span>
          </button>
          <button
            v-if="work.hasDesk && work.hasVoice && route.name !== 'm-me'" type="button" class="mw-sign" aria-haspopup="dialog" :aria-expanded="phoneOpen"
            :aria-label="work.signedIn ? '已签入，查看话务设置' : '话务签入'" @click="phoneOpen = true"
          >
            <span v-if="work.signedIn" class="mw-phone online">
              <span class="mw-online-dot" aria-hidden="true"></span><span>已签入</span><DownOutlined aria-hidden="true" />
            </span>
            <span v-else class="mw-phone"><CustomerServiceOutlined aria-hidden="true" /><span>签入</span></span>
          </button>
        </header>

        <!-- 每页首次访问才挂载。切页时保留布局和独立滚动位置，隐藏页不接收焦点。 -->
        <main v-for="tab in tabs" :key="tab.name" ref="pages" class="mw-main" :inert="route.name !== tab.name">
          <template v-if="visited.has(tab.name)">
            <WorkMe v-if="tab.name === 'm-me'" @account="choosing = true" @phone="phoneOpen = true" @logout="logout" />
            <WorkApprovals v-else-if="tab.name === 'm-approvals'" @ticket="no => router.push({ name: 'm-ticket-detail', params: { no }, query: { from: 'approvals' } })" />
            <WorkList v-else :key="tab.name" :query-mode="tab.name === 'm-query'" />
          </template>
        </main>

        <nav class="mw-nav" aria-label="移动工单">
          <RouterLink v-for="tab in tabs" :key="tab.name" v-slot="{ href, navigate, isExactActive }" :to="{ name: tab.name }" custom>
            <a
              :href="href" :aria-current="isExactActive ? 'page' : undefined"
              @click="isExactActive ? scrollToTop($event) : navigate($event)"
            >
              <svg class="mw-nav-icon" viewBox="0 0 24 24" aria-hidden="true">
                <g v-if="tab.name === 'm-tickets'">
                  <rect v-for="(pos, i) in [[3,3], [14,3], [3,14], [14,14]]" :key="i"
                    :x="pos[0]" :y="pos[1]" width="7" height="7" rx="2" />
                </g>
                <g v-else-if="tab.name === 'm-query'">
                  <circle cx="10.5" cy="10.5" r="7.6" />
                  <path d="M16 16l5 5" stroke-width="2.3" />
                  <path d="M7.5 9h6m-6 3.5h3.6" :stroke="isExactActive ? 'white' : 'currentColor'" />
                </g>
                <g v-else-if="tab.name === 'm-approvals'">
                  <rect x="4" y="4" width="16" height="17" rx="3" />
                  <rect x="8" y="2" width="8" height="4" rx="1.5" fill="white" />
                  <path d="m8 13 3 3 5-6" fill="none" :stroke="isExactActive ? 'white' : 'currentColor'" />
                </g>
                <g v-else>
                  <circle cx="12" cy="7.3" r="4.3" />
                  <path d="M3.5 20c0-3.6 3.8-5.5 8.5-5.5s8.5 1.9 8.5 5.5c0 .7-.6 1-1.4 1H4.9c-.8 0-1.4-.3-1.4-1Z" />
                </g>
              </svg>
              <span>{{ tab.label }}</span>
              <span v-if="tab.name === 'm-approvals' && approvals.canApprove && approvals.count" class="mw-approval-count" :aria-label="approvals.count + '条待我审批'">{{ approvals.count > 99 ? '99+' : approvals.count }}</span>
            </a>
          </RouterLink>
        </nav>
      </div>

      <WorkDetail v-if="detail" :key="String(route.params.no)" />
      <WorkRoleSheet v-if="choosing && !detail" :current="work.roleKey" @select="selectAccount" @close="choosing = false" />
      <SignSheet v-if="work.hasVoice && phoneOpen" @close="phoneOpen = false" />
      <div v-if="work.toast" ref="toast" class="mw-toast" role="status" popover="manual">
        {{ work.toast }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.mw-compact-account strong { font-weight: 400; }
.mw-phone.online { font-size: var(--mw-font-meta); font-weight: 400; }
</style>
