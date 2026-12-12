import {readAppPageSource} from './helpers/app-page-source.mjs';
import {explicitFinancePayload} from './fixtures/finance-payload.mjs';
import {PHYSICAL_PACKAGING_VERSION} from '../app/lib/physical-packaging-policy.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';
import {mkdtemp,rm,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {FileBucket} from '../deployment/node-host/files.mjs';
import { parseIntegerInput } from '../app/lib/integer-input.mjs';
import { productionPeriod, periodHasEnded, productionMonthForDate } from '../app/lib/production-period.mjs';
import { payloadHash } from '../app/lib/operation-payload.mjs';
import { todayInTehran } from '../app/lib/factory-integrity.mjs';

const root = new URL('../', import.meta.url);
const moduleUrl = text => 'data:text/javascript;base64,' + Buffer.from(text).toString('base64');
let db, beforeBatch;
const user = { id: 'RELEASE-TEST', displayName: 'آزمایش محلی', roleTitle: 'مدیر تولید' };
// The real monthly-plan policy reads resolved role grants, not account IDs.
function monthlyRole(mode='none') {
  const canView=Number(mode==='reader'||mode==='owner'), canRecord=Number(mode==='owner');
  user.permissions=[
    {viewId:'plan',canView,canRecord,canEdit:canRecord,canApprove:canRecord},
    {viewId:'plan:monthly',canView,canRecord,canEdit:canRecord,canApprove:canRecord},
  ];
}
// Synthetic roles represent grants that production resolves from role records.
// Actor identifiers alone do not grant buying, receiving, or decision rights.
function purchasePermissions(mode='requester') {
  const decision=mode==='decision';
  return [
    {viewId:'purchase',canView:1,canRecord:1,canEdit:Number(decision),canApprove:Number(decision)},
    ...(['decision','buy','receive'].map(stage=>({viewId:`purchase:${stage}`,canView:Number(stage===mode)}))),
  ];
}
function purchaseRole(mode='requester') {
  user.permissions=purchasePermissions(mode);
  globalThis.__releaseTest.buyer=mode==='buy';globalThis.__releaseTest.receiver=mode==='receive';
}
const adapter = {
  prepare(sql) {
    let args = [];
    return { sql, bind(...values) { args = values; return this; },
      async first() { return db.prepare(sql).get(...args) ?? null; },
      async all() { return { results: db.prepare(sql).all(...args) }; },
      run() { return { meta: { changes: db.prepare(sql).run(...args).changes } }; },
    };
  },
  async batch(statements) {
    if (beforeBatch && statements.some(s => /INSERT INTO audit_events|CONFLICT|INSERT INTO operation_requests|INSERT INTO workflow_module_outputs|INSERT OR IGNORE INTO operation_cancellations/.test(s.sql))) { const hook = beforeBatch; beforeBatch = null; await hook(); }
    db.exec('BEGIN');
    try { const results = []; for (const statement of statements) results.push(/^\s*(SELECT|PRAGMA)\b/i.test(statement.sql)?await statement.all():statement.run()); db.exec('COMMIT'); return results; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  },
};
globalThis.__releaseTest = { adapter, user, manager: true, denied: new Set() };
async function route(name) {
  let source = readFileSync(new URL(`app/api/${name}/route.ts`, root), 'utf8');
  const daily=moduleUrl(ts.transpileModule(readFileSync(new URL('db/daily-work-reports.ts',root),'utf8').replace("'../app/lib/daily-work-report.mjs'",JSON.stringify(new URL('app/lib/daily-work-report.mjs',root).href)).replace("'../app/lib/daily-report-penalties.mjs'",JSON.stringify(new URL('app/lib/daily-report-penalties.mjs',root).href)),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
  source=source.replaceAll("'../../../db/daily-work-reports'",JSON.stringify(daily));
  const auth = moduleUrl(`import {permissionAllows} from ${JSON.stringify(new URL('app/lib/access-policy.mjs',root).href)};
    export const requireSessionUser = async () => globalThis.__releaseTest.user;
    export const hasRolePermission = async (user,view,action='view') => !globalThis.__releaseTest.denied.has(view+':'+action) && (view!=='leave'||(['usr-abdoli','usr-karimi','usr-azizi','usr-ghavamzadeh','usr-yazdan'].includes(user.id)&&['view','record','edit'].includes(action))) && (!(view==='purchase'||view.startsWith('purchase:'))||permissionAllows(user,view,action));
    export const permissionsForUser = async user => globalThis.__releaseTest.recipientPermissions.get(user.id) || [];
    export const requireRolePermission = async (user,view,action='view') => {if(!await hasRolePermission(user,view,action))throw new Error('ROLE_PERMISSION_DENIED');};
    export const isProductionPlanner = () => true; export const canViewProductionData = () => true; export const roleAllowsWorkflow = (_user,type) => !globalThis.__releaseTest.allowedWorkflowTypes || globalThis.__releaseTest.allowedWorkflowTypes.includes(type);
    export const isProductionManager = () => globalThis.__releaseTest.manager;
    export const canCreatePurchaseRequest = () => true;
    export const isPurchaser = () => globalThis.__releaseTest.buyer;
    export const isPurchaseWarehouseReceiver = () => globalThis.__releaseTest.receiver;`);
  source=source.replaceAll('"../../../db/personnel-source.mjs"',JSON.stringify(moduleUrl('export const authoritativePersonnel=[];export const personnelAssemblyEligible=()=>false;')));
  const purchaseAccess=moduleUrl(ts.transpileModule(readFileSync(new URL('db/purchase-access.ts',root),'utf8').replace("'./auth'",JSON.stringify(auth)),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
  source=source.replaceAll('"../../../db/purchase-access"',JSON.stringify(purchaseAccess)).replaceAll("'../../../db/purchase-access'",JSON.stringify(purchaseAccess));
  source=source.replaceAll('"../../../db/files"',JSON.stringify(moduleUrl('export const storePrivateAttachment=async(c,n,t,d)=>{if(d.includes("FORBIDDEN"))throw Error("FILE_REFERENCE_FORBIDDEN");return d;};')));
  source=source.replaceAll('"../../../db/sms"',JSON.stringify(moduleUrl('export const sendWorkflowSms=async(mobile,message,event,code,params,relayDelivery)=>{const test=globalThis.__releaseTest;test.smsCalls++;test.smsAttempts.push({mobile,event,relayDelivery});if(test.smsThrows)throw Error("SMS_NETWORK");return test.smsResult(mobile,event);};export const workflowSmsDateTime=()=>"1405/06/21";')));
  source=source.replaceAll('"cloudflare:workers"',JSON.stringify(moduleUrl('export const env={get BPA_FILES(){return globalThis.__releaseTest.files;}};')));
  const warehouseAccess = moduleUrl(ts.transpileModule(readFileSync(new URL('db/warehouse-access.ts', root),'utf8').replace('"./auth"',JSON.stringify(auth)).replace('"../app/lib/cleanroom-custody.mjs"',JSON.stringify(new URL('app/lib/cleanroom-custody.mjs',root).href)), { compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022} }).outputText);
  source = source.replaceAll('"../../../db/warehouse-access"', JSON.stringify(warehouseAccess)).replaceAll('"../../../db"', JSON.stringify(moduleUrl('export const getD1 = () => globalThis.__releaseTest.adapter;')))
    .replaceAll('"../../../db/runtime-schema"', JSON.stringify(moduleUrl('export const getRuntimeD1 = () => globalThis.__releaseTest.adapter;export {RUNTIME_SCHEMA_MISSING,runtimeSchemaErrorMessage} from '+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+';')))
    .replaceAll('"../../../db/auth"', JSON.stringify(auth))
    .replaceAll('"../../../db/audit"', JSON.stringify(moduleUrl('export const writeAudit = async () => {}; export const ensureAuditSchema = async () => globalThis.__releaseTest.adapter;')));
  source = source.replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g, (_, _quote, relative) => JSON.stringify(new URL(relative, new URL(`app/api/${name}/route.ts`, root)).href));
  source = source.replaceAll('"../../../db/purchase-review-reminders.mjs"', JSON.stringify(new URL('db/purchase-review-reminders.mjs', root).href));
  source = source.replaceAll('"../../../db/purchase-stage-reminders.mjs"', JSON.stringify(new URL('db/purchase-stage-reminders.mjs', root).href));
  // Legacy foundation fixtures contain no stage reminders; do not invent stage authority.
  source = source.replaceAll('"../../../db/purchase-stage-reminders"', JSON.stringify(moduleUrl('export const currentPurchaseStageReminderForUser=async()=>false;')));
  return import(moduleUrl(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText));
}
function setup() {
  db?.close(); db = new DatabaseSync(':memory:'); beforeBatch = null; globalThis.__releaseTest.manager = true;
  user.id = 'RELEASE-TEST'; user.roleTitle = 'مدیر تولید'; delete user.permissions;
  globalThis.__releaseTest.allowedWorkflowTypes=null;
  globalThis.__releaseTest.buyer=false;globalThis.__releaseTest.receiver=false;globalThis.__releaseTest.smsCalls=0;globalThis.__releaseTest.smsThrows=false;
  globalThis.__releaseTest.recipientPermissions=new Map();globalThis.__releaseTest.smsAttempts=[];globalThis.__releaseTest.smsResult=()=>({sent:false,reason:'Test only'});
  globalThis.__releaseTest.denied.clear();
  for (const file of readdirSync(new URL('drizzle/', root)).filter(f => /^\d{4}_.+\.sql$/.test(f)).sort()) db.exec(readFileSync(new URL(`drizzle/${file}`, root), 'utf8'));
}

async function countFixture() {
  setup(); stock(); const api = await route('inventory-counts');
  await api.GET(new Request('http://localhost/api/test'));
  db.exec(`INSERT INTO inventory_counts(id,count_no,warehouse_id,warehouse_name,count_date,status,created_by_user_id,created_by_name)
    VALUES('COUNT-TEST','COUNT-TEST','TEST-RAW','آزمایشی','1405/06/20','submitted','RELEASE-TEST','آزمایشی');
    INSERT INTO inventory_count_lines(id,count_id,inventory_item_id,item_name,unit,system_qty,actual_qty,variance_qty)
    VALUES('COUNT-LINE','COUNT-TEST','TEST-STOCK','آزمایشی','کیلوگرم',100,90,-10)`);
  return api;
}
test('view-only managers cannot mutate warehouses, counts, month closing, transfers, packaging or sterile dispatch',async()=>{
  setup();stock();
  const cases=[['warehouses','warehouse','record',{action:'record-movement'}],['warehouses','warehouse','edit',{action:'update-warehouse'}],['inventory-counts','inventory-counts','record',{action:'create'}],['inventory-counts','inventory-counts','approve',{action:'approve'}],['monthly-closing','monthly-closing','approve',{action:'close'}],['warehouse-transfers','transfer','record',{action:'create'}],['packaging-batches','packaging','record',{}],['sterile-dispatches','sterile-dispatch','record',{}]];
  for(const [name,view,action,payload] of cases){globalThis.__releaseTest.denied.add(`${view}:${action}`);const response=await post(await route(name),payload);assert.equal(response.status,403,`${name} ${JSON.stringify(await response.json())}`);}
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});
test('warehouse and count permission responses disable actions for view-only managers',async()=>{
  setup();stock();for(const view of ['warehouse','inventory-counts'])for(const action of ['record','edit','approve'])globalThis.__releaseTest.denied.add(`${view}:${action}`);
  const warehouse=await(await(await route('warehouses')).GET(new Request('http://localhost/api/test'))).json();
  assert.equal(warehouse.permissions.canManage,false);assert.equal(warehouse.permissions.canMove,false);
  const count=await(await(await route('inventory-counts')).GET(new Request('http://localhost/api/test'))).json();
  assert.equal(count.permissions.canManage,false);assert.deepEqual(count.permissions.recordWarehouseIds,[]);assert.deepEqual(count.permissions.approveWarehouseIds,[]);
});

test('warehouse create and edit capabilities are independent, including API enforcement',async()=>{
  setup(); stock(); const api=await route('warehouses');
  globalThis.__releaseTest.denied.add('warehouse:record');
  let data=await(await api.GET(new Request('http://localhost/api/test'))).json();
  assert.equal(data.permissions.canManage,true);assert.equal(data.permissions.canCreate,false);assert.equal(data.permissions.canImport,false);
  assert.equal((await post(api,{action:'create-catalog-item',code:'TEST-X',name:'تست'})).status,403);
  globalThis.__releaseTest.denied.clear();globalThis.__releaseTest.denied.add('warehouse:edit');
  data=await(await api.GET(new Request('http://localhost/api/test'))).json();
  assert.equal(data.permissions.canManage,false);assert.equal(data.permissions.canCreate,true);
  assert.equal((await post(api,{action:'set-reorder',itemId:'TEST-STOCK',minQty:4})).status,403);
});

test('a custom warehouse role can record only in the explicitly granted warehouse',async()=>{
  setup();stock();globalThis.__releaseTest.manager=false;user.roleTitle='نقش سفارشی آزمون';
  db.exec(`INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record,can_edit) VALUES('A-TEST','TEST-RAW','RELEASE-TEST',1,1,0),('A-OTHER','TEST-DST','RELEASE-TEST',1,0,1)`);
  const api=await route('warehouses');const data=await(await api.GET(new Request('http://localhost/api/test'))).json();
  assert.deepEqual(data.permissions.recordWarehouseIds,['TEST-RAW']);
  const payload={action:'record-movement',warehouseId:'TEST-RAW',itemId:'TEST-STOCK',quantity:1,movementType:'out',movementDate:'1405/06/20'};
  assert.equal((await post(api,payload)).status,201);
  assert.equal((await post(api,{...payload,warehouseId:'TEST-DST'})).status,403);
  db.exec("UPDATE warehouse_user_access SET can_view=0 WHERE id='A-TEST'");
  assert.equal((await post(api,payload)).status,403);
});

test('custom packaging grants do not imply an independent monthly-plan grant',async()=>{
  const api=await packagingFixture();globalThis.__releaseTest.manager=false;user.id='RELEASE-TEST';user.roleTitle='نقش سفارشی آزمون';
  db.prepare("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('RELEASE-TEST','fixture.packager',?,?)").run(user.displayName,user.roleTitle);
  assert.equal((await api.GET(new Request('http://localhost/api/test'))).status,200);
  const payload={flowVersion:PHYSICAL_PACKAGING_VERSION,sourceReleaseId:'Q-PACK',packagingDate:'1405/06/20',finalLot:'TEST-LOT',packedQty:2,consumptions:[{bomLineId:'BL-1',inventoryItemId:'TEST-PACK',quantity:2},{bomLineId:'BL-2',inventoryItemId:'TEST-PACK',quantity:2}]};
  assert.equal((await post(api,payload)).status,403,'packaging section permission alone does not grant warehouse custody');
  assert.equal(db.prepare('SELECT count(*) n FROM packaging_batches').get().n,0);
  db.exec("INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record) VALUES('CUSTOM-CUSTODY','TEST-RAW','RELEASE-TEST',1,1); INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES('RELEASE-TEST','packaging:physical-custody',1,1,0,0,'owner')");
  const r=await post(api,payload);
  assert.equal(r.status,201,await r.text());
  const monthly=await route('monthly-closing');
  assert.equal((await monthly.GET(new Request('http://localhost/api/test'))).status,403,'packaging grants cannot bypass the separate monthly-plan scope');
  assert.equal((await post(monthly,{action:'close',planMonth:'مرداد 1405'})).status,403);
  user.id='usr-abdoli';monthlyRole('reader');const readOnly=await(await monthly.GET(new Request('http://localhost/api/test'))).json();assert.equal(readOnly.permissions.canClose,false);
  assert.equal((await post(monthly,{action:'close',planMonth:'مرداد 1405'})).status,403);
  user.id='usr-milad-zamani';monthlyRole('owner');const data=await(await monthly.GET(new Request('http://localhost/api/test'))).json();assert.equal(data.permissions.canClose,true);
  globalThis.__releaseTest.denied.add('monthly-closing:approve');
  assert.equal((await post(monthly,{action:'close',planMonth:'مرداد 1405'})).status,403);
});

test('view-only transfer UI capabilities and received quality batches fail closed',async()=>{
  setup();stock();for(const action of ['record','approve'])globalThis.__releaseTest.denied.add(`transfer:${action}`);
  const api=await route('warehouse-transfers');
  const capabilities=async()=>{
    const response=await api.GET(new Request('http://localhost/api/warehouse-transfers'));
    assert.equal(response.status,200);
    return (await response.json()).permissions;
  };
  const viewOnly={recordWarehouseIds:[],approveWarehouseIds:[],canQc:false,returnWarehouseIds:[],
    canRequestRawParts:false,canDeliverRawParts:false,rawPartsSources:[],rawPartsDeliveryWarehouseIds:[]};
  assert.deepEqual(await capabilities(),viewOnly);
  const quality=await route('quality-releases');assert.equal((await post(quality,{action:'receive',id:'MISSING'})).status,403);

  seedCleanroomCustody('TEST-DST');
  db.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active)
    VALUES('usr-ghavamzadeh','fixture-ghavam','قوام‌زاده','انباردار کل',1);
    UPDATE warehouses SET keeper_user_id='usr-ghavamzadeh' WHERE id='TEST-RAW';
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('TEST-COUNTS','TEST-COUNTS','قطعه آزمون','عدد');
    UPDATE inventory_items SET catalog_item_id='TEST-COUNTS',item_name='قطعه آزمون',unit='عدد' WHERE id='TEST-STOCK';`);
  actAsCleanroomKeeper();
  globalThis.__releaseTest.denied.clear();
  const options=new Request('http://localhost/api/warehouse-transfers?rawParts=1&sourceCode=WH-RAW');
  assert.equal((await api.GET(options)).status,200);
  const payload={action:'request-raw-parts',sourceCode:'WH-RAW',itemId:'TEST-STOCK',quantity:1,movementDate:'1405/06/20'};
  const created=await post(api,payload);
  assert.equal(created.status,200,await created.clone().text());
  const {documentId}=await created.json();

  for(const action of ['record','approve'])globalThis.__releaseTest.denied.add(`transfer:${action}`);
  assert.deepEqual(await capabilities(),viewOnly);
  assert.equal((await api.GET(options)).status,403);
  assert.equal((await post(api,payload)).status,403);
  user.id='usr-ghavamzadeh';user.roleTitle='انباردار کل';
  assert.deepEqual(await capabilities(),viewOnly);
  assert.equal((await post(api,{action:'deliver-raw-parts',id:documentId})).status,403);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM warehouse_transfers').get().n,1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});
test('transfer scope applies before row limit and is preserved in mutation responses',async()=>{
  setup();stock();const api=await route('warehouse-transfers');await api.GET(new Request('http://localhost/api/test'));
  db.exec("INSERT INTO warehouses(id,code,name,warehouse_type) VALUES('OTHER','OTHER','غیرمجاز','raw');UPDATE warehouses SET keeper_user_id='RELEASE-TEST' WHERE id='TEST-RAW'");
  const insert=db.prepare(`INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,requested_by_user_id,requested_by_name,requested_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
  insert.run('VISIBLE','VISIBLE','TEST-RAW','TEST-DST','TEST-STOCK','آزمایشی','کیلوگرم',1,user.id,user.displayName,'1400/01/01');
  for(let i=0;i<205;i++)insert.run(`OTHER-${i}`,`OTHER-${i}`,'OTHER','OTHER','OTHER','غیرمجاز','عدد',1,'OTHER','OTHER','1405/06/20');
  globalThis.__releaseTest.manager=false;user.roleTitle='انباردار';globalThis.__releaseTest.denied.add('qc-inspections:view');
  const list=await(await api.GET(new Request('http://localhost/api/test'))).json();assert.deepEqual(list.transfers.map(row=>row.id),['VISIBLE']);
  const response=await post(api,{action:'create',sourceWarehouseId:'TEST-RAW',targetWarehouseId:'TEST-DST',itemId:'TEST-STOCK',quantity:1,movementDate:'1405/06/20'});
  const result=await response.json();assert.equal(response.status,200,JSON.stringify(result));assert.equal(result.transfers.length,2);assert.ok(result.transfers.every(row=>row.sourceWarehouseId==='TEST-RAW'));
});
test('transfer history pages all authorized rows before cursor filtering and rejects invalid cursors',async()=>{
  setup();stock();const api=await route('warehouse-transfers');await api.GET(new Request('http://localhost/api/test'));
  db.exec("INSERT INTO warehouses(id,code,name,warehouse_type) VALUES('OTHER','OTHER','غیرمجاز','raw');UPDATE warehouses SET keeper_user_id='RELEASE-TEST' WHERE id='TEST-RAW'");
  const insert=db.prepare(`INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,requested_by_user_id,requested_by_name,requested_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
  for(let i=0;i<205;i++)insert.run(`OTHER-${String(i).padStart(3,'0')}`,`OTHER-${i}`,'OTHER','OTHER','OTHER','غیرمجاز','عدد',1,'OTHER','OTHER','1405/07/03');
  for(let i=0;i<240;i++)insert.run(`VISIBLE-${String(i).padStart(3,'0')}`,`VISIBLE-${i}`,'TEST-RAW','TEST-DST','TEST-STOCK','آزمایشی','کیلوگرم',1,user.id,user.displayName,i<210?'1405/06/20':'1405/06/19');
  globalThis.__releaseTest.manager=false;user.roleTitle='انباردار';globalThis.__releaseTest.denied.add('qc-inspections:view');
  const all=[];let cursor=null;
  do {
    const params=new URLSearchParams({pageSize:'100'});if(cursor)params.set('cursor',cursor);
    const response=await api.GET(new Request(`http://localhost/api/warehouse-transfers?${params}`));
    assert.equal(response.status,200,await response.clone().text());
    const page=await response.json();all.push(...page.transfers);cursor=page.nextCursor;
  }while(cursor);
  assert.equal(all.length,240);assert.equal(new Set(all.map(row=>row.id)).size,240);
  assert.ok(all.every(row=>row.sourceWarehouseId==='TEST-RAW'));
  assert.equal(all.at(-1).id,'VISIBLE-210');
  db.prepare("INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view) VALUES(?,?,?,?,?,'transfer')")
    .run('NOTICE-TRANSFER',`transfer-requested-VISIBLE-239-${user.id}`,user.id,'درخواست خروج','حواله آزمایشی');
  const notices=(await(await(await route('notifications')).GET(new Request('http://localhost/api/notifications'))).json()).notifications;
  assert.equal(notices.find(notice=>notice.id==='NOTICE-TRANSFER')?.targetRecordId,'VISIBLE-239');
  assert.equal((await api.GET(new Request('http://localhost/api/warehouse-transfers?cursor=bad'))).status,400);
  globalThis.__releaseTest.denied.add('transfer:view');
  assert.equal((await api.GET(new Request('http://localhost/api/warehouse-transfers'))).status,403);
});
test('cleanroom request and event pages preserve old documents and their lines',async()=>{
  setup();stock();seedCleanroomCustody();const api=await route('cleanroom-material-requests');await api.GET(new Request('http://localhost/api/cleanroom-material-requests'));
  const insertRequest=db.prepare(`INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,needed_date,requested_by_user_id,requested_by_name,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insertLine=db.prepare(`INSERT INTO cleanroom_material_request_lines(id,request_id,bom_line_id,item_name,unit,requested_qty) VALUES(?,?,?,?,?,?)`);
  const insertEvent=db.prepare(`INSERT INTO cleanroom_material_request_history(id,request_id,action,created_by_user_id,created_by_name,created_at) VALUES(?,?,?,?,?,?)`);
  for(let i=0;i<320;i++){
    const id=`CRQ-${String(i).padStart(3,'0')}`;
    insertRequest.run(id,`CR-${i}`,'','','محصول آزمایشی','',0,'TEST-RAW','1405/07/03',user.id,user.displayName,i<270?'2026-09-25 10:00:00':'2026-09-24 10:00:00');
    insertLine.run(`LINE-${i}`,id,'',`قطعه ${i}`,'عدد',0);
  }
  for(let i=0;i<540;i++)insertEvent.run(`EVENT-${String(i).padStart(3,'0')}`,`CRQ-${String(i%320).padStart(3,'0')}`,'created',user.id,user.displayName,'2026-09-25 10:00:00');
  const requests=[];const history=[];let cursor=null,historyCursor=null;
  do{
    const params=new URLSearchParams({pageSize:'100'});if(cursor)params.set('cursor',cursor);
    const response=await api.GET(new Request(`http://localhost/api/cleanroom-material-requests?${params}`));assert.equal(response.status,200,await response.clone().text());
    const page=await response.json();requests.push(...page.requests);if(!cursor){history.push(...page.history);historyCursor=page.historyNextCursor;}cursor=page.nextCursor;
  }while(cursor);
  while(historyCursor){const params=new URLSearchParams({pageType:'history',pageSize:'100',cursor:historyCursor});const response=await api.GET(new Request(`http://localhost/api/cleanroom-material-requests?${params}`));assert.equal(response.status,200);const page=await response.json();history.push(...page.history);historyCursor=page.historyNextCursor;}
  assert.equal(requests.length,320);assert.equal(new Set(requests.map(row=>row.id)).size,320);assert.equal(requests.find(row=>row.id==='CRQ-319')?.lines[0]?.itemName,'قطعه 319');
  assert.equal(history.length,540);assert.equal(new Set(history.map(row=>row.id)).size,540);
  const noticeInsert=db.prepare("INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view) VALUES(?,?,?,?,?,'cleanroom-requests')");
  noticeInsert.run('NOTICE-CRQ','cleanroom-request:CRQ-319','usr-vahedi','درخواست','CR-319');
  noticeInsert.run('NOTICE-DELIVERY','cleanroom-delivery:EVENT-539',user.id,'تحویل','CR-219');
  const requesterId=user.id;actAsCleanroomKeeper();
  const notices=(await(await(await route('notifications')).GET(new Request('http://localhost/api/notifications'))).json()).notifications;
  assert.equal(notices.find(row=>row.id==='NOTICE-CRQ')?.targetRecordId,'CRQ-319');
  user.id=requesterId;user.roleTitle='مدیر تولید';
  const requesterNotices=(await(await(await route('notifications')).GET(new Request('http://localhost/api/notifications'))).json()).notifications;
  assert.equal(requesterNotices.find(row=>row.id==='NOTICE-DELIVERY')?.targetRecordId,'CRQ-219');
  assert.equal((await api.GET(new Request('http://localhost/api/cleanroom-material-requests?cursor=bad'))).status,400);
});
test('quality release pages keep old authorized batches and notification targets',async()=>{
  setup();stock();const api=await route('quality-releases');await api.GET(new Request('http://localhost/api/quality-releases'));
  db.exec("INSERT INTO warehouses(id,code,name,warehouse_type) VALUES('OTHER-Q','OTHER-Q','غیرمجاز','general')");
  const insert=db.prepare(`INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,created_by_user_id,created_by_name,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)`);
  for(let i=0;i<205;i++)insert.run(`OTHER-Q-${i}`,`OTHER-Q-${i}`,'production','SOURCE','OTHER-Q','نامجاز',1,'OTHER','OTHER','2026-09-26 10:00:00');
  for(let i=0;i<300;i++)insert.run(`VISIBLE-Q-${String(i).padStart(3,'0')}`,`VISIBLE-Q-${i}`,'production','SOURCE','TEST-RAW','مجاز',1,user.id,user.displayName,'2026-09-25 10:00:00');
  globalThis.__releaseTest.manager=false;user.roleTitle='انباردار';globalThis.__releaseTest.denied.add('qc-inspections:view');
  const all=[];let cursor=null;
  do{const params=new URLSearchParams({pageSize:'100'});if(cursor)params.set('cursor',cursor);const response=await api.GET(new Request(`http://localhost/api/quality-releases?${params}`));assert.equal(response.status,200,await response.clone().text());const page=await response.json();all.push(...page.releases);cursor=page.nextCursor;}while(cursor);
  assert.equal(all.length,300);assert.equal(new Set(all.map(row=>row.id)).size,300);assert.ok(all.every(row=>row.targetWarehouseId==='TEST-RAW'));
  db.prepare("INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view) VALUES(?,?,?,?,?,'transfer')")
    .run('NOTICE-QUALITY',`quality-receive-VISIBLE-Q-299-${user.id}`,user.id,'بچ آماده دریافت فیزیکی','VISIBLE-Q-299');
  const notices=(await(await(await route('notifications')).GET(new Request('http://localhost/api/notifications'))).json()).notifications;
  assert.equal(notices.find(row=>row.id==='NOTICE-QUALITY')?.targetRecordId,'VISIBLE-Q-299');
  assert.equal(notices.find(row=>row.id==='NOTICE-QUALITY')?.targetRecordType,'quality-release');
  assert.equal((await api.GET(new Request('http://localhost/api/quality-releases?cursor=bad'))).status,400);
});
test('count approval racing with another approval creates a single adjustment', async () => {
  const api = await countFixture(); const payload = { action:'approve',countId:'COUNT-TEST',comment:'مغایرت آزمایشی' };
  beforeBatch = async () => assert.equal((await post(api,payload)).status,201);
  assert.equal((await post(api,payload)).status,409);
  assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,90);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);
});
test('count approval cannot overwrite a stock movement after its preflight read', async () => {
  const api = await countFixture(); beforeBatch = () => db.exec("UPDATE inventory_items SET current_qty=95 WHERE id='TEST-STOCK'");
  assert.equal((await post(api,{action:'approve',countId:'COUNT-TEST',comment:'آزمایشی'})).status,409);
  assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,95);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
  assert.equal(db.prepare("SELECT status FROM inventory_counts WHERE id='COUNT-TEST'").get().status,'submitted');
});
test('count approval rejects row values changed after its preflight read', async () => {
  const api = await countFixture(); beforeBatch = () => db.exec("UPDATE inventory_count_lines SET actual_qty=85,variance_qty=-15 WHERE id='COUNT-LINE'");
  assert.equal((await post(api,{action:'approve',countId:'COUNT-TEST',comment:'آزمایشی'})).status,409);
  assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,100);
});
test('sterile dispatch cannot overdraw stock after another dispatch wins', async () => {
  setup(); stock(10); db.exec("UPDATE warehouses SET code='WH-FIN' WHERE id='TEST-RAW'; UPDATE inventory_items SET unit='عدد' WHERE id='TEST-STOCK'");
  const api = await route('sterile-dispatches');
  const payload={inventoryItemId:'TEST-STOCK',quantity:8,dispatchDate:'1405/06/20',destinationName:'مقصد آزمایشی',recipientName:'آزمایشی'};
  beforeBatch=async()=>assert.equal((await post(api,payload)).status,201);
  assert.equal((await post(api,payload)).status,409);
  assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,2);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sterile_dispatches').get().n,1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);
});

