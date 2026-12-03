import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import ts from 'typescript';
import {factoryManager} from './fixtures/factory-hr-manager.mjs';
import {factoryManagerPersonnelId} from '../app/lib/factory-hr-approval.mjs';
import {parseArchiveCursor} from '../app/lib/personal-request-archive.mjs';

const root = new URL('../', import.meta.url);
const js = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const source = readFileSync(new URL('app/api/profile/requests/route.ts', root), 'utf8')
  .replace("'../../../../db'", JSON.stringify(js('export const getD1=()=>globalThis.archiveDb')))
  .replace("'../../../../db/auth'", JSON.stringify(js("export const getSessionUser=r=>{const id=r.headers.get('x-fixture-session');return id ? {id} : null;}")))
  .replace("'../../../lib/personal-request-archive.mjs'", JSON.stringify(new URL('app/lib/personal-request-archive.mjs',root).href));
const {GET} = await import(js(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => {db.close(); delete globalThis.archiveDb;});
  for (const name of readdirSync(new URL('drizzle/',root)).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort()) {
    db.exec(readFileSync(new URL('drizzle/' + name,root),'utf8'));
  }
  globalThis.archiveDb = {prepare(sql) {return {bind(...values) {return {all() {return {results:db.prepare(sql).all(...values)};}};}};}};
  db.exec(`INSERT INTO personnel(id,personnel_no,full_name) VALUES('A','A','هم‌نام'),('B','B','هم‌نام');
    INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES('alice','A','fixture'),('bob','B','fixture')`);
  const leave = (id, person, status = 'registered', category = 'annual') => db.prepare(`INSERT INTO personnel_leaves
    (id,personnel_id,personnel_name,leave_type,leave_category,leave_date,status,created_by_user_id,created_by_name)
    VALUES(?,?,'هم‌نام','daily',?,'1405/09/12',?,'registrar','ثبت‌کننده')`).run(id,person,category,status);
  const work = (id, person, type='overtime') => db.prepare(`INSERT INTO personnel_work_records
    (id,personnel_id,personnel_name,work_type,work_date,start_time,end_time,minutes,notes,request_key,created_by_user_id,created_by_name)
    VALUES(?,?,'هم‌نام',?,'1405/09/12','14:00','16:00',120,'',?,'registrar','ثبت‌کننده')`).run(id,person,type,id);
  const get = (actor='alice',query='') => GET(new Request('https://erp.example/api/profile/requests'+query, {headers:actor?{'x-fixture-session':actor}:{}}));
  return {db,leave,work,get};
}

test('each session reads only beneficiary records and real decisions, including requests submitted on their behalf', async t => {
  const {db,leave,work,get} = fixture(t);
  leave('LA','A','pending_manager'); work('WA','A');
  leave('LB','B','rejected'); leave('X','A','registered','absence'); work('M','A','mission');
  db.prepare("INSERT INTO personnel_leave_approvals(leave_id,rejection_reason) VALUES('LB','رد ثبت شد')").run();
  const response = await get('alice','?personnelId=B&userId=bob');
  assert.match(response.headers.get('cache-control'), /private, no-store/);
  const body = await response.json();
  assert.equal(body.linked,true);
  assert.deepEqual(body.rows.map(row=>[row.id,row.status,row.reviewedAt]), [['WA','registered',null],['LA','pending_manager',null]]);
  assert.equal(body.rows[0].startTime,'14:00');
  let bob = await (await get('bob')).json();
  assert.deepEqual(bob.rows.map(row=>[row.id,row.status,row.rejectionReason]),[['LB','rejected','رد ثبت شد']]);
  assert.deepEqual(await (await get('registrar')).json(),{linked:false,rows:[],nextCursor:null});
  assert.equal((await get(null)).status,401);

  // The same historical request is read again after a later sign-in and decision.
  db.prepare("UPDATE personnel_leaves SET status='registered' WHERE id='LA'").run();
  db.prepare("INSERT INTO personnel_leave_approvals(leave_id,final_user_id,final_reviewed_at) VALUES('LA','reviewer','2026-12-03 10:00:00')").run();
  db.prepare("INSERT INTO personnel_work_approvals(work_id,status,supervisor_approved_at,final_reviewed_at,rejection_reason) VALUES('WA','rejected','2026-12-02 07:00:00','2026-12-03 12:00:00','رد اضافه‌کاری')").run();
  const workDecision = (await (await get()).json()).rows.find(row=>row.id==='WA');
  assert.equal(workDecision.status,'rejected'); assert.equal(workDecision.rejectionReason,'رد اضافه‌کاری');
  assert.equal(workDecision.supervisorApprovedAt,'2026-12-02 07:00:00');
  const updated = (await (await get()).json()).rows.find(row=>row.id==='LA');
  assert.equal(updated.status,'registered'); assert.ok(updated.reviewedAt);
  bob = await (await get('bob')).json();
  assert.equal(bob.rows.length,1);
});

