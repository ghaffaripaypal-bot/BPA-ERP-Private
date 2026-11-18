'use client';
import {useEffect,useState} from 'react';
import {injectionMoldCatalog} from '../lib/injection-mold-catalog.mjs';
import type {InjectionWorkbookReference} from '../lib/injection-mold-workbook-reference.mjs';
import {InjectionWorkbookReferenceSummary} from './InjectionWorkbookReferenceSummary';

export function BomInjectionWorkbookReference({catalogItemId,partCode}:{catalogItemId:string;partCode:string}) {
 const [open,setOpen]=useState(false);
 const [references,setReferences]=useState<InjectionWorkbookReference[]|null>(null);
 const [error,setError]=useState('');
 const matched=injectionMoldCatalog.some(mold=>mold.catalogCodes.includes(partCode));
 useEffect(()=>{
  if(!open||!matched)return;
  const controller=new AbortController();
  void(async()=>{try{
   const query=new URLSearchParams({injectionReferenceCatalogId:catalogItemId});
   const response=await fetch('/api/catalog?'+query,{cache:'no-store',signal:controller.signal});
   const result=await response.json();
   if(!response.ok||!Array.isArray(result.references))throw Error('دریافت مرجع وزن انجام نشد.');
   if(!controller.signal.aborted)setReferences(result.references);
  }catch{if(!controller.signal.aborted)setError('دریافت مرجع وزن انجام نشد. دوباره باز کنید.');}})();
  return()=>controller.abort();
 },[open,matched,catalogItemId]);
 if(!matched)return null;
 return <details onToggle={event=>{
  const next=event.currentTarget.open;
  if(next){setReferences(null);setError('');}
  setOpen(next);
 }}>
  <summary>مرجع وزن تزریق</summary>
  {open&&<p className="table-subline" role={error?'alert':!references?'status':undefined}>{error||(!references?'در حال دریافت…':!references.length?'مرجع دقیق ثبت نشده است.':references.map(reference=><InjectionWorkbookReferenceSummary key={reference.moldCode} reference={reference}/>))}</p>}
 </details>;
}
