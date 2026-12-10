<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { message } from 'ant-design-vue';
import { PoweroffOutlined } from '@ant-design/icons-vue';
import OpActionModal from '@/views/tickets/components/operation/OpActionModal.vue';
import AdminPageHeader from '@/components/admin/AdminPageHeader.vue';
import { adminNavActiveKey } from '@/config/adminNav';
import { useDispatchStore } from '@/stores/dispatch';
import DispatchMonitorPanel from './dispatch/DispatchMonitorPanel.vue';
import DispatchStrategyPanel from './dispatch/DispatchStrategyPanel.vue';
import AgentProfilePanel from './dispatch/AgentProfilePanel.vue';
import DispatchLogPanel from './dispatch/DispatchLogPanel.vue';

// 【1215】智能分派四页：工作流确定处理组，本模块负责组内分派。
const route = useRoute();
const router = useRouter();
const store = useDispatchStore();

const DISPATCH_PAGE_META: Record<string, { title: string; subtitle: string }> = {
  'dispatch-monitor': { title: '分派监控', subtitle: '查看各处理组的分派效果、待分派工单和处理人负载。' },
  'dispatch-strategy': { title: '分派策略', subtitle: '设置处理组分派方式与分派规则；现有工作流仍负责确定处理组。' },
  'dispatch-profile': { title: '坐席画像', subtitle: '查看并维护坐席的个人技能、熟练度、个人上限与接收派单开关。' },
  'dispatch-log': { title: '派单日志', subtitle: '按工单查看每次派单结果、处理人与未派出原因；支持筛选与导出。' },
};
const routeKey = computed(() => adminNavActiveKey(route.path));
const pageKey = computed(() => (DISPATCH_PAGE_META[routeKey.value] ? routeKey.value : 'dispatch-monitor'));
const pageHeader = computed(() => DISPATCH_PAGE_META[pageKey.value]);

const strategyTab = computed({
  get: () => (typeof route.query.tab === 'string' ? route.query.tab : 'groups'),
  set: (v: string) => {
    if (route.query.tab === v) return;
    router.replace({ path: route.path, query: { ...route.query, tab: v } });
  },
});

const globalEnabled = computed(() => store.globalEffectiveMode() !== '人工派单');
const latestGlobalAudit = computed(() => [...store.audits].reverse()
  .find((item) => item.kind === '派单方式' && item.target === '全局'));
const latestGlobalAuditText = computed(() => {
  const audit = latestGlobalAudit.value;
  const base = `最近操作：${audit?.operator || '系统'} · ${audit?.at || '—'}`;
  return audit?.reason ? `${base} · ${audit.reason}` : base;
});
const globalOpen = ref(false);
const globalTarget = ref(false);
const globalReason = ref('');

function openGlobalSwitch(target: boolean) {
  if (target === globalEnabled.value) return;
  globalTarget.value = target;
  globalReason.value = '';
  globalOpen.value = true;
}

function saveGlobalSwitch() {
  if (!globalReason.value.trim()) { message.error('请填写操作原因'); return; }
  const actor = store.currentActor();
  const result = store.setGlobalMode(globalTarget.value ? '自动派单' : '人工派单', globalReason.value, actor.actorName || '当前用户');
  if (!result.ok) { message.error(result.message); return; }
  globalOpen.value = false;
  message.success(globalTarget.value ? '智能分派已启用' : '智能分派已关闭');
}

</script>

<template>
  <div class="dispatch-config" :class="{ 'is-compact-header': pageKey !== 'dispatch-monitor', 'is-group-list': pageKey === 'dispatch-strategy' && ['groups', 'cap'].includes(strategyTab) }">
    <!-- 分派监控的页头带筛选，由面板自行渲染 -->
    <AdminPageHeader v-if="pageKey !== 'dispatch-monitor'" :title="pageHeader.title" :subtitle="pageHeader.subtitle">
      <template v-if="pageKey === 'dispatch-strategy'" #actions>
        <div class="dispatch-global-control" :class="{ paused: !globalEnabled }">
          <a-tooltip :title="latestGlobalAuditText" placement="bottomRight">
            <span class="dispatch-global-label">智能分派全局开关</span>
          </a-tooltip>
          <span class="dispatch-global-status" :class="{ paused: !globalEnabled }">{{ globalEnabled ? '已启用' : '已关闭' }}</span>
          <a-switch
            :checked="globalEnabled"
            :aria-label="globalEnabled ? '关闭智能分派' : '启用智能分派'"
            @change="(checked) => openGlobalSwitch(Boolean(checked))"
          />
        </div>
      </template>
    </AdminPageHeader>
    <DispatchMonitorPanel v-if="pageKey === 'dispatch-monitor'" :title="pageHeader.title" :subtitle="pageHeader.subtitle" />
    <DispatchStrategyPanel v-else-if="pageKey === 'dispatch-strategy'" v-model:tab="strategyTab" />
    <DispatchLogPanel v-else-if="pageKey === 'dispatch-log'" />
    <AgentProfilePanel v-else />

    <OpActionModal :icon="PoweroffOutlined"
      v-model:open="globalOpen"
      :title="globalTarget ? '启用智能分派' : '关闭智能分派'"
      :ok-text="globalTarget ? '确认启用' : '确认关闭'"
      :ok-tone="globalTarget ? 'primary' : 'danger'"
      :tone="globalTarget ? 'primary' : 'warn'"
      @ok="saveGlobalSwitch"
    >
      <a-alert
        :type="globalTarget ? 'info' : 'warning'"
        show-icon
        :message="globalTarget ? '启用后，处理组将按各自分派方式和分派规则执行。' : '关闭后，新进入处理组的工单不再执行自动选人。'"
      />
      <a-form layout="vertical" class="global-confirm-form">
        <a-form-item label="操作原因" required>
          <a-textarea v-model:value="globalReason" :rows="3" :maxlength="200" show-count placeholder="请输入操作原因" />
        </a-form-item>
      </a-form>
    </OpActionModal>
  </div>
</template>

<style scoped>
.dispatch-config { display: flex; flex-direction: column; gap: 8px; padding: 16px 24px; }
.dispatch-config.is-group-list { height: 100%; min-height: 0; }
/* 分派监控外各子页：页头与正文紧挨（监控页头在面板内单独控距） */
.dispatch-config.is-compact-header { gap: 0; }
.dispatch-config.is-compact-header :deep(.admin-page-header) { margin-bottom: 12px; }
.dispatch-config.is-compact-header :deep(.admin-page-header .aph-sub) { max-width: 52em; line-height: 20px; }
.dispatch-global-control { display: inline-flex; align-items: center; gap: 14px; min-height: 48px; padding: 10px 14px; border: none; background: transparent; white-space: nowrap; }
.dispatch-global-label { color: #374151; font-size: 14px; font-weight: 600; cursor: help; }
.dispatch-global-status { display: inline-flex; align-items: center; gap: 6px; color: #64748b; font-size: 12px; }
.dispatch-global-status::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: #22c55e; }
.dispatch-global-control :deep(.ant-switch) { min-width: 44px; }
.dispatch-global-status.paused { color: #64748b; }
.dispatch-global-status.paused::before { background: #f59e0b; }
.global-confirm-form { margin-top: 16px; }
@media (max-width: 760px) {
  .dispatch-config.is-compact-header :deep(.admin-page-header) { align-items: flex-start; flex-wrap: wrap; }
  .dispatch-config.is-compact-header :deep(.admin-page-header .aph-actions) { width: 100%; justify-content: flex-end; }
}
</style>
