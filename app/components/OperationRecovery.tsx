"use client";
import {useEffect, useRef, useState} from 'react';
import {operationFetch} from '../lib/operation-request.mjs';

export function OperationRecovery({endpoint,userId,onResolved,client=operationFetch,canCancel=true,action='create',title='نتیجه ثبت قبلی',documentId}: {
  endpoint:string; userId:string; onResolved:(result:{status:string;documentId:string;payloadHash:string})=>void | Promise<void>; client?:typeof operationFetch; canCancel?:boolean;
  action?:string; title?:string; documentId?:string;
}) {
  const [pending,setPending] = useState<{key:string;hash:string;inFlight:boolean;documentId?:string}|null>(null);
  const [busy,setBusy] = useState(false), [message,setMessage] = useState(''), [error,setError] = useState('');
  const context = useRef(0);
  useEffect(() => {
    let active=true, sequence=0;
    context.current++;
    setPending(null);setMessage('');setError('');setBusy(false);
    const refresh = async () => { const revision=++sequence; const result=await client.getPending(endpoint,userId,undefined,action); if(active && revision===sequence)setPending(documentId && result?.documentId && result.documentId!==documentId?null:result); };
    void refresh();
    const unsubscribe=client.subscribe(()=>{void refresh();});
    return () => { active=false;context.current++;unsubscribe(); };
  },[endpoint,userId,client,action,documentId]);
  useEffect(()=>{if(pending?.key){setMessage('');setError('');}},[pending?.key]);
  const resolve = async (cancel:boolean) => {
    const revision=context.current;
    setBusy(true);setError('');setMessage('');
    try {
      const result=await client.resolvePending(endpoint,userId,cancel,undefined,undefined,action,documentId);
      if(revision!==context.current)return;
      if(!result){setMessage('این نتیجه به فرم حاضر مربوط نیست.');return;}
      if(result.status==='unknown') {setMessage('هنوز نتیجه قطعی ثبت پیدا نشد. دوباره بررسی کنید یا درخواست ناتمام را ببندید.');return;}
      setMessage(result.status==='committed' ? `ثبت قبلی انجام شده است. شماره سند: ${result.documentId}` : 'درخواست ناتمام بسته شد. اطلاعات فرم را بررسی و ثبت تازه را انجام دهید.');
      try { await onResolved(result); } catch { if(revision===context.current)setError('نتیجه ثبت مشخص شد؛ برای تازه‌شدن سوابق، صفحه را دوباره باز کنید.'); }
    } catch(error) { if(revision===context.current)setError(error instanceof Error?error.message:'بررسی نتیجه انجام نشد.'); }
    finally { if(revision===context.current)setBusy(false); }
  };
  if(!pending && !message && !error)return null;
  if(pending?.inFlight)return null;
  return <section className="operation-recovery" aria-label={title} aria-busy={busy}>
    <h3>{title}</h3>
    {pending && <>
      <p>پاسخ ثبت قبلی کامل دریافت نشده است. بدون واردکردن دوباره اطلاعات، نتیجه را بررسی کنید.</p>
      <div className="operation-recovery-actions">
        <button type="button" className="primary" disabled={busy} onClick={()=>void resolve(false)}>{busy?'در حال بررسی…':'بررسی نتیجه'}</button>
        {canCancel && (!documentId || pending.documentId===documentId) && <button type="button" className="secondary" disabled={busy} onClick={()=>void resolve(true)}>لغو ثبت ناتمام</button>}
      </div>
      <p className="form-hint">اگر سند قبلاً ثبت شده باشد، شماره همان سند نمایش داده می‌شود. لغو فقط جلوی رسیدن درخواست ناتمام را می‌گیرد.</p>
    </>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
  </section>;
}
