import fs from 'node:fs/promises';
import path from 'node:path';
const errorCode=error=>['QUOTA_EXHAUSTED','QUOTA_UNKNOWN','ONLINE_PUBLICATION_UNAVAILABLE','ROLLBACK_CAPACITY_UNAVAILABLE'].includes(error?.message)?error.message:'PREUPLOAD_FAILED';
export async function assertNoPublicationHalt(checkpoint){try{const s=JSON.parse(await fs.readFile(checkpoint,'utf8'));if(s.halted)throw Error('PUBLICATION_HALTED: explicit reviewed acknowledgement required');}catch(e){if(e.code!=='ENOENT')throw e;}}
// This phase deliberately has no enable/restart/deploy callback. The healthy
// instance continues serving; before-send failure never needs to disable it.
export async function safePublicationPreflight({checkpoint,inspectHealthy,checkQuota,prepare}){
 await assertNoPublicationHalt(checkpoint);
 const before=await inspectHealthy();if(before?.verified!==true)throw Error('HEALTHY_RUNTIME_UNPROVEN');
 try{const quota=await checkQuota();await prepare();return{quota,before,siteInterrupted:false};}
 catch(error){let retained=false;try{const after=await inspectHealthy();retained=after?.verified===true&&JSON.stringify(after)===JSON.stringify(before);}catch{ /* best-effort: failure is intentionally ignored */ }
  const state={halted:true,code:errorCode(error),version:before.version,commit:before.commit,previousRetained:retained,siteInterrupted:false,at:new Date().toISOString()};
  await fs.mkdir(path.dirname(checkpoint),{recursive:true});const temp=checkpoint+'.tmp';await fs.writeFile(temp,JSON.stringify(state,null,2),{mode:0o600});await fs.rename(temp,checkpoint);
  throw Error((retained?state.code:'HEALTHY_RUNTIME_UNPROVEN')+': PUBLICATION_HALTED; previous runtime was not modified');
 }
}
