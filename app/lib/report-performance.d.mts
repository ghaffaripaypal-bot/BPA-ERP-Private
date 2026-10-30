export type PerformanceTotals={submitted:number;rated:number;unrated:number;average:number|null;averageLower:number|null;averageUpper:number|null;bandRated:number};
export type PerformanceMonth=PerformanceTotals&{month:string};
export type PerformancePerson=PerformanceTotals&{userId:string;authorName:string;months:PerformanceMonth[];trend:{reportDate:string;score:number|null;scoreBand:number|null;scoreLower:number|null;scoreUpper:number|null}[]};
export type ReportPerformanceData={totals:PerformanceTotals;invalidDates:number;monthly:PerformanceMonth[];people:PerformancePerson[]};
export function buildReportPerformance(rows:{userId:string;authorName:string;reportDate:string;score:number|null;scoreBand?:number|null}[]):ReportPerformanceData;
