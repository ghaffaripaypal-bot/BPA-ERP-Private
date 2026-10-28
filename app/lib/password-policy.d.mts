export const CURRENT_PASSWORD_POLICY_VERSION: 1;
export type PasswordAuthority = { isOwner?: boolean; financeView?: boolean; financeRecord?: boolean; financeEdit?: boolean; purchaseApprove?: boolean };
export type PasswordPolicyResult = { valid: boolean; code: 'WEAK_PASSWORD' | null; minLength: number; length: number; conditions: { length: boolean; uncommon: boolean; excludesUsername: boolean; excludesMobile: boolean }; reasons: string[]; strength: 'weak' | 'acceptable' | 'longer' };
export function evaluateNewPassword(password: unknown, context?: {username?: string; mobile?: string; authority?: PasswordAuthority; minLength?: 10 | 12}): PasswordPolicyResult;
export function passwordPolicyErrorPayload(error: unknown): {code: 'WEAK_PASSWORD'; reasons: string[]; minLength: number} | null;
