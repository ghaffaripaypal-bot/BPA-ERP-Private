// Called only after the target body/DOM timestamp has been captured.
export async function drainInitialRequests(page,pending,{timeoutMs=15000}={}){
 let timer;
 try{
  await Promise.race([
   (async()=>{await page.waitForLoadState('networkidle',{timeout:timeoutMs});await Promise.all(pending);})(),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('REPORT_API_DRAIN_TIMEOUT')),timeoutMs);}),
  ]);
 }finally{clearTimeout(timer);}
}
