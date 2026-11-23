// Payroll API values and legacy plain headers are canonical Rial. No conversion mode.
export const PAYROLL_MONEY_POLICY=Object.freeze({storage:'IRR',input:'IRR',label:'ریال'});
export const PAYROLL_MONEY_COLUMNS=Object.freeze({
 overtimeMonthlyBase:['مبنای ماهانه اضافه کار'],baseSalary:['حقوق پایه'],overtimeAmount:['مبلغ اضافه کار'],undertimeAmount:['مبلغ کسرکار'],
 lunchCost:['هزینه ناهار'],disciplinaryFine:['جریمه انضباطی'],dailyReportFine:['جریمه عدم گزارش روزانه'],
 performanceFine:['جریمه عملکرد'],performanceReward:['پاداش عملکرد'],otherEarnings:['پاداش تشویقی','سایر مزایا'],
 insuranceDeduction:['کسر بیمه تکمیلی','بیمه'],taxDeduction:['مالیات'],advanceDeduction:['کسر مساعده'],
 otherDeductions:['سایر کسورات'],serviceDriverCost:['هزینه سرویس راننده'],
 grossPay:['ناخالص'],totalDeductions:['کسورات'],netPay:['حقوق دریافتی','خالص پرداختی','خالص'],
});
const normalize=value=>String(value??'').trim().replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\s‌_()（）:：\-/]+/g,'').toLowerCase();
export function assertPayrollInputTemplate(headers){
 const names=headers.map(normalize);
 const hasReportTotals=['ناخالص','کسورات','خالص'].every(alias=>names.some(name=>name.startsWith(alias)));
 if(names.includes('پرسنل')||(names.includes('روزکارکردثبتشده')&&hasReportTotals))throw Error('این فایل گزارش خروجی حقوق سامانه است و قالب ورودی حقوق نیست؛ برای جلوگیری از بازنویسی ناقص مبالغ، گزارش را وارد نکنید و از قالب معتبر فایل حقوق ماه استفاده کنید.');
}
export function assertPayrollRialHeaders(headers){
 const aliases=Object.values(PAYROLL_MONEY_COLUMNS).flat().map(normalize).sort((a,b)=>b.length-a.length);
 for(const header of headers){
  const normalized=normalize(header),alias=aliases.find(value=>normalized.startsWith(value));
  if(!alias)continue;
  const declaredUnit=normalized.slice(alias.length);
  if(declaredUnit&&!/^(?:ریال|ریالی|irr|rials?)+$/.test(declaredUnit))throw Error(`واحد ستون «${String(header)}» معتبر نیست؛ مبالغ فایل حقوق باید به ${PAYROLL_MONEY_POLICY.label} باشند. تومان و واحد دیگر بدون تبدیل خودکار پذیرفته نمی‌شوند.`);
 }
}
