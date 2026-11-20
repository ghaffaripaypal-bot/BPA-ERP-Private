"use client";
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {deadlineFetch} from '../lib/injection-plan-client.mjs';
// Raw values stay in this mounted control only; they never enter directory/export state.
export function PersonnelIban({id,masked,editable=false,showMask=true}:{id?:string;masked?:string;editable?:boolean;showMask?:boolean}){
 const inputRef=useRef<HTMLInputElement>(null);
 const [original,setOriginal]=useState<string|null>(null);
 const [raw,setRaw]=useState<string|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const edited=raw!==null&&raw!==original;
 const wasRaw=useRef(raw);
 useEffect(()=>{const previous=wasRaw.current;wasRaw.current=raw;if(previous!==null&&raw===null)inputRef.current?.form?.dispatchEvent(new Event('change',{bubbles:true}));},[raw]);
 useEffect(()=>{if(id&&editable)inputRef.current?.form?.dispatchEvent(new Event('change',{bubbles:true}));},[id,editable,raw,original]);
 async function reveal(){setLoading(true);setError('');try{const r=await deadlineFetch(fetch,20000,'پاسخ مشاهده شبا در ۲۰ ثانیه دریافت نشد؛ دوباره تلاش کنید.')('/api/payroll',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'reveal-personnel-iban',id})});const b=await r.json();if(!r.ok)throw Error(b.error||'مشاهده انجام نشد.');setOriginal(b.iban);setRaw(b.iban);}catch(e){setError(e instanceof Error?e.message:'مشاهده انجام نشد.');}finally{setLoading(false);}}
 if(!id)return <input name="iban" dir="ltr" className="no-print" defaultValue=""/>;
 return <>{showMask&&<span dir="ltr">{masked||'—'}</span>}{editable&&<input ref={inputRef} data-form-context={edited?undefined:"true"} aria-label="ویرایش شماره شبا" name={edited?'iban':undefined} disabled={raw===null} className="no-print" dir="ltr" value={raw??masked??''} onChange={e=>setRaw(e.target.value)}/>}
 <button type="button" className="secondary no-print" disabled={loading} onClick={()=>raw===null?void reveal():setRaw(null)}>{raw===null?'نمایش شبا':edited?'لغو ویرایش شبا':'پنهان کردن شبا'}</button>
 {error&&<small role="alert" className="no-print">{error}</small>}
 {!editable&&raw!==null&&createPortal(<div role="dialog" aria-label="شبای پرسنل" className="action-dialog-backdrop no-print"><div className="action-dialog"><div className="action-dialog-fields"><label>شماره شبا<input readOnly dir="ltr" value={raw}/></label><button type="button" onClick={()=>setRaw(null)}>بستن</button></div></div></div>,document.body)}</>;
}
