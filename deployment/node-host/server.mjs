import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {env} from './environment.mjs';
import {SqliteBinding} from './sqlite.mjs';
import {FileBucket} from './files.mjs';
import {createHost} from './http.mjs';
import {OperationBarrier} from './barrier.mjs';
import {DurableScheduler} from './scheduler.mjs';
import {pushSchema} from './push-schema.mjs';
import {applyAdditiveReleaseMigrations} from './release-migrations.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
const environment=process.env.BPA_ENVIRONMENT;
if(!['liara-copy','liara-production'].includes(environment))throw Error('Explicit host environment required');
const production=environment==='liara-production',activated=production&&process.env.BPA_PRODUCTION_ENABLED==='1';
const config=JSON.parse(await fs.readFile(path.join(root,'private-config.json'),'utf8'));
if(production&&config.origin!=='https://erp.evotecmed.com')throw Error('Production origin must be the authorized ERP hostname');
const data=path.resolve(process.env.BPA_DATA_DIR||path.join(root,'data'));
await fs.mkdir(data,{recursive:true});
const runtime=path.join(data,'runtime'),database=path.join(runtime,'erp.sqlite');
try{if((await fs.readFile(path.join(runtime,'initialized'),'utf8')).trim()!==environment)throw Error('Persistent environment mismatch; do not promote test data');}catch(e){
 if(e.code!=='ENOENT')throw e;
 try{await fs.access(runtime);throw Error('Incomplete persistent runtime; preserve it for recovery');}catch(error){if(error.code!=='ENOENT')throw error;}
 const stage=path.join(data,'.initial-'+randomUUID());await fs.mkdir(stage);
 await fs.copyFile(path.join(root,'seed/source.sqlite'),path.join(stage,'erp.sqlite'),1);
 await fs.cp(path.join(root,'seed/objects'),path.join(stage,'objects'),{recursive:true,errorOnExist:true,force:false});
 const initial=new SqliteBinding(path.join(stage,'erp.sqlite'));
 try{if(!production)await initial.prepare('DELETE FROM app_sessions').run();}finally{initial.close();}
 await fs.writeFile(path.join(stage,'initialized'),environment+'\n',{mode:0o600});
 await fs.rename(stage,runtime);
}
const DB=new SqliteBinding(database),BPA_FILES=new FileBucket(path.join(runtime,'objects'));await BPA_FILES.init();
// Additive Push schema is included in every local release bundle, never seeded with records.
DB.database.transaction(()=>DB.database.exec(pushSchema)).immediate();
// Additive, transactional runtime upgrade. It runs before serving requests and
// never seeds or replaces factory data. Existing sessions receive at most 3h.
DB.database.exec(`BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS sms_login_settings(user_id TEXT PRIMARY KEY NOT NULL,mobile TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 0,verified_at TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS sms_login_challenges(id TEXT PRIMARY KEY NOT NULL,user_id TEXT NOT NULL,mobile TEXT NOT NULL,purpose TEXT NOT NULL CHECK(purpose IN ('enable','login')),code_hash TEXT NOT NULL,code_salt TEXT NOT NULL,expires_at TEXT NOT NULL,attempt_count INTEGER NOT NULL DEFAULT 0,used_at TEXT NOT NULL DEFAULT '',requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_sms_login_challenges_user ON sms_login_challenges(user_id,requested_at);
CREATE TABLE IF NOT EXISTS qc_incoming_policy_events(id TEXT PRIMARY KEY NOT NULL,catalog_item_id TEXT NOT NULL REFERENCES inventory_catalog(id),revision INTEGER NOT NULL CHECK(revision>0),status TEXT NOT NULL CHECK(status IN ('required','not_required','unclassified')),reason TEXT NOT NULL,created_by_user_id TEXT NOT NULL,created_by_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(catalog_item_id,revision));
INSERT OR IGNORE INTO host_schema_updates(id) VALUES('0068-qc-incoming-policies');
CREATE TABLE IF NOT EXISTS catalog_identity_events(id TEXT PRIMARY KEY NOT NULL,catalog_item_id TEXT NOT NULL REFERENCES inventory_catalog(id),revision INTEGER NOT NULL CHECK(revision>0),product_id TEXT NOT NULL DEFAULT '',product_code TEXT NOT NULL DEFAULT '',product_name TEXT NOT NULL DEFAULT '',category TEXT NOT NULL DEFAULT '',reason TEXT NOT NULL,source_reference TEXT NOT NULL,created_by_user_id TEXT NOT NULL,created_by_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(catalog_item_id,revision));
INSERT OR IGNORE INTO host_schema_updates(id) VALUES('0069-catalog-identity');
CREATE TABLE IF NOT EXISTS user_mfa(user_id TEXT PRIMARY KEY NOT NULL,method TEXT NOT NULL DEFAULT 'none' CHECK(method IN ('none','totp','sms')),secret_cipher TEXT NOT NULL DEFAULT '',mobile TEXT NOT NULL DEFAULT '',revision INTEGER NOT NULL DEFAULT 0,last_totp_step INTEGER NOT NULL DEFAULT -1,recovery_hashes TEXT NOT NULL DEFAULT '[]',failed_attempts INTEGER NOT NULL DEFAULT 0,locked_until TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS mfa_challenges(id TEXT PRIMARY KEY NOT NULL,user_id TEXT NOT NULL,purpose TEXT NOT NULL CHECK(purpose IN ('enroll','login','disable')),method TEXT NOT NULL CHECK(method IN ('totp','sms')),revision INTEGER NOT NULL,credential_hash TEXT NOT NULL,secret_cipher TEXT NOT NULL DEFAULT '',mobile TEXT NOT NULL DEFAULT '',code_hash TEXT NOT NULL DEFAULT '',expires_at TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,used_at TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_mfa_challenges_user ON mfa_challenges(user_id,created_at);
INSERT OR IGNORE INTO host_schema_updates(id) VALUES('0070-optional-mfa');
CREATE TABLE IF NOT EXISTS production_record_revisions(id TEXT PRIMARY KEY NOT NULL,source_type TEXT NOT NULL,source_id TEXT NOT NULL,revision INTEGER NOT NULL,reason TEXT NOT NULL,before_data TEXT NOT NULL,after_data TEXT NOT NULL,created_by_user_id TEXT NOT NULL,created_by_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(source_type,source_id,revision));
CREATE TRIGGER IF NOT EXISTS production_revisions_no_update BEFORE UPDATE ON production_record_revisions BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PRODUCTION_REVISION'); END;
CREATE TRIGGER IF NOT EXISTS production_revisions_no_delete BEFORE DELETE ON production_record_revisions BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PRODUCTION_REVISION'); END;
CREATE TABLE IF NOT EXISTS personnel_work_records(id TEXT PRIMARY KEY NOT NULL,personnel_id TEXT NOT NULL,personnel_name TEXT NOT NULL,work_type TEXT NOT NULL CHECK(work_type IN ('overtime','mission')),work_date TEXT NOT NULL,start_time TEXT NOT NULL,end_time TEXT NOT NULL,minutes INTEGER NOT NULL CHECK(minutes>0),notes TEXT NOT NULL,request_key TEXT NOT NULL UNIQUE,created_by_user_id TEXT NOT NULL,created_by_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
INSERT OR IGNORE INTO host_schema_updates(id) VALUES('0071-production-revisions');
CREATE TABLE IF NOT EXISTS access_migration_markers(id TEXT PRIMARY KEY NOT NULL);
CREATE TABLE IF NOT EXISTS user_permission_overrides (
 user_id TEXT NOT NULL REFERENCES factory_users(id), view_id TEXT NOT NULL,
 can_view INTEGER NOT NULL CHECK(can_view IN (0,1)), can_record INTEGER NOT NULL CHECK(can_record IN (0,1)),
 can_edit INTEGER NOT NULL CHECK(can_edit IN (0,1)), can_approve INTEGER NOT NULL CHECK(can_approve IN (0,1)),
 updated_by_user_id TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(user_id,view_id)
);
CREATE TABLE IF NOT EXISTS access_subject_versions (
 subject_type TEXT NOT NULL CHECK(subject_type IN ('user','role')), subject_id TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(subject_type,subject_id)
);
-- Account-specific restrictions requested by the owner. No operational records change.
INSERT OR IGNORE INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
SELECT id,scope,0,0,0,0,'usr-milad-zamani' FROM factory_users CROSS JOIN (
 SELECT 'module' AS scope UNION ALL SELECT 'warehouse:stock' UNION ALL SELECT 'warehouse:in'
 UNION ALL SELECT 'warehouse:out' UNION ALL SELECT 'warehouse:injection' UNION ALL SELECT 'packaging:authenticity'
) WHERE id='usr-danesh' AND NOT EXISTS(SELECT 1 FROM access_migration_markers WHERE id='0072-danesh');
INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
SELECT 'AUD-access-danesh-0072','access','restrict_user_sections','user','usr-danesh',
 'محدودکردن ثبت آمار ماژول، موجودی، ورود، خروج، درخواست مواد تزریق و چاپ اصالت حساب دانش',
 '{}','{"scopes":["module","warehouse:stock","warehouse:in","warehouse:out","warehouse:injection","packaging:authenticity"]}',
 'usr-milad-zamani','میلاد زمانی' WHERE EXISTS(SELECT 1 FROM factory_users WHERE id='usr-danesh')
 ON CONFLICT(id) DO NOTHING;
INSERT OR IGNORE INTO access_migration_markers(id) VALUES('0072-danesh');

INSERT OR IGNORE INTO host_schema_updates(id) VALUES('0072-detailed-access');
INSERT OR IGNORE INTO host_schema_updates(id) VALUES('0067-sms-login-idle');
COMMIT;`);
// Add the optional dryer duration before serving any API, without touching old rows.
DB.database.transaction(()=>{
 if(!DB.database.prepare('PRAGMA table_info(injection_material_requests)').all().some(c=>c.name==='drying_duration_minutes'))
  DB.database.exec('ALTER TABLE injection_material_requests ADD COLUMN drying_duration_minutes INTEGER NOT NULL DEFAULT 0 CHECK(drying_duration_minutes>=0)');
 const injectionColumns=new Set(DB.database.prepare('PRAGMA table_info(injection_material_requests)').all().map(c=>c.name));
 for(const [name,definition] of Object.entries({
  delivered_color_grams:'REAL CHECK(delivered_color_grams>=0)',
  delivered_color_item_id:"TEXT NOT NULL DEFAULT ''",delivered_color_name:"TEXT NOT NULL DEFAULT ''",delivered_color_lot:"TEXT NOT NULL DEFAULT ''",
  delivery_request_key:"TEXT NOT NULL DEFAULT ''",delivery_user_id:"TEXT NOT NULL DEFAULT ''",delivery_original_kg:'REAL',
 }))if(!injectionColumns.has(name))DB.database.exec(`ALTER TABLE injection_material_requests ADD COLUMN ${name} ${definition}`);
}).immediate();
// Historical BOM locks are additive; custody is deliberately publisher-only,
// after a verified backup and a drained production maintenance interval.
await applyAdditiveReleaseMigrations(DB.database);
if(activated&&!DB.database.prepare("SELECT 1 FROM host_schema_updates WHERE id='0130-production-shared-pool'").get())
 throw Error('PRODUCTION_SHARED_POOL_CUTOVER_REQUIRED');
