import test from "node:test";
import assert from "node:assert/strict";
import { displayDigits, reportFilterSummary } from "../app/lib/display-format.mjs";

test("display digits preserve fractions, precision and separators", () => {
  assert.equal(displayDigits("71.360"), "۷۱.۳۶۰");
  assert.equal(displayDigits("1/6"), "۱/۶");
  assert.equal(displayDigits("1405/06/25"), "۱۴۰۵/۰۶/۲۵");
  assert.equal(displayDigits(0), "۰");
});

test("report summaries describe empty, open and closed date ranges", () => {
  assert.equal(reportFilterSummary("", "", "", "production"), "همه تاریخ‌ها · همه محصولات");
  assert.equal(reportFilterSummary("1405/06/01", "", "تروکار", "production"), "از ۱۴۰۵/۰۶/۰۱ به بعد · تروکار");
  assert.equal(reportFilterSummary("", "1405/06/25", "", "production"), "تا ۱۴۰۵/۰۶/۲۵ · همه محصولات");
  assert.equal(reportFilterSummary("1405/06/01", "1405/06/25", "", "production"), "۱۴۰۵/۰۶/۰۱ تا ۱۴۰۵/۰۶/۲۵ · همه محصولات");
});

test("tabs without a product filter do not claim a stale product filter", () => {
  for (const tab of ["labor", "audit"]) {
    assert.equal(reportFilterSummary("", "", "تروکار", tab), "همه تاریخ‌ها");
  }
});
