import { hasRolePermission, isProductionManager, type AuthUser } from '../../db/auth';
import { purchaseReadScope } from '../../db/purchase-access';
import { getRuntimeD1 } from '../../db/runtime-schema';
import { injectionWorkflowCapabilities } from '../lib/injection-workflow-policy.mjs';
import { canReadMonthlyPlan } from '../lib/monthly-plan-policy.mjs';
import { purchaseApprovalAudienceAllows } from '../lib/purchase-approval-audience.mjs';
import { warehouseStockViewScope } from '../lib/warehouse-settings.mjs';
import { isFactoryManager } from '../lib/system-access.mjs';
import { readablePersonalTaskIds, taskAssignmentPositionIds } from '../lib/task-store.mjs';
import { approvalTool, purchaseTool, taskTool, warehouseTool } from './erp-workspace-read-tools';

export const weeklyAssistantTool = 'injection_weekly_holds';
export const monthlyAssistantTool = 'monthly_production_shortages';

async function visibleWarehouses(user: AuthUser) {
  const global = isProductionManager(user) || isFactoryManager(user) || user.roleTitle.includes('سرپرست انبارها');
  const scope = warehouseStockViewScope(user, global);
  const { results } = await getRuntimeD1().prepare(
    'SELECT w.id,w.code,w.warehouse_type AS warehouseType FROM warehouses w WHERE w.is_active=1 AND ' + scope.sql + ' ORDER BY w.id',
  ).bind(...scope.args).all<{ id: string; code: string; warehouseType: string }>();
  return results;
}

export async function assistantReadableSavedTaskIds(userId: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  try {
    return new Set(await readablePersonalTaskIds(getRuntimeD1(), userId, ids));
  } catch {
    return new Set();
  }
}

export async function resolveAssistantAccess(user: AuthUser, allowReportOnly = false) {
  const has = (view: string, action: 'view' | 'record' | 'edit' | 'approve') => hasRolePermission(user, view, action);
  const [materials, warehouse, stock, purchasing, tasks] = await Promise.all([
    has('material-needs', 'view'), has('warehouse', 'view'), has('warehouse:stock', 'view'),
    has('purchase', 'view'), has('dashboard:tasks', 'view'),
  ]);
  const [weeklyView, workflow, monthlyView, warehouses, approvals, purchases, taskPositions] = await Promise.all([
    materials && has('injection-plan', 'view'),
    materials && injectionWorkflowCapabilities(user, has),
    materials && canReadMonthlyPlan(user) && has('plan', 'view'),
    warehouse && stock ? visibleWarehouses(user) : [],
    purchasing && purchaseApprovalAudienceAllows(user, has),
    purchasing ? purchaseReadScope(user) : null,
    tasks ? taskAssignmentPositionIds(getRuntimeD1(), user.id) : [],
  ]);
  const enabled = {
    [weeklyAssistantTool]: Boolean(weeklyView && workflow && workflow.canShortage),
    [monthlyAssistantTool]: Boolean(monthlyView),
    [warehouseTool]: warehouses.length > 0,
    [purchaseTool]: purchasing,
    [taskTool]: tasks,
    [approvalTool]: approvals,
  };
  if (!allowReportOnly && !Object.values(enabled).some(Boolean)) return null;

  // Bind saved ERP results to the same effective read scope used on every live tool boundary.
  const warehouseScope = warehouses.map(({ id, code }) => ({ id, code }));
  const scope = JSON.stringify([user.id, user.roleTitle, enabled, warehouseScope, purchases, taskPositions.sort()]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scope));
  const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const finishedGoods = warehouses.some(row => row.warehouseType === 'finished' || ['WH-FIN','WH-FP'].includes(row.code));
  return { enabled, fingerprint, finishedGoods };
}

export async function assistantAccessFingerprint(user: AuthUser): Promise<string | null> {
  try {
    return (await resolveAssistantAccess(user,true))?.fingerprint ?? null;
  } catch {
    return null;
  }
}
