import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file).exports;
  const loaded = { exports: {} }; cache.set(file, loaded);
  let text = readFileSync(file, "utf8");
  if (file.endsWith("_phase1.ts")) text += "\nexport { resources as docResources, bomLines as docBomLines };\n";
  const compiled = ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: file.replace(/\.mjs$/, ".ts") }).outputText;
  vm.runInNewContext(compiled, {
    module: loaded, exports: loaded.exports,
    require(name) {
      if (name === "cloudflare:workers") return { env: {} };
      if (name.endsWith("runtime-schema")) return { getRuntimeD1() { throw new Error("Documentation generation must never access a database"); } };
      if (!name.startsWith(".")) throw new Error(`Unexpected documentation dependency: ${name}`);
      const target = resolve(dirname(file), name);
      if (target.endsWith(".json")) return JSON.parse(readFileSync(target, "utf8"));
      return load(target.endsWith(".mjs") ? target : `${target}.ts`);
    },
    Request, Response, Headers, URL, TextEncoder, Uint8Array, crypto, Date, console,
  }, { filename: file });
  return loaded.exports;
}

const common = load(resolve(root, "app/api/v1/_phase1.ts"));
const phase2 = load(resolve(root, "app/api/v1/_phase2-resources.ts"));
const phase3 = load(resolve(root, "app/api/v1/_phase3-resources.ts"));
const registry = { ...common.docResources, ...phase3.phase3Resources };
const material = { ...common.docBomLines, views: ["bom", "material-needs"], fields: [...common.docBomLines.fields, "target_count", "per_unit_qty", "required_qty", "reason"], filters: { bomRevisionId: "bom_revision_id", targetCount: "target_count" }, requiredParams: ["bomRevisionId", "targetCount"] };
registry["bom-revisions/{id}/lines"] = common.docBomLines;
registry["material-needs"] = material;
registry["purchase-requests/{id}/history"] = phase2.purchaseHistory;
const camel = (field) => field.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
const pageProperties = { count: { type: "integer", minimum: 0, description: "تعداد ردیف‌های همین صفحه" }, nextCursor: { type: ["string", "null"] } };
const errors = [400, 401, 403, 404, 405, 429, 503];
const description = { 400: "پارامتر نامعتبر یا اجباریِ ارسال‌نشده", 401: "کلید نامعتبر، منقضی یا لغوشده", 403: "دامنه یا مجوز نقش ناکافی", 404: "منبع ناموجود یا غیرقابل مشاهده", 405: "روش غیرخواندنی مجاز نیست", 429: "سهمیهٔ مشترک کلید مصرف شده است", 503: "سرویس یا ثبت خصوصی درخواست در دسترس نیست" };
const paths = {}; const endpoints = [];
function rowSchema(key, resource) {
  let fields = resource.fields.map(camel);
  if (key === "reports/consumption-variance") fields = ["id", "orderId", "bomLineId", "stage", "itemName", "itemCode", "unit", "bomQuantity", "perUnitQty", "basisQty", "standardQty", "actualQty", "varianceQty", "variancePercent", "status"];
  else if (resource.project && resource.table === "purchase_requests") fields.push("itemsState");
  else if (resource.project) throw new Error(`Document the public projection for ${key}`);
  if (fields.some((field) => /password|pinHash|token|secret|iban|salary|family/i.test(field))) throw new Error(`Sensitive response field in ${key}`);
  const properties = Object.fromEntries(fields.map((field) => {
    if (field === "items") return [field, { oneOf: [{ type: "null" }, { type: "array", items: { type: "object", additionalProperties: false, required: ["itemName", "quantity", "unit", "warehouseId", "supplierName"], properties: { itemName: { type: ["string", "null"] }, quantity: { type: ["number", "null"] }, unit: { type: ["string", "null"] }, warehouseId: { type: ["string", "null"] }, supplierName: { type: ["string", "null"] } } } }] }];
    const isNumber = /Count$|Qty$|Minutes$|Kg$|Percent$|Temperature$/.test(field) || ["bomRevisionNo", "revisionNo", "quantity", "sampleSize", "sortOrder", "itemRows", "workflowRecords", "stockRows", "purchaseRequests"].includes(field);
    const value = field === "quantity" && resource.table === "bom_lines" ? { type: ["string", "null"] } : ["isActive", "canView", "canRecord", "canEdit", "canApprove", "finalizedRelease"].includes(field) ? { type: ["integer", "null"] } : { type: [isNumber ? "number" : "string", "null"] };
    return [field, value];
  }));
  return { type: "object", additionalProperties: false, required: fields, properties };
}
function queries(resource) {
  const parameters = [{ name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 100 } }, { name: "cursor", in: "query", schema: { type: "string", maxLength: 200 }, description: "آخرین شناسهٔ صفحهٔ قبلی" }];
  for (const name of Object.keys(resource.filters ?? {})) parameters.push({ name, in: "query", required: resource.requiredParams?.includes(name) ?? false, schema: name === "targetCount" ? { type: "integer", minimum: 1, maximum: 1000000000 } : { type: "string", minLength: 1, maxLength: 200 } });
  if (resource.date) for (const name of ["from", "to"]) parameters.push({ name, in: "query", schema: { type: "string", pattern: "^\\d{4}[-/]\\d{2}[-/]\\d{2}$" }, description: "قالب تاریخ ذخیره‌شده؛ روز انتهایی شامل همه ساعت‌هاست" });
  return parameters;
}
function add(path, key, resource, detail) {
  const requiredScopes = [...new Set([resource.scope, ...(resource.sources ?? []).map((source) => source.scope)])];
  const row = rowSchema(key, resource);
  const parameters = queries(resource);
  if (path.includes("{id}")) parameters.unshift({ name: "id", in: "path", required: true, schema: { type: "string", minLength: 1, maxLength: 200 } });
  const responses = { 200: { description: "فقط فیلدهای مجاز؛ مقادیر نامعلوم null باقی می‌مانند", headers: { "Cache-Control": { schema: { type: "string", const: "private, no-store" } }, "X-Request-Id": { schema: { type: "string" } } }, content: { "application/json": { schema: { type: "object", additionalProperties: false, required: ["data", "count", "nextCursor"], properties: { data: detail ? row : { type: "array", items: row }, ...pageProperties } } } } } };
  for (const code of errors) responses[code] = { description: description[code], ...(code === 429 ? { headers: { "Retry-After": { schema: { type: "integer", minimum: 1 } } } } : {}), content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } };
  paths[path] = { get: { operationId: path.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, ""), tags: [resource.scope], security: [{ ApiKey: [] }], "x-required-scopes": requiredScopes, "x-required-role-views": [...new Set([...(resource.views ?? []), ...(resource.sources ?? []).flatMap((source) => source.views)])], "x-rate-limit": { requests: 60, windowSeconds: 60, sharedAcrossScopes: true }, parameters, responses } };
  return requiredScopes;
}
for (const [key, resource] of Object.entries(registry)) {
  const path = `/api/v1/${key}`;
  const hasDetail = !key.includes("/") && key !== "material-needs" || key.startsWith("settings/") && key !== "settings/general";
  const scopes = add(path, key, resource, false);
  if (hasDetail) add(`${path}/{id}`, key, resource, true);
  endpoints.push({ path, scopes, requiredQueries: resource.requiredParams ?? [], detail: hasDetail });
}
paths["/api/v1/health"] = { get: { operationId: "api_v1_health", tags: ["health"], security: [{ ApiKey: [] }], "x-required-scopes": [], description: "مسیر سلامت قدیمی با کلید معتبر؛ بدون دادهٔ تجاری و بیرون از شمارنده/ثبت مشترک مسیرهای جدید", parameters: [], responses: { 200: { description: "سلامت سرویس", content: { "application/json": { schema: { type: "object", properties: { status: { type: "string" }, service: { type: "string" }, version: { type: "string" }, timestamp: { type: "string" } } } } } }, 401: { description: description[401] } } } };
endpoints.push({ path: "/api/v1/health", scopes: [], requiredQueries: [], detail: false });
const specification = { openapi: "3.1.0", info: { title: "BPA ERP API v1", version: "v1", description: "API خواندنی دامنه‌دار؛ بدون حقوق، شبا، خانواده، رمز و کلید در خروجی. دامنهٔ کلید با مجوز نقش و رکورد تقاطع دارد." }, servers: [{ url: "/" }], components: { securitySchemes: { ApiKey: { type: "http", scheme: "bearer", description: "کلید opaque صادرشده از پنل مالک؛ دامنه‌های لازم در x-required-scopes هر عملیات درج شده‌اند." } }, schemas: { Error: { type: "object", additionalProperties: false, required: ["error"], properties: { error: { type: "string" } } } } }, paths };
mkdirSync(resolve(root, "public"), { recursive: true });
writeFileSync(resolve(root, "public/api-v1.openapi.json"), `${JSON.stringify(specification, null, 2)}\n`);
writeFileSync(resolve(root, "app/lib/api-v1-endpoints.generated.json"), `${JSON.stringify(endpoints, null, 2)}\n`);
console.log(`API v1 documentation: ${endpoints.length} resources, ${Object.keys(paths).length} GET paths; no database access.`);
