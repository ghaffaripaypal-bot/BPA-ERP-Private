import {productionDateKey} from './factory-integrity.mjs';

export function readableError(error, fallback = 'دریافت اطلاعات انجام نشد.') {
  const message = error instanceof Error ? error.message : String(error || '');
  if (/failed to fetch|networkerror|load failed|fetch failed|network request failed/i.test(message)) {
    return 'ارتباط با سرور برقرار نشد. اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.';
  }
  if (/unexpected token|unexpected end|json\.parse|syntaxerror/i.test(message)) {
    return 'پاسخ سرور قابل خواندن نبود. دوباره تلاش کنید؛ اگر تکرار شد به مدیر سامانه اطلاع دهید.';
  }
  return message || fallback;
}

export function statusText(value) {
  return ({ pending_qc: 'در انتظار کنترل کیفیت', scrap: 'ضایعات', packaging: 'بسته‌بندی',
    incoming: 'کنترل اقلام ورودی', injection: 'قطعات تزریقی', injected: 'قطعات تزریقی', imported: 'قطعات وارداتی',
    in_process: 'کنترل حین تولید', final: 'محصول نهایی', pending: 'در انتظار بررسی', under_review:'در حال بررسی',
    approved: 'تأییدشده', rejected: 'ردشده', released: 'ترخیص‌شده', pass: 'قبول', fail: 'مردود',
    general:'عمومی',raw:'مواد اولیه',cleanroom:'کلین‌روم',finished:'محصول نهایی',
    label:'لیبل',consumable:'مصرفی',assembly:'مونتاژ' })[value] || value;
}

export function traceText(value) {
  return String(value || '').replace(/(وضعیت\s+|·\s*)(pending_qc|qc_approved|qc_rejected|received|scrap|packaging|pending|active|completed|closed|in|out|reserved|returned|announced|draft)(?=$|[\s·])/g, (_,prefix,value) => prefix+({
    pending_qc:'در انتظار کنترل کیفیت',qc_approved:'تأیید کنترل کیفیت',qc_rejected:'مردود کنترل کیفیت',received:'دریافت‌شده',
    scrap:'ضایعات',packaging:'بسته‌بندی',pending:'در انتظار بررسی',active:'فعال',completed:'تکمیل‌شده',closed:'بسته‌شده',
    in:'ورود',out:'خروج',reserved:'رزروشده',returned:'مرجوعی',announced:'ابلاغ‌شده',draft:'پیش‌نویس'
  })[value]).replace(/((?:سالم|تعمیری|ضایعات)\s+)([0-9]+)/g,(_,label,n)=>label+n.replace(/[0-9]/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]));
}

export function installPersianValidation(root) {
  const owned=new WeakSet();
  const invalid=event=>{
    const field=event.target;
    if(!field?.validity||typeof field.setCustomValidity!=='function'||field.validity.customError)return;
    const v=field.validity;
    const message=v.valueMissing?'این فیلد الزامی است.':v.typeMismatch?'مقدار را با قالب معتبر وارد کنید.':v.rangeUnderflow?'مقدار کمتر از حد مجاز است.':v.rangeOverflow?'مقدار بیشتر از حد مجاز است.':v.stepMismatch?'مقدار را با گام عددی مجاز وارد کنید.':v.tooLong?'متن از طول مجاز بیشتر است.':'مقدار این فیلد معتبر نیست.';
    field.setCustomValidity(message);owned.add(field);
  };
  const reset=event=>{if(owned.has(event.target)){event.target.setCustomValidity('');owned.delete(event.target);}};
  root.addEventListener('invalid',invalid,true);root.addEventListener('input',reset,true);root.addEventListener('change',reset,true);
  return ()=>{root.removeEventListener('invalid',invalid,true);root.removeEventListener('input',reset,true);root.removeEventListener('change',reset,true);};
}

export function tableSearchText(value) {
  return String(value ?? '').normalize('NFKC').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[۰-۹]/g, n => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(n)))
    .replace(/[٠-٩]/g, n => String('٠١٢٣٤٥٦٧٨٩'.indexOf(n)))
    // eslint-disable-next-line no-misleading-character-class -- zero-width joiner and direction marks are stripped deliberately
    .replace(/[\u200c\u200d\u200e\u200f\u202a-\u202e]/g, ' ')
    .replace(/[٬,]/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('fa-IR');
}

