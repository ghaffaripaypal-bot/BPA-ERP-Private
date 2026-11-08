import {flowReportScope,permissionAllows} from './access-policy.mjs';
export const canReadFlowReport = user => Boolean(user&&permissionAllows(user,flowReportScope,'view'));
export const canExportFlowReport = user => Boolean(user&&permissionAllows(user,flowReportScope,'export'));
