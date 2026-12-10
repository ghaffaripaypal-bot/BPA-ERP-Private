import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { isAuthenticityBomLine } from "../app/lib/bom-authenticity-policy.mjs";

const routeUrl = new URL("../app/api/catalog/route.ts", import.meta.url);

class D1LikeCatalogState {
  constructor(initial = {}) {
    this.tables = structuredClone({
      products: initial.products ?? [],
      bom_revisions: initial.bom_revisions ?? [],
      bom_lines: initial.bom_lines ?? [],
    });
  }

  prepare(sql) {
    return new D1LikeStatement(this, sql);
  }

  async batch(statements) {
    return Promise.all(statements.map((statement) => statement.run()));
  }
}

class D1LikeStatement {
  constructor(database, sql) {
    this.database = database;
    this.sql = sql.replace(/\s+/g, " ").trim();
    this.values = [];
  }

  bind(...values) {
    this.values = values;
    return this;
  }

  async first() {
    if (this.sql === "SELECT count(*) as total FROM products") {
      return { total: this.database.tables.products.length };
    }
    throw new Error(`Unsupported D1-like first(): ${this.sql}`);
  }

  async run() {
    if (/^INSERT(?: OR IGNORE)? INTO products /.test(this.sql)) {
      let row;
      if (this.sql.includes("VALUES (?, ?, ?, 'تروکار', ?, ?, 'system')")) {
        const [id, code, name, variant, bomStatus] = this.values;
        row = { id, code, name, family: "تروکار", variant, bom_status: bomStatus, is_active: 1 };
      } else if (this.sql.includes("VALUES (?, ?, ?, ?, ?, 'needs_source', 'system')")) {
        const [id, code, name, family, variant] = this.values;
        row = { id, code, name, family, variant, bom_status: "needs_source", is_active: 1 };
      } else if (this.sql.includes("VALUES (?, ?, ?, ?, ?, ?, ?, 'system')")) {
        const [id, code, name, family, variant, bomStatus, isActive] = this.values;
        row = { id, code, name, family, variant, bom_status: bomStatus, is_active: isActive };
      } else {
        throw new Error(`Unsupported products insert: ${this.sql}`);
      }
      if (!this.sql.startsWith("INSERT OR IGNORE") || !this.database.tables.products.some((product) => product.id === row.id || product.code === row.code)) {
        this.database.tables.products.push(row);
      }
      return { success: true };
    }
    if (this.sql.startsWith("INSERT INTO bom_revisions ")) {
      const [id, productId, sourceName] = this.values;
      this.database.tables.bom_revisions.push({
        id,
        product_id: productId,
        revision_no: 1,
        status: "active",
        source_name: sourceName,
        notes: "ورود اولیه از کاردکس‌های ارسالی",
      });
      return { success: true };
    }
    if (this.sql.startsWith("INSERT INTO bom_lines ")) {
      const [id, bomRevisionId, section, itemName, itemCode, quantity, unit] = this.values;
      this.database.tables.bom_lines.push({
        id,
        bom_revision_id: bomRevisionId,
        section,
        item_name: itemName,
        item_code: itemCode,
        quantity,
        unit,
      });
      return { success: true };
    }
    throw new Error(`Unsupported D1-like run(): ${this.sql}`);
  }
}

function extractFunction(routeSource, name) {
  const functionStart = routeSource.indexOf(`async function ${name}(`);
  assert.notEqual(functionStart, -1, `production ${name} helper must exist`);
  const bodyStart = routeSource.indexOf("{", functionStart);
  let depth = 0;
  for (let index = bodyStart; index < routeSource.length; index += 1) {
    if (routeSource[index] === "{") depth += 1;
    if (routeSource[index] === "}") depth -= 1;
    if (depth === 0) return routeSource.slice(functionStart, index + 1);
  }
  assert.fail(`production ${name} helper must be complete`);
}

async function loadCatalogBootstrap() {
  const routeSource = await readFile(routeUrl, "utf8");
  const seedStart = routeSource.indexOf("const seedProducts");
  const seedEnd = routeSource.indexOf("\n];", seedStart) + "\n];".length;
  const pendingStart = routeSource.indexOf("const pendingMasterProducts");
  const pendingEnd = routeSource.indexOf("] as const;", pendingStart) + "] as const;".length;
  assert.ok(seedStart >= 0 && seedEnd > seedStart, "production seedProducts declaration must exist");
  assert.ok(pendingStart >= 0 && pendingEnd > pendingStart, "production pendingMasterProducts declaration must exist");
  const seedDeclaration = routeSource.slice(seedStart, seedEnd).replace("const seedProducts: SeedProduct[]", "const seedProducts");
  const pendingDeclaration = routeSource.slice(pendingStart, pendingEnd).replace("] as const;", "];");
  const helperSource = extractFunction(routeSource, "bootstrapCatalogIfEmpty")
    .replace("d1: D1Database", "d1")
    .replace(".first<{ total: number }>()", ".first()");
  const bootstrapCatalogIfEmpty = Function("isAuthenticityBomLine", `${seedDeclaration}\n${pendingDeclaration}\n${helperSource}\nreturn bootstrapCatalogIfEmpty;`)(isAuthenticityBomLine);
  return { routeSource, bootstrapCatalogIfEmpty };
}

