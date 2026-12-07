<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { message } from 'ant-design-vue';
import {
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  BellOutlined,
  QuestionCircleOutlined,
  FullscreenOutlined,
  FullscreenExitOutlined,
  DownOutlined,
  CheckOutlined,
} from '@ant-design/icons-vue';
import AgentCtiBar from './AgentCtiBar.vue';
import GlobalSearch from './GlobalSearch.vue';
import { useUserStore } from '@/stores/user';
import { useTenantStore } from '@/stores/tenant';
import { useAdminTabsStore } from '@/stores/adminTabs';
import { useWorkspaceTabsStore } from '@/stores/workspaceTabs';
import { ROLE_OPTION_GROUPS, isRoleKey, ROLES, CTI_BAR_ROLES, adminHomePath, canAccessAdminItem } from '@/config/roles';
import { firstMenuPath, NAV_ITEMS } from '@/config/navigation';
import { adminNavActiveKey } from '@/config/adminNav';
import { DEFAULT_BRAND_LOGO_URL } from '@/constants/brand';
import { confirmPublicLinksContextChange } from '@/components/personal-links/contextGuard';
import { useNotifyLogStore, type RuntimeNotifyRecord } from '@/stores/notifyLog';
import { useDerivedTicketStore } from '@/stores/derivedTickets';
import { TICKETS } from '@/mock/tickets';
import { canLocateTicketInQueryCenter, canViewTicketDetail } from '@/views/tickets/types/ticketAccess';
import PersonalLinksHeaderTool from '@/components/personal-links/PersonalLinksHeaderTool.vue';

defineProps<{ collapsed: boolean }>();
const emit = defineEmits<{ toggle: [] }>();

const user = useUserStore();
const tenant = useTenantStore();
const route = useRoute();
const router = useRouter();
const notifyLog = useNotifyLogStore();
const derivedTickets = useDerivedTicketStore();
const inboxOpen = ref(false);
const inboxTenantId = computed(() => tenant.currentTenantId ?? 't1');
const inboxItems = computed(() => notifyLog.inboxFor(inboxTenantId.value, user.account));
const inboxUnread = computed(() => notifyLog.unreadCount(inboxTenantId.value, user.account));

const logoUrl = DEFAULT_BRAND_LOGO_URL;

function openInboxItem(record: RuntimeNotifyRecord) {
  if (!notifyLog.markRead(record.id, inboxTenantId.value, user.account)) {
    message.warning('当前账号无权读取该消息');
    return;
  }
  const ticketNo = record.targetTicketNo ?? record.ticketNo;
  const ticket = TICKETS.find((item) => item.no === ticketNo) ?? derivedTickets.find(ticketNo);
  if (!ticket) {
    message.warning('目标工单已删除或不可用');
    return;
  }
  const canView = canViewTicketDetail(ticket, {
    roleKey: user.roleKey,
    userName: user.name,
    groups: user.groups,
    canUseTickets: user.canAccess('tickets'),
    canUseQueryCenter: user.canAccess('query-center'),
    readonlyTickets: user.role.readonlyTickets,
  });
  if (user.canAccess('tickets') && canView) {
    inboxOpen.value = false;
    router.push('/tickets/' + encodeURIComponent(ticketNo));
    return;
  }
  if (canLocateTicketInQueryCenter({
    roleKey: user.roleKey,
    userName: user.name,
    groups: user.groups,
    canUseTickets: user.canAccess('tickets'),
    canUseQueryCenter: user.canAccess('query-center'),
    readonlyTickets: user.role.readonlyTickets,
  })) {
    inboxOpen.value = false;
    router.push({ path: '/query', query: { kw: ticketNo } });
    return;
  }
  if (!canView) {
    message.warning('当前账号无权查看目标工单');
    return;
  }
}

// 头部只显示角色名；租户信息在下拉的「切换租户」里体现，避免重复
const userSubtitle = computed(() => user.role.name);

/**
 * 话务条是否显示 —— 签入与外呼是联系客户类动作，收口给二线专员一侧。
 * 一线在系统外用呼叫中心自己的话务条；三线不接触客户；监控岗不办单。
 */
const showCtiBar = computed(() => CTI_BAR_ROLES.includes(user.roleKey));

/** 当前租户内可切换的演示角色（过滤掉不属于本租户的项） */
const roleOptionGroups = computed(() => ROLE_OPTION_GROUPS);

