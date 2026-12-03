"use client";
import {useEffect,useId,useRef,useState} from 'react';
type Item={id:string;code:string;name:string;baseUnit:string};
type FreeName={value:string;onChange:(name:string)=>void};
export function PurchaseCatalogPicker({onSelect,freeName,forGoods=false}:{forGoods?:boolean;onSelect:(item:Item)=>void;freeName?:FreeName}){
 const [search,setSearch]=useState(''),[items,setItems]=useState<Item[]>([]),[cursor,setCursor]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[active,setActive]=useState(-1);const generation=useRef(0),id=useId();
 const [searched,setSearched]=useState(false);
 const [dismissed,setDismissed]=useState(false);
 const query=freeName?.value??search,label=freeName?'نام کالا':'جستجوی کالای پایه';
 const change=freeName?.onChange??setSearch;
 useEffect(()=>{
  const token=++generation.current;
  setItems([]);setCursor(null);setActive(-1);setError('');setBusy(false);setSearched(false);
  if(dismissed||query.trim().length<2)return;
  const controller=new AbortController();
  const timer=setTimeout(async()=>{
   if(token!==generation.current)return;
   setBusy(true);
   try{
    const response=await fetch('/api/purchase-catalog?'+new URLSearchParams(forGoods?{q:query,context:'goods'}:{q:query}),{signal:controller.signal});
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'جستجو انجام نشد.');
    if(!Array.isArray(data.items))throw Error(data.error||'جستجو انجام نشد.');
    if(token!==generation.current)return;
    setItems(data.items);
    setCursor(data.nextCursor);
    setSearched(true);
   }catch(cause){
    if(token===generation.current&&cause instanceof Error&&cause.name!=='AbortError')setError(cause.message);
   }finally{
    if(token===generation.current)setBusy(false);
   }
  },250);
  return()=>{controller.abort();clearTimeout(timer);};
 },[query,forGoods,dismissed]);
 const closeSuggestions=()=>{++generation.current;setItems([]);setCursor(null);setActive(-1);setError('');setBusy(false);setSearched(false);};
 const choose=(item:Item)=>{setDismissed(true);closeSuggestions();onSelect(item);setSearch('');};
 const more=async()=>{if(!cursor||busy)return;const token=generation.current;setBusy(true);try{const response=await fetch('/api/purchase-catalog?'+new URLSearchParams(forGoods?{q:query,cursor,context:'goods'}:{q:query,cursor}));const data=await response.json();if(!response.ok)throw Error(data.error||'جستجو انجام نشد.');if(!Array.isArray(data.items))throw Error(data.error||'جستجو انجام نشد.');if(token===generation.current){setItems(old=>[...old,...data.items]);setCursor(data.nextCursor);}}catch(cause){if(token===generation.current)setError(cause instanceof Error?cause.message:'جستجو انجام نشد.');}finally{if(token===generation.current)setBusy(false);}};
 const canSubmitName='نام واردشده قابل ثبت است.';
 let status=error|| (searched&&!items.length?'نتیجه‌ای یافت نشد.':'');
 if(freeName&&error)status=`پیشنهادهای کاتالوگ فعلاً در دسترس نیستند. ${canSubmitName}`;
 else if(freeName&&status)status+=` ${canSubmitName}`;
 return <div style={{minWidth:0,gridColumn:freeName?undefined:'1 / -1'}}>
  <label htmlFor={id}>{label}{freeName&&<span className="field-required" aria-hidden="true"> *</span>}</label>
  <input id={id} className={freeName?'purchase-item-name':undefined} role="combobox" aria-label={label}
   aria-autocomplete="list" aria-controls={id+'-list'} aria-expanded={items.length>0}
   aria-activedescendant={active>=0?id+'-'+active:undefined} autoComplete="off" value={query}
   placeholder={freeName?'نام کالا':'حداقل دو حرف از نام یا کد'} required={Boolean(freeName)}
   onChange={e=>{setDismissed(false);closeSuggestions();change(e.currentTarget.value);}}
   onKeyDown={e=>{
    if(e.key==='ArrowDown'&&items.length){e.preventDefault();setActive(n=>Math.min(n+1,items.length-1));}
    else if(e.key==='ArrowUp'&&items.length){e.preventDefault();setActive(n=>Math.max(n-1,0));}
    else if(e.key==='Enter'){
     if(active>=0&&items[active]){e.preventDefault();choose(items[active]);}
     else if(!freeName)e.preventDefault();
    }else if(e.key==='Escape'){
     setDismissed(true);closeSuggestions();
     if(!freeName)setSearch('');
    }
   }}/>
  <div id={id+'-list'} role="listbox" aria-label={freeName?'پیشنهادهای کالای موجود':'نتایج کالای پایه'}>
   {items.map((item,index)=><button key={item.id} id={id+'-'+index} type="button" role="option" aria-selected={index===active} onClick={()=>choose(item)} style={{display:'block',width:'100%',textAlign:'right',whiteSpace:'normal',marginTop:4}}><bdi dir="ltr">{item.code}</bdi> — {item.name} — {item.baseUnit}</button>)}
  </div>
  {cursor&&<button type="button" disabled={busy} onClick={()=>void more()}>نتایج بیشتر</button>}
  <small role="status">{busy?'در حال جستجو…':status}</small>
 </div>;
}
