"use client";
import {useDraftState} from './FormDraft';
import {NumericInput} from './NumericInput';
import {useEffect,useState,type ChangeEvent} from 'react';
import {normalizeSelectSearch} from '../lib/select-search.mjs';

/** The ledger stays in kilograms; operators enter weighed amounts in grams. */
export function GramWeightField({name,label,required=false,maxKg,defaultKg=0}:{name:string;label:string;required?:boolean;maxKg?:number;defaultKg?:number}) {
  const [grams,setGrams]=useDraftState('', `gram-weight:${name}`, defaultKg ? String(Math.round(defaultKg*1e9)/1e6) : '');
  const kg=grams===''?'':String(Math.round(Number(grams)*1000)/1e6);
  return <label>{label} (گرم)<NumericInput aria-label={`${label} (گرم)`} name={`${name}Grams`} type="number" inputMode="decimal" min={required?'0.001':'0'} max={maxKg===undefined?undefined:Math.round(maxKg*1e6)/1000} step="0.001" value={grams} onChange={event=>setGrams(event.target.value)} required={required}/><input type="hidden" name={name} value={kg}/></label>;
}

type Definition={id:string;category:string;code:string;name:string;isActive:boolean|number;sortOrder:number};
export function InjectionMachineMoldFields({requestId,machineCode,moldCode,onMoldChange}:{requestId:string;machineCode:string;moldCode:string;onMoldChange?:(value:string)=>void}) {
  const [definitions,setDefinitions]=useState<Definition[]>([]),[failed,setFailed]=useState(false);
  const [search,setSearch]=useState({requestId,value:''}),[choice,setChoice]=useDraftState('', `injection-choice:${requestId}`, {requestId,value:moldCode});
  const query=search.requestId===requestId?search.value:'',selectedMold=choice.requestId===requestId?choice.value:moldCode;
  useEffect(()=>{let active=true;void fetch('/api/master-definitions',{cache:'no-store'}).then(async response=>{if(!response.ok)throw Error();const data=await response.json();if(active)setDefinitions(data.definitions||[]);}).catch(()=>{if(active)setFailed(true);});return()=>{active=false;};},[]);
  return <><div className="full-field" style={{gridColumn:'1 / -1'}}><label>جست‌وجوی قالب<input type="search" aria-label="جست‌وجوی قالب" value={query} onChange={event=>setSearch({requestId,value:event.target.value})} onKeyDown={event=>{if(event.key==='Enter')event.preventDefault();}} placeholder="نام یا کد قالب را بنویسید"/></label><button type="button" className="secondary" disabled={!query} onClick={()=>setSearch({requestId,value:''})}>پاک‌کردن جست‌وجوی قالب</button><small className="form-hint">جست‌وجو فقط فهرست را محدود می‌کند؛ قالب فعلی تا انتخاب صریح شما حفظ می‌شود.</small></div>{[['machine','machineCode','دستگاه',machineCode],['mold','moldCode','قالب',moldCode]].map(([category,name,label,current])=>{
    const rows=definitions.filter(row=>row.category===category&&Boolean(row.isActive)).sort((a,b)=>a.sortOrder-b.sortOrder||a.name.localeCompare(b.name,'fa'));
    // Keep the delivered document's original identity, including archived values.
    const currentRow=rows.find(row=>row.code===current||row.name===current);
    const valueOf=(row:Definition)=>row===currentRow?current:row.code,needle=normalizeSelectSearch(query);
    const matches=category==='mold'?rows.filter(row=>normalizeSelectSearch(`${row.name} ${row.code}`).includes(needle)):rows;
    const visible=category==='mold'?rows.filter(row=>matches.includes(row)||valueOf(row)===selectedMold):rows;
    const selectedMissing=category==='mold'&&selectedMold&&selectedMold!==current&&!rows.some(row=>valueOf(row)===selectedMold);
    return <label key={name}>{label}<select key={`${requestId}-${name}`} name={name} aria-label={label} {...(category==='mold'?{value:selectedMold,onChange:(event:ChangeEvent<HTMLSelectElement>)=>{setChoice({requestId,value:event.target.value});onMoldChange?.(event.target.value);}}:{defaultValue:current})} required><option value="">انتخاب {label}</option>{current&&!currentRow&&<option value={current}>{current} · سند تحویل مواد</option>}{selectedMissing&&<option value={selectedMold}>{selectedMold} · انتخاب فعلی</option>}{visible.map(row=><option key={row.id} value={valueOf(row)}>{row.name} · {row.code}</option>)}</select>{category==='mold'&&query&&<small className="form-hint" role="status">{matches.length?`${matches.length.toLocaleString('fa-IR')} قالب مطابق جست‌وجو`:'قالبی مطابق جست‌وجو پیدا نشد؛ انتخاب فعلی حفظ شد.'}</small>}{failed&&<small className="form-hint">فهرست دریافت نشد؛ مقدار درخواست حفظ شده است. برای دریافت فهرست، صفحه را دوباره باز کنید.</small>}</label>;
  })}</>;
}
