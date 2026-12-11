import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {planInjectionMaterialFifo, planInjectionMaterialRevision, injectionMaterialAllocationStatements, injectionMaterialRevisionStatements} from '../app/lib/injection-material-fifo.mjs';
import {prepareInjectionMaterialBackup} from '../app/lib/injection-material-fifo-backup.mjs';

const row=(id,catalogItemId,deliveredAt,deliveredKg,consumedKg=0)=>({id,catalogItemId,deliveredAt,deliveredKg,consumedKg,status:'delivered'});

test('backup cannot erase or rewrite allocation history and accepts a pre-ledger snapshot only when empty',async()=>{
 const names=['workflow_records','injection_material_requests','injection_material_allocations'];
 const event={id:'e',workflow_record_id:'w',request_id:'r',revision_no:0,quantity_delta_kg:2,material_item_id:'i',material_lot:'lot',created_by_user_id:'u',created_by_name:'name'};
 const data={workflow_records:[{id:'w',form_type:'injection',material_kg:2}],injection_material_requests:[{id:'r',material_item_id:'i',material_lot:'lot',consumed_kg:2}],injection_material_allocations:[event]};
 const snapshot={tables:names,data},invalid=message=>{throw Error(message)};
 const unused={};
 assert.equal(await prepareInjectionMaterialBackup(unused,snapshot,snapshot,names,invalid),snapshot);
 const erased={tables:names,data:{...data,injection_material_allocations:[]}};
 await assert.rejects(()=>prepareInjectionMaterialBackup(unused,erased,snapshot,names,invalid));
 await assert.rejects(()=>prepareInjectionMaterialBackup(unused,snapshot,snapshot,['workflow_records'],invalid));
 const old={tables:names.slice(0,2),data:{workflow_records:[],injection_material_requests:[]}};
 const empty={tables:names,data:{...old.data,injection_material_allocations:[]}};
 assert.deepEqual((await prepareInjectionMaterialBackup(unused,old,empty,names,invalid)).data.injection_material_allocations,[]);
 await assert.rejects(()=>prepareInjectionMaterialBackup(unused,old,snapshot,names,invalid));
});

test('allocation migration keeps events immutable and versions separate',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE workflow_records(id TEXT PRIMARY KEY);CREATE TABLE injection_material_requests(id TEXT PRIMARY KEY);');
 const script=readFileSync(new URL('../drizzle/0125_injection_material_allocations.sql',import.meta.url),'utf8');
 assert.equal(script,readFileSync(new URL('../deployment/node-host/release-migrations/0125_injection_material_allocations.sql',import.meta.url),'utf8'));
 db.exec(script);db.exec(script);
 db.exec("INSERT INTO workflow_records VALUES('w');INSERT INTO injection_material_requests VALUES('r');INSERT INTO injection_material_allocations(id,workflow_record_id,request_id,revision_no,quantity_delta_kg,material_item_id,created_by_user_id,created_by_name) VALUES('e0','w','r',0,2,'item','u','user'),('e1','w','r',1,-1,'item','u','user')");
 assert.throws(()=>db.exec("UPDATE injection_material_allocations SET quantity_delta_kg=3 WHERE id='e0'"),/IMMUTABLE/);
 assert.throws(()=>db.exec("DELETE FROM injection_material_allocations WHERE id='e0'"),/IMMUTABLE/);
 assert.equal(db.prepare('SELECT SUM(quantity_delta_kg) n FROM injection_material_allocations').get().n,1);db.close();
});

test('allocates the selected delivery first, then the oldest matching one, without mixing other materials',()=>{
 const selected=row('new','A','2026-02-01',4), old=row('old','A','2026-01-01',5,1), other=row('other','B','2025-01-01',100);
 assert.deepEqual(planInjectionMaterialFifo([selected,old,other],'new',6).allocations,[{requestId:'new',quantity:4},{requestId:'old',quantity:2}]);
});

test('two parts sharing one material keep consumption on the reported part, then spill to the older one',()=>{
 const canola=row('canola','PC','2026-01-01',25), shira=row('shira','PC','2026-02-01',25);
 assert.deepEqual(planInjectionMaterialFifo([canola,shira],'shira',5).allocations,[{requestId:'shira',quantity:5}]);
 assert.deepEqual(planInjectionMaterialFifo([canola,shira],'shira',30).allocations,[{requestId:'shira',quantity:25},{requestId:'canola',quantity:5}]);
 assert.throws(()=>planInjectionMaterialFifo([canola,shira],'shira',51),/INSUFFICIENT/);
 assert.deepEqual(planInjectionMaterialFifo([canola,shira],'canola',5).allocations,[{requestId:'canola',quantity:5}]);
});

