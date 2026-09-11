import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";
import test from "node:test";
import { STAPLER_STAGES, STAPLER_WIP_ITEMS } from '../app/lib/stapler-pilot.mjs';

const root = new URL("../", import.meta.url);
const url = source => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
let database;
let allowed = true;
let beforeModuleBatch = null;
let beforeCleanroomBatch = null;
let beforeDefinitionBatch = null;
let executedSql = [];
let denyApprove = false;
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
      if (beforeCleanroomBatch && statements.some(statement => statement.sql.includes("CLEANROOM_DELIVERY_CONFLICT"))) { const hook = beforeCleanroomBatch; beforeCleanroomBatch = null; hook(); }
      database.exec("BEGIN");
      try { const results = []; for (const statement of statements) results.push(await statement.run()); database.exec("COMMIT"); return results; }
      catch (error) { database.exec("ROLLBACK"); throw error; }
    },
  };
}
// Test-only DI for transpiled route modules. No production URLs or credentials.
globalThis.__erpRegression = { d1, user, permission(action) { if (!allowed || (denyApprove && action === "approve")) throw new Error("ROLE_PERMISSION_DENIED"); } };
const authUrl = url(`export const requireSessionUser = async () => globalThis.__erpRegression.user;
export const requireRolePermission = async (_user, _view, action) => globalThis.__erpRegression.permission(action);
export const hasRolePermission = async () => { try { globalThis.__erpRegression.permission(); return true; } catch { return false; } };
export const roleAllowsWorkflow = () => true;
export const isProductionManager = () => false;`);
async function route(name) {
  let source = await readFile(new URL(`app/api/${name}/route.ts`, root), "utf8");
  source = source.replaceAll('"../../../db"', JSON.stringify(url("export const getD1 = () => globalThis.__erpRegression.d1();")))
    .replaceAll('"../../../db/runtime-schema"', JSON.stringify(url("export const getRuntimeD1 = () => globalThis.__erpRegression.d1();")))
    .replaceAll('"../../../db/qc-definitions"', JSON.stringify(url(compile(await readFile(new URL("db/qc-definitions.ts", root), "utf8")))))
    .replaceAll('"../../../db/auth"' , JSON.stringify(authUrl))
    .replaceAll('"cloudflare:workers"', JSON.stringify(url("export const env = {};")))
    .replaceAll('"../../../db/audit"', JSON.stringify(url("export const writeAudit = async () => {};")))
    .replaceAll('"../../data/factory-source-data"', JSON.stringify(url(compile(await readFile(new URL("app/data/factory-source-data.ts", root), "utf8")))));
  source = source.replace(/"(\.\.\/\.\.\/lib\/[^"]+\.mjs)"/g, (_, rel) => JSON.stringify(new URL(rel, new URL(`app/api/${name}/route.ts`, root)).href));
  if (name === "qc-inspections") source = source.replace('import incomingSeedData from "./incoming-seeds.generated.json";', `const incomingSeedData = ${await readFile(new URL("app/api/qc-inspections/incoming-seeds.generated.json", root), "utf8")};`);
  return import(url(compile(source)));
}
async function setup() {
  database = new DatabaseSync(":memory:");
  allowed = true; denyApprove = false; executedSql = [];
  for (const file of (await readdir(new URL("drizzle/", root))).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort()) database.exec(await readFile(new URL(`drizzle/${file}`, root), "utf8"));
  database.prepare("INSERT INTO products (id,code,name,family,variant) VALUES (?,?,?,?,?)").run("P-CLIP", "TEST-CLIP", "هموکلیپس Large", "هموکلیپس", "Large");
  database.prepare("INSERT INTO bom_revisions (id,product_id,revision_no,status) VALUES (?,?,1,'active')").run("B-CLIP", "P-CLIP");
  for (const [id, section, name] of [["L-1", "ماژول مونتاژ Large", "کارتریج Large"], ["L-2", "ماژول چسب Large", "ماژول مونتاژ Large"], ["L-3", "ماژول چسب Large", "چسب"]]) {
    database.prepare("INSERT INTO bom_lines (id,bom_revision_id,section,item_name,quantity,unit) VALUES (?, 'B-CLIP',?,?, '1','عدد')").run(id, section, name);
  }
}
const payload = () => ({
  operatorName: "Test only", productName: "هموکلیپس Large", moduleName: "ماژول چسب Large",
  totalCount: 10, healthyCount: 9, repairPendingCount: 1, returnedCount: 2, startTime: "08:00", endTime: "09:00",
  previousModuleReturnDetails: [{ part: "کارتریج Large", count: 2, reason: "شکستگی", detail: "لبه" }],
  wasteRows: [{ part: "چسب", count: 1, reason: "آلودگی", detail: "" }],
});
const post = (handler, payload) => handler.POST(new Request("http://test.invalid/api", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": payload.requestKey || crypto.randomUUID() }, body: JSON.stringify({ ...(String(payload.action).includes("template") ? { requestId: crypto.randomUUID() } : {}), ...payload }) }));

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
    assert.equal(database.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,stage.inputs.length);
    const monthly=await route('monthly-closing');const report=await(await monthly.GET(new Request('http://test.invalid?month='+encodeURIComponent('شهریور 1405')))).json();
    assert.equal(report.report.blockers.pendingOutput,1);
    assert.equal(report.report.materials.length,stage.inputs.length,'imported assembly stock still appears in monthly consumption without a cleanroom request');
    const used=database.prepare("SELECT -SUM(quantity) n FROM inventory_movements WHERE movement_type='production_consume'").get().n;
    assert.equal(report.report.materials.reduce((sum,r)=>sum+r.quantity,0),used);
  }finally{database.close();}
});

