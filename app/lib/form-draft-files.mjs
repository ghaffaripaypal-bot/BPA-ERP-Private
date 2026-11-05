// Files remain local; restoring a file never dispatches a change or uploads it.
const queues=new Map();
async function transact(key,value,write){
 const db=await new Promise((resolve,reject)=>{const request=indexedDB.open('bpa-form-drafts',1);request.onupgradeneeded=()=>request.result.createObjectStore('files');request.onerror=()=>reject(request.error);request.onsuccess=()=>resolve(request.result);});
 try{return await new Promise((resolve,reject)=>{const tx=db.transaction('files',write?'readwrite':'readonly'),store=tx.objectStore('files');const request=write?(value===null?store.delete(key):store.put(value,key)):store.get(key);let result;request.onsuccess=()=>{result=request.result;};tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}finally{db.close();}
}
export function readDraftFiles(key){return (queues.get(key)||Promise.resolve()).then(()=>transact(key,null,false));}
export function writeDraftFiles(key,files){const next=(queues.get(key)||Promise.resolve()).catch(()=>{}).then(()=>transact(key,files,true));queues.set(key,next);return next;}
export function clearDraftFiles(key){return writeDraftFiles(key,null);}
