"use client";
import {useState} from 'react';

export function PurchaseAttachment({data='',url='',name='پیوست خرید'}:{data?:string;url?:string;name?:string}) {
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  const external=/^https?:\/\//i.test(url)?url:'';
  if(!data)return external?<a href={external} target="_blank" rel="noreferrer">مشاهده پیوست</a>:<>—</>;
  const download=async()=>{
    setBusy(true);setError('');
    try {
      let blob:Blob;
      if(data.startsWith('r2:')) {
        const response=await fetch(`/api/files?${new URLSearchParams({key:data.slice(3)})}`,{cache:'no-store'});
        if(!response.ok){const result=await response.json().catch(()=>({}));throw Error(result.error || 'دریافت پیوست انجام نشد.');}
        blob=await response.blob();
      } else if(data.startsWith('data:')) blob=await(await fetch(data)).blob();
      else throw Error('نشانی پیوست معتبر نیست.');
      const href=URL.createObjectURL(blob),link=document.createElement('a');
      link.href=href;link.download=name || 'attachment';link.click();
      setTimeout(()=>URL.revokeObjectURL(href),30000);
    } catch(cause){setError(cause instanceof Error?cause.message:'دریافت پیوست انجام نشد.');}
    finally{setBusy(false);}
  };
  return <span className="purchase-attachment"><button type="button" className="text-button" disabled={busy} onClick={()=>void download()}>{busy?'در حال دریافت…':`دریافت ${name || 'پیوست خرید'}`}</button>{error&&<span role="alert" className="form-error">{error}</span>}</span>;
}
