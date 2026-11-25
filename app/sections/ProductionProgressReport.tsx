"use client";
import {ReportSourceLink} from '../components/ReportSourceLink';
import {SortableTable} from '../components/SortableTable';

import {displayDigits} from '../lib/display-format.mjs';
import {useEffect,useState} from 'react';
type Component={bomLineId:string;segmentRevisionNo?:number|null;partName:string;partCode:string;moduleName:string;unit:string;requiredQty:number|null;suppliedQty:number;remainingQty:number|null;supplyPercent:number|null};
type Order={id:string;orderCode:string;planCode:string;planId?:string;productName:string;plannedQty:number;producedQty:number;remainingQty:number;productionPercent:number|null;status:string;workDate:string;lastActivity:string;responsibleName:string;components:Component[];supplyRequests:Array<{requestNo:string;status:string;responsibleName:string}>};
type Data={orders:Order[];unassigned:Array<{id:string;requestNo:string;productName:string;partName:string;partCode:string;unit:string;requestedQty:number;suppliedQty:number}>;totalOrders:number;limit:number};
const display=(v:number|null)=>v==null?'نامشخص':Number(v).toLocaleString('fa-IR',{maximumFractionDigits:2});
const statusLabels:Record<string,string>={draft:'پیش‌نویس',released:'ابلاغ‌شده',closed:'بسته‌شده',cancelled:'لغوشده',requested:'در انتظار تحویل',partially_delivered:'تحویل ناقص',delivered:'تحویل کامل'};
export function ProductionProgressReport({product='',from='',to=''}:{product?:string;from?:string;to?:string}={}){
  const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[reload,setReload]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();setLoading(true);setError('');
    void (async()=>{try{
      const params=new URLSearchParams({product,from,to});
      const r=await fetch('/api/production-progress?'+params,{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])}),next=await r.json();
      if(!r.ok)throw Error(next.error);if(!controller.signal.aborted)setData(next);
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'دریافت گزارش انجام نشد.');}
    finally{if(!controller.signal.aborted)setLoading(false);}})();
    return()=>controller.abort();
  },[product,from,to,reload]);
  return <article className="panel"><div className="panel-head"><h3>پیشرفت واقعی تأمین و تولید</h3><button type="button" className="secondary" onClick={()=>setReload(n=>n+1)} disabled={loading}>تازه‌سازی پیشرفت</button></div>
    <p className="form-hint">تأمین: مقدار تحویل قطعه از CR نسبت به نیاز BOM ثابت برنامه، به تفکیک قطعه و واحد. تولید: خروج محصول ثبت‌شده نسبت به هدف برنامه؛ این شاخص به معنی تأیید QC نیست. بازه بر مبنای تاریخ دستور اجرایی است؛ مقدار تولید، مجموع ثبت‌های همان دستور در تمام تاریخ‌هاست. وضعیت‌ها مستقیماً از اسناد خوانده می‌شوند.</p>
    {loading&&<p role="status">در حال دریافت…</p>}{error&&<p role="alert">{error}</p>}
    {data&&!loading&&!error&&<><p>نمایش {display(data.orders.length)} از {display(data.totalOrders)} برنامه اجرایی؛ سقف گزارش {display(data.limit)} برنامه اخیر.</p>
      {data.orders.map(o=><details key={o.id}><summary><ReportSourceLink kind="order" id={o.id}><bdi dir="ltr">{o.orderCode}</bdi></ReportSourceLink> · {o.productName} · تولید {display(o.productionPercent)}٪ · {statusLabels[o.status]||o.status}</summary>
        <p>برنامه ماهانه: <ReportSourceLink kind="plan" id={o.planId}>{o.planCode||"—"}</ReportSourceLink> · تاریخ: {displayDigits(o.workDate)} · مسئول اجرا: {o.responsibleName||'ثبت نشده'} · آخرین فعالیت: {displayDigits(o.lastActivity)}</p>
        <p>هدف محصول: {display(o.plannedQty)} · خروج محصول ثبت‌شده: {display(o.producedQty)} · مانده تولید: {display(o.remainingQty)}</p>
        {o.supplyRequests.map(s=><p key={s.requestNo}>{s.requestNo} · {statusLabels[s.status]||s.status} · مسئول تحویل: {s.responsibleName||'ثبت نشده'}</p>)}
        {!o.supplyRequests.length&&<p>درخواست تأمین مرتبط ثبت نشده است؛ موجودی عمومی به این برنامه نسبت داده نمی‌شود.</p>}
        <div className="responsive-table"><SortableTable><thead><tr><th>کد قطعه</th><th>قطعه / ماژول</th><th>واحد</th><th>نیاز BOM برنامه</th><th>تأمین‌شده</th><th>مانده تأمین</th><th>درصد تأمین</th></tr></thead><tbody>{o.components.map(c=><tr key={c.bomLineId}><td>{c.partCode||'—'}</td><td>{c.partName} · {c.moduleName}{c.segmentRevisionNo&&<small className="table-subline">نسخهٔ BOM {display(c.segmentRevisionNo)}</small>}</td><td>{c.unit}</td><td>{display(c.requiredQty)}</td><td>{display(c.suppliedQty)}</td><td>{display(c.remainingQty)}</td><td>{display(c.supplyPercent)}{c.supplyPercent!=null?'٪':''}</td></tr>)}</tbody></SortableTable></div>
      </details>)}
      <details><summary>تأمین بدون ارتباط با برنامه</summary><p>تا تعیین ارتباط واقعی، این اسناد در درصد هیچ برنامه‌ای محاسبه نمی‌شوند. این فهرست مستقل از فیلتر محصول و تاریخ بالاست؛ حداکثر ۲۰۰ ردیف اخیر.</p><div className="responsive-table"><SortableTable><thead><tr><th>درخواست</th><th>محصول</th><th>کد / نام قطعه</th><th>درخواستی</th><th>تأمین‌شده</th><th>واحد</th></tr></thead><tbody>{data.unassigned.map((r,i)=><tr key={`${r.id}:${i}`}><td>{r.requestNo}</td><td>{r.productName}</td><td>{r.partCode} - {r.partName}</td><td>{display(r.requestedQty)}</td><td>{display(r.suppliedQty)}</td><td>{r.unit}</td></tr>)}</tbody></SortableTable></div></details>
    </>}
  </article>;
}