function afterContextChange() {
  if (route.path.startsWith('/admin') && !user.hasAdminEntry) {
    router.push(firstMenuPath(user.visibleMenus));
  } else if (route.path.startsWith('/admin') && !canAccessAdminItem(user.role, adminNavActiveKey(route.path))) {
    // 切到后台项白名单角色（如工单运营）：清掉白名单外的页签，回默认落点
    useAdminTabsStore().reset();
    router.push(adminHomePath(user.role));
  } else if (route.meta.menu && !user.canAccess(route.meta.menu as string)) {
    router.push(firstMenuPath(user.visibleMenus));
  }
}

function onMenuClick({ key }: { key: string | number }) {
  const k = String(key);

  if (k.startsWith('tenant:')) {
    switchTenant(k.slice('tenant:'.length));
    return;
  }

  if (isRoleKey(k)) {
    if (!user.switchDemoRole(k)) {
      message.warning('未找到该角色的演示账号');
      return;
    }
    useAdminTabsStore().reset();
    useWorkspaceTabsStore().reset();
    message.success(`已切换为「${user.role.name}」`);
    const roleHomeMenus: Record<string, string> = {
      'team-leader': 'team-board',
      'agent-l1': 'self-service',
      'xiaozhi-agent': 'self-service',
      'agent-l2': 'tickets',
      'tech-support': 'tickets',
      'complaint-handler': 'tickets',
      'complaint-supervisor': 'ops-risk-monitor',
      'ops-monitor': 'ops-ticket-monitor',
      'qa': 'query-center',
    };
    const preferred = NAV_ITEMS.find(item => item.key === roleHomeMenus[user.roleKey] && user.visibleMenus.includes(item.key));
    const destination = user.hasAdminEntry && !preferred
      ? adminHomePath(user.role)
      : preferred?.path ?? firstMenuPath(user.visibleMenus);
    window.location.replace(router.resolve(destination).href);
    return;
  }

  if (k === 'admin') {
    router.push(adminHomePath(user.role));
    return;
  }
  if (k === 'logout') {
    useAdminTabsStore().reset();
    useWorkspaceTabsStore().reset();
    user.logout();
    router.push('/login');
    return;
  }
  const map: Record<string, string> = {
    profile: '打开「个人设置」',
  };
  message.info(map[k] ?? '');
}

function tenantStatusLabel(status: string) {
  if (status === 'suspended') return '已停用';
  if (status === 'expired') return '已到期';
  return '';
}

const isFullscreen = ref(false);
const toolIconStyle = { fontSize: '16px', color: '#6B7280' };

function syncFullscreen() {
  isFullscreen.value = !!document.fullscreenElement;
}

async function toggleFullscreen() {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  } catch {
    message.warning('当前浏览器不支持全屏');
  }
}

onMounted(() => {
  document.addEventListener('fullscreenchange', syncFullscreen);
});

onUnmounted(() => {
  document.removeEventListener('fullscreenchange', syncFullscreen);
});

async function switchTenant(tenantId: string) {
  if (tenantId === tenant.currentTenantId) return;
  if (!tenant.canSwitchTo(tenantId)) {
    message.warning('该租户已停用，无法切换');
    return;
  }
  if (!await confirmPublicLinksContextChange()) return;
  const roleKey = user.switchTenant(tenantId);
  if (!roleKey) {
    message.error('切换租户失败');
    return;
  }
  useAdminTabsStore().reset();
  useWorkspaceTabsStore().reset();
  message.success(`已切换至「${tenant.currentTenantName}」· ${ROLES[roleKey].name}`);
  afterContextChange();
  if (route.path.startsWith('/admin')) {
    router.push('/admin/overview');
  } else {
    router.push(firstMenuPath(user.visibleMenus));
  }
}
</script>

