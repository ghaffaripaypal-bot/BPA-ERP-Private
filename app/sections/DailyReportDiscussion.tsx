'use client';
import {markFormCommitted} from '../lib/form-draft-events.mjs';
import {DraftForm,useDraftState} from "../components/FormDraft";
import {useCallback,useEffect,useLayoutEffect,useRef,useState,type RefObject} from 'react';
import {markFormSaved} from '../lib/form-context.mjs';
import {reportInstantIso,formatReportInstant} from '../lib/report-time.mjs';
type Message={id:string;senderUserId:string;senderName:string;isManager:boolean;body:string;createdAt:string};
const messageTime=(value:string)=>{const iso=reportInstantIso(value);return iso?formatReportInstant(iso):'';};
export function DailyReportDiscussion({reportId,approved,userId,formRef,onBusy,onUnreadChange}:{reportId:string;approved:boolean;userId:string;formRef:RefObject<HTMLFormElement|null>;onBusy:(busy:boolean)=>void;onUnreadChange?:(id:string,count:number)=>void}){
 const [messages,setMessages]=useState<Message[]>([]),[cursor,setCursor]=useState<string|null|undefined>(),[loading,setLoading]=useState(false),[error,setError]=useState(''),[body,setBody]=useDraftState(`daily-report-discussion:${reportId}`, "body", ''),[busy,setBusy]=useState(false);
 // eslint-disable-next-line react-hooks/refs -- ref is intentionally synchronized during render so stable callbacks see the latest value; deferring it to an effect would change update timing
 const acknowledged=useRef(new Set<string>()),acknowledging=useRef(false),onUnread=useRef(onUnreadChange);onUnread.current=onUnreadChange;
 const generation=useRef(0),attempt=useRef<{body:string;id:string}|null>(null),list=useRef<HTMLDivElement>(null),stick=useRef(true),history=useRef<Message[]>([]),scrollAnchor=useRef<{height:number;top:number}|null>(null);
 const load=useCallback(async(before?:string,scrollToEnd=false)=>{
  const token=generation.current;setLoading(true);
  try{const q=new URLSearchParams({discussion:reportId});if(before)q.set('before',before);const r=await fetch('/api/daily-reports?'+q,{cache:'no-store',signal:AbortSignal.timeout(15000)}),d=await r.json();if(!r.ok)throw Error(d.error||'گفتگو دریافت نشد.');if(token!==generation.current)return;
   if(!d.approved)throw Error('گفتگو هنوز تأیید نشده است.');
   stick.current=!before&&(scrollToEnd||!list.current||list.current.scrollHeight-list.current.scrollTop-list.current.clientHeight<80);
   scrollAnchor.current=before&&list.current?{height:list.current.scrollHeight,top:list.current.scrollTop}:null;
   // A fresh page without an overlapping boundary may hide a gap after a long absence.
   const previous=history.current,overlaps=previous.some(m=>m.id===d.messages[0]?.id);
   const merged=Array.from(new Map([...previous,...d.messages].map((m:Message)=>[m.id,m])).values()).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
   history.current=merged;setMessages(merged);setCursor(old=>before||old===undefined||!overlaps?d.nextCursor:old);setError('');
  }catch(e){if(token===generation.current)setError(e instanceof Error?e.message:'گفتگو دریافت نشد.');}finally{if(token===generation.current)setLoading(false);}
 },[reportId]);
 useEffect(()=>{const activeGeneration=++generation.current;history.current=[];setMessages([]);setCursor(undefined);setError('');if(!approved)return;void load();const timer=setInterval(()=>{if(!document.hidden)void load();},15000);return()=>{generation.current=activeGeneration+1;clearInterval(timer);};},[load,approved]);
 useLayoutEffect(()=>{if(!list.current)return;const anchor=scrollAnchor.current;if(anchor){list.current.scrollTop=anchor.top+list.current.scrollHeight-anchor.height;scrollAnchor.current=null;}else if(stick.current)list.current.scrollTop=list.current.scrollHeight;},[messages]);
 // Reading is acknowledged only for peer messages intersecting the visible thread.
 useEffect(()=>{
  const root=list.current;if(!approved||!root)return;
  let active=true,timer:ReturnType<typeof setTimeout>|undefined;const visible=new Set<string>();
  const flush=async()=>{
   if(!active||document.hidden||acknowledging.current)return;
   const ids=[...visible].filter(id=>!acknowledged.current.has(id)).slice(0,50);if(!ids.length)return;
   acknowledging.current=true;
   try{const r=await fetch('/api/daily-reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'read-discussion',id:reportId,messageIds:ids})});const d=await r.json();if(!r.ok)throw Error(d.error||'وضعیت خواندن ثبت نشد.');if(!active)return;ids.forEach(id=>acknowledged.current.add(id));onUnread.current?.(reportId,d.discussionUnreadCount);}
   catch{/* A later visibility check retries without hiding the conversation. */}finally{acknowledging.current=false;}
  };
  const observer=new IntersectionObserver(entries=>{for(const entry of entries){const id=(entry.target as HTMLElement).dataset.messageId!;if(entry.isIntersecting&&entry.intersectionRect.height>0&&entry.intersectionRect.width>0)visible.add(id);else visible.delete(id);}clearTimeout(timer);timer=setTimeout(()=>void flush(),250);},{threshold:0});
  root.querySelectorAll<HTMLElement>('[data-peer-message]').forEach(el=>observer.observe(el));
  const resume=()=>{if(!document.hidden)void flush();};document.addEventListener('visibilitychange',resume);const retry=setInterval(()=>void flush(),3000);
  return()=>{active=false;clearTimeout(timer);clearInterval(retry);observer.disconnect();document.removeEventListener('visibilitychange',resume);};
 },[messages,approved,reportId]);
 useEffect(()=>{formRef.current?.dispatchEvent(new Event(body.trim()?'bpa:form-unsaved':'bpa:form-saved',{bubbles:true}));},[body,formRef]);
 useEffect(()=>{onBusy(busy);return()=>onBusy(false);},[busy,onBusy]);
 useEffect(()=>{const leave=(e:BeforeUnloadEvent)=>{if(body.trim()||busy){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',leave);return()=>window.removeEventListener('beforeunload',leave);},[body,busy]);
 if(!approved)return <section className="dr-discussion"><h3>گفتگو دربارهٔ گزارش</h3><p className="dr-hint">پس از بررسی مدیر، پاسخ‌گویی دوطرفه همین‌جا فعال می‌شود.</p></section>;
 return <section className="dr-discussion" aria-label="گفتگو دربارهٔ گزارش"><header><h3>گفتگو دربارهٔ گزارش</h3><button type="button" disabled={loading} onClick={()=>void load()}>تازه‌سازی گفتگو</button></header>
  {error&&<p className="dr-notice is-late" role="alert">{error}</p>}
  <div className="dr-thread-messages" ref={list} role="log" aria-label="پاسخ‌های گزارش" aria-live="polite" aria-relevant="additions">
   {cursor&&<button type="button" disabled={loading} onClick={()=>void load(cursor)}>پاسخ‌های قدیمی‌تر</button>}
   {!messages.length&&<p className="dr-hint">{loading?'در حال دریافت پاسخ‌ها…':'هنوز پاسخی ثبت نشده است.'}</p>}
   {messages.map(message=><article key={message.id} data-message-id={message.id} data-peer-message={message.senderUserId!==userId?true:undefined} className={`dr-thread-message ${message.senderUserId===userId?'mine':''}`}><b>{message.isManager?'مدیر':message.senderName}</b><p dir="auto">{message.body}</p><time dateTime={reportInstantIso(message.createdAt)||undefined}><bdi dir="ltr">{messageTime(message.createdAt)}</bdi></time></article>)}
  </div>
  <DraftForm draftId={`daily-report-discussion:${reportId}`} ref={formRef} data-bpa-unsaved={body.trim()?'true':'false'} className="dr-thread-compose" onSubmit={async e=>{e.preventDefault();if(busy||!body.trim())return;setBusy(true);setError('');if(attempt.current?.body!==body)attempt.current={body,id:crypto.randomUUID()};try{const r=await fetch('/api/daily-reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'reply',id:reportId,body,requestId:attempt.current.id})}),d=await r.json();if(!r.ok)throw Error(d.error||'پاسخ ثبت نشد.');setBody('');attempt.current=null;markFormCommitted(formRef.current);markFormSaved(formRef.current);await load(undefined,true);}catch(e){setError(e instanceof Error?e.message:'ارسال پاسخ انجام نشد.');}finally{setBusy(false);}}}>
   <label className="dr-sr-only" htmlFor={'report-reply-'+reportId}>پاسخ به گزارش</label><textarea id={'report-reply-'+reportId} name="reportReply" value={body} maxLength={5000} disabled={busy} onChange={e=>setBody(e.target.value)} placeholder="پاسخ خود را بنویسید…"/><button type="submit" className="dr-primary" disabled={busy||!body.trim()}>{busy?'در حال ارسال…':'ارسال پاسخ'}</button>
  </DraftForm>
 </section>;
}
