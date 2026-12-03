import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {factoryManagerAccountId, factoryManagerPersonnelId, hrFinalAuthority, ownerAccountId} from '../app/lib/factory-hr-approval.mjs';
import {readPersonalRequestArchive} from '../app/lib/personal-request-archive.mjs';

const route = new URL('../app/api/org-chart/personnel-links/route.ts', import.meta.url);
const migrations = new URL('../drizzle/', import.meta.url);
function fixture(t) {
  const db = new SqliteBinding(':memory:');
  t.after(() => db.close());
  for (const file of readdirSync(migrations).filter(file => /^\d{4}_.+\.sql$/.test(file)).sort()) {
    db.database.exec(readFileSync(new URL(file, migrations), 'utf8'));
  }
  for (const id of [ownerAccountId, 'user-one','user-two','viewer',factoryManagerAccountId]) {
    db.database.prepare('INSERT OR IGNORE INTO factory_users(id,display_name,role_title,username) VALUES(?,?,?,?)').run(id,'هم‌نام','آزمون',id);
  }
  for (const id of ['P-A','P-B','P-C',factoryManagerPersonnelId]) {
    db.database.prepare('INSERT OR IGNORE INTO personnel(id,full_name,personnel_no) VALUES(?,?,?)').run(id,'هم‌نام',id);
  }
  const session = {user:{id:ownerAccountId,displayName:'آزمون'},edit:true,view:true};
  const source = ts.transpileModule(readFileSync(route,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const require=createRequire(route), mod={exports:{}};
  new Function('module','exports','require',source)(mod,mod.exports, name => {
    if(name==='../../../../db')return {getD1:()=>db};
    if(name==='../../../../db/auth')return {getSessionUser:async()=>session.user,hasRolePermission:async(_user,scope,action)=>scope==='org-chart'&&session[action]};
    return require(name);
  });
  const url='https://erp.example/api/org-chart/personnel-links';
  return {db, session, get:()=>mod.exports.GET(new Request(url)), put:(accountId,personnelId,expectedPersonnelId)=>mod.exports.PUT(new Request(url,{
    method:'PUT',body:JSON.stringify({accountId,personnelId,expectedPersonnelId})
  }))};
}

test('chart management is confined to the owner with both grants; directory exposes minimal identity fields',async t=>{
  const {db,session,get,put}=fixture(t);
  const owner=session.user;
  for(const [user,view,edit,denied] of [[null,true,true,401],[{id:'viewer'},true,true,403],[owner,false,true,403],[owner,true,false,403]]){
    Object.assign(session,{user,view,edit});
    assert.equal((await get()).status,denied);
    assert.equal((await put('user-one','P-A',null)).status,denied);
  }
  Object.assign(session,{user:owner,view:true,edit:true});
  const response=await get();
  assert.equal(response.status,200);
  assert.match(response.headers.get('Cache-Control'),/private, no-store/);
  const data=await response.json();
  assert.deepEqual(data.accounts.find(row=>row.id==='user-one'),{id:'user-one',name:'هم‌نام',personnelId:null});
  assert.deepEqual(data.people.find(row=>row.id==='P-A'),{id:'P-A',fullName:'هم‌نام',personnelNo:'P-A',accountId:null,isActive:true});
  assert.equal(db.database.prepare('SELECT COUNT(*) AS n FROM daily_report_penalty_links WHERE user_id=?').get('user-one').n,0);
});

test('audited chart changes bind the actual personal archive, including the owner, and transfer no other account',async t=>{
  const {db,get,put}=fixture(t);
  for(const person of ['P-A','P-B']){
    db.database.prepare("INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_category,leave_type,leave_date,status,created_by_user_id,created_by_name) VALUES(?,?,'هم‌نام','annual','daily','1405/09/03','registered','x','x')").run('L-'+person,person);
  }
  const ids=async id=>(await readPersonalRequestArchive(db,id)).rows.map(row=>row.id);
  assert.equal((await put(ownerAccountId,'P-A',null)).status,200);
  assert.deepEqual(await ids(ownerAccountId),['L-P-A']);
  assert.equal((await put(ownerAccountId,'P-A',null)).status,200);
  assert.equal((await put('user-two','P-A',null)).status,409);
  assert.equal((await put(ownerAccountId,'P-C',null)).status,409);
  assert.equal((await put(ownerAccountId,'P-B','P-A')).status,200);
  assert.deepEqual(await ids(ownerAccountId),['L-P-B']);
  assert.deepEqual(await ids('user-two'),[]);
  const directory=await(await get()).json();
  assert.equal(directory.people.find(row=>row.id==='P-A').accountId,null);
  assert.equal(directory.accounts.find(row=>row.id===ownerAccountId).personnelId,'P-B');
  const audit=db.database.prepare("SELECT before_data,after_data,created_by_user_id FROM audit_events WHERE entity_type='personnel_account_link' AND entity_id=? ORDER BY rowid").all(ownerAccountId);
  assert.deepEqual(audit.map(row=>[JSON.parse(row.before_data).personnelId,JSON.parse(row.after_data).personnelId,row.created_by_user_id]),[[null,'P-A',ownerAccountId],['P-A','P-B',ownerAccountId]]);
});

test('invalid, inactive and reserved identities, mid-save grant revocation and an audit failure leave assignments untouched',async t=>{
  const {db,put}=fixture(t);
  assert.equal((await put('user-one','P-A',undefined)).status,400);
  assert.equal((await put('user-one',factoryManagerPersonnelId,null)).status,409);
  assert.equal((await put(factoryManagerAccountId,'P-A',null)).status,409);
  db.database.prepare('UPDATE personnel SET is_active=0 WHERE id=?').run('P-A');
  assert.equal((await put('user-one','P-A',null)).status,409);
  db.database.prepare("INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_edit,can_record,can_approve,updated_by_user_id) VALUES(?,'org-chart',1,0,0,0,?)").run(ownerAccountId,ownerAccountId);
  assert.equal((await put('user-one','P-B',null)).status,409);
  db.database.prepare("DELETE FROM user_permission_overrides WHERE user_id=? AND view_id='org-chart'").run(ownerAccountId);
  db.database.exec("CREATE TRIGGER reject_test_audit BEFORE INSERT ON audit_events WHEN NEW.entity_type='personnel_account_link' BEGIN SELECT RAISE(ABORT,'audit unavailable'); END");
  await assert.rejects(put('user-one','P-B',null),/audit unavailable/);
  assert.equal(db.database.prepare('SELECT COUNT(*) AS n FROM daily_report_penalty_links WHERE user_id=?').get('user-one').n,0);
});

test('the designated manager can be linked only to their canonical file without acquiring approval authority',async t=>{
  const {db,get,put}=fixture(t);
  const managerRow=async()=>(await(await get()).json()).accounts.find(row=>row.id===factoryManagerAccountId);
  assert.equal((await managerRow()).personnelId,null);
  db.database.prepare("INSERT INTO role_permissions(id,role_title,view_id,can_view,can_approve) VALUES('fixture-manager','آزمون','leave',1,1)").run();
  assert.equal((await put(factoryManagerAccountId,factoryManagerPersonnelId,null)).status,200);
  assert.equal((await managerRow()).personnelId,factoryManagerPersonnelId);
  assert.equal(await hrFinalAuthority(db,factoryManagerAccountId),null);
});

test('an existing occupied manager position is shown as linked without materializing a second identity source',async t=>{
  const {db,get,put}=fixture(t);
  db.database.exec("INSERT OR IGNORE INTO hr_positions(id,title,is_final_approver,is_active) VALUES('POS-FACTORY-MANAGER','مدیر کارخانه',1,1)");
  db.database.prepare("INSERT INTO hr_position_assignments(id,position_id,personnel_id) VALUES('fixture-manager-seat','POS-FACTORY-MANAGER',?)").run(factoryManagerPersonnelId);
  const directory=await(await get()).json();
  assert.equal(directory.accounts.find(row=>row.id===factoryManagerAccountId).personnelId,factoryManagerPersonnelId);
  assert.equal(directory.people.find(row=>row.id===factoryManagerPersonnelId).accountId,factoryManagerAccountId);
  assert.equal((await put(factoryManagerAccountId,factoryManagerPersonnelId,factoryManagerPersonnelId)).status,200);
  assert.equal(db.database.prepare('SELECT COUNT(*) AS n FROM daily_report_penalty_links WHERE user_id=?').get(factoryManagerAccountId).n,0);
});
