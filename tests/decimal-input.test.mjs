import assert from "node:assert/strict";
import test from "node:test";

import {
  canonicalDecimalValue,
  sanitizeDecimalInput,
  validateDecimalInput,
} from "../app/lib/numeric-input.mjs";

test("UX-001 preserves Latin decimal values without integer corruption", () => {
  for (const value of ["0.001", "0.5", "1.25"]) {
    assert.equal(sanitizeDecimalInput(value), value);
    assert.equal(canonicalDecimalValue(value), value);
  }
});

test("UX-001 preserves Persian digits and decimal separators while canonicalizing meaning", () => {
  assert.equal(sanitizeDecimalInput("۰٫۰۰۱"), "۰٫۰۰۱");
  assert.equal(canonicalDecimalValue("۰٫۰۰۱"), "0.001");
  assert.equal(canonicalDecimalValue("١,٢٥"), "1.25");
});

test("UX-001 validates min and step without rewriting the raw value", () => {
  const valid = validateDecimalInput("۱٫۲۵", { min: 0, step: 0.001 });
  assert.deepEqual(valid, {
    canonical: "1.25",
    raw: "۱٫۲۵",
    valid: true,
    reason: "",
  });

  const belowMin = validateDecimalInput("0.0005", { min: 0.001, step: 0.001 });
  assert.equal(belowMin.raw, "0.0005");
  assert.equal(belowMin.valid, false);
  assert.equal(belowMin.reason, "min");

  const wrongStep = validateDecimalInput("0.0015", { min: 0, step: 0.001 });
  assert.equal(wrongStep.raw, "0.0015");
  assert.equal(wrongStep.valid, false);
  assert.equal(wrongStep.reason, "step");
});
