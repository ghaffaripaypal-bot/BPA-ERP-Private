export const IDLE_SESSION_MS=3*60*60*1000;
export function idleExpired(lastActivity,now=Date.now()){return !Number.isFinite(lastActivity)||now-lastActivity>=IDLE_SESSION_MS;}
// Only trusted input counts. Background fetch, notification polls and visibility
// events cannot prolong a session; all tabs for the account share the clock.
export function watchIdleSession({userId,onExpired,documentTarget=document,storage=localStorage,fetcher=fetch,now=()=>Date.now(),schedule=setInterval,cancel=clearInterval}){
 const key='bpa:last-activity:'+userId;
 let last=now();
 const read=()=>{try{const value=storage.getItem(key);return value?Number(value):last;}catch{return last;}};
 last=read();let sent=0,stopped=false,pending=false;
 const write=stamp=>{last=stamp;try{storage.setItem(key,String(stamp));}catch{ /* best-effort: failure is intentionally ignored */ }};
 const expire=()=>{if(stopped)return;stopped=true;onExpired();};
 const sync=async()=>{
  if(stopped)return;
  const stamp=now(),shared=read();last=Math.max(last,shared);
  if(idleExpired(last,stamp)){expire();return;}
  if(pending||last<=sent)return;
  const reportedActivity=last;
  pending=true;
  try{const r=await fetcher('/api/auth/activity',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(r.status===401)expire();else if(r.ok)sent=reportedActivity;}catch{/* Offline time is still inactivity time. */}finally{pending=false;}
 };
 const activity=event=>{if(!event.isTrusted||stopped)return;const stamp=now();if(idleExpired(Math.max(last,read()),stamp)){expire();return;}write(stamp);if(stamp-sent>=30000)void sync();};
 const events=['pointerdown','pointermove','keydown','wheel','touchstart'];
 for(const event of events)documentTarget.addEventListener(event,activity,{passive:true});
 documentTarget.addEventListener('visibilitychange',sync);
 // Opening a still-valid session is activity; an already-expired tab cannot revive it.
 if(idleExpired(last,now()))expire();else{write(now());void sync();}
 const timer=schedule(()=>void sync(),15000);
 return ()=>{stopped=true;cancel(timer);documentTarget.removeEventListener('visibilitychange',sync);for(const event of events)documentTarget.removeEventListener(event,activity);};
}
