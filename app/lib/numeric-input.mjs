const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const DECIMAL_SEPARATORS = new Set([".", "٫", ",", "٬"]);

export function sanitizeDecimalInput(value) {
  const raw = String(value ?? "");
  let result = "";
  let hasSeparator = false;
  for (const character of raw) {
    const isDigit =
      /[0-9]/.test(character) ||
      PERSIAN_DIGITS.includes(character) ||
      ARABIC_DIGITS.includes(character);
    if (isDigit) {
      result += character;
      continue;
    }
    if (character === "-" && result === "") {
      result = "-";
      continue;
    }
    if (DECIMAL_SEPARATORS.has(character) && !hasSeparator) {
      result += character;
      hasSeparator = true;
    }
  }
  return result;
}

export function canonicalDecimalValue(value) {
  return sanitizeDecimalInput(value)
    .replace(/[۰-۹]/g, (digit) => String(PERSIAN_DIGITS.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String(ARABIC_DIGITS.indexOf(digit)))
    .replace(/[٫,٬]/g, ".");
}

export function validateDecimalInput(value, { min, step } = {}) {
  const raw = sanitizeDecimalInput(value);
  const canonical = canonicalDecimalValue(raw);
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(canonical)) {
    return { canonical, raw, valid: false, reason: "number" };
  }
  const numeric = Number(canonical);
  if (!Number.isFinite(numeric)) {
    return { canonical, raw, valid: false, reason: "number" };
  }
  if (Number.isFinite(min) && numeric < min) {
    return { canonical, raw, valid: false, reason: "min" };
  }
  if (Number.isFinite(step) && step > 0) {
    const base = Number.isFinite(min) ? min : 0;
    const quotient = (numeric - base) / step;
    const tolerance = Math.max(1, Math.abs(quotient)) * Number.EPSILON * 16;
    if (Math.abs(quotient - Math.round(quotient)) > tolerance) {
      return { canonical, raw, valid: false, reason: "step" };
    }
  }
  return { canonical, raw, valid: true, reason: "" };
}
