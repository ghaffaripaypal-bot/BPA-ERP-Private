import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";
import test from "node:test";
import {mainAccessViews, permissionAllows} from '../app/lib/access-policy.mjs';
import { STAPLER_STAGES, STAPLER_WIP_ITEMS } from '../app/lib/stapler-pilot.mjs';
import {importAssemblyFlow} from '../app/lib/assembly-flow.mjs';
import {encodeModuleDetails,decodeModuleDetails} from '../app/lib/module-context.mjs';
import {applyLegacyModuleColumns} from './helpers/module-runtime-columns.mjs';

const root = new URL("../", import.meta.url);
const url = source => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
let database;
let allowed = true;
let beforeModuleBatch = null;
let beforeCleanroomBatch = null;
let beforeDefinitionBatch = null;
let beforeQcInspectionBatch = null;
let executedSql = [];
let denyApprove = false;
let denyInjectionEdit = false;
const user = { id: "TEST-USER", displayName: "Test only", roleTitle: "سرپرست تولید QC" };
function d1() {
  return {
    prepare(sql) {
      // Reproduce the deployed D1 compound SELECT ceiling for the LOT query.
      if (sql.includes("as lastDate") && (sql.match(/UNION ALL/g) || []).length > 2) {
        throw new Error("too many terms in compound SELECT");
      }
      let args = [];
      return {
        sql,
        bind(...values) { if (values.length > 100) throw new Error("D1_TOO_MANY_PARAMETERS"); args = values; return this; },
        async all() { return { results: database.prepare(sql).all(...args) }; },
        async first() { return database.prepare(sql).get(...args) || null; },
        async run() { executedSql.push(sql); const result = database.prepare(sql).run(...args); return { success: true, meta: { changes: result.changes } }; },
      };
    },
    async batch(statements) {
      if (beforeModuleBatch && statements.some(statement => statement.sql.includes("INSERT INTO module_records"))) { const hook = beforeModuleBatch; beforeModuleBatch = null; hook(); }
      if (beforeDefinitionBatch && statements.some(statement => statement.sql.includes("INSERT INTO qc_definition_requests"))) { const hook = beforeDefinitionBatch; beforeDefinitionBatch = null; await hook(); }
      if (beforeQcInspectionBatch && statements.some(statement => statement.sql.includes("INSERT INTO qc_inspections"))) { const hook = beforeQcInspectionBatch; beforeQcInspectionBatch = null; await hook(); }
      if (beforeCleanroomBatch && statements.some(statement => /CLEANROOM_DELIVERY_CONFLICT|BPA_CLEANROOM_DELIVERY_STATE|BPA_CLEANROOM_REQUEST_STATE/.test(statement.sql))) { const hook = beforeCleanroomBatch; beforeCleanroomBatch = null; hook(); }
      database.exec("BEGIN");
      try { const results = []; for (const statement of statements) results.push(await statement.run()); database.exec("COMMIT"); return results; }
      catch (error) { database.exec("ROLLBACK"); throw error; }
    },
  };
}
// Test-only DI for transpiled route modules. No production URLs or credentials.
globalThis.__erpRegression = { d1, user, permission(actor,view,action='view') { if (!allowed || (denyApprove && action === "approve") || (denyInjectionEdit && action === "edit") || !permissionAllows(actor,view,action)) throw new Error("ROLE_PERMISSION_DENIED"); } };
const authUrl = url(`export const requireSessionUser = async () => globalThis.__erpRegression.user;
export const requireRolePermission = async (user, view, action) => globalThis.__erpRegression.permission(user,view,action);
export const hasRolePermission = async (user,view,action) => { try { globalThis.__erpRegression.permission(user,view,action); return true; } catch { return false; } };
export const roleAllowsWorkflow = () => true;
export const canViewManagementReports = () => false;
export const isProductionManager = () => false;
export const isProductionPlanner = () => false;`);
async function route(name) {
  let source = await readFile(new URL(`app/api/${name}/route.ts`, root), "utf8");
  source = source.replaceAll('"../../../db"', JSON.stringify(url("export const getD1 = () => globalThis.__erpRegression.d1();")))
    .replaceAll('"../../../db/runtime-schema"', JSON.stringify(url("export const getRuntimeD1 = () => globalThis.__erpRegression.d1();export {RUNTIME_SCHEMA_MISSING,runtimeSchemaErrorMessage} from "+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+";")))
    .replaceAll('"../../../db/qc-definitions"', JSON.stringify(url(compile((await readFile(new URL("db/qc-definitions.ts", root), "utf8")).replace(/"\.\.\/(app\/lib\/[^"]+\.mjs)"/g,(_,relative)=>JSON.stringify(new URL(relative,root).href)).replace('import sourceTemplates from "../app/data/qc-source-templates.json";',`const sourceTemplates = ${await readFile(new URL('app/data/qc-source-templates.json',root),'utf8')};`)))))
    .replaceAll('"../../../db/auth"' , JSON.stringify(authUrl))
    .replaceAll('"cloudflare:workers"', JSON.stringify(url("export const env = {};")))
    .replaceAll('"../../../db/audit"', JSON.stringify(url("export const writeAudit = async () => {};export {prepareAudit} from "+JSON.stringify(new URL("tests/helpers/prepared-audit.mjs",root).href)+";")))
    .replaceAll('"../../data/factory-source-data"', JSON.stringify(url(compile(await readFile(new URL("app/data/factory-source-data.ts", root), "utf8")))));
  const accessSource=(await readFile(new URL("db/warehouse-access.ts",root),"utf8"))
    .replace('"../app/lib/cleanroom-custody.mjs"',JSON.stringify(new URL("app/lib/cleanroom-custody.mjs",root).href))
    .replace('"./auth"',JSON.stringify(authUrl));
  source=source.replaceAll('"../../../db/warehouse-access"',JSON.stringify(url(compile(accessSource))));
  source = source.replace(/["'](\.\.\/\.\.\/lib\/[^"']+\.mjs)["']/g, (_, rel) => JSON.stringify(new URL(rel, new URL(`app/api/${name}/route.ts`, root)).href));
  source = source.replaceAll('"../../../db/personnel-source.mjs"', JSON.stringify(new URL('db/personnel-source.mjs', root).href));
  source = source.replaceAll('"../../../db/purchase-review-reminders.mjs"', JSON.stringify(new URL('db/purchase-review-reminders.mjs', root).href));
  source=source.replaceAll('"../../../db/purchase-stage-reminders.mjs"',JSON.stringify(new URL('db/purchase-stage-reminders.mjs',root).href)).replaceAll('"../../../db/purchase-stage-reminders"',JSON.stringify(url('export const currentPurchaseStageReminderForUser=async()=>false;')));
  if (name === "qc-inspections") source = source.replace('import incomingSeedData from "./incoming-seeds.generated.json";', `const incomingSeedData = ${await readFile(new URL("app/api/qc-inspections/incoming-seeds.generated.json", root), "utf8")};`);
  if (name === "qc-product-reports") source = source.replace('import sources from "../../data/qc-source-templates.json";', `const sources = ${await readFile(new URL("app/data/qc-source-templates.json",root),"utf8")};`);
  return import(url(compile(source)));
}
async function setup() {
  database = new DatabaseSync(":memory:");
  allowed = true; denyApprove = false; executedSql = [];
  user.permissions=[...mainAccessViews,'warehouse:out','warehouse:injection'].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:1,canApprove:1,canDelete:1,canExport:1,canPrint:1}));
  for (const file of (await readdir(new URL("drizzle/", root))).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort()) database.exec(await readFile(new URL(`drizzle/${file}`, root), "utf8"));
  database.prepare("INSERT INTO products (id,code,name,family,variant) VALUES (?,?,?,?,?)").run("P-CLIP", "TEST-CLIP", "هموکلیپس Large", "هموکلیپس", "Large");
  database.prepare("INSERT INTO bom_revisions (id,product_id,revision_no,status) VALUES (?,?,1,'active')").run("B-CLIP", "P-CLIP");
  for (const [id, section, name] of [["L-1", "ماژول مونتاژ Large", "کارتریج Large"], ["L-2", "ماژول چسب Large", "ماژول مونتاژ Large"], ["L-3", "ماژول چسب Large", "چسب"]]) {
    database.prepare("INSERT INTO bom_lines (id,bom_revision_id,section,item_name,quantity,unit) VALUES (?, 'B-CLIP',?,?, '1','عدد')").run(id, section, name);
  }
}
// Explicit owner-confirmed master fixture; never derived from a job title.
function seedCleanroomCustody() {
  database.exec("INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title,is_active) VALUES('usr-vahedi','test-vahedi-custody','واحدی','برنامه‌ریزی',1)");
  database.exec("UPDATE warehouses SET keeper_user_id='usr-vahedi',keeper_name='واحدی' WHERE code='WH-CLEAN'");
}
async function seedClipOperationalFlow() {
  database.exec("INSERT INTO warehouses(id,code,name) VALUES('CLIP-W','WH-ASSEMBLY','مونتاژ آزمایشی');INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CLIP-C','TEST-CLIP-C','کارتریج Large','عدد'),('CLIP-G','TEST-CLIP-G','چسب','عدد')");
  const rows=['ماژول مونتاژ Large','چسب'];
  const recipes=[['ماژول مونتاژ Large','کارتریج Large'],['ماژول چسب Large','ماژول مونتاژ Large'],['ماژول چسب Large','چسب']];
  await importAssemblyFlow(d1(),{cutoff:'1405/07/29',reason:'دادهٔ مصنوعی آزمون مسیر عملیاتی',rows:rows.map(name=>({family:'clips',name,quantity:2000})),codeMap:{'clips:کارتریج Large':'TEST-CLIP-C','clips:چسب':'TEST-CLIP-G'},recipes:recipes.map(([parent,component])=>({family:'clips',parent,component,quantity:1,sourceRow:1}))},{id:'usr-milad-zamani',displayName:'Test only'});
}
const payload = () => ({
  operatorName: "Test only", productName: "هموکلیپس Large", moduleName: "ماژول چسب Large",
  totalCount: 10, healthyCount: 9, repairPendingCount: 1, returnedCount: 2, startTime: "08:00", endTime: "09:00",
  previousModuleReturnDetails: [{ part: "کارتریج Large", count: 2, reason: "شکستگی", detail: "لبه" }],
  wasteRows: [{ part: "چسب", count: 1, reason: "آلودگی", detail: "" }],
});
const post = (handler, payload) => handler.POST(new Request("http://test.invalid/api", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": payload.requestKey || crypto.randomUUID() }, body: JSON.stringify({ ...(String(payload.action).includes("template") ? { requestId: crypto.randomUUID() } : {}), ...payload }) }));

test('deburring API stores editable part details and audit without producing stock',async()=>{
 await setup();try{
  const api=await route('module-records'),base={operatorName:'Test only',workDate:'1405/07/30',activityType:'support',activityName:'پلیسه‌گیری',startTime:'08:00',endTime:'09:00',supportWork:{partName:'آپرکپ',quantity:25,size:'10',productName:'تروکار 10'}};
  const response=await post(api,base);assert.equal(response.status,201,await response.clone().text());const id=(await response.json()).record.id;
  const read=()=>JSON.parse(database.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(id).details_json).supportWork;
  assert.deepEqual(read(),base.supportWork);assert.equal(database.prepare('SELECT total_count n FROM module_records WHERE id=?').get(id).n,0);
  const edited=await post(api,{...base,action:'update',id,expectedRevision:0,reason:'اصلاح تعداد و سایز فعالیت جانبی',totalCount:0,healthyCount:0,repairPendingCount:0,repairedCount:0,washingCount:0,downtimeMinutes:0,supportWork:{...base.supportWork,quantity:30,size:'12'}});
  assert.equal(edited.status,200,await edited.clone().text());assert.equal(read().quantity,30);assert.equal(read().size,'12');
  const history=database.prepare('SELECT before_data,after_data FROM production_record_revisions WHERE source_id=?').get(id);
  assert.equal(JSON.parse(JSON.parse(history.before_data).operationDetails).supportWork.quantity,25);
  assert.equal(JSON.parse(JSON.parse(history.after_data).operationDetails).supportWork.quantity,30);
  assert.equal(database.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
  assert.equal((await post(api,{...base,supportWork:undefined})).status,400);
 }finally{database.close();}
});

test('clip module API supports independent preproduction and compensates extra packaging waste edits',async()=>{
 await setup();try{
  database.exec("INSERT INTO warehouses(id,code,name) VALUES('A','WH-ASSEMBLY','مونتاژ');INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('RAW','EC006','کارتریج کلیپس لارج','عدد'),('BL','EC011','بلیستر لارج','عدد'),('TY','EC016','تایوک چاپدار لارج','عدد'),('GR','EC015','تایوک گرید پیپر','عدد')");
  const pairs=[['کارتریج کلیپس لارج',20,'EC006'],['بلیستر لارج',9,'EC011'],['تایوک چاپدار لارج',8,'EC016'],['تایوک گرید پیپر',7,'EC015']];
  await importAssemblyFlow(d1(),{cutoff:'1405/07/29',reason:'فقط دادهٔ آزمون مستقل ضایعات',rows:pairs.map(([name,quantity])=>({family:'clips',name,quantity})),codeMap:Object.fromEntries(pairs.map(([n,,c])=>['clips:'+n,c])),recipes:[['ماژول مونتاژ لارج','کارتریج کلیپس لارج'],['بسته بندی لارج','ماژول مونتاژ لارج'],['بسته بندی لارج','بلیستر لارج'],['بسته بندی لارج','تایوک چاپدار لارج'],['بسته بندی لارج گرید پیپر','تایوک گرید پیپر']].map(([parent,component])=>({family:'clips',parent,component,quantity:1,sourceRow:1}))},{id:'usr-milad-zamani',displayName:'مدیر'});
  const api=await route('module-records'),waste=count=>[{part:'تایوک گرید پیپر',count,reason:'پارگی',detail:''}],base={operatorName:'Test only',workDate:'1405/07/30',productName:'هموکلیپس Large',moduleName:'ماژول مونتاژ لارج',totalCount:2,healthyCount:2,repairPendingCount:0,repairedCount:0,washingCount:0,downtimeMinutes:0,startTime:'08:00',endTime:'09:00',wasteRows:waste(2)};
  const quantity=id=>database.prepare('SELECT COALESCE(SUM(current_qty),0) n FROM inventory_items WHERE catalog_item_id=?').get(id).n;
  assert.equal(database.prepare('SELECT COUNT(*) n FROM production_orders').get().n,0);
  const created=await post(api,base);assert.equal(created.status,201,await created.clone().text());const id=(await created.json()).record.id;
  assert.equal(quantity('RAW'),18);assert.equal(quantity('GR'),5);assert.equal(database.prepare('SELECT work_order FROM module_records WHERE id=?').get(id).work_order,'');
  const edit={...base,action:'update',id,expectedRevision:0,reason:'اصلاح ضایعات واقعی کلیپس',wasteRows:waste(3)};
  const changed=await post(api,edit);assert.equal(changed.status,200,await changed.clone().text());assert.equal(quantity('RAW'),18);assert.equal(quantity('GR'),4);
  const failed=await post(api,{...edit,expectedRevision:1,wasteRows:waste(20)});assert.notEqual(failed.status,200);assert.equal(quantity('GR'),4);assert.equal(database.prepare('SELECT COUNT(*) n FROM production_record_revisions WHERE source_id=?').get(id).n,1);
  for(const initial of [0,1]){
   const qc=await post(api,{...base,moduleName:'QC کلیپس',wasteRows:initial?waste(initial):[]});assert.equal(qc.status,201,await qc.clone().text());const qid=(await qc.json()).record.id,prior=quantity('GR');
   const updated=await post(api,{...base,action:'update',moduleName:'QC کلیپس',id:qid,expectedRevision:0,reason:'اصلاح ضایعات ثبت کنترل کلیپس',wasteRows:waste(2)});
   assert.equal(updated.status,200,await updated.clone().text());assert.equal(quantity('GR'),prior+initial-2);
   assert.equal(database.prepare("SELECT COUNT(*) n FROM inventory_items WHERE id='ASMOUT-'||?").get(qid).n,0);
  }
  const invalidRouteState=()=>Object.fromEntries(['module_records','inventory_items','inventory_movements','production_record_revisions'].map(table=>[table,database.prepare(`SELECT * FROM ${table} ORDER BY id`).all()]));
  const beforeInvalidRoute=invalidRouteState();
  const invalidRoute=await post(api,{...base,moduleName:'چاپ قطعات',wasteRows:[]});
  assert.equal(invalidRoute.status,422);assert.equal((await invalidRoute.json()).code,'MODULE_OPERATIONAL_ROUTE_REQUIRED');
  assert.deepEqual(invalidRouteState(),beforeInvalidRoute);
  const legacy=await post(api,{...base,moduleName:'QC کلیپس',wasteRows:[]});assert.equal(legacy.status,201);const legacyId=(await legacy.json()).record.id;
  database.prepare("UPDATE record_operation_details SET details_json=json_remove(details_json,'$.assemblyFlowWasteVersion') WHERE record_id=?").run(legacyId);
  const prior=quantity('GR'),legacyChange=await post(api,{...edit,id:legacyId,moduleName:'QC کلیپس',wasteRows:waste(1)});
  assert.equal(legacyChange.status,409,await legacyChange.clone().text());assert.equal(quantity('GR'),prior);
  assert.equal(database.prepare('SELECT scrap_count n FROM module_records WHERE id=?').get(legacyId).n,0);
 }finally{database.close();}
});

test('injection approval is account-scoped, ordered, audited and hidden from executors until approved',async()=>{
  await setup();const savedUser={...user};
  try {
    database.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-vahedi','test-vahedi','واحدی','انبار کلین‌روم'),('usr-yazdan','test-yazdan','یزدان','سرپرست تولید')");
    database.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-arefnia','arefnia','آقای عارف‌نیا','اپراتور تزریق'),('OTHER','test-other','امیرمهدی عارف نیا','اپراتور تزریق')");
    const api=await route('injection-weekly-plans');
    const input={weekLabel:'1405/06/20',productName:'Test part',partName:'Test part',machineCode:'M',moldCode:'D',startDate:'1405/06/20',endDate:'1405/06/21',targetCount:100};
    Object.assign(user,{id:'usr-vahedi',displayName:'واحدی',roleTitle:'انبار کلین‌روم'});const savedVahedi={...user};
    for(const targetCount of [1.5,-1,0,'abc',null])assert.equal((await post(api,{...input,targetCount})).status,400);
    const created=await post(api,input);assert.equal(created.status,201,await created.clone().text());
    const id=(await created.json()).plans[0].id;
    assert.equal(database.prepare('SELECT status FROM injection_weekly_plans').get().status,'pending_approval');
    assert.equal(database.prepare("SELECT user_id FROM user_notifications WHERE dedupe_key LIKE 'injection:submit:%'").get().user_id,'usr-yazdan');
    Object.assign(user,{id:'usr-arefnia',displayName:'محمد عارف نیا',roleTitle:'اپراتور تزریق'});
    assert.equal((await(await api.GET(new Request('http://test.invalid'))).json()).plans.length,0);
    assert.equal((await post(api,{id,action:'start'})).status,409);
    assert.equal((await post(api,{id,action:'approve'})).status,403);
    Object.assign(user,{id:'usr-yazdan',displayName:'یزدان',roleTitle:'سرپرست تولید'});
    assert.equal((await(await api.GET(new Request('http://test.invalid'))).json()).plans.length,1);
    assert.equal((await post(api,{id,action:'approve'})).status,200);
    assert.deepEqual(database.prepare("SELECT user_id FROM user_notifications WHERE dedupe_key LIKE 'injection:approve:%' ORDER BY user_id").all().map(r=>r.user_id),['usr-arefnia','usr-vahedi']);
    assert.equal((await post(api,{id,action:'approve'})).status,409);
    Object.assign(user,savedVahedi);
    const snapshot=()=>Object.fromEntries(['injection_weekly_plans','user_notifications','audit_events'].map(table=>[table,database.prepare(`SELECT * FROM ${table} ORDER BY id`).all()]));
    const beforeDenied=snapshot();denyInjectionEdit=true;let denied;
    try{denied=await post(api,{...input,id,action:'update',editComment:'test'});}finally{denyInjectionEdit=false;}
    assert.equal(denied.status,403);assert.deepEqual(snapshot(),beforeDenied);
    Object.assign(user,{id:'OTHER',displayName:'امیرمهدی عارف نیا',roleTitle:'اپراتور تزریق'});
    assert.equal((await post(api,{id,action:'start'})).status,403);
    Object.assign(user,{id:'usr-arefnia',displayName:'محمد عارف نیا'});
    assert.equal((await(await api.GET(new Request('http://test.invalid'))).json()).plans.length,1);
    assert.equal((await post(api,{id,action:'complete'})).status,409);
    assert.equal((await post(api,{id,action:'start'})).status,200);
    assert.equal((await post(api,{id,action:'complete'})).status,200);
    assert.equal(database.prepare('SELECT status FROM injection_weekly_plans').get().status,'completed');
    assert.deepEqual(database.prepare("SELECT action FROM audit_events WHERE entity_id=?").all(id).map(r=>r.action).sort(),["create","approve","start","complete"].sort());
    allowed=false;assert.equal((await api.GET(new Request('http://test.invalid'))).status,403);
  } finally {Object.assign(user,savedUser);allowed=true;denyInjectionEdit=false;database.close();}
});

test('injection plan pages include older rows without duplicates and apply status scope before pagination',async()=>{
  await setup(); const savedUser={...user};
  try {
    const insert=database.prepare(`INSERT INTO injection_weekly_plans
      (id,week_label,product_name,target_count,status,announced_by_user_id,announced_by_name,created_at)
      VALUES (?,'1405/07/03','قطعه آزمایشی',1,?,'TEST','Test',?)`);
    for(let i=0;i<260;i++) insert.run(`IWP-${String(i).padStart(3,'0')}`,i%3===0?'pending_approval':'approved',i<210?'2026-09-25 10:00:00':'2026-09-24 10:00:00');
    database.prepare("INSERT INTO injection_plan_successions(old_program_id,new_program_id,created_by_user_id,created_by_name) VALUES('IWP-001','IWP-220','TEST','Test')").run();
    database.prepare("INSERT INTO injection_plan_successions(old_program_id,new_program_id,created_by_user_id,created_by_name) VALUES('IWP-160','IWP-159','TEST','Test')").run();
    const api=await route('injection-weekly-plans');
    Object.assign(user,{id:'usr-yazdan',roleTitle:'سرپرست تولید'});
    const all=[];let cursor=null;
    do {
      const params=new URLSearchParams({pageSize:'100'});if(cursor)params.set('cursor',cursor);
      const response=await api.GET(new Request(`http://test.invalid/api/injection-weekly-plans?${params}`));
      assert.equal(response.status,200,await response.clone().text());
      const page=await response.json();all.push(...page.plans);cursor=page.nextCursor;
    }while(cursor);
    assert.equal(all.length,260);assert.equal(new Set(all.map(row=>row.id)).size,260);
    assert.equal(all.at(-1).id,'IWP-210');
    assert.equal(all.find(row=>row.id==='IWP-001').nextProgramId,'IWP-220');
    assert.equal(all.find(row=>row.id==='IWP-220').previousProgramId,'IWP-001');
    assert.equal(all.find(row=>row.id==='IWP-160').nextProgramId,'IWP-159');
    assert.equal(all.find(row=>row.id==='IWP-159').previousProgramId,'IWP-160');
    const wide=await api.GET(new Request('http://test.invalid/api/injection-weekly-plans?pageSize=200'));
    assert.equal(wide.status,200,await wide.clone().text());assert.equal((await wide.json()).plans.length,200);
    assert.equal((await api.GET(new Request('http://test.invalid/api/injection-weekly-plans?cursor=bad'))).status,400);
    database.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-arefnia','arefnia','آقای عارف‌نیا','اپراتور تزریق')");
    Object.assign(user,{id:'usr-arefnia',displayName:'محمد عارف نیا',roleTitle:'اپراتور تزریق'});
    const scoped=[];cursor=null;
    do {
      const params=new URLSearchParams({pageSize:'100'});if(cursor)params.set('cursor',cursor);
      const page=await (await api.GET(new Request(`http://test.invalid/api/injection-weekly-plans?${params}`))).json();
      scoped.push(...page.plans);cursor=page.nextCursor;
    }while(cursor);
    assert.equal(scoped.length,173);
    assert.ok(scoped.every(row=>row.status==='approved'));
  }finally{Object.assign(user,savedUser);database.close();}
});

test('daily output saves against the selected order without hidden CR consumption and updates separate PPC measures',async()=>{
  await setup();
  try {
    database.exec(`INSERT INTO warehouses(id,code,name,warehouse_type) VALUES('CR','WH-CLEAN','CR','cleanroom'),('PACK','WH-PACK','Pack','packaging'),('ASM','WH-ASSEMBLY','Assembly','assembly');
      INSERT INTO work_shifts(id,code,name,start_time,end_time) VALUES('S','S','Test','08:00','16:00');
      INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name)
      VALUES('A','WO-A','PLAN-A','PLAN-A','هموکلیپس Large','B-CLIP',1,'1405/06/20',100,'Test','TEST','Test'),('B','WO-B','PLAN-B','PLAN-B','هموکلیپس Large','B-CLIP',1,'1405/06/20',100,'Test','TEST','Test');
      INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('GLUE','CR','چسب','عدد',200,'TEST-GLUE');`);
    seedCleanroomCustody();
    const cr=await route('cleanroom-material-requests');
    const response=await post(cr,{action:'create',productId:'P-CLIP',productionOrderId:'B',neededDate:'1405/06/20',lines:[{inventoryItemId:'GLUE'}]});
    assert.equal(response.status,200,await response.clone().text());const request=(await response.json()).requests[0];
    const original=user.roleTitle,originalId=user.id;user.id='usr-vahedi';user.roleTitle='برنامه‌ریزی';
    try{assert.equal((await post(cr,{action:'deliver',requestId:request.id,deliveryDate:'1405/06/20',fulfillments:[{lineId:request.lines[0].id,inventoryItemId:'GLUE',quantity:5}]})).status,200);}finally{user.roleTitle=original;user.id=originalId;}
    const wf=await route('workflow-records');
    const input={formType:'production',productionOrderId:'B',planId:'PLAN-B',planCode:'PLAN-B',productName:'هموکلیپس Large',bomRevisionId:'B-CLIP',bomRevisionNo:1,workDate:'1405/06/20',shift:'S',totalCount:10,acceptedCount:10,repairedCount:0,scrapCount:0,rejectedCount:0,outputWarehouseId:'PACK',outputItemName:'هموکلیپس Large',outputLotNumber:'LOT-B'};
    const legacy=await post(wf,{...input,cleanroomRequestId:request.id});assert.equal(legacy.status,400);assert.match((await legacy.json()).error,/کافی نیست/);
    for(const totalCount of [1.2,-2,0,'abc','',null,true])assert.equal((await post(wf,{...input,totalCount,acceptedCount:totalCount})).status,400);
    const saved=await post(wf,input);assert.equal(saved.status,201,await saved.clone().text());
    const record=database.prepare('SELECT * FROM workflow_records').get();assert.equal(record.work_order_code,'WO-B');assert.equal(record.cleanroom_request_id,'');assert.equal(record.total_count,10);
    assert.equal(database.prepare('SELECT COUNT(*) n FROM assembly_consumptions').get().n,0);
    const progress=await route('production-progress');const result=await progress.GET(new Request('http://test.invalid'));assert.equal(result.status,200,await result.clone().text());
    const data=await result.json(),a=data.orders.find(o=>o.id==='A'),b=data.orders.find(o=>o.id==='B');
    assert.equal(a.producedQty,0);assert.equal(b.producedQty,10);assert.equal(b.productionPercent,10);assert.equal(b.remainingQty,90);
    const supply=b.components.find(c=>c.bomLineId==='L-3');assert.equal(supply.suppliedQty,5);assert.equal(supply.requiredQty,100);assert.equal(supply.supplyPercent,5);
    assert.equal(database.prepare('SELECT quantity FROM quality_releases').get().quantity,10);
    const reopened=await(await wf.GET(new Request('http://test.invalid'))).json();assert.equal(reopened.records[0].totalCount,10);
    allowed=false;assert.equal((await progress.GET(new Request('http://test.invalid'))).status,403);
  } finally{allowed=true;database.close();}
});

test('QC and monthly report require their own explicit scope and action without writes',async()=>{
  await setup();const previous={...user};
  try{
    user.roleTitle='مسئول QC';
    const qc=await route('qc-inspections');
    const monthly=await route('monthly-closing');
    const changes=()=>database.prepare('SELECT total_changes() AS n').get().n;
    user.permissions=[];
    let before=changes();
    assert.equal((await qc.GET(new Request('http://test.invalid'))).status,403,'QC view grant is required');
    assert.equal((await post(qc,{action:'inspect-entity'})).status,403,'QC view grant is required for recording');
    assert.equal(changes(),before);
    user.permissions=[{viewId:'qc-inspections',canView:0,canRecord:1}];
    before=changes();
    assert.equal((await post(qc,{action:'inspect-entity'})).status,403,'record without QC view must be denied');
    assert.equal(changes(),before);
    user.permissions=[{viewId:'qc-inspections',canView:1,canRecord:0}];
    before=changes();
    assert.equal((await post(qc,{action:'inspect-entity'})).status,403,'QC record grant is required');
    assert.equal(changes(),before);
    user.permissions=[{viewId:'plan',canView:1},{viewId:'plan:monthly',canView:1}];
    before=changes();
    assert.equal((await monthly.GET(new Request('http://test.invalid?month=1405%2F06'))).status,403,'monthly closing view grant is required separately');
    assert.equal(changes(),before);
  }finally{Object.assign(user,previous);database.close();}
});

test('QC Excel import is a candidate; entity inspection persists independent visit results and authoritative masters', async()=>{
  await setup();
  const priorRole = user.roleTitle;
  try {
    database.exec(`INSERT INTO warehouses(id,code,name) VALUES('QC-W','WH-CLEAN','Test');
      INSERT INTO inventory_catalog(id,code,name) VALUES('QC-C','ES013','اسلایدر استپلر');
      INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,lot_number,current_qty) VALUES('QC-S','QC-W','QC-C','اسلایدر استپلر','TEST-LOT',100);
      INSERT INTO personnel(id,personnel_no,full_name,job_title) VALUES('QC-P','QC-P','Test operator','سایر');
      INSERT INTO master_definitions(id,category,code,name) VALUES('QC-M','machine','M','Test machine'),('QC-D','mold','D','Test mold'),('QC-R','material','R','Test material');`);
    const sources=JSON.parse(await readFile(new URL('app/data/qc-source-templates.json',root),'utf8'));
    const source=sources.find(s=>s.stage==='injection' && s.entityCode==='ES013');
    assert.ok(source);
    const api=await route('qc-inspections');
    const imported=await post(api,{action:'import-source-template',sourceKey:source.key,catalogItemId:'QC-C'});
    assert.equal(imported.status,201,await imported.clone().text());
    const templateId=(await imported.json()).entityId;
    assert.equal((await post(api,{action:'import-source-template',sourceKey:source.key,catalogItemId:'QC-C'})).status,409,'same source must not create a competing template');
    const template=database.prepare('SELECT * FROM qc_templates WHERE id=?').get(templateId);
    assert.equal(template.governance_status,'Candidate');assert.equal(template.erp_ready,0);
    const criteria=database.prepare('SELECT id FROM qc_template_items WHERE template_id=?').all(templateId);
    const input={action:'inspect-entity',stage:'injection',inventoryItemId:'QC-S',sourceMachine:'M',sourceMold:'D',sourceMaterial:'R',
      sourceOperatorPersonnelId:'QC-P',receivedQty:100,rejectedQty:0,productionDate:'1405/06/20',
      stopEvents:[{start:'08:10',end:'08:25',reason:'تنظیم قالب'},{start:'09:10',end:'09:20',reason:'رفع گیر'}],
      visits:[{inspectionDate:'1405/06/20',inspectionTime:'08:00',sampleSize:4},{inspectionDate:'1405/06/20',inspectionTime:'09:00',sampleSize:4}],
      results:[0,1].flatMap(visitNo=>criteria.map(row=>({visitNo,templateItemId:row.id,status:'pass'})))};
    user.roleTitle='فاقد نقش QC';
    assert.equal((await post(api,input)).status,403,'non-QC role cannot inspect');
    user.roleTitle='مسئول QC';
    assert.equal((await post(api,input)).status,400,'draft not usable');
    user.roleTitle=priorRole;
    assert.equal((await post(api,{action:'approve-template',templateId,sourceReference:'TEST ONLY source reviewed'})).status,201);
    user.roleTitle='مسئول QC';
    const saved=await post(api,{...input,templateId:'forged',productName:'forged',lotNumber:'forged'});
    assert.equal(saved.status,201,await saved.clone().text());
    const record=database.prepare('SELECT * FROM qc_inspections').get();
    assert.equal(record.lot_number,'TEST-LOT');assert.equal(record.inventory_item_id,'QC-S');assert.equal(record.source_mold,'D');
    assert.equal(record.sample_size,8);assert.equal(record.received_qty,100);assert.equal(record.batch_counter,'');
    assert.deepEqual(JSON.parse(record.stop_events_json).map(row=>row.duration),[15,10]);
    assert.equal(database.prepare('SELECT COUNT(*) n FROM qc_inspection_results WHERE visit_no IS NOT NULL').get().n,criteria.length*2);
    assert.equal(database.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get('QC-S').current_qty,100);
    const loaded=await(await api.GET(new Request('http://test.invalid?workspace=1'))).json();
    assert.equal(loaded.inspections[0].results.length,criteria.length*2);assert.equal(loaded.inspections[0].sourceMold,'D');
    for(const bad of [{receivedQty:-1},{receivedQty:1.2},{rejectedQty:0.5},{sampleSize:9},{acceptedQty:9},{catalogItemId:'OTHER'},{sourceMachine:'missing'},{inventoryItemId:'missing'},{results:input.results.slice(1)}])
      assert.equal((await post(api,{...input,...bad})).status,400,JSON.stringify(bad));
    assert.equal(database.prepare('SELECT COUNT(*) n FROM qc_inspections').get().n,1);
    assert.equal((await post(api,{...input,stopEvents:[{start:'10:00',end:'09:00',reason:'اشتباه'}]})).status,400);
    const beforeStock=await post(api,{...input,inventoryItemId:'',catalogItemId:'QC-C',lotNumber:'PRE-STOCK',sampleSize:8,acceptedQty:8});
    assert.equal(beforeStock.status,201,await beforeStock.clone().text());
    const pre=database.prepare("SELECT * FROM qc_inspections WHERE lot_number='PRE-STOCK'").get();
    assert.equal(pre.inventory_item_id,'');assert.equal(pre.accepted_qty,8);
    assert.equal(database.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get('QC-S').current_qty,100);
    assert.throws(()=>database.prepare('UPDATE qc_templates SET catalog_item_id=? WHERE id=?').run('OTHER',templateId),/QC_DEFINITION_LOCKED/);
  } finally { user.roleTitle=priorRole; database.close(); }
});

test('imported QC registers without an operator, stock batch or lot and respects separately entered sample counts',async()=>{
  await setup();
  const priorRole=user.roleTitle;
  try {
    database.exec("INSERT INTO inventory_catalog(id,code,name) VALUES('IMPORTED-PART','ET002','تیغ تروکار سایز 10')");
    database.exec("INSERT INTO warehouses(id,code,name) VALUES('IMP-W','IMP-W','Imported test warehouse'); INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,supplier,current_qty) VALUES('IMP-S','IMP-W','IMPORTED-PART','تیغ تروکار سایز 10','TEST SUPPLIER',1)");
    const sources=JSON.parse(await readFile(new URL('app/data/qc-source-templates.json',root),'utf8'));
    const source=sources.find(row=>row.stage==='imported'&&row.entityCode==='ET002'&&!row.importIssues?.length);
    assert.ok(source);
    const api=await route('qc-inspections');
    const created=await post(api,{action:'import-source-template',sourceKey:source.key,catalogItemId:'IMPORTED-PART'});
    assert.equal(created.status,201,await created.clone().text());
    const templateId=(await created.json()).entityId;
    assert.equal((await post(api,{action:'approve-template',templateId,sourceReference:'TEST ONLY source reviewed'})).status,201);
    user.roleTitle='مسئول QC';
    const criteria=database.prepare('SELECT id FROM qc_template_items WHERE template_id=?').all(templateId);
    const base={action:'inspect-entity',stage:'imported',catalogItemId:'IMPORTED-PART',supplierName:'TEST SUPPLIER',receivedQty:100,
      productionDate:'1405/06/20',visits:[{inspectionDate:'1405/06/20',inspectionTime:'08:00',sampleSize:8}],
      results:criteria.map(row=>({visitNo:0,templateItemId:row.id,status:'pass'}))};
    const quantitySnapshot=()=>JSON.stringify(['qc_inspections','quality_nonconformities','inventory_items','inventory_movements'].map(table=>database.prepare('SELECT * FROM '+table+' ORDER BY rowid').all())),beforeQuantity=quantitySnapshot();
    for(const receivedQty of [0,-1,false,'',null,'NaN']){const invalid=await post(api,{...base,receivedQty});assert.equal(invalid.status,400,await invalid.clone().text());assert.equal(quantitySnapshot(),beforeQuantity);}
    const saved=await post(api,{...base,sampleSize:8,acceptedQty:6,rejectedQty:2});
    assert.equal(saved.status,201,await saved.clone().text());
    const record=database.prepare('SELECT * FROM qc_inspections').get();
    assert.equal(record.source_operator_personnel_id,'');
    assert.equal(record.inventory_item_id,'');
    assert.equal(record.lot_number,'');
    assert.equal(record.accepted_qty,6);
    assert.equal(record.rejected_qty,2);
    assert.equal(record.supplier_name,'TEST SUPPLIER');
    assert.equal(database.prepare('SELECT source_type FROM quality_nonconformities WHERE inspection_id=?').get(record.id).source_type,'imported');
    assert.equal((await post(api,{...base,sampleSize:8,acceptedQty:9,rejectedQty:0})).status,400);
    assert.equal((await post(api,{...base,supplierName:'FORGED',sampleSize:8,acceptedQty:8,rejectedQty:0})).status,400);
  } finally { user.roleTitle=priorRole; database.close(); }
});

test('ambiguous imported source keeps its own QC identity, then links to catalog without changing history or stock',async()=>{
  await setup();
  const priorRole=user.roleTitle;
  try{
    database.exec("INSERT INTO warehouses(id,code,name) VALUES('SRC-W','SRC-W','Source warehouse'); INSERT INTO inventory_catalog(id,code,name) VALUES('SRC-C','ET004','شفت سایز 5'); INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,supplier,current_qty) VALUES('SRC-I','SRC-W','SRC-C','شفت سایز 5','SOURCE SUPPLIER',11)");
    const sources=JSON.parse(await readFile(new URL('app/data/qc-source-templates.json',root),'utf8'));
    const source=sources.find(row=>row.stage==='imported'&&row.entityCode==='ET004'&&row.importIssues?.length);
    const api=await route('qc-inspections');
    const created=await post(api,{action:'import-source-template',sourceKey:source.key});
    assert.equal(created.status,201,await created.clone().text());
    const templateId=(await created.json()).entityId;
    assert.equal((await post(api,{action:'approve-template',templateId,sourceReference:'TEST ONLY independent source'})).status,201);
    user.roleTitle='مسئول QC';
    const items=database.prepare('SELECT id FROM qc_template_items WHERE template_id=?').all(templateId);
    const payload={action:'inspect-entity',stage:'imported',sourceKey:source.key,supplierName:'SOURCE SUPPLIER',receivedQty:20,productionDate:'1405/06/20',sampleSize:2,acceptedQty:2,rejectedQty:0,visits:[{inspectionDate:'1405/06/20',inspectionTime:'10:00',sampleSize:2}],results:items.map(row=>({visitNo:0,templateItemId:row.id,status:'pass'}))};
    const saved=await post(api,{...payload,invoiceNo:'  00042-A  '});
    assert.equal(saved.status,201,await saved.clone().text());
    assert.equal((await saved.json()).inspections[0].invoiceNo,'00042-A');
    const record=database.prepare('SELECT * FROM qc_inspections').get();
    const history=async()=>await (await api.GET(new Request('http://test.invalid/api/qc-inspections?history=1&stage=imported'))).json();
    assert.equal((await history()).inspections.find(row=>row.id===record.id).invoiceNo,'00042-A');
    assert.equal(record.trace_reference,`qc-source:${source.key}`);assert.equal(record.inventory_item_id,'');
    assert.equal(record.production_date,'1405/06/20');
    assert.equal(database.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get('SRC-I').current_qty,11);
    const laterVisit=await post(api,{...payload,invoiceNo:'00042-A',visits:[{...payload.visits[0],inspectionTime:'11:00'}]});
    assert.equal(laterVisit.status,201,await laterVisit.clone().text());
    const matching=(await history()).inspections.filter(row=>row.invoiceNo==='00042-A');
    assert.deepEqual(matching.map(row=>row.visits[0].inspectionTime).sort(),['10:00','11:00']);
    user.roleTitle=priorRole;
    const linked=await post(api,{action:'link-source-catalog',requestId:crypto.randomUUID(),templateId,catalogItemId:'SRC-C'});
    assert.equal(linked.status,201,await linked.clone().text());
    user.roleTitle='مسئول QC';
    assert.equal(database.prepare('SELECT catalog_item_id FROM qc_source_catalog_links WHERE source_key=?').get(source.key).catalog_item_id,'SRC-C');
    assert.equal(database.prepare('SELECT trace_reference FROM qc_inspections WHERE id=?').get(record.id).trace_reference,record.trace_reference);
    database.exec("INSERT INTO inventory_catalog(id,code,name) VALUES('SRC-OTHER','OTHER','قطعه دیگر'); INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,supplier,current_qty) VALUES('SRC-OTHER-I','SRC-W','SRC-OTHER','قطعه دیگر','OTHER SUPPLIER',5)");
    assert.equal((await post(api,{...payload,supplierName:'OTHER SUPPLIER'})).status,400);
    assert.equal((await post(api,{...payload,invoiceNo:42})).status,400);
    const omitted=await post(api,payload);
    assert.equal(omitted.status,201,await omitted.clone().text());
    const omittedRow=(await omitted.json()).inspections.find(row=>row.invoiceNo==='');
    assert.equal((await history()).inspections.find(row=>row.id===omittedRow.id).invoiceNo,'');
    assert.deepEqual((await history()).inspections.map(row=>row.invoiceNo).sort(),['','00042-A','00042-A']);
    assert.equal(database.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get('SRC-I').current_qty,11);
    assert.equal(database.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
  }finally{user.roleTitle=priorRole;database.close();}
});

test('ET035 QC reclassification from a reviewed version preserves inspections, source and other catalog parts',async()=>{
  await setup();
  const priorRole=user.roleTitle;
  try {
    database.exec(`INSERT INTO inventory_catalog(id,code,name) VALUES ('TEST-NAKHONI','ET035','سیلیکون ناخنی'),('TEST-STAPLER-LOCK','ES008','قفل استپلر');
      INSERT INTO warehouses(id,code,name) VALUES ('QC-W-NEW','WH-TEST-ET035','QC warehouse');
      INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,supplier,current_qty) VALUES ('QC-I-NEW','QC-W-NEW','TEST-NAKHONI','سیلیکون ناخنی','SUPPLIER ET035',11);
      INSERT INTO personnel(id,personnel_no,full_name,job_title) VALUES ('QC-P-NEW','QC-P-NEW','Synthetic injection operator','تزریق');
      INSERT INTO master_definitions(id,category,code,name) VALUES ('QC-M-NEW','machine','M-NEW','Test machine'),('QC-D-NEW','mold','TM11-TEST','Test mold'),('QC-R-NEW','material','R-NEW','Test material');`);
    const api=await route('qc-inspections');
    const call=async(payload,status)=>{
      const response=await post(api,payload);
      assert.equal(response.status,status,await response.clone().text());
      return response.json();
    };
    const review='TEST ONLY FR-QC-01 Rev02 source';
    const code='TEST-NAKHONI';
    const et035=(await call({action:'import-source-template',sourceKey:'d607c7446ad96e2ee14d',catalogItemId:code},201)).entityId;
    await call({action:'approve-template',templateId:et035,sourceReference:review},201);
    const historical=database.prepare('SELECT * FROM qc_templates WHERE id=?').get(et035);
    const criteriaFor=id=>database.prepare('SELECT * FROM qc_template_items WHERE template_id=? ORDER BY sort_order').all(id);
    const resultsFor=id=>criteriaFor(id).map(row=>({visitNo:0,templateItemId:row.id,status:'pass'}));
    const record={action:'inspect-entity',catalogItemId:code,receivedQty:20,sampleSize:2,acceptedQty:2,rejectedQty:0,productionDate:'1405/06/20',
      visits:[{inspectionDate:'1405/06/20',inspectionTime:'08:00',sampleSize:2}],invoiceNo:'00035-A'};
    user.roleTitle='مسئول QC';
    await call({...record,stage:'imported',supplierName:'SUPPLIER ET035',results:resultsFor(et035)},201);
    user.roleTitle=priorRole;
    const clone=async(templateId,name)=>(await call({action:'clone-template',name,templateId},201)).entityId;
    const draftId=await clone(et035,'ET035 injected test');
    const otherDraft=await clone(et035,'ET035 competing draft');
    const unchanged=await clone(et035,'ET035 reverted to imported draft');
    const update=templateId=>({action:'update-template',templateId,name:'ET035 injected test',stage:'injection',sourceType:'injection',
      productPattern:historical.product_pattern,modulePattern:'*',expectedPartStage:'imported'});
    await call({...update(otherDraft),sourceType:'imported'},400);
    await call(update(draftId),201);
    await call(update(draftId),409);
    await call(update(otherDraft),201);
    await call(update(unchanged),201);
    await call({...update(unchanged),stage:'incoming',sourceType:'imported',expectedPartStage:'injection'},201);
    assert.equal(JSON.parse(database.prepare('SELECT layout_json FROM qc_templates WHERE id=?').get(unchanged).layout_json).partStageChange,undefined);
    const draft=database.prepare('SELECT * FROM qc_templates WHERE id=?').get(draftId);
    const fields=items=>items.map(({id,template_id,...value})=>value);
    assert.deepEqual(fields(criteriaFor(draftId)),fields(criteriaFor(et035)));
    assert.deepEqual(JSON.parse(draft.layout_json).source,JSON.parse(historical.layout_json).source);
    assert.equal(draft.governance_status,'Candidate');
    const injection={...record,stage:'injection',lotNumber:'LOT-ET035-TEST',sourceMachine:'M-NEW',sourceMold:'TM11-TEST',sourceMaterial:'R-NEW',
      sourceOperatorPersonnelId:'QC-P-NEW',results:resultsFor(draftId)};
    user.roleTitle='مسئول QC';
    await call(injection,400);
    await call({action:'approve-template',templateId:draftId,sourceReference:review,expectedPartStage:'injection'},403);
    user.roleTitle=priorRole;
    const templatesNow=async()=>await (await api.GET(new Request('http://test.invalid/api/qc-inspections'))).json();
    const approve=async(templateId,expectedPartStage='injection')=>({action:'approve-template',templateId,sourceReference:review,expectedPartStage,
      partStageReview:(await templatesNow()).templates.find(t=>t.id===templateId).partStageReview});
    await call(await approve(draftId,'imported'),409);
    const staleApproval=await approve(draftId);
    const changedCriterion=criteriaFor(draftId)[0];
    beforeDefinitionBatch=()=>{database.prepare('UPDATE qc_template_items SET method_tool=? WHERE id=?').run('Changed during approval',changedCriterion.id);};
    await call(staleApproval,409);
    assert.equal(database.prepare('SELECT governance_status FROM qc_templates WHERE id=?').get(draftId).governance_status,'Candidate');
    database.prepare('UPDATE qc_template_items SET method_tool=? WHERE id=?').run(changedCriterion.method_tool,changedCriterion.id);
    const freshApproval=await approve(draftId);
    user.roleTitle='مسئول QC';
    beforeQcInspectionBatch=async()=>{
      user.roleTitle=priorRole;
      try { await call(freshApproval,201); }
      finally { user.roleTitle='مسئول QC'; }
    };
    const racing=await call({...record,stage:'imported',supplierName:'SUPPLIER ET035',results:resultsFor(et035)},409);
    assert.match(racing.error,/نسخهٔ جاری/);
    user.roleTitle=priorRole;
    await call(await approve(otherDraft),409);
    user.roleTitle='مسئول QC';
    await call(injection,201);
    await call({...record,stage:'imported',supplierName:'SUPPLIER ET035',results:resultsFor(et035)},400);
    const legacy=await call({...record,action:'inspect-incoming',templateId:et035,productName:historical.product_pattern,results:resultsFor(et035)},409);
    assert.match(legacy.error,/نسخهٔ جاری/);
    const history=async stage=>await (await api.GET(new Request('http://test.invalid/api/qc-inspections?history=1&stage='+stage))).json();
    const old=(await history('imported')).inspections.find(row=>row.templateId===et035);
    assert.equal(old.invoiceNo,'00035-A');
    assert.equal(old.results.length,5);
    assert.equal((await history('injection')).inspections.find(row=>row.templateId===draftId).lotNumber,'LOT-ET035-TEST');
    user.roleTitle=priorRole;
    const next=await clone(draftId,'ET035 injection next revision');
    await call(await approve(next),201);
    await call({action:'set-template-active',templateId:draftId,isActive:false},201);
    user.roleTitle='مسئول QC';
    await call({...injection,results:resultsFor(next)},201);
    assert.deepEqual(database.prepare('SELECT * FROM qc_templates WHERE id=?').get(et035),historical);
    assert.equal(database.prepare("SELECT current_qty FROM inventory_items WHERE id='QC-I-NEW'").get().current_qty,11);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM inventory_movements WHERE item_id='QC-I-NEW'").get().n,0);
    assert.equal(database.prepare("SELECT code FROM inventory_catalog WHERE id='TEST-STAPLER-LOCK'").get().code,'ES008');
  } finally {beforeDefinitionBatch=null;beforeQcInspectionBatch=null;user.roleTitle=priorRole;database.close();}
});

test('valid injection source without a warehouse code can create an independent QC candidate',async()=>{
  await setup();
  try{
    const sources=JSON.parse(await readFile(new URL('app/data/qc-source-templates.json',root),'utf8'));
    const source=sources.find(row=>row.stage==='injection'&&row.entityCode==='ES060'&&!row.importIssues?.length);
    assert.ok(source);
    const api=await route('qc-inspections');
    const created=await post(api,{action:'import-source-template',sourceKey:source.key});
    assert.equal(created.status,201,await created.clone().text());
    const templateId=(await created.json()).entityId;
    const template=database.prepare('SELECT catalog_item_id,layout_json,governance_status FROM qc_templates WHERE id=?').get(templateId);
    assert.equal(template.catalog_item_id,'');
    assert.equal(JSON.parse(template.layout_json).sourceKey,source.key);
    assert.equal(template.governance_status,'Candidate');
    assert.equal(database.prepare('SELECT COUNT(*) AS n FROM inventory_movements').get().n,0);
  }finally{database.close();}
});

test('in-process entity QC persists per-part scrap and repair counts with its real module record',async()=>{
  await setup();
  const priorRole=user.roleTitle;
  try{
    await seedClipOperationalFlow();
    const production=await post(await route('module-records'),payload());
    assert.equal(production.status,201,await production.clone().text());
    const sourceId=database.prepare('SELECT id FROM module_records').get().id;
    database.exec(`UPDATE bom_lines SET item_code='TEST-CLIP-G',catalog_item_id='CLIP-G' WHERE id='L-3';
      INSERT INTO personnel(id,personnel_no,full_name,job_title) VALUES('OP','OP','Test operator','مونتاژکار');
      INSERT INTO qc_templates(id,name,stage,product_id,product_family,module_pattern,layout_json)
      VALUES('TEST-QC-M','Synthetic test only','in_process','P-CLIP','هموکلیپس','ماژول چسب Large','{"scrapFields":[{"label":"ضایعات چسب"}]}');
      INSERT INTO qc_template_items(id,template_id,criterion,specification,result_type,is_required)
      VALUES('TEST-QC-I','TEST-QC-M','Synthetic appearance','Synthetic spec','pass_fail',1);`);
    const api=await route('qc-inspections');
    const approved=await post(api,{action:'approve-template',templateId:'TEST-QC-M',sourceReference:'TEST ONLY synthetic'});
    assert.equal(approved.status,201,await approved.clone().text());
    user.roleTitle='مسئول QC';
    const input={action:'inspect-entity',stage:'in_process',productId:'P-CLIP',moduleName:'ماژول چسب Large',sourceModuleRecordId:sourceId,
      sourceOperatorPersonnelId:'OP',receivedQty:999,rejectedQty:0,repairQty:2,repairCorrectedQty:1,
      scrapDetails:[{label:'ضایعات چسب',catalogItemId:'CLIP-G',quantity:3}],
      visits:[{inspectionDate:'1405/06/20',inspectionTime:'10:00',sampleSize:2}],
      results:[{visitNo:0,templateItemId:'TEST-QC-I',status:'pass'}]};
    const saved=await post(api,input);assert.equal(saved.status,201,await saved.clone().text());
    const data=await(await api.GET(new Request('http://test.invalid?workspace=1'))).json();
    const row=data.inspections[0];assert.equal(row.receivedQty,10);assert.equal(row.repairQty,2);assert.equal(row.repairCorrectedQty,1);
    assert.equal(row.traceReference,`module-record:${sourceId}`);
    assert.deepEqual(JSON.parse(row.scrapDetails),[{label:'ضایعات چسب',catalogItemId:'CLIP-G',partName:'چسب',quantity:3}]);
    for(const bad of [{repairQty:11},{repairCorrectedQty:-1},{scrapDetails:[{label:'ضایعات چسب',catalogItemId:'FOREIGN',quantity:1}]},{scrapDetails:[{label:'ضایعات چسب',catalogItemId:'CLIP-G',quantity:1.5}]}])
      assert.equal((await post(api,{...input,...bad})).status,400);
    assert.equal(database.prepare('SELECT COUNT(*) n FROM qc_inspections').get().n,1);
  }finally{user.roleTitle=priorRole;database.close();}
});

test('stapler packaging records consume parts once and wait for a production declaration',async()=>{
  await setup();
  try{
    database.exec(`INSERT INTO products(id,code,name,family,variant) VALUES('STP-PACK-P','TEST-STP-PACK','استپلر 60P','استپلر','60P');
      INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('STP-PACK-B','STP-PACK-P',1,'active');
      INSERT INTO warehouses(id,code,name) VALUES('STP-PACK-W','WH-ASSEMBLY','آزمون مونتاژ');`);
    const stage=STAPLER_STAGES.find(row=>row.id==='packaging');
    for(const [i,input] of stage.inputs.entries()){
      const code=input.kind==='wip'?STAPLER_WIP_ITEMS.find(([,name])=>name===input.name)[0]:`TEST-PACK-${i}`;
      database.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')").run(code,code,input.name);
      database.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES(?,'STP-PACK-W',?,?,'عدد',1000)").run(code,code,input.name);
    }
    const api=await route('module-records');const response=await post(api,{requestKey:'test-stapler-packaging-rc3-001',operatorName:'Test only',productName:'استپلر 60P',moduleName:'بسته بندی',workDate:'1405/06/20',totalCount:10,healthyCount:10,repairPendingCount:0,startTime:'08:00',endTime:'09:00',wasteRows:[],previousModuleReturnDetails:[]});
    assert.equal(response.status,201,await response.text());
    assert.equal(database.prepare('SELECT COUNT(*) n FROM quality_releases').get().n,0);
    assert.equal(database.prepare('SELECT remaining_quantity n FROM stapler_output_sources').get().n,10);
    assert.equal(database.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,stage.inputs.length-1);
    assert.equal(database.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE item_name='برچسب اصالت'").get().n,0);
    const monthly=await route('monthly-closing');
    const monthlyRequest=()=>new Request('http://test.invalid?month='+encodeURIComponent('شهریور 1405'));
    assert.equal((await monthly.GET(monthlyRequest())).status,403,'no monthly-plan grant must deny the report');
    user.permissions.push({viewId:'plan:monthly',canView:1});
    const monthlyResponse=await monthly.GET(monthlyRequest());
    assert.equal(monthlyResponse.status,200,await monthlyResponse.clone().text());
    const report=await monthlyResponse.json();
    delete user.permissions;
    assert.equal(report.report.blockers.pendingOutput,1);
    assert.equal(report.report.materials.length,stage.inputs.length-1,'imported assembly stock still appears in monthly consumption without a cleanroom request');
    const used=database.prepare("SELECT -SUM(quantity) n FROM inventory_movements WHERE movement_type='production_consume'").get().n;
    assert.equal(report.report.materials.reduce((sum,r)=>sum+r.quantity,0),used);
  }finally{delete user.permissions;database.close();}
});

test("module helpers use active Personnel Master snapshots, validate intervals and persist atomically", async () => {
  await setup();
  try {
    database.exec("INSERT INTO warehouses(id,code,name) VALUES('STP-W','WH-ASSEMBLY','آزمون مونتاژ');INSERT INTO products(id,code,name,family,variant) VALUES('STP-P','STP-TEST','استپلر 60P','استپلر','60P');");
    const stage=STAPLER_STAGES[0];for(const [i,input] of stage.inputs.entries()){database.prepare("INSERT INTO inventory_catalog(id,code,name) VALUES(?,?,?)").run('C'+i,'C'+i,input.name);database.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,current_qty) VALUES(?,'STP-W',?,?,1000)").run('I'+i,'C'+i,input.name);}
    applyLegacyModuleColumns(database);
    database.exec("INSERT INTO personnel (id,personnel_no,full_name,is_active) VALUES ('TEST-PRIMARY','T1','Primary',1),('TEST-HELPER','T2','Helper',1),('TEST-INACTIVE','T3','Inactive',0)");
    const handler = await route("module-records");
    const helper = { personnelId: "TEST-HELPER", name: "Forged", startTime: "08:30", endTime: "09:00", actualMinutes: 999, downtimeMinutes: 0 };
    const body = { productName:'استپلر 60P',moduleName:stage.name,workDate:'1405/06/20',totalCount:10,healthyCount:9,repairPendingCount:1,startTime:'08:00',endTime:'09:00', operatorPersonnelId: "TEST-PRIMARY", operatorName: "Forged", requestKey: "test-module-helper-request-0001", helpers: [helper], performanceMinPerHour: 10, performanceMaxPerHour: 20 };
    for (const helpers of [[{ ...helper, personnelId: "TEST-PRIMARY" }], [helper, helper], [{ ...helper, personnelId: "TEST-INACTIVE" }], [{ ...helper, startTime: "07:00" }]]) {
      const rejected = await post(handler, { ...body, helpers });
      assert.equal(rejected.status, 400, await rejected.clone().text());
    }
    assert.equal(database.prepare("SELECT COUNT(*) n FROM module_records").get().n, 0);
    database.exec("CREATE TRIGGER test_helper_failure BEFORE INSERT ON module_record_helpers BEGIN SELECT RAISE(ABORT, 'test helper failure'); END");
    assert.equal((await post(handler, body)).status, 500);
    assert.equal(database.prepare("SELECT COUNT(*) n FROM module_records").get().n, 0);
    assert.equal(database.prepare("SELECT COUNT(*) n FROM module_request_keys").get().n, 0);
    database.exec("DROP TRIGGER test_helper_failure");
    const saved = await post(handler, body);
    assert.equal(saved.status, 201, await saved.clone().text());
    assert.equal((await post(handler, body)).status, 200);
    database.exec("UPDATE personnel SET full_name='Renamed' WHERE id='TEST-HELPER'");
    const data = await (await handler.GET(new Request("http://test.invalid"))).json();
    assert.equal(data.records.length, 1);
    assert.equal(data.records[0].operatorName, "Primary");
    assert.equal(data.records[0].actualMinutes, 60);
    assert.equal(data.records[0].helpers[0].name, "Helper");
    assert.equal(data.records[0].helpers[0].actualMinutes, 30);
    assert.equal(data.records[0].performanceMinPerHour, 0);
    assert.equal(data.records[0].performanceMaxPerHour, 0);
    assert.equal(data.records[0].performanceState, "not_applicable");
    assert.equal(data.records[0].totalCount, 10);
    assert.equal(database.prepare("SELECT COUNT(*) n FROM module_record_helpers").get().n, 1);
    allowed = false;
    assert.equal((await post(handler, { ...body, requestKey: "test-module-helper-request-0002" })).status, 403);
  } finally { database.close(); }
});

test("module history pagination returns all records without duplication across equal timestamps", async () => {
  await setup();
  try {
    const handler = await route("module-records");
    // This history-read fixture intentionally does not exercise module-record creation.
    applyLegacyModuleColumns(database);
    const fixture = payload();
    database.prepare("INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run("TEST-PAGE-SEED", "1405/06/15", fixture.operatorName, fixture.moduleName, fixture.productName, "", fixture.totalCount, fixture.healthyCount, fixture.startTime, fixture.endTime, 60);
    const sourceId = database.prepare("SELECT id FROM module_records").get().id;
    const columns = database.prepare("PRAGMA table_info(module_records)").all().map(row => row.name);
    const insert = database.prepare(`INSERT INTO module_records (${columns.join(",")}) SELECT ${columns.map(name => name === "id" ? "?" : name).join(",")} FROM module_records WHERE id = ?`);
    for (let i = 0; i < 105; i++) insert.run(`PAGED-${i}`, sourceId);
    const first = await (await handler.GET(new Request("http://test.invalid"))).json();
    assert.equal(first.records.length, 100); assert.ok(first.nextCursor);
    const second = await (await handler.GET(new Request(`http://test.invalid?cursor=${encodeURIComponent(first.nextCursor)}`))).json();
    assert.equal(second.records.length, 6); assert.equal(second.nextCursor, null);
    assert.equal(new Set([...first.records, ...second.records].map(row => row.id)).size, 106);
  } finally { database.close(); }
});

test("QC GET never writes or recreates seed definitions", async () => {
  await setup();
  try {
    const handler = await route("qc-inspections");
    const before = database.prepare("SELECT COUNT(*) n FROM qc_templates").get().n;
    executedSql = [];
    for (let i = 0; i < 2; i++) assert.equal((await handler.GET(new Request("http://test.invalid"))).status, 200);
    assert.deepEqual(executedSql, []);
    assert.equal(database.prepare("SELECT COUNT(*) n FROM qc_templates").get().n, before);
  } finally { database.close(); }
});

test("QC history pages each stage independently beyond the global 300 with stable ties and scoped children", async () => {
  await setup();
  try {
    const insert = database.prepare(`INSERT INTO qc_inspections
      (id, inspection_no, template_id, template_name, stage, product_name, result, inspected_by_user_id, inspected_by_name, inspected_at)
      VALUES (?, ?, 'T', 'Test', ?, 'Test product', 'pass', 'TEST', 'Test', ?)`);
    for (let i = 0; i < 305; i++) insert.run(`FINAL-${String(i).padStart(3, '0')}`, `FINAL-${i}`, 'final', '2026-09-25 12:00:00');
    for (let i = 0; i < 55; i++) insert.run(`INJ-${String(i).padStart(3, '0')}`, `INJ-${i}`, 'injection', '2026-09-24 12:00:00');
    database.prepare(`INSERT INTO qc_inspection_results (id, inspection_id, template_item_id, criterion, status, visit_no)
      VALUES ('R-1', 'INJ-000', 'CRIT', 'Criterion', 'pass', 0)`).run();
    database.prepare(`INSERT INTO qc_inspection_visits (inspection_id, row_no, inspection_date, inspection_time, sample_size)
      VALUES ('INJ-000', 0, '1405/07/03', '08:00', 1)`).run();
    const handler = await route('qc-inspections');
    const endpoint = 'http://test.invalid/api/qc-inspections?history=1&stage=injection';
    const first = await (await handler.GET(new Request(endpoint))).json();
    assert.equal(first.inspections.length, 50);
    assert.ok(first.nextCursor);
    const secondUrl = `${endpoint}&cursorAt=${encodeURIComponent(first.nextCursor.inspectedAt)}&cursorId=${encodeURIComponent(first.nextCursor.id)}`;
    const second = await (await handler.GET(new Request(secondUrl))).json();
    assert.equal(second.inspections.length, 5);
    assert.equal(second.nextCursor, null);
    const rows = [...first.inspections, ...second.inspections];
    assert.equal(new Set(rows.map(row => row.id)).size, 55);
    assert.deepEqual(rows.map(row => row.id), [...rows.map(row => row.id)].sort().reverse());
    assert.deepEqual(rows.find(row => row.id === 'INJ-000').results.map(row => row.criterion), ['Criterion']);
    assert.deepEqual(rows.find(row => row.id === 'INJ-000').visits.map(row => row.inspectionTime), ['08:00']);
    database.prepare(`INSERT INTO qc_templates (id, name, stage, source_type) VALUES ('IMP-T', 'Imported', 'incoming', 'imported')`).run();
    database.prepare(`INSERT INTO qc_templates (id, name, stage, source_type) VALUES ('DOM-T', 'Domestic', 'incoming', '')`).run();
    database.prepare(`INSERT INTO qc_inspections (id, inspection_no, template_id, template_name, stage, product_name, result, inspected_by_user_id, inspected_by_name)
      VALUES ('IMP-1', 'IMP-1', 'IMP-T', 'Imported', 'incoming', 'Part', 'pass', 'TEST', 'Test')`).run();
    database.prepare(`INSERT INTO qc_inspections (id, inspection_no, template_id, template_name, stage, product_name, result, inspected_by_user_id, inspected_by_name)
      VALUES ('DOM-1', 'DOM-1', 'DOM-T', 'Domestic', 'incoming', 'Part', 'pass', 'TEST', 'Test')`).run();
    const imported = await (await handler.GET(new Request('http://test.invalid/api/qc-inspections?history=1&stage=imported'))).json();
    const incoming = await (await handler.GET(new Request('http://test.invalid/api/qc-inspections?history=1&stage=incoming'))).json();
    assert.deepEqual(imported.inspections.map(row => row.id), ['IMP-1']);
    assert.deepEqual(incoming.inspections.map(row => row.id), ['DOM-1']);
    assert.equal((await handler.GET(new Request(`${endpoint}&cursorAt=2026`))).status, 400);
    allowed = false;
    assert.equal((await handler.GET(new Request(endpoint))).status, 403);
  } finally { allowed = true; database.close(); }
});

test("QC definitions replay lost responses, reject key reuse and roll back mutations with their audit", async () => {
  await setup();
  try {
    const handler = await route("qc-inspections");
    const body = { action: "create-template", requestId: crypto.randomUUID(), name: "DEDUPE TEST", stage: "in_process", productId: "P-CLIP" };
    const first = await post(handler, body);
    assert.equal(first.status, 201, await first.clone().text());
    const id = (await first.json()).entityId;
    assert.equal((await post(handler, body)).status, 200);
    assert.equal((await post(handler, { ...body, name: "Different" })).status, 409);
    assert.equal(database.prepare("SELECT COUNT(*) n FROM qc_templates WHERE name = 'DEDUPE TEST'").get().n, 1);
    assert.equal(database.prepare("SELECT COUNT(*) n FROM audit_events WHERE entity_id = ?").get(id).n, 1);
    const criterion = { action: "add-template-item", templateId: id, criterion: "TEST", specification: "TEST", requestId: crypto.randomUUID() };
    database.exec("CREATE TRIGGER fail_test_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT, 'test audit failure'); END");
    assert.equal((await post(handler, criterion)).status, 500);
    assert.equal(database.prepare("SELECT COUNT(*) n FROM qc_template_items WHERE template_id = ?").get(id).n, 0);
    assert.equal(database.prepare("SELECT COUNT(*) n FROM qc_definition_requests WHERE request_id = ?").get(criterion.requestId).n, 0);
    database.exec("DROP TRIGGER fail_test_audit");
    assert.equal((await post(handler, criterion)).status, 201);
    assert.equal((await post(handler, criterion)).status, 200);
    assert.equal(database.prepare("SELECT COUNT(*) n FROM qc_template_items WHERE template_id = ?").get(id).n, 1);
    const concurrent = { ...body, name: "CONCURRENT TEST", requestId: crypto.randomUUID() };
    beforeDefinitionBatch = async () => assert.equal((await post(handler, concurrent)).status, 201);
    assert.equal((await post(handler, concurrent)).status, 200);
    assert.equal(database.prepare("SELECT COUNT(*) n FROM qc_templates WHERE name = 'CONCURRENT TEST'").get().n, 1);
  } finally { beforeDefinitionBatch = null; database.close(); }
});

test("QC official and used definitions are immutable; cloning creates a draft and approval needs permission and source", async () => {
  await setup();
  try {
    const handler = await route("qc-inspections");
    const created = await post(handler, { action: "create-template", name: "GOVERNANCE TEST", stage: "in_process", productId: "P-CLIP" });
    const id = (await created.json()).entityId;
    assert.equal((await post(handler, { action: "approve-template", templateId: id })).status, 400);
    assert.equal((await post(handler, { action: "approve-template", templateId: id, sourceReference: "TEST" })).status, 400);
    const added = await post(handler, { action: "add-template-item", templateId: id, criterion: "TEST", specification: "TEST" });
    const itemId = (await added.json()).entityId;
    denyApprove = true;
    assert.equal((await post(handler, { action: "approve-template", templateId: id, sourceReference: "TEST" })).status, 403);
    denyApprove = false;
    const approved = await post(handler, { action: "approve-template", templateId: id, sourceReference: "TEST reference revision 1" });
    assert.equal(approved.status, 201, await approved.clone().text());
    for (const change of [
      { action: "update-template", name: "Changed", stage: "final" }, { action: "save-template-mapping", productId: "P-CLIP", modulePattern: "*" },
      { action: "add-template-item", criterion: "Changed" }, { action: "update-template-item", itemId, criterion: "Changed" },
      { action: "delete-template-item", itemId }, { action: "delete-template" },
    ]) assert.equal((await post(handler, { templateId: id, ...change })).status, 409, change.action);
    assert.throws(() => database.prepare("UPDATE qc_template_items SET specification = 'Changed' WHERE id = ?").run(itemId), /QC_DEFINITION_LOCKED/);
    assert.throws(() => database.prepare("UPDATE qc_templates SET governance_status = 'Candidate' WHERE id = ?").run(id), /QC_DEFINITION_LOCKED/);
    assert.equal((await post(handler, { action: "set-template-active", templateId: id, isActive: false })).status, 201);
    const cloned = await post(handler, { action: "clone-template", templateId: id, name: "GOVERNANCE TEST revision 2" });
    const cloneId = (await cloned.json()).entityId;
    const clone = database.prepare("SELECT * FROM qc_templates WHERE id = ?").get(cloneId);
    assert.equal(clone.governance_status, "Candidate"); assert.equal(clone.erp_ready, 0);
    const cloneItem = database.prepare("SELECT * FROM qc_template_items WHERE template_id = ?").get(cloneId);
    assert.notEqual(cloneItem.id, itemId); assert.equal(cloneItem.specification, "TEST");
    assert.equal((await post(handler, { action: "update-template-item", itemId: cloneItem.id, criterion: "Draft change", specification: "TEST" })).status, 201);
    // A legacy candidate with history is also protected, even without official status.
    database.prepare(`INSERT INTO qc_inspections (id,inspection_no,template_id,template_name,stage,product_name,result,inspected_by_user_id,inspected_by_name)
      VALUES ('LEGACY-TEST','LEGACY-TEST',?,'TEST','in_process','TEST','pass','TEST','TEST')`).run(cloneId);
    assert.equal((await post(handler, { action: "delete-template", templateId: cloneId })).status, 409);
    assert.throws(() => database.prepare("DELETE FROM qc_template_items WHERE template_id = ?").run(cloneId), /QC_DEFINITION_LOCKED/);
  } finally { denyApprove = false; database.close(); }
});

test("LOT traces over 100 linked module records without exceeding D1 bind limits or losing evidence", async () => {
  await setup();
  try {
    // This read-trace fixture intentionally does not exercise module-record creation.
    const fixture = payload();
    database.prepare("INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run("TEST-LOT-SEED", "1405/06/15", fixture.operatorName, fixture.moduleName, fixture.productName, "", fixture.totalCount, fixture.healthyCount, fixture.startTime, fixture.endTime, 60);
    const sourceId = database.prepare("SELECT id FROM module_records").get().id;
    const columns = database.prepare("PRAGMA table_info(module_records)").all().map(row => row.name);
    const insert = database.prepare(`INSERT INTO module_records (${columns.join(",")}) SELECT ${columns.map(name => name === "id" ? "?" : name).join(",")} FROM module_records WHERE id = ?`);
    const move = database.prepare(`INSERT INTO inventory_movements (id,movement_type,warehouse_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name)
      VALUES (?,'production_consume','TEST','TEST','unit',-2,'BULK-TEST','1405/06/15',?,'TEST','TEST')`);
    for (let i = 0; i < 155; i++) { const id = `BULK-MODULE-${String(i).padStart(3,"0")}`; insert.run(id, sourceId); move.run(`MOVE-${id}`, id); }
    const handler = await route("lot-traceability");
    const response = await handler.GET(new Request("http://test.invalid?lot=BULK-TEST"));
    assert.equal(response.status, 200, await response.clone().text());
    const { trace } = await response.json();
    assert.equal(trace.events.filter(row => row.id.startsWith("module-")).length, 155);
    assert.equal(trace.inputs.assemblyParts.length, 155);
    assert.equal(trace.inputs.assemblyParts.reduce((n, row) => n + row.quantity, 0), 310);
    const repeated = await (await handler.GET(new Request("http://test.invalid?lot=BULK-TEST"))).json();
    assert.deepEqual(repeated.trace, trace);
  } finally { database.close(); }
});

test('LOT reports defective forceps separately without treating it as input material',async()=>{
 await setup();try{
  database.prepare("INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes) VALUES('FQC','1405/06/15','LOCAL','کنترل کیفیت','فورسپس سایز 18','',10,8,'08:00','09:00',60)").run();
  database.prepare("INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name) VALUES('FMOV','production_consume','W','I','فورسپس سایز 18','عدد',-2,'LOT-FORCEPS','1405/06/15','FQC','LOCAL','LOCAL')").run();
  database.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('FQC','module',?)").run(JSON.stringify({forcepsDefect:{count:2,itemId:'I',warehouseId:'W',catalogId:'C',productCode:'PA-BF-18',lot:'LOT-FORCEPS',movementId:'FMOV'}}));
  const response=await(await route('lot-traceability')).GET(new Request('http://test.invalid?lot=LOT-FORCEPS'));assert.equal(response.status,200,await response.clone().text());const {trace}=await response.json();
  assert.equal(trace.inputs.assemblyParts.some(row=>row.itemName==='فورسپس سایز 18'),false);
  const movement=trace.events.find(row=>row.id==='movement-FMOV');assert.ok(movement);assert.match(movement.title,/معیوب/);assert.equal(movement.lot,'LOT-FORCEPS');assert.equal(movement.quantity,-2);
  database.prepare("UPDATE inventory_movements SET quantity=-3 WHERE id='FMOV'").run();
  const inconsistent=await(await route('lot-traceability')).GET(new Request('http://test.invalid?lot=LOT-FORCEPS'));assert.ok(!inconsistent.ok);
 }finally{database.close();}
});

test('LOT follows persisted WIP predecessors, keeps their own Lot and deduplicates cycles',async()=>{
  await setup();
  try{
    // This read-trace fixture intentionally does not exercise module-record creation.
    const fixture=payload();
    database.prepare('INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run('TEST-LOT-SEED','1405/06/15',fixture.operatorName,fixture.moduleName,fixture.productName,'',fixture.totalCount,fixture.healthyCount,fixture.startTime,fixture.endTime,60);
    const sourceId=database.prepare('SELECT id FROM module_records').get().id;
    const columns=database.prepare('PRAGMA table_info(module_records)').all().map(row=>row.name);
    const clone=database.prepare(`INSERT INTO module_records (${columns.join(',')}) SELECT ${columns.map(name=>name==='id'?'?':name).join(',')} FROM module_records WHERE id=?`);
    for(const id of ['UP','MID','END','UNRELATED'])clone.run(id,sourceId);
    const move=database.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name)
      VALUES (?,?,'TEST',?,'عدد',? ,?,'1405/06/15',?,'TEST','TEST')`);
    move.run('OUT-UP','production_output','WIP-A',10,'LOT-A','UP');
    move.run('IN-MID','production_consume','WIP-A',-10,'LOT-A','MID');
    move.run('OUT-MID','production_output','WIP-B',10,'LOT-B','MID');
    move.run('IN-END','production_consume','WIP-B',-10,'LOT-B','END');
    move.run('OUT-END','production_output','FINAL',10,'LOT-FINAL','END');
    move.run('CYCLE','production_consume','WIP-B',-1,'LOT-B','UP');
    move.run('UNRELATED-OUT','production_output','OTHER-PART',10,'LOT-A','UNRELATED');
    const response=await (await route('lot-traceability')).GET(new Request('http://test.invalid?lot=LOT-FINAL'));
    assert.equal(response.status,200,await response.clone().text());
    const {trace}=await response.json();
    const events=trace.events.filter(row=>row.id.startsWith('module-'));
    assert.deepEqual(events.map(row=>row.id).sort(),['module-END','module-MID','module-UP']);
    assert.deepEqual(Object.fromEntries(events.map(row=>[row.id,row.lot])),{'module-END':'LOT-FINAL','module-MID':'LOT-B','module-UP':'LOT-A'});
    assert.equal(trace.inputs.assemblyParts.length,3);
  }finally{database.close();}
});

test("QC draft mapping uses authoritative product identity and cannot promote or remap official templates", async () => {
  await setup();
  try {
    const handler = await route("qc-inspections");
    const created = await post(handler, { action: "create-template", name: "Test draft", stage: "in_process", productId: "P-CLIP", productFamily: "Forged" });
    assert.equal(created.status, 201, await created.clone().text());
    const template = database.prepare("SELECT * FROM qc_templates WHERE name = 'Test draft'").get();
    assert.equal(template.product_family, "هموکلیپس");
    assert.equal(template.erp_ready, 0);
    const mapping = { action: "save-template-mapping", templateId: template.id, productId: "P-CLIP", modulePattern: "ماژول چسب Large", ready: true, governanceStatus: "Official Controlled Current" };
    assert.equal((await post(handler, { ...mapping, productId: "FAKE" })).status, 400);
    assert.equal((await post(handler, mapping)).status, 201);
    const mapped = database.prepare("SELECT * FROM qc_templates WHERE id = ?").get(template.id);
    assert.equal(mapped.erp_ready, 0);
    assert.equal(mapped.governance_status, "Candidate");
    assert.equal(mapped.module_pattern, "ماژول چسب Large");
    database.prepare("UPDATE qc_templates SET governance_status = 'Official Controlled Current' WHERE id = ?").run(template.id);
    assert.equal((await post(handler, mapping)).status, 409);
    allowed = false;
    assert.equal((await post(handler, mapping)).status, 403);
  } finally { database.close(); }
});

test("module API saves and reloads independent waste/previous returns without changing old records", async () => {
  await setup();
  try {
    await seedClipOperationalFlow();
    const handler = await route("module-records");
    const response = await post(handler, payload());
    assert.equal(response.status, 201, await response.clone().text());
    const record = database.prepare("SELECT * FROM module_records").get();
    assert.equal(record.returned_count, 2);
    assert.equal(record.scrap_count, 1);
    assert.equal(record.total_count, 10);
    const before = JSON.stringify(record);
    const result = await (await handler.GET(new Request("http://test.invalid"))).json();
    assert.equal(result.records[0].wasteRows[0].part, "چسب");
    assert.equal(JSON.parse(result.records[0].previousModuleReturnDetails)[0].part, "کارتریج Large");
    assert.equal(JSON.stringify(database.prepare("SELECT * FROM module_records").get()), before);
    // Simulated historical encoding, in the isolated database only.
    const legacy = JSON.stringify(payload().previousModuleReturnDetails);
    database.prepare("UPDATE module_records SET scrap_details = ?, scrap_count = 0 WHERE id = ?").run(legacy, record.id);
    const historical = await (await handler.GET(new Request("http://test.invalid"))).json();
    assert.equal(historical.records[0].wasteRows.length, 0);
    assert.equal(database.prepare("SELECT scrap_details FROM module_records").get().scrap_details, legacy);
  } finally { database.close(); }
});
test("module API rejects foreign product/current-module returns and invalid rows, preserving count rules", async () => {
  await setup();
  try {
    await seedClipOperationalFlow();
    const handler = await route("module-records");
    for (const changed of [
      { previousModuleReturnDetails: [{ ...payload().previousModuleReturnDetails[0], part: "چسب" }] },
      { wasteRows: [{ ...payload().wasteRows[0], part: "کانولا ۵" }] },
      { wasteRows: [{ ...payload().wasteRows[0], count: 0 }] },
      { totalCount: 11 },
      { repairedCount: 10 },
    ]) assert.equal((await post(handler, { ...payload(), ...changed })).status, 400,JSON.stringify(changed));
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM module_records").get().n, 0);
    assert.equal((await post(handler, { ...payload(), totalCount: 610, healthyCount: 610, repairPendingCount: 0 })).status, 201);
  } finally { database.close(); }
});
test("cleanroom API restricts requested BOM parts to the selected product and persists product context", async () => {
  await setup();
  try {
    database.prepare("INSERT INTO warehouses (id,code,name,warehouse_type) VALUES ('W-CLEAN','WH-CLEAN','Test cleanroom','cleanroom')").run();
    seedCleanroomCustody();
    database.exec("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('CR-GLUE','W-CLEAN','چسب','عدد',100)");
    const handler = await route("cleanroom-material-requests");
    const request = { action: "create", productId: "P-CLIP", neededDate: "1405/06/14", lines: [{ inventoryItemId:'CR-GLUE' }] };
    const response = await post(handler, request);
    assert.equal(response.status, 200, await response.clone().text());
    const saved = database.prepare("SELECT product_name,bom_revision_id FROM cleanroom_material_requests").get();
    assert.equal(saved.product_name, "هموکلیپس Large");
    assert.equal(saved.bom_revision_id, "B-CLIP");
    assert.equal(database.prepare("SELECT item_name,requested_qty FROM cleanroom_material_request_lines").get().item_name, "چسب");
    assert.equal(database.prepare("SELECT requested_qty,bom_line_id FROM cleanroom_material_request_lines").get().requested_qty,0);
    assert.equal(database.prepare("SELECT bom_line_id FROM cleanroom_material_request_lines").get().bom_line_id,'L-3');
    assert.equal((await post(handler, { ...request, lines: [{ bomLineId: "FOREIGN-LINE" }] })).status, 400);
    assert.equal((await post(handler, { ...request, lines: [...request.lines, ...request.lines] })).status, 400);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM cleanroom_material_requests").get().n, 1);
  } finally { database.close(); }
});
test("LOT API includes inventory-only LOT evidence and follows existing role permission", async () => {
  await setup();
  try {
    database.prepare("INSERT INTO warehouses (id,code,name,warehouse_type) VALUES ('W-STOCK','WH-TEST','Test stock','cleanroom')").run();
    database.prepare(`INSERT INTO inventory_movements (id,warehouse_id,movement_type,item_name,unit,quantity,lot_number,movement_date,created_by_user_id,created_by_name)
      VALUES ('MOV-TEST','W-STOCK','in','Test component','عدد',7,'LOT-ONLY-STOCK','1405/06/14','TEST','Test')`).run();
    const handler = await route("lot-traceability");
    const recent = await (await handler.GET(new Request("http://test.invalid"))).json();
    assert.ok(recent.recentLots.some(row => row.lot === "LOT-ONLY-STOCK"));
    const response = await handler.GET(new Request("http://test.invalid?lot=LOT-ONLY-STOCK"));
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    assert.ok(result.trace.events.some(row => row.id === "movement-MOV-TEST" && row.quantity === 7));
    database.prepare(`INSERT INTO production_orders
      (id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name,lot_number)
      VALUES ('ORDER-TEST','WO-TEST','','','هموکلیپس Large','B-CLIP',1,'1405/06/14',25,'Test','TEST','Test','LOT-ONLY-ORDER')`).run();
    const orderResult = await (await handler.GET(new Request("http://test.invalid?lot=LOT-ONLY-ORDER"))).json();
    assert.ok(orderResult.recentLots.some(row => row.lot === "LOT-ONLY-ORDER"));
    assert.ok(orderResult.trace.events.some(row => row.id === "order-ORDER-TEST" && row.quantity === 25));
    assert.equal(orderResult.trace.productName, "هموکلیپس Large");
    const absent = await (await handler.GET(new Request("http://test.invalid?lot=LOT-NOT-PRESENT"))).json();
    assert.equal(absent.trace.events.length, 0);
    allowed = false;
    assert.equal((await handler.GET(new Request("http://test.invalid"))).status, 403);
  } finally { database.close(); allowed = true; }
});

test("QC API needs exact product identity and persists a verified module-record reference", async () => {
  await setup();
  const priorRole=user.roleTitle;
  try {
    // This QC fixture intentionally does not exercise module-record creation.
    const fixture = payload();
    database.prepare("INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run("TEST-QC-SEED", "1405/06/15", fixture.operatorName, fixture.moduleName, fixture.productName, "", fixture.totalCount, fixture.healthyCount, fixture.startTime, fixture.endTime, 60);
    const sourceId = database.prepare("SELECT id FROM module_records").get().id;
    const handler = await route("qc-inspections");
    const initialized = await handler.GET(new Request("http://test.invalid"));
    assert.equal(initialized.status, 200, await initialized.clone().text());
    database.prepare("INSERT INTO personnel (id,personnel_no,full_name) VALUES ('PERSON-TEST','T-1','Test operator')").run();
    database.prepare(`INSERT INTO qc_templates (id,name,stage,product_pattern,module_pattern,source_type,governance_status,erp_ready,product_id,product_family)
      VALUES ('QC-TEST','TEST ONLY','in_process','*','*','production','Candidate',0,'P-CLIP','هموکلیپس')`).run();
    database.prepare(`INSERT INTO qc_template_items (id,template_id,sort_order,category,criterion,specification,result_type,is_required)
      VALUES ('QC-ITEM-TEST','QC-TEST',1,'test','TEST ONLY','TEST ONLY','pass_fail',1)`).run();
    assert.equal((await post(handler, { action: "approve-template", templateId: "QC-TEST", sourceReference: "TEST ONLY reference" })).status, 201);
    user.roleTitle='مسئول QC';
    const input = { action: "inspect-independent", stage: "in_process", templateId: "QC-TEST",
      productId: "P-CLIP", productName: "هموکلیپس Large", moduleName: "ماژول چسب Large",
      sourceModuleRecordId: sourceId, sourceOperatorPersonnelId: "PERSON-TEST",
      visits: [{ inspectionDate: "1405/06/15", inspectionTime: "09:15", sampleSize: 1 }, { inspectionDate: "1405/06/15", inspectionTime: "10:15", sampleSize: 1 }],
      productionDate: "1405/01/01", receivedQty: 999, sampleSize: 2, rejectedQty: 0, results: [{ templateItemId: "QC-ITEM-TEST", status: "pass" }] };
    assert.equal((await post(handler, { ...input, productId: "" })).status, 400);
    assert.equal((await post(handler, { ...input, moduleName: "other module" })).status, 400);
    database.exec("CREATE TRIGGER test_qc_visit_failure BEFORE INSERT ON qc_inspection_visits WHEN NEW.row_no = 1 BEGIN SELECT RAISE(ABORT, 'test failure'); END");
    assert.equal((await post(handler, input)).status, 500);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM qc_inspections").get().n, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM qc_inspection_visits").get().n, 0);
    database.exec("DROP TRIGGER test_qc_visit_failure");
    const saved = await post(handler, input);
    assert.ok(saved.ok, await saved.clone().text());
    const read = await (await handler.GET(new Request("http://test.invalid"))).json();
    assert.equal(read.inspections[0].traceReference, `module-record:${sourceId}`);
    assert.equal(read.inspections[0].productName, input.productName);
    assert.equal(read.inspections[0].moduleName, input.moduleName);
    assert.equal(read.moduleSources[0].id, sourceId);
    assert.equal(read.inspections[0].receivedQty, 10);
    assert.equal(read.inspections[0].acceptedQty, 2, "accepted samples are not inferred from the whole production batch");
    assert.equal(read.inspections[0].productionDate, read.moduleSources[0].workDate);
    assert.equal(read.inspections[0].visits.length, 2);
    assert.equal(read.inspections[0].sampleSize, 2);
    const beforeCount = database.prepare("SELECT COUNT(*) as n FROM qc_inspections").get().n;
    assert.equal((await post(handler, { ...input, visits: [{ inspectionDate: "1405/06/15", inspectionTime: "25:00", sampleSize: 2 }] })).status, 400);
    assert.equal(database.prepare("SELECT COUNT(*) as n FROM qc_inspections").get().n, beforeCount);
    allowed = false;
    assert.equal((await handler.GET(new Request("http://test.invalid"))).status, 403);
    allowed = true;
    database.prepare("UPDATE qc_templates SET is_active = 0 WHERE id = 'QC-TEST'").run();
    assert.equal((await post(handler, input)).status, 400);
  } finally { user.roleTitle=priorRole; database.close(); }
});


test("Stapler module consumption is atomic, idempotent and rejects raced stock", async () => {
  await setup();
  try {
    database.prepare("INSERT INTO products (id,code,name,family,variant) VALUES ('P-STP','STP-60P','استپلر 60P','استپلر','60P')").run();
    database.prepare("INSERT INTO warehouses (id,code,name,warehouse_type) VALUES ('W-CLEAN','WH-CLEAN','Clean','cleanroom'),('W-ASSEMBLY','WH-ASSEMBLY','Assembly','assembly')").run();
    seedCleanroomCustody();
    for (const [code, name, quantity] of [["LEFT","پوشر AZ چپ",300],["CART","کارتریج استپلر 60P",20],["RIGHT","پوشر AZ راست",300]]) {
      database.prepare("INSERT INTO inventory_catalog (id,code,name,base_unit) VALUES (?,?,?,'عدد')").run(code,code,name);
      database.prepare("INSERT INTO inventory_items (id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES (?,'W-CLEAN',?,?,'عدد',?)").run(code,code,name,quantity);
    }
    const handler = await route("module-records");
    database.exec("INSERT INTO personnel (id,personnel_no,full_name) VALUES ('STP-PRIMARY','SP1','Primary'),('STP-HELPER','SP2','Helper')");
    const body = {...payload(), operatorPersonnelId: "STP-PRIMARY", helpers: [{ personnelId: "STP-HELPER", startTime: "08:00", endTime: "09:00", downtimeMinutes: 0 }], requestKey:"test-stapler-request-0001", productName:"استپلر 60P",moduleName:"ربات پوشر",totalCount:10,healthyCount:9,repairPendingCount:1,returnedCount:0,previousModuleReturnDetails:[],wasteRows:[]};
    assert.equal((await (await post(handler,{...body,action:'preview-inventory'})).json()).ready,false);
    const cr = await route('cleanroom-material-requests');
    const made = await post(cr,{action:'create',neededDate:'1405/06/15',lines:['LEFT','CART','RIGHT'].map(inventoryItemId=>({inventoryItemId}))});
    const request=(await made.json()).requests[0];
    const oldRole=user.roleTitle, oldId=user.id; user.id='usr-vahedi'; user.roleTitle='برنامه‌ریزی';
    try {
      const delivered=await post(cr,{action:'deliver',requestId:request.id,deliveryDate:'1405/06/15',fulfillments:request.lines.map(line=>({lineId:line.id,inventoryItemId:line.bomLineId,quantity:line.bomLineId==='CART'?20:300}))});
      assert.equal(delivered.status,200,await delivered.clone().text());
    } finally {user.roleTitle=oldRole;user.id=oldId;}
    assert.equal(database.prepare("SELECT SUM(current_qty) n FROM inventory_items WHERE warehouse_id='W-CLEAN'").get().n,0);
    const beforePreview = database.prepare("SELECT SUM(current_qty) as n FROM inventory_items").get().n;
    const previewResponse = await post(handler, { ...body, action: "preview-inventory" });
    const preview = await previewResponse.json();
    assert.equal(preview.ready, true, JSON.stringify(preview));
    assert.equal(preview.preview.inputs.find(row => row.name === "پوشر سه دندانه چپ").requiredQty, 150);
    assert.equal(database.prepare("SELECT SUM(current_qty) as n FROM inventory_items").get().n, beforePreview);
    const shortage = await (await post(handler, { ...body, totalCount: 1000, action: "preview-inventory" })).json();
    assert.equal(shortage.ready, false);
    assert.ok(shortage.preview.inputs.some(row => row.shortage > 0));
    const first = await post(handler,body);
    assert.equal(first.status,201,await first.clone().text());
    assert.equal(database.prepare("SELECT current_qty q FROM inventory_items WHERE catalog_item_id='LEFT' AND warehouse_id='W-ASSEMBLY'").get().q,150);
    assert.equal(database.prepare("SELECT current_qty q FROM inventory_items WHERE warehouse_id='W-ASSEMBLY' AND item_category='WIP استپلر 60P'").get().q,9);
    const outputLot = database.prepare("SELECT lot_number AS lot FROM inventory_items WHERE warehouse_id='W-ASSEMBLY' AND item_category='WIP استپلر 60P'").get().lot;
    const traceHandler = await route("lot-traceability");
    const trace = await (await traceHandler.GET(new Request(`http://test.invalid?lot=${outputLot}`))).json();
    assert.equal(trace.trace.productName, "استپلر 60P");
    assert.equal(trace.trace.inputs.assemblyParts.length, 3);
    assert.equal(trace.trace.inputs.assemblyParts.reduce((sum, row) => sum + row.quantity, 0), 310);
    assert.ok(trace.trace.events.some(row => row.stage === "ثبت آمار ماژول"));
    assert.equal(database.prepare('SELECT SUM(quantity) n FROM assembly_consumptions').get().n,310);
    assert.equal(database.prepare("SELECT SUM(current_qty) n FROM inventory_items WHERE warehouse_id='W-CLEAN'").get().n,0);
    const replay = await post(handler,body);
    assert.equal(replay.status,200,await replay.clone().text());
    assert.equal(database.prepare("SELECT count(*) n FROM module_records").get().n,1);
    assert.equal((await post(handler,{...body,totalCount:11,healthyCount:10})).status,409);
    beforeModuleBatch = () => database.prepare("UPDATE inventory_items SET current_qty=0 WHERE catalog_item_id='RIGHT' AND warehouse_id='W-ASSEMBLY'").run();
    const raced = await post(handler,{...body,requestKey:"test-stapler-request-0002"});
    assert.equal(raced.status,500);
    assert.equal(database.prepare("SELECT current_qty q FROM inventory_items WHERE catalog_item_id='LEFT' AND warehouse_id='W-ASSEMBLY'").get().q,150);
    assert.equal(database.prepare("SELECT count(*) n FROM module_records").get().n,1);
    assert.equal(database.prepare("SELECT count(*) n FROM inventory_items WHERE warehouse_id='W-ASSEMBLY' AND item_category='WIP استپلر 60P'").get().n,1);
    assert.equal(database.prepare("SELECT count(*) n FROM module_inventory_guards").get().n,0);
    assert.equal(database.prepare("SELECT count(*) n FROM module_record_helpers").get().n,1);
  } finally {beforeModuleBatch=null; database.close();}
});

test("QC recognizes packaging releases sourced by module records as final inspection", async () => {
  await setup();
  const priorRole=user.roleTitle;
  try {
    await seedClipOperationalFlow();
    const production=await post(await route("module-records"), payload());
    assert.equal(production.status,201,await production.clone().text());
    const sourceId = database.prepare("SELECT id FROM module_records").get().id;
    const handler = await route("qc-inspections");
    await handler.GET(new Request("http://test.invalid"));
    database.prepare("INSERT INTO warehouses (id,code,name,warehouse_type) VALUES ('TEST-FP','WH-FP','Test final','finished')").run();
    database.prepare(`INSERT INTO quality_releases (id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,created_by_user_id,created_by_name)
      VALUES ('REL-FINAL','TEST-FINAL','module_stapler_packaging',?,'TEST-FP','هموکلیپس Large','عدد',9,'TEST-LOT','TEST','Test')`).run(sourceId);
    database.prepare(`INSERT INTO qc_templates (id,name,stage,product_pattern,module_pattern,source_type,governance_status,erp_ready)
      VALUES ('QC-FINAL','TEST ONLY FINAL','final','*','*','packaging','Candidate',0)`).run();
    database.prepare(`INSERT INTO qc_template_items (id,template_id,criterion,specification,result_type,is_required)
      VALUES ('QC-FINAL-ITEM','QC-FINAL','Test','Test','pass_fail',1)`).run();
    database.prepare("UPDATE qc_templates SET product_id = 'P-CLIP', product_family = (SELECT family FROM products WHERE id = 'P-CLIP') WHERE id = 'QC-FINAL'").run();
    assert.equal((await post(handler, { action: "approve-template", templateId: "QC-FINAL", sourceReference: "TEST ONLY reference" })).status, 201);
    user.roleTitle='مسئول QC';
    const data = await (await handler.GET(new Request("http://test.invalid"))).json();
    assert.equal(data.releases[0].productId, 'P-CLIP');
    const result = await post(handler, { action: 'inspect-release', sourceReleaseId: 'REL-FINAL', templateId: 'QC-FINAL',
      visits: [{ inspectionDate: '1405/06/15', inspectionTime: '10:00', sampleSize: 2 }], rejectedQty: 0,
      finalizeRelease: true, results: [{ templateItemId: 'QC-FINAL-ITEM', status: 'pass' }] });
    assert.equal(result.status, 201, await result.clone().text());
    assert.equal(database.prepare("SELECT stage FROM qc_inspections").get().stage, 'final');
    assert.equal(database.prepare("SELECT status FROM quality_releases WHERE id='REL-FINAL'").get().status, 'qc_approved');
  } finally { user.roleTitle=priorRole; database.close(); }
});


test("unquantified cleanroom requests do not reserve stock; keeper delivery owns stock, trace and completion atomically", async () => {
  await setup();
  const oldRole = user.roleTitle, oldId=user.id;
  try {
    database.exec("INSERT INTO warehouses (id,code,name,warehouse_type,keeper_user_id) VALUES ('W-CLEAN','WH-CLEAN','Test','cleanroom','KEEPER')");
    seedCleanroomCustody();
    database.exec("INSERT INTO inventory_items (id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES ('I-A','W-CLEAN','Part A','عدد',100,'LOT-A'),('I-B','W-CLEAN','Part B','عدد',50,'LOT-B')");
    database.exec("INSERT INTO warehouses (id,code,name,warehouse_type) VALUES ('W-ASSEMBLY','WH-ASSEMBLY','Assembly','assembly')");
    const handler = await route("cleanroom-material-requests");
    const request = { action:'create', neededDate:'1405/06/15', lines:[{inventoryItemId:'I-A'},{inventoryItemId:'I-B'}] };
    const created = await post(handler, request);
    assert.equal(created.status,200,await created.clone().text());
    const saved = (await created.json()).requests[0];
    assert.equal(saved.lines.reduce((s,l)=>s+l.requestedQty,0),0);
    assert.equal(database.prepare('SELECT COUNT(*) n FROM stock_reservations').get().n,0);
    assert.equal(database.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
    for(const requestedQty of [null,'',0,7,-1,'abc',true])assert.equal((await post(handler,{...request,lines:[{inventoryItemId:'I-A',requestedQty}]})).status,400);
    const a=saved.lines.find(line=>line.itemName==='Part A'), b=saved.lines.find(line=>line.itemName==='Part B');
    const delivery={action:'deliver',requestId:saved.id,deliveryDate:'1405/06/15',fulfillments:[{lineId:a.id,inventoryItemId:'I-A',quantity:7}]};
    assert.equal((await post(handler,delivery)).status,403);
    user.roleTitle='سرپرست انبارها';user.id='usr-ghavamzadeh';
    assert.equal((await post(handler,delivery)).status,403);
    user.id='usr-vahedi';user.roleTitle='برنامه‌ریزی';
    for(const fulfillments of [[{lineId:a.id,inventoryItemId:'I-B',quantity:7}], [...delivery.fulfillments,...delivery.fulfillments], [{lineId:a.id,inventoryItemId:'I-A',quantity:101}]]) assert.equal((await post(handler,{...delivery,fulfillments})).status,400);
    database.exec("CREATE TRIGGER test_delivery_failure BEFORE INSERT ON inventory_movements BEGIN SELECT RAISE(ABORT, 'test failure'); END");
    assert.equal((await post(handler,delivery)).status,500);
    assert.equal(database.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-A'").get().n,100);
    assert.equal(database.prepare('SELECT SUM(delivered_qty) n FROM cleanroom_material_request_lines').get().n,0);
    assert.equal(database.prepare("SELECT COUNT(*) n FROM inventory_items WHERE warehouse_id='W-ASSEMBLY'").get().n,0);
    database.exec('DROP TRIGGER test_delivery_failure');
    beforeCleanroomBatch=()=>database.exec("UPDATE inventory_items SET current_qty=1 WHERE id='I-A'");
    assert.ok((await post(handler,delivery)).status>=400);
    assert.equal(database.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
    database.exec("UPDATE inventory_items SET current_qty=100 WHERE id='I-A'");
    assert.equal((await post(handler,delivery)).status,200);
    assert.equal(database.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-A'").get().n,93);
    assert.equal(database.prepare('SELECT status FROM cleanroom_material_requests').get().status,'partially_delivered');
    assert.equal((await post(handler,delivery)).status,409);
    assert.equal((await post(handler,{...delivery,fulfillments:[{lineId:b.id,inventoryItemId:'I-B',quantity:12}]})).status,200);
    assert.equal(database.prepare('SELECT status FROM cleanroom_material_requests').get().status,'delivered');
    assert.equal(database.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,4);
    assert.equal(database.prepare('SELECT SUM(delivered_qty) n FROM cleanroom_material_request_lines').get().n,19);
    assert.equal(database.prepare("SELECT lot_number lot FROM cleanroom_material_request_lines WHERE id=?").get(a.id).lot,'LOT-A');
    const receipt=database.prepare('SELECT current_qty,lot_number,unit FROM inventory_items WHERE id=?').get('CRASM-'+a.id);
    assert.equal(receipt.current_qty,7); assert.equal(receipt.lot_number,'LOT-A'); assert.equal(receipt.unit,'عدد');
    assert.equal(database.prepare('SELECT SUM(current_qty) n FROM inventory_items').get().n,150);
  } finally { user.roleTitle=oldRole;user.id=oldId; beforeCleanroomBatch=null; database.close(); }
});


test("unquantified BOM request consumption uses BOM per-product quantity rather than zero requested quantity", async () => {
  await setup();
  try {
    database.exec("INSERT INTO warehouses (id,code,name,warehouse_type) VALUES ('W-CLEAN','WH-CLEAN','Test','cleanroom')");
    seedCleanroomCustody();
    database.exec("INSERT INTO personnel (id,personnel_no,full_name) VALUES ('PER','TEST','Test')");
    database.exec("UPDATE bom_lines SET quantity='2' WHERE id='L-3'");
    database.exec(`INSERT INTO production_orders
      (id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name)
      VALUES ('ORDER','WO','PLAN','PLAN','هموکلیپس Large','B-CLIP',1,'1405/06/15',100,'Test','TEST','Test')`);
    const requestHandler=await route('cleanroom-material-requests');
    database.exec("INSERT INTO inventory_items (id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES ('GLUE','W-CLEAN','چسب','عدد',30,'TEST-GLUE')");
    const created=await post(requestHandler,{action:'create',productionOrderId:'ORDER',neededDate:'1405/06/15',lines:[{bomLineId:'L-3'}]});
    assert.equal(created.status,200,await created.clone().text());
    const request=(await created.json()).requests[0];
    database.exec("INSERT INTO warehouses (id,code,name,warehouse_type) VALUES ('W-ASSEMBLY','WH-ASSEMBLY','Assembly','assembly')");
    // New requests carry zero requested quantity; the keeper records the actual delivery.
    const oldRole=user.roleTitle, oldId=user.id;user.id='usr-vahedi';user.roleTitle='برنامه‌ریزی';
    try {assert.equal((await post(requestHandler,{action:'deliver',requestId:request.id,deliveryDate:'1405/06/15',fulfillments:[{lineId:request.lines[0].id,inventoryItemId:'GLUE',quantity:20}]})).status,200);} finally {user.roleTitle=oldRole;user.id=oldId;}

    database.exec("INSERT INTO work_shifts (id,code,name,start_time,end_time) VALUES ('TEST-SHIFT','TEST-SHIFT','Test','07:00','17:00')");
    const handler=await route('workflow-records');
    database.exec("INSERT INTO warehouses (id,code,name,warehouse_type) VALUES ('W-PACK','WH-PACK','Test pack','packaging')");
    const body={counter:'FACTORY-125',productSize:'Large',productionConditions:'D050616001',exitDate:'1405/06/16',outputWarehouseId:'W-PACK',outputItemName:'هموکلیپس Large',outputLotNumber:'TEST-OUT',shift:'TEST-SHIFT',formType:'production',planId:'PLAN',productionOrderId:'ORDER',workDate:'1405/06/15',productName:'هموکلیپس Large',bomRevisionId:'B-CLIP',bomRevisionNo:1,operatorPersonnelId:'',cleanroomRequestId:request.id,totalCount:3,acceptedCount:3,repairedCount:0,scrapCount:0,rejectedCount:0};
    for (const forged of [{operatorPersonnelId:'PER'}, {inspections:[{inspectionTime:'10:00'}]}, {wasteRows:[{itemName:'چسب',quantity:1}]}]) {
      assert.equal((await post(handler,{...body,...forged})).status,400);
    }
    database.exec("UPDATE bom_revisions SET status='archived' WHERE id='B-CLIP'; INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('B-CLIP-V2','P-CLIP',2,'active')");
    const response=await post(handler,{...body,result:'pass'});
    assert.equal(response.status,201,await response.clone().text());
    assert.equal(database.prepare("SELECT result FROM workflow_records").get().result,'pending_qc');
    assert.equal(database.prepare("SELECT COUNT(*) n FROM production_in_process_inspections").get().n,0);
    assert.equal(database.prepare("SELECT COUNT(*) n FROM production_waste_rows").get().n,0);
    const detail=JSON.parse(database.prepare("SELECT details_json FROM record_operation_details WHERE record_type='production'").get().details_json);
    assert.equal(detail.counter,'FACTORY-125'); assert.equal(detail.productSize,'Large'); assert.equal(detail.productionConditions,'D050616001'); assert.equal(detail.exitDate,''); assert.equal(detail.lotNumber,'TEST-OUT');
    const saved=await (await handler.GET(new Request('http://test.invalid'))).json();
    assert.ok(saved.records.some(row => JSON.parse(row.operationDetails || '{}').productionConditions === 'D050616001'));
    assert.equal(database.prepare('SELECT SUM(quantity) n FROM assembly_consumptions').get().n,6);
    assert.equal(database.prepare("SELECT current_qty n FROM inventory_items WHERE warehouse_id='W-ASSEMBLY'").get().n,14);
    assert.equal(database.prepare("SELECT current_qty n FROM inventory_items WHERE id='GLUE'").get().n,10);
    const denied=await post(handler,{...body,totalCount:8,acceptedCount:8});
    assert.equal(denied.status,400,await denied.clone().text());
    assert.equal(database.prepare('SELECT SUM(quantity) n FROM assembly_consumptions').get().n,6);
    assert.equal(database.prepare("SELECT current_qty n FROM inventory_items WHERE warehouse_id='W-ASSEMBLY'").get().n,14);
    assert.equal(database.prepare("SELECT current_qty n FROM inventory_items WHERE id='GLUE'").get().n,10);
  } finally { database.close(); }
});


test("cleanroom action notifications recover pending work read-only and retain read status for authorized keeper", async () => {
  await setup();const oldId=user.id;
  try {
    database.exec("INSERT INTO warehouses (id,code,name,warehouse_type,keeper_user_id) VALUES ('WC','WH-CLEAN','Test','cleanroom','TEST-USER')");
    seedCleanroomCustody();
    database.exec("INSERT INTO inventory_items (id,warehouse_id,item_name,unit,current_qty) VALUES ('TEST-I','WC','Test part','عدد',10)");
    const created=await post(await route('cleanroom-material-requests'),{action:'create',neededDate:'1405/06/15',lines:[{inventoryItemId:'TEST-I'}]});
    assert.equal(created.status,200);
    database.exec('DELETE FROM user_notifications');user.id='usr-vahedi';
    const handler=await route('notifications');
    executedSql=[];
    const firstResponse=await handler.GET(new Request('http://test.invalid'));assert.equal(firstResponse.status,200,await firstResponse.clone().text());const first=await firstResponse.json();
    assert.equal(first.notifications.length,1);assert.equal(first.notifications[0].targetView,'cleanroom-requests');
    assert.deepEqual(executedSql,[]);
    assert.equal(database.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,0);
    const read=await post(handler,{action:'read',id:first.notifications[0].id});
    assert.equal(read.status,200,await read.clone().text());
    const again=await (await handler.GET(new Request('http://test.invalid'))).json();
    assert.equal(again.notifications.length,1);assert.equal(again.notifications[0].isRead,1);
    database.exec('DELETE FROM user_notifications');allowed=false;
    assert.equal((await (await handler.GET(new Request('http://test.invalid'))).json()).notifications.length,0);
    allowed=true;database.exec("UPDATE cleanroom_material_requests SET status='delivered'");
    assert.equal((await (await handler.GET(new Request('http://test.invalid'))).json()).notifications.length,0);
  } finally {allowed=true;user.id=oldId;database.close();}
});

test("new Stapler QC operation persists counts without manufacturing inventory", async () => {
  await setup();
  try {
    database.exec("INSERT INTO warehouses(id,code,name) VALUES('STP-W','WH-ASSEMBLY','آزمون مونتاژ');INSERT INTO products(id,code,name,family,variant) VALUES('STP-P','STP-TEST','استپلر 60P','استپلر','60P');");
    const handler = await route("module-records");
    const body = {...payload(), requestKey:"qc-fire-record-01957", productName:"استپلر 60P",moduleName:"QC فایر", returnedCount:0,previousModuleReturnDetails:[],wasteRows:[]};
    const options = await handler.GET(new Request(`http://test.invalid?optionsFor=${encodeURIComponent(body.productName)}&recordMode=operational`));
    assert.equal(options.status,200);assert.ok((await options.json()).routes.some(row=>row.label===body.moduleName));
    const response = await post(handler,body);
    assert.equal(response.status,201,await response.clone().text());
    const row=database.prepare("SELECT module_name,total_count FROM module_records").get();
    assert.equal(row.module_name,"QC فایر");
    assert.equal(row.total_count,body.totalCount);
    assert.equal(database.prepare("SELECT COUNT(*) n FROM inventory_items").get().n,0);
    assert.equal(database.prepare("SELECT COUNT(*) n FROM inventory_movements").get().n,0);
  } finally { database.close(); }
});

test("needle operation requires a valid type and saves it with the same atomic inventory transaction", async () => {
  await setup();
  try {
    database.exec("INSERT INTO products(id,code,name,family,variant) VALUES('STP-P','STP-TEST','استپلر 60P','استپلر','60P')");
    applyLegacyModuleColumns(database);
    database.exec("INSERT INTO warehouses (id,code,name,warehouse_type) VALUES ('WA','WH-ASSEMBLY','Assembly','assembly')");
    for (const [code,name] of [["WIP-STP-PUSHER","ربات پوشر"],["N4","منگنه استپلر سایز 4"],["N35","منگنه استپلر سایز 3.5"],["N3","منگنه استپلر سایز 3"]]) {
      database.prepare("INSERT INTO inventory_catalog (id,code,name,base_unit) VALUES (?,?,?,'عدد')").run(code,code,name);
      database.prepare("INSERT INTO inventory_items (id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES (?,'WA',?,?,'عدد',300)").run(code,code,name);
    }
    const handler=await route('module-records');
    const body={...payload(),productName:'استپلر 60P',moduleName:'ربات سوزن',totalCount:1,healthyCount:1,repairPendingCount:0,repairedCount:0,returnedCount:0,previousModuleReturnDetails:[],wasteRows:[]};
    const snapshot=()=>Object.fromEntries(['inventory_items','inventory_movements','module_records'].map(table=>[table,database.prepare(`SELECT * FROM ${table} ORDER BY id`).all()]));
    const beforeInvalid=snapshot();
    assert.equal((await post(handler,{...body,requestKey:'needle-missing-type'})).status,400);
    assert.deepEqual(snapshot(),beforeInvalid);
    assert.equal((await post(handler,{...body,requestKey:'test-needle-invalid-01958',needleType:'other'})).status,400);
    assert.deepEqual(snapshot(),beforeInvalid);
    for(const needleType of ['fire','final']) {
      const response=await post(handler,{...body,needleType,requestKey:'test-needle-type-01958-'+needleType});
      assert.equal(response.status,201,await response.clone().text());
      const id=(await response.json()).record.id;
      const stage=STAPLER_STAGES.find(item=>item.id==='needle-robot');assert.ok(stage);
      const actual=database.prepare("SELECT item_name,quantity FROM inventory_movements WHERE reference_no=? AND movement_type='production_consume' ORDER BY item_name").all(id).map(row=>({name:row.item_name,quantity:row.quantity}));
      const expected=stage.inputs.map(input=>({name:input.name,quantity:-input.quantity})).sort((a,b)=>a.name.localeCompare(b.name));
      assert.deepEqual(actual.sort((a,b)=>a.name.localeCompare(b.name)),expected);
      const beforeReplay=snapshot();
      const replay=await post(handler,{...body,needleType,requestKey:'test-needle-type-01958-'+needleType});
      assert.equal(replay.status,200);assert.deepEqual(snapshot(),beforeReplay);
    }
    const data=await (await handler.GET(new Request('http://test.invalid'))).json();
    assert.deepEqual(data.records.map(row=>JSON.parse(row.operationDetails).needleType).sort(),['final','fire']);
  } finally {database.close();}
});

test('manual QC trace create, retry and correction keep distinct revisions and enforce QC permission',async()=>{
 await setup();
 const original={...user};
 try{
  Object.assign(user,{id:'QC-TEST',displayName:'بازرس آزمایشی',roleTitle:'مسئول QC'});
  database.prepare("INSERT INTO products(id,code,name,family,variant) VALUES('P-TRACE','BPS-10','تروکار ۱۰','تروکار','10')").run();
  const handler=await route('qc-trace-forms');
  const values={A:{value:'LOT-10'},B:{value:'۱۴۰۵/۰۷/۰۱'},C:{value:'PLAN-1'},D:{value:'COUNT-1'}};
  const requestId=crypto.randomUUID();
  const input={requestId,productId:'P-TRACE',sourceSheet:'تروکار سایز 10',values};
  const created=await post(handler,input);
  assert.equal(created.status,201,await created.clone().text());
  const first=await created.json();
  assert.equal(first.revision,1);
  const traceHistory=async()=>(await (await handler.GET(new Request('http://test.invalid/api/qc-trace-forms'))).json()).forms;
  assert.equal((await traceHistory())[0].invoice_no,'');
  const retry=await (await post(handler,input)).json();
  assert.equal(retry.replayed,true);assert.equal(retry.rootId,first.rootId);assert.equal(retry.revision,1);
  const correction={...input,requestId:crypto.randomUUID(),rootId:first.rootId,expectedRevision:1,invoiceNo:' 0007-R ',values:{...values,B:{value:'۱۴۰۵/۰۷/۰۲'}}};
  const corrected=await post(handler,correction);
  assert.equal(corrected.status,201,await corrected.clone().text());
  assert.equal(database.prepare('SELECT COUNT(*) n FROM qc_manual_trace_forms WHERE root_id=?').get(first.rootId).n,2);
  assert.equal((await traceHistory())[0].invoice_no,'0007-R');
  assert.equal((await traceHistory())[0].lot_number,'LOT-10');
  assert.equal((await traceHistory())[0].production_date,'۱۴۰۵/۰۷/۰۲');
  assert.equal((await post(handler,correction)).status,200);
  assert.equal((await post(handler,{...correction,invoiceNo:'0015-R'})).status,409);
  assert.equal((await post(handler,{...correction,requestId:crypto.randomUUID()})).status,409);
  const omitted={...input,requestId:crypto.randomUUID(),rootId:first.rootId,expectedRevision:2};
  assert.equal((await post(handler,omitted)).status,201);
  assert.equal((await traceHistory())[0].invoice_no,'0007-R');
  const cleared={...omitted,requestId:crypto.randomUUID(),expectedRevision:3,invoiceNo:''};
  assert.equal((await post(handler,{...cleared,invoiceNo:7})).status,400);
  assert.equal((await post(handler,cleared)).status,201);
  assert.equal((await traceHistory())[0].invoice_no,'');
  assert.deepEqual(database.prepare('SELECT invoice_no FROM qc_manual_trace_forms WHERE root_id=? ORDER BY revision').all(first.rootId).map(row=>row.invoice_no),['','0007-R','0007-R','']);
  assert.equal(database.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
  assert.equal((await post(handler,{...input,requestId:crypto.randomUUID()})).status,409);
  user.roleTitle='سرپرست تولید';
  assert.equal((await post(handler,{...input,invoiceNo:'09',requestId:crypto.randomUUID(),rootId:first.rootId,expectedRevision:4})).status,403);
 }finally{Object.assign(user,original);database.close();}
});

test('recoded hemoclip trace revises one stable root and rejects a second root for the same Lot and counter',async()=>{
 await setup();
 const original={...user};
 try {
  Object.assign(user,{id:'QC-TEST',displayName:'بازرس آزمایشی',roleTitle:'مسئول QC'});
  const handler=await route('qc-trace-forms');
  const reportHandler=await route('qc-product-reports');
  for(const [size,name] of [['M','Medium'],['L','Large'],['XL','XLarge']]){
   const productId='PRD-HMC-'+size;
   database.prepare("INSERT INTO products(id,code,name,family,variant) VALUES(?,?,?,'هموکلیپس',?)").run(productId,'HMC-'+size,'هموکلیپس '+name,name);
   const input={requestId:crypto.randomUUID(),productId,sourceSheet:'هموکلیپس',invoiceNo:'00012',
    values:{A:{value:'CLIP-LOT-'+size},B:{value:'۱۴۰۵/۰۷/۰۱'},C:{value:'PLAN-1'},D:{value:'001'}}};
   const created=await post(handler,input);
   assert.equal(created.status,201,await created.clone().text());
   const first=await created.json();
   const reportInput={action:'create',productId,workDate:'1405/07/01',lotNumber:'CLIP-LOT-'+size};
   const oldReport=await post(reportHandler,{...reportInput,requestId:crypto.randomUUID()});
   assert.equal(oldReport.status,201,await oldReport.clone().text());
   const reportId=(await oldReport.json()).reportId;
   database.prepare('UPDATE products SET code=? WHERE id=?').run('HPA-'+size,productId);
   assert.equal((await (await post(handler,input)).json()).rootId,first.rootId);
   const [duplicate,otherDuplicate]=await Promise.all([post(handler,{...input,requestId:crypto.randomUUID()}),post(handler,{...input,requestId:crypto.randomUUID()})]);
   assert.deepEqual([duplicate.status,otherDuplicate.status],[409,409]);
   const correction=await post(handler,{...input,requestId:crypto.randomUUID(),rootId:first.rootId,expectedRevision:1});
   assert.equal(correction.status,201,await correction.clone().text());
   const rows=database.prepare('SELECT product_id,product_code,lot_number,invoice_no FROM qc_manual_trace_forms WHERE root_id=? ORDER BY revision').all(first.rootId);
   assert.deepEqual(rows.map(row=>[row.product_id,row.product_code,row.lot_number,row.invoice_no]),
    [[productId,'HMC-'+size,'CLIP-LOT-'+size,'00012'],[productId,'HPA-'+size,'CLIP-LOT-'+size,'00012']]);
   const newReport=await post(reportHandler,{...reportInput,lotNumber:'NEW-CLIP-LOT-'+size,requestId:crypto.randomUUID()});
   assert.equal(newReport.status,201,await newReport.clone().text());
   const next=await newReport.json(),priorReport=next.reports.find(row=>row.id===reportId),currentReport=next.reports.find(row=>row.id===next.reportId);
   assert.deepEqual([priorReport.product_code,currentReport.product_code],['HMC-'+size,'HPA-'+size]);
   assert.equal(priorReport.requiredOperations.length,2);
   assert.deepEqual(currentReport.requiredOperations,priorReport.requiredOperations);
  }
  assert.equal(database.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
 } finally {Object.assign(user,original);database.close();}
});

test('manual QC trace history pages all current roots and never returns superseded revisions',async()=>{
 await setup();
 try{
  const insert=database.prepare(`INSERT INTO qc_manual_trace_forms
   (id,root_id,revision,request_id,payload_hash,source_sheet,source_sha256,product_id,product_code,product_name,
    lot_number,production_date,plan_no,counter,values_json,created_by_user_id,created_by_name,created_at)
   VALUES (?,?,?,?,'hash','Test','sha','P-CLIP','TEST-CLIP','Test',?,'1405/07/03','PLAN',?,'{}','TEST','Test',?)`);
  for(let i=0;i<105;i++){
   const id=`TRACE-${String(i).padStart(3,'0')}`;
   insert.run(id,id,1,`REQ-${id}`,`LOT-${id}`,`C-${id}`,'2026-09-25 12:00:00');
  }
  insert.run('TRACE-REV','TRACE-000',2,'REQ-REV','LOT-TRACE-000','C-TRACE-000','2026-09-26 12:00:00');
  const handler=await route('qc-trace-forms');
  const all=[];let cursor=null;
  do{
   const query=cursor?`?cursorAt=${encodeURIComponent(cursor.createdAt)}&cursorId=${cursor.id}`:'';
   const response=await handler.GET(new Request(`http://test.invalid/api/qc-trace-forms${query}`));
   assert.equal(response.status,200);
   const page=await response.json();assert.ok(page.forms.length<=50);
   all.push(...page.forms);cursor=page.nextCursor;
  }while(cursor);
  assert.equal(all.length,105);
  assert.equal(new Set(all.map(row=>row.root_id)).size,105);
  assert.equal(all.find(row=>row.root_id==='TRACE-000').revision,2);
  assert.equal(all.some(row=>row.id==='TRACE-000'),false);
  assert.equal((await handler.GET(new Request('http://test.invalid/api/qc-trace-forms?cursorAt=x'))).status,400);
  allowed=false;
  assert.equal((await handler.GET(new Request('http://test.invalid/api/qc-trace-forms'))).status,403);
 }finally{allowed=true;database.close();}
});

test('product QC report saves operations progressively and finalizes only a complete draft',async()=>{
 await setup();
 const original={...user};
 try{
  Object.assign(user,{id:'QC-MANAGER',displayName:'سرپرست QC آزمایشی',roleTitle:'سرپرست QC'});
  database.exec(`INSERT INTO products(id,code,name,family,variant) VALUES('P-HMC','HMC-M','هموکلیپس Medium','هموکلیپس','Medium');
    INSERT INTO personnel(id,personnel_no,full_name,job_title) VALUES('P-OP','P-OP','اپراتور آزمایشی','مونتاژ');`);
  database.exec(await readFile(new URL('drizzle/0058_qc_in_process_operations.sql',root),'utf8'));
  const qc=await route('qc-inspections');
  const reportApi=await route('qc-product-reports');
  const candidates=database.prepare("SELECT id,module_pattern FROM qc_templates WHERE product_id='P-HMC' AND id LIKE 'QCT-SRC-%' ORDER BY module_pattern").all();
  assert.equal(candidates.length,2);
  for(const row of candidates)assert.equal((await post(qc,{action:'approve-template',templateId:row.id,sourceReference:'TEST ONLY FR-QC-02'})).status,201);
  user.roleTitle='مسئول QC';
  const created=await post(reportApi,{action:'create',requestId:crypto.randomUUID(),productId:'P-HMC',workDate:'1405/07/01',lotNumber:'LOT-HMC'});
  assert.equal(created.status,201,await created.clone().text());
  const draft=await created.json();const reportId=draft.reportId;
  assert.equal(draft.reports.find(row=>row.id===reportId).requiredOperations.length,2);
  assert.equal((await post(reportApi,{action:'finalize',reportId})).status,409);
  for(const row of candidates){
   const items=database.prepare('SELECT id,result_type,min_value,max_value FROM qc_template_items WHERE template_id=? ORDER BY sort_order').all(row.id);
   const fields=JSON.parse(database.prepare('SELECT layout_json FROM qc_templates WHERE id=?').get(row.id).layout_json).scrapFields||[];
   const requestId=crypto.randomUUID();
   const body={action:'inspect-entity',stage:'in_process',productId:'P-HMC',moduleName:row.module_pattern,
     reportId,requestId,invoiceNo:'00018',sourceOperatorPersonnelId:'P-OP',productionDate:'1405/07/01',receivedQty:10,
     sampleSize:1,acceptedQty:1,rejectedQty:0,repairQty:0,repairCorrectedQty:0,
     visits:[{inspectionDate:'1405/07/01',inspectionTime:'08:00',sampleSize:1}],
     scrapDetails:fields.map(field=>({label:field.label,catalogItemId:'',quantity:0})),
     results:items.map(item=>({visitNo:0,templateItemId:item.id,resultValue:item.result_type==='number'?String(item.min_value??item.max_value??0):'',status:'pass'}))};
   const saved=await post(qc,body);assert.equal(saved.status,201,await saved.clone().text());
   assert.equal((await post(qc,body)).status,200,'lost response must replay without duplicate inspection');
   assert.equal((await post(qc,{...body,invoiceNo:'00019'})).status,409,'same request cannot change a recorded invoice');
   assert.equal(database.prepare('SELECT COUNT(*) n FROM qc_product_report_inspections WHERE report_id=? AND operation_name=?').get(reportId,row.module_pattern).n,1);
  }
  const history=await (await qc.GET(new Request('http://test.invalid/api/qc-inspections?history=1&stage=in_process'))).json();
  assert.deepEqual(history.inspections.map(({invoiceNo,lotNumber})=>[invoiceNo,lotNumber]),[['00018','LOT-HMC'],['00018','LOT-HMC']]);
  const finalized=await post(reportApi,{action:'finalize',reportId});
  assert.equal(finalized.status,200,await finalized.clone().text());
  assert.equal(database.prepare('SELECT status,overall_result FROM qc_product_reports WHERE id=?').get(reportId).status,'final');
  assert.equal((await post(reportApi,{action:'finalize',reportId})).status,200);
  assert.equal(database.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='finalize' AND entity_id=?").get(reportId).n,1);
  assert.throws(()=>database.prepare("UPDATE qc_product_reports SET status='draft' WHERE id=?").run(reportId),/QC_REPORT_FINALIZED/);
 }finally{Object.assign(user,original);database.close();}
});

test('product QC reports page older forms within the selected product and retain linked inspections',async()=>{
 await setup();
 try{
  const insert=database.prepare(`INSERT INTO qc_product_reports
   (id,request_id,payload_hash,product_id,product_code,product_name,work_date,required_operations_json,
    created_by_user_id,created_by_name,created_at)
   VALUES (?,?, 'hash',?,?, 'Test product','1405/07/03','["Module"]','TEST','Test',?)`);
  for(let i=0;i<305;i++){
   const id=`OTHER-${String(i).padStart(3,'0')}`;
   insert.run(id,`REQ-${id}`,'OTHER','OTHER','2026-09-25 12:00:00');
  }
  for(let i=0;i<55;i++){
   const id=`CLIP-${String(i).padStart(3,'0')}`;
   insert.run(id,`REQ-${id}`,'P-CLIP','TEST-CLIP','2026-09-24 12:00:00');
  }
  database.prepare(`INSERT INTO qc_inspections (id,inspection_no,template_id,template_name,stage,product_name,module_name,result,inspected_by_user_id,inspected_by_name)
   VALUES ('QC-OLD','QC-OLD','T','T','in_process','Test product','Module','pass','TEST','Test')`).run();
  database.prepare(`INSERT INTO qc_product_report_inspections
   (report_id,operation_name,revision,inspection_id,request_id,payload_hash,created_by_user_id)
   VALUES ('CLIP-000','Module',1,'QC-OLD','REQ-LINK','hash','TEST')`).run();
  const handler=await route('qc-product-reports');
  const endpoint='http://test.invalid/api/qc-product-reports?productId=P-CLIP';
  const first=await (await handler.GET(new Request(endpoint))).json();
  assert.equal(first.reports.length,50);assert.ok(first.nextCursor);
  const second=await (await handler.GET(new Request(`${endpoint}&cursorAt=${encodeURIComponent(first.nextCursor.createdAt)}&cursorId=${first.nextCursor.id}`))).json();
  assert.equal(second.reports.length,5);assert.equal(second.nextCursor,null);
  assert.equal(new Set([...first.reports,...second.reports].map(row=>row.id)).size,55);
  assert.deepEqual(second.links.filter(row=>row.reportId==='CLIP-000').map(row=>row.inspectionNo),['QC-OLD']);
  const exact=await (await handler.GET(new Request('http://test.invalid/api/qc-product-reports?reportId=CLIP-000'))).json();
  assert.deepEqual(exact.reports.map(row=>row.id),['CLIP-000']);
  assert.deepEqual(exact.links.map(row=>row.inspectionNo),['QC-OLD']);
  assert.equal((await handler.GET(new Request(`${endpoint}&cursorAt=x`))).status,400);
  allowed=false;assert.equal((await handler.GET(new Request(endpoint))).status,403);
 }finally{allowed=true;database.close();}
});

test('supervisor module edits preserve the record and append before/after with optimistic conflict protection',async()=>{
 await setup();try{
  database.exec("INSERT INTO warehouses(id,code,name) VALUES('STP-W','WH-ASSEMBLY','آزمون مونتاژ');INSERT INTO products(id,code,name,family,variant) VALUES('STP-P','STP-TEST','استپلر 60P','استپلر','60P');");
  const stage=STAPLER_STAGES[0];for(const [i,input] of stage.inputs.entries()){database.prepare("INSERT INTO inventory_catalog(id,code,name) VALUES(?,?,?)").run('C'+i,'C'+i,input.name);database.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,current_qty) VALUES(?,'STP-W',?,?,1000)").run('I'+i,'C'+i,input.name);}
  applyLegacyModuleColumns(database);
  const api=await route('module-records');const created=await post(api,{operatorName:'Test only',productName:'استپلر 60P',moduleName:stage.name,workDate:'1405/06/20',totalCount:10,healthyCount:9,repairPendingCount:1,startTime:'08:00',endTime:'09:00'});assert.equal(created.status,201);const id=database.prepare('SELECT id FROM module_records').get().id;
  const edit={action:'update',id,expectedRevision:0,reason:'اصلاح واقعی آزمون محلی',workDate:'1405/06/20',totalCount:20,healthyCount:18,repairPendingCount:2,repairedCount:1,washingCount:0,downtimeMinutes:5,startTime:'08:00',endTime:'09:00',notes:'اصلاح آمار'};
  const saved=await post(api,edit);assert.equal(saved.status,200,await saved.clone().text());assert.equal(database.prepare('SELECT total_count FROM module_records').get().total_count,20);
  const revision=database.prepare('SELECT * FROM production_record_revisions').get();assert.equal(JSON.parse(revision.before_data).total_count,10);assert.equal(JSON.parse(revision.after_data).total_count,20);assert.equal(revision.created_by_user_id,user.id);
  assert.equal((await post(api,edit)).status,409);const rows=(await(await api.GET(new Request('http://test.invalid'))).json()).records;assert.equal(rows[0].revision,1);assert.equal(JSON.parse(rows[0].editHistory).length,1);
  assert.throws(()=>database.exec("DELETE FROM production_record_revisions"),/IMMUTABLE/);
  allowed=false;assert.equal((await post(api,{...edit,expectedRevision:1})).status,403);
 }finally{database.close();}
});

test('stapler module edits compensate real inputs and WIP without duplicate net consumption or negative stock',async()=>{
 await setup();try{
  database.exec("INSERT INTO warehouses(id,code,name) VALUES('STP-W','WH-ASSEMBLY','آزمون مونتاژ');INSERT INTO products(id,code,name,family,variant) VALUES('STP-P','STP-TEST','استپلر 60P','استپلر','60P');");
  const stage=STAPLER_STAGES[0];for(const [i,input] of stage.inputs.entries()){database.prepare("INSERT INTO inventory_catalog(id,code,name) VALUES(?,?,?)").run('C'+i,'C'+i,input.name);database.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,current_qty) VALUES(?,'STP-W',?,?,1000)").run('I'+i,'C'+i,input.name);}
  const api=await route('module-records');const response=await post(api,{operatorName:'Test only',productName:'استپلر 60P',moduleName:stage.name,workDate:'1405/06/20',totalCount:10,healthyCount:9,repairPendingCount:1,startTime:'08:00',endTime:'09:00'});assert.equal(response.status,201,await response.clone().text());const id=database.prepare('SELECT id FROM module_records').get().id;
  const edit={action:'update',id,expectedRevision:0,reason:'اصلاح شمارش تولید محلی',workDate:'1405/06/20',totalCount:20,healthyCount:18,repairPendingCount:2,repairedCount:0,washingCount:0,downtimeMinutes:0,startTime:'08:00',endTime:'09:00'};
  const saved=await post(api,edit);assert.equal(saved.status,200,await saved.clone().text());assert.equal(database.prepare("SELECT current_qty n FROM inventory_items WHERE id='I0'").get().n,700);
  assert.equal(database.prepare("SELECT -SUM(quantity) n FROM inventory_movements WHERE item_id='I0' AND movement_type='production_consume'").get().n,300);
  assert.equal(database.prepare("SELECT current_qty n FROM inventory_items WHERE catalog_item_id='CAT-WIP-STP-PUSHER'").get().n,18);
  const monthlyApi=await route('monthly-closing');
  const monthlyRequest=()=>new Request('http://test.invalid?month='+encodeURIComponent('شهریور 1405'));
  assert.equal((await monthlyApi.GET(monthlyRequest())).status,403,'monthly reports require the explicit grant');
  user.permissions.push({viewId:'plan:monthly',canView:1});
  const monthlyResponse=await monthlyApi.GET(monthlyRequest());
  assert.equal(monthlyResponse.status,200,await monthlyResponse.clone().text());
  const monthly=await monthlyResponse.json();user.permissions=user.permissions.filter(row=>row.viewId!=='plan:monthly');
  assert.equal(monthly.report.materials.find(row=>row.itemName===stage.inputs[0].name).quantity,300,'monthly report uses net corrected consumption');
  const lot=database.prepare("SELECT lot_number FROM inventory_items WHERE catalog_item_id='CAT-WIP-STP-PUSHER'").get().lot_number;
  const traceResponse=await(await route('lot-traceability')).GET(new Request('http://test.invalid?lot='+encodeURIComponent(lot)));assert.equal(traceResponse.status,200,await traceResponse.clone().text());const trace=await traceResponse.json();assert.equal(trace.trace.inputs.assemblyParts.find(row=>row.itemName===stage.inputs[0].name).quantity,300);
  const snapshot=()=>Object.fromEntries(['inventory_items','inventory_movements','module_records','production_record_revisions']
    .map(table=>[table,database.prepare(`SELECT * FROM ${table} ORDER BY id`).all()]));
  const before=snapshot();
  const bad=await post(api,{...edit,expectedRevision:1,totalCount:1000,healthyCount:1000,repairPendingCount:0});
  assert.equal(bad.status,400,await bad.clone().text());
  const {issues}=await bad.json();
  assert.deepEqual(issues.map(issue=>issue.match(/«([^»]+)»/)?.[1]),['پوشر سه دندانه چپ','پوشر سه دندانه راست']);
  assert.ok(issues.every(issue=>issue.includes('کسری')));
  assert.deepEqual(snapshot(),before);
 }finally{delete user.permissions;database.close();}
});

test('needle robot resolves approved missing WIP identity without inventing a stock balance',async()=>{
 await setup();try{
  database.exec("INSERT INTO products(id,code,name,family,variant) VALUES('STP-P','STP-TEST','استپلر 60P','استپلر','60P')");
  database.exec("INSERT INTO warehouses(id,code,name) VALUES('STP-W','WH-ASSEMBLY','آزمون مونتاژ');");
  const stage=STAPLER_STAGES.find(s=>s.id==='needle-robot');for(const [i,input] of stage.inputs.filter(i=>i.kind==='consume').entries()){database.prepare('INSERT INTO inventory_catalog(id,code,name) VALUES(?,?,?)').run('C'+i,'C'+i,input.name);}
  const snapshot=()=>Object.fromEntries(['inventory_catalog','inventory_items','inventory_movements'].map(table=>[table,database.prepare(`SELECT * FROM ${table} ORDER BY id`).all()]));
  const beforePreview=snapshot();
  const response=await post(await route('module-records'),{action:'preview-inventory',productName:'استپلر 60P',moduleName:stage.name,totalCount:1,healthyCount:1,wasteRows:[]});const body=await response.json();assert.equal(response.status,200);assert.ok(body.preview.inputs.some(i=>i.name==='ربات پوشر'&&i.availableQty===0));assert.ok(!body.preview.issues.some(s=>s.includes('نگاشت کالای')));assert.equal(database.prepare("SELECT COUNT(*) n FROM inventory_catalog WHERE code='WIP-STP-PUSHER'").get().n,0);
  assert.deepEqual(snapshot(),beforePreview);
 }finally{database.close();}
});

test('new operation scope, independent leak defects and QC pusher scrap are validated on the API',async()=>{
 await setup();try{
  database.exec("INSERT INTO products(id,code,name,family,variant) VALUES('TROCAR-10','TEST-TROCAR-10','تروکار 10 دوقلو','تروکار','10')");
  const api=await route('module-records');const base={operatorName:'Test only',productName:'تروکار 10',moduleName:'تست نشتی',workDate:'1405/06/20',totalCount:10,healthyCount:8,repairPendingCount:2,startTime:'08:00',endTime:'09:00',defectRows:[{reason:'نشتی کانولا',count:1},{reason:'نشتی اولتراسونیک',count:2}]};
  const saved=await post(api,base);assert.equal(saved.status,201,await saved.clone().text());const details=JSON.parse(database.prepare('SELECT details_json FROM record_operation_details').get().details_json);assert.deepEqual(details.defectRows,base.defectRows);
  const wrongProduct=await post(api,{...base,productName:'هموکلیپس Large'});assert.equal(wrongProduct.status,422);assert.equal((await wrongProduct.json()).code,'MODULE_OPERATIONAL_ROUTE_REQUIRED');assert.equal(database.prepare('SELECT COUNT(*) AS n FROM module_records').get().n,1);
  assert.equal((await post(api,{...base,defectRows:[{reason:'نشتی کانولا',count:11}]})).status,400);
  database.exec("INSERT INTO products(id,code,name,family,variant) VALUES('STP-P','STP-TEST','استپلر 60P','استپلر','60P');INSERT INTO warehouses(id,code,name) VALUES('STP-W','WH-ASSEMBLY','آزمون مونتاژ');INSERT INTO inventory_catalog(id,code,name) VALUES('C','ES012','پوشر AZ چپ');INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,current_qty) VALUES('I','STP-W','C','پوشر AZ چپ',555);");
  const waste=await post(api,{...base,productName:'استپلر 60P',moduleName:'QC پوشر',defectRows:[],wasteRows:[{part:'پوشر سه دندانه چپ',count:2,reason:'شکستگی',detail:''}]});assert.equal(waste.status,201,await waste.clone().text());assert.equal(database.prepare("SELECT current_qty n FROM inventory_items WHERE id='I'").get().n,553);
  const qid=database.prepare("SELECT id FROM module_records WHERE module_name='QC پوشر'").get().id;
  const corrected=await post(api,{action:'update',id:qid,expectedRevision:0,reason:'اصلاح ضایعات فقط در آزمون',workDate:'1405/06/20',totalCount:10,healthyCount:8,repairPendingCount:2,repairedCount:0,washingCount:0,downtimeMinutes:0,startTime:'08:00',endTime:'09:00',wasteRows:[{part:'پوشر سه دندانه چپ',count:3,reason:'شکستگی',detail:''}]});assert.equal(corrected.status,200,await corrected.clone().text());assert.equal(database.prepare("SELECT current_qty n FROM inventory_items WHERE id='I'").get().n,552);
 }finally{database.close();}
});

test('optical output may precede its scheduled date, derives product details, and still rejects future production',async()=>{
 await setup();try{
  database.exec(`UPDATE products SET name='تروکار 12 اپتیک',variant='اپتیک' WHERE id='P-CLIP';INSERT INTO warehouses(id,code,name) VALUES('PACK','WH-PACK','آزمون بسته‌بندی');INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) VALUES('OPT','WO-OPT','PLAN-OPT','PLAN-OPT','تروکار 12 اپتیک','B-CLIP',1,'1405/07/25',100,'Test','TEST','Test');`);
  const api=await route('workflow-records');const body={formType:'production',productionOrderId:'OPT',planId:'PLAN-OPT',planCode:'PLAN-OPT',productName:'تروکار 12 اپتیک',bomRevisionId:'B-CLIP',bomRevisionNo:1,workDate:'1405/07/23',totalCount:1,acceptedCount:1,repairedCount:0,scrapCount:0,rejectedCount:0,outputWarehouseId:'PACK',outputLotNumber:'LOCAL-OPT',productSize:'FAKE',exitDate:'1405/07/23'};
  const saved=await post(api,body);assert.equal(saved.status,201,await saved.clone().text());const detail=JSON.parse(database.prepare('SELECT details_json FROM record_operation_details').get().details_json);assert.equal(detail.productSize,'اپتیک');assert.equal(detail.exitDate,'');assert.equal(database.prepare('SELECT item_name FROM quality_releases').get().item_name,'تروکار 12 اپتیک');assert.equal(database.prepare('SELECT shift FROM workflow_records').get().shift,'');assert.equal((await post(api,{...body,workDate:'1406/01/01'})).status,400);
 }finally{database.close();}
});

test('legacy module correction notes retain the original actor check without a missing creator column',async()=>{
 await setup();const originalId=user.id;try{
  database.exec("INSERT INTO warehouses(id,code,name) VALUES('STP-W','WH-ASSEMBLY','آزمون مونتاژ');INSERT INTO products(id,code,name,family,variant) VALUES('STP-P','STP-TEST','استپلر 60P','استپلر','60P');");
  const stage=STAPLER_STAGES[0];for(const [i,input] of stage.inputs.entries()){database.prepare("INSERT INTO inventory_catalog(id,code,name) VALUES(?,?,?)").run('C'+i,'C'+i,input.name);database.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,current_qty) VALUES(?,'STP-W',?,?,1000)").run('I'+i,'C'+i,input.name);}
  assert.equal((await post(await route('module-records'),{operatorName:'Test only',productName:'استپلر 60P',moduleName:stage.name,workDate:'1405/06/20',totalCount:10,healthyCount:9,repairPendingCount:1,startTime:'08:00',endTime:'09:00'})).status,201);
  const id=database.prepare('SELECT id FROM module_records').get().id,api=await route('form-corrections');
  const columns=database.prepare('PRAGMA table_info(module_records)').all().map(row=>row.name);
  assert.ok(columns.includes('operator_user_id'));assert.ok(!columns.includes('created_by_user_id'));
  assert.equal(database.prepare('SELECT operator_user_id id FROM module_records WHERE id=?').get(id).id,originalId);
  assert.equal((await post(api,{sourceType:'module',sourceId:id,reason:'یادداشت اصلاحی آزمون محلی'})).status,201);
  const beforeDenied=database.prepare('SELECT * FROM form_corrections ORDER BY id').all();user.id='OTHER';
  assert.equal((await post(api,{sourceType:'module',sourceId:id,reason:'تلاش کاربر دیگر'})).status,403);
  assert.equal(database.prepare('SELECT COUNT(*) n FROM form_corrections').get().n,1);
  assert.deepEqual(database.prepare('SELECT * FROM form_corrections ORDER BY id').all(),beforeDenied);
 }finally{user.id=originalId;database.close();}
});


test('component leak totals, needle QC scrap, jaw condition and disassembly persist through the API',async()=>{
 await setup();try{
  database.exec("INSERT INTO products(id,code,name,family,variant) VALUES('TR','TR-TEST','تروکار 10 سینگل','تروکار','10'),('STP-P','STP-TEST','استپلر 60P','استپلر','60P');");
  const snapshot=()=>Object.fromEntries(['module_records','record_operation_details','inventory_items','inventory_movements'].map(table=>[table,database.prepare(`SELECT * FROM ${table} ORDER BY ${table==='record_operation_details'?'record_id':'id'}`).all()]));
  const api=await route('module-records'),base={operatorName:'Test only',workDate:'1405/07/01',productName:'تروکار 10',moduleName:'تست نشتی',totalCount:12,healthyCount:9,repairPendingCount:3,startTime:'08:00',endTime:'09:00',leakTests:[{part:'canula',totalCount:10,leakCount:2},{part:'ultrasonic',totalCount:2,leakCount:1}],defectRows:[{reason:'نشتی کانولا',count:2},{reason:'نشتی اولتراسونیک',count:1}]};
  const r=await post(api,base);assert.equal(r.status,201,await r.clone().text());assert.deepEqual(JSON.parse(database.prepare('SELECT details_json FROM record_operation_details').get().details_json).leakTests,base.leakTests);
  const beforeBad=snapshot();
  const bad=await post(api,{...base,leakTests:[base.leakTests[0],{part:'ultrasonic',totalCount:2,leakCount:3}]});assert.equal(bad.status,400);assert.match((await bad.json()).error,/اولتراسونیک/);
  assert.deepEqual(snapshot(),beforeBad);
  database.exec("INSERT INTO warehouses(id,code,name) VALUES('AS','WH-ASSEMBLY','TEST');INSERT INTO inventory_catalog(id,code,name) VALUES('N','ES005','منگنه استپلر C سایز 3');INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,current_qty) VALUES('NI','AS','N','منگنه استپلر C سایز 3',100);");
  const needleData={...base,productName:'استپلر 60P',moduleName:'QC سوزن',needleType:'final',leakTests:undefined,defectRows:[],wasteRows:[{part:'منگنه استپلر سایز 3',count:2,reason:'کج شدن',detail:''}]};
  const beforeRetired=snapshot();
  const retired=await post(api,needleData);
  assert.equal(retired.status,422);
  assert.equal((await retired.json()).code,'MODULE_OPTION_RETIRED');
  assert.deepEqual(snapshot(),beforeRetired);
  database.prepare(`INSERT INTO module_records(id,work_date,operator_name,operator_user_id,module_name,product_name,
    work_order,total_count,healthy_count,start_time,end_time,actual_minutes,scrap_details,scrap_count)
    VALUES('LEGACY-NEEDLE',?,?,?,?,?,'',12,12,'08:00','09:00',60,?,1)`)
    .run(base.workDate,base.operatorName,user.id,needleData.moduleName,needleData.productName,encodeModuleDetails([],[{...needleData.wasteRows[0],count:1}]));
  // The original QC record consumed one staple. Revising its scrap to two must debit only the difference.
  database.exec("UPDATE inventory_items SET current_qty=99 WHERE id='NI'");
  database.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,movement_date,reference_no,created_by_user_id,created_by_name)
    VALUES('HISTORICAL-NEEDLE-WASTE','production_consume','AS','NI','منگنه استپلر C سایز 3','عدد',-1,?,'LEGACY-NEEDLE',?,?)`).run(base.workDate,user.id,user.displayName);
  const revised=await post(api,{...needleData,repairedCount:0,washingCount:0,downtimeMinutes:0,action:'update',id:'LEGACY-NEEDLE',expectedRevision:0,reason:'ثبت ضایعات شمارش‌شده در سابقه سوزن'});
  assert.equal(revised.status,200,await revised.clone().text());
  const savedWaste=database.prepare("SELECT scrap_details FROM module_records WHERE id='LEGACY-NEEDLE'").get().scrap_details;
  assert.deepEqual(decodeModuleDetails(savedWaste).waste,[{...needleData.wasteRows[0],kind:'waste'}]);
  assert.equal(database.prepare("SELECT current_qty n FROM inventory_items WHERE id='NI'").get().n,98);
  assert.equal(database.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE movement_type='production_output'").get().n,0);
  const final=await post(api,{...base,productName:'استپلر 60P',moduleName:'QC مرحلهٔ نهایی',leakTests:undefined,defectRows:[],jawCondition:'disassembled'});assert.equal(final.status,201,await final.clone().text());const fid=(await final.json()).record.id;assert.equal(JSON.parse(database.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(fid).details_json).jawCondition,'disassembled');
  const beforeInvalidFinal=snapshot();
  assert.equal((await post(api,{...base,productName:'استپلر 60P',moduleName:'QC مرحلهٔ نهایی',leakTests:undefined,defectRows:[]})).status,400);
  assert.deepEqual(snapshot(),beforeInvalidFinal);
  const support=await post(api,{...base,activityType:'support',activityName:'دمونتاژ ماندرن',moduleName:'',defectRows:[],leakTests:undefined,disassemblySize:'12'});assert.equal(support.status,201,await support.clone().text());const sid=(await support.json()).record.id;assert.equal(JSON.parse(database.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(sid).details_json).disassemblySize,'12');assert.equal(database.prepare('SELECT total_count n FROM module_records WHERE id=?').get(sid).n,0);
 }finally{database.close();}
});

test('module revision changes operator, module and helpers with before-after history and no invented legacy stock',async()=>{
 await setup();try{
  const api=await route('module-records');database.exec("INSERT INTO personnel(id,personnel_no,full_name) VALUES('P1','1','اپراتور محلی'),('P2','2','کمکی محلی');INSERT INTO products(id,code,name,family,variant) VALUES('TR','TR-TEST','تروکار 10 سینگل','تروکار','10');");
  const created=await post(api,{operatorName:'Test only',productName:'هموکلیپس Large',moduleName:'QC کلیپس',workDate:'1405/07/01',totalCount:4,healthyCount:4,repairPendingCount:0,startTime:'08:00',endTime:'09:00'});assert.equal(created.status,201,await created.clone().text());const id=(await created.json()).record.id;
  const change={action:'update',id,expectedRevision:0,reason:'اصلاح هویت فقط در آزمون محلی',operatorPersonnelId:'P1',productName:'تروکار 10',moduleName:'تست نشتی',workDate:'1405/07/01',totalCount:5,healthyCount:4,repairPendingCount:1,repairedCount:0,washingCount:0,downtimeMinutes:0,startTime:'08:00',endTime:'09:30',leakTests:[{part:'canula',totalCount:3,leakCount:1},{part:'ultrasonic',totalCount:2,leakCount:0}],defectRows:[{reason:'نشتی کانولا',count:1}],helpers:[{personnelId:'P2',startTime:'08:10',endTime:'09:00',downtimeMinutes:0}],wasteRows:[],returnRows:[]};
  const edited=await post(api,change);assert.equal(edited.status,200,await edited.clone().text());const row=database.prepare('SELECT * FROM module_records WHERE id=?').get(id);assert.equal(row.operator_name,'اپراتور محلی');assert.equal(row.module_name,'تست نشتی');assert.equal(row.product_name,'تروکار 10');assert.equal(database.prepare('SELECT COUNT(*) n FROM module_record_helpers WHERE module_record_id=?').get(id).n,1);const audit=database.prepare('SELECT before_data,after_data FROM production_record_revisions WHERE source_id=?').get(id);assert.equal(JSON.parse(audit.before_data).operator_name,'Test only');assert.equal(JSON.parse(audit.after_data).module_name,'تست نشتی');assert.equal(database.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
  assert.equal((await post(api,{...change,operatorPersonnelId:'UNKNOWN',expectedRevision:1})).status,400);assert.equal((await post(api,{...change,expectedRevision:1,helpers:[change.helpers[0],change.helpers[0]]})).status,400);const stale=await post(api,change);assert.notEqual(stale.status,200);assert.equal(database.prepare('SELECT COUNT(*) n FROM production_record_revisions').get().n,1);
 }finally{database.close();}
});

test('changing a stock-producing module compensates its old inputs and output, then refuses downstream-consumed output',async()=>{
 await setup();try{
  const api=await route('module-records');database.exec("INSERT INTO products(id,code,name,family,variant) VALUES('SP','SP-TEST','استپلر 60P','استپلر','60P');INSERT INTO warehouses(id,code,name) VALUES('AS','WH-ASSEMBLY','TEST');");
  const stages=['pre-h','pre-anvil'].map(id=>STAPLER_STAGES.find(s=>s.id===id));const inputs=[...new Set(stages.flatMap(s=>s.inputs.map(r=>r.name)))];inputs.forEach((name,i)=>{database.prepare('INSERT INTO inventory_catalog(id,code,name) VALUES(?,?,?)').run('C'+i,'T'+i,name);database.prepare('INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,current_qty) VALUES(?,?,?,?,20)').run('I'+i,'AS','C'+i,name);});
  const base={operatorName:'Test only',productName:'استپلر 60P',workDate:'1405/07/01',moduleName:stages[0].name,totalCount:2,healthyCount:2,repairPendingCount:0,startTime:'08:00',endTime:'09:00'};const saved=await post(api,base);assert.equal(saved.status,201,await saved.clone().text());const id=(await saved.json()).record.id;
  const edit={...base,action:'update',id,expectedRevision:0,reason:'تغییر ماژول فقط در آزمون محلی',moduleName:stages[1].name,repairedCount:0,washingCount:0,downtimeMinutes:0,wasteRows:[],returnRows:[]};const r=await post(api,edit);assert.equal(r.status,200,await r.clone().text());
  for(const item of stages[0].inputs){const qty=database.prepare('SELECT current_qty q FROM inventory_items WHERE item_name=?').get(item.name).q;assert.equal(qty,20);}
  const old=database.prepare("SELECT i.id,i.current_qty q FROM inventory_items i JOIN inventory_catalog c ON c.id=i.catalog_item_id WHERE c.code='WIP-STP-H'").get();assert.equal(old.q,0);const now=database.prepare("SELECT i.id,i.current_qty q FROM inventory_items i JOIN inventory_catalog c ON c.id=i.catalog_item_id WHERE c.code='WIP-STP-ANVIL'").get();assert.equal(now.q,2);
  database.prepare('UPDATE inventory_items SET current_qty=1 WHERE id=?').run(now.id);database.prepare("INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,movement_date,reference_no,created_by_user_id,created_by_name) VALUES('OTHER','production_consume','AS',?,'TEST','عدد',-1,'1405/07/01','DOWNSTREAM','TEST','TEST')").run(now.id);
  const before=JSON.stringify(database.prepare('SELECT * FROM inventory_items ORDER BY id').all()),bad=await post(api,{...edit,expectedRevision:1,moduleName:stages[0].name});assert.equal(bad.status,409,await bad.clone().text());assert.equal(JSON.stringify(database.prepare('SELECT * FROM inventory_items ORDER BY id').all()),before);assert.equal(database.prepare('SELECT COUNT(*) n FROM production_record_revisions').get().n,1);
 }finally{database.close();}
});


test('Azizi sees and registers Yazdan open orders without gaining other executors or close authority',async()=>{
 await setup();const previous={...user};try{
  database.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-yazdan','yazdan-test','یزدان محلی','سرپرست تولید'),('usr-azizi','azizi-test','عزیزی محلی','کمک سرپرست تولید');INSERT INTO warehouses(id,code,name) VALUES('PACK','WH-PACK','TEST'),('PACK-OUT','PACKING','TEST OUTPUT');UPDATE products SET name='تروکار 12 اپتیک',variant='اپتیک' WHERE id='P-CLIP';");
  for(const [id,name,status]of [['Y','یزدان محلی','released'],['A','عزیزی محلی','released'],['OTHER','مجری دیگر','released'],['OLD','یزدان محلی','closed']])database.prepare("INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,status,created_by_user_id,created_by_name) VALUES(?,?,'PLAN','PLAN','تروکار 12 اپتیک','B-CLIP',1,'1405/07/25',10,?,?,'TEST','TEST')").run(id,'WO-'+id,name,status);
  Object.assign(user,{id:'usr-azizi',displayName:'عزیزی محلی',roleTitle:'کمک سرپرست تولید'});const orders=await route('production-orders');assert.equal((await post(orders,{action:'close',id:'Y',completedDate:'1405/07/26'})).status,403);const list=await orders.GET(new Request('http://test.invalid'));assert.equal(list.status,200,await list.clone().text());assert.deepEqual((await list.json()).orders.map(o=>o.id).sort(),['A','Y']);
  assert.equal((await post(orders,{action:'close',id:'Y',completedDate:'1405/07/26'})).status,403);
  const api=await route('workflow-records'),body={formType:'production',productionOrderId:'Y',planId:'PLAN',planCode:'PLAN',productName:'تروکار 12 اپتیک',bomRevisionId:'B-CLIP',bomRevisionNo:1,workDate:'1405/07/24',totalCount:1,acceptedCount:1,repairedCount:0,scrapCount:0,rejectedCount:0,outputWarehouseId:'PACK-OUT',outputLotNumber:'COPY-ONLY',counter:'COUNTER-COPY'};
  const saved=await post(api,body);assert.equal(saved.status,201,await saved.clone().text());const denied=await post(api,{...body,productionOrderId:'OTHER'});assert.equal(denied.status,403);assert.equal(database.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,1);
  Object.assign(user,{id:'OTHER',displayName:'مجری دیگر',roleTitle:'سرپرست تولید'});assert.deepEqual((await(await orders.GET(new Request('http://test.invalid'))).json()).orders.map(o=>o.id),['OTHER']);
 }finally{Object.assign(user,previous);database.close();}
});

test('payroll save import and repeat save retain authoritative report penalties without trusting client totals or duplicating deductions',async()=>{
 await setup();const api=await route('payroll');await api.GET(new Request('http://test.invalid/api/payroll'));
 database.exec("INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title) VALUES('usr-azizi','test-azizi','خانم عزیزی','کمک‌سرپرست تولید');INSERT OR IGNORE INTO personnel(id,personnel_no,full_name) VALUES('PER-HR-005','TEST-HR5','مژگان عزیزی')");
 const {ensureReportPenaltySchema,postDailyReportPenalties}=await import('../app/lib/daily-report-penalties.mjs');await ensureReportPenaltySchema(d1());
 database.exec("INSERT INTO daily_report_breaches(id,user_id,report_date,deadline_at,detected_at) VALUES('B','usr-azizi','2026-10-19','2026-10-19T16:30:00Z','test')");await postDailyReportPenalties(d1(),new Date('2026-10-19T18:00:00Z'));
 const data={action:'save-payroll',personnelId:'PER-HR-005',periodLabel:'1405/07',workDays:30,baseSalary:20000000,disciplinaryFine:100000,dailyReportFine:0,totalDeductions:0,netPay:99999999};
 for(let i=0;i<2;i++){const r=await post(api,data),d=await r.json();assert.equal(r.status,200,d.error);const row=database.prepare("SELECT * FROM payroll_entries WHERE personnel_id='PER-HR-005'").get();assert.equal(row.daily_report_fine,2000000);assert.equal(row.total_deductions,2100000);assert.equal(row.net_pay,row.gross_pay-2100000);}
 const r=await post(api,{action:'import-payroll',periodLabel:'1405/07',sourceFile:'local',rows:[{personnelNo:'TEST-HR5',personnelName:'مژگان عزیزی',workDays:30,baseSalary:20000000,disciplinaryFine:100000}]});assert.equal(r.status,200,(await r.json()).error);assert.equal(database.prepare("SELECT daily_report_fine FROM payroll_entries WHERE personnel_id='PER-HR-005'").get().daily_report_fine,2000000);
});


test('cleanroom preparation adjusts legacy quantity, omits undelivered rows with audit and preserves receipts atomically',async()=>{
 await setup();const role=user.roleTitle,oldId=user.id;
 try{
 database.exec("INSERT INTO warehouses(id,code,name,warehouse_type) VALUES('W-CLEAN','WH-CLEAN','Clean','cleanroom'),('W-ASSEMBLY','WH-ASSEMBLY','Assembly','assembly')");
    seedCleanroomCustody();
 database.exec("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('I-A','W-CLEAN','Part A','عدد',100,'LOT-A'),('I-B','W-CLEAN','Part B','عدد',50,'LOT-B')");
 const api=await route('cleanroom-material-requests');
 const create=async()=>{const r=await post(api,{action:'create',neededDate:'1405/06/15',lines:[{inventoryItemId:'I-A'},{inventoryItemId:'I-B'}]});assert.equal(r.status,200);const data=await r.json();return data.requests.find(x=>x.id===data.documentId);};
 const r=await create(),a=r.lines.find(l=>l.itemName==='Part A'),b=r.lines.find(l=>l.itemName==='Part B');
 database.prepare('UPDATE cleanroom_material_request_lines SET requested_qty=2 WHERE id=?').run(a.id);
 user.roleTitle='برنامه‌ریزی';user.id='usr-vahedi';
 const delivery={action:'deliver',requestId:r.id,deliveryDate:'1405/06/15',fulfillments:[{lineId:a.id,inventoryItemId:'I-A',quantity:7}],omittedLineIds:[b.id]};
 assert.equal((await post(api,{...delivery,omittedLineIds:[a.id]})).status,400);
 const result=await post(api,delivery);assert.equal(result.status,200,await result.clone().text());
 assert.equal(database.prepare('SELECT delivered_qty n FROM cleanroom_material_request_lines WHERE id=?').get(a.id).n,7);
 assert.equal(database.prepare('SELECT COUNT(*) n FROM cleanroom_material_request_lines WHERE request_id=?').get(r.id).n,2);
 assert.equal(database.prepare('SELECT COUNT(*) n FROM cleanroom_material_request_omissions WHERE line_id=?').get(b.id).n,1);
 assert.equal(database.prepare('SELECT status FROM cleanroom_material_requests WHERE id=?').get(r.id).status,'delivered');
 assert.equal(database.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,2);
 const page=await(await api.GET(new Request('http://test.invalid?section=requests'))).json();
 assert.equal(Boolean(page.requests.find(x=>x.id===r.id).lines.find(l=>l.id===b.id).omitted),true);
 const receipts=JSON.stringify(database.prepare('SELECT * FROM inventory_movements ORDER BY id').all());
 database.prepare("UPDATE cleanroom_material_requests SET status='partially_delivered' WHERE id=?").run(r.id);
 assert.equal((await post(api,{...delivery,omittedLineIds:[]})).status,409);
 assert.equal((await post(api,{...delivery,fulfillments:[],omittedLineIds:[a.id]})).status,409);
 assert.equal(JSON.stringify(database.prepare('SELECT * FROM inventory_movements ORDER BY id').all()),receipts);
 user.roleTitle=role;user.id=oldId;const race=await create();user.roleTitle='برنامه‌ریزی';user.id='usr-vahedi';
 beforeCleanroomBatch=()=>database.prepare('UPDATE cleanroom_material_request_lines SET delivered_qty=1 WHERE id=?').run(race.lines[1].id);
 const conflict=await post(api,{...delivery,requestId:race.id,fulfillments:[{lineId:race.lines[0].id,inventoryItemId:'I-A',quantity:3}],omittedLineIds:[race.lines[1].id]});
 assert.equal(conflict.status,409,await conflict.clone().text());
 assert.equal(database.prepare('SELECT COUNT(*) n FROM cleanroom_material_request_omissions WHERE request_id=?').get(race.id).n,0);
 assert.equal(database.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-A'").get().n,93);
 user.roleTitle=role;user.id=oldId;const small=await create();user.roleTitle='برنامه‌ریزی';user.id='usr-vahedi';
 database.prepare('UPDATE cleanroom_material_request_lines SET requested_qty=10 WHERE id=?').run(small.lines[0].id);
 database.prepare("INSERT INTO stock_reservations(id,warehouse_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name) VALUES('TEST-RES','W-CLEAN','Part A','cleanroom_request',?,?,10,'TEST','Test')").run(small.id,small.lines[0].id);
 assert.equal((await post(api,{...delivery,requestId:small.id,fulfillments:[{lineId:small.lines[0].id,inventoryItemId:'I-A',quantity:1}],omittedLineIds:[small.lines[1].id]})).status,200);
 assert.equal(database.prepare("SELECT status FROM stock_reservations WHERE id='TEST-RES'").get().status,'fulfilled');
 assert.equal(database.prepare('SELECT status FROM cleanroom_material_requests WHERE id=?').get(small.id).status,'delivered');
 user.roleTitle=role;user.id=oldId;const omittedOnly=await create();user.roleTitle='برنامه‌ریزی';user.id='usr-vahedi';
 const beforeMovements=database.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n;
 assert.equal((await post(api,{...delivery,requestId:omittedOnly.id,fulfillments:[],omittedLineIds:omittedOnly.lines.map(l=>l.id)})).status,200);
 assert.equal(database.prepare('SELECT status FROM cleanroom_material_requests WHERE id=?').get(omittedOnly.id).status,'cancelled');
 assert.equal(database.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,beforeMovements);
 assert.equal(database.prepare("SELECT title FROM user_notifications WHERE dedupe_key LIKE 'cleanroom-delivery:%' AND detail=?").get(omittedOnly.requestNo).title,'اقلام درخواست پیش از تحویل کنار گذاشته شدند');
 }finally{user.roleTitle=role;user.id=oldId;beforeCleanroomBatch=null;database.close();}
});

test('module declaration never borrows the source of another work order from a forged payload code',async()=>{
 await setup();try{
 database.exec(`INSERT INTO warehouses(id,code,name) VALUES('AS','WH-ASSEMBLY','مونتاژ'),('PACK','WH-PACK','بسته‌بندی');INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) VALUES('ORDER-A','WO-A','PLAN-A','PLAN-A','هموکلیپس Large','B-CLIP',1,'1405/07/25',100,'Test','TEST','Test');
 INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','H','1405/07/29','آزمون کپی','TEST','Test');INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status) VALUES('V','READY','clips','بسته بندی لارج','ready','عدد','linked'),('V','RAW','clips','قطعه','raw','عدد','linked');INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('V','READY','RAW',1,1);
 INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes) VALUES('PACK-B','1405/07/23','Test','بسته بندی لارج','هموکلیپس Large','WO-B',2,2,'08:00','09:00',60);INSERT INTO assembly_record_routes(record_id,version_id,entity_key) VALUES('PACK-B','V','READY');INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('ASMOUT-PACK-B','AS','بسته بندی لارج','عدد',2);`);
 const body={formType:'production',productionOrderId:'ORDER-A',workOrderCode:'WO-B',sourceModuleId:'PACK-B',planId:'PLAN-A',planCode:'PLAN-A',productName:'هموکلیپس Large',bomRevisionId:'B-CLIP',bomRevisionNo:1,workDate:'1405/07/23',totalCount:1,acceptedCount:1,repairedCount:0,scrapCount:0,rejectedCount:0,outputWarehouseId:'PACK',outputLotNumber:'COPY-LOT'};
 const r=await post(await route('workflow-records'),body);assert.equal(r.status,409,await r.clone().text());assert.equal(database.prepare("SELECT current_qty FROM inventory_items WHERE id='ASMOUT-PACK-B'").get().current_qty,2);assert.equal(database.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,0);
 }finally{database.close();}
});
