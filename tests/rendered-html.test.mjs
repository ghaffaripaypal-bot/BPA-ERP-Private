import {assertActionDialogIntegerField} from './helpers/action-dialog-assertions.mjs';
import {safeBomAmount} from '../app/lib/bom-amount.mjs';
import {qcReceiptAllowedSql} from '../app/lib/qc-receipt-policy.mjs';
import {assertBomRowActionLabels,assertBomNewLineWorkflow} from './helpers/bom-workspace-assertions.mjs';
import {readAppPageSource} from './helpers/app-page-source.mjs';
import {workspaceBinding} from './helpers/workspace-selection.mjs';
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(new Request("http://localhost/", { headers: { accept: "text/html" } }), {
    ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
  }, { waitUntil() {}, passThroughOnException() {} });
}

test("server-renders a neutral session gate before the secure BPA ERP login", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  assert.match(html, /<title>BPA ERP \| سامانه یکپارچه کارخانه<\/title>/i);
  assert.match(html, /در حال آماده‌سازی سامانه/);
  const page = await readAppPageSource();
  assert.match(page, /ورود امن کارکنان BPA/);
  assert.match(page, /نام کاربری، شماره موبایل یا ایمیل/);
  assert.match(page, /پنج تلاش ناموفق/);
  assert.doesNotMatch(html, /انتخاب کاربر|codex-preview|Your site is taking shape|react-loading-skeleton/i);
});

test("protects identity data and connects daily orders to production", async () => {
  const [page, auth, login, usersRoute, orderRoute, workflowRoute] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../db/auth.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/auth/login/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/users/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/production-orders/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/workflow-records/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(login, /identity\?: string/);
  assert.doesNotMatch(login, /userId\?: string/);
  assert.match(usersRoute, /requireSessionUser/);
  assert.match(usersRoute, /hasRolePermission\(user, "admin:users", "view"\)/);
  assert.match(auth, /PBKDF2/);
  assert.match(auth, /100_000/);
  assert.match(auth, /failed_login_count/);
  assert.match(auth, /\+15 minutes/);
  assert.match(page, /دستور تولید روزانه/);
  assert.match(page, /roleVisibleViews/);
  assert.match(orderRoute, /جمع دستورهای روزانه از تعداد برنامه ماهانه بیشتر می‌شود/);
  assert.match(orderRoute, /executors: executors\.results/);
  assert.match(orderRoute, /role_title LIKE '%سرپرست تولید%'/);
  assert.match(page, /productionExecutors/);
  assert.match(workflowRoute, /productionOrderId/);
  assert.match(workflowRoute, /دستور تولید، برنامه، محصول و BOM با یکدیگر تطابق ندارند/);
});

test("keeps monthly planning independent from BOM and Lot", async () => {
  const [page, planRoute] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/production-plans/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(page, /const activeProducts = products\.filter/);
  assert.match(page, /BOM و Lot در\s+گردش تولید و بسته‌بندی تعیین می‌شوند/);
  assert.doesNotMatch(page, /<label>Lot محصول<input value=\{line\.lotNumber\}/);
  assert.doesNotMatch(planRoute, /UPDATE production_plans SET[^;]*lot_number = ''/);
});

test("fails closed at PPC, MRP, and production-order boundaries without an active populated BOM", async () => {
  const [orderRoute, planRoute, orderView, materialView, shared] = await Promise.all([
    readFile(new URL("../app/api/production-orders/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/production-plans/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/workspaces/ProductionOrdersView.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/workspaces/MaterialNeedsView.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/workspaces/WorkspacePrivate.tsx", import.meta.url), "utf8"),
  ]);
  // Explicit factory-approved available revisions remain selectable; empty or foreign BOMs do not.
  assert.match(orderRoute, /r\.id = \? AND r\.status IN \('active','available'\)/);
  assert.ok((orderRoute.match(/EXISTS \(SELECT 1 FROM bom_lines l WHERE l\.bom_revision_id = r\.id\)/g) || []).length >= 2, "read and atomic insert must both require real BOM rows");
  assert.match(orderRoute, /!revision \|\| !sameProduct/);
  assert.match(orderRoute, /targetHref: "\?view=bom"/);
  assert.match(orderView, /lines\.some/);
  assert.match(shared, /plan\.bomRevisionId \? item\.id === plan\.bomRevisionId : item\.status === "active"/);
  assert.match(materialView, /missingBomIssues/);
  assert.match(materialView, /disabled=\{needs\.issues\.length > 0\}/);
  assert.match(materialView, /href="\?view=bom"/);
  assert.match(planRoute, /payload\.action === "create-batch"/);
  assert.doesNotMatch(planRoute, /targetHref: "\?view=bom"/);
});

test("manages menu permissions by role and keeps product deletion recoverable", async () => {
  const [page, auth, rolesRoute, catalogRoute, migration] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../db/auth.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/admin/roles/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/catalog/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0030_curvy_jack_flag.sql", import.meta.url), "utf8"),
  ]);
  assert.match(page, /تعریف نقش و سطح دسترسی/);
  assert.match(page, /تعریف نقش و دسترسی/);
  assert.match(page, /مدیریت کاربران/);
  assert.match(page, /admin-section-tabs/);
  assert.match(page, /ثبت نقش/);
  assert.match(page, /DetailedAccessEditor/);
  const editor=await readFile(new URL('../app/components/DetailedAccessEditor.tsx',import.meta.url),'utf8');
  assert.match(editor,/جست‌وجوی بخش/);assert.match(editor,/بازگشت به پیش‌فرض/);assert.match(editor,/access-editor-group/);
  assert.doesNotMatch(page, /className="permission-group-head"[\s\S]{0,160}role="button"/);
  assert.doesNotMatch(page, /className="permission-group-actions"/);
  assert.match(page, /افزودن محصول/);
  assert.match(auth, /saveRoleAccess/);
  const permissionsForRoleSource = auth.match(/export async function permissionsForRole[\s\S]*?(?=\nexport async function hasRolePermission)/)?.[0] ?? "";
  assert.match(permissionsForRoleSource, /const d1 = getRuntimeD1\(\)/);
  assert.match(permissionsForRoleSource, /SELECT[\s\S]*FROM role_permissions WHERE role_title = \?/);
  assert.doesNotMatch(permissionsForRoleSource, /ensureAuthSchema|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|\.run\(|\.batch\(/);
  assert.match(auth, /roles: roles\.map/);
  assert.match(rolesRoute, /listRoleAccess/);
  assert.match(catalogRoute, /deactivate-product/);
  assert.match(catalogRoute, /restore-product/);
  assert.match(migration, /CREATE TABLE `role_permissions`/);
});

test("enforces role actions and links injection, QC, module, packaging, and lot trace data", async () => {
  const [page, auth, injection, workflow, qc, moduleRoute, packaging, trace, migration] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../db/auth.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/injection-material-requests/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/workflow-records/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/qc-inspections/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/module-records/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/packaging-batches/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/lot-traceability/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0031_stormy_sauron.sql", import.meta.url), "utf8"),
  ]);
  assert.match(auth, /requireRolePermission/);
  assert.match(injection, /return-remainder/);
  assert.match(workflow, /injection_material_request_id/);
  assert.match(page, /درخواست روزانه مواد تزریق/);
  assert.match(qc, /method_tool/);
  assert.match(qc, /check_frequency/);
  assert.match(await readFile(new URL("../db/qc-seeds.ts", import.meta.url), "utf8"), /QCT-STAPLER-FINAL/);
  assert.doesNotMatch(qc, /import.*qc-seeds/);
  assert.match(moduleRoute, /repair_pending_count/);
  assert.match(packaging, /discrepancy_qty/);
  assert.match(trace, /qc_inspections/);
  assert.match(migration, /CREATE TABLE `injection_material_requests`/);
});

test("connects cleanroom part requests to BOM, inventory, audit history, and notifications", async () => {
  const [page, route, schema, migration] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/cleanroom-material-requests/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0022_chunky_freak.sql", import.meta.url), "utf8"),
  ]);
  assert.match(page, /درخواست قطعات از انبار کلین‌روم/);
  assert.match(page, /قلم موجودی کلین‌روم/);
  assert.match(route, /production_orders/);
  assert.match(route, /bom_lines/);
  assert.match(route, /cleanroomBomQuantity\(line\.source, bomById\.has\(line\.source\.id\)\)/);
  assert.match(route, /safeBomAmount\(source,/);
  assert.match(route, /invalidBomLine/);
  assert.doesNotMatch(route, /positiveNumber\(line\.source\.quantity\)/);
  assert.match(route, /current_qty = current_qty -/);
  assert.match(route, /partially_delivered/);
  assert.match(route, /cleanroom_material_request_history/);
  assert.match(route, /user_notifications/);
  assert.match(schema, /cleanroomMaterialRequestLines/);
  assert.match(migration, /CREATE TABLE `cleanroom_material_requests`/);
});

test("tracks assembly consumption and keeps packaging behind QC", async () => {
  const [page, workflowRoute, cleanroomRoute, migration] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/workflow-records/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/cleanroom-material-requests/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0023_typical_kid_colt.sql", import.meta.url), "utf8"),
  ]);
  assert.match(page, /درخواست قطعات کلین‌روم/);
  assert.match(page, /cleanroomRequestId: ""/); // New output form has no implicit material consumption.
  assert.match(workflowRoute, /assembly_consumptions/);
  assert.match(workflowRoute, /مانده قابل مصرف/);
  assert.match(workflowRoute, /status = 'closed'/);
  assert.match(workflowRoute, /INSERT INTO quality_releases/);
  assert.match(cleanroomRoute, /consumedQty/);
  assert.match(migration, /CREATE TABLE `assembly_consumptions`/);
  assert.match(migration, /ADD `cleanroom_request_id`/);
});

