// Tab-local display metadata only. Never used for session validity or business dates.
const finite=Number.isFinite;
const httpDate=/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/;
export function createDisplayClock({monotonicNow=()=>performance.now(),wallNow=()=>Date.now(),maxRttMs=5000,maxAgeMs=300000}={}){
 let anchor=null,sequence=0,epoch=0,acceptedSequence=0,reason=null,lastMono=monotonicNow(),lastWall=wallNow();
 const markUncertain=value=>{reason=value;epoch++;};
 function checkContinuity(mono,wall){
  let continuous=true;
  if(!finite(mono)||mono<lastMono){markUncertain('monotonic-discontinuity');continuous=false;}
  else if(!finite(wall)||Math.abs((wall-lastWall)-(mono-lastMono))>2000){markUncertain('device-clock-or-sleep');continuous=false;}
  lastMono=mono;lastWall=wall;
  return continuous;
 }
 function read(){
  const mono=monotonicNow(),wall=wallNow();
  checkContinuity(mono,wall);
  if(!anchor)return {epochMs:wall,status:'device',source:'device',sampledAtUtc:null,sampleAgeMs:null,uncertaintyMs:null,reason:reason||'unsynchronized'};
  const age=mono-anchor.endMono;
  const usable=finite(age)&&age>=0;
  const stale=!!reason||!usable||age>=maxAgeMs;
  return {epochMs:anchor.serverAtReceiveMs+(usable?age:0),status:stale?'stale':'fresh',source:'http-date',sampledAtUtc:new Date(anchor.serverAtReceiveMs).toISOString(),sampleAgeMs:usable?age:null,uncertaintyMs:stale?null:anchor.uncertaintyMs,reason:reason||(!usable?'monotonic-discontinuity':stale?'expired':null)};
 }
 return {
  read,
  beginSample:()=>({startMono:monotonicNow(),sequence:++sequence,epoch}),
  finishSample:sample=>({...sample,endMono:monotonicNow()}),
  observe(sample){
   if(!sample)return false;
   const {date,cacheControl,age,cacheStatus,startMono,endMono}=sample,now=monotonicNow();
   // A deferred JSON commit can run before the first post-sleep tick.
   // Detect and invalidate its old epoch before a successful sample clears the baseline.
   if(!checkContinuity(now,wallNow()))return false;
   const rtt=endMono-startMono,elapsed=now-endMono;
   if(sample.epoch!==epoch||!Number.isSafeInteger(sample.sequence)||sample.sequence<=acceptedSequence||sample.sequence>sequence||!finite(startMono)||!finite(endMono)||!finite(now)||!finite(rtt)||rtt<0||rtt>maxRttMs||elapsed<0||elapsed>=maxAgeMs||now<lastMono)return false;
   if(typeof date!=='string'||!httpDate.test(date))return false;
   const instant=Date.parse(date);
   if(!finite(instant)||new Date(instant).toUTCString()!==date)return false;
   if(!/(?:^|,)\s*no-store\s*(?:,|$)/i.test(cacheControl||'')||(age!=null&&age!=='0')||/(?:^|[^a-z])hit(?:[^a-z]|$)/i.test(cacheStatus||''))return false;
   anchor={serverAtReceiveMs:instant+500+rtt/2,endMono,uncertaintyMs:500+rtt/2};
   acceptedSequence=sample.sequence;reason=null;
   return true;
  },
  markUncertain,
  reset(){anchor=null;reason=null;epoch++;acceptedSequence=sequence;lastMono=monotonicNow();lastWall=wallNow();},
 };
}

// Observe the raw header boundary inside deadlineFetch, preserving the exact Response.
export function observeDisplayFetch(fetcher,clock,{origin,allowPath,allowUnauthorized=false,onSample}={}){
 return async(input,init)=>{
  let context=null;
  try{
   const request=input instanceof Request?input:null;
   const url=new URL(request?.url||String(input),origin);
   const method=String(init?.method||request?.method||'GET').toUpperCase();
   const signal=init?.signal||request?.signal;
   if(url.origin===origin&&allowPath(url.pathname)&&method==='GET'&&(init?.cache||request?.cache)==='no-store'&&!signal?.aborted)context={url,signal,sample:clock.beginSample()};
  }catch{/* Display observation cannot change fetch behavior. */}
  const response=await fetcher(input,init);
  if(context)try{
   const sample=clock.finishSample(context.sample);
   const finalUrl=new URL(response.url);
   const contentType=response.headers.get('content-type')||'';
   if(!context.signal?.aborted&&!response.redirected&&finalUrl.origin===origin&&allowPath(finalUrl.pathname)&&((response.status>=200&&response.status<300)||(allowUnauthorized&&context.url.pathname==='/api/auth/me'&&response.status===401))&&/^application\/(?:json|[\w.+-]+\+json)(?:;|$)/i.test(contentType)){
    Object.assign(sample,{date:response.headers.get('date'),cacheControl:response.headers.get('cache-control'),age:response.headers.get('age'),cacheStatus:['x-cache','cf-cache-status','cache-status'].map(name=>response.headers.get(name)||'').join(',')});
    if(onSample)onSample(sample);else clock.observe(sample);
   }
  }catch{/* A missing/invalid metadata header cannot fail the original request. */}
  return response;
 };
}

export function bindDisplayClockLifecycle(clock,{window:target,document:doc}){
 let wasHidden=doc.visibilityState==='hidden';
 const visibility=()=>{const hidden=doc.visibilityState==='hidden';if(hidden||wasHidden)clock.markUncertain(hidden?'hidden':'visible');wasHidden=hidden;};
 const pageshow=event=>{if(event.persisted)clock.markUncertain('bfcache');};
 const offline=()=>clock.markUncertain('offline'),online=()=>clock.markUncertain('online');
 doc.addEventListener('visibilitychange',visibility);target.addEventListener('pageshow',pageshow);target.addEventListener('offline',offline);target.addEventListener('online',online);
 return ()=>{doc.removeEventListener('visibilitychange',visibility);target.removeEventListener('pageshow',pageshow);target.removeEventListener('offline',offline);target.removeEventListener('online',online);};
}

export function displayClockLabel(reading){
 return reading.status==='fresh'?'همگام با پاسخ سرور':reading.status==='stale'?'همگامی قدیمی':'ساعت دستگاه؛ همگام نشده';
}
