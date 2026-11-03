import test from 'node:test';
import assert from 'node:assert/strict';
const planner=await import('../scripts/lib/purchase-legacy-migration-plan.mjs').catch(()=>({}));
const options={migrationId:'pur08-reviewed-once',cutoff:'2026-11-03T06:00:00.000Z'};
const request=(patch={})=>({id:'P',request_no:'PR-OLD',status:'purchased',items:'[{"itemName":"old count","quantity":0.001,"unit":"عدد","custom":{"untouched":true}}]',receipt_tracking_version:0,received_at:'',created_at:'2026-10-01 09:00:00',warehouse_id:'W',...patch});
const snapshot=(r=request())=>({requests:[r],receipts:[],receiptLines:[],movements:[],catalog:[],claims:[],coverage:[],sources:[],history:[]});
const approved=(requestId='P',index=0,from=.001,to=1)=>({...options,roundingApprovals:[{requestId,index,from,to}]});
function plan(s,o=options){assert.equal(typeof planner.planPurchaseLegacyMigration,'function');return planner.planPurchaseLegacyMigration(s,o);}
function receiptFixture(status='purchased'){
 const s=snapshot(request({status,items:'[{"lineId":"L","catalogItemId":"C","itemCode":"EC","itemName":"count","quantity":2,"unit":"عدد","warehouseId":"W"}]'}));
 s.catalog=[{id:'C',base_unit:'عدد'}];
 for(const [i,quantity,at] of [[1,.5,'2026-10-02 09:00:00'],[2,1.5,'2026-10-03 09:00:00']]){
  const header={id:'R'+i,request_id:'P',receipt_no:'RC'+i,operation_key:'K'+i,received_by_user_id:'RECEIVER',received_by_name:'old receiver',received_at:at,movement_date:'1405/07/10'};
  const line={id:'RL'+i,receipt_id:header.id,request_id:'P',request_line_id:'L',catalog_item_id:'C',item_code:'EC',item_name:'count',unit:'عدد',warehouse_id:'W',supplier_name:'S',lot_number:'LOT',quantity,quantity_text:String(quantity),inventory_item_id:'ITEM',movement_id:'M'+i};
  s.receipts.push(header);s.receiptLines.push(line);s.movements.push({id:line.movement_id,movement_type:'in',warehouse_id:'W',item_id:'ITEM',item_name:'count',unit:'عدد',quantity,supplier:'S',lot_number:'LOT',reference_no:'PR-OLD',movement_date:header.movement_date,created_by_user_id:'RECEIVER'});
 }
 return s;
}

test('explicit exact approval rounds only one count token and preserves every other raw byte and field',()=>{
 const raw='[ { "itemName":"old", "quantity" : 20.833333, "unit":"عدد", "unknown":9007199254740993, "nested":{"quantity":0.25,"raw":"\\\"quantity\\\":0.1"}}, {"itemName":"weight","quantity":0.1234567,"unit":"kg"} ]';
 const s=snapshot(request({items:raw})),before=JSON.stringify(s),result=plan(s,approved('P',0,20.833333,21));
 assert.equal(result.changes.length,1);assert.equal(result.changes[0].after.items,raw.replace('20.833333','21'));
 assert.deepEqual(result.changes[0].roundings,[{index:0,from:20.833333,to:21}]);assert.deepEqual(result.changes[0].receiptIds,[]);
 assert.deepEqual(result.changes[0].before,{items:raw,status:'purchased',receipt_tracking_version:0,received_at:''});
 assert.equal(result.changes[0].after.status,'purchased');assert.equal(result.changes[0].after.receipt_tracking_version,0);assert.equal(JSON.stringify(s),before);
});

test('unapproved fractional bought rows and all unrelated exact data remain unchanged',()=>{
 const s=snapshot(),before=JSON.stringify(s);assert.equal(plan(s).changes.length,0);assert.equal(JSON.stringify(s),before);
 for(const unit of ['kg','g','کیلوگرم','لیتر','رول','unknown']){
  const result=plan(snapshot(request({items:JSON.stringify([{itemName:'old',unit,quantity:.001}])})),approved());
  assert.equal(result.changes.length,0,unit);assert.ok(result.skipped.some(row=>row.reason));
 }
 for(const unit of ['عدد','کارتن','بسته','ست'])assert.equal(plan(snapshot(request({items:JSON.stringify([{itemName:'old',unit,quantity:.001}])})),approved()).changes.length,1,unit);
});

test('approval is exact and nonduplicate, with explicit positive fraction and ceiling',()=>{
 for(const a of [{from:.002,to:1},{from:.001,to:2},{from:0,to:1},{from:1,to:1},{index:1}])assert.equal(plan(snapshot(),{...approved(),roundingApprovals:[{...approved().roundingApprovals[0],...a}]}).changes.length,0);
 assert.throws(()=>plan(snapshot(),{...approved(),roundingApprovals:[...approved().roundingApprovals,...approved().roundingApprovals]}),/DUPLICATE/);
 assert.throws(()=>plan(snapshot(),approved('missing')),/REQUEST_NOT_FOUND/);
});

test('canonical identity must resolve exactly to the stored count unit without remapping',()=>{
 const s=snapshot(request({items:'[{"catalogItemId":"C","itemName":"old","quantity":0.001,"unit":"عدد"}]'}));
 assert.equal(plan(s,approved()).changes.length,0);
 s.catalog=[{id:'C',base_unit:'kg'}];assert.equal(plan(s,approved()).changes.length,0);
 s.catalog[0].base_unit='عدد';assert.equal(plan(s,approved()).changes.length,1);
 assert.equal(JSON.parse(plan(s,approved()).changes[0].after.items)[0].catalogItemId,'C');
});

