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
// Support entries can carry an explicitly selected product; missing or malformed
// metadata is never treated as evidence that a product was involved.
export function laborProduct(row) {
  if (row.activityType !== 'support') return row.productName || '';
  try {
    const details = typeof row.operationDetails === 'string' ? JSON.parse(row.operationDetails || '{}') : row.operationDetails || {};
    return typeof details.supportWork?.productName === 'string' ? details.supportWork.productName : '';
  } catch { return ''; }
}
export function laborProductMatches(row, product) { return !product || laborProduct(row) === product; }
export function formatLaborTime(value) {
  const minutes=chartNumber(value);
  if(minutes===null || !Number.isSafeInteger(minutes))return 'نامشخص';
  return `${Math.floor(minutes/60).toLocaleString('fa-IR')}:${(minutes%60).toLocaleString('fa-IR',{minimumIntegerDigits:2})}`;
}
const participants=row=>[{personnelId:row.operatorPersonnelId || '',personnelNumber:row.operatorPersonnelNumber || '',name:row.operatorName,actualMinutes:row.actualMinutes,role:'اصلی'},...(row.helpers||[]).map(h=>({...h,personnelId:h.verifiedPersonnelId || '',personnelNumber:h.verifiedPersonnelNumber || '',role:'کمکی'}))];
export function laborPeople(records) {
  const byId=new Map();let unknown=false;
  for(const row of records)for(const person of participants(row)){
    if(!person.personnelId){unknown=true;continue;}
    if(!byId.has(person.personnelId))byId.set(person.personnelId,{name:person.name || 'نامشخص',number:person.personnelNumber || ''});
  }
  const list=[...byId].map(([id,person])=>({value:`id:${id}`,name:`${person.name} · ${person.number || 'شماره پرسنلی نامشخص'}`})).sort((a,b)=>a.name.localeCompare(b.name,'fa')||a.value.localeCompare(b.value));
  if(unknown)list.push({value:'unknown',name:'بدون شناسهٔ قابل تفکیک'});
  return list;
}

// A team produces one shared quantity.  A helper's time is reported, while
// output is recorded once and never used to calculate individual performance.
export function performanceParticipants(records, {person='',labels=laborPeople(records)} = {}) {
  const labelsById=new Map(labels.map(item=>[item.value,item.name]));
  return records.flatMap(row => {
    const helpers = Array.isArray(row.helpers) ? row.helpers : [];
    const team = helpers.length > 0;
    const support = row.activityType === 'support';
    const people = participants(row);
    return people.filter(p => !person || (person==='unknown' ? !p.personnelId : person.startsWith('id:') && `id:${p.personnelId}`===person)).map((p,index) => {
      const minutes=chartNumber(p.actualMinutes);
      const hours = minutes === null ? null : minutes / 60;
      const isPrimary = p.role === 'اصلی';
      const output = isPrimary && !support ? chartNumber(row.healthyCount) : null;
      const minimum = !team && !support && hours !== null && Number(row.performanceMinPerHour)>0 ? hours * Number(row.performanceMinPerHour) : null;
      const maximum = !team && !support && hours !== null && Number(row.performanceMaxPerHour)>0 ? hours * Number(row.performanceMaxPerHour) : null;
      const result = support ? 'فعالیت جانبی؛ بدون ارزیابی تولید' : team ? 'گروهی؛ بدون ارزیابی فردی' : output===null || minimum===null || maximum===null ? 'بدون استاندارد' : output < minimum ? 'کمتر از حداقل' : output > maximum ? 'بالاتر از حداکثر' : 'داخل بازه';
      return {row, name:p.personnelId?(labelsById.get(`id:${p.personnelId}`)||`${p.name||'نامشخص'} · شماره پرسنلی نامشخص`):`${p.name||'نامشخص'} · هویت نامشخص`, role:p.role, key:`${row.id}:${p.role}:${p.personnelId || index}`, minutes, hours, output, minimum, maximum, result, team, support};
    });
  });
}
export function laborSummary(records) {
  const groups = new Map();
  for (const row of records) {
    const support = row.activityType === "support";
    const name = support ? row.activityName || row.moduleName || 'فعالیت نامشخص' : row.productName || 'محصول نامشخص';
    const product = laborProduct(row) || 'محصول نامشخص';
    const key = JSON.stringify([support ? 'support' : 'production',name,product]);
    const group = groups.get(key) || { key,name,product,kind: support ? "کار جانبی" : "تولید مستقیم", minutes: 0, people: new Set(), hasUnknownPeople:false, records: 0 };
    for (const person of participants(row)) {
      const minutes=chartNumber(person.actualMinutes);
      group.minutes=group.minutes===null||minutes===null?null:group.minutes+minutes;
      if (person.personnelId) group.people.add(person.personnelId);else group.hasUnknownPeople=true;
    }
    group.records++;
    groups.set(key, group);
  }
  return [...groups.values()].map(row => ({ ...row, uniquePeople: row.hasUnknownPeople?null:row.people.size, hours: row.minutes===null?null:row.minutes / 60 }))
    .sort((a, b) => (b.minutes??-1) - (a.minutes??-1) || a.name.localeCompare(b.name, "fa"));
}
