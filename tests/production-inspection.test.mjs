import {readAppPageSource} from './helpers/app-page-source.mjs';
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  OFFICIAL_CRITERIA_GAP_MESSAGE,
  applyProductionEditorAction,
  canonicalizeProductionInspections,
  choosePersonnelId,
  resolveInProcessCriteria,
  validateProductionChildren,
} from "../app/lib/production-inspection.mjs";

const targetFamilies = ["Trocar", "Stapler", "Polymer Clips"];

test("A1 removes only the six-digit login hint and A2 starts fresh login on dashboard", async () => {
  const page = await readAppPageSource();
  const login = page.slice(page.indexOf("function Login("), page.indexOf("function Dashboard("));
  assert.doesNotMatch(login, /placeholder="۶ رقم"/);
  assert.match(login, /autoComplete="current-password"/);
  assert.match(login, /minLength=\{6\}/);
  assert.match(login, /maxLength=\{12\}/);
  assert.match(page, /replaceAppLocation\(\{\}, "", "\/\?view=dashboard"\)/);
  assert.match(page, /requestedView[\s\S]{0,320}setLoggedIn\(true\)/, "authenticated refresh still honors its current view");
});

test("locked Candidate and Hold criteria never resolve as official for target families", () => {
  for (const family of targetFamilies) {
    const resolution = resolveInProcessCriteria(
      { id: `product-${family}`, family },
      [
        { id: "candidate", productFamily: family, governanceStatus: "Candidate", ready: true, parameters: [{ id: "p1" }] },
        { id: "hold", productFamily: family, governanceStatus: "Hold", ready: true, parameters: [{ id: "p2" }] },
      ],
    );
    assert.equal(resolution.ready, false);
    assert.deepEqual(resolution.parameters, []);
    assert.equal(resolution.message, OFFICIAL_CRITERIA_GAP_MESSAGE);
  }
});

test("resolver only activates an exact Official Controlled Current and READY mapping", () => {
  const product = { id: "trocar-10d", family: "Trocar" };
  const official = {
    id: "official-trocar",
    productId: product.id,
    productFamily: product.family,
    governanceStatus: "Official Controlled Current",
    ready: true,
    parameters: [{ id: "criterion-1", name: "معیار مصوب" }],
  };
  assert.equal(resolveInProcessCriteria(product, [official]).ready, true);
  assert.equal(resolveInProcessCriteria({ id: "other", family: "Trocar" }, [official]).ready, false);
  assert.equal(resolveInProcessCriteria(product, [official, { ...official, id: "official-duplicate" }]).ready, false);
});

test("wired production editor behavior adds/removes independent rows and rejects free-text personnel", () => {
  let state = { wasteRows: [], inspections: [] };
  state = applyProductionEditorAction(state, { type: "add-waste" });
  state = applyProductionEditorAction(state, { type: "add-waste" });
  state = applyProductionEditorAction(state, { type: "remove-waste", index: 0 });
  assert.equal(state.wasteRows.length, 1);

  for (const inspectionTime of ["09:00", "11:00", "14:00"]) {
    state = applyProductionEditorAction(state, { type: "add-inspection", inspectionTime });
  }
  assert.deepEqual(state.inspections.map((row) => row.inspectionTime), ["09:00", "11:00", "14:00"]);
  state = applyProductionEditorAction(state, { type: "remove-inspection", index: 1 });
  assert.deepEqual(state.inspections.map((row) => row.inspectionTime), ["09:00", "14:00"]);

  const activePersonnel = [
    { id: "PER-001", fullName: "اپراتور معتبر" },
    { id: "PER-002", fullName: "اپراتور دوم" },
  ];
  assert.equal(choosePersonnelId("PER-001", activePersonnel), "PER-001");
  assert.equal(choosePersonnelId("نام آزاد دلخواه", activePersonnel), "");
});

