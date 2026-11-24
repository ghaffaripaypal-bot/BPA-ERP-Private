'use client';
import {useState} from 'react';

type Slot={id:number;parentId:number;title:string;holders:string[];vacancy:'explicit'|'unassigned'|null};
export type ApprovedChart={sourceHash:string;revision:string;positions:Slot[]};

function ChartTree({chart}:{chart:ApprovedChart}){
 const children=(parentId:number)=>chart.positions.filter(slot=>slot.parentId===parentId);
 const node=(slot:Slot)=>{
   const below=children(slot.id);
   return <li key={slot.id}><div className={'node'+(slot.holders.length?'':' vacant')}>
     <div className="node-row"><span className="meta"><b>{slot.title}</b>
       <span>{slot.holders.length?slot.holders.join('، '):slot.vacancy==='explicit'?'بلاتصدی':'متصدی تعیین نشده'}</span>
     </span></div>
     {below.length>0&&<ul className="kids">{below.map(node)}</ul>}
   </div></li>;
 };
 return <ul className="tree" aria-label="درخت چارت مصوب">{children(0).map(node)}</ul>;
}

export function OrgChartPublication({published,canPublish,onPublished}:{published:ApprovedChart|null;canPublish:boolean;onPublished:(chart:ApprovedChart)=>void}){
 const [preview,setPreview]=useState<ApprovedChart|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const inspect=async(apply:boolean)=>{
   setBusy(true);setError('');
   try{
     const response=await fetch('/api/payroll?scope=org-chart',{method:'POST',headers:{'Content-Type':'application/json'},
       body:JSON.stringify({action:apply?'publish-approved-chart':'preview-approved-chart',expectedRevision:apply?preview?.revision:undefined})});
     const result=await response.json();
     if(!response.ok)throw Error(result.error||'تطبیق چارت انجام نشد.');
     if(apply){onPublished(result.chart);setPreview(null);}
     else setPreview(result.chart);
   }catch(err){setPreview(null);setError(err instanceof Error?err.message:'دریافت چارت انجام نشد.');}
   finally{setBusy(false);}
 };
 if(!published&&!canPublish)return null;
 return <article className="panel">
   <h2>{published?'چارت سازمانی مصوب': 'تطبیق چارت سازمانی مصوب'}</h2>
   {error&&<p role="alert">{error}</p>}
   {canPublish&&!published&&!preview&&<button type="button" disabled={busy} onClick={()=>void inspect(false)}>پیش‌نمایش چارت ۲۴ جایگاه</button>}
   {(published||preview)&&<ChartTree chart={(published||preview)!}/>}
   {!published&&preview&&<><p>۲۴ جایگاه و متصدیان آن‌ها را بررسی کنید. ثبت چارت فقط نمایش سازمانی را به‌روز می‌کند.</p>
      <button type="button" disabled={busy} onClick={()=>void inspect(true)}>تأیید و ثبت چارت</button>{' '}
      <button type="button" disabled={busy} onClick={()=>setPreview(null)}>انصراف</button></>}
 </article>;
}
