import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createServer } from "vite";

const baselineCommit = "649d46b";
const endpoints = [
  ["notifications", "app/api/notifications/route.ts"],
  ["production-plans", "app/api/production-plans/route.ts"],
  ["production-orders", "app/api/production-orders/route.ts"],
  ["workflow-records", "app/api/workflow-records/route.ts"],
  ["warehouses", "app/api/warehouses/route.ts"],
  ["catalog", "app/api/catalog/route.ts"],
];
const owner = {
  id: "usr-milad-zamani",
  username: "benchmark-owner",
  displayName: "Benchmark Owner",
  roleTitle: "ادمین سیستم",
  email: "",
  mobile: "",
  avatarKey: "",
  mustChangePin: 0,
  permissions: [],
};

let activeD1;
const virtualRuntime = `
  export const RUNTIME_SCHEMA_MISSING = "RUNTIME_SCHEMA_MISSING";
  export const getRuntimeD1 = () => globalThis.__BPA_BENCH_D1;
  export const runtimeSchemaErrorMessage = (error, fallback) => error instanceof Error ? error.message : fallback;
`;
const virtualDb = `export const getD1 = () => globalThis.__BPA_BENCH_D1;`;
const virtualAuth = `
  const owner = ${JSON.stringify(owner)};
  export async function requireSessionUser() {
    const d1 = globalThis.__BPA_BENCH_D1;
    await d1.prepare("SELECT BENCHMARK_AUTH_USER").first();
    await d1.prepare("SELECT BENCHMARK_AUTH_PERMISSIONS").all();
    return owner;
  }
  export const getSessionUser = requireSessionUser;
  export const requireRolePermission = async () => {};
  export const hasRolePermission = async () => true;
  export const isSystemOwner = (user) => user?.id === "usr-milad-zamani";
  export const isProductionManager = isSystemOwner;
  export const isProductionPlanner = () => true;
  export const canViewProductionData = () => true;
  export const roleAllowsWorkflow = () => true;
`;
const virtualAudit = `export async function writeAudit() {}`;
const virtualInspection = `
  export const canonicalizeProductionInspections = (rows) => rows;
  export const resolveInProcessCriteria = () => ({ status: "ready", template: null });
  export const validateProductionChildren = () => ({ ok: true });
`;

function benchmarkPlugin() {
  return {
    name: "bpa-auth-read-boundary-benchmark",
    enforce: "pre",
    resolveId(source) {
      const normalized = source.replaceAll("\\\\", "/");
      if (/(^|\/)db\/runtime-schema$/.test(normalized)) return "\0bench-runtime";
      if (/(^|\/)db\/auth$/.test(normalized)) return "\0bench-auth";
      if (/(^|\/)db\/audit$/.test(normalized)) return "\0bench-audit";
      if (/(^|\/)db$/.test(normalized) || /(^|\/)db\/index$/.test(normalized)) return "\0bench-db";
      if (/lib\/production-inspection(?:\.mjs)?$/.test(normalized)) return "\0bench-inspection";
      return null;
    },
    load(id) {
      if (id === "\0bench-runtime") return virtualRuntime;
      if (id === "\0bench-auth") return virtualAuth;
      if (id === "\0bench-audit") return virtualAudit;
      if (id === "\0bench-db") return virtualDb;
      if (id === "\0bench-inspection") return virtualInspection;
      return null;
    },
  };
}

function repeated(count, create) {
  return Array.from({ length: count }, (_, index) => create(index));
}

