import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const scopedPaths = [
  "../app/api/notifications/route.ts",
  "../app/api/warehouses/route.ts",
  "../app/api/catalog/route.ts",
  "../app/api/production-plans/route.ts",
  "../app/api/production-orders/route.ts",
  "../app/api/workflow-records/route.ts",
  "../db/auth.ts",
];

test("UX-015 six Dossier GETs and Auth reads contain no DDL or bootstrap seed", async () => {
  for (const relativePath of scopedPaths) {
    const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
    const getStart = source.indexOf("export async function GET");
    const postStart = source.indexOf("export async function POST", Math.max(0, getStart));
    const readSource = getStart >= 0
      ? source.slice(getStart, postStart >= 0 ? postStart : source.length)
      : source;
    assert.doesNotMatch(readSource, /CREATE\s+(?:TABLE|INDEX)|ALTER\s+TABLE/i, relativePath);
    assert.doesNotMatch(readSource, /ensureSchema|ensureAuthSchema|ensureApiTokenSchema/, relativePath);
    assert.match(readSource, /getRuntimeD1\(\)/, relativePath);
    assert.doesNotMatch(readSource, /bootstrapCatalogIfEmpty/i, relativePath);
    assert.doesNotMatch(readSource, /syncActionableNotifications/i, relativePath);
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

test("excluded f17d57 BPO12 bootstrap decision is absent without removing legacy Optical seeds", async () => {
  const catalogRoute = await readFile(new URL("../app/api/catalog/route.ts", import.meta.url), "utf8");
  assert.doesNotMatch(catalogRoute, /["`]PRD-BPO12["`]/);
  assert.doesNotMatch(catalogRoute, /["`]BPO12["`]/);
  assert.match(catalogRoute, /code: "BPO-5"/);
  assert.match(catalogRoute, /code: "BPO-10"/);
  assert.match(catalogRoute, /code: "BPO-12"/);
  assert.match(catalogRoute, /action === "initialize-catalog-v1"/);
});
