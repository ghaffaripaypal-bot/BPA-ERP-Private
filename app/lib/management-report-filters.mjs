import {latinDigits,normalizeDateSql} from './production-period.mjs';
import {parseReportDate} from './daily-work-report.mjs';
import {reportDayBounds} from './report-day-bounds.mjs';
const calendar=new Intl.DateTimeFormat('en-US-u-ca-persian',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'});
export function reportDate(value){
 const raw=latinDigits(value||'').trim();
 if(/^1[2-6]\d\d[/-]/.test(raw))return raw.slice(0,10).replaceAll('-','/');
 const date=new Date(raw.replace(' ','T')+(/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d$/.test(raw)?'Z':''));
 if(!Number.isFinite(date.getTime()))return '';
 const parts=Object.fromEntries(calendar.formatToParts(date).map(p=>[p.type,p.value]));
 return `${parts.year}/${parts.month}/${parts.day}`;
}
export function reportRangeError(from,to){
 const a=latinDigits(from||''),b=latinDigits(to||'');
 if([a,b].some(value=>value&&(!/^1[2-6]\d{2}\/\d{2}\/\d{2}$/.test(value)||!parseReportDate(value))))return 'تاریخ شمسی معتبر انتخاب کنید.';
 return a&&b&&a>b?'تاریخ پایان نباید پیش از تاریخ شروع باشد.':'';
}
export const inReportRange=(value,from,to)=>{const date=reportDate(value);return !!date&&(!from||date>=latinDigits(from))&&(!to||date<=latinDigits(to));};
export function progressFilter(params,prefix=''){
 const from=params.get('from')||'',to=params.get('to')||'',error=reportRangeError(from,to);if(error)throw Error(error);
 const terms=[],args=[],product=params.get('product')||'';
 if(product){terms.push(`${prefix}product_name = ?`);args.push(product);}
 const date=normalizeDateSql(`${prefix}work_date`);
 for(const [value,op] of [[from,'>='],[to,'<=']])if(value){terms.push(`((${date} < '1700' AND ${date} ${op} ?) OR (${date} >= '1700' AND ${date} ${op} ?))`);args.push(latinDigits(value),parseReportDate(value).replaceAll('-','/'));}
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
 const from=params.get('from')||'',to=params.get('to')||'',error=reportRangeError(from,to);if(error)throw Error(error);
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
