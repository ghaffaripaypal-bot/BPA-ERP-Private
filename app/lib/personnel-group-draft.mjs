// One read/write transaction serializes the pending group draft across tabs.
// Only account-keyed opaque IDs and the canonical payload digest are persisted.
async function editGroupDraft(owner,edit){
 if(!owner)throw Error('حساب ثبت گروهی در دسترس نیست.');
 const db=await new Promise((resolve,reject)=>{
  const request=indexedDB.open('bpa-personnel-group-draft',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('drafts');
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
 });
 try{
  return await new Promise((resolve,reject)=>{
   const transaction=db.transaction('drafts','readwrite'),store=transaction.objectStore('drafts');
   const read=store.get(owner);
   let result;
   read.onsuccess=()=>{
    const before=read.result??{id:crypto.randomUUID(),attempt:null};
    result=edit(before);
    if(!read.result||result.draft!==before)store.put(result.draft,owner);
   };
   transaction.oncomplete=()=>resolve(result);
   transaction.onabort=()=>reject(transaction.error);
   transaction.onerror=()=>reject(transaction.error);
  });
 }finally{db.close();}
}

export async function getPersonnelGroupDraft(owner){
 return (await editGroupDraft(owner,draft=>({draft}))).draft;
}

export function claimPersonnelGroupDraft(owner,id,hash){
 return editGroupDraft(owner,draft=>{
  if(draft.id!==id)return {draft,error:'این پیش‌نویس در تب دیگری ثبت شده است. برای کارکرد جدید پیش‌نویس را پاک کنید.'};
  if(draft.attempt&&draft.attempt.hash!==hash)return {draft,error:'افراد، ساعت یا شرح نسبت به ثبت قبلی تغییر کرده است. ابتدا نتیجهٔ ثبت گروهی قبلی را بررسی کنید.'};
  const claimId=crypto.randomUUID(),attempt=draft.attempt??{key:crypto.randomUUID(),hash,claims:[]};
  return {draft:{id,attempt:{...attempt,claims:[...attempt.claims,claimId]}},claimId};
 });
}

export async function finishPersonnelGroupDraft(owner,id,key,rejectedClaimId){
 const result=await editGroupDraft(owner,draft=>{
  if(draft.id!==id||draft.attempt?.key!==key)return {draft};
  if(!rejectedClaimId)return {draft:{id:crypto.randomUUID(),attempt:null}};
  if(!draft.attempt.claims.includes(rejectedClaimId))return {draft};
  const claims=draft.attempt.claims.filter(claim=>claim!==rejectedClaimId);
  return {draft:{id,attempt:claims.length?{...draft.attempt,claims}:null}};
 });
 return result.draft;
}
