const time = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
export function validateQcStops(rows) {
  if (!Array.isArray(rows) || rows.length > 30) throw new Error('حداکثر ۳۰ ردیف توقف مجاز است.');
  return rows.map((row, index) => {
    const start = String(row?.start || ''), end = String(row?.end || ''), reason = String(row?.reason || '').trim();
    if (!time(start) || !time(end) || !reason || reason.length > 500) throw new Error(`ساعت شروع، پایان و علت توقف ${index + 1} را کامل کنید.`);
    const minutes = value => Number(value.slice(0,2)) * 60 + Number(value.slice(3));
    const duration = minutes(end) - minutes(start);
    if (duration <= 0) throw new Error(`پایان توقف ${index + 1} باید بعد از شروع آن باشد.`);
    return { start, end, reason, duration };
  });
}
