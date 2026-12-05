"use client";

import {useEffect,useMemo,useState,type DragEvent} from 'react';
import {findModuleTreeChild,type DraftAssemblyModule} from '../lib/product-definition-tree.mjs';
import {OperationalRecipeEditor,type OperationalRecipeState} from './OperationalRecipeEditor';
import './product-definition-tree.css';

type Product={id:string;code:string;name:string;family:string;variant:string};
type TreeInput={id:string;childId:string|null;name:string;code:string;quantity:number;unit:string;deferred:boolean;review:boolean};
type Stage={id:string;name:string;kind:string;inputs:TreeInput[];issue:string};
type ProductData={product:Product;operational:{revisionId:string|null;roots:string[];stages:Stage[]};editableModuleIds:string[];moduleRevisionId:string;
 bom:{state:string;revision:{id:string;name:string;revisionNo:number}|null;lines:{id:string;name:string;section:string;code:string;quantity:string;unit:string;linked:number}[]}};
type Move={stageId:string;index:number};
type Mode='operational'|'editable'|'bom';
type Props={userId:string;modules:DraftAssemblyModule[];revisionId:string;selectedId:string;canEdit:(id:string)=>boolean;
 onSelect:(id:string)=>void;onProductChange:()=>void;onMove:(from:Move,to:string,before?:number)=>boolean};

const views:Record<Mode,string>={operational:'مسیر عملیاتی نصب‌شده',editable:'تعریف نسخه‌دار ماژول',bom:'BOM فعال محصول'};
const amounts=new Intl.NumberFormat('fa-IR',{maximumFractionDigits:12});
const amount=(quantity:number|string,unit:string)=>[typeof quantity==='number'?amounts.format(quantity):quantity,unit].filter(Boolean).join(' ');
async function readJson<T>(url:string,signal:AbortSignal):Promise<T>{
 const response=await fetch(url,{cache:'no-store',signal});
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'دریافت درخت انجام نشد.');
 return result;
}

