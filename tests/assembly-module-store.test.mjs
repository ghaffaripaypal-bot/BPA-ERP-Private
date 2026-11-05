import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {readModuleDefinitions,saveModuleDefinitions,definitionRevisionGuard} from '../app/lib/assembly-module-store.mjs';
let sql;
const db={prepare(q){let a=[];return{bind(...v){a=v;return this},async first(){return sql.prepare(q).get(...a)||null},async all(){return{results:sql.prepare(q).all(...a)}},async run(){return sql.prepare(q).run(...a)}}},async batch(ss){sql.exec('BEGIN IMMEDIATE');try{for(const s of ss)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
function fixture(schema=true){sql?.close();sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE audit_events(id TEXT,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,before_data TEXT,after_data TEXT,created_by_user_id TEXT,created_by_name TEXT)');if(schema)sql.exec(readFileSync(new URL('../drizzle/0123_assembly_module_definitions.sql',import.meta.url),'utf8'));}
const user={id:'test-manager',displayName:'مدیر آزمایشی'},permissions={canManage:true,canCreate:true};
test('publisher and local additive migration match, replay is idempotent and creates no business rows',()=>{fixture(false);const migration=readFileSync(new URL('../drizzle/0123_assembly_module_definitions.sql',import.meta.url),'utf8');assert.equal(readFileSync(new URL('../deployment/node-host/release-migrations/0123_assembly_module_definitions.sql',import.meta.url),'utf8'),migration);sql.exec(migration);sql.exec(migration);const tables=sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'assembly_module_%'").all();assert.equal(tables.length,11);for(const {name}of tables)assert.equal(sql.prepare('SELECT COUNT(*) n FROM '+name).get().n,0);assert.equal(sql.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name='inventory_items'").get().n,0);});
test('partial schema never enables stock execution or settings writes',async()=>{fixture(false);sql.exec('CREATE TABLE assembly_module_head(singleton INTEGER,revision_id TEXT)');assert.equal((await readModuleDefinitions(db)).schemaReady,false);});
test('read-only defaults require no schema, writes fail closed without migration',async()=>{fixture(false);const read=await readModuleDefinitions(db);assert.equal(read.schemaReady,false);assert.equal(read.modules.length,57);assert.equal(sql.prepare("SELECT count(*) n FROM sqlite_master WHERE name LIKE 'assembly_module_%'").get().n,0);await assert.rejects(()=>saveModuleDefinitions(db,user,{baseRevisionId:read.revisionId,modules:read.modules,reason:'تغییر آزمایشی'},permissions),e=>e.status===503);});
test('definition save is permission checked, immutable, audited and compare-and-swap',async()=>{fixture();const first=await readModuleDefinitions(db);const modules=structuredClone(first.modules);modules[0].inputs[0].quantity=2;
 await assert.rejects(()=>saveModuleDefinitions(db,user,{baseRevisionId:first.revisionId,modules,reason:'ویرایش آزمایشی'},{canManage:false}),e=>e.status===403);
 const second=await saveModuleDefinitions(db,user,{baseRevisionId:first.revisionId,modules,reason:'ویرایش آزمایشی'},permissions);assert.notEqual(first.revisionId,second.revisionId);assert.equal(second.modules[0].inputs[0].quantity,2);assert.equal(sql.prepare('SELECT count(*) n FROM audit_events').get().n,1);
 await assert.rejects(()=>saveModuleDefinitions(db,user,{baseRevisionId:first.revisionId,modules,reason:'نسخه کهنه'},permissions),e=>e.status===409);
 await assert.rejects(()=>db.batch([definitionRevisionGuard(db,first.revisionId)]));
 assert.equal((await readModuleDefinitions(db)).revisionId,second.revisionId);
 assert.throws(()=>sql.prepare('UPDATE assembly_module_revisions SET definitions_json=?').run('[]'));
});
test('settings cannot alter physical kind, recoverable outputs, source or immutable identity',async()=>{fixture();const first=await readModuleDefinitions(db);
 for(const change of [m=>{m[0].kind='qc';m[0].inputs=[]},m=>m.find(d=>d.kind==='disassembly').outputs[0].quantity=2,m=>m[0].source='invented',m=>m.shift()]){const modules=structuredClone(first.modules);change(modules);await assert.rejects(()=>saveModuleDefinitions(db,user,{baseRevisionId:first.revisionId,modules,reason:'تغییر نامعتبر'},permissions),e=>e.status===422);}
 assert.equal(sql.prepare('SELECT count(*) n FROM assembly_module_revisions').get().n,0);
});
