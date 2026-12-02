import * as base14OperationStore from '../db/access-operations.mjs';
import * as base14OperationHttp from '../app/lib/access-operations.mjs';
import {loadApiV1Auth} from './helpers/api-v1-modules.mjs';
import * as passwordPolicy from '../app/lib/password-policy.mjs';
import * as monthlyPlanPolicy from '../app/lib/monthly-plan-policy.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import * as policy from '../app/lib/access-policy.mjs';
import * as systemAccess from '../app/lib/system-access.mjs';
import * as jk4AccessNames from '../app/lib/jk4-access-names.mjs';
import * as role from '../app/lib/role-policy.mjs';
import * as qa from '../app/lib/qa-role.mjs';
import * as injection from '../app/lib/injection-workflow-policy.mjs';
import * as accessDraft from '../app/lib/access-draft.mjs';
const grant=(viewId,flags={})=>({viewId,canView:1,canRecord:1,canEdit:1,canApprove:1,...flags});
async function load(file,mocks){
 mocks={'./access-operations.mjs':await import('../db/access-operations.mjs'),'../app/lib/access-operations.mjs':await import('../app/lib/access-operations.mjs'),'./session-management.mjs':await import('../db/session-management.mjs'),...mocks};
 const mod={exports:{}};
 const source=await readFile(new URL('../'+file,import.meta.url),'utf8');
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 vm.runInNewContext(code,{module:mod,exports:mod.exports,require:key=>{if(key==='./access-operations.mjs')return base14OperationStore;if(key==='../app/lib/access-operations.mjs')return base14OperationHttp;if(key==='./api-v1-auth')return loadApiV1Auth(mocks['./runtime-schema']);if(key==='../app/lib/password-policy.mjs')return passwordPolicy;if(key==='../app/lib/monthly-plan-policy.mjs')return monthlyPlanPolicy;if(key==='../app/lib/system-access.mjs')return systemAccess;if(key==='../app/lib/jk4-access-names.mjs')return jk4AccessNames;if(!(key in mocks))throw Error('Unexpected import '+key);return mocks[key];},crypto,TextEncoder,Uint8Array,Request,Response,Headers,URL,Date,Error,console});return mod.exports;
}
async function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(`CREATE TABLE factory_users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,role_title TEXT,is_active INTEGER DEFAULT 1);
 CREATE TABLE audit_events(id TEXT PRIMARY KEY,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,before_data TEXT,after_data TEXT,created_by_user_id TEXT,created_by_name TEXT);
 CREATE TABLE inventory_items(id TEXT PRIMARY KEY,current_qty REAL);INSERT INTO inventory_items VALUES('KEEP',555);`);
 sql.exec(await readFile(new URL('../drizzle/0030_curvy_jack_flag.sql',import.meta.url),'utf8'));
 for(const [id,name,roleTitle] of [['usr-milad-zamani','مالک','مدیر تولید'],['usr-danesh','خانم دانش','بسته‌بندی'],['peer','همکار','بسته‌بندی'],['limited','محدود','محدود']])sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title) VALUES(?,?,?,?)').run(id,id,name,roleTitle);
 for(const title of ['مدیر تولید','بسته‌بندی'])for(const view of policy.mainAccessViews)sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,1,1,1,1)').run(title+'-'+view,title,view);
 sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,1,1,1,1)').run('مدیر-plan-monthly','مدیر تولید','plan:monthly');
 sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,1,0,0,0)').run('مدیر-purchase-decision','مدیر تولید','purchase:decision');
 sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,1,0,0,0)').run('مدیر-system-owner','مدیر تولید','admin:system-owner');
 sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,1,0,0,0)').run('مدیر-flow','مدیر تولید','reports:flow');
 sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,1,0,0,0)').run('مدیر-daily-log','مدیر تولید','admin:daily-log');
 sql.prepare("UPDATE role_permissions SET can_approve=0 WHERE role_title='بسته‌بندی' AND view_id='purchase'").run();
 const migration=await readFile(new URL('../drizzle/0072_detailed_access.sql',import.meta.url),'utf8');sql.exec(migration);sql.exec(await readFile(new URL('../drizzle/0122_access_operations.sql',import.meta.url),'utf8'));
 const calls=[];let beforeBatch;
 const d1={prepare(text){let args=[];const query={sql:text,bind(...values){args=values;return query;},execute(){calls.push(text);const st=sql.prepare(text);return st.columns().length?{results:st.all(...args)}:{results:[],meta:{changes:Number(st.run(...args).changes)}};},async first(){return query.execute().results[0]||null;},async all(){return query.execute();},async run(){return query.execute();}};return query;},async batch(queries){if(beforeBatch?.(queries)!==false)beforeBatch=null;sql.exec('BEGIN IMMEDIATE');try{const result=queries.map(q=>q.execute());sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const auth=await load('db/auth.ts',{'../app/lib/access-policy.mjs':policy,'./runtime-schema':{getRuntimeD1:()=>d1},'./audit':{writeAudit:async()=>{throw Error('Unexpected non-atomic audit');}},'../app/lib/role-policy.mjs':role,'../app/lib/qa-role.mjs':qa,'../app/lib/injection-workflow-policy.mjs':injection});
 const access=await load('db/detailed-access.ts',{'./auth':auth,'./runtime-schema':{getRuntimeD1:()=>d1},'../app/lib/access-policy.mjs':policy});
 const user=async id=>{const row=sql.prepare('SELECT id,display_name as displayName,role_title as roleTitle FROM factory_users WHERE id=?').get(id);return {...row,permissions:await auth.permissionsForUser(row),accessResolved:true};};
 return {sql,migration,auth,access,user,calls,owner:await user('usr-milad-zamani'),setBeforeBatch(fn){beforeBatch=fn;}};
}

test('an explicit personal inventory output grant preserves unrelated access and cannot replace stock visibility',async()=>{
 const f=await fixture();try{
  const scope='warehouse:inventory-output',id='usr-milad-zamani';
  f.sql.prepare("UPDATE factory_users SET role_title=? WHERE id='peer'").run(f.owner.roleTitle);
  const before=await f.access.readDetailedAccess(f.owner,'user',id),otherBefore=await f.user('peer');
  const rows=[...before.rows,grant(scope,{canRecord:0,canEdit:0,canApprove:0,canExport:1,canPrint:1})];
  const after=await f.access.saveDetailedAccess(f.owner,{kind:'user',id,revision:before.revision,rows,reason:'آزمون مجوز مستقل موجودی'});
  assert.equal(after.revision,before.revision+1);
  assert.deepEqual(after.effective.filter(row=>row.viewId!==scope),before.effective.filter(row=>row.viewId!==scope));
  assert.deepEqual((await f.user('peer')).permissions,otherBefore.permissions);
  assert.equal(await f.auth.hasRolePermission(await f.user('peer'),scope,'export'),false);
  const actor=await f.user(id);
  for(const action of ['export','print']){
   assert.equal(await f.auth.hasRolePermission(actor,scope,action),true);
   for(const name of ['warehouse','warehouse:stock','warehouse:history','warehouse:catalog','reports'])assert.equal(await f.auth.hasRolePermission(actor,name,action),false,name);
  }
  const dormant=policy.resolveAccess(actor.roleTitle,before.baseline,[...rows,grant('warehouse:stock',{canView:0})],id);
  assert.equal(policy.permissionAllows({...actor,permissions:dormant},scope,'export'),false);
  const legacy=policy.resolveAccess(actor.roleTitle,[grant('warehouse',{canExport:1,canPrint:1})]);
  assert.equal(policy.permissionAllows({...actor,permissions:legacy},scope,'export'),false);
  assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='KEEP'").get().n,555);
 }finally{f.sql.close();}
});
test('Danesh restrictions affect only the named sections and account; no inventory changes',async()=>{
 const f=await fixture();try{const danesh=await f.user('usr-danesh'),peer=await f.user('peer');
 for(const id of ['module','warehouse:stock','warehouse:in','warehouse:out','warehouse:injection','packaging:authenticity']){
  for(const action of ['view','record','edit','approve'])assert.equal(await f.auth.hasRolePermission(danesh,id,action),false,id+':'+action);
  assert.equal(await f.auth.hasRolePermission(peer,id,'view'),true,id);
 }
 for(const id of ['warehouse:history','warehouse:return','packaging:batches','forms','transfer','purchase'])assert.equal(await f.auth.hasRolePermission(danesh,id,'view'),true,id);
 assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='KEEP'").get().n,555);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE id='AUD-access-danesh-0072'").get().n,1);
 }finally{f.sql.close();}
});
test('missing scopes inherit, explicit denial cascades, production planning ceiling remains closed',()=>{
 let permissions=policy.resolveAccess('سرپرست تولید',[grant('warehouse'),grant('plan')],[grant('warehouse:in',{canView:0})]);
 const user={roleTitle:'سرپرست تولید',permissions};
 assert.equal(policy.permissionAllows(user,'warehouse:in','record'),false);
 assert.equal(policy.permissionAllows(user,'warehouse:out','record'),true);
 assert.equal(policy.permissionAllows(user,'plan'),false);
 assert.equal(policy.permissionAllows(user,'made-up-scope'),false);assert.equal(policy.permissionAllows(user,'warehouse:unknown'),false);
 permissions=policy.resolveAccess('مسئول',[grant('warehouse',{canView:0})],[grant('warehouse:in')]);
 assert.equal(policy.permissionAllows({roleTitle:'مسئول',permissions},'warehouse:in'),false);
});
test('injection stage grants preserve the legacy defaults but explicit personal grants and denials control each stage',async()=>{
 const f=await fixture();try{
  f.sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title) VALUES(?,?,?,?)').run('usr-vahedi','fixture-vahedi','واحدی آزمون','بسته‌بندی');
  const scopes=injection.injectionWorkflowScopes;
  const caps=async id=>{const user=await f.user(id);return injection.injectionWorkflowCapabilities(user,(scope,action)=>f.auth.hasRolePermission(user,scope,action));};
  assert.equal((await caps('usr-vahedi')).canManual,false);assert.equal((await caps('usr-vahedi')).canEditManual,false);
  assert.equal((await caps('peer')).canManual,false);
  const row=(scope,canView)=>grant(scope,{canView,canRecord:0,canEdit:0,canApprove:0,canExport:0,canDelete:0,canPrint:0});
  const peer=await f.access.readDetailedAccess(f.owner,'user','peer');
  await f.access.saveDetailedAccess(f.owner,{kind:'user',id:'peer',revision:peer.revision,rows:[...peer.rows,row(scopes.manual,1)]});
  assert.equal((await caps('peer')).canManual,true);assert.equal((await caps('peer')).canExecute,false);
  const original=await f.access.readDetailedAccess(f.owner,'user','usr-vahedi');
  await f.access.saveDetailedAccess(f.owner,{kind:'user',id:'usr-vahedi',revision:original.revision,rows:[...original.rows,row(scopes.manual,0),row(scopes.shortage,1)]});
  assert.equal((await caps('usr-vahedi')).canManual,false);assert.equal((await caps('usr-vahedi')).canShortage,true);
 }finally{f.sql.close();}
});
test('flow report uses protected personal grants while preserving owner access and independent export',async()=>{
 const f=await fixture();try{
  const scope=policy.flowReportScope;
  const row=grant(scope,{canRecord:0,canEdit:0,canApprove:0,canExport:0});
  assert.equal(await f.auth.hasRolePermission(f.owner,scope,'export'),true);
  assert.equal(await f.auth.hasRolePermission(await f.user('peer'),scope),false);
  const role=await f.access.readDetailedAccess(f.owner,'role','بسته‌بندی');
  const roleSaved=await f.access.saveDetailedAccess(f.owner,{kind:'role',id:'بسته‌بندی',revision:role.revision,rows:[...role.rows,row]});
  assert.equal(roleSaved.rows.some(item=>item.viewId===scope&&item.canView),true);
  await assert.rejects(f.access.saveDetailedAccess(await f.user('peer'),{kind:'role',id:'بسته‌بندی',revision:roleSaved.revision,rows:role.rows}),/FORBIDDEN/);
  await f.access.saveDetailedAccess(f.owner,{kind:'role',id:'بسته‌بندی',revision:roleSaved.revision,rows:role.rows});
  const peer=await f.user('peer'),subject=await f.access.readDetailedAccess(f.owner,'user','usr-danesh');
  assert.equal((await f.access.readDetailedAccess(peer,'user','usr-danesh')).canManageProtectedGrants,false);
  await assert.rejects(f.access.saveDetailedAccess(peer,{kind:'user',id:'usr-danesh',revision:subject.revision,rows:[...subject.rows,row]}),/FORBIDDEN/);
  const saved=await f.access.saveDetailedAccess(f.owner,{kind:'user',id:'usr-danesh',revision:subject.revision,rows:[...subject.rows,row]});
  const user=await f.user('usr-danesh');
  assert.equal(await f.auth.hasRolePermission(user,scope),true);
  assert.equal(await f.auth.hasRolePermission(user,scope,'export'),false);
  await assert.rejects(f.access.saveDetailedAccess(peer,{kind:'user',id:'usr-danesh',revision:saved.revision,rows:subject.rows}),/FORBIDDEN/);
  await f.access.saveDetailedAccess(f.owner,{kind:'user',id:'usr-danesh',revision:saved.revision,rows:subject.rows});
  assert.equal(await f.auth.hasRolePermission(await f.user('usr-danesh'),scope),false);
  assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='KEEP'").get().n,555);
 }finally{f.sql.close();}
});
test('saving a role with migrated grants preserves the grants and cannot drop its owner scope',async()=>{
 const f=await fixture();try{
  const id=f.owner.roleTitle,before=await f.access.readDetailedAccess(f.owner,'role',id);
  const rows=before.rows.map(row=>row.viewId==='module'?{...row,canEdit:0}:row);
  const saved=await f.access.saveDetailedAccess(f.owner,{kind:'role',id,revision:before.revision,rows});
  assert.equal(await f.auth.hasRolePermission(await f.user(f.owner.id),'admin:system-owner'),true);
  assert.equal(await f.auth.hasRolePermission(await f.user(f.owner.id),'reports:flow','export'),true);
  await assert.rejects(f.access.saveDetailedAccess(f.owner,{kind:'role',id,revision:saved.revision,rows:saved.rows.filter(row=>row.viewId!=='admin:system-owner')}),/مالک/);
 }finally{f.sql.close();}
});
test('factory manager keeps only approved write actions even with permissive account overrides',async()=>{
 const f=await fixture();try{
  const roleTitle='مدیر کارخانه',id='manager-prospective';
  f.sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title) VALUES(?,?,?,?)').run(id,id,'مدیر آزمون',roleTitle);
  for(const scope of ['factory-manager','admin','admin:system-owner','purchase','purchase:decision','purchase:buy','purchase:receive','leave','leave:manage-all','daily-reports','daily-reports:receive-all','warehouse','module','plan','plan:monthly']){
   f.sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,1,1,1,1)').run(id+scope,roleTitle,scope);
  }
  f.sql.prepare('INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES(?,?,1,1,1,1,?)').run(id,'warehouse',f.owner.id);
  const manager=await f.user(id);
  for(const [scope,action] of [['purchase','approve'],['purchase:decision','view'],['leave','record'],['leave','approve'],['leave:manage-all','view'],['daily-reports:receive-all','view'],['warehouse','view'],['plan','view']])assert.equal(await f.auth.hasRolePermission(manager,scope,action),true,scope+'/'+action);
  for(const [scope,action] of [['admin','view'],['purchase','record'],['purchase','edit'],['purchase:buy','view'],['purchase:receive','view'],['daily-reports','approve'],['warehouse','record'],['module','edit'],['plan','record']])assert.equal(await f.auth.hasRolePermission(manager,scope,action),false,scope+'/'+action);
  assert.equal(f.auth.canCreatePurchaseRequest(manager),false);
  assert.equal(f.auth.isSystemOwner(manager),false);
  assert.equal(f.auth.isProductionManager(manager),false);
 }finally{f.sql.close();}
});
test('purchase stage grants are owner-configured and do not grant broad purchase approval',async()=>{
 const f=await fixture();try{
  const {decision,buy,receive}=policy.purchaseStageScopes;
  assert.equal(await f.auth.hasRolePermission(f.owner,decision),true);
  const peer=await f.user('peer');
  assert.equal(await f.auth.hasRolePermission(peer,decision),false);
  const snapshot=await f.access.readDetailedAccess(f.owner,'user','peer');
  const row=grant(decision,{canRecord:0,canEdit:0,canApprove:0});
  await assert.rejects(f.access.saveDetailedAccess(peer,{kind:'user',id:'peer',revision:snapshot.revision,rows:[row]}),/FORBIDDEN/);
  await f.access.saveDetailedAccess(f.owner,{kind:'user',id:'peer',revision:snapshot.revision,rows:[row]});
  const delegate=await f.user('peer');
  assert.equal(await f.auth.hasRolePermission(delegate,decision),true);
  assert.equal(await f.auth.hasRolePermission(delegate,'purchase','approve'),false);
  assert.equal(await f.auth.hasRolePermission(delegate,buy),false);
  assert.equal(await f.auth.hasRolePermission(delegate,receive),false);
 }finally{f.sql.close();}
});
test('protected workflow scopes reject forged hidden actions and resolve them to zero',()=>{
 for(const [parent,scope] of [['purchase','purchase:buy'],['injection-plan','injection-plan:manual'],['packaging','packaging:physical-custody'],['reports','reports:flow'],['admin','admin:daily-log']]){
  const row=grant(scope,{canRecord:0,canApprove:0});
  assert.throws(()=>policy.validateAccessRows([row]),/این عملیات/);
  const permissions=policy.resolveAccess('مدیر',[grant(parent)],[row]);
  assert.equal(permissions.find(item=>item.viewId===scope).canEdit,0);
  assert.equal(policy.permissionAllows({roleTitle:'مدیر',permissions:[grant(parent),row]},scope,'edit'),false);
 }
});
test('scoped warehouse settings require an explicit role grant and current parent rights',async()=>{
 const f=await fixture();try{
  const scope=jk4AccessNames.warehouseManageSettingsScope,peer=await f.user('peer');
  const row=grant(scope,{canApprove:0});
  const networkScope=jk4AccessNames.warehouseExistingNetworkReadScope,networkRow=grant(networkScope,{canRecord:0,canEdit:0,canApprove:0});
  assert.equal(policy.isProtectedAccessScope(scope),true);
  assert.equal(policy.isProtectedAccessScope(networkScope),true);
  assert.deepEqual(policy.scopeFields(networkScope),['canView']);
  const packingScope=jk4AccessNames.warehousePackingLegacyMovementScope,packingRow=grant(packingScope,{canEdit:0,canApprove:0});
  assert.deepEqual(policy.scopeFields(packingScope),['canView','canRecord']);
  const packingAccess=jk4AccessNames.warehousePackingAccessAdminScope,packingAccessRow=grant(packingAccess,{canRecord:0,canApprove:0});
  assert.deepEqual(policy.scopeFields(packingAccess),['canView','canEdit']);
  assert.deepEqual(policy.scopeFields(scope),['canView','canRecord','canEdit']);
  assert.equal(policy.permissionAllows({roleTitle:peer.roleTitle,permissions:policy.resolveAccess(peer.roleTitle,[grant('warehouse')],[row])},scope,'edit'),false);
  const snapshot=await f.access.readDetailedAccess(f.owner,'user',peer.id);
  await assert.rejects(f.access.saveDetailedAccess(f.owner,{kind:'user',id:peer.id,revision:snapshot.revision,rows:[row]}),/فقط از طریق نقش/);
  const role=await f.access.readDetailedAccess(f.owner,'role',peer.roleTitle);
  const rows=[...role.rows.filter(r=>r.viewId!=='warehouse'),grant('warehouse'),row,networkRow,packingRow,packingAccessRow];
  await f.access.saveDetailedAccess(f.owner,{kind:'role',id:peer.roleTitle,revision:role.revision,rows});
  const granted=await f.user(peer.id);
  assert.equal(await f.auth.hasRolePermission(granted,networkScope,'view'),true);
  assert.equal(await f.auth.hasRolePermission(granted,packingScope,'record'),true);
  assert.equal(await f.auth.hasRolePermission(granted,packingScope,'edit'),false);
  assert.equal(await f.auth.hasRolePermission(granted,packingAccess,'edit'),true);
  assert.equal(await f.auth.hasRolePermission(granted,packingAccess,'record'),false);
  for(const op of ['record','edit','approve','delete','export','print'])assert.equal(await f.auth.hasRolePermission(granted,networkScope,op),false,op);
  for(const op of ['view','record','edit'])assert.equal(await f.auth.hasRolePermission(granted,scope,op),true,op);
  for(const op of ['approve','delete','export','print'])assert.equal(await f.auth.hasRolePermission(granted,scope,op),false,op);
  const noEdit=policy.resolveAccess(peer.roleTitle,[grant('warehouse',{canEdit:0}),row]);
  assert.equal(policy.permissionAllows({roleTitle:peer.roleTitle,permissions:noEdit},scope,'edit'),false);
  await f.access.saveDetailedAccess(f.owner,{kind:'user',id:peer.id,revision:snapshot.revision,rows:[{...row,canView:0}]});
  assert.equal(await f.auth.hasRolePermission(await f.user(peer.id),scope,'view'),false);
 }finally{f.sql.close();}
});
test('manager daily log is an independent owner-delegated read-only capability',async()=>{
 const f=await fixture();try{
  const scope=policy.managerDailyLogScope,peer=await f.user('peer');
  assert.equal(await f.auth.hasRolePermission(f.owner,scope),true);
  assert.equal(await f.auth.hasRolePermission(peer,scope),false);
  const snapshot=await f.access.readDetailedAccess(f.owner,'user','peer');
  const row=grant(scope,{canRecord:0,canEdit:0,canApprove:0});
  await assert.rejects(f.access.saveDetailedAccess(peer,{kind:'user',id:'peer',revision:snapshot.revision,rows:[row]}),/FORBIDDEN/);
  await f.access.saveDetailedAccess(f.owner,{kind:'user',id:'peer',revision:snapshot.revision,rows:[row]});
  const delegate=await f.user('peer');
  assert.equal(await f.auth.hasRolePermission(delegate,scope),true);
  for(const action of ['record','edit','approve','delete','export','print'])assert.equal(await f.auth.hasRolePermission(delegate,scope,action),false);
 }finally{f.sql.close();}
});
test('warehouse stock grant leaves every other effective permission unchanged when the role has no warehouse subsections',async()=>{
 const f=await fixture();
 try {
  const roleTitle='کمک‌سرپرست تولید',id='usr-azizi';
  f.sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title) VALUES(?,?,?,?)').run(id,id,'خانم عزیزی',roleTitle);
  f.sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,?,?,?,?)').run('azizi-warehouse',roleTitle,'warehouse',0,0,0,0);
  f.sql.prepare('INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES(?,?,?,?,?,?,?)').run(id,'warehouse:history',1,0,0,0,f.owner.id);
  const first=await f.access.readDetailedAccess(f.owner,'user',id);
  const prepared=accessDraft.projectAccessDraft(first.rows,first.effective,accessDraft.prepareWarehouseStockView(first.effective));
  const legacyRows=prepared.filter(row=>row.viewId!=='warehouse:inventory-output'&&!['warehouse','warehouse:stock'].includes(row.viewId));
  await f.access.saveDetailedAccess(f.owner,{kind:'user',id,revision:first.revision,rows:legacyRows});
  const before=(await f.user(id)).permissions;
  const manager=await f.user('peer');
  const snapshot=await f.access.readDetailedAccess(manager,'user',id);
  assert.equal(snapshot.canManageProtectedGrants,false);
  const changes=accessDraft.prepareWarehouseStockView(snapshot.effective);
  const rows=accessDraft.projectAccessDraft(snapshot.rows,snapshot.effective,changes);
  assert.equal(rows.find(row=>row.viewId==='warehouse:in').canView,0,'an unchanged inherited denial must be sent as an explicit row');
  await f.access.saveDetailedAccess(manager,{kind:'user',id,revision:snapshot.revision,rows});
  assert.equal(rows.some(row=>row.viewId==='warehouse:inventory-output'),false,'a view-only adjustment never creates an unconfigured explicit output permission');
  const configuredOutput=grant('warehouse:inventory-output',{canExport:1,canRecord:0,canEdit:0,canApprove:0});
  assert.deepEqual(accessDraft.projectAccessDraft([...snapshot.rows,configuredOutput],snapshot.effective,changes).find(row=>row.viewId===configuredOutput.viewId),configuredOutput);
  const after=(await f.user(id)).permissions;
  assert.equal(JSON.stringify(after),JSON.stringify(before.map(row=>['warehouse','warehouse:stock'].includes(row.viewId)?{...row,canView:1}:row)));
  assert.deepEqual(accessDraft.prepareWarehouseStockView(after),{});
  assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='KEEP'").get().n,555);
 }finally{f.sql.close();}
});
test('injection form material requests keep their original independent form path, but explicit denial wins',()=>{
 const base=[grant('forms'),grant('warehouse',{canView:0,canRecord:0,canApprove:0})];
 let permissions=policy.resolveAccess('سرپرست تزریق',base);
 assert.equal(policy.permissionAllows({roleTitle:'سرپرست تزریق',permissions},'warehouse:injection','record'),true);
 assert.equal(policy.permissionAllows({roleTitle:'سرپرست تزریق',permissions},'warehouse:out','record'),false);
 permissions=policy.resolveAccess('سرپرست تزریق',base,[grant('warehouse:injection',{canView:0})]);
 assert.equal(policy.permissionAllows({roleTitle:'سرپرست تزریق',permissions},'warehouse:injection','record'),false);
});
test('read-only inspection, atomic user save, reset to inheritance and stale revision rejection',async()=>{
 const f=await fixture();try{
 f.calls.length=0;const old=await f.access.readDetailedAccess(f.owner,'user','peer');
 assert.ok(f.calls.every(sql=>/^SELECT/.test(sql)));const audits=f.sql.prepare('SELECT COUNT(*) n FROM audit_events').get().n;
 const saved=await f.access.saveDetailedAccess(f.owner,{kind:'user',id:'peer',revision:old.revision,rows:[grant('module',{canView:0})]});
 assert.equal(saved.revision,old.revision+1);assert.equal(await f.auth.hasRolePermission(await f.user('peer'),'module'),false);
 assert.equal(await f.auth.hasRolePermission(await f.user('usr-milad-zamani'),'module'),true);
 await assert.rejects(()=>f.access.saveDetailedAccess(f.owner,{kind:'user',id:'peer',revision:old.revision,rows:[]}),/ACCESS_CHANGED/);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM audit_events').get().n,audits+1);
 await f.access.saveDetailedAccess(f.owner,{kind:'user',id:'peer',revision:saved.revision,rows:[]});
 assert.equal(await f.auth.hasRolePermission(await f.user('peer'),'module'),true);
 const audit=f.sql.prepare("SELECT before_data,after_data FROM audit_events WHERE action='update_detailed_access' ORDER BY rowid DESC LIMIT 1").get();
 assert.equal(JSON.parse(audit.before_data).rows[0].viewId,'module');assert.equal(JSON.parse(audit.after_data).rows.length,0);
 }finally{f.sql.close();}
});
test('audit failure rolls back grants and revision; edits cannot lock owner out',async()=>{
 const f=await fixture();try{const old=await f.access.readDetailedAccess(f.owner,'user','peer');
 f.sql.exec("CREATE TRIGGER fail_access_audit BEFORE INSERT ON audit_events WHEN NEW.action='update_detailed_access' BEGIN SELECT RAISE(ABORT,'AUDIT_FAILURE'); END;");
 await assert.rejects(()=>f.access.saveDetailedAccess(f.owner,{kind:'user',id:'peer',revision:old.revision,rows:[grant('module',{canView:0})]}),/AUDIT_FAILURE/);
 assert.equal((await f.access.readDetailedAccess(f.owner,'user','peer')).revision,old.revision);
 assert.equal(await f.auth.hasRolePermission(await f.user('peer'),'module'),true);
 await assert.rejects(()=>f.access.saveDetailedAccess(f.owner,{kind:'user',id:f.owner.id,revision:0,rows:[grant('admin',{canView:0})]}),/خودتان/);
 }finally{f.sql.close();}
});
test('unknown, duplicate and malformed scope values are rejected; unauthorized manager cannot read or edit',async()=>{
 const f=await fixture();try{
 for(const rows of [[grant('unknown')],[grant('module'),grant('module')],[{...grant('module'),canView:'0'}]])await assert.rejects(()=>f.access.saveDetailedAccess(f.owner,{kind:'user',id:'peer',revision:0,rows}));
 const limited=await f.user('limited');await assert.rejects(()=>f.access.readDetailedAccess(limited,'user','peer'),/FORBIDDEN/);
 }finally{f.sql.close();}
});
test('restart never re-creates an owner-edited Danesh override',async()=>{
 const f=await fixture();try{const old=await f.access.readDetailedAccess(f.owner,'user','usr-danesh');await f.access.saveDetailedAccess(f.owner,{kind:'user',id:'usr-danesh',revision:old.revision,rows:[]});
 f.sql.exec(f.migration);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM user_permission_overrides WHERE user_id='usr-danesh'").get().n,0);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE id='AUD-access-danesh-0072'").get().n,1);
 }finally{f.sql.close();}
});
test('role and personal changes honor an explicit purchase approve grant for any account',async()=>{
 const f=await fixture();try{
 await f.access.saveDetailedAccess(f.owner,{kind:'user',id:'peer',revision:0,rows:[grant('purchase',{canApprove:0})]});
 assert.equal(await f.auth.hasRolePermission(await f.user('peer'),'purchase','approve'),false);
 await f.access.saveDetailedAccess(f.owner,{kind:'user',id:'peer',revision:1,rows:[grant('purchase')]});
 assert.equal(await f.auth.hasRolePermission(await f.user('peer'),'purchase','approve'),true);
 assert.equal(await f.auth.hasRolePermission(f.owner,'purchase','approve'),true);
 const old=await f.access.readDetailedAccess(f.owner,'role','بسته‌بندی');
 const next=old.rows.map(r=>r.viewId==='warehouse'?{...r,canEdit:0}:r);
 await f.access.saveDetailedAccess(f.owner,{kind:'role',id:'بسته‌بندی',revision:old.revision,rows:next});
 assert.equal(await f.auth.hasRolePermission(await f.user('peer'),'warehouse:stock','edit'),false);
 assert.equal(await f.auth.hasRolePermission(await f.user('usr-danesh'),'warehouse:stock'),false);
 }finally{f.sql.close();}
});