function fixtureRows(sql, scale) {
  const large = scale === "large";
  const factor = large ? 100 : 1;
  const limitMatch = sql.match(/\bLIMIT\s+(\d+)/i);
  const limited = (count) => Math.min(count * factor, limitMatch ? Number(limitMatch[1]) : Number.POSITIVE_INFINITY);
  const timestamp = "2026-09-02 09:00:00";
  if (/BENCHMARK_AUTH_PERMISSIONS/.test(sql)) return [];
  if (/FROM user_notifications/i.test(sql)) return repeated(limited(100), (i) => ({ id: `N-${i}`, title: `N${i}`, detail: "d", targetView: "dashboard", isRead: 0, readAt: "", createdAt: timestamp }));
  if (/FROM production_plans/i.test(sql)) return repeated(limited(80), (i) => ({ id: `PLAN-${i}`, planCode: `AP-${i}`, planBatchCode: `AP-${i}`, planMonth: "1405-06", productName: "P", bomRevisionId: "BOM-1", bomRevisionNo: 1, targetCount: 100, startDate: "2026-09-01", dueDate: "2026-09-30", lotNumber: "L", priority: "normal", status: "active", notes: "", createdByUserId: owner.id, createdByName: owner.displayName, createdAt: timestamp }));
  if (/FROM production_orders/i.test(sql)) return repeated(limited(80), (i) => ({ id: `ORDER-${i}`, orderCode: `PO-${i}`, planId: `PLAN-${i}`, planCode: `AP-${i}`, productName: "P", bomRevisionId: "BOM-1", bomRevisionNo: 1, workDate: "2026-09-02", lotNumber: "L", targetCount: 10, responsibleName: "R", completedDate: "", completedByName: "", closedAt: "", status: "released", notes: "", createdByUserId: owner.id, createdByName: owner.displayName, createdAt: timestamp }));
  if (/FROM factory_users/i.test(sql)) return repeated(limited(20), (i) => ({ id: `U-${i}`, displayName: `User ${i}`, roleTitle: "سرپرست تولید", isActive: 1 }));
  if (/FROM workflow_records/i.test(sql)) return repeated(limited(40), (i) => ({ id: `WR-${i}`, formType: "production", planId: `PLAN-${i}`, planCode: `AP-${i}`, workOrderCode: `PO-${i}`, productName: "P", bomRevisionId: "BOM-1", bomRevisionNo: 1, workDate: "2026-09-02", shift: "1", totalCount: 10, acceptedCount: 10, repairedCount: 0, scrapCount: 0, rejectedCount: 0, operatorPersonnelId: "PER-1", operatorNameSnapshot: "Operator", createdAt: timestamp }));
  if (/FROM production_waste_rows/i.test(sql)) return repeated(80 * factor, (i) => ({ id: `W-${i}`, workflowRecordId: `WR-${i % 40}`, sortOrder: i, itemName: "Item", quantity: 1, reason: "", createdAt: timestamp }));
  if (/FROM production_in_process_inspections/i.test(sql)) return repeated(80 * factor, (i) => ({ id: `I-${i}`, workflowRecordId: `WR-${i % 40}`, sortOrder: i, productNameSnapshot: "P", productFamilySnapshot: "F", operatorPersonnelId: "PER-1", operatorNameSnapshot: "Operator", inspectionTime: "09:00", cumulativeTotalCount: 10, sampleCount: 1, healthyCount: 1, rejectedCount: 0, result: "healthy", notes: "", criteriaTemplateId: "QT-1", criteriaTemplateNameSnapshot: "Q", createdAt: timestamp }));
  if (/FROM production_inspection_parameter_results/i.test(sql)) return repeated(160 * factor, (i) => ({ id: `IP-${i}`, inspectionId: `I-${i % (80 * factor)}`, sortOrder: i, criteriaTemplateId: "QT-1", criterionId: `C-${i}`, criterionSnapshot: "criterion", specificationSnapshot: "spec", resultValue: "ok", status: "healthy", notes: "", createdAt: timestamp }));
  if (/FROM personnel/i.test(sql)) return repeated(20 * factor, (i) => ({ id: `PER-${i}`, personnelNo: `${i}`, fullName: `Person ${i}`, department: "Production", jobTitle: "Operator" }));
  if (/FROM qc_templates/i.test(sql)) return repeated(4 * factor, (i) => ({ id: `QT-${i}`, name: `Template ${i}`, governanceStatus: "Official Controlled Current", ready: 1, productId: `P-${i}`, productFamily: "F" }));
  if (/FROM qc_template_items/i.test(sql)) return repeated(16 * factor, (i) => ({ id: `QI-${i}`, templateId: `QT-${i % (4 * factor)}`, criterion: "C", specification: "S", resultType: "text", minValue: 0, maxValue: 0, unit: "", isRequired: 1 }));
  if (/FROM warehouses/i.test(sql)) return repeated(8 * factor, (i) => ({ id: `WH-${i}`, code: `WH${i}`, name: `Warehouse ${i}`, warehouseType: "raw", keeperUserId: owner.id, keeperName: owner.displayName, isActive: 1, createdByUserId: owner.id, createdAt: timestamp }));
  if (/FROM inventory_items/i.test(sql)) return repeated(80 * factor, (i) => ({ id: `ITEM-${i}`, warehouseId: `WH-${i % (8 * factor)}`, catalogItemId: `CAT-${i % (80 * factor)}`, itemName: `Item ${i}`, barcode: "", itemCategory: "raw", unit: "عدد", supplier: "", lotNumber: "L", currentQty: 10, minQty: 1, reorderQty: 5, lastMovementAt: timestamp, createdAt: timestamp }));
  if (/FROM inventory_movements/i.test(sql)) return repeated(limited(100), (i) => ({ id: `MOVE-${i}`, movementType: "in", warehouseId: `WH-${i % (8 * factor)}`, warehouseName: "W", itemId: `ITEM-${i}`, itemName: `Item ${i}`, unit: "عدد", quantity: 1, supplier: "", lotNumber: "L", movementDate: "2026-09-02", requesterUserId: "", requesterName: "", delivererUserId: "", delivererName: "", keeperUserId: owner.id, keeperName: owner.displayName, referenceNo: "", notes: "", createdByUserId: owner.id, createdByName: owner.displayName, createdAt: timestamp }));
  if (/FROM warehouse_user_access/i.test(sql)) return repeated(8 * factor, (i) => ({ warehouseId: `WH-${i}`, userId: owner.id, canView: 1, canRecord: 1, canEdit: 1, canApprove: 1, updatedAt: timestamp }));
  if (/FROM inventory_catalog/i.test(sql)) return repeated(80 * factor, (i) => ({ id: `CAT-${i}`, code: `C${i}`, name: `Item ${i}`, category: "raw", baseUnit: "عدد", barcode: "", description: "", isActive: 1, createdByName: owner.displayName, createdAt: timestamp, updatedAt: timestamp }));
  if (/FROM stock_reservations/i.test(sql)) return repeated(40 * factor, (i) => ({ warehouseId: `WH-${i % (8 * factor)}`, catalogItemId: `CAT-${i}`, itemName: `Item ${i}`, reservedQty: 1 }));
  if (/FROM products/i.test(sql)) return repeated(20 * factor, (i) => ({ id: `P-${i}`, code: `P${i}`, name: `Product ${i}`, family: "F", variant: "V", bomStatus: "ready", isActive: 1, createdAt: timestamp }));
  if (/FROM bom_revisions/i.test(sql)) return repeated(40 * factor, (i) => ({ id: `BOM-${i}`, productId: `P-${i % (20 * factor)}`, revisionNo: 1, status: "active", bomName: "BOM 1", sourceName: "", notes: "", createdByName: owner.displayName, createdAt: timestamp }));
  if (/FROM bom_lines/i.test(sql)) return repeated(200 * factor, (i) => ({ id: `LINE-${i}`, bomRevisionId: `BOM-${i % (40 * factor)}`, section: "S", itemName: `Item ${i}`, itemCode: `C${i}`, catalogItemId: `CAT-${i}`, quantity: "1", unit: "عدد", notes: "" }));
  return [];
}

