import { STAPLER_PRODUCT, STAPLER_STAGES } from "./stapler-pilot.mjs";
import {processingRules} from './component-processing.mjs';
import {printingStatisticParts} from './printing-statistics.mjs';
import {isLabelAttachmentModule,LABEL_ATTACHMENT_MODULE} from './ready-packaging-statistics.mjs';

// Names come from the active catalog; this list is an observation selector,
// never a recipe, catalog mutation or source of physical stock.
export function approvedModulePrintContext(productName,modules,catalog,{recordMode,productCode}={}){
 const printingParts=printingStatisticParts(productName,catalog,productCode);
 if(recordMode==='statistics_only'){
  const parts=printingParts.map(p=>p.name);
  return modules.map(row=>row.label==='چاپ قطعات'?{...row,parts,printingParts}:row);
 }
 const prefix=/استپلر/.test(normalizeModuleText(productName))?'ES':/تروکار/.test(normalizeModuleText(productName))?'ET':'';
 const codes=new Set(processingRules.filter(r=>r.print&&prefix&&r.code.startsWith(prefix)).map(r=>r.code));
 const parts=[...new Set(catalog.filter(c=>codes.has(c.code)).map(c=>c.name))];
 return modules.map(row=>row.label==='چاپ قطعات'?{...row,parts,printingParts}:row);
}

export function moduleContextWithPrintParts(modules,approvedModules=[]){
 const approved=approvedModules.find(row=>row.label==='چاپ قطعات'),parts=approved?.parts||[];
 return modules.map(row=>row.label==='چاپ قطعات'?{...row,parts,...(approved?.printingParts?{printingParts:approved.printingParts}:{})}:row);
}
export function normalizeModuleText(value = "") {
  return String(value).replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[\u200c\s]+/g, " ").trim();
}

export function belongsToModule(section, moduleName) {
  const a = normalizeModuleText(section), b = normalizeModuleText(moduleName);
  if (!a || !b) return false;
  if (a === b) return true;
  const ordinal = /ماژول\s*([0-9]+)/.exec(b)?.[1];
  return Boolean(ordinal && new RegExp(`(^|\\D)ماژول\\s*${ordinal}(?![0-9])`).test(a));
}

// These aliases are display/selection bridges to existing approved entities.
// They never define a recipe or replace the stored route label/entity key.
function operationKey(moduleName) {
  const name = normalizeModuleText(moduleName);
  if (isLabelAttachmentModule(name)) return LABEL_ATTACHMENT_MODULE;
  if (['پیش تولید ولو یک تکه', 'پرس ولو یک تکه', 'ولو یک تکه'].includes(name)) return 'پیش تولید ولو یک تکه';
  if (['پیش تولید ولو 4 تکه', 'پیش تولید ولو چهارتکه', 'پیش تولید ولو چهار تکه', 'پرس ولو 4 تکه', 'پرس ولو چهار تکه', 'پرس ولو چهارتکه'].includes(name)) return 'پیش تولید ولو 4 تکه';
  return name;
}

export function moduleOperationTitle(moduleName) {
  const key = operationKey(moduleName);
  if(key===LABEL_ATTACHMENT_MODULE)return LABEL_ATTACHMENT_MODULE;
  return key === 'پیش تولید ولو یک تکه' ? 'پیش‌تولید ولو یک‌تکه' : key === 'پیش تولید ولو 4 تکه' ? 'پیش‌تولید ولو چهارتکه' : moduleName;
}

// Keep the stored stage identity; clarify its QC nature only in the selector.
export function displayModuleOperations(productName, modules) {
  const stapler=/استپلر/.test(normalizeModuleText(productName));
  return modules.map(row => {
    if(isLabelAttachmentModule(row.label))return {...row,title:LABEL_ATTACHMENT_MODULE,group:'packaging',
      ...(!row.entityKey&&!row.definitionId&&{observationOnly:true})};
    return stapler&&normalizeModuleText(row.label)==='تست عملکرد 1'?{...row,title:'QC تست عملکرد ۱'}:row;
  });
}

export function resolveModuleOperation(moduleName, modules = []) {
  const name = normalizeModuleText(moduleName);
  if (!name) return null;
  return modules.find(row => normalizeModuleText(row.label) === name)
    || modules.find(row => operationKey(row.label) === operationKey(name)) || null;
}

export function isRetiredNewModuleOption(productName,moduleName) {
  return normalizeModuleText(productName)===normalizeModuleText(STAPLER_PRODUCT.name) &&
    normalizeModuleText(moduleName)==='QC سوزن';
}


