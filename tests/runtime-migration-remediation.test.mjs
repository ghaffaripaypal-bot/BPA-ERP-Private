import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const logicalBaselineVersion = "0044-controlled-runtime-schema";
const freshBaselineMarker = "fresh-chain";
const driftBaselineMarker = "production-runtime-drift";

const runtimeOnlyColumns = [
  ["factory_users", "mobile"],
  ["factory_users", "last_seen_at"],
  ["bom_revisions", "bom_name"],
  ["bom_lines", "catalog_item_id"],
  ["production_orders", "completed_date"],
  ["production_orders", "completed_by_name"],
  ["production_orders", "closed_at"],
  ["purchase_requests", "approval_comment"],
  ["purchase_requests", "attachment_name"],
  ["purchase_requests", "attachment_type"],
  ["purchase_requests", "attachment_data"],
];

async function migrationFiles(directory, maximum = Number.POSITIVE_INFINITY) {
  const names = await readdir(new URL(`../${directory}/`, import.meta.url));
  return names
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .filter((name) => Number(name.slice(0, 4)) <= maximum)
    .sort();
}

async function readMigration(directory, name) {
  return readFile(new URL(`../${directory}/${name}`, import.meta.url), "utf8");
}

function migrationName(database, name) {
  return database.prepare("SELECT name FROM d1_migrations WHERE name = ?").get(name);
}

async function applyMigrations(database, directory, maximum = Number.POSITIVE_INFINITY) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS d1_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  const applied = [];
  for (const name of await migrationFiles(directory, maximum)) {
    if (migrationName(database, name)) continue;
    const sql = await readMigration(directory, name);
    database.exec("BEGIN IMMEDIATE");
    try {
      database.exec(sql);
      database.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(name);
      database.exec("COMMIT");
      applied.push(name);
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }
  return applied;
}

function tableColumns(database, table) {
  return new Set(database.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
}

function baseline(database) {
  return {
    ...database.prepare(`
      SELECT logical_version, baseline_marker
      FROM schema_migration_baselines
      WHERE logical_version = ?
    `).get(logicalBaselineVersion),
  };
}

function purchaseBusinessRows(database) {
  return database.prepare(`
    SELECT id, request_no, status, subject, warehouse_id, supplier_name, priority,
      items, notes, attachment_url, requested_by_user_id, requested_by_name,
      approved_by_user_id, approved_by_name, approved_at, buyer_user_id, buyer_name,
      purchased_at, received_at, created_at
    FROM purchase_requests
    ORDER BY id
  `).all().map((row) => ({ ...row }));
}

function seedPurchaseRows(database) {
  const insert = database.prepare(`
    INSERT INTO purchase_requests (
      id, request_no, status, subject, warehouse_id, supplier_name, priority,
      items, notes, attachment_url, requested_by_user_id, requested_by_name,
      approved_by_user_id, approved_by_name, approved_at, buyer_user_id, buyer_name,
      purchased_at, received_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (let index = 1; index <= 8; index += 1) {
    insert.run(
      `purchase-${index}`,
      `PR-SYNTH-${index}`,
      index % 2 === 0 ? "approved" : "pending",
      `Synthetic subject ${index}`,
      `warehouse-${index % 3}`,
      `Synthetic supplier ${index}`,
      index % 3 === 0 ? "high" : "normal",
      JSON.stringify([{ catalogItemId: `synthetic-item-${index}`, quantity: index }]),
      `Synthetic note ${index}`,
      `synthetic://${index}`,
      `requester-${index % 2}`,
      `Synthetic requester ${index % 2}`,
      `approver-${index}`,
      `Synthetic approver ${index}`,
      `2026-08-${String(index).padStart(2, "0")}`,
      `buyer-${index}`,
      `Synthetic buyer ${index}`,
      `2026-08-${String(index + 8).padStart(2, "0")}`,
      `2026-08-${String(index + 16).padStart(2, "0")}`,
      `2026-08-${String(index).padStart(2, "0")} 09:00:00`,
    );
  }
}

