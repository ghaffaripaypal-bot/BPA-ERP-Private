import assert from "node:assert/strict";
import test from "node:test";
import { buildModuleContext, previousModuleSources, belongsToModule, qualityYield, decodeModuleDetails, encodeModuleDetails, validateDetailRows, updateDetailRow } from "../app/lib/module-context.mjs";
import * as contextHelpers from '../app/lib/module-context.mjs';

test('trocar H has a clear catalogue label while its frozen part value is preserved',()=>{
 assert.equal(typeof contextHelpers.modulePartLabel,'function');
 assert.equal(contextHelpers.modulePartLabel('اچ','تروکار 10'),'اچ (H) · ET013');
 assert.equal(contextHelpers.modulePartLabel('اچ','استپلر 60P'),'اچ');
});

test('legacy source and BOM sections cannot reintroduce a printing operation for clips',()=>{
 const r=buildModuleContext([{family:'clip',label:'چاپ قطعات',parts:[]},{family:'clip',label:'ماژول چسب',parts:['چسب']}],[{section:'چاپ قطعات',itemName:'بلیستر'}]);
 assert.equal(r.some(row=>row.label==='چاپ قطعات'),false);
});

test('clip waste choices include same-size blister, Tyvek and grade paper without changing standard inputs',()=>{
 assert.equal(typeof contextHelpers.moduleWasteParts,'function');
 const modules=[{label:'ماژول چسب ایکس لارج',parts:['ماژول مونتاژ ایکس لارج','چسب']},{label:'بسته بندی ایکس لارج',group:'packaging',parts:['بلیستر ایکس لارج','تایوک چاپدار ایکس لارج']},{label:'بسته بندی ایکس لارج- گرید پیپر',group:'packaging',parts:['بلیستر ایکس لارج','تایوک گرید پیپر']}];
 assert.deepEqual(contextHelpers.moduleWasteParts('هموکلیپس XLarge','ماژول چسب ایکس لارج',modules),['ماژول مونتاژ ایکس لارج','چسب','بلیستر ایکس لارج','تایوک چاپدار ایکس لارج','تایوک گرید پیپر']);
 assert.deepEqual(modules[0].parts,['ماژول مونتاژ ایکس لارج','چسب']);
 assert.deepEqual(contextHelpers.moduleWasteParts('تروکار 10','ماژول چسب ایکس لارج',modules),modules[0].parts);
});

test('owner printing parts replace legacy list and clips have no printing operation',()=>{
 const stapler=buildModuleContext([{family:'stapler',label:'legacy',parts:[]}]);
 assert.deepEqual(stapler.find(r=>r.label==='چاپ قطعات').parts,['محافظ شفت کوچک','محافظ شفت بزرگ','قفل استپلر']);
 assert.equal(buildModuleContext([{family:'clip',label:'مونتاژ',parts:[]}]).some(r=>r.label==='چاپ قطعات'),false);
 const trocar=buildModuleContext([{family:'trocar-dual',label:'ماژول — سایز 5',parts:[]}]);
 assert.ok(trocar.find(r=>r.label==='چاپ قطعات').parts.includes('درب کانولا سایز 5'));
});

