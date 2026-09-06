import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";
import test from "node:test";

const root = new URL("../", import.meta.url);
const url = source => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
let database;
let allowed = true;
let beforeModuleBatch = null;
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
        bind(...values) { args = values; return this; },
        async all() { return { results: database.prepare(sql).all(...args) }; },
        async first() { return database.prepare(sql).get(...args) || null; },
        async run() { const result = database.prepare(sql).run(...args); return { success: true, meta: { changes: result.changes } }; },
      };
    },
    async batch(statements) {
      if (beforeModuleBatch && statements.some(statement => statement.sql.includes("INSERT INTO module_records"))) { const hook = beforeModuleBatch; beforeModuleBatch = null; hook(); }
      database.exec("BEGIN");
      try { const results = []; for (const statement of statements) results.push(await statement.run()); database.exec("COMMIT"); return results; }
      catch (error) { database.exec("ROLLBACK"); throw error; }
    },
  };
}
// Test-only DI for transpiled route modules. No production URLs or credentials.
globalThis.__erpRegression = { d1, user, permission() { if (!allowed) throw new Error("ROLE_PERMISSION_DENIED"); } };
const authUrl = url(`export const requireSessionUser = async () => globalThis.__erpRegression.user;
export const requireRolePermission = async () => globalThis.__erpRegression.permission();
export const hasRolePermission = async () => { try { globalThis.__erpRegression.permission(); return true; } catch { return false; } };
export const isProductionManager = () => false;`);
async function route(name) {
  let source = await readFile(new URL(`app/api/${name}/route.ts`, root), "utf8");
  source = source.replaceAll('"../../../db"', JSON.stringify(url("export const getD1 = () => globalThis.__erpRegression.d1();")))
    .replaceAll('"../../../db/auth"', JSON.stringify(authUrl))
    .replaceAll('"cloudflare:workers"', JSON.stringify(url("export const env = {};")))
    .replaceAll('"../../../db/audit"', JSON.stringify(url("export const writeAudit = async () => {};")))
    .replaceAll('"../../data/factory-source-data"', JSON.stringify(url(compile(await readFile(new URL("app/data/factory-source-data.ts", root), "utf8")))));
  source = source.replace(/"(\.\.\/\.\.\/lib\/[^"]+\.mjs)"/g, (_, rel) => JSON.stringify(new URL(rel, new URL(`app/api/${name}/route.ts`, root)).href));
  if (name === "qc-inspections") source = source.replace('import incomingSeedData from "./incoming-seeds.generated.json";', `const incomingSeedData = ${await readFile(new URL("app/api/qc-inspections/incoming-seeds.generated.json", root), "utf8")};`);
  return import(url(compile(source)));
}
async function setup() {
  database = new DatabaseSync(":memory:");
  allowed = true;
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
const post = (handler, payload) => handler.POST(new Request("http://test.invalid/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }));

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
    const request = { action: "create", productId: "P-CLIP", neededDate: "1405/06/14", lines: [{ bomLineId: "L-3", requestedQty: 2 }] };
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
      VALUES ('QC-TEST','TEST ONLY','in_process','*','*','production','Official Controlled Current',1,'P-CLIP','هموکلیپس')`).run();
    database.prepare(`INSERT INTO qc_template_items (id,template_id,sort_order,category,criterion,specification,result_type,is_required)
      VALUES ('QC-ITEM-TEST','QC-TEST',1,'test','TEST ONLY','TEST ONLY','pass_fail',1)`).run();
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
    assert.equal(read.inspections[0].productionDate, read.moduleSources[0].workDate);
    assert.equal(read.inspections[0].visits.length, 2);
    assert.equal(read.inspections[0].sampleSize, 2);
    const beforeCount = database.prepare("SELECT COUNT(*) as n FROM qc_inspections").get().n;
    assert.equal((await post(handler, { ...input, visits: [{ inspectionDate: "1405/06/15", inspectionTime: "25:00", sampleSize: 2 }] })).status, 400);
    assert.equal(database.prepare("SELECT COUNT(*) as n FROM qc_inspections").get().n, beforeCount);
    allowed = false;
    assert.equal((await handler.GET(new Request("http://test.invalid"))).status, 403);
    allowed = true;
    database.prepare("UPDATE qc_templates SET erp_ready = 0 WHERE id = 'QC-TEST'").run();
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
    const body = {...payload(), requestKey:"test-stapler-request-0001", productName:"استپلر 60P",moduleName:"ربات پوشر",totalCount:10,healthyCount:9,repairPendingCount:1,returnedCount:0,previousModuleReturnDetails:[],wasteRows:[]};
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
    assert.equal(database.prepare("SELECT current_qty q FROM inventory_items WHERE id='LEFT'").get().q,150);
    assert.equal(database.prepare("SELECT current_qty q FROM inventory_items WHERE warehouse_id='W-ASSEMBLY'").get().q,9);
    const outputLot = database.prepare("SELECT lot_number AS lot FROM inventory_items WHERE warehouse_id='W-ASSEMBLY'").get().lot;
    const traceHandler = await route("lot-traceability");
    const trace = await (await traceHandler.GET(new Request(`http://test.invalid?lot=${outputLot}`))).json();
    assert.equal(trace.trace.productName, "استپلر 60P");
    assert.equal(trace.trace.inputs.assemblyParts.length, 3);
    assert.equal(trace.trace.inputs.assemblyParts.reduce((sum, row) => sum + row.quantity, 0), 310);
    assert.ok(trace.trace.events.some(row => row.stage === "ثبت آمار ماژول"));
    const replay = await post(handler,body);
    assert.equal(replay.status,200,await replay.clone().text());
    assert.equal(database.prepare("SELECT count(*) n FROM module_records").get().n,1);
    assert.equal((await post(handler,{...body,totalCount:11,healthyCount:10})).status,409);
    beforeModuleBatch = () => database.prepare("UPDATE inventory_items SET current_qty=0 WHERE id='RIGHT'").run();
    const raced = await post(handler,{...body,requestKey:"test-stapler-request-0002"});
    assert.equal(raced.status,500);
    assert.equal(database.prepare("SELECT current_qty q FROM inventory_items WHERE id='LEFT'").get().q,150);
    assert.equal(database.prepare("SELECT count(*) n FROM module_records").get().n,1);
    assert.equal(database.prepare("SELECT count(*) n FROM inventory_items WHERE warehouse_id='W-ASSEMBLY'").get().n,1);
    assert.equal(database.prepare("SELECT count(*) n FROM module_inventory_guards").get().n,0);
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
      VALUES ('QC-FINAL','TEST ONLY FINAL','final','*','*','packaging','Official Controlled Current',1)`).run();
    database.prepare(`INSERT INTO qc_template_items (id,template_id,criterion,specification,result_type,is_required)
      VALUES ('QC-FINAL-ITEM','QC-FINAL','Test','Test','pass_fail',1)`).run();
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