test('sterile dispatch rolls back when keeper, delegated grant or selected warehouse changes before commit',async()=>{
  for(const mode of ['keeper','grant','selection']){
    const {api,payload}=await recoveryFixture();
    globalThis.__releaseTest.manager=false;
    if(mode==='grant')db.prepare("INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record) VALUES('SCOPE','TEST-RAW',?,1,1)").run(user.id);
    else db.prepare("UPDATE warehouses SET keeper_user_id=? WHERE id='TEST-RAW'").run(user.id);
    if(mode==='selection')db.exec("UPDATE warehouses SET code='WH-FP',warehouse_type='finished' WHERE id='TEST-RAW'");
    beforeBatch=async()=>db.exec(mode==='keeper'?"UPDATE warehouses SET keeper_user_id='OTHER' WHERE id='TEST-RAW'":mode==='grant'?"UPDATE warehouse_user_access SET can_record=0 WHERE id='SCOPE'":"UPDATE warehouses SET code='WH-FIN' WHERE id='TEST-DST'");
    const response=await post(api,{...payload,quantity:2},'sterile-scope-race-'+mode);
    assert.equal(response.status,409,await response.clone().text());
    assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,10);
    for(const table of ['sterile_dispatches','sterile_dispatch_events','inventory_movements','operation_requests'])assert.equal(db.prepare('SELECT COUNT(*) n FROM '+table).get().n,0);
  }
});

test('sterile keeper change retains an independent valid warehouse record grant',async()=>{
  const {api,payload}=await recoveryFixture();
  globalThis.__releaseTest.manager=false;
  db.prepare("UPDATE warehouses SET keeper_user_id=? WHERE id='TEST-RAW'").run(user.id);
  db.prepare("INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record) VALUES('SCOPE','TEST-RAW',?,1,1)").run(user.id);
  beforeBatch=async()=>db.exec("UPDATE warehouses SET keeper_user_id='OTHER' WHERE id='TEST-RAW'");
  assert.equal((await post(api,{...payload,quantity:2})).status,201);
  assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,8);
});

test('sterile case stays open for documents and dispatch retry never deducts stock twice', async () => {
  const {api,payload}=await recoveryFixture();
  const key='sterile-case-open-0001';
  assert.equal((await post(api,{...payload,quantity:2},key)).status,201);
  const row=db.prepare('SELECT * FROM sterile_dispatches').get();
  assert.equal(row.status,'dispatched_open');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sterile_dispatch_events').get().n,1);
  assert.equal((await post(api,{...payload,quantity:2},key)).status,201);
  assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,8);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sterile_dispatch_events').get().n,1);
});

test('sterile case list and detail cannot expose a different warehouse dispatch',async()=>{
  const {api,payload}=await recoveryFixture();
  await post(api,{...payload,quantity:2});
  const row=db.prepare('SELECT * FROM sterile_dispatches').get();
  db.prepare("INSERT INTO sterile_dispatches SELECT 'OTHER-CASE','OTHER-CASE','TEST-DST',inventory_item_id,item_name,unit,quantity,lot_number,dispatch_date,dispatch_time,destination_name,waybill_no,recipient_name,driver_name,vehicle_plate,notes,status,created_by_user_id,created_by_name,created_at FROM sterile_dispatches WHERE id=?").run(row.id);
  const list=await (await api.GET(new Request('http://localhost/api/sterile-dispatches'))).json();
  assert.deepEqual(list.dispatches.map(d=>d.id),[row.id]);
  assert.equal((await api.GET(new Request('http://localhost/api/sterile-dispatches?dispatchId=OTHER-CASE'))).status,404);
  const detail=await (await api.GET(new Request('http://localhost/api/sterile-dispatches?dispatchId='+row.id))).json();
  assert.equal(detail.case.id,row.id); assert.equal(detail.case.events.length,1);
  assert.deepEqual(detail.case.documents,[]);
});

test('sterile case history does not silently discard records after the first 250',async()=>{
  const {api,payload}=await recoveryFixture();await post(api,{...payload,quantity:2});
  db.exec(`WITH RECURSIVE numbers(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM numbers WHERE n<250)
    INSERT INTO sterile_dispatches SELECT 'OLD-'||n,'OLD-'||n,warehouse_id,inventory_item_id,item_name,unit,quantity,lot_number,dispatch_date,dispatch_time,destination_name,waybill_no,recipient_name,driver_name,vehicle_plate,notes,status,created_by_user_id,created_by_name,created_at FROM sterile_dispatches,numbers`);
  const data=await(await api.GET(new Request('http://localhost/api/sterile-dispatches'))).json();
  assert.equal(data.dispatches.length,251);
});

test('sterile case documents are private, audited and never move inventory',async()=>{
  const {api,payload}=await recoveryFixture(); await post(api,{...payload,quantity:2});
  const row=db.prepare('SELECT * FROM sterile_dispatches').get();
  globalThis.__releaseTest.files={head:async()=>({customMetadata:{kind:'sterile',dispatchId:row.id,ownerUserId:user.id,originalName:'فرم خروج.pdf',size:'25'}})};
  const document={action:'add-document',dispatchId:row.id,documentType:'exit-form',attachment:{data:'r2:attachments/sterile/test.pdf',name:'فرم خروج.pdf',type:'application/pdf',size:25}};
  const result=await post(api,document,'sterile-document-retry-0001');assert.equal(result.status,201,await result.clone().text());
  assert.equal((await post(api,document,'sterile-document-retry-0001')).status,201);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sterile_dispatch_documents').get().n,1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sterile_dispatch_events WHERE event_type='document_added'").get().n,1);
  assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,8);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);
  globalThis.__releaseTest.files={head:async()=>({customMetadata:{kind:'sterile',dispatchId:'OTHER-CASE',ownerUserId:user.id}})};
  assert.equal((await post(api,{...document,attachment:{...document.attachment,data:'r2:attachments/sterile/other.pdf'}})).status,403);
  globalThis.__releaseTest.denied.add('sterile-dispatch:record');
  assert.equal((await post(api,document)).status,403);
});

test('sterile legacy closed cases stay closed and cannot receive silent document changes',async()=>{
  const {api,payload}=await recoveryFixture();await post(api,{...payload,quantity:2});
  const row=db.prepare('SELECT * FROM sterile_dispatches').get();
  db.prepare("UPDATE sterile_dispatches SET status='dispatched_closed' WHERE id=?").run(row.id);
  const result=await post(api,{action:'add-document',dispatchId:row.id,documentType:'exit-form',attachment:{data:'r2:attachments/sterile/test.pdf',name:'فرم.pdf'}});
  assert.equal(result.status,409,await result.clone().text());
  assert.equal(db.prepare('SELECT status FROM sterile_dispatches WHERE id=?').get(row.id).status,'dispatched_closed');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sterile_dispatch_documents').get().n,0);
});

async function sterileDocumentFixture(types=['exit-form','sterile-request','packing-list','sterile-receipt']){
  const {api,payload}=await recoveryFixture();await post(api,{...payload,quantity:2});
  const row=db.prepare('SELECT * FROM sterile_dispatches').get(),objects=new Map();
  globalThis.__releaseTest.files={head:async key=>objects.get(key)||null};
  for(const type of types){
    const key=`attachments/sterile/${type}.pdf`;
    objects.set(key,{size:25,customMetadata:{kind:'sterile',dispatchId:row.id,ownerUserId:user.id,originalName:type+'.pdf'}});
    const response=await post(api,{action:'add-document',dispatchId:row.id,documentType:type,attachment:{data:'r2:'+key}});
    assert.equal(response.status,201,await response.clone().text());
  }
  return {api,row,objects};
}

test('sterile document attachment and closure roll back when warehouse grant is revoked during commit',async()=>{
  const {api,row,objects}=await sterileDocumentFixture();
  globalThis.__releaseTest.manager=false;
  db.prepare("INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record) VALUES('SCOPE','TEST-RAW',?,1,1)").run(user.id);
  objects.set('attachments/sterile/extra.pdf',{size:25,customMetadata:{kind:'sterile',dispatchId:row.id,ownerUserId:user.id}});
  const before=db.prepare('SELECT COUNT(*) n FROM operation_requests').get().n;
  for(const payload of [
    {action:'add-document',dispatchId:row.id,documentType:'other',attachment:{data:'r2:attachments/sterile/extra.pdf'}},
    {action:'close-case',dispatchId:row.id},
  ]){
    db.exec("UPDATE warehouse_user_access SET can_record=1 WHERE id='SCOPE'");
    beforeBatch=async()=>db.exec("UPDATE warehouse_user_access SET can_record=0 WHERE id='SCOPE'");
    const response=await post(api,payload);
    assert.equal(response.status,409,await response.clone().text());
    assert.equal(db.prepare('SELECT status FROM sterile_dispatches').get().status,'dispatched_open');
    assert.equal(db.prepare('SELECT COUNT(*) n FROM sterile_dispatch_documents').get().n,4);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM sterile_dispatch_events').get().n,5);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM operation_requests').get().n,before);
  }
});

test('sterile closure requires warehouse receipt as well as the three factory documents',async()=>{
  const {api,row}=await sterileDocumentFixture(['exit-form','sterile-request','packing-list']);
  const response=await post(api,{action:'close-case',dispatchId:row.id});
  assert.equal(response.status,409,await response.clone().text());
  assert.deepEqual((await response.json()).missingDocuments,['sterile-receipt']);
  assert.equal(db.prepare('SELECT status FROM sterile_dispatches').get().status,'dispatched_open');
});

test('sterile closure is explicit, audited, idempotent and never credits factory stock',async()=>{
  const {api,row}=await sterileDocumentFixture();
  assert.equal(db.prepare('SELECT status FROM sterile_dispatches').get().status,'dispatched_open');
  const action={action:'close-case',dispatchId:row.id},key='sterile-case-close-0001';
  const response=await post(api,action,key);assert.equal(response.status,200,await response.clone().text());
  assert.equal((await post(api,action,key)).status,200);
  assert.equal(db.prepare('SELECT status FROM sterile_dispatches').get().status,'dispatched_closed');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sterile_dispatch_events WHERE event_type='closed'").get().n,1);
  assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,8);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);
});

test('sterile closure fails when a private document is missing or the case changes concurrently',async()=>{
  const {api,row,objects}=await sterileDocumentFixture();
  const missing=objects.get('attachments/sterile/sterile-receipt.pdf');objects.delete('attachments/sterile/sterile-receipt.pdf');
  const conflict=await post(api,{action:'close-case',dispatchId:row.id});
  assert.equal(conflict.status,409);
  assert.match((await conflict.json()).error,/پرونده/);
  objects.set('attachments/sterile/sterile-receipt.pdf',missing);
  beforeBatch=()=>db.prepare("UPDATE sterile_dispatches SET status='dispatched_closed' WHERE id=?").run(row.id);
  const changed=await post(api,{action:'close-case',dispatchId:row.id});
  assert.equal(changed.status,409);
  assert.match((await changed.json()).error,/پرونده/);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sterile_dispatch_events WHERE event_type='closed'").get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);
});

test('sterile closure does not make an optional attachment a fifth mandatory document',async()=>{
  const {api,row,objects}=await sterileDocumentFixture(['exit-form','sterile-request','packing-list','sterile-receipt','other']);
  objects.delete('attachments/sterile/other.pdf');
  const response=await post(api,{action:'close-case',dispatchId:row.id});
  assert.equal(response.status,200,await response.clone().text());
});

test('sterile closure checks the real Node blob rather than an orphaned metadata reference',async t=>{
  const {api,row,objects}=await sterileDocumentFixture();
  const folder=await mkdtemp(join(tmpdir(),'bpa-sterile-files-'));
  t.after(()=>{if(!folder.startsWith(join(tmpdir(),'bpa-sterile-files-')))throw Error('Unsafe fixture cleanup');return rm(folder,{recursive:true,force:true});});
  const files=new FileBucket(folder);globalThis.__releaseTest.files=files;
  for(const [key,object]of objects)await files.put(key,Buffer.alloc(25,'x'),{customMetadata:object.customMetadata});
  const key='attachments/sterile/sterile-receipt.pdf',metadata=await files.head(key);
  await unlink(join(folder,'blobs',metadata.blob));
  const response=await post(api,{action:'close-case',dispatchId:row.id});
  assert.equal(response.status,409,await response.clone().text());
  assert.equal(db.prepare('SELECT status FROM sterile_dispatches').get().status,'dispatched_open');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sterile_dispatch_events WHERE event_type='closed'").get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);
});

test('sterile case timeline preserves insertion order for events in the same second',async()=>{
  const {api,row}=await sterileDocumentFixture([]);
  db.prepare('DELETE FROM sterile_dispatch_events WHERE dispatch_id=?').run(row.id);
  for(const [id,type] of [['Z-FIRST','dispatched'],['M-MIDDLE','document_added'],['A-LAST','closed']])db.prepare(`INSERT INTO sterile_dispatch_events(id,dispatch_id,event_type,created_by_user_id,created_by_name,created_at) VALUES(?,?,?,?,?,'2026-10-23 08:00:00')`).run(id,row.id,type,user.id,user.displayName);
  const data=await(await api.GET(new Request('http://localhost/api/sterile-dispatches?dispatchId='+row.id))).json();
  assert.deepEqual(data.case.events.map(e=>e.eventType),['dispatched','document_added','closed']);
});

