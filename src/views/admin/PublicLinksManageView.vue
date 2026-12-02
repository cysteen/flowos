<script setup lang="ts">
import { ref } from 'vue';
import { GlobalOutlined, SettingOutlined } from '@ant-design/icons-vue';
import { usePublicLinksStore } from '@/stores/publicLinks';
import { useTenantStore } from '@/stores/tenant';
import LinksManageModal from '@/components/personal-links/LinksManageModal.vue';
import PublicLinksSection from '@/components/public-links/PublicLinksSection.vue';
const store = usePublicLinksStore();
const tenant = useTenantStore();
const open = ref(false);
</script>
<template>
  <a-result v-if="!store.canWrite" status="403" title="暂无公共网站管理权限" sub-title="请联系本租户管理员维护公共网站。" />
  <div v-else class="public-manage-page">
    <header><div><h2><GlobalOutlined /> 公共网站管理</h2><p>{{ tenant.currentTenantName }} · 启用后供本租户用户使用，不占个人网址额度</p></div><a-button type="primary" @click="open = true"><SettingOutlined />维护公共网站</a-button></header>
    <a-alert v-if="store.loadError || store.conflict" show-icon type="warning" :message="store.loadError || '公共网站有更新，请重新加载'"><template #action><a-button size="small" @click="store.reload">重新加载</a-button></template></a-alert>
    <a-card title="已配置网站" :bordered="false"><a-table :data-source="store.links" row-key="id" size="middle" :pagination="{ pageSize: 10 }" :scroll="{ x: 680 }">
      <a-table-column title="顺序" key="sort" :width="72"><template #default="{ record }">{{ record.sort + 1 }}</template></a-table-column>
      <a-table-column title="名称" data-index="title" key="title" :width="160" ellipsis />
      <a-table-column title="网址" key="url" ellipsis><template #default="{ record }"><a :href="record.url" target="_blank" rel="noopener noreferrer" :title="record.url">{{ record.url }}</a></template></a-table-column>
      <a-table-column title="状态" key="enabled" :width="90"><template #default="{ record }"><a-tag :color="record.enabled !== false ? 'green' : 'default'">{{ record.enabled !== false ? '启用' : '停用' }}</a-tag></template></a-table-column>
      <a-table-column title="适用范围" key="scope" :width="130"><template #default>本租户全部用户</template></a-table-column>
    </a-table></a-card>
    <a-card title="用户入口预览" :bordered="false"><PublicLinksSection /></a-card>
    <LinksManageModal v-model:open="open" :store="store" title="维护公共网站" subtitle="本租户共享 · 停用后用户入口不展示" public-mode />
  </div>
</template>
<style scoped>
.public-manage-page{display:flex;flex-direction:column;gap:16px;padding:20px;max-width:1440px;margin:0 auto}.public-manage-page header{display:flex;align-items:center;justify-content:space-between;gap:16px}.public-manage-page h2{font-size:18px;font-weight:600;margin:0 0 6px}.public-manage-page p{color:#6b7280;font-size:12px;margin:0}@media(max-width:700px){.public-manage-page header{align-items:flex-start;flex-direction:column}.public-manage-page{padding:12px}}
</style>