test("fresh catalog bootstrap creates only the official Optical product without a BOM", async () => {
  const { routeSource, bootstrapCatalogIfEmpty } = await loadCatalogBootstrap();
  const database = new D1LikeCatalogState();

  await bootstrapCatalogIfEmpty(database);

  const opticalProducts = database.tables.products.filter((product) => product.code.startsWith("BPO"));
  assert.deepEqual(opticalProducts, [
    {
      id: "PRD-BPO12",
      code: "BPO12",
      name: "تروکار 12 اپتیک",
      family: "تروکار",
      variant: "اپتیک",
      bom_status: "needs_source",
      is_active: 1,
    },
  ]);
  const opticalProductIds = new Set(opticalProducts.map((product) => product.id));
  const opticalRevisions = database.tables.bom_revisions.filter((revision) => opticalProductIds.has(revision.product_id));
  const opticalRevisionIds = new Set(opticalRevisions.map((revision) => revision.id));
  const opticalLines = database.tables.bom_lines.filter((line) => opticalRevisionIds.has(line.bom_revision_id));
  assert.deepEqual(opticalRevisions, []);
  assert.deepEqual(opticalLines, []);
  assert.equal(database.tables.bom_lines.some(line=>isAuthenticityBomLine({itemName:line.item_name,itemCode:line.item_code})),false);
  assert.ok(database.tables.bom_lines.some(line=>line.item_name.startsWith("لیبل محصول")));

  const seedDeclaration = routeSource.slice(
    routeSource.indexOf("const seedProducts"),
    routeSource.indexOf("const pendingMasterProducts"),
  );
  const pendingStart = routeSource.indexOf("const pendingMasterProducts");
  const pendingDeclaration = routeSource.slice(
    pendingStart,
    routeSource.indexOf("] as const;", pendingStart) + "] as const;".length,
  );
  assert.doesNotMatch(seedDeclaration, /BPO-(?:5|10|12)/);
  assert.doesNotMatch(pendingDeclaration, /BPO(?:-|0)?(?:5|10|12)/);
});

test("non-empty catalog with legacy BPO-12 receives no bootstrap mutation", async () => {
  const { routeSource, bootstrapCatalogIfEmpty } = await loadCatalogBootstrap();
  const database = new D1LikeCatalogState({
    products: [
      { id: "LEGACY-BPO-12", code: "BPO-12", name: "تروکار 12 اپتیک", family: "تروکار", variant: "اپتیک", bom_status: "needs_source", is_active: 1 },
      { id: "LEGACY-BPO-5", code: "BPO-5", name: "Legacy Optical 5", family: "تروکار", variant: "اپتیک", bom_status: "needs_source", is_active: 1 },
      { id: "LEGACY-BPO-10", code: "BPO-10", name: "Legacy Optical 10", family: "تروکار", variant: "اپتیک", bom_status: "needs_source", is_active: 0 },
      { id: "PRD-BPD-5", code: "BPD-5", name: "تروکار 5 دوقلو", family: "تروکار", variant: "دوقلو", bom_status: "ready", is_active: 1 },
    ],
    bom_revisions: [{ id: "BOM-BPD-5-1", product_id: "PRD-BPD-5", revision_no: 1, status: "active" }],
    bom_lines: [{ id: "LINE-BPD-5-1", bom_revision_id: "BOM-BPD-5-1", item_name: "شفت سایز 5" }],
  });
  const before = structuredClone(database.tables);

  await bootstrapCatalogIfEmpty(database);

  assert.deepEqual(database.tables, before, "all real catalog tables stay byte-for-byte equivalent in non-empty state");
  assert.equal(database.tables.products.find((product) => product.id === "LEGACY-BPO-12")?.code, "BPO-12");
  assert.equal(database.tables.products.filter((product) => product.code === "BPO12").length, 0);
  assert.deepEqual(database.tables.products.filter((product) => ["BPO-5", "BPO-10"].includes(product.code)).map((product) => product.code), ["BPO-5", "BPO-10"]);
  assert.equal(database.tables.bom_revisions.some((revision) => revision.product_id.startsWith("LEGACY-BPO")), false);
  assert.equal(database.tables.bom_lines.some((line) => line.bom_revision_id.startsWith("BOM-BPO")), false);

  const readRoute = routeSource.slice(
    routeSource.indexOf("export async function GET"),
    routeSource.indexOf("export async function POST"),
  );
  const writeRoute = routeSource.slice(routeSource.indexOf("export async function POST"));
  assert.doesNotMatch(readRoute, /bootstrapCatalogIfEmpty|INSERT|UPDATE|DELETE|CREATE|ALTER/);
  assert.match(writeRoute, /action === "initialize-catalog-v1"/);
  assert.match(writeRoute, /await bootstrapCatalogIfEmpty\(d1\)/);
  assert.doesNotMatch(writeRoute, /UPDATE products SET code/);
});

test("product forms use neutral official product placeholders", async () => {
  const sources = await Promise.all(["../app/page.tsx", "../app/components/workspaces/BomView.tsx"].map(file => readFile(new URL(file, import.meta.url), "utf8")));
  const page = sources.join("\n");
  const placeholders = [...page.matchAll(/placeholder="([^"]*)"/g)].map((match) => match[1]);

  assert.equal(placeholders.filter((value) => value === "کد رسمی محصول").length, 2);
  assert.equal(placeholders.filter((value) => value === "نام رسمی محصول").length, 2);
  assert.equal(placeholders.some((value) => /BPO-(?:5|10)/.test(value)), false);
});