class MeasuredD1 {
  constructor(scale) {
    this.scale = scale;
    this.statements = 0;
    this.writes = 0;
    this.rows = 0;
  }
  prepare(sql) {
    this.statements += 1;
    if (/^\s*(?:CREATE|ALTER|INSERT|UPDATE|DELETE|REPLACE|DROP)\b/i.test(sql)) this.writes += 1;
    const statement = {
      bind() { return statement; },
      all: async () => {
        const results = fixtureRows(sql, this.scale);
        this.rows += results.length;
        return { results, success: true, meta: {} };
      },
      first: async () => {
        if (/BENCHMARK_AUTH_USER/.test(sql)) {
          this.rows += 1;
          return owner;
        }
        const result = fixtureRows(sql, this.scale)[0] ?? (/count\(\*\)/i.test(sql) ? { total: 1 } : null);
        if (result) this.rows += 1;
        return result;
      },
      async run() { return { success: true, meta: { changes: 0 } }; },
    };
    return statement;
  }
  async batch(statements) {
    return Promise.all(statements.map((statement) => statement.run()));
  }
}

async function materializeBaseline(root) {
  for (const [, relativePath] of endpoints) {
    const target = path.join(root, relativePath);
    await mkdir(path.dirname(target), { recursive: true });
    const source = execFileSync("git", ["show", `${baselineCommit}:${relativePath}`], { encoding: "utf8" });
    await writeFile(target, source);
  }
}

