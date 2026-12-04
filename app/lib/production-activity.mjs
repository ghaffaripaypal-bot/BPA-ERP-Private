import {normalizeModuleText} from './module-context.mjs';
import {isReadyProduct} from './ready-product-identity.mjs';
import {isForcepsStatisticsProduct,isLabelAttachmentModule} from './ready-packaging-statistics.mjs';
export const productionSupervisorAccount = user => ['usr-azizi','usr-yazdan'].includes(user?.id);

export const commonOpticalCannulaAssembly = {
 name:'تروکار 12 و اپتیکال', routeProduct:'تروکار اپتیکال',
 members:['تروکار 12','تروکار اپتیکال'],
 stageKeys:['trocar:کانولا شیرخورده سایز 12','trocar:پیش تولید کانولا سایز 12','trocar:پرس کانولا سایز 12'],
};
const commonTrocarAssemblies = [{
 name:'تروکار 10 و 12', routeProduct:'تروکار 10',
 members:['تروکار 10','تروکار 12'],
 stageKeys:['trocar:مونتاژ ناخنی','trocar:پیش تولید ولو یک تکه','trocar:پیش تولید ولو 4 تکه','trocar:پیش تولید در کانولا'],
}, commonOpticalCannulaAssembly];
export function commonTrocarAssembly(value) {
 const name=normalizeModuleText(value);
 return commonTrocarAssemblies.find(group=>group.name===name);
}

// An activity identity is deliberately never a Product Master / stock identity.
export function sharedTrocarName(value) {
 const name=normalizeModuleText(value);
 if(!/تروکار/.test(name)||/اپتیک|optic/i.test(name)||commonTrocarAssembly(name))return '';
 const size=/(?:^|\D)(5|10|12)(?:\D|$)/.exec(name)?.[1];
 return size?`تروکار ${size}`:'';
}
export const isSharedTrocar = name => {
 const shared=sharedTrocarName(name);
 return Boolean(commonTrocarAssembly(name))||Boolean(shared)&&shared===normalizeModuleText(name);
};
export const isSharedTrocarLabelAttachment = (productName,moduleName) => isSharedTrocar(productName)&&isLabelAttachmentModule(moduleName);
function commonTrocarMember(value) {
 const name=normalizeModuleText(value);
 if(/تروکار/.test(name)&&/اپتیک/.test(name)&&!/دوقلو|دابل|double/i.test(name))return 'تروکار اپتیکال';
 return sharedTrocarName(name);
}
export function activityProductMatches(productName,selection) {
 const common=commonTrocarAssembly(selection);
 if(common)return common.members.includes(commonTrocarMember(productName));
 return isSharedTrocar(selection)?sharedTrocarName(productName)===selection:productName===selection;
}
export function activityProducts(products,{recordMode,includeReadyObservations=false,includeForcepsObservations=false}={}) {
 products=products.filter(p=>!isReadyProduct(p)||recordMode==='statistics_only'||includeReadyObservations||(includeForcepsObservations&&isForcepsStatisticsProduct(p)));
 const active=products.filter(p=>p.isActive);
 const groups=[...new Set(active.map(p=>sharedTrocarName(p.name)).filter(Boolean))];
 const common=recordMode==='operational'?commonTrocarAssemblies.filter(group=>
  group.members.every(member=>active.some(product=>commonTrocarMember(product.name)===member))
 ).map(group=>group.name):[];
 return [...[...common,...groups].map(name=>({id:`activity:${name}`,name,shared:true})),...active.map(p=>({...p,shared:false}))];
}
export function leakTestParts(productName='') {
 return /تروکار\s*5(?:\D|$)/.test(normalizeModuleText(productName))?['canula']:['canula','ultrasonic'];
}
export function leakDefectReasons(moduleName, reasons=[], productName='') {
 const leakReasons=['نشتی کانولا','نشتی اولتراسونیک'];
 return normalizeModuleText(moduleName)==='تست نشتی'?[...leakTestParts(productName).map(part=>part==='canula'?leakReasons[0]:leakReasons[1]),...reasons.filter(r=>!leakReasons.includes(r))]:reasons;
}