export function ProductDefinitionTree({userId,modules,revisionId,selectedId,canEdit,onSelect,onProductChange,onMove}:Props){
 const [products,setProducts]=useState<Product[]|null>(null);
 const [productId,setProductId]=useState('');
 const [data,setData]=useState<ProductData|null>(null);
 const [mode,setMode]=useState<Mode>('operational');
 const [root,setRoot]=useState('');
 const [error,setError]=useState('');
 const [retry,setRetry]=useState(0);
 const [drag,setDrag]=useState<Move|null>(null);
 const [move,setMove]=useState<Move|null>(null);
 const [destination,setDestination]=useState('');
 const [recipe,setRecipe]=useState<OperationalRecipeState|null>(null);
 const [operationalStage,setOperationalStage]=useState('');
 const [readRefresh,setReadRefresh]=useState(0);
 const active=data?.product.id===productId?data:null;
 const operationalName=active?.operational.revisionId?active.product.name:'';

 useEffect(()=>{
  const controller=new AbortController();
  void readJson<{products:Product[]}>('/api/product-definition-tree',controller.signal).then(result=>{
   if(controller.signal.aborted)return;
   setProducts(result.products);
   setProductId(current=>result.products.some(row=>row.id===current)?current:result.products[0]?.id||'');
  }).catch(cause=>{if(!controller.signal.aborted)setError(String(cause.message));});
  return()=>controller.abort();
 },[retry]);
 useEffect(()=>{
  if(!productId)return;
  const controller=new AbortController();
  void readJson<ProductData>('/api/product-definition-tree?'+new URLSearchParams({productId}),controller.signal).then(result=>{
   if(controller.signal.aborted)return;
   setData(result);
   setMode(current=>current==='bom'?'bom':result.operational.stages.length?current:result.editableModuleIds.length?'editable':'bom');
   setRoot(current=>result.operational.roots.includes(current)?current:result.operational.roots[0]||'');
  }).catch(cause=>{if(!controller.signal.aborted)setError(String(cause.message));});
  return()=>controller.abort();
 },[productId,retry,revisionId,readRefresh]);
 useEffect(()=>{
  if(!operationalName)return;
  const controller=new AbortController();
  void readJson<OperationalRecipeState>('/api/assembly-operational-recipes?'+new URLSearchParams({productName:operationalName}),controller.signal)
   .then(current=>{if(!controller.signal.aborted)setRecipe(current);})
   .catch(()=>{if(!controller.signal.aborted)setRecipe(null);});
  return()=>controller.abort();
 },[operationalName,retry]);

 const moduleIndex=useMemo(()=>new Map(modules.map(row=>[row.id,row])),[modules]);
 const eligible=new Set(active?.editableModuleIds||[]);
 const addChildren=(row:DraftAssemblyModule)=>{
  for(const input of row.inputs){const child=findModuleTreeChild(moduleIndex,row,input);if(child&&!eligible.has(child.id)){eligible.add(child.id);addChildren(child);}}
 };
 for(const row of modules)if(eligible.has(row.id))addChildren(row);
 const stageIndex=new Map(active?.operational.stages.map(stage=>[stage.id,stage]));
 const directRoots=modules.filter(module=>eligible.has(module.id));
 const isCurrent=active?.moduleRevisionId===revisionId;
 const currentRecipe=active?.operational.revisionId===recipe?.flowVersionId?recipe:null;
 const writable=(id:string)=>Boolean(isCurrent&&eligible.has(id)&&canEdit(id)&&moduleIndex.get(id)?.kind==='module');
 const selection=move&&moduleIndex.get(move.stageId)?.inputs[move.index];
 const showStage=(id:string)=>{setMode('editable');onSelect(id);};

 function changeProduct(id:string){
  setProductId(id);setData(null);setMode('operational');setRoot('');setError('');setMove(null);setDrag(null);setDestination('');
  setRecipe(null);setOperationalStage('');onProductChange();
 }
 function finishMove(from:Move,to:string,before?:number){
  if(writable(from.stageId)&&writable(to)&&onMove(from,to,before)){setMove(null);setDestination('');}
  setDrag(null);
 }
 function drop(event:DragEvent,to:string,before?:number){
  if(!drag||!writable(to))return;
  event.preventDefault();event.stopPropagation();finishMove(drag,to,before);
 }
 function renderOperational(id:string,path:string[],incoming?:TreeInput){
  const stage=stageIndex.get(id);
  if(!stage||path.includes(id))return <li key={id}>پیوند مرحله نیازمند بازبینی است.</li>;
  const next=[...path,id];
  const lockedReason=currentRecipe?.lockedStageReasons?.[id];
  return <li key={id}><details open={path.length<2}>
   <summary><span>{stage.name}</span>{incoming&&<bdi>{amount(incoming.quantity,incoming.unit)}</bdi>}</summary>
   {stage.issue&&<p className="product-tree-issue" role="note">{stage.issue}</p>}
   {currentRecipe?.canEdit&&currentRecipe.schemaReady&&currentRecipe.editableStageKeys.includes(id)&&
    <button type="button" className="ghost" onClick={()=>setOperationalStage(id)}>ویرایش ورودی‌های عملیاتی این مرحله</button>}
   {lockedReason&&!stage.issue&&<details className="product-tree-issue"><summary>محدودهٔ تغییر این مرحله</summary><p>{lockedReason}</p></details>}
   {eligible.has(id)&&<button type="button" className="ghost" onClick={()=>showStage(id)}>باز کردن تعریف نسخه‌دار این مرحله</button>}
   <ul>{stage.inputs.map(line=>line.childId?renderOperational(line.childId,next,line):
    <li key={line.id} className="product-tree-line"><span>{line.name} {line.code&&<bdi>{line.code}</bdi>}
      {line.deferred&&<small>مصرف در تحویل بعدی</small>}{line.review&&!line.deferred&&<small>اتصال یا واحد نیازمند بررسی</small>}</span><bdi>{amount(line.quantity,line.unit)}</bdi></li>)}</ul>
  </details></li>;
 }

 return <section className="product-definition-tree" aria-label="درخت محصول" data-product-definition-tree>
  <h3>درخت محصول</h3>
  <label>محصول فعال<select aria-label="محصول فعال" value={productId} onChange={event=>changeProduct(event.target.value)}>
   {!products?.length&&<option value="">{products?'محصول فعالی وجود ندارد':'در حال دریافت محصولات…'}</option>}
   {products?.map(product=><option key={product.id} value={product.id}>{product.name} · {product.code}</option>)}
  </select></label>
  {error&&<p role="alert" className="form-error">{error} <button type="button" className="ghost" onClick={()=>{setError('');setRetry(value=>value+1);}}>دریافت دوباره</button></p>}
  {productId&&!active&&!error&&<p role="status">در حال دریافت ساختار فعلی محصول…</p>}
  {active&&<>
   <label>نوع تعریف<select aria-label="نوع تعریف" value={mode} onChange={event=>{setMode(event.target.value as Mode);setMove(null);setDrag(null);}}>
    {(Object.keys(views) as Mode[]).map(view=><option key={view} value={view}>{views[view]}</option>)}
   </select></label>
   {mode==='operational'&&<>
    <p className="muted">ضرایب هر ردیف برای یک خروجی مرحلهٔ بالادست است. این مسیر عملیاتی از مرجع نصب‌شده خوانده می‌شود.</p>
    {active.operational.roots.length>1&&<label>مسیر بسته‌بندی یا مرحلهٔ خروجی<select value={root} onChange={event=>setRoot(event.target.value)}>{active.operational.roots.map(id=><option key={id} value={id}>{stageIndex.get(id)?.name}</option>)}</select></label>}
    {root?<ul className="product-tree-branches">{renderOperational(root,[])}</ul>:<p>مسیر مونتاژ نصب‌شده‌ای برای این محصول پیدا نشد.</p>}
    {active.operational.stages.length>0&&<details className="product-tree-more"><summary>همهٔ مرحله‌های عملیاتی این محصول</summary><ul className="product-tree-branches">{active.operational.stages.filter(stage=>stage.id!==root).map(stage=>renderOperational(stage.id,[]))}</ul></details>}
    {currentRecipe&&<OperationalRecipeEditor key={productId} productName={active.product.name} userId={userId}
     recipe={currentRecipe} stages={active.operational.stages} selectedParent={operationalStage} onSelect={setOperationalStage}
     onSaved={latest=>{setRecipe(latest);setReadRefresh(value=>value+1);}}/>}
   </>}
   {mode==='editable'&&<>
    <p className="muted">این تعریف در ثبت مستقل ماژول استفاده می‌شود. تغییر مرحلهٔ مشترک بر ثبت‌های بعدی همهٔ محصولات استفاده‌کننده اثر دارد.</p>
    {!isCurrent&&<p role="status">نسخهٔ درخت با ویرایشگر همگام نیست. اطلاعات تعریف را تازه‌سازی کنید.</p>}
    {!directRoots.length&&<p>برای این محصول ماژول نسخه‌دار مرتبطی پیدا نشد.</p>}
    {selection&&<form className="product-tree-move" onSubmit={event=>{event.preventDefault();if(move&&destination)finishMove(move,destination);}}>
     <p>جابه‌جایی {selection.name}</p><label>مرحلهٔ مقصد<select aria-label="مرحلهٔ مقصد" value={destination} onChange={event=>setDestination(event.target.value)}>
      <option value="">مرحله را انتخاب کنید</option>{directRoots.filter(row=>writable(row.id)).map(row=><option key={row.id} value={row.id}>{row.displayName||row.name}</option>)}
     </select></label><div className="form-actions"><button className="primary" disabled={!destination}>انتقال در پیش‌نویس</button><button type="button" className="ghost" onClick={()=>setMove(null)}>انصراف</button></div>
    </form>}
    <ul className="product-tree-branches">{directRoots.map(stage=><li key={stage.id}><details open={stage.id===selectedId}>
     <summary onDragOver={event=>{if(drag&&writable(stage.id))event.preventDefault();}} onDrop={event=>drop(event,stage.id)}>
      <span>{stage.displayName||stage.name}</span>{stage.code&&<bdi>{stage.code}</bdi>}
     </summary>
     <button type="button" className="ghost" onClick={()=>onSelect(stage.id)}>{writable(stage.id)?'ویرایش مرحله':'مشاهدهٔ مرحله'}</button>
     <ul onDragOver={event=>{if(drag&&writable(stage.id))event.preventDefault();}} onDrop={event=>drop(event,stage.id)}>
      {stage.inputs.map((input,index)=>{
       const child=findModuleTreeChild(moduleIndex,stage,input),from={stageId:stage.id,index};
       return <li key={index} className="product-tree-line" onDrop={event=>drop(event,stage.id,index)}>
        <span>{child&&eligible.has(child.id)?<button type="button" className="ghost" onClick={()=>onSelect(child.id)}>{child.displayName||child.name}</button>:input.name||'جزء تازه'}
         {!child&&!input.catalogItemId&&<small>بدون اتصال صریح کاتالوگ</small>}</span><bdi>{amount(input.quantity,input.unit)}</bdi>
        {writable(stage.id)&&<button type="button" className="ghost product-tree-grip" draggable onDragStart={event=>{event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',input.name);setDrag(from);}}
         onDragEnd={()=>setDrag(null)} onClick={()=>{setMove(from);setDestination('');}} aria-label={'جابه‌جایی '+input.name}>جابه‌جایی</button>}
       </li>;
      })}
     </ul>
    </details></li>)}</ul>
   </>}
   {mode==='bom'&&<>
    {active.bom.state==='restricted'?<p>مجوز مشاهدهٔ BOM برای این حساب فعال نیست.</p>:<>
     {active.bom.revision&&<p>{active.bom.revision.name||'BOM فعال'} · نسخهٔ {amounts.format(active.bom.revision.revisionNo)}</p>}
     {active.bom.state==='ambiguous'&&<p role="alert">بیش از یک BOM فعال ثبت شده است. نسخهٔ صحیح را در محصولات و BOM بررسی کنید.</p>}
     {!active.bom.lines.length&&active.bom.state!=='ambiguous'&&<p>ردیف فعالی در BOM این محصول ثبت نشده است.</p>}
     <ul className="product-tree-branches">{active.bom.lines.map(line=><li className="product-tree-line" key={line.id}><span>{line.name} {line.code&&<bdi>{line.code}</bdi>}<small>{[line.section,!line.linked?'بدون اتصال فعال کاتالوگ':''].filter(Boolean).join(' · ')}</small></span><bdi>{amount(line.quantity,line.unit)}</bdi></li>)}</ul>
     <a className="secondary" href={'/?'+new URLSearchParams({view:'bom',productId:productId})}>باز کردن همین محصول در محصولات و BOM</a>
    </>}
   </>}
  </>}
 </section>;
}
