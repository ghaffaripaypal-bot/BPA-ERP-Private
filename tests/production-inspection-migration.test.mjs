import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

async function migrationFiles(maximum = Number.POSITIVE_INFINITY) {
  return (await readdir(new URL("../drizzle/", import.meta.url)))
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .filter((name) => Number(name.slice(0, 4)) <= maximum)
    .sort();
}

async function apply(database, minimum = 0, maximum = Number.POSITIVE_INFINITY) {
  for (const name of await migrationFiles(maximum)) {
    if (Number(name.slice(0, 4)) < minimum) continue;
    database.exec(await readFile(new URL(`../drizzle/${name}`, import.meta.url), "utf8"));
  }
}

function columns(database, table) {
  return new Set(database.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name));
}

test("0045 fresh chain creates additive normalized production evidence schema", async () => {
  const database = new DatabaseSync(":memory:");
  try {
    await apply(database);
    assert.equal(columns(database, "workflow_records").has("operator_personnel_id"), true);
    assert.equal(columns(database, "workflow_records").has("operator_name_snapshot"), true);
    assert.equal(columns(database, "qc_inspections").has("source_operator_personnel_id"), true);
    for (const column of ["governance_status", "erp_ready", "product_id", "product_family"]) {
      assert.equal(columns(database, "qc_templates").has(column), true, `qc_templates.${column}`);
    }
    for (const table of [
      "production_waste_rows",
      "production_in_process_inspections",
      "production_inspection_parameter_results",
    ]) {
      assert.ok(database.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = ?").get(table), table);
    }
    for (const index of [
      "idx_production_waste_workflow_order",
      "idx_production_inspection_workflow_order",
      "idx_production_parameter_inspection_order",
      "idx_qc_templates_official_product",
    ]) {
      assert.ok(database.prepare("SELECT name FROM sqlite_schema WHERE type = 'index' AND name = ?").get(index), index);
    }
    const foreignKeys = {
      production_waste_rows: database.prepare("PRAGMA foreign_key_list(production_waste_rows)").all(),
      production_in_process_inspections: database.prepare("PRAGMA foreign_key_list(production_in_process_inspections)").all(),
      production_inspection_parameter_results: database.prepare("PRAGMA foreign_key_list(production_inspection_parameter_results)").all(),
    };
    assert.equal(foreignKeys.production_waste_rows.some((row) => row.table === "workflow_records" && row.on_delete === "RESTRICT"), true);
    assert.equal(foreignKeys.production_in_process_inspections.some((row) => row.table === "workflow_records" && row.on_delete === "RESTRICT"), true);
    assert.equal(foreignKeys.production_in_process_inspections.some((row) => row.table === "personnel" && row.on_delete === "RESTRICT"), true);
    assert.equal(foreignKeys.production_inspection_parameter_results.some((row) => row.table === "production_in_process_inspections" && row.on_delete === "RESTRICT"), true);
  } finally {
    database.close();
  }
});

test("0045 upgrades a pre-migration fixture without backfilling invented children", async () => {
  const database = new DatabaseSync(":memory:");
  try {
    await apply(database, 0, 44);
    database.prepare(`INSERT INTO workflow_records (
      id, form_type, plan_id, plan_code, work_order_code, product_name, work_date,
      total_count, accepted_count, repaired_count, inspection_details,
      created_by_user_id, created_by_name
    ) VALUES (?, 'production', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run("WF-HISTORICAL", "PLAN-1", "P-1", "WO-1", "Legacy product", "1405/06/01", 10, 9, 1, '[{"legacy":true}]', "USER-1", "Legacy User");
    database.prepare(`INSERT INTO qc_inspections (
      id, inspection_no, template_id, template_name, stage, product_name,
      source_operator, result, inspected_by_user_id, inspected_by_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run("QC-HISTORICAL", "QI-HISTORICAL", "QCT-1", "Legacy template", "in_process",
        "Legacy product", "Legacy free text", "pass", "USER-1", "Legacy User");
    database.prepare(`INSERT INTO qc_templates (id, name, stage, product_pattern, source_type)
      VALUES (?, ?, ?, ?, ?)`)
      .run("QCT-CANDIDATE", "Candidate legacy", "in_process", "Legacy product", "production");

    await apply(database, 45, 45);
    const parent = { ...database.prepare("SELECT id, inspection_details, operator_personnel_id, operator_name_snapshot FROM workflow_records WHERE id = ?").get("WF-HISTORICAL") };
    assert.deepEqual(parent, {
      id: "WF-HISTORICAL",
      inspection_details: '[{"legacy":true}]',
      operator_personnel_id: "",
      operator_name_snapshot: "",
    });
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM production_waste_rows").get().count, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM production_in_process_inspections").get().count, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM production_inspection_parameter_results").get().count, 0);
    assert.deepEqual(
      { ...database.prepare("SELECT source_operator, source_operator_personnel_id FROM qc_inspections WHERE id = ?").get("QC-HISTORICAL") },
      { source_operator: "Legacy free text", source_operator_personnel_id: "" },
    );
    assert.deepEqual(
      { ...database.prepare("SELECT governance_status, erp_ready, product_id, product_family FROM qc_templates WHERE id = ?").get("QCT-CANDIDATE") },
      { governance_status: "Candidate", erp_ready: 0, product_id: "", product_family: "" },
    );
  } finally {
    database.close();
  }
});

test("canonical and production-drift 0045 migrations are byte-identical", async () => {
  const [canonical, drift] = await Promise.all([
    readFile(new URL("../drizzle/0045_production_inspection_children.sql", import.meta.url), "utf8"),
    readFile(new URL("../drizzle-production-drift/0045_production_inspection_children.sql", import.meta.url), "utf8"),
  ]);
  assert.equal(drift, canonical);
  assert.doesNotMatch(canonical, /^\s*(?:UPDATE|DELETE)\b/im);
});