test('business-only backup excludes personal access and revision state; full host backup remains whole-database',async()=>{
 const backup=await readFile(new URL('../db/backups.ts',import.meta.url),'utf8');
 const block=backup.slice(backup.indexOf('const protectedTables'),backup.indexOf('function quotedIdentifier'));
 for(const table of ['role_permissions','user_permission_overrides','access_subject_versions','access_migration_markers'])assert.ok(block.includes('"'+table+'"'));
});

test('a change after the initial version read is rejected by the transactional guard, before any grant or audit',async()=>{
 const f=await fixture();try{const initial=await f.access.readDetailedAccess(f.owner,'user','peer');
 f.setBeforeBatch(queries=>{if(!queries.some(q=>q.sql.includes('SELECT CASE WHEN COALESCE')))return false;f.sql.prepare("INSERT INTO access_subject_versions(subject_type,subject_id,revision) VALUES('user','peer',1)").run();});
 await assert.rejects(()=>f.access.saveDetailedAccess(f.owner,{kind:'user',id:'peer',revision:initial.revision,rows:[grant('module',{canView:0})]}),/ACCESS_CHANGED/);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM user_permission_overrides WHERE user_id='peer'").get().n,0);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='update_detailed_access'").get().n,0);
 }finally{f.sql.close();}
});
test('personal leave overrides honor view-only and denial while absent rows inherit',async()=>{
 const f=await fixture();try{
  const current=await f.access.readDetailedAccess(f.owner,'user','peer');
  const inherited=await f.user('peer');
  for(const action of ['view','record','edit'])assert.equal(await f.auth.hasRolePermission(inherited,'leave',action),true);
  const rows=current.rows.filter(row=>row.viewId!=='leave');
  const set=async(canView,canRecord,canEdit)=>{
   const latest=await f.access.readDetailedAccess(f.owner,'user','peer');
   await f.access.saveDetailedAccess(f.owner,{kind:'user',id:'peer',revision:latest.revision,rows:[...rows,grant('leave',{canView,canRecord,canEdit,canApprove:0})]});
   const user=await f.user('peer');
   return Promise.all(['view','record','edit'].map(action=>f.auth.hasRolePermission(user,'leave',action)));
  };
  assert.deepEqual(await set(1,0,0),[true,false,false]);
  assert.deepEqual(await set(0,0,0),[false,false,false]);
  assert.equal(await f.auth.hasRolePermission(await f.user('usr-danesh'),'leave','record'),true);
 }finally{f.sql.close();}
});

