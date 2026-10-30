const dateTime = new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-arabext', {
  timeZone: 'Asia/Tehran', calendar: 'persian', numberingSystem: 'arabext',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

// Only explicit instants enter this formatter; business dates must keep their own path.
function instantDate(value) {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : null;
  if (typeof value === 'number') {
    const date = new Date(value);
    return Number.isFinite(value) && Number.isFinite(date.getTime()) ? date : null;
  }
  if (typeof value !== 'string') return null;
  const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.[0-9]{1,9})?(Z|[+-]([0-9]{2}):([0-9]{2}))$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute, second, , offsetHour, offsetMinute] = match;
  const calendar = new Date(0);
  calendar.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
  if (calendar.getUTCFullYear() !== Number(year) || calendar.getUTCMonth() !== Number(month) - 1 || calendar.getUTCDate() !== Number(day)
    || Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59
    || Number(offsetHour || 0) > 23 || Number(offsetMinute || 0) > 59) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

export function formatReportInstant(value) {
  const date = instantDate(value);
  if (!date) return 'زمان نامشخص';
  const parts = Object.fromEntries(dateTime.formatToParts(date).map(part => [part.type, part.value]));
  const padded = (key, length = 2) => parts[key].padStart(length, '۰');
  return padded('year', 4) + '/' + padded('month') + '/' + padded('day') + ' ' + padded('hour') + ':' + padded('minute') + ':' + padded('second');
}

// SQLite CURRENT_TIMESTAMP is UTC. Business dates and naive ISO values are
// deliberately excluded: they do not identify a known absolute instant.
export function reportInstantIso(value) {
  const candidate = typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,9})?$/.test(value)
    ? value.replace(' ', 'T') + 'Z' : value;
  const date = instantDate(candidate);
  return date ? date.toISOString() : null;
}

// Callers enumerate known instant fields in a report DTO. Never recurse into
// historical JSON, business dates or cursor strings, and never mutate the rows.
export function reportWireRows(rows, fields) {
  return rows.map(row => {
    const result = {...row};
    for (const field of fields) if (Object.hasOwn(row, field)) result[field] = reportInstantIso(row[field]);
    return result;
  });
}
