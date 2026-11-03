"use client";
import {ProductionAchievement} from './ProductionAchievement';
import type {ScopedPlan} from './useScopedProductionKpis';
import {scopeRemaining} from '../lib/report-plan-scope-client.mjs';
const number=(value:number|null)=>value===null?'نامشخص':value.toLocaleString('fa-IR');

export function ProductionPlanProgress({plans}:{plans:ScopedPlan[]}){
 return <figure className="scope-plan-progress" dir="rtl" aria-label="پیشرفت هر برنامه نسبت به هدف خودش">
  <figcaption><strong>پیشرفت هر برنامه نسبت به هدف خودش</strong><p className="muted">هر نوار از صفر تا ۱۰۰٪ هدف همان برنامه است؛ تعدادهای برنامه‌های متفاوت مقیاس مشترک ندارند. تولید بیش از هدف با درصد واقعی و نشان مازاد مشخص است.</p></figcaption>
  {!plans.length&&<p>برنامه‌ای در این دامنه ثبت نشده است.</p>}
  {plans.map(plan=><div className="scope-plan-progress-row" key={plan.id} data-plan-id={plan.id}>
   <div><b>{plan.plan_code||plan.id} · {plan.product_name||'محصول نامشخص'}</b><p>هدف: {number(plan.target)} · خروج ثبت‌شده: {number(plan.produced)} · مانده: {number(scopeRemaining(plan.target,plan.produced))} عدد</p></div>
   <ProductionAchievement target={plan.target} produced={plan.produced}/>
  </div>)}
 </figure>;
}