test('cutoff and legacy marker are mandatory; malformed or ambiguous originals fail closed',()=>{
 assert.throws(()=>plan(snapshot(),{migrationId:'x'}),/CUTOFF/);assert.throws(()=>plan(snapshot(),{...options,migrationId:''}),/MIGRATION_ID/);
 for(const patch of [{created_at:'2026-11-04 00:00:00'},{created_at:'not-a-date'},{receipt_tracking_version:1},{status:'received'},{status:'rejected'},{status:'cancelled'},{items:'broken'},{items:'[]'},{items:'[{"quantity":0.001,"quantity":0.002,"unit":"عدد"}]'}])assert.equal(plan(snapshot(request(patch)),approved()).changes.length,0,JSON.stringify(patch));
});

test('rounding cannot change any request with receipts, source claims, coverage or actual/order allocation metadata',()=>{
 for(const key of ['receipts','receiptLines','claims','coverage']){
  const s=snapshot();s[key]=[{id:'evidence',request_id:'P'}];assert.equal(plan(s,approved()).changes.length,0,key);
 }
 for(const extra of [{actualPurchaseVersion:1},{orderQuantities:[]},{workOrderIds:['O']},{sourceType:'production_shortage'},{minimumSource:{warehouseId:'W'}}]){
  const s=snapshot(request({items:JSON.stringify([{itemName:'old',unit:'عدد',quantity:.001,...extra}])}));assert.equal(plan(s,approved()).changes.length,0,JSON.stringify(extra));
 }
});

test('only complete exact receipt plus explicit inbound movement promotes a legacy status and marker',()=>{
 for(const status of ['purchased','partially_received','received']){
  const s=receiptFixture(status),before=JSON.stringify(s),result=plan(s);assert.equal(result.changes.length,1,status);
  assert.deepEqual(result.changes[0].receiptIds,['R1','R2']);assert.deepEqual(result.changes[0].roundings,[]);
  assert.deepEqual(result.changes[0].after,{items:s.requests[0].items,status:'received',receipt_tracking_version:1,received_at:'2026-10-03 09:00:00'});
  assert.equal(JSON.stringify(s),before);
  const replay=structuredClone(s);Object.assign(replay.requests[0],result.changes[0].after);assert.equal(plan(replay).changes.length,0);
 }
});

test('receipt dates, name matches, partial quantities and mismatched identities never imply receipt completion',()=>{
 const dateOnly=snapshot(request({received_at:'2026-10-03 09:00:00'}));assert.equal(plan(dateOnly).changes.length,0);
 const cases=[s=>s.receiptLines.pop(),s=>s.movements.pop(),s=>{s.movements[0].id='similar-name-date-only'},s=>{s.movements[0].movement_type='out'},s=>{s.movements[0].quantity=5},s=>{s.movements[0].warehouse_id='OTHER'},s=>{s.movements[0].item_id='OTHER'},s=>{s.movements[0].reference_no='OTHER'},s=>{s.movements[0].created_by_user_id='OTHER'},s=>{s.receiptLines[0].unit='kg'},s=>{s.receipts[1].received_at='unknown'},s=>{s.receiptLines[0].quantity_text='0.51'}];
 for(const mutate of cases){const s=receiptFixture();mutate(s);const result=plan(s);assert.equal(result.changes.length,0,mutate.toString());assert.ok(result.skipped.some(row=>row.reason));}
});

test('duplicate evidence IDs and invalid approval shape reject instead of choosing arbitrary evidence',()=>{
 const s=receiptFixture();s.movements.push({...s.movements[0]});assert.throws(()=>plan(s),/DUPLICATE/);
 assert.throws(()=>plan(snapshot(),{...options,roundingApprovals:'all'}),/APPROVAL/);
});

test('source table evidence is required and blocks rounding even without claims or coverage',()=>{
 const missing=snapshot();delete missing.sources;assert.throws(()=>plan(missing,approved()),/SNAPSHOT_sources/);
 const s=snapshot();s.sources=[{request_id:'P',source_type:'production_shortage'}];
 const result=plan(s,approved());assert.equal(result.changes.length,0);assert.ok(result.skipped.some(row=>row.reason));
});

test('migration IDs cannot collide with a marker namespace or contain non-ASCII separators',()=>{
 for(const migrationId of ['pur08:other','pur08/other','pur08 other','پاکسازی','x'.repeat(121)])assert.throws(()=>plan(snapshot(),{...options,migrationId}),/MIGRATION_ID/);
 assert.equal(plan(snapshot(),{...options,migrationId:'PUR08.reviewed_01-once'}).migrationId,'PUR08.reviewed_01-once');
});

test('receipt promotion never bypasses dependent source or allocation ledgers that cannot be changed',()=>{
 for(const key of ['sources','claims','coverage']){
  const s=receiptFixture();s[key]=[{request_id:'P',source_type:'production_shortage'}];const before=JSON.stringify(s),result=plan(s);
  assert.equal(result.changes.length,0,key);assert.ok(result.skipped.some(row=>row.reason==='dependent_source_evidence'));assert.equal(JSON.stringify(s),before);
 }
 for(const extra of [{orderQuantities:[]},{workOrderIds:['O']},{sourceType:'production_shortage'},{minimumSource:{warehouseId:'W'}}]){
  const s=receiptFixture(),items=JSON.parse(s.requests[0].items);Object.assign(items[0],extra);s.requests[0].items=JSON.stringify(items);
  assert.equal(plan(s).changes.length,0,JSON.stringify(extra));
 }
});
