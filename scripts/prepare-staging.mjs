import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, pbkdf2Sync, createHash } from 'node:crypto';
import { STAPLER_STAGES, STAPLER_WIP_ITEMS, STAPLER_PRODUCT } from '../app/lib/stapler-pilot.mjs';
import { completeStagingSchema } from './staging-schema.mjs';

const root=path.resolve(import.meta.dirname,'..');
const checkOnly=process.argv.includes('--check');
const output=path.join(root,'output/staging');fs.mkdirSync(output,{recursive:true});
const credentialsFile=path.join(output,'credentials.json');
if(!checkOnly&&fs.existsSync(credentialsFile))throw Error('Staging credentials already exist; initialization is one-time. Do not overwrite test data.');
const config=JSON.parse(fs.readFileSync(path.join(root,'wrangler.staging.jsonc'),'utf8'));
if(config.name!=='bpa-erp-staging'||config.d1_databases[0].database_id!=='cae82fb4-80fd-4b7b-9f5c-3c7eb3338ac1'||config.r2_buckets[0].bucket_name!=='bpa-erp-staging-files')throw Error('Wrong staging target');
const db=new DatabaseSync(':memory:');
const migrations=fs.readdirSync(path.join(root,'drizzle')).filter(n=>/^\d{4}_.+\.sql$/.test(n)).sort();
for(const file of migrations)db.exec(fs.readFileSync(path.join(root,'drizzle',file),'utf8'));
// Legacy deployments received these fields outside versioned migrations.
// Complete only this fresh staging database; report the gap for release D11.
const schemaCompletions=completeStagingSchema(db);
// These migrations are repository master definitions, not a production export.
// Disable every seeded login before making the new application reachable.
db.prepare("UPDATE factory_users SET is_active=0, mobile='', email='', avatar_key='', pin_hash=?, pin_salt='', pin_iterations=0").run(randomBytes(32).toString('hex'));
db.exec('DELETE FROM app_sessions');
const views=['dashboard','chat','ppc','module','plan','work-orders','production-dossier','progress','injection-plan','qc-inspections','nonconformities','bom','master-definitions','material-needs','warehouse','inventory-counts','cleanroom-requests','packaging','sterile-dispatch','transfer','purchase','finance','forms','reports','monthly-closing','consumption-variance','lot-traceability','performance','payroll','shift-definitions','system-alerts','admin','backup'];
const accounts=[
 {username:'stage.admin',id:'STAGE-ADMIN',role:'مدیر کل',name:'مدیر آزمایشی',views},
 {username:'stage.production',id:'STAGE-PRODUCTION',role:'سرپرست تولید',name:'تولید آزمایشی',views:['dashboard','chat','module','work-orders','cleanroom-requests','forms']},
 {username:'stage.qc',id:'STAGE-QC',role:'کنترل کیفیت QC',name:'QC آزمایشی',views:['dashboard','chat','qc-inspections','nonconformities','transfer','module','forms','lot-traceability']},
 {username:'stage.warehouse',id:'STAGE-WAREHOUSE',role:'مسئول انبار کلین‌روم',name:'انبار آزمایشی',views:['dashboard','chat','warehouse','inventory-counts','cleanroom-requests','transfer','sterile-dispatch']},
 {username:'stage.viewer',id:'STAGE-VIEWER',role:'مشاهده آزمایشی',name:'فقط مشاهده آزمایشی',views:['dashboard','module','forms','warehouse','transfer','monthly-closing']},
];
for(const account of accounts){
 account.pin=Array.from(randomBytes(12),b=>String(b%10)).join('');
 const salt=randomBytes(16).toString('hex'),hash=pbkdf2Sync(account.pin,salt,100000,32,'sha256').toString('hex');
 db.prepare('INSERT INTO factory_users(id,username,display_name,role_title,email,mobile,pin_hash,pin_salt,pin_iterations,is_active,must_change_pin) VALUES(?,?,?,?,?,?,?,?,100000,1,0)').run(account.id,account.username,account.name,account.role,'','',hash,salt);
 for(const view of account.views){
  const actions={
   'stage.admin':views,
   'stage.production':['chat','module','forms','cleanroom-requests','work-orders'],
   'stage.qc':['chat','qc-inspections','nonconformities'],
   'stage.warehouse':['chat','warehouse','inventory-counts','cleanroom-requests','transfer','sterile-dispatch'],
   'stage.viewer':[],
  };
  const writable=actions[account.username].includes(view);
  const canApprove=writable&&account.username!=='stage.production';
  const canEdit=writable&&account.username!=='stage.production';
  db.prepare('INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,1,?,?,?)').run(`STAGE-${account.username}-${view}`,account.role,view,+writable,+canEdit,+canApprove);
 }
}
const warehouseCodes=['WH-ASSEMBLY','WH-FP','WH-PACK','WH-CLEAN','WH-RAW'];
for(const code of warehouseCodes){const exists=db.prepare('SELECT id FROM warehouses WHERE code=?').get(code);if(!exists)db.prepare('INSERT INTO warehouses(id,code,name,keeper_user_id,keeper_name,is_active) VALUES(?,?,?,?,?,1)').run(`STAGE-${code}`,code,`انبار آزمایشی ${code}`,'STAGE-WAREHOUSE','انبار آزمایشی');else db.prepare("UPDATE warehouses SET keeper_user_id='STAGE-WAREHOUSE',keeper_name='انبار آزمایشی',is_active=1 WHERE id=?").run(exists.id);}
const assembly=db.prepare("SELECT id FROM warehouses WHERE code='WH-ASSEMBLY'").get().id;
for(const userId of ['STAGE-WAREHOUSE','STAGE-VIEWER'])for(const warehouse of db.prepare('SELECT id FROM warehouses').all())db.prepare('INSERT OR REPLACE INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,1,?,?,?)').run(`${userId}-${warehouse.id}`,warehouse.id,userId,...Array(3).fill(userId==='STAGE-VIEWER'?0:1));
db.prepare("INSERT INTO personnel(id,personnel_no,full_name,is_active) VALUES('STAGE-PERSON','STAGE-001','اپراتور آزمایشی',1)").run();
let product=db.prepare('SELECT id FROM products WHERE name=?').get(STAPLER_PRODUCT.name);
if(!product){db.prepare('INSERT INTO products(id,code,name,family,variant) VALUES(?,?,?,?,?)').run('STAGE-STP','STAGE-STP',STAPLER_PRODUCT.name,'استپلر','60P');product={id:'STAGE-STP'};}
let bom=db.prepare("SELECT id,revision_no AS revision FROM bom_revisions WHERE product_id=? AND status='active' ORDER BY revision_no DESC LIMIT 1").get(product.id);
if(!bom){db.prepare("INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('STAGE-BOM',?,1,'active')").run(product.id);bom={id:'STAGE-BOM',revision:1};}
const stage=STAPLER_STAGES.find(s=>s.id==='packaging');
for(const [index,input] of stage.inputs.entries()){
 let catalog=db.prepare("SELECT id FROM inventory_catalog WHERE name=? AND base_unit='عدد' AND is_active=1").get(input.name);
 if(!catalog){const code=input.kind==='wip'?STAPLER_WIP_ITEMS.find(([,name])=>name===input.name)[0]:`STAGE-PACK-${index}`;db.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES(?,?,?,'عدد',1)").run(`STAGE-CAT-${index}`,code,input.name);catalog={id:`STAGE-CAT-${index}`};}
 db.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES(?,?,?,?,'عدد',1000,'STAGE-LOT')").run(`STAGE-STOCK-${index}`,assembly,catalog.id,input.name);
 if(!Number.isFinite(input.quantity))throw Error('Missing approved coefficient: '+input.name);
 if(!db.prepare('SELECT id FROM bom_lines WHERE bom_revision_id=? AND item_name=?').get(bom.id,input.name))db.prepare("INSERT INTO bom_lines(id,bom_revision_id,section,item_name,quantity,unit,catalog_item_id) VALUES(?,?,'بسته بندی',?,?,'عدد',?)").run(`STAGE-BOM-${index}`,bom.id,input.name,String(input.quantity),catalog.id);
}
if(!db.prepare('SELECT id FROM inventory_catalog WHERE name=?').get(STAPLER_PRODUCT.name))db.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('STAGE-FINAL-CAT',?,?,'عدد',1)").run(STAPLER_PRODUCT.inventoryCode,STAPLER_PRODUCT.name);
db.exec("INSERT OR IGNORE INTO work_shifts(id,code,name,start_time,end_time,is_active) VALUES('STAGE-SHIFT','STAGE-1','شیفت آزمایشی','07:00','17:00',1)");
db.prepare("INSERT INTO production_plans(id,plan_code,plan_month,product_name,target_count,start_date,due_date,status,created_by_user_id,created_by_name) VALUES('STAGE-PLAN','STAGE-PLAN','شهریور 1405',?,100,'1405/06/01','1405/06/31','active','STAGE-ADMIN','مدیر آزمایشی')").run(STAPLER_PRODUCT.name);
db.prepare("INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,status,created_by_user_id,created_by_name) VALUES('STAGE-ORDER','STAGE-ORDER','STAGE-PLAN','STAGE-PLAN',?,?,?,'1405/06/20',100,'تولید آزمایشی','released','STAGE-ADMIN','مدیر آزمایشی')").run(STAPLER_PRODUCT.name,bom.id,bom.revision);
db.exec("UPDATE production_plans SET lot_number='STAGE-LOT' WHERE id='STAGE-PLAN'");
db.exec("UPDATE production_orders SET lot_number='STAGE-LOT' WHERE id='STAGE-ORDER'");
if(db.prepare('PRAGMA foreign_key_check').all().length)throw Error('Staging seed has broken foreign keys');
// Export the fully migrated initial database, with triggers created after data.
const objects=db.prepare("SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
const quote=v=>v==null?'NULL':typeof v==='number'?String(v):"'"+String(v).replaceAll("'","''")+"'";
const sql=['PRAGMA defer_foreign_keys=ON;'];
for(const table of objects.filter(o=>o.type==='table'))sql.push(table.sql+';');
for(const table of objects.filter(o=>o.type==='table')){
 const columns=db.prepare(`PRAGMA table_info("${table.name}")`).all().map(c=>c.name);
 for(const row of db.prepare(`SELECT * FROM "${table.name}"`).all())sql.push(`INSERT INTO "${table.name}" (${columns.map(c=>'"'+c+'"').join(',')}) VALUES (${columns.map(c=>quote(row[c])).join(',')});`);
}
for(const object of objects.filter(o=>o.type!=='table'))sql.push(object.sql+';');
if(!checkOnly) {
fs.writeFileSync(path.join(output,'initial.sql'),sql.join('\n')+'\n');
fs.writeFileSync(credentialsFile,JSON.stringify(accounts.map(({username,pin,name})=>({username,pin,name})),null,2));
fs.writeFileSync(path.join(output,'manifest.json'),JSON.stringify({environment:'staging',databaseId:config.d1_databases[0].database_id,migrations,schemaCompletions,seed:'repository definitions plus explicit STAGE test data; no production export',sqlSha256:createHash('sha256').update(sql.join('\n')+'\n').digest('hex'),accounts:accounts.map(a=>a.username)},null,2));
console.log(`Prepared ${migrations.length} migrations and ${accounts.length} staging accounts. Secrets saved only in ignored output/staging.`);
} else console.log(`Validated fresh staging bootstrap: ${migrations.length} migrations, ${schemaCompletions.length} legacy columns, no output or credentials rewritten.`);
console.log(JSON.stringify({tables:objects.filter(o=>o.type==='table').length,records:db.prepare('SELECT COUNT(*) n FROM module_records').get().n,appUsers:db.prepare('SELECT COUNT(*) n FROM factory_users WHERE is_active=1').get().n}));
db.close();