test('missing or ambiguous links fail closed even for the registrar, manager names or previously valid cursors', async t => {
  const {db,get,leave} = fixture(t);
  leave('private','A');
  db.exec('DROP TABLE daily_report_penalty_links; CREATE TABLE daily_report_penalty_links(user_id TEXT,personnel_id TEXT)');
  db.exec("INSERT INTO daily_report_penalty_links VALUES('alice','A'),('other','A')");
  for (const id of ['alice','other','unlinked','usr-milad-zamani']) assert.equal((await (await get(id)).json()).linked,false);
  db.exec("DELETE FROM daily_report_penalty_links WHERE user_id='other'; INSERT INTO daily_report_penalty_links VALUES('alice','B')");
  assert.deepEqual((await (await get('alice')).json()).rows,[]);
});

test('stable time, kind and ID pagination retains old requests even when new records arrive; account switch cannot widen it', async t => {
  const {db,leave,work,get} = fixture(t);
  for (let i=0;i<30;i++) leave(String(i),'A',i===0?'cancelled':'pending_supervisor');
  leave('unrelated','B'); work('1','A');
  db.exec("UPDATE personnel_leaves SET created_at='2024-01-01 01:00:00'; UPDATE personnel_work_records SET created_at='2024-01-01 01:00:00'");
  const first = await (await get()).json();
  assert.equal(first.rows.length,25);
  leave('later','A');
  const query = '?cursor='+encodeURIComponent(first.nextCursor);
  const second = await (await get('alice',query)).json();
  assert.equal(second.rows.length,6); assert.equal(second.nextCursor,null);
  assert.equal(new Set([...first.rows,...second.rows].map(row=>row.kind+':'+row.id)).size,31);
  assert.ok([...first.rows,...second.rows].some(row=>row.status==='cancelled'));
  assert.ok((await (await get('bob',query)).json()).rows.every(row=>row.id==='unrelated'));
  for(const cursor of ['garbage','null','["x","bad","id"]','["x","leave"]','[]']) {
    assert.equal(parseArchiveCursor(cursor),null);
    assert.equal((await get('alice','?cursor='+encodeURIComponent(cursor))).status,400);
  }
});

test('the verified factory manager sees only their own request; a changed assignment closes the fallback', async t => {
  const {db,leave,get} = fixture(t);
  const manager = factoryManager(db);
  leave('manager-subject',factoryManagerPersonnelId,'pending_manager'); leave('staff-subject','A');
  assert.deepEqual((await (await get(manager.id)).json()).rows.map(row=>row.id),['manager-subject']);
  db.exec("UPDATE hr_position_assignments SET ends_at=CURRENT_TIMESTAMP WHERE id='test-manager'");
  assert.deepEqual(await (await get(manager.id)).json(),{linked:false,rows:[],nextCursor:null});
});
