import {operationFetch} from './operation-request.mjs';
export const INJECTION_SAVE_TIMEOUT_MS=20000;
export function deadlineFetch(fetcher=fetch,timeoutMs=INJECTION_SAVE_TIMEOUT_MS,message='پاسخ ثبت در ۲۰ ثانیه دریافت نشد؛ ممکن است ثبت انجام شده باشد. نتیجهٔ ثبت قبلی را بررسی کنید یا همین ثبت را دوباره تلاش کنید.'){
 return async (url,init={})=>{
  const controller=new AbortController();let timer;
  const abort=()=>controller.abort();init.signal?.addEventListener('abort',abort,{once:true});
  if(init.signal?.aborted)controller.abort();
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error(message));},timeoutMs);});
  try{return await Promise.race([Promise.resolve().then(()=>fetcher(url,{...init,signal:controller.signal})).then(async response=>new Response(await response.text(),{status:response.status,statusText:response.statusText,headers:response.headers})),timeout]);}
  catch(error){if(controller.signal.aborted&&!init.signal?.aborted)throw Error(message);throw error;}
  finally{clearTimeout(timer);init.signal?.removeEventListener('abort',abort);}
 };
}
export const injectionOperationFetch=Object.assign(
 (url,init,userId)=>operationFetch(url,init,userId,deadlineFetch()),
 {subscribe:operationFetch.subscribe,getPending:operationFetch.getPending,
 resolvePending:(url,userId,cancel,fetcher,storage,action)=>operationFetch.resolvePending(url,userId,cancel,deadlineFetch(fetcher),storage,action)});
