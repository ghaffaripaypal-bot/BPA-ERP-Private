const timeoutMessage='زمان انتظار تنظیم اعلان تمام شد؛ دوباره تلاش کنید.';

// Permission, worker activation and subscription can each stall independently.
export function pushWait<T>(promise:PromiseLike<T>,onTimeout?:()=>void):Promise<T>{
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{onTimeout?.();reject(Error(timeoutMessage));},15000);
  Promise.resolve(promise).then(resolve,reject).finally(()=>clearTimeout(timer));
 });
}

export async function requestPushSettings<T>(payload?:unknown):Promise<T>{
 const controller=new AbortController();
 return pushWait((async()=>{
  const response=await fetch('/api/push',{cache:'no-store',signal:controller.signal,...(payload===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})});
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'تنظیم اعلان ذخیره نشد.');
  return data as T;
 })(),()=>controller.abort());
}
