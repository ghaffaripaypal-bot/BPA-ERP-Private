export const LEAVE_DAY_MINUTES = 9 * 60;
const digits = value => String(value ?? '').replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const collator = new Intl.Collator('fa', { numeric: true, sensitivity: 'base' });
export function sortPersonnel(rows) {
  return [...rows].sort((a, b) => {
    const left = digits(a.personnelNo).trim(), right = digits(b.personnelNo).trim();
    return Number(!left) - Number(!right) || collator.compare(left, right) || collator.compare(a.fullName || '', b.fullName || '') || String(a.id).localeCompare(String(b.id));
  });
}
export function hoursToMinutes(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const text = digits(value).trim().replace('٫', '.');
  let minutes;
  if (/^\d+:[0-5]\d$/.test(text)) {
    const [hours, fraction] = text.split(':').map(Number); minutes = hours * 60 + fraction;
  } else if (/^\d+(?:\.\d+)?$/.test(text)) minutes = Number(text) * 60;
  else return null;
  const rounded = Math.round(minutes);
  return Number.isSafeInteger(rounded) && rounded >= 0 && Math.abs(minutes - rounded) < 0.000001 ? rounded : null;
}
export function minutesToHoursInput(value) {
  const minutes = Number(value || 0);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}
export function leaveBalance(days, minutes) {
  const totalMinutes = Math.round(Number(days || 0) * LEAVE_DAY_MINUTES + Number(minutes || 0));
  return { days: Math.floor(totalMinutes / LEAVE_DAY_MINUTES), hours: (totalMinutes % LEAVE_DAY_MINUTES) / 60, totalMinutes };
}
export function leaveBalanceLabel(days, minutes) {
  const balance = leaveBalance(days, minutes), format = value => Number(value).toLocaleString('fa-IR', { maximumFractionDigits: 4 });
  const remaining = balance.totalMinutes % LEAVE_DAY_MINUTES;
  return `${format(balance.days)} روز و ${format(Math.floor(remaining / 60))} ساعت${remaining % 60 ? ` و ${format(remaining % 60)} دقیقه` : ''}`;
}
export function leaveRevision(row) {
  const values = ['id', 'personnelId', 'personnelName', 'leaveType', 'leaveCategory', 'leaveDate', 'leaveEndDate', 'durationDays', 'coveredDates', 'startTime', 'endTime', 'minutes', 'notes', 'status'].map(key => row[key]);
  if(row.editCount) values.push(Number(row.editCount));
  return JSON.stringify(values);
}
