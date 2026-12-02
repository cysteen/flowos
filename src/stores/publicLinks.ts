import { computed } from 'vue';
import { defineStore } from 'pinia';
import { useTenantStore } from '@/stores/tenant';
import { useUserStore } from '@/stores/user';
import { createLocalLinkCollection } from '@/components/personal-links/linkCollection';
/** 评审建议：仅租户管理员维护本租户；生产授权必须由服务端复核。 */
export const usePublicLinksStore = defineStore('publicLinks', () => {
  const user = useUserStore();
  const tenant = useTenantStore();
  const collection = createLocalLinkCollection({
    scope: () => user.isLoggedIn && !tenant.isPlatformUser ? tenant.currentTenantId ?? '' : '',
    storagePrefix: 'flowos_public_links',
    writable: () => user.roleKey === 'tenant-admin',
  });
  return { ...collection, visibleLinks: computed(() => collection.links.value.filter(row => row.enabled !== false)) };
});