test('sterile file uploads are case-bound and private downloads enforce current warehouse access',async()=>{
  const {api,row}=await sterileDocumentFixture([]);const files=await route('files');
  let stored;
  globalThis.__releaseTest.files={put:async(key,body,options)=>{stored={key,body,options};}};
  const upload=new Request('http://localhost/api/files?kind=sterile&dispatchId='+row.id,{method:'POST',headers:{'content-length':'25','x-file-name':encodeURIComponent('فرم خروج.pdf'),'content-type':'application/pdf'},body:'test'});
  const response=await files.POST(upload);assert.equal(response.status,201,await response.clone().text());
  assert.equal(stored.options.customMetadata.dispatchId,row.id);
  const documentKey=stored.key;
  globalThis.__releaseTest.files={get:async()=>({body:'test',customMetadata:stored.options.customMetadata,writeHttpMetadata:()=>{}})};
  const download=()=>files.GET(new Request('http://localhost/api/files?key='+encodeURIComponent(documentKey)));
  assert.equal((await download()).status,200,'uploader can see own unlinked draft in the authorized open case');
  user.id='OTHER-USER';assert.equal((await download()).status,403,'another user cannot read an unlinked draft');
  user.id='RELEASE-TEST';
  globalThis.__releaseTest.files.head=async()=>({size:25,customMetadata:stored.options.customMetadata});
  assert.equal((await post(api,{action:'add-document',dispatchId:row.id,documentType:'exit-form',attachment:{data:'r2:'+documentKey}})).status,201);
  user.id='OTHER-USER';assert.equal((await download()).status,200,'authorized warehouse colleague can read linked documents');
  globalThis.__releaseTest.denied.add('sterile-dispatch:view');assert.equal((await download()).status,403);
  globalThis.__releaseTest.denied.clear();globalThis.__releaseTest.manager=false;
  assert.equal((await download()).status,403,'role permission without warehouse scope is insufficient');
});
test('manual warehouse out checks stock inside the ledger transaction', async () => {
  setup(); stock(10); const api=await route('warehouses');
  const payload={action:'record-movement',warehouseId:'TEST-RAW',itemId:'TEST-STOCK',movementType:'out',quantity:8,movementDate:'1405/06/20'};
  beforeBatch=async()=>assert.equal((await post(api,payload)).status,201);
  assert.equal((await post(api,payload)).status,409);
  assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,2);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);
});
test('manual warehouse out rechecks reservations created during its preflight', async () => {
  setup(); stock(10); const api=await route('warehouses');
  beforeBatch=()=>db.exec(`INSERT INTO stock_reservations(id,warehouse_id,item_name,quantity,source_type,source_id,source_line_id,created_by_user_id,created_by_name)
    VALUES('RES-TEST','TEST-RAW','آزمایشی',9,'test','test','test','RELEASE-TEST','آزمایشی')`);
  const response=await post(api,{action:'record-movement',warehouseId:'TEST-RAW',itemId:'TEST-STOCK',movementType:'out',quantity:8,movementDate:'1405/06/20'});
  assert.equal(response.status,409,JSON.stringify(await response.json()));
  assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,10);
});
async function packagingFixture(quantity="1") {
  setup(); stock(10); user.id='usr-danesh'; user.roleTitle='مسئول بسته‌بندی';
  db.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-danesh','fixture.danesh','دانش','مسئول بسته‌بندی');
    UPDATE warehouses SET code='WH-PACK',keeper_user_id='usr-danesh' WHERE id='TEST-RAW'; UPDATE warehouses SET code='WH-FP' WHERE id='TEST-DST';
    UPDATE inventory_items SET item_name='محصول آزمایشی',unit='عدد',lot_number='TEST-LOT' WHERE id='TEST-STOCK';
    INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('TEST-PACK','TEST-RAW','جعبه آزمایشی','عدد',10);
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CAT-PACK-OUT','P-TEST','محصول آزمایشی','عدد'),('CAT-PACK-MAT','PACK-MAT','جعبه آزمایشی','عدد'),('CAT-PACK-CARTON','PACK-CARTON','کارتن آزمایشی','عدد');UPDATE inventory_items SET catalog_item_id='CAT-PACK-OUT' WHERE id='TEST-STOCK';UPDATE inventory_items SET catalog_item_id='CAT-PACK-MAT' WHERE id='TEST-PACK';
    INSERT INTO products(id,code,name,family,variant) VALUES('P-TEST','P-TEST','محصول آزمایشی','آزمایشی','آزمایشی');
    INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('B-TEST','P-TEST',1,'active');
    INSERT INTO bom_lines(id,bom_revision_id,section,item_name,quantity,unit) VALUES('BL-1','B-TEST','بسته‌بندی','جعبه آزمایشی','${quantity}','عدد'),('BL-2','B-TEST','بسته‌بندی','جعبه آزمایشی','${quantity}','عدد');
    INSERT INTO bom_lines(id,bom_revision_id,section,item_name,quantity,unit) VALUES('BL-C','B-TEST','بسته‌بندی','کارتن آزمایشی','1/100','عدد');
    INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,created_by_user_id,created_by_name,bom_revision_id,bom_revision_no)
    VALUES('WF-PACK','production','','','','محصول آزمایشی','1405/06/20','RELEASE-TEST','آزمایشی','B-TEST',1);
    INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,status,created_by_user_id,created_by_name)
    VALUES('Q-PACK','Q-PACK','production','WF-PACK','TEST-RAW','محصول آزمایشی','عدد',10,'TEST-LOT','received','RELEASE-TEST','آزمایشی')`);
  db.exec("CREATE TABLE IF NOT EXISTS packaging_receipts(source_release_id TEXT PRIMARY KEY,declared_qty INTEGER,received_qty INTEGER,discrepancy_reason TEXT DEFAULT '',received_by_user_id TEXT,received_by_name TEXT,received_at TEXT DEFAULT CURRENT_TIMESTAMP);INSERT INTO packaging_receipts(source_release_id,declared_qty,received_qty,received_by_user_id,received_by_name) VALUES('Q-PACK',10,10,'usr-danesh','دانش')");
  return route('packaging-batches');
}
test('packaging sums repeated stock usage before any deduction', async () => {
  const api=await packagingFixture("6/5");
  const payload={flowVersion:PHYSICAL_PACKAGING_VERSION,sourceReleaseId:'Q-PACK',packagingDate:'1405/06/20',finalLot:'TEST-LOT',packedQty:5,consumptions:[{bomLineId:'BL-1',inventoryItemId:'TEST-PACK',quantity:6},{bomLineId:'BL-2',inventoryItemId:'TEST-PACK',quantity:6}]};
  const response=await post(api,payload); assert.equal(response.status,409,JSON.stringify(await response.json()));
  assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,10);
  assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-PACK'").get().q,10);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});
test('packaging rechecks consumed source quantity even if warehouse stock was replenished', async () => {
  const api=await packagingFixture("1/6");
  const payload={flowVersion:PHYSICAL_PACKAGING_VERSION,sourceReleaseId:'Q-PACK',packagingDate:'1405/06/20',finalLot:'TEST-LOT',packedQty:6,consumptions:[{bomLineId:'BL-1',inventoryItemId:'TEST-PACK',quantity:1},{bomLineId:'BL-2',inventoryItemId:'TEST-PACK',quantity:1}]};
  beforeBatch=async()=> { const winner=await post(api,payload); assert.equal(winner.status,201,JSON.stringify(await winner.json())); db.exec("UPDATE inventory_items SET current_qty=10 WHERE id='TEST-STOCK'"); };
  const response=await post(api,payload); assert.equal(response.status,409,JSON.stringify(await response.json()));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,1);
  assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-PACK'").get().q,8);
});
const post = (api, payload, key = payload.requestKey || crypto.randomUUID()) => api.POST(new Request('http://localhost/api/test', { method: 'POST', headers: { 'content-type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(explicitFinancePayload(payload)) }));

async function recoveryFixture() {
  setup(); stock(10);
  db.exec("UPDATE warehouses SET code='WH-FIN' WHERE id='TEST-RAW'; UPDATE inventory_items SET unit='عدد' WHERE id='TEST-STOCK'");
  const payload={inventoryItemId:'TEST-STOCK',quantity:10,dispatchDate:'1405/06/20',destinationName:'آزمون',recipientName:'آزمون'};
  return {api:await route('sterile-dispatches'),recovery:await route('operation-requests'),payload,identity:{scope:'sterile:create',requestKey:'recovery-request-0001',payloadHash:await payloadHash(payload)}};
}
const checkReceipt=(api,identity)=>api.GET(new Request('http://localhost/api/operation-requests?'+new URLSearchParams(identity)));

test('receipt lookup recovers a committed document without its payload; cancellation never deletes it',async()=>{
 const {api,recovery,payload,identity}=await recoveryFixture();
 assert.equal((await post(api,payload,identity.requestKey)).status,201);
 const r=await checkReceipt(recovery,identity),result=await r.json();
 assert.equal(result.operation.status,'committed');assert.ok(result.operation.documentId);assert.equal(r.headers.get('Cache-Control'),'private, no-store');
 const cancel=await post(recovery,identity);assert.deepEqual((await cancel.json()).operation,result.operation);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM operation_cancellations').get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM sterile_dispatches').get().n,1);
 assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,0);
});

test('unknown receipt reads do not mutate; cancellation fences every late retry',async()=>{
 const {api,recovery,payload,identity}=await recoveryFixture();
 assert.equal((await(await checkReceipt(recovery,identity)).json()).operation.status,'unknown');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM operation_cancellations').get().n,0);
 assert.equal((await(await post(recovery,identity)).json()).operation.status,'cancelled');
 assert.equal((await(await post(recovery,identity)).json()).operation.status,'cancelled');
 const late=await post(api,payload,identity.requestKey);assert.equal(late.status,409);assert.equal(late.headers.get('Idempotency-Status'),'cancelled');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM sterile_dispatches').get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
 assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,10);
});

test('cancellation winning after stock preflight prevents a late transaction commit',async()=>{
 const {api,recovery,payload,identity}=await recoveryFixture();
 beforeBatch=async()=>{assert.equal((await(await post(recovery,identity)).json()).operation.status,'cancelled');};
 const late=await post(api,payload,identity.requestKey);assert.equal(late.status,409,await late.clone().text());
 assert.equal(late.headers.get('Idempotency-Status'),'cancelled');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM operation_requests').get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
 assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,10);
});

test('a commit winning during cancellation returns its receipt without adding a cancellation',async()=>{
 const {api,recovery,payload,identity}=await recoveryFixture();
 beforeBatch=async()=>{assert.equal((await post(api,payload,identity.requestKey)).status,201);};
 const result=await(await post(recovery,identity)).json();assert.equal(result.operation.status,'committed');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM operation_cancellations').get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM sterile_dispatches').get().n,1);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);
});

test('receipts are scoped to current owner and endpoint; body user IDs cannot override ownership',async()=>{
 const {api,recovery,payload,identity}=await recoveryFixture();
 await post(api,payload,identity.requestKey);
 const original=user.id;user.id='OTHER-USER';
 try {
  assert.equal((await(await checkReceipt(recovery,identity)).json()).operation.status,'unknown');
  const result=await(await post(recovery,{...identity,userId:original})).json();assert.equal(result.operation.status,'cancelled');
 }finally{user.id=original;}
 assert.equal((await(await checkReceipt(recovery,identity)).json()).operation.status,'committed');
 assert.equal((await(await checkReceipt(recovery,{...identity,scope:'packaging:create'})).json()).operation.status,'unknown');
 assert.equal(db.prepare('SELECT user_id FROM operation_cancellations').get().user_id,'OTHER-USER');
});

test('receipt reads and cancellation recheck their respective role permissions',async()=>{
 const {recovery,identity}=await recoveryFixture();
 globalThis.__releaseTest.denied.add('sterile-dispatch:view');
 assert.equal((await checkReceipt(recovery,identity)).status,403);assert.equal((await post(recovery,identity)).status,403);
 globalThis.__releaseTest.denied.clear();globalThis.__releaseTest.denied.add('sterile-dispatch:record');
 assert.equal((await checkReceipt(recovery,identity)).status,200);assert.equal((await post(recovery,identity)).status,403);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM operation_cancellations').get().n,0);
});

test('mismatched receipt hashes and unknown operation scopes are rejected without writes',async()=>{
 const {api,recovery,payload,identity}=await recoveryFixture();await post(api,payload,identity.requestKey);
 assert.equal((await checkReceipt(recovery,{...identity,payloadHash:'0'.repeat(64)})).status,409);
 assert.equal((await post(recovery,{...identity,payloadHash:'0'.repeat(64)})).status,409);
 assert.equal((await post(recovery,{...identity,scope:'anything:create'})).status,400);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM operation_cancellations').get().n,0);
});

test('sterile uses the uniquely defined active final warehouse without reviving the retired code',async()=>{
  setup();stock(10);
  db.exec("UPDATE warehouses SET code='WH-FP',warehouse_type='finished' WHERE id='TEST-RAW'; UPDATE inventory_items SET unit='عدد' WHERE id='TEST-STOCK';");
  const api=await route('sterile-dispatches');
  const response=await api.GET(new Request('http://localhost/api/sterile-dispatches'));
  assert.equal(response.status,200);assert.equal((await response.json()).items[0].warehouseId,'TEST-RAW');
  const result=await post(api,{inventoryItemId:'TEST-STOCK',quantity:2,dispatchDate:'1405/07/21',destinationName:'آزمایشی',recipientName:'آزمایشی'});
  assert.equal(result.status,201,await result.clone().text());
  assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,8);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM warehouses WHERE code='WH-FIN'").get().n,0);
});

test('legacy final stock without Lot remains selectable with an explicit warning by owner policy',async()=>{
  setup();stock(10);db.exec("UPDATE warehouses SET warehouse_type='finished',code='WH-FP' WHERE id='TEST-RAW';UPDATE inventory_items SET lot_number='' WHERE id='TEST-STOCK'");
  const api=await route('sterile-dispatches');const before=await(await api.GET(new Request('http://localhost/api/test'))).json();
  assert.equal(before.items.length,1);assert.equal(before.untraceableCount,1);
  const response=await post(api,{inventoryItemId:'TEST-STOCK',quantity:1,dispatchDate:'1405/07/21',destinationName:'آزمایشی',recipientName:'آزمایشی'});
  assert.equal(response.status,201,await response.clone().text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,9);
});

test('correcting a plan batch month preserves identifiers and targets and commits one audit; stale requests write nothing',async()=>{
  setup();user.id='usr-milad-zamani';monthlyRole('owner');
  db.exec(`INSERT INTO production_plans(id,plan_code,plan_batch_code,plan_month,product_name,target_count,start_date,due_date,created_by_user_id,created_by_name)
    VALUES ('MONTH-A','AP0506-3-01','AP0506-3','شهریور ۱۴۰۵','تروکار',100,'1405/07/01','1405/07/25','RELEASE-TEST','آزمایشی'),
    ('MONTH-B','AP0506-3-02','AP0506-3','شهریور ۱۴۰۵','کلیپس',50,'1405/07/01','1405/07/25','RELEASE-TEST','آزمایشی')`);
  const api=await route('production-plans'),payload={action:'correct-batch-month',batchCode:'AP0506-3',planMonth:'مهر ۱۴۰۵',expectedMonth:'شهریور ۱۴۰۵',reason:'تصحیح ماه اشتباه با تأیید مالک'};
  globalThis.__releaseTest.denied.add('plan:edit');assert.equal((await post(api,payload)).status,403);globalThis.__releaseTest.denied.clear();
  const close=()=>db.exec(`INSERT INTO monthly_closings(id,close_no,plan_month,status,snapshot_json,closed_by_user_id,closed_by_name) VALUES('RACE-M','RACE-M','مهر 1405','closed','{}','RELEASE-TEST','آزمایشی')`);
  close();assert.equal((await post(api,payload)).status,409);db.exec("DELETE FROM monthly_closings WHERE id='RACE-M'");
  beforeBatch=close;assert.equal((await post(api,payload)).status,409);assert.equal(db.prepare("SELECT plan_month FROM production_plans WHERE id='MONTH-A'").get().plan_month,'شهریور ۱۴۰۵');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='correct_plan_month'").get().n,0);db.exec("DELETE FROM monthly_closings WHERE id='RACE-M'");
  const response=await post(api,payload);assert.equal(response.status,200,await response.clone().text());
  assert.equal(db.prepare("SELECT SUM(target_count) n FROM production_plans WHERE plan_month='مهر ۱۴۰۵'").get().n,150);
  assert.equal(db.prepare("SELECT plan_code FROM production_plans WHERE id='MONTH-A'").get().plan_code,'AP0506-3-01');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='correct_plan_month'").get().n,1);
  assert.equal((await post(api,payload)).status,409);assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='correct_plan_month'").get().n,1);
});

test('a reviewed ledger baseline closes the documentary gap without changing stock or forging a historic receipt',async()=>{
  setup();stock(10);db.exec("UPDATE inventory_items SET catalog_item_id='CAT-STOCK' WHERE id='TEST-STOCK';INSERT INTO inventory_catalog(id,code,name,base_unit,created_by_user_id,created_by_name) VALUES('CAT-STOCK','KNOWN-STOCK','آزمایشی','کیلوگرم','RELEASE-TEST','آزمایشی');INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,movement_date,created_by_user_id,created_by_name) VALUES('PREVIOUS-OUT','out','TEST-RAW','TEST-STOCK','آزمایشی','کیلوگرم',2,'1405/06/01','RELEASE-TEST','آزمایشی')");
  const api=await route('warehouses'),url=new Request('http://localhost/api/warehouses?catalogItemId=CAT-STOCK&warehouseId=TEST-RAW');
  const before=await(await api.GET(url)).json();assert.equal(before.cardex.reconciliationDifference,12);assert.equal(before.cardex.reconciliation[0].ledgerBalance,-2);
  const payload={action:'record-ledger-baseline',itemId:'TEST-STOCK',expectedQty:10,expectedLedger:-2,reason:'تأیید مبنای موجودی از اسناد و شمارش مسئول انبار'};
  globalThis.__releaseTest.denied.add('warehouse:approve');assert.equal((await post(api,payload)).status,403);globalThis.__releaseTest.denied.clear();
  const response=await post(api,payload);assert.equal(response.status,200,await response.clone().text());
  assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,10);
  assert.equal(db.prepare("SELECT quantity q FROM inventory_movements WHERE movement_type='ledger_baseline_in'").get().q,12);
  const after=await(await api.GET(url)).json();assert.equal(after.cardex.reconciliationDifference,0);assert.equal(after.cardex.reconciliation.length,0);
  assert.equal((await post(api,payload)).status,409);assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE movement_type LIKE 'ledger_baseline_%'").get().n,1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='ledger_baseline'").get().n,1);
});

test('missing or ambiguous final warehouses are configuration errors; fallback never widens role or warehouse access',async()=>{
  setup();stock(10);const api=await route('sterile-dispatches');
  assert.equal((await api.GET(new Request('http://localhost/api/sterile-dispatches'))).status,409);
  globalThis.__releaseTest.denied.add('sterile-dispatch:view');
  assert.equal((await api.GET(new Request('http://localhost/api/sterile-dispatches'))).status,403);
  globalThis.__releaseTest.denied.clear();
  db.exec("UPDATE warehouses SET code='WH-FP',warehouse_type='finished' WHERE id='TEST-RAW';");
  globalThis.__releaseTest.manager=false;
  assert.equal((await api.GET(new Request('http://localhost/api/sterile-dispatches'))).status,403);
  globalThis.__releaseTest.manager=true;
  db.exec("INSERT INTO warehouses(id,code,name,warehouse_type,is_active) VALUES('OTHER-FIN','WH-FP2','آزمایشی دوم','finished',1);");
  assert.equal((await api.GET(new Request('http://localhost/api/sterile-dispatches'))).status,409);
  assert.equal((await post(api,{inventoryItemId:'TEST-STOCK',quantity:2,dispatchDate:'1405/07/21',destinationName:'آزمایشی',recipientName:'آزمایشی'})).status,409);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sterile_dispatches').get().n,0);
  assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,10);
});

test('sterile retry returns the committed dispatch even when the first call exhausted stock',async()=>{
  setup();stock(10);db.exec("UPDATE warehouses SET code='WH-FIN' WHERE id='TEST-RAW'; UPDATE inventory_items SET unit='عدد' WHERE id='TEST-STOCK'");
  const api=await route('sterile-dispatches'),key='sterile-exhausted-retry-0001';
  const payload={inventoryItemId:'TEST-STOCK',quantity:10,dispatchDate:'1405/06/20',destinationName:'آزمون',recipientName:'آزمون'};
  const first=await post(api,payload,key);assert.equal(first.status,201,await first.clone().text());assert.equal(first.headers.get('Idempotency-Status'),'committed');
  const second=await post(api,payload,key);assert.equal(second.status,201,await second.clone().text());assert.equal(second.headers.get('Idempotency-Status'),'replayed');
  assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='TEST-STOCK'").get().n,0);
  for(const table of ['sterile_dispatches','inventory_movements','operation_requests'])assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n,1);
  assert.equal((await post(api,{...payload,quantity:9},key)).status,409);
  globalThis.__releaseTest.denied.add('sterile-dispatch:record');assert.equal((await post(api,payload,key)).status,403);
});

test('concurrent identical sterile submissions commit one ledger entry and both succeed',async()=>{
  setup();stock(10);db.exec("UPDATE warehouses SET code='WH-FIN' WHERE id='TEST-RAW'; UPDATE inventory_items SET unit='عدد' WHERE id='TEST-STOCK'");
  const api=await route('sterile-dispatches'),key='sterile-concurrent-retry-0001';
  const payload={inventoryItemId:'TEST-STOCK',quantity:10,dispatchDate:'1405/06/20',destinationName:'آزمون',recipientName:'آزمون'};
  beforeBatch=async()=>assert.equal((await post(api,payload,key)).status,201);
  const losingResponse=await post(api,payload,key);assert.equal(losingResponse.status,201,await losingResponse.clone().text());assert.equal(losingResponse.headers.get('Idempotency-Status'),'replayed');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM operation_requests').get().n,1);
});

test('a late failure rolls back both stock and request claim so the same key can succeed later',async()=>{
  setup();stock(10);db.exec("UPDATE warehouses SET code='WH-FIN' WHERE id='TEST-RAW'; UPDATE inventory_items SET unit='عدد' WHERE id='TEST-STOCK'; CREATE TRIGGER test_fail_movement BEFORE INSERT ON inventory_movements BEGIN SELECT RAISE(ABORT,'TEST_LATE_FAILURE'); END;");
  const api=await route('sterile-dispatches'),key='sterile-rollback-retry-0001';
  const payload={inventoryItemId:'TEST-STOCK',quantity:10,dispatchDate:'1405/06/20',destinationName:'آزمون',recipientName:'آزمون'};
  assert.equal((await post(api,payload,key)).status,500);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM operation_requests').get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sterile_dispatches').get().n,0);
  assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='TEST-STOCK'").get().n,10);
  db.exec('DROP TRIGGER test_fail_movement');assert.equal((await post(api,payload,key)).status,201);
});

test('packaging retry does not consume parts or produce another final QC batch',async()=>{
  const api=await packagingFixture("1/5"),key='packaging-retry-0001';
  const payload={flowVersion:PHYSICAL_PACKAGING_VERSION,sourceReleaseId:'Q-PACK',packagingDate:'1405/06/20',finalLot:'TEST-LOT',packedQty:10,consumptions:[{bomLineId:'BL-1',inventoryItemId:'TEST-PACK',quantity:2},{bomLineId:'BL-2',inventoryItemId:'TEST-PACK',quantity:2}]};
  assert.equal((await post(api,payload,key)).status,201);
  const counts=()=>[db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,db.prepare('SELECT COUNT(*) n FROM quality_releases').get().n,db.prepare("SELECT current_qty n FROM inventory_items WHERE id='TEST-PACK'").get().n];
  const before=counts();const retry=await post(api,payload,key);assert.equal(retry.status,201,await retry.clone().text());assert.equal(retry.headers.get('Idempotency-Status'),'replayed');assert.deepEqual(counts(),before);
});

test('production retry replays the same source allocation and rejects changed content',async()=>{
  const {api,payload}=await staplerOutputFixture();const key='workflow-retry-0001';
  const first=await post(api,payload,key);const data=await first.json();assert.equal(first.status,201,JSON.stringify(data));
  const retry=await post(api,payload,key);const repeated=await retry.json();assert.equal(retry.status,201,JSON.stringify(repeated));assert.equal(repeated.record.id,data.record.id);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM workflow_module_outputs').get().n,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM quality_releases').get().n,1);
  assert.equal((await post(api,{...payload,totalCount:50,acceptedCount:50},key)).status,409);
  // Missing client keys fail closed rather than reverting to a second allocation.
  assert.equal((await post(api,payload,'')).status,400);
});
function stock(qty = 100) {
  db.exec(`INSERT INTO warehouses(id,code,name,warehouse_type) VALUES ('TEST-RAW','WH-RAW','آزمایشی','raw');
    INSERT INTO warehouses(id,code,name,warehouse_type) VALUES ('TEST-DST','TEST-DST','مقصد آزمایشی','raw');`);
  db.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES ('TEST-STOCK','TEST-RAW','آزمایشی','کیلوگرم',?,'TEST-LOT')").run(qty);
}
async function injection() {
  setup(); stock(); const api = await route('injection-material-requests'); await api.GET(new Request('http://localhost/api/test'));
  db.exec(`INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,approved_kg,status,requested_by_user_id,requested_by_name)
    VALUES ('TEST-IMR','TEST-IMR','1405/06/20','TEST','TEST-STOCK','آزمایشی',10,10,'approved','RELEASE-TEST','آزمایشی')`);
  return api;
}
test('integer entry accepts both Persian digit sets without changing decimal meaning', () => {
  for (const value of ['۱۲۳', '١٢٣', '123', '۱٬۲۳۴', '1,234']) assert.equal(parseIntegerInput(value).valid, true);
  for (const value of ['1.5', '۱٫۵', '12a3', '-4', '1,2', '۹۰۰۷۱۹۹۲۵۴۷۴۰۹۹۲']) assert.equal(parseIntegerInput(value).valid, false, value);
  assert.equal(parseIntegerInput('١٢٣').value, 123); assert.equal(parseIntegerInput('').empty, true);
});

function monthlyFixture() {
  setup();stock();user.id='usr-milad-zamani';monthlyRole('owner');
  db.exec(`INSERT INTO production_plans(id,plan_code,plan_month,product_name,target_count,start_date,due_date,status,created_by_user_id,created_by_name)
    VALUES('MONTH-PLAN','MONTH-PLAN','مرداد 1405','محصول آزمون',10,'1405/05/01','1405/05/31','draft','RELEASE-TEST','آزمون'),
    ('MONTH-OLD','MONTH-OLD','مرداد 1405','محصول دیگر',0,'1405/05/01','1405/05/31','closed','RELEASE-TEST','آزمون');
    INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes)
    VALUES('MOD-MONTH','1405/05/12','آزمون','بسته بندی','محصول آزمون','',10,10,'07:00','08:00',60);
    INSERT INTO assembly_consumptions(id,workflow_record_id,production_order_id,cleanroom_request_id,request_line_id,item_name,unit,quantity,created_by_user_id,created_by_name)
    VALUES('ASC-MONTH','MOD-MONTH','','','','قطعه آزمون','عدد',12,'RELEASE-TEST','آزمون');`);
  return route('monthly-closing');
}
test('monthly plan access follows explicit grants even when account identifiers differ',async()=>{
 const api=await monthlyFixture();
 user.id='usr-milad-zamani';monthlyRole('none');
 assert.equal((await api.GET(new Request('http://localhost/api/test'))).status,403);
 user.id='ANOTHER-PLANNING-ROLE-HOLDER';monthlyRole('reader');
 const readable=await api.GET(new Request('http://localhost/api/test'));assert.equal(readable.status,200,await readable.clone().text());
 assert.equal((await readable.json()).permissions.canClose,false);
 assert.equal((await post(api,{action:'close',planMonth:'مرداد 1405'})).status,403);
});

test('month report includes module consumption once by work date even without an order',async()=>{
  const api=await monthlyFixture();const data=await(await api.GET(new Request('http://localhost/api/test?month='+encodeURIComponent('مرداد 1405')))).json();
  assert.equal(data.report.materials.length,1);assert.equal(data.report.materials[0].quantity,12);assert.equal(data.report.materials[0].source,'مونتاژ');
  assert.equal(data.report.blockers.unresolvedSources,0);
  const next=await(await api.GET(new Request('http://localhost/api/test?month='+encodeURIComponent('شهریور 1405')))).json();assert.equal(next.report.materials.length,0);
});

test('module packaging pending QC or awaiting receipt prevents month closing',async()=>{
  const api=await monthlyFixture();db.exec(`INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,status,created_by_user_id,created_by_name)
    VALUES('MONTH-QC','MONTH-QC','module_stapler_packaging','MOD-MONTH','TEST-DST','محصول آزمون','عدد',10,'pending_qc','RELEASE-TEST','آزمون')`);
  for(const status of ['pending_qc','qc_approved']){
    db.prepare('UPDATE quality_releases SET status=? WHERE id=?').run(status,'MONTH-QC');
    const response=await post(api,{action:'close',planMonth:'مرداد 1405',varianceNotes:'آزمون'});assert.equal(response.status,400,await response.text());
  }
  assert.equal(db.prepare('SELECT COUNT(*) n FROM monthly_closings').get().n,0);
});

test('closed month rejects backdated stock and child edits; reopen preserves every plan status',async()=>{
  const api=await monthlyFixture();const before=db.prepare('SELECT id,status FROM production_plans ORDER BY id').all();
  const close=await post(api,{action:'close',planMonth:'مرداد 1405',varianceNotes:'آزمون اختلاف'});assert.equal(close.status,201,await close.text());
  assert.deepEqual(db.prepare('SELECT id,status FROM production_plans ORDER BY id').all(),before);
  assert.throws(()=>db.exec("UPDATE module_records SET healthy_count=9 WHERE id='MOD-MONTH'"),/PERIOD_CLOSED/);
  assert.throws(()=>db.exec("UPDATE assembly_consumptions SET quantity=13 WHERE id='ASC-MONTH'"),/PERIOD_CLOSED/);
  const warehouse=await route('warehouses');
  for(const movementDate of ['1405/05/13','۱۴۰۵/۰۵/۱۳','١٤٠٥/٠٥/١٣','2026-08-04']){
    const r=await post(warehouse,{action:'record-movement',warehouseId:'TEST-RAW',itemId:'TEST-STOCK',quantity:1,movementType:'out',movementDate});assert.equal(r.status,409,await r.text());
  }
  assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='TEST-STOCK'").get().n,100);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
  const reopen=await post(api,{action:'reopen',planMonth:'مرداد 1405',reason:'اصلاح آزمایشی'});assert.equal(reopen.status,201,await reopen.text());
  assert.deepEqual(db.prepare('SELECT id,status FROM production_plans ORDER BY id').all(),before);
  db.exec("UPDATE module_records SET healthy_count=9 WHERE id='MOD-MONTH'");
});

test('month close detects an operational write between report calculation and commit',async()=>{
  const api=await monthlyFixture();beforeBatch=()=>db.exec("UPDATE module_records SET healthy_count=8 WHERE id='MOD-MONTH'");
  const r=await post(api,{action:'close',planMonth:'مرداد 1405',varianceNotes:'آزمون'});assert.equal(r.status,409,await r.text());
  assert.equal(db.prepare('SELECT COUNT(*) n FROM monthly_closings').get().n,0);
});

test('an old closed snapshot protects Jalali edits without inventing historic plan states',async()=>{
  const api=await monthlyFixture();db.exec(`INSERT INTO monthly_closings(id,close_no,plan_month,status,snapshot_json,closed_by_user_id,closed_by_name) VALUES('LEGACY-CLOSE','LEGACY-CLOSE','مرداد ۱۴۰۵','closed','{}','RELEASE-TEST','آزمون')`);
  assert.throws(()=>db.exec("DELETE FROM module_records WHERE id='MOD-MONTH'"),/PERIOD_CLOSED/);
  const old=await(await api.GET(new Request('http://test.invalid?month='+encodeURIComponent('مرداد 1405')))).json();
  assert.equal(old.report,null);assert.match(old.reportError,/جایگزین/);assert.deepEqual(old.months,['مرداد 1405']);
  assert.throws(()=>db.exec("UPDATE module_records SET work_date='2026-08-04' WHERE id='MOD-MONTH'"),/PERIOD_CLOSED/);
  const r=await post(api,{action:'reopen',planMonth:'مرداد ۱۴۰۵',reason:'بررسی سابقه'});assert.equal(r.status,201,await r.text());
  assert.equal(db.prepare("SELECT status FROM production_plans WHERE id='MONTH-OLD'").get().status,'closed');
});

test('monthly selector includes unplanned operational months in both date calendars',async()=>{
  const api=await monthlyFixture();db.exec("DELETE FROM production_plans; UPDATE module_records SET work_date='2026-09-11' WHERE id='MOD-MONTH'");
  const data=await(await api.GET(new Request('http://test.invalid'))).json();
  assert.deepEqual(data.months,['شهریور 1405']);assert.equal(data.report.materials[0].quantity,12);
});

test('month closes only after its final day ends, including leap Esfand and Tehran midnight',()=>{
  const p=productionPeriod('اسفند ۱۴۰۳');assert.equal(p.gregorianEnd,'2025/03/21');
  assert.equal(periodHasEnded(p,new Date('2025-03-20T20:29:59Z')),false);
  assert.equal(periodHasEnded(p,new Date('2025-03-20T20:30:00Z')),true);
});

async function staplerOutputFixture() {
  setup();stock();
  db.exec(`UPDATE warehouses SET code='WH-FP' WHERE id='TEST-DST';
    INSERT INTO products(id,code,name,family,variant) VALUES('STP-TEST','STP-TEST','استپلر 60P','استپلر','60P');
    INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('STP-BOM','STP-TEST',1,'active');
    INSERT INTO work_shifts(id,code,name,start_time,end_time,is_active) VALUES('STP-SHIFT','STP-SHIFT','آزمون','07:00','17:00',1);
    INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,status,created_by_user_id,created_by_name)
    VALUES('STP-ORDER','STP-ORDER','STP-PLAN','STP-PLAN','استپلر 60P','STP-BOM',1,'1405/06/20',1000,'آزمون','released','RELEASE-TEST','آزمون');
    INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes)
    VALUES('STP-MODULE','1405/06/20','آزمون','بسته بندی','استپلر 60P','STP-ORDER',100,100,'07:00','08:00',60);`);
  const payload={counter:'TEST-COUNT',productSize:'60P',productionConditions:'TEST ONLY',exitDate:'1405/06/20',outputWarehouseId:'TEST-DST',outputItemName:'استپلر 60P',outputLotNumber:'STP-LOT',shift:'STP-SHIFT',formType:'production',planId:'STP-PLAN',productionOrderId:'STP-ORDER',workDate:'1405/06/20',productName:'استپلر 60P',bomRevisionId:'STP-BOM',bomRevisionNo:1,sourceModuleId:'STP-MODULE',totalCount:100,acceptedCount:100,repairedCount:0,scrapCount:0,rejectedCount:0};
  return {api:await route('workflow-records'),payload};
}

test('stapler source output becomes one final QC batch without another parts consumption',async()=>{
  const {api,payload}=await staplerOutputFixture();
  const response=await post(api,payload);assert.equal(response.status,201,await response.text());
  assert.equal((await post(api,payload)).status,409);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM workflow_module_outputs').get().n,1);
  assert.deepEqual({...db.prepare('SELECT source_type,target_warehouse_id,quantity FROM quality_releases').get()},{source_type:'packaging_stapler',target_warehouse_id:'TEST-DST',quantity:100});
  assert.equal(db.prepare('SELECT COUNT(*) n FROM assembly_consumptions').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});

test('new unlabeled Stapler output goes to Danesh while historical labeled output keeps its original final handoff',async()=>{
 const {api,payload}=await staplerOutputFixture();
 db.exec("INSERT INTO warehouses(id,code,name) VALUES('DANESH','WH-PACK','بسته‌بندی دانش')");
 const marker={rule:'labels-at-danesh-14050803-v1',sourceModuleId:'STP-MODULE',source:'تأیید مدیر؛ لیبل‌گذاری توسط دانش',deferredInputs:[]};
 db.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('STP-MODULE','module',?)").run(JSON.stringify({labelsDeferred:marker}));
 const response=await post(api,{...payload,outputWarehouseId:'DANESH'});assert.equal(response.status,201,await response.clone().text());
 assert.deepEqual({...db.prepare('SELECT source_type,target_warehouse_id,quantity FROM quality_releases').get()},{source_type:'production',target_warehouse_id:'DANESH',quantity:100});
 const output=db.prepare("SELECT details_json FROM record_operation_details WHERE record_type='production'").get();assert.deepEqual(JSON.parse(output.details_json).labelsDeferred,marker);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM assembly_consumptions').get().n,0);
});
test('a concurrent change to the source labeling handoff cannot route an outdated declaration',async()=>{
 const {api,payload}=await staplerOutputFixture();db.exec("INSERT INTO warehouses(id,code,name) VALUES('DANESH','WH-PACK','بسته‌بندی دانش')");
 const marker={rule:'labels-at-danesh-14050803-v1',sourceModuleId:'STP-MODULE',source:'تأیید مدیر',deferredInputs:[]};
 db.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('STP-MODULE','module',?)").run(JSON.stringify({labelsDeferred:marker}));
 beforeBatch=async()=>{db.exec("UPDATE record_operation_details SET details_json='{}' WHERE record_id='STP-MODULE'");};
 const response=await post(api,{...payload,outputWarehouseId:'DANESH'});assert.equal(response.status,409,await response.clone().text());
 assert.equal(db.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM workflow_module_outputs').get().n,0);
});

test('partial stapler declarations share a guarded source balance under concurrency',async()=>{
  const {api,payload}=await staplerOutputFixture();
  // The request wins while the other request is assembling its transaction.
  beforeBatch=async()=>{const win=await post(api,{...payload,totalCount:60,acceptedCount:60});assert.equal(win.status,201,await win.text());};
  // Allocation is guarded by a trigger, so the adapter hooks on its statement as well.
  const response=await post(api,{...payload,totalCount:60,acceptedCount:60});assert.equal(response.status,409,await response.text());
  assert.equal(db.prepare('SELECT SUM(quantity) n FROM quality_releases').get().n,60);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,1);
  const remainder=await post(api,{...payload,totalCount:40,acceptedCount:40});assert.equal(remainder.status,201,await remainder.text());
  assert.equal(db.prepare('SELECT SUM(quantity) n FROM quality_releases').get().n,100);
});

test('legacy module QC quantities and wrong source/order prevent another stapler declaration',async()=>{
  const {api,payload}=await staplerOutputFixture();
  assert.equal((await post(api,{...payload,sourceModuleId:''})).status,409);
  assert.equal((await post(api,{...payload,cleanroomRequestId:'DO-NOT-CONSUME'})).status,400);
  db.exec("UPDATE module_records SET work_order='OTHER-ORDER' WHERE id='STP-MODULE'");
  assert.equal((await post(api,payload)).status,409);
  db.exec("UPDATE module_records SET work_order='STP-ORDER' WHERE id='STP-MODULE'");
  db.exec(`INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,created_by_user_id,created_by_name)
    VALUES('STP-LEGACY','STP-LEGACY','module_stapler_packaging','STP-MODULE','TEST-DST','استپلر 60P',100,'RELEASE-TEST','آزمون')`);
  assert.equal((await post(api,payload)).status,409);assert.equal(db.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,0);
});

test('unassigned and legacy product placeholders remain selectable for stapler output',async()=>{
  const {staplerOutputSources}=await import('../app/lib/stapler-output.mjs');
  for(const reference of ['', 'WO-استپلر 60P']) {
    const {api,payload}=await staplerOutputFixture();
    db.prepare("UPDATE module_records SET work_order=? WHERE id='STP-MODULE'").run(reference);
    assert.deepEqual((await staplerOutputSources(adapter,'استپلر 60P','STP-ORDER')).map(r=>r.id),['STP-MODULE']);
    assert.deepEqual(await staplerOutputSources(adapter,'هموکلیپس Large','STP-ORDER'),[]);
    const saved=await post(api,payload);assert.equal(saved.status,201,await saved.text());
    assert.deepEqual(await staplerOutputSources(adapter,'استپلر 60P','STP-ORDER'),[]);
    assert.equal((await post(api,payload)).status,409);
  }
});

test('a real order named like a historical placeholder cannot be borrowed by another order',async()=>{
  const {api,payload}=await staplerOutputFixture();
  db.exec(`UPDATE module_records SET work_order='WO-استپلر 60P' WHERE id='STP-MODULE';
    INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,status,created_by_user_id,created_by_name)
    SELECT 'OTHER','WO-استپلر 60P',plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,status,created_by_user_id,created_by_name FROM production_orders WHERE id='STP-ORDER'`);
  assert.equal((await post(api,payload)).status,409);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,0);
});

test('production form reads only destination identity without inventory permissions',async()=>{
  const {api,payload}=await staplerOutputFixture();
  globalThis.__releaseTest.denied.add('warehouse:view');
  const response=await api.GET(new Request('http://test.invalid/api/workflow-records?action=output-warehouses'));
  assert.equal(response.status,200);
  const data=await response.json();
  assert.equal(data.warehouses.length,1);
  assert.deepEqual(Object.keys(data.warehouses[0]).sort(),['code','id','name']);
  assert.equal(data.warehouses[0].code,'WH-FP');
  globalThis.__releaseTest.denied.add('forms:record');
  assert.equal((await post(api,payload)).status,403);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,0);
  globalThis.__releaseTest.denied.add('forms:view');
  assert.equal((await api.GET(new Request('http://test.invalid/api/workflow-records?action=output-warehouses'))).status,403);
});
test('daily form history pages beyond 200 and filters permissions before paging',async()=>{
  setup();
  const insert=db.prepare(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,created_by_user_id,created_by_name,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,'2026-09-25 08:00:00')`);
  for(let index=1;index<=230;index++)insert.run(`WR-${String(index).padStart(3,'0')}`,'production','PLAN','PLAN','ORDER','محصول','1405/07/03',user.id,user.displayName);
  for(let index=1;index<=105;index++)insert.run(`IR-${String(index).padStart(3,'0')}`,'injection','PLAN','PLAN','ORDER','قطعه تزریقی','1405/07/03',user.id,user.displayName);
  db.prepare(`INSERT INTO production_waste_rows(id,workflow_record_id,sort_order,item_name,quantity) VALUES('WASTE-OLD','IR-001',1,'ضایعات آزمایشی',2)`).run();
  const api=await route('workflow-records');
  let cursor=null,all=[];
  do {
    const params=new URLSearchParams({pageSize:'100'});if(cursor)params.set('cursor',cursor);
    const response=await api.GET(new Request(`http://test.invalid/api/workflow-records?${params}`));
    assert.equal(response.status,200);
    const data=await response.json();all.push(...data.records);cursor=data.nextCursor;
  }while(cursor);
  assert.equal(all.length,335);assert.equal(new Set(all.map(row=>row.id)).size,335);
  assert.equal(all.find(row=>row.id==='IR-001')?.wasteRows?.[0]?.itemName,'ضایعات آزمایشی');
  globalThis.__releaseTest.manager=false;globalThis.__releaseTest.allowedWorkflowTypes=['injection'];
  const first=await (await api.GET(new Request('http://test.invalid/api/workflow-records?pageSize=100'))).json();
  assert.equal(first.records.length,100);assert.ok(first.records.every(row=>row.formType==='injection'));
  const second=await (await api.GET(new Request(`http://test.invalid/api/workflow-records?${new URLSearchParams({pageSize:'100',cursor:first.nextCursor})}`))).json();
  assert.equal(second.records.length,5);assert.equal(second.nextCursor,null);
  assert.equal(second.records.at(-1).id,'IR-001');
  assert.equal((await api.GET(new Request('http://test.invalid/api/workflow-records?cursor=broken'))).status,400);
  globalThis.__releaseTest.denied.add('forms:view');
  assert.equal((await api.GET(new Request('http://test.invalid/api/workflow-records?pageSize=100'))).status,403);
});
test('injection delivery retry changes stock and movement once', async () => {
  const api = await injection(), key='injection-delivery-retry-0001';
  const payload={action:'deliver',id:'TEST-IMR',deliveredKg:10,deliveredColorGrams:0,colorItemId:''};
  assert.equal((await post(api,payload,key)).status,201);
  assert.equal((await post(api,payload,key)).status,200);
  assert.equal((await post(api,{...payload,deliveredKg:9},key)).status,409);
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='TEST-STOCK'").get().current_qty, 90);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n, 1);
});
test('stock changing between preflight and batch aborts the whole delivery', async () => {
  const api = await injection(); beforeBatch = () => db.exec("UPDATE inventory_items SET current_qty=5 WHERE id='TEST-STOCK'");
  assert.equal((await post(api, { action: 'deliver', id: 'TEST-IMR', deliveredKg: 10, deliveredColorGrams:0, colorItemId:'' })).status, 409);
  assert.equal(db.prepare("SELECT status FROM injection_material_requests WHERE id='TEST-IMR'").get().status, 'approved');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n, 0);
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='TEST-STOCK'").get().current_qty, 5);
});
test('concurrent transfer dispatch is rejected after the winning dispatch', async () => {
  setup(); stock(); const api = await route('warehouse-transfers'); await api.GET(new Request('http://localhost/api/test'));
  db.exec(`INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,requested_by_user_id,requested_by_name,requested_at)
    VALUES('TEST-TR','TEST-TR','TEST-RAW','TEST-DST','TEST-STOCK','آزمایشی','کیلوگرم',10,'RELEASE-TEST','آزمایشی','1405/06/20')`);
  beforeBatch = async () => { assert.equal((await post(api, { action: 'dispatch', id: 'TEST-TR' })).status, 200); };
  assert.equal((await post(api, { action: 'dispatch', id: 'TEST-TR' })).status, 409);
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='TEST-STOCK'").get().current_qty, 90);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n, 1);
});
test('finance rejects negative, nonfinite, unknown and inactive account entries', async () => {
  setup(); const api = await route('finance'); await api.GET(new Request('http://localhost/api/test'));
  db.exec("INSERT INTO finance_accounts(id,account_type,name,created_by_user_id,created_by_name) VALUES('TEST-ACCOUNT','bank','آزمایشی','RELEASE-TEST','آزمایشی')");
  const valid = { action: 'save-transaction', accountId: 'TEST-ACCOUNT', transactionDate: '1405/06/20', debit: 100, credit: 0 };
  for (const bad of [{credit:-20}, {debit:'NaN'}, {debit:'Infinity'}]) assert.equal((await post(api, {...valid, ...bad})).status, 422);
  assert.equal((await post(api, {...valid, accountId:'UNKNOWN'})).status,400);
  assert.equal((await post(api, valid)).status, 200);
  db.exec("UPDATE finance_accounts SET is_active=0 WHERE id='TEST-ACCOUNT'");
  assert.equal((await post(api, valid)).status, 400);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n, 1);
});
test('account balance includes transactions beyond the visible history limit', async () => {
  setup(); const api = await route('finance'); await api.GET(new Request('http://localhost/api/test'));
  db.exec("INSERT INTO finance_accounts(id,account_type,name,opening_balance,created_by_user_id,created_by_name) VALUES('TEST-ACCOUNT','bank','آزمایشی',50,'RELEASE-TEST','آزمایشی')");
  const insert = db.prepare("INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,debit,created_by_user_id,created_by_name) VALUES(?,'TEST-ACCOUNT','1405/06/20','receipt',1,'RELEASE-TEST','آزمایشی')");
  for (let i=0; i<1005; i++) insert.run(`TX-${i}`);
  const data = await (await api.GET(new Request('http://localhost/api/test'))).json();
  assert.equal(data.transactions.length, 1000); assert.equal(data.accounts[0].balance, 1055);
});
test('QC warehouse receipt is atomic and does not merge a different unit', async () => {
  setup(); stock(); const api = await route('quality-releases');
  db.exec("UPDATE warehouses SET keeper_user_id='RELEASE-TEST' WHERE id='TEST-DST'");
  db.exec(`INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,status,created_by_user_id,created_by_name)
    VALUES('TEST-QR','TEST-QR','production','TEST-MODULE','TEST-DST','آزمایشی','عدد',10,'qc_approved','RELEASE-TEST','آزمایشی');
    INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('DIFFERENT-UNIT','TEST-DST','آزمایشی','کیلوگرم',5)`);
  beforeBatch = async () => { const r=await post(api, {action:'receive',id:'TEST-QR'}); assert.equal(r.status,200,await r.text()); };
  const r=await post(api, {action:'receive',id:'TEST-QR'}); assert.equal(r.status,409,await r.text());
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='DIFFERENT-UNIT'").get().current_qty,5);
  assert.equal(db.prepare("SELECT SUM(current_qty) n FROM inventory_items WHERE warehouse_id='TEST-DST' AND unit='عدد'").get().n,10);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);
});
test('catalog cardex respects warehouse scope and treats signed production use as outgoing', async () => {
  const injectionApi = await injection(); await post(injectionApi,{action:'deliver',id:'TEST-IMR',deliveredKg:10,deliveredColorGrams:0,colorItemId:''});
  db.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('TEST-CAT','TEST-CAT','آزمایشی','کیلوگرم');
    UPDATE inventory_items SET catalog_item_id='TEST-CAT' WHERE id='TEST-STOCK';
    UPDATE inventory_movements SET movement_type='production_consume',quantity=-10`);
  const api = await route('warehouses');
  let response = await api.GET(new Request('http://localhost/api/warehouses?catalogItemId=TEST-CAT'));
  assert.equal(response.status,200); const data=await response.json();
  assert.equal(data.cardex.totalOut,10); assert.equal(data.cardex.totalIn,0);
  globalThis.__releaseTest.manager=false;
  response=await api.GET(new Request('http://localhost/api/warehouses?catalogItemId=TEST-CAT'));
  assert.equal(response.status,403);
});
test('warehouse history pages, searches and sorts beyond the general response without leaking other warehouses', async () => {
  setup(); stock();
  const insert=db.prepare(`INSERT INTO inventory_movements
    (id,movement_type,warehouse_id,item_name,unit,quantity,movement_date,created_by_user_id,created_by_name)
    VALUES (?,'in',?,?,'عدد',?,'1405/06/01','RELEASE-TEST','آزمایش')`);
  for(let index=0;index<320;index++)insert.run(`H-${String(index).padStart(3,'0')}`,'TEST-RAW',`قطعه قدیمی ${index}`,index+1);
  insert.run('H-OTHER','TEST-DST','قطعه محرمانه',1);
  const api=await route('warehouses');
  let response=await api.GET(new Request('http://localhost/api/warehouses?action=movement-history&pageSize=100&page=0&sort=quantity&direction=desc'));
  assert.equal(response.status,200);let data=await response.json();
  assert.equal(data.total,321);assert.equal(data.movements.length,100);assert.equal(data.movements[0].id,'H-319');
  response=await api.GET(new Request('http://localhost/api/warehouses?action=movement-history&pageSize=100&page=3&sort=quantity&direction=desc'));
  data=await response.json();assert.equal(data.movements.length,21);assert.equal(new Set(data.movements.map(row=>row.id)).size,21);
  response=await api.GET(new Request('http://localhost/api/warehouses?action=movement-history&q=%D9%82%D8%AF%DB%8C%D9%85%DB%8C%20319'));
  data=await response.json();assert.equal(data.total,1);assert.equal(data.movements[0].id,'H-319');
  db.exec(`INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view)
    VALUES('H-ACCESS','TEST-RAW','RELEASE-TEST',1)`);
  globalThis.__releaseTest.manager=false;user.roleTitle='نقش سفارشی آزمون';
  response=await api.GET(new Request('http://localhost/api/warehouses?action=movement-history&pageSize=100'));
  data=await response.json();assert.equal(data.total,320);assert.equal(data.movements.some(row=>row.id==='H-OTHER'),false);
  globalThis.__releaseTest.denied.add('warehouse:view');
  response=await api.GET(new Request('http://localhost/api/warehouses?action=movement-history'));
  assert.equal(response.status,403);
});
test('used catalog base unit cannot silently reinterpret stock', async () => {
  setup(); stock(); db.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('TEST-CAT','TEST-CAT','آزمایشی','کیلوگرم');
    UPDATE inventory_items SET catalog_item_id='TEST-CAT' WHERE id='TEST-STOCK'`);
  const api=await route('warehouses');
  const response=await post(api,{action:'update-catalog-item',id:'TEST-CAT',code:'TEST-CAT',name:'آزمایشی',baseUnit:'عدد'});
  assert.equal(response.status,409); assert.equal(db.prepare("SELECT unit FROM inventory_items WHERE id='TEST-STOCK'").get().unit,'کیلوگرم');
});
test('reserved catalog rename is rejected atomically without catalogue-stock drift',async()=>{
 setup();stock();db.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('TEST-CAT','TEST-CAT','آزمایشی','کیلوگرم');UPDATE inventory_items SET catalog_item_id='TEST-CAT' WHERE id='TEST-STOCK';INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name) VALUES('TEST-R','TEST-RAW','TEST-CAT','آزمایشی','production_order','O','L',5,'RELEASE-TEST','آزمایش');INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,unit) VALUES('TEST-R','TEST-STOCK','R','raw','کیلوگرم');`);
 const response=await post(await route('warehouses'),{action:'update-catalog-item',id:'TEST-CAT',code:'TEST-CAT',name:'نام جدید',baseUnit:'کیلوگرم'});assert.equal(response.status,409);assert.equal(db.prepare("SELECT name FROM inventory_catalog WHERE id='TEST-CAT'").get().name,'آزمایشی');assert.notEqual(db.prepare("SELECT item_name FROM inventory_items WHERE id='TEST-STOCK'").get().item_name,'نام جدید');
});
test('a monthly plan cannot be reduced below its allocated production orders', async () => {
  setup();user.id='usr-milad-zamani';monthlyRole('owner');
  db.exec(`INSERT INTO production_plans(id,plan_code,plan_month,product_name,target_count,start_date,due_date,created_by_user_id,created_by_name)
    VALUES('TEST-PLAN','TEST-PLAN','1405/06','آزمایشی',100,'1405/06/01','1405/06/31','RELEASE-TEST','آزمایشی');
    INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name)
    VALUES('TEST-ORDER','TEST-ORDER','TEST-PLAN','TEST-PLAN','آزمایشی','TEST-BOM',1,'1405/06/20',80,'آزمایشی','RELEASE-TEST','آزمایشی')`);
  const api=await route('production-plans'); const payload={action:'update',planId:'TEST-PLAN',targetCount:70,startDate:'1405/06/01',dueDate:'1405/06/31'};
  const rejected=await post(api,payload); assert.equal(rejected.status,409,await rejected.text());
  assert.equal(db.prepare("SELECT target_count n FROM production_plans WHERE id='TEST-PLAN'").get().n,100);
  const saved=await post(api,{...payload,targetCount:120}); assert.equal(saved.status,200,await saved.text());
  assert.equal(db.prepare("SELECT target_count n FROM production_plans WHERE id='TEST-PLAN'").get().n,120);
});


async function transferOperationFixture(qc=false) {
  setup();stock(100);
  if(qc)seedCleanroomCustody('TEST-DST');
  db.exec("UPDATE inventory_items SET lot_number='LOT-TRANSFER' WHERE id='TEST-STOCK'");
  const api=await route('warehouse-transfers');
  const payload={action:'create',sourceWarehouseId:'TEST-RAW',targetWarehouseId:'TEST-DST',itemId:'TEST-STOCK',quantity:10,movementDate:'1405/06/21'};
  return {api,payload};
}
test('transfer create and concurrent replay create one document even when stock later changes',async()=>{
 const {api,payload}=await transferOperationFixture();const key=crypto.randomUUID();
 beforeBatch=async()=>assert.equal((await post(api,payload,key)).status,200);
 const result=await post(api,payload,key);assert.equal(result.headers.get('Idempotency-Status'),'replayed');
 const id=(await result.json()).documentId;assert.ok(id);
 db.exec("UPDATE inventory_items SET current_qty=0 WHERE id='TEST-STOCK'");
 const replay=await post(api,payload,key);assert.equal((await replay.json()).documentId,id);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM warehouse_transfers').get().n,1);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
 assert.equal((await post(api,{...payload,quantity:11},key)).status,409);
});
test('transfer dispatch and receipt retries preserve quantity, Lot and one movement per side',async()=>{
 const {api,payload}=await transferOperationFixture();const id=(await(await post(api,payload)).json()).documentId;
 const send={action:'dispatch',id,movementDate:'1405/06/21'},receive={action:'receive',id,movementDate:'1405/06/21'};
 for(const body of [send,receive]){
   const key=crypto.randomUUID();beforeBatch=async()=>assert.equal((await post(api,body,key)).status,200);
   const response=await post(api,body,key);assert.equal(response.status,200);assert.equal(response.headers.get('Idempotency-Status'),'replayed');
   assert.equal((await(await post(api,body,key)).json()).documentId,id);
 }
 assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='TEST-STOCK'").get().n,90);
 assert.deepEqual({...db.prepare("SELECT current_qty,lot_number,unit FROM inventory_items WHERE warehouse_id='TEST-DST'").get()},{current_qty:10,lot_number:'LOT-TRANSFER',unit:'کیلوگرم'});
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,2);
});
test('stale transfer QC approval actions do not mutate and pending QC receives through ordinary custody',async()=>{
 const {api,payload}=await transferOperationFixture(true);const id=(await(await post(api,payload)).json()).documentId;
 await post(api,{action:'dispatch',id});const reviewer={id:user.id,roleTitle:user.roleTitle};actAsCleanroomKeeper();assert.equal((await post(api,{action:'receive',id})).status,200);Object.assign(user,reviewer);
 const approve={action:'qc-approve',id},key=crypto.randomUUID();
 assert.equal((await post(api,approve,key)).status,409);assert.equal((await post(api,{action:'qc-reject',id,comment:'درخواست قدیمی'})).status,409);
 assert.equal(db.prepare('SELECT qc_status FROM warehouse_transfers').get().qc_status,'pending');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM operation_requests WHERE scope LIKE 'transfer:qc-%'").get().n,0);
});
test('revoked transfer role and warehouse scope deny replay before returning a receipt',async()=>{
 const {api,payload}=await transferOperationFixture();const key=crypto.randomUUID();await post(api,payload,key);
 globalThis.__releaseTest.denied.add('transfer:record');assert.equal((await post(api,payload,key)).status,403);
 globalThis.__releaseTest.denied.clear();globalThis.__releaseTest.manager=false;user.roleTitle='انباردار';
 assert.equal((await post(api,payload,key)).status,403);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM warehouse_transfers').get().n,1);
});
function seedCleanroomCustody(warehouseId='TEST-RAW'){
 db.exec("INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title,is_active) VALUES('usr-vahedi','fixture-vahedi','آزمایش محلی','مسئول انبار کلین‌روم',1)");
 db.prepare("UPDATE warehouses SET code='WH-CLEAN',warehouse_type='cleanroom',keeper_user_id='usr-vahedi',keeper_name='آزمایش محلی' WHERE id=?").run(warehouseId);
}
function actAsCleanroomKeeper(){user.id='usr-vahedi';user.roleTitle='مسئول انبار کلین‌روم';}
async function cleanroomOperationFixture(){
 setup();stock(100);seedCleanroomCustody();user.roleTitle='سرپرست تولید';
 db.exec("UPDATE warehouses SET code='WH-CLEAN',warehouse_type='cleanroom',keeper_user_id='usr-vahedi' WHERE id='TEST-RAW';UPDATE warehouses SET code='WH-ASSEMBLY' WHERE id='TEST-DST';UPDATE inventory_items SET lot_number='LOT-CLEAN' WHERE id='TEST-STOCK'");
 const api=await route('cleanroom-material-requests'),create={action:'create',neededDate:'1405/06/21',lines:[{inventoryItemId:'TEST-STOCK'}]};
 return {api,create};
}
test('cleanroom creation with a lost response creates one request, history and notification without reserving stock',async()=>{
 const {api,create}=await cleanroomOperationFixture(),key=crypto.randomUUID();
 beforeBatch=async()=>assert.equal((await post(api,create,key)).status,200);
 const result=await post(api,create,key);assert.equal(result.headers.get('Idempotency-Status'),'replayed');
 db.exec("UPDATE inventory_items SET current_qty=0 WHERE id='TEST-STOCK'");
 assert.equal((await post(api,create,key)).status,200);
 for(const table of ['cleanroom_material_requests','cleanroom_material_request_lines','cleanroom_material_request_history','user_notifications'])assert.equal(db.prepare('SELECT COUNT(*) n FROM '+table).get().n,1,table);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM stock_reservations').get().n,0);
});
test('legacy partial cleanroom delivery retry never applies its quantity twice',async()=>{
 const {api,create}=await cleanroomOperationFixture();const created=await(await post(api,create)).json();const id=created.documentId,line=created.requests.find(r=>r.id===id).lines[0];actAsCleanroomKeeper();
 db.exec('UPDATE cleanroom_material_request_lines SET requested_qty=30');
 const delivery={action:'deliver',requestId:id,deliveryDate:'1405/06/21',fulfillments:[{lineId:line.id,inventoryItemId:'TEST-STOCK',quantity:7}]},key=crypto.randomUUID();
 beforeBatch=async()=>assert.equal((await post(api,delivery,key)).status,200);
 const response=await post(api,delivery,key);assert.equal(response.headers.get('Idempotency-Status'),'replayed');
 assert.equal((await post(api,delivery,key)).status,200);
 assert.equal(db.prepare('SELECT delivered_qty n FROM cleanroom_material_request_lines').get().n,7);
 assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='TEST-STOCK'").get().n,93);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,2);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,2);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM cleanroom_material_request_history WHERE action='delivery'").get().n,1);
 assert.deepEqual({...db.prepare("SELECT current_qty,lot_number FROM inventory_items WHERE warehouse_id='TEST-DST'").get()},{current_qty:7,lot_number:'LOT-CLEAN'});
});
test('notification failure rolls back delivery, stock, history and receipt together',async()=>{
 const {api,create}=await cleanroomOperationFixture();const result=await(await post(api,create)).json();const row=result.requests[0];actAsCleanroomKeeper();
 const body={action:'deliver',requestId:row.id,deliveryDate:'1405/06/21',fulfillments:[{lineId:row.lines[0].id,inventoryItemId:'TEST-STOCK',quantity:7}]};
 db.exec("CREATE TRIGGER test_notification_failure BEFORE INSERT ON user_notifications BEGIN SELECT RAISE(ABORT,'notification failure'); END");
 assert.equal((await post(api,body)).status,500);
 assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='TEST-STOCK'").get().n,100);
 assert.equal(db.prepare('SELECT delivered_qty n FROM cleanroom_material_request_lines').get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM operation_requests WHERE scope='cleanroom:deliver'").get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM cleanroom_material_request_history').get().n,1);
});
test('cancelled delivery cannot arrive late; recovery cancellation uses approve and QC permissions',async()=>{
 const {api,create}=await cleanroomOperationFixture();const row=(await(await post(api,create)).json()).requests[0];actAsCleanroomKeeper();
 const body={action:'deliver',requestId:row.id,deliveryDate:'1405/06/21',fulfillments:[{lineId:row.lines[0].id,inventoryItemId:'TEST-STOCK',quantity:7}]};
 const identity={scope:'cleanroom:deliver',requestKey:crypto.randomUUID(),payloadHash:await payloadHash(body)},recovery=await route('operation-requests');
 globalThis.__releaseTest.denied.add('cleanroom-requests:approve');assert.equal((await post(recovery,identity)).status,403);
 globalThis.__releaseTest.denied.clear();globalThis.__releaseTest.denied.add('cleanroom-requests:record');
 assert.equal((await post(recovery,identity)).status,200);assert.equal((await post(api,body,identity.requestKey)).headers.get('Idempotency-Status'),'cancelled');
 globalThis.__releaseTest.denied.add('qc-inspections:approve');assert.equal((await post(recovery,{...identity,scope:'transfer:qc-approve'})).status,403);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});


async function purchaseFixture(){
 setup();stock();user.id='usr-milad-zamani';purchaseRole('decision');const api=await route('purchase-requests');await api.GET(new Request('http://localhost/api/test'));
 // The fixed owner is an approval recipient only through its resolved decision-stage grant.
 db.prepare("INSERT OR REPLACE INTO factory_users(id,username,display_name,role_title,is_active) VALUES('usr-milad-zamani','owner.test','Owner','ممیز جامع سامانه',1)").run();globalThis.__releaseTest.recipientPermissions.set('usr-milad-zamani',purchasePermissions('decision'));
 // Mobile is already provided by the canonical versioned migrations.
 db.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('TEST-MANAGER','stage.manager','مدیر آزمایشی','مدیر تولید')");
 db.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('PUR-TEST-C','PUR-TEST-C','آزمایشی','کیلوگرم');UPDATE inventory_items SET catalog_item_id='PUR-TEST-C' WHERE id='TEST-STOCK'");
 const payload={action:'create',notes:'آزمایش',items:[{catalogItemId:'PUR-TEST-C',itemName:'آزمایشی',quantity:4,unit:'کیلوگرم',warehouseId:'TEST-RAW',supplierName:'',description:'',attachmentData:'r2:attachments/purchase/fixture',attachmentName:'مشخصات.txt'}]};
 return {api,payload};
}
test('purchase denies a user with no resolved permissions before reads or writes',async()=>{
 setup();stock();delete user.permissions;
 const api=await route('purchase-requests'),before=db.prepare('SELECT total_changes() n').get().n;
 assert.equal((await api.GET(new Request('http://localhost/api/purchase-requests'))).status,403);
 assert.equal((await post(api,{action:'create',items:[]})).status,403);
 assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
});
test('purchase denies permissions without a purchase root before reads or writes',async()=>{
 setup();stock();monthlyRole('reader');user.permissions.push({viewId:'purchase:decision',canView:1});
 const api=await route('purchase-requests'),before=db.prepare('SELECT total_changes() n').get().n;
 assert.equal((await api.GET(new Request('http://localhost/api/purchase-requests'))).status,403);
 assert.equal((await post(api,{action:'create',items:[]})).status,403);
 assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
});
test('purchase decision follows the granted role, not the account identifier',async()=>{
 const {api,payload}=await purchaseFixture(),id=(await(await post(api,payload)).json()).documentId;
 user.id='usr-milad-zamani';purchaseRole('requester');
 const before=db.prepare('SELECT total_changes() n').get().n;
 assert.equal((await post(api,{action:'approve',id})).status,403);
 assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
 user.id='ANOTHER-ROLE-HOLDER';purchaseRole('decision');
 const approved=await post(api,{action:'approve',id});assert.equal(approved.status,200,await approved.clone().text());
 assert.equal(db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(id).status,'approved');
});
test('purchase review preserves edit, later approval, history and attachments without early SMS, stock or finance',async()=>{
 const {api,payload}=await purchaseFixture();
 db.prepare("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-saghian','saghian','Buyer','خرید')").run();globalThis.__releaseTest.recipientPermissions.set('usr-saghian',purchasePermissions('buy'));
 const id=(await(await post(api,payload)).json()).documentId,stockBefore=db.prepare('SELECT SUM(current_qty) q FROM inventory_items').get().q;
 const financeTables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'finance_%' ORDER BY name").all();
 const financeSnapshot=()=>JSON.stringify(financeTables.map(({name})=>db.prepare(`SELECT * FROM ${name}`).all()));const financeBefore=financeSnapshot();
 globalThis.__releaseTest.smsCalls=0;
 const body={action:'under-review',id},key=crypto.randomUUID();
 const reviewed=await post(api,body,key);assert.equal(reviewed.status,200,await reviewed.clone().text());
 const row=(await reviewed.json()).purchaseRequest;assert.equal(row.status,'under_review');assert.equal(row.approvedAt,'');assert.equal(row.approvedByUserId,'');assert.equal(globalThis.__releaseTest.smsCalls,0);
 const replay=await post(api,body,key);assert.equal(replay.headers.get('Idempotency-Status'),'replayed');assert.equal((await replay.json()).smsStatus,'not_requested');assert.equal((await post(api,body)).status,409);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM purchase_request_history WHERE action='under-review'").get().n,1);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM user_notifications WHERE dedupe_key LIKE ?').get(`purchase-buy-${id}-%`).n,0);
 assert.equal((await post(api,{...payload,action:'edit-request',id,notes:'ویرایش پس از بررسی',editComment:'اصلاح مقدار',items:[{...payload.items[0],quantity:5}]})).status,200);
 assert.equal(db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(id).status,'under_review');
 const approve={action:'approve',id},approveKey=crypto.randomUUID();assert.equal((await post(api,approve,approveKey)).status,200);
 assert.equal((await post(api,approve,approveKey)).headers.get('Idempotency-Status'),'replayed');assert.equal(globalThis.__releaseTest.smsCalls,1);
 const saved=db.prepare('SELECT status,notes,items FROM purchase_requests WHERE id=?').get(id);assert.equal(saved.status,'approved');assert.equal(saved.notes,'ویرایش پس از بررسی');assert.equal(JSON.parse(saved.items)[0].attachmentData,'r2:attachments/purchase/fixture');
 assert.equal(db.prepare('SELECT SUM(current_qty) q FROM inventory_items').get().q,stockBefore);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
 assert.equal(financeSnapshot(),financeBefore);
});
test('purchase review allows later rejection and remains visible to manager and its requester only',async()=>{
 const {api,payload}=await purchaseFixture();user.id='REQUESTER';purchaseRole('requester');const id=(await(await post(api,payload)).json()).documentId;user.id='usr-milad-zamani';purchaseRole('decision');
 assert.equal((await post(api,{action:'under-review',id})).status,200);
 assert.ok((await(await api.GET(new Request('http://localhost/api/purchase-requests'))).json()).requests.some(row=>row.id===id&&row.status==='under_review'));
 globalThis.__releaseTest.denied.add('purchase:edit');globalThis.__releaseTest.denied.add('purchase:approve');user.id='REQUESTER';purchaseRole('requester');
 assert.ok((await(await api.GET(new Request('http://localhost/api/purchase-requests'))).json()).requests.some(row=>row.id===id&&row.status==='under_review'));
 for(const actor of ['OTHER','usr-saghian','usr-ghavamzadeh']){user.id=actor;purchaseRole(actor==='usr-saghian'?'buy':actor==='usr-ghavamzadeh'?'receive':'requester');globalThis.__releaseTest.buyer=actor==='usr-saghian';globalThis.__releaseTest.receiver=actor==='usr-ghavamzadeh';assert.equal((await(await api.GET(new Request('http://localhost/api/purchase-requests'))).json()).requests.some(row=>row.id===id),false);}
 globalThis.__releaseTest.denied.clear();user.id='usr-milad-zamani';purchaseRole('decision');assert.equal((await post(api,{action:'reject',id,approvalComment:'پس از بررسی رد شد'})).status,200);
 assert.equal(db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(id).status,'rejected');
});
test('purchase review requires the decision grant and never opens buyer or receiver actions before approval',async()=>{
 const {api,payload}=await purchaseFixture(),id=(await(await post(api,payload)).json()).documentId;
 for(const actor of ['OTHER','usr-saghian','usr-ghavamzadeh']){user.id=actor;purchaseRole(actor==='usr-saghian'?'buy':actor==='usr-ghavamzadeh'?'receive':'requester');assert.equal((await post(api,{action:'under-review',id})).status,403);}
 user.id='usr-milad-zamani';purchaseRole('decision');globalThis.__releaseTest.denied.add('purchase:decision:view');assert.equal((await post(api,{action:'under-review',id})).status,403);globalThis.__releaseTest.denied.clear();
 assert.equal((await post(api,{action:'under-review',id})).status,200);
 user.id='OTHER';purchaseRole('requester');assert.equal((await post(api,{...payload,action:'edit-request',id})).status,403);
 for(const actor of ['usr-saghian','usr-ghavamzadeh']){user.id=actor;purchaseRole(actor==='usr-saghian'?'buy':actor==='usr-ghavamzadeh'?'receive':'requester');globalThis.__releaseTest.buyer=actor==='usr-saghian';globalThis.__releaseTest.receiver=actor==='usr-ghavamzadeh';for(const action of ['edit-request','approve','reject','under-review'])assert.equal((await post(api,{...payload,action,id})).status,403);db.prepare('UPDATE purchase_requests SET requested_by_user_id=? WHERE id=?').run(actor,id);assert.equal((await post(api,{action:actor==='usr-saghian'?'start-purchase':'mark-received',id})).status,409);}
 user.id='usr-milad-zamani';purchaseRole('decision');for(const status of ['approved','purchasing','purchased','received','rejected']){db.prepare('UPDATE purchase_requests SET status=? WHERE id=?').run(status,id);assert.equal((await post(api,{action:'under-review',id})).status,409,status);}
});
test('purchase review and later decisions reject stale concurrent updates with one committed winner',async()=>{
 for(const pair of [['under-review','approve'],['approve','reject']]){
  const {api,payload}=await purchaseFixture(),id=(await(await post(api,payload)).json()).documentId;
  if(pair[0]==='approve')assert.equal((await post(api,{action:'under-review',id})).status,200);
  const before=db.prepare('SELECT COUNT(*) n FROM purchase_request_history').get().n;
  const responses=await Promise.all(pair.map(action=>post(api,{action,id})));assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM purchase_request_history').get().n,before+1);
 }
});
test('purchase review recovery is allowed only to the manager and cannot commit after cancellation',async()=>{
 const {api,payload}=await purchaseFixture(),id=(await(await post(api,payload)).json()).documentId,recovery=await route('operation-requests');
 const body={action:'under-review',id},identity={scope:'purchase:under-review',requestKey:crypto.randomUUID(),payloadHash:await payloadHash(body)};
 user.id='OTHER';purchaseRole('requester');assert.equal((await post(recovery,identity)).status,403);user.id='usr-milad-zamani';purchaseRole('decision');
 assert.equal((await post(recovery,identity)).status,200);assert.equal((await post(api,body,identity.requestKey)).headers.get('Idempotency-Status'),'cancelled');
 assert.equal(db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(id).status,'pending');
});
test('purchase notification target loads an older authorized request without the list cap',async()=>{
 const {api,payload}=await purchaseFixture();
 const oldId=(await(await post(api,payload)).json()).documentId;
 db.prepare("UPDATE purchase_requests SET created_at='2020-01-01 00:00:00' WHERE id=?").run(oldId);
 const insert=db.prepare("INSERT INTO purchase_requests(id,request_no,subject,requested_by_user_id,requested_by_name,created_at) VALUES(?,?,?,?,?,?)");
 for(let index=0;index<201;index++)insert.run(`NEW-${index}`,`DRK-NEW-${index}`,'درخواست تازه',user.id,user.displayName,`2026-10-${String(index%28+1).padStart(2,'0')} ${String(index).padStart(4,'0')}:00:00`);
 const list=(await(await api.GET(new Request('http://localhost/api/purchase-requests'))).json()).requests;
 assert.equal(list.length,200);
 assert.equal(list.some(row=>row.id===oldId),false);
 const exact=(await(await api.GET(new Request(`http://localhost/api/purchase-requests?requestId=${encodeURIComponent(oldId)}`))).json()).requests;
 assert.equal(exact.length,1);
 assert.equal(exact[0].id,oldId);
 db.prepare("INSERT OR REPLACE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view) VALUES(?,?,?,?,?,'purchase')").run('NOTICE-OLD',`purchase-approve-${oldId}-${user.id}`,user.id,'تأیید درخواست خرید','درخواست قدیمی');
 const notificationApi=await route('notifications');
 const notices=(await(await notificationApi.GET(new Request('http://localhost/api/notifications'))).json()).notifications;
 assert.equal(notices.find(notice=>notice.id==='NOTICE-OLD')?.targetRecordId,oldId);
 globalThis.__releaseTest.denied.add('purchase:edit');globalThis.__releaseTest.denied.add('purchase:approve');
 purchaseRole('requester');
 db.prepare('UPDATE purchase_requests SET requested_by_user_id=? WHERE id=?').run('OTHER-USER',oldId);
 const denied=(await(await api.GET(new Request(`http://localhost/api/purchase-requests?requestId=${encodeURIComponent(oldId)}`))).json()).requests;
 assert.equal(denied.length,0);
});
test('purchase creation routes to the fixed owner even when the owner has the audit role',async()=>{
 const {api,payload}=await purchaseFixture();
 
 const id=(await(await post(api,payload)).json()).documentId;
 const notice=db.prepare("SELECT user_id FROM user_notifications WHERE dedupe_key=?").get(`purchase-approve-${id}-usr-milad-zamani`);
 assert.equal(notice.user_id,'usr-milad-zamani');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE user_id='TEST-MANAGER'").get().n,0);
});

