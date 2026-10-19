export type PerformanceTotals={submitted:number;rated:number;unrated:number;average:number|null};
export type PerformanceMonth=PerformanceTotals&{month:string};
export type PerformancePerson=PerformanceTotals&{userId:string;authorName:string;months:PerformanceMonth[];trend:{reportDate:string;score:number|null}[]};
export type ReportPerformanceData={totals:PerformanceTotals;invalidDates:number;monthly:PerformanceMonth[];people:PerformancePerson[]};
export function buildReportPerformance(rows:{userId:string;authorName:string;reportDate:string;score:number|null}[]):ReportPerformanceData;
