import * as localeFormat from '../app/lib/locale-format.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import vm from 'node:vm';
import {safeBomAmount} from '../app/lib/bom-amount.mjs';
import * as bomPolicy from '../app/lib/bom-revision-policy.mjs';
import * as integrity from '../app/lib/factory-integrity.mjs';
import * as operationGuard from '../app/lib/operation-guard.mjs';
import * as systemAccess from '../app/lib/system-access.mjs';
const root=new URL('../',import.meta.url);
function fixture({status='active',withLine=true}={}){
 const sql=new DatabaseSync(':memory:');
 for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 sql.exec("INSERT INTO products(id,code,name) VALUES('SYN-P','SYN-P','Synthetic Product');INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('SYN-R','SYN-P',1,'"+status+"');INSERT INTO production_plans(id,plan_code,plan_month,product_name,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES('SYN-PLAN','SYN-PLAN','1405/08','Synthetic Product',10,'1405/08/01','1405/08/30','SYN-OWNER','Synthetic Owner');INSERT INTO factory_users(id,username,display_name,role_title,pin_hash) VALUES('SYN-OWNER','synthetic.owner','Synthetic Owner','برنامه‌ریزی PPC','fixture'),('SYN-EXEC','synthetic.exec','Synthetic Executor','سرپرست تولید','fixture');");
 if(withLine)sql.exec("INSERT INTO bom_lines(id,bom_revision_id,item_name,quantity,unit) VALUES('SYN-L','SYN-R','Synthetic part','1','عدد')");
 const d1={prepare(q){let args=[];return{bind(...a){args=a;return this},async first(){return sql.prepare(q).get(...args)||null},async all(){return{results:sql.prepare(q).all(...args)}},async run(){return{meta:{changes:sql.prepare(q).run(...args).changes}}}}},async batch(ss){if(d1.beforeBatch){const f=d1.beforeBatch;d1.beforeBatch=null;f()}sql.exec('BEGIN');try{const out=[];for(const s of ss)out.push(await s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
 const compiledModule={exports:{}},imports={'../../lib/locale-format.mjs':localeFormat,'../../lib/operation-guard.mjs':operationGuard,'../../lib/system-access.mjs':systemAccess,
 '../../../db':{getD1:()=>d1},'../../../db/runtime-schema':{getRuntimeD1:()=>d1,runtimeSchemaErrorMessage:(e,f)=>e?.message||f},
 '../../../db/auth':{requireSessionUser:async()=>({id:'SYN-OWNER',displayName:'Synthetic Owner',roleTitle:'برنامه‌ریزی PPC'}),requireRolePermission:async()=>{},isProductionPlanner:()=>true,hasRolePermission:async()=>true},
 '../../lib/system-alerts-read.mjs':{},'../../lib/monthly-plan-policy.mjs':{canReadMonthlyPlan:()=>true},
 '../../lib/bom-revision-policy.mjs':bomPolicy,'../../lib/factory-integrity.mjs':integrity,
 '../../lib/production-supply.mjs':{supplyInstalled:async()=>false}
 };
 vm.runInNewContext(ts.transpileModule(readFileSync(new URL('app/api/production-orders/route.ts',root),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module: compiledModule,exports:compiledModule.exports,require:n=>{assert.ok(n in imports,n);return imports[n]},Request,Response,Headers,URL,Date,crypto,console});
 return{sql,d1,post:()=>compiledModule.exports.POST(new Request('https://erp.invalid/api/production-orders',{method:'POST',headers:{'Idempotency-Key':'synthetic-issue-000001'},body:JSON.stringify({planId:'SYN-PLAN',bomRevisionId:'SYN-R',workDate:'1405/08/01',responsibleName:'Synthetic Executor',targetCount:1})}))};
}
for(const status of ['active','available'])test('work order rejects an empty '+status+' BOM without rows or notifications',async()=>{
 const f=fixture({status,withLine:false});try{const r=await f.post();assert.equal(r.status,400,JSON.stringify(await r.json()));assert.equal(f.sql.prepare('SELECT count(*) n FROM production_orders').get().n,0);assert.equal(f.sql.prepare('SELECT count(*) n FROM user_notifications').get().n,0)}finally{f.sql.close()}
});
for(const status of ['active','available'])test('work order keeps explicit populated '+status+' BOM choice',async()=>{
 const f=fixture({status});try{const r=await f.post();assert.equal(r.status,201,JSON.stringify(await r.json()));assert.equal(f.sql.prepare("SELECT bom_revision_id id FROM production_orders").get().id,'SYN-R')}finally{f.sql.close()}
});
test('work order rechecks nonempty BOM in the atomic insert',async()=>{
 const f=fixture();try{f.d1.beforeBatch=()=>f.sql.exec("DELETE FROM bom_lines WHERE id='SYN-L'");const r=await f.post();assert.ok(r.status>=400);assert.equal(f.sql.prepare('SELECT count(*) n FROM production_orders').get().n,0);assert.equal(f.sql.prepare('SELECT count(*) n FROM user_notifications').get().n,0)}finally{f.sql.close()}
});
function actualMaterialCalculator(){
 const text=readFileSync(new URL('app/components/workspaces/WorkspacePrivate.tsx',root),'utf8'),ast=ts.createSourceFile('WorkspacePrivate.tsx',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const names=['catalogProductForPlan','bomLineUnit','normalizeMaterialKey','normalizeMaterialUnit','convertMaterialQuantity','calculateMaterialNeeds'];
 const parts=names.map(name=>{const n=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);assert.ok(n,name);return n.getText(ast).replace(/^export\s+/,'')}).join('\n');
 return new Function('safeBomAmount',ts.transpileModule(parts,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+'\nreturn calculateMaterialNeeds;')(safeBomAmount);
}
function mrp({revisionStatus='active',withLine=true,explicit=''}={}){
 return actualMaterialCalculator()([{id:'PLAN',planCode:'PLAN',status:'active',productName:'Synthetic Product',targetCount:6,bomRevisionId:explicit}],[{id:'P',code:'P',name:'Synthetic Product'}],[{id:'R',productId:'P',revisionNo:1,status:revisionStatus}],withLine?[{id:'L',bomRevisionId:'R',catalogItemId:'C',itemName:'Part',itemCode:'C',quantity:'1/2',unit:'عدد'}]:[],[],[{id:'C',code:'C',name:'Part',baseUnit:'عدد'}]);
}
test('monthly MRP reports missing active BOM instead of archived or available fallback',()=>{
 for(const revisionStatus of ['archived','available']){const result=mrp({revisionStatus});assert.equal(result.length,0);assert.ok(result.issues.length>0)}
});
test('monthly MRP reports an empty active BOM instead of measured zero',()=>{const result=mrp({withLine:false});assert.equal(result.length,0);assert.ok(result.issues.length>0)});
test('MRP preserves explicit issued BOM lineage and fractional units',()=>{const result=mrp({revisionStatus:'available',explicit:'R'});assert.equal(result.length,1);assert.equal(result[0].required,3);assert.equal(result.issues.length,0)});

function actualCleanroomPerProductBinding(source,linked=true){
 const text=readFileSync(new URL('app/api/cleanroom-material-requests/route.ts',root),'utf8'),ast=ts.createSourceFile('route.ts',text,ts.ScriptTarget.Latest,true);
 let expression;
 function visit(n){
  if(ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)&&n.expression.name.text==='bind'){
   const preparation=n.expression.expression;
   if(ts.isCallExpression(preparation)&&preparation.arguments[0]?.getText(ast).includes('INSERT INTO cleanroom_material_request_lines') && n.arguments.length===9)expression=n.arguments[7].getText(ast);
  }
  ts.forEachChild(n,visit);
 }
 visit(ast);assert.ok(expression,'actual per_product_qty binding must exist');
 const functions=ast.statements.filter(ts.isFunctionDeclaration).map(n=>n.getText(ast).replace(/^export\s+/, '')).join('\n');
 return new Function('line','bomById','safeBomAmount',ts.transpileModule(functions,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+'\nreturn '+expression+';')({source},new Map(linked?[[source.id,source]]:[]),safeBomAmount);
}
test('cleanroom BOM metadata preserves a fractional per-product quantity',()=>{
 assert.equal(actualCleanroomPerProductBinding({id:'LINE',quantity:'1/14',unit:'عدد'}),1/14);
 assert.equal(actualCleanroomPerProductBinding({id:'LINE',quantity:'۱٫۵',unit:'عدد'}),1.5);
});
test('cleanroom BOM metadata rejects invalid amounts instead of silently storing zero',()=>{
 for(const quantity of ['0','-1','text','1/'])assert.throws(()=>actualCleanroomPerProductBinding({id:'LINE',quantity,unit:'عدد'}));
 assert.throws(()=>actualCleanroomPerProductBinding({id:'LINE',quantity:'2 گرم',unit:'عدد'}));
});
test('general cleanroom stock selection keeps no inferred per-product demand',()=>{
 assert.equal(actualCleanroomPerProductBinding({id:'STOCK',quantity:'0',unit:'عدد'},false),0);
});
