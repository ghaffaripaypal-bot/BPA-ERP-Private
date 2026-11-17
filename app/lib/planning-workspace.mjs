import {jalaliMonths,latinDigits,productionMonthForDate} from './production-period.mjs';

export const planningViews = ['plan', 'material-needs', 'work-orders', 'progress', 'ppc'];

export function planningEntry(canView) {
  return planningViews.find(canView);
}

function planningMonth(value = '') {
  const ascii = latinDigits(value).trim();
  const numeric = /^(1[2-5]\d{2}|1600)[/-](0?[1-9]|1[0-2])(?:$|[/-])/.exec(ascii);
  if (numeric) return numeric[1] + '/' + numeric[2].padStart(2, '0');
  const named = /^([^ ]+)\s+(1[2-5]\d{2}|1600)$/.exec(ascii);
  if (!named) return '';
  const month = jalaliMonths.indexOf(named[1]) + 1;
  return month ? named[2] + '/' + String(month).padStart(2, '0') : '';
}

export function planningScopeFromUrl(query) {
  const params = new URLSearchParams(query);
  return {product: (params.get('planningProduct') || '').slice(0, 240), month: planningMonth(params.get('planningMonth') || '')};
}

export function withPlanningScope(query, scope) {
  const params = new URLSearchParams(query);
  for (const [key, value] of [['planningProduct',scope.product], ['planningMonth',scope.month]]) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  return '?' + params.toString();
}

function rowMonth(row, months) {
  const documentMonth = row.planMonth || months?.get(row.planId);
  return documentMonth ? planningMonth(documentMonth) : planningMonth(productionMonthForDate(row.workDate));
}

export function matchesPlanningScope(row, scope, months) {
  return (!scope.product || scope.product === row.productName) && (!scope.month || scope.month === rowMonth(row, months));
}

export function planningOptions(rows, months) {
  const products = new Set();
  const monthsInRows = new Set();
  for (const row of rows) {
    if (row.productName) products.add(row.productName);
    const month = rowMonth(row, months);
    if (month) monthsInRows.add(month);
  }
  return {products: [...products].sort((a,b) => a.localeCompare(b,'fa')), months: [...monthsInRows].sort().reverse()};
}
