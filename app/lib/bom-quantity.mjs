function latinDigits(value) {
  return String(value ?? "")
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
}

function comparableUnit(value) {
  return String(value ?? "")
    .toLocaleLowerCase("fa")
    .replace(/[ىيى]/g, "ی")
    .replace(/ك/g, "ک")
    .replaceAll("‌", " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parses one legacy BOM quantity without guessing its unit. A textual suffix is
 * accepted only when it matches the centrally valid unit supplied by the row.
 */
/** @returns {import('./bom-quantity').BomQuantityResult} */
export function parseBomQuantity(value, expectedUnit) {
  const source = String(value ?? "").trim();
  const unit = String(expectedUnit ?? "").trim();
  if (!source) {
    return { ok: false, code: "empty", error: "مقدار مصرف BOM خالی است." };
  }

  const normalized = latinDigits(source).replace(/[٫,]/g, ".");
  const match = normalized.match(
    /^([+-]?\d+(?:\.\d+)?(?:\s*\/\s*[+-]?\d+(?:\.\d+)?)?)(?:\s+(.+?))?$/,
  );
  if (!match) {
    return {
      ok: false,
      code: "invalid",
      error: `مقدار BOM «${source}» عدد یا نسبت معتبر نیست.`,
    };
  }

  const embeddedUnit = String(match[2] ?? "").trim();
  if (embeddedUnit && !unit) {
    return {
      ok: false,
      code: "missing-central-unit",
      error: `واحد «${embeddedUnit}» داخل مقدار است اما واحد مرکزی ردیف مشخص نیست.`,
    };
  }
  if (embeddedUnit && comparableUnit(embeddedUnit) !== comparableUnit(unit)) {
    return {
      ok: false,
      code: "unit-mismatch",
      error: `واحد «${embeddedUnit}» داخل مقدار با واحد مرکزی «${unit}» تطابق ندارد.`,
    };
  }

  const parts = match[1].split("/").map((part) => Number(part.trim()));
  if (parts.some((part) => !Number.isFinite(part))) {
    return {
      ok: false,
      code: "invalid",
      error: `مقدار BOM «${source}» عدد معتبر نیست.`,
    };
  }
  if (parts.length === 2 && parts[1] === 0) {
    return {
      ok: false,
      code: "zero-denominator",
      error: `مخرج نسبت BOM «${source}» نمی‌تواند صفر باشد.`,
    };
  }

  return {
    ok: true,
    value: parts.length === 2 ? parts[0] / parts[1] : parts[0],
    quantityText: source.slice(0, match[1].length).trim(),
    unit,
    embeddedUnit: embeddedUnit || "",
  };
}

export function formatBomQuantity(value, expectedUnit) {
  const parsed = parseBomQuantity(value, expectedUnit);
  if (!parsed.ok) return parsed;
  return {
    ...parsed,
    display: [parsed.quantityText, parsed.unit].filter(Boolean).join(" "),
  };
}

export function requiredBomQty(perProductQty, unit, plannedQty){
 const parsed=parseBomQuantity(perProductQty, unit);
 const planned=Number(plannedQty);
 return parsed.ok&&Number.isFinite(parsed.value)&&parsed.value>0&&Number.isFinite(planned)&&planned>0?parsed.value*planned:null;
}
