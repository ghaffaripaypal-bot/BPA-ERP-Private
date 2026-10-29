import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readNailExtension,nailInputs,nailExtensionStatements} from '../app/lib/assembly-nail-extension.mjs';

const version='FLOW-1', nail='trocar:مونتاژ ناخنی';
const parents=['trocar:پیش تولید ولو 4 تکه','trocar:پیش تولید ولو یک تکه'];
const raw=[
 ['سیلیکون ناخنی','ET035','CAT-6EFE9BD6-B',4],
 ['سیلیکون کف','ET038','CAT-71903798-F',1],
 ['هولدر کف سایز 10/12','ET041','CAT-22090EAC-9',1],
 ['سیلیکون 4تکه','ET036','C36',4],['سیلیکون یک تکه','ET078','C78',1],
 ['سیلیکون ساپورت','ET037','C37',1],['هولدر نهایی سایز 10/12','ET040','C40',1],['هولدر میانی سایز 10/12','ET039','C39',1],
];
function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec(`CREATE TABLE assembly_flow_versions(id TEXT PRIMARY KEY,manifest_hash TEXT,cutoff TEXT);
 CREATE TABLE assembly_flow_entities(version_id TEXT,entity_key TEXT,family TEXT,name TEXT,kind TEXT,catalog_id TEXT,catalog_code TEXT,unit TEXT,stock_status TEXT,PRIMARY KEY(version_id,entity_key));
 CREATE TABLE assembly_flow_inputs(version_id TEXT,parent_key TEXT,component_key TEXT,quantity REAL,source_row INTEGER,PRIMARY KEY(version_id,parent_key,component_key));
 CREATE TABLE inventory_catalog(id TEXT PRIMARY KEY,code TEXT,name TEXT,base_unit TEXT,is_active INTEGER);
 CREATE TABLE record_operation_details(record_id TEXT PRIMARY KEY,details_json TEXT);
 CREATE TABLE inventory_items(id TEXT PRIMARY KEY,current_qty REAL);
 INSERT INTO inventory_items VALUES('STOCK',100);
 INSERT INTO record_operation_details VALUES('NAIL','{"existing":"preserved"}'),('PARENT','{}');`);
 sql.prepare('INSERT INTO assembly_flow_versions VALUES(?,?,?)').run(version,'source-manifest','1405/07/29');
 for(const [name,code,id] of raw){
  sql.prepare('INSERT INTO inventory_catalog VALUES(?,?,?,?,1)').run(id,code,name,'عدد');
  sql.prepare('INSERT INTO assembly_flow_entities VALUES(?,?,?,?,?,?,?,?,?)').run(version,'trocar:'+name,'trocar',name,'raw',id,code,'عدد','linked');
 }
 for(const parent of parents)sql.prepare('INSERT INTO assembly_flow_entities VALUES(?,?,?,?,?,?,?,?,?)').run(version,parent,'trocar',parent.slice(7),'module','','','عدد','linked');
 for(const [pi,indices] of [[0,[0,3,5,2,6,7,1]],[1,[0,4,5,2,6,7,1]]])for(const [offset,index] of indices.entries()){
  sql.prepare('INSERT INTO assembly_flow_inputs VALUES(?,?,?,?,?)').run(version,parents[pi],'trocar:'+raw[index][0],raw[index][3],112+pi*7+offset);
 }
 const db={prepare(query){let args=[];return{bind(...values){args=values;return this;},async first(){return sql.prepare(query).get(...args)||null;},async all(){return{results:sql.prepare(query).all(...args)};},async run(){return sql.prepare(query).run(...args);}};},async batch(statements){sql.exec('BEGIN');try{for(const s of statements)await s.run();sql.exec('COMMIT');}catch(error){sql.exec('ROLLBACK');throw error;}}};
 return {sql,db,inputs:parent=>sql.prepare('SELECT e.*,i.quantity,i.source_row FROM assembly_flow_inputs i JOIN assembly_flow_entities e ON e.version_id=i.version_id AND e.entity_key=i.component_key WHERE i.version_id=? AND i.parent_key=? ORDER BY i.source_row').all(version,parent)};
}

test('read and preview expose the approved subassembly without installing it or mutating old recipes',async t=>{
 const {sql,db,inputs}=fixture(t),before=sql.prepare('SELECT total_changes() n').get().n;
 const ctx=await readNailExtension(db,version);assert.ok(ctx);
 assert.equal(ctx.entity.entity_key,nail);assert.equal(ctx.routeOption.entityKey,nail);
 assert.deepEqual(nailInputs(ctx,ctx.entity,[]).map(e=>[e.catalog_code,e.quantity]),[['ET035',4],['ET038',1],['ET041',1]]);
 const source=inputs(parents[0]),copy=structuredClone(source),effective=nailInputs(ctx,{entity_key:parents[0]},source);
 assert.deepEqual(effective.map(e=>[e.catalog_code||e.entity_key,e.quantity]).sort(),[['ET036',4],['ET037',1],['ET039',1],['ET040',1],[nail,1]].sort());
 assert.deepEqual(source.map(e=>({...e})),copy);assert.equal(nailInputs(ctx,{entity_key:'unrelated'},source),source);
 assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_flow_entities WHERE entity_key=?').get(nail).n,0);
});

