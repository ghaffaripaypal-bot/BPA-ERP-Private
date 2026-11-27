import { inReportRange, reportDate, reportRangeError } from './management-report-filters.mjs';
import { injectionMachineOptions } from './milad-dashboard.mjs';

function readObject(value) {
  if (value && typeof value === 'object') return value;
  try {
    return JSON.parse(value || '{}') || {};
  } catch {
    return {};
  }
}

function text(value) {
  return typeof value === 'string' ? value.normalize('NFC').trim() : '';
}

function observedPart(record) {
  const output = readObject(record.injectionOutputPart);
  const detail = readObject(record.operationDetails);
  const name = text(detail.outputItemName) || text(record.moduleName) || text(record.productName);
  const id = text(output.id);
  return { id, name, code: text(output.code) };
}

/**
 * Select from the same fully loaded, permission-scoped records for both views.
 * Keep exact historical names when no canonical identity can be proven.
 * @template T
 * @param {T[]} records
 * @param {{mode: 'machine' | 'part', machine: string, part: string, from: string, to: string}} filters
 * @param {{code: string, name: string}[]} definitions
 */
export function injectionReport(records, filters, definitions) {
  const observed = records.filter(row => row.formType === 'injection' && row.result !== 'cancelled');
  const { options: machineOptions, aliases } = injectionMachineOptions(observed, definitions);
  const machineNames = new Map(machineOptions.map(machine => [machine.id, machine.name]));
  const candidateParts = observed.map(observedPart);
  const identitiesByName = new Map();
  const partOptions = new Map();
  for (const { id, name, code } of candidateParts) {
    if (!id) continue;
    if (!partOptions.has('catalog:' + id)) {
      partOptions.set('catalog:' + id, `${name || 'قطعهٔ نامشخص'}${code ? ' · ' + code : ''}`);
    }
    if (!name) continue;
    if (!identitiesByName.has(name)) identitiesByName.set(name, new Set());
    identitiesByName.get(name).add(id);
  }

  const rangeError = reportRangeError(filters.from, filters.to);
  const rows = [];
  const machines = new Map();
  for (const [index, record] of observed.entries()) {
    const { id, name } = candidateParts[index];
    const ids = identitiesByName.get(name);
    const linkedId = id || (ids?.size === 1 ? ids.values().next().value : '');
    const key = linkedId ? 'catalog:' + linkedId : name ? 'legacy:' + name : 'unknown';
    if (!partOptions.has(key)) {
      partOptions.set(key, name ? name + ' · سابقهٔ بدون شناسنامه' : 'قطعهٔ نامشخص');
    }
    if (rangeError || ((filters.from || filters.to) && !inReportRange(record.workDate, filters.from, filters.to))) continue;
    const machine = aliases.get(record.machineCode) || record.machineCode || '';
    if (filters.mode === 'part') {
      if (filters.part && filters.part !== key) continue;
    } else if (filters.machine && (aliases.get(filters.machine) || filters.machine) !== machine) continue;

    const machineName = machineNames.get(machine) || machine || 'دستگاه نامشخص';
    rows.push({ record, date: reportDate(record.workDate), machineName, partName: name || 'قطعهٔ نامشخص' });
    if (!machines.has(machine)) machines.set(machine, { id: machine, name: machineName, rows: [] });
    machines.get(machine).rows.push(record);
  }
  const compareNames = (a, b) => a.name.localeCompare(b.name, 'fa', { numeric: true });
  return {
    rows,
    rangeError,
    machines: [...machines.values()].sort(compareNames),
    machineOptions,
    partOptions: [...partOptions.entries()].map(([id, name]) => ({ id, name })).sort(compareNames),
  };
}
