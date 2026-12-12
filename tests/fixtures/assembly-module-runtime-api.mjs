import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';

const root=new URL('../../',import.meta.url);
export function assemblyRuntimeFixture(){
 const sql=new DatabaseSync(':memory:'),cache=new Map();let mutationHook,mutationPredicate;const beforeWrite=async queries=>{if(!mutationHook||mutationPredicate&&!queries.some(mutationPredicate))return;const hook=mutationHook;mutationHook=null;mutationPredicate=null;await hook();};
 const db={prepare(query){let args=[];return{query,bind(...values){args=values;return this},async first(){return sql.prepare(query).get(...args)||null},async all(){return{results:sql.prepare(query).all(...args)}},async run(){if(/^DELETE FROM module_records/.test(query))await beforeWrite([query]);return sql.prepare(query).run(...args)}}},async batch(statements){await beforeWrite(statements.map(statement=>statement.query));sql.exec('BEGIN IMMEDIATE');try{const results=[];for(const statement of statements)results.push(await statement.run());sql.exec('COMMIT');return results}catch(error){sql.exec('ROLLBACK');throw error}}};
 function load(file){
  if(file.href===new URL('db/runtime-schema.ts',root).href||file.href===new URL('db/index.ts',root).href)return{getRuntimeD1:()=>db,getD1:()=>db,RUNTIME_SCHEMA_MISSING:'RUNTIME_SCHEMA_MISSING',runtimeSchemaErrorMessage:(error,fallback)=>error?.message||fallback};
  if(!file.href.startsWith(root.href))throw Error('API test import outside repository');
  if(file.pathname.endsWith('.json'))return JSON.parse(readFileSync(file,'utf8'));
  if(cache.has(file.href))return cache.get(file.href).exports;
  const loaded={exports:{}};cache.set(file.href,loaded);
  const code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},fileName:file.pathname+'.ts'}).outputText;
  new Function('require','module','exports',code)((name)=>{if(name==='cloudflare:workers')return{env:{DB:db,BPA_RESET_KEY:'LOCAL-RESET-KEY'}};if(!name.startsWith('.'))throw Error('Unbound API dependency '+name);const target=new URL(name==='.'?'./index':name,file);if(target.pathname.endsWith('/db'))target.pathname+='/index.ts';else if(!/\.(ts|mjs|json)$/.test(target.pathname))target.pathname+='.ts';return load(target)},loaded,loaded.exports);
  return loaded.exports;
 }
 for(const file of readdirSync(new URL('drizzle/',root)).filter(name=>/^\d{4}_.+\.sql$/.test(name)).sort())sql.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));
 for(const[name,type]of[['email',"TEXT NOT NULL DEFAULT ''"],['mobile',"TEXT NOT NULL DEFAULT ''"],['avatar_key',"TEXT NOT NULL DEFAULT ''"]])if(!sql.prepare('PRAGMA table_info(factory_users)').all().some(row=>row.name===name))sql.exec(`ALTER TABLE factory_users ADD COLUMN ${name} ${type}`);
 for(const[id,role]of[['usr-yazdan','سرپرست تولید'],['usr-milad-zamani','ممیز جامع سامانه'],['test-denied','نقش آزمون بدون دسترسی']]){
  sql.prepare('INSERT OR REPLACE INTO factory_users(id,username,display_name,role_title,is_active) VALUES(?,?,?,?,1)').run(id,id,'آزمون محلی',role);
  sql.prepare("INSERT INTO app_sessions(id,user_id,expires_at) VALUES(?,?,datetime('now','+1 day'))").run('test-session-'+id,id);
  for(const view of['module','master-definitions'])sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,?,?,?,0) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=excluded.can_view,can_record=excluded.can_record,can_edit=excluded.can_edit').run('TEST-'+id+view,role,view,1,Number(id==='usr-yazdan'),Number(id==='usr-yazdan'));
 }
 // JK4: the system owner is the audit role holding the protected owner scope on an admin root (production manager = owner + factory-manager scope).
 for(const view of['admin','admin:system-owner','factory-manager'])sql.prepare('INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,1,1,1,1)').run('TEST-owner-'+view,'ممیز جامع سامانه',view);
 sql.exec("INSERT INTO warehouses(id,code,name) VALUES('TEST-AM','WH-ASSEMBLY','مونتاژ آزمون')");
 sql.exec("INSERT INTO personnel(id,personnel_no,full_name,is_active) VALUES('TEST-PERSON','TEST-PERSON','اپراتور آزمون',1); INSERT OR IGNORE INTO work_shifts(id,code,name,start_time,end_time,is_active) VALUES('TEST-SHIFT','1','شیفت آزمون','08:00','16:00',1)");
 for(const[id,name,family]of[['TEST-STP','استپلر 60P','استپلر'],['TEST-TRO','تروکار 12','تروکار'],['TEST-CLIPS','کلیپس L','کلیپس']])sql.prepare('INSERT INTO products(id,code,name,family,is_active) VALUES(?,?,?,?,1)').run(id,id,name,family);
 const routes={records:load(new URL('app/api/module-records/route.ts',root)),definitions:load(new URL('app/api/module-definitions/route.ts',root)),recipes:load(new URL('app/api/assembly-operational-recipes/route.ts',root))};
 const request=(kind,body,actor='usr-yazdan',key=crypto.randomUUID(),query='')=>new Request('http://local/api/'+({catalog:'catalog',records:'module-records',definitions:'module-definitions',recipes:'assembly-operational-recipes'}[kind])+query,{method:body===undefined?'GET':'POST',headers:{cookie:'bpa_session=test-session-'+actor,'Content-Type':'application/json','Idempotency-Key':key},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const post=(body,options={})=>routes.records.POST(request('records',body,options.actor,options.key));
 const definitions=()=>routes.definitions.GET(request('definitions'));
 const options=(product,mode='statistics_only')=>routes.records.GET(new Request('http://local/api/module-records?recordMode='+mode+'&optionsFor='+ encodeURIComponent(product),{headers:{cookie:'bpa_session=test-session-usr-yazdan'}}));
 const saveDefinitions=body=>routes.definitions.POST(request('definitions',body));
 function stock(name,quantity){const id='TEST-STOCK-'+crypto.randomUUID();sql.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,item_category) VALUES(?,'TEST-AM',?,'عدد',?,'raw')").run(id,name,quantity);return id;}
 const qty=name=>sql.prepare('SELECT COALESCE(SUM(current_qty),0) n FROM inventory_items WHERE item_name=?').get(name).n;
 const snapshot=()=>JSON.stringify(Object.fromEntries(['module_records','inventory_items','inventory_movements','assembly_module_receipts','assembly_module_output_links','audit_events','operation_requests'].map(table=>[table,sql.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()])));
 async function payload(extra={}){const response=await definitions();if(response.status!==200)throw Error(await response.text());const state=await response.json();return{action:'create',recordMode:'statistics_only',definitionRevisionId:state.revisionId,productName:'استپلر 60P',moduleName:'ربات پوشر',workDate:'1405/08/14',operatorName:'اپراتور آزمون',operatorPersonnelId:'TEST-PERSON',shift:'1',workOrder:'',totalCount:10,healthyCount:10,repairedCount:0,repairPendingCount:0,washingCount:0,returnedCount:0,downtimeMinutes:0,startTime:'08:00',endTime:'09:00',previousModuleReturnDetails:[],wasteRows:[],helpers:[],notes:'آزمون مستقل',...extra};}
 function pushers(count=10,yellow=count*15){stock('کارتریج استپلر',count);stock('پوشر زرد',yellow);stock('پوشر نارنجی',count*15);}
 async function correctionTarget({fromPreviousOutput=false}={}){
  const moduleName='مونتاژ آزمون اصلاح هویت',productName='استپلر 60P آزمون مقصد',partName='قطعه مقصد آزمون';
  sql.prepare("INSERT INTO products(id,code,name,family,is_active) VALUES('TEST-TARGET-PRODUCT','TEST-TARGET-PRODUCT',?,'استپلر',1)").run(productName);
  sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('test-target','TEST-TARGET',?,'عدد')").run(partName);
  const part=stock(partName,20);sql.prepare("UPDATE inventory_items SET catalog_item_id='test-target' WHERE id=?").run(part);
  const state=await(await definitions()).json(),modules=structuredClone(state.modules);
  const input=fromPreviousOutput?{name:'ربات پوشر',moduleId:'stapler:ربات پوشر',quantity:1,unit:'عدد',source:'manual'}:{name:partName,catalogItemId:'test-target',quantity:2,unit:'عدد',source:'manual'};
  modules.push({id:'stapler:'+moduleName,family:'stapler',name:moduleName,code:'TEST-IDENTITY-MODULE',kind:'module',inputs:[input],references:[],source:'manual'});
  const response=await saveDefinitions({baseRevisionId:state.revisionId,modules,reason:'تعریف مقصد معتبر آزمون'});
  if(response.status!==200)throw Error(await response.text());
  return {moduleName,productName,partName,definitionRevisionId:(await response.json()).revisionId};
 }
 const recordList=(actor,query='')=>routes.records.GET(new Request('http://local/api/module-records'+query,{headers:{cookie:'bpa_session=test-session-'+actor}}));
 const operationalRecipes=(product,actor='usr-milad-zamani')=>routes.recipes.GET(request('recipes',undefined,actor,undefined,'?productName='+encodeURIComponent(product)));
 const saveOperationalRecipes=(body,actor='usr-milad-zamani')=>routes.recipes.POST(request('recipes',body,actor));
 const catalog=(body,actor)=>load(new URL('app/api/catalog/route.ts',root)).POST(request('catalog',body,actor));
 return{sql,db,post,recordList,catalog,definitions,options,saveDefinitions,operationalRecipes,saveOperationalRecipes,stock,qty,snapshot,payload,pushers,correctionTarget,raceNextWrite:(hook,predicate)=>{mutationHook=hook;mutationPredicate=predicate;},deleteModules:()=>routes.records.DELETE(new Request('http://local/api/module-records',{method:'DELETE',headers:{'x-bpa-reset-key':'LOCAL-RESET-KEY'}})),close:()=>sql.close()};
}
