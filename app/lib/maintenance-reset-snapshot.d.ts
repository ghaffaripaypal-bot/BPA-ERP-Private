export type ResetFingerprintRow = { table: string; total: number; maxRowid: number };
export function ensureMaintenanceResetTokenSchema(d1: D1Database): Promise<D1Database>;
export function operationalFingerprint(d1: D1Database, tables: readonly string[]): Promise<ResetFingerprintRow[]>;
export function serializeFingerprint(rows: ResetFingerprintRow[]): string;
export function parseFingerprint(value: unknown): ResetFingerprintRow[];
export function fingerprintGrew(before: ResetFingerprintRow[], after: ResetFingerprintRow[]): boolean;
