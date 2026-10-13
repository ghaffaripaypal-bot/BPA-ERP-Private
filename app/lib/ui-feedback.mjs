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
    in_process: 'کنترل حین تولید', final: 'محصول نهایی', pending: 'در انتظار بررسی',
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
    .replace(/[\u200c\u200d\u200e\u200f\u202a-\u202e]/g, ' ')
    .replace(/[٬,]/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('fa-IR');
}

export function tableWindow(rows, query, sort, page, pageSize = 25) {
  const tokens = tableSearchText(query).split(' ').filter(Boolean);
  const matched = rows.filter(row => tokens.every(token => tableSearchText(row.text).includes(token)));
  if (sort) {
    const collator = new Intl.Collator('fa', { numeric: true, sensitivity: 'base' });
    matched.sort((a, b) => {
      const left=tableSearchText((a.sortCells||a.cells)[sort.column]).replace(/٫/g,'.').replace(/−/g,'-');
      const right=tableSearchText((b.sortCells||b.cells)[sort.column]).replace(/٫/g,'.').replace(/−/g,'-');
      const numeric=/^-?\d+(?:\.\d+)?[%٪]?$/;
      return (numeric.test(left)&&numeric.test(right)?parseFloat(left)-parseFloat(right):collator.compare(left,right))*sort.direction;
    });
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