test("tracks packaging BOM consumption through final QC and finished-goods receipt", async () => {
  const [page, packagingRoute, qualityRoute, schema, migration] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/packaging-batches/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/quality-releases/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0024_fuzzy_the_enforcers.sql", import.meta.url), "utf8"),
  ]);
  assert.match(page, /ثبت بسته‌بندی محصول/);
  assert.match(page, /قلم واقعی انبار بسته‌بندی/);
  assert.match(packagingRoute, /q\.source_type = 'production' AND q\.status = 'received'/);
  assert.match(packagingRoute, /requiredPackagingLines/);
  assert.match(packagingRoute, /current_qty = current_qty -/);
  assert.match(packagingRoute, /INSERT INTO packaging_consumptions/);
  assert.match(packagingRoute, /'packaging'/);
  assert.match(packagingRoute, /WH-FIN/);
  assert.match(qualityRoute, /packaging/);
  assert.match(schema, /packagingBatches/);
  assert.match(migration, /CREATE TABLE `packaging_batches`/);
  assert.match(migration, /CREATE TABLE `packaging_consumptions`/);
});

test("closes the factory workflow with finished-goods dispatch to sterilization", async () => {
  const [page, route, schema, migration] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/sterile-dispatches/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0025_common_dreaming_celestial.sql", import.meta.url), "utf8"),
  ]);
  assert.match(page, /خروج محصول نهایی برای استریل/);
  // Documentary tracking now stays with the dispatch case. Its actual UI,
  // closure rules and lack of return-stock movements are covered by the
  // sterile-case browser and release-foundations behavior tests.
  // Current warehouse selection and scoping are exercised at the API boundary
  // in release-foundations, including an inactive legacy warehouse.
  assert.match(route, /موجودی Lot انتخاب‌شده/);
  assert.match(route, /current_qty = current_qty -/);
  assert.match(route, /'dispatched_closed'/);
  assert.match(route, /خروج از کارخانه برای استریل/);
  assert.match(schema, /sterileDispatches/);
  assert.match(migration, /CREATE TABLE `sterile_dispatches`/);
});

test("traces a finished-product Lot back through QC, assembly, injection, and materials", async () => {
  const [page, route] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/lot-traceability/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(page, /ردیابی یکپارچه Lot/);
  assert.match(page, /خروجی Excel/);
  assert.match(page, /مواد و قطعات مصرف‌شده/);
  assert.match(route, /source_lot = \? OR final_lot = \?/);
  assert.match(route, /assembly_consumptions/);
  assert.match(route, /packaging_consumptions/);
  assert.match(route, /componentReleases/);
  assert.match(route, /injectionWorkflows/);
  assert.match(route, /WH-FIN/);
  assert.match(route, /sterile_dispatches/);
});

test("preserves product-specific QC templates while receipt is independent of QC approval", async () => {
  const [page, qcRoute, qualityRoute, schema, migration, incomingSeedFile] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/qc-inspections/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/quality-releases/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0026_windy_nebula.sql", import.meta.url), "utf8"),
    readFile(new URL("../app/api/qc-inspections/incoming-seeds.generated.json", import.meta.url), "utf8"),
  ]);
  const incomingSeeds = JSON.parse(incomingSeedFile);
  const seeds = await readFile(new URL("../db/qc-seeds.ts", import.meta.url), "utf8");
  assert.match(page, /کنترل کیفیت تخصصی/);
  assert.match(page, /چاپ \/ ذخیره PDF/);
  assert.match(page, /پایان کنترل این بچ و تعیین تکلیف انبار/);
  assert.match(page, /finalizeRelease/);
  assert.match(seeds, /QCT-TROCAR-FINAL-10/);
  assert.match(seeds, /QCT-TROCAR-FINAL-12/);
  assert.match(seeds, /QCT-FR-QC-02-TROCAR/);
  assert.match(seeds, /هر ساعت \/ نمونه ۱۰ عددی/);
  assert.match(qcRoute, /finalized_release/);
  assert.match(qcRoute, /incomingItems/);
  assert.match(qcRoute, /source_machine/);
  assert.match(qcRoute, /part_name/);
  assert.match(qcRoute, /trace_reference/);
  assert.match(page, /کد ردیابی \/ مرجع/);
  assert.match(page, /تعمیری اصلاح‌شده داخل تعداد سالم است/);
  assert.match(page, /مرجوعی ماژول قبل به تفکیک قطعه/);
  assert.doesNotMatch(page, /ضایعات فقط در جزئیات قطعات ثبت می‌شود/);
  assert.ok(incomingSeeds.length >= 80);
  assert.ok(incomingSeeds.reduce((sum, template) => sum + template.items.length, 0) >= 350);
  assert.match(qcRoute, /min_value as minValue/);
  assert.match(qcRoute, /UPDATE quality_releases SET status/);
  assert.match(qualityRoute, /QC مانع عملیات نیست/);
  assert.match(qualityRoute, /physicalReceiptLineageAvailableSql/);
  assert.match(schema, /qcInspectionResults/);
  assert.match(migration, /CREATE TABLE `qc_inspections`/);
});

test("keeps incomplete product families in the master catalog without inventing BOM lines", async () => {
  const catalog = await readFile(new URL("../app/api/catalog/route.ts", import.meta.url), "utf8");
  assert.match(catalog, /HMC-M/);
  assert.match(catalog, /HMC-L/);
  assert.match(catalog, /HMC-XL/);
  assert.match(catalog, /STP-60P/);
  assert.match(catalog, /pendingMasterProducts/);
  assert.match(catalog, /'needs_source'/);
});

test("routes failed QC through NCR, rework, reinspection, and warehouse disposal", async () => {
  const [page, qcRoute, ncrRoute, qualityRoute, schema, migration] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/qc-inspections/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/nonconformities/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/quality-releases/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0027_marvelous_sabretooth.sql", import.meta.url), "utf8"),
  ]);
  assert.match(page, /عدم انطباق، اصلاح و ضایعات/);
  assert.match(page, /ارجاع برای اصلاح/);
  assert.match(qcRoute, /awaiting_disposition/);
  assert.match(qcRoute, /reinspection/);
  assert.match(ncrRoute, /complete-rework/);
  assert.match(ncrRoute, /WH-SCRAP/);
  assert.match(ncrRoute, /WH-MILL/);
  assert.match(ncrRoute, /awaiting_warehouse/);
  assert.match(qualityRoute, /closed_disposed/);
  assert.match(schema, /qualityNonconformityHistory/);
  assert.match(migration, /CREATE TABLE `quality_nonconformities`/);
});

test("closes production months only after reconciliation blockers are cleared", async () => {
  const [page, route, schema, migration] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/monthly-closing/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0028_clumsy_valkyrie.sql", import.meta.url), "utf8"),
  ]);
  assert.match(page, /MonthlyClosingView/);
  assert.match(page, /monthly-closing/);
  assert.match(route, /readyToClose/);
  assert.match(route, /pendingReceipt/);
  assert.doesNotMatch(route, /report\.blockers\.(pendingQc|openNcr)/);
  assert.match(route, /openCleanroom/);
  assert.match(route, /snapshot_json/);
  assert.match(route, /varianceNotes/);
  assert.match(route, /reopen/);
  assert.doesNotMatch(route, /UPDATE production_plans SET status = '(closed|active)'/);
  assert.match(route, /MONTH_CLOSE_CONFLICT/);
  assert.match(schema, /monthlyClosingHistory/);
  assert.match(migration, /CREATE TABLE `monthly_closings`/);
});

test("reconciles physical inventory through counted, approved, and audited adjustments", async () => {
  const [page, route, schema, migration] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/inventory-counts/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0029_overrated_darwin.sql", import.meta.url), "utf8"),
  ]);
  assert.match(page, /شمارش فیزیکی، تأیید مغایرت و اصلاح کنترل‌شده/);
  assert.match(page, /برای موجودی صفر نیز عدد ۰ وارد کنید/);
  assert.match(page, /count_adjustment_in/);
  assert.match(route, /status IN \('draft','returned','submitted'\)/);
  assert.match(route, /همه ردیف‌ها باید شمارش شده باشند/);
  assert.match(route, /count_adjustment_out/);
  assert.match(route, /UPDATE inventory_items SET current_qty = \?/);
  assert.match(route, /پس از ایجاد فرم برای/);
  assert.match(route, /baseline_refreshed/);
  assert.match(route, /inventory_count_history/);
  assert.match(route, /انبارگردانی در انتظار تأیید/);
  assert.match(schema, /inventoryCountLines/);
  assert.match(migration, /CREATE TABLE `inventory_counts`/);
});

test("compares actual assembly and packaging consumption with the selected BOM", async () => {
  const [page, route] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/consumption-variance/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(page, /مصرف استاندارد BOM در برابر مصرف ثبت‌شده/);
  assert.match(page, /مصرف مربوط به ضایعات\s+به‌صورت اضافه‌مصرف دیده خواهد شد/);
  assert.match(page, /انحراف مصرف از BOM/);
  assert.match(route, /assembly_consumptions/);
  assert.match(route, /packaging_consumptions/);
  // Order and revision isolation are exercised through the real variance API.
  assert.match(route, /accepted_count \+ repaired_count/);
  assert.match(route, /actualQty - standardQty/);
  assert.match(route, /no_basis/);
  assert.match(route, /مصرف تزریق به دستور مونتاژ متصل نیست/);
});

