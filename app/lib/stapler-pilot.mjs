import {isAuthenticityBomLine} from './bom-authenticity-policy.mjs';

export const STAPLER_PRODUCT = {
  code: "STP-60P",
  name: "استپلر 60P",
  inventoryCode: "60P",
};

export const STAPLER_WIP_ITEMS = [
  ["WIP-STP-PUSHER", "ربات پوشر"],
  ["WIP-STP-NEEDLE", "ربات سوزن"],
  ["WIP-STP-HOLDER-FINAL", "مونتاژ هولدر فلزی محصول نهایی"],
  ["WIP-STP-HOLDER-FIRE", "مونتاژ هولدر فلزی فایر"],
  ["WIP-STP-ANVIL", "پیش تولید انویل"],
  ["WIP-STP-LINK", "پیش تولید رابط بزرگ"],
  ["WIP-STP-H", "پیش تولید اچ"],
  ["WIP-STP-BLADE", "پیش تولید تیغ"],
  ["WIP-STP-JAW", "مونتاژ فک فلزی"],
  ["WIP-STP-SIDE-RIVET", "پرچ بغل"],
  ["WIP-STP-FINAL-RIVET", "پرچ نهایی هولدر و فک فلزی"],
  // Legacy identity retained for old records only; QC fire creates/consumes no WIP.
  ["WIP-STP-FIRE", "ماژول فایر"],
];

const raw = (name, quantity, aliases = []) => ({ kind: "consume", name, quantity, aliases });
const wip = (name, quantity = 1) => ({ kind: "wip", name, quantity, aliases: [name] });
const reusable = (name) => ({ kind: "reusable", name, quantity: 0, aliases: [name] });

