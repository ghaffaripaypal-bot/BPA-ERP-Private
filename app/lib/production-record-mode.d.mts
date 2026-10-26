export const RECORD_MODE_STATISTICS: 'statistics_only';
export function canRecordIndependentStatistics(user: {id?: string} | null | undefined): boolean;
export function isStatisticsRecord(record: {record_mode?: string; recordMode?: string} | null | undefined): boolean;
