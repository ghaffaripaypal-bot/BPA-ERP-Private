import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';
import {normalizeInjectionInput,injectionPlanDate,injectionCapacity} from '../app/lib/injection-plan-input.mjs';
import {deadlineFetch} from '../app/lib/injection-plan-client.mjs';
import {createOperationClient} from '../app/lib/operation-request.mjs';
import {pendingAssignments} from '../app/lib/assigned-notifications.mjs';
import {factoryManagerAccountId} from '../app/lib/factory-hr-approval.mjs';
const root=new URL('../',import.meta.url),mod=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,user,denied,beforeBatch;
const adapter={prepare(sql){let args=[];return{sql,bind(...a){args=a;return this;},async all(){return{results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;},run(){return /^(SELECT|PRAGMA)/.test(sql.trim())?{results:db.prepare(sql).all(...args),meta:{changes:0}}:{meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(statements){if(beforeBatch){const fn=beforeBatch;beforeBatch=null;fn();}db.exec('BEGIN');try{const r=statements.map(s=>s.run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__inj={adapter,get user(){return user;},deny(){if(denied)throw Error('ROLE_PERMISSION_DENIED');}};
function setup(){db?.close();db=new DatabaseSync(':memory:');denied=false;beforeBatch=null;user={id:'usr-vahedi',displayName:'واحدی',roleTitle:'انبار کلین‌روم'};
 for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 db.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-vahedi','inj-test-vahedi','واحدی','انبار کلین‌روم'),('usr-yazdan','inj-test-yazdan','یزدان','سرپرست تولید'),('usr-arefnia','arefnia','آقای عارف‌نیا','اپراتور تزریق');
 INSERT INTO master_definitions(id,category,code,name) VALUES('TEST-MACHINE','machine','TEST-M','TEST-M'),('TEST-MOLD-A','mold','TEST-A','قطعه آزمون الف'),('TEST-MOLD-B','mold','TEST-B','قطعه آزمون ب'),('TEST-MATERIAL','material','TEST-ABS','ABS'),('TEST-COLOR','color','TEST-BLUE','آبی')`);
}
async function api(){let s=readFileSync(new URL('app/api/injection-weekly-plans/route.ts',root),'utf8');const auth=mod(`export const requireSessionUser=async()=>globalThis.__inj.user;export const hasRolePermission=async(u,v,a='view')=>{if(u.accessResolved)return !!u.permissions?.find(row=>row.viewId===v)?.['can'+a[0].toUpperCase()+a.slice(1)];return !(u.id==='usr-vahedi'&&v==='injection-plan'&&a==='edit');};export const requireRolePermission=async(u,v,a)=>{globalThis.__inj.deny();if(!await hasRolePermission(u,v,a))throw Error('ROLE_PERMISSION_DENIED');};export const isProductionManager=u=>u.id==='usr-milad-zamani';`);
 s=s.replaceAll('"../../../db"',JSON.stringify(mod('export const getD1=()=>globalThis.__inj.adapter;'))).replaceAll('"../../../db/runtime-schema"',JSON.stringify(mod('export const getRuntimeD1=()=>globalThis.__inj.adapter;'))).replaceAll('"../../../db/auth"',JSON.stringify(auth));
 s=s.replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,r)=>JSON.stringify(new URL(r,new URL('app/api/injection-weekly-plans/route.ts',root)).href));
 return import(mod(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));}
const body=()=>({action:'create-batch',weekLabel:'هفته آزمون',machineCode:'TEST-M',startDate:'۱۴۰۵/۰۷/۲۱',endDate:'۱۴۰۵/۰۷/۲۷',availableHours:'۸',lines:[{startDate:'۱۴۰۵/۰۷/۲۱',endDate:'۱۴۰۵/۰۷/۲۷',moldCode:'TEST-A',targetCount:'۱۰۰',materialName:'ABS',colorName:'آبی',estimatedHours:'۵'},{startDate:'۱۴۰۵/۰۷/۲۱',endDate:'۱۴۰۵/۰۷/۲۷',moldCode:'TEST-B',targetCount:'۲۰۰',materialName:'ABS',estimatedHours:'۴'}]});
const post=(api,payload,key=crypto.randomUUID())=>api.POST(new Request('http://test.invalid/api/injection-weekly-plans',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(payload)}));

test('approved and started injection dates can be changed with audit while preserving sibling, stock and all other fields',async()=>{
 setup();const handler=await api();user={id:'usr-milad-zamani',displayName:'مدیر',roleTitle:'مدیر'};
 const created=await post(handler,body());assert.equal(created.status,201,await created.clone().text());const [a,b]=(await created.json()).plans;
 user={id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'};assert.equal((await post(handler,{id:a.id,action:'approve'})).status,200);assert.equal((await post(handler,{id:b.id,action:'approve'})).status,200);
 user={id:'usr-arefnia',displayName:'عارف',roleTitle:'اپراتور تزریق'};assert.equal((await post(handler,{id:b.id,action:'start'})).status,200);
 user={id:'usr-milad-zamani',displayName:'مدیر',roleTitle:'مدیر'};const sibling=db.prepare('SELECT * FROM injection_weekly_plans WHERE id=?').get(a.id),before=db.prepare('SELECT * FROM injection_weekly_plans WHERE id=?').get(b.id),moves=db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n;
 const payload={action:'update-dates',id:b.id,startDate:'۱۴۰۵/۰۷/۲۵',endDate:'۱۴۰۵/۰۷/۳۰',editComment:'تغییر زمان اجرا',targetCount:999},key=crypto.randomUUID();
 const response=await post(handler,payload,key);assert.equal(response.status,200,await response.clone().text());const after=db.prepare('SELECT * FROM injection_weekly_plans WHERE id=?').get(b.id);
 assert.equal(after.start_date,injectionPlanDate(payload.startDate));assert.equal(after.end_date,injectionPlanDate(payload.endDate));assert.equal(after.target_count,before.target_count);assert.equal(after.status,'in_progress');assert.deepEqual(db.prepare('SELECT * FROM injection_weekly_plans WHERE id=?').get(a.id),sibling);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,moves);
 const audit=db.prepare("SELECT before_data,after_data FROM audit_events WHERE entity_id=? AND action='update-dates'").all(b.id);assert.equal(audit.length,1);assert.equal(JSON.parse(audit[0].before_data).startDate,before.start_date);assert.equal(JSON.parse(audit[0].after_data).startDate,after.start_date);assert.equal((await post(handler,payload,key)).headers.get('Idempotency-Status'),'replayed');
 assert.equal((await post(handler,{...payload,endDate:'۱۴۰۵/۰۷/۲۰'})).status,400);assert.equal((await post(handler,{...payload,editComment:''})).status,400);
 const approved=await post(handler,{...payload,id:a.id});assert.equal(approved.status,200,await approved.clone().text());
 const priorAudit=db.prepare("SELECT COUNT(*) n FROM audit_events WHERE entity_id=? AND action='update-dates'").get(b.id).n;
 beforeBatch=()=>db.prepare("UPDATE injection_weekly_plans SET start_date='2026-10-10' WHERE id=?").run(b.id);
 assert.equal((await post(handler,{...payload,startDate:'۱۴۰۵/۰۸/۰۱',endDate:'۱۴۰۵/۰۸/۰۲'})).status,409);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE entity_id=? AND action='update-dates'").get(b.id).n,priorAudit);
 user={id:'usr-vahedi',displayName:'واحدی',roleTitle:'انبار کلین‌روم'};assert.equal((await post(handler,payload)).status,403);
});

test('equal explicit injection stage grants work for any account and a general plan grant cannot execute stages',async()=>{
 setup();const handler=await api();
 const select=()=>handler.GET(new Request('http://test.invalid/api/injection-weekly-plans'));
 const configure=(id,roleTitle,scopes)=>{user={id,displayName:id,roleTitle,accessResolved:true,permissions:[
  {viewId:'injection-plan',canView:1,canRecord:1,canEdit:1,canApprove:1},
  ...scopes.map(stage=>({viewId:'injection-plan:'+stage,canView:1})),
 ]};};
 configure('first-new','برنامه‌ریزی',['manual']);
 const first=await post(handler,body());assert.equal(first.status,201,await first.clone().text());
 const id=(await first.json()).documentId,flags=(await (await select()).json()).capabilities;
 configure('second-new','کارمند اداری',['manual']);
 assert.deepEqual((await (await select()).json()).capabilities,flags);
 const later={...body(),lines:body().lines.map(line=>({...line,startDate:'1405/08/01',endDate:'1405/08/07'}))};
 {const r=await post(handler,later);assert.equal(r.status,201,await r.text());}
 assert.equal((await post(handler,{id,action:'approve'})).status,403);
 configure('second-new','کارمند اداری',['review']);
 assert.equal((await post(handler,{id,action:'approve'})).status,200);
 assert.equal((await post(handler,{id,action:'start'})).status,403);
 configure('first-new','برنامه‌ریزی',['execute']);
 assert.equal((await post(handler,{id,action:'start'})).status,200);
 configure('usr-vahedi','انبار کلین‌روم',[]);
 assert.equal((await post(handler,body())).status,403);
 assert.ok((await (await select()).json()).plans.every(row=>['approved','in_progress','completed'].includes(row.status)));
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});

test('approving one mold in a multi-part plan changes only that row, its audit and assignment',async()=>{
 setup();const handler=await api(),data=await(await post(handler,body())).json(),[first,second]=data.plans;
 user={id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'};const key=crypto.randomUUID();
 const before=db.prepare('SELECT * FROM injection_weekly_plans WHERE id=?').get(first.id),audits=db.prepare('SELECT count(*) n FROM audit_events').get().n;
 const response=await post(handler,{id:second.id,action:'approve'},key);assert.equal(response.status,200,await response.clone().text());
 assert.deepEqual(db.prepare('SELECT * FROM injection_weekly_plans WHERE id=?').get(first.id),before);
 assert.equal(db.prepare('SELECT status FROM injection_weekly_plans WHERE id=?').get(second.id).status,'approved');
 assert.equal(db.prepare('SELECT count(*) n FROM audit_events').get().n,audits+1);
 const notices=db.prepare("SELECT detail,dedupe_key FROM user_notifications WHERE user_id='usr-arefnia'").all();assert.equal(notices.length,1);assert.equal(notices[0].detail,second.partName);assert.ok(notices[0].dedupe_key.includes(second.id));
 assert.equal((await post(handler,{id:second.id,action:'approve'},key)).headers.get('Idempotency-Status'),'replayed');
 assert.equal(db.prepare('SELECT count(*) n FROM audit_events').get().n,audits+1);
 assert.equal(db.prepare('SELECT count(*) n FROM inventory_movements').get().n,0);
});

test('a fresh batch approval is rejected while historical committed batch replay is preserved',async()=>{
 setup();const handler=await api(),data=await(await post(handler,body())).json(),id=data.plans[0].id;
 user={id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'};
 const before=JSON.stringify(db.prepare('SELECT * FROM injection_weekly_plans ORDER BY id').all());
 const response=await post(handler,{id,action:'approve-batch'});assert.equal(response.status,409);assert.match((await response.json()).error,/قالب|قطعه|ردیف/);
 assert.equal(JSON.stringify(db.prepare('SELECT * FROM injection_weekly_plans ORDER BY id').all()),before);
 const {payloadHash}=await import('../app/lib/operation-payload.mjs'),key=crypto.randomUUID(),payload={id,action:'approve-batch'};
 db.exec("UPDATE injection_weekly_plans SET status='approved'");
 db.prepare('INSERT INTO operation_requests(user_id,scope,request_key,payload_hash,entity_id) VALUES(?,?,?,?,?)').run(user.id,'injection-plan:approve-batch',key,await payloadHash(payload),id);
 const audits=db.prepare('SELECT count(*) n FROM audit_events').get().n;
 const replay=await post(handler,payload,key);assert.equal(replay.status,200);assert.equal(replay.headers.get('Idempotency-Status'),'replayed');assert.equal(db.prepare('SELECT count(*) n FROM audit_events').get().n,audits);
});

test('individual mold approval pins mold and batch identity and recovers the remaining assignments',async()=>{
 setup();const handler=await api(),data=await(await post(handler,body())).json(),[first,second]=data.plans;
 user={id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'};
 beforeBatch=()=>db.prepare("UPDATE injection_weekly_plans SET mold_code='CHANGED' WHERE id=?").run(first.id);
 assert.equal((await post(handler,{id:first.id,action:'approve'})).status,409);
 assert.equal(db.prepare('SELECT status FROM injection_weekly_plans WHERE id=?').get(first.id).status,'pending_approval');
 db.prepare('UPDATE injection_weekly_plans SET mold_code=? WHERE id=?').run(first.moldCode,first.id);
 assert.equal((await post(handler,{id:first.id,action:'approve'})).status,200);
 const pending=await pendingAssignments(adapter,user,async()=>true,'usr-arefnia');assert.ok(pending.some(n=>n.targetRecordId===second.id));
 assert.equal((await post(handler,{id:second.id,action:'approve'})).status,200);
 db.prepare("DELETE FROM user_notifications WHERE user_id='usr-arefnia'").run();
 const execution=await pendingAssignments(adapter,{id:'usr-arefnia',displayName:'عارف نیا'},async()=>true,'usr-arefnia');assert.deepEqual(execution.filter(n=>n.targetView==='injection-plan').map(n=>n.targetRecordId).sort(),[first.id,second.id].sort());
});

test('injection dates and numeric targets normalize Persian/Arabic inputs and reject invalid calendars',()=>{
 assert.equal(injectionPlanDate('۱۴۰۵/۰۷/۲۱'),'1405/07/21');assert.equal(injectionPlanDate('1405/12/30'),'');assert.equal(injectionPlanDate('2026/02/30'),'');
 const p=normalizeInjectionInput({...body(),moldCode:'TEST-A',partName:'A',productName:'A',targetCount:'١٬٠٠٠'});assert.equal(p.targetCount,1000);
 assert.throws(()=>normalizeInjectionInput({...p,endDate:'1405/07/20'}),/بازه/);
 assert.throws(()=>normalizeInjectionInput({...p,targetCount:'1.5'}),/صحیح/);
 assert.deepEqual(injectionCapacity([{estimatedMinutes:300},{estimatedMinutes:240}],[],480),{plannedMinutes:540,availableMinutes:480,unknown:0,complete:true,exceeded:true});
 assert.equal(injectionCapacity([{estimatedMinutes:0}],[],480).complete,false);
});
test('multi-part program, one Yazdan assignment and audit commit once and replays the same IDs',async()=>{
 setup();const handler=await api(),key=crypto.randomUUID();const first=await post(handler,body(),key);assert.equal(first.status,201,await first.clone().text());const data=await first.json();assert.equal(data.plans.length,2);assert.equal(data.capacity.exceeded,true);assert.equal(data.plans[0].startDate,'1405/07/21');assert.equal(data.plans[0].targetCount,100);assert.equal(data.plans[1].materialName,'ABS');
 assert.equal(db.prepare('SELECT COUNT(DISTINCT batch_id) n FROM injection_weekly_plans').get().n,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM audit_events').get().n,1);
 const replay=await post(handler,body(),key);assert.equal(replay.status,200);assert.equal(replay.headers.get('Idempotency-Status'),'replayed');assert.deepEqual((await replay.json()).plans.map(r=>r.id),data.plans.map(r=>r.id));
 assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,2);
 assert.equal((await post(handler,{...body(),weekLabel:'different'},key)).status,409);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});
test('invalid or inactive choices and unauthorized actors cannot create even a partial batch',async()=>{
 setup();const handler=await api();denied=true;assert.equal((await post(handler,body())).status,403);denied=false;
 for(const patch of [{machineCode:'FORGED'},{lines:[{...body().lines[0],endDate:'۱۴۰۵/۰۷/۲۰'}]},{lines:[...body().lines,{moldCode:'FORGED',targetCount:1,materialName:'ABS'}]},{lines:[{...body().lines[0],materialName:'FORGED'}]}])assert.equal((await post(handler,{...body(),...patch})).status,400);
 db.exec("UPDATE master_definitions SET is_active=0 WHERE code='TEST-A'");assert.equal((await post(handler,body())).status,400);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,0);
});
test('notification failure rolls back the program, audit and receipt, so a guarded retry can succeed',async()=>{
 setup();const handler=await api(),key=crypto.randomUUID();db.exec("CREATE TRIGGER block_test_notice BEFORE INSERT ON user_notifications BEGIN SELECT RAISE(ABORT,'TEST_NOTICE_FAILURE');END");
 assert.equal((await post(handler,body(),key)).status,500);for(const table of ['injection_weekly_plans','operation_requests','audit_events'])assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n,0);
 db.exec('DROP TRIGGER block_test_notice');assert.equal((await post(handler,body(),key)).status,201);
});
test('batch submission stays atomic while mold approvals are independent, actor-scoped and replayable',async()=>{
 setup();const handler=await api();let response=await post(handler,{...body(),saveDraft:true});const data=await response.json(),id=data.plans[0].id;
 assert.equal(db.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,0);
 assert.equal((await post(handler,{id,action:'submit'})).status,409);
 assert.equal((await post(handler,{id,action:'submit-batch'})).status,200);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,1);
 assert.equal((await post(handler,{id,action:'approve-batch'})).status,403);
 user={id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'};const key=crypto.randomUUID();
 assert.equal((await post(handler,{id,action:'approve'},key)).status,200);assert.equal((await post(handler,{id,action:'approve'},key)).status,200);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM injection_weekly_plans WHERE status='approved'").get().n,1);
 assert.equal((await post(handler,{id:data.plans[1].id,action:'approve'})).status,200);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM injection_weekly_plans WHERE status='approved'").get().n,2);assert.equal(db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE user_id='usr-arefnia'").get().n,2);
 const recovered=await pendingAssignments(adapter,user,async()=>true,'usr-arefnia');assert.equal(recovered.filter(r=>r.targetView==='injection-plan').length,0);
});
test('late request cancellation fences batch creation, and competing target changes prevent an individual approval',async()=>{
 setup();const handler=await api(),key=crypto.randomUUID(),payload=body();const {payloadHash}=await import('../app/lib/operation-payload.mjs');
 db.prepare("INSERT INTO operation_cancellations(user_id,scope,request_key,payload_hash) VALUES(?,'injection-plan:create-batch',?,?)").run(user.id,key,await payloadHash(payload));
 assert.equal((await post(handler,payload,key)).status,409);assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,0);
 const data=await(await post(handler,payload)).json();user={id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'};
 beforeBatch=()=>db.prepare("UPDATE injection_weekly_plans SET updated_at='CONCURRENT' WHERE id=?").run(data.plans[0].id);
 assert.equal((await post(handler,{id:data.plans[0].id,action:'approve'})).status,409);assert.equal(db.prepare("SELECT status FROM injection_weekly_plans WHERE id=?").get(data.plans[0].id).status,'pending_approval');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE user_id='usr-arefnia'").get().n,0);
});
test('20-second policy also bounds an unfinished response body; timeout retains the operation key for safe retry',async()=>{
 const storage=new Map(),store={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},client=createOperationClient(),keys=[];
 const init={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'create-batch',lines:[{targetCount:1}]})};
 const hanging=deadlineFetch(async(_url,req)=>{keys.push(req.headers.get('Idempotency-Key'));return new Response(new ReadableStream({start(){}}));},15);
 await assert.rejects(client('/api/injection-weekly-plans',init,'TEST',hanging,store),/۲۰ ثانیه/);assert.ok(await client.getPending('/api/injection-weekly-plans','TEST',store,'create-batch'));
 const done=async(_url,req)=>{keys.push(req.headers.get('Idempotency-Key'));return Response.json({ok:true,documentId:'SAFE'},{headers:{'Idempotency-Key':keys.at(-1),'Idempotency-Status':'replayed'}});};
 assert.equal((await client('/api/injection-weekly-plans',init,'TEST',done,store)).status,200);assert.equal(keys[0],keys[1]);assert.equal(await client.getPending('/api/injection-weekly-plans','TEST',store,'create-batch'),null);
});


test('recipient deactivation during commit cannot leave an unsent program, and GET has no schema writes',async()=>{
 setup();const handler=await api();beforeBatch=()=>db.exec("UPDATE factory_users SET is_active=0 WHERE id='usr-yazdan'");
 const response=await post(handler,body());assert.equal(response.status,409);assert.equal(response.headers.get('Idempotency-Status'),'rejected');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,0);
 db.exec("UPDATE factory_users SET is_active=1 WHERE id='usr-yazdan'");assert.equal((await post(handler,body())).status,201);
 const changes=db.prepare('SELECT total_changes() n').get().n;const read=await handler.GET(new Request('http://test.invalid/api/injection-weekly-plans'));assert.equal(read.status,200);assert.equal(db.prepare('SELECT total_changes() n').get().n,changes);
 const notices=await pendingAssignments(adapter,{id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'},async()=>true,'usr-arefnia');assert.equal(notices.filter(n=>n.targetView==='injection-plan').length,0,'one existing assignment covers the complete batch, no extra recovery notices for sibling rows');
});


test('independent part dates override legacy common dates and roundtrip through replay, read and approval',async()=>{
 setup();const handler=await api(),key=crypto.randomUUID(),payload=body();
 payload.lines[0]={...payload.lines[0],startDate:'۱۴۰۵/۰۷/۲۱',endDate:'۱۴۰۵/۰۷/۲۲'};
 payload.lines[1]={...payload.lines[1],startDate:'١٤٠٥/٠٧/٢٥',endDate:'1405/07/27'};
 const response=await post(handler,payload,key);assert.equal(response.status,201);const data=await response.json();
 const dates=rows=>rows.map(r=>[r.startDate,r.endDate]);
 assert.deepEqual(dates(data.plans),[['1405/07/21','1405/07/22'],['1405/07/25','1405/07/27']]);
 assert.deepEqual(dates((await(await post(handler,payload,key)).json()).plans),dates(data.plans));
 const read=await(await handler.GET(new Request('http://test.invalid/api/injection-weekly-plans'))).json();
 assert.deepEqual(dates(read.plans.sort((a,b)=>a.batchRowNo-b.batchRowNo)),dates(data.plans));
 user={id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'};
 await post(handler,{id:data.plans[0].id,action:'approve'});const approved=await(await post(handler,{id:data.plans[1].id,action:'approve'})).json();
 assert.deepEqual(dates(approved.plans),dates(data.plans));assert.ok(approved.plans.every(p=>p.status==='approved'));
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});

test('invalid second part range rejects every row without falling back to common dates',async()=>{
 setup();const handler=await api();
 for(const patch of [{startDate:'1405/07/27',endDate:'1405/07/26'},{startDate:'',endDate:'1405/07/27'},{startDate:'1405/07/21',endDate:'1405/12/30'}]){
  const p=body();p.lines[1]={...p.lines[1],...patch};const response=await post(handler,p);assert.equal(response.status,400);assert.match((await response.json()).error,/ردیف 2/);
 }
 for(const table of ['injection_weekly_plans','user_notifications','audit_events'])assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n,0);
});

test('part date edits preserve siblings and history; batch machine remains protected after approval',async()=>{
 setup();const handler=await api(),data=await(await post(handler,body())).json(),before=data.plans[1];
 user={id:'usr-milad-zamani',displayName:'زمانی',roleTitle:'مدیر تولید'};
 const change={...before,action:'update',startDate:'۱۴۰۵/۰۷/۲۵',endDate:'۱۴۰۵/۰۷/۲۶',editComment:'اصلاح زمان قطعه دوم'};
 const response=await post(handler,change);assert.equal(response.status,200,await response.clone().text());const rows=(await response.json()).plans;
 assert.equal(rows[0].endDate,data.plans[0].endDate);assert.equal(rows[1].startDate,'1405/07/25');
 const event=db.prepare("SELECT before_data,after_data FROM audit_events WHERE action='update'").get();
 assert.equal(JSON.parse(event.before_data).startDate,before.startDate);assert.equal(JSON.parse(event.after_data).startDate,'1405/07/25');
 assert.equal((await post(handler,{...change,machineCode:'OTHER'})).status,409);
 user={id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'};assert.equal((await post(handler,{id:rows[1].id,action:'approve'})).status,200);
 user={id:'usr-milad-zamani',displayName:'زمانی',roleTitle:'مدیر تولید'};assert.equal((await post(handler,change)).status,200);
});

test('approved and running plans accept audited nonidentity edits without modifying linked records',async()=>{
 setup();const handler=await api(),data=await(await post(handler,body())).json(),id=data.plans[0].id;
 user={id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'};assert.equal((await post(handler,{id,action:'approve'})).status,200);user={id:'usr-arefnia',displayName:'عارف نیا',roleTitle:'اپراتور تزریق'};assert.equal((await post(handler,{id,action:'start'})).status,200);
 user={id:'usr-milad-zamani',displayName:'زمانی',roleTitle:'مدیر تولید'};const row=(await(await handler.GET(new Request('http://test.invalid/api/injection-weekly-plans'))).json()).plans.find(r=>r.id===id);
 const response=await post(handler,{...row,action:'update',targetCount:row.targetCount+10,notes:'برنامه جدید',editComment:'تغییر ظرفیت'});assert.equal(response.status,200,await response.clone().text());
 const saved=(await response.json()).plans.find(r=>r.id===id);assert.equal(saved.targetCount,row.targetCount+10);assert.equal(saved.status,'in_progress');assert.equal(saved.notes,'برنامه جدید');
 const event=db.prepare("SELECT before_data,after_data FROM audit_events WHERE action='update' ORDER BY rowid DESC").get();assert.equal(JSON.parse(event.before_data).targetCount,row.targetCount);assert.equal(JSON.parse(event.after_data).targetCount,row.targetCount+10);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
 assert.equal((await post(handler,{...saved,action:'update',materialName:'ماده متفاوت',editComment:'تغییر ماده'})).status,409);
 assert.equal(db.prepare('SELECT material_name FROM injection_weekly_plans WHERE id=?').get(id).material_name,row.materialName);
 beforeBatch=()=>db.prepare("UPDATE injection_weekly_plans SET notes='ویرایش همزمان' WHERE id=?").run(id);
 assert.equal((await post(handler,{...saved,action:'update',targetCount:saved.targetCount+1,editComment:'تغییر دیگر'})).status,409);
 assert.equal(db.prepare('SELECT notes FROM injection_weekly_plans WHERE id=?').get(id).notes,'ویرایش همزمان');
});

test('changing identity of a running plan completes it, cancels remaining, and does not create a successor',async()=>{
 setup();const handler=await api(),data=await(await post(handler,body())).json(),id=data.plans[0].id,sibling=data.plans[1].id;
 user={id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'};assert.equal((await post(handler,{id,action:'approve'})).status,200);
 user={id:'usr-arefnia',displayName:'عارف نیا',roleTitle:'اپراتور تزریق'};assert.equal((await post(handler,{id,action:'start'})).status,200);
 user={id:'usr-milad-zamani',displayName:'زمانی',roleTitle:'مدیر تولید'};const row=(await(await handler.GET(new Request('http://test.invalid/api/injection-weekly-plans'))).json()).plans.find(r=>r.id===id),old=db.prepare('SELECT * FROM injection_weekly_plans WHERE id=?').get(id),other=db.prepare('SELECT * FROM injection_weekly_plans WHERE id=?').get(sibling);
 db.prepare("INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,mold_code,part_name,material_item_id,material_name,requested_kg,delivered_kg,requested_by_user_id,requested_by_name,status) VALUES('MR1','TEST-MR1','1405/07/21','TEST-M','TEST-A','قطعه آزمون الف','TEST-STOCK','ABS',10,10,'usr-vahedi','واحدی','delivered')").run();
 db.prepare("INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name) VALUES('MR1',?,'usr-vahedi','واحدی')").run(id);const originalRequest={...db.prepare("SELECT * FROM injection_material_requests WHERE id='MR1'").get()};
 const p={...row,action:'update',moldCode:'TEST-B',partName:'قطعه آزمون ب',productName:'قطعه آزمون ب',targetCount:60,startDate:'1405/08/01',endDate:'1405/08/07',estimatedHours:'4',availableHours:'2',confirmRemaining:true,editComment:'تغییر قالب'};
 user={id:'usr-vahedi',displayName:'واحدی',roleTitle:'انبار کلین‌روم'};assert.equal((await post(handler,p)).status,403);user={id:'usr-milad-zamani',displayName:'زمانی',roleTitle:'مدیر تولید'};
 assert.equal((await post(handler,{...p,confirmRemaining:false})).status,409);
 const key=crypto.randomUUID(),res=await post(handler,p,key);assert.equal(res.status,200,await res.clone().text());const result=await res.json(),closed=result.plans.find(r=>r.id===id);
 assert.equal(closed.id,id);assert.equal(closed.status,'completed');assert.equal(closed.targetCount,old.target_count);assert.equal(closed.partName,old.part_name);assert.equal(closed.moldCode,old.mold_code);assert.equal(closed.materialName,old.material_name);
 assert.equal(result.documentId,id);assert.equal(result.remainingCancelled,true);assert.equal(result.injectedQuantity,0);assert.equal(result.cancelledRemaining,old.target_count);
 const prior=db.prepare('SELECT * FROM injection_weekly_plans WHERE id=?').get(id);assert.deepEqual({...prior,status:old.status,updated_by_name:old.updated_by_name,updated_at:old.updated_at},{...old});assert.equal(prior.status,'completed');assert.deepEqual(db.prepare('SELECT * FROM injection_weekly_plans WHERE id=?').get(sibling),other);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_plan_successions').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,2);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
 const listed=(await(await handler.GET(new Request('http://test.invalid/api/injection-weekly-plans'))).json()).plans;assert.equal(listed.find(r=>r.id===id).nextProgramId,'');assert.equal(listed.find(r=>r.id===id).status,'completed');assert.equal(listed.find(r=>r.id===sibling).previousProgramId,'');
 assert.deepEqual({...db.prepare("SELECT * FROM injection_material_requests WHERE id='MR1'").get()},originalRequest);assert.equal(db.prepare("SELECT program_row_id FROM injection_material_program_links WHERE request_id='MR1'").get().program_row_id,id);
 const event=db.prepare("SELECT summary,before_data,after_data,created_by_user_id,created_by_name FROM audit_events WHERE entity_id=? AND action='update' ORDER BY rowid DESC").get(id);
 assert.match(event.summary,/لغو باقی‌مانده/);assert.ok(event.summary.includes('تغییر قالب'));assert.equal(event.created_by_user_id,'usr-milad-zamani');assert.equal(event.created_by_name,'زمانی');
 const after=JSON.parse(event.after_data);assert.equal(after.status,'completed');assert.equal(after.injectedQuantity,0);assert.equal(after.cancelledRemaining,old.target_count);assert.equal(after.closedWithoutSuccessor,true);
 const replay=await post(handler,p,key);assert.equal(replay.headers.get('Idempotency-Status'),'replayed');assert.equal((await replay.json()).plans.find(r=>r.id===id).status,'completed');assert.equal((await post(handler,p)).status,409);assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_plan_successions').get().n,0);
});

test('plan read remains compatible with a database predating succession migration',async()=>{
 setup();const handler=await api(),created=await(await post(handler,body())).json();db.exec('DROP TABLE injection_plan_successions');const response=await handler.GET(new Request('http://test.invalid/api/injection-weekly-plans'));assert.equal(response.status,200);const rows=(await response.json()).plans;assert.equal(rows.find(r=>r.id===created.plans[0].id).previousProgramId,'');assert.equal(rows.find(r=>r.id===created.plans[0].id).nextProgramId,'');
});

test('identity close rejects concurrent edits of the same plan without closing it or creating a successor',async()=>{
 setup();const handler=await api(),data=await(await post(handler,body())).json(),id=data.plans[0].id,sibling=data.plans[1].id;
 user={id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'};assert.equal((await post(handler,{id,action:'approve'})).status,200);
 user={id:'usr-milad-zamani',displayName:'زمانی',roleTitle:'مدیر تولید'};const row=(await(await handler.GET(new Request('http://test.invalid/api/injection-weekly-plans'))).json()).plans.find(r=>r.id===id);
 const p={...row,action:'update',moldCode:'TEST-B',partName:'قطعه آزمون ب',productName:'قطعه آزمون ب',targetCount:60,startDate:'1405/08/01',endDate:'1405/08/07',confirmRemaining:true,editComment:'تغییر قالب'};
 beforeBatch=()=>db.prepare("UPDATE injection_weekly_plans SET notes='همزمان' WHERE id=?").run(id);assert.equal((await post(handler,p)).status,409);assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_plan_successions').get().n,0);assert.equal(db.prepare('SELECT status FROM injection_weekly_plans WHERE id=?').get(id).status,'approved');
 const siblingBefore=db.prepare('SELECT * FROM injection_weekly_plans WHERE id=?').get(sibling);
 const closed=await post(handler,{...p,notes:'همزمان'});assert.equal(closed.status,200,await closed.clone().text());
 const closedBody=await closed.json();assert.equal(closedBody.remainingCancelled,true);assert.equal(closedBody.plans.find(r=>r.id===id).status,'completed');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_plan_successions').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,2);
 assert.deepEqual(db.prepare('SELECT * FROM injection_weekly_plans WHERE id=?').get(sibling),siblingBefore);
});

test('capacity includes existing overlapping dates of the whole multi-part interval only once',async()=>{
 setup();const handler=await api();const old=body();old.lines=[{...old.lines[0],startDate:'1405/07/24',endDate:'1405/07/25',estimatedHours:'2'}];assert.equal((await post(handler,old)).status,201);
 const p=body();delete p.startDate;delete p.endDate;
 p.lines[0]={...p.lines[0],startDate:'1405/07/21',endDate:'1405/07/22',estimatedHours:'3'};
 p.lines[1]={...p.lines[1],startDate:'1405/07/26',endDate:'1405/07/27',estimatedHours:'4'};
 const response=await post(handler,p);assert.equal(response.status,201);const result=await response.json();
 assert.equal(result.capacity.plannedMinutes,540);assert.equal(result.capacity.exceeded,true);
});


test('confirmed executor identity survives display-name changes and rejects impersonation or deactivation',async()=>{
 setup();const {injectionExecutorUserId,isInjectionExecutor}=await import('../app/lib/injection-workflow-policy.mjs');
 assert.equal(await injectionExecutorUserId(adapter),'usr-arefnia');assert.equal(isInjectionExecutor({id:'OTHER',displayName:'محمد عارف نیا'}),false);
 db.prepare("UPDATE factory_users SET display_name='عنوان جدید' WHERE id='usr-arefnia'").run();assert.equal(await injectionExecutorUserId(adapter),'usr-arefnia');
 db.exec("UPDATE factory_users SET is_active=0 WHERE id='usr-arefnia'");assert.equal(await injectionExecutorUserId(adapter),null);
});


test('an old shared-date client cannot create rows with missing independent dates or use description as dates',async()=>{
 setup();const handler=await api(),p=body();delete p.lines[1].startDate;delete p.lines[1].endDate;p.lines[1].notes='تولید از ۱۴۰۵/۰۷/۲۷ الی ۱۴۰۵/۰۷/۲۹';
 const response=await post(handler,p);assert.equal(response.status,400);assert.match((await response.json()).error,/ردیف 2.*تاریخ.*جداگانه.*تازه/);
 for(const table of ['injection_weekly_plans','user_notifications','audit_events'])assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n,0);
});


test('Vahedi can create a program but cannot edit it even if a broad role edit grant exists',async()=>{
 setup();const handler=await api(),data=await(await post(handler,body())).json();
 const before=JSON.stringify(db.prepare('SELECT * FROM injection_weekly_plans ORDER BY id').all());const audits=db.prepare('SELECT COUNT(*) n FROM audit_events').get().n;
 const response=await post(handler,{...data.plans[0],action:'update',targetCount:999,editComment:'forbidden change'});assert.equal(response.status,403);assert.match((await response.json()).error,/مجوز|دسترسی/);
 assert.equal(JSON.stringify(db.prepare('SELECT * FROM injection_weekly_plans ORDER BY id').all()),before);assert.equal(db.prepare('SELECT COUNT(*) n FROM audit_events').get().n,audits);
 const {permissionAllows}=await import('../app/lib/access-policy.mjs');assert.equal(permissionAllows({...user,permissions:[{viewId:'injection-plan',canView:1,canEdit:1}]},'injection-plan','edit'),true);
});

test('pending approvals stay visible after the planned dates and complete batches never lose their anchor',async()=>{
 const{injectionPlansForTab}=await import('../app/lib/injection-workflow-policy.mjs');
 const plans=[{id:'old-pending',status:'pending_approval',endDate:'1405/01/01',batchId:'B',batchRowNo:1},{id:'second',status:'pending_approval',endDate:'1405/01/02',batchId:'B',batchRowNo:2},{id:'legacy',status:'announced',endDate:'1405/01/01'},{id:'old-done',status:'completed',endDate:'1405/01/01'}];
 assert.deepEqual(injectionPlansForTab(plans,'approval','1405/07/27').map(p=>p.id),['old-pending','second','legacy']);
 assert.deepEqual(injectionPlansForTab(plans,'schedule','1405/07/27').map(p=>p.id),['old-pending','second','legacy']);
 assert.deepEqual(injectionPlansForTab(plans,'archive','1405/07/27').map(p=>p.id),['old-done']);
});

test('Abdoli reads plans but cannot create an unlinked plan, approve or execute',async()=>{
 setup();const handler=await api();await post(handler,body());user={id:'usr-abdoli',roleTitle:'مسئول برنامه‌ریزی',displayName:'عبدلی'};
 const r=await handler.GET(new Request('http://test.invalid/api/injection-weekly-plans'));assert.equal(r.status,200);const plans=(await r.json()).plans;assert.equal(plans.length,2);
 assert.equal((await post(handler,body())).status,403);
 for(const action of ['approve-batch','start'])assert.equal((await post(handler,{id:plans[0].id,action})).status,403);
 assert.equal(db.prepare("SELECT count(*) AS n FROM injection_weekly_plans WHERE status='pending_approval'").get().n,2);
});

test('same mold cannot be allocated to two programs on overlapping days across machines',async()=>{
 setup();db.exec("INSERT INTO master_definitions(id,category,code,name) VALUES('TEST-MACHINE-2','machine','TEST-M2','TEST-M2')");const handler=await api();
 const first={...body(),lines:[body().lines[0]]};assert.equal((await post(handler,first)).status,201);
 const second={...first,machineCode:'TEST-M2'};const result=await post(handler,second);assert.equal(result.status,409,await result.clone().text());
 assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,1);
});


test('machine allocation and replacement molds conflict across programs but not adjacent dates',async()=>{
 setup();db.exec("INSERT INTO master_definitions(id,category,code,name) VALUES('TEST-MACHINE-2','machine','TEST-M2','TEST-M2')");const handler=await api();
 const one={...body(),lines:[body().lines[0]]};assert.equal((await post(handler,one)).status,201);
 const different={...one,lines:[body().lines[1]]};assert.equal((await post(handler,different)).status,409);
 const replacement={...different,machineCode:'TEST-M2',lines:[{...different.lines[0],replacementMoldCode:'TEST-A',replacementTargetCount:1,replacementMaterialName:'ABS'}]};assert.equal((await post(handler,replacement)).status,409);
 const later={...one,lines:[{...one.lines[0],startDate:'1405/07/28',endDate:'1405/07/30'}]};{const r=await post(handler,later);assert.equal(r.status,201,await r.text());}
});

test('atomic allocation guard rejects a concurrent new program without partial writes',async()=>{
 setup();const handler=await api(),one={...body(),lines:[body().lines[0]]};
 beforeBatch=()=>db.prepare("INSERT INTO injection_weekly_plans(id,week_label,product_name,target_count,machine_code,mold_code,part_name,start_date,end_date,status,announced_by_user_id,announced_by_name) VALUES('racing','race','race',1,'TEST-M','TEST-A','race','1405/07/21','1405/07/27','pending_approval','usr-vahedi','test')").run();
 assert.equal((await post(handler,one)).status,409);assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM audit_events').get().n,0);
});

test('submitting a draft and rescheduling an approved plan both reject new allocation conflicts',async()=>{
 setup();db.exec("INSERT INTO master_definitions(id,category,code,name) VALUES('TEST-MACHINE-2','machine','TEST-M2','TEST-M2')");const handler=await api();
 const one={...body(),lines:[body().lines[0]]};assert.equal((await post(handler,one)).status,201);
 const draft={...one,machineCode:'TEST-M2',saveDraft:true};const response=await post(handler,draft);assert.equal(response.status,201);const draftId=(await response.json()).documentId;
 assert.equal((await post(handler,{id:draftId,action:'submit-batch'})).status,409);assert.equal(db.prepare('SELECT status FROM injection_weekly_plans WHERE id=?').get(draftId).status,'draft');
 const later={...one,machineCode:'TEST-M2',lines:[{...one.lines[0],startDate:'1405/08/01',endDate:'1405/08/07'}]};const created=await post(handler,later);assert.equal(created.status,201,await created.clone().text());const id=(await created.json()).documentId;
 user={id:'usr-yazdan',displayName:'test',roleTitle:'test'};assert.equal((await post(handler,{id,action:'approve'})).status,200);
 user={id:'usr-milad-zamani',displayName:'manager',roleTitle:'manager'};const edit=await post(handler,{id,action:'update-dates',startDate:'1405/07/25',endDate:'1405/07/30',editComment:'test'});assert.equal(edit.status,409);assert.equal(db.prepare('SELECT start_date FROM injection_weekly_plans WHERE id=?').get(id).start_date,'1405/08/01');
});

test('legacy conflicts cannot be approved or started until resolved',async()=>{
 setup();const handler=await api(),one={...body(),lines:[body().lines[0]]};const response=await post(handler,one);assert.equal(response.status,201);const id=(await response.json()).documentId;
 const insert=()=>db.prepare("INSERT INTO injection_weekly_plans(id,week_label,product_name,target_count,machine_code,mold_code,part_name,start_date,end_date,status,announced_by_user_id,announced_by_name) VALUES('legacy','legacy','legacy',1,'TEST-M','TEST-B','legacy','1405/07/21','1405/07/27','pending_approval','usr-vahedi','test')").run();insert();
 user={id:'usr-yazdan',displayName:'test',roleTitle:'test'};assert.equal((await post(handler,{id,action:'approve'})).status,409);assert.equal(db.prepare('SELECT status FROM injection_weekly_plans WHERE id=?').get(id).status,'pending_approval');
 db.prepare("UPDATE injection_weekly_plans SET status='approved' WHERE id=?").run(id);user={id:'usr-arefnia',displayName:'test',roleTitle:'test'};assert.equal((await post(handler,{id,action:'start'})).status,409);assert.equal(db.prepare('SELECT status FROM injection_weekly_plans WHERE id=?').get(id).status,'approved');
});

test('legacy Gregorian dates conflict with the matching Jalali day',async()=>{
 setup();const handler=await api(),one={...body(),lines:[body().lines[0]]};const created=await post(handler,one);assert.equal(created.status,201);const id=(await created.json()).documentId;
 const {parseReportDate}=await import('../app/lib/daily-work-report.mjs');db.prepare('UPDATE injection_weekly_plans SET start_date=?,end_date=? WHERE id=?').run(parseReportDate('1405/07/21'),parseReportDate('1405/07/27'),id);
 const again=await post(handler,one);assert.equal(again.status,409);
});

test('identity close of one approved sibling does not alter the other or create a successor',async()=>{
 setup();const handler=await api();const initial=await post(handler,body());assert.equal(initial.status,201);const rows=(await initial.json()).plans;
 user={id:'usr-yazdan',displayName:'test',roleTitle:'test'};for(const row of rows)assert.equal((await post(handler,{id:row.id,action:'approve'})).status,200);
 user={id:'usr-milad-zamani',displayName:'manager',roleTitle:'manager'};
 const sibling=db.prepare('SELECT * FROM injection_weekly_plans WHERE id=?').get(rows[1].id);
 const make=(row,index)=>({...row,action:'update',moldCode:index===0?'TEST-B':'TEST-A',partName:index===0?'\u0642\u0637\u0639\u0647 \u0622\u0632\u0645\u0648\u0646 \u0628':'\u0642\u0637\u0639\u0647 \u0622\u0632\u0645\u0648\u0646 \u0627\u0644\u0641',productName:index===0?'\u0642\u0637\u0639\u0647 \u0622\u0632\u0645\u0648\u0646 \u0628':'\u0642\u0637\u0639\u0647 \u0622\u0632\u0645\u0648\u0646 \u0627\u0644\u0641',targetCount:50,startDate:'1405/08/01',endDate:'1405/08/07',confirmRemaining:true,editComment:'test'});
 const first=await post(handler,make(rows[0],0));assert.equal(first.status,200,await first.clone().text());
 const firstBody=await first.json();assert.equal(firstBody.documentId,rows[0].id);assert.equal(firstBody.remainingCancelled,true);assert.equal(firstBody.plans.find(r=>r.id===rows[0].id).status,'completed');
 assert.deepEqual(db.prepare('SELECT * FROM injection_weekly_plans WHERE id=?').get(rows[1].id),sibling);
 const second=await post(handler,make(rows[1],1));assert.equal(second.status,200,await second.clone().text());
 assert.equal((await second.json()).remainingCancelled,true);
 assert.equal(db.prepare('SELECT status FROM injection_weekly_plans WHERE id=?').get(rows[0].id).status,'completed');
 assert.equal(db.prepare('SELECT status FROM injection_weekly_plans WHERE id=?').get(rows[1].id).status,'completed');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_plan_successions').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,2);
})

test('host SqliteBinding atomically rolls back conflicting allocation and operation receipt',async()=>{
 setup();const {SqliteBinding}=await import('../deployment/node-host/sqlite.mjs');const host=new SqliteBinding(':memory:');
 try{
  for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())host.database.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
  host.database.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-vahedi','test-vahedi','test','test'),('usr-yazdan','test-yazdan','test','test'); INSERT INTO master_definitions(id,category,code,name) VALUES('TEST-MACHINE','machine','TEST-M','TEST-M'),('TEST-MOLD-A','mold','TEST-A','test mold'),('TEST-MATERIAL','material','TEST-ABS','ABS'),('TEST-COLOR','color','TEST-BLUE','blue')");
  globalThis.__inj.adapter=host;const handler=await api(),one={...body(),lines:[{...body().lines[0],colorName:'blue'}]};
  assert.equal((await post(handler,one)).status,201);const before=host.database.prepare('SELECT COUNT(*) n FROM operation_requests').get().n;
  assert.equal((await post(handler,one)).status,409);assert.equal(host.database.prepare('SELECT COUNT(*) n FROM injection_weekly_plans').get().n,1);assert.equal(host.database.prepare('SELECT COUNT(*) n FROM operation_requests').get().n,before);assert.equal(host.database.prepare('SELECT COUNT(*) n FROM audit_events').get().n,1);
 }finally{globalThis.__inj.adapter=adapter;host.close();}
});

test('a lost response from date edit can recover the exact committed operation',async()=>{
 const client=createOperationClient(),url='/api/injection-weekly-plans',actor='fallback-test',storage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
 const payload={action:'update-dates',id:'existing',startDate:'1405/08/20',endDate:'1405/08/21',editComment:'تغییر زمان'};
 let key='';
 await assert.rejects(client(url,{body:JSON.stringify(payload)},actor,async(_url,init)=>{key=new Headers(init.headers).get('Idempotency-Key');throw Error('response lost');},storage),/response lost/);
 const result=await client.resolvePending(url,actor,false,async target=>{
  const query=new URL(target,'http://local.test').searchParams,entries=Object.fromEntries(query);
  assert.equal(entries.scope,'injection-plan:update-dates');assert.equal(entries.requestKey,key);
  return Response.json({operation:{...entries,status:'committed',documentId:'existing'}});
 },storage,'update-dates');
 assert.equal(result.documentId,'existing');
 assert.equal(await client.getPending(url,actor,storage,'update-dates'),null);
});

test('only the first active reviewer receives the injection submission and its fallback approval rights',async()=>{
 const policy=await import('../app/lib/injection-workflow-policy.mjs');
 const {routePushNotice}=await import('../db/push-routing.mjs');
 for(const [active,expected] of [[[1,1],'usr-yazdan'],[[1,0],'usr-yazdan'],[[0,1],factoryManagerAccountId],[[0,0],null]]){
  setup();const users=['usr-yazdan',factoryManagerAccountId];
  for(const [i,id] of users.entries()){
   db.prepare("INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title) VALUES(?,?,?,'fixture')").run(id,id,id);
   db.prepare('UPDATE factory_users SET is_active=? WHERE id=?').run(active[i],id);
  }
  const handler=await api(),response=await post(handler,body());
  if(!expected){assert.equal(response.status,409);assert.equal(db.prepare("SELECT count(*) n FROM injection_weekly_plans").get().n,0);continue;}
  assert.equal(response.status,201,await response.clone().text());const plan=(await response.json()).plans[0];
  const recipients=db.prepare("SELECT user_id,dedupe_key FROM user_notifications WHERE dedupe_key LIKE 'injection:submit:%'").all();
  assert.deepEqual(recipients.map(row=>row.user_id),[expected]);
  const key=recipients[0].dedupe_key,notice={targetView:'injection-plan',targetRecordId:plan.id,dedupeKey:key};
  const base=['injection-plan','injection-plan:review','injection-plan:review-shortage'].map(viewId=>({viewId,canView:0,canRecord:0,canEdit:0,canApprove:0}));
  const resolve=async id=>({id,roleTitle:'fixture',displayName:id,accessResolved:true,permissions:await policy.injectionSubstitutePermissions(adapter,id,base)});
  user=await resolve('unrelated');assert.equal((await post(handler,{action:'approve',id:plan.id})).status,403);
  if(expected==='usr-yazdan')user={id:expected,displayName:'fixture',roleTitle:'fixture'};
  else {
   user=await resolve(expected);const ui=policy.injectionWorkflowUiCapabilities((view,action)=>Boolean(user.permissions.find(r=>r.viewId===view)?.['can'+action[0].toUpperCase()+action.slice(1)]));
   assert.equal(ui.canReview,true);assert.equal(ui.canReviewShortage,true);assert.equal(ui.canExecute,false);assert.equal(ui.canManual,false);
   const queue=await handler.GET(new Request('http://localhost/api/injection-weekly-plans'));assert.equal(queue.status,200);
   assert.ok((await queue.json()).plans.some(r=>r.id===plan.id));
  }
  assert.equal((await routePushNotice(adapter,user,notice,async()=>true)).category,'approval');
  assert.equal(await routePushNotice(adapter,{id:'unrelated'},notice,async()=>true),null);
  if(expected===factoryManagerAccountId){
   beforeBatch=()=>db.prepare("UPDATE factory_users SET is_active=1 WHERE id='usr-yazdan'").run();
   assert.equal((await post(handler,{action:'approve',id:plan.id})).status,409);
   assert.equal(await routePushNotice(adapter,user,notice,async()=>true),null);
   db.prepare("UPDATE factory_users SET is_active=0 WHERE id='usr-yazdan'").run();
  }
  assert.equal((await post(handler,{action:'approve',id:plan.id})).status,200);
  assert.ok(db.prepare("SELECT 1 FROM user_notifications WHERE user_id='usr-arefnia' AND dedupe_key LIKE 'injection:approve:%'").get());
 }
});
