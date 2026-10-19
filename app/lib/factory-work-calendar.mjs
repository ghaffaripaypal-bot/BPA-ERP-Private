// Official 1405 calendar dates; no lunar-date extrapolation into another year.
// https://calendar.ut.ac.ir/documents/2139738/7092644/Calendar-1405.pdf
// Cross-check: https://taghvimshamsi.ir/holidays/1405/
export const calendarStart='2026-10-19';
export const officialHolidays1405=new Set(['01/01','01/02','01/03','01/04','01/12','01/13','01/25','03/06','03/14','03/15','04/03','04/04','05/13','05/21','05/22','05/30','06/08','08/22','10/02','10/16','11/04','11/22','12/09','12/19','12/20','12/29']);
export function factoryWorkday(date){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return {known:false,working:false,reason:'تاریخ نامعتبر'};
 const day=new Date(date+'T12:00:00Z');if(!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==date)return {known:false,working:false,reason:'تاریخ نامعتبر'};
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Tehran'}).formatToParts(day).map(p=>[p.type,p.value]));
 if(parts.year!=='1405')return {known:false,working:false,reason:'تقویم رسمی این سال هنوز بارگذاری نشده است'};
 if(officialHolidays1405.has(parts.month+'/'+parts.day))return {known:true,working:false,reason:'تعطیل رسمی'};
 if([4,5].includes(day.getUTCDay()))return {known:true,working:false,reason:'تعطیل هفتگی پنجشنبه و جمعه'};
 return {known:true,working:true,reason:'روز کاری'};
}
