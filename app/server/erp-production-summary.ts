import {jalaliMonthDays, jalaliMonths} from '../lib/production-period.mjs';
import type {AssistantReport} from '../lib/erp-assistant-report';
import type {OperationalFilters} from './erp-operational-registry';

type Row = AssistantReport['rows'][number];
const digits = new Intl.NumberFormat('fa-IR', {useGrouping:true});
const displayDate = (date:string) => date.replace(/\d/g, digit => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]);

function periodLabel(filters: OperationalFilters) {
  const from = String(filters.from ?? ''), to = String(filters.to ?? '');
  if (!from || !to) return 'در این انتخاب';
  if (from === to) return 'در ' + displayDate(from);
  const key = from.slice(0, 7);
  if (from.endsWith('/01') && to === key + '/' + jalaliMonthDays(key)) {
    return 'در ' + jalaliMonths[Number(key.slice(5)) - 1] + ' ' + displayDate(key.slice(0, 4));
  }
  return 'از ' + displayDate(from) + ' تا ' + displayDate(to);
}

function sum(rows:Row[], ...fields:string[]) {
  let total = 0;
  for (const row of rows) {
    for (const field of fields) {
      const n = row[field];
      if (typeof n !== 'number' || n < 0 || !Number.isSafeInteger(n) || !Number.isSafeInteger(total + n)) return null;
      total += n;
    }
  }
  return total;
}

function quantity(value:number|null, unit:string) {
  return value === null ? 'مقدار نامشخص' : digits.format(value) + ' ' + unit;
}

export type ReportMetric = {label:string; value:string};

export function productionMetrics(rows:Row[]):ReportMetric[] {
  const cleanroom = rows.filter(row => row.formType === 'production');
  const injection = rows.filter(row => row.formType === 'injection');
  const qc = rows.filter(row => row.formType === 'qc');
  const metrics:ReportMetric[] = [];
  function add(label:string, group:Row[], ...fields:string[]) {
    const value = group.length ? sum(group, ...fields) : null;
    if (value !== null) metrics.push({label, value:digits.format(value)});
  }
  add('جمع تولید کلین‌روم', cleanroom, 'acceptedCount', 'repairedCount');
  add('محصول سالم کلین‌روم', cleanroom, 'acceptedCount');
  add('محصول تعمیری کلین‌روم', cleanroom, 'repairedCount');
  add('قطعات سالم تزریق', injection, 'acceptedCount');
  add('قطعات ضایعاتی تزریق', injection, 'scrapCount');
  add('نمونه‌های کنترل کیفیت', qc, 'totalCount');
  add('نمونه‌های پذیرفته کنترل کیفیت', qc, 'acceptedCount');
  add('نمونه‌های ردشده کنترل کیفیت', qc, 'rejectedCount');
  return metrics;
}

// Match the cleanroom declaration (healthy + repaired). An injected component
// or a QC sample can describe the same item at a different stage.
export function productionSummary(rows:Row[], filters:OperationalFilters) {
  const period = periodLabel(filters);
  if (!rows.length) return period + ' هیچ ثبت تولید، تزریق یا کنترل کیفیت مطابق این انتخاب پیدا نشد.';
  const lines:string[] = [];
  const produced = rows.filter(row => row.formType === 'production');
  if (produced.length) {
    const total = quantity(sum(produced, 'acceptedCount', 'repairedCount'), 'عدد');
    lines.push('تولید اعلام‌شدهٔ کلین‌روم ' + period + ' ' + total + ' بوده است. از این مقدار، ' +
      quantity(sum(produced, 'acceptedCount'), 'عدد سالم') + ' و ' + quantity(sum(produced, 'repairedCount'), 'عدد تعمیری') + ' ثبت شده است.');
    const products = new Map<string, Row[]>();
    for (const row of produced) {
      const name = String(row.productName || 'محصول بدون نام');
      const group = products.get(name) ?? [];
      group.push(row);
      products.set(name, group);
    }
    const ranked = [...products].map(([name, group]) => ({name, count:sum(group, 'acceptedCount', 'repairedCount')}))
      .sort((a,b) => (b.count ?? -1) - (a.count ?? -1) || a.name.localeCompare(b.name, 'fa'));
    const shown = ranked.slice(0, 5).map(p => p.name.slice(0,160) + ' (' + quantity(p.count,'عدد') + ')');
    lines.push((ranked.length > shown.length ? 'بیشترین تولید ثبت‌شده برای ' : 'به تفکیک محصول، ') + shown.join('، ') +
      (ranked.length > shown.length ? '. ' + digits.format(ranked.length - shown.length) + ' محصول دیگر هم ثبت دارند.' : '.'));
  } else if (!filters.formType || filters.formType === 'production') {
    lines.push(period + ' در گزارش قابل مشاهده، اعلام تولید کلین‌روم ثبت نشده است.');
  }
  const injected = rows.filter(row => row.formType === 'injection');
  if (injected.length) {
    lines.push('در تزریق ' + (lines.length ? '' : period + '، ') + quantity(sum(injected, 'acceptedCount'), 'قطعهٔ سالم') +
      ' و ' + quantity(sum(injected, 'scrapCount'), 'قطعهٔ ضایعاتی') + ' ثبت شده است.');
  }
  const inspected = rows.filter(row => row.formType === 'qc');
  if (inspected.length) {
    lines.push('کنترل کیفیت ' + (lines.length ? '' : period + '، ') + quantity(sum(inspected, 'totalCount'), 'نمونه') + ' را بررسی کرده است. ' +
      quantity(sum(inspected, 'acceptedCount'), 'نمونه پذیرفته') + ' و ' + quantity(sum(inspected, 'rejectedCount'), 'نمونه رد') + ' شده است.');
  }
  if (!lines.length) return period + ' ' + quantity(sum(rows, 'recordCount'), 'ثبت عملیاتی') + ' با نوع عملیات نامشخص دیده می‌شود.';
  return lines.join('\n');
}
