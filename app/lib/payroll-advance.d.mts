export function advanceRevision(row: Record<string, unknown>): string;
export function advanceMatchesSearch(advance: Record<string, unknown>, person: {fullName?: string; personnelNo?: string} | undefined, query: string, scope?: 'record' | 'personnel' | 'recorder'): boolean;
