'use client';
import {useState} from 'react';

type Slot={id:number;parentId:number;title:string;holders:string[];holderKeys?:string[];vacancy:'explicit'|'unassigned'|null};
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

type Candidate={key:string;name:string};
function ChartEditor({chart,candidates,onPublished}:{chart:ApprovedChart;candidates:Candidate[];onPublished:(chart:ApprovedChart)=>void}){
 const [slot,setSlot]=useState<Slot|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [revision,setRevision]=useState('');
 const select=(id:string)=>{
   const row=chart.positions.find(position=>position.id===Number(id));
   setSlot(row?{...row,holderKeys:[...(row.holderKeys||[])]}:null);
   setRevision(chart.revision);setError('');
 };
 const save=async()=>{
   if(!slot||busy)return;
   setBusy(true);setError('');
   try{
     const response=await fetch('/api/payroll?scope=org-chart',{method:'POST',headers:{'Content-Type':'application/json'},
       body:JSON.stringify({action:'edit-published-chart-slot',slotId:slot.id,title:slot.title,parentId:slot.parentId,holderKeys:slot.holderKeys,expectedRevision:revision})});
     const result=await response.json();
     if(!response.ok)throw Error(result.error||'ویرایش جایگاه انجام نشد.');
     onPublished(result.chart);setSlot(null);
   }catch(e){setError(e instanceof Error?e.message:'ثبت انجام نشد.');}finally{setBusy(false);}
 };
 const selected=slot?.holderKeys??[];
 const original=chart.positions.find(position=>position.id===slot?.id);
 const names=new Map(candidates.map(item=>[item.key,item.name]));
 original?.holderKeys?.forEach((key,index)=>{if(!names.has(key))names.set(key,original.holders[index]);});
 const descendants=new Set<number>();
 const collect=(id:number)=>{
   if(descendants.has(id))return;
   descendants.add(id);
   for(const row of chart.positions)if(row.parentId===id)collect(row.id);
 };
 if(slot)collect(slot.id);
 return <details><summary>ویرایش چارت سازمانی</summary>
   <label>انتخاب جایگاه<select disabled={busy} value={slot?.id||''} onChange={e=>select(e.target.value)}><option value="">انتخاب کنید</option>{chart.positions.map(row=><option key={row.id} value={row.id}>{row.title}</option>)}</select></label>
   {slot&&<fieldset disabled={busy}><label>عنوان سمت<input maxLength={120} value={slot.title} onChange={e=>setSlot({...slot,title:e.target.value})}/></label>
     {slot.parentId!==0&&<label>سمت بالادست<select value={slot.parentId} onChange={e=>setSlot({...slot,parentId:Number(e.target.value)})}>{chart.positions.filter(row=>!descendants.has(row.id)).map(row=><option key={row.id} value={row.id}>{row.title}</option>)}</select></label>}
     {selected.map(key=><p key={key}>{names.get(key)} <button type="button" aria-label={'برداشتن '+names.get(key)} onClick={()=>setSlot({...slot,holderKeys:selected.filter(ref=>ref!==key)})}>برداشتن</button></p>)}
     <label>افزودن متصدی<select value="" onChange={e=>{if(e.target.value)setSlot({...slot,holderKeys:[...selected,e.target.value]});}}><option value="">انتخاب کنید</option>{candidates.filter(item=>!selected.includes(item.key)).map(item=><option value={item.key} key={item.key}>{item.name}</option>)}</select></label>
     <button type="button" disabled={!slot.title.trim()} onClick={()=>void save()}>ثبت تغییرات جایگاه</button>{' '}
     <button type="button" onClick={()=>setSlot(null)}>انصراف</button>
   </fieldset>}
   {error&&<p role="alert">{error}</p>}
 </details>;
}

export function OrgChartPublication({published,canPublish,canEdit,candidates,onPublished}:{published:ApprovedChart|null;canPublish:boolean;canEdit:boolean;candidates:Candidate[];onPublished:(chart:ApprovedChart)=>void}){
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
   {published&&canEdit&&<ChartEditor chart={published} candidates={candidates} onPublished={onPublished}/>}
   {!published&&preview&&<><p>۲۴ جایگاه و متصدیان آن‌ها را بررسی کنید. ثبت چارت فقط نمایش سازمانی را به‌روز می‌کند.</p>
      <button type="button" disabled={busy} onClick={()=>void inspect(true)}>تأیید و ثبت چارت</button>{' '}
      <button type="button" disabled={busy} onClick={()=>setPreview(null)}>انصراف</button></>}
 </article>;
}