// Observations record labor/counts, never a second physical module output.
// Keep the family boundary explicit when active versioned routes are merged.
export function isRecordOnlyModule(productName, moduleName) {
  const product = normalizeModuleText(productName), name = normalizeModuleText(moduleName);
  if (/استپلر/.test(product)) return STAPLER_STAGES.some(stage => stage.qualityOnly && normalizeModuleText(stage.name) === name);
  if (/تروکار/.test(product)) return ['چاپ قطعات', 'تمیزکاری', 'نصب لیبل محصول', 'تیغ و روغن', 'تست نشتی', 'تست عملکرد 1', 'دمونتاژ پیش تولید ماژول 1'].includes(name);
  if (/کلیپس/.test(product)) return ['تمیزکاری', 'نصب لیبل محصول', 'QC کلیپس'].includes(name);
  return false;
}

// A BOM is a dependency graph, not a sequential routing. Do not derive
// predecessors from module numbers or array order.
export function buildModuleContext(sourceModules = [], productLines = []) {
  if (sourceModules.some(row => row.family === "stapler")) {
    return STAPLER_STAGES.map(stage => ({ family: "stapler", moduleNo: String(stage.order / 10), label: stage.name,
      title: stage.name, group:['تمیزکاری','بسته بندی','نصب لیبل محصول','کنترل بسته‌بندی'].includes(stage.name)?'packaging':'main', parts: [...new Set([...stage.inputs.map(input => input.name), ...(stage.id === "packaging" ? ["هولدر کارتریج استپلر 60P"] : []), ...(stage.name === "QC پوشر" ? STAPLER_STAGES[0].inputs.map(input => input.name) : []), ...(["QC سوزن","رکورد سوزن"].includes(stage.name)?STAPLER_STAGES.find(s=>s.id==="needle-robot").inputs.filter(i=>i.kind!=="wip").map(i=>i.name):[]), ...(stage.name==="چاپ قطعات"?["محافظ شفت کوچک","محافظ شفت بزرگ","قفل استپلر"]:[])])] }));
  }
  // Only merge spelling-equivalent labels. Similar titles/ordinals may be
  // different operations and require an approved route before consolidation.
  const family = sourceModules[0]?.family || "";
  const unique = new Map();
  for (const row of sourceModules) {
    const key = normalizeModuleText(row.label);
    if (family === 'clip' && key === 'چاپ قطعات') continue;
    const existing = unique.get(key);
    if (existing) existing.parts = [...new Set([...existing.parts, ...row.parts])];
    else if (key) unique.set(key, { ...row, parts: [...row.parts] });
  }
  const modules = [...unique.values()];
  const largeTrocar = family.startsWith('trocar') && (family === 'trocar1012' || sourceModules.some(row => /سایز\s*(10|12)(?:\D|$)/.test(normalizeModuleText(row.label))));
  const additional = family ? [...(family==='clip'?[]:["چاپ قطعات"]), "تمیزکاری", ...(family === "clip" ? ["QC کلیپس", "پرس کلیپس", "نصب لیبل محصول"]
    : family.startsWith("trocar") ? [...(sourceModules.some(row => /سایز 10(?:$|\s)/.test(normalizeModuleText(row.label))) ? ["ولو یک‌تکه"] : []), ...(largeTrocar ? ['مونتاژ ناخنی'] : []), "نصب لیبل محصول", "تیغ و روغن", "تست نشتی", "تست عملکرد 1", "دمونتاژ پیش تولید ماژول 1"] : [])] : [];
  for (const label of additional) if (!modules.some(row => (operationKey(row.label) === operationKey(label) || operationKey(row.title) === operationKey(label)))) {
    modules.push({ family, label, title: label, parts: [], ...(label === 'مونتاژ ناخنی' ? { needsBomRoute: true } : {}), ...(label === 'دمونتاژ پیش تولید ماژول 1' ? { observationOnly: true } : {}) });
  }
  for (const section of new Set(productLines.map(row => row.section).filter(Boolean))) {
    if (family === 'clip' && normalizeModuleText(section) === 'چاپ قطعات') continue;
    if (/^(مواد اولیه|موارد مصرفی|مصرفی|پلیمر|تزریق)$/.test(normalizeModuleText(section))) continue;
    if (!modules.some(row => belongsToModule(section, row.label))) modules.push({ label: section, title: section, parts: [] });
  }
  return modules.map(row => {
    const matches = row.label === 'دمونتاژ پیش تولید ماژول 1' ? [] : productLines.filter(line => belongsToModule(line.section, row.label));
    const parts = (matches.length ? matches.map(line => line.itemName) : row.parts).filter(Boolean);
    if(family.startsWith('trocar')&&row.label==='چاپ قطعات')parts.push('آپرکپ','التراسونیک بالا','درب کانولا سایز 5');
    if (family.startsWith('trocar') && /بسته.?بندی/.test(normalizeModuleText(row.label))) parts.push('هولدر نگهدارنده');
    return { ...row, title: moduleOperationTitle(row.title || row.label), group: /بسته.?بندی/.test(normalizeModuleText(row.label))||['تمیزکاری','تیغ و روغن','نصب لیبل محصول','تست عملکرد 1'].includes(row.label)?'packaging':'main', parts: [...new Set(parts)] };
  });
}