test('returned material with unknown supplier Lot stays within its physical receipt cohort',()=>{
 const known={...row('earlier','A','2026-01-01',10),materialLot:'KNOWN'};
 const returned={...row('anonymous','A','2026-02-01',3),returnOriginId:'receipt-1'};
 const otherReturn={...row('other','A','2026-01-02',9),returnOriginId:'receipt-2'};
 const rows=[known,returned,otherReturn];
 assert.deepEqual(planInjectionMaterialFifo(rows,'anonymous',2).allocations,[{requestId:'anonymous',quantity:2}]);
 assert.deepEqual(planInjectionMaterialFifo(rows,'earlier',2).allocations,[{requestId:'earlier',quantity:2}]);
 assert.throws(()=>planInjectionMaterialFifo(rows,'anonymous',4),/INSUFFICIENT/);
 assert.throws(()=>planInjectionMaterialRevision(rows,'anonymous',[{requestId:'earlier',quantity:1}],1),/ALLOCATION/);
});

test('allocation and provenance commit together and stale plans roll back',async()=>{
 const sql=new DatabaseSync(':memory:');
 sql.exec(`CREATE TABLE inventory_items(id TEXT PRIMARY KEY,catalog_item_id TEXT,warehouse_id TEXT);
 CREATE TABLE warehouses(id TEXT PRIMARY KEY,code TEXT,is_active INTEGER);
 CREATE TABLE inventory_catalog(id TEXT PRIMARY KEY,is_active INTEGER);
 CREATE TABLE injection_material_requests(id TEXT PRIMARY KEY,material_item_id TEXT,material_lot TEXT,delivered_at TEXT,delivered_kg REAL,consumed_kg REAL,status TEXT);
 CREATE TABLE audit_events(id TEXT PRIMARY KEY,entity_type TEXT,entity_id TEXT,action TEXT,after_data TEXT);
 CREATE TABLE injection_material_allocations(id TEXT PRIMARY KEY,workflow_record_id TEXT,request_id TEXT,revision_no INTEGER,quantity_delta_kg REAL,material_item_id TEXT,material_lot TEXT,created_by_user_id TEXT,created_by_name TEXT,UNIQUE(workflow_record_id,request_id,revision_no));
 INSERT INTO warehouses VALUES('raw','WH-RAW',1);INSERT INTO inventory_catalog VALUES('a',1);
 INSERT INTO inventory_items VALUES('one','a','raw'),('two','a','raw');
 INSERT INTO injection_material_requests VALUES('one','one','lot-1','2026-01-01',4,0,'delivered'),('two','two','lot-2','2026-02-01',4,0,'delivered');`);
 const db={prepare(q){let args=[];return{bind(...v){args=v;return this;},async all(){return {results:sql.prepare(q).all(...args)}},run(){const s=sql.prepare(q);return s.columns().length?s.all(...args):s.run(...args)}}}};
 const actor={id:'operator',displayName:'Operator'};
 const stale=await injectionMaterialAllocationStatements(db,'two',5,'workflow',actor);
 sql.exec("UPDATE injection_material_requests SET consumed_kg=1 WHERE id='one'");
 assert.throws(()=>{sql.exec('BEGIN');try{stale.statements.forEach(s=>s.run());sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}});
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_material_allocations').get().n,0);
 const beforeDelivery=await injectionMaterialAllocationStatements(db,'two',5,'workflow',actor);
 sql.exec("INSERT INTO inventory_items VALUES('zero','a','raw'); INSERT INTO injection_material_requests VALUES('zero','zero','lot-0','2025-12-01',1,0,'delivered')");
 assert.throws(()=>{sql.exec('BEGIN');try{beforeDelivery.statements.forEach(s=>s.run());sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}});
 sql.exec("DELETE FROM injection_material_requests WHERE id='zero'; DELETE FROM inventory_items WHERE id='zero'");
 const fresh=await injectionMaterialAllocationStatements(db,'two',5,'workflow',actor);
 sql.exec('BEGIN');fresh.statements.forEach(s=>s.run());sql.exec('COMMIT');
 assert.deepEqual(sql.prepare('SELECT request_id,quantity_delta_kg,material_lot FROM injection_material_allocations ORDER BY request_id').all().map(x=>({...x})),[{request_id:'one',quantity_delta_kg:1,material_lot:'lot-1'},{request_id:'two',quantity_delta_kg:4,material_lot:'lot-2'}]);
 assert.equal(sql.prepare('SELECT SUM(consumed_kg) n FROM injection_material_requests').get().n,6);
 const revision=await injectionMaterialRevisionStatements(db,'two',5,3,'workflow',1,actor);
 sql.exec('BEGIN');revision.statements.forEach(s=>s.run());sql.exec('COMMIT');
 assert.equal(sql.prepare('SELECT SUM(consumed_kg) n FROM injection_material_requests').get().n,4);
 assert.deepEqual(sql.prepare('SELECT request_id,quantity_delta_kg FROM injection_material_allocations WHERE revision_no=1 ORDER BY request_id').all().map(x=>({...x})),[{request_id:'one',quantity_delta_kg:-1},{request_id:'two',quantity_delta_kg:-1}]);
 const beforeLateReturn=await injectionMaterialAllocationStatements(db,'two',2,'before-return',actor);
 sql.exec(`INSERT INTO audit_events VALUES('late','injection_material_request','two','settle_late_return','{"totalReturnedKg":1}')`);
 assert.throws(()=>{sql.exec('BEGIN');try{beforeLateReturn.statements.forEach(s=>s.run());sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}});
 await assert.rejects(injectionMaterialAllocationStatements(db,'two',4,'after-return',actor),/INJECTION_MATERIAL_INSUFFICIENT/);
 sql.exec("DELETE FROM audit_events WHERE id='late'");
 const fenced=await injectionMaterialAllocationStatements(db,'two',1,'workflow-fence',actor);
 sql.exec("UPDATE injection_material_requests SET consumed_kg=0.5 WHERE id='two'");
 assert.throws(()=>{sql.exec('BEGIN');try{fenced.statements.forEach(s=>s.run());sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}});
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM injection_material_allocations WHERE workflow_record_id='workflow-fence'").get().n,0);
 sql.close();
});

