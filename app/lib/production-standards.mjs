import {assemblyModuleFamily,normalizeAssemblyName} from './assembly-module-family.mjs';

export const performanceStandards = [
  { moduleName: "QC قفل", minPerHour: 81, maxPerHour: 91 },
  { moduleName: "پرچ بغل", minPerHour: 120, maxPerHour: 130 },
  { moduleName: "پرس کلیپس", minPerHour: 250, maxPerHour: 275 },
  { moduleName: "مونتاژ کلیپس", minPerHour: 106, maxPerHour: 116 },
  { moduleName: "چک قفل و پرس لوله", minPerHour: 95, maxPerHour: 105 },
  { moduleName: "مغزی کانولا", minPerHour: 120, maxPerHour: 175 },
  { moduleName: "مونتاژ شیر کانولا", minPerHour: 120, maxPerHour: 175 },
  { moduleName: "پرس لوله و قفل", minPerHour: 95, maxPerHour: 105 },
  { moduleName: "مونتاژ فک فلزی", minPerHour: 40, maxPerHour: 45 },
  { moduleName: "هولدر اسلایدر", minPerHour: 75, maxPerHour: 85 },
  { moduleName: "ماندرن ۲", minPerHour: 42, maxPerHour: 55 },
  { moduleName: "QC پوشر", minPerHour: 56, maxPerHour: 62 },
  { moduleName: "QC نهایی", minPerHour: 56, maxPerHour: 62 },
  { moduleName: "ربات پوشر", minPerHour: 64, maxPerHour: 68 },
  { moduleName: "QC سوزن", minPerHour: 56, maxPerHour: 62 },
  { moduleName: "مونتاژ ناخنی", minPerHour: 105, maxPerHour: 115 },
  { moduleName: "ماندرن ۱", minPerHour: 68, maxPerHour: 81 },
  { moduleName: "بسته‌بندی تروکار ۱۰ دوقلو", minPerHour: 70, maxPerHour: 85 },
  { moduleName: "ماژول ۲ ماندرن", minPerHour: 68, maxPerHour: 81 },
];

// Resolve only an option already matched to the product by the route selector.
// This catalog has no effective dates. Never apply it to a saved record on read.
export function moduleStandard(productName, option) {
  if (!option || !productName) return undefined;
  const label = normalizeAssemblyName(option.label);
  const title = normalizeAssemblyName(option.title);
  const finalQc = assemblyModuleFamily(productName) === 'stapler' &&
    label === normalizeAssemblyName('QC مرحلهٔ نهایی');
  const matches = performanceStandards.filter(row => {
    const key = normalizeAssemblyName(row.moduleName);
    return key === label || key === title || (finalQc && row.moduleName === 'QC نهایی');
  });
  return matches.length === 1 ? matches[0] : undefined;
}