export function previousModuleSources(moduleName, modules = [], productLines = []) {
  if (modules.some(row => row.family === "stapler")) {
    const stage = STAPLER_STAGES.find(row => normalizeModuleText(row.name) === normalizeModuleText(moduleName));
    const inputs = new Set((stage?.inputs || []).filter(input => input.kind === "wip").map(input => normalizeModuleText(input.name)));
    const predecessors = new Set(STAPLER_STAGES.filter(row => row.output && inputs.has(normalizeModuleText(row.output))).map(row => row.name));
    return modules.filter(row => predecessors.has(row.label));
  }
  const names = new Set(productLines.filter(line => belongsToModule(line.section, moduleName)).map(line => normalizeModuleText(line.itemName)));
  return modules.filter(row => row.label !== moduleName && (
    names.has(normalizeModuleText(row.label)) ||
    productLines.some(line => belongsToModule(line.section, row.label) && names.has(normalizeModuleText(line.section)))
  ));
}

export function parseReturnDetails(value) {
  try { const rows = typeof value === "string" ? JSON.parse(value) : value; return Array.isArray(rows) ? rows.filter(row => row && typeof row === "object" && typeof row.part === "string") : []; }
  catch { return []; }
}

export function updateDetailRow(rows, index, field, value) {
  return rows.map((row, i) => i === index ? { ...row, [field]: value } : row);
}

export function qualityYield(healthy, total) {
  return total > 0 && healthy >= 0 && healthy <= total ? Math.round(healthy / total * 1000) / 10 : null;
}

// Legacy arrays contain returns without a kind. Keep them byte-for-byte in
// storage; tag only new rows and expose separate API collections.
export function decodeModuleDetails(value) {
  const rows = parseReturnDetails(value);
  return { returns: rows.filter(row => row.kind !== "waste"), waste: rows.filter(row => row.kind === "waste") };
}

export function encodeModuleDetails(returns, waste) {
  return JSON.stringify([...returns.map(row => ({ ...row, kind: "return" })), ...waste.map(row => ({ ...row, kind: "waste" }))]);
}

export function validateDetailRows(rows) {
  return Array.isArray(rows) && rows.every(row => row && typeof row.part === "string" && row.part.trim()
    && Number.isSafeInteger(row.count) && row.count > 0 && typeof row.reason === "string" && typeof row.detail === "string");
}

// Received inputs can be returned even when the BOM has no predecessor-stage edge.
export function moduleReturnParts(moduleName, modules = [], productLines = []) {
  const own = modules.find(row => row.label === moduleName)?.parts || [];
  const sources = previousModuleSources(moduleName, modules, productLines);
  return [...new Set(sources.length ? sources.flatMap(row => row.parts) : own)];
}

// Labels are presentation only: the frozen part identity remains unchanged.
export function modulePartLabel(part, productName) {
  return /تروکار/.test(productName) && normalizeModuleText(part) === 'اچ' ? 'اچ (H) · ET013' : part;
}

// Packaging waste can occur during any clip operation. Do not add these parts
// to the standard recipe: only explicitly recorded waste consumes extra stock.
export function moduleWasteParts(productName, moduleName, modules = []) {
  const selected = modules.find(row => row.label === moduleName);
  if (!selected) return [];
  if (selected.wasteParts) return selected.wasteParts;
  const extra = /کلیپس/.test(productName) ? modules.flatMap(row => row.parts || []).filter(part => /^(بلیستر|تایوک)/.test(normalizeModuleText(part))) : [];
  return [...new Set([...(selected.parts || []), ...extra])];
}