test('a report for the second part draws its own document before the older first-part document',async()=>{
 const sql=new DatabaseSync(':memory:');
 sql.exec(`CREATE TABLE inventory_items(id TEXT PRIMARY KEY,catalog_item_id TEXT,warehouse_id TEXT);
 CREATE TABLE warehouses(id TEXT PRIMARY KEY,code TEXT,is_active INTEGER);
 CREATE TABLE inventory_catalog(id TEXT PRIMARY KEY,is_active INTEGER);
 CREATE TABLE injection_material_requests(id TEXT PRIMARY KEY,material_item_id TEXT,material_lot TEXT,delivered_at TEXT,delivered_kg REAL,consumed_kg REAL,status TEXT);
 CREATE TABLE audit_events(id TEXT PRIMARY KEY,entity_type TEXT,entity_id TEXT,action TEXT,after_data TEXT);
 CREATE TABLE injection_material_allocations(id TEXT PRIMARY KEY,workflow_record_id TEXT,request_id TEXT,revision_no INTEGER,quantity_delta_kg REAL,material_item_id TEXT,material_lot TEXT,created_by_user_id TEXT,created_by_name TEXT,UNIQUE(workflow_record_id,request_id,revision_no));
 INSERT INTO warehouses VALUES('raw','WH-RAW',1);INSERT INTO inventory_catalog VALUES('pc',1);
 INSERT INTO inventory_items VALUES('mat-canola','pc','raw'),('mat-shira','pc','raw');
 INSERT INTO injection_material_requests VALUES('canola','mat-canola','LOT-C','2026-01-01',25,0,'delivered'),('shira','mat-shira','LOT-S','2026-02-01',25,0,'delivered');`);
 const db={prepare(q){let args=[];return{bind(...v){args=v;return this;},async all(){return {results:sql.prepare(q).all(...args)}},run(){const s=sql.prepare(q);return s.columns().length?s.all(...args):s.run(...args)}}}};
 const actor={id:'operator',displayName:'Operator'};
 const commit=async(selectedId,quantity,workflowId)=>{const plan=await injectionMaterialAllocationStatements(db,selectedId,quantity,workflowId,actor);sql.exec('BEGIN');plan.statements.forEach(s=>s.run());sql.exec('COMMIT');return plan;};
 const first=await commit('shira',5,'work-first');
 assert.deepEqual(first.allocations,[{requestId:'shira',quantity:5}]);
 assert.deepEqual(sql.prepare('SELECT id,consumed_kg FROM injection_material_requests ORDER BY id').all().map(x=>({...x})),[{id:'canola',consumed_kg:0},{id:'shira',consumed_kg:5}]);
 const spill=await commit('shira',30,'work-spill');
 assert.deepEqual(spill.allocations,[{requestId:'shira',quantity:20},{requestId:'canola',quantity:10}]);
 assert.deepEqual(sql.prepare('SELECT id,consumed_kg FROM injection_material_requests ORDER BY id').all().map(x=>({...x})),[{id:'canola',consumed_kg:10},{id:'shira',consumed_kg:25}]);
 assert.equal(sql.prepare('SELECT SUM(consumed_kg) n FROM injection_material_requests').get().n,35);
 await assert.rejects(()=>commit('shira',16,'work-empty'),/INSUFFICIENT/);
 sql.close();
});

