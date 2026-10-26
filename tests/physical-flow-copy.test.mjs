import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,writeFileSync} from 'node:fs';
import {runPhysicalFlowCopy,protectedBackupRelativePath,protectedBackupSha256} from './fixtures/physical-flow-copy.mjs';

const available=existsSync(new URL('../'+protectedBackupRelativePath,import.meta.url));
test('2026-10-26 private .73 copy: bounded physical mechanics, real roles, replay and preserved owner-data blockers', {skip:!available}, async()=>{
  const {proof:p,run}=await runPhysicalFlowCopy();
  assert.equal(p.sourceSha256,protectedBackupSha256);
  assert.equal(p.sourceAfterSha256,protectedBackupSha256);
  assert.equal(p.coreMasterUnchanged,true);
  assert.equal(p.integrity,'ok');
  assert.equal(p.realAuthHelpers,true);
  const saved=p.modules.filter(m=>m.result.status===201);
  assert.equal(saved.length,19);
  for(const m of saved){assert.equal(m.wrongRole,403);assert.equal(m.replay,'replayed');assert.equal(m.output.current_qty,1);}
  const failures=p.modules.filter(m=>m.result.status!==201);
  assert.equal(failures.length,4);
  for(const identity of ['فنر کف کوتاه','سیلیکون کانولا','تایوک 10','اندیکاتور'])assert.ok(failures.some(m=>m.result.body.error.includes(identity)));
  for(const m of failures)assert.equal(m.noStockChangeOnFailure,true);
  assert.equal(p.clipsActualOutput.status,201);
  assert.equal(p.clipsActualDaneshReceipt.status,201);
  assert.equal(p.clipsActualReleaseSyntheticQcPrecondition,true);
  for(const d of p.downstream){assert.equal(d.stalePendingReceipt.status,400);assert.equal(d.rejectedReceipt.status,400);assert.equal(d.wrongReceiver.status,403);assert.equal(d.receipt.status,201);assert.equal(d.receiptReplay.replay,'replayed');}
  for(const code of ['BPD-10','HMC-M'])assert.ok(p.downstream.find(d=>d.product===code).packagingIdentityBlocker);
  const stapler=p.downstream.find(d=>d.product==='STP-60P');
  assert.match(stapler.fixture,/NOT upstream completion or real QC/);
  assert.equal(stapler.packaging.status,201);
  assert.equal(stapler.finishedReceipt.status,200);
  assert.equal(stapler.sterile.status,201);
  assert.equal(stapler.sterileReplay.replay,'replayed');
  writeFileSync(new URL('../output/physical-flow-02274/copy/manifest.json',import.meta.url),JSON.stringify({run,sourceSha256:protectedBackupSha256,sourceUnchanged:true,coreMasterUnchanged:true,successfulOperationalModules:19,knownBlockedModules:4,realAuthHelpers:true,fullChainAccepted:false,realQcAccepted:false,scope:'Synthetic copy-only stock and approved-status preconditions. No source/BOM edits. Existing owner-data blockers preserved.'},null,2));
});