test("module helpers use active Personnel Master snapshots, validate intervals and persist atomically", async () => {
  await setup();
  try {
    database.exec("INSERT INTO personnel (id,personnel_no,full_name,is_active) VALUES ('TEST-PRIMARY','T1','Primary',1),('TEST-HELPER','T2','Helper',1),('TEST-INACTIVE','T3','Inactive',0)");
    const handler = await route("module-records");
    const helper = { personnelId: "TEST-HELPER", name: "Forged", startTime: "08:30", endTime: "09:00", actualMinutes: 999, downtimeMinutes: 0 };
    const body = { ...payload(), operatorPersonnelId: "TEST-PRIMARY", operatorName: "Forged", requestKey: "test-module-helper-request-0001", helpers: [helper] };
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
    await post(handler, payload());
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
    await post(await route("module-records"), payload());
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
    const handler = await route("module-records");
    for (const changed of [
      { previousModuleReturnDetails: [{ ...payload().previousModuleReturnDetails[0], part: "چسب" }] },
      { wasteRows: [{ ...payload().wasteRows[0], part: "کانولا ۵" }] },
      { wasteRows: [{ ...payload().wasteRows[0], count: 0 }] },
      { totalCount: 11 },
      { repairedCount: 10 },
    ]) assert.equal((await post(handler, { ...payload(), ...changed })).status, 400);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM module_records").get().n, 0);
    assert.equal((await post(handler, { ...payload(), totalCount: 610, healthyCount: 610, repairPendingCount: 0 })).status, 201);
  } finally { database.close(); }
});
test("cleanroom API restricts requested BOM parts to the selected product and persists product context", async () => {
  await setup();
  try {
    database.prepare("INSERT INTO warehouses (id,code,name,warehouse_type) VALUES ('W-CLEAN','WH-CLEAN','Test cleanroom','cleanroom')").run();
    const handler = await route("cleanroom-material-requests");
    const request = { action: "create", productId: "P-CLIP", neededDate: "1405/06/14", lines: [{ bomLineId: "L-3" }] };
    const response = await post(handler, request);
    assert.equal(response.status, 200, await response.clone().text());
    const saved = database.prepare("SELECT product_name,bom_revision_id FROM cleanroom_material_requests").get();
    assert.equal(saved.product_name, "هموکلیپس Large");
    assert.equal(saved.bom_revision_id, "B-CLIP");
    assert.equal(database.prepare("SELECT item_name,requested_qty FROM cleanroom_material_request_lines").get().item_name, "چسب");
    assert.equal((await post(handler, { ...request, lines: [{ bomLineId: "FOREIGN-LINE", requestedQty: 2 }] })).status, 400);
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
  try {
    const moduleHandler = await route("module-records");
    await post(moduleHandler, payload());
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
  } finally { database.close(); }
});


test("Stapler module consumption is atomic, idempotent and rejects raced stock", async () => {
  await setup();
  try {
    database.prepare("INSERT INTO products (id,code,name,family,variant) VALUES ('P-STP','STP-60P','استپلر 60P','استپلر','60P')").run();
    database.prepare("INSERT INTO warehouses (id,code,name,warehouse_type) VALUES ('W-CLEAN','WH-CLEAN','Clean','cleanroom'),('W-ASSEMBLY','WH-ASSEMBLY','Assembly','assembly')").run();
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
    const oldRole=user.roleTitle; user.roleTitle='سرپرست انبارها';
    try {
      const delivered=await post(cr,{action:'deliver',requestId:request.id,deliveryDate:'1405/06/15',fulfillments:request.lines.map(line=>({lineId:line.id,inventoryItemId:line.bomLineId,quantity:line.bomLineId==='CART'?20:300}))});
      assert.equal(delivered.status,200,await delivered.clone().text());
    } finally {user.roleTitle=oldRole;}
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
  try {
    await post(await route("module-records"), payload());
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
    const data = await (await handler.GET(new Request("http://test.invalid"))).json();
    assert.equal(data.releases[0].productId, 'P-CLIP');
    const result = await post(handler, { action: 'inspect-release', sourceReleaseId: 'REL-FINAL', templateId: 'QC-FINAL',
      visits: [{ inspectionDate: '1405/06/15', inspectionTime: '10:00', sampleSize: 2 }], rejectedQty: 0,
      finalizeRelease: true, results: [{ templateItemId: 'QC-FINAL-ITEM', status: 'pass' }] });
    assert.equal(result.status, 201, await result.clone().text());
    assert.equal(database.prepare("SELECT stage FROM qc_inspections").get().stage, 'final');
    assert.equal(database.prepare("SELECT status FROM quality_releases WHERE id='REL-FINAL'").get().status, 'qc_approved');
  } finally { database.close(); }
});


test("cleanroom requests have no quantity or reservation; keeper delivery owns stock, trace and completion atomically", async () => {
  await setup();
  const oldRole = user.roleTitle;
  try {
    database.exec("INSERT INTO warehouses (id,code,name,warehouse_type,keeper_user_id) VALUES ('W-CLEAN','WH-CLEAN','Test','cleanroom','KEEPER')");
    database.exec("INSERT INTO inventory_items (id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES ('I-A','W-CLEAN','Part A','عدد',100,'LOT-A'),('I-B','W-CLEAN','Part B','عدد',50,'LOT-B')");
    database.exec("INSERT INTO warehouses (id,code,name,warehouse_type) VALUES ('W-ASSEMBLY','WH-ASSEMBLY','Assembly','assembly')");
    const handler = await route("cleanroom-material-requests");
    const request = { action:'create', neededDate:'1405/06/15', lines:[{inventoryItemId:'I-A'},{inventoryItemId:'I-B'}] };
    const created = await post(handler, request);
    assert.equal(created.status,200,await created.clone().text());
    const saved = (await created.json()).requests[0];
    assert.ok(saved.lines.every(line => line.requestedQty === 0));
    assert.equal(database.prepare('SELECT COUNT(*) n FROM stock_reservations').get().n,0);
    assert.equal(database.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
    assert.equal((await post(handler,{...request,lines:[{inventoryItemId:'I-A',requestedQty:10}]})).status,400);
    const a=saved.lines.find(line=>line.itemName==='Part A'), b=saved.lines.find(line=>line.itemName==='Part B');
    const delivery={action:'deliver',requestId:saved.id,deliveryDate:'1405/06/15',fulfillments:[{lineId:a.id,inventoryItemId:'I-A',quantity:7}]};
    assert.equal((await post(handler,delivery)).status,403);
    user.roleTitle='سرپرست انبارها';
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
  } finally { user.roleTitle=oldRole; beforeCleanroomBatch=null; database.close(); }
});


test("unquantified BOM request consumption uses BOM per-product quantity rather than zero requested quantity", async () => {
  await setup();
  try {
    database.exec("INSERT INTO warehouses (id,code,name,warehouse_type) VALUES ('W-CLEAN','WH-CLEAN','Test','cleanroom')");
    database.exec("INSERT INTO personnel (id,personnel_no,full_name) VALUES ('PER','TEST','Test')");
    database.exec("UPDATE bom_lines SET quantity='2' WHERE id='L-3'");
    database.exec(`INSERT INTO production_orders
      (id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name)
      VALUES ('ORDER','WO','PLAN','PLAN','هموکلیپس Large','B-CLIP',1,'1405/06/15',100,'Test','TEST','Test')`);
    const requestHandler=await route('cleanroom-material-requests');
    const created=await post(requestHandler,{action:'create',productionOrderId:'ORDER',neededDate:'1405/06/15',lines:[{bomLineId:'L-3'}]});
    assert.equal(created.status,200,await created.clone().text());
    const request=(await created.json()).requests[0];
    database.exec("INSERT INTO warehouses (id,code,name,warehouse_type) VALUES ('W-ASSEMBLY','WH-ASSEMBLY','Assembly','assembly')");
    database.exec("INSERT INTO inventory_items (id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES ('GLUE','W-CLEAN','چسب','عدد',30,'TEST-GLUE')");
    const oldRole=user.roleTitle;user.roleTitle='سرپرست انبارها';
    try {assert.equal((await post(requestHandler,{action:'deliver',requestId:request.id,deliveryDate:'1405/06/15',fulfillments:[{lineId:request.lines[0].id,inventoryItemId:'GLUE',quantity:20}]})).status,200);} finally {user.roleTitle=oldRole;}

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
    assert.equal(detail.counter,'FACTORY-125'); assert.equal(detail.productSize,'Large'); assert.equal(detail.productionConditions,'D050616001'); assert.equal(detail.exitDate,'1405/06/16'); assert.equal(detail.lotNumber,'TEST-OUT');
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
  await setup();
  try {
    database.exec("INSERT INTO warehouses (id,code,name,warehouse_type,keeper_user_id) VALUES ('WC','WH-CLEAN','Test','cleanroom','TEST-USER')");
    database.exec("INSERT INTO inventory_items (id,warehouse_id,item_name,unit,current_qty) VALUES ('TEST-I','WC','Test part','عدد',10)");
    const created=await post(await route('cleanroom-material-requests'),{action:'create',neededDate:'1405/06/15',lines:[{inventoryItemId:'TEST-I'}]});
    assert.equal(created.status,200);
    database.exec('DELETE FROM user_notifications');
    const handler=await route('notifications');
    executedSql=[];
    const first=await (await handler.GET(new Request('http://test.invalid'))).json();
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
  } finally {allowed=true;database.close();}
});

test("new Stapler QC operation persists counts without manufacturing inventory", async () => {
  await setup();
  try {
    const handler = await route("module-records");
    const body = {...payload(), requestKey:"qc-fire-record-01957", productName:"استپلر 60P",moduleName:"QC فایر", returnedCount:0,previousModuleReturnDetails:[],wasteRows:[]};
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
    database.exec("INSERT INTO warehouses (id,code,name,warehouse_type) VALUES ('WA','WH-ASSEMBLY','Assembly','assembly')");
    for (const [code,name] of [["WIP-STP-PUSHER","ربات پوشر"],["N4","منگنه استپلر سایز 4"],["N35","منگنه استپلر سایز 3.5"],["N3","منگنه استپلر سایز 3"]]) {
      database.prepare("INSERT INTO inventory_catalog (id,code,name,base_unit) VALUES (?,?,?,'عدد')").run(code,code,name);
      database.prepare("INSERT INTO inventory_items (id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES (?,'WA',?,?,'عدد',300)").run(code,code,name);
    }
    const handler=await route('module-records');
    const body={...payload(),productName:'استپلر 60P',moduleName:'ربات سوزن',totalCount:1,healthyCount:1,repairPendingCount:0,repairedCount:0,returnedCount:0,previousModuleReturnDetails:[],wasteRows:[]};
    assert.equal((await post(handler,{...body,requestKey:'needle-missing-type'})).status,400);
    assert.equal((await post(handler,{...body,requestKey:'test-needle-invalid-01958',needleType:'other'})).status,400);
    for(const needleType of ['fire','final']) {
      const response=await post(handler,{...body,needleType,requestKey:'test-needle-type-01958-'+needleType});
      assert.equal(response.status,201,await response.clone().text());
    }
    const data=await (await handler.GET(new Request('http://test.invalid'))).json();
    assert.deepEqual(data.records.map(row=>JSON.parse(row.operationDetails).needleType).sort(),['final','fire']);
  } finally {database.close();}
});