const lines = [
  { section: "ماژول مونتاژ Large", itemName: "کارتریج Large" },
  { section: "ماژول چسب Large", itemName: "ماژول مونتاژ Large" },
  { section: "ماژول چسب Large", itemName: "چسب" },
  { section: "بسته‌بندی Large", itemName: "ماژول چسب Large" },
  { section: "مواد اولیه", itemName: "POM" },
];
test("BOM-defined clip glue and packaging operations are not hidden by a static catalog", () => {
  const modules = buildModuleContext([{ label: "ماژول ۱", title: "مونتاژ", parts: ["legacy"] }], lines);
  assert.ok(modules.some(row => row.label === "ماژول چسب Large"));
  assert.ok(modules.some(row => row.label === "بسته‌بندی Large"));
  assert.ok(!modules.some(row => row.label === "مواد اولیه"));
  assert.deepEqual(modules.find(row => row.label === "ماژول چسب Large").parts, ["ماژول مونتاژ Large", "چسب"]);
});
test("previous-module parts follow BOM input references, not array position or current-module parts", () => {
  const modules = buildModuleContext([], lines);
  assert.deepEqual(previousModuleSources("ماژول چسب Large", modules.reverse(), lines).flatMap(row => row.parts), ["کارتریج Large"]);
  assert.deepEqual(previousModuleSources("ماژول مونتاژ Large", modules, lines), []);
  assert.deepEqual(previousModuleSources("ماژول ۳", [
    { label: "ماژول ۲", parts: ["not proven previous"] }, { label: "ماژول ۳", parts: ["current"] },
  ], []), []);
});
test("matching keeps module 1 distinct from 10 and never matches empty selection", () => {
  assert.equal(belongsToModule("ماژول ۱۰", "ماژول ۱"), false);
  assert.equal(belongsToModule("ماژول ۳", "ماژول 3 — شیر"), true);
  assert.equal(belongsToModule("کانولا", ""), false);
});
test("BOM parts override reference parts only for the matching selected product/module", () => {
  const source = [{ label: "ماژول ۱", title: "test", parts: ["کانولا ۵"] }];
  assert.deepEqual(buildModuleContext(source, [{ section: "ماژول ۱", itemName: "کانولا ۱۲" }])[0].parts, ["کانولا ۱۲"]);
  assert.deepEqual(source[0].parts, ["کانولا ۵"]);
});
test("yield is quality ratio, with no fabricated 100 percent or ratio for empty/invalid input", () => {
  assert.equal(qualityYield(10, 10), 100);
  assert.equal(qualityYield(1, 10), 10);
  assert.equal(qualityYield(0, 10), 0);
  assert.equal(qualityYield(0, 0), null);
  assert.equal(qualityYield(11, 10), null);
});
test("tagged waste and returns round-trip independently and legacy return arrays stay readable", () => {
  const row = { part: "کارتریج", count: 2, reason: "شکستگی", detail: "لبه" };
  const legacy = JSON.stringify([row]);
  assert.deepEqual(decodeModuleDetails(legacy), { returns: [row], waste: [] });
  const decoded = decodeModuleDetails(encodeModuleDetails([row], [{ ...row, part: "چسب", count: 1 }]));
  assert.equal(decoded.returns[0].count, 2);
  assert.equal(decoded.waste[0].part, "چسب");
  assert.equal(decoded.waste[0].count, 1);
  assert.deepEqual(decodeModuleDetails("invalid"), { returns: [], waste: [] });
  assert.deepEqual(decodeModuleDetails("[null,1]"), { returns: [], waste: [] });
  assert.equal(legacy, JSON.stringify([row]));
});
test("detail validation rejects missing part, fractional, negative and zero counts", () => {
  const row = { part: "شیر", count: 1, reason: "", detail: "" };
  assert.equal(validateDetailRows([row]), true);
  for (const count of [-1, 0, 1.2, Infinity, NaN]) assert.equal(validateDetailRows([{ ...row, count }]), false);
  assert.equal(validateDetailRows([{ ...row, part: "" }]), false);
  assert.equal(validateDetailRows([]), true);
});
test("updates capture primitive values without retaining a DOM event or changing other rows", () => {
  const rows = [{ part: "A", count: 1 }, { part: "B", count: 2 }];
  const next = updateDetailRow(rows, 0, "part", "C");
  assert.equal(next[0].part, "C");
  assert.equal(next[1], rows[1]);
  assert.equal(rows[0].part, "A");
});

test("Stapler previous returns follow physical WIP graph without treating fire QC as packaging input", () => {
  const modules = buildModuleContext([{ family: "stapler", label: "legacy", parts: [] }], []);
  for (const [stage, count] of [["ربات سوزن", 1], ["مونتاژ هولدر فلزی محصول نهایی", 1], ["مونتاژ هولدر فلزی فایر", 1], ["مونتاژ فک فلزی", 4], ["پرچ بغل", 1]]) {
    assert.equal(previousModuleSources(stage, modules, []).length, count, stage);
  }
  const packaging = modules.find(row => row.label === "بسته بندی");
  assert.equal(previousModuleSources(packaging.label, modules, []).some(row => row.label === "مونتاژ هولدر فلزی فایر"),false);
  assert.ok(previousModuleSources(packaging.label, modules, []).some(row => row.label === "پرچ نهایی هولدر و فک فلزی"));
  assert.deepEqual(previousModuleSources("ربات پوشر", modules, []), []);
});

test("additional shop-floor options do not create duplicate Stapler WIP", async () => {
  const { STAPLER_STAGES, STAPLER_RECORD_ONLY_OPERATIONS } = await import("../app/lib/stapler-pilot.mjs");
  for (const name of STAPLER_RECORD_ONLY_OPERATIONS) {
    const stage = STAPLER_STAGES.find(row => row.name === name);
    assert.equal(stage.qualityOnly, true);
    assert.equal(stage.output, "");
    assert.deepEqual(stage.inputs, []);
  }
});
test("returns include received inputs without guessing predecessor order", async () => {
  const { moduleReturnParts } = await import("../app/lib/module-context.mjs");
  assert.deepEqual(moduleReturnParts("assembly", [{label:"assembly",parts:["actual input"]}], []), ["actual input"]);
});

test("approved clip and trocar-10 additions are family and size scoped", () => {
  const clip = buildModuleContext([{ family: "clip", label: "مونتاژ", parts: [] }]);
  assert.ok(clip.some(row => row.label === "QC کلیپس"));
  assert.ok(clip.some(row => row.label === "پرس کلیپس"));
  for (const size of [5,10,12]) {
    const rows = buildModuleContext([{family:"trocar-dual",label:`ماژول — سایز ${size}`,parts:[]}]);
    assert.equal(rows.some(row => row.label === "ولو یک‌تکه"), size === 10);
    assert.ok(rows.some(row => row.label === "نصب لیبل محصول"));
  }
  const stapler = buildModuleContext([{family:"stapler",label:"legacy",parts:[]}]);
  assert.ok(stapler.find(row => row.label === "بسته بندی").parts.includes("هولدر کارتریج استپلر 60P"));
});