test('missing purchase notifications recover read-only for authorized approvers and retain read status',async()=>{
 const {api,payload}=await purchaseFixture();
 const id=(await(await post(api,payload)).json()).documentId;
 db.exec('DELETE FROM user_notifications');
 user.roleTitle='ممیز جامع سامانه';
 const notices=await route('notifications');
 const before=db.prepare('SELECT total_changes() n').get().n;
 let data=await(await notices.GET(new Request('http://localhost/api/notifications'))).json();
 assert.equal(data.notifications.length,1);assert.equal(data.notifications[0].targetRecordId,id);
 assert.equal(data.notifications[0].targetView,'purchase');
 assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
 const noticeId=data.notifications[0].id;
 assert.equal((await post(notices,{action:'read',id:noticeId})).status,200);
 data=await(await notices.GET(new Request('http://localhost/api/notifications'))).json();
 assert.equal(data.notifications.length,1);assert.equal(data.notifications[0].isRead,1);assert.equal(data.notifications[0].targetRecordId,id);
 db.exec('DELETE FROM user_notifications');
 globalThis.__releaseTest.denied.add('purchase:decision:view');
 assert.equal((await(await notices.GET(new Request('http://localhost/api/notifications'))).json()).notifications.length,0);
 globalThis.__releaseTest.denied.clear();
 assert.equal((await post(notices,{action:'read-all'})).status,200);
 assert.equal(db.prepare('SELECT is_read FROM user_notifications').get().is_read,1);
 db.exec('DELETE FROM user_notifications');db.prepare("UPDATE purchase_requests SET status='approved' WHERE id=?").run(id);
 assert.equal((await(await notices.GET(new Request('http://localhost/api/notifications'))).json()).notifications.length,0);
});

