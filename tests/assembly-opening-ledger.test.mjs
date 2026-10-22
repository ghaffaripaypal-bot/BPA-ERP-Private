import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {importAssemblyOpening,countAssemblyStock} from '../app/lib/assembly-opening-ledger.mjs';
let sql;
const db={prepare(q){let a=[];return{bind(...v){a=v;return this},async first(){return sql.prepare(q).get(...a)||null},async all(){return{results:sql.prepare(q).all(...a)}},async run(){return sql.prepare(q).run(...a)}}},async batch(ss){sql.exec('BEGIN');try{const out=[];for(const s of ss)out.push(await s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
const user={id:'usr-milad-zamani',displayName:'مدیر'};
const fixture=()=>{sql?.close();sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../drizzle/0088_assembly_opening.sql',import.meta.url),'utf8'));return {schema:1,cutoff:'1405/07/29',policy:'owner-approved-provisional-negative-to-zero',rows:[{itemKey:'trocar:قطعه',family:'trocar',name:'قطعه',rawQuantity:-3,quantity:0,sourceFile:'s.xlsx',sourceSha256:'a'.repeat(64),sourceSheet:'گزارش',sourceCell:'I2',sourceFormula:'SUM(A1:A2)',unit:''}]}};
test('opening is atomic and replay-safe, preserves raw negative provenance without historical production',async()=>{
 const input=fixture();await importAssemblyOpening(db,input,user);await importAssemblyOpening(db,input,user);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_opening_batches').get().n,1);
 assert.equal(sql.prepare('SELECT raw_quantity FROM assembly_opening_rows').get().raw_quantity,-3);
 assert.equal(sql.prepare('SELECT quantity FROM assembly_stock_balances').get().quantity,0);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_stock_events').get().n,0);
});
test('second altered opening and unauthorized import cannot replace baseline',async()=>{
 const input=fixture();await assert.rejects(()=>importAssemblyOpening(db,input,{...user,id:'other'}),/FORBIDDEN/);await importAssemblyOpening(db,input,user);
 await assert.rejects(()=>importAssemblyOpening(db,{...input,rows:[{...input.rows[0],rawQuantity:5,quantity:5}]},user),/CONFLICT/);
 assert.equal(sql.prepare('SELECT quantity FROM assembly_stock_balances').get().quantity,0);
});
test('stocktake correction records before/after and actor, rejects stale edits and repeat request does not count twice',async()=>{
 const input=fixture();await importAssemblyOpening(db,input,user);
 const payload={id:'count-1',itemKey:input.rows[0].itemKey,expectedVersion:0,quantity:7,reason:'شمارش فیزیکی انبار',workDate:'1405/07/30'};
 await countAssemblyStock(db,payload,user);await countAssemblyStock(db,payload,user);
 const event=sql.prepare('SELECT * FROM assembly_stock_events').get();assert.equal(event.before_quantity,0);assert.equal(event.after_quantity,7);assert.equal(event.actor_id,user.id);
 assert.equal(sql.prepare('SELECT current_quantity FROM assembly_stock_balances').get().current_quantity,7);
 await assert.rejects(()=>countAssemblyStock(db,{...payload,id:'other'},user),/CONFLICT/);
 assert.equal(sql.prepare('SELECT quantity,version FROM assembly_stock_balances').get().version,1);
});
test('invalid negative policy or failed insert rolls back whole opening',async()=>{
 const input=fixture();await assert.rejects(()=>importAssemblyOpening(db,{...input,rows:[{...input.rows[0],quantity:-3}]},user),/INVALID/);
 sql.exec("CREATE TRIGGER fail_row BEFORE INSERT ON assembly_opening_rows BEGIN SELECT RAISE(ABORT,'FAILED'); END");await assert.rejects(()=>importAssemblyOpening(db,input,user));assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_opening_batches').get().n,0);
});
test('concurrent identical count retries return the same receipt rather than a false conflict',async()=>{
 const input=fixture();await importAssemblyOpening(db,input,user);
 const payload={id:'same',itemKey:input.rows[0].itemKey,expectedVersion:0,quantity:5,reason:'شمارش همزمان روی کپی',workDate:'1405/07/30'};
 const results=await Promise.allSettled([countAssemblyStock(db,payload,user),countAssemblyStock(db,payload,user)]);
 assert.ok(results.every(r=>r.status==='fulfilled'));
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_stock_events').get().n,1);
});
test('absolute stocktake preserves small accepted count after a large opening balance',async()=>{
 const input=fixture();input.rows[0].rawQuantity=1e12;input.rows[0].quantity=1e12;await importAssemblyOpening(db,input,user);
 await countAssemblyStock(db,{id:'precision',itemKey:input.rows[0].itemKey,expectedVersion:0,quantity:0.00001,reason:'شمارش فیزیکی آزمایشی',workDate:'1405/07/30'},user);
 assert.equal(sql.prepare('SELECT current_quantity FROM assembly_stock_balances').get().current_quantity,0.00001);
});
test('identical retry committed between initial receipt read and version read returns replay receipt',async()=>{
 const input=fixture();await importAssemblyOpening(db,input,user);
 const payload={id:'between-reads',itemKey:input.rows[0].itemKey,expectedVersion:0,quantity:4,reason:'شمارش میان دو خواندن',workDate:'1405/07/30'};
 let intercepted=false;
 const interleaved={...db,prepare(q){const statement=db.prepare(q);if(!q.includes('SELECT * FROM assembly_stock_events')||intercepted)return statement;const first=statement.first;statement.first=async()=>{const old=await first.call(statement);intercepted=true;await countAssemblyStock(db,payload,user);return old;};return statement;}};
 assert.equal((await countAssemblyStock(interleaved,payload,user)).replayed,true);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_stock_events').get().n,1);
});

test('reference count cannot diverge silently after physical inventory is activated',async()=>{const input=fixture();await importAssemblyOpening(db,input,user);sql.exec("CREATE TABLE assembly_flow_versions(id TEXT);INSERT INTO assembly_flow_versions VALUES('ACTIVE')");await assert.rejects(countAssemblyStock(db,{id:'COUNT-LIVE',itemKey:input.rows[0].itemKey,expectedVersion:0,quantity:5,reason:'شمارش تست',workDate:'1405/07/30'},user),/OPERATIONAL/);assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_stock_events').get().n,0);});
