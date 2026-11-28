import { getRuntimeD1 } from "../../../db/runtime-schema";
import { recordApiTokenUse, scopedApiPrincipal, type ApiPrincipal, type ApiReadScope } from "../../../db/api-v1-auth";
import { permissionsForUser } from "../../../db/auth";
import { permissionAllows } from "../../lib/access-policy.mjs";
import { existingWarehouseReadIds } from "../../lib/warehouse-settings.mjs";
import { apiStorage, recordApiRequest, takeApiLease, type ApiRequestEvent } from "./_phase1-policy";
import { phase2Resources, purchaseHistory } from "./_phase2-resources";
import { phase3Resources } from "./_phase3-resources";
import { resourcePredicate } from "./_source-policy";
import { materialNeedQuantity } from "../../lib/material-need-quantity.mjs";
import { normalizeDateSql } from "../../lib/production-period.mjs";

export type ResourceReader = Pick<ApiPrincipal, "userId" | "username" | "displayName" | "roleTitle" | "existingWarehouseReadIds"> & {
  site?: {
    managesWarehouses: boolean; manager: boolean; planner: boolean;
    seesInjectionPlanningQueue: boolean; seesAllWarehouseTransfers: boolean; workflowTypes: string[] | null;
    purchase?: Record<"r" | "pr", {sql: string; args: string[]}>;
    dateWindows?: {from: string; to: string}[];
  };
};

