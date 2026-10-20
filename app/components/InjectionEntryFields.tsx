"use client";
import {useEffect,useState} from 'react';

/** The ledger stays in kilograms; operators enter weighed amounts in grams. */
export function GramWeightField({name,label,required=false,maxKg,defaultKg=0}:{name:string;label:string;required?:boolean;maxKg?:number;defaultKg?:number}) {
  const [grams,setGrams]=useState(defaultKg ? String(Math.round(defaultKg*1e9)/1e6) : '');
  const kg=grams===''?'':String(Math.round(Number(grams)*1000)/1e6);
  return <label>{label} (گرم)<input aria-label={`${label} (گرم)`} name={`${name}Grams`} type="number" inputMode="decimal" min={required?'0.001':'0'} max={maxKg===undefined?undefined:Math.round(maxKg*1e6)/1000} step="0.001" value={grams} onChange={event=>setGrams(event.target.value)} required={required}/><input type="hidden" name={name} value={kg}/></label>;
}

type Definition={id:string;category:string;code:string;name:string;isActive:boolean|number;sortOrder:number};
export function InjectionMachineMoldFields({requestId,machineCode,moldCode}:{requestId:string;machineCode:string;moldCode:string}) {
  const [definitions,setDefinitions]=useState<Definition[]>([]),[failed,setFailed]=useState(false);
  useEffect(()=>{let active=true;void fetch('/api/master-definitions',{cache:'no-store'}).then(async response=>{if(!response.ok)throw Error();const data=await response.json();if(active)setDefinitions(data.definitions||[]);}).catch(()=>{if(active)setFailed(true);});return()=>{active=false;};},[]);
  return <>{[['machine','machineCode','دستگاه',machineCode],['mold','moldCode','قالب',moldCode]].map(([category,name,label,current])=>{
    const rows=definitions.filter(row=>row.category===category&&Boolean(row.isActive)).sort((a,b)=>a.sortOrder-b.sortOrder||a.name.localeCompare(b.name,'fa'));
    // Keep the delivered document's original identity, including archived values.
    const currentRow=rows.find(row=>row.code===current||row.name===current);
    return <label key={name}>{label}<select key={`${requestId}-${name}`} name={name} aria-label={label} defaultValue={current} required><option value="">انتخاب {label}</option>{current&&!currentRow&&<option value={current}>{current} · درخواست تحویل‌شده</option>}{rows.map(row=><option key={row.id} value={row===currentRow?current:row.code}>{row.name} · {row.code}</option>)}</select>{failed&&<small className="form-hint">فهرست دریافت نشد؛ مقدار درخواست حفظ شده است. برای دریافت فهرست، صفحه را دوباره باز کنید.</small>}</label>;
  })}</>;
}
