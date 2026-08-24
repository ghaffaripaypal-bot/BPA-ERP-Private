import test from "node:test";
import assert from "node:assert/strict";
import {
  commitSelectValue,
  filterSelectOptions,
  nextEnabledOptionIndex,
  normalizeSelectSearch,
} from "../app/lib/select-search.mjs";

test("normalizes Persian and Arabic letters and digits for master-data search", () => {
  assert.equal(normalizeSelectSearch("  كالا ۱۲٣  "), "کالا 123");
  assert.equal(normalizeSelectSearch("يى"), "یی");
});

test("filters by title, code or group and caps very large result lists", () => {
  const options = Array.from({ length: 150 }, (_, index) => ({
    value: `ET${String(index).padStart(3, "0")}`,
    label: `قطعه ${index}`,
    group: index % 2 ? "مونتاژ" : "تزریق",
    disabled: false,
  }));
  const result = filterSelectOptions(options, "ET", "ET149", 100);
  assert.equal(result.total, 150);
  assert.equal(result.matches.length, 100);
  assert.equal(result.matches[0].value, "ET149");
  assert.equal(filterSelectOptions(options, "مونتاژ").total, 75);
});

test("keyboard navigation skips disabled options and wraps", () => {
  const options = [
    { value: "a", label: "الف", disabled: false },
    { value: "b", label: "ب", disabled: true },
    { value: "c", label: "پ", disabled: false },
  ];
  assert.equal(nextEnabledOptionIndex(options, 0, 1), 2);
  assert.equal(nextEnabledOptionIndex(options, 2, 1), 0);
  assert.equal(nextEnabledOptionIndex(options, 0, -1), 2);
});

test("commits the selected option and emits React-compatible input and change events", () => {
  const dispatched = [];
  const select = {
    value: "BOM-1",
    dispatchEvent(event) {
      dispatched.push([event.type, event.bubbles]);
      return true;
    },
  };
  const value = commitSelectValue(
    select,
    "BOM-2",
    (type) => ({ type, bubbles: true }),
  );
  assert.equal(value, "BOM-2");
  assert.deepEqual(dispatched, [["input", true], ["change", true]]);
});
