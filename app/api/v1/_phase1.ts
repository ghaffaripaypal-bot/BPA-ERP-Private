import { getRuntimeD1 } from "../../../db/runtime-schema";
import { scopedApiPrincipal, type ApiPrincipal, type ApiReadScope } from "../../../db/api-v1-auth";
import { apiStorage, recordApiRequest, takeApiLease, type ApiRequestEvent } from "./_phase1-policy";
import { phase2Resources, purchaseHistory } from "./_phase2-resources";

export type Resource = {
  table: string; fields: string[]; scope: ApiReadScope; views: string[];
  warehouses?: string[]; filters?: Record<string, string>; date?: string; catalog?: boolean;
  allow?: (principal: ApiPrincipal) => boolean;
  rowScope?: (principal: ApiPrincipal, values: unknown[]) => string;
  project?: (row: Record<string, unknown>) => Record<string, unknown>;
  parentColumn?: string;
  expressions?: Record<string, string>;
};
const resources: Record<string, Resource> = {
  warehouses: { table: "warehouses", fields: ["id", "code", "name", "warehouse_type", "is_active"], scope: "warehouse:read", views: ["warehouse"], warehouses: ["id"] },
  "inventory-catalog": { table: "inventory_catalog", fields: ["id", "code", "name", "category", "base_unit", "barcode", "is_active"], scope: "warehouse:read", views: ["warehouse"], catalog: true },
  "inventory-items": { table: "inventory_items", fields: ["id", "warehouse_id", "catalog_item_id", "item_name", "barcode", "item_category", "unit", "lot_number", "current_qty", "min_qty", "reorder_qty", "last_movement_at"], scope: "warehouse:read", views: ["warehouse"], warehouses: ["warehouse_id"], filters: { warehouseId: "warehouse_id", catalogItemId: "catalog_item_id", lotNumber: "lot_number" } },
  "inventory-movements": { table: "inventory_movements", fields: ["id", "movement_type", "warehouse_id", "item_id", "item_name", "unit", "quantity", "lot_number", "movement_date", "reference_no", "created_at"], scope: "warehouse:read", views: ["warehouse"], warehouses: ["warehouse_id"], filters: { warehouseId: "warehouse_id", itemId: "item_id", lotNumber: "lot_number", movementType: "movement_type" }, date: "movement_date" },
  "warehouse-transfers": { table: "warehouse_transfers", fields: ["id", "transfer_no", "status", "source_warehouse_id", "target_warehouse_id", "item_id", "item_name", "unit", "quantity", "lot_number", "requested_at", "dispatched_at", "received_at", "qc_status"], scope: "warehouse:read", views: ["warehouse", "transfer"], warehouses: ["source_warehouse_id", "target_warehouse_id"], filters: { sourceWarehouseId: "source_warehouse_id", targetWarehouseId: "target_warehouse_id", status: "status" }, date: "requested_at" },
  "inventory-counts": { table: "inventory_counts", fields: ["id", "count_no", "warehouse_id", "warehouse_name", "count_date", "status", "submitted_at", "approved_at", "updated_at"], scope: "warehouse:read", views: ["warehouse", "inventory-counts"], warehouses: ["warehouse_id"], filters: { warehouseId: "warehouse_id", status: "status" }, date: "count_date" },
  "cleanroom-material-requests": { table: "cleanroom_material_requests", fields: ["id", "request_no", "production_order_id", "order_code", "product_name", "bom_revision_id", "bom_revision_no", "cleanroom_warehouse_id", "status", "needed_date", "completed_at", "created_at"], scope: "warehouse:read", views: ["warehouse", "cleanroom-requests"], warehouses: ["cleanroom_warehouse_id"], filters: { warehouseId: "cleanroom_warehouse_id", status: "status", productionOrderId: "production_order_id" }, date: "created_at" },
  products: { table: "products", fields: ["id", "code", "name", "variant", "bom_status", "is_active", "created_at"], scope: "bom:read", views: ["bom"] },
  "bom-revisions": { table: "bom_revisions", fields: ["id", "product_id", "revision_no", "status", "bom_name", "created_at"], scope: "bom:read", views: ["bom"], filters: { productId: "product_id", status: "status" } },
  ...phase2Resources,
};
const bomLines: Resource = { table: "bom_lines", fields: ["id", "bom_revision_id", "section", "item_name", "item_code", "catalog_item_id", "quantity", "unit"], scope: "bom:read", views: ["bom"] };
const camel = (column: string) => column.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());

class ApiError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

function warehouseClause(column: string, principal: ApiPrincipal, values: unknown[]) {
  values.push(principal.userId, principal.userId);
  return `EXISTS (SELECT 1 FROM warehouses aw WHERE aw.id = ${column} AND
    (aw.keeper_user_id = ? OR EXISTS (SELECT 1 FROM warehouse_user_access aa
      WHERE aa.warehouse_id = aw.id AND aa.user_id = ? AND aa.can_view = 1)))`;
}

