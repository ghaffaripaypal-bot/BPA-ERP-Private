export const RECORD_MODE_STATISTICS = 'statistics_only';
export const canRecordIndependentStatistics = user => ['usr-azizi','usr-yazdan'].includes(user?.id);
export const requiresOperationalModuleEntry = user => user?.id === 'usr-azizi';
export function productionRecordModeForUser(user, savedMode) {
 if (!canRecordIndependentStatistics(user)) return 'operational';
 if ([RECORD_MODE_STATISTICS,'operational'].includes(savedMode)) return savedMode;
 return user.id === 'usr-azizi' ? RECORD_MODE_STATISTICS : 'operational';
}
export const isStatisticsRecord = record => (record?.record_mode ?? record?.recordMode) === RECORD_MODE_STATISTICS;