test("production child validation keeps sample independent and accepts 09:00/11:00/14:00", () => {
  const result = validateProductionChildren({
    totalCount: 120,
    operatorPersonnelId: "PER-001",
    wasteRows: [
      { itemName: "قطعه ثبت‌شده", quantity: 2, reason: "سایر" },
    ],
    inspections: [
      { inspectionTime: "09:00", cumulativeTotalCount: 30, sampleCount: 5, healthyCount: 5, rejectedCount: 0, result: "healthy", notes: "" },
      { inspectionTime: "11:00", cumulativeTotalCount: 70, sampleCount: 8, healthyCount: 7, rejectedCount: 1, result: "rejected", notes: "" },
      { inspectionTime: "14:00", cumulativeTotalCount: 120, sampleCount: 6, healthyCount: 6, rejectedCount: 0, result: "healthy", notes: "" },
    ],
  });
  assert.deepEqual(result, { ok: true, error: "" });
});

test("future official parameter results validate only against the exact authoritative mapping", () => {
  const criteriaResolution = resolveInProcessCriteria(
    { id: "product-1", family: "Trocar" },
    [{
      id: "official-1",
      name: "قالب رسمی",
      productId: "product-1",
      productFamily: "Trocar",
      governanceStatus: "Official Controlled Current",
      ready: true,
      parameters: [
        { id: "criterion-1", criterion: "معیار رسمی", specification: "مشخصات مصوب", isRequired: true },
      ],
    }],
  );
  const base = {
    totalCount: 10,
    operatorPersonnelId: "PER-001",
    wasteRows: [],
    criteriaResolution,
    inspections: [{
      inspectionTime: "09:00",
      cumulativeTotalCount: 10,
      sampleCount: 1,
      healthyCount: 1,
      rejectedCount: 0,
      result: "healthy",
      criteriaTemplateId: "official-1",
      criteriaTemplateNameSnapshot: "client text is not authoritative",
      parameterResults: [{ criterionId: "criterion-1", resultValue: "ok", status: "healthy" }],
    }],
  };
  assert.deepEqual(validateProductionChildren(base), { ok: true, error: "" });
  assert.match(validateProductionChildren({
    ...base,
    inspections: [{ ...base.inspections[0], criteriaTemplateId: "", parameterResults: [] }],
  }).error, /هویت قالب رسمی/);
  assert.match(validateProductionChildren({
    ...base,
    inspections: [{ ...base.inspections[0], criteriaTemplateId: "wrong-template" }],
  }).error, /قالب معیار/);
  assert.match(validateProductionChildren({
    ...base,
    inspections: [{ ...base.inspections[0], parameterResults: [{ criterionId: "criterion-1", status: "" }] }],
  }).error, /الزامی/);
  assert.match(validateProductionChildren({
    ...base,
    inspections: [{ ...base.inspections[0], parameterResults: [{ criterionId: "arbitrary", resultValue: "x", status: "healthy" }] }],
  }).error, /معیار رسمی/);
  assert.match(validateProductionChildren({ ...base, criteriaResolution: undefined }).error, /مسدود/);
});

test("server canonicalization derives numeric status and ignores client snapshots", () => {
  const criteriaResolution = resolveInProcessCriteria(
    { id: "product-1", family: "Stapler" },
    [{
      id: "official-stapler",
      name: "قالب رسمی استپلر",
      productId: "product-1",
      productFamily: "Stapler",
      governanceStatus: "Official Controlled Current",
      ready: true,
      parameters: [{
        id: "dimension-1",
        criterion: "طول مصوب",
        specification: "10 تا 12",
        resultType: "number",
        minValue: 10,
        maxValue: 12,
        unit: "mm",
        isRequired: 1,
      }],
    }],
  );
  const row = {
    inspectionTime: "09:00",
    cumulativeTotalCount: 10,
    sampleCount: 1,
    healthyCount: 1,
    rejectedCount: 0,
    result: "healthy",
    criteriaTemplateId: "official-stapler",
    criteriaTemplateNameSnapshot: "injected name",
    parameterResults: [{
      criterionId: "dimension-1",
      criterionSnapshot: "injected criterion",
      specificationSnapshot: "injected specification",
      resultValue: "13",
      status: "healthy",
      notes: "observed",
    }],
  };
  assert.deepEqual(validateProductionChildren({
    totalCount: 10,
    operatorPersonnelId: "PER-001",
    inspections: [row],
    criteriaResolution,
  }), { ok: true, error: "" });
  const [canonical] = canonicalizeProductionInspections([row], criteriaResolution);
  assert.equal(canonical.criteriaTemplateNameSnapshot, "قالب رسمی استپلر");
  assert.deepEqual(canonical.parameterResults[0], {
    criterionId: "dimension-1",
    criterionSnapshot: "طول مصوب",
    specificationSnapshot: "10 تا 12",
    resultValue: "13",
    status: "rejected",
    notes: "observed",
  });
});

