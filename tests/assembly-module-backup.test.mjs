import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {prepareAssemblyModuleBackup,assemblyModuleBackupTables} from '../app/lib/assembly-module-backup.mjs';
import {prepareBackupRestore,BackupValidationError} from '../app/lib/backup-restore-plan.mjs';
import {assemblyRuntimeFixture} from './fixtures/assembly-module-runtime-api.mjs';
import {reviseModuleExecution} from '../app/lib/assembly-module-execution.mjs';

const bad=message=>{throw new BackupValidationError(message);};
const empty=()=>({system:'BPA ERP',format:'bpa-backup-v1',tables:[...assemblyModuleBackupTables,'inventory_items','inventory_movements','module_records'],data:Object.fromEntries([...assemblyModuleBackupTables,'inventory_items','inventory_movements','module_records'].map(t=>[t,[]]))});
function snapshot(){
 const s=empty(),d=s.data;
 d.inventory_items=[{id:'I',warehouse_id:'W',item_name:'input',unit:'عدد',lot_number:'L',catalog_item_id:'C',current_qty:10},{id:'O',warehouse_id:'W',item_name:'output',unit:'عدد',lot_number:'',catalog_item_id:'',current_qty:10}];
 d.inventory_movements=[{id:'M',item_id:'I',warehouse_id:'W',item_name:'input',unit:'عدد',lot_number:'L',quantity:-10,movement_type:'production_consume',reference_no:'R'},{id:'MO',item_id:'O',warehouse_id:'W',item_name:'output',unit:'عدد',lot_number:'',quantity:10,movement_type:'production_output',reference_no:'R'}];
 d.module_records=[{id:'R',module_name:'module',product_name:'product',total_count:10,healthy_count:10,repair_pending_count:0},{id:'MARK',total_count:1}];
 d.assembly_module_receipts=[{id:'RC',record_id:'R',revision_no:1,definition_json:JSON.stringify({id:'module-id',name:'module',family:'stapler'}),receipt_json:JSON.stringify({recordId:'R',productName:'product',totalCount:10,healthyCount:10,repairPendingCount:0,allocations:[{itemId:'I',warehouseId:'W',itemName:'input',unit:'عدد',lot:'L',catalogItemId:'C',quantity:10,movementId:'M'}],outputs:[{itemId:'O',name:'output',warehouseId:'W',unit:'عدد',quantity:10,disposition:'wip'}],tracePairIds:['P'],tracePositionMoves:[{identityId:'H',pairId:'P',fromItemId:'I',fromReceiptId:'',toItemId:'O'}]})}];
 d.assembly_module_output_links=[{item_id:'O',receipt_id:'RC',family:'stapler',module_id:'module-id',output_name:'output',disposition:'wip'}];
 d.assembly_module_trace_identities=[{id:'H',role:'holder',root_item_id:'I',created_record_id:'MARK'},{id:'A',role:'anvil',root_item_id:'I',created_record_id:'MARK'}];
 d.assembly_module_trace_pairs=[{pair_code:'P',holder_identity_id:'H',anvil_identity_id:'A',holder_source_item_id:'I',anvil_source_item_id:'I',record_id:'MARK',replaced_pairs_json:'[]'}];
 d.assembly_module_trace_bindings=[{identity_id:'H',pair_code:'P'},{identity_id:'A',pair_code:'P'}];
 d.assembly_module_trace_positions=[{identity_id:'H',item_id:'O',receipt_id:'RC',movement_count:1},{identity_id:'A',item_id:'I',receipt_id:'',movement_count:0}];
 d.assembly_module_trace_uses=[{id:'USE',record_id:'R',receipt_id:'RC',pair_code:'P',event:'use'}];
 return s;
}
const noDb={prepare(){return{async first(){return null;}}}};
const validate=(target,current)=>prepareAssemblyModuleBackup(noDb,target,current,current.tables,bad);
test('legacy empty additive schema works; partial group and historical omission with receipts fail',async()=>{
 const current=empty(),old=structuredClone(current);old.tables=old.tables.filter(t=>!assemblyModuleBackupTables.includes(t));for(const t of assemblyModuleBackupTables)delete old.data[t];
 assert.equal((await validate(old,current)).tables.length,current.tables.length);
 await assert.rejects(validate(old,snapshot()),BackupValidationError);
 await assert.rejects(prepareAssemblyModuleBackup(noDb,current,current,[assemblyModuleBackupTables[0]],bad),BackupValidationError);
});
test('valid retained receipt snapshot and unrelated stock edits are accepted',async()=>{
 const current=snapshot(),target=structuredClone(current);target.data.inventory_items.push({id:'UNRELATED',current_qty:72});await validate(target,current);
});
for(const [name,change] of Object.entries({
 'delete direct movement':d=>d.inventory_movements.shift(),
 'change retained movement amount':d=>d.inventory_movements[0].quantity=-1,
 'rewind quantity without ledger':d=>d.inventory_items[0].current_qty=20,
 'change latest record counts':d=>d.module_records[0].healthy_count=1,
 'change linked item identity':d=>d.inventory_items[0].unit='kg',
 'rewind position to existing root':d=>d.assembly_module_trace_positions[0].item_id='I',
 'change position count without history':d=>d.assembly_module_trace_positions[0].movement_count=0,
 'remove binding':d=>d.assembly_module_trace_bindings.shift(),
 'rewrite immutable receipt':d=>d.assembly_module_receipts[0].revision_no=2,
 'malformed head array':d=>d.assembly_module_head={},
 'malformed physical array':d=>d.inventory_items={},
 'null immutable row':d=>d.assembly_module_trace_pairs.push(null),
 'orphan brand':d=>d.assembly_module_brand_marks.push({record_id:'MISSING',quantity:1,brand_text:'brand'}),
})){test('rejects '+name+' with controlled validation error',async()=>{const current=snapshot(),target=structuredClone(current);change(target.data);await assert.rejects(validate(target,current),BackupValidationError);});}
test('positive legacy outbound ledger delta on linked item is accepted but stock-only rewind is not',async()=>{
 const current=snapshot(),target=structuredClone(current);target.data.inventory_movements.push({...target.data.inventory_movements[1],id:'EXTERNAL',quantity:2,movement_type:'out',reference_no:'OTHER'});target.data.inventory_items[1].current_qty=8;await validate(target,current);
 target.data.inventory_items[1].current_qty=12;await assert.rejects(validate(target,current),BackupValidationError);
});
test('existing old pair cannot replace active binding without a new pair history',async()=>{
 const current=snapshot();current.data.assembly_module_trace_pairs.push({...current.data.assembly_module_trace_pairs[0],pair_code:'OLD'});const target=structuredClone(current);target.data.assembly_module_trace_bindings[0].pair_code='OLD';await assert.rejects(validate(target,current),BackupValidationError);
});
test('new receipt and use history move custody; a forged destination outside its output is rejected',async()=>{
 const current=snapshot(),target=structuredClone(current),d=target.data;
 d.inventory_items[1].current_qty=0;d.inventory_items.push({...current.data.inventory_items[1],id:'O2'});
 d.inventory_movements.push({...d.inventory_movements[1],id:'M2',quantity:-10,movement_type:'production_consume',reference_no:'R2'},{...d.inventory_movements[1],id:'MO2',item_id:'O2',reference_no:'R2'});
 d.module_records.push({...d.module_records[0],id:'R2'});
 const r=JSON.parse(d.assembly_module_receipts[0].receipt_json);r.recordId='R2';r.allocations=[{itemId:'O',warehouseId:'W',itemName:'output',unit:'عدد',lot:'',catalogItemId:'',quantity:10,movementId:'M2'}];r.outputs=[{...r.outputs[0],itemId:'O2'}];r.tracePositionMoves=[{identityId:'H',pairId:'P',fromItemId:'O',fromReceiptId:'RC',toItemId:'O2'}];
 d.assembly_module_receipts.push({...d.assembly_module_receipts[0],id:'RC2',record_id:'R2',receipt_json:JSON.stringify(r)});d.assembly_module_output_links.push({...d.assembly_module_output_links[0],item_id:'O2',receipt_id:'RC2'});d.assembly_module_trace_uses.push({...d.assembly_module_trace_uses[0],id:'USE2',record_id:'R2',receipt_id:'RC2'});d.assembly_module_trace_positions[0]={identity_id:'H',item_id:'O2',receipt_id:'RC2',movement_count:1};
 await validate(target,current);
 r.tracePositionMoves[0].toItemId='I';d.assembly_module_receipts[1].receipt_json=JSON.stringify(r);d.assembly_module_trace_positions[0].item_id='I';await assert.rejects(validate(target,current),BackupValidationError);
});
test('new pairing history permits rebinding the exact replaced pair',async()=>{
 const current=snapshot(),target=structuredClone(current),d=target.data;d.module_records.push({id:'MARK2',total_count:1});d.assembly_module_trace_pairs.push({...d.assembly_module_trace_pairs[0],pair_code:'P2',record_id:'MARK2',replaced_pairs_json:'["P"]'});for(const b of d.assembly_module_trace_bindings)b.pair_code='P2';d.assembly_module_trace_uses.push({id:'MARK2',record_id:'MARK2',receipt_id:'',pair_code:'P2',event:'mark'});await validate(target,current);
});
test('actual two-pair swap restores atomically onto older and empty snapshots; partial groups fail closed',async()=>{
 const f=assemblyRuntimeFixture();try{
  const holder=f.stock('هولدر کارتریج استپلر',2),anvil=f.stock('انویل',2),capture=()=>{const s=empty();for(const table of s.tables)s.data[table]=f.sql.prepare('SELECT * FROM '+table).all();return s;};
  const base=await f.payload({moduleName:'لیزر کارتریج',totalCount:2,healthyCount:2,traceHolderSourceId:holder,traceAnvilSourceId:anvil,tracePairRows:'H1 | A1\nH2 | A2',traceReason:'جفت اولیه آزمایشی'});
  let response=await f.post(base);assert.equal(response.status,201,await response.clone().text());const current=capture(),oldPairs=current.data.assembly_module_trace_pairs.map(p=>p.pair_code);
  response=await f.post({...base,tracePairRows:'H1 | A2\nH2 | A1',traceReplacePairIds:oldPairs,traceReason:'تعویض متقاطع دو جفت'});assert.equal(response.status,201,await response.clone().text());
  const target=capture();assert.equal(target.data.assembly_module_trace_pairs.length,4);
  for(const baseline of [current,empty()])await validate(target,baseline);
  const partial=structuredClone(target),missing=partial.data.assembly_module_trace_pairs.pop();partial.data.assembly_module_trace_uses=partial.data.assembly_module_trace_uses.filter(u=>u.pair_code!==missing.pair_code);partial.data.assembly_module_trace_bindings=partial.data.assembly_module_trace_bindings.filter(b=>b.pair_code!==missing.pair_code);
  for(const baseline of [current,empty()])await assert.rejects(validate(partial,baseline),BackupValidationError);
  // Run the actual restore planner and SQLite transaction against the complete
  // runtime-produced rows, with only the scoped tables installed in this copy.
  for(const baseline of [current,empty()]){
   const sql=new DatabaseSync(':memory:');for(const table of target.tables){const info=f.sql.prepare('PRAGMA table_info('+table+')').all(),columns=info.map(c=>c.name);sql.exec(`CREATE TABLE ${table} (${info.map(c=>'"'+c.name+'" '+c.type).join(',')})`);for(const row of baseline.data[table])sql.prepare(`INSERT INTO ${table} VALUES(${columns.map(()=>'?').join(',')})`).run(...columns.map(c=>row[c]));}
   const db={prepare(q){let a=[];return{bind(...v){a=v;return this;},async first(){return sql.prepare(q).get(...a)||null;},async all(){return{results:sql.prepare(q).all(...a)};},async run(){return sql.prepare(q).run(...a);}};}};
   const plan=await prepareBackupRestore(db,target,baseline,target.tables);sql.exec('BEGIN');try{for(const s of plan.statements)await s.run();sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}
   assert.equal(sql.prepare('SELECT count(*) n FROM assembly_module_trace_pairs').get().n,4);assert.deepEqual(sql.prepare('SELECT * FROM assembly_module_trace_bindings ORDER BY identity_id').all().map(r=>({...r})),[...target.data.assembly_module_trace_bindings].sort((a,b)=>a.identity_id.localeCompare(b.identity_id)).map(r=>({...r})));sql.close();
  }
 }finally{f.close();}
});
test('actual partial batch refresh is restorable but external ledger rows cannot authorize a custody refresh',async()=>{
 const f=assemblyRuntimeFixture();try{
  const holder=f.stock('هولدر کارتریج استپلر',2),anvil=f.stock('انویل',2),robot=f.stock('ربات سوزن',2);f.stock('اسلایدر',2);f.stock('فنر کارتریج',2);
  f.sql.exec("INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('BV','test','1405/07/29','test','test','test');INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status) VALUES('BV','stapler:ربات سوزن','stapler','ربات سوزن','module','عدد','linked')");f.sql.prepare("INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES(?,'BV','stapler:ربات سوزن')").run(robot);
  const capture=()=>{const s=empty();for(const table of s.tables)s.data[table]=f.sql.prepare('SELECT * FROM '+table).all();return s;};
  let response=await f.post(await f.payload({moduleName:'لیزر کارتریج',totalCount:2,healthyCount:2,traceHolderSourceId:holder,traceAnvilSourceId:anvil,tracePairRows:'H1 | A1\nH2 | A2',traceReason:'جفت اولیه آزمایشی'}));assert.equal(response.status,201,await response.clone().text());
  const current=capture(),pair=current.data.assembly_module_trace_pairs[0];
  response=await f.post(await f.payload({moduleName:'مونتاژ هولدر فلزی فایر',totalCount:1,healthyCount:1,tracePairIds:[pair.pair_code]}));assert.equal(response.status,201,await response.clone().text());
  const target=capture(),remaining=target.data.assembly_module_trace_positions.find(p=>p.item_id===holder);assert.equal(remaining.movement_count,1);
  for(const baseline of [current,empty()])await validate(target,baseline);
  const forged=structuredClone(target),d=forged.data,internal=d.inventory_movements.find(m=>m.item_id===holder);d.inventory_movements.push({...internal,id:'OUTSIDE',reference_no:'OTHER'});d.inventory_items.find(i=>i.id===holder).current_qty-=1;d.assembly_module_trace_positions.find(p=>p.identity_id===remaining.identity_id).movement_count+=1;
  for(const baseline of [current,empty()])await assert.rejects(validate(forged,baseline),BackupValidationError);
  const record=target.data.module_records.find(r=>r.module_name==='مونتاژ هولدر فلزی فایر');await f.db.batch(await reviseModuleExecution(f.db,{id:'usr-yazdan',displayName:'آزمون'},record,record,[],{cancel:true}));
  const cancelled=capture();for(const baseline of [target,current,empty()])await validate(cancelled,baseline);
  assert.ok(cancelled.data.assembly_module_trace_positions.filter(p=>p.item_id===holder).every(p=>p.movement_count===2));
  const badRefund=structuredClone(cancelled),last=badRefund.data.assembly_module_receipts.at(-1),receipt=JSON.parse(last.receipt_json),refund=receipt.compensationAllocations.find(a=>a.itemId===holder);refund.quantity+=1;last.receipt_json=JSON.stringify(receipt);badRefund.data.inventory_movements.find(m=>m.id===refund.movementId).quantity+=1;badRefund.data.inventory_items.find(i=>i.id===holder).current_qty+=1;
  await assert.rejects(validate(badRefund,target),BackupValidationError);
 }finally{f.close();}
});
test('physical-only restore may edit unrelated rows but not retained linked evidence',async()=>{
 const live=snapshot(),current={data:{inventory_items:live.data.inventory_items}},target=structuredClone(current),db={prepare(q){return{async first(){return{};},async all(){return{results:live.data[q.slice('SELECT * FROM '.length)]};}};}};
 target.data.inventory_items.push({id:'UNRELATED',current_qty:50});await prepareAssemblyModuleBackup(db,target,current,['inventory_items'],bad);
 target.data.inventory_items[0].current_qty=20;await assert.rejects(prepareAssemblyModuleBackup(db,target,current,['inventory_items'],bad),BackupValidationError);
});

