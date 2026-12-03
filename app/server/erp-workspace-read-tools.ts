import { purchaseInboxLimit, type PurchaseInboxEvidence } from './erp-assistant-purchase-evidence';
import { GET as readWarehouseStock } from '../api/warehouses/route';
import { isFactoryManager, isSystemOwner } from '../lib/system-access.mjs';
import { purchaseApprovalAudienceAllows, purchaseApprovalPendingStatuses } from '../lib/purchase-approval-audience.mjs';
import { dashboardPurchaseStatuses } from '../lib/milad-dashboard.mjs';
import { reportInstantIso } from '../lib/report-time.mjs';
import { readPurchaseAlerts } from '../lib/system-alerts-read.mjs';
import { personalTaskSummary, taskContext } from '../lib/task-store.mjs';
import { hasRolePermission, requireRolePermission, requireSessionUser } from '../../db/auth';
import { purchaseReadScope } from '../../db/purchase-access';
import { getRuntimeD1 } from '../../db/runtime-schema';

export const warehouseTool = 'warehouse_stock_overview';
export const purchaseTool = 'open_purchase_requests';
export const taskTool = 'my_open_tasks';
export const approvalTool = 'my_pending_purchase_approvals';
export type WorkspaceTool = typeof warehouseTool | typeof purchaseTool | typeof taskTool | typeof approvalTool;

const identityPattern = /^[a-z\d][a-z\d_.-]{0,119}$/i;

type WorkspaceRead<T> = { status: number; source?: never; data?: never } | {
  status: 200; source: { label: string; link: URLSearchParams }; data: T;
};

function read<T>(label: string, link: URLSearchParams, data: T): WorkspaceRead<T> {
  return { status: 200 as const, source: { label, link }, data };
}

function linkTo(params: Record<string, string>) {
  return '/?' + new URLSearchParams(params).toString();
}

type WarehouseStockDto = {
  warehouses: { id: string; code: string; name: string; isActive: number | boolean }[];
  catalogItems: { id: string; code: string; name: string; baseUnit: string; isActive: number | boolean }[];
  items: { warehouseId: string; catalogItemId: string; rivetDisplayCatalogItemId?: string; unit: string; currentQty: number }[];
};

export async function readWorkspaceStock(request: Request, selection: { warehouseCode: string; itemCode: string }) {
  const response = await readWarehouseStock(request);
  if (!response.ok) return { status: response.status };
  const { warehouses, catalogItems, items } = await response.json() as WarehouseStockDto;
  // Locate only warehouses the stock view returned for this session.
  const allowed = warehouses.filter(warehouse => warehouse.isActive && warehouse.code.toUpperCase() === selection.warehouseCode);
  if (allowed.length !== 1 || !identityPattern.test(allowed[0].id)) return { status: 403 };
  const warehouse = allowed[0];
  const matchedCatalog = catalogItems.filter(item => item.isActive && item.code.toUpperCase() === selection.itemCode);
  const catalog = matchedCatalog.length === 1 ? matchedCatalog[0] : undefined;
  // The stock screen groups legacy side-rivet WIP by display identity; avoid doubling it under ES018.
  const rows = catalog ? items.filter(item => item.warehouseId === warehouse.id &&
    (item.rivetDisplayCatalogItemId || item.catalogItemId) === catalog.id) : [];
  const unit = rows.length ? catalog?.baseUnit.trim() || null : null;
  const balance = unit && rows.every(item => item.unit.trim() === unit && Number.isFinite(item.currentQty) && item.currentQty >= 0)
    ? rows.reduce((quantity, row) => quantity + row.currentQty, 0) : null;
  const onHand = Number.isFinite(balance) ? balance : null;
  return read('موجودی ثبت‌شدهٔ انبار', new URLSearchParams({
    view: 'warehouse', section: 'stock', stockWarehouse: warehouse.id, stockQuery: selection.itemCode,
  }), {
    ...selection, warehouseName: warehouse.name.slice(0, 160), itemName: rows.length && catalog ? catalog.name.slice(0, 160) : null,
    unit, onHand, state: onHand !== null ? 'known' as const : rows.length ? 'unknown' as const : 'not_listed' as const,
  });
}

type PurchaseRow = { id: string; requestNo: string; status: string; createdAt: string };

export async function readWorkspacePurchases(request: Request, approvalOnly: boolean) {
  const user = await requireSessionUser(request);
  await requireRolePermission(user, 'purchase', 'view');
  if (approvalOnly && !await purchaseApprovalAudienceAllows(user, (scope: string, action: 'view' | 'record' | 'approve') =>
    hasRolePermission(user, scope, action))) return { status: 403 };
  const scope = await purchaseReadScope(user);
  const stages = approvalOnly ? purchaseApprovalPendingStatuses : dashboardPurchaseStatuses;
  const readScope = { sql: `(${scope.sql}) AND status IN (${stages.map(() => '?').join(',')})`, args: [...scope.args, ...stages] };
  const page = await readPurchaseAlerts(getRuntimeD1(), { scope: readScope, params: new URLSearchParams({ pageSize: String(purchaseInboxLimit + 1) }) });
  const rows = page.requests as PurchaseRow[];
  if (rows.some(row => !identityPattern.test(row.id) || !identityPattern.test(row.requestNo) || !stages.includes(row.status))) {
    return { status: 503 };
  }
  // The overflow row supports the hasMore flag and must stay in the saved access scope.
  const evidence: PurchaseInboxEvidence = { kind: 'purchase-inbox', accountId: user.id, approvalOnly, rowIds: rows.map(row => row.id) };
  return { ...read(approvalOnly ? 'درخواست‌های خرید منتظر تصمیم شما' : 'درخواست‌های باز خرید',
    new URLSearchParams({ view: 'purchase', purchase: 'requests' }), {
      hasMore: rows.length > purchaseInboxLimit, requests: rows.slice(0, purchaseInboxLimit).map(({ id, requestNo, status, createdAt }) => ({
        requestNo, status, createdAt: reportInstantIso(createdAt), href: linkTo({ view: 'purchase', request: id }),
      })),
    }), evidence };
}

export async function readWorkspaceTasks(request: Request) {
  const user = await requireSessionUser(request);
  await requireRolePermission(user, 'dashboard:tasks', 'view');
  const db = getRuntimeD1();
  // Migrations own the schema. Reading for the assistant never runs ensureTaskSchema or marks an event seen.
  const context = await taskContext(db, user, { oversight: isSystemOwner(user) || isFactoryManager(user) });
  const { rows, total, overdue }: { rows: { id: string; dueDate: string }[]; total: number; overdue: number } =
    await personalTaskSummary(db, context);
  if (rows.some(task => !identityPattern.test(task.id))) return { status: 503 };
  return read('وظایف بازِ واگذارشده به شما', new URLSearchParams({ view: 'tasks' }), {
    total, overdue, hasMore: total > rows.length,
    tasks: rows.map(task => ({
      taskId: task.id, dueDate: /^\d{4}-\d{2}-\d{2}$/.test(task.dueDate) ? task.dueDate : null,
      href: linkTo({ view: 'tasks', taskId: task.id }),
    })),
  });
}