test("no exact official criteria remains a clear fail-closed business-data gap", () => {
  const resolution = resolveInProcessCriteria(
    { id: "product-gap", family: "Polymer Clips" },
    [{
      id: "legacy",
      productId: "product-gap",
      productFamily: "Polymer Clips",
      governanceStatus: "Legacy",
      ready: true,
      parameters: [{ id: "legacy-criterion", resultType: "pass_fail" }],
    }],
  );
  assert.equal(resolution.ready, false);
  assert.match(resolution.message, /^BUSINESS-DATA-GAP \/ معیار رسمی موجود نیست/);
  assert.deepEqual(validateProductionChildren({
    totalCount: 10,
    operatorPersonnelId: "PER-001",
    inspections: [{
      inspectionTime: "09:00",
      cumulativeTotalCount: 10,
      sampleCount: 1,
      healthyCount: 1,
      rejectedCount: 0,
      result: "healthy",
      notes: "general fields remain valid",
    }],
    criteriaResolution: resolution,
  }), { ok: true, error: "" });
});

test("production child validation fails closed for inactive personnel and invalid counts/order", () => {
  assert.match(validateProductionChildren({ totalCount: 10, operatorPersonnelId: "", wasteRows: [], inspections: [] }).error, /پرسنل/);
  assert.match(validateProductionChildren({ totalCount: 10, operatorPersonnelId: "PER-1", wasteRows: [{ itemName: "x", quantity: -1 }], inspections: [] }).error, /ضایعات/);
  assert.match(validateProductionChildren({ totalCount: 10, operatorPersonnelId: "PER-1", wasteRows: [], inspections: [{ inspectionTime: "09:00", cumulativeTotalCount: 8, sampleCount: 4, healthyCount: 2, rejectedCount: 1, result: "rejected" }] }).error, /نمونه/);
  assert.match(validateProductionChildren({ totalCount: 10, operatorPersonnelId: "PER-1", wasteRows: [], inspections: [
    { inspectionTime: "09:00", cumulativeTotalCount: 8, sampleCount: 1, healthyCount: 1, rejectedCount: 0, result: "healthy" },
    { inspectionTime: "11:00", cumulativeTotalCount: 7, sampleCount: 1, healthyCount: 1, rejectedCount: 0, result: "healthy" },
  ] }).error, /نزولی/);
  assert.match(validateProductionChildren({ totalCount: 10, operatorPersonnelId: "PER-1", wasteRows: [], inspections: [{ inspectionTime: "14:00", cumulativeTotalCount: 11, sampleCount: 1, healthyCount: 1, rejectedCount: 0, result: "healthy" }] }).error, /کل تولید/);
});

test("production output is separate from operator waste and QC capture", async () => {
  const page=await readAppPageSource();
  const route=await readFile(new URL("../app/api/workflow-records/route.ts",import.meta.url),"utf8");
  const forms=page.slice(page.indexOf("function FormsView("),page.indexOf("function SystemAlertsView("));
  assert.match(forms,/تعداد تولید محصول/);
  assert.doesNotMatch(forms,/name="operatorPersonnelId"|production-waste-title|production-inspection-title/);
  assert.match(route,/pending_qc/);
  assert.doesNotMatch(route,/INSERT INTO production_waste_rows|INSERT INTO production_in_process_inspections/);
  assert.match(route,/FROM production_waste_rows/);
  assert.match(route,/await d1\.batch\(statements\)/);
});

test("QC operational selectors and POST fail closed on Candidate or legacy templates", async () => {
  const [page, route] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../app/api/qc-inspections/route.ts", import.meta.url), "utf8"),
  ]);
  const schema = (await readFile(new URL("../drizzle/0045_production_inspection_children.sql", import.meta.url), "utf8")).replaceAll("`", "");
  assert.match(schema, /governance_status TEXT NOT NULL DEFAULT 'Candidate'/);
  assert.match(schema, /erp_ready INTEGER NOT NULL DEFAULT 0/);
  assert.match(route, /OFFICIAL_CONTROLLED_CURRENT = "Official Controlled Current"/);
  assert.match(route, /template\.governanceStatus === OFFICIAL_CONTROLLED_CURRENT/);
  assert.match(route, /Number\(template\.ready\) === 1/);
  assert.match(page, /isOperationalQcTemplate/);
  assert.match(page, /template\.productId === qcProduct\?\.id/);
  assert.match(page, /template\.productFamily === qcProduct\?\.family/);
  assert.match(page, /OFFICIAL_CRITERIA_GAP_MESSAGE/);
});

