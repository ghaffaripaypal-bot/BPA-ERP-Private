/** Fetch and JSON decoding share one deadline, including transports ignoring abort. */
export async function requestJson(url,{fetcher=fetch,signal,timeoutMs=10000,...options}={}) {
 const controller=new AbortController();let timer,onAbort;
 const cancelled=new Promise((_,reject)=>{
  onAbort=()=>{const error=new Error('درخواست لغو شد.');error.name='AbortError';reject(error);controller.abort();};
  if(signal?.aborted){onAbort();return;}
  signal?.addEventListener('abort',onAbort,{once:true});
  timer=setTimeout(()=>{const error=new Error('دریافت اطلاعات بیش از حد طول کشید؛ دوباره تلاش کنید.');error.name='TimeoutError';reject(error);controller.abort();},timeoutMs);
 });
 try {
  return await Promise.race([cancelled,(async()=>{
   if(controller.signal.aborted){const error=new Error('درخواست لغو شد.');error.name='AbortError';throw error;}
   const response=await fetcher(url,{...options,signal:controller.signal});
   let result;try{result=await response.json();}catch(error){if(response.ok)throw error;}
   if(!response.ok){const error=new Error(result?.error||`دریافت اطلاعات انجام نشد (${response.status}).`);error.status=response.status;throw error;}
   return result;
  })()]);
 } finally {clearTimeout(timer);signal?.removeEventListener('abort',onAbort);}
}
