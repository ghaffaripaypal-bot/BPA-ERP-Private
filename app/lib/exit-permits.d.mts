import type { ExitPermitCapabilities } from './exit-permits-access.mjs';
import type { ExitPermitTypeRow } from './exit-permit-types.mjs';

export type ExitPermitStatus =
  | 'pending_warehouse'
  | 'pending_security'
  | 'pending_management'
  | 'approved_for_exit'
  | 'exited'
  | 'returned'
  | 'rejected';

export type SterileGateOption = {
  id: string;
  version: string;
  dispatchNo: string;
  dispatchDate: string;
  dispatchTime: string;
  destinationName: string;
  quantity: number;
  unit: string;
  lotNumber: string;
};

export type ExitPermitItemRow = {
  requiresGateChoice?: boolean;
  sterileOptions?: SterileGateOption[];
  sterileLink?: {
    lineId: string;
    dispatchId: string;
    dispatchNo: string;
    dispatchDate: string;
    dispatchTime: string;
    movementId: string;
  };
  id: string;
  permitId: string;
  lineNo: number;
  warehouseId: string;
  warehouseName: string;
  inventoryItemId: string;
  catalogItemId: string;
  itemName: string;
  unit: string;
  lotNumber: string;
  requestedQty: number;
  approvedQty: number;
  outMovementId: string;
  returnMovementId: string;
  notes: string;
};

export type ExitPermitRow = {
  id: string;
  permitNo: string;
  exitTypeId: string;
  exitTypeCode: string;
  exitTypeName: string;
  requiresReturn: boolean;
  reason: string;
  recipientName: string;
  destination: string;
  plannedExitDate: string;
  expectedReturnDate: string;
  notes: string;
  status: ExitPermitStatus;
  statusLabel: string;
  revision: number;
  requesterUserId: string;
  requesterName: string;
  warehouseReviewerId: string;
  warehouseReviewerName: string;
  warehouseReviewedAt: string;
  warehouseNote: string;
  securityReviewerId: string;
  securityReviewerName: string;
  securityReviewedAt: string;
  securityNote: string;
  managementReviewerId: string;
  managementReviewerName: string;
  managementReviewedAt: string;
  managementNote: string;
  gateActorId: string;
  gateActorName: string;
  actualExitDate: string;
  actualExitAt: string;
  gateNote: string;
  returnActorId: string;
  returnActorName: string;
  actualReturnDate: string;
  actualReturnAt: string;
  returnNote: string;
  rejectionStage: string;
  rejectionReason: string;
  rejectedById: string;
  rejectedByName: string;
  rejectedAt: string;
  createdAt: string;
  updatedAt: string;
  isOpenReturn: boolean;
  isOverdue: boolean;
  overdueDays: number;
  remainingDays: number | null;
  canPrintSheet: boolean;
  allFourConfirmed: boolean;
  items: ExitPermitItemRow[];
};

export type ExitPermitHistoryRow = {
  id: string;
  permitId: string;
  stage: string;
  action: string;
  actorUserId: string;
  actorName: string;
  note: string;
  details: Record<string, unknown>;
  createdAt: string;
};

export type ExitPermitStockOption = {
  id: string;
  warehouseId: string;
  warehouseName: string;
  catalogItemId: string;
  itemName: string;
  unit: string;
  lotNumber: string;
  currentQty: number;
  maxOutboundQty: number;
  blocked: boolean;
  blockReason: string;
};

export function computeReturnTracking(
  permit: { requiresReturn?: boolean | number; requires_return?: number; status?: string; expectedReturnDate?: string; expected_return_date?: string },
  todayJalali?: string
): { isOpenReturn: boolean; isOverdue: boolean; overdueDays: number; remainingDays: number | null };

export function exitPermitStatusLabel(status: string, requiresReturn: boolean): string;

export function listExitPermitStockOptions(db: D1Database): Promise<{
  warehouses: { id: string; code: string; name: string; warehouseType: string }[];
  items: ExitPermitStockOption[];
}>;

export function listExitPermits(
  db: D1Database,
  user: unknown,
  options?: { status?: string; report?: string; includeStock?: boolean; today?: string }
): Promise<{
  permits: ExitPermitRow[];
  openReturnPermits: ExitPermitRow[];
  overdueSummary: { totalOpen: number; overdueCount: number; dueTodayCount: number; onTimeCount: number };
  types: ExitPermitTypeRow[];
  capabilities: ExitPermitCapabilities;
  today: string;
  warehouses?: { id: string; code: string; name: string; warehouseType: string }[];
  stockItems?: ExitPermitStockOption[];
}>;

export function readExitPermit(
  db: D1Database,
  user: unknown,
  id: string,
  options?: { today?: string }
): Promise<{
  permit: ExitPermitRow;
  history: ExitPermitHistoryRow[];
  capabilities: ExitPermitCapabilities;
}>;

export function createExitPermit(
  db: D1Database,
  user: unknown,
  payload: Record<string, unknown>
): Promise<{ id: string; permitNo: string; statements: D1PreparedStatement[] }>;

export function warehouseApproveExitPermit(
  db: D1Database,
  user: unknown,
  payload: Record<string, unknown>
): Promise<{ id: string; statements: D1PreparedStatement[] }>;

export function warehouseRejectExitPermit(
  db: D1Database,
  user: unknown,
  payload: Record<string, unknown>
): Promise<{ id: string; statements: D1PreparedStatement[] }>;

export function securityApproveExitPermit(
  db: D1Database,
  user: unknown,
  payload: Record<string, unknown>
): Promise<{ id: string; statements: D1PreparedStatement[] }>;

export function securityRejectExitPermit(
  db: D1Database,
  user: unknown,
  payload: Record<string, unknown>
): Promise<{ id: string; statements: D1PreparedStatement[] }>;

export function managementApproveExitPermit(
  db: D1Database,
  user: unknown,
  payload: Record<string, unknown>
): Promise<{ id: string; statements: D1PreparedStatement[] }>;

export function managementRejectExitPermit(
  db: D1Database,
  user: unknown,
  payload: Record<string, unknown>
): Promise<{ id: string; statements: D1PreparedStatement[] }>;

export function recordGateExit(
  db: D1Database,
  user: unknown,
  payload: Record<string, unknown>
): Promise<{ id: string; movementIds: string[]; statements: D1PreparedStatement[] }>;

export function recordExitPermitReturn(
  db: D1Database,
  user: unknown,
  payload: Record<string, unknown>
): Promise<{ id: string; movementIds: string[]; statements: D1PreparedStatement[] }>;
