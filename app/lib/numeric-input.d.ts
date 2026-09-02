export type DecimalValidationReason = "" | "number" | "min" | "step";

export type DecimalValidation = {
  canonical: string;
  raw: string;
  valid: boolean;
  reason: DecimalValidationReason;
};

export function sanitizeDecimalInput(value: unknown): string;
export function canonicalDecimalValue(value: unknown): string;
export function validateDecimalInput(
  value: unknown,
  options?: { min?: number; step?: number },
): DecimalValidation;
