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
  assert.deepEqual(p.originalMasterRowsUnchanged,{products:true,inventory_catalog:true,bom_revisions:true,bom_lines:true,assembly_flow_entities:true,assembly_flow_inputs:true});
  assert.deepEqual(p.syntheticCatalogPreconditions,[['BPD-10','تروکار 10 دوقلو'],['HMC-M','هموکلیپس Medium'],['STP-60P','استپلر 60P']].map(([code,name])=>({id:'SYNTHETIC-COPY-CATALOG-'+code,code:'SYNTHETIC-COPY-ONLY-'+code,name,unit:'عدد',copyOnly:true,actualFactoryMapping:false})));
  assert.deepEqual(p.catalogAdditionIds,['SYNTHETIC-COPY-CATALOG-BPD-10','SYNTHETIC-COPY-CATALOG-HMC-M','SYNTHETIC-COPY-CATALOG-STP-60P']);
  assert.deepEqual(p.copyOnlyCustodyPrecondition,{authorization:'bpa_erp-apk.4.9.2',migration:'0105',warehouseId:'WHS-WH-PACK',changedColumns:['keeper_user_id','keeper_name'],originalKeeper:'usr-ghavamzadeh',copyKeeper:'usr-danesh',allOtherWarehouseCellsUnchanged:true});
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
  for(const d of p.downstream){assert.equal(d.pendingQcStatus,'pending_qc');assert.equal(d.rejectedReceipt.status,201);assert.equal(d.rejectedQcStatus,'qc_rejected');assert.equal(d.rejectedReceiptReplay.replay,'replayed');assert.deepEqual(d.invalidDocumentReceipts.map(x=>x.status),['cancelled','voided','unknown-document']);for(const x of d.invalidDocumentReceipts){assert.equal(x.result.status,400);assert.equal(x.noStockChange,true);}assert.equal(d.invalidIdentityReceipt.status,409);assert.equal(d.wrongReceiver.status,403);assert.equal(d.receipt.status,201);assert.equal(d.receiptReplay.replay,'replayed');}
  for(const code of ['BPD-10','HMC-M'])assert.ok(p.downstream.find(d=>d.product===code).packagingIdentityBlocker);
  const stapler=p.downstream.find(d=>d.product==='STP-60P');
  assert.match(stapler.fixture,/NOT upstream completion or real QC/);
  assert.equal(stapler.staleForm.status,409);
  assert.equal(stapler.packaging.status,409);
  assert.equal(stapler.packaging.body.error,'ردیف واقعی کارتن در BOM این محصول مشخص نیست؛ مرجع محصول را پیش از مصرف تکمیل کنید.');
  assert.equal(stapler.blockedPackagingReplay.status,409);
  assert.equal(stapler.blockedPackagingNoStockOrLedgerChange,true);
  assert.match(stapler.fullChainUnavailable,/Historical BOM has no real carton row/);
  for(const stage of ['finishedReceipt','sterile','sterileReplay'])assert.equal(stapler[stage],undefined);
  writeFileSync(new URL('../output/physical-flow-02274/copy/manifest.json',import.meta.url),JSON.stringify({run,sourceSha256:protectedBackupSha256,sourceUnchanged:true,coreMasterUnchanged:true,successfulOperationalModules:19,knownBlockedModules:4,realAuthHelpers:true,fullChainAccepted:false,realQcAccepted:false,scope:'Synthetic clone-only catalog/stock/QC scenarios; owner-authorized0105custody; source and originalBOM unchanged. QC informational per bpa_erp-apk.13.1. Historical carton BOM prevents full chain.'},null,2));
});
