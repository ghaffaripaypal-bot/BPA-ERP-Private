export type BomQuantityErrorCode =
  | "empty"
  | "invalid"
  | "missing-central-unit"
  | "unit-mismatch"
  | "zero-denominator";

export type BomQuantityResult =
  | {
      ok: true;
      value: number;
      quantityText: string;
      unit: string;
      embeddedUnit: string;
    }
  | { ok: false; code: BomQuantityErrorCode; error: string };

export function parseBomQuantity(
  value: unknown,
  expectedUnit: unknown,
): BomQuantityResult;

export function formatBomQuantity(
  value: unknown,
  expectedUnit: unknown,
):
  | (Extract<BomQuantityResult, { ok: true }> & { display: string })
  | Extract<BomQuantityResult, { ok: false }>;

export function requiredBomQty(
  perProductQty: unknown,
  expectedUnit: unknown,
  plannedQty: unknown,
): number | null;