export function requestStockLabel(item) {
 const name=String(item.itemName||'');
 return /پین پلی.?کربنات/.test(name)?`${name} — پین PC`: /شفت پلی.?کربنات/.test(name)?`${name} — شفت PC`:name;
}

export const supportActivities=['نظافت','پلیسه‌گیری','تزریق','دمونتاژ کانولا','دمونتاژ ماندرن','اصلاح پک‌های مرجوعی','دمونتاژ فک فلزی','جا انداختن کارتریج فک دمونتاژی','دمونتاژ استپلر','سایر'];
export function supportPartSuggestions(activityName, partNames) {
 const sharedParts = activityName === 'پلیسه‌گیری' ? ['محافظ شفت سایز ۱۰ و ۱۲', 'درب آپر سایز ۱۰ و ۱۲', 'شفت پلی کربنات سایز ۱۰ و ۱۲'] : [];
 return [...new Set([...sharedParts, ...partNames].filter(Boolean))];
}
export function supportSizeSuggestions(activityName) {
 return ['5', '10', '12', ...(activityName === 'پلیسه‌گیری' ? ['۱۰ و ۱۲'] : []), 'M', 'L', 'XL', 'ندارد'];
}
export const supportWorkRequired=name=>['پلیسه‌گیری','اصلاح پک‌های مرجوعی','دمونتاژ فک فلزی','جا انداختن کارتریج فک دمونتاژی'].includes(name);
export const disassemblyActivity=name=>['دمونتاژ کانولا','دمونتاژ ماندرن'].includes(name);
export function validateModuleOperation(input,counts,{allowLegacySupport=false,productName=counts.productName??input.productName??'',allowLegacyLeakTests=false}={}) {
 const moduleName=counts.moduleName,needleType=String(input.needleType||'').trim();
 if(['ربات سوزن','QC سوزن'].includes(moduleName)){
  if(!['fire','final'].includes(needleType))throw Error('نوع سوزن را انتخاب کنید: فایر یا محصول نهایی.');
 }else if(needleType)throw Error('نوع سوزن فقط برای ربات سوزن و QC سوزن است.');
 const workInstruction=String(input.workInstruction||'').trim();if(workInstruction.length>2000)throw Error('دستورالعمل بیش از حد مجاز است.');
 // The caller may enable compatibility only for unchanged historical details.
 // It never changes the stored component counts or creates a stock identity.
 const leakParts=leakTestParts(allowLegacyLeakTests?'':productName);
 const allowedLeakReasons=leakParts.map(part=>part==='canula'?'نشتی کانولا':'نشتی اولتراسونیک');
 const defectRows=input.defectRows??[];
 if(!Array.isArray(defectRows)||defectRows.some(row=>!row||!allowedLeakReasons.includes(row.reason)||!Number.isSafeInteger(row.count)||row.count<=0)||new Set(defectRows.map(row=>row.reason)).size!==defectRows.length||(defectRows.length&&moduleName!=='تست نشتی'))throw Error('ایراد نشتی باید از فهرست انتخاب و بدون تکرار ثبت شود.');
 const result={needleType,workInstruction,defectRows};
 const supportWork=input.supportWork;
 if(supportWork!==undefined&&supportWork!==null){
  if(!supportActivities.includes(counts.activityName)||counts.moduleName)throw Error('جزئیات قطعه فقط برای فعالیت جانبی است.');
  if(typeof supportWork!=='object'||Array.isArray(supportWork))throw Error('جزئیات قطعهٔ فعالیت جانبی معتبر نیست.');
  const partName=String(supportWork.partName||'').trim(),size=String(supportWork.size||'').trim(),productName=String(supportWork.productName||'').trim();
  if(!partName||partName.length>200)throw Error('نام قطعهٔ فعالیت جانبی را وارد کنید (حداکثر ۲۰۰ نویسه).');
  if(!Number.isSafeInteger(supportWork.quantity)||supportWork.quantity<=0)throw Error('تعداد قطعهٔ فعالیت جانبی باید عدد صحیح مثبت باشد.');
  if(!size||size.length>80)throw Error('سایز قطعه را وارد کنید؛ اگر سایز ندارد «ندارد» بنویسید.');
  if(productName.length>200)throw Error('نام محصول فعالیت جانبی بیش از حد مجاز است.');
  result.supportWork={partName,quantity:supportWork.quantity,size,productName};
 }else if(supportWorkRequired(counts.activityName)&&!allowLegacySupport)throw Error('نام قطعه، تعداد و سایز فعالیت جانبی را وارد کنید.');
 if(['مونتاژ فک فلزی','QC مرحلهٔ نهایی'].includes(moduleName)){
  const jawCondition=String(input.jawCondition||'');if(!['new','disassembled'].includes(jawCondition))throw Error('وضعیت فک فلزی را انتخاب کنید: نو یا دمونتاژی.');result.jawCondition=jawCondition;
 }

 if(input.leakTests!==undefined){
  if(moduleName!=='تست نشتی'||!Array.isArray(input.leakTests)||input.leakTests.length!==leakParts.length||input.leakTests.some(r=>!r||!leakParts.includes(r.part))||new Set(input.leakTests.map(r=>r.part)).size!==leakParts.length)throw Error(leakParts.length===1?'آمار تست نشتی سایز ۵ فقط باید شامل کانولا باشد.':'آمار کانولا و اولتراسونیک را جداگانه تکمیل کنید.');
  for(const row of input.leakTests){
   const label=row.part==='canula'?'کانولا':row.part==='ultrasonic'?'اولتراسونیک':'';
   if(!label||![row.totalCount,row.leakCount].every(n=>Number.isSafeInteger(n)&&n>=0)||row.leakCount>row.totalCount)throw Error(`تعداد نشتی ${label||'قطعه'} نمی‌تواند بیشتر از تعداد کل همان قطعه باشد.`);
   if((defectRows.find(d=>d.reason==='نشتی '+label)?.count||0)!==row.leakCount)throw Error(`ایراد نشتی ${label} با آمار همان قطعه تطابق ندارد.`);
  }
  const total=input.leakTests.reduce((s,r)=>s+r.totalCount,0),leaks=input.leakTests.reduce((s,r)=>s+r.leakCount,0);
  if(!total||counts.totalCount!==total||counts.healthyCount!==total-leaks||counts.repairPendingCount!==leaks)throw Error('جمع آمار آزمون‌های نشتی با تعداد کل، سالم و تعمیری تطابق ندارد.');
  result.leakTests=input.leakTests.map(r=>({part:r.part,totalCount:r.totalCount,leakCount:r.leakCount}));
 }else if(defectRows.some(r=>r.count>counts.totalCount))throw Error('تعداد نشتی از تعداد کل ثبت بیشتر است؛ آمار کانولا و اولتراسونیک را جدا وارد کنید.');
 if(disassemblyActivity(counts.activityName)){
  const size=String(input.disassemblySize||'');if(!['5','10','12'].includes(size))throw Error('سایز دمونتاژ را انتخاب کنید: ۵، ۱۰ یا ۱۲.');result.disassemblySize=size;
 }
 return result;
}

export function duplicateProductionOriginal(record,records){
 if(record.formType!=='production'||record.result==='cancelled')return null;
 const details=r=>{try{return JSON.parse(r.operationDetails||'{}');}catch{return {};}};
 const a=details(record);
 return records.find(other=>other.id!==record.id&&other.formType==='production'&&other.result!=='cancelled'&&['productName','workOrderCode','workDate','totalCount','bomRevisionId'].every(k=>other[k]===record[k])&&['lotNumber','counter'].every(k=>details(other)[k]===a[k]))||null;
}
export function productionRecordStatus(record){return record.result==='cancelled'?'cancelled':record.releaseStatus||record.result||'pending_qc';}
export const productionRecordStatusLabels={pending_qc:'منتظر بررسی QC',qc_approved:'تأیید QC؛ منتظر دریافت انبار',qc_rejected:'ردشده توسط QC',received:'دریافت‌شده در انبار',cancelled:'حذف‌شده با حفظ سابقه'};
