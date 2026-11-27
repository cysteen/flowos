import { LOGIN_ACCOUNTS } from '@/mock/loginAccounts';
import { getMembershipsForAccount, getTenantProfile } from '@/mock/tenantMembership';
import { mockUserFor } from '@/mock/users';
import { resolveStableIdentityAccount } from '@/domain/experienceOptimization';

export interface NotificationIdentity {
  accountId: string;
  domainAccount: string;
  displayName: string;
}

const DIRECTORY: NotificationIdentity[] = LOGIN_ACCOUNTS.map((account) => {
  const user = mockUserFor(account.roleKey, account.post);
  return {
    accountId: account.account,
    domainAccount: user.domainAccount?.trim() || account.account,
    displayName: user.name,
  };
});

function isActiveInTenant(accountId: string, tenantId: string): boolean {
  const memberships = getMembershipsForAccount(accountId);
  if (tenantId === 'platform') return memberships.length === 0;
  const membership = memberships.find((item) => item.tenantId === tenantId);
  if (!membership) return false;
  return getTenantProfile(tenantId).status === '正常';
}

/**
 * Resolve a display name/domain account/login account to a stable account id.
 * Unresolvable, departed, disabled-tenant and cross-tenant recipients fail closed.
 */
export function resolveActiveNotificationIdentity(
  value: string | null | undefined,
  tenantId: string,
): NotificationIdentity | null {
  const accountId = resolveStableNotificationAccount(value, tenantId);
  if (!accountId) return null;
  const identity = DIRECTORY.find((item) => item.accountId === accountId);
  if (!identity || !isActiveInTenant(identity.accountId, tenantId)) return null;
  return identity;
}

/**
 * 提交前把账号、域账号或显示名收敛为稳定账号ID。显示名重名时拒绝猜测，避免通知错人。
 */
export function resolveStableNotificationAccount(
  value: string | null | undefined,
  tenantId: string,
): string | null {
  return resolveStableIdentityAccount(
    DIRECTORY,
    value,
    (accountId) => isActiveInTenant(accountId, tenantId),
  );
}

