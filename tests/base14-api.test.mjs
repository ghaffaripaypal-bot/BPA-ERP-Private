import {apiScopes} from '../app/lib/access-operations.mjs';
import {factoryManagerAccountId} from '../app/lib/factory-hr-approval.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
const require=createRequire(import.meta.url),esbuild=require(require.resolve('esbuild',{paths:[path.dirname(require.resolve('wrangler/package.json'))]}));
const db=new SqliteBinding(':memory:');globalThis.__base14Db=db;
for(const name of readdirSync('drizzle').filter(n=>/^\d{4}_.+\.sql$/.test(n)).sort())db.database.exec(readFileSync('drizzle/'+name,'utf8'));
for(const [name,type] of [['email',"TEXT NOT NULL DEFAULT ''"],['mobile',"TEXT NOT NULL DEFAULT ''"],['avatar_key',"TEXT NOT NULL DEFAULT ''"],['must_change_pin','INTEGER NOT NULL DEFAULT 0']])if(!db.database.prepare('PRAGMA table_info(factory_users)').all().some(c=>c.name===name))db.database.exec(`ALTER TABLE factory_users ADD COLUMN ${name} ${type}`);
const routeImports=Object.keys(apiScopes).filter(key=>readFileSync('app/api/'+key+'/route.ts','utf8').includes('requireSessionUser')).map((key,index)=>({key,index}));
const routeSource=routeImports.map(({key,index})=>`import * as r${index} from './app/api/${key}/route.ts';`).join('\n')+'\nexport const allRoutes={'+routeImports.map(({key,index})=>JSON.stringify(key)+':r'+index).join(',')+'};';
const bundle=await esbuild.build({stdin:{contents:routeSource+"export * as gate from './app/api/access-operation/route.ts';export * as payroll from './app/api/payroll/route.ts';export * as finance from './app/api/finance/route.ts';export * as access from './app/api/admin/access/route.ts';",resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm',logLevel:'silent',plugins:[{name:'local-db',setup(b){
 b.onResolve({filter:/runtime-schema$/},()=>({path:'runtime',namespace:'local'}));
 b.onResolve({filter:/^(?:\.\.\/)+db$/},()=>({path:'db',namespace:'local'}));
 b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'local'}));
 b.onLoad({filter:/.*/,namespace:'local'},a=>({contents:a.path==='env'?'export const env={get DB(){return globalThis.__base14Db}};':'export const getD1=()=>globalThis.__base14Db;export const getRuntimeD1=getD1;export const RUNTIME_SCHEMA_MISSING="RUNTIME_SCHEMA_MISSING";export const runtimeSchemaErrorMessage=(_error,fallback)=>fallback;'}));
}}]});
const api=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
test.after(()=>{db.close();delete globalThis.__base14Db;});
const roles=['ادمین سیستم','تاسیسات','سرپرست انبارها','سرپرست تأسیسات','سرپرست تزریق','سرپرست تولید','مدیر تولید','مسئول QC','مسئول انبار کلین‌روم','مسئول بازرگانی','مسئول برنامه‌ریزی','مسئول فنی','مسئول واحد بسته‌بندی','ممیز جامع سامانه','کارمند اداری','کمک‌سرپرست تولید'];
function account(role,index){const id=role==='ممیز جامع سامانه'?'usr-milad-zamani':'BASE14-'+index;
 db.database.prepare('INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES(?,?,?,?,1)').run(id,id,'Synthetic',role);
 db.database.prepare("INSERT INTO app_sessions(id,user_id,expires_at) VALUES(?,?,datetime('now','+1 day'))").run('SESSION-'+id,id);
 for(const scope of ['payroll','finance'])db.database.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,1,1,1,1) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1,can_record=1,can_edit=1,can_approve=1').run(id+scope,role,scope);
 // The seeded auditor has admin:system-owner; its required admin parent is
 // part of the real account baseline, rather than an implicit ID bypass.
 if(role==='ممیز جامع سامانه')db.database.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,1,0,0,0) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1').run(id+'admin',role,'admin');
 return {id,role,cookie:'bpa_session=SESSION-'+id};}