test('purchase creation replays one request and transaction history, and validates every attachment',async()=>{
 const {api,payload}=await purchaseFixture(),key=crypto.randomUUID();
 const results=await Promise.all([post(api,payload,key),post(api,payload,key)]);for(const response of results)assert.equal(response.status,201,await response.clone().text());
 const result=await results[0].json();assert.equal(result.documentId,(await results[1].json()).documentId);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM purchase_requests').get().n,1);assert.equal(db.prepare("SELECT COUNT(*) n FROM purchase_request_history WHERE action='create'").get().n,1);
 assert.equal((await post(api,{...payload,notes:'different'},key)).status,409);
 assert.equal((await post(api,{...payload,items:[{...payload.items[0],attachmentData:'r2:attachments/purchase/FORBIDDEN'}]})).status,403);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM purchase_requests').get().n,1);
});
test('purchase opposing approvals have one winner and notification failure rolls back the decision',async()=>{
 const {api,payload}=await purchaseFixture(),id=(await(await post(api,payload)).json()).documentId;
 const decisions=await Promise.all([post(api,{action:'approve',id}),post(api,{action:'reject',id})]);
 assert.deepEqual(decisions.map(r=>r.status).sort(),[200,409]);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM purchase_request_history WHERE action IN ('approve','reject')").get().n,1);
 const second=(await(await post(api,payload)).json()).documentId;
 db.exec("CREATE TRIGGER fail_purchase_notice BEFORE INSERT ON user_notifications BEGIN SELECT RAISE(ABORT,'FAIL_NOTICE'); END");
 const failed=await post(api,{action:'reject',id:second});assert.equal(failed.status,500);
 assert.equal(db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(second).status,'pending');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM purchase_request_history WHERE purchase_request_id=? AND action='reject'").get(second).n,0);
});
test('buyer starts purchasing once, preserves audit, then completes without receiving stock',async()=>{
 const {api,payload}=await purchaseFixture(),id=(await(await post(api,payload)).json()).documentId;
 await post(api,{action:'approve',id});
 assert.equal((await post(api,{action:'start-purchase',id})).status,403);
 globalThis.__releaseTest.buyer=true;user.id='usr-saghian';purchaseRole('buy');
 assert.equal((await post(api,{action:'mark-purchased',id})).status,409);
 const key=crypto.randomUUID(),body={action:'start-purchase',id};
 assert.equal((await post(api,body,key)).status,200);
 assert.equal((await post(api,body,key)).headers.get('Idempotency-Status'),'replayed');
 assert.equal((await post(api,body)).status,409);
 assert.equal(db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(id).status,'purchasing');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM purchase_request_history WHERE action='start-purchase'").get().n,1);
 assert.equal((await post(api,{action:'mark-purchased',id})).status,200);
 assert.equal(db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(id).status,'purchased');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});

test('purchase receipt applies quantities once, preserves units and Lot, and replays after status changed',async()=>{
 const {api,payload}=await purchaseFixture(),id=(await(await post(api,payload)).json()).documentId;
 assert.equal((await post(api,{action:'approve',id})).status,200);globalThis.__releaseTest.buyer=true;user.id='usr-saghian';purchaseRole('buy');await post(api,{action:'start-purchase',id});
 assert.equal((await post(api,{action:'mark-purchased',id})).status,200);globalThis.__releaseTest.receiver=true;user.id='usr-ghavamzadeh';purchaseRole('receive');
 const body={action:'mark-received',id,lots:{0:'LOT-TEST'}},key=crypto.randomUUID();
 const results=await Promise.all([post(api,body,key),post(api,body,key)]);for(const response of results)assert.equal(response.status,200,await response.clone().text());
 const item=db.prepare("SELECT current_qty q,unit,lot_number lot FROM inventory_items WHERE lot_number='LOT-TEST'").get();assert.deepEqual({...item},{q:4,unit:'کیلوگرم',lot:'LOT-TEST'});
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);
 assert.equal((await post(api,body,key)).headers.get('Idempotency-Status'),'replayed');
 assert.equal((await post(api,body)).status,409);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);
 globalThis.__releaseTest.denied.add('purchase:record');assert.equal((await post(api,body,key)).status,403);
});
test('purchase receipt rejects an incompatible unit instead of overwriting warehouse units',async()=>{
 const {api,payload}=await purchaseFixture(),id=(await(await post(api,payload)).json()).documentId;
 await post(api,{action:'approve',id});globalThis.__releaseTest.buyer=true;user.id='usr-saghian';purchaseRole('buy');await post(api,{action:'start-purchase',id});await post(api,{action:'mark-purchased',id});globalThis.__releaseTest.receiver=true;user.id='usr-ghavamzadeh';purchaseRole('receive');
 db.exec("UPDATE inventory_items SET lot_number='LOT-TEST',unit='عدد' WHERE id='TEST-STOCK'");
 assert.equal((await post(api,{action:'mark-received',id,lots:{0:'LOT-TEST'}})).status,409);
 assert.deepEqual({...db.prepare("SELECT current_qty q,unit FROM inventory_items WHERE id='TEST-STOCK'").get()},{q:100,unit:'عدد'});
});
test('inventory count create, submit and approval receipts replay without duplicate adjustment or history',async()=>{
 setup();stock();const api=await route('inventory-counts'),key=crypto.randomUUID(),body={action:'create',warehouseId:'TEST-RAW',countDate:'1405/06/21'};
 const response=await post(api,body,key);assert.equal(response.status,201,await response.clone().text());const id=(await response.json()).documentId;
 assert.equal((await(await post(api,body,key)).json()).documentId,id);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_counts').get().n,1);
 const line=db.prepare('SELECT id FROM inventory_count_lines WHERE count_id=?').get(id);
 const submit={action:'submit',countId:id,rows:[{id:line.id,actualQty:90}]},submitKey=crypto.randomUUID();
 assert.equal((await post(api,submit,submitKey)).status,201);assert.equal((await post(api,submit,submitKey)).headers.get('Idempotency-Status'),'replayed');
 const approve={action:'approve',countId:id,comment:'مغایرت آزمایشی'},approveKey=crypto.randomUUID();
 const results=await Promise.all([post(api,approve,approveKey),post(api,approve,approveKey)]);for(const result of results)assert.equal(result.status,201,await result.clone().text());
 assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,90);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_count_history').get().n,3);
});
test('new purchase and count requests cannot arrive after cancellation',async()=>{
 const {api,payload}=await purchaseFixture(),recovery=await route('operation-requests');
 for(const [endpoint,body,scope] of [[api,payload,'purchase:create'],[await route('inventory-counts'),{action:'create',warehouseId:'TEST-RAW',countDate:'1405/06/21'},'count:create']]){
  const key=crypto.randomUUID();await post(recovery,{scope,requestKey:key,payloadHash:await payloadHash(body)});
  const late=await post(endpoint,body,key);assert.equal(late.status,409);assert.equal(late.headers.get('Idempotency-Status'),'cancelled');
 }
 assert.equal(db.prepare('SELECT COUNT(*) n FROM purchase_requests').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_counts').get().n,0);
});
test('purchase files follow the request scope and preserve Persian download names',async()=>{
 const {api,payload}=await purchaseFixture();const key='attachments/purchase/fixture';
 const id=(await(await post(api,payload)).json()).documentId;
 globalThis.__releaseTest.files={get:async()=>({body:new TextEncoder().encode('test attachment'),customMetadata:{kind:'purchase',ownerUserId:'UPLOADER',originalName:'مشخصات خرید.txt'},writeHttpMetadata:headers=>headers.set('Content-Type','text/plain')})};
 const files=await route('files');const get=()=>files.GET(new Request('http://localhost/api/files?'+new URLSearchParams({key})));
 let response=await get();assert.equal(response.status,200);assert.equal(await response.text(),'test attachment');assert.match(response.headers.get('Content-Disposition'),/filename\*=UTF-8/);
 globalThis.__releaseTest.denied.add('purchase:edit');globalThis.__releaseTest.denied.add('purchase:approve');globalThis.__releaseTest.buyer=true;user.id='usr-saghian';purchaseRole('buy');
 assert.equal((await get()).status,403);db.prepare("UPDATE purchase_requests SET status='approved' WHERE id=?").run(id);assert.equal((await get()).status,200);
 assert.equal((await post(api,{action:'start-purchase',id})).status,200);assert.equal((await get()).status,200);
 globalThis.__releaseTest.buyer=false;db.prepare("UPDATE purchase_requests SET requested_by_user_id='SOMEONE-ELSE' WHERE id=?").run(id);assert.equal((await get()).status,403);
 globalThis.__releaseTest.denied.add('purchase:view');assert.equal((await get()).status,403);
});

async function financeFixture() {
  setup(); const api=await route('finance'); await api.GET(new Request('http://localhost/api/finance'));
  db.exec("INSERT INTO finance_accounts(id,account_type,name,opening_balance,created_by_user_id,created_by_name) VALUES('F-A','bank','حساب آزمایشی الف',100,'ORIGINAL','ثبت‌کننده اول'),('F-B','petty_cash','تنخواه آزمایشی ب',50,'ORIGINAL','ثبت‌کننده اول')");
  return api;
}
const financeData=async(api,id='F-A')=>await(await api.GET(new Request('http://localhost/api/finance?accountId='+id))).json();
const financePayload=(row,changes={})=>({...row,action:'update-transaction',id:row.id,expectedRevision:row.revision,ledgerAccountId:'F-A',reason:'اصلاح آزمایشی',...changes});
test('finance edits preserve identity and creator, recompute both accounts, and audit before/after',async()=>{
 const api=await financeFixture();
 let r=await post(api,{action:'save-transaction',accountId:'F-A',transactionDate:'1405/06/20',debit:40,description:'گردش اول'});assert.equal(r.status,200);
 await post(api,{action:'save-transaction',accountId:'F-A',transactionDate:'1405/06/21',credit:10,description:'گردش دوم'});
 let data=await financeData(api);const first=data.transactions.find(t=>t.description==='گردش اول');
 r=await post(api,financePayload(first,{accountId:'F-B',transactionDate:'۱۴۰۵/۰۶/۲۲',debit:0,credit:20,referenceNo:'اصلاح شده'}));assert.equal(r.status,200,JSON.stringify(await r.clone().json()));
 data=await financeData(api);assert.equal(data.accounts.find(a=>a.id==='F-A').balance,90);assert.equal(data.accounts.find(a=>a.id==='F-B').balance,30);
 assert.equal(data.transactions[0].runningBalance,90);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n,2);
 const updated=db.prepare('SELECT * FROM finance_transactions WHERE id=?').get(first.id);assert.equal(updated.created_by_user_id,'RELEASE-TEST');assert.equal(updated.created_at,first.createdAt);assert.equal(updated.transaction_date,'1405/06/22');assert.equal(updated.transaction_type,'payment');
 const audit=db.prepare("SELECT * FROM audit_events WHERE action='update_transaction'").get();assert.equal(JSON.parse(audit.before_data).debit,40);assert.equal(JSON.parse(audit.after_data).credit,20);
 const account=(await financeData(api)).accounts.find(a=>a.id==='F-A');
 r=await post(api,{...account,action:'save-account',name:'نام اصلاح‌شده',cardNo:'۶۰۳۷',openingBalance:200,expectedRevision:account.revision,ledgerAccountId:'F-A'});assert.equal(r.status,200);
 data=await financeData(api);assert.equal(data.transactions[0].runningBalance,190);assert.equal(data.accounts.find(a=>a.id==='F-A').cardNo,'6037');assert.equal(db.prepare("SELECT created_by_user_id u FROM finance_accounts WHERE id='F-A'").get().u,'ORIGINAL');
});
test('finance selected ledger is complete beyond 1000 rows and excludes other accounts',async()=>{
 const api=await financeFixture();const ins=db.prepare("INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,debit,created_by_user_id,created_by_name) VALUES(?,'F-A','1405/06/20','receipt',1,'ORIGINAL','اول')");
 for(let i=0;i<1005;i++)ins.run('LONG-'+i);
 await post(api,{action:'save-transaction',accountId:'F-B',transactionDate:'1405/06/20',credit:10});
 const data=await financeData(api);assert.equal(data.transactions.length,1005);assert.ok(data.transactions.every(t=>t.accountId==='F-A'));assert.equal(data.transactions[0].runningBalance,1105);assert.equal(data.transactions.at(-1).runningBalance,101);
});
test('finance mutation permissions are independent and require view access',async()=>{
 const api=await financeFixture();await post(api,{action:'save-transaction',accountId:'F-A',transactionDate:'1405/06/20',debit:1});const row=(await financeData(api)).transactions[0];
 globalThis.__releaseTest.denied.add('finance:edit');assert.equal((await post(api,financePayload(row))).status,403);
 globalThis.__releaseTest.denied.clear();globalThis.__releaseTest.denied.add('finance:record');assert.equal((await post(api,{action:'save-transaction',accountId:'F-A',transactionDate:'1405/06/20',debit:1})).status,403);assert.equal((await post(api,financePayload(row,{notes:'اصلاح'}))).status,200);
 globalThis.__releaseTest.denied.clear();globalThis.__releaseTest.denied.add('finance:view');assert.equal((await post(api,financePayload(row))).status,403);
});
test('finance stale edits and a concurrent update cannot overwrite or add misleading audit entries',async()=>{
 const api=await financeFixture();await post(api,{action:'save-transaction',accountId:'F-A',transactionDate:'1405/06/20',debit:10});const row=(await financeData(api)).transactions[0];
 const count=()=>db.prepare('SELECT COUNT(*) n FROM audit_events').get().n;const initial=count();
 assert.equal((await post(api,financePayload(row,{expectedRevision:'stale'}))).status,409);assert.equal(count(),initial);
 beforeBatch=()=>db.prepare("UPDATE finance_transactions SET notes='ویرایش هم‌زمان' WHERE id=?").run(row.id);
 assert.equal((await post(api,financePayload(row,{credit:2,debit:0}))).status,409);assert.equal(count(),initial);assert.equal(db.prepare('SELECT debit FROM finance_transactions WHERE id=?').get(row.id).debit,10);
});
test('finance audit failure rolls back both new transactions and edits',async()=>{
 const api=await financeFixture();await post(api,{action:'save-transaction',accountId:'F-A',transactionDate:'1405/06/20',debit:10});const row=(await financeData(api)).transactions[0];
 db.exec("CREATE TRIGGER block_finance_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'test audit failure'); END");
 assert.equal((await post(api,financePayload(row,{debit:900}))).status,500);assert.equal(db.prepare('SELECT debit FROM finance_transactions WHERE id=?').get(row.id).debit,10);
 assert.equal((await post(api,{action:'save-transaction',accountId:'F-A',transactionDate:'1405/06/20',debit:1})).status,500);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n,1);
});
test('finance validates Jalali dates and integer amounts while allowing corrections on inactive accounts',async()=>{
 const api=await financeFixture();const base={action:'save-transaction',accountId:'F-A',transactionDate:'1405/06/20',debit:10};
 for(const transactionDate of ['1405/07/31','1405/12/30','1405/13/01','invalid'])assert.equal((await post(api,{...base,transactionDate})).status,400,transactionDate);
 for(const debit of ['1.2','-2','9007199254740992'])assert.equal((await post(api,{...base,debit})).status,422);
 assert.equal((await post(api,{...base,transactionDate:'۱۴۰۳/۱۲/۳۰',debit:'۱٬۲۰۰'})).status,200);
 const row=(await financeData(api)).transactions[0];db.exec("UPDATE finance_accounts SET is_active=0 WHERE id='F-A'");
 assert.equal((await post(api,financePayload(row,{notes:'اصلاح سند تاریخی'}))).status,200);
 const current=(await financeData(api)).transactions[0];beforeBatch=()=>db.exec("UPDATE finance_accounts SET is_active=0 WHERE id='F-B'");
 assert.equal((await post(api,financePayload(current,{accountId:'F-B'}))).status,409);
});

test('finance Excel exports the complete selected ledger in displayed order with balances',async()=>{
 const source=readAppPageSource();
 const ast=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const view=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='FinanceView');
 const declaration=view.body.statements.filter(ts.isVariableStatement).flatMap(s=>[...s.declarationList.declarations]).find(d=>d.name.getText(ast)==='exportLedger');
 const compiled=ts.transpileModule(`const exportLedger = ${declaration.initializer.getText(ast)};`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const execute=new Function('selected','ready','ledger','loadXlsx','writeRtlWorkbook','setError','financeLedgerWindow','ledgerFrom','ledgerTo','financeLedgerSelection','selectedId','ledgerSearch','ledgerCategory','hasLedgerFilters',`${compiled}\nreturn exportLedger();`);
 const {financeLedgerWindow,financeLedgerSelection}=await import(new URL('app/lib/finance-ledger-window.mjs',root));
 const run=(selected,ready,ledger,loadXlsx,writeRtlWorkbook,setError,from,to)=>execute(selected,ready,ledger.map(row=>({...row,accountId:'LEDGER'})),loadXlsx,writeRtlWorkbook,setError,financeLedgerWindow,from,to,financeLedgerSelection,'LEDGER','','',Boolean(from||to));
 const xlsx=(await import('xlsx-js-style')).default;let captured;
 const entries=[{transactionDate:'1405/06/22',counterparty:'=1+1',description:'دوم',category:'',debit:0,credit:20,runningBalance:90,referenceNo:'B',notes:'',createdByName:'اول'},{transactionDate:'1405/06/21',counterparty:'',description:'اول',category:'',debit:10,credit:0,runningBalance:110,referenceNo:'A',notes:'',createdByName:'اول'}];
 await run({name:'حساب/آزمایشی',openingBalance:100,balance:90},true,entries,async()=>xlsx,async(book,name)=>{captured={book,name};},e=>{if(e)assert.fail(e);},'','');
 assert.equal(captured.name,'گردش-حساب-آزمایشی.xlsx');
 const restored=xlsx.read(xlsx.write(captured.book,{type:'buffer',bookType:'xlsx'}),{type:'buffer',cellNF:true});
 const sheet=restored.Sheets['دفتر گردش حساب'];const rows=xlsx.utils.sheet_to_json(sheet,{header:1});
 assert.equal(rows[1][1],100);assert.equal(rows[1][3],90);assert.equal(rows[2][0],'ردیف');assert.equal(rows[3][0],1);assert.equal(rows[4][0],2);assert.equal(rows[3][1],'1405/06/22');assert.equal(rows[4][1],'1405/06/21');assert.equal(rows[3][7],90);assert.equal(sheet.C4.v,'=1+1');assert.equal(sheet.C4.f,undefined);assert.equal(sheet.F5.t,'n');assert.equal(sheet.F5.z,'#,##0');
 captured=null;await run({name:'empty',openingBalance:10,balance:10},true,[],async()=>xlsx,async(book,name)=>{captured={book,name};},e=>{if(e)assert.fail(e);},'','');assert.equal(xlsx.utils.sheet_to_json(captured.book.Sheets['دفتر گردش حساب'],{header:1}).length,3);
 captured=null;await run({name:'حساب',openingBalance:100,balance:90},true,entries,async()=>xlsx,async(book,name)=>{captured={book,name};},e=>{if(e)assert.fail(e);},'1405/06/22','1405/06/22');
 assert.match(captured.name,/1405-06-22-تا-1405-06-22/);const periodRows=xlsx.utils.sheet_to_json(captured.book.Sheets['دفتر گردش حساب'],{header:1});assert.equal(periodRows.length,4);assert.equal(periodRows[1][1],110);assert.equal(periodRows[1][3],90);assert.equal(periodRows[3][1],'1405/06/22');
});