if(activated&&!DB.database.prepare("SELECT 1 FROM host_schema_updates WHERE id='0131-purchase-receipt-overage'").get())
 throw Error('PURCHASE_RECEIPT_OVERAGE_MIGRATION_REQUIRED');
if(activated&&!DB.database.prepare("SELECT 1 FROM host_schema_updates WHERE id='0132-injection-return-stock-origins'").get())
 throw Error('INJECTION_RETURN_ORIGINS_MIGRATION_REQUIRED');
if(activated&&DB.database.prepare("SELECT COUNT(*) AS count FROM host_schema_updates WHERE id IN ('0128-jk4-role-permissions','0129-jk4-owner-factory-and-stages')").get().count!==2)
 throw Error('JK4_ACCESS_CUTOVER_REQUIRED');
// Additive factory changes; no historical production or warehouse rows are rewritten.
DB.database.transaction(()=>{
 const add=(table,name,definition)=>{if(!DB.database.prepare(`PRAGMA table_info(${table})`).all().some(c=>c.name===name))DB.database.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);};
 add('packaging_batches','returned_to_assembly_qty','INTEGER NOT NULL DEFAULT 0');
 add('quality_releases','qc_status',"TEXT NOT NULL DEFAULT ''");
 DB.database.exec("CREATE TABLE IF NOT EXISTS qc_receipt_policies(id TEXT PRIMARY KEY NOT NULL,starts_at TEXT NOT NULL,expires_at TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
 // One-time owner-authorized activation, only on the enabled production host.
 // INSERT OR IGNORE means restarts and future releases cannot renew the window.
 if(activated)DB.database.prepare("INSERT OR IGNORE INTO qc_receipt_policies(id,starts_at,expires_at) VALUES('finished-products-7-days',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now','+7 days'))").run();
}).immediate();
Object.assign(env,{DB,BPA_FILES,BPA_ENVIRONMENT:environment});
// Domain-separated HKDF in the MFA service derives its own encryption key.
// The stable backup root is already held outside SQLite and retained for restore.
env.BPA_MFA_KEY=process.env.BPA_MFA_ENCRYPTION_KEY||process.env.BPA_BACKUP_ENCRYPTION_KEY||config.mfaKey||'';
const barrier=new OperationBarrier();let scheduler;
if(!production){
 // No external messages, relay calls or scheduled jobs from a real-data copy.
 globalThis.fetch=async()=>{throw Error('COPY_EXTERNAL_NETWORK_DISABLED');};
}else if(activated){
 for(const key of ['IP_PANEL_API_TOKEN','IP_PANEL_SENDER','IP_PANEL_PURCHASE_MANAGER_PATTERN','IP_PANEL_PURCHASE_BUYER_PATTERN','IP_PANEL_PATTERN_CODE'])if(process.env[key])env[key]=process.env[key];
 if(!env.IP_PANEL_API_TOKEN||!env.IP_PANEL_SENDER)throw Error('Production direct SMS credentials required');
 if(!process.env.BPA_BACKUP_ENCRYPTION_KEY)throw Error('Production encrypted off-disk backup required');
 let store;
 if(process.env.BPA_BACKUP_MODE==='separate-disk'){
  const {SeparateDiskBackupStore,requireSeparateMount}=await import('./disk-backups.mjs');
  await requireSeparateMount(data,'/app/backup-volume');store=new SeparateDiskBackupStore('/app/backup-volume/production-backups');
 }else if(process.env.BPA_BACKUP_MODE==='s3'){
  const {LiaraBackupStore}=await import('./cloud-backups.mjs');store=new LiaraBackupStore({endpoint:process.env.BPA_BACKUP_ENDPOINT,bucket:process.env.BPA_BACKUP_BUCKET,accessKeyId:process.env.BPA_BACKUP_ACCESS_KEY,secretAccessKey:process.env.BPA_BACKUP_SECRET_KEY});
 }else throw Error('Explicit independent backup mode required');
 const {readBackupReceiptCatalog}=await import('./disk-backups.mjs');
 env.BPA_BACKUP_RECEIPTS={list:()=>readBackupReceiptCatalog(path.join(data,'maintenance/release-receipts'))};
 env.BPA_BACKUP_READER={read:key=>store.read(key),size:key=>store.size(key)};
 if(process.env.BPA_GOOGLE_DRIVE_BACKUP==='1'){
  const {createConfiguredManualBackupDrive}=await import('./drive-backups.mjs');
  env.BPA_BACKUP_DRIVE=createConfiguredManualBackupDrive({config:{clientId:process.env.BPA_GOOGLE_CLIENT_ID,clientSecret:process.env.BPA_GOOGLE_CLIENT_SECRET,refreshToken:process.env.BPA_GOOGLE_REFRESH_TOKEN,folderId:process.env.BPA_GOOGLE_BACKUP_FOLDER_ID},store,directory:data});
  if(!env.BPA_BACKUP_DRIVE)console.warn('MANUAL_DRIVE_CONFIGURATION_UNAVAILABLE');
 }
 const {productionJobHandlers,manualArchiveJobs}=await import('./jobs.mjs'),{applicationJobs}=await import('./application-jobs.mjs');
 env.BPA_MANUAL_ARCHIVE=manualArchiveJobs({db:DB,bucket:BPA_FILES,barrier,data,store,encryptionKey:process.env.BPA_BACKUP_ENCRYPTION_KEY,tracking:applicationJobs.fullBackupJobs});
 let pushHandler;
 if(process.env.BPA_PUSH_ENABLED==='1'){
  const {createPushHandler}=await import('./push.mjs');
  pushHandler=createPushHandler({db:DB,applicationJobs,config:{publicKey:process.env.BPA_VAPID_PUBLIC_KEY,privateKey:process.env.BPA_VAPID_PRIVATE_KEY,subject:process.env.BPA_VAPID_SUBJECT}});
  env.BPA_PUSH_ENABLED='1';env.BPA_VAPID_PUBLIC_KEY=process.env.BPA_VAPID_PUBLIC_KEY;
 }
 let nativePushHandler;
 if(process.env.BPA_ANDROID_PUSH_ENABLED==='1'){
  const {createAndroidPushHandler}=await import('./push.mjs');
  nativePushHandler=createAndroidPushHandler({db:DB,applicationJobs,credentials:process.env.BPA_ANDROID_FCM_CREDENTIALS});
  if(nativePushHandler)env.BPA_ANDROID_PUSH_ENABLED='1';
  else console.warn('ANDROID_PUSH_CONFIGURATION_UNAVAILABLE');
 }
 scheduler=new DurableScheduler(database,productionJobHandlers({db:DB,bucket:BPA_FILES,barrier,data,store,encryptionKey:process.env.BPA_BACKUP_ENCRYPTION_KEY,applicationJobs,pushHandler,nativePushHandler}));
}
const {routes}=await import('./routes.mjs');
const server=createHost({routes,publicDirectory:path.join(root,'public'),origin:production?config.origin:(process.env.PUBLIC_ORIGIN||config.origin),environment,gateHash:config.gateHash,gateSecret:config.gateSecret,barrier,maintenance:production&&!activated});
server.listen(Number(process.env.PORT||3000),'0.0.0.0',()=>{console.log(JSON.stringify({event:'HOST_READY',environment,version:config.version,activated}));scheduler?.start();});
let closing=false;
const close=()=>{if(closing)return;closing=true;server.close(async()=>{await scheduler?.close();DB.close();process.exit(0);});setTimeout(()=>process.exit(1),45000).unref();};
process.on('SIGTERM',close);process.on('SIGINT',close);
