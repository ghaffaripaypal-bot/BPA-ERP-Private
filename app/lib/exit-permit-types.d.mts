export type ExitPermitTypeRow = {
  id: string;
  code: string;
  name: string;
  requiresReturn: boolean;
  sortOrder: number;
  isActive: boolean;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
};

export const DEFAULT_EXIT_PERMIT_TYPES: readonly {
  id: string;
  code: string;
  name: string;
  requiresReturn: number;
  sortOrder: number;
}[];

export function ensureExitPermitTypeSchema(db: D1Database): Promise<void>;
export function listExitPermitTypes(
  db: D1Database,
  options?: { activeOnly?: boolean }
): Promise<ExitPermitTypeRow[]>;
export function saveExitPermitType(
  db: D1Database,
  user: { id: string; displayName: string },
  payload: Record<string, unknown>
): Promise<string>;
export function setExitPermitTypeActive(
  db: D1Database,
  user: { id: string; displayName: string },
  id: string,
  isActive: boolean
): Promise<void>;
export function deleteExitPermitType(
  db: D1Database,
  user: { id: string; displayName: string },
  id: string
): Promise<void>;
