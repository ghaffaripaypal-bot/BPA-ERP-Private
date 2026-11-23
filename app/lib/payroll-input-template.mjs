// Canonical raw payroll inputs; totals and automatic report penalties are calculated by the server.
export const PAYROLL_INPUT_COLUMNS=Object.freeze([
 ['personnelNo','شماره پرسنلی'],['personnelName','نام و نام خانوادگی'],['workDays','روزهای کارکرد'],
 ['baseSalary','حقوق پایه (ریال)'],['overtimeMonthlyBase','مبنای ماهانه اضافه کار (ریال)'],['overtimeMinutes','اضافه کار دقیقه'],['overtimeAmount','مبلغ اضافه کار (ریال)'],['undertimeMinutes','کسر کار دقیقه'],['undertimeAmount','مبلغ کسرکار (ریال)'],
 ['lunchCost','هزینه ناهار (ریال)'],['disciplinaryFine','جریمه انضباطی (ریال)'],['performanceFine','جریمه عملکرد (ریال)'],['performanceReward','پاداش عملکرد (ریال)'],
 ['advanceDeduction','کسر مساعده (ریال)'],['advanceSequence','نوبت مساعده سال'],['insuranceDeduction','کسر بیمه تکمیلی (ریال)'],['taxDeduction','مالیات (ریال)'],['otherEarnings','سایر مزایا (ریال)'],['otherDeductions','سایر کسورات (ریال)'],['serviceDriverCost','هزینه سرویس راننده (ریال)'],
 ['reportedLeaveDays','مرخصی گزارش روز'],['reportedLeaveMinutes','مرخصی گزارش دقیقه'],['totalLeaveUsedText','کل مرخصی استفاده شده'],['notes','توضیحات'],
 ['employmentStartDate','تاریخ شروع به کار'],['jobTitle','سمت'],['maritalChildren','تاهل/فرزند'],['insuranceHistory','سوابق بیمه'],['bankName','بانک'],['cardNo','شماره کارت'],['iban','شماره شبا'],['accountHolderName','نام صاحب حساب'],
].map(([key,label])=>Object.freeze({key,label})));
export const PAYROLL_REQUIRED_INPUTS=Object.freeze(['baseSalary','overtimeAmount','undertimeAmount','lunchCost','disciplinaryFine','performanceFine','performanceReward','advanceDeduction','insuranceDeduction','taxDeduction','otherEarnings','otherDeductions','serviceDriverCost']);
const rawFields=['workDays',...PAYROLL_REQUIRED_INPUTS,'overtimeMinutes','undertimeMinutes','advanceSequence','reportedLeaveDays','reportedLeaveMinutes','totalLeaveUsedText','notes'];
const sqlKey=key=>key.replace(/[A-Z]/g,c=>'_'+c.toLowerCase());
export function mergePayrollImport(row,existing){
 const missing=PAYROLL_REQUIRED_INPUTS.filter(key=>!Object.hasOwn(row,key));
 if(!existing&&missing.length)throw Error('برای ردیف جدید «'+String(row.personnelName||row.personnelNo||'بدون نام')+'» ستون‌های مالی الزامی موجود نیست: '+missing.map(key=>PAYROLL_INPUT_COLUMNS.find(c=>c.key===key).label).join('، '));
 const merged={...row};
 if(existing)for(const key of rawFields)if(!Object.hasOwn(row,key)&&Object.hasOwn(existing,sqlKey(key)))merged[key]=existing[sqlKey(key)];
 return merged;
}
