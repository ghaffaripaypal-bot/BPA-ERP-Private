export type ExitPermitCapabilities = {
  canView: boolean;
  canCreate: boolean;
  canWarehouse: boolean;
  canSecurity: boolean;
  canManagement: boolean;
  canPrint: boolean;
  canSeeAll: boolean;
};

export function canViewExitPermits(user: unknown): boolean;
export function canCreateExitPermit(user: unknown): boolean;
export function canWarehouseExitPermit(user: unknown): boolean;
export function canSecurityExitPermit(user: unknown): boolean;
export function canManagementExitPermit(user: unknown): boolean;
export function canPrintExitPermit(user: unknown): boolean;
export function exitPermitCapabilities(user: unknown): ExitPermitCapabilities;
