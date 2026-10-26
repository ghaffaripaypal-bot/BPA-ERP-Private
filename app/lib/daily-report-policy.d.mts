export type DailyReportPolicy=Readonly<{cutoff:string;displayCutoff:string;deadline:(date:string)=>string;dueLabel:string;managerNoticeTitle:string}>;
export function createDailyReportPolicy(cutoff?:string):DailyReportPolicy;
export const dailyReportPolicy:DailyReportPolicy;
