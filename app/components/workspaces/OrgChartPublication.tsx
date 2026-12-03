'use client';
import {useEffect,useRef,useState} from 'react';
import {OrgChartSubordinates} from './OrgChartSubordinates';

type Slot={id:number;parentId:number;title:string;holders:string[];holderKeys?:string[];vacancy:'explicit'|'unassigned'|null};
export type ApprovedChart={sourceHash:string;revision:string;positions:Slot[]};

function ChartTree({chart,onEdit}:{chart:ApprovedChart;onEdit?:(id:string)=>void}){
 const [expanded,setExpanded]=useState<number|null>(null);
 const children=(parentId:number)=>chart.positions.filter(slot=>slot.parentId===parentId);
 const node=(slot:Slot)=>{
   const below=children(slot.id);
   return <li key={slot.id}><div className={'node'+(slot.holders.length?'':' vacant')}>
     <div className="node-row"><span className="meta"><b>{slot.title}</b>
       <span>{slot.holders.length?slot.holders.join('، '):slot.vacancy==='explicit'?'بلاتصدی':'متصدی تعیین نشده'}</span>
     </span><div className="chart-node-actions">
       <button type="button" className="chart-reports-toggle" aria-label={'زیرمجموعهٔ '+slot.title} aria-expanded={expanded===slot.id}
         onClick={()=>setExpanded(expanded===slot.id?null:slot.id)}>زیرمجموعه</button>
       {onEdit&&<button type="button" className="chart-row-edit" id={'chart-edit-slot-'+slot.id} aria-label={'ویرایش '+slot.title} onClick={()=>onEdit(String(slot.id))}>ویرایش</button>}</div></div>
     {expanded===slot.id&&<OrgChartSubordinates selectedId={slot.id} positions={chart.positions.map(position=>({...position,names:position.holders}))}/>}
     {below.length>0&&<ul className="kids">{below.map(node)}</ul>}
   </div></li>;
 };
 return <ul className="tree" aria-label="درخت چارت مصوب">{children(0).map(node)}</ul>;
}

