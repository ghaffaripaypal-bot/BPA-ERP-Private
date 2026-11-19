import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import {sha256} from './publish-manager-overview-contract.mjs';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fail=code=>{throw Error('MANAGER_EXECUTION_'+code);};
export async function readBoundLock(file,expected){
 const first=await fs.lstat(file);
 if(!first.isFile()||first.isSymbolicLink())fail('LOCK_TYPE');
 const h=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
 try{
  const opened=await h.stat(),bytes=await h.readFile(),last=await fs.lstat(file),record=JSON.parse(bytes);
  if(!opened.isFile()||opened.nlink!==1||last.isSymbolicLink()||first.dev!==opened.dev||first.ino!==opened.ino||first.size!==opened.size||opened.dev!==last.dev||opened.ino!==last.ino||opened.size!==last.size||opened.mtimeMs!==last.mtimeMs||opened.ctimeMs!==last.ctimeMs)fail('LOCK_UNSTABLE');
  if(process.platform!=='win32'&&(opened.uid!==process.getuid()||opened.gid!==process.getgid()||(opened.mode&0o777)!==0o600))fail('LOCK_LOCAL_OWNER_MODE');
  for(const key of ['id','commit','version'])if(record[key]!==expected[key])fail('LOCK_OWNER');
  return {dev:opened.dev,ino:opened.ino,uid:opened.uid,gid:opened.gid,nlink:opened.nlink,size:opened.size,sha256:sha256(bytes),record};
 }finally{await h.close();}
}
export async function releaseBoundLock(file,expected,bound){
 const now=await readBoundLock(file,expected);
 if(!same(now,bound))fail('LOCK_REPLACED');
 await fs.unlink(file);
 try{await fs.lstat(file);fail('LOCK_STILL_PRESENT');}catch(e){if(e.code!=='ENOENT')throw e;}
 return {absent:true};
}
export function assertRuntimePreserved(before,after){
 if(before.schemaSha256!==after.schemaSha256||!same(before.migrations,after.migrations))fail('SCHEMA_OR_MIGRATION_DRIFT');
 if(!same(Object.keys(before.fingerprints).sort(),Object.keys(after.fingerprints).sort()))fail('BUSINESS_DOMAIN_DRIFT');
 const changed=Object.keys(before.fingerprints).filter(n=>!same(before.fingerprints[n],after.fingerprints[n]));
 if(changed.length)fail('CONCURRENT_BUSINESS_CHANGES_REQUIRE_REVIEW');
 return true;
}

// Every external operation is supplied by the bounded production adapter. The
// state machine is shared with independent mocked tests, without credential I/O.
// There is no polling, implicit dispatch retry, SQL finalization or DB restore.
export async function dispatchManagerPublication({intent,id,ops}){
 if(intent.mode!=='publication'||intent.publishable!==true||intent.version!=='0.41.31')fail('PUBLICATION_INTENT_REQUIRED');
 await ops.frozen();
 await ops.preflight({ownedLock:false});
 await ops.once('dispatch-started',{id,retry:false});
 const before=await ops.runtime('baseline');
 const binding=await ops.acquireLocks();
 await ops.once('before-dispatch',{id,runtime:before,binding});
 const upload=await ops.upload();
 if(typeof upload.sourceID!=='string'||!upload.sourceID)fail('UPLOAD_UNCERTAIN_NO_RETRY');
 await ops.once('source-upload',{id,...upload});
 await ops.frozen();
 // Both locks, maintenance and provider identity are read again after upload.
 await ops.preflight({ownedLock:true,binding});
 const immediate=await ops.runtime('baseline');
 if(before.schemaSha256!==immediate.schemaSha256||!same(before.migrations,immediate.migrations))fail('PRE_POST_SCHEMA_DRIFT');
 await ops.once('immediate-pre-dispatch',{id,runtime:immediate,binding});
 await ops.once('dispatch-attempt',{id,sourceID:upload.sourceID,state:'DISPATCH_UNCERTAIN',retry:false});
 const response=await ops.dispatch(upload.sourceID);
 if(typeof response.releaseId!=='string'||!response.releaseId)fail('DISPATCH_UNCERTAIN_NO_RETRY');
 await ops.once('dispatch-result',{id,...response,sourceID:upload.sourceID});
 return {id,...response,verified:false};
}
export async function verifyManagerPublication({intent,id,ops}){
 if(intent.mode!=='publication'||intent.publishable!==true||intent.version!=='0.41.31')fail('PUBLICATION_INTENT_REQUIRED');
 await ops.frozen({requireFreshBackups:false});
 const dispatch=await ops.read('dispatch-result'),attempt=await ops.read('dispatch-attempt');
 if(dispatch.id!==id||attempt.id!==id||dispatch.sourceID!==attempt.sourceID)fail('EXACT_DISPATCH_REQUIRED');
 const state=await ops.exactRelease(dispatch.releaseId);
 if(state.state!=='READY')return {id,releaseId:dispatch.releaseId,state:state.state,verified:false,locksRetained:true};
 const {runtime:before,binding}=await ops.read('immediate-pre-dispatch');
 await ops.ownedLocks(binding);
 const after=await ops.runtime('candidate');
 assertRuntimePreserved(before,after);
 const assets=await ops.assets();
 if(assets.verified!==true)fail('PUBLIC_ASSET_OR_METADATA_EXPOSURE');
 await ops.once('publication-verification',{id,...state,runtime:after,assets,sqlMigrationsInvoked:false,productionDatabaseRestored:false});
 const receipt=await ops.receipt({state,after,assets});
 if(receipt.verified!==true||receipt.id!==id)fail('PRIVATE_RECEIPT_READBACK');
 await ops.once('publication-receipt',{id,...receipt});
 await ops.ownedLocks(binding);
 const released=await ops.releaseLocks(binding);
 if(released.localAbsent!==true||released.remoteAbsent!==true)fail('LOCK_RELEASE_READBACK');
 await ops.once('publication-lock-release',{id,...released});
 return {id,...state,verified:true,receiptSha256:receipt.sha256,locksReleased:true};
}