function managesWarehouses(principal: ApiPrincipal) {
  return principal.userId === "usr-milad-zamani" || /مدیر تولید|مدیر کل|ادمین سیستم|سرپرست انبارها/.test(principal.roleTitle);
}

async function permit(principal: ApiPrincipal, resource: Resource) {
  if (!principal.scopes.includes(resource.scope)) throw new ApiError(403, "SCOPE_DENIED");
  if (resource.allow && !resource.allow(principal)) throw new ApiError(403, "ROLE_PERMISSION_DENIED");
  for (const view of resource.views) {
    const permission = await getRuntimeD1().prepare(`SELECT can_view as canView FROM role_permissions WHERE role_title = ? AND view_id = ?`)
      .bind(principal.roleTitle, view).first<{ canView: number }>();
    if (!Number(permission?.canView)) throw new ApiError(403, "ROLE_PERMISSION_DENIED");
  }
}

function queryOptions(url: URL, resource: Resource, extra: string[] = []) {
  const allowed = new Set(["limit", "cursor", ...Object.keys(resource.filters ?? {}), ...extra, ...(resource.date ? ["from", "to"] : [])]);
  for (const [key, value] of url.searchParams) {
    if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1 || !value || value.length > 200) throw new ApiError(400, "INVALID_QUERY");
  }
  const size = url.searchParams.get("limit") ?? "100";
  if (!/^\d+$/.test(size) || Number(size) < 1 || Number(size) > 100) throw new ApiError(400, "INVALID_LIMIT");
  for (const key of ["from", "to"]) {
    const value = url.searchParams.get(key);
    if (value && !/^\d{4}[-/]\d{2}[-/]\d{2}$/.test(value)) throw new ApiError(400, "INVALID_DATE");
  }
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (from && to && from > to) throw new ApiError(400, "INVALID_DATE_RANGE");
  return { limit: Number(size), cursor: url.searchParams.get("cursor") };
}

async function readRows(url: URL, principal: ApiPrincipal, resource: Resource, id?: string, revisionId?: string, extra: string[] = []) {
  const { limit, cursor } = queryOptions(url, resource, extra);
  const clauses: string[] = [];
  const values: unknown[] = [];
  const expression = (column: string) => resource.expressions?.[column] ?? `r.${column}`;
  if (resource.rowScope) clauses.push(`(${resource.rowScope(principal, values)})`);
  if (!managesWarehouses(principal)) {
    for (const column of resource.warehouses ?? []) clauses.push(warehouseClause(`r.${column}`, principal, values));
    if (resource.catalog) {
      clauses.push(`EXISTS (SELECT 1 FROM inventory_items ai WHERE ai.catalog_item_id = r.id AND ${warehouseClause("ai.warehouse_id", principal, values)})`);
    }
  }
  if (id) { clauses.push("r.id = ?"); values.push(id); }
  if (revisionId) { clauses.push(`r.${resource.parentColumn ?? "bom_revision_id"} = ?`); values.push(revisionId); }
  for (const [key, column] of Object.entries(resource.filters ?? {})) {
    const value = url.searchParams.get(key);
    if (value) { clauses.push(`${expression(column)} = ?`); values.push(value); }
  }
  if (resource.date) {
    for (const [key, operator] of [["from", ">="], ["to", "<="]]) {
      const value = url.searchParams.get(key);
      if (value) { clauses.push(`substr(r.${resource.date}, 1, 10) ${operator} ?`); values.push(value); }
    }
  }
  if (cursor && !id) { clauses.push("r.id > ?"); values.push(cursor); }
  values.push(limit + 1);
  const selected = resource.fields.map((column) => `${expression(column)} AS ${camel(column)}`).join(", ");
  const result = await getRuntimeD1().prepare(`SELECT ${selected} FROM ${resource.table} r
    ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""} ORDER BY r.id ASC LIMIT ?`).bind(...values).all<Record<string, unknown>>();
  // Project again at the response boundary: SQL or driver changes cannot add fields.
  const fields = resource.fields.map(camel);
  const rows = result.results.slice(0, limit).map((row) => {
    const safe = Object.fromEntries(fields.map((field) => [field, row[field]]));
    return resource.project ? resource.project(safe) : safe;
  });
  if (id && !rows.length) throw new ApiError(404, "NOT_FOUND");
  return { data: id ? rows[0] : rows, count: rows.length, nextCursor: result.results.length > limit ? String(rows[rows.length - 1].id) : null };
}

