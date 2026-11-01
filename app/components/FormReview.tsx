"use client";
import type {RefObject} from 'react';

export type FormIssue={target:string;message:string};
export function focusReviewTarget(form:HTMLFormElement|null,target:string) {
  const section=Array.from(form?.querySelectorAll<HTMLElement>('[data-review-target]')||[]).find(node=>node.dataset.reviewTarget===target);
  if(!section)return;
  section.scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  const control=section.matches('input,select,textarea')?section:section.querySelector<HTMLElement>('input:not([type="hidden"]):not([disabled]):not([readonly]),select:not([disabled]),textarea:not([disabled])');
  (control||section).focus({preventScroll:true});
}

export function FormReview({issues,formRef,busy=false}:{issues:FormIssue[];formRef:RefObject<HTMLFormElement|null>;busy?:boolean}) {
  return <section className="form-review" aria-label="راهنمای تکمیل فرم">
    <div className="form-review-heading"><strong>پیش از ثبت</strong><span>{issues.length?`${issues.length.toLocaleString('fa-IR')} مورد برای بررسی`:'کنترل‌های اولیه کامل است'}</span></div>
    {issues.length?<ul>{issues.map((issue,index)=><li key={`${issue.target}:${index}`}><button type="button" disabled={busy} onClick={()=>focusReviewTarget(formRef.current,issue.target)}>{issue.message}<span aria-hidden="true">←</span></button></li>)}</ul>:<p>تاریخ، مشخصات و فیلدهای الزامی را بازبینی کنید؛ اعتبارسنجی نهایی هنگام ثبت انجام می‌شود.</p>}
  </section>;
}
