export interface RiskHistoryScope {
  authorizedTenantIds: string[];
  managedGroupNames: string[];
}

export function resolveRiskHistoryScope(
  platformAuthorizations: Record<string, RiskHistoryScope>,
  account: string,
  currentTenantId: string | null,
  currentManagedGroupNames: string[],
  isPlatformUser: boolean,
): RiskHistoryScope {
  if (isPlatformUser) {
    const configured = platformAuthorizations[account.trim()];
    return configured
      ? {
          authorizedTenantIds: [...configured.authorizedTenantIds],
          managedGroupNames: [...configured.managedGroupNames],
        }
      : { authorizedTenantIds: [], managedGroupNames: [] };
  }
  return {
    authorizedTenantIds: currentTenantId ? [currentTenantId] : [],
    managedGroupNames: [...new Set(currentManagedGroupNames)],
  };
}

export interface StableIdentityDirectoryEntry {
  accountId: string;
  domainAccount: string;
  displayName: string;
}

export function resolveStableIdentityAccount(
  directory: StableIdentityDirectoryEntry[],
  value: string | null | undefined,
  isActive: (accountId: string) => boolean,
): string | null {
  const normalized = value?.trim();
  if (!normalized) return null;
  const exact = directory.find((item) => item.accountId === normalized || item.domainAccount === normalized);
  if (exact) return isActive(exact.accountId) ? exact.accountId : null;
  const displayMatches = directory.filter((item) => item.displayName === normalized && isActive(item.accountId));
  return displayMatches.length === 1 ? displayMatches[0].accountId : null;
}

export function riskReminderOccurrence(
  tenantId: string,
  reportId: string,
  ticketNo: string,
  createdAt: string,
): string {
  return JSON.stringify([tenantId, reportId, ticketNo, createdAt]);
}
