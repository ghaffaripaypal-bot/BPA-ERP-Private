export const RECORD_MODE_STATISTICS: 'statistics_only';
export function canRecordIndependentStatistics(user: {id?: string} | null | undefined): boolean;
export function requiresOperationalModuleEntry(user: {id?: string} | null | undefined): boolean;
export function productionRecordModeForUser(user: {id?: string} | null | undefined, savedMode?: unknown): 'statistics_only' | 'operational';
export function isStatisticsRecord(record: {record_mode?: string; recordMode?: string} | null | undefined): boolean;