test('actual production receipt may be appended and then retained without changing its linked state',async()=>{
 const f=assemblyRuntimeFixture();try{
  f.pushers();const capture=()=>{const s=empty();for(const table of s.tables)s.data[table]=f.sql.prepare('SELECT * FROM '+table).all();return s;};
  const current=capture();const result=await f.post(await f.payload());assert.equal(result.status,201,await result.clone().text());
  const target=capture();await validate(target,current);await validate(target,target);
  target.data.inventory_movements[0].quantity=-1;await assert.rejects(validate(target,capture()),BackupValidationError);
 }finally{f.close();}
});

test('clean restore accepts actual legacy raw opening without baseline ledger but validates generated output balance',async()=>{
 const f=assemblyRuntimeFixture();try{
  const current=empty();f.pushers();const result=await f.post(await f.payload());assert.equal(result.status,201,await result.clone().text());
  const target=empty();for(const table of target.tables)target.data[table]=f.sql.prepare('SELECT * FROM '+table).all();
  assert.equal(current.data.inventory_items.length,0);
  const raw=target.data.inventory_items.find(i=>i.item_name==='پوشر زرد');
  assert.equal(target.data.inventory_movements.filter(m=>m.item_id===raw.id).reduce((n,m)=>n+m.quantity,0),-150);
  assert.equal(raw.current_qty,0);
  await validate(target,current);
  const outputId=target.data.assembly_module_output_links[0].item_id;target.data.inventory_items.find(i=>i.id===outputId).current_qty+=1;
  await assert.rejects(validate(target,current),BackupValidationError);
 }finally{f.close();}
});

