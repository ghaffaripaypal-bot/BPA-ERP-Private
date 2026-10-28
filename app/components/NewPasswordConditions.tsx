"use client";
import {evaluateNewPassword} from '../lib/password-policy.mjs';

type Props = {password: string; username?: string; mobile?: string; minLength?: 6};
export function NewPasswordConditions({password, username, mobile, minLength}: Props) {
 const policy = evaluateNewPassword(password, {username, mobile, minLength});
 const labels = {length:'حداقل ۶ نویسه'};
 return <div className="new-password-conditions" dir="rtl" data-password-minimum={6} aria-live="polite" style={{fontFamily:'Vazir, sans-serif',maxWidth:'100%',overflowWrap:'anywhere'}}>

  <p>وضعیت رمز: <strong>{!policy.valid ? 'نیازمند اصلاح' : policy.strength === 'longer' ? 'طول بیشتر و شرایط کامل' : 'قابل قبول'}</strong></p>
  <ul>{Object.entries(policy.conditions).map(([key,passed])=><li key={key} data-condition={key} data-passed={String(passed)}>{passed ? '✓' : '○'} {labels[key as keyof typeof labels]}</li>)}</ul>
 </div>;
}
