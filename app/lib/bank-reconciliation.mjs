import {financeMoney} from './finance-money.mjs';

export class BankError extends Error {constructor(message,status=422){super(message);this.status=status;}}
const digits=v=>String(v??'').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const persian=new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'numeric',day:'numeric',timeZone:'UTC'});
const starts=new Map();
function yearStart(y){if(starts.has(y))return starts.get(y);for(let d=18;d<=24;d++){const ms=Date.UTC(y+621,2,d),p=Object.fromEntries(persian.formatToParts(ms).map(x=>[x.type,x.value]));if(+p.year===y&&+p.month===1&&+p.day===1){starts.set(y,ms/86400000);return ms/86400000;}}throw new BankError('سال تاریخ معتبر نیست.');}
// Explicit full calendar days only: no serial-date, timezone or two-digit-year guesses.
export function canonicalBankDay(value){
 const m=/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(digits(value).trim());
 if(!m)throw new BankError('تاریخ کامل و معتبر شمسی یا میلادی لازم است؛ سلول تاریخ اکسل را به متن تبدیل کنید.');
 const [y,month,day]=m.slice(1).map(Number);let epoch;
 if(y>=1300&&y<=1599){const start=yearStart(y),length=month<=6?31:month<=11?30:yearStart(y+1)-start-336;if(month<1||month>12||day<1||day>length)throw new BankError('روز تقویمی معتبر نیست.');epoch=start+(month<=7?(month-1)*31:186+(month-7)*30)+day-1;}
 else if(y>=1900&&y<=2199){const ms=Date.UTC(y,month-1,day),d=new Date(ms);if(d.getUTCFullYear()!==y||d.getUTCMonth()!==month-1||d.getUTCDate()!==day)throw new BankError('روز میلادی معتبر نیست.');epoch=ms/86400000;}
 else throw new BankError('سال شمسی یا میلادی روشن و معتبر لازم است.');
 return {date:new Date(epoch*86400000).toISOString().slice(0,10),epochDay:epoch};
}
export function bankAmount(value,{zero=false,signed=true}={}){
 if(typeof value!=='string'&&typeof value!=='number')throw new BankError('مبلغ صحیح ریالی لازم است.');
 let raw=digits(value).trim(),sign=1;if(signed&&raw.startsWith('-')){sign=-1;raw=raw.slice(1);}
 if(zero&&/^0+$/.test(raw))return 0;
 const result=financeMoney(raw);if(!result.valid)throw new BankError('مبلغ صحیح ریالی تا سقف ۱۰٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۰ لازم است.');return sign*result.value;
}
export function bankText(value,max=500){if(value===undefined||value===null)return '';if(typeof value!=='string'||value.length>max)throw new BankError('متن صورت‌حساب معتبر نیست.');return value.trim();}
export function normalizeBankImport(rows){
 if(!Array.isArray(rows)||rows.length<1||rows.length>500)throw new BankError('هر فایل باید ۱ تا ۵۰۰ ردیف داشته باشد.');
 const used=new Set();return rows.map(r=>{if(r&&typeof r==='object'&&Object.keys(r).some(k=>!['ordinal','date','amount','description','referenceNo'].includes(k)))throw new BankError('ستون‌های واریز و برداشت باید پیش از ورود، جهت روشن و یک‌طرفه داشته باشند.');if(!r||typeof r!=='object'||!Number.isSafeInteger(r.ordinal)||r.ordinal<1||used.has(r.ordinal))throw new BankError('شماره ردیف مثبت و یکتا برای هر ردیف فایل لازم است.');used.add(r.ordinal);return {ordinal:r.ordinal,...canonicalBankDay(r.date),amount:bankAmount(r.amount),description:bankText(r.description),referenceNo:bankText(r.referenceNo,160)};}).sort((a,b)=>a.ordinal-b.ordinal);
}
export function validGroup(bank,ledger,settings){
 if(!ledger.length)return false;let sum=0;
 try{for(const t of ledger){if(t.cancelled_at||t.account_id!==bank.account_id||t.entry_source!=='account')return false;const debit=bankAmount(t.debit,{zero:true,signed:false}),credit=bankAmount(t.credit,{zero:true,signed:false});if((debit>0)===(credit>0))return false;const amount=debit-credit;if(Math.sign(amount)!==Math.sign(bank.amount))return false;if(Math.abs(canonicalBankDay(t.transaction_date).epochDay-bank.epoch_day)>settings.dateToleranceDays)return false;sum+=amount;}return Number.isSafeInteger(sum)&&Math.abs(sum-bank.amount)<=settings.amountTolerance;}catch{return false;}
}
export function bankCandidates(bank,ledger,settings){
 return ledger.filter(t=>validGroup(bank,[t],settings)).map(t=>({id:t.id,date:t.transaction_date,description:t.description,referenceNo:t.reference_no,amount:t.debit-t.credit,dayDistance:Math.abs(canonicalBankDay(t.transaction_date).epochDay-bank.epoch_day),amountDistance:Math.abs(t.debit-t.credit-bank.amount),revision:t.revision})).sort((a,b)=>a.dayDistance-b.dayDistance||a.amountDistance-b.amountDistance||(a.id<b.id?-1:a.id>b.id?1:0));
}

export function parseBankSheet(raw){
 if(!Array.isArray(raw))throw new BankError('کاربرگ معتبر نیست.');
 const headerIndex=raw.findIndex(r=>Array.isArray(r)&&r.some(c=>/تاریخ|^date$/i.test(String(c).trim()))&&r.some(c=>/مبلغ|واریز|برداشت|بدهکار|بستانکار|amount|credit|debit/i.test(String(c))));
 if(headerIndex<0)throw new BankError('ستون تاریخ و مبلغ یا واریز/برداشت پیدا نشد.');
 const headers=raw[headerIndex].map(c=>String(c).trim()),col=re=>headers.findIndex(c=>re.test(c));
 const date=col(/تاریخ|^date$/i),deposit=col(/واریز|بستانکار|^credit$/i),withdraw=col(/برداشت|بدهکار|^debit$/i),amount=col(/^مبلغ$|^amount$/i),description=col(/شرح|توضیح|description/i),reference=col(/پیگیری|شماره سند|reference/i);
 const result=[];for(let i=headerIndex+1;i<raw.length;i++){const r=raw[i];if(!Array.isArray(r)||!r.some(c=>String(c??'').trim()))continue;const deposited=deposit>=0?bankAmount(r[deposit]||0,{zero:true,signed:false}):0,withdrawn=withdraw>=0?bankAmount(r[withdraw]||0,{zero:true,signed:false}):0;if(deposited>0&&withdrawn>0)throw new BankError(`ردیف ${i+1}: واریز و برداشت هم‌زمان غیرصفر است؛ جهت ردیف باید روشن شود.`);const amountValue=deposit>=0||withdraw>=0?deposited-withdrawn:bankAmount(r[amount]);const row={ordinal:i+1,date:String(r[date]??'').trim(),amount:amountValue,description:description<0?'':String(r[description]??''),referenceNo:reference<0?'':String(r[reference]??'')};normalizeBankImport([row]);result.push(row);}
 normalizeBankImport(result);return result;
}
