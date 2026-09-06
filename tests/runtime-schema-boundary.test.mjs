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
