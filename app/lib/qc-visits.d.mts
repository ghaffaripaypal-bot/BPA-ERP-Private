export type QcVisit = { inspectionDate: string; inspectionTime: string; sampleSize: number };
export function validateQcVisits(rows: unknown, receivedQty: number, rejectedQty: number): { visits: QcVisit[]; sampleSize: number };