test('SQLite restore retains immutable rows while changing only unrelated ordinary rows',async()=>{
 const current=snapshot();for(const r of current.data.module_records)for(const k of ['module_name','product_name','healthy_count','repair_pending_count'])if(!(k in r))r[k]=k.endsWith('count')?0:'';
 const sql=new DatabaseSync(':memory:');
 for(const t of current.tables){const rows=current.data[t],keys=rows.length?Object.keys(rows[0]):['id'];sql.exec(`CREATE TABLE ${t} (${keys.map(k=>k+' '+(rows.length&&typeof rows[0][k]==='number'?'NUMERIC':'TEXT')).join(',')})`);for(const r of rows)sql.prepare(`INSERT INTO ${t} VALUES(${keys.map(()=>'?').join(',')})`).run(...keys.map(k=>r[k]));}
 sql.exec("CREATE TRIGGER receipt_retained BEFORE DELETE ON assembly_module_receipts BEGIN SELECT RAISE(ABORT,'IMMUTABLE');END;");
 const db={prepare(q){let a=[];return{bind(...v){a=v;return this;},async first(){return sql.prepare(q).get(...a)||null;},async all(){return{results:sql.prepare(q).all(...a)};},async run(){return sql.prepare(q).run(...a);}};}};
 const target=structuredClone(current);target.data.module_records.push({...target.data.module_records[1],id:'UNRELATED'});
 const plan=await prepareBackupRestore(db,target,current,current.tables);sql.exec('BEGIN');try{for(const statement of plan.statements)await statement.run();sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_module_receipts').get().n,1);assert.equal(sql.prepare('SELECT COUNT(*) n FROM module_records').get().n,3);sql.close();
});

const mod=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
for(const kind of ['receipt','brand','late foreign key'])test('reset '+kind+' failure rolls back the entire SQLite delete transaction',async()=>{
 const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE module_records(id TEXT PRIMARY KEY);INSERT INTO module_records VALUES('R');CREATE TABLE assembly_module_receipts(id TEXT);CREATE TABLE assembly_module_trace_pairs(id TEXT);CREATE TABLE assembly_module_brand_marks(record_id TEXT);CREATE TABLE finance_transactions(id TEXT PRIMARY KEY);INSERT INTO finance_transactions VALUES('KEEP');");
 let injected=false;
 const d1={prepare(sql){let args=[];return{sql,bind(...v){args=v;return this;},async all(){return{results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;},async run(){return db.prepare(sql).run(...args);}};},async batch(ss){if(!injected&&ss.some(s=>s.sql==='DELETE FROM module_records')){injected=true;db.exec(kind==='receipt'?"INSERT INTO assembly_module_receipts VALUES('QC-R')":kind==='brand'?"INSERT INTO assembly_module_brand_marks VALUES('R')":"CREATE TABLE retained_child(id TEXT REFERENCES finance_transactions(id));INSERT INTO retained_child VALUES('KEEP')");}db.exec('BEGIN IMMEDIATE');try{for(const s of ss)await s.run();db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
 globalThis.__assemblyReset={d1};
 let source=readFileSync(new URL('../app/api/admin/system-maintenance/route.ts',import.meta.url),'utf8').replace('"../../../lib/maintenance-reset-snapshot.mjs"',JSON.stringify(new URL('../app/lib/maintenance-reset-snapshot.mjs',import.meta.url).href))
 .replace('"../../../../db"',JSON.stringify(mod('export const getD1=()=>globalThis.__assemblyReset.d1;')))
 .replace('"../../../../db/auth"',JSON.stringify(mod("export const requireSessionUser=async()=>({id:'TEST',displayName:'TEST'});export const hasRolePermission=async()=>true;")))
 .replace('"../../../../db/audit"',JSON.stringify(mod('export const ensureAuditSchema=async()=>{};export const prepareAudit=d1=>d1.prepare("SELECT 1");')))
 .replace('"../../../lib/monthly-plan-policy.mjs"',JSON.stringify(mod('export const canManageMonthlyPlan=()=>true;')));
 const api=await import(mod(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
 const backup=await(await api.GET(new Request('http://test.invalid/?action=backup'))).json();
 const response=await api.POST(new Request('http://test.invalid/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({confirmation:'شروع واقعی BPA',resetToken:backup.resetToken})}));
 assert.equal(response.status,kind==='late foreign key'?500:409);assert.equal(db.prepare('SELECT COUNT(*) n FROM module_records').get().n,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n,1);assert.equal(db.prepare("SELECT COUNT(*) n FROM maintenance_reset_tokens WHERE used_at<>''").get().n,0);db.close();
});
