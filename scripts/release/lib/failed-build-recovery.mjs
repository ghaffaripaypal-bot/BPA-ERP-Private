/* eslint-disable @typescript-eslint/no-require-imports -- live lock inspection is serialized to the release host */
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {git, hash, releaseMessage} from './identity.mjs';
import {gatePathAllowed} from './gate-receipt.mjs';
import {assert, remoteCall, same} from './io.mjs';

export function normalPublicationBaseline(context) {
  const {latest,currentRelease,allRecentTerminal}=context.provider;
  assert(allRecentTerminal && latest.state==='READY' && latest.id===currentRelease,'BASELINE_RELEASE_CHANGED');
  return latest;
}

export function exactFailedBuild(context,direct,failed,baseline) {
  const {latest,currentRelease,allRecentTerminal}=context.provider;
  const [failedRow,live]=context.history.releases;
  assert(allRecentTerminal && currentRelease===baseline.release && context.history.currentRelease===baseline.release
    && live?._id===baseline.release && live.tag===baseline.tag && live.state==='READY' && live.message===baseline.message
    && /^[a-f0-9]{24}$/.test(failed.releaseId) && latest.id===failed.releaseId && latest.tag===failed.tag
    && latest.state==='FAILED' && latest.message===releaseMessage(failed.version,failed.commit)
    && failedRow?._id===latest.id && failedRow.tag===latest.tag && failedRow.state==='FAILED'
    && failedRow.message===latest.message && failedRow.type==='DEPLOY' && failedRow.finishedAt===null
    && direct?._id===latest.id && direct.state==='FAILED' && direct.type==='DEPLOY'
    && direct.createdAt===failedRow.createdAt && Number.isFinite(Date.parse(direct.createdAt)),
  'EXACT_FAILED_BUILD_REQUIRED');
  return live;
}

export async function parkOriginalPublicationLock({source,destination,identity,inspect=false},files,flags,digest) {
  async function check(file) {
    let handle;
    try { handle=await files.open(file,flags.O_RDONLY|flags.O_NOFOLLOW); }
    catch(error) { if(error.code==='ENOENT') return null; throw error; }
    try {
      const stat=await handle.stat(), name=await files.lstat(file);
      if(!stat.isFile() || name.isSymbolicLink() || name.dev!==stat.dev || name.ino!==stat.ino
        || stat.dev!==identity.dev || stat.ino!==identity.ino || stat.uid!==identity.uid
        || (stat.mode&0o077)!==0 || digest(await handle.readFile())!==identity.sha256)
        throw Error('PUBLICATION_LOCK_IDENTITY_CHANGED');
      return {dev:stat.dev,ino:stat.ino,uid:stat.uid,sha256:identity.sha256};
    } finally { await handle.close(); }
  }
  const parked=await check(destination);
  if(inspect) {
    if(!parked) throw Error('RETIRED_PUBLICATION_LOCK_REQUIRED');
    return parked;
  }
  const original=await check(source);
  if(!original && !parked) throw Error('ORIGINAL_PUBLICATION_LOCK_REQUIRED');
  if(!parked) await files.link(source,destination);
  const preserved=await check(destination);
  if(!preserved) throw Error('RETIRED_PUBLICATION_LOCK_REQUIRED');
  if(await check(source)) await files.unlink(source);
  return preserved;
}

export async function failedBuildProviderBaseline(context,failed,baseline) {
  assert(/^[a-f0-9]{24}$/.test(failed.releaseId),'FAILED_BUILD_RELEASE_ID_REQUIRED');
  const response=await context.api('/v1/releases/'+failed.releaseId);
  return exactFailedBuild(context,response.release??response,failed,baseline);
}

