import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {pendingAssignments} from '../app/lib/assigned-notifications.mjs';
import {backgroundImageType,MAX_BACKGROUND_BYTES} from '../app/lib/appearance.mjs';
import {assignmentRecordIdFromNotificationKey} from '../app/lib/notification-target.mjs';
import {factoryManagerAccountId} from '../app/lib/factory-hr-approval.mjs';
const root=new URL('../',import.meta.url),moduleUrl=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
let db,queries,writes,failNotification;
const user={id:'SELF',displayName:'آزمایش محلی',roleTitle:'نقش آزمایشی'};
const objects=new Map(),permissions=new Set();
const adapter={prepare(sql){let args=[];return{sql,bind(...v){args=v;return this;},async all(){queries++;return{results:db.prepare(sql).all(...args)};},async first(){queries++;return db.prepare(sql).get(...args)||null;},async run(){if(failNotification&&sql.includes('INSERT OR IGNORE INTO user_notifications'))throw Error('TEST_ATOMIC_FAILURE');writes++;return{meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(statements){db.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__appearanceTest={adapter,user,permissions,auth:true,files:{async put(key,bytes,metadata){objects.set(key,{body:bytes,httpMetadata:metadata.httpMetadata,customMetadata:metadata.customMetadata,writeHttpMetadata(headers){headers.set('Content-Type',this.httpMetadata.contentType);}});},async get(key){return objects.get(key)||null;}}};
const auth=moduleUrl(`export const requireSessionUser=async()=>{if(!globalThis.__appearanceTest.auth)throw Error('AUTH_REQUIRED');return globalThis.__appearanceTest.user;};
export const hasRolePermission=async(u,view,action='view')=>globalThis.__appearanceTest.permissions.has(view+':'+action);
export const requireRolePermission=async(u,view,action='view')=>{if(!await hasRolePermission(u,view,action))throw Error('ROLE_PERMISSION_DENIED');};
export const isProductionManager=()=>false;export const canCreatePurchaseRequest=()=>false;`);
const stageStub=moduleUrl('export const currentPurchaseStageReminderForUser=async()=>false;');
async function route(name){let s=readFileSync(new URL(`app/api/${name}/route.ts`,root),'utf8');
 s=s.replaceAll("'../../../db/daily-work-reports'",JSON.stringify(moduleUrl('export const ensureDailyReportSchema=async()=>{};')));
 for(const [path,source] of [['../../../db','export const getD1=()=>globalThis.__appearanceTest.adapter;'],['../../../db/runtime-schema','export const getRuntimeD1=()=>globalThis.__appearanceTest.adapter;'],['cloudflare:workers','export const env={BPA_FILES:globalThis.__appearanceTest.files};'],['../../../db/files','export const storePrivateAttachment=async()=>"";'],['../../../db/audit','export const writeAudit=async()=>{};'],['../../../db/purchase-access','export const purchaseReadScope=async()=>({sql:"0=1",args:[]});']]){s=s.replaceAll(JSON.stringify(path),JSON.stringify(moduleUrl(source))).replaceAll("'"+path+"'",JSON.stringify(moduleUrl(source)));}
 s=s.replaceAll('"../../../db/auth"',JSON.stringify(auth)).replaceAll("'../../../db/auth'",JSON.stringify(auth));
 s=s.replaceAll('"../../../db/purchase-review-reminders.mjs"',JSON.stringify(new URL('db/purchase-review-reminders.mjs',root).href));
 s=s.replaceAll('"../../../db/purchase-stage-reminders.mjs"',JSON.stringify(new URL('db/purchase-stage-reminders.mjs',root).href)).replaceAll('"../../../db/purchase-stage-reminders"',JSON.stringify(stageStub));
 s=s.replace(/["'](\.\.\/\.\.\/lib\/[^"'\n]+\.mjs)["']/g,(_,rel)=>JSON.stringify(new URL(rel,new URL(`app/api/${name}/route.ts`,root)).href));
 return import(moduleUrl(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));}
function setup(){db?.close();db=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL(`drizzle/${f}`,root),'utf8'));Object.assign(user,{id:'SELF',displayName:'آزمایش محلی',roleTitle:'نقش آزمایشی'});objects.clear();permissions.clear();globalThis.__appearanceTest.auth=true;failNotification=false;queries=0;writes=0;db.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('SELF','test-self','آزمایش محلی','نقش آزمایشی'),('OTHER','test-other','همکار آزمایشی','نقش آزمایشی')");}
const request=(method,body)=>new Request('http://test.invalid/api',{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const png=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/0kAAAAASUVORK5CYII=','base64'));
test('appearance is account scoped, GET is read-only, invalid image/theme never changes preferences',async()=>{
 setup();const api=await route('appearance');writes=0;assert.deepEqual((await(await api.GET(new Request('http://test.invalid'))).json()).preferences,{theme:'light',backgroundKey:''});assert.equal(writes,0);
 assert.equal((await api.PATCH(request('PATCH',{theme:'dark',userId:'OTHER'}))).status,200);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM user_appearance_preferences WHERE user_id='OTHER'").get().n,0);
 assert.equal((await api.PATCH(request('PATCH',{theme:'invalid'}))).status,400);
 assert.equal((await api.POST(new Request('http://test.invalid',{method:'POST',body:'<svg>wrong</svg>'}))).status,400);
 assert.equal((await api.POST(new Request('http://test.invalid',{method:'POST',body:new Uint8Array(MAX_BACKGROUND_BYTES+1)}))).status,413);
 assert.equal(objects.size,0);assert.equal(db.prepare('SELECT theme FROM user_appearance_preferences').get().theme,'dark');
 user.id='OTHER';assert.equal((await(await api.GET(new Request('http://test.invalid'))).json()).preferences.theme,'light');
 globalThis.__appearanceTest.auth=false;assert.equal((await api.GET(new Request('http://test.invalid'))).status,401);
});
test('background upload preserves theme and file access excludes other accounts and removed images',async()=>{
 setup();const api=await route('appearance'),files=await route('files');await api.PATCH(request('PATCH',{theme:'dark'}));
 const uploaded=await api.POST(new Request('http://test.invalid',{method:'POST',headers:{'Content-Type':'text/html'},body:png}));assert.equal(uploaded.status,201,await uploaded.clone().text());
 const prefs=(await uploaded.json()).preferences;assert.equal(prefs.theme,'dark');assert.match(prefs.backgroundKey,/^backgrounds\/SELF\//);
 const get=()=>files.GET(new Request('http://test.invalid/api/files?key='+encodeURIComponent(prefs.backgroundKey)));
 assert.equal((await get()).status,200);assert.equal((await get()).headers.get('Cache-Control'),'private, no-store');
 user.id='OTHER';assert.equal((await get()).status,403);user.id='SELF';await api.PATCH(request('PATCH',{theme:'dark',removeBackground:true}));assert.equal((await get()).status,403);
 assert.equal(backgroundImageType(png),'image/png');
});
test('assignment recovery is read-only, bounded in query count, persistent after read and never leaks across accounts',async()=>{
 setup();permissions.add('injection-plan:view');db.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-yazdan','test-yazdan','یزدان آزمایشی','سرپرست تولید')");
 const insert=db.prepare("INSERT INTO injection_weekly_plans(id,week_label,product_name,part_name,machine_code,start_date,end_date,target_count,status,announced_by_user_id,announced_by_name) VALUES(?,'test','Test','Test','M','1405/07/10','1405/07/11',1,'pending_approval','SELF','Test')");for(let i=0;i<100;i++)insert.run('IP-'+i);
 Object.assign(user,{id:'usr-yazdan'});const api=await route('notifications');queries=0;writes=0;
 let response=await api.GET(new Request('http://test.invalid'));assert.equal(response.status,200,await response.clone().text());let notices=(await response.json()).notifications;
 assert.equal(notices.length,100);assert.equal(writes,0);assert.ok(queries<12,`Queries: ${queries}`);
 const selected=notices[0];assert.equal((await api.POST(request('POST',{action:'read',id:selected.id}))).status,200);
 notices=(await(await api.GET(new Request('http://test.invalid'))).json()).notifications;assert.equal(notices.filter(n=>n.targetRecordId===selected.targetRecordId).length,1);assert.equal(notices.find(n=>n.id===selected.id).isRead,1);
 user.id='OTHER';assert.equal((await(await api.GET(new Request('http://test.invalid'))).json()).notifications.length,0);
 user.id='usr-yazdan';permissions.clear();assert.equal((await(await api.GET(new Request('http://test.invalid'))).json()).notifications.length,0);
});
test('warehouse notices require action permission and exact warehouse scope; QC targets retain batch type',async()=>{
 setup();db.exec("INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id) VALUES('WS','TEST-WS','Source','raw','SELF'),('WD','TEST-WD','Destination','assembly','OTHER');INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('I','WS','Test','عدد',10)");
 db.exec("INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,requested_by_user_id,requested_by_name) VALUES('TR','TR','WS','WD','I','Test','عدد',1,'OTHER','Test')");
 const allowed=async(view,action='view')=>permissions.has(view+':'+action);
 permissions.add('transfer:view');assert.equal((await pendingAssignments(adapter,user,allowed,null)).length,0);
 permissions.add('transfer:approve');let notices=await pendingAssignments(adapter,user,allowed,null);assert.equal(notices.length,1);assert.equal(notices[0].targetRecordId,'TR');
 user.id='OTHER';assert.equal((await pendingAssignments(adapter,user,allowed,null)).length,0);
 db.exec("UPDATE warehouse_transfers SET status='dispatched',qc_status='not_required'");assert.equal((await pendingAssignments(adapter,user,allowed,null)).length,1);
 db.exec("INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,created_by_user_id,created_by_name,status) VALUES('QR','QR','module','TEST','WD','Test',1,'SELF','Test','qc_approved')");
 notices=await pendingAssignments(adapter,user,allowed,null);assert.equal(notices.find(n=>n.targetRecordId==='QR').targetRecordType,'quality-release');
 permissions.clear();assert.equal((await pendingAssignments(adapter,user,allowed,null)).length,0);
});
test('chat message and recipient notifications commit together; sender and nonmembers receive none',async()=>{
 setup();permissions.add('chat:view');permissions.add('chat:record');const api=await route('chat');
 const created=await api.POST(request('POST',{action:'create-direct',otherUserId:'OTHER'}));assert.equal(created.status,200,await created.clone().text());const room=(await created.json()).conversationId;
 const send=()=>api.POST(request('POST',{action:'send',conversationId:room,body:'پیام آزمایشی محلی'}));
 assert.equal((await send()).status,200);const notices=db.prepare('SELECT user_id,dedupe_key FROM user_notifications').all();assert.equal(notices.length,1);assert.equal(notices[0].user_id,'OTHER');assert.equal(assignmentRecordIdFromNotificationKey(notices[0].dedupe_key,'OTHER'),room);assert.equal(assignmentRecordIdFromNotificationKey(notices[0].dedupe_key,'SELF'),'');
 failNotification=true;assert.equal((await send()).status,500);assert.equal(db.prepare('SELECT COUNT(*) n FROM conversation_messages').get().n,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,1);
});


test('obsolete QC approval stays hidden and only Milad loses batch receipt and material notices',async()=>{
 setup();permissions.add('transfer:view');permissions.add('transfer:approve');permissions.add('qc-inspections:approve');permissions.add('daily-reports:view');
 db.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-milad-zamani','milad-test','زمانی','مدیر'); INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id) VALUES('QC-W','QC-W','QC warehouse','general','SELF'); INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,created_by_user_id,created_by_name) VALUES('QR-WAIT','QR-WAIT','production','SOURCE','QC-W','Test',496,'SELF','Test')");
 db.exec("INSERT INTO daily_work_reports(id,user_id,report_date,author_name,author_role,recipient_user_id,status,last_request_id,request_hash,created_at,updated_at) VALUES('test','SELF','2026-11-09','آزمایش محلی','نقش آزمایشی','usr-milad-zamani','submitted','test-request','test-hash','2026-11-09T09:00:00Z','2026-11-09T09:00:00Z')");
 const insert=db.prepare('INSERT INTO user_notifications(id,dedupe_key,user_id,title,target_view) VALUES(?,?,?,?,?)');
 insert.run('QC-OLD','quality-review-QR-WAIT-usr-milad-zamani','usr-milad-zamani','بچ منتظر تأیید QC','transfer');
 insert.run('OWNER-RECEIVE','quality-receive-QR-APPROVED-usr-milad-zamani','usr-milad-zamani','بچ QC شده آماده دریافت','transfer');
 insert.run('KEEP-REPORT','daily-report:test:usr-milad-zamani','usr-milad-zamani','گزارش کار روزانهٔ جدید','daily-reports');
 insert.run('OTHER-RECEIVE','quality-receive-QR-APPROVED-SELF','SELF','بچ QC شده آماده دریافت','transfer');
 insert.run('OWNER-MATERIAL','injection-material:requested:r:usr-milad-zamani','usr-milad-zamani','درخواست مواد تزریق منتظر تأیید','injection-materials');
 insert.run('OTHER-MATERIAL','injection-material:requested:r:SELF','SELF','درخواست مواد تزریق منتظر تأیید','injection-materials');
 permissions.add('injection-materials:view');
 const api=await route('notifications'),before=db.prepare('SELECT * FROM quality_releases').all();
 user.id='usr-milad-zamani';writes=0;let result=await(await api.GET(new Request('http://test.invalid'))).json();
 assert.equal(result.notifications.some(n=>n.title==='بچ منتظر تأیید QC'),false);assert.equal(result.notifications.some(n=>n.id==='QC-OLD'),false);
 assert.equal(result.notifications.some(n=>n.id==='OWNER-RECEIVE'||n.id==='OWNER-MATERIAL'),false);assert.equal(result.notifications.some(n=>n.id==='KEEP-REPORT'),true);assert.equal(writes,0);
 user.id='SELF';result=await(await api.GET(new Request('http://test.invalid'))).json();assert.equal(result.notifications.some(n=>n.dedupeKey==='quality-review-QR-WAIT-SELF'),false);
 assert.ok(result.notifications.some(n=>n.id==='OTHER-RECEIVE'));assert.ok(result.notifications.some(n=>n.id==='OTHER-MATERIAL'));
 assert.deepEqual(db.prepare('SELECT * FROM quality_releases').all(),before);assert.equal(db.prepare("SELECT count(*) n FROM user_notifications WHERE id IN ('QC-OLD','OWNER-RECEIVE','OWNER-MATERIAL')").get().n,3);
});

test('an open injection review follows reassignment in the actual notifications inbox',async()=>{
 setup();permissions.add('injection-plan:view');const api=await route('notifications');
 db.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-yazdan','y-test','Y','fixture'),('usr-azizi','a-test','A','fixture'),('${factoryManagerAccountId}','m-test','M','fixture')`);
 db.exec("INSERT INTO injection_weekly_plans(id,week_label,product_name,part_name,machine_code,start_date,end_date,target_count,status,announced_by_user_id,announced_by_name) VALUES('I-TEST','week','test','part','M','1405/07/10','1405/07/11',1,'pending_approval','SELF','Test')");
 db.exec("INSERT INTO user_notifications(id,dedupe_key,user_id,title,target_view) VALUES('N-TEST','injection:submit:I-TEST:I-TEST:usr-azizi','usr-azizi','review','injection-plan')");
 const list=async id=>{user.id=id;const response=await api.GET(new Request('http://test.invalid'));assert.equal(response.status,200,await response.clone().text());return (await response.json()).notifications.filter(row=>row.targetRecordId==='I-TEST');};
 assert.equal((await list('usr-azizi')).length,0);
 assert.equal((await list(factoryManagerAccountId)).length,0);
 assert.equal((await list('usr-yazdan')).length,1);
 db.prepare("UPDATE factory_users SET is_active=0 WHERE id='usr-yazdan'").run();
 assert.equal((await list('usr-azizi')).length,0);
 assert.equal((await list(factoryManagerAccountId)).length,1);
 db.prepare("UPDATE factory_users SET is_active=1 WHERE id='usr-yazdan'").run();
 assert.equal((await list(factoryManagerAccountId)).length,0);
 assert.equal((await list('usr-yazdan')).length,1);
});