async function loadHandlers(server, root, version) {
  const handlers = new Map();
  for (const [name, relativePath] of endpoints) {
    const file = path.join(root, relativePath).replaceAll("\\", "/");
    const routeModule = await server.ssrLoadModule(`${file}?version=${version}`);
    handlers.set(name, routeModule.GET);
  }
  return handlers;
}

async function invoke(handler, name, scale) {
  const d1 = new MeasuredD1(scale);
  activeD1 = d1;
  globalThis.__BPA_BENCH_D1 = activeD1;
  const request = new Request(`http://benchmark.local/api/${name}`, { headers: { cookie: "bpa_session=benchmark" } });
  const cpuStart = process.cpuUsage();
  const wallStart = performance.now();
  const response = await handler(request);
  const body = await response.text();
  const wallMs = performance.now() - wallStart;
  const cpu = process.cpuUsage(cpuStart);
  return {
    cpuMs: (cpu.user + cpu.system) / 1000,
    wallMs,
    statements: d1.statements,
    writes: d1.writes,
    rows: d1.rows,
    responseBytes: Buffer.byteLength(body),
    status: response.status,
  };
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

async function sequential(handlers, scale, iterations) {
  const results = {};
  const batchSize = scale === "representative" ? 50 : 1;
  for (const [name] of endpoints) {
    await invoke(handlers.get(name), name, scale);
    const probe = await invoke(handlers.get(name), name, scale);
    const cpuSamples = [];
    const wallSamples = [];
    for (let index = 0; index < iterations; index += 1) {
      const cpuStart = process.cpuUsage();
      const wallStart = performance.now();
      for (let repeat = 0; repeat < batchSize; repeat += 1) await invoke(handlers.get(name), name, scale);
      const cpu = process.cpuUsage(cpuStart);
      cpuSamples.push((cpu.user + cpu.system) / 1000 / batchSize);
      wallSamples.push((performance.now() - wallStart) / batchSize);
    }
    results[name] = {
      cpuMs: median(cpuSamples),
      wallMs: median(wallSamples),
      statements: probe.statements,
      writes: probe.writes,
      rows: probe.rows,
      responseBytes: probe.responseBytes,
      status: probe.status,
    };
  }
  return results;
}

async function concurrent(handlers, scale) {
  const cpuStart = process.cpuUsage();
  const wallStart = performance.now();
  const samples = await Promise.all(endpoints.map(([name]) => invoke(handlers.get(name), name, scale)));
  const wallMs = performance.now() - wallStart;
  const cpu = process.cpuUsage(cpuStart);
  return {
    cpuMs: (cpu.user + cpu.system) / 1000,
    wallMs,
    statements: samples.reduce((sum, sample) => sum + sample.statements, 0),
    writes: samples.reduce((sum, sample) => sum + sample.writes, 0),
    rows: samples.reduce((sum, sample) => sum + sample.rows, 0),
    responseBytes: samples.reduce((sum, sample) => sum + sample.responseBytes, 0),
    statuses: samples.map((sample) => sample.status),
  };
}

const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "bpa-auth-boundary-benchmark-"));
try {
  const baselineRoot = path.join(temporaryRoot, "baseline");
  await materializeBaseline(baselineRoot);
  const server = await createServer({
    configFile: false,
    root: process.cwd(),
    appType: "custom",
    logLevel: "error",
    plugins: [benchmarkPlugin()],
    server: { middlewareMode: true },
  });
  try {
    const versions = {
      A: await loadHandlers(server, baselineRoot, "baseline"),
      B: await loadHandlers(server, process.cwd(), "candidate"),
    };
    const output = {
      methodology: {
        baselineCommit,
        candidate: "working-tree",
        runtime: process.version,
        platform: `${process.platform}/${process.arch}`,
        sequentialIterations: 21,
        representative: "bounded synthetic D1 fixture; median after one warm-up",
        large: "100x synthetic stress fixture; not Cloudflare and not error 1102 execution",
      },
      representative: {},
      large: {},
    };
    for (const [version, handlers] of Object.entries(versions)) {
      output.representative[version] = {
        sequential: await sequential(handlers, "representative", 21),
        sixConcurrent: await concurrent(handlers, "representative"),
      };
      output.large[version] = {
        sequential: await sequential(handlers, "large", 5),
        sixConcurrent: await concurrent(handlers, "large"),
      };
    }
    console.log(JSON.stringify(output, null, 2));
  } finally {
    await server.close();
  }
} finally {
  await rm(temporaryRoot, { recursive: true, force: true });
  delete globalThis.__BPA_BENCH_D1;
}