const deletePreview=async(api,id='F-A')=>await(await api.GET(new Request('http://localhost/api/finance?deleteAccountId='+id))).json();
const deleteAccountPayload=preview=>({action:'delete-account',id:preview.id,confirmName:preview.name,expectedRevision:preview.revision,confirmed:true,reason:'آزمون حذف محلی',ledgerAccountId:'F-B'});
test('finance deleting one entry recalculates balance and preserves audit and unrelated entries',async()=>{
 const api=await financeFixture();await post(api,{action:'save-transaction',accountId:'F-A',transactionDate:'1405/06/20',debit:30});await post(api,{action:'save-transaction',accountId:'F-B',transactionDate:'1405/06/20',credit:5});
 const row=(await financeData(api)).transactions[0];const cancelPreview=(await(await api.GET(new Request('http://localhost/api/finance?cancelTransactionId='+row.id))).json()).preview;const payload={action:'delete-transaction',id:row.id,expectedRevision:row.revision,expectedLedgerRevision:cancelPreview.ledgerRevision,confirmed:true,reason:'اشتباه آزمایشی',ledgerAccountId:'F-A'};
 assert.equal((await post(api,payload)).status,200);const data=await financeData(api);assert.equal(data.transactions.length,0);assert.equal(data.accounts.find(a=>a.id==='F-A').balance,100);assert.equal(data.accounts.find(a=>a.id==='F-B').balance,45);
 const audit=db.prepare("SELECT * FROM audit_events WHERE action='delete_transaction'").get();assert.equal(JSON.parse(audit.before_data).debit,30);assert.equal(JSON.parse(audit.after_data).cancelled,true);assert.equal(audit.created_by_user_id,'RELEASE-TEST');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transaction_cancellations').get().n,1);assert.equal((await post(api,payload)).status,409);assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='delete_transaction'").get().n,1);
});
test('finance account deletion refuses nonempty active or canceled ledger and retains empty deletion',async()=>{
 const api=await financeFixture();await post(api,{action:'save-transaction',accountId:'F-A',transactionDate:'1405/06/20',debit:30});
 const {preview}=await deletePreview(api);assert.equal(preview.transactionCount,1);assert.equal(preview.can_delete,false);assert.equal((await post(api,deleteAccountPayload(preview))).status,409);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM finance_accounts WHERE id='F-A'").get().n,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n,1);
 const emptyApi=await financeFixture();const empty=(await deletePreview(emptyApi)).preview;assert.equal(empty.transactionCount,0);assert.equal((await post(emptyApi,deleteAccountPayload(empty))).status,200);
});

test('finance deletion requires edit, explicit confirmation, reason and exact account name',async()=>{
 const api=await financeFixture();const payload=deleteAccountPayload((await deletePreview(api)).preview);
 for(const change of [{confirmed:false},{reason:''},{confirmName:'wrong'}])assert.equal((await post(api,{...payload,...change})).status,400);
 globalThis.__releaseTest.denied.add('finance:edit');assert.equal((await api.GET(new Request('http://localhost/api/finance?deleteAccountId=F-A'))).status,403);assert.equal((await post(api,payload)).status,403);assert.equal((await post(api,{...payload,action:'delete-transaction'})).status,403);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_accounts').get().n,2);
});
test('finance nonempty account deletion refuses before any batch or audit',async()=>{
 const api=await financeFixture();await post(api,{action:'save-transaction',accountId:'F-A',transactionDate:'1405/06/20',debit:10});
 const payload=deleteAccountPayload((await deletePreview(api)).preview);db.exec("UPDATE finance_transactions SET description='changed' WHERE account_id='F-A'");assert.equal((await post(api,payload)).status,409);assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='delete_account'").get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n,1);
});

test('finance failed empty-account deletion or audit rolls back',async()=>{
 const api=await financeFixture();const payload=deleteAccountPayload((await deletePreview(api)).preview);
 db.exec("CREATE TRIGGER reject_account_delete BEFORE DELETE ON finance_accounts BEGIN SELECT RAISE(ABORT,'test'); END");assert.equal((await post(api,payload)).status,500);assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='delete_account'").get().n,0);
 db.exec("DROP TRIGGER reject_account_delete; CREATE TRIGGER reject_delete_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'test'); END");assert.equal((await post(api,payload)).status,500);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_accounts').get().n,2);
});

const financeReport=async(api,query='from=1405/06/01&to=1405/06/30&scope=all')=>api.GET(new Request('http://localhost/api/finance?report=expenses&'+query));
test('finance expense report includes both boundary dates, inactive accounts and uncategorized costs but no opening balances',async()=>{
 const api=await financeFixture();
 const add=(accountId,transactionDate,debit,credit,category='')=>post(api,{action:'save-transaction',accountId,transactionDate,debit,credit,category});
 await add('F-A','1405/06/01',30,0);await add('F-A','1405/06/01',0,20,'ارسال');await add('F-A','1405/06/10',0,5,' ');await add('F-A','1405/06/30',0,15,'خدمات');await add('F-B','1405/06/15',40,0);await add('F-B','1405/06/15',0,10,'ارسال');await add('F-A','1405/05/31',999,0);await add('F-A','1405/07/01',0,999);
 db.exec("UPDATE finance_accounts SET is_active=0 WHERE id='F-B'");
 let result=await(await financeReport(api)).json();assert.equal(result.report.totalExpense,50);assert.equal(result.report.totalReceipt,70);assert.equal(result.report.transactionCount,6);assert.deepEqual(result.report.categories,[{category:'ارسال',expense:30,receipt:0,transactionCount:2},{category:'خدمات',expense:15,receipt:0,transactionCount:1},{category:'بدون دسته‌بندی',expense:5,receipt:70,transactionCount:3}]);
 result=await(await financeReport(api,'from=1405/06/01&to=1405/06/30&scope=all&category=ارسال')).json();assert.equal(result.report.categoryFilter,'ارسال');assert.equal(result.report.totalExpense,30);assert.equal(result.report.totalReceipt,0);assert.equal(result.report.transactionCount,2);assert.equal(result.report.categories.length,1);
 result=await(await financeReport(api,'from=1405/06/01&to=1405/06/30&scope=selected&accountId=F-A&category=بدون دسته‌بندی')).json();assert.equal(result.report.totalExpense,5);assert.equal(result.report.totalReceipt,30);assert.equal(result.report.transactionCount,2);
 result=await(await financeReport(api,'from=۱۴۰۵/۰۶/۰۱&to=۱۴۰۵/۰۶/۳۰&scope=selected&accountId=F-A&accountId=F-A')).json();assert.equal(result.report.totalExpense,40);assert.equal(result.report.totalReceipt,30);assert.equal(result.report.accounts.length,1);
 result=await(await financeReport(api,'from=1405/08/01&to=1405/08/30&scope=all')).json();assert.equal(result.report.totalExpense,0);assert.equal(result.report.totalReceipt,0);assert.deepEqual(result.report.categories,[]);
});
test('finance expense report rejects empty subset, invalid dates, unknown accounts and unauthorized reads',async()=>{
 const api=await financeFixture();
 for(const query of ['from=1405/06/30&to=1405/06/01','from=1405/12/30&to=1405/12/30','from=1405/06/01&to=1405/06/30&scope=selected','from=1405/06/01&to=1405/06/30&scope=selected&accountId=MISSING'])assert.equal((await financeReport(api,query)).status,400);
 globalThis.__releaseTest.denied.add('finance:edit');globalThis.__releaseTest.denied.add('finance:record');assert.equal((await financeReport(api)).status,200);
 globalThis.__releaseTest.denied.add('finance:view');assert.equal((await financeReport(api)).status,403);
});
test('finance expense report aggregates the entire ledger beyond the 1000-row display limit',async()=>{
 const api=await financeFixture();const insert=db.prepare("INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,credit,category,created_by_user_id,created_by_name) VALUES(?,'F-A','1405/06/20','payment',2,'خدمات','TEST','آزمایشی')");for(let i=0;i<1005;i++)insert.run('REPORT-'+i);
 const result=await(await financeReport(api)).json();assert.equal(result.report.totalExpense,2010);assert.equal(result.report.categories[0].expense,2010);assert.equal(result.report.transactionCount,1005);
});

test('finance categories include tools and support audited create rename removal and restore',async()=>{
 const api=await financeFixture();let data=await financeData(api);assert.ok(data.categories.some(c=>c.name==='ابزارآلات'&&c.isActive));
 assert.equal((await post(api,{action:'save-category',name:'تست ابزار'})).status,200);data=await financeData(api);let category=data.categories.find(c=>c.name==='تست ابزار');
 assert.equal((await post(api,{action:'save-transaction',accountId:'F-A',transactionDate:'1405/06/20',credit:10,category:category.name})).status,200);
 assert.equal((await post(api,{action:'save-category',id:category.id,expectedRevision:category.revision,name:'ابزار تست اصلاحی'})).status,200);
 data=await financeData(api);category=data.categories.find(c=>c.id===category.id);assert.equal(data.transactions[0].category,'ابزار تست اصلاحی');assert.equal(data.accounts.find(a=>a.id==='F-A').balance,90);
 assert.equal(category.usageCount,1);assert.equal(category.totalExpense,10);assert.equal(category.totalReceipt,0);
 assert.equal((await post(api,{action:'save-category',id:category.id,expectedRevision:category.revision,name:category.name,isActive:false})).status,200);
 data=await financeData(api);category=data.categories.find(c=>c.id===category.id);assert.equal(category.isActive,0);assert.equal(category.totalExpense,10);assert.equal(data.transactions.length,1);assert.equal((await post(api,{action:'save-transaction',accountId:'F-A',transactionDate:'1405/06/20',credit:1,category:category.name})).status,400);
 assert.equal((await post(api,{action:'save-category',id:category.id,expectedRevision:category.revision,name:category.name,isActive:true})).status,200);assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE entity_type='finance_category'").get().n,4);
});
test('finance category duplicates stale changes permissions and audit failure are rejected',async()=>{
 const api=await financeFixture();const category=(await financeData(api)).categories.find(c=>c.name==='خدمات');
 assert.equal((await post(api,{action:'save-category',name:'خدمات'})).status,409);
 assert.equal((await post(api,{action:'save-category',id:category.id,expectedRevision:'stale',name:'تغییر'})).status,409);
 globalThis.__releaseTest.denied.add('finance:edit');assert.equal((await post(api,{action:'save-category',name:'تست'})).status,403);globalThis.__releaseTest.denied.clear();
 db.exec("CREATE TRIGGER reject_cat_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'test'); END");assert.equal((await post(api,{action:'save-category',id:category.id,expectedRevision:category.revision,name:'تغییر'})).status,500);assert.ok((await financeData(api)).categories.some(c=>c.name==='خدمات'));
});
test('finance removed default category stays removed after reload and stale new entries cannot use it',async()=>{
 const api=await financeFixture();const category=(await financeData(api)).categories.find(c=>c.name==='ابزارآلات');
 await post(api,{action:'save-category',id:category.id,name:category.name,expectedRevision:category.revision,isActive:false});assert.equal((await financeData(api)).categories.find(c=>c.id===category.id).isActive,0);
 const services=(await financeData(api)).categories.find(c=>c.name==='خدمات');beforeBatch=()=>db.prepare('UPDATE master_definitions SET is_active=0 WHERE id=?').run(services.id);
 assert.equal((await post(api,{action:'save-transaction',accountId:'F-A',transactionDate:'1405/06/20',credit:2,category:'خدمات'})).status,409);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n,0);
});

test('personnel attendance date search reads the complete selected person period and enforces payroll view',async()=>{
 setup();
 const payroll=await route('payroll');await payroll.GET(new Request('http://localhost/api/payroll'));
 db.exec("INSERT INTO personnel(id,personnel_no,full_name) VALUES('P-A','11','الف'),('P-B','22','ب')");
 const insert=db.prepare("INSERT INTO attendance_records(id,personnel_id,personnel_name,device_code,work_date,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,'TEST','آزمایش')");
 for(let i=0;i<5100;i++)insert.run('OLD-'+i,'P-B','ب','B-'+i,'1405/05/01');
 insert.run('A1','P-A','الف','11','1405/06/01');insert.run('A2','P-A','الف','11','1405/06/30');insert.run('A3','P-A','الف','11','1405/07/01');
 const api=await route('payroll-attendance');
 const url='http://localhost/api/payroll-attendance?personnelId=P-A&from=1405/06/01&to=1405/06/30';
 const result=await(await api.GET(new Request(url))).json();
 assert.deepEqual(result.attendance.map(row=>row.id),['A2','A1']);assert.equal(result.person.fullName,'الف');
 assert.equal((await api.GET(new Request(url.replace('P-A','UNKNOWN')))).status,404);
 assert.equal((await api.GET(new Request(url.replace('1405/06/01','1405/12/30')))).status,400);
 globalThis.__releaseTest.denied.add('payroll:view');assert.equal((await api.GET(new Request(url))).status,403);
});

test('purchase stays committed when SMS transport throws after commit',async()=>{
 const {api,payload}=await purchaseFixture();
 const transport=globalThis.__releaseTest;
 transport.smsThrows=true;
 const key=crypto.randomUUID();
 const response=await post(api,payload,key);
 assert.equal(response.status,201);
 assert.equal(response.headers.get('Idempotency-Status'),'committed');
 const body=await response.json();
 assert.equal(body.smsStatus,'unknown');
 assert.ok(body.documentId);
 assert.equal(transport.smsCalls,1);
 const history=db.prepare("SELECT comment,after_data FROM purchase_request_history WHERE purchase_request_id=? AND action='sms_manager'");
 const messages=history.all(body.documentId);
 assert.equal(messages.length,1);
 assert.match(messages[0].comment,/نامشخص/);
 assert.deepEqual(JSON.parse(messages[0].after_data),{recipientUserId:'usr-milad-zamani',outcome:'unknown'});
 const replay=await post(api,payload,key);
 assert.equal(replay.status,201);
 assert.equal(replay.headers.get('Idempotency-Status'),'replayed');
 const replayed=await replay.json();
 assert.equal(replayed.documentId,body.documentId);
 assert.equal(replayed.smsStatus,'unknown');
 assert.equal(transport.smsCalls,1);
 assert.deepEqual(history.all(body.documentId),messages);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM purchase_requests').get().n,1);
});

test('new purchase notifies the active decision audience and sends two server-private SMS exactly once',async()=>{
 const {api,payload}=await purchaseFixture();
 const testState=globalThis.__releaseTest;
 const users=[
  ['usr-milad-zamani','local-owner','مدیر کارخانه',1,'LOCAL-OWNER-MOBILE','decision'],
  ['LOCAL-MANAGER','local-manager','مدیر کارخانه',1,'LOCAL-MANAGER-MOBILE','decision'],
  ['LOCAL-INACTIVE','local-inactive','مدیر کارخانه',0,'LOCAL-INACTIVE-MOBILE','decision'],
  ['LOCAL-DENIED','local-denied','مدیر کارخانه',1,'LOCAL-DENIED-MOBILE','requester'],
  ['LOCAL-OTHER','local-other','مدیر تولید',1,'LOCAL-OTHER-MOBILE','decision'],
 ];
 const put=db.prepare('INSERT OR REPLACE INTO factory_users(id,username,display_name,role_title,is_active,mobile) VALUES(?,?,?,?,?,?)');
 for(const [id,username,roleTitle,isActive,mobile,mode] of users){
  put.run(id,username,username,roleTitle,isActive,mobile);
  testState.recipientPermissions.set(id,purchasePermissions(mode));
 }
 testState.smsResult=()=>({sent:true});
 const key=crypto.randomUUID(),response=await post(api,payload,key);
 assert.equal(response.status,201,await response.clone().text());
 const result=await response.json(),id=result.documentId;
 assert.deepEqual(db.prepare("SELECT user_id FROM user_notifications WHERE dedupe_key LIKE ? ORDER BY user_id").all(`purchase-approve-${id}-%`).map(row=>row.user_id),['LOCAL-MANAGER','usr-milad-zamani']);
 assert.deepEqual(testState.smsAttempts.sort((left,right)=>left.mobile.localeCompare(right.mobile)),[
  {mobile:'LOCAL-MANAGER-MOBILE',event:'purchase_created',relayDelivery:'server'},
  {mobile:'LOCAL-OWNER-MOBILE',event:'purchase_created',relayDelivery:'server'},
 ]);
 assert.equal(result.smsStatus,'sent');
 assert.equal(result.relayRequest,null);
 assert.doesNotMatch(JSON.stringify(result),/LOCAL-.*-MOBILE/);
 const replay=await post(api,payload,key);
 assert.equal(replay.headers.get('Idempotency-Status'),'replayed');
 assert.equal((await replay.json()).documentId,id);
 assert.equal(testState.smsCalls,2);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM purchase_request_history WHERE purchase_request_id=? AND action='sms_manager'").get(id).n,2);
 db.prepare("UPDATE factory_users SET role_title='ممیز جامع سامانه' WHERE id='usr-milad-zamani'").run();
 testState.smsResult=mobile=>({sent:mobile==='LOCAL-OWNER-MOBILE'});
 const partial=await post(api,payload);
 assert.equal(partial.status,201,await partial.clone().text());
 assert.equal((await partial.json()).smsStatus,'partial');
 assert.equal(testState.smsCalls,4);
});

test('personnel summary enforces read and edit permissions and validates opening balances',async()=>{
 setup();user.id='usr-milad-zamani';db.exec("INSERT INTO personnel(id,personnel_no,full_name) VALUES('PS-TEST','PS-TEST','پرسنل آزمایشی')");const api=await route('personnel-summary');
 const request=()=>new Request('http://localhost/api/personnel-summary?personnelId=PS-TEST&from=1405/07/01&to=1405/07/30');
 globalThis.__releaseTest.denied.add('payroll:view');assert.equal((await api.GET(request())).status,403);globalThis.__releaseTest.denied.clear();
 globalThis.__releaseTest.denied.add('payroll:edit');let body=await(await api.GET(request())).json();assert.equal(body.canEdit,false);
 const payload={personnelId:'PS-TEST',asOfDate:'1405/06/31',usedDays:8,usedMinutes:30,expectedRevision:body.openingRevision};
 assert.equal((await post(api,payload)).status,403);globalThis.__releaseTest.denied.clear();
 for(const patch of [{usedDays:-1},{usedMinutes:1.5},{usedDays:''},{usedMinutes:null},{asOfDate:'1405/07/31'}])assert.equal((await post(api,{...payload,...patch})).status,400);
 let res=await post(api,payload);assert.equal(res.status,200,JSON.stringify(await res.json()));
 body=await(await api.GET(request())).json();assert.deepEqual(body.cumulativeAnnual,{days:8,minutes:30});assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE area='payroll'").get().n,1);
 assert.equal((await post(api,payload)).status,409);
 assert.equal((await post(api,{...payload,usedDays:10,expectedRevision:body.openingRevision})).status,200);
 body=await(await api.GET(request())).json();assert.equal(body.cumulativeAnnual.days,10);
});
test('opening and audit roll back together and concurrent updates cannot overwrite a newer baseline',async()=>{
 setup();user.id='usr-milad-zamani';db.exec("INSERT INTO personnel(id,personnel_no,full_name) VALUES('PS-TEST','PS-TEST','پرسنل آزمایشی')");const api=await route('personnel-summary');
 const payload={personnelId:'PS-TEST',asOfDate:'1405/06/31',usedDays:8,usedMinutes:30,expectedRevision:'null'};
 db.exec("CREATE TRIGGER fail_opening_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'TEST_AUDIT_FAILURE'); END");
 assert.equal((await post(api,payload)).status,500);assert.equal(db.prepare('SELECT COUNT(*) n FROM personnel_leave_openings').get().n,0);
 db.exec('DROP TRIGGER fail_opening_audit');
 beforeBatch=()=>db.exec("INSERT INTO personnel_leave_openings(personnel_id,as_of_date,used_days,updated_by) VALUES('PS-TEST','1405/06/31',12,'OTHER')");
 assert.notEqual((await post(api,payload)).status,200);assert.equal(db.prepare('SELECT used_days FROM personnel_leave_openings').get().used_days,12);
});

test('payroll accepts all leave categories with no consumption until approval and denies view-only writes',async()=>{
 setup();user.id='usr-milad-zamani';db.exec("INSERT INTO personnel(id,personnel_no,full_name) VALUES('PS-TEST','PS-TEST','پرسنل آزمایشی')");const api=await route('payroll');
 const payload={action:'save-leave',personnelId:'PS-TEST',leaveType:'daily',leaveDate:'1405/07/01',leaveEndDate:'1405/07/01'};
 globalThis.__releaseTest.denied.add('payroll:record');assert.equal((await post(api,payload)).status,403);const view=await(await api.GET(new Request('http://localhost/api/payroll'))).json();assert.equal(view.permissions.canRecord,false);globalThis.__releaseTest.denied.clear();
 for(const [index,category] of ['annual','sick','incentive','absence'].entries()){
  const date='1405/07/0'+(index+1);const r=await post(api,{...payload,leaveCategory:category,leaveDate:date,leaveEndDate:date});assert.equal(r.status,200,JSON.stringify(await r.json()));
 }
 db.exec("INSERT INTO payroll_entries(id,period_label,personnel_id,personnel_name,created_by_user_id,created_by_name) VALUES('PAYTEST','1405/07','PS-TEST','آزمایش','TEST','TEST')");
 const body=await(await api.GET(new Request('http://localhost/api/payroll'))).json();assert.equal(body.payrollEntries[0].leaveDays,0);assert.equal(body.leaves.length,4);assert.equal(body.leaves.filter(leave=>leave.status==='pending_manager').length,3);assert.equal(body.leaves.find(leave=>leave.leaveCategory==='absence').status,'registered');
 assert.equal((await post(api,{...payload,leaveCategory:'unknown'})).status,400);
 assert.equal((await post(api,{...payload,leaveType:'hourly',startTime:'25:00',endTime:'26:00'})).status,400);
});

test('payroll schema preparation is repeatable without changing saved categories or openings',async()=>{
 setup();const {payrollSchemaSql}=await import('../scripts/payroll-schema.mjs');
 db.exec("INSERT INTO personnel(id,personnel_no,full_name) VALUES('PS-TEST','PS-TEST','پرسنل آزمایشی'); INSERT INTO personnel_leave_openings(personnel_id,as_of_date,used_days,updated_by) VALUES('PS-TEST','1405/06/31',7,'TEST')");
 for(let i=0;i<2;i++)db.exec(payrollSchemaSql(db.prepare('PRAGMA table_info(personnel_leaves)').all()));
 assert.equal(db.prepare('SELECT used_days FROM personnel_leave_openings').get().used_days,7);assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
});

test('payroll prorates agreed monthly salary by the Jalali month and adds service allowance only for routed personnel',async()=>{
 setup();const api=await route('payroll');await api.GET(new Request('http://localhost/api/payroll'));
 assert.equal((await post(api,{action:'save-personnel',id:'PS-SERVICE',personnelNo:'PS-SERVICE',fullName:'سرویس‌دار',agreedSalary:31000000,serviceRoute:'مسیر کارخانه'})).status,200);
 const saved=await post(api,{action:'save-payroll',periodLabel:'1405/07',personnelId:'PS-SERVICE',workDays:15,serviceDriverCost:500000,overtimeAmount:1000000,insuranceDeduction:200000});
 const savedBody=await saved.json();assert.equal(saved.status,200,JSON.stringify(savedBody));
 const row=savedBody.payrollEntries.find((entry)=>entry.personnelId==='PS-SERVICE');
 assert.equal(row.baseSalary,15500000);assert.equal(row.serviceDriverCost,500000);
 assert.equal(row.overtimeAmount,0);
 assert.equal(db.prepare('SELECT source_amount_rial AS amount FROM payroll_overtime_sources WHERE entry_id=?').get(row.id).amount,1000000);
 assert.equal(row.grossPay,16000000);assert.equal(row.totalDeductions,200000);assert.equal(row.netPay,15800000);
});


test('purchase stages enforce explicit role grants and never write on denial',async()=>{
 const {api,payload}=await purchaseFixture();
 const id=(await(await post(api,payload)).json()).documentId;
 for(const actor of ['usr-abdoli','usr-saghian','usr-ghavamzadeh','usr-milad-zamani']) {
  user.id=actor;purchaseRole(actor==='usr-milad-zamani'?'decision':actor==='usr-saghian'?'buy':actor==='usr-ghavamzadeh'?'receive':'requester');
  const deniedActions=actor==='usr-milad-zamani'?['start-purchase','mark-purchased','mark-received']:actor==='usr-saghian'?['edit-request','approve','reject','mark-received']:actor==='usr-ghavamzadeh'?['edit-request','approve','reject','start-purchase','mark-purchased']:['approve','reject','start-purchase','mark-purchased','mark-received'];
  for(const action of deniedActions){
   const before=db.prepare('SELECT total_changes() n').get().n;
   assert.equal((await post(api,{...payload,action,id})).status,403,actor+':'+action);
   assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
  }
 }
 db.exec('DELETE FROM user_notifications');
 user.id='usr-abdoli';purchaseRole('requester');
 const notices=await route('notifications');
 assert.equal((await(await notices.GET(new Request('http://localhost/api/notifications'))).json()).notifications.length,0);
});


test('all requesters including buyer and warehouse keeper can create and see their own pending purchase without gaining approvals',async()=>{
 for(const actor of ['usr-ghavamzadeh','usr-saghian','usr-karimi','usr-yazdan','usr-abdoli','FUTURE-USER']){
  const {api,payload}=await purchaseFixture();user.id=actor;purchaseRole(actor==='usr-milad-zamani'?'decision':actor==='usr-saghian'?'buy':actor==='usr-ghavamzadeh'?'receive':'requester');
  globalThis.__releaseTest.buyer=actor==='usr-saghian';globalThis.__releaseTest.receiver=actor==='usr-ghavamzadeh';
  globalThis.__releaseTest.denied.add('purchase:edit');globalThis.__releaseTest.denied.add('purchase:approve');
  db.prepare("INSERT INTO purchase_requests(id,request_no,subject,status,requested_by_user_id,requested_by_name) VALUES('OTHER-PENDING','OTHER-PENDING','Other pending','pending','OTHER','Other')").run();
  const key=crypto.randomUUID(),created=await post(api,payload,key),result=await created.json();
  assert.equal(created.status,201,JSON.stringify(result));const id=result.documentId;
  assert.equal(db.prepare('SELECT requested_by_user_id FROM purchase_requests WHERE id=?').get(id).requested_by_user_id,actor);
  const rows=(await(await api.GET(new Request('http://localhost/api/purchase-requests'))).json()).requests;
  assert.ok(rows.some(row=>row.id===id));assert.ok(!rows.some(row=>row.id==='OTHER-PENDING'));
  assert.equal((await post(api,payload,key)).headers.get('Idempotency-Status'),'replayed');
  assert.equal((await post(api,{action:'approve',id})).status,403);
  assert.equal((await post(api,{action:'reject',id})).status,403);
  if(actor!=='usr-saghian'){
   assert.equal((await post(api,{action:'start-purchase',id})).status,403);
   assert.equal((await post(api,{action:'mark-purchased',id})).status,403);
  }
  if(actor!=='usr-ghavamzadeh')assert.equal((await post(api,{action:'mark-received',id,lots:{0:'LOT-LOCAL'}})).status,403);
  assert.equal(db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(id).status,'pending');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
 }
});

