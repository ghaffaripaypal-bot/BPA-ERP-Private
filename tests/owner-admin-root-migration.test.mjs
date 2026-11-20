import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {stageHostMigrationFixture} from './helpers/host-migration-fixture.mjs';
import {releaseMigrations,applyAdditiveReleaseMigrations} from '../deployment/node-host/release-migrations.mjs';

const root=new URL('../',import.meta.url),role='ممیز جامع سامانه',file='0138_owner_admin_root.sql';
const sql=readFileSync(new URL('drizzle/'+file,root),'utf8');
function migrated(upTo='9999'){
 const db=new DatabaseSync(':memory:');
 for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)&&f<=upTo).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 return db;
}
const rows=db=>db.prepare("SELECT can_view,can_record,can_edit,can_approve FROM role_permissions WHERE role_title=? AND view_id='admin'").all(role).map(r=>({...r}));

test('a migrations-only database gives the system-owner role its admin root row, exactly once',()=>{
 const db=migrated();
 try{
  assert.deepEqual(rows(db),[{can_view:1,can_record:1,can_edit:1,can_approve:1}]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM role_permissions WHERE role_title=? AND view_id='admin:system-owner'").get(role).n,1,'protected owner scope stays');
  db.exec(sql);db.exec(sql);
  assert.equal(rows(db).length,1,'re-running is idempotent');
 }finally{db.close()}
});

test('an existing admin root row for the owner role is preserved, not overwritten',()=>{
 const db=migrated('0137_two_stage_leave.sql');
 try{
  db.prepare("DELETE FROM role_permissions WHERE role_title=? AND view_id='admin'").run(role);
  db.prepare("INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('KEEP',?,'admin',1,0,1,0)").run(role);
  db.exec(sql);
  assert.deepEqual(db.prepare("SELECT id,can_view,can_record,can_edit,can_approve FROM role_permissions WHERE role_title=? AND view_id='admin'").all(role).map(r=>({...r})),[{id:'KEEP',can_view:1,can_record:0,can_edit:1,can_approve:0}]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM role_permissions WHERE id='RPERM-owner-admin-root'").get().n,0);
 }finally{db.close()}
});

test('it seeds only the owner role and touches no other role or permission',()=>{
 const db=migrated('0137_two_stage_leave.sql');
 try{
  db.prepare("DELETE FROM role_permissions WHERE role_title=? AND view_id='admin'").run(role);
  const before=db.prepare('SELECT * FROM role_permissions ORDER BY id').all();
  db.exec(sql);
  const after=db.prepare('SELECT * FROM role_permissions ORDER BY id').all();
  assert.equal(after.length,before.length+1);
  assert.deepEqual(after.filter(r=>!before.some(b=>b.id===r.id)).map(r=>[r.role_title,r.view_id]),[[role,'admin']]);
 }finally{db.close()}
});

test('release registry packages 0138 as an additive startup migration that applies once',async t=>{
 const entry=releaseMigrations.find(m=>m.file===file);
 assert.deepEqual({id:entry?.id,mode:entry?.mode},{id:'0138-owner-admin-root',mode:'additive'});
 assert.equal(readFileSync(new URL('deployment/node-host/release-migrations/'+file,root),'utf8'),sql,'packaged host SQL must match drizzle source');
 assert.match(sql.replace(/^--.*$/gm,''),/^\s*INSERT INTO role_permissions[\s\S]*;\s*$/,'the migration is one insert-only statement');
 assert.doesNotMatch(sql.replace(/^--.*$/gm,''),/\b(UPDATE|DELETE|DROP|ALTER|CREATE)\b/i);
 const sqlDirectory=stageHostMigrationFixture(t);
 const db=migrated('0137_two_stage_leave.sql');
 try{
  db.prepare("DELETE FROM role_permissions WHERE role_title=? AND view_id='admin'").run(role);
  const before=db.prepare('SELECT * FROM role_permissions ORDER BY id').all().map(r=>({...r}));
  const first=await applyAdditiveReleaseMigrations(db,{sqlDirectory});
  assert.ok(first.applied.includes('0138-owner-admin-root'));
  assert.equal(rows(db).length,1);
  const after=db.prepare('SELECT * FROM role_permissions ORDER BY id').all().map(r=>({...r}));
  assert.deepEqual(after.filter(r=>!before.some(b=>b.id===r.id)).map(r=>r.id),['RPERM-owner-admin-root']);
  assert.deepEqual(before,after.filter(r=>before.some(b=>b.id===r.id)),'no existing permission row changes');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id='0138-owner-admin-root'").get().n,1);
  assert.deepEqual((await applyAdditiveReleaseMigrations(db,{sqlDirectory})).applied,[],'second startup is a no-op');
 }finally{db.close()}
});

test('startup keeps a deliberately narrowed owner admin row untouched and still records the marker',async t=>{
 const sqlDirectory=stageHostMigrationFixture(t);
 const db=migrated('0137_two_stage_leave.sql');
 try{
  db.prepare("DELETE FROM role_permissions WHERE role_title=? AND view_id='admin'").run(role);
  db.prepare("INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('RPERM-narrowed-owner-admin',?,'admin',1,1,0,0)").run(role);
  const before=db.prepare('SELECT * FROM role_permissions ORDER BY id').all().map(r=>({...r}));
  assert.deepEqual(rows(db),[{can_view:1,can_record:1,can_edit:0,can_approve:0}]);
  const result=await applyAdditiveReleaseMigrations(db,{sqlDirectory});
  assert.ok(result.applied.includes('0138-owner-admin-root'));
  assert.deepEqual(db.prepare('SELECT * FROM role_permissions ORDER BY id').all().map(r=>({...r})),before);
 }finally{db.close()}
});
