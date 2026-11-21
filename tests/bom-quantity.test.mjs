import assert from "node:assert/strict";
import test from "node:test";
import {
  formatBomQuantity,
  parseBomQuantity,
  requiredBomQty,
} from "../app/lib/bom-quantity.mjs";

test("parses Latin and Persian BOM quantities with decimals and fractions", () => {
  assert.deepEqual(parseBomQuantity("2", "عدد"), {
    ok: true,
    value: 2,
    quantityText: "2",
    unit: "عدد",
    embeddedUnit: "",
  });
  assert.equal(parseBomQuantity("۲۶٫۱۶", "گرم").value, 26.16);
  assert.equal(parseBomQuantity("۱/۱۴", "عدد").value, 1 / 14);
});

test("removes only a matching legacy suffix from display and calculation", () => {
  assert.equal(formatBomQuantity("2 عدد", "عدد").display, "2 عدد");
  assert.equal(formatBomQuantity("26.16 گرم", "گرم").display, "26.16 گرم");
  assert.equal(parseBomQuantity("۲ عدد", "عدد").value, 2);
});

test("rejects conflicting or unverified embedded units", () => {
  const conflict = parseBomQuantity("2 گرم", "عدد");
  assert.equal(conflict.ok, false);
  assert.equal(conflict.code, "unit-mismatch");
  assert.match(conflict.error, /واحد مرکزی «عدد»/);

  const missingCentralUnit = parseBomQuantity("2 عدد", "");
  assert.equal(missingCentralUnit.ok, false);
  assert.equal(missingCentralUnit.code, "missing-central-unit");
});

test("handles empty and zero values explicitly", () => {
  const empty = parseBomQuantity("", "عدد");
  assert.equal(empty.ok, false);
  assert.equal(empty.code, "empty");

  const zero = parseBomQuantity("۰", "عدد");
  assert.equal(zero.ok, true);
  assert.equal(zero.value, 0);

  const zeroDenominator = parseBomQuantity("1/0", "عدد");
  assert.equal(zeroDenominator.ok, false);
  assert.equal(zeroDenominator.code, "zero-denominator");
});

test("required BOM quantity keeps fractional standards such as 1/6", () => {
  assert.equal(requiredBomQty("1/6", "کیلوگرم", 60), 10);
  assert.equal(requiredBomQty("۱/۶", "کیلوگرم", 60), 10);
  assert.equal(requiredBomQty("2", "عدد", 5), 10);
  assert.equal(requiredBomQty("abc", "عدد", 5), null);
  assert.equal(requiredBomQty("1/6", "کیلوگرم", 0), null);
});
