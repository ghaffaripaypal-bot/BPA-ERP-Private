export type PersonnelIdentity = {
  id: string;
  personnelNo?: string;
  deviceCode?: string;
  fullName: string;
};

export function normalizePersonnelIdentity(value: unknown): string;
export function findPersonnelIdentityMatch<T extends PersonnelIdentity>(personnel: T[], deviceCode: unknown, personnelName: unknown): T | undefined;
export function extractAttendanceBlockIdentity(headerRows: unknown[][]): { deviceCode: string; personnelName: string };
export function isDailyLeaveStatus(value: unknown): boolean;