test('missing or ambiguous source quantities and current catalog identities cannot enable the extension',async t=>{
 for(const mutation of ["UPDATE assembly_flow_inputs SET quantity=3 WHERE source_row=112","DELETE FROM assembly_flow_inputs WHERE source_row=125","UPDATE inventory_catalog SET base_unit='گرم' WHERE code='ET041'","UPDATE inventory_catalog SET is_active=0 WHERE code='ET035'","INSERT INTO inventory_catalog VALUES('DUP','ET038','دیگر','عدد',1)"]){
  const f=fixture(t);f.sql.exec(mutation);assert.equal(await readNailExtension(f.db,version),null,mutation);
 }
});

test('lazy installation adds only the new entity and its three edges and preserves other record details',async t=>{
 const {sql,db}=fixture(t),ctx=await readNailExtension(db,version);
 const old=sql.prepare('SELECT * FROM assembly_flow_inputs ORDER BY parent_key,component_key').all(),catalog=sql.prepare('SELECT COUNT(*) n FROM inventory_catalog').get().n;
 const statements=nailExtensionStatements(db,ctx,'NAIL');
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_flow_entities WHERE entity_key=?').get(nail).n,0);
 await db.batch(statements);await db.batch(nailExtensionStatements(db,ctx,'NAIL'));
 assert.deepEqual(sql.prepare('SELECT * FROM assembly_flow_inputs WHERE parent_key<>? ORDER BY parent_key,component_key').all(nail),old);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_flow_inputs WHERE parent_key=?').get(nail).n,3);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM inventory_catalog').get().n,catalog);
 assert.equal(sql.prepare('SELECT current_qty FROM inventory_items').get().current_qty,100);
 const details=JSON.parse(sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get('NAIL').details_json);
 assert.equal(details.existing,'preserved');assert.equal(details.assemblyNailExtension.versionId,version);assert.equal(details.assemblyNailExtension.rule,ctx.rule);
 assert.ok(details.assemblyNailExtension.source);
 assert.ok(await readNailExtension(db,version));
});

test('parent markers require an installed complete nail route and never install one themselves',async t=>{
 const {sql,db}=fixture(t),ctx=await readNailExtension(db,version);
 await assert.rejects(db.batch(nailExtensionStatements(db,ctx,'PARENT',{install:false})));
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_flow_entities WHERE entity_key=?').get(nail).n,0);
 await db.batch(nailExtensionStatements(db,ctx,'NAIL'));
 await db.batch(nailExtensionStatements(db,ctx,'PARENT',{install:false}));
 assert.equal(JSON.parse(sql.prepare("SELECT details_json FROM record_operation_details WHERE record_id='PARENT'").get().details_json).assemblyNailExtension.rule,ctx.rule);
});

test('catalog or source drift between preview and commit rolls back the whole production transaction',async t=>{
 for(const mutation of ["UPDATE inventory_catalog SET code='WRONG' WHERE code='ET041'","UPDATE assembly_flow_inputs SET quantity=2 WHERE source_row=119","UPDATE assembly_flow_versions SET manifest_hash='changed'"]){
  const {sql,db}=fixture(t),ctx=await readNailExtension(db,version),ss=nailExtensionStatements(db,ctx,'NAIL');sql.exec(mutation);
  await assert.rejects(db.batch([db.prepare("UPDATE inventory_items SET current_qty=90 WHERE id='STOCK'"),...ss]));
  assert.equal(sql.prepare('SELECT current_qty FROM inventory_items').get().current_qty,100);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_flow_entities WHERE entity_key=?').get(nail).n,0);
 }
});

test('an existing or concurrent conflicting nail identity cannot be overwritten',async t=>{
 const {sql,db}=fixture(t),ctx=await readNailExtension(db,version),ss=nailExtensionStatements(db,ctx,'NAIL');
 sql.prepare('INSERT INTO assembly_flow_entities VALUES(?,?,?,?,?,?,?,?,?)').run(version,nail,'trocar','دیگر','module','','','عدد','linked');
 assert.equal(await readNailExtension(db,version),null);await assert.rejects(db.batch(ss));
 assert.equal(sql.prepare('SELECT name FROM assembly_flow_entities WHERE entity_key=?').get(nail).name,'دیگر');
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_flow_inputs WHERE parent_key=?').get(nail).n,0);
});

test('missing record details and a different historical marker cannot silently receive a new recipe',async t=>{
 const {sql,db}=fixture(t),ctx=await readNailExtension(db,version);
 await assert.rejects(db.batch(nailExtensionStatements(db,ctx,'MISSING')));
 sql.prepare("UPDATE record_operation_details SET details_json=? WHERE record_id='NAIL'").run(JSON.stringify({assemblyNailExtension:{rule:'other',versionId:version}}));
 await assert.rejects(db.batch(nailExtensionStatements(db,ctx,'NAIL')));
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_flow_entities WHERE entity_key=?').get(nail).n,0);
});