type Candidate={key:string;name:string};
function ChartEditor({chart,candidates,onPublished}:{chart:ApprovedChart;candidates:Candidate[];onPublished:(chart:ApprovedChart)=>void}){
 const [slot,setSlot]=useState<Slot|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [choosing,setChoosing]=useState(false),[message,setMessage]=useState('');
 const [candidateKey,setCandidateKey]=useState('');
 const heading=useRef<HTMLHeadingElement>(null);
 const editButton=useRef<HTMLButtonElement>(null);
 const picker=useRef<HTMLSelectElement>(null);
 const returnFocus=useRef('');
 const slotId=slot?.id;
 useEffect(()=>{
   if(slotId)heading.current?.focus();
   else if(choosing)picker.current?.focus();
   else if(returnFocus.current){
     const trigger=document.getElementById(returnFocus.current)||editButton.current;
     trigger?.focus();
     returnFocus.current='';
   }
 },[slotId,choosing]);
 const [revision,setRevision]=useState('');
 const select=(id:string)=>{
   setCandidateKey('');
   const row=chart.positions.find(position=>position.id===Number(id));
   setSlot(row?{...row,holderKeys:[...(row.holderKeys||[])]}:null);
   if(!row)return;
   if(!choosing)returnFocus.current='chart-edit-slot-'+row.id;
   setChoosing(false);setMessage('');setRevision(chart.revision);setError('');
 };
 const save=async()=>{
   if(!slot||busy||candidateKey)return;
   setBusy(true);setError('');
   try{
     const response=await fetch('/api/payroll?scope=org-chart',{method:'POST',headers:{'Content-Type':'application/json'},
       body:JSON.stringify({action:'edit-published-chart-slot',slotId:slot.id,title:slot.title,parentId:slot.parentId,holderKeys:slot.holderKeys,expectedRevision:revision})});
     const result=await response.json();
     if(!response.ok)throw Error(result.error||'ویرایش جایگاه انجام نشد.');
     onPublished(result.chart);setCandidateKey('');setMessage('تغییرات «'+slot.title.trim()+'» ثبت شد.');setSlot(null);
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
 return <div className="published-chart">
   {!slot&&<>
     <div className="chart-tools"><button ref={editButton} id="chart-edit-toggle" type="button" className="chart-edit-toggle" aria-expanded={choosing} onClick={()=>{
       returnFocus.current='chart-edit-toggle';setChoosing(!choosing);setError('');
     }}>ویرایش چارت سازمانی</button>
     {choosing&&<label>انتخاب جایگاه<select ref={picker} value="" onChange={e=>select(e.target.value)}><option value="">یک سمت انتخاب کنید</option>{chart.positions.map(row=><option key={row.id} value={row.id}>{row.title}</option>)}</select></label>}</div>
     {message&&<p role="status">{message}</p>}
     <ChartTree chart={chart} onEdit={select}/>
   </>}
   {slot&&<form className="chart-slot-form" onSubmit={e=>{e.preventDefault();void save();}}>
     <h3 ref={heading} tabIndex={-1}>ویرایش جایگاه «{original?.title}»</h3>
     <fieldset disabled={busy}><legend>مشخصات جایگاه</legend>
       <div className="chart-fields"><label>عنوان سمت<input required maxLength={120} value={slot.title} onChange={e=>setSlot({...slot,title:e.target.value})}/></label>
       {slot.parentId!==0&&<label>سمت بالادست<select value={slot.parentId} onChange={e=>setSlot({...slot,parentId:Number(e.target.value)})}>{chart.positions.filter(row=>!descendants.has(row.id)).map(row=><option key={row.id} value={row.id}>{row.title}</option>)}</select></label>}</div>
     </fieldset>
     <fieldset disabled={busy}><legend>متصدیان جایگاه</legend>
       {selected.length?<ul>{selected.map(key=><li key={key}><span>{names.get(key)}</span>
         <button type="button" className="chart-remove" aria-label={'برداشتن '+names.get(key)} onClick={()=>setSlot({...slot,holderKeys:selected.filter(ref=>ref!==key)})}>برداشتن</button></li>)}</ul>:<p className="sub">متصدی تعیین نشده</p>}
       <label>انتخاب متصدی<select aria-describedby={candidateKey?'chart-candidate-help':undefined} value={candidateKey} onChange={e=>setCandidateKey(e.target.value)}><option value="">انتخاب کنید</option>{candidates.filter(item=>!selected.includes(item.key)).map(item=><option value={item.key} key={item.key}>{item.name}</option>)}</select></label>
       <button type="button" className="secondary" disabled={!candidateKey||selected.includes(candidateKey)} onClick={()=>{
         setSlot({...slot,holderKeys:[...selected,candidateKey]});
         setCandidateKey('');
       }}>افزودن متصدی</button>
       {candidateKey&&<p id="chart-candidate-help" className="sub" role="status">برای ثبت جایگاه، «افزودن متصدی» را بزنید یا انتخاب متصدی را پاک کنید.</p>}
     </fieldset>
     {error&&<p role="alert">{error}</p>}
     <div className="form-actions"><button className="chart-save" type="submit" disabled={busy||!!candidateKey||!slot.title.trim()}>{busy?'در حال ثبت…':'ثبت تغییرات جایگاه'}</button>
       <button type="button" disabled={busy} onClick={()=>{setError('');setCandidateKey('');setSlot(null);}}>انصراف</button></div>
   </form>}
 </div>;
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
   {(published&&!canEdit||!published&&preview)&&<ChartTree chart={(published||preview)!}/>}
   {published&&canEdit&&<ChartEditor chart={published} candidates={candidates} onPublished={onPublished}/>}
   {!published&&preview&&<><p>۲۴ جایگاه و متصدیان آن‌ها را بررسی کنید. ثبت چارت فقط نمایش سازمانی را به‌روز می‌کند.</p>
      <button type="button" disabled={busy} onClick={()=>void inspect(true)}>تأیید و ثبت چارت</button>{' '}
      <button type="button" disabled={busy} onClick={()=>setPreview(null)}>انصراف</button></>}
 </article>;
}
