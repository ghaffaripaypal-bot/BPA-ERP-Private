/** Preserve numeric meaning: normalize digits, never turn a decimal into an integer. */
export function parseIntegerInput(input, minimum = 0) {
  const normalized = String(input ?? '').trim()
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  if (!normalized) return { valid: true, empty: true, value: 0, text: '' };
  const grouped = /^\d{1,3}(?:[,٬]\d{3})+$/.test(normalized);
  const text = grouped ? normalized.replace(/[,٬]/g, '') : normalized;
  if (!/^\d+$/.test(text)) return { valid: false, empty: false, value: null, text: normalized };
  const value = Number(text);
  return { valid: Number.isSafeInteger(value) && value >= minimum, empty: false, value, text };
}