test('unidentified material remains isolated and insufficient stock fails',()=>{
 const rows=[row('first','','2026-01-01',2),row('second','','2026-02-01',3)];
 assert.deepEqual(planInjectionMaterialFifo(rows,'second',2).allocations,[{requestId:'second',quantity:2}]);
 assert.throws(()=>planInjectionMaterialFifo(rows,'second',4),/INSUFFICIENT/);
});

test('decimal balances use the same precision as saved consumption',()=>{
 const rows=[row('a','A','2026-01-01',0.3,0.1),row('b','A','2026-01-02',0.3,0)];
 assert.deepEqual(planInjectionMaterialFifo(rows,'a',0.3).allocations,[{requestId:'a',quantity:0.2},{requestId:'b',quantity:0.1}]);
});

test('revision virtually releases only its own allocations and preserves source deltas',()=>{
 const rows=[{...row('old','A','2026-01-01',4,4),status:'consumed'},row('new','A','2026-02-01',4,2)];
 const previous=[{requestId:'old',quantity:3},{requestId:'new',quantity:2}];
 const revised=planInjectionMaterialRevision(rows,'new',previous,3);
 assert.deepEqual(revised.allocations,[{requestId:'new',quantity:3}]);
 assert.deepEqual(revised.deltas,[{requestId:'new',quantity:1},{requestId:'old',quantity:-3}]);
 assert.throws(()=>planInjectionMaterialRevision(rows,'new',[{requestId:'old',quantity:5}],3),/ALLOCATION/);
});

test('editing a record whose old share sits on an earlier part re-plans without an extra withdrawal',()=>{
 const rows=[row('canola','PC','2026-01-01',25,5),row('shira','PC','2026-02-01',25,0)];
 const revised=planInjectionMaterialRevision(rows,'shira',[{requestId:'canola',quantity:5}],3);
 assert.deepEqual(revised.allocations,[{requestId:'shira',quantity:3}]);
 assert.deepEqual(revised.deltas,[{requestId:'canola',quantity:-5},{requestId:'shira',quantity:3}]);
 assert.equal(rows[0].consumedKg,5);
});

test('ties are deterministic and invalid or missing delivery dates fail closed',()=>{
 assert.deepEqual(planInjectionMaterialFifo([row('b','A','2026-02-01',1),row('a','A','2026-01-01',1),row('c','A','2026-01-01',1)],'b',3).allocations,[{requestId:'b',quantity:1},{requestId:'a',quantity:1},{requestId:'c',quantity:1}]);
 assert.deepEqual(planInjectionMaterialFifo([row('b','A','2026-02-01',1),row('a','A','2026-01-01T10:00:00+03:30',1),row('c','A','2026-01-01 06:00:00',1)],'b',3).allocations,[{requestId:'b',quantity:1},{requestId:'c',quantity:1},{requestId:'a',quantity:1}]);
 assert.throws(()=>planInjectionMaterialFifo([row('a','A','',2),row('b','A','2026-01-01',2)],'a',1),/DELIVERY_DATE/);
 assert.deepEqual(planInjectionMaterialFifo([row('a','','',2)],'a',1).allocations,[{requestId:'a',quantity:1}]);
});