const remotePark=async function({id,sha256,phase,knownIdentity},park) {
  const fs=require('node:fs/promises'),flags=require('node:fs').constants;
  const hash=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  if(!/^[a-f0-9]{64}$/.test(id)||!/^[a-f0-9]{64}$/.test(sha256)) throw Error('FAILED_BUILD_LOCK_INVALID');
  const root='/app/data/maintenance';
  if(await fs.realpath(root)!==root) throw Error('PUBLICATION_LOCK_PARENT_INVALID');
  const source=root+'/code-only-publication.lock',folder=root+'/retired-failed-build-'+id;
  const destination=folder+'/original-publication.lock';
  if(phase==='probe') {
    const handle=await fs.open(source,flags.O_RDONLY|flags.O_NOFOLLOW);
    try {
      const stat=await handle.stat(),entry=await fs.lstat(source);
      if(!stat.isFile() || entry.isSymbolicLink() || stat.dev!==entry.dev || stat.ino!==entry.ino
        || stat.uid!==1000 || stat.nlink!==1 || (stat.mode&0o077)!==0 || hash(await handle.readFile())!==sha256)
        throw Error('PUBLICATION_LOCK_IDENTITY_CHANGED');
      return {ok:true,identity:{dev:stat.dev,ino:stat.ino,uid:1000,sha256}};
    } finally { await handle.close(); }
  }
  if(!knownIdentity || knownIdentity.uid!==1000 || knownIdentity.sha256!==sha256
    || !Number.isSafeInteger(knownIdentity.dev) || !Number.isSafeInteger(knownIdentity.ino))
    throw Error('FAILED_BUILD_LOCK_INVALID');
  if(phase==='park') {
    if(process.getuid()===0) { process.setgroups([]);process.setgid(1000);process.setuid(1000); }
    if(process.getuid()!==1000) throw Error('RUNTIME_LOCK_OWNER_REQUIRED');
    try { await fs.mkdir(folder,{mode:0o700}); }
    catch(error) { if(error.code!=='EEXIST') throw error; }
  } else if(phase!=='verify') throw Error('UNKNOWN_LOCK_RETIREMENT_PHASE');
  const stat=await fs.lstat(folder);
  if(!stat.isDirectory() || stat.isSymbolicLink() || stat.uid!==1000 || (stat.mode&0o077)!==0 || await fs.realpath(folder)!==folder)
    throw Error('PUBLICATION_LOCK_ARCHIVE_INVALID');
  const identity=await park({source,destination,identity:knownIdentity,inspect:phase==='verify'},fs,flags,hash);
  return {ok:true,identity};
};

export async function inspectOrParkFailedBuildLock(context,phase,lock,knownIdentity) {
  const result=await context.remote(remoteCall(remotePark,{id:lock.intentId,sha256:lock.sha256,phase,knownIdentity},','+parkOriginalPublicationLock.toString()));
  assert(result?.ok===true && result.identity?.sha256===lock.sha256
    && (phase==='probe' || same(result.identity,knownIdentity)),result?.code||'FAILED_BUILD_REMOTE_LOCK_UNPROVEN');
  return result.identity;
}

async function privateReceipt(file) {
  const absolute=path.resolve(file);
  assert(absolute===file && await fs.realpath(file)===file,'FAILED_BUILD_RECEIPT_PATH_INVALID');
  const handle=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW);
  try {
    const stat=await handle.stat();
    assert(stat.isFile() && stat.uid===process.getuid?.() && (stat.mode&0o077)===0,'FAILED_BUILD_RECEIPT_NOT_PRIVATE');
    return await handle.readFile();
  } finally { await handle.close(); }
}

export async function publicationBaseline(context,candidate,expectedRecovery) {
  const file=process.env.BPA_RELEASE_FAILED_BUILD_RECEIPT;
  if(!file) {
    assert(expectedRecovery===undefined || expectedRecovery===null,'FAILED_BUILD_RECEIPT_REQUIRED');
    return {latest:normalPublicationBaseline(context),recovery:null};
  }
  assert(expectedRecovery!==null,'FAILED_BUILD_RECOVERY_NOT_FROZEN');
  const bytes=await privateReceipt(file),receipt=JSON.parse(bytes),recovery={sha256:hash(bytes)};
  const {baseline,failed,lock}=receipt;
  assert(receipt.state==='FAILED_BUILD_RETIRED' && /^[a-f0-9]{64}$/.test(lock?.intentId)
    && /^[a-f0-9]{64}$/.test(lock.sha256) && receipt.app===candidate.app
    && receipt.providerConfig===context.provider.configFingerprint && receipt.providerEnvironment===context.provider.envFingerprint
    && candidate.version===failed?.version && candidate.commit!==failed.commit
    && /^[a-f0-9]{40}$/.test(failed.commit) && (expectedRecovery===undefined||same(expectedRecovery,recovery)), 'FAILED_BUILD_RETIREMENT_RECEIPT_INVALID');
  git(candidate.repo,'merge-base','--is-ancestor',failed.commit,candidate.commit);
  const changed=git(candidate.repo,'diff','--name-only','--no-renames',failed.commit,candidate.commit).split(/\r?\n/).filter(Boolean);
  assert(changed.length>0 && changed.every(gatePathAllowed),'FAILED_BUILD_RECOVERY_SOURCE_CHANGED');
  const parked=await privateReceipt(path.join(path.dirname(file),'original-publication.lock'));
  assert(hash(parked)===lock.sha256,'FAILED_BUILD_LOCAL_LOCK_ARCHIVE_CHANGED');
  const [row]=await Promise.all([
    failedBuildProviderBaseline(context,failed,baseline),
    inspectOrParkFailedBuildLock(context,'verify',lock,lock.remote),
  ]);
  return {latest:{id:row._id,tag:row.tag,state:row.state,message:row.message},recovery};
}