// Additional shop-floor operations record quantities/labor without creating WIP again.
export const STAPLER_RECORD_ONLY_OPERATIONS = [
  "اصلاحیه پرچ بغل", "اصلاحیه پرچ وسط", "قطعه مشکل چاپ", "تیغ و شفت گیر‌دار", "بازکردن قفل", "پرس لوله", "لیزر لوله", "لیزر کارتریج", "لیزر فک فلزی",
  "دمونتاژ کارتریج", "مونتاژ پین بغل", "QC فایر", "رکورد مرحله ۱", "رکورد نهایی", "QC پوشر", "نصب لیبل محصول",
  "چاپ قطعات", "تمیزکاری", "رکورد سوزن", "پودر زنی فک فلزی", "پودر زنی پوشر و کارتریج", "QC سوزن", "QC مرحلهٔ نهایی", "کنترل بسته‌بندی",
  "پرس لوله و باز کردن قفل",
];
export const STAPLER_STAGES = [
  { id: "pusher-robot", order: 10, name: "ربات پوشر", output: "ربات پوشر", inputs: [raw("پوشر سه دندانه چپ", 15, ["پوشر AZ چپ"]), raw("کارتریج استپلر", 1, ["کارتریج استپلر 60P"]), raw("پوشر سه دندانه راست", 15, ["پوشر AZ راست"])] },
  { id: "needle-robot", order: 20, name: "ربات سوزن", output: "ربات سوزن", inputs: [wip("ربات پوشر"), raw("منگنه استپلر سایز 4", 30, ["منگنه استپلر C سایز 4"]), raw("منگنه استپلر سایز 3.5", 30, ["منگنه استپلر C سایز 3.5"]), raw("منگنه استپلر سایز 3", 30, ["منگنه استپلر C سایز 3"])] },
  { id: "holder-final", order: 30, name: "مونتاژ هولدر فلزی محصول نهایی", output: "مونتاژ هولدر فلزی محصول نهایی", inputs: [wip("ربات سوزن"), raw("فنر کارتریج", 2), reusable("هولدر کارتریج استپلر 60P"), raw("اسلایدر", 1, ["اسلایدر استپلر 60P"])] },
  { id: "holder-fire", order: 40, name: "مونتاژ هولدر فلزی فایر", output: "مونتاژ هولدر فلزی فایر", inputs: [wip("ربات سوزن"), reusable("هولدر کارتریج استپلر 60P"), raw("اسلایدر", 1, ["اسلایدر استپلر 60P"])] },
  { id: "pre-anvil", order: 50, name: "پیش تولید انویل", output: "پیش تولید انویل", inputs: [raw("انویل", 1), raw("رابط فک کوچک", 1), raw("اتصال رابط فک", 1, ["اتصال رابط فک فلزی"])] },
  { id: "pre-link", order: 60, name: "پیش تولید رابط بزرگ", output: "پیش تولید رابط بزرگ", inputs: [raw("رابط فک بزرگ", 1), raw("اتصال رابط فک", 1, ["اتصال رابط فک فلزی"])] },
  { id: "pre-h", order: 70, name: "پیش تولید اچ", output: "پیش تولید اچ", inputs: [raw("اچ استپلر سایز کوچک", 1), raw("اچ استپلر سایز بزرگ", 1)] },
  { id: "pre-blade", order: 80, name: "پیش تولید تیغ", output: "پیش تولید تیغ", inputs: [raw("تیغ استپلر", 1, ["Cتیغ استپلر"]), raw("قفل", 1, ["قفل استپلر"])] },
  { id: "metal-jaw", order: 90, name: "مونتاژ فک فلزی", output: "مونتاژ فک فلزی", inputs: [wip("پیش تولید انویل"), wip("پیش تولید رابط بزرگ"), wip("پیش تولید اچ", 2), wip("پیش تولید تیغ"), raw("شفت استپلر", 1), raw("محافظ شفت کوچک", 1), raw("محافظ شفت بزرگ", 1), raw("لوله فلزی", 1, ["لوله استپلر"]), raw("کلاهک ایمنی", 1, ["کلاهک قفل ایمنی"])] },
  { id: "side-rivet", order: 100, name: "پرچ بغل", output: "پرچ بغل", inputs: [wip("مونتاژ فک فلزی"), raw("پین پرچ بغل", 2)] },
  { id: "performance-test", order: 110, name: "تست عملکرد 1", output: "", qualityOnly: true, inputs: [reusable("لوله نصفه")] },
  { id: "final-rivet", order: 120, name: "پرچ نهایی هولدر و فک فلزی", output: "پرچ نهایی هولدر و فک فلزی", inputs: [wip("پرچ بغل"), wip("مونتاژ هولدر فلزی محصول نهایی"), raw("پین پرچ کارتریج", 2)] },
  { id: "packaging", order: 130, name: "بسته بندی", output: "استپلر60P", inputs: [wip("پرچ نهایی هولدر و فک فلزی"), raw("بلیستر", 1, ["بلیستر استپلر"]), raw("تایوک", 1, ["تایوک استپلر"]), raw("لیبل محصول", 1, ["لیبل 8*10"]), raw("لیبل 4تکه", 1, ["لیبل 4 تکه"]), raw("اندیکاتور", 1, ["اندیکاتور غیرچسب دار طرح جدید"]), raw("محافظ قفل", 1, ["محافظ قفل استپلر"]), raw("برچسب اصالت", 1, ["برچسب اصالت 10001", "برچسب اصالت 03001"])] },
  ...STAPLER_RECORD_ONLY_OPERATIONS.map((name, index) => ({ id: `record-only-${index + 1}`, order: 140 + index * 10, name, output: "", qualityOnly: true, inputs: [] })),
];

export function stageById(id) {
  return STAPLER_STAGES.find((stage) => stage.id === id) || null;
}

/** @param {(typeof STAPLER_STAGES)[number]} stage */
export function staplerStandardStageInputs(stage) {
  if (stage.id !== "packaging") return stage.inputs;
  return stage.inputs.filter(input => !isAuthenticityBomLine({itemName:input.name}));
}

export function stageOutputCode(name) {
  if (name === STAPLER_PRODUCT.inventoryCode || name === STAPLER_PRODUCT.name || name === "استپلر60P") return STAPLER_PRODUCT.inventoryCode;
  return STAPLER_WIP_ITEMS.find(([, itemName]) => itemName === name)?.[0] || "";
}