test("keeps the sidebar two-level and separates procurement from master definitions", async () => {
  const [page, css, catalog, auth] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../app/api/catalog/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/auth.ts", import.meta.url), "utf8"),
  ]);
  for (const label of ["انبار", "خرید و تدارکات", "تعاریف پایه", "پرونده تولید", "محصولات و BOM", "عملکرد پرسنل"]) assert.match(page, new RegExp(label));
  assert.match(page, /ManagementReportsView/);
  assert.match(page, /initialMovementType/);
  assert.doesNotMatch(page, /navSectionByView/);
  assert.doesNotMatch(page, /workspaceChildren/);
  assert.match(css, /dossier-stages/);
  assert.match(catalog, /countProductReferences/);
  assert.match(catalog, /action === "delete-product"/);
  assert.match(auth, /production-dossier/);
});

test("organizes the ERP and protects QC, inventory masters, audit history, and go-live reset", async () => {
  const [page, qc, warehouses, cleanroom, catalog, audit, maintenance, schema, migration, auditReport, sharedWorkspaces, privateWorkspaces, managementReports] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/qc-inspections/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/warehouses/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/cleanroom-material-requests/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/catalog/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/audit-log/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/admin/system-maintenance/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0034_inventory_catalog_audit_maintenance.sql", import.meta.url), "utf8"),
    readFile(new URL("../app/components/AuditReport.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/workspaces/WorkspaceShared.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/workspaces/WorkspacePrivate.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/workspaces/ManagementReportsView.tsx", import.meta.url), "utf8"),
  ]);
  for (const group of ["داشبورد", "گفت‌وگو", "تولید", "کنترل کیفیت", "انبار", "خرید و تدارکات", "تعاریف پایه", "گزارش‌ها", "تنظیمات"]) assert.match(page, new RegExp(group));
  assert.match(qc, /update-template/); assert.match(qc, /set-template-active/); assert.match(qc, /delete-template-item/); assert.match(qc, /handleQcDefinition/);
  const definitions = await readFile(new URL("../db/qc-definitions.ts", import.meta.url), "utf8");
  assert.match(definitions, /locked\(before\)/);
  assert.match(page, /شناسنامه مرکزی کالا/); assert.match(page, /رزروشده/); assert.match(warehouses, /inventory_catalog/); assert.match(warehouses, /stock_reservations/);
  assert.doesNotMatch(cleanroom, /INSERT INTO stock_reservations/); assert.match(cleanroom, /fulfilled_qty/);
  assert.match(catalog, /سابقه عملیاتی دارد و قابل حذف دائمی نیست/); assert.match(catalog, /در گردش تولید استفاده شده و قابل حذف نیست/);
  assert.match(audit, /audit_events/); assert.match(auditReport, /<h2>تاریخچه ممیزی سراسری<\/h2>/);
  assert.match(sharedWorkspaces, /import\s*\{\s*createPublicCodeComponent\s*\}\s*from\s*['"]\.\.\/\.\.\/lib\/public-code-component['"]/);
  assert.match(sharedWorkspaces, /export\s+const\s+DeferredAuditReport\s*=\s*createPublicCodeComponent\(\s*\(\)\s*=>\s*import\(['"]\.\.\/AuditReport['"]\)\.then\(\s*module\s*=>\s*\(\s*\{\s*default:\s*module\.AuditReport\s*\}\s*\)\s*\)\s*\)/);
  assert.match(privateWorkspaces, /export\s*\{\s*DeferredAuditReport\s+as\s+AuditReport\s*\}\s*from\s*['"]\.\/WorkspaceShared['"]/);
  assert.match(managementReports, /import\s*\{[^}]*\bAuditReport\b[^}]*\}\s*from\s*['"]\.\/WorkspacePrivate['"]/);
  assert.match(managementReports, /tab\s*===\s*'audit'\s*&&\s*<AuditReport\s+from=\{fromDate\}\s+to=\{toDate\}\s+displayClock=\{displayClock\}\s*\/>/);
  assert.match(page, /tab\s*===\s*'audit'\s*&&\s*<AuditReport\s+from=\{fromDate\}\s+to=\{toDate\}\s+displayClock=\{displayClock\}\s*\/>/);
  assert.match(maintenance, /شروع واقعی BPA/); assert.match(maintenance, /maintenance_reset_tokens/); assert.match(page, /پاک‌سازی اطلاعات عملیاتی و خام‌کردن فرم‌ها/); assert.match(page, /دانلود نسخه ایمنی/);
  assert.match(schema, /inventoryCatalog/); assert.match(schema, /stockReservations/); assert.match(schema, /auditEvents/); assert.match(schema, /maintenanceResetTokens/);
  assert.match(migration, /CREATE TABLE `inventory_catalog`/); assert.match(migration, /CREATE TABLE `audit_events`/);
});

test("adds durable personal chat, groups, channels, and controlled backup restore", async () => {
  const [page, chatUi, chat, backups, backupEngine, productionWorker, wranglerConfig, auth, schema, migration] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/sections/chat-view.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/chat/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/admin/backups/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/backups.ts", import.meta.url), "utf8"),
    readFile(new URL("../worker/production.ts", import.meta.url), "utf8"),
    readFile(new URL("../wrangler.production.jsonc", import.meta.url), "utf8"),
    readFile(new URL("../db/auth.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0035_chat_backup_restore.sql", import.meta.url), "utf8"),
  ]);
  assert.match(page, /گفت‌وگوی سازمانی/); assert.match(page, /پشتیبان‌گیری و بازیابی/);
  for (const label of ["چت شخصی", "گروه‌ها", "کانال‌ها"]) assert.match(chatUi, new RegExp(label));
  assert.match(chatUi, /chat-direct-results/); assert.match(chatUi, /نام یا سمت همکار/);
  assert.doesNotMatch(chatUi, /انتخاب همکار<select/); assert.match(chat, /schemaReady/);
  assert.match(chat, /create-direct/); assert.match(chat, /create-space/); assert.match(chat, /edit-message/); assert.match(chat, /delete-message/);
  assert.match(chat, /conversation_members/); assert.match(chat, /target_view[\s\S]*?chat/);
  assert.match(backups, /bpa-backup-v1/); assert.match(backups, /بازیابی BPA/); assert.match(backupEngine, /protectedTables/);
  assert.match(backupEngine, /backups\/daily\//); assert.match(backupEngine, /retainLatestDailyBackups/); assert.match(backupEngine, /slice\(Math\.max\(1, keep\)\)/); assert.match(backupEngine, /d1\.batch/);
  assert.match(page, /در حال به‌روزرسانی/); assert.match(page, /refresh=\$\{Date\.now\(\)\}/);
  assert.match(productionWorker, /scheduled/); assert.match(productionWorker, /runDailyBackup/); assert.match(wranglerConfig, /"0 21 \* \* \*"/);
  assert.match(auth, /"chat"/); assert.match(auth, /"backup"/);
  assert.match(schema, /conversationMessages/); assert.match(schema, /maintenanceBackupHistory/);
  assert.match(migration, /CREATE TABLE `conversations`/); assert.match(migration, /CREATE TABLE `maintenance_backup_history`/);
});

test("retains seven total backups, reads real snapshot counts, and keeps access rules authoritative", async () => {
  const [page, css, auth, backups, backupEngine, catalog, masterDefinitions] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../db/auth.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/admin/backups/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/backups.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/catalog/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/master-definitions/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(backupEngine, /listStoredBackups/);
  assert.match(backupEngine, /backups\/daily\//);
  assert.match(backupEngine, /backups\/manual\//);
  assert.match(backupEngine, /retainLatestBackups/);
  assert.match(backupEngine, /tableCount: String\(snapshot\.tables\.length\)/);
  assert.match(backupEngine, /recordCount: String\(recordCount\)/);
  assert.doesNotMatch(backups, /JSON\.parse\(await stored\.text\(\)\)/);
  assert.match(backups, /storedBackupHistory/);
  assert.doesNotMatch(backups, /schemaVersion: 0,[\s\S]*tableCount: 0,[\s\S]*recordCount: 0/);
  assert.match(auth, /"master-definitions"/);
  assert.doesNotMatch(auth, /if \(isSystemOwner\(user\)\) return true/);
  assert.match(auth, /return permissionAllows/);
  assert.doesNotMatch(auth, /if \(isProductionManager\(user\)\) return true/);
  assert.doesNotMatch(auth, /isYazdanOrAzizi/);
  assert.match(page, /function GlobalSelectSearch/);
  assert.match(page, /جست‌وجوی عنوان، کد یا گروه/);
  assert.match(css, /select-search-dialog/);
  assert.match(page, /توضیحات نسخه/);
  assert.match(page, /۱۰، ۲۰، ۳۰… فاصله‌گذاری عمدی است/);
  assert.match(page, /مسئول پیگیری/);
  assert.match(catalog, /requireRolePermission\(user, "bom"/);
  assert.match(masterDefinitions, /hasRolePermission\(user, "master-definitions"/);
  assert.doesNotMatch(page, /event\.currentTarget\.reset\(\)/);
  assert.match(page, /const formElement = event\.currentTarget;[\s\S]{0,1200}formElement\.reset\(\)/);
});

test("adds PPC planning control and lets the planner revise active plans with audit history", async () => {
  const [page, auth, plans, masterDefinitions] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../db/auth.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/production-plans/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/master-definitions/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(page, /مرکز برنامه‌ریزی PPC/);
  assert.match(page, /نیاز مواد MRP/);
  assert.match(page, /ویرایش با سابقه/);
  assert.match(masterDefinitions, /\["department", "PPC", "برنامه‌ریزی", 80\]/);
  assert.match(auth, /isProductionPlanner/);
  assert.match(plans, /action === "update"/);
  assert.match(plans, /update_plan/);
  assert.match(plans, /writeAudit/);
  assert.match(plans, /monthlyPlanCode/);
  assert.match(plans, /nextBatchCode/);
  assert.match(plans, /AP0506-2/);
  assert.match(plans, /AP\$\{year\.slice\(-2\)\}/);
  assert.match(plans, /"شهریور": "06"/);
  assert.match(page, /آرشیو برنامه‌های بسته‌شده/);
  assert.match(page, /canCreatePlan/);
  assert.match(page, /if \(!permission\) return false/);
  assert.match(page, /برنامه بدون BOM فعال/);
  assert.match(page, /ProductionSupplyPanel/);
  assert.match(await readFile(new URL('../app/components/ProductionSupplyPanel.tsx',import.meta.url),'utf8'), /نسخهٔ BOM ابلاغ‌شده/);
  assert.match(page, /خردکردن و ابلاغ تولید/);
  assert.match(page, /const checked = safeBomAmount\(\{\.\.\.line,productName:plan\.productName\}, catalogItems\)/);
  assert.match(page, /if \(!checked\.valid\)/);
  assert.equal(safeBomAmount({quantity:"۱/۱۴",unit:"عدد"}).amount, 1/14);
  assert.equal(safeBomAmount({quantity:"2 گرم",unit:"عدد"}).valid, false);
  assert.equal(safeBomAmount({quantity:"1/",unit:"عدد"}).valid, false);
});

test("adds personnel shifts payroll and preserves the digitized incoming QC catalog", async () => {
  const [page, payroll, schema, migration, profileMigration, incomingSeeds] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/payroll/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0037_personnel_shifts_payroll.sql", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0039_personnel_payroll_profile.sql", import.meta.url), "utf8"),
    readFile(new URL("../app/api/qc-inspections/incoming-seeds.generated.json", import.meta.url), "utf8"),
  ]);
  for (const label of ["حقوق و دستمزد", "فهرست پرسنل", "تعریف شیفت", "هزینه ناهار", "جریمه انضباطی", "پاداش عملکرد", "چندمین مساعده سال", "هزینه سرویس راننده"]) assert.match(page, new RegExp(label));
  assert.match(payroll, /save-personnel/); assert.match(payroll, /save-shift/); assert.match(payroll, /save-payroll/); assert.match(payroll, /netPay/);
  for (const field of ["employment_start_date", "marital_status", "children_count", "insurance_history", "bank_name", "card_no", "iban", "account_holder_name"]) assert.match(payroll, new RegExp(field));
  assert.match(payroll, /leave_type = 'daily'/); assert.match(payroll, /leave_type = 'hourly'/); assert.match(page, /کارکرد ثبت‌شده/);
  assert.match(schema, /payrollEntries/); assert.match(schema, /workShifts/); assert.match(migration, /CREATE TABLE `payroll_entries`/);
  assert.match(profileMigration, /ALTER TABLE `personnel` ADD `iban`/);
  const seeds = JSON.parse(incomingSeeds); assert.equal(seeds.length, 84); assert.ok(seeds.some((seed) => seed.productPattern === "کانولا سایز 10"));
});

test("supports monthly payroll imports, reconciliation, ranged leave and independent advances", async () => {
  const [page, payroll, schema, migration, css] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/payroll/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0042_payroll_import_leave_advances.sql", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  for (const action of ["import-payroll", "import-attendance", "save-advance", "set-advance-status", "save-leave"]) assert.match(payroll, new RegExp(action));
  for (const field of ["reported_leave_days", "reported_leave_minutes", "total_leave_used_text", "performance_fine", "covered_dates", "duration_days"]) assert.match(payroll, new RegExp(field));
  for (const label of ["ورود و مغایرت‌گیری", "فایل حقوق ماه", "فایل دستگاه اثر انگشت", "دفتر مساعده‌ها", "تا تاریخ", "روز پیوسته"]) assert.match(page, new RegExp(label));
  assert.match(page, /اطلاعات ثابت پرونده/);
  assert.match(page, /localizedNumber/);
  assert.match(page, /reportedLeaveMinutes/);
  assert.match(page, /attendance-only/);
  assert.match(page, /مغایرت گیری/);
  assert.match(schema, /payrollAdvances/);
  assert.match(schema, /payrollImportBatches/);
  assert.match(schema, /personnelLeaves/);
  assert.match(migration, /CREATE TABLE `payroll_advances`/);
  assert.match(migration, /CREATE TABLE `payroll_import_batches`/);
  assert.match(css, /payroll-import-grid/);
  assert.match(css, /reconciliation-status/);
  assert.match(css, /payroll-attendance-note/);
});

test("routes purchase workflow notifications through the approved IPPanel patterns", async () => {
  const [sms, purchase, page, wrangler, relay] = await Promise.all([
    readFile(new URL("../db/sms.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/purchase-requests/route.ts", import.meta.url), "utf8"),
    readAppPageSource(),
    readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"),
    readFile(new URL("../deployment/iran-sms-relay/index.php", import.meta.url), "utf8"),
  ]);
  assert.match(sms, /k51vi7wwib03if6/); assert.match(sms, /28a32lbyedw5aba/); assert.match(sms, /sending_type: "pattern"/);
  assert.match(sms, /https:\/\/edge\.ippanel\.com\/v1\/api\/send/); assert.match(sms, /const params = \{ code: message \}/); assert.match(wrangler, /IP_PANEL_PURCHASE_MANAGER_PATTERN/); assert.match(wrangler, /IP_PANEL_PURCHASE_BUYER_PATTERN/);
  assert.match(sms, /ippanel_edge_retry/); assert.match(sms, /ippanel_api2/); assert.match(sms, /\[502, 503, 504\]/);
  assert.match(sms, /sendWorkflowThroughIranRelay/); assert.match(sms, /code: patternValue, event, patternCode, params/);
  assert.match(sms, /if \(patternCode\) \{[\s\S]*settings\.SMS_RELAY_URL && settings\.SMS_RELAY_SECRET[\s\S]*return sendWorkflowThroughIranRelay/);
  assert.match(sms, /return sendIpPanelPattern\(settings, mobile, patternValue \|\| message, patternCode, patternParameters, relayDelivery === "browser"\)/);
  assert.match(sms, /relayRequest = \{ url: settings\.SMS_RELAY_URL, body, timestamp, signature \}/);
  assert.match(relay, /purchase_created/); assert.match(relay, /purchase_approved/); assert.match(relay, /\$providedParams/); assert.match(relay, /'params' => \$params/);
  assert.match(relay, /\$allowedOrigins = \['https:\/\/kavkanabadi\.site', 'https:\/\/erp\.evotecmed\.com'\]/);
  assert.match(relay, /in_array\(\$origin, \$allowedOrigins, true\)/);
  assert.match(relay, /ORIGIN_NOT_ALLOWED/); assert.match(relay, /REQUEST_METHOD'\] === 'OPTIONS'/);
  assert.match(relay, /hash_equals\(\$expected, \$signature\)/);
  assert.doesNotMatch(relay, /Access-Control-Allow-Origin: \*|Access-Control-Allow-Credentials/);
  assert.match(purchase, /test-manager-sms/); assert.match(purchase, /test-buyer-sms/);
  assert.match(purchase, /purchaseSmsParameters/); assert.match(purchase, /requester: actorName/);
  assert.match(page, /deliverSignedSmsRelay/); assert.match(page, /X-BPA-Signature/);
  assert.match(page, /تست پیامک مدیر/); assert.match(page, /تست پیامک سقاییان/);
});

test("keeps purchase actions role-controlled and separates buyer and warehouse archives", async () => {
  const [auth, purchase, page] = await Promise.all([
    readFile(new URL("../db/auth.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/purchase-requests/route.ts", import.meta.url), "utf8"),
    readAppPageSource(),
  ]);
  assert.doesNotMatch(auth, /viewId === "purchase" && \(action === "view" \|\| action === "record"\)/);
  assert.doesNotMatch(auth, /if \(isSystemOwner\(user\)\) return true/);
  assert.match(auth, /return permissionAllows/);
  // JK4: purchase stages are assigned through explicit stage grants, never account ids.
  assert.match(auth, /export function isPurchaser[\s\S]*purchaseStageAssigned\(user,'buy'\)[\s\S]*export function isPurchaseWarehouseReceiver[\s\S]*purchaseStageAssigned\(user,'receive'\)/);
  assert.doesNotMatch(auth, /usr-saghian|usr-ghavamzadeh/);
  // JK4: receipt actions are gated by the receive stage grant (purchaseActionStage -> canRunPurchaseStage), not a fixed receiver account.
  assert.match(purchase, /const stage=purchaseActionStage\(action\);\s*if\(stage&&!await canRunPurchaseStage\(user,stage\)/);
  assert.doesNotMatch(purchase, /ویرایش درخواست خرید فقط برای مدیر تولید فعال است/);
  assert.doesNotMatch(purchase, /تأیید یا رد خرید فقط برای مدیر تولید فعال است/);
  assert.match(page, /canApprovePurchase/);
  assert.match(purchase, /purchaseReadScope\(user\)/);
  // JK4: archive headings follow the assigned purchase stage, not a named person.
  assert.match(page, /آرشیو اقدام‌های خرید/);
  assert.match(page, /آرشیو دریافت‌های انبار/);
  assert.match(page, /request\.status === "approved"/);
  assert.match(page, /request\.status === "purchased"/);
  assert.match(page, /isWarehouseReceiver\s*&&\s*canRecordPurchase\s*&&\s*\[\s*"purchased"\s*,\s*"partially_received"\s*\]\.includes\(request\.status\)/);
});

test("exports every workbook and printable report in Persian RTL without flashing login", async () => {
  const [page, css] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  const compactCss = css.replace(/\s+/g, "");
  assert.match(page, /import\("xlsx-js-style"\)/);
  assert.match(page, /downloadErpWorkbook/);
  assert.equal((page.match(/XLSX\.writeFile\(/g) || []).length, 0);
  assert.ok((page.match(/writeRtlWorkbook\(/g) || []).length >= 14);
  assert.match(compactCss, /@font-face\{font-family:"BPA-Vazir";src:url\("\/fonts\/Vazir\.ttf\?v=1"\)/);
  assert.match(compactCss, /input\[type="number"\],input\[type="time"\],input\[inputmode="numeric"\],\[dir="ltr"\]\{direction:ltr;unicode-bidi:isolate;\}/);
  assert.match(compactCss, /input\[dir="ltr"\],[\s\S]*input\[inputmode="numeric"\]\{text-align:left;\}/);
  assert.match(compactCss, /@mediaprint[\s\S]*direction:rtl!important[\s\S]*BPA-Vazir[\s\S]*@page\{size:A4landscape/);
  assert.match(page, /const \[sessionResolved, setSessionResolved\]/);
  assert.match(page, /if \(!sessionResolved\)\s*return \(\s*<main className="session-loading"/);
});

test("serves authenticated profile photos inline instead of as downloads", async () => {
  const [files, auth] = await Promise.all([
    readFile(new URL("../app/api/files/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/auth.ts", import.meta.url), "utf8"),
  ]);
  assert.match(files, /key\.startsWith\("profiles\/"\)/);
  assert.match(files, /Content-Disposition", "inline"/);
  assert.match(auth, /u\.avatar_key as avatarKey/);
});

test("lets managers switch BOM revisions and manage every dropdown master", async () => {
  const [page, definitions, auth, catalog, factorySource] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/master-definitions/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/auth.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/catalog/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/data/factory-source-data.ts", import.meta.url), "utf8"),
  ]);
  assert.match(page, /aria-label="انتخاب BOM"/);
  assert.match(page, /setSelectedRevisionId\(event\.target\.value\)/);
  assert.match(page, /catalogLinkDrafts\[row\.id\]\s*\?\?\s*row\.catalogItemId/);
  assert.match(page, /＋ BOM جدید/);
  assert.match(page, /افزودن ردیف به همین BOM/);
  assert.match(page, /"forms",\s*"bom",\s*"cleanroom-requests"/);
  assert.doesNotMatch(page, /"forms",\s*"module",\s*"bom"/);
  assert.match(page, /view === "ppc" \|\| view === "bom"/);
  assert.match(page, /<MaterialNeedsWorkspace canCreatePurchase=/);
  // The tree is reachable with master-definitions alone. Normal BOM refresh still requires BOM access.
  assert.match(page, /else if \(view === "bom" && userVisibleViews\(currentUser\)\.has\('bom'\)\) \{\s*await Promise\.allSettled\(\[refreshCatalog\(true\), refreshWarehouses\(true\)\]\)/);
  assert.match(catalog, /sourceRevisionId/);
  assert.match(catalog, /INSERT INTO bom_lines[\s\S]*FROM bom_lines WHERE bom_revision_id = \?/);
  assert.match(page, /activeDefinitions\("unit"\)/);
  assert.match(page, /activeDefinitions\("department"\)/);
  assert.match(page, /activeDefinitions\("job_title"\)/);
  assert.match(definitions, /action === "delete"/);
  assert.match(definitions, /authoritative-injection-molds-20260824/);
  assert.match(factorySource, /code: "CM15", name: "هولدر ML-T"/);
  assert.match(factorySource, /code: "JM04", name: "پوشر ۲ چپ آبی سایز ۳٫۸"/);
  assert.match(factorySource, /code: "JM05", name: "پوشر ۲ راست آبی سایز ۳٫۸"/);
  assert.match(factorySource, /code: "SM08", name: "قفل زرد"/);
  assert.match(factorySource, /code: "TM21", name: "پین و شفت"/);
  assert.match(factorySource, /code: "TOM03", name: "کانولا اپتیکال"/);
  const moldCodes = [...factorySource.matchAll(/code: "((?:CM|JM|SM|TM|TOM)\d+)"/g)].map((match) => match[1]);
  assert.equal(moldCodes.length, 59);
  assert.equal(new Set(moldCodes).size, 59);
  assert.doesNotMatch(definitions, /DELETE FROM master_definitions WHERE category = 'mold'/);
  assert.match(definitions, /\["department", "PRODUCTION", "تولید"/);
  assert.match(definitions, /\["job_title", "OPERATOR", "اپراتور"/);
  // JK4: system ownership is the protected admin:system-owner scope, never an account id.
  assert.doesNotMatch(auth, /user\.id === "usr-milad-zamani"/);
  assert.match(auth, /hasRolePermission\(manager, "admin:roles", "view"\)/);
  const listRoleAccessSource = auth.match(/export async function listRoleAccess[\s\S]*?(?=\nexport async function createRoleAccess)/)?.[0] ?? "";
  assert.match(listRoleAccessSource, /const d1 = getRuntimeD1\(\)/);
  assert.match(listRoleAccessSource, /SELECT[\s\S]*FROM role_permissions ORDER BY role_title, view_id/);
  assert.doesNotMatch(listRoleAccessSource, /ensureAuthSchema|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|\.run\(|\.batch\(/);
});

test("shows one human-readable application version on login and inside the ERP", async () => {
  const [page, packageJson] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);
  const packageData = JSON.parse(packageJson);
  const appVersion = page.match(/const APP_VERSION = "([^"]+)"/)?.[1];
  assert.equal(appVersion, packageData.version);
  assert.match(appVersion, /^\d+\.\d+\.\d+(?:-rc\.\d+)?$/);
  assert.match(page, /className="app-version login-version"/);
  assert.match(page, /className="app-version sidebar-version"/);
  assert.match(page, /PageContext/);
  assert.match(page, /const canOpenView = \(target: View\)/);
  assert.match(page, /const logout = async \(\) =>/);
  assert.match(page, /replaceAppLocation\(\{\}, "", "\/"\);[\s\S]*setView\("dashboard"\)/);
  assert.match(page, /setView\("dashboard"\)/);
  assert.doesNotMatch(page, /setView\(data\.user\.mustChangePin \? "profile" : "dashboard"\)/);
  assert.match(page, /دسترسی لازم برای این بخش به نقش شما داده نشده است/);
  assert.match(page, /داده‌های عملیاتی سنگین هنگام بازشدن همان بخش دریافت می‌شوند/);
});

test("uses central catalog identity for new BOM rows and exposes manager action alerts", async () => {
  const [page, catalog, auth] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/catalog/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/auth.ts", import.meta.url), "utf8"),
  ]);
  assert.match(catalog, /canonicalBomLine/);
  assert.match(catalog, /کالای مرکزی انتخاب‌شده معتبر یا فعال نیست/);
  assert.match(catalog, /assertNoDuplicateBomLine/);
  assert.match(catalog, /این قلم با همین گروه قبلاً در BOM ثبت شده است/);
  assert.match(page, /نیازمند اقدام/);
  assert.match(page, /BOM ناقص یا بدون اتصال کالا/);
  assert.match(page, /bpa-sidebar-groups/);
  assert.match(auth, /"system-alerts"/);
});

test("aligns trocar module QC and scrap choices with the signed FR-QC-02 source forms", async () => {
  const [qc, page, factorySource] = await Promise.all([
    readFile(new URL("../db/qc-seeds.ts", import.meta.url), "utf8"),
    readAppPageSource(),
    readFile(new URL("../app/data/factory-source-data.ts", import.meta.url), "utf8"),
  ]);
  assert.match(qc, /Historical seed catalog for explicit empty-install bootstrap only/);
  assert.match(qc, /modulePattern: "ماژول ۴", title: "مغزی شیر"/);
  assert.match(qc, /modulePattern: "ماژول ۸", title: "التراسونیک"/);
  assert.match(qc, /modulePattern: "ماژول ۱۰", title: "تست نشتی"/);
  assert.match(qc, /فشار سایز ۵ از ۵ تا ۲۰ Pa به مدت ۱۰ ثانیه/);
  assert.match(factorySource, /family: "trocar5", moduleNo: "2"[\s\S]*"پین فنر"[\s\S]*"پین استیل"/);
  assert.match(factorySource, /family: "trocar1012", moduleNo: "7"[\s\S]*"سیلیکون ۴ تکه"[\s\S]*"سیلیکون ساپورت"/);
  assert.match(factorySource, /family: "stapler", moduleNo: "13", title: "بسته بندی"[^\n]*"محافظ قفل"/);
  assert.match(factorySource, /family: "stapler", moduleNo: "4", title: "مونتاژ هولدر فلزی فایر"/);
  assert.match(factorySource, /family: "clip", moduleNo: "1"[\s\S]*"کاور XL"/);
  assert.match(page, /qcDefectPartOptions/);
});

test("records module repair statistics and attributes previous-stage returns correctly", async () => {
  const [page, moduleRoute] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/module-records/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(page, /تعداد کل باید برابر سالم \+ تعمیری باشد/);
  assert.match(page, /تعمیری اصلاح‌شده داخل تعداد سالم است/);
  assert.match(page, /previousModuleReturnDetails/);
  assert.match(page, /جمع جزئیات مرجوعی ماژول قبل/);
  assert.match(moduleRoute, /healthyCount \+ repairPendingCount \+ \(forcepsQC\?defectiveCount:0\) !== totalCount/);
  assert.match(moduleRoute, /تعداد کل باید برابر مجموع سالم، تعمیری و معیوب باشد/);
  assert.match(moduleRoute, /تعداد کل باید برابر مجموع تعداد سالم و تعداد تعمیری باشد/);
  assert.match(moduleRoute, /repairedCount > healthyCount/);
  assert.match(moduleRoute, /returnedCount !== previousModuleReturnDetailTotal/);
  assert.match(moduleRoute, /encodeModuleDetails\(previousModuleReturnDetails, wasteRows\)/);
});

test("imports the authoritative personnel roster and prints a complete purchase request", async () => {
  const [page, css, payroll, factorySource, outputClient] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../app/api/payroll/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/personnel-source.mjs", import.meta.url), "utf8"),
    readFile(new URL("../app/lib/access-output-client.mjs", import.meta.url), "utf8"),
  ]);
  const compactCss = css.replace(/\s+/g, "");
  assert.match(payroll, /authoritative-personnel-20260824/);
  assert.match(payroll, /import\s*\{[^}]*authoritativePersonnel[^}]*\}\s*from\s*["']\.\.\/\.\.\/\.\.\/db\/personnel-source\.mjs["']/);
  assert.match(factorySource, /\["یاسمین سقائیان", "کارمند اداری", "اداری"\]/);
  assert.match(factorySource, /\["یزدان شش یکانی", "سرپرست تولید", "کلین روم"\]/);
  assert.match(page, /چاپ درخواست خرید/);
  assert.match(page, /onClick=\{\(\) => void authorizedPrint\(\)\}[\s\S]{0,100}چاپ درخواست خرید/);
  assert.match(outputClient, /window\.print\(\)/);
  assert.match(page, /purchase-print-table/);
  assert.match(page, /مقدار \/ تعداد/);
  assert.match(page, /purchase-print-description/);
  assert.match(page, /formatJalaliDateTime\(entry\.createdAt\)/);
  assert.match(compactCss, /@mediaprint\{[\s\S]*body:has\(\.purchase-detail\)/);
  assert.match(compactCss, /@page\{size:A4landscape;margin:7mm;?\}/);
  assert.match(compactCss, /purchase-screen-table[\s\S]*purchase-history-list\{display:none!important;?\}/);
});

test("provides role-aware tasks, responsive table cards, accessible live messages and in-app dialogs", async () => {
  const [page, css] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.match(page, /function useResponsiveTableCards/);
  assert.match(page, /role-workbench/);
  assert.match(page, /کارهای من/);
  assert.match(page, /aria-live/);
  assert.match(page, /function ActionDialog/);
  assert.match(page, /field\.type === "number"\s*\?\s*\(\s*<IntegerInput/);
  assertActionDialogIntegerField();
  assert.match(page, /const cancelDialog = useCallback/);
  assert.match(page, /onCancel=\{cancelDialog\}[\s\S]{0,80}onConfirm=\{confirmDialog\}/);
  assert.doesNotMatch(page, /<ActionDialog options=\{options\} onCancel=\{\(\) => close\(null\)\}/);
  assert.match(css, /mobile-card-table/);
  assert.match(css, /role-task-grid/);
});

test("keeps the mobile shell, menus, forms, and tables inside the phone viewport", async () => {
  const [page, css] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  const compactCss = css.replace(/\s+/g, "");
  assert.match(compactCss, /\.responsive-table\{overflow-x:auto;overflow-y:visible/);
  assert.match(compactCss, /html,body\{max-width:100%;overflow-x:hidden;?\}/);
  assert.match(compactCss, /\.sidebar\.collapsed\.open\{transform:translateX\(0\);?\}/);
  assert.match(compactCss, /\.sidebar\{width:min\(88vw,320px\);padding:18px14px;z-index:90;?\}/);
  assert.match(compactCss, /\.calendar-popover\{position:fixed;top:72px/);
  assert.match(compactCss, /grid-template-areas:"profiledatenotificationsmenu"/);
  assert.match(compactCss, /\.top-actions\{[^}]*grid-area:profile/);
  assert.match(compactCss, /\.topbar>\.notification-center\{[^}]*grid-area:notifications/);
  assert.match(compactCss, /\.mobile-nav\{(?=[^}]*grid-template-columns:repeat\(4,minmax\(0,1fr\)\))(?=[^}]*display:grid)[^}]*\}/);
  assert.match(compactCss, /\.mobile-nav[^{}]*mobile-nav-label\{[^}]*white-space:normal!important/);
  assert.match(compactCss, /\.contentbutton,[\s\S]*min-height:44px/);
  assert.match(compactCss, /\.workspace-subnav::-webkit-scrollbar\{display:none;?\}/);
  assert.match(compactCss, /\.kpi-grid,\.plan-kpis,\.report-kpis/);
  assert.match(page, /function GlobalSelectSearch/);
  assert.match(page, /moveActiveOption/);
  assert.match(page, /aria-activedescendant/);
  assert.match(page, /tbody tr:not\(\[data-mobile-card-ready\]\)/);
  assert.match(compactCss, /\.searchable-select\{/);
  assert.match(compactCss, /\.bom-mobile-product-picker\{display:none/);
  assert.match(compactCss, /\.defect-rowbutton\{[\s\S]*display:grid/);
  assert.match(compactCss, /\.purchase-item-row\.row-delete\{[\s\S]*display:grid/);
  assert.match(compactCss, /@media\(max-width:640px\)/);
});

test("exposes operational-data counts before any controlled production reset", async () => {
  const [page, maintenanceRoute] = await Promise.all([
    readAppPageSource(),
    readFile(
      new URL("../app/api/admin/system-maintenance/route.ts", import.meta.url),
      "utf8",
    ),
  ]);
  assert.match(page, /maintenance-counts/);
  assert.match(page, /مشاهده ریز داده‌های باقی‌مانده/);
  assert.match(maintenanceRoute, /url\.searchParams\.get\("action"\) !== "backup"/);
  assert.match(maintenanceRoute, /counts: tableCounts/);
});

test("starts locally on Windows and keeps production compatibility settings isolated", async () => {
  const [packageJson, viteConfig, page] = await Promise.all([
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    readFile(new URL("../vite.config.ts", import.meta.url), "utf8"),
    readAppPageSource(),
  ]);
  const packageData = JSON.parse(packageJson);
  assert.match(packageData.scripts.dev, /^cross-env /);
  assert.match(packageData.scripts.build, /^cross-env /);
  assert.match(packageData.scripts.start, /^cross-env /);
  // The full `test` script builds first because the rendered/dist suites inspect dist/.
  assert.match(packageData.scripts.test, /^pnpm run build && pnpm run typecheck && node scripts\/test-all\.mjs/);
  assert.match(viteConfig, /compatibility_date: "2026-05-22"/);
  assert.match(viteConfig, /command === "serve"/);
  assert.match(page, /<h1>برنامه تولید ماهانه<\/h1>/);
  assert.match(page, /<h1>برنامه اجرایی تولید<\/h1>/);
});

test("keeps the notification center available during a fresh local schema startup", async () => {
  const notifications = await readFile(new URL("../app/api/notifications/route.ts", import.meta.url), "utf8");
  const notificationsGet = notifications.match(/export async function GET[\s\S]*?(?=\nexport async function POST)/)?.[0] ?? "";
  assert.match(notificationsGet, /d1 = getRuntimeD1\(\)/);
  assert.match(notificationsGet, /await notificationList\(d1,user\)/);
  assert.match(notifications, /FROM user_notifications WHERE user_id = \?/);
  assert.doesNotMatch(notificationsGet, /syncActionableNotifications|ensureSchema|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|\.run\(|\.batch\(/);
  const assignments=await readFile(new URL('../app/lib/assigned-notifications.mjs',import.meta.url),'utf8');
  assert.match(assignments,/sqlite_master WHERE type='table'/);
  assert.match(assignments,/tables.has\('warehouse_transfers'\)/);
  assert.doesNotMatch(assignments,/\.run\(|\.batch\(/);
  assert.match(notifications, /return Response\.json\(\{ notifications: await notificationList\(d1,user\) \}/);
});

test("lets several users hold and manage independent access to one warehouse", async () => {
  const [page, warehouses] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/warehouses/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(page, /کاربران دارای دسترسی به انبار/);
  assert.match(page, /accessRowsForWarehouse/);
  assert.match(page, /لغو دسترسی/);
  assert.match(page, /accessLevelLabel/);
  assert.match(warehouses, /action === "set-access"/);
  assert.match(warehouses, /action === "remove-access"/);
  assert.match(warehouses, /warehouse\.keeperUserId === userId/);
});

test("uses only specialist QC forms and keeps operational API routes behind an identity guard", async () => {
  const [page, auth, workflow] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../db/auth.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/workflow-records/route.ts", import.meta.url), "utf8"),
  ]);
  assert.doesNotMatch(page, /\{ id: "qc", label: "کنترل کیفیت", step: "۳" \}/);
  assert.match(page, /if \(roleTitle\.includes\("QC"\)\) return \[\];/);
  assert.match(page, /ثبت QC از فرم تخصصی انجام می‌شود/);
  assert.match(auth, /if \(user\.roleTitle\.includes\("QC"\)\) return false;/);
  assert.match(workflow, /ثبت QC فقط از بخش فرم‌ها و بازرسی QC انجام می‌شود/);

  const apiRoot = new URL("../app/api/", import.meta.url);
  const clientVersionPath = "client-version/route.ts";
  const clientVersionRoute = await readFile(new URL(clientVersionPath, apiRoot), "utf8");
  assert.match(clientVersionRoute, /import \{ version \} from ['"]\.\.\/\.\.\/\.\.\/package\.json['"]/);
  assert.deepEqual([...clientVersionRoute.matchAll(/^export function (\w+)/gm)].map(match => match[1]), ["GET"]);
  assert.match(clientVersionRoute, /Response\.json\(\{ version \}, \{ headers: \{ 'Cache-Control': 'no-store' \} \}\)/);
  const publicRoutes = new Set(["auth/login/route.ts", "auth/sms-login/route.ts", "auth/logout/route.ts", "auth/me/route.ts", "auth/pin-recovery/route.ts", "v1/health/route.ts", clientVersionPath]);
  const entries = await readdir(apiRoot, { recursive: true });
  const routes = entries.filter((entry) => entry.endsWith("route.ts"));
  assert.ok(routes.length > 20, "دامنه آزمون باید بیشتر APIهای عملیاتی را پوشش دهد");
  await Promise.all(routes.map(async (entry) => {
    const normalizedEntry = entry.replaceAll("\\", "/");
    if (publicRoutes.has(normalizedEntry)) return;
    const route = await readFile(new URL(normalizedEntry, apiRoot), "utf8");
    if (normalizedEntry === "production-plan-shortages/route.ts") {
      const delegate = await readFile(new URL("../app/server/production-plan-shortage-response.ts", import.meta.url), "utf8");
      assert.match(route, /import \{ productionPlanShortageResponse \} from '\.\.\/\.\.\/server\/production-plan-shortage-response';/);
      assert.deepEqual([...route.matchAll(/^export (?:async )?function (\w+)/gm)].map(match => match[1]), ["GET"]);
      assert.match(route, /export async function GET\(request: Request\)\s*\{\s*return productionPlanShortageResponse\(request\);\s*\}/);
      assert.match(delegate, /export async function productionPlanShortageResponse\(request:Request,selection\?:MonthlyShortageSelection\)\s*\{\s*try\s*\{\s*const user=await requireSessionUser\(request\);/);
      return;
    }
    if (normalizedEntry === "erp-assistant/route.ts") {
      const delegate = await readFile(new URL("../app/server/erp-assistant-response.ts", import.meta.url), "utf8");
      assert.match(route, /import \{ createErpAssistantRoutes \} from '\.\.\/\.\.\/server\/erp-assistant-response';/);
      assert.match(route, /const routes = createErpAssistantRoutes\(selectedAssistantProvider, assistantUsage, undefined, history\);/);
      assert.deepEqual([...route.matchAll(/^export (?:async )?function (\w+)/gm)].map(match => match[1]), ["GET", "POST"]);
      assert.match(route, /export async function GET\(request: Request\)\s*\{\s*return routes\.GET\(request\);\s*\}/);
      assert.match(route, /export async function POST\(request: Request\)\s*\{\s*return routes\.POST\(request\);\s*\}/);
      assert.match(delegate, /async GET\(request: Request\)\s*\{\s*if \(source && usage\)\s*\{\s*try\s*\{\s*const user = await requireSessionUser\(request\);\s*if \(!assistantAccountOpen\(user\.id\)\) return Response\.json\(\{ available: false \}, \{ headers \}\);\s*const provider = typeof source === 'function' \? await source\(user.id\) : source;\s*if \(provider\) return Response\.json\(\{ available: true,/);
      assert.match(delegate, /async POST\(request: Request\)\s*\{[\s\S]*?try\s*\{\s*const user = await abortable\(requireSessionUser\(request\), signal\);\s*if \(!assistantAccountOpen\(user\.id\)\) return refusal\('ACCESS_DENIED'\);[\s\S]*?const input = await readQuestion\(request, signal\);[\s\S]*?const access = await abortable\(authorize\(user\),\s*signal\);/);
      return;
    }
    assert.match(route, /requireSessionUser|getSessionUser|apiUser|phase1Request/, `گارد هویت در ${entry} وجود ندارد`);
  }));
});

test("standardizes operation feedback, formatted executive quantities, and the permission-navigation contract", async () => {
  const [page, css] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.match(page, /function OperationFeedback/);
  assert.match(page, /شماره سند:/);
  assert.match(page, /<IntegerInput[\s\S]{0,100}name="targetCount"[\s\S]{0,100}min=\{1\}/);
  // Report filter expansion is covered by management-reports.browser.test.mjs.
  // Report filter interaction is covered by management-reports.browser.test.mjs; the report no longer uses this private component.
  assert.match(page, /const canOpenView = \(target: View\) =>\s*hasView\(target\) &&/);
  assert.match(page, /const canViewProductTree\s*=\s*allowedViews\.has\('master-definitions'\)/);
  assert.match(page, /const hasView\s*=\s*\(target:View\)\s*=>\s*allowedViews\.has\(target\)\s*\|\|\s*\(target==='bom'&&canViewProductTree\)/);
  assert.match(page, /useGrouping: false/);
  assert.match(css, /\.operation-feedback/);
  assert.match(css, /\.collapsible-filters/);
});

test("loads heavy chat UI on demand and keeps long mobile workspaces readable", async () => {
  const [page, chat, css, eslintConfig] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/sections/chat-view.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../eslint.config.mjs", import.meta.url), "utf8"),
  ]);
  const compactCss = css.replace(/\s+/g, "");
  assert.match(page, /const LazyChatView = lazy\(\(\) => import\("\.\/sections\/chat-view"\)\)/);
  assert.match(page, /<Suspense\s+fallback=/);
  assert.match(chat, /export default function ChatView/);
  assert.match(compactCss, /@media\(max-width:520px\)[\s\S]*\.fields\.two,\.fields\.three,\.fields\.four\{grid-template-columns:1fr!important;?\}/);
  assert.match(compactCss, /\.permission-row\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)!important;?/);
  assert.match(compactCss, /\.section-loading-spinner/);
  assert.match(eslintConfig, /"react-hooks\/set-state-in-effect": "off"/);
});

test("renders BOM rows as complete labeled cards on mobile", async () => {
  const [page, css] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.match(page, /className="mobile-card-table bom-lines-table"/);
  assert.match(page, /className="bom-product-picker-toggle"/);
  assert.match(page, /aria-label="جست‌وجوی محصول BOM"/);
  assert.match(page, /const selectBomProduct/);
  assert.match(
    page,
    /aria-label="انتخاب BOM"[\s\S]{0,160}data-native-select="true"/,
  );
  for (const label of [
    "گروه",
    "شرح قلم",
    "کد یکتای کالا / گرید",
    "کالای مرکزی انبار",
    "مقدار مصرف",
    "عملیات",
  ]) {
    assert.match(page, new RegExp(`data-label="${label}"`));
  }
  assert.match(css, /\.bom-lines-table tbody td\[data-label="عملیات"\]/);
  assert.match(css, /\.bom-product-picker-results/);
  assert.match(page, /className="bom-catalog-picker"/);
  assert.match(page, /aria-label=\{`جست‌وجوی کالای مرکزی \$\{row\.itemName\}`\}/);
  assert.match(page, /aria-label=\{`ویرایش \$\{row\.itemCode \|\| "بدون کد"\} — \$\{row\.itemName\} — \$\{row\.section \|\| "بدون گروه"\}`\}/);
  assert.match(page, /aria-label=\{`حذف \$\{row\.itemCode \|\| "بدون کد"\} — \$\{row\.itemName\} — \$\{row\.section \|\| "بدون گروه"\}`\}/);
  assert.match(css, /\.bom-catalog-picker-results/);
  assertBomRowActionLabels();
});

test("keeps new BOM rows searchable, validated, reset between revisions, and locked while saving", async () => {
  const [page, catalogRoute, css] = await Promise.all([
    readFile(new URL("../app/components/workspaces/BomView.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/catalog/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.match(page, /aria-label="جست‌وجوی کالای مرکزی برای ردیف جدید BOM"/);
  assert.match(page, /name="catalogItemId"[\s\S]{0,120}value=\{newLineCatalogItemId\}/);
  assert.match(page, /name="quantity"[\s\S]{0,100}type="text"[\s\S]{0,300}aria-invalid=\{Boolean\(addLineQuantityError\)\}/);
  assert.match(page, /disabled=\{addingLine\}/);
  assert.match(page, /در حال ثبت ردیف…/);
  assert.match(
    page,
    /useEffect\(\(\) => \{[\s\S]{0,160}setNewLineCatalogPickerOpen\(false\)[\s\S]{0,160}setNewLineCatalogPickerQuery\(""\)[\s\S]{0,80}\}, \[activeRevision\?\.id\]\)/,
  );
  assert.match(page,/const addLineDraftId=`bom-add-line:\$\{activeRevision\?\.id\|\|'none'\}`/);
  for(const field of ['catalogItemId','unit','quantity'])assert.ok(page.includes(`useDraftState(addLineDraftId,'${field}',`),`${field} must belong to this revision's independent draft`);
  assert.match(catalogRoute, /const amount=safeBomAmount/);
  assert.match(catalogRoute, /!amount\.valid \|\| !Number\.isFinite\(amount\.amount\) \|\| amount\.amount <= 0/);
  assert.match(catalogRoute, /code:"INVALID_QTY"/);
  assert.match(catalogRoute, /واحد مصرف الزامی است/);
  const quantityPatternSource = catalogRoute.match(
    /const positiveBomQuantityPattern = \/\^\(\?:([^\n]+)\$\//,
  )?.[1];
  assert.ok(quantityPatternSource, "BOM quantity validation pattern is present");
  const quantityPattern = new RegExp(`^(?:${quantityPatternSource}$`);
  for (const valid of ["1", "1.25", "1/14", "1/700", "0.5/2"]) {
    assert.equal(quantityPattern.test(valid), true, `${valid} must be accepted`);
    assert.equal(
      valid.split("/").every((part) => Number.isFinite(Number(part)) && Number(part) > 0),
      true,
    );
  }
  for (const invalid of ["0", "-1", "text", "1/0", "0/14", "1//14", "1/abc"]) {
    const structurallyValid = quantityPattern.test(invalid);
    const partsArePositive = invalid
      .split("/")
      .every((part) => Number.isFinite(Number(part)) && Number(part) > 0);
    assert.equal(structurallyValid && partsArePositive, false, `${invalid} must be rejected`);
  }
  const legacyCompatibleUpdate = catalogRoute.slice(
    catalogRoute.indexOf('action === "update-line"'),
    catalogRoute.indexOf('action === "delete-line"'),
  );
  assert.doesNotMatch(
    legacyCompatibleUpdate,
    /isPositiveBomQuantity|مقدار مصرف باید عدد مثبت یا نسبت مثبت معتبر/,
  );
  assert.match(css, /\.bom-add-line-picker/);
  await assertBomNewLineWorkflow();
});

test("keeps the active purchase worklist first and opens the new-request form after commit", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const purchaseView = await readFile(new URL("../app/components/workspaces/PurchaseView.tsx", import.meta.url), "utf8");
  // Receipt-discrepancy reporting is gated by the receive stage grant and the request buyer, never a fixed account id.
  assert.doesNotMatch(purchaseView, /usr-saghian/);
  const activeReturn = purchaseView.slice(
    purchaseView.indexOf('<p className="eyebrow">درخواست، تأیید، خرید و رسید انبار</p>'),
  );
  const worklistIndex = activeReturn.indexOf(
    'className="panel table-panel purchase-table"',
  );
  const newFormIndex = activeReturn.indexOf("{showForm && isRequester && (");
  const editFormIndex = activeReturn.indexOf("{editingRequest && (");
  const detailIndex = activeReturn.indexOf("{detailRequest && (");
  const archiveIndex = activeReturn.indexOf('section === "history" && historyPanel}');
  assert.ok(worklistIndex >= 0, "active purchase worklist is rendered");
  assert.ok(newFormIndex >= 0, "new-request form is rendered conditionally");
  assert.ok(editFormIndex >= 0, "edit form is rendered conditionally");
  assert.ok(detailIndex >= 0, "detail panel is rendered conditionally");
  assert.ok(archiveIndex >= 0, "purchase archive/history is rendered");
  assert.ok(worklistIndex < newFormIndex, "worklist precedes the new form");
  assert.ok(worklistIndex < editFormIndex, "worklist precedes the edit form");
  assert.ok(worklistIndex < detailIndex, "worklist precedes request details");
  assert.ok(worklistIndex < archiveIndex, "worklist precedes archive/history");
  assert.ok(newFormIndex < archiveIndex, "new form remains above archive/history");
  assert.ok(editFormIndex < archiveIndex, "edit form remains above archive/history");
  assert.ok(detailIndex < archiveIndex, "details remain above archive/history");

  assert.match(
    purchaseView,
    /createFormRef=useRef<HTMLFormElement>\(null\)/,
  );
  assert.match(
    purchaseView,
    /const revealNewRequestForm = useCallback\(\(\) => \{[\s\S]{0,120}form\.scrollIntoView\([\s\S]{0,320}getClientRects\(\)\.length > 0[\s\S]{0,120}focus\(\{ preventScroll: true \}\);/,
  );
  assert.match(
    purchaseView,
    /useEffect\(\(\) => \{[\s\S]{0,80}if \(!showForm\) return;[\s\S]{0,80}revealNewRequestForm\(\);[\s\S]{0,80}\}, \[showForm, revealNewRequestForm\]\);/,
  );
  const openNewRequest = purchaseView.slice(
    purchaseView.indexOf("const openNewRequest = () =>"),
    purchaseView.indexOf("const uploadLineAttachment"),
  );
  assert.match(
    openNewRequest,
    /if\(showForm&&!editingRequest\)\{revealNewRequestForm\(\);return;\}/,
  );
  assert.doesNotMatch(openNewRequest, /requestAnimationFrame|getElementById/);
  assert.ok(openNewRequest.indexOf("requestWorkspaceChange(workspaceRef.current") < openNewRequest.indexOf("setEditingRequest"), "context approval must precede changing the edited record");
  assert.doesNotMatch(openNewRequest,/setRows\(/,'opening a new request preserves its independent unfinished draft');
  assert.match(
    activeReturn,
    /\{isRequester && \([\s\S]{0,180}onClick=\{openNewRequest\}/,
  );
  assert.match(
    activeReturn,
    /\{showForm && isRequester && \([\s\S]{0,180}<DraftForm\b[\s\S]{0,160}ref=\{createFormRef\}/,
  );
  assert.match(
    purchaseView,
    /onOpenNewRequest\?: \(\) => void/,
  );
  assert.match(
    openNewRequest,
    /if\(!showForm&&onOpenNewRequest\)onOpenNewRequest\(\);[\s\S]{0,80}setShowForm\(true\);/,
    "the button reopens the form when the workspace is already in new mode after cancel",
  );
  const purchaseWorkspace = page.slice(
    page.indexOf("purchase: ("),
    page.indexOf("finance:", page.indexOf("purchase: (")),
  );
  assert.match(
    purchaseWorkspace,
    /<PurchaseView\b(?:(?!\/>).)*onOpenNewRequest=\{\(\) => setPurchaseSection\("new"\)\}/s,
  );
  const transitions=[];let approve;
  const open=workspaceBinding('PurchaseView','openNewRequest',{
    saving:false,uploading:0,showForm:false,editingRequest:{id:'fixture-edit'},workspaceRef:{current:{}},
    requestWorkspaceChange(_root,change){approve=change;return Promise.resolve(false);},
    setEditingRequest:value=>transitions.push(['editing',value]),setError(){},setMessage(){},setDetailRequest(){},
    onOpenNewRequest:()=>transitions.push(['parent-new']),setShowForm:value=>transitions.push(['visible',value]),
    setRows(){assert.fail('context navigation must not clear an unfinished create draft');},revealNewRequestForm(){assert.fail('the closed form must be revealed after committing the context change');},
  });
  open();assert.deepEqual(transitions,[],'pending or canceled approval cannot replace the visible context');
  approve();assert.deepEqual(transitions,[['editing',null],['parent-new'],['visible',true]],'approved navigation opens the create form without discarding its entered rows');
});

test("uses an inline searchable central warehouse item picker on mobile", async () => {
  const page = await readAppPageSource();
  assert.match(page, /className="central-item-picker"/);
  assert.match(page, /name="catalogItemId"/);
  assert.match(page, /aria-label="جست‌وجوی کالای مرکزی انبار"/);
  assert.match(page, /const visibleCentralItems/);
});

// Preserve master-only regression cases during release integration.
{
const { default: assert } = await import("node:assert/strict");
const { readFile } = await import("node:fs/promises");
const { default: test } = await import("node:test");

test("uses product-specific QC templates to gate warehouse receipt", async () => {
  const [page, qcRoute, qualityRoute, schema, migration, incomingSeedFile] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/qc-inspections/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/quality-releases/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0026_windy_nebula.sql", import.meta.url), "utf8"),
    readFile(new URL("../app/api/qc-inspections/incoming-seeds.generated.json", import.meta.url), "utf8"),
  ]);
  const incomingSeeds = JSON.parse(incomingSeedFile);
  const historicalQcCatalog = await readFile(new URL("../db/qc-seeds.ts", import.meta.url), "utf8");
  assert.match(qcRoute, /FROM qc_templates/);
  assert.doesNotMatch(qcRoute, /import.*qc-seeds/);
  assert.match(page, /کنترل کیفیت تخصصی/);
  assert.match(page, /چاپ \/ ذخیره PDF/);
  assert.match(page, /پایان کنترل این بچ و تعیین تکلیف انبار/);
  assert.match(page, /finalizeRelease/);
  assert.match(historicalQcCatalog, /QCT-TROCAR-FINAL-10/);
  assert.match(historicalQcCatalog, /QCT-TROCAR-FINAL-12/);
  assert.match(historicalQcCatalog, /QCT-FR-QC-02-TROCAR/);
  assert.match(historicalQcCatalog, /هر ساعت \/ نمونه ۱۰ عددی/);
  assert.match(qcRoute, /finalized_release/);
  assert.match(qcRoute, /incomingItems/);
  assert.match(qcRoute, /source_machine/);
  assert.match(qcRoute, /part_name/);
  assert.match(qcRoute, /trace_reference/);
  assert.match(page, /کد ردیابی \/ مرجع/);
  assert.match(page, /تعمیری اصلاح‌شده داخل تعداد سالم است/);
  assert.match(page, /مرجوعی ماژول قبل به تفکیک قطعه/);
  assert.doesNotMatch(page, /ضایعات فقط در جزئیات قطعات ثبت می‌شود/);
  assert.ok(incomingSeeds.length >= 80);
  assert.ok(incomingSeeds.reduce((sum, template) => sum + template.items.length, 0) >= 350);
  assert.match(qcRoute, /min_value as minValue/);
  assert.match(qcRoute, /UPDATE quality_releases SET status/);
  // Owner rule: QC evidence is informational; physical custody/duplicate receipt guards remain.
  assert.match(qualityRoute, /QC مانع عملیات نیست/);
  assert.match(qualityRoute, /physicalReceiptLineageAvailableSql/);
  assert.match(qualityRoute, /requireRolePermission/);
  const {DatabaseSync} = await import("node:sqlite");
  const policyDb = new DatabaseSync(":memory:");
  try {
    policyDb.exec("CREATE TABLE q(status TEXT)");
    for (const status of ["pending_qc","qc_rejected","hold","received","cancelled"]) {
      policyDb.prepare("INSERT INTO q(status) VALUES(?)").run(status);
    }
    assert.deepEqual(policyDb.prepare("SELECT status FROM q WHERE " + qcReceiptAllowedSql("q") + " ORDER BY status").all().map(row=>row.status), ["hold","pending_qc","qc_rejected"]);
  } finally { policyDb.close(); }
  assert.match(schema, /qcInspectionResults/);
  assert.match(migration, /CREATE TABLE `qc_inspections`/);
});
}
