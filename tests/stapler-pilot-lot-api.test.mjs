import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
import * as policy from '../app/lib/stapler-pilot.mjs';
import * as lotPolicy from '../app/lib/packaging-lot.mjs';
const root=new URL('../',import.meta.url),user={id:'usr-danesh',displayName:'تست محلی'};
async function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());for(const file of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));let hook;
 const db={prepare(q){let args=[];return {sql:q,bind(...a){args=a;return this;},async first(){return sql.prepare(q).get(...args)||null},async all(){return {results:sql.prepare(q).all(...args)}},async run(){return {meta:{changes:sql.prepare(q).run(...args).changes}}},args:()=>args}},async batch(ss){if(hook&&ss.some(s=>s.sql.includes('INSERT INTO stapler_pilot_records'))){const h=hook;hook=null;h();}sql.exec('BEGIN');try{const out=ss.map(s=>{const st=sql.prepare(s.sql);return st.columns().length?{results:st.all(...s.args())}:{meta:{changes:st.run(...s.args()).changes}}});sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
 const mod={exports:{}},mocks={'../../../db':{getD1:()=>db},'../../../db/auth':{requireSessionUser:async()=>user,requireRolePermission:async()=>{},isProductionManager:()=>true},'../../../db/audit':{writeAudit:async()=>{}},'../../lib/stapler-pilot.mjs':policy,'../../lib/packaging-lot.mjs':lotPolicy};
 // Load the real route and real local pure helpers. No site, authentication, or SMS is used.
 const source=ts.transpileModule(readFileSync(new URL('app/api/stapler-pilot/route.ts',root),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(source,{module:mod,exports:mod.exports,require:id=>{if(!(id in mocks))throw Error('Unexpected import '+id);return mocks[id]},Request,Response,Date,Intl,crypto,console,Error,URL,Set,Map});
 const api=mod.exports,get=()=>api.GET(new Request('http://localhost/api/stapler-pilot')),post=payload=>api.POST(new Request('http://localhost/api/stapler-pilot',{method:'POST',body:JSON.stringify({action:'record',...payload})}));
 await post({stageId:'invalid'}); // Create only the route's test schema before taking business snapshots.
 sql.exec("INSERT INTO warehouses(id,code,name) VALUES('A','WH-ASSEMBLY','مونتاژ'),('C','WH-CLEAN','کلین‌روم'),('F','WH-FP','نهایی');INSERT INTO stapler_pilot_stages(id,product_id,bom_revision_id,stage_order,stage_name) VALUES('STP-60P-packaging','TEST','TEST',130,'بسته‌بندی')");
 const inputItemIds={};for(const [index,input] of policy.stageById('packaging').inputs.entries()){
  const id='INPUT-'+index,catalogId=input.kind==='wip'?'CAT-'+policy.stageOutputCode(input.name):'C-'+index,code=input.kind==='wip'?policy.stageOutputCode(input.name):'CODE-'+index;
  sql.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,?)').run(catalogId,code,input.name,'عدد');
  sql.prepare('INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES(?,?,?,?,?,?,?)').run(id,input.kind==='wip'?'A':'C',catalogId,input.name,'عدد',input.kind==='wip'?'ASSEMBLY-LOT':'MATERIAL-'+index,10);inputItemIds[input.name]=id;
 }
 const snapshot=()=>JSON.stringify(['inventory_items','inventory_movements','quality_releases','stapler_pilot_records'].map(t=>sql.prepare('SELECT * FROM '+t+' ORDER BY rowid').all()));
 return {sql,get,post,snapshot,inputItemIds,race:fn=>hook=fn};
}
const body=f=>({stageId:'packaging',totalQty:1,acceptedQty:1,scrapQty:0,inputItemIds:f.inputItemIds});

test('AUD04 pilot rejects a nonfinite primary count even in a quality-only stage without stock inputs',async t=>{
 const f=await fixture(t),stage=policy.STAPLER_STAGES.find(stage=>stage.qualityOnly);
 f.sql.prepare('INSERT INTO stapler_pilot_stages(id,product_id,bom_revision_id,stage_order,stage_name) VALUES(?,?,?,?,?)').run('STP-60P-'+stage.id,'TEST','TEST',999,stage.name);
 const before=f.snapshot();
 for(const totalQty of [0,-1,'0','',null,false,[],{},'NaN','Infinity','1e309']){
  const response=await f.post({stageId:stage.id,totalQty,acceptedQty:totalQty,scrapQty:0});assert.equal(response.status,400,String(totalQty)+': '+await response.clone().text());assert.equal(f.snapshot(),before);
 }
 const response=await f.post({stageId:stage.id,totalQty:1,acceptedQty:1,scrapQty:0});assert.equal(response.status,200,await response.clone().text());assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM inventory_items').get().n,Object.keys(f.inputItemIds).length);
});
test('pilot packaging inherits the assembly WIP lot instead of material lots or a generated lot',async t=>{
 const f=await fixture(t),r=await f.post(body(f));assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).lot,'ASSEMBLY-LOT');assert.equal(f.sql.prepare('SELECT output_lot_number FROM stapler_pilot_records').get().output_lot_number,'ASSEMBLY-LOT');assert.equal(f.sql.prepare('SELECT lot_number FROM quality_releases').get().lot_number,'ASSEMBLY-LOT');
});
test('pilot shows and consumes ordinary packing inputs when authenticity has no stock',async t=>{
 const f=await fixture(t),name='برچسب اصالت',label='لیبل محصول';
 const authenticityItemId=f.inputItemIds[name];
 f.sql.prepare('UPDATE inventory_items SET current_qty=0 WHERE id=?').run(authenticityItemId);
 const inputs=Object.fromEntries(Object.entries(f.inputItemIds).filter(([input])=>input!==name));
 const response=await f.get();
 assert.equal(response.status,200,await response.clone().text());
 const current=await response.json();
 const stage=current.stages.find(item=>item.id==='packaging');
 assert.equal(stage.inputs.some(item=>item.name===name),false);
 assert.ok(stage.inputs.some(item=>item.name===label));
 assert.equal(current.mappings.some(item=>item.stageId===stage.id&&item.input===name),false);
 const r=await f.post({...body(f),inputItemIds:inputs});
 assert.equal(r.status,200,await r.clone().text());
 assert.equal((await r.json()).lot,'ASSEMBLY-LOT');
 const trace=JSON.parse(f.sql.prepare('SELECT input_trace_json FROM stapler_pilot_records').get().input_trace_json);
 assert.equal(trace.some(item=>item.itemId===authenticityItemId),false);
 assert.ok(trace.some(item=>item.itemId===f.inputItemIds[label]&&item.qty===1));
 assert.ok(policy.stageById('packaging').inputs.some(item=>item.name===name));
});
test('pilot packaging rejects a fresh or missing source lot without any business mutation',async t=>{
 for(const mode of ['mismatch','blank-source']){const f=await fixture(t),input=body(f);if(mode==='mismatch')input.outputLotNumber='NEW-LOT';else f.sql.exec("UPDATE inventory_items SET lot_number='' WHERE id='INPUT-0'");const before=f.snapshot(),r=await f.post(input);assert.equal(r.status,400,await r.clone().text());assert.match((await r.json()).error,/لات|Lot/);assert.equal(f.snapshot(),before);}
});
test('pilot packaging fences the inherited assembly lot against an intervening identity change',async t=>{
 const f=await fixture(t);f.race(()=>f.sql.exec("UPDATE inventory_items SET lot_number='CONCURRENT' WHERE id='INPUT-0'"));const r=await f.post(body(f));assert.equal(r.status,409,await r.clone().text());assert.equal(f.sql.prepare('SELECT count(*) n FROM quality_releases').get().n,0);assert.equal(f.sql.prepare('SELECT count(*) n FROM inventory_movements').get().n,0);assert.equal(f.sql.prepare('SELECT count(*) n FROM stapler_pilot_records').get().n,0);assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='INPUT-0'").get().current_qty,10);
});