test('self-request uses decision, buyer and receiver role grants in sequence',async()=>{
 for(const requester of ['usr-ghavamzadeh','usr-saghian']){
  const {api,payload}=await purchaseFixture();user.id=requester;purchaseRole(requester==='usr-saghian'?'buy':'receive');
  globalThis.__releaseTest.buyer=requester==='usr-saghian';globalThis.__releaseTest.receiver=requester==='usr-ghavamzadeh';
  const created=await post(api,payload),id=(await created.json()).documentId;assert.equal(created.status,201);
  assert.equal((await post(api,{action:'approve',id})).status,403);
  user.id='usr-milad-zamani';purchaseRole('decision');globalThis.__releaseTest.buyer=false;globalThis.__releaseTest.receiver=false;
  assert.equal((await post(api,{action:'approve',id})).status,200);
  assert.equal((await post(api,{action:'start-purchase',id})).status,403);
  user.id='usr-saghian';purchaseRole('buy');globalThis.__releaseTest.buyer=true;
  assert.equal((await post(api,{action:'start-purchase',id})).status,200);
  assert.equal((await post(api,{action:'mark-purchased',id})).status,200);
  assert.equal((await post(api,{action:'mark-received',id,lots:{0:'LOT-REQUEST'}})).status,403);
  user.id='usr-ghavamzadeh';purchaseRole('receive');globalThis.__releaseTest.buyer=false;globalThis.__releaseTest.receiver=true;
  assert.equal((await post(api,{action:'mark-received',id,lots:{0:'LOT-REQUEST'}})).status,200);
  assert.equal(db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(id).status,'received');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);
 }
});


test('buyer and keeper can recover and cancel their own creation while other workflow actions stay denied',async()=>{
 for(const actor of ['usr-saghian','usr-ghavamzadeh']){
  const {api,payload}=await purchaseFixture();user.id=actor;purchaseRole(actor==='usr-milad-zamani'?'decision':actor==='usr-saghian'?'buy':actor==='usr-ghavamzadeh'?'receive':'requester');
  globalThis.__releaseTest.buyer=actor==='usr-saghian';globalThis.__releaseTest.receiver=actor==='usr-ghavamzadeh';
  const recovery=await route('operation-requests'),identity={scope:'purchase:create',requestKey:crypto.randomUUID(),payloadHash:await payloadHash(payload)};
  assert.equal((await(await checkReceipt(recovery,identity)).json()).operation.status,'unknown');
  assert.equal((await(await post(recovery,identity)).json()).operation.status,'cancelled');
  const late=await post(api,payload,identity.requestKey);assert.equal(late.status,409);assert.equal(late.headers.get('Idempotency-Status'),'cancelled');
  const committed={...identity,requestKey:crypto.randomUUID()};const created=await post(api,payload,committed.requestKey);assert.equal(created.status,201);const id=(await created.json()).documentId;
  assert.equal((await(await checkReceipt(recovery,committed)).json()).operation.documentId,id);
  assert.equal((await(await post(recovery,committed)).json()).operation.status,'committed');
  for(const scope of ['purchase:approve','purchase:reject','purchase:edit-request',actor==='usr-saghian'?'purchase:mark-received':'purchase:start-purchase']){
   assert.equal((await post(recovery,{...identity,scope,requestKey:crypto.randomUUID()})).status,403);
  }
  assert.equal(db.prepare('SELECT COUNT(*) n FROM purchase_requests').get().n,1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
 }
});


test('payroll personnel list sorts numerically and baseline totals exclude leave already covered by the baseline',async()=>{
 setup();user.id='usr-milad-zamani';db.exec("INSERT INTO personnel(id,personnel_no,full_name,is_active) VALUES('PS10','10','اول',1),('PS2','۲','دوم',0),('PS1','1','سوم',1)");
 const api=await route('payroll');
 db.exec("INSERT INTO personnel_leave_openings(personnel_id,as_of_date,used_days,used_minutes,updated_by) VALUES('PS1','1405/06/01',4,540,'TEST'); INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_type,leave_date,created_by_user_id,created_by_name) VALUES('OLD','PS1','سوم','daily','1405/05/31','TEST','TEST')");
 const body=await(await api.GET(new Request('http://localhost/api/payroll'))).json();assert.deepEqual(body.personnel.map(p=>p.id),['PS1','PS2','PS10']);assert.equal(body.personnel[0].leaveUsedDaysTo14050601,5);assert.equal(body.personnel[0].leaveUsedMinutesTo14050601,0);
});
test('baseline accepts hours, preserves old minute clients and reports annual consumption instead of zero',async()=>{
 setup();user.id='usr-milad-zamani';db.exec("INSERT INTO personnel(id,personnel_no,full_name) VALUES('PS1','1','آزمایشی')");const api=await route('personnel-summary'),req=()=>new Request('http://localhost/api/personnel-summary?personnelId=PS1&from=1405/07/01&to=1405/07/30');
 const payload={personnelId:'PS1',asOfDate:'1405/06/01',usedDays:3,usedHours:'۱۸:۳۰',expectedRevision:'null'};
 assert.equal((await post(api,payload)).status,200);let body=await(await api.GET(req())).json();assert.deepEqual(body.cumulativeAnnual,{days:5,minutes:30});assert.deepEqual(body.annualBreakdown.opening,{days:3,minutes:1110});assert.equal(db.prepare('SELECT used_minutes n FROM personnel_leave_openings').get().n,1110);
 for(const invalid of ['',true,'1:60','0.001',-1])assert.equal((await post(api,{...payload,usedHours:invalid,expectedRevision:body.openingRevision})).status,400);
 assert.equal((await post(api,{personnelId:'PS1',asOfDate:'1405/06/01',usedDays:2,usedMinutes:60,expectedRevision:body.openingRevision})).status,200);body=await(await api.GET(req())).json();assert.deepEqual(body.cumulativeAnnual,{days:2,minutes:60});
});
test('leave edits and removals update reports, keep audit and deny view-only users and stale changes',async()=>{
 setup();user.id='usr-milad-zamani';db.exec("INSERT INTO personnel(id,personnel_no,full_name) VALUES('PS1','1','آزمایشی')");const api=await route('payroll'),summary=await route('personnel-summary'),req=()=>new Request('http://localhost/api/personnel-summary?personnelId=PS1&from=1405/07/01&to=1405/07/30');
 const payload={action:'save-leave',personnelId:'PS1',leaveCategory:'annual',leaveType:'hourly',leaveDate:'1405/07/01',startTime:'08:00',endTime:'17:00'};
 let response=await post(api,payload);assert.equal(response.status,200);let row=(await response.json()).leaves[0];assert.equal(row.status,'pending_manager');assert.equal((await(await summary.GET(req())).json()).cumulativeAnnual.days,0);
 const edit={...payload,action:'update-leave',id:row.id,expectedRevision:row.revision,endTime:'10:00'};
 globalThis.__releaseTest.denied.add('payroll:edit');globalThis.__releaseTest.denied.add('payroll:record');assert.equal((await post(api,edit)).status,403);assert.equal((await post(api,{action:'cancel-leave',id:row.id,expectedRevision:row.revision,reason:'آزمایش'})).status,403);globalThis.__releaseTest.denied.clear();
 response=await post(api,edit);assert.equal(response.status,200);row=(await response.json()).leaves[0];assert.equal(row.minutes,120);assert.equal((await post(api,edit)).status,409);
  // An adjacent authorized earlier record stays in totals and prevents a new overlap.
 db.exec(`INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_category,leave_type,leave_date,leave_end_date,start_time,end_time,minutes,created_by_user_id,created_by_name) VALUES('PRIOR','PS1','آزمایشی','annual','hourly','1405/07/01','1405/07/01','10:00','11:00',60,'prior','مدیر')`);
 assert.equal((await post(api,{...payload,startTime:'09:30',endTime:'10:30'})).status,409);
 assert.equal((await post(api,{action:'cancel-leave',id:row.id,expectedRevision:row.revision,reason:''})).status,400);
 assert.equal((await post(api,{action:'cancel-leave',id:row.id,expectedRevision:row.revision,reason:'ثبت اشتباه'})).status,200);
 const report=await(await summary.GET(req())).json();assert.deepEqual(report.cumulativeAnnual,{days:0,minutes:60});assert.equal(db.prepare('SELECT COUNT(*) n FROM personnel_leaves').get().n,2);assert.equal(db.prepare("SELECT status FROM personnel_leaves WHERE id=?").get(row.id).status,'cancelled');
 const audit=db.prepare("SELECT * FROM audit_events WHERE action='cancel_leave'").get();assert.equal(JSON.parse(audit.before_data).minutes,120);assert.equal(JSON.parse(audit.after_data).reason,'ثبت اشتباه');
 assert.equal((await post(api,{...edit,expectedRevision:row.revision})).status,409);
});
test('leave creation edits and deletion roll back on audit failure and concurrent changes are rejected atomically',async()=>{
 setup();user.id='usr-milad-zamani';db.exec("INSERT INTO personnel(id,personnel_no,full_name) VALUES('PS1','1','آزمایشی')");const api=await route('payroll'),payload={action:'save-leave',personnelId:'PS1',leaveType:'daily',leaveDate:'1405/07/01'};
 const fail=()=>db.exec("CREATE TRIGGER fail_leave_audit BEFORE INSERT ON audit_events WHEN NEW.entity_type='personnel_leave' BEGIN SELECT RAISE(ABORT,'TEST_AUDIT_FAILURE'); END");
 fail();assert.equal((await post(api,payload)).status,500);assert.equal(db.prepare('SELECT COUNT(*) n FROM personnel_leaves').get().n,0);db.exec('DROP TRIGGER fail_leave_audit');
 let row=(await(await post(api,payload)).json()).leaves[0];fail();
 const edit={...payload,action:'update-leave',id:row.id,expectedRevision:row.revision,leaveDate:'1405/07/02'};
 assert.equal((await post(api,edit)).status,500);assert.equal(db.prepare('SELECT leave_date FROM personnel_leaves').get().leave_date,'1405/07/01');
 assert.equal((await post(api,{action:'cancel-leave',id:row.id,expectedRevision:row.revision,reason:'اشتباه'})).status,500);assert.equal(db.prepare('SELECT status FROM personnel_leaves').get().status,'pending_manager');db.exec('DROP TRIGGER fail_leave_audit');
 beforeBatch=()=>db.prepare("UPDATE personnel_leaves SET notes='OTHER UPDATE' WHERE id=?").run(row.id);assert.equal((await post(api,edit)).status,409);assert.equal(db.prepare('SELECT notes FROM personnel_leaves').get().notes,'OTHER UPDATE');assert.equal(db.prepare('SELECT leave_date FROM personnel_leaves').get().leave_date,'1405/07/01');
});


test('approved leave accounts access only own mapped personnel without exposing payroll',async()=>{
 for(const actor of ['usr-abdoli','usr-karimi','usr-azizi','usr-ghavamzadeh','usr-yazdan']){
  setup();user.id=actor;
  for(const view of ['payroll','module','forms'])for(const action of ['view','record','edit','approve'])globalThis.__releaseTest.denied.add(view+':'+action);
  const api=await route('payroll'),req=()=>new Request('http://localhost/api/payroll?scope=leaves');
  const unlinked=await(await api.GET(req())).json();assert.deepEqual(unlinked.personnel,[]);assert.deepEqual(unlinked.leaves,[]);assert.equal(unlinked.permissions.canEditLeaves,false);
  db.exec("INSERT INTO personnel(id,personnel_no,full_name,agreed_salary,bank_name,mobile,is_active) VALUES('PS1','1','Active',1000000,'PRIVATE-BANK','PRIVATE-PHONE',1),('OLD','2','Inactive',1,'','',0),('FOREIGN','3','Foreign private',1,'PRIVATE','',1); INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_type,leave_date,created_by_user_id,created_by_name) VALUES('OTHER-LEAVE','PS1','Active','daily','1405/06/10','OTHER','OTHER'),('FOREIGN-LEAVE','FOREIGN','Foreign private','daily','1405/06/10','OTHER','OTHER')");
  db.prepare("INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES(?,'PS1','owner-confirmed-test')").run(actor);
  db.exec("UPDATE personnel SET department='اداری',job_title='کارمند اداری' WHERE id='FOREIGN'");
  let response=await api.GET(req());assert.equal(response.status,200);let body=await response.json();
  assert.deepEqual(Object.keys(body.personnel[0]).sort(),['fullName','id','isActive','personnelNo']);assert.equal(body.personnel.length,1);assert.equal(body.leaves.length,1);assert.equal(body.leaves[0].id,"OTHER-LEAVE");assert.deepEqual(body.permissions,{canManage:false,canRecord:true,canEditPersonnel:false,canEditLeaves:true,canCreateLeaves:true});
  assert.equal((await api.GET(new Request('http://localhost/api/payroll'))).status,403);
  const payload={action:'save-leave',personnelId:'PS1',leaveCategory:'annual',leaveType:'daily',leaveDate:'1405/07/01'};
  response=await post(api,payload);assert.equal(response.status,200);body=await response.json();const row=body.leaves[0];assert.equal(body.leaves.length,2);assert.equal(body.operationSummary.id,row.id);
  for(const field of ['payrollEntries','attendance','advances','importBatches','shifts'])assert.equal(field in body,false);
  response=await api.GET(req());assert.equal((await response.json()).leaves[0].id,row.id);
  for(const payload of [{action:'save-personnel'},{action:'save-payroll'},{action:'save-advance'},{action:'import-payroll'}])assert.equal((await post(api,payload)).status,403);
  assert.equal((await post(api,{...payload,leaveCategory:'absence',leaveDate:'1405/07/04'})).status,200);
  assert.equal((await post(api,{...payload,action:'update-leave',id:row.id,expectedRevision:row.revision,notes:'Corrected'})).status,200);
  let updated=(await(await api.GET(req())).json()).leaves.find(r=>r.id===row.id);
  assert.equal(updated.notes,'Corrected');
  assert.equal((await post(api,{action:'cancel-leave',id:row.id,expectedRevision:row.revision,reason:'Old revision'})).status,409);
  assert.equal((await post(api,{action:'cancel-leave',id:row.id,expectedRevision:updated.revision,reason:''})).status,400);
  assert.equal((await post(api,{action:'cancel-leave',id:row.id,expectedRevision:updated.revision,reason:'Wrong entry'})).status,200);
  assert.equal(db.prepare('SELECT status FROM personnel_leaves WHERE id=?').get(row.id).status,'cancelled');
  assert.equal(body.leaves.some(row=>row.personnelId==='FOREIGN'),false);
  const privateSnapshot=JSON.stringify(db.prepare("SELECT * FROM personnel_leaves WHERE personnel_id='FOREIGN'").all()),auditCount=db.prepare('SELECT COUNT(*) n FROM audit_events').get().n;
  for(const deniedPayload of [{...payload,personnelId:'FOREIGN'},{...payload,personnelId:'FOREIGN',action:'update-leave',id:'FOREIGN-LEAVE',expectedRevision:'not-disclosed'},{action:'cancel-leave',id:'FOREIGN-LEAVE',expectedRevision:'not-disclosed',reason:'Not authorized'}])assert.equal((await post(api,deniedPayload)).status,403);
  assert.equal(JSON.stringify(db.prepare("SELECT * FROM personnel_leaves WHERE personnel_id='FOREIGN'").all()),privateSnapshot);assert.equal(db.prepare('SELECT COUNT(*) n FROM audit_events').get().n,auditCount);
  let shared=(await(await api.GET(req())).json()).leaves.find(r=>r.id==='OTHER-LEAVE');
  let sharedResponse=await post(api,{...payload,action:'update-leave',id:shared.id,expectedRevision:shared.revision,leaveDate:'1405/06/11',notes:'Shared correction'});assert.equal(sharedResponse.status,200);
  shared=(await sharedResponse.json()).leaves.find(r=>r.id==='OTHER-LEAVE');
  assert.equal((await post(api,{action:'cancel-leave',id:shared.id,expectedRevision:shared.revision,reason:'Shared cancellation'})).status,200);
  assert.equal((await post(api,{...payload,personnelId:'OLD',leaveDate:'1405/07/02'})).status,403);
  assert.equal((await post(api,{...payload,leaveCategory:'sick',leaveType:'hourly',leaveDate:'1405/07/02',startTime:'09:00',endTime:'10:00'})).status,200);
  assert.equal((await post(api,{...payload,leaveCategory:'incentive',leaveDate:'1405/07/03'})).status,200);
  assert.equal((await(await route('personnel-summary')).GET(new Request('http://localhost/api/personnel-summary?personnelId=PS1&from=1405/07/01&to=1405/07/30'))).status,403);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM payroll_entries').get().n,0);assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='save_leave'").get().n,4);
 }
});

test('unapproved accounts cannot enter the leave-only API by changing the scope',async()=>{
 setup();user.id='usr-saghian';globalThis.__releaseTest.denied.add('payroll:record');globalThis.__releaseTest.denied.add('payroll:view');
 const api=await route('payroll');assert.equal((await api.GET(new Request('http://localhost/api/payroll?scope=leaves'))).status,403);
 assert.equal((await post(api,{action:'save-leave',personnelId:'OTHER',leaveType:'daily',leaveDate:'1405/07/01'})).status,403);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM personnel_leaves').get().n,0);
});


test('payroll record-only accounts can edit and cancel only own mapped leave without editing personnel',async()=>{
 setup();user.id='PAYROLL-RECORDER';globalThis.__releaseTest.denied.add('payroll:edit');
 db.exec("INSERT INTO personnel(id,personnel_no,full_name) VALUES('PS1','1','Test'); INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES('PAYROLL-RECORDER','PS1','owner-confirmed-test')");
 const api=await route('payroll');const payload={action:'save-leave',personnelId:'PS1',leaveCategory:'absence',leaveType:'daily',leaveDate:'1405/07/01'};
 let response=await post(api,payload),body=await response.json();assert.equal(response.status,200);
 assert.equal(body.permissions.canEditLeaves,true);assert.equal(body.permissions.canEditPersonnel,false);
 let row=body.leaves[0];
 db.prepare("UPDATE personnel_leaves SET created_by_user_id='ANOTHER' WHERE id=?").run(row.id);
 response=await post(api,{...payload,action:'update-leave',id:row.id,expectedRevision:row.revision,notes:'Correct absence'});
 assert.equal(response.status,200);row=(await response.json()).leaves[0];
 assert.equal((await post(api,{action:'cancel-leave',id:row.id,expectedRevision:row.revision,reason:'Correction'})).status,200);
 assert.equal((await post(api,{action:'save-personnel',id:'PS1',personnelNo:'1',fullName:'Modified'})).status,403);
 assert.equal(db.prepare('SELECT full_name FROM personnel').get().full_name,'Test');
 assert.equal(db.prepare('SELECT status FROM personnel_leaves').get().status,'cancelled');
});


test('advance create and edit accept grouped money, preserve identity and status, and require payroll edit',async()=>{
 setup();db.exec("INSERT INTO personnel(id,personnel_no,full_name) VALUES('PS1','1','Test'),('PS2','2','Second')");
 const api=await route('payroll'),payload={action:'save-advance',personnelId:'PS1',requestDate:'1405/07/14',amount:'۱,۲۳۴,۵۶۷',installmentCount:2,firstDeductionPeriod:'1405/07',notes:'Original'};
 let response=await post(api,payload);assert.equal(response.status,200);let row=(await response.json()).advances[0];assert.equal(row.amount,1234567);assert.equal(row.installmentAmount,617284);
 const original=db.prepare('SELECT * FROM payroll_advances').get();
 const edit={...payload,action:'update-advance',id:row.id,expectedRevision:row.revision,personnelId:'PS2',requestDate:'1405/07/15',amount:'2,000,000',installmentCount:4,notes:'Correction'};
 globalThis.__releaseTest.denied.add('payroll:edit');assert.equal((await post(api,edit)).status,403);globalThis.__releaseTest.denied.clear();
 for(const amount of [0,-1,'1.5','1,00','1e6',true,'9007199254740992'])assert.equal((await post(api,{...edit,amount})).status,400);
 for(const installmentCount of [0,37,1.5,true])assert.equal((await post(api,{...edit,installmentCount})).status,400);
 assert.equal((await post(api,{...edit,firstDeductionPeriod:'1405/13'})).status,400);
 response=await post(api,edit);assert.equal(response.status,200);row=(await response.json()).advances[0];
 assert.equal(row.advanceNo,original.advance_no);assert.equal(row.personnelId,'PS2');assert.equal(row.amount,2000000);assert.equal(row.installmentAmount,500000);assert.equal(row.notes,'Correction');
 const saved=db.prepare('SELECT * FROM payroll_advances').get();assert.equal(saved.created_by_user_id,original.created_by_user_id);assert.equal(saved.created_at,original.created_at);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM payroll_advances').get().n,1);
 const audit=db.prepare("SELECT * FROM audit_events WHERE action='update_advance'").get();assert.equal(JSON.parse(audit.before_data).amount,1234567);assert.equal(JSON.parse(audit.after_data).amount,2000000);
 assert.equal((await post(api,edit)).status,409);
 assert.equal((await post(api,{action:'set-advance-status',id:row.id,status:'settled'})).status,200);
 row=(await(await api.GET(new Request('http://localhost/api/payroll'))).json()).advances[0];
 response=await post(api,{...edit,expectedRevision:row.revision,notes:'Settled correction'});assert.equal(response.status,200);assert.equal((await response.json()).advances[0].status,'settled');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM payroll_entries').get().n,0);
});

test('advance changes roll back on audit failure and reject concurrent overwrites atomically',async()=>{
 setup();db.exec("INSERT INTO personnel(id,personnel_no,full_name) VALUES('PS1','1','Test')");
 const api=await route('payroll'),payload={action:'save-advance',personnelId:'PS1',requestDate:'1405/07/14',amount:'1,000,000',installmentCount:2,firstDeductionPeriod:'1405/07'};
 const fail=()=>db.exec("CREATE TRIGGER fail_advance_audit BEFORE INSERT ON audit_events WHEN NEW.entity_type='payroll_advance' BEGIN SELECT RAISE(ABORT,'TEST_AUDIT_FAILURE'); END");
 fail();assert.equal((await post(api,payload)).status,500);assert.equal(db.prepare('SELECT COUNT(*) n FROM payroll_advances').get().n,0);db.exec('DROP TRIGGER fail_advance_audit');
 const row=(await(await post(api,payload)).json()).advances[0],edit={...payload,action:'update-advance',id:row.id,expectedRevision:row.revision,amount:'2,000,000'};
 fail();assert.equal((await post(api,edit)).status,500);assert.equal(db.prepare('SELECT amount FROM payroll_advances').get().amount,1000000);db.exec('DROP TRIGGER fail_advance_audit');
 beforeBatch=()=>db.prepare("UPDATE payroll_advances SET notes='CONCURRENT' WHERE id=?").run(row.id);
 assert.equal((await post(api,edit)).status,409);assert.equal(db.prepare('SELECT amount FROM payroll_advances').get().amount,1000000);assert.equal(db.prepare('SELECT notes FROM payroll_advances').get().notes,'CONCURRENT');
});
const tehranPayload=(changes={})=>({action:'save-tehran-payment',transactionDate:'1405/07/15',counterparty:'فروشنده آزمایشی',description:'خرید تهران',credit:'۱٬۲۳۴',isOfficialInvoice:true,...changes});
test('Tehran payments are independent, payment-only, audited and included in official invoices once',async()=>{
 const api=await financeFixture();const response=await post(api,tehranPayload());assert.equal(response.status,200,await response.clone().text());
 let data=await financeData(api);assert.equal(data.tehranTotal,1234);assert.equal(data.transactions.length,0);assert.equal(data.tehranPayments.length,1);assert.equal(data.officialInvoices.length,1);assert.deepEqual(data.accounts.map(a=>a.balance).sort((a,b)=>a-b),[50,100]);
 const row=data.tehranPayments[0];assert.equal(row.accountId,'');assert.equal(row.entrySource,'tehran');assert.equal(row.debit,0);assert.equal(row.transactionType,'payment');assert.equal(row.isOfficialInvoice,true);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n,1);assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE area='finance'").get().n,1);
 const edit={...row,action:'update-tehran-payment',expectedRevision:row.revision,reason:'تصحیح مبلغ',credit:2500,isOfficialInvoice:false};assert.equal((await post(api,edit)).status,200);
 data=await financeData(api);assert.equal(data.tehranTotal,2500);assert.equal(data.officialInvoices.length,0);assert.equal(data.tehranPayments[0].id,row.id);assert.equal(data.tehranPayments[0].createdAt,row.createdAt);
 assert.equal((await post(api,edit)).status,409);assert.equal((await post(api,financePayload(data.tehranPayments[0],{accountId:'F-A'}))).status,400);
 const current=data.tehranPayments[0],cancelPreview=(await(await api.GET(new Request('http://localhost/api/finance?cancelTransactionId='+current.id))).json()).preview;assert.equal((await post(api,{action:'delete-transaction',id:current.id,expectedRevision:current.revision,expectedLedgerRevision:cancelPreview.ledgerRevision,confirmed:true,reason:'اصلاح آزمایشی'})).status,200);data=await financeData(api);assert.equal(data.tehranTotal,0);assert.equal(data.accounts.find(a=>a.id==='F-A').balance,100);
});
test('Tehran payment validation and finance grants fail closed; audit failures roll back',async()=>{
 const api=await financeFixture();for(const change of [{debit:1},{accountId:'F-A'},{credit:0},{credit:-1},{counterparty:''},{description:''},{transactionDate:'1405/07/31'},{isOfficialInvoice:'true'}])assert.equal((await post(api,tehranPayload(change))).status,'credit' in change?422:400,JSON.stringify(change));
 globalThis.__releaseTest.denied.add('finance:record');assert.equal((await post(api,tehranPayload())).status,403);globalThis.__releaseTest.denied.clear();assert.equal((await post(api,tehranPayload())).status,200);
 const row=(await financeData(api)).tehranPayments[0];globalThis.__releaseTest.denied.add('finance:edit');assert.equal((await post(api,{...row,action:'update-tehran-payment',expectedRevision:row.revision})).status,403);globalThis.__releaseTest.denied.clear();
 db.exec("CREATE TRIGGER reject_tehran_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'test'); END");assert.equal((await post(api,tehranPayload({isOfficialInvoice:false}))).status,500);assert.equal((await post(api,{...row,action:'update-tehran-payment',expectedRevision:row.revision,reason:'تصحیح مبلغ',credit:900})).status,500);assert.equal((await financeData(api)).tehranTotal,1234);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n,1);
});
test('official marks span all accounts and Tehran without affecting balances, default legacy rows remain unmarked',async()=>{
 const api=await financeFixture();db.exec("INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,debit,created_by_user_id,created_by_name) VALUES('LEGACY','F-A','1405/06/01','receipt',5,'OLD','قبلی')");
 const old=(await financeData(api)).transactions[0];assert.equal(old.entrySource,'account');assert.equal(old.isOfficialInvoice,false);
 await post(api,{action:'save-transaction',accountId:'F-A',transactionDate:'1405/07/10',credit:20,isOfficialInvoice:true});await post(api,{action:'save-transaction',accountId:'F-B',transactionDate:'1405/07/11',debit:30,isOfficialInvoice:true});await post(api,tehranPayload());
 let data=await financeData(api);assert.equal(data.officialInvoices.length,3);assert.equal(data.accounts.find(a=>a.id==='F-A').balance,85);assert.equal(data.accounts.find(a=>a.id==='F-B').balance,80);const row=data.transactions.find(t=>t.isOfficialInvoice);
 assert.equal((await post(api,financePayload(row,{isOfficialInvoice:false}))).status,200);data=await financeData(api);assert.equal(data.officialInvoices.length,2);assert.equal(data.accounts.find(a=>a.id==='F-A').balance,85);
 const ins=db.prepare("INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,credit,is_official_invoice,created_by_user_id,created_by_name) VALUES(?,'F-B','1405/07/01','payment',1,1,'OLD','اول')");for(let i=0;i<1005;i++)ins.run('INV-'+i);
 data=await financeData(api);assert.equal(data.officialInvoices.length,1007);assert.equal((await(await api.GET(new Request('http://localhost/api/finance'))).json()).transactions.length,1000);
 const preview=(await deletePreview(api)).preview;assert.equal((await post(api,deleteAccountPayload(preview))).status,409);assert.equal((await financeData(api,'F-B')).tehranTotal,1234);assert.equal(db.prepare("SELECT COUNT(*) n FROM finance_accounts WHERE id='F-A'").get().n,1);
});
test('official invoice Excel exports complete filtered rows as numeric RTL-ready cells, with grouped amounts',async()=>{
 const source=readAppPageSource(),ast=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const view=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='FinanceView'),decl=view.body.statements.filter(ts.isVariableStatement).flatMap(s=>[...s.declarationList.declarations]).find(d=>d.name.getText(ast)==='exportOfficialInvoices');
 const run=new Function('invoiceSelection','loadXlsx','writeRtlWorkbook','setError','invoiceFrom','invoiceTo','ready','permissions','officialInvoicesExportScope',`return (${decl.initializer.getText(ast)})();`),xlsx=(await import('xlsx-js-style')).default;let capture;
 const rows=Array.from({length:55},(_,i)=>({transactionDate:'1405/07/15',accountName:i%2?'تنخواه':'پرداخت از تهران',counterparty:'=1+1',description:'آزمایشی',debit:0,credit:1234567,referenceNo:'',notes:'',createdByName:'آزمایشی'}));
 await run({rows,error:''},async()=>xlsx,async(book,name,scope)=>capture={book,name,scope},e=>{if(e)assert.fail(e);},'1405/07/01','1405/07/30',true,{canExportOfficialInvoices:true},'finance:official-invoices');assert.equal(capture.name,'فاکتور-رسمی.xlsx');assert.equal(capture.scope,'finance:official-invoices');
 const restored=xlsx.read(xlsx.write(capture.book,{type:'buffer',bookType:'xlsx'}),{type:'buffer',cellNF:true}),sheet=restored.Sheets['فاکتور رسمی'];assert.equal(xlsx.utils.sheet_to_json(sheet,{header:1}).length,58);assert.equal(sheet.B2.v,55*1234567);assert.equal(sheet.G58.t,'n');assert.equal(sheet.G58.z,'#,##0');assert.equal(sheet.D4.f,undefined);assert.equal(sheet.D4.v,'=1+1');
});