export type Resource = {
  table: string | ((principal: ResourceReader, values: unknown[], url: URL) => string); fields: string[]; scope: ApiReadScope; views: string[];
  warehouses?: string[]; filters?: Record<string, string>; date?: string; catalog?: boolean;
  allow?: (principal: ResourceReader, access?: {id:string,roleTitle:string,permissions:unknown[],accessResolved?:boolean}) => boolean;
  rowScope?: (principal: ResourceReader, values: unknown[]) => string;
  project?: (row: Record<string, unknown>) => Record<string, unknown>;
  parentColumn?: string;
  expressions?: Record<string, string>;
  sources?: Resource[];
  requiredParams?: string[];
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

export class ApiError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

export function mayReadV1Resource(
  reader: ResourceReader,
  access: {id: string; roleTitle: string; permissions: unknown[]; accessResolved?: boolean},
  resource: Resource,
) {
  return [resource, ...(resource.sources ?? [])].every(source =>
    source.views.every(view => permissionAllows(access, view, "view")) &&
    (!source.allow || source.allow(reader, access)));
}

async function permit(principal: ApiPrincipal, resource: Resource) {
  const required = [resource, ...(resource.sources ?? [])];
  for (const source of required) {
    if (!principal.scopes.includes(source.scope)) throw new ApiError(403, "SCOPE_DENIED");
  }
  // Resolve once per request, using the same current grants and account policy
  // as session reads. A previously issued key loses access after a personal denial.
  const user = { id: principal.userId, displayName: principal.displayName, roleTitle: principal.roleTitle };
  const permissions = await permissionsForUser(user, undefined, true, false);
  const access = { ...user, permissions, accessResolved: true as const };
  if (!mayReadV1Resource(principal, access, resource)) throw new ApiError(403, "ROLE_PERMISSION_DENIED");
  return { ...principal, existingWarehouseReadIds: existingWarehouseReadIds(access) };
}

export function queryParamMaxLength(key: string) {
  return key === "cursor" ? 2048 : 200;
}

function queryOptions(url: URL, resource: Resource, extra: string[] = []) {
  const allowed = new Set(["limit", "cursor", ...Object.keys(resource.filters ?? {}), ...extra, ...(resource.date ? ["from", "to"] : [])]);
  for (const [key, value] of url.searchParams) {
    if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1 || !value || value.length > queryParamMaxLength(key)) throw new ApiError(400, "INVALID_QUERY");
  }
  if (resource.requiredParams?.some((name) => !url.searchParams.get(name)?.trim())) throw new ApiError(400, "REQUIRED_QUERY");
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

export async function readRows(url: URL, principal: ResourceReader, resource: Resource, id?: string, revisionId?: string, extra: string[] = []) {
  const { limit, cursor } = queryOptions(url, resource, extra);
  const values: unknown[] = [];
  const table = typeof resource.table === "function" ? resource.table(principal, values, url) : resource.table;
  const clauses: string[] = [resourcePredicate(resource, principal, values)];
  const expression = (column: string) => resource.expressions?.[column] ?? `r.${column}`;
  if (id) { clauses.push("r.id = ?"); values.push(id); }
  if (revisionId) { clauses.push(`r.${resource.parentColumn ?? "bom_revision_id"} = ?`); values.push(revisionId); }
  for (const [key, column] of Object.entries(resource.filters ?? {})) {
    const value = url.searchParams.get(key);
    if (value) { clauses.push(`${expression(column)} = ?`); values.push(value); }
  }
  const windows = principal.site?.dateWindows;
  if (resource.date && windows?.length) {
    const date = normalizeDateSql(`r.${resource.date}`);
    clauses.push('(' + windows.map(window => {
      values.push(window.from, window.to);
      return `${date} BETWEEN ? AND ?`;
    }).join(' OR ') + ')');
  } else if (resource.date) {
    for (const [key, operator] of [["from", ">="], ["to", "<="]]) {
      const value = url.searchParams.get(key);
      if (value) { clauses.push(`substr(r.${resource.date}, 1, 10) ${operator} ?`); values.push(value); }
    }
  }
  if (cursor && !id) { clauses.push("r.id > ?"); values.push(cursor); }
  values.push(limit + 1);
  const selected = resource.fields.map((column) => `${expression(column)} AS ${camel(column)}`).join(", ");
  const result = await getRuntimeD1().prepare(`SELECT ${selected} FROM ${table} r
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

export type V1Selection = {
  resource: Resource; mode: "list" | "lines" | "needs" | "history"; id?: string; parentId?: string;
};

/** Internal descriptor lookup. Neither a URL nor a database identity is accepted here. */
export function v1ResourceSelection(key: string): V1Selection | undefined {
  if (key === "bom-lines") return {resource: bomLines, mode: "lines"};
  if (key === "material-needs") return {resource: {...bomLines, views: ["bom", "material-needs"]}, mode: "needs"};
  if (key === "purchase-history") return {resource: purchaseHistory, mode: "history"};
  if (Object.hasOwn(resources, key)) return {resource: resources[key], mode: "list"};
  if (Object.hasOwn(phase3Resources, key)) return {resource: phase3Resources[key], mode: "list"};
}

async function readMaterialNeeds(url: URL, reader: ResourceReader) {
  queryOptions(url, bomLines, ["bomRevisionId", "targetCount"]);
  const revisionId = url.searchParams.get("bomRevisionId");
  const targetCount = Number(url.searchParams.get("targetCount"));
  if (!revisionId || !Number.isSafeInteger(targetCount) || targetCount <= 0 || targetCount > 1_000_000_000) throw new ApiError(400, "REVISION_AND_TARGET_REQUIRED");
  await requireRevision(revisionId);
  const body = await readRows(url, reader, bomLines, undefined, revisionId, ["bomRevisionId", "targetCount"]);
  const needLines = body.data as Record<string, unknown>[];
  const catalogIds = [...new Set(needLines.map((line) => String(line.catalogItemId || "")).filter(Boolean))];
  const catalogCodes = [...new Set(needLines.map((line) => String(line.itemCode || "")).filter(Boolean))];
  const catalogs = new Map<string, { id: string; code: string; name: string; baseUnit: string }>();
  if (catalogIds.length || catalogCodes.length) {
    const found = (await getRuntimeD1().prepare(`SELECT id, code, name, base_unit as baseUnit FROM inventory_catalog
      WHERE is_active = 1 AND (id IN (SELECT value FROM json_each(?)) OR upper(code) IN (SELECT upper(value) FROM json_each(?)))`)
      .bind(JSON.stringify(catalogIds), JSON.stringify(catalogCodes)).all<{ id: string; code: string; name: string; baseUnit: string }>()).results;
    for (const row of found) { catalogs.set(row.id, row); catalogs.set(String(row.code).toUpperCase(), row); }
  }
  return { ...body, data: needLines.map((line) => {
    const catalog = catalogs.get(String(line.catalogItemId || "")) || catalogs.get(String(line.itemCode || "").toUpperCase());
    const perUnitQty = catalog ? materialNeedQuantity(line, catalog) : bomQuantity(line.quantity, line.unit);
    const reason = perUnitQty === null ? "INVALID_BOM_QUANTITY" : !String(line.unit ?? "").trim() ? "MISSING_UNIT" : null;
    return { ...line, targetCount, perUnitQty, requiredQty: reason ? null : perUnitQty! * targetCount, reason, ...(catalog && perUnitQty !== null && catalog.baseUnit ? { unit: catalog.baseUnit } : {}) };
  }) };
}

export async function readV1Selection(url: URL, reader: ResourceReader, selection: V1Selection) {
  const {resource, mode, id, parentId} = selection;
  if (mode === "needs") return readMaterialNeeds(url, reader);
  if (mode === "history") {
    queryOptions(url, resource);
    if (!parentId) throw new ApiError(404, "NOT_FOUND");
    const parentUrl = new URL(url);
    parentUrl.search = "";
    const parentReader = reader.site ? {...reader, site: {...reader.site, dateWindows: undefined}} : reader;
    await readRows(parentUrl, parentReader, phase2Resources["purchase-requests"], parentId);
  }
  if (mode === "lines") await requireRevision(parentId ?? "");
  return readRows(url, reader, resource, id, parentId);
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
    const sectionKey = parts.slice(0, 2).join("/");
    const isSettingsDetail = parts[0] === "settings" && parts.length === 3 && Boolean(parts[2]) && parts[1] !== "general";
    const section = (parts.length === 2 || isSettingsDetail) && Object.hasOwn(phase3Resources, sectionKey) ? phase3Resources[sectionKey] : undefined;
    const resource = section ?? (isHistory ? purchaseHistory : isLines || isNeeds ? bomLines : Object.hasOwn(resources, parts[0]) && parts.length <= 2 ? resources[parts[0]] : undefined);
    if (resource) {
      event.route = section ? `/${sectionKey}${isSettingsDetail ? "/{id}" : ""}` : isHistory ? "/purchase-requests/{id}/history" : isLines ? "/bom-revisions/{id}/lines" : isNeeds ? "/material-needs" : `/${parts[0]}${parts.length === 2 ? "/{id}" : ""}`;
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
      const reader = await permit(principal, isNeeds ? { ...resource, views: ["bom", "material-needs"] } : resource);
      const id = section ? (isSettingsDetail ? parts[2] : undefined) : !isLines && parts.length === 2 ? parts[1] : undefined;
      const body = await readV1Selection(url, reader, {
        resource, id, parentId: isLines || isHistory ? parts[1] : undefined,
        mode: isNeeds ? "needs" : isLines ? "lines" : isHistory ? "history" : "list",
      });
      response = Response.json(body);
    }
  } catch (error) {
    const status = error instanceof ApiError ? error.status : error instanceof URIError ? 400 : 503;
    response = Response.json({ error: error instanceof ApiError ? error.code : status === 400 ? "INVALID_PATH" : "SERVICE_UNAVAILABLE" }, { status });
  }
  event.status = response.status;
  event.durationMs = Math.max(0, Date.now() - started);
  try { await recordApiRequest(event); } catch { response = Response.json({ error: "AUDIT_UNAVAILABLE" }, { status: 503 }); }
  if (response.ok && event.tokenId) {
    try { await recordApiTokenUse(event.tokenId); }
    catch { response = Response.json({ error: "SERVICE_UNAVAILABLE" }, { status: 503 }); }
  }
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Vary", "Authorization");
  response.headers.set("X-Request-Id", event.requestId);
  response.headers.set("Allow", "GET");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return request.method === "HEAD" ? new Response(null, { status: response.status, headers: response.headers }) : response;
}
