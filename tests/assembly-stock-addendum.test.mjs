import test from 'node:test';
import assert from 'node:assert/strict';
import {baselineFixture} from './fixtures/assembly-count-baseline.mjs';
import {payloadHash} from '../app/lib/operation-payload.mjs';
import {beginOperation} from '../app/lib/operation-guard.mjs';
import {previewStockAddendum,prepareStockAddendum,readStockAddendum} from '../app/lib/assembly-stock-addendum.mjs';

const actor={id:'usr-milad-zamani',displayName:'مالک آزمون'};
const assembly='WHS-WH-ASSEMBLY';
const scope='assembly:stock-addendum';
const date='1405/08/25';
const stamp=(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'})).format(new Date());
async function fixture(){
 const f=await baselineFixture();
 f.sql.exec("UPDATE warehouses SET code='OLD-ASSEMBLY' WHERE id='assembly'");
 f.sql.prepare("INSERT INTO warehouses(id,code,name,is_active) VALUES(?,'WH-ASSEMBLY','مونتاژ',1)").run(assembly);
 const rows=Array.from({length:5},(_,i)=>({sourceRow:i+1,catalogId:'ADD-CAT-'+i,code:'ADD-FIX-'+i,name:'قلم آزمون '+i,unit:'عدد',quantity:i+1,anchorItemId:'ADD-ANCHOR-'+i,classification:i===1?'raw':'existing-counted-stage'}));
 for(const r of rows){
  f.sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')").run(r.catalogId,r.code,r.name);
  f.sql.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES(?,?,?,?,'عدد',88,'')").run(r.anchorItemId,assembly,r.catalogId,r.name);
  f.sql.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES(?,?,?,?,'عدد',20,'KNOWN-LOT')").run(r.anchorItemId+'-LOT',assembly,r.catalogId,r.name);
  if(r.classification!=='raw'){
   const entity='count-baseline:fixture:'+r.sourceRow;
   f.sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('FLOW',?,'stapler',?,'module',?,?,'عدد','approved_count_baseline')").run(entity,r.name,r.catalogId,r.code);
   f.sql.prepare("INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES(?,'FLOW',?)").run(r.anchorItemId,entity);
  }
 }
 const manifest={sourceDocument:'COUNT-PAPER-TEST-1',sourceSha256:'1'.repeat(64),documentDate:date,warehouseId:assembly,rows};
 const approval={manifestSha256:await payloadHash(manifest),sourceSha256:manifest.sourceSha256,verifiedDayTehran:stamp,archiveSha256:'2'.repeat(64),independentRestoreArchiveSha256:'2'.repeat(64),integrity:'ok',foreignKeyViolations:0};
 return {...f,manifest,approval,payload:{manifest,reason:'افزودهٔ شمارش تأییدشدهٔ آزمون'}};
}
const beforeRows=f=>f.sql.prepare("SELECT * FROM inventory_items WHERE id LIKE 'ADD-ANCHOR-%' ORDER BY id").all();
const count=(f,t)=>f.sql.prepare('SELECT COUNT(*) n FROM '+t).get().n;
async function prepare(f){
 const preview=await previewStockAddendum(f.db,actor,f.payload,f.approval);
 assert.deepEqual(preview.rows.map(r=>[r.beforeQuantity,r.afterQuantity]),f.manifest.rows.map(r=>[108,108+r.quantity]));
 return {...f.payload,previewToken:preview.previewToken};
}
async function submit(f,payload,key){
 const req=new Request('http://fixture',{method:'POST',headers:{'Idempotency-Key':key}});
 const op=await beginOperation(f.db,req,actor.id,scope,payload);
 return op.run(async()=>{
  try{const plan=await prepareStockAddendum(f.db,actor,payload,f.approval);await op.commit(plan.statements,{id:plan.receipt.id});return Response.json(plan.receipt,{status:201});}
  catch(error){if(error.code==='ASSEMBLY_ADDENDUM_CONFLICT'||/malformed JSON/.test(error.message))return Response.json({error:error.message},{status:409});throw error;}
 },async({id})=>Response.json(await readStockAddendum(f.db,id)));
}
test('five additive counted rows and trace commit once, with physical existing rows preserved',async t=>{
 const f=await fixture();t.after(()=>f.sql.close());const old=beforeRows(f),body=await prepare(f);
 const out=await submit(f,body,'fixture-addendum-01');assert.equal(out.status,201,await out.clone().text());const receipt=await out.json();
 assert.equal(receipt.rows.length,5);assert.deepEqual(beforeRows(f),old);
 for(const r of receipt.rows)assert.deepEqual({...f.sql.prepare('SELECT catalog_item_id,current_qty,lot_number,supplier FROM inventory_items WHERE id=?').get(r.itemId)},{catalog_item_id:r.catalogId,current_qty:r.quantity,lot_number:'',supplier:''});
 assert.equal(count(f,'assembly_module_receipts'),0);assert.equal(count(f,'inventory_movements'),5);assert.equal(count(f,'audit_events'),1);assert.equal(count(f,'operation_requests'),1);
 const replay=await submit(f,body,'fixture-addendum-01');assert.equal(replay.headers.get('Idempotency-Status'),'replayed');assert.deepEqual(await replay.json(),receipt);
 assert.equal((await submit(f,body,'fixture-addendum-02')).status,409);
 assert.equal(count(f,'inventory_movements'),5);
});
test('approval or quantity change fails closed; preflight race and audit failure leave zero additions',async t=>{
 const f=await fixture();t.after(()=>f.sql.close());
 await assert.rejects(()=>previewStockAddendum(f.db,actor,f.payload,null),/APPROVAL/);
 await assert.rejects(()=>previewStockAddendum(f.db,{...actor,id:'OTHER'},f.payload,f.approval),/OWNER/);
 const altered=structuredClone(f.payload);altered.manifest.rows[3].quantity++;
 await assert.rejects(()=>previewStockAddendum(f.db,actor,altered,f.approval),/MANIFEST/);
 const body=await prepare(f),plan=await prepareStockAddendum(f.db,actor,body,f.approval);
 f.sql.exec("UPDATE inventory_items SET current_qty=87 WHERE id='ADD-ANCHOR-0'");
 await assert.rejects(()=>f.db.batch(plan.statements));f.sql.exec("UPDATE inventory_items SET current_qty=88 WHERE id='ADD-ANCHOR-0'");
 const next=await prepare(f);f.sql.exec("CREATE TRIGGER block_addendum_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'LATE_AUDIT'); END");
 await assert.rejects(()=>submit(f,next,'fixture-addendum-03'),/LATE_AUDIT/);
 assert.equal(count(f,'inventory_movements'),0);assert.equal(count(f,'operation_requests'),0);
});
test('only one of two already-prepared transactions for one document can write',async t=>{
 const f=await fixture();t.after(()=>f.sql.close());
 const body=await prepare(f),first=await prepareStockAddendum(f.db,actor,body,f.approval),second=await prepareStockAddendum(f.db,actor,body,f.approval);
 await f.db.batch(first.statements);await assert.rejects(()=>f.db.batch(second.statements));assert.equal(count(f,'inventory_movements'),5);
});

test('attested transcription records no photograph hash and locks the approved reason',async t=>{
 const f=await fixture();t.after(()=>f.sql.close());
 const sourceKind='user-confirmed-transcript-v1',sourceEvidence={label:'رونویسی تأییدشده',imageHash:null},reason=f.payload.reason;
 const manifest={...f.manifest,sourceKind,sourceEvidence};
 const approval={...f.approval,manifestSha256:await payloadHash(manifest),sourceKind,sourceEvidenceLabel:sourceEvidence.label,reason};
 const payload={manifest,reason};
 assert.deepEqual((await previewStockAddendum(f.db,actor,payload,approval)).sourceEvidence,sourceEvidence);
 await assert.rejects(()=>previewStockAddendum(f.db,actor,{...payload,reason:'علت ثبت جایگزین نمونه'},approval),/AUDIT_REASON/);
 const invalid={...manifest,sourceEvidence:{...sourceEvidence,imageHash:'a'.repeat(64)}};
 const invalidApproval={...approval,manifestSha256:await payloadHash(invalid)};
 await assert.rejects(()=>previewStockAddendum(f.db,actor,{...payload,manifest:invalid},invalidApproval),/MANIFEST/);
});
