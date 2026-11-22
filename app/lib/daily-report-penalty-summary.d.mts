export interface DailyReportPenalty {
  id: string;
  userId: string;
  userName: string;
  personnelId: string | null;
  personnelName: string | null;
  reportDate: string;
  periodLabel: string;
  ordinal: number;
  amountRial: number;
  status: string;
}
export function groupDailyReportPenalties(penalties: DailyReportPenalty[]): {
  key: string;
  name: string;
  linked: boolean;
  totalRial: number;
  rows: DailyReportPenalty[];
}[];
