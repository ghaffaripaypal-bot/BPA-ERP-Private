import {chartNumber} from './report-chart.mjs';
const time = value => {
  const match = /^(\d{2}):(\d{2})$/.exec(String(value));
  return match && +match[1] < 24 && +match[2] < 60 ? +match[1] * 60 + +match[2] : null;
};
export function helperMinutes(row, main) {
  const start = time(main.startTime), end = time(main.endTime);
  const helperStart = time(row.startTime), helperEnd = time(row.endTime);
  const downtime = Number(row.downtimeMinutes ?? 0);
  if ([start, end, helperStart, helperEnd].includes(null) || !Number.isSafeInteger(downtime) || downtime < 0) throw new Error("ساعت و توقف نفر کمکی معتبر نیست.");
  const elapsed = (end - start + 1440) % 1440;
  const offset = (helperStart - start + 1440) % 1440;
  const duration = (helperEnd - helperStart + 1440) % 1440;
  if (!elapsed || !duration || offset + duration > elapsed || downtime >= duration) throw new Error("زمان نفر کمکی باید داخل بازه کار ماژول و کارکرد مفید او بیشتر از صفر باشد.");
  return duration - downtime;
}
export function moduleParticipants(record) {
  return [{ personnelId: record.operatorUserId || "", name: record.operatorName, actualMinutes: Number(record.actualMinutes) || 0 }, ...(record.helpers || [])];
}
export function moduleLaborMinutes(record) { return moduleParticipants(record).reduce((sum, row) => sum + Number(row.actualMinutes || 0), 0); }
export function laborSummary(records) {
  const groups = new Map();
  for (const row of records) {
    const support = row.activityType === "support";
    const name = support ? row.activityName || row.moduleName : row.productName;
    if (!name) continue;
    const key = `${support ? "support" : "production"}:${name}`;
    const group = groups.get(key) || { name, kind: support ? "کار جانبی" : "تولید مستقیم", minutes: 0, people: new Set(), records: 0 };
    for (const person of [{personnelId:row.operatorUserId||'',name:row.operatorName,actualMinutes:row.actualMinutes},...(row.helpers||[])]) {
      const minutes=chartNumber(person.actualMinutes);
      group.minutes=group.minutes===null||minutes===null?null:group.minutes+minutes;
      if (person.personnelId || person.name) group.people.add(person.personnelId || person.name);
    }
    group.records++;
    groups.set(key, group);
  }
  return [...groups.values()].map(row => ({ ...row, uniquePeople: row.people.size, hours: row.minutes===null?null:Math.round(row.minutes / 60 * 10) / 10 }))
    .sort((a, b) => (b.minutes??-1) - (a.minutes??-1) || a.name.localeCompare(b.name, "fa"));
}
