import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath,pathToFileURL} from 'node:url';
import test from 'node:test';
import ts from 'typescript';
import {PHYSICAL_PACKAGING_VERSION} from '../app/lib/physical-packaging-policy.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const actor={assembly:'usr-azizi',packing:'usr-danesh',final:'usr-ghavamzadeh'};

test('synthetic Azizi production follows the signed counted handoff to final stock and one sterile dispatch',async t=>{
 const sql=new DatabaseSync(':memory:');
 const output=path.join(root,'output');
 mkdirSync(output,{recursive:true});
 const compiledDir=mkdtempSync(path.join(output,'physical-handoff-fixture-'));
 const originalFetch=globalThis.fetch;
 t.after(()=>{
  globalThis.fetch=originalFetch;
  delete globalThis.__physicalHandoffFixture;
  sql.close();
  const resolved=realpathSync(compiledDir);
  assert.equal(path.dirname(resolved),realpathSync(output));
  assert.ok(path.basename(resolved).startsWith('physical-handoff-fixture-'));
  rmSync(resolved,{recursive:true});
 });
 globalThis.fetch=()=>{throw Error('Synthetic handoff fixture has no network');};
 const migrations=path.join(root,'drizzle');
 for(const file of readdirSync(migrations).filter(n=>/^\d{4}_.+\.sql$/.test(n)).sort())sql.exec(readFileSync(path.join(migrations,file),'utf8'));
 sql.exec(`
  INSERT INTO factory_users(id,username,display_name,role_title) VALUES
   ('usr-azizi','synthetic-azizi','عزیزی آزمون','کمک‌سرپرست تولید'),
   ('usr-danesh','synthetic-danesh','دانش آزمون','مسئول واحد بسته‌بندی'),
   ('usr-ghavamzadeh','synthetic-ghavam','قوام‌زاده آزمون','سرپرست انبارها');
  INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES
   ('F-A','کمک‌سرپرست تولید','forms',1,1,0,0),
   ('P-D','مسئول واحد بسته‌بندی','packaging',1,1,0,0),
   ('S-G','سرپرست انبارها','sterile-dispatch',1,1,0,0);
  INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES
   ('usr-ghavamzadeh','packaging',1,1,0,0,'fixture'),
   ('usr-ghavamzadeh','packaging:batches',1,1,0,0,'fixture');
  INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id,keeper_name) VALUES
   ('P','WH-PACK','بسته‌بندی آزمون','packaging','usr-danesh','دانش آزمون'),
   ('G','PACKING','انبار بسته بندی','packaging','usr-danesh','دانش آزمون'),
   ('R','WH-RAW','مواد آزمون','raw','usr-ghavamzadeh','قوام‌زاده آزمون'),
   ('F','WH-FP','محصول نهایی آزمون','finished','usr-ghavamzadeh','قوام‌زاده آزمون');
  INSERT INTO products(id,code,name) VALUES('SYN-PRODUCT','SYN-FIN','محصول آزمون');
  INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('SYN-BOM','SYN-PRODUCT',1,'active');
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
   ('C-F','SYN-FIN','محصول آزمون','عدد'),('C-B','SYN-BOX','جعبه آزمون','عدد'),('C-C','SYN-CARTON','کارتن آزمون','عدد');
  INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit) VALUES
   ('BOX','SYN-BOM','بسته‌بندی','جعبه آزمون','SYN-BOX','C-B','1/10','عدد'),
   ('CARTON','SYN-BOM','بسته‌بندی','کارتن آزمون','SYN-CARTON','C-C','1/100','عدد');
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES
   ('I-B','P','C-B','جعبه آزمون','عدد','SYN-BOX-LOT',3),('I-C','R','C-C','کارتن آزمون','عدد','SYN-CARTON-LOT',3);
  INSERT INTO production_plans(id,plan_code,plan_month,product_name,target_count,start_date,due_date,created_by_user_id,created_by_name)
   VALUES('PLAN','PLAN','آبان 1405','محصول آزمون',2,'1405/08/01','1405/08/02','fixture','fixture');
  INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name)
   VALUES('ORDER','ORDER','PLAN','PLAN','محصول آزمون','SYN-BOM',1,'1405/08/01',2,'عزیزی آزمون','fixture','fixture');
 `);
 const db={
  prepare(query){let args=[];return {sql:query,bind(...a){args=a;return this;},async first(){return sql.prepare(query).get(...args)??null;},async all(){return {results:sql.prepare(query).all(...args)};},async run(){const r=sql.prepare(query).run(...args);return {meta:{changes:r.changes,last_row_id:r.lastInsertRowid}};}};},
  async batch(statements){sql.exec('BEGIN IMMEDIATE');try{const results=[];for(const s of statements)results.push(/^\s*(SELECT|PRAGMA|WITH)/i.test(s.sql)?await s.all():await s.run());sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}},
 };
 globalThis.__physicalHandoffFixture={DB:db,BPA_ENVIRONMENT:'test-copy'};
 const env=path.join(compiledDir,'env.mjs');writeFileSync(env,'export const env=globalThis.__physicalHandoffFixture;');
 const modules=new Map();
 function compile(filename){
  if(modules.has(filename))return modules.get(filename);
  const target=path.join(compiledDir,path.relative(root,filename).replace(/\.tsx?$/,'.mjs'));
  modules.set(filename,target);mkdirSync(path.dirname(target),{recursive:true});
  const source=readFileSync(filename,'utf8').replace(/(from\s*|import\s*)(["'])([^"']+)\2/g,(all,prefix,_quote,spec)=>{
   if(spec==='cloudflare:workers')return prefix+JSON.stringify(pathToFileURL(env).href);
   if(!spec.startsWith('.'))return all;
   let absolute=path.resolve(path.dirname(filename),spec);
   if(!existsSync(absolute)||!path.extname(absolute))absolute=[absolute+'.ts',absolute+'.tsx',path.join(absolute,'index.ts')].find(existsSync)||absolute;
   return prefix+JSON.stringify(pathToFileURL(/\.tsx?$/.test(absolute)?compile(absolute):absolute).href);
  });
  writeFileSync(target,ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
  return target;
 }
 const routes={};
 for(const name of ['workflow-records','packaging-batches','physical-packaging','sterile-dispatches'])routes[name]=await import(pathToFileURL(compile(path.join(root,'app/api',name,'route.ts'))).href);
 const sessions=Object.fromEntries(Object.values(actor).map(id=>{
  const token=randomUUID();sql.prepare("INSERT INTO app_sessions(id,user_id,expires_at) VALUES(?,?,datetime('now','+2 hours'))").run(token,id);
  return [id,token];
 }));
 async function call(user,name,expected,payload,key=randomUUID()){
  const request=new Request('https://fixture.invalid/api/'+name,{method:payload?'POST':'GET',headers:{cookie:'bpa_session='+sessions[user],'content-type':'application/json','idempotency-key':key},...(payload?{body:JSON.stringify(payload)}:{})});
  const response=await routes[name][payload?'POST':'GET'](request);
  const body=await response.json();
  assert.equal(response.status,expected,JSON.stringify(body));
  return body;
 }
 const lot='SYN-HANDOFF-LOT',date='1405/08/01',flowVersion=PHYSICAL_PACKAGING_VERSION;
 const stock=(warehouse,id)=>sql.prepare('SELECT COALESCE(SUM(current_qty),0) n FROM inventory_items WHERE warehouse_id=? AND catalog_item_id=?').get(warehouse,id).n;
 const options=await routes['workflow-records'].GET(new Request('https://fixture.invalid/api/workflow-records?action=output-warehouses',{headers:{cookie:'bpa_session='+sessions[actor.assembly]}}));
 assert.equal(options.status,200);assert.ok((await options.json()).warehouses.some(w=>w.code==='PACKING'&&w.id==='G'));
 const produce={formType:'production',recordMode:'operational',planId:'PLAN',productionOrderId:'ORDER',bomRevisionId:'SYN-BOM',bomRevisionNo:1,productName:'محصول آزمون',workDate:date,totalCount:2,acceptedCount:2,repairedCount:0,scrapCount:0,rejectedCount:0,outputWarehouseId:'G',outputLotNumber:lot};
 const postKey=randomUUID();
 await call(actor.assembly,'workflow-records',400,{...produce,outputWarehouseId:'P'});
 const created=await call(actor.assembly,'workflow-records',201,produce,postKey);
 await call(actor.assembly,'workflow-records',201,produce,postKey);
 const release=sql.prepare("SELECT id,lot_number,target_warehouse_id FROM quality_releases WHERE source_type='production' AND source_record_id=?").get(created.record.id);
 assert.equal(release.lot_number,lot);assert.equal(release.target_warehouse_id,'G');
 assert.equal(stock('G','C-F'),0);
 const incoming=await call(actor.packing,'packaging-batches',200);
 assert.ok(incoming.pendingReceipts.some(q=>q.id===release.id&&q.canReceive));
 const receive={action:'receive',sourceReleaseId:release.id,receivedQty:2},receiveKey=randomUUID();
 await call(actor.final,'packaging-batches',403,receive);
 await call(actor.packing,'packaging-batches',201,receive,receiveKey);
 await call(actor.packing,'packaging-batches',201,receive,receiveKey);
 assert.equal(stock('G','C-F'),2);
 assert.equal(sql.prepare('SELECT qc_status FROM quality_releases WHERE id=?').get(release.id).qc_status,'pending_qc');
 const pack={flowVersion,sourceReleaseId:release.id,finalLot:lot,packagingDate:date,packedQty:2,consumptions:[{bomLineId:'BOX',inventoryItemId:'I-B'}]},packKey=randomUUID();
 sql.exec("UPDATE warehouses SET keeper_user_id='usr-ghavamzadeh' WHERE id='P'");
 await call(actor.packing,'packaging-batches',403,pack);
 assert.equal(stock('G','C-F'),2);assert.equal(stock('P','C-B'),3);
 sql.exec("UPDATE warehouses SET keeper_user_id='usr-danesh' WHERE id='P'");
 await call(actor.packing,'packaging-batches',201,pack,packKey);
 await call(actor.packing,'packaging-batches',201,pack,packKey);
 assert.equal(stock('G','C-F'),0);assert.equal(stock('P','C-B'),2);assert.equal(stock('F','C-F'),0);
 const queue=await call(actor.final,'physical-packaging',200);
 assert.equal(queue.canRecord,true);
 const batch=queue.batches.find(b=>b.finalLot===lot);
 const count={action:'receive-carton',flowVersion,batchId:batch.packaging_batch_id,receivedQty:2};
 await call(actor.packing,'physical-packaging',403,count);
 await call(actor.final,'physical-packaging',201,count);
 assert.equal(stock('F','C-F'),0);
 const finish={action:'complete-carton',flowVersion,batchId:batch.packaging_batch_id,completionDate:date,materials:{CARTON:'I-C'}},finishKey=randomUUID();
 await call(actor.final,'physical-packaging',201,finish,finishKey);
 await call(actor.final,'physical-packaging',201,finish,finishKey);
 assert.equal(stock('R','C-C'),2);assert.equal(stock('F','C-F'),2);
 const sterile=await call(actor.final,'sterile-dispatches',200);
 assert.equal(sterile.permissions.canCreate,true);
 const item=sterile.items.find(i=>i.lotNumber===lot);
 assert.equal(item.warehouseId,'F');
 await call(actor.packing,'sterile-dispatches',403);
 const dispatch={inventoryItemId:item.id,quantity:2,dispatchDate:date,destinationName:'آزمون ایزوله',recipientName:'آزمون ایزوله'},dispatchKey=randomUUID();
 // A concurrent edit after the item read must not debit the new identity
 // while writing the old identity to the sterile case and movement.
 const batchWrite=db.batch.bind(db);
 for(const [field,value] of [['lot_number','SYN-CHANGED'],['item_name','محصول دیگر'],['catalog_item_id','C-B'],['unit','بسته']]){
  const original=sql.prepare('SELECT * FROM inventory_items WHERE id=?').get(item.id);
  db.batch=async statements=>{
   if(statements.some(s=>s.sql.includes('INSERT INTO sterile_dispatches'))){
    db.batch=batchWrite;
    sql.prepare('UPDATE inventory_items SET '+field+'=? WHERE id=?').run(value,item.id);
   }
   return batchWrite(statements);
  };
  await call(actor.final,'sterile-dispatches',409,dispatch,dispatchKey);
  const updated=sql.prepare('SELECT * FROM inventory_items WHERE id=?').get(item.id);
  assert.equal(updated[field],value);
  assert.equal(updated.current_qty,2);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM sterile_dispatches').get().n,0);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM sterile_dispatch_events').get().n,0);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE item_id=? AND movement_type='out'").get(item.id).n,0);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM operation_requests WHERE request_key=?').get(dispatchKey).n,0);
  sql.prepare('UPDATE inventory_items SET '+field+'=? WHERE id=?').run(original[field],item.id);
 }
 const sent=await call(actor.final,'sterile-dispatches',201,dispatch,dispatchKey);
 const replay=await call(actor.final,'sterile-dispatches',201,dispatch,dispatchKey);
 assert.equal(replay.replayed,true);
 assert.equal(replay.dispatches[0].id,sent.dispatches[0].id);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM sterile_dispatch_events').get().n,1);
 assert.equal(stock('F','C-F'),0);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM sterile_dispatches WHERE inventory_item_id=? AND lot_number=?').get(item.id,lot).n,1);
 assert.deepEqual(sql.prepare("SELECT movement_type,quantity FROM inventory_movements WHERE item_id=? ORDER BY rowid").all(item.id).map(r=>[r.movement_type,r.quantity]),[['in',2],['out',2]]);
});