function bomQuantity(value: unknown, storedUnit: unknown) {
  const text = String(value ?? "").replace(/[۰-۹٠-٩]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".includes(digit) ? "۰۱۲۳۴۵۶۷۸۹".indexOf(digit) : "٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/٫/g, ".").trim();
  const match = /^(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?(?:\s+(عدد|گرم|کیلوگرم|رول|بسته|g|kg|cc))?$/i.exec(text);
  if (!match) return null;
  const unitKey = (unit: string) => ({ g: "گرم", kg: "کیلوگرم" })[unit.toLowerCase() as "g" | "kg"] ?? unit.toLowerCase();
  if (match[3] && unitKey(match[3]) !== unitKey(String(storedUnit ?? "").trim())) return null;
  const result = Number(match[1]) / (match[2] ? Number(match[2]) : 1);
  return Number.isFinite(result) && result > 0 ? result : null;
}

async function requireRevision(id: string) {
  if (!await getRuntimeD1().prepare("SELECT id FROM bom_revisions WHERE id = ?").bind(id).first()) throw new ApiError(404, "NOT_FOUND");
}

export async function phase1Request(request: Request): Promise<Response> {
  const started = Date.now();
  const event: ApiRequestEvent = { requestId: crypto.randomUUID(), at: new Date().toISOString(), tokenId: null, method: request.method, route: "unknown", scope: null, status: 500, durationMs: 0 };
  let response: Response;
  try {
    const url = new URL(request.url);
    const parts = url.pathname.replace(/^\/api\/v1\//, "").split("/").map(decodeURIComponent);
    const isLines = parts[0] === "bom-revisions" && parts.length === 3 && parts[2] === "lines";
    const isNeeds = parts[0] === "material-needs" && parts.length === 1;
    const isHistory = parts[0] === "purchase-requests" && parts.length === 3 && Boolean(parts[1]) && parts[2] === "history";
    const resource = isHistory ? purchaseHistory : isLines || isNeeds ? bomLines : Object.hasOwn(resources, parts[0]) && parts.length <= 2 ? resources[parts[0]] : undefined;
    if (resource) {
      event.route = isHistory ? "/purchase-requests/{id}/history" : isLines ? "/bom-revisions/{id}/lines" : isNeeds ? "/material-needs" : `/${parts[0]}${parts.length === 2 ? "/{id}" : ""}`;
      event.scope = resource.scope;
    }
    const principal = await scopedApiPrincipal(request);
    if (!principal) throw new ApiError(401, "INVALID_API_KEY");
    event.tokenId = principal.tokenId;
    const lease = await takeApiLease(apiStorage(), principal.tokenId);
    if (!lease.allowed) {
      response = Response.json({ error: "RATE_LIMITED" }, { status: 429, headers: { "Retry-After": String(lease.retryAfter) } });
    } else {
      if (request.method !== "GET") throw new ApiError(405, "METHOD_NOT_ALLOWED");
      if (!resource) throw new ApiError(404, "NOT_FOUND");
      await permit(principal, isNeeds ? { ...resource, views: ["bom", "material-needs"] } : resource);
      let body;
      if (isNeeds) {
        queryOptions(url, bomLines, ["bomRevisionId", "targetCount"]);
        const revisionId = url.searchParams.get("bomRevisionId");
        const targetCount = Number(url.searchParams.get("targetCount"));
        if (!revisionId || !Number.isSafeInteger(targetCount) || targetCount <= 0 || targetCount > 1_000_000_000) throw new ApiError(400, "REVISION_AND_TARGET_REQUIRED");
        await requireRevision(revisionId);
        body = await readRows(url, principal, bomLines, undefined, revisionId, ["bomRevisionId", "targetCount"]);
        body = { ...body, data: (body.data as Record<string, unknown>[]).map((line) => {
          const perUnitQty = bomQuantity(line.quantity, line.unit);
          const reason = perUnitQty === null ? "INVALID_BOM_QUANTITY" : !String(line.unit ?? "").trim() ? "MISSING_UNIT" : null;
          return { ...line, targetCount, perUnitQty, requiredQty: reason ? null : perUnitQty! * targetCount, reason };
        }) };
      } else {
        if (isHistory) {
          queryOptions(url, resource);
          const parentUrl = new URL(url);
          parentUrl.search = "";
          await readRows(parentUrl, principal, phase2Resources["purchase-requests"], parts[1]);
        }
        if (isLines) await requireRevision(parts[1]);
        body = await readRows(url, principal, resource, !isLines && parts.length === 2 ? parts[1] : undefined, isLines || isHistory ? parts[1] : undefined);
      }
      response = Response.json(body);
    }
  } catch (error) {
    const status = error instanceof ApiError ? error.status : error instanceof URIError ? 400 : 503;
    response = Response.json({ error: error instanceof ApiError ? error.code : status === 400 ? "INVALID_PATH" : "SERVICE_UNAVAILABLE" }, { status });
  }
  event.status = response.status;
  event.durationMs = Math.max(0, Date.now() - started);
  try { await recordApiRequest(event); } catch { response = Response.json({ error: "AUDIT_UNAVAILABLE" }, { status: 503 }); }
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Vary", "Authorization");
  response.headers.set("X-Request-Id", event.requestId);
  response.headers.set("Allow", "GET");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return request.method === "HEAD" ? new Response(null, { status: response.status, headers: response.headers }) : response;
}