test("source has no invented Karimi/test-production form and documents the evidence-based shared path", async () => {
  const [page, workflowDoc] = await Promise.all([
    readAppPageSource(),
    readFile(new URL("../docs/product/workflows.md", import.meta.url), "utf8"),
  ]);
  assert.doesNotMatch(page, /function (?:Karimi|TestProduction)/i);
  assert.match(workflowDoc, /خاطره کریمی/);
  assert.match(workflowDoc, /\?view=forms/);
  assert.match(workflowDoc, /مسیر اختصاصی.*یافت نشد/);
});

// Preserve master-only regression cases during release integration.
{
const { default: assert } = await import("node:assert/strict");
const { readFile } = await import("node:fs/promises");
const { default: test } = await import("node:test");
const { OFFICIAL_CRITERIA_GAP_MESSAGE, applyProductionEditorAction, canonicalizeProductionInspections, choosePersonnelId, resolveInProcessCriteria, validateProductionChildren } = await import("../app/lib/production-inspection.mjs");
const targetFamilies = ["Trocar", "Stapler", "Polymer Clips"];
test("Production UI/API use stable Personnel Master identity and normalized child rows", async () => {
  const [page, route] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/workflow-records/route.ts", import.meta.url), "utf8"),
  ]);
  const forms = page.slice(page.indexOf("function FormsView("), page.indexOf("function SystemAlertsView("));
  assert.match(forms, /name="operatorPersonnelId"/);
  assert.match(forms, /type="search"[\s\S]{0,220}جست‌وجوی پرسنل/);
  assert.match(forms, /\+ افزودن بازرسی/);
  assert.match(forms, /\+ افزودن ضایعات/);
  assert.match(forms, /OFFICIAL_CRITERIA_GAP_MESSAGE/);
  assert.match(forms, /criteriaResolution\.parameters\.map/);
  assert.match(forms, /parameter\.resultType === "number"/);
  assert.match(forms, /deriveProductionParameterStatus/);
  assert.match(forms, /criteriaResolution,/);
  assert.match(forms, /setInspectionRows\([\s\S]{0,260}applyProductionEditorAction/);
  assert.match(forms, /setWasteRows\([\s\S]{0,260}applyProductionEditorAction/);
  assert.match(page, /<FormsView[\s\S]{0,500}bomLines=\{bomLines\}[\s\S]{0,300}personnel=\{workflowPersonnel\}[\s\S]{0,300}productionCriteriaTemplates=\{workflowCriteriaTemplates\}/);
  assert.match(page, /setWorkflowPersonnel\(data\.personnel \?\? \[\]\)/);
  assert.match(page, /setWorkflowCriteriaTemplates\(data\.criteriaTemplates \?\? \[\]\)/);
  assert.match(route, /FROM personnel WHERE id = \? AND is_active = 1/);
  assert.match(route, /parentCounts\.every\(\(value\) => Number\.isInteger\(value\) && value >= 0\)/);
  assert.match(route, /INSERT INTO production_waste_rows/);
  assert.match(route, /INSERT INTO production_in_process_inspections/);
  assert.match(route, /INSERT INTO production_inspection_parameter_results/);
  assert.match(route, /await d1\.batch\(statements\)/);
  assert.match(route, /governance_status = 'Official Controlled Current'/);
  assert.match(route, /erp_ready = 1/);
  assert.match(route, /product_id = \?/);
  assert.match(route, /product_family = \?/);
  assert.match(route, /current\.status = 'active'/);
  assert.match(route, /canonicalizeProductionInspections\(inspections, criteriaResolution\)/);
  assert.match(route, /result_type as resultType/);
  assert.doesNotMatch(forms, /resolveInProcessCriteria\([\s\S]{0,180},\s*\[\]\s*,?\s*\)/);
});
}
