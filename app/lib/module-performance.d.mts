import type {ModuleRecord} from '../components/workspaces/WorkspaceTypes';

interface PerformanceMeasures {
  key: string;
  personnelId: string;
  name: string;
  eligibleMinutes: number;
  positiveMinutes: number;
  negativeMinutes: number;
  netMinutes: number;
  efficiency: number | null;
  overlapMinutes: number;
  pendingMinutes: number | null;
  unratedMinutes: number | null;
}
export interface ModulePerformanceRow extends PerformanceMeasures {
  row: ModuleRecord;
  participantIndex: number;
  role: 'اصلی' | 'کمکی';
  recordedMinutes: number | null;
  breakMinutes: number | null;
  minutes: number | null;
  hours: number | null;
  output: number | null;
  minimum: number | null;
  maximum: number | null;
  result: string;
  team: boolean;
  support: boolean;
  state: ModuleRecord['performanceState'];
  reason: string;
}
export interface ModulePerformanceGroup extends PerformanceMeasures {
  period: string;
  count: number;
  recordedMinutes: number | null;
  minutes: number | null;
  breakMinutes: number | null;
  referenceMinutes: number | null;
  gapMinutes: number | null;
}
export function modulePerformance(records: ModuleRecord[], options?: {
  person?: string;
  include?: (record: ModuleRecord, participantIndex: number) => boolean;
}): {
  rows: ModulePerformanceRow[];
  days: ModulePerformanceGroup[];
  months: ModulePerformanceGroup[];
};
