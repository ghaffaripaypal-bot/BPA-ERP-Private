import {factoryManager} from './fixtures/factory-hr-manager.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {ensureHrPositions} from '../app/lib/hr-position-tree.mjs';
import {backfillHrOrgDefaults} from '../app/lib/hr-org.mjs';

const root=new URL('../',import.meta.url),moduleUrl=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
let db,actor,denied,beforeWrite;
const adapter={prepare(sql){let args=[];return {sql,bind(...values){args=values;return this;},async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return {meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(statements){
 if(beforeWrite&&statements.some(row=>/INSERT INTO personnel_leaves|UPDATE personnel_leaves|INSERT INTO personnel_work_records|UPDATE personnel_work_records/.test(row.sql))){const hook=beforeWrite;beforeWrite=null;hook();}
 db.exec('BEGIN');try{const results=[];for(const row of statements)results.push(/^\s*(SELECT|PRAGMA)/i.test(row.sql)?await row.all():await row.run());db.exec('COMMIT');return results;}catch(error){db.exec('ROLLBACK');throw error;}
}};
globalThis.__org48={adapter,get user(){return actor;},can:(view,action)=>!denied.has(view+':'+action)};
let source=readFileSync(new URL('app/api/payroll/route.ts',root),'utf8')
 .replace('"../../../db"',JSON.stringify(moduleUrl('export const getD1=()=>globalThis.__org48.adapter;')))
 .replace('"../../../db/auth"',JSON.stringify(moduleUrl("export const requireSessionUser=async()=>globalThis.__org48.user;export const hasRolePermission=async(u,v,a='view')=>globalThis.__org48.can(v,a);export const requireRolePermission=async(u,v,a)=>{if(!await hasRolePermission(u,v,a))throw Error('ROLE_PERMISSION_DENIED');};")))
 .replace('"../../../db/audit"',JSON.stringify(moduleUrl('export const writeAudit=async()=>{};')))
 .replace('"../../../db/personnel-source.mjs"',JSON.stringify(moduleUrl('export const authoritativePersonnel=[];export const personnelAssemblyEligible=()=>false;')))
 .replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,path)=>JSON.stringify(new URL(path,new URL('app/api/payroll/route.ts',root)).href));
const api=await import(moduleUrl(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
const get=(scope='leaves')=>api.GET(new Request('http://local.invalid/api/payroll'+(scope?'?scope='+scope:'')));
const post=(payload,scope='leaves')=>api.POST(new Request('http://local.invalid/api/payroll?scope='+scope,{method:'POST',body:JSON.stringify(payload)}));
const leave=(personnelId,extra={})=>({action:'save-leave',personnelId,leaveType:'daily',leaveCategory:'annual',leaveDate:'1405/08/01',...extra});
const work=(personnelId,extra={})=>({action:'save-work',personnelId,workType:'overtime',workDate:'1405/08/01',startTime:'16:00',endTime:'18:00',notes:'شرح واقعی اضافه‌کار',requestKey:crypto.randomUUID(),...extra});
const user=(id,roleTitle='آزمون',extra={})=>({id,roleTitle,displayName:id,...extra});

function schema(){
 db?.close();db=new DatabaseSync(':memory:');denied=new Set();beforeWrite=null;
 actor=user('usr-milad-zamani','ممیز جامع سامانه');
 for(const file of readdirSync(new URL('drizzle/',root)).filter(file=>/^\d{4}_.+\.sql$/.test(file)).sort())db.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));
}
function seedPeople(extra=''){
 db.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active)
  VALUES('usr-milad-zamani','owner','میلاد زمانی','مدیر کارخانه',1),
        ('usr-abdoli','abdoli','سکینه عبدلی','آزمون',1),
        ('usr-karimi','karimi','خاطره کریمی','آزمون',1),
        ('usr-azizi','azizi','عزیزی','کمک‌سرپرست تولید',1),
        ('employee','employee','کارمند','آزمون',1);
  INSERT INTO personnel(id,personnel_no,full_name,department,job_title,is_active)
  VALUES('PER-HR-002','102','سکینه عبدلی','اداری','سرپرست',1),
        ('PER-HR-007','107','خاطره کریمی','اداری','سرپرست',1),
        ('PER-HR-008','108','عضو تیم کریمی','مونتاژ','اپراتور',1),
        ('PER-HR-011','111','زهرا منصوری','مونتاژ','اپراتور',1),
        ('PER-HR-015','115','عضو دیگر','مونتاژ','اپراتور',1),
        ('PER-SRC-045','145','منبع تیم','مونتاژ','اپراتور',1),
        ('PER-PAHLAVAN','130','احسان پهلوان زاده','مونتاژ','اپراتور',1),
        ('ASSEMBLY','201','نیروی مونتاژ','مونتاژ','مونتاژکار',1),
        ('AZIZI','205','عزیزی','مونتاژ','اپراتور',1),
        ('FOREIGN','999','خارج از تیم','اداری','اپراتور',1);
  INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES
   ('usr-abdoli','PER-HR-002','test'),('usr-karimi','PER-HR-007','test'),
   ('usr-azizi','AZIZI','test'),('employee','PER-HR-008','test'),
   ('usr-milad-zamani','FOREIGN','test');`+extra);
}
function businessFingerprint(){
 const skip=new Set(['hr_positions','hr_position_assignments']);
 const names=db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all().map(row=>row.name).filter(name=>!skip.has(name));
 const out={};
 for(const name of names){
  const rows=db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'" ORDER BY rowid').all();
  out[name]=createHash('sha256').update(JSON.stringify(rows)).digest('hex')+':'+rows.length;
 }
 return out;
}

test('0140 only adds position tables, can run twice, and does not write existing business tables',()=>{
 schema();
 seedPeople();
 const sql=readFileSync(new URL('drizzle/0140_hr_positions.sql',root),'utf8');
 assert.doesNotMatch(sql,/\bINSERT\b/i);
 assert.doesNotMatch(sql,/\bUPDATE\b/i);
 assert.doesNotMatch(sql,/\bDELETE\b/i);
 assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name='hr_positions'").get()?.name,'hr_positions');
 const before=businessFingerprint();
 db.exec(sql);
 db.exec(sql);
 assert.deepEqual(businessFingerprint(),before);
});

test('lazy position seed writes only new tables and covers every active person',async()=>{
 schema();seedPeople();
 const before=businessFingerprint();
 await ensureHrPositions(adapter);
 assert.deepEqual(businessFingerprint(),before);
 const people=db.prepare("SELECT id FROM personnel WHERE is_active=1").all();
 for(const person of people){
  const row=db.prepare("SELECT position_id AS id FROM hr_position_assignments WHERE personnel_id=? AND ends_at=''").get(person.id);
  assert.ok(row?.id,person.id);
 }
 const manager=db.prepare("SELECT title,is_final_approver AS flag FROM hr_positions WHERE id='POS-FACTORY-MANAGER'").get();
 assert.equal(manager.title,'مدیر کارخانه');
 assert.equal(manager.flag,1);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM hr_position_assignments WHERE position_id='POS-FACTORY-MANAGER' AND ends_at=''").get().n,0);
});

test('a uniquely named factory manager is seated on the marked manager position without hard-coded live ids',async()=>{
 schema();seedPeople(`
  INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('usr-khodayari','khodayari','علی خدایاری','آزمون',1);
  INSERT INTO personnel(id,personnel_no,full_name,department,job_title,is_active) VALUES('PER-FACTORY-MGR','50','علی خدایاری','اداری','مدیر کارخانه',1);
  INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES('usr-khodayari','PER-FACTORY-MGR','test');`);
 await ensureHrPositions(adapter);
 const seat=db.prepare("SELECT personnel_id AS id FROM hr_position_assignments WHERE position_id='POS-FACTORY-MANAGER' AND ends_at=''").get();
 assert.equal(seat.id,'PER-FACTORY-MGR');
 const source=readFileSync(new URL('app/lib/hr-position-tree.mjs',root),'utf8');
 assert.doesNotMatch(source,/PER-FACTORY-MGR/);
 assert.doesNotMatch(source,/usr-khodayari/);
});

test('legacy first-stage leave and overtime may be reviewed by any current supervisor position holder',async()=>{
 schema();seedPeople();
 await backfillHrOrgDefaults(adapter);
 actor=user('usr-milad-zamani','مدیر کارخانه');
 const created=await post({action:'save-org-position',title:'سرپرست تولید',parentId:'',holderIds:['PER-HR-002','PER-HR-007']},'org-chart');
 assert.equal(created.status,200,await created.clone().text());
 const body=await created.json();
 const supervisor=body.positions.find(row=>row.title==='سرپرست تولید'&&row.holders.length===2);
 assert.ok(supervisor);
 const pahlavan=body.positions.find(row=>row.holders.some(person=>person.id==='PER-PAHLAVAN'));
 const moved=await post({action:'save-org-position',positionId:pahlavan.id,title:pahlavan.title,parentId:supervisor.id,holderIds:['PER-PAHLAVAN'],expectedParentId:pahlavan.parentId,expectedHolderIds:['PER-PAHLAVAN']},'org-chart');
 assert.equal(moved.status,200,await moved.clone().text());
 db.exec("INSERT OR REPLACE INTO hr_register_grants(personnel_id,registrar_user_id,can_register_leave,can_register_overtime,updated_by_user_id) VALUES('PER-PAHLAVAN','employee',1,1,'test')");
 actor=user('employee');
 const waiting=await post(leave('PER-PAHLAVAN'));
 assert.equal(waiting.status,200,await waiting.clone().text());
 let row=(await waiting.json()).leaves.find(item=>item.personnelId==='PER-PAHLAVAN'&&item.leaveDate==='1405/08/01');
 db.prepare("UPDATE personnel_leaves SET status='pending_supervisor' WHERE id=?").run(row.id);
 row=(await(await get()).json()).leaves.find(item=>item.id===row.id);
 assert.equal(row.status,'pending_supervisor');
 actor=user('usr-abdoli');
 const mid=await post({action:'approve-leave',id:row.id,expectedRevision:row.revision});
 assert.equal(mid.status,200,await mid.clone().text());
 row=(await mid.json()).leaves.find(item=>item.id===row.id);
 assert.equal(row.status,'pending_manager');
 actor=user('employee');
 const overtime=await post(work('PER-PAHLAVAN'),'work');
 assert.equal(overtime.status,200,await overtime.clone().text());
 let workRow=(await overtime.json()).rows.find(item=>item.personnelId==='PER-PAHLAVAN');
 db.prepare("UPDATE personnel_work_approvals SET status='pending_supervisor' WHERE work_id=?").run(workRow.id);
 workRow=(await(await get('work')).json()).rows.find(item=>item.id===workRow.id);
 assert.equal(workRow.status,'pending_supervisor');
 actor=user('usr-karimi');
 const workMid=await post({action:'approve-work',id:workRow.id,expectedRevision:workRow.revision},'work');
 assert.equal(workMid.status,200,await workMid.clone().text());
 workRow=(await workMid.json()).rows.find(item=>item.id===workRow.id);
 assert.equal(workRow.status,'pending_manager');
});

test('only the confirmed seated factory manager can finalize a staff request',async()=>{
 schema();seedPeople();const manager=factoryManager(db);
 await backfillHrOrgDefaults(adapter);
 actor=user('usr-abdoli');
 const created=await post(leave('PER-PAHLAVAN'));
 assert.equal(created.status,200,await created.clone().text());
 const row=(await created.json()).leaves.find(item=>item.personnelId==='PER-PAHLAVAN'&&item.leaveDate==='1405/08/01');
 assert.equal(row.status,'pending_manager');
 actor=user('usr-milad-zamani','مدیر کارخانه',{permissions:[{viewId:'leave',canView:1,canApprove:1},{viewId:'factory-manager',canView:1}]});
 assert.equal((await post({action:'approve-leave',id:row.id,expectedRevision:row.revision})).status,403);
 actor=manager;
 const done=await post({action:'approve-leave',id:row.id,expectedRevision:row.revision});
 assert.equal(done.status,200,await done.clone().text());
 actor=user('usr-milad-zamani','ممیز جامع سامانه');
 const listed=await (await get()).json();
 assert.equal(listed.leaves.find(item=>item.id===row.id).status,'registered');
});
