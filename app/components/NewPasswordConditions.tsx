"use client";
import {evaluateNewPassword} from '../lib/password-policy.mjs';

type Props = {password: string; username?: string; mobile?: string; minLength?: 10 | 12};
export function NewPasswordConditions({password, username, mobile, minLength}: Props) {
 const policy = evaluateNewPassword(password, {username, mobile, minLength});
 const labels = {length:`حداقل ${minLength === 12 ? '۱۲' : '۱۰'} نویسه`,uncommon:'رمز رایج یا خالی نباشد',excludesUsername:'شامل نام کاربری نباشد',excludesMobile:'شامل شماره موبایل نباشد'};
 return <div className="new-password-conditions" dir="rtl" data-password-minimum={minLength ?? 'generic'} aria-live="polite" style={{fontFamily:'Vazir, sans-serif',maxWidth:'100%',overflowWrap:'anywhere'}}>
  {minLength === undefined && <p>حداقل ۱۰ نویسه؛ برای حساب‌های حساس ۱۲ نویسه لازم است. پیشنهاد: از ابتدا ۱۲ نویسه یا بیشتر انتخاب کنید.</p>}
  <p>وضعیت رمز: <strong>{!policy.valid ? 'نیازمند اصلاح' : policy.strength === 'longer' ? 'طول بیشتر و شرایط کامل' : 'قابل قبول'}</strong>{minLength === undefined && ' (بررسی اولیه؛ تأیید نهایی با سرور)'}</p>
  <ul>{Object.entries(policy.conditions).map(([key,passed])=><li key={key} data-condition={key} data-passed={String(passed)}>{passed ? '✓' : '○'} {labels[key as keyof typeof labels]}</li>)}</ul>
 </div>;
}