<template>
  <div class="app-header-root">
  <header class="app-header">
    <!-- Logo 区（200，右边框分隔） -->
    <div class="logo-area">
      <img class="logo-icon" :src="logoUrl" alt="iFLY" />
      <div class="logo-text">
        <div class="logo-title">iFLY.FlowOS</div>
        <div class="logo-sub">智能工单流转平台</div>
      </div>
    </div>

    <div class="header-main">
      <!-- 折叠按钮 -->
      <div class="toggle" @click="emit('toggle')">
        <MenuUnfoldOutlined v-if="collapsed" :style="{ fontSize: '18px', color: '#6B7280' }" />
        <MenuFoldOutlined v-else :style="{ fontSize: '18px', color: '#6B7280' }" />
      </div>

      <!-- 二线专员 软电话(CTI) 状态条（替代原面包屑）。签入与外呼收口给二线一侧，判据见 CTI_BAR_ROLES -->
      <AgentCtiBar v-if="showCtiBar" />

      <div class="header-actions">
        <!-- 全局搜索：工单号 / 手机号 / 客户名 / 关键词 自动分流，避免"该去哪个页面查"的犹豫 -->
        <GlobalSearch />

        <!-- 工具图标 -->
        <div class="tools">
          <PersonalLinksHeaderTool />
          <a-popover v-model:open="inboxOpen" placement="bottomRight" trigger="click" overlay-class-name="notification-inbox-popover">
            <template #content>
              <section class="notification-inbox" aria-label="个人消息">
                <header class="notification-inbox__header">
                  <strong>个人消息</strong>
                  <span>{{ inboxUnread }} 条未读</span>
                </header>
                <div v-if="!inboxItems.length" class="notification-inbox__empty">暂无消息</div>
                <button
                  v-for="record in inboxItems"
                  :key="record.id"
                  type="button"
                  class="notification-inbox__item"
                  :class="{ unread: !(record.readByIds ?? []).includes(user.account) }"
                  @click="openInboxItem(record)"
                >
                  <span class="notification-inbox__dot" aria-hidden="true" />
                  <span class="notification-inbox__body">
                    <strong>{{ record.title }}</strong>
                    <span>{{ record.content }}</span>
                    <small>{{ record.when }}</small>
                  </span>
                </button>
              </section>
            </template>
            <a-badge :count="inboxUnread" :overflow-count="99" size="small">
              <button class="tool" type="button" title="个人消息" aria-label="个人消息">
                <BellOutlined :style="{ fontSize: '16px', color: '#6B7280' }" />
              </button>
            </a-badge>
          </a-popover>
          <div class="tool"><QuestionCircleOutlined :style="{ fontSize: '16px', color: '#6B7280' }" /></div>
          <div
            class="tool"
            role="button"
            tabindex="0"
            :title="isFullscreen ? '退出全屏 (Esc)' : '全屏'"
            :aria-label="isFullscreen ? '退出全屏' : '全屏'"
            @click="toggleFullscreen"
            @keydown.enter.prevent="toggleFullscreen"
          >
            <FullscreenExitOutlined v-if="isFullscreen" :style="toolIconStyle" />
            <FullscreenOutlined v-else :style="toolIconStyle" />
          </div>
        </div>

        <!-- 用户区 -->
        <a-dropdown placement="bottomRight">
          <div class="user" :class="{ 'has-tenant-switch': tenant.showTenantSwitcher }">
            <span class="user-av">{{ user.name.charAt(0) }}</span>
            <div class="user-meta">
              <div class="user-name">{{ user.name }}</div>
              <div class="user-role" :title="userSubtitle">{{ userSubtitle }}</div>
            </div>
            <DownOutlined :style="{ fontSize: '14px', color: '#9CA3AF' }" />
          </div>
          <template #overlay>
            <div class="user-dropdown-panel">
              <a-menu class="user-dropdown-menu" @click="onMenuClick">
                <a-menu-item key="profile">个人设置</a-menu-item>
              <a-sub-menu v-if="tenant.showTenantSwitcher" key="tenant" title="切换租户">
                <a-menu-item
                  v-for="t in tenant.tenantList"
                  :key="`tenant:${t.id}`"
                  :disabled="!t.selectable"
                >
                  <span class="tenant-item">
                    <span class="tenant-name">{{ t.name }}</span>
                    <span v-if="!t.selectable" class="tenant-tag">{{ tenantStatusLabel(t.status) }}</span>
                    <CheckOutlined v-else-if="t.id === tenant.currentTenantId" class="tenant-check" />
                  </span>
                </a-menu-item>
              </a-sub-menu>
              <a-sub-menu v-if="roleOptionGroups.length" key="role" title="切换演示角色">
                <template v-for="group in roleOptionGroups" :key="group.label">
                  <a-menu-item-group :title="group.label">
                    <a-menu-item v-for="r in group.options" :key="r.value">
                      {{ r.label }}
                    </a-menu-item>
                  </a-menu-item-group>
                </template>
              </a-sub-menu>
              <a-menu-item v-if="user.hasAdminEntry" key="admin">管理后台</a-menu-item>
              <a-menu-divider />
              <a-menu-item key="logout">退出登录</a-menu-item>
              </a-menu>
            </div>
          </template>
        </a-dropdown>
      </div>
    </div>
  </header>
  </div>
