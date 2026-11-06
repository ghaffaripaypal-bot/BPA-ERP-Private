/** A component-local, single-use prefetch buffer. No account-global cache. */
export function createReportTabLoader() {
 let owner='',epoch=0;const cache=new Map(),pending=new Map();
 const clear=()=>{epoch++;cache.clear();for(const controller of pending.values())controller.abort();pending.clear();};
 const scope=value=>{if(owner!==value){clear();owner=value;}};
 return {
  clear,
  async load(ownerKey,url,request){scope(ownerKey);const entry=cache.get(url);cache.delete(url);if(entry&&Date.now()-entry.at<30000)return entry.value;return request();},
  async prefetch(ownerKey,url,request){scope(ownerKey);if(cache.has(url)||pending.has(url))return;const token=epoch,controller=new AbortController();pending.set(url,controller);
   try{const value=await request(controller.signal);if(epoch===token)cache.set(url,{value,at:Date.now()});}catch{/* Prefetch never changes the current tab's error or loading state. */}finally{if(epoch===token)pending.delete(url);}
  },
 };
}