function seedProductionHistory(database) {
  database.prepare(`
    INSERT INTO workflow_records (
      id, form_type, plan_id, plan_code, work_order_code, product_name, work_date,
      total_count, accepted_count, repaired_count, inspection_details,
      created_by_user_id, created_by_name
    ) VALUES (?, 'production', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    "workflow-production-history",
    "plan-history",
    "PLAN-HISTORY",
    "WO-HISTORY",
    "Historical product",
    "1405/06/01",
    12,
    11,
    1,
    '[{"legacy":true}]',
    "user-history",
    "Historical user",
  );
  database.prepare(`
    INSERT INTO qc_templates (id, name, stage, product_pattern, source_type)
    VALUES (?, ?, ?, ?, ?)
  `).run("template-history", "Historical candidate", "in_process", "Historical product", "production");
}

function assertIdempotencyIndexSemantics(database) {
  const insert = database.prepare(`
    INSERT INTO purchase_requests (id, request_no, subject, requested_by_user_id, requested_by_name, idempotency_key)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insert.run("empty-1", "PR-EMPTY-1", "Empty one", "requester-a", "Requester A", "");
  insert.run("empty-2", "PR-EMPTY-2", "Empty two", "requester-a", "Requester A", "");
  insert.run("key-a", "PR-KEY-A", "Key A", "requester-a", "Requester A", "same-key");
  assert.throws(
    () => insert.run("key-a-duplicate", "PR-KEY-A-DUP", "Duplicate", "requester-a", "Requester A", "same-key"),
    /UNIQUE constraint failed/i,
  );
  insert.run("key-b", "PR-KEY-B", "Key B", "requester-b", "Requester B", "same-key");
}

test("0044 maps all eleven runtime-only columns and proves 0000-0042 do not declare them", async () => {
  assert.equal(runtimeOnlyColumns.length, 11);
  const database = new DatabaseSync(":memory:");
  try {
    const files = await migrationFiles("drizzle", 42);
    const source = (await Promise.all(files.map((name) => readMigration("drizzle", name)))).join("\n");
    await applyMigrations(database, "drizzle", 42);
    for (const [table, column] of runtimeOnlyColumns) {
      assert.doesNotMatch(
        source,
        new RegExp(`ALTER\\s+TABLE\\s+[\\x60"]?${table}[\\x60"]?\\s+ADD\\s+[\\x60"]?${column}[\\x60"]?`, "i"),
        `${table}.${column}`,
      );
      assert.equal(tableColumns(database, table).has(column), false, `${table}.${column}`);
    }
  } finally {
    database.close();
  }
});

test("fresh migration chain adds the runtime boundary, idempotency index, and fresh marker", async () => {
  const database = new DatabaseSync(":memory:");
  try {
    await applyMigrations(database, "drizzle");
    for (const [table, column] of runtimeOnlyColumns) {
      assert.equal(tableColumns(database, table).has(column), true, `${table}.${column}`);
    }
    assert.equal(tableColumns(database, "purchase_requests").has("idempotency_key"), true);
    assert.ok(database.prepare("SELECT name FROM sqlite_schema WHERE type = 'index' AND name = ?").get("idx_purchase_request_requester_idempotency"));
    assert.deepEqual(baseline(database), {
      logical_version: logicalBaselineVersion,
      baseline_marker: freshBaselineMarker,
    });
    assertIdempotencyIndexSemantics(database);
  } finally {
    database.close();
  }
});

test("production-drift track preserves eight business rows, leaves unverified 0043 candidate unchanged, and adds only the missing boundary", async () => {
  const database = new DatabaseSync(":memory:");
  try {
    await applyMigrations(database, "drizzle", 42);
    const fresh0044 = await readMigration("drizzle", "0044_controlled_runtime_schema.sql");
    const bom0118 = await readMigration("drizzle", "0118_bom_revision_source_columns.sql");
    const runtimeAlters = [...(fresh0044 + "\n" + bom0118).matchAll(/^ALTER TABLE[^\r\n]*;/gim)]
      .map(([statement]) => statement)
      .filter((statement) => !/idempotency_key/i.test(statement));
    assert.equal(runtimeAlters.length, 11);
    for (const alter of runtimeAlters) database.exec(alter);

    seedPurchaseRows(database);
    const rowsBefore = purchaseBusinessRows(database);
    seedProductionHistory(database);
    const workflowBefore = { ...database.prepare("SELECT * FROM workflow_records WHERE id = ?").get("workflow-production-history") };
    database.prepare(`
      INSERT INTO inventory_catalog (id, code, name, barcode, created_by_user_id, created_by_name)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run("catalog-pa-bf-23-candidate", "ITM-E72434FC", "Synthetic PA-BF-23 candidate", "", "synthetic", "Synthetic");

    assert.deepEqual(await applyMigrations(database, "drizzle-production-drift"), [
      "0043_pa_bf_23_catalog_code.sql",
      "0044_controlled_runtime_schema.sql",
      "0045_production_inspection_children.sql",
    ]);

    assert.deepEqual(
      { ...database.prepare("SELECT code, barcode FROM inventory_catalog WHERE id = ?").get("catalog-pa-bf-23-candidate") },
      { code: "ITM-E72434FC", barcode: "" },
    );
    assert.deepEqual(purchaseBusinessRows(database), rowsBefore);
    const workflowAfter = { ...database.prepare("SELECT * FROM workflow_records WHERE id = ?").get("workflow-production-history") };
    assert.deepEqual(
      Object.fromEntries(Object.entries(workflowAfter).filter(([key]) => !["operator_personnel_id", "operator_name_snapshot"].includes(key))),
      workflowBefore,
    );
    assert.equal(workflowAfter.operator_personnel_id, "");
    assert.equal(workflowAfter.operator_name_snapshot, "");
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM production_waste_rows").get().count, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM production_in_process_inspections").get().count, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM production_inspection_parameter_results").get().count, 0);
    assert.deepEqual(
      { ...database.prepare("SELECT governance_status, erp_ready, product_id, product_family FROM qc_templates WHERE id = ?").get("template-history") },
      { governance_status: "Candidate", erp_ready: 0, product_id: "", product_family: "" },
    );
    assert.equal(tableColumns(database, "purchase_requests").has("idempotency_key"), true);
    assert.ok(database.prepare("SELECT name FROM sqlite_schema WHERE type = 'index' AND name = ?").get("idx_purchase_request_requester_idempotency"));
    assert.deepEqual(baseline(database), {
      logical_version: logicalBaselineVersion,
      baseline_marker: driftBaselineMarker,
    });
    assertIdempotencyIndexSemantics(database);
  } finally {
    database.close();
  }
});

test("framework rerun skips recorded migration names while direct 0044 rerun remains an error", async () => {
  const database = new DatabaseSync(":memory:");
  try {
    await applyMigrations(database, "drizzle");
    assert.deepEqual(await applyMigrations(database, "drizzle"), []);
    const fresh0044 = await readMigration("drizzle", "0044_controlled_runtime_schema.sql");
    assert.throws(
      () => database.exec(fresh0044),
      /duplicate column name/i,
    );
  } finally {
    database.close();
  }
});

test("production-drift framework lists 0045 once and skips it on rerun", async () => {
  const database = new DatabaseSync(":memory:");
  try {
    await applyMigrations(database, "drizzle", 42);
    const fresh0044 = await readMigration("drizzle", "0044_controlled_runtime_schema.sql");
    const bom0118 = await readMigration("drizzle", "0118_bom_revision_source_columns.sql");
    const runtimeAlters = [...(fresh0044 + "\n" + bom0118).matchAll(/^ALTER TABLE[^\r\n]*;/gim)]
      .map(([statement]) => statement)
      .filter((statement) => !/idempotency_key/i.test(statement));
    for (const alter of runtimeAlters) database.exec(alter);
    assert.deepEqual(await applyMigrations(database, "drizzle-production-drift"), [
      "0043_pa_bf_23_catalog_code.sql",
      "0044_controlled_runtime_schema.sql",
      "0045_production_inspection_children.sql",
    ]);
    assert.deepEqual(await applyMigrations(database, "drizzle-production-drift"), []);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM d1_migrations WHERE name = ?").get("0045_production_inspection_children.sql").count, 1);
  } finally {
    database.close();
  }
});

test("canonical and production-drift 0043/0045 are byte-identical and the migration-only config selects the drift directory", async () => {
  const [canonical0043, drift0043, canonical0045, drift0045, config] = await Promise.all([
    readMigration("drizzle", "0043_pa_bf_23_catalog_code.sql"),
    readMigration("drizzle-production-drift", "0043_pa_bf_23_catalog_code.sql"),
    readMigration("drizzle", "0045_production_inspection_children.sql"),
    readMigration("drizzle-production-drift", "0045_production_inspection_children.sql"),
    readFile(new URL("../wrangler.migrations.production-drift.jsonc", import.meta.url), "utf8"),
  ]);
  assert.equal(drift0043, canonical0043);
  assert.equal(drift0045, canonical0045);
  assert.match(config, /"migrations_dir"\s*:\s*"drizzle-production-drift"/);
  assert.doesNotMatch(config, /"assets"|"triggers"|"r2_buckets"/);
});


test("combined 0044 and 0118 chain installs BOM columns once at their canonical revision", async () => {
  const database = new DatabaseSync(":memory:");
  try {
    await applyMigrations(database, "drizzle", 44);
    assert.equal(tableColumns(database, "bom_revisions").has("bom_name"), false);
    assert.equal(tableColumns(database, "bom_lines").has("catalog_item_id"), false);
    await applyMigrations(database, "drizzle");
    for (const [table, column] of [["bom_revisions", "bom_name"], ["bom_lines", "catalog_item_id"]]) {
      const fields = database.prepare("PRAGMA table_info(" + table + ")").all().filter(row => row.name === column);
      assert.equal(fields.length, 1);
      assert.equal(fields[0].type, "TEXT");
      assert.equal(fields[0].notnull, 1);
      assert.equal(fields[0].dflt_value, "''");
    }
    assert.deepEqual(await applyMigrations(database, "drizzle"), []);
  } finally {
    database.close();
  }
});
