export function formatReportInstant(value: Date | number | string | null | undefined): string;
export function reportInstantIso(value: unknown): string | null;
export function reportWireRows<T extends Record<string, any>[]>(rows: T, fields: string[]): T;
