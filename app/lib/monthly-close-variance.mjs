import {sameProductionMonth} from './production-period.mjs';

export function monthlyCloseHasVariance(row){
 return Number(row.production)!==Number(row.target)||Number(row.packed)!==Number(row.production)||Number(row.finalReceived)!==Number(row.packed);
}

export function monthlyReportExportReady(report,selectedMonth,loading=false){
 return Boolean(report&&!loading&&sameProductionMonth(report.planMonth,selectedMonth));
}

export function monthlyReportExportName(report){
 return `BPA-Month-${String(report.planMonth||'').replaceAll('/','-')}.xlsx`;
}
