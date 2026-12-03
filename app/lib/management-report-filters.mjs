import {latinDigits,normalizeTextSql} from './production-period.mjs';
import {validReportDate} from './daily-work-report.mjs';
import {reportDayBounds} from './report-day-bounds.mjs';

const calendar=new Intl.DateTimeFormat('en-US-u-ca-persian',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'});
const pad=value=>String(value).padStart(2,'0');
function calendarParts(date){
 return Object.fromEntries(calendar.formatToParts(date).map(part=>[part.type,part.value]));
}
function persianDay(date){
 const p=calendarParts(date);
 return `${p.year}/${p.month}/${p.day}`;
}
// March 25 is already in Farvardin. Step back its day number to inspect
// the last day of the preceding Esfand using the same ICU calendar as the UI.
const leapYears=new Map();
function leapYear(year){
 if(!leapYears.has(year)){
  const farvardin=Date.UTC(year+622,2,25,12);
  const end=farvardin-Number(calendarParts(new Date(farvardin)).day)*86400000;
  leapYears.set(year,Number(calendarParts(new Date(end)).day)===30);
 }
 return leapYears.get(year);
}
export function normalizeReportBound(value){
 const raw=latinDigits(value||'').trim();
 return raw.replace(/^(1[2-6]\d{2})\/(\d{1,2})\/(\d{1,2})$/,(_,year,month,day)=>`${year}/${pad(month)}/${pad(day)}`);
}
function validJalaliDay(key){
 if(!/^1[2-6]\d{2}\/\d\d\/\d\d$/.test(key))return false;
 const [year,month,day]=key.split('/').map(Number);
 if(month<1||month>12||day<1||day>31)return false;
 return month<=6||day<=29||(day===30&&(month!==12||leapYear(year)));
}
const datePattern=/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[ T]((?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?)(Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?$/i;
export function reportDate(value){
 if(value instanceof Date)return Number.isFinite(value.getTime())?persianDay(value):'';
 const match=datePattern.exec(latinDigits(value||'').trim());
 if(!match)return '';
 const [,year,month,day,time,zone]=match;
 if(zone&&zone.length>1&&Number(zone.slice(1,3))>14)return '';
 const key=`${year}/${pad(month)}/${pad(day)}`;
 if(Number(year)<1700)return validJalaliDay(key)?key:'';
 const date=key.replaceAll('/','-');
 if(!validReportDate(date))return '';
 const instant=new Date(`${date}T${time||'00:00'}${zone||'Z'}`);
 return Number.isFinite(instant.getTime())?persianDay(instant):'';
}
export function reportRangeError(from,to){
 const a=normalizeReportBound(from),b=normalizeReportBound(to);
 if((a&&!validJalaliDay(a))||(b&&!validJalaliDay(b)))return 'تاریخ شمسی معتبر انتخاب کنید.';
 return a&&b&&a>b?'تاریخ پایان نباید پیش از تاریخ شروع باشد.':'';
}
export function inReportRange(value,from,to){
 const day=reportDate(value),a=normalizeReportBound(from),b=normalizeReportBound(to);
 return Boolean(day&&(!a||(validJalaliDay(a)&&day>=a))&&(!b||(validJalaliDay(b)&&day<=b)));
}

export function workDateRangeValues(from,to){
 if(!from&&!to)return ['[]','','','',''];
 const fromYear=from?Number(from.slice(0,4)):1200,toYear=to?Number(to.slice(0,4)):1699;
 const leap=[];
 for(let year=fromYear;year<=toYear;year++)if(leapYear(year))leap.push(year);
 return [JSON.stringify(leap),from.replaceAll('/','-'),to.replaceAll('/','-'),
   from?reportDayBounds(from).start:'',to?reportDayBounds(to).end:''];
}
// SQLite has no Persian calendar. Compare the parsed parts with their possible
// spellings before comparing days: CAST alone accepts strings such as "3foo".
export function workDatePredicate(column,bounds){
 // Materialize the normalized text and parsed key once per row. Inlining
 // would repeat all twenty numeral replacements for each spelling check.
 return `EXISTS(WITH
   source(raw) AS MATERIALIZED (SELECT upper(replace(replace(${normalizeTextSql(column)},'/','-'),' ','T'))),
   split AS (SELECT substr(raw,1,instr(raw||'T','T')-1) AS day, substr(raw,instr(raw||'T','T')) AS rawTail FROM source),
   fields AS (SELECT day,CASE WHEN rawTail GLOB '*[+-][0-9][0-9][0-9][0-9]'
     THEN substr(rawTail,1,length(rawTail)-2)||':'||substr(rawTail,-2) ELSE rawTail END AS tail,CAST(substr(day,1,4) AS INTEGER) AS y,CAST(substr(day,6) AS INTEGER) AS m,
     CAST(substr(day,6+instr(substr(day,6),'-')) AS INTEGER) AS d FROM split),
   keys AS MATERIALIZED (SELECT *, printf('%04d-%02d-%02d',y,m,d) AS dayKey FROM fields),
   valid AS (SELECT *,datetime(dayKey||tail) AS utc FROM keys WHERE day IN
     (dayKey,printf('%04d-%d-%02d',y,m,d),printf('%04d-%02d-%d',y,m,d),printf('%04d-%d-%d',y,m,d))
     AND (tail='' OR (tail GLOB 'T[0-2][0-9]:[0-5][0-9]*' AND substr(tail,2,2)<'24' AND datetime('2000-01-01'||tail) IS NOT NULL)))
   SELECT 1 FROM valid WHERE CASE WHEN y BETWEEN 1200 AND 1699 THEN
     m BETWEEN 1 AND 12 AND d BETWEEN 1 AND CASE WHEN m<=6 THEN 31 WHEN m<12 THEN 30
       WHEN y IN (SELECT value FROM json_each(${bounds}.leapYears)) THEN 30 ELSE 29 END
       AND (${bounds}.fromDay='' OR dayKey>=${bounds}.fromDay) AND (${bounds}.toDay='' OR dayKey<=${bounds}.toDay)
     ELSE y>=1700 AND date(dayKey,'+0 days')=dayKey AND (${bounds}.utcStart='' OR utc>=${bounds}.utcStart)
       AND (${bounds}.utcEnd='' OR utc<${bounds}.utcEnd) END)`;
}
export function progressFilter(params,prefix=''){
 const from=normalizeReportBound(params.get('from')),to=normalizeReportBound(params.get('to')),error=reportRangeError(from,to);if(error)throw Error(error);
 const terms=[],args=[],product=params.get('product')||'';
 if(product){terms.push(`${prefix}product_name = ?`);args.push(product);}
 if(from||to){
  terms.push(`EXISTS (WITH bounds(leapYears,fromDay,toDay,utcStart,utcEnd) AS (VALUES(?,?,?,?,?))
    SELECT 1 FROM bounds WHERE ${workDatePredicate(`${prefix}work_date`,'bounds')})`);
  args.push(...workDateRangeValues(from,to));
 }
 return {where:terms.length?' WHERE '+terms.join(' AND '):'',args};
}
export function reportPageCursor(raw){
 if(!raw)return null;
 try{const parsed=JSON.parse(raw);if(Array.isArray(parsed)&&parsed.length===2&&parsed.every(v=>typeof v==='string'&&v.length>0&&v.length<=120))return parsed;}catch{/* Invalid cursors are rejected below. */}
 throw Error('نشانی صفحهٔ گزارش معتبر نیست.');
}
export function auditInstantSql(column='created_at'){
 return `datetime(replace(replace(${column},'T',' '),'Z',''))`;
}

export function auditPageQuery(params){
 const from=normalizeReportBound(params.get('from')),to=normalizeReportBound(params.get('to')),error=reportRangeError(from,to);if(error)throw Error(error);
 const terms=[],args=[],area=(params.get('area')||'').slice(0,80);
 if(area){terms.push('area = ?');args.push(area);}
 const user=(params.get('user')||'').slice(0,160),search=(params.get('q')||'').slice(0,300).trim();
 if(user){terms.push('created_by_name = ?');args.push(user);}
 if(search){const literal='%'+search.replace(/[\\%_]/g,'\\$&')+'%';terms.push("(summary LIKE ? ESCAPE '\\' OR id LIKE ? ESCAPE '\\' OR entity_id LIKE ? ESCAPE '\\' OR created_by_name LIKE ? ESCAPE '\\')");args.push(literal,literal,literal,literal);}
 if(from){terms.push(`${auditInstantSql()} >= datetime(?)`);args.push(reportDayBounds(from).start);}
 if(to){terms.push(`${auditInstantSql()} < datetime(?)`);args.push(reportDayBounds(to).end);}
 const cursor=reportPageCursor(params.get('cursor'));
 if(cursor){terms.push(`(${auditInstantSql()} < datetime(?) OR (${auditInstantSql()} = datetime(?) AND id < ?))`);args.push(cursor[0],cursor[0],cursor[1]);}
 const size=Math.min(200,Math.max(1,Number.parseInt(params.get('pageSize')||'50',10)||50));
 return {where:terms.length?'WHERE '+terms.join(' AND '):'',args,size};
}