const dateSortCache=new Map();
export function tableDateKey(value) {
  const input=String(value??'');
  if(dateSortCache.has(input))return dateSortCache.get(input);
  const key=parseTableDate(input);if(dateSortCache.size>=4096)dateSortCache.clear();dateSortCache.set(input,key);return key;
}
function parseTableDate(value) {
  const text=tableSearchText(value),match=text.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?=$|[\sTt])/);
  if(!match)return '';
  const padded=`${match[1]}-${match[2].padStart(2,'0')}-${match[3].padStart(2,'0')}`;
  if(Number(match[1])>=1700){const day=new Date(padded+'T00:00:00Z');if(!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==padded)return '';}
  // ISO instants are compared in the same Tehran calendar as displayed dates.
  if(Number(match[1])>=1700 && /[tT ]\d{2}:\d{2}/.test(text)){
    const iso=text.replace(' ','T');
    const instant=new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(iso)?iso:iso+'Z');if(!Number.isFinite(instant.getTime()))return '';
    const p=Object.fromEntries(new Intl.DateTimeFormat('en-US-u-ca-persian',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(instant).map(p=>[p.type,p.value]));
    return `${p.year}/${p.month}/${p.day} ${p.hour}:${p.minute}:${p.second}`;
  }
  const key=productionDateKey(`${match[1]}/${match[2].padStart(2,'0')}/${match[3].padStart(2,'0')}`);
  if(!key)return '';
  const time=text.slice(match[0].length).match(/^[\sTt]+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  return key+' '+(time?`${time[1].padStart(2,'0')}:${time[2]}:${time[3]||'00'}`:'00:00:00');
}
export function defaultTableSort(headings) {
  const column=headings.findIndex(h=>/تاریخ/.test(h)&&!/تاریخچه/.test(h));
  return column<0?null:{column,direction:-1,type:'date'};
}
const tableCollator=new Intl.Collator('fa',{numeric:true,sensitivity:'base'});
export function compareTableValues(a,b,sort) {
  const left=tableSearchText(a).replace(/٫/g,'.').replace(/−/g,'-'),right=tableSearchText(b).replace(/٫/g,'.').replace(/−/g,'-');
  const ld=tableDateKey(left),rd=tableDateKey(right);
  if(sort.type==='date'||(ld&&rd)){
    if(!ld||!rd)return ld?-1:rd?1:0;
    return ld.localeCompare(rd)*sort.direction;
  }
  const numeric=/^-?\d+(?:\.\d+)?[%٪]?$/;
  return (numeric.test(left)&&numeric.test(right)?parseFloat(left)-parseFloat(right):tableCollator.compare(left,right))*sort.direction;
}
export function tableWindow(rows, query, sort, page, pageSize = 25) {
  const tokens = tableSearchText(query).split(' ').filter(Boolean);
  const matched = rows.filter(row => tokens.every(token => tableSearchText(row.text).includes(token)));
  if (sort) {
    matched.sort((a,b)=>compareTableValues((a.sortCells||a.cells)[sort.column],(b.sortCells||b.cells)[sort.column],sort));
  }
  const pageCount = Math.max(1, Math.ceil(matched.length / pageSize));
  const safePage = Math.max(1, Math.min(page, pageCount));
  return { matched, page: safePage, pageCount, visible: matched.slice((safePage - 1) * pageSize, safePage * pageSize) };
}

export function spreadsheetCell(header, value) {
  const numericColumn=/تعداد|هدف|تجمعی|مانده|سالم|مردود|مقدار|کسری|موجودی|ردیف|ضایعات|درصد|وزن/.test(header);
  const number=tableSearchText(value).replace(/٫/g,'.').replace(/−/g,'-');
  return numericColumn && /^-?\d+(?:\.\d+)?$/.test(number) && Number.isFinite(Number(number)) ? Number(number) : value;
}
