import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';

const root=new URL('../',import.meta.url),url=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let sql,user,audit,editPermission=true,beforeWrite;
const adapter={prepare(q){let args=[];return{bind(...v){args=v;return this},async first(){return sql.prepare(q).get(...args)||null},async all(){return{results:sql.prepare(q).all(...args)}},async run(){if(beforeWrite && /^(INSERT INTO bom_lines|UPDATE bom_lines SET)/.test(q)){const hook=beforeWrite;beforeWrite=null;hook();}return{meta:{changes:sql.prepare(q).run(...args).changes}}}}},async batch(ss){sql.exec('BEGIN');try{const result=[];for(const s of ss)result.push(await s.run());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}}};
globalThis.__bomLineEdit={adapter,get user(){return user},get editPermission(){return editPermission},audit:async(u,event)=>audit.push(event)};
let source=readFileSync(new URL('app/api/catalog/route.ts',root),'utf8');
for(const [path,code] of [['../../../db','export const getD1=()=>globalThis.__bomLineEdit.adapter'],['../../../db/runtime-schema','export const getRuntimeD1=()=>globalThis.__bomLineEdit.adapter'],['../../../db/auth','export const requireSessionUser=async()=>globalThis.__bomLineEdit.user;export const requireRolePermission=async()=>{};export const isProductionPlanner=()=>true;export const hasRolePermission=async()=>globalThis.__bomLineEdit.editPermission'],['../../../db/audit','export const writeAudit=(...a)=>globalThis.__bomLineEdit.audit(...a)']])source=source.replaceAll(JSON.stringify(path),JSON.stringify(url(code)));
source=source.replace(/["'](\.\.\/\.\.\/lib\/[^"'\n]+\.mjs)["']/g,(_,p)=>JSON.stringify(new URL(p,new URL('app/api/catalog/route.ts',root)).href));
const api=await import(url(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
function setup(){
  sql?.close();sql=new DatabaseSync(':memory:');
  for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
  if(!sql.prepare('PRAGMA table_info(bom_revisions)').all().some(c=>c.name==='bom_name'))sql.exec(`ALTER TABLE bom_revisions ADD COLUMN bom_name TEXT NOT NULL DEFAULT ''`);
  if(!sql.prepare('PRAGMA table_info(bom_lines)').all().some(c=>c.name==='catalog_item_id'))sql.exec(`ALTER TABLE bom_lines ADD COLUMN catalog_item_id TEXT NOT NULL DEFAULT ''`);
  user={id:'usr-milad-zamani',displayName:'مدیر',roleTitle:'مدیر'};audit=[];editPermission=true;beforeWrite=null;
  sql.exec(`INSERT INTO products(id,code,name) VALUES('P','TEST','محصول آزمایشی');INSERT INTO bom_revisions(id,product_id,revision_no,bom_name) VALUES('R','P',1,'BOM 1');INSERT INTO bom_lines(id,bom_revision_id,item_name,quantity,unit,notes) VALUES('L','R','قطعه','2','گرم','یادداشت مرجع');`);
}
const post=body=>api.POST(new Request('http://test.invalid/api/catalog',{method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json'}}));

test('updating a BOM line without notes keeps the stored reference notes', async () => {
  setup();
  const response=await post({action:'update-line',lineId:'L',itemName:'قطعه',itemCode:'',catalogItemId:'',quantity:'3',unit:'گرم'});
  assert.equal(response.status,201,await response.clone().text());
  assert.equal(sql.prepare("SELECT notes,quantity FROM bom_lines WHERE id='L'").get().notes,'یادداشت مرجع');
  assert.equal(sql.prepare("SELECT quantity FROM bom_lines WHERE id='L'").get().quantity,'3');
});

test('linking a catalog item converts quantity when the catalog unit differs', async () => {
  setup();
  sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('C','LOCAL-MASS','ماده آزمون','کیلوگرم',1)");
  const response=await post({action:'update-line',lineId:'L',itemName:'ماده آزمون',itemCode:'LOCAL-MASS',catalogItemId:'C',quantity:'2',unit:'کیلوگرم',notes:'یادداشت مرجع'});
  assert.equal(response.status,201,await response.clone().text());
  const row=sql.prepare("SELECT quantity,unit,notes,catalog_item_id FROM bom_lines WHERE id='L'").get();
  assert.equal(row.unit,'کیلوگرم');
  assert.equal(Number(row.quantity),0.002);
  assert.equal(row.notes,'یادداشت مرجع');
  assert.equal(row.catalog_item_id,'C');
});

test('linking a catalog item keeps the line unit when no approved conversion exists', async () => {
  setup();
  sql.exec("UPDATE bom_lines SET quantity='2',unit='رول' WHERE id='L'");
  sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('C','ROLL-X','برچسب','عدد',1)");
  const response=await post({action:'update-line',lineId:'L',itemName:'برچسب',itemCode:'ROLL-X',catalogItemId:'C',quantity:'2',unit:'عدد',notes:'یادداشت مرجع'});
  assert.equal(response.status,201,await response.clone().text());
  const row=sql.prepare("SELECT quantity,unit,catalog_item_id FROM bom_lines WHERE id='L'").get();
  assert.equal(row.unit,'رول');
  assert.equal(String(row.quantity),'2');
  assert.equal(row.catalog_item_id,'C');
});

test('BOM line editor and catalog link send stored notes on update-line', () => {
  const view=readFileSync(new URL('app/components/workspaces/BomView.tsx',root),'utf8');
  const edit=view.slice(view.indexOf('const editLine'), view.indexOf('const deleteLine'));
  assert.match(edit,/notes:\s*line\.notes|notes:\s*values\.notes/);
  const linkStart=view.indexOf('const updateCatalogLink');
  const link=view.slice(linkStart, view.indexOf('};', view.indexOf('notes: line.notes', linkStart))+2);
  assert.match(link,/notes:\s*line\.notes/);
  assert.match(link,/safeBomAmount/);
});
test('explicit editing keeps the entered amount when the operator selects a new consumption unit',async()=>{
  setup();sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('C','LOCAL-MASS','ماده آزمون','کیلوگرم',1); UPDATE bom_lines SET catalog_item_id='C' WHERE id='L'");
  const response=await post({action:'update-line',explicitConsumptionUnit:true,lineId:'L',itemName:'ماده آزمون',itemCode:'LOCAL-MASS',catalogItemId:'C',quantity:'2',unit:'کیلوگرم'});
  assert.equal(response.status,201);
  const row=sql.prepare("SELECT unit,quantity FROM bom_lines WHERE id='L'").get();
  assert.deepEqual({...row},{unit:'کیلوگرم',quantity:'2'});
});
