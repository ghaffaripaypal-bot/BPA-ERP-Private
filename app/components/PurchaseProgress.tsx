import {purchaseSteps,purchaseProgress} from '../lib/purchase-form.mjs';
import {isPurchaseTerminal} from '../lib/purchase-list-filters.mjs';

export function PurchaseProgress({status}:{status:string}){
  const progress=purchaseProgress(status);
  return <section className="purchase-progress no-print" aria-label="مراحل درخواست خرید">
    {status!=='cancelled'&&<ol>{purchaseSteps.map((step,index)=><li key={step.status} className={index===progress.index?'current':index<progress.index?'complete':''} aria-current={index===progress.index?'step':undefined}><span aria-hidden="true">{index<progress.index?'✓':(index+1).toLocaleString('fa-IR')}</span><b>{step.label}</b><small>{index===progress.index?'مرحلهٔ فعلی':index<progress.index?'انجام‌شده':'در انتظار'}</small></li>)}</ol>}
    <p role="status"><b>{isPurchaseTerminal(status)?'نتیجه: ':'اقدام بعدی: '}</b>{progress.next}</p>
    <p className="form-hint">موجودی با ثبت دریافت انبار افزایش می‌یابد. دریافت اقلام انبار مصرفی بدون Lot / پارت ثبت می‌شود. برای اقلام سایر انبارها، وارد کردن Lot / پارت الزامی است.</p>
  </section>;
}
