import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const root=new URL('../',import.meta.url),modulePath=new URL('deployment/node-host/release-migrations.mjs',root);
const runner=async()=>{assert.ok(existsSync(modulePath),'Host needs an executable release migration runner');return import(modulePath)};
function fixture(){const db=new DatabaseSync(':memory:');for(const file of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)&&f<'0086').sort())db.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));db.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('usr-vahedi','fixture-vahedi','Fixture Keeper','fixture',1);INSERT INTO warehouses(id,code,name,keeper_user_id,keeper_name,is_active,created_by_user_id) VALUES('WC','WH-CLEAN','fixture','usr-ghavamzadeh','Old Keeper',1,'test');INSERT INTO products(id,code,name) VALUES('P','TEST','Fixture');INSERT INTO bom_revisions(id,product_id,revision_no) VALUES('R','P',1);INSERT INTO bom_lines(id,bom_revision_id,item_name,quantity,unit) VALUES('L','R','Fixture Part','1','unit');INSERT INTO production_plans(id,plan_code,plan_month,product_name,bom_revision_id,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES('PLAN','PLAN','1405/07','Fixture','R',3,'1405/07/01','1405/07/30','test','test')`);return db;}
const sqlDirectory=new URL('drizzle/',root),maintenance={environment:'liara-production',productionEnabled:'0',backupVerified:true};

test('full backup evidence schema is skipped at ordinary startup and installed only by verified maintenance publisher',async()=>{
 const {applyAdditiveReleaseMigrations,applyPublisherReleaseMigrations}=await runner(),db=fixture();
 const installed=()=>!!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='full_backup_runs'").get();
 const marked=()=>!!db.prepare("SELECT 1 FROM host_schema_updates WHERE id='0099-full-backup-runs'").get();
 await applyAdditiveReleaseMigrations(db,{sqlDirectory});assert.equal(installed(),false);assert.equal(marked(),false);
 assert.ok(db.prepare("SELECT 1 FROM host_schema_updates WHERE id='0098-optional-production-consumption'").get(),'Older additive startup behavior remains intact');
 for(const options of [{...maintenance,productionEnabled:'1'},{...maintenance,backupVerified:false},{...maintenance,environment:'liara-copy'}]){
  await assert.rejects(applyPublisherReleaseMigrations(db,{sqlDirectory,...options}),/MAINTENANCE|BACKUP|PRODUCTION/);
  assert.equal(installed(),false);assert.equal(marked(),false);
 }
 const before=db.prepare("SELECT * FROM bom_lines WHERE id='L'").get();
 await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance});assert.equal(installed(),true);assert.equal(marked(),true);
 await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance});await applyAdditiveReleaseMigrations(db,{sqlDirectory});
 assert.equal(db.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id='0099-full-backup-runs'").get().n,1);
 assert.deepEqual(db.prepare("SELECT * FROM bom_lines WHERE id='L'").get(),before);db.close();
});
test('host applies additive BOM migration twice with old rows unchanged and a durable used lock',async()=>{const {applyAdditiveReleaseMigrations}=await runner();const db=fixture();const before=db.prepare("SELECT * FROM bom_lines WHERE id='L'").get();await applyAdditiveReleaseMigrations(db,{sqlDirectory});await applyAdditiveReleaseMigrations(db,{sqlDirectory});assert.deepEqual(db.prepare("SELECT * FROM bom_lines WHERE id='L'").get(),before);db.exec("DELETE FROM production_plans WHERE id='PLAN'");assert.throws(()=>db.exec("DELETE FROM bom_lines WHERE id='L'"),/BOM_REVISION_USED/);assert.equal(db.prepare("SELECT keeper_user_id FROM warehouses WHERE id='WC'").get().keeper_user_id,'usr-ghavamzadeh');db.close()});
test('custody requires maintenance and verified backup, audits exactly once and survives repeated bootstrap',async()=>{const {applyPublisherReleaseMigrations,applyAdditiveReleaseMigrations}=await runner();const db=fixture();for(const options of [{...maintenance,productionEnabled:'1'},{...maintenance,backupVerified:false},{...maintenance,environment:'liara-copy'}])await assert.rejects(()=>applyPublisherReleaseMigrations(db,{sqlDirectory,...options}),/MAINTENANCE|BACKUP|PRODUCTION/);await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance});const audit=db.prepare("SELECT * FROM audit_events WHERE id='migration-0087-cleanroom-custody'").get();assert.equal(JSON.parse(audit.before_data).keeperUserId,'usr-ghavamzadeh');assert.equal(JSON.parse(audit.after_data).keeperUserId,'usr-vahedi');await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance});await applyAdditiveReleaseMigrations(db,{sqlDirectory});assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE id='migration-0087-cleanroom-custody'").get().n,1);assert.equal(db.prepare("SELECT keeper_name FROM warehouses WHERE id='WC'").get().keeper_name,'Fixture Keeper');db.close()});
test('audit failure rolls custody and migration marker back',async()=>{const {applyPublisherReleaseMigrations}=await runner();const db=fixture();db.exec("CREATE TRIGGER fail_custody_audit BEFORE INSERT ON audit_events WHEN NEW.id='migration-0087-cleanroom-custody' BEGIN SELECT RAISE(ABORT,'TEST_AUDIT_FAILED'); END");await assert.rejects(()=>applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance}),/TEST_AUDIT_FAILED/);assert.equal(db.prepare("SELECT keeper_user_id FROM warehouses WHERE id='WC'").get().keeper_user_id,'usr-ghavamzadeh');assert.equal(db.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id='0087-cleanroom-vahedi-custody'").get().n,0);db.close()});
for(const change of ["UPDATE warehouses SET keeper_user_id='unexpected' WHERE id='WC'","UPDATE factory_users SET is_active=0 WHERE id='usr-vahedi'"])
 test('custody postcondition rejects unexpected keeper or inactive target before marker: '+change,async()=>{const {applyPublisherReleaseMigrations}=await runner();const db=fixture();db.exec(change);await assert.rejects(()=>applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance}),/CUSTODY_POSTCONDITION/);assert.equal(db.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id='0087-cleanroom-vahedi-custody'").get().n,0);assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE id='migration-0087-cleanroom-custody'").get().n,0);db.close()});
test('custody grants only the target personal transfer receipt, preserves role and audits actual before/after once',async()=>{const {applyPublisherReleaseMigrations}=await runner();const db=fixture();db.exec("INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('V-TRANSFER','fixture','transfer',1,1,1,0)");const role=db.prepare("SELECT * FROM role_permissions WHERE id='V-TRANSFER'").get();await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance});const override=db.prepare("SELECT * FROM user_permission_overrides WHERE user_id='usr-vahedi' AND view_id='transfer'").get();assert.equal(override.can_view,1);assert.equal(override.can_record,1);assert.equal(override.can_edit,1);assert.equal(override.can_approve,1);assert.deepEqual(db.prepare("SELECT * FROM role_permissions WHERE id='V-TRANSFER'").get(),role);const audit=db.prepare("SELECT * FROM audit_events WHERE id='migration-0087-cleanroom-transfer-approve'").get();assert.deepEqual(JSON.parse(audit.before_data),{});assert.equal(JSON.parse(audit.after_data).canApprove,1);await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance});assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE id='migration-0087-cleanroom-transfer-approve'").get().n,1);assert.equal(db.prepare("SELECT revision FROM access_subject_versions WHERE subject_type='user' AND subject_id='usr-vahedi'").get().revision,1);db.close()});
test('existing target override retains record/edit choices while enabling view and receipt approval',async()=>{const {applyPublisherReleaseMigrations}=await runner();const db=fixture();db.exec("INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES('usr-vahedi','transfer',0,0,1,0,'test')");await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance});const row=db.prepare("SELECT * FROM user_permission_overrides WHERE user_id='usr-vahedi' AND view_id='transfer'").get();assert.deepEqual([row.can_view,row.can_record,row.can_edit,row.can_approve],[1,0,1,1]);const audit=db.prepare("SELECT before_data,after_data FROM audit_events WHERE id='migration-0087-cleanroom-transfer-approve'").get();assert.equal(JSON.parse(audit.before_data).canView,0);assert.equal(JSON.parse(audit.after_data).canRecord,0);db.close()});
test('real host bootstrap loads bundled migration SQL twice without changing custody or old BOM rows',async()=>{
 const host=fileURLToPath(new URL('deployment/node-host/',root)),stage=await fs.mkdtemp(path.join(host,'.release-bootstrap-'));
 let child;
 try{
  for(const file of await fs.readdir(host))if(file.endsWith('.mjs'))await fs.copyFile(path.join(host,file),path.join(stage,file));
  await fs.mkdir(path.join(stage,'release-migrations'));
  for(const {file} of (await runner()).releaseMigrations)await fs.copyFile(new URL(file,sqlDirectory),path.join(stage,'release-migrations',file));
  const runtime=path.join(stage,'data/runtime');await fs.mkdir(runtime,{recursive:true});
  const db=fixture();db.exec(`VACUUM INTO '${path.join(runtime,'erp.sqlite').replaceAll("'","''")}'`);db.close();
  await fs.writeFile(path.join(runtime,'initialized'),'liara-copy\n');
  await fs.writeFile(path.join(stage,'private-config.json'),JSON.stringify({origin:'http://127.0.0.1',version:'fixture',gateHash:'0'.repeat(64),gateSecret:'x'.repeat(32)}));
  await fs.writeFile(path.join(stage,'routes.mjs'),'export const routes={};');
  for(let attempt=0;attempt<2;attempt++){
   child=spawn(process.execPath,[path.join(stage,'server.mjs')],{cwd:stage,env:{...process.env,BPA_ENVIRONMENT:'liara-copy',BPA_DATA_DIR:path.join(stage,'data'),PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
   let output='';
   await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Host bootstrap timeout: '+output)),15000);child.stdout.on('data',bytes=>{output+=bytes;if(output.includes('HOST_READY')){clearTimeout(timer);resolve()}});child.stderr.on('data',bytes=>{output+=bytes});child.once('error',e=>{clearTimeout(timer);reject(e)});child.once('exit',code=>{clearTimeout(timer);reject(Error('Host bootstrap exited '+code+': '+output))})});
   const exited=once(child,'exit');child.kill();await exited;child=null;
  }
  const actual=new DatabaseSync(path.join(runtime,'erp.sqlite'));
  assert.ok(actual.prepare("SELECT 1 FROM host_schema_updates WHERE id='0086-bom-revision-locks'").get());
  assert.equal(actual.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE type='table' AND name='full_backup_runs'").get().n,0);
  assert.equal(actual.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id='0099-full-backup-runs'").get().n,0);
  assert.equal(actual.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id='0087-cleanroom-vahedi-custody'").get().n,0);
  assert.equal(actual.prepare("SELECT keeper_user_id FROM warehouses WHERE id='WC'").get().keeper_user_id,'usr-ghavamzadeh');
  assert.equal(actual.prepare("SELECT quantity FROM bom_lines WHERE id='L'").get().quantity,'1');
  actual.exec("DELETE FROM production_plans WHERE id='PLAN'");assert.throws(()=>actual.exec("DELETE FROM bom_lines WHERE id='L'"),/BOM_REVISION_USED/);actual.close();
 }finally{if(child&&child.exitCode===null&&child.signalCode===null){const exit=once(child,'exit');child.kill();await exit;}await fs.rm(stage,{recursive:true,force:true})}
});