const request=(actor,url,body)=>new Request('http://local/api/'+url,{method:body?'POST':'GET',headers:{cookie:actor.cookie,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
const allow=(actor,scope,action,value=1)=>db.database.prepare("INSERT INTO access_operation_grants VALUES('role',?,?,?,?) ON CONFLICT DO UPDATE SET allowed=excluded.allowed").run(actor.role,scope,action,value);

for(const [index,role] of roles.entries())test('BASE14 API allowed/denied for role '+role,async()=>{
 const actor=account(role,index);
 for(const action of ['export','print','delete']){
  const before=db.database.prepare('SELECT total_changes() n').get().n;
  assert.equal((await api.gate.GET(request(actor,`access-operation?scope=payroll&action=${action}`))).status,403);
  if(action!=='delete')assert.equal((await api.payroll.GET(request(actor,`payroll?purpose=${action}`))).status,403);
  assert.equal(db.database.prepare('SELECT total_changes() n').get().n,before,'denial must precede any route schema/business write');
  allow(actor,'payroll',action);
  assert.equal((await api.gate.GET(request(actor,`access-operation?scope=payroll&action=${action}`))).status,200);
  if(action!=='delete'){const response=await api.payroll.GET(request(actor,`payroll?purpose=${action}`));assert.equal(response.status,200,await response.clone().text());}
  if(action==='delete'){
   allow(actor,'finance','delete');
   const accountId='ROLE-ACCOUNT-'+index,transactionId='ROLE-TX-'+index;
   db.database.prepare("INSERT INTO finance_accounts(id,account_type,name,opening_balance,created_by_user_id,created_by_name) VALUES(?,'petty_cash','Synthetic',10000,?,'Synthetic')").run(accountId,actor.id);
   db.database.prepare("INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,description,credit,created_by_user_id,created_by_name) VALUES(?,?,'1405/07/21','payment','Synthetic',1200,?,'Synthetic')").run(transactionId,accountId,actor.id);
   const previewResponse=await api.finance.GET(request(actor,'finance?cancelTransactionId='+transactionId));assert.equal(previewResponse.status,200);const {preview}=await previewResponse.json();
   const deleted=await api.finance.POST(request(actor,'finance',{action:'delete-transaction',id:transactionId,reason:'Local per-role test',confirmed:true,expectedRevision:preview.revision,expectedLedgerRevision:preview.ledgerRevision}));assert.equal(deleted.status,200,await deleted.clone().text());
   assert.equal(db.database.prepare('SELECT COUNT(*) n FROM finance_transaction_cancellations WHERE transaction_id=?').get(transactionId).n,1);
   allow(actor,'finance','delete',0);
  }
  allow(actor,'payroll',action,0);
  assert.equal((await api.gate.GET(request(actor,`access-operation?scope=payroll&action=${action}`))).status,403,'revocation applies on the next request');
 }
 const before=db.database.prepare('SELECT total_changes() n').get().n;
 assert.equal((await api.payroll.GET(request(actor,'payroll?complete=1'))).status,403);
 assert.equal((await api.finance.POST(request(actor,'finance',{action:'delete-transaction',id:'UNTOUCHED',reason:'copy',confirmed:true}))).status,403);
 assert.equal(db.database.prepare('SELECT total_changes() n').get().n,before);
});

test('BASE14 unauthorized session, invalid operation, unsupported scope and personal deny fail closed',async()=>{
 assert.equal((await api.gate.GET(new Request('http://local/api/access-operation?scope=payroll&action=export'))).status,401);
 const actor={id:'BASE14-0',role:roles[0],cookie:'bpa_session=SESSION-BASE14-0'};allow(actor,'payroll','export');
 db.database.prepare("INSERT INTO access_operation_grants VALUES('user',?,'payroll','export',0)").run(actor.id);
 assert.equal((await api.gate.GET(request(actor,'access-operation?scope=payroll&action=export'))).status,403);
 for(const query of ['scope=payroll&action=invalid','scope=dashboard&action=delete'])assert.equal((await api.gate.GET(request(actor,'access-operation?'+query))).status,403);
 assert.equal((await api.payroll.GET(request(actor,'payroll?purpose=invalid'))).status,403);
});


test('BASE14 every mapped data endpoint rejects direct export before any write',async()=>{
 const actor={id:'BASE14-0',role:roles[0],cookie:'bpa_session=SESSION-BASE14-0'};
 for(const [route,handlers] of Object.entries(api.allRoutes)){
  if(!handlers.GET)continue;
  const before=db.database.prepare('SELECT total_changes() n').get().n;
  const response=await handlers.GET(request(actor,route+'?purpose=export'));
  assert.equal(response.status,403,route+' must preserve the central denial status');
  assert.equal(db.database.prepare('SELECT total_changes() n').get().n,before,route+' must deny before schema/data writes');
 }
});

test('BASE14 query purpose cannot disguise destructive POST and valid deletion retains the audit',async()=>{
 const actor={id:'BASE14-0',role:roles[0],cookie:'bpa_session=SESSION-BASE14-0'};
 allow(actor,'finance','export');
 const denied=await api.finance.POST(request(actor,'finance?purpose=export',{action:'delete-transaction',id:'COPY',reason:'copy',confirmed:true}));assert.equal(denied.status,403);
 allow(actor,'finance','delete');
 db.database.exec("INSERT INTO finance_accounts(id,account_type,name,opening_balance,created_by_user_id,created_by_name) VALUES('BASE14-ACCOUNT','petty_cash','Synthetic',10000,'BASE14','Synthetic');INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,description,credit,is_official_invoice,created_by_user_id,created_by_name) VALUES('BASE14-TX','BASE14-ACCOUNT','1405/07/21','payment','Synthetic',1200,1,'BASE14','Synthetic')");
 const previewResponse=await api.finance.GET(request(actor,'finance?cancelTransactionId=BASE14-TX'));assert.equal(previewResponse.status,200);const {preview}=await previewResponse.json();
 const response=await api.finance.POST(request(actor,'finance',{action:'delete-transaction',id:'BASE14-TX',reason:'Local permission test',confirmed:true,expectedRevision:preview.revision,expectedLedgerRevision:preview.ledgerRevision}));
 assert.equal(response.status,200,await response.clone().text());
 assert.equal(db.database.prepare("SELECT COUNT(*) n FROM finance_transaction_cancellations WHERE transaction_id='BASE14-TX'").get().n,1);
 assert.equal(db.database.prepare("SELECT COUNT(*) n FROM audit_events WHERE entity_id='BASE14-TX' AND action='delete_transaction'").get().n,1);
});

test('BASE14 seven-field role save is atomic, stale saves fail, personal deny and reset preserve inheritance',async()=>{
 const actor={id:'BASE14-0',role:roles[0],cookie:'bpa_session=SESSION-BASE14-0'};
 db.database.prepare("INSERT INTO role_permissions(id,role_title,view_id,can_view,can_edit) VALUES('BASE14-ADMIN',?,'admin',1,1)").run(actor.role);
 let response=await api.access.GET(request(actor,'admin/access?kind=role&id='+encodeURIComponent(actor.role)));assert.equal(response.status,200);const before=await response.json();
 const rows=[{viewId:'warehouse',canView:1,canRecord:1,canEdit:1,canApprove:0,canDelete:0,canExport:1,canPrint:1},{viewId:'warehouse:history',canView:1,canRecord:0,canEdit:0,canApprove:0,canDelete:0,canExport:0,canPrint:1},{viewId:'admin',canView:1,canRecord:0,canEdit:1,canApprove:0,canDelete:0,canExport:0,canPrint:0}];
 const body={kind:'role',id:actor.role,revision:before.revision,rows};
 response=await api.access.POST(request(actor,'admin/access',body));assert.equal(response.status,200,await response.clone().text());
 assert.equal((await api.access.POST(request(actor,'admin/access',body))).status,409);
 assert.equal((await api.gate.GET(request(actor,'access-operation?scope=warehouse:history&action=print'))).status,200);
 assert.equal((await api.gate.GET(request(actor,'access-operation?scope=warehouse:history&action=export'))).status,403);
 const personal=await(await api.access.GET(request(actor,'admin/access?kind=user&id='+actor.id))).json();
 assert.equal(personal.baseline.find(r=>r.viewId==='warehouse').canPrint,1,'personal preview must include role output inheritance');
 const denied=[{viewId:'warehouse',canView:1,canRecord:0,canEdit:0,canApprove:0,canDelete:0,canExport:0,canPrint:0}];
 response=await api.access.POST(request(actor,'admin/access',{kind:'user',id:actor.id,revision:personal.revision,rows:[...denied,{viewId:'admin',canView:1,canRecord:0,canEdit:1,canApprove:0,canDelete:0,canExport:0,canPrint:0}]}));assert.equal(response.status,200);
 assert.equal((await api.gate.GET(request(actor,'access-operation?scope=warehouse:history&action=print'))).status,403);
 const current=await response.json();
 response=await api.access.POST(request(actor,'admin/access',{kind:'user',id:actor.id,revision:current.revision,rows:[]}));assert.equal(response.status,200);
 assert.equal((await api.gate.GET(request(actor,'access-operation?scope=warehouse:history&action=print'))).status,200);
});


test('BASE14 explicit personal leave operations survive universal entry-point grants',async()=>{
 const actor={id:'BASE14-1',role:roles[1],cookie:'bpa_session=SESSION-BASE14-1'};
 for(const action of ['delete','export','print']){
  allow(actor,'leave',action);
  assert.equal((await api.gate.GET(request(actor,'access-operation?scope=leave&action='+action))).status,200,action);
 }
});

test('BASE14 legacy maintenance backup and reset paths require the independent operations before writes',async()=>{
 const actor={id:'usr-milad-zamani',role:'ممیز جامع سامانه',cookie:'bpa_session=SESSION-usr-milad-zamani'};
 db.database.prepare("INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('BASE14-BACKUP',?,'backup',1,1,1,1)").run(actor.role);
 const before=db.database.prepare('SELECT total_changes() n').get().n;
 const handlers=api.allRoutes['admin/system-maintenance'];
 assert.equal((await handlers.GET(request(actor,'admin/system-maintenance?action=backup'))).status,403);
 assert.equal((await handlers.POST(request(actor,'admin/system-maintenance',{}))).status,403);
 assert.equal(db.database.prepare('SELECT total_changes() n').get().n,before);
});


test('BASE14 state-transition deletion aliases and child export cannot bypass independent grants',async()=>{
 const actor={id:'BASE14-2',role:roles[2],cookie:'bpa_session=SESSION-BASE14-2'};
 for(const scope of ['master-definitions','module','qc-inspections','warehouse','admin'])db.database.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,1,1,1,1)').run('ALIASES-'+scope,actor.role,scope);
 const calls=[['admin/users',{id:'UNTOUCHED',isActive:false}],['finance',{action:' delete-transaction ',id:'UNTOUCHED',confirmed:true,reason:'copy'}],['payroll',{action:' archive-personnel ',id:'UNTOUCHED'}],['payroll',{action:'set-advance-status',id:'UNTOUCHED',status:' cancelled '}],['payroll',{action:'set-advance-status',id:'UNTOUCHED',status:'cancelled'}],['master-definitions',{action:'set-active',id:'UNTOUCHED',isActive:false}],['module-records',{action:'reset-test-data'}],['qc-inspections',{action:'set-template-active',id:'UNTOUCHED',isActive:0}]];
 for(const [route,body] of calls){const before=db.database.prepare('SELECT total_changes() n').get().n;assert.equal((await api.allRoutes[route].POST(request(actor,route,body))).status,403,route);assert.equal(db.database.prepare('SELECT total_changes() n').get().n,before);}
 allow(actor,'warehouse','export');
 db.database.prepare("INSERT INTO access_operation_grants VALUES('user',?,'warehouse:history','export',0)").run(actor.id);
 assert.equal((await api.allRoutes.warehouses.GET(request(actor,'warehouses?action=movement-history&purpose=export'))).status,403);
});


test('BASE14 a single inherited operation override does not revoke sibling operations or ordinary viewing',async()=>{
 const actor={id:'BASE14-3',role:roles[3],cookie:'bpa_session=SESSION-BASE14-3'};
 db.database.prepare("INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('PARTIAL-ROOT',?,'warehouse',1,1,1,1)").run(actor.role);
 allow(actor,'warehouse','export');allow(actor,'warehouse','print');
 db.database.prepare("INSERT INTO access_operation_grants VALUES('user',?,'warehouse:history','export',0)").run(actor.id);
 assert.equal((await api.gate.GET(request(actor,'access-operation?scope=warehouse:history&action=export'))).status,403);
 assert.equal((await api.gate.GET(request(actor,'access-operation?scope=warehouse:history&action=print'))).status,200);
 assert.equal((await api.allRoutes.warehouses.GET(request(actor,'warehouses?action=movement-history&purpose=print'))).status,200);
});

test('petty cash ledger export requires a revocable role grant and the account owner',async()=>{
 const actor={id:'BASE14-9',role:roles[9],cookie:'bpa_session=SESSION-BASE14-9'};
 // Use the same grants as the verified finance role, with a local synthetic user.
 if(!db.database.prepare('SELECT id FROM factory_users WHERE id=?').get(actor.id))account(actor.role,9);
 const scope='finance:petty-cash-ledger';
 const check=async (accountId,action='export')=>await api.gate.GET(request(actor,'access-operation?'+new URLSearchParams({scope,action,...(accountId?{accountId}:{})})));
 const insert=db.database.prepare('INSERT INTO finance_accounts(id,account_type,name,created_by_user_id,created_by_name) VALUES(?,?,?,?,?)');
 insert.run('ROSTAMI-OWN-PETTY','petty_cash','Synthetic',actor.id,'Synthetic');
 insert.run('ROSTAMI-OTHER-PETTY','petty_cash','Synthetic','someone-else','Synthetic');
 insert.run('ROSTAMI-OWN-BANK','bank','Synthetic',actor.id,'Synthetic');
 const before=()=>db.database.prepare('SELECT total_changes() AS n').get().n;
 let changes=before();
 assert.equal((await check('ROSTAMI-OWN-PETTY')).status,403);
 assert.equal(before(),changes);
 db.database.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES(?,?,?,1)').run('ROSTAMI-PETTY-SCOPE',actor.role,scope);
 allow(actor,scope,'export');
 changes=before();
 assert.equal((await check('ROSTAMI-OWN-PETTY')).status,200);
 for(const id of ['ROSTAMI-OTHER-PETTY','ROSTAMI-OWN-BANK','MISSING',''])assert.equal((await check(id)).status,403,id);
 assert.equal((await check('ROSTAMI-OWN-PETTY','print')).status,403);
 assert.equal((await api.gate.GET(request(actor,'access-operation?scope=finance&action=export'))).status,403);
 assert.equal(before(),changes,'read-only authorization');
 db.database.prepare('INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES(?,?,0,0,0,0,?)').run(actor.id,scope,actor.id);
 assert.equal((await check('ROSTAMI-OWN-PETTY')).status,403,'personal denial narrows the role');
 db.database.prepare('DELETE FROM user_permission_overrides WHERE user_id=? AND view_id=?').run(actor.id,scope);
 allow(actor,scope,'export',0);
 assert.equal((await check('ROSTAMI-OWN-PETTY')).status,403,'role revocation takes effect without reload');
 allow(actor,'finance','export');
 assert.equal((await check('ROSTAMI-OTHER-PETTY')).status,200,'general finance export holders retain existing ledger access');
 db.database.prepare("UPDATE role_permissions SET can_view=0 WHERE role_title=? AND view_id='finance'").run(actor.role);
 assert.equal((await check('ROSTAMI-OWN-PETTY')).status,403,'finance view is always required');
 db.database.prepare("UPDATE role_permissions SET can_view=1 WHERE role_title=? AND view_id='finance'").run(actor.role);
 allow(actor,'finance','export',0);
 const saved=await api.finance.POST(request(actor,'finance',{action:'save-transaction',
  accountId:'ROSTAMI-OWN-PETTY',ledgerAccountId:'ROSTAMI-OWN-PETTY',transactionDate:'۱۴۰۵/۰۶/۰۱',
  direction:'credit',credit:100,description:'پرداخت آزمایشی مربوط به ماه پیش'}));
 assert.equal(saved.status,200,await saved.clone().text());
 const entry=await saved.json();
 assert.equal(entry.transactions.find(row=>row.id===entry.documentId).transactionDate,'1405/06/01');
});

test('Tehran ledger Excel has its own revocable per-account permission without general finance or print access',async()=>{
 const holder=account(roles[9],90);
 const peer={id:'BASE14-9',role:roles[9],cookie:'bpa_session=SESSION-BASE14-9'};
 const scope='finance:tehran-payments';
 allow(holder,'finance','export',0);
 const check=(actor,action='export',requested=scope)=>api.gate.GET(request(actor,'access-operation?'+new URLSearchParams({scope:requested,action})));
 const changes=()=>db.database.prepare('SELECT total_changes() AS n').get().n;
 const flags=async actor=>(await (await api.finance.GET(request(actor,'finance'))).json()).permissions;
 assert.equal((await flags(holder)).canExportTehran,false);
 assert.equal((await check(holder)).status,403);
 db.database.prepare("INSERT INTO access_operation_grants VALUES('user',?,?, 'export',1)").run(holder.id,scope);
 assert.equal((await check(holder)).status,403,'an export operation alone does not open the scoped view');
 db.database.prepare('INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES(?,?,1,0,0,0,?)').run(holder.id,scope,holder.id);
 assert.equal((await flags(holder)).canExportTehran,true);
 assert.equal((await flags(peer)).canExportTehran,false);
 const before=changes();
 assert.equal((await check(holder)).status,200);
 assert.equal((await check(peer)).status,403);
 for(const action of ['print','delete'])assert.equal((await check(holder,action)).status,403);
 assert.equal((await check(holder,'export','finance')).status,403);
 assert.equal((await api.finance.GET(request(holder,'finance?purpose=export'))).status,403);
 assert.equal(changes(),before,'scope gate is read-only');
 db.database.prepare("UPDATE access_operation_grants SET allowed=0 WHERE subject_type='user' AND subject_id=? AND scope=? AND action='export'").run(holder.id,scope);
 assert.equal((await check(holder)).status,403,'revocation takes effect on the next export without re-login');
 allow(holder,'finance','export',1);
 assert.equal((await check(peer)).status,403,'finance export must not implicitly grant the independent scope');
});

test('explicit manager account can read and export only Tehran payments without opening general finance',async()=>{
 const role='مدیر کارخانه',scope='finance:tehran-payments';
 const peer=account(role,91),manager={id:factoryManagerAccountId,role,cookie:'bpa_session=SYN-EXACT-FACTORY-MANAGER'};
 const database=db.database;
 database.prepare('INSERT INTO factory_users(id,username,display_name,role_title) VALUES(?,?,?,?)').run(manager.id,manager.id,'Synthetic manager',role);
 database.prepare("INSERT INTO app_sessions(id,user_id,expires_at) VALUES('SYN-EXACT-FACTORY-MANAGER',?,datetime('now','+1 day'))").run(manager.id);
 const roleFlag=database.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES(?,?,?,1) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1');
 roleFlag.run('SYN-FACTORY-MANAGER',role,'factory-manager');
 const gate=(actor,action='export',access=scope)=>api.gate.GET(request(actor,'access-operation?'+new URLSearchParams({scope:access,action})));
 assert.equal((await gate(manager)).status,403);
 roleFlag.run('SYN-TEHRAN-ROLE',role,scope);
 allow(manager,scope,'export');
 assert.equal((await gate(manager)).status,403,'an inherited role grant cannot activate the exact manager exception');
 const personal=database.prepare('INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES(?,?,1,0,0,0,?)');
 const exportGrant=database.prepare("INSERT INTO access_operation_grants VALUES('user',?,?, 'export',1)");
 for(const actor of [manager,peer])personal.run(actor.id,scope,actor.id);
 assert.equal((await gate(manager)).status,403,'the personal view must be accompanied by a personal export grant');
 for(const actor of [manager,peer])exportGrant.run(actor.id,scope);
 assert.equal((await gate(manager)).status,200);
 assert.equal((await gate(peer)).status,403,'same-role peer cannot use the exact account exception');
 assert.equal((await gate(manager,'print')).status,403);
 assert.equal((await gate(manager,'export','finance')).status,403);
 assert.equal((await gate(manager,'export','finance:petty-cash-ledger')).status,403);
 const scoped=api.allRoutes['tehran-payments'];
 const insert=database.prepare(`INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,description,credit,entry_source,notes,reference_no,created_by_user_id,created_by_name)
  VALUES(?,?,'1405/07/21','payment',?,1200,?,'PRIVATE_FIXTURE_NOTE','PRIVATE_FINANCE_REFERENCE',?,'Synthetic')`);
 insert.run('SYN-TEHRAN-VISIBLE','','هدف آزمون','tehran',manager.id);
 insert.run('SYN-TEHRAN-CANCELLED','','ابطال آزمون','tehran',manager.id);
 database.prepare("INSERT INTO finance_accounts(id,account_type,name,created_by_user_id,created_by_name) VALUES('SYN-TEHRAN-OTHER-LEDGER','petty_cash','Synthetic',?,'Synthetic')").run(manager.id);
 insert.run('SYN-TEHRAN-OTHER','SYN-TEHRAN-OTHER-LEDGER','گردش مستقل آزمون','account',manager.id);
 database.exec("INSERT INTO finance_transaction_cancellations(transaction_id,reason,cancelled_by_user_id,cancelled_by_name,audit_event_id) VALUES('SYN-TEHRAN-CANCELLED','synthetic','synthetic','synthetic','SYN-TEHRAN-CANCEL-AUDIT')");
 const changes=()=>database.prepare('SELECT total_changes() AS n').get().n,before=changes();
 const response=await scoped.GET(request(manager,'tehran-payments?accountId=BASE14-ACCOUNT'));
 assert.equal(response.status,200,await response.clone().text());
 const data=await response.json();
 assert.deepEqual(Object.keys(data).sort(),['permissions','tehranPayments']);
 assert.deepEqual(data.permissions,{canExportTehran:true});
 assert.equal(data.tehranPayments.some(row=>row.id==='SYN-TEHRAN-VISIBLE'),true);
 assert.equal(data.tehranPayments.some(row=>row.id==='SYN-TEHRAN-CANCELLED'||row.id==='SYN-TEHRAN-OTHER'),false);
 assert.ok(data.tehranPayments.every(row=>row.entrySource==='tehran'&&!('accountId' in row)&&!('runningBalance' in row)&&!('notes' in row)&&!('referenceNo' in row)));
 assert.equal((await scoped.GET(request(peer,'tehran-payments'))).status,403);
 assert.equal((await scoped.GET(new Request('http://local/api/tehran-payments'))).status,401);
 assert.equal(scoped.POST,undefined);
 assert.equal(scoped.DELETE,undefined);
 for(const query of ['', '?section=tehran-payments','?report=expenses','?purpose=export','?history=cancelled'])assert.equal((await api.finance.GET(request(manager,'finance'+query))).status,403);
 assert.equal((await api.finance.POST(request(manager,'finance',{action:'save-tehran-payment'}))).status,403);
 assert.equal(changes(),before);
 database.prepare("UPDATE access_operation_grants SET allowed=0 WHERE subject_type='user' AND subject_id=? AND scope=?").run(manager.id,scope);
 assert.equal((await scoped.GET(request(manager,'tehran-payments'))).status,403);
});

test('Rostami can edit a historical Tehran payment and export official invoices without general export',async()=>{
 const database=db.database;
 const actor={id:'usr-0a582200-0',role:roles[9],cookie:'bpa_session=SYN-ROSTAMI-INVOICE'};
 const peer=account(roles[9],92);
 const scope='finance:official-invoices';
 database.prepare('INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES(?,?,?,?,1)').run(actor.id,actor.id,'Synthetic Rostami',actor.role);
 database.prepare("INSERT INTO app_sessions(id,user_id,expires_at) VALUES('SYN-ROSTAMI-INVOICE',?,datetime('now','+1 day'))").run(actor.id);
 allow(actor,'finance','export',0);
 const check=(user,requested=scope,action='export')=>api.gate.GET(request(user,'access-operation?'+new URLSearchParams({scope:requested,action})));
 assert.equal((await check(actor)).status,200);
 assert.equal((await check(peer)).status,403);
 assert.equal((await check(actor,'finance')).status,403);
 assert.equal((await check(actor,scope,'print')).status,403);
 assert.equal((await check(actor,scope,'delete')).status,403);
 assert.equal((await api.finance.GET(request(actor,'finance?purpose=export'))).status,403);
 const insert=database.prepare(`INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,counterparty,description,credit,entry_source,
   is_official_invoice,created_by_user_id,created_by_name) VALUES(?,'',?,'payment','Synthetic',?,1200,'tehran',1,?,'Original')`);
 insert.run('SYN-ROSTAMI-OLDER','1404/12/01','Historic payment',peer.id);
 insert.run('SYN-ROSTAMI-NEWER','1405/08/01','Newer payment',peer.id);
 const response=await api.finance.GET(request(actor,'finance'));
 assert.equal(response.status,200);
 const data=await response.json();
 assert.equal(data.permissions.canExportOfficialInvoices,true);
 const old=data.tehranPayments.find(row=>row.id==='SYN-ROSTAMI-OLDER');
 assert.equal(old.transactionDate,'1404/12/01');
 assert.equal(old.can_edit,true);
 assert.ok(data.officialInvoices.some(row=>row.id===old.id));
 const edit={action:'update-tehran-payment',id:old.id,expectedRevision:old.revision,transactionDate:old.transactionDate,
   credit:1300,direction:'credit',counterparty:'Synthetic',description:'Corrected payment',reason:'Synthetic correction',isOfficialInvoice:true};
 assert.equal((await api.finance.POST(request(actor,'finance',edit))).status,200);
 assert.equal((await api.finance.POST(request(actor,'finance',edit))).status,409);
 const updated=database.prepare('SELECT credit,created_by_user_id FROM finance_transactions WHERE id=?').get(old.id);
 assert.equal(updated.credit,1300);
 assert.equal(updated.created_by_user_id,peer.id);
 const audit=database.prepare('SELECT before_data,after_data,created_by_user_id FROM audit_events WHERE entity_id=? AND action=?').all(old.id,'update_transaction');
 assert.equal(audit.length,1);
 assert.equal(JSON.parse(audit[0].before_data).credit,1200);
 assert.equal(JSON.parse(audit[0].after_data).credit,1300);
 assert.equal(audit[0].created_by_user_id,actor.id);
 database.prepare("UPDATE role_permissions SET can_view=0 WHERE role_title=? AND view_id='finance'").run(actor.role);
 assert.equal((await check(actor)).status,403,'denying finance view revokes the narrow operation');
 database.prepare("UPDATE role_permissions SET can_view=1 WHERE role_title=? AND view_id='finance'").run(actor.role);
 const otherRole=account('Synthetic finance role',93);
 database.prepare('UPDATE factory_users SET role_title=? WHERE id=?').run(otherRole.role,actor.id);
 assert.equal((await check(actor)).status,403,'same active account in another role loses the narrow operation');
 allow(peer,'finance','export',1);
 assert.equal((await check(peer)).status,200,'existing general finance exporters retain official invoice output');
});