test('org chart user overrides persist independently of payroll and inherit current HR authority when removed',async()=>{
 const f=await fixture();
 try{
  const scope='org-chart',id='limited',editor=await f.user('peer');
  assert.equal(await f.auth.hasRolePermission(editor,'admin:users','edit'),true);
  const can=async(action)=>f.auth.hasRolePermission(await f.user(id),scope,action);
  const save=async(rows)=>{const s=await f.access.readDetailedAccess(editor,'user',id);return f.access.saveDetailedAccess(editor,{kind:'user',id,revision:s.revision,rows});};
  const chart=(view,edit)=>({...policy.emptyAccess,viewId:scope,canView:view,canEdit:edit});
  assert.equal(await can('view'),true); // Existing personal leave entry point.
  assert.equal(await can('edit'),false);
  await save([chart(1,1)]);
  assert.equal(await can('edit'),true);
  assert.equal(await f.auth.hasRolePermission(await f.user(id),'payroll','view'),false);
  assert.equal((await f.access.readDetailedAccess(f.owner,'user',id)).effective.find(r=>r.viewId===scope).canEdit,1);
  await save([chart(1,0)]);assert.equal(await can('view'),true);assert.equal(await can('edit'),false);
  await save([chart(0,0)]);assert.equal(await can('view'),false);
  await save([]);assert.equal(await can('view'),true);
  const old={roleTitle:'آزمون',id:'usr-milad-zamani'};
  const resolved=(base,overrides)=>({...old,permissions:policy.resolveAccess(old.roleTitle,base,overrides,old.id)});
  assert.equal(policy.permissionAllows(resolved([],[]),scope,'edit'),true);
  assert.equal(policy.permissionAllows(resolved([],[chart(0,0)]),scope,'edit'),false);
  const base=[grant('payroll'),chart(0,0)];
  assert.equal(policy.permissionAllows(resolved(base,[]),scope),false);
  assert.equal(policy.permissionAllows(resolved(base,[chart(1,1)]),scope,'edit'),true);
  const managerGrants=[grant('factory-manager'),grant('payroll')];
  const manager=(id)=>({id,displayName:'آزمون',roleTitle:'مدیر کارخانه'});
  const ordinary=await f.auth.permissionsForUser(manager('ordinary-manager'),managerGrants);
  assert.equal(ordinary.find(r=>r.viewId===scope).canEdit,0);
  const legacy=await f.auth.permissionsForUser(manager(old.id),managerGrants);
  assert.equal(legacy.find(r=>r.viewId===scope).canEdit,1);
 }finally{f.sql.close();}
});