test('order closing requires linked real production and resolved supply, audits atomically and catches a competing supply request',async()=>{
 setup();stock();db.exec(`INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name)
 VALUES('CLOSE-O','CLOSE-O','','','آزمایشی','B-TEST',1,'1405/06/25',100,'آزمایشی','RELEASE-TEST','آزمایشی')`);
 const api=await route('production-orders'),payload={action:'close',id:'CLOSE-O',completedDate:'1405/06/20'};
 assert.equal((await post(api,{...payload,completedDate:'1499/06/20'})).status,400);
 assert.equal((await post(api,payload)).status,409);
 db.exec(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,created_by_user_id,created_by_name,total_count,accepted_count)
 VALUES('CLOSE-W','production','','','CLOSE-O','آزمایشی','1405/06/20','RELEASE-TEST','آزمایشی',10,10)`);
 assert.equal((await post(api,{...payload,completedDate:'1405/06/19'})).status,400,'completion cannot precede actual production');
 const ordered=await(await api.GET(new Request('http://localhost/api/test'))).json();assert.equal(ordered.orders[0].actualStartDate,'1405/06/20');assert.equal(ordered.orders[0].workDate,'1405/06/25');
 const insert=()=>db.exec(`INSERT INTO cleanroom_material_requests(id,request_no,cleanroom_warehouse_id,needed_date,status,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,requested_by_user_id,requested_by_name)
 VALUES('CLOSE-CR','CLOSE-CR','TEST-RAW','1405/06/20','requested','CLOSE-O','CLOSE-O','آزمایشی','B-TEST',1,'RELEASE-TEST','آزمایشی')`);
 insert();assert.equal((await post(api,payload)).status,409);db.exec("DELETE FROM cleanroom_material_requests WHERE id='CLOSE-CR'");
 beforeBatch=insert;assert.equal((await post(api,payload)).status,409);
 assert.equal(db.prepare("SELECT status FROM production_orders WHERE id='CLOSE-O'").get().status,'released');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='close_order'").get().n,0);
 db.exec("UPDATE cleanroom_material_requests SET status='cancelled' WHERE id='CLOSE-CR'");
 assert.equal((await post(api,payload)).status,200);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='close_order'").get().n,1);
});

test('plan progress sums the full linked history beyond display limits without borrowing another plan output',async()=>{
 setup();user.id='usr-milad-zamani';monthlyRole('owner');db.exec(`INSERT INTO production_plans(id,plan_code,plan_month,product_name,target_count,start_date,due_date,created_by_user_id,created_by_name)
 VALUES('SUM-P','SUM-P','مهر 1405','آزمایشی',144,'1405/07/01','1405/07/25','RELEASE-TEST','آزمایشی')`);
 const ins=db.prepare(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,created_by_user_id,created_by_name,accepted_count,repaired_count,scrap_count) VALUES(?,'production',?,'','','آزمایشی','1405/07/01','RELEASE-TEST','آزمایشی',1,1,1)`);
 for(let n=0;n<320;n++)ins.run('SUM-'+n,'SUM-P');ins.run('UNLINKED','');
 const api=await route('production-progress'),response=await api.GET(new Request('http://localhost/api/production-progress?summary=plans'));
 assert.equal(response.status,200);const data=await response.json();assert.equal(data.planTotals[0].completed,640);assert.equal(data.planTotals[0].scrap,320);
 globalThis.__releaseTest.denied.add('ppc:view');globalThis.__releaseTest.denied.add('reports:view');globalThis.__releaseTest.denied.add('progress:view');
 assert.equal((await api.GET(new Request('http://localhost/api/production-progress?summary=plans'))).status,403);
});

test('cleanroom remaining cancellation is manager-only, replay-safe and leaves inventory and deliveries intact',async()=>{
 setup();stock();seedCleanroomCustody();db.exec(`UPDATE warehouses SET code='WH-CLEAN',warehouse_type='cleanroom' WHERE id='TEST-RAW';
 INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,status,needed_date,requested_by_user_id,requested_by_name)
 VALUES('R','CR-TEST','','','آزمایشی','',0,'TEST-RAW','partially_delivered','1405/06/01','RELEASE-TEST','آزمایشی');
 INSERT INTO cleanroom_material_request_lines(id,request_id,bom_line_id,item_name,unit,requested_qty,delivered_qty) VALUES('L','R','','آزمایشی','عدد',10,4);`);
 const api=await route('cleanroom-material-requests'),key=crypto.randomUUID(),payload={action:'cancel',requestId:'R',reason:'مانده درخواست لازم نیست؛ آزمون',confirmation:'CR-TEST',expectedStatus:'partially_delivered',expectedLines:[{id:'L',deliveredQty:4}]};
 globalThis.__releaseTest.manager=false;assert.equal((await post(api,payload,key)).status,403);
 globalThis.__releaseTest.manager=true;globalThis.__releaseTest.denied.add('cleanroom-requests:approve');assert.equal((await post(api,payload,key)).status,403);globalThis.__releaseTest.denied.clear();
 const response=await post(api,payload,key);assert.equal(response.status,200,await response.clone().text());
 const replay=await post(api,payload,key);assert.equal(replay.status,200);assert.equal(replay.headers.get('Idempotency-Status'),'replayed');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM cleanroom_material_request_history').get().n,1);
 assert.equal(db.prepare('SELECT delivered_qty FROM cleanroom_material_request_lines').get().delivered_qty,4);
 assert.equal(db.prepare('SELECT current_qty FROM inventory_items').get().current_qty,100);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});

test('catalog identity API enforces managerial permissions, same origin, revision and referenced product preservation',async()=>{
 setup();stock();db.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','ec010','نام اصلی','عدد');INSERT INTO products(id,code,name,family,variant) VALUES('P','TEST-P','محصول','محلی','محلی');`);
 const api=await route('catalog-identities'),payload={catalogItemId:'C',productId:'P',category:'محصول نهایی',reason:'طبق مرجع محلی برای آزمون',sourceReference:'مرجع محلی',expectedRevision:0,expectedCategory:''};
 const send=origin=>api.POST(new Request('http://localhost/api/catalog-identities',{method:'POST',headers:{'Content-Type':'application/json',origin},body:JSON.stringify(payload)}));
 globalThis.__releaseTest.manager=false;assert.equal((await api.GET(new Request('http://localhost/api/catalog-identities'))).status,403);assert.equal((await send('http://localhost')).status,403);
 globalThis.__releaseTest.manager=true;globalThis.__releaseTest.denied.add('warehouse:edit');assert.equal((await send('http://localhost')).status,403);globalThis.__releaseTest.denied.clear();
 const read=(suffix='')=>api.GET(new Request('http://localhost/api/catalog-identities'+suffix));
 globalThis.__releaseTest.denied.add('warehouse:catalog:view');
 assert.equal((await read()).status,403);
 assert.equal((await read('?catalogItemId=C')).status,403);
 assert.equal((await send('http://localhost')).status,403);
 globalThis.__releaseTest.denied.clear();
 globalThis.__releaseTest.denied.add('warehouse:catalog:edit');
 assert.equal((await (await read()).json()).canEdit,false);
 assert.equal((await send('http://localhost')).status,403);
 globalThis.__releaseTest.denied.clear();
 assert.equal((await send('http://evil.example')).status,403);assert.equal((await send('http://localhost')).status,201);assert.equal((await send('http://localhost')).status,409);
 const history=await(await api.GET(new Request('http://localhost/api/catalog-identities?catalogItemId=C'))).json();assert.equal(history.history[0].productCode,'TEST-P');
 const deleted=await post(await route('catalog'),{action:'delete-product',productId:'P'});assert.equal(deleted.status,409,await deleted.clone().text());assert.ok(db.prepare("SELECT id FROM products WHERE id='P'").get());
});

test('daily injection material request derives the part from a real mold and keeps dryer duration and warehouse transitions',async()=>{
 setup();stock();db.exec("INSERT INTO master_definitions(id,category,code,name,is_active) VALUES('DRYER-MOLD','mold','DRY-TEST','قالب آزمایشی',1)");const api=await route('injection-material-requests');
 const request={action:'create',requestDate:'1405/07/27',machineCode:'TEST',moldCode:'DRY-TEST',materialItemId:'TEST-STOCK',requestedKg:10,dryingDurationHours:'۳٫۵',dryingTemperature:80};
 const post=payload=>api.POST(new Request('http://localhost/api/injection-material-requests',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}));
 assert.equal((await post({...request,moldCode:'FORGED'})).status,400);assert.equal((await post({...request,dryingDurationHours:-1})).status,400);assert.equal((await post({...request,dryingDurationHours:'bad'})).status,400);
 const r=await post({...request,partName:'نام جعلی نباید ذخیره شود'});assert.equal(r.status,201,await r.clone().text());const saved=db.prepare("SELECT * FROM injection_material_requests").get();assert.equal(saved.part_name,'قالب آزمایشی');assert.equal(saved.drying_duration_minutes,210);assert.equal(saved.drying_temperature,80);
 const before=db.prepare("SELECT current_qty AS n FROM inventory_items WHERE id='TEST-STOCK'").get().n;
 assert.equal((await post({action:'approve',id:saved.id,approvedKg:10})).status,201);assert.equal((await post({action:'approve',id:saved.id,approvedKg:5})).status,409);
 assert.equal((await post({action:'deliver',id:saved.id,deliveredKg:10,deliveredColorGrams:0,colorItemId:''})).status,201);assert.equal(db.prepare("SELECT current_qty AS n FROM inventory_items WHERE id='TEST-STOCK'").get().n,before-10);
 assert.equal((await post({action:'deliver',id:saved.id,deliveredKg:10,deliveredColorGrams:0,colorItemId:''})).status,409);
 assert.equal(db.prepare('SELECT count(*) AS n FROM inventory_movements').get().n,1);
});

async function injectionLifecycleFixture() {
  setup();
  stock();
  db.exec("INSERT INTO master_definitions(id,category,code,name) VALUES('TEST-MOLD','mold','M-TEST','قالب آزمایشی'),('TEST-MOLD-2','mold','M-TEST-2','قالب دوم آزمایشی')");
  return {
    api:await route('injection-material-requests'),
    payload:{action:'create',requestDate:'1404/11/28',machineCode:'TEST',moldCode:'M-TEST',materialItemId:'TEST-STOCK',requestedKg:50},
  };
}

test('injection lifecycle requires positive explicit approval and keeps omitted weight compatible',async()=>{
  const {api,payload}=await injectionLifecycleFixture();
  assert.equal((await post(api,payload)).status,201);
  const saved=()=>db.prepare('SELECT id,status,approved_kg FROM injection_material_requests').get();
  for(const approvedKg of [0,'۰',-2,'',null,'invalid']){
    const response=await post(api,{action:'approve',id:saved().id,approvedKg});
    assert.equal(response.status,400,await response.clone().text());
    assert.equal(saved().status,'requested');
    assert.equal(saved().approved_kg,0);
  }
  assert.equal((await post(api,{action:'approve',id:saved().id})).status,201);
  assert.equal(saved().approved_kg,50);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});

test('injection lifecycle accepts only mass units without a program for either stock or catalog requests',async()=>{
  const {api,payload}=await injectionLifecycleFixture();
  db.exec(`UPDATE inventory_items SET unit='عدد' WHERE id='TEST-STOCK';
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('TEST-C','TEST-C','ماده آزمایشی','عدد');
    INSERT INTO master_definitions(id,category,code,name) VALUES('TEST-MATERIAL','material','TEST-MATERIAL','ماده آزمایشی');
    INSERT INTO warehouse_catalog_assignments(catalog_item_id,warehouse_id) VALUES('TEST-C','TEST-RAW');`);
  const {materialItemId,...base}=payload;
  for(const request of [payload,{...base,materialCatalogId:'TEST-C'}]){
    const response=await post(api,request);
    assert.equal(response.status,400,await response.clone().text());
  }
  assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_material_requests').get().n,0);
  db.exec(`UPDATE inventory_items SET unit='گرم' WHERE id='TEST-STOCK';
    UPDATE inventory_catalog SET base_unit='کیلوگرم' WHERE id='TEST-C';`);
  assert.equal((await post(api,payload)).status,201);
  assert.equal((await post(api,{...base,materialCatalogId:'TEST-C'})).status,201);
  assert.deepEqual(db.prepare('SELECT requested_kg FROM injection_material_requests ORDER BY rowid').all().map(row=>row.requested_kg),[50,50]);
});

test('injection lifecycle retries one registration and gives independent submissions distinct numbers',async(t)=>{
  const {api,payload}=await injectionLifecycleFixture();
  const firstKey='injection-request-retry-1';
  const first=await post(api,payload,firstKey);
  assert.equal(first.status,201,await first.clone().text());
  const firstId=(await first.json()).requests[0].id;
  const replay=await post(api,payload,firstKey);
  assert.equal(replay.status,200,await replay.clone().text());
  assert.equal(replay.headers.get('Idempotency-Status'),'replayed');
  assert.equal((await replay.json()).requests[0].id,firstId);
  assert.equal((await post(api,{...payload,requestedKg:49},firstKey)).status,409);
  globalThis.__releaseTest.denied.add('forms:record');
  assert.equal((await post(api,payload,firstKey)).status,403);
  globalThis.__releaseTest.denied.clear();
  t.mock.method(Date,'now',()=>1796980000000);
  for (const key of ['injection-request-retry-2','injection-request-retry-3']){
    const independent=await post(api,payload,key);
    assert.equal(independent.status,201,await independent.clone().text());
  }
  assert.deepEqual({...db.prepare('SELECT COUNT(*) n,COUNT(DISTINCT request_no) unique_numbers FROM injection_material_requests').get()},{n:3,unique_numbers:3});
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});

test('injection lifecycle resolves concurrent registration and checks authority on receipt recovery',async()=>{
  const {api,payload}=await injectionLifecycleFixture();
  const operationApi=await route('operation-requests');
  const key='injection-request-race-01';
  const scope='injection-material:create';
  const identity=async requestKey=>({scope,requestKey,payloadHash:await payloadHash(payload)});
  const lookup=async requestKey=>operationApi.GET(new Request('http://localhost/api/operation-requests?'+new URLSearchParams(await identity(requestKey))));
  beforeBatch=async()=>{
    const winner=await post(api,payload,key);
    assert.equal(winner.status,201,await winner.clone().text());
  };
  const replay=await post(api,payload,key);
  assert.equal(replay.status,200,await replay.clone().text());
  assert.equal(replay.headers.get('Idempotency-Status'),'replayed');
  const saved=db.prepare('SELECT id FROM injection_material_requests').all();
  assert.equal(saved.length,1);
  assert.equal((await (await lookup(key)).json()).operation.documentId,saved[0].id);

  globalThis.__releaseTest.manager=false;
  assert.equal((await lookup(key)).status,403,'inherited permissions do not authorize receipts');
  user.roleTitle='اپراتور تزریق';
  assert.equal((await lookup(key)).status,200);
  globalThis.__releaseTest.denied.add('forms:record');
  assert.equal((await lookup(key)).status,403);
  globalThis.__releaseTest.denied.clear();
  const cancelKey='injection-request-fence-1';
  const cancelled=await post(operationApi,await identity(cancelKey));
  assert.equal((await cancelled.json()).operation.status,'cancelled');
  const late=await post(api,payload,cancelKey);
  assert.equal(late.status,409);
  assert.equal(late.headers.get('Idempotency-Status'),'cancelled');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_material_requests').get().n,1);
});

test('injection lifecycle settles only the undelivered portion without changing stock or the delivery',async()=>{
  const {api,payload}=await injectionLifecycleFixture();
  assert.equal((await post(api,{...payload,requestedKg:60})).status,201);
  const {id}=db.prepare('SELECT id FROM injection_material_requests').get();
  db.exec(`INSERT INTO injection_weekly_plans(id,week_label,plan_id,product_name,target_count,announced_by_user_id,announced_by_name,status)
    VALUES('PLAN','آزمون','','قطعه',60,'RELEASE-TEST','آزمون','approved');`);
  db.prepare("INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name) VALUES(?,'PLAN','RELEASE-TEST','آزمون')").run(id);
  assert.equal((await post(api,{action:'approve',id,approvedKg:60})).status,201);
  assert.equal((await post(api,{action:'deliver',id,deliveredKg:20,deliveredColorGrams:0})).status,201);
  const settle={action:'settle-undelivered',id,undeliveredKg:40,reason:'تغییر قالب'};
  const source=db.prepare('SELECT * FROM injection_material_requests').get();
  globalThis.__releaseTest.denied.add('warehouse:injection:approve');
  assert.equal((await post(api,settle)).status,403);
  globalThis.__releaseTest.denied.clear();
  assert.equal((await post(api,{...settle,undeliveredKg:41})).status,409);
  const saved=await post(api,settle);
  assert.equal(saved.status,201,await saved.clone().text());
  const row=(await saved.json()).requests[0];
  assert.deepEqual([row.status,row.deliveredKg,row.undeliveredKg,row.undeliveredSettled],['delivered',20,0,1]);
  assert.deepEqual(db.prepare('SELECT * FROM injection_material_requests').get(),source);
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='TEST-STOCK'").get().current_qty,80);
  assert.equal((await post(api,settle)).status,409);
  assert.equal((await post(api,{action:'return-remainder',id,returnedKg:20})).status,201);
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='TEST-STOCK'").get().current_qty,100);
  assert.deepEqual(db.prepare('SELECT movement_type FROM inventory_movements ORDER BY rowid').all().map(row=>row.movement_type),['out','return']);
  const audit=db.prepare("SELECT * FROM audit_events WHERE action='settle-undelivered'").get();
  assert.deepEqual(JSON.parse(audit.after_data),{requestNo:source.request_no,programRowId:'PLAN',settledKg:40});
  assert.equal(audit.summary,settle.reason);
});

test('injection lifecycle posts a single return in the open month without rewriting the closed request',async()=>{
  const {api,payload}=await injectionLifecycleFixture();
  db.exec("UPDATE inventory_items SET unit='گرم',current_qty=100000 WHERE id='TEST-STOCK'");
  assert.equal((await post(api,payload)).status,201);
  const {id}=db.prepare('SELECT id FROM injection_material_requests').get();
  assert.equal((await post(api,{action:'approve',id,approvedKg:50})).status,201);
  assert.equal((await post(api,{action:'deliver',id,deliveredKg:50,deliveredColorGrams:0})).status,201);
  db.prepare("UPDATE injection_material_requests SET consumed_kg=30,status='in_use' WHERE id=?").run(id);
  const readSource=()=>db.prepare('SELECT * FROM injection_material_requests').get();
  const original=readSource();
  const outbound=db.prepare("SELECT * FROM inventory_movements WHERE movement_type='out'").get();
  const close=(id,month)=>db.prepare(`INSERT INTO monthly_closings(id,close_no,plan_month,status,snapshot_json,closed_by_user_id,closed_by_name)
    VALUES(?,?,?,'closed','{}','RELEASE-TEST','آزمون')`).run(id,id,month);
  close('ORIGINAL','بهمن 1404');
  const closing=db.prepare("SELECT * FROM monthly_closings WHERE id='ORIGINAL'").get();
  const today=todayInTehran(),command={action:'return-remainder',id,returnedKg:20};
  close('CURRENT',productionMonthForDate(today));
  assert.equal((await post(api,command)).status,409);
  db.exec("DELETE FROM monthly_closings WHERE id='CURRENT'");
  for(const returnedKg of [21,0,null])assert.ok([400,409].includes((await post(api,{...command,returnedKg})).status));
  globalThis.__releaseTest.denied.add('warehouse:injection:edit');
  assert.equal((await post(api,command)).status,403);
  globalThis.__releaseTest.denied.clear();
  const stock=()=>db.prepare("SELECT current_qty,last_movement_at FROM inventory_items WHERE id='TEST-STOCK'").get();
  assert.equal(stock().current_qty,50000);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE movement_type='return'").get().n,0);
  beforeBatch=()=>db.exec("UPDATE inventory_items SET current_qty=51000 WHERE id='TEST-STOCK'");
  assert.equal((await post(api,command)).status,409);
  assert.equal(stock().current_qty,51000);
  db.exec("UPDATE inventory_items SET current_qty=50000 WHERE id='TEST-STOCK'");
  const winnerKey='injection-return-race-01';
  beforeBatch=async()=>{
    const winner=await post(api,command,winnerKey);
    assert.equal(winner.status,201,await winner.clone().text());
  };
  assert.ok([400,409].includes((await post(api,command)).status));
  const replay=await post(api,command,winnerKey);
  assert.equal(replay.status,200,await replay.clone().text());
  assert.equal(replay.headers.get('Idempotency-Status'),'replayed');
  const projection=(await replay.json()).requests[0];
  assert.deepEqual([projection.status,projection.deliveredKg,projection.consumedKg],['closed',30,30]);
  assert.equal((await post(api,command)).status,400);
  const movements=db.prepare("SELECT * FROM inventory_movements WHERE movement_type='return'").all();
  assert.equal(movements.length,1);
  const [movement]=movements;
  assert.deepEqual([movement.movement_date,movement.quantity,movement.unit,movement.lot_number,movement.reference_no],[today,20000,'گرم','TEST-LOT',original.request_no]);
  assert.deepEqual({...stock()},{current_qty:70000,last_movement_at:today});
  assert.deepEqual(readSource(),original);
  assert.deepEqual(db.prepare("SELECT * FROM inventory_movements WHERE movement_type='out'").get(),outbound);
  assert.deepEqual(db.prepare("SELECT * FROM monthly_closings WHERE id='ORIGINAL'").get(),closing);
  const audit=JSON.parse(db.prepare("SELECT after_data FROM audit_events WHERE entity_id=? AND action='settle_late_return'").get(id).after_data);
  assert.deepEqual([audit.requestNo,audit.movementId,audit.kg],[original.request_no,movement.id,20]);
});


test('typed outbound Lot cannot withdraw a different selected stock row',async()=>{
 setup();stock(10);db.exec("UPDATE inventory_items SET lot_number='LOT-A' WHERE id='TEST-STOCK'");const api=await route('warehouses');const payload={action:'record-movement',warehouseId:'TEST-RAW',itemId:'TEST-STOCK',movementType:'out',quantity:2,movementDate:'1405/06/20',lotNumber:'LOT-B'};
 assert.equal((await post(api,payload)).status,409);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,10);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
 assert.equal((await post(api,{...payload,lotNumber:'LOT-A'})).status,201);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='TEST-STOCK'").get().q,8);
});
test('scoped leave view, registration and correction honor independent grants without exposing payroll',async()=>{
 setup();user.id='usr-abdoli';
 for(const action of ['view','record','edit'])globalThis.__releaseTest.denied.add('payroll:'+action);
 const denied=globalThis.__releaseTest.denied;
 const api=await route('payroll'),req=()=>new Request('http://localhost/api/payroll?scope=leaves');
 db.exec("INSERT INTO personnel(id,personnel_no,full_name) VALUES('PS1','1','Own'),('PS2','2','Other'); INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES('usr-abdoli','PS1','test'); INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_category,leave_type,leave_date,created_by_user_id,created_by_name) VALUES('L1','PS1','Own','absence','daily','1405/07/01','test','test'),('L2','PS2','Other','absence','daily','1405/07/01','test','test')");
 const payload={action:'save-leave',personnelId:'PS1',leaveCategory:'absence',leaveType:'daily',leaveDate:'1405/07/03'};
 denied.add('leave:record');denied.add('leave:edit');
 let response=await api.GET(req());assert.equal(response.status,200);
 let body=await response.json();assert.deepEqual(body.leaves.map(row=>row.id),['L1']);assert.equal('payrollEntries' in body,false);
 assert.equal(body.permissions.canCreateLeaves,false);assert.equal(body.permissions.canEditLeaves,false);
 const edit={...payload,action:'update-leave',id:'L1',expectedRevision:body.leaves[0].revision,leaveDate:'1405/07/01',notes:'corrected'};
 assert.equal((await post(api,payload)).status,403);assert.equal((await post(api,edit)).status,403);
 denied.delete('leave:record');
 response=await post(api,payload);assert.equal(response.status,200);body=await response.json();
 assert.equal(body.permissions.canCreateLeaves,true);assert.equal(body.permissions.canEditLeaves,false);
 assert.equal((await post(api,edit)).status,403);
 denied.add('leave:record');denied.delete('leave:edit');
 response=await post(api,edit);assert.equal(response.status,200);body=await response.json();
 assert.equal(body.permissions.canCreateLeaves,false);assert.equal(body.permissions.canEditLeaves,true);
 denied.add('leave:view');denied.add('leave:edit');
 assert.equal((await api.GET(req())).status,403);assert.equal((await post(api,payload)).status,403);
 const operational=await(await api.GET(new Request('http://localhost/api/payroll'))).json();
 assert.deepEqual(operational.leaves,[]);
 assert.equal(db.prepare("SELECT notes FROM personnel_leaves WHERE id='L2'").get().notes,'');
});