</template>

<style scoped>
.app-header-root {
  flex: none;
}
.app-header {
  display: flex;
  align-items: stretch;
  height: 56px;
  background: #fff;
  border-bottom: 1px solid #e5e7eb;
}

/* Logo 区 */
.logo-area {
  width: var(--flowos-sider-width);
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 20px;
  border-right: 1px solid #e5e7eb;
}
.logo-icon {
  width: 36px;
  height: 36px;
  object-fit: contain;
  flex: none;
}
.logo-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  line-height: 1.1;
}
.logo-title {
  font-size: 16px;
  font-weight: 800;
  color: #111827;
  letter-spacing: -0.16px;
}
.logo-sub {
  font-size: 10px;
  color: #9ca3af;
}

.header-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 16px 0 8px;
}

.toggle {
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  cursor: pointer;
}
.toggle:hover {
  background: #f3f4f6;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
  flex: none;
  min-width: 0;
}

.tools {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: none;
}
.tool {
  border: 0;
  padding: 0;
  background: transparent;
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  cursor: pointer;
}
.tool:hover {
  background: #f3f4f6;
}

.notification-inbox {
  width: 360px;
  max-height: 420px;
  overflow: auto;
}
.notification-inbox__header {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 4px 10px;
  background: #fff;
  border-bottom: 1px solid #eef0f3;
}
.notification-inbox__header strong {
  color: #111827;
  font-size: 14px;
}
.notification-inbox__header span,
.notification-inbox__body small {
  color: #8a94a6;
  font-size: 12px;
}
.notification-inbox__empty {
  padding: 36px 0;
  color: #8a94a6;
  text-align: center;
}
.notification-inbox__item {
  width: 100%;
  display: flex;
  gap: 10px;
  padding: 12px 4px;
  border: 0;
  border-bottom: 1px solid #f1f3f5;
  background: #fff;
  text-align: left;
  cursor: pointer;
}
.notification-inbox__item:hover {
  background: #f7f9fc;
}
.notification-inbox__dot {
  width: 6px;
  height: 6px;
  flex: none;
  margin-top: 6px;
  border-radius: 50%;
  background: transparent;
}
.notification-inbox__item.unread .notification-inbox__dot {
  background: #1a6fff;
}
.notification-inbox__body {
  min-width: 0;
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
}
.notification-inbox__body strong {
  color: #1f2937;
  font-size: 13px;
}
.notification-inbox__body > span {
  display: -webkit-box;
  overflow: hidden;
  color: #5f6b7a;
  font-size: 12px;
  line-height: 18px;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.user {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 4px 12px 4px 4px;
  border-radius: 10px;
  cursor: pointer;
  flex: none;
  max-width: 200px;
}
.user:hover {
  background: #f9fafb;
}
.user-av {
  width: 36px;
  height: 36px;
  flex: none;
  border-radius: 18px;
  background: #1a6fff;
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
}
.user-meta {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
  min-width: 0;
}
.user-name {
  font-size: 12px;
  font-weight: 600;
  color: #111827;
}
.user-role {
  font-size: 10px;
  color: #9ca3af;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 148px;
}

/* 「切换租户」子菜单项内的行布局（与「切换演示角色」同为 a-sub-menu，风格统一） */
.tenant-item {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 140px;
}
.tenant-name {
  flex: 1;
  font-size: 13px;
  color: #374151;
}
.tenant-tag {
  font-size: 10px;
  color: #9ca3af;
  background: #f3f4f6;
  padding: 1px 6px;
  border-radius: 4px;
}
.tenant-check {
  color: #1a6fff;
  font-size: 12px;
}
</style>

<style>
.user-dropdown-panel {
  min-width: 168px;
  background: #fff;
  border-radius: 8px;
  box-shadow:
    0 6px 16px 0 rgba(0, 0, 0, 0.08),
    0 3px 6px -4px rgba(0, 0, 0, 0.12);
}
.user-dropdown-menu.ant-dropdown-menu {
  min-width: 168px;
  box-shadow: none;
  border-radius: 0 0 8px 8px;
}
</style>
