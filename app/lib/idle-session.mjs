export const SESSION_ACTIVITY_INTERVAL_MS=5*60*1000;

// The server owns validity. Passive ticks, network failure and idle time do not
// sign the browser out. Opening a tab or trusted input can renew a valid cookie.
export function watchSessionActivity({userId,onExpired,documentTarget=document,fetcher=fetch,now=()=>Date.now(),schedule=setInterval,cancel=clearInterval}){
 let needsRenewal=true,stopped=false,pending=false,nextAttempt=0;
 const sync=async()=>{
  const stamp=now();
  if(stopped||pending||!needsRenewal||stamp<nextAttempt)return;
  needsRenewal=false;
  pending=true;
  nextAttempt=stamp+SESSION_ACTIVITY_INTERVAL_MS;
  try{
   const response=await fetcher('/api/auth/activity',{
    method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId}),
   });
   if(stopped)return;
   if(response.status===401){stopped=true;onExpired();}
   else if(!response.ok)needsRenewal=true;
  }catch{needsRenewal=true;}
  finally{pending=false;}
 };
 const activity=event=>{if(event.isTrusted){needsRenewal=true;void sync();}};
 const visible=()=>{if(documentTarget.visibilityState==='visible'){needsRenewal=true;void sync();}};
 const events=['pointerdown','keydown','wheel','touchstart'];
 for(const event of events)documentTarget.addEventListener(event,activity,{passive:true});
 documentTarget.addEventListener('visibilitychange',visible);
 void sync();
 const timer=schedule(()=>void sync(),15000);
 return ()=>{stopped=true;cancel(timer);documentTarget.removeEventListener('visibilitychange',visible);for(const event of events)documentTarget.removeEventListener(event,activity);};
}
