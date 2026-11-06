const cache=new Map();
const ttl=30000;
export function readWorkbenchCache(owner,key,now=Date.now()){
 const entry=cache.get(owner+'\n'+key);if(!entry)return null;
 if(now-entry.at>=ttl||now<entry.at){cache.delete(owner+'\n'+key);return null;}return entry.value;
}
export function writeWorkbenchCache(owner,key,value,now=Date.now()){
 cache.set(owner+'\n'+key,{at:now,value});while(cache.size>12)cache.delete(cache.keys().next().value);
}
export function clearWorkbenchCache(){cache.clear();}
