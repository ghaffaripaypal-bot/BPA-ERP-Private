const labels={catalog:'کاتالوگ',chat:'گفت‌وگو',close_plan:'بستن برنامه',create:'ایجاد',delete:'حذف',import_attendance:'ورود حضور و غیاب',import_payroll:'ورود حقوق',master_data:'داده‌های پایه',set_active:'تغییر فعال‌بودن',set_advance_status:'تغییر وضعیت مساعده',update_plan:'ویرایش برنامه',ledger_baseline:'ثبت مبنای کاردکس','create-catalog-item':'تعریف کالا','update-catalog-item':'ویرایش کالا','archive-warehouse':'بایگانی انبار','create-warehouse':'تعریف انبار','update-warehouse':'ویرایش انبار','set-access':'تعیین دسترسی','remove-access':'حذف دسترسی','set-reorder':'تعیین حداقل موجودی',inventory:'انبار و موجودی',record_movement:'ثبت گردش موجودی',import_initial:'ورود موجودی اولیه',incoming:'ورودی',injection:'تزریق',in_process:'حین تولید',final:'نهایی',imported:'وارداتی',production:'تولید',packaging:'بسته‌بندی',warehouse:'انبار',purchase:'خرید',finance:'مالی',payroll:'حقوق و دستمزد',access:'دسترسی‌ها',system:'سامانه',ppc:'برنامه‌ریزی',qc:'کنترل کیفیت','daily-reports':'گزارش روزانه',review:'ارزیابی',submit:'ارسال',draft:'پیش‌نویس',save_leave:'ثبت مرخصی',edit_record:'ویرایش ثبت',update_user:'ویرایش کاربر',update_detailed_access:'ویرایش دسترسی تفصیلی',create_role:'تعریف نقش',backup_export:'دریافت پشتیبان',update_transaction:'ویرایش تراکنش',set_invoice_received:'تحویل فاکتور',approved:'تأییدشده',returned:'برگشتی',pending_supervisor:'در انتظار سرپرست','set-workday':'تعیین روز کاری','test-reminder-sms':'آزمون پیامک یادآوری'};
export const reportLabel=value=>labels[value]||String(value||'—');
import {formatReportInstant,reportInstantIso} from './report-time.mjs';
export const reportTimestamp=value=>formatReportInstant(reportInstantIso(value));

const auditLabels={create_personnel:'ایجاد پرونده پرسنلی',update_personnel:'ویرایش پرونده پرسنلی',reveal_personnel_iban:'مشاهده شبای پرسنل',update_personnel_bank_import:'ویرایش اطلاعات بانکی از فایل حقوق',go_live_reset:'پاک‌سازی آغاز بهره‌برداری'};
const warnedAuditCodes=new Set();
// Keep generic reportLabel compatible with historical reports. Audit labels fail closed.
export function auditReportLabel(value){
 if(auditLabels[value]||labels[value])return auditLabels[value]||labels[value];
 if(!value)return 'نامشخص';
 const code=String(value);
 if(!warnedAuditCodes.has(code)){warnedAuditCodes.add(code);console.warn('[audit-label-missing]',code);}
 return 'عنوان نامشخص';
}
