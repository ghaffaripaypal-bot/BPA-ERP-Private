import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const routes = [
  "../app/api/qc-inspections/route.ts",
  "../app/api/notifications/route.ts",
  "../app/api/production-plans/route.ts",
  "../app/api/production-orders/route.ts",
  "../app/api/workflow-records/route.ts",
  "../app/api/warehouses/route.ts",
  "../app/api/catalog/route.ts",
];

test("authenticated GET handlers are runtime-D1 reads without schema or data writes", async () => {
  for (const relativePath of routes) {
    const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
    const getStart = source.indexOf("export async function GET");
    const postStart = source.indexOf("export async function POST", getStart);
    assert.notEqual(getStart, -1, relativePath);
    const getSource = source.slice(getStart, postStart < 0 ? source.length : postStart);
    assert.match(getSource, /getRuntimeD1\(\)/, relativePath);
    assert.doesNotMatch(getSource, /ensureSchema|bootstrap|syncActionableNotifications/i, relativePath);
    assert.doesNotMatch(getSource, /CREATE\s+(?:TABLE|INDEX)|ALTER\s+TABLE|INSERT\s+|UPDATE\s+|DELETE\s+|REPLACE\s+/i, relativePath);
  }
});

// Preserve master-only regression cases during release integration.
{
const { default: assert } = await import("node:assert/strict");
const { readFile } = await import("node:fs/promises");
const { default: test } = await import("node:test");
const scopedPaths = [
  "../app/api/admin/users/route.ts",
  "../app/api/purchase-requests/route.ts",
  "../app/api/warehouses/route.ts",
  "../app/api/catalog/route.ts",
  "../app/api/production-plans/route.ts",
  "../app/api/production-orders/route.ts",
  "../app/api/module-records/route.ts",
  "../app/api/workflow-records/route.ts",
  "../app/api/injection-material-requests/route.ts",
  "../app/api/nonconformities/route.ts",
  "../db/auth.ts",
];
test("UX-015 scoped runtime sources contain no DDL or bootstrap seed", async () => {
  for (const relativePath of scopedPaths) {
    const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
    const getStart = source.indexOf("export async function GET");
    const postStart = source.indexOf("export async function POST", Math.max(0, getStart));
    const readSource = getStart >= 0
      ? source.slice(getStart, postStart >= 0 ? postStart : source.length)
      : source;
    assert.doesNotMatch(source, /CREATE\s+(?:TABLE|INDEX)|ALTER\s+TABLE/i, relativePath);
    assert.doesNotMatch(source, /ensureSchema|ensureAuthSchema|ensureApiTokenSchema/, relativePath);
    assert.doesNotMatch(readSource, /bootstrapCatalogIfEmpty/i, relativePath);
    assert.doesNotMatch(readSource, /INSERT\s+OR\s+IGNORE\s+INTO\s+(?:factory_users|warehouses|products|bom_revisions|bom_lines)/i, relativePath);
  }
});

test("UX-015 uses explicit versioned migration baselines and emits a clear missing-schema error", async () => {
  const [runtime, freshMigration, driftMigration, driftConfig, doc, loginRoute, meRoute, catalogRoute] = await Promise.all([
    readFile(new URL("../db/runtime-schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0044_controlled_runtime_schema.sql", import.meta.url), "utf8"),
    readFile(new URL("../drizzle-production-drift/0044_controlled_runtime_schema.sql", import.meta.url), "utf8"),
    readFile(new URL("../wrangler.migrations.production-drift.jsonc", import.meta.url), "utf8"),
    readFile(new URL("../docs/operations/runtime-schema-remediation.md", import.meta.url), "utf8"),
    readFile(new URL("../app/api/auth/login/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/auth/me/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/catalog/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(runtime, /RUNTIME_SCHEMA_MISSING/);
  assert.match(runtime, /no such (?:table|column)/i);
  assert.match(freshMigration, /idempotency_key/i);
  assert.match(freshMigration, /fresh-chain/);
  assert.match(driftMigration, /production-runtime-drift/);
  assert.doesNotMatch(driftMigration, /ADD `mobile`|ADD `last_seen_at`|ADD `bom_name`|ADD `catalog_item_id`/);
  assert.match(driftConfig, /"migrations_dir"\s*:\s*"drizzle-production-drift"/);
  assert.match(doc, /Preflight/i);
  assert.match(doc, /Fresh/);
  assert.match(doc, /Production-drift/);
  assert.match(doc, /Rollback/i);
  assert.match(doc, /deferred/i);
  assert.match(doc, /Production\/D1/i);
  assert.match(loginRoute, /runtimeSchemaErrorMessage/);
  assert.match(loginRoute, /RUNTIME_SCHEMA_MISSING[\s\S]{0,180}status: 503/);
  assert.match(meRoute, /runtimeSchemaErrorMessage/);
  assert.match(meRoute, /RUNTIME_SCHEMA_MISSING[\s\S]{0,180}503/);
  assert.match(catalogRoute, /action === "initialize-catalog-v1"[\s\S]{0,180}requireRolePermission\(user, "admin", "edit"\)/);
});
}
