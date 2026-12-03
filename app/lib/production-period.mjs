export const jalaliMonths = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
export const latinDigits = value => String(value).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const persian = new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'UTC'});
function jalali(date){const p=Object.fromEntries(persian.formatToParts(date).map(p=>[p.type,p.value]));return `${p.year}/${p.month}/${p.day}`;}
export function productionMonthForDate(value){
  let date=latinDigits(value).trim().slice(0,10).replaceAll('-','/');
  if(!/^\d{4}\/\d{2}\/\d{2}$/.test(date))return '';
  if(Number(date.slice(0,4))>=1700){const converted=new Date(date.replaceAll('/','-')+'T00:00:00Z');if(!Number.isFinite(converted.getTime()))return '';date=jalali(converted);}
  const [year,month]=date.split('/').map(Number);
  return year>=1200&&year<=1600&&month>=1&&month<=12?`${jalaliMonths[month-1]} ${year}`:'';
}
export function productionPeriod(planMonth) {
  const [monthName,rawYear]=latinDigits(planMonth).trim().split(/\s+/),month=jalaliMonths.indexOf(monthName)+1,year=Number(rawYear);
  if(!month || !Number.isInteger(year) || year<1200 || year>1600)throw Error('ماه برنامه معتبر نیست.');
  const pad=n=>String(n).padStart(2,'0');
  const start=`${year}/${pad(month)}/01`,end=`${month===12?year+1:year}/${pad(month===12?1:month+1)}/01`;
  // Intl is the same calendar used by the UI; searching a bounded year avoids a
  // second, independently maintained leap-year algorithm (especially Esfand).
  let gregorianStart='',gregorianEnd='';
  for(let stamp=Date.UTC(year+621,0,1),i=0;i<460;i++,stamp+=86400000){const date=new Date(stamp),key=jalali(date);if(key===start)gregorianStart=date.toISOString().slice(0,10).replaceAll('-','/');if(key===end){gregorianEnd=date.toISOString().slice(0,10).replaceAll('-','/');break;}}
  if(!gregorianStart || !gregorianEnd)throw Error('بازه تقویم ماه قابل محاسبه نیست.');
  return {key:`${year}/${pad(month)}`,start,end,gregorianStart,gregorianEnd};
}
export function periodHasEnded(period,now=new Date()){
  const tehran=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Tehran'}).format(now).replaceAll('-','/');
  return tehran>=period.gregorianEnd;
}
const monthDaysCache=new Map();
export function jalaliMonthDays(value){
  const key=latinDigits(value).trim();
  if(!/^1[34]\d{2}\/(0[1-9]|1[0-2])$/.test(key))return null;
  if(!monthDaysCache.has(key)){
    const [year,month]=key.split('/').map(Number);
    const period=productionPeriod(`${jalaliMonths[month-1]} ${year}`);
    const stamp=date=>Date.parse(date.replaceAll('/','-')+'T00:00:00Z');
    monthDaysCache.set(key,(stamp(period.gregorianEnd)-stamp(period.gregorianStart))/86400000);
  }
  return monthDaysCache.get(key);
}
export function isValidJalaliDate(value){
  const key=latinDigits(value).trim().replaceAll('-','/');
  if(!/^1[34]\d{2}\/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])$/.test(key))return false;
  const days=jalaliMonthDays(key.slice(0,7));
  const day=Number(key.slice(8));
  return days!==null && day>=1 && day<=days;
}
export function normalizeTextSql(expression){
  let sql=`trim(${expression})`;
  for(const digits of ['۰۱۲۳۴۵۶۷۸۹','٠١٢٣٤٥٦٧٨٩'])for(let i=0;i<10;i++)sql=`replace(${sql},'${digits[i]}','${i}')`;
  return sql;
}
export const normalizeDateSql = expression => `replace(substr(${normalizeTextSql(expression)},1,10),'-','/')`;
// HR archives include date-only Jalali and Gregorian values with variable-width components.
// Keep the original calendar and return a sortable day key only for recognized spellings.
export function paddedDateSql(expression){
  return `(WITH input(raw) AS MATERIALIZED (SELECT replace(${normalizeTextSql(expression)},'-','/')),
    source(day) AS (SELECT substr(raw,1,instr(replace(raw,' ','T')||'T','T')-1) FROM input),
    parts AS (SELECT day,CAST(substr(day,1,4) AS INTEGER) AS y,CAST(substr(day,6) AS INTEGER) AS m,
      CAST(substr(day,6+instr(substr(day,6),'/')) AS INTEGER) AS d FROM source)
    SELECT printf('%04d/%02d/%02d',y,m,d) FROM parts WHERE m BETWEEN 1 AND 12 AND d BETWEEN 1 AND 31
      AND day IN (printf('%04d/%02d/%02d',y,m,d),printf('%04d/%d/%02d',y,m,d),printf('%04d/%02d/%d',y,m,d),printf('%04d/%d/%d',y,m,d)))`;
}
export function sameProductionMonth(a,b){try{return productionPeriod(a).key===productionPeriod(b).key;}catch{return false;}}
export function inPeriodSql(expression){const date=normalizeDateSql(expression);return `((${date} >= ? AND ${date} < ?) OR (${date} >= ? AND ${date} < ?))`;}
export const periodArgs = period => [period.start,period.end,period.gregorianStart,period.gregorianEnd];
