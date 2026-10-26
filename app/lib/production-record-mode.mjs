export const RECORD_MODE_STATISTICS = 'statistics_only';
export const canRecordIndependentStatistics = user => user?.id === 'usr-azizi';
export const isStatisticsRecord = record => (record?.record_mode ?? record?.recordMode) === RECORD_MODE_STATISTICS;
