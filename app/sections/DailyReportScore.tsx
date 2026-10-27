'use client';
export type ReportReview={id:string;status:string;reviewScore?:number|null;reviewScoreBand?:number|null;reviewApproved?:number|boolean;reviewRevision?:number;reviewedAt?:string|null;reviewedByName?:string|null};
export const reportScoreLabel=(report:Pick<ReportReview,'reviewScore'|'reviewScoreBand'>)=>report.reviewScoreBand?`${((report.reviewScoreBand-1)*20).toLocaleString('fa-IR')} تا ${(report.reviewScoreBand*20).toLocaleString('fa-IR')}٪`:report.reviewScore===null||report.reviewScore===undefined?'هنوز ارزیابی نشده':`${report.reviewScore.toLocaleString('fa-IR')}٪`;
export {DailyReportApproval as DailyReportScore} from "./DailyReportApproval";
