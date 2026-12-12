import { productionDateKey, todayInTehran } from './factory-integrity.mjs';
import { sterileGateIdentity } from './sterile-gate-identity.mjs';
import { payloadHash } from './operation-payload.mjs';
import { sterileCaseEvent } from './sterile-case.mjs';
import { prepareOutboundLotGuard, readOutboundLotState } from './outbound-lot-metadata.mjs';
import { requiredOutboundStock } from './outbound-stock-quantity.mjs';
import { OperationError } from './operation-state.mjs';
import { purchaseCreateQuantity, purchaseCreateQuantityIssues } from './purchase-form.mjs';
import { compareExactQuantity, exactQuantitySum } from './purchase-receipts.mjs';
import { qcStockMovementGuard } from './qc-receipt-policy.mjs';
import { stockResultGuard, stockTransactionGuard } from './stock-transaction-guard.mjs';
import { dayDiff, jalaliToIso } from './task-dates.mjs';
import { indexWarehouseOutboundAvailability } from './warehouse-outbound-availability.mjs';
import { exactTransferBalance } from './warehouse-transfer-exact.mjs';
import {
  canCreateExitPermit,
  canManagementExitPermit,
  canSecurityExitPermit,
  canViewExitPermits,
  canWarehouseExitPermit,
  exitPermitCapabilities,
} from './exit-permits-access.mjs';
import { ensureExitPermitTypeSchema, listExitPermitTypes } from './exit-permit-types.mjs';

const fail = (message, status = 400) => {
  throw new OperationError(message, status);
};

const cleanText = (value, max) => {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return trimmed.length <= max ? trimmed : trimmed.slice(0, max);
};

const toLatinDigits = (value) =>
  String(value ?? '')
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));

function tehranTimeNow(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Tehran',
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value])
  );
  const hh = parts.hour === '24' ? '00' : String(parts.hour || '00').padStart(2, '0');
  const mm = String(parts.minute || '00').padStart(2, '0');
  return `${hh}:${mm}`;
}

function normalizeTime24(value, fallback) {
  const raw = toLatinDigits(value || '').trim();
  if (!raw) return fallback;
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw);
  if (!match) fail('ساعت خروج باید با قالب ۲۴ ساعته (مثلاً ۱۴:۳۰) وارد شود.');
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) fail('ساعت خروج معتبر نیست.');
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function parseQuantity(raw, unit) {
  const qty = purchaseCreateQuantity(raw);
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isSafeInteger(Math.round(qty * 1000)) || Number(qty.toFixed(3)) !== qty) {
    fail('مقدار هر قلم باید عددی مثبت با حداکثر سه رقم اعشار باشد.');
  }
  const issue = purchaseCreateQuantityIssues([{ unit, quantity: qty }])[0];
  if (issue) fail(issue.message);
  return qty;
}

export function computeReturnTracking(permit, todayJalali = todayInTehran()) {
  const requiresReturn = Boolean(Number(permit.requiresReturn ?? permit.requires_return));
  const status = String(permit.status || '');
  const expectedReturnDate = String(permit.expectedReturnDate ?? permit.expected_return_date ?? '');
  const isOpenReturn = requiresReturn && status === 'exited';
  if (!isOpenReturn) {
    return { isOpenReturn: false, isOverdue: false, overdueDays: 0, remainingDays: null };
  }
  const expectedIso = jalaliToIso(expectedReturnDate);
  const todayIso = jalaliToIso(todayJalali);
  if (!expectedIso || !todayIso) {
    return { isOpenReturn: true, isOverdue: false, overdueDays: 0, remainingDays: null };
  }
  const diff = dayDiff(expectedIso, todayIso); // positive => overdue
  return {
    isOpenReturn: true,
    isOverdue: diff > 0,
    overdueDays: diff > 0 ? diff : 0,
    remainingDays: diff <= 0 ? -diff : 0,
  };
}

export function exitPermitStatusLabel(status, requiresReturn) {
  if (status === 'pending_warehouse') return 'در انتظار تأیید انباردار';
  if (status === 'pending_security') return 'در انتظار تأیید نگهبانی';
  if (status === 'pending_management') return 'در انتظار امضای مدیریت';
  if (status === 'approved_for_exit') return 'صادرشده — آمادهٔ خروج در درب';
  if (status === 'exited') return requiresReturn ? 'خارج‌شده — در انتظار برگشت' : 'خارج‌شده (تکمیل‌شده)';
  if (status === 'returned') return 'برگشت‌خورده و بسته‌شده';
  if (status === 'rejected') return 'ردشده';
  return status;
}

const PERMIT_SELECT = `
  p.id,
  p.permit_no AS permitNo,
  p.exit_type_id AS exitTypeId,
  p.exit_type_code AS exitTypeCode,
  p.exit_type_name AS exitTypeName,
  p.requires_return AS requiresReturn,
  p.reason,
  p.recipient_name AS recipientName,
  p.destination,
  p.planned_exit_date AS plannedExitDate,
  p.expected_return_date AS expectedReturnDate,
  p.notes,
  p.status,
  p.revision,
  p.requester_user_id AS requesterUserId,
  p.requester_name AS requesterName,
  p.warehouse_reviewer_id AS warehouseReviewerId,
  p.warehouse_reviewer_name AS warehouseReviewerName,
  p.warehouse_reviewed_at AS warehouseReviewedAt,
  p.warehouse_note AS warehouseNote,
  p.security_reviewer_id AS securityReviewerId,
  p.security_reviewer_name AS securityReviewerName,
  p.security_reviewed_at AS securityReviewedAt,
  p.security_note AS securityNote,
  p.management_reviewer_id AS managementReviewerId,
  p.management_reviewer_name AS managementReviewerName,
  p.management_reviewed_at AS managementReviewedAt,
  p.management_note AS managementNote,
  p.gate_actor_id AS gateActorId,
  p.gate_actor_name AS gateActorName,
  p.actual_exit_date AS actualExitDate,
  p.actual_exit_at AS actualExitAt,
  p.gate_note AS gateNote,
  p.return_actor_id AS returnActorId,
  p.return_actor_name AS returnActorName,
  p.actual_return_date AS actualReturnDate,
  p.actual_return_at AS actualReturnAt,
  p.return_note AS returnNote,
  p.rejection_stage AS rejectionStage,
  p.rejection_reason AS rejectionReason,
  p.rejected_by_id AS rejectedById,
  p.rejected_by_name AS rejectedByName,
  p.rejected_at AS rejectedAt,
  p.created_at AS createdAt,
  p.updated_at AS updatedAt
`;

function decoratePermit(row, items, todayJalali) {
  const requiresReturn = Number(row.requiresReturn) === 1;
  const tracking = computeReturnTracking({ ...row, requiresReturn }, todayJalali);
  const approvalsComplete = Boolean(
    row.warehouseReviewedAt && row.securityReviewedAt && row.managementReviewedAt
  );
  const allFourComplete = Boolean(approvalsComplete && row.actualExitAt);
  return {
    ...row,
    requiresReturn,
    revision: Number(row.revision || 0),
    statusLabel: exitPermitStatusLabel(row.status, requiresReturn),
    ...tracking,
    canPrintSheet: ['approved_for_exit', 'exited', 'returned'].includes(row.status) && approvalsComplete,
    allFourConfirmed: allFourComplete,
    items,
  };
}

// A dispatch, its sole outgoing movement and the approved line must agree.
// The same predicate runs inside the write batch, before the movement is claimed.
const STERILE_MATCH = `
  FROM exit_permit_items l
  JOIN exit_permits p ON p.id=l.permit_id AND p.status='approved_for_exit' AND p.requires_return=0
  JOIN sterile_dispatches d ON d.inventory_item_id=l.inventory_item_id
  JOIN inventory_movements m ON m.reference_no=d.dispatch_no
  WHERE l.out_movement_id='' AND ${sterileGateIdentity}
    AND NOT EXISTS (SELECT 1 FROM exit_permit_items used WHERE used.out_movement_id=m.id)
    AND NOT EXISTS (SELECT 1 FROM sterile_dispatch_events e WHERE e.dispatch_id=d.id AND e.event_type='gate_exit')`;

async function loadGateOptions(db, lines) {
  const byId = new Map(lines.map(line => [line.id, line]));
  if (!byId.size) return;
  const { results } = await db.prepare(`
    SELECT l.id AS lineId, d.id, d.dispatch_no AS dispatchNo, d.dispatch_date AS dispatchDate,
           d.dispatch_time AS dispatchTime, d.status, d.destination_name AS destinationName,
           d.quantity, d.unit, d.lot_number AS lotNumber, m.id AS movementId
    ${STERILE_MATCH} AND l.id IN (SELECT value FROM json_each(?))
    ORDER BY d.dispatch_date DESC, d.created_at DESC, d.id`).bind(JSON.stringify([...byId.keys()])).all();
  for (const row of results) {
    if (!productionDateKey(row.dispatchDate)) continue;
    const line = byId.get(row.lineId);
    line.sterileOptions.push({ ...row, version: await payloadHash(row) });
  }
}

async function loadItemsByPermitIds(db, ids, canSecurity = false) {
  const map = new Map();
  if (!ids.length) return map;
  const rows = (
    await db
      .prepare(
        `SELECT id, permit_id AS permitId, line_no AS lineNo, warehouse_id AS warehouseId,
                warehouse_name AS warehouseName, inventory_item_id AS inventoryItemId,
                catalog_item_id AS catalogItemId, item_name AS itemName, unit,
                lot_number AS lotNumber, requested_qty AS requestedQty,
                approved_qty AS approvedQty, out_movement_id AS outMovementId,
                return_movement_id AS returnMovementId, notes,
                CASE WHEN ? AND EXISTS (
                  SELECT 1 FROM exit_permits p WHERE p.id=l.permit_id AND p.status='approved_for_exit'
                    AND p.requires_return=0
                ) AND EXISTS (SELECT 1 FROM sterile_dispatches d WHERE d.inventory_item_id=l.inventory_item_id)
                THEN 1 ELSE 0 END AS needsChoice,
                CASE WHEN out_movement_id<>'' THEN (
                  SELECT link.value FROM exit_permit_history h,
                    json_each(CASE WHEN json_valid(h.details_json) THEN h.details_json ELSE '{}' END, '$.sterileLinks') link
                  WHERE h.permit_id=l.permit_id AND h.action='gate_exit' AND link.type='object'
                    AND json_extract(link.value,'$.lineId')=l.id AND json_extract(link.value,'$.movementId')=l.out_movement_id
                ) END AS sterileLinkJson
         FROM exit_permit_items l
         WHERE permit_id IN (SELECT value FROM json_each(?))
         ORDER BY permit_id, line_no`
      )
      .bind(Number(canSecurity), JSON.stringify(ids))
      .all()
  ).results;
  const pending = [];
  for (const { needsChoice, sterileLinkJson, ...item } of rows) {
    const list = map.get(item.permitId) || [];
    const line = {
      ...item,
      lineNo: Number(item.lineNo),
      requestedQty: Number(item.requestedQty),
      approvedQty: Number(item.approvedQty),
      ...(sterileLinkJson ? { sterileLink: JSON.parse(sterileLinkJson) } : {}),
      ...(needsChoice ? { requiresGateChoice: true, sterileOptions: [] } : {}),
    };
    if (needsChoice) pending.push(line);
    list.push(line);
    map.set(item.permitId, list);
  }
  await loadGateOptions(db, pending);
  return map;
}

async function generatePermitNo(db, plannedDate) {
  const year = String(plannedDate || todayInTehran()).slice(0, 4) || '1405';
  const prefix = `EP-${year}-`;
  const last = await db
    .prepare('SELECT permit_no AS permitNo FROM exit_permits WHERE permit_no LIKE ? ORDER BY permit_no DESC LIMIT 1')
    .bind(`${prefix}%`)
    .first();
  let nextSeq = 1;
  if (last?.permitNo) {
    const suffix = Number(String(last.permitNo).slice(prefix.length));
    if (Number.isSafeInteger(suffix) && suffix > 0) nextSeq = suffix + 1;
  }
  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
}

// Use the warehouse ledger's exact Lot and pooled floors from one consistent read.
// The supply revision tracks changes to stock, reservations, allocations and catalog.
async function permitStock(db) {
  const row = await db.prepare(`SELECT revision,
    (SELECT json_group_array(json_object(
      'id',i.id,'warehouse_id',i.warehouse_id,'warehouse_name',w.name,'active',w.is_active,
      'catalog_item_id',i.catalog_item_id,'item_name',i.item_name,'unit',i.unit,
      'current_qty',i.current_qty,'lot_number',i.lot_number)
      ORDER BY w.name,i.item_name,i.lot_number) FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id) AS items,
    (SELECT json_group_array(json_object('id',id,'name',name,'base_unit',base_unit)) FROM inventory_catalog) AS catalog,
    (SELECT json_group_array(json_object(
      'id',id,'warehouse_id',warehouse_id,'catalog_item_id',catalog_item_id,'item_name',item_name,
      'quantity',quantity,'fulfilled_qty',fulfilled_qty,'status',status,'source_type',source_type,'source_line_id',source_line_id))
      FROM stock_reservations WHERE status='active') AS holds,
    (SELECT json_group_array(json_object('reservation_id',reservation_id,'item_id',item_id,'unit',unit))
      FROM production_stock_allocations) AS allocations
    FROM production_supply_revision WHERE id=1`).first();
  if (!row) fail('ماندهٔ آزاد انبار قابل بررسی نیست.', 409);
  const items = JSON.parse(row.items);
  const availability = indexWarehouseOutboundAvailability({
    inventoryItems: items, catalog: JSON.parse(row.catalog), reservations: JSON.parse(row.holds),
    allocations: JSON.parse(row.allocations), complete: true,
  });
  const guard = db.prepare(`SELECT CASE WHEN (SELECT revision FROM production_supply_revision WHERE id=1)=?
    THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(row.revision);
  return { items, availability, guard, requested: new Map() };
}

export async function listExitPermitStockOptions(db) {
  const warehouses = (
    await db
      .prepare('SELECT id, code, name, warehouse_type AS warehouseType FROM warehouses WHERE is_active = 1 ORDER BY name')
      .all()
  ).results;
  const stock = await permitStock(db);
  const rawItems = stock.items.filter((row) => row.active && row.current_qty > 0);
  // Listing needs a single snapshot. Approvals and gate writes still prepare their own guards.
  const lotState = rawItems.length ? await readOutboundLotState(db) : null;
  const items = rawItems.map((row) => {
    const free = stock.availability(row.id);
    const maxOutboundQty = free.maxOutboundQty ?? 0;
    const metadata = lotState?.metadata.get(row.id);
    const unavailable = free.reason || (maxOutboundQty <= 0 ? 'موجودی آزاد برای این سری وجود ندارد.' : '');
    return {
      id: row.id,
      warehouseId: row.warehouse_id,
      warehouseName: row.warehouse_name,
      catalogItemId: row.catalog_item_id || '',
      itemName: row.item_name,
      unit: row.unit,
      lotNumber: row.lot_number || '',
      currentQty: row.current_qty,
      maxOutboundQty,
      blocked: Boolean(metadata?.blocked || unavailable),
      blockReason: String(metadata?.reason || unavailable),
    };
  });
  return { warehouses, items };
}

export async function listExitPermits(db, user, options = {}) {
  if (!canViewExitPermits(user)) fail('دسترسی مشاهدهٔ مجوز خروج برای نقش شما فعال نیست.', 403);
  await ensureExitPermitTypeSchema(db);
  const caps = exitPermitCapabilities(user);
  const todayJalali = options.today ? productionDateKey(options.today) || todayInTehran() : todayInTehran();
  const statusFilter = cleanText(options.status, 40);
  const reportMode = cleanText(options.report, 40);
  const conditions = [];
  const args = [];
  if (!caps.canSeeAll) {
    conditions.push('p.requester_user_id = ?');
    args.push(user.id);
  }
  if (reportMode === 'open-overdue') {
    conditions.push("p.requires_return = 1 AND p.status = 'exited'");
  } else if (statusFilter) {
    conditions.push('p.status = ?');
    args.push(statusFilter);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = (
    await db
      .prepare(
        `SELECT ${PERMIT_SELECT}
         FROM exit_permits p
         ${where}
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT 200`
      )
      .bind(...args)
      .all()
  ).results;
  const itemsMap = await loadItemsByPermitIds(
    db,
    rows.map((row) => row.id),
    caps.canSecurity
  );
  let permits = rows.map((row) => decoratePermit(row, itemsMap.get(row.id) || [], todayJalali));
  if (reportMode === 'open-overdue') {
    permits.sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      if (b.overdueDays !== a.overdueDays) return b.overdueDays - a.overdueDays;
      return String(a.expectedReturnDate).localeCompare(String(b.expectedReturnDate));
    });
  }
  const allOpenRows = (
    await db
      .prepare(
        `SELECT ${PERMIT_SELECT}
         FROM exit_permits p
         WHERE p.requires_return = 1 AND p.status = 'exited'
         ${caps.canSeeAll ? '' : 'AND p.requester_user_id = ?'}
         ORDER BY p.expected_return_date ASC, p.created_at ASC`
      )
      .bind(...(caps.canSeeAll ? [] : [user.id]))
      .all()
  ).results;
  const openItemsMap = await loadItemsByPermitIds(
    db,
    allOpenRows.map((row) => row.id)
  );
  const openReturnPermits = allOpenRows
    .map((row) => decoratePermit(row, openItemsMap.get(row.id) || [], todayJalali))
    .sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      if (b.overdueDays !== a.overdueDays) return b.overdueDays - a.overdueDays;
      return String(a.expectedReturnDate).localeCompare(String(b.expectedReturnDate));
    });
  const overdueSummary = {
    totalOpen: openReturnPermits.length,
    overdueCount: openReturnPermits.filter((row) => row.isOverdue).length,
    dueTodayCount: openReturnPermits.filter((row) => !row.isOverdue && row.remainingDays === 0).length,
    onTimeCount: openReturnPermits.filter((row) => !row.isOverdue && (row.remainingDays ?? 1) > 0).length,
  };
  const types = await listExitPermitTypes(db, { activeOnly: true });
  const stock = options.includeStock ? await listExitPermitStockOptions(db) : null;
  return {
    permits,
    openReturnPermits,
    overdueSummary,
    types,
    capabilities: caps,
    today: todayJalali,
    ...(stock ? { warehouses: stock.warehouses, stockItems: stock.items } : {}),
  };
}

export async function readExitPermit(db, user, id, options = {}) {
  if (!canViewExitPermits(user)) fail('دسترسی مشاهدهٔ مجوز خروج برای نقش شما فعال نیست.', 403);
  const caps = exitPermitCapabilities(user);
  const cleanId = cleanText(id, 100);
  if (!cleanId) fail('شناسهٔ مجوز خروج معتبر نیست.', 400);
  const row = await db
    .prepare(
      `SELECT ${PERMIT_SELECT}
       FROM exit_permits p
       WHERE p.id = ? ${caps.canSeeAll ? '' : 'AND p.requester_user_id = ?'}`
    )
    .bind(...(caps.canSeeAll ? [cleanId] : [cleanId, user.id]))
    .first();
  if (!row) fail('مجوز خروج پیدا نشد.', 404);
  const itemsMap = await loadItemsByPermitIds(db, [cleanId], caps.canSecurity);
  const history = (
    await db
      .prepare(
        `SELECT id, permit_id AS permitId, stage, action, actor_user_id AS actorUserId,
                actor_name AS actorName, note, details_json AS detailsJson, created_at AS createdAt
         FROM exit_permit_history
         WHERE permit_id = ?
         ORDER BY created_at ASC, id ASC`
      )
      .bind(cleanId)
      .all()
  ).results;
  const todayJalali = options.today ? productionDateKey(options.today) || todayInTehran() : todayInTehran();
  return {
    permit: decoratePermit(row, itemsMap.get(cleanId) || [], todayJalali),
    history: history.map((entry) => ({
      ...entry,
      details: (() => {
        try {
          return JSON.parse(entry.detailsJson || '{}');
        } catch {
          return {};
        }
      })(),
    })),
    capabilities: caps,
  };
}

// Verify the same document, lines, stock and (for a loan) original debit again
// inside the write batch. An old line with a missing link cannot be guessed.
async function permitLinesGuard(db, permit, { returning = false, approval = false } = {}) {
  const lines = permit.items;
  if (!lines.length || new Set(lines.map((line) => line.inventoryItemId)).size !== lines.length) {
    fail('ردیف‌های مجوز خالی یا تکراری هستند.', 409);
  }
  const linkedDebit = returning ? `AND l.out_movement_id <> '' AND p.actual_exit_date <> ''
    AND EXISTS (SELECT 1 FROM inventory_movements m
      WHERE m.id=l.out_movement_id AND m.movement_type='out' AND m.reference_no=p.permit_no
        AND m.movement_date=p.actual_exit_date AND m.item_id=l.inventory_item_id
        AND m.warehouse_id=l.warehouse_id AND m.item_name=l.item_name AND m.unit=l.unit
        AND m.lot_number=l.lot_number AND m.quantity=l.approved_qty)` : "AND l.out_movement_id=''";
  const stockMatch = approval ? '' : `AND EXISTS (SELECT 1 FROM inventory_items i
    WHERE i.id=l.inventory_item_id AND i.warehouse_id=l.warehouse_id AND i.catalog_item_id=l.catalog_item_id
      AND i.item_name=l.item_name AND i.unit=l.unit AND i.lot_number=l.lot_number)`;
  const condition = `(SELECT COUNT(*) FROM exit_permit_items WHERE permit_id=?)=?
    AND (SELECT COUNT(*) FROM json_each(?) j
      JOIN exit_permit_items l ON l.id=json_extract(j.value,'$.id')
      JOIN exit_permits p ON p.id=l.permit_id
      JOIN warehouses w ON w.id=l.warehouse_id AND w.is_active=1
      WHERE p.id=? AND p.permit_no=? AND p.actual_exit_date=?
        AND l.warehouse_id=json_extract(j.value,'$.warehouseId')
        AND l.inventory_item_id=json_extract(j.value,'$.inventoryItemId')
        AND l.catalog_item_id=json_extract(j.value,'$.catalogItemId')
        AND l.item_name=json_extract(j.value,'$.itemName') AND l.unit=json_extract(j.value,'$.unit')
        AND l.lot_number=json_extract(j.value,'$.lotNumber') AND l.approved_qty=json_extract(j.value,'$.approvedQty')
        AND l.out_movement_id=json_extract(j.value,'$.outMovementId') AND l.return_movement_id=''
        ${linkedDebit} ${stockMatch})=?`;
  const args = [permit.id, lines.length, JSON.stringify(lines), permit.id, permit.permitNo, permit.actualExitDate, lines.length];
  if (!(await db.prepare(`SELECT 1 WHERE ${condition}`).bind(...args).first())) {
    fail(returning ? 'سند خروج، سری یا واحد کالا با مجوز برگشت تطابق ندارد.' : 'ردیف‌های مجوز با موجودی انبار تطابق ندارند.', 409);
  }
  return db.prepare(`SELECT CASE WHEN ${condition} THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(...args);
}

async function checkOutboundAvailability(db, stock, itemRow, qty) {
  if (Number(itemRow.currentQty) < qty) {
    fail(
      `موجودی «${itemRow.itemName}» (Lot: ${itemRow.lotNumber || 'ثبت‌نشده'}) کافی نیست؛ ماندهٔ فعلی ${itemRow.currentQty} ${itemRow.unit} است.`,
      422
    );
  }
  const free = stock.availability(itemRow.id);
  if (free.status !== 'known') fail(free.reason, 409);
  const key = JSON.stringify([itemRow.warehouseId, itemRow.itemName]);
  const total = exactQuantitySum([stock.requested.get(key) || 0, qty]);
  if (qty > free.maxOutboundQty || compareExactQuantity(total, free.pooledAvailableQty) > 0) {
    fail(`مقدار درخواستی «${itemRow.itemName}» از ماندهٔ آزاد سری یا انبار بیشتر است.`, 409);
  }
  stock.requested.set(key, total);
  const lotGuard = await prepareOutboundLotGuard(db, itemRow.id, { includeBlocked: true });
  if (lotGuard.metadata?.blocked) {
    fail(lotGuard.metadata.reason || `Lot کالای «${itemRow.itemName}» برای خروج مسدود است.`, 409);
  }
  return lotGuard;
}

function historyStatement(db, permitId, stage, action, actor, note = '', details = {}) {
  return db
    .prepare(
      `INSERT INTO exit_permit_history(id, permit_id, stage, action, actor_user_id, actor_name, note, details_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      `EPH-${crypto.randomUUID()}`,
      permitId,
      stage,
      action,
      actor.id,
      actor.displayName,
      note,
      JSON.stringify(details)
    );
}

function auditStatement(db, actor, action, permitId, summary, beforeData, afterData) {
  return db
    .prepare(
      `INSERT INTO audit_events(id, area, action, entity_type, entity_id, summary, before_data, after_data, created_by_user_id, created_by_name)
       VALUES (?, 'exit_permits', ?, 'exit_permit', ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      `AUD-${crypto.randomUUID()}`,
      action,
      permitId,
      summary,
      JSON.stringify(beforeData || {}),
      JSON.stringify(afterData || {}),
      actor.id,
      actor.displayName
    );
}

export async function createExitPermit(db, user, payload) {
  if (!canCreateExitPermit(user)) fail('اجازه ثبت مجوز خروج برای نقش شما فعال نیست.', 403);
  await ensureExitPermitTypeSchema(db);
  const exitTypeId = cleanText(payload.exitTypeId, 100);
  if (!exitTypeId) fail('نوع خروج را انتخاب کنید.');
  const exitType = await db
    .prepare('SELECT id, code, name, requires_return AS requiresReturn FROM exit_permit_types WHERE id = ? AND is_active = 1')
    .bind(exitTypeId)
    .first();
  if (!exitType) fail('نوع خروج انتخاب‌شده فعال نیست؛ از فهرست تعاریف پایه انتخاب کنید.', 400);

  const reason = cleanText(payload.reason, 500);
  const recipientName = cleanText(payload.recipientName, 200);
  const destination = cleanText(payload.destination, 250);
  const notes = cleanText(payload.notes, 1500);
  if (!reason) fail('علت خروج را وارد کنید.');
  if (!recipientName) fail('نام گیرنده یا تحویل‌گیرنده را وارد کنید.');

  const plannedExitDate = productionDateKey(payload.plannedExitDate || '');
  if (!plannedExitDate) fail('تاریخ خروج معتبر (شمسی) وارد کنید.');

  const requiresReturn = Number(exitType.requiresReturn) === 1;
  const rawReturnDate = String(payload.expectedReturnDate || '').trim();
  const expectedReturnDate = rawReturnDate ? productionDateKey(rawReturnDate) : '';
  if (requiresReturn && !expectedReturnDate) {
    fail(`برای نوع خروج «${exitType.name}»، ثبت تاریخ برگشت اجباری است.`);
  }
  if (rawReturnDate && !expectedReturnDate) {
    fail('تاریخ برگشت واردشده معتبر نیست.');
  }
  if (expectedReturnDate && expectedReturnDate < plannedExitDate) {
    fail('تاریخ برگشت نمی‌تواند پیش از تاریخ خروج باشد.');
  }

  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  if (!rawItems.length) fail('حداقل یک قلم کالا برای مجوز خروج اضافه کنید.');
  if (rawItems.length > 50) fail('در هر مجوز خروج حداکثر ۵۰ قلم قابل ثبت است.');

  const seenItemIds = new Set();
  const validatedItems = [];
  for (let i = 0; i < rawItems.length; i++) {
    const line = rawItems[i] || {};
    const warehouseId = cleanText(line.warehouseId, 100);
    const inventoryItemId = cleanText(line.inventoryItemId, 100);
    if (!warehouseId || !inventoryItemId) {
      fail(`در ردیف ${i + 1}، انتخاب انبار و کالای موجود الزامی است.`);
    }
    if (seenItemIds.has(inventoryItemId)) {
      fail('یک ردیف موجودی/Lot نمی‌تواند دو بار در همان مجوز تکرار شود؛ مقدار کل آن را در یک ردیف ثبت کنید.');
    }
    seenItemIds.add(inventoryItemId);
    const item = await db
      .prepare(
        `SELECT i.id, i.warehouse_id AS warehouseId, w.name AS warehouseName,
                i.catalog_item_id AS catalogItemId, i.item_name AS itemName,
                i.unit, i.lot_number AS lotNumber, i.current_qty AS currentQty
         FROM inventory_items i
         JOIN warehouses w ON w.id = i.warehouse_id AND w.is_active = 1
         WHERE i.id = ? AND i.warehouse_id = ?`
      )
      .bind(inventoryItemId, warehouseId)
      .first();
    if (!item) fail(`ردیف موجودی انتخاب‌شده در ردیف ${i + 1} در این انبار فعال پیدا نشد.`);
    const qty = parseQuantity(line.quantity ?? line.requestedQty, item.unit);
    validatedItems.push({
      id: `EPI-${crypto.randomUUID()}`,
      lineNo: i + 1,
      warehouseId: item.warehouseId,
      warehouseName: item.warehouseName,
      inventoryItemId: item.id,
      catalogItemId: item.catalogItemId || '',
      itemName: item.itemName,
      unit: item.unit,
      lotNumber: item.lotNumber || '',
      requestedQty: qty,
      approvedQty: qty,
      notes: cleanText(line.notes, 500),
    });
  }

  const permitId = `EP-${crypto.randomUUID()}`;
  const permitNo = await generatePermitNo(db, plannedExitDate);

  const statements = [
    db
      .prepare(
        `SELECT CASE WHEN EXISTS(SELECT 1 FROM exit_permit_types WHERE id = ? AND is_active = 1)
         THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`
      )
      .bind(exitType.id),
    db
      .prepare(
        `INSERT INTO exit_permits(
          id, permit_no, exit_type_id, exit_type_code, exit_type_name, requires_return,
          reason, recipient_name, destination, planned_exit_date, expected_return_date,
          notes, status, revision, requester_user_id, requester_name
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_warehouse', 0, ?, ?)`
      )
      .bind(
        permitId,
        permitNo,
        exitType.id,
        exitType.code,
        exitType.name,
        requiresReturn ? 1 : 0,
        reason,
        recipientName,
        destination,
        plannedExitDate,
        expectedReturnDate,
        notes,
        user.id,
        user.displayName
      ),
    ...validatedItems.map((item) =>
      db
        .prepare(
          `INSERT INTO exit_permit_items(
            id, permit_id, line_no, warehouse_id, warehouse_name, inventory_item_id,
            catalog_item_id, item_name, unit, lot_number, requested_qty, approved_qty, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          item.id,
          permitId,
          item.lineNo,
          item.warehouseId,
          item.warehouseName,
          item.inventoryItemId,
          item.catalogItemId,
          item.itemName,
          item.unit,
          item.lotNumber,
          item.requestedQty,
          item.approvedQty,
          item.notes
        )
    ),
    historyStatement(db, permitId, 'requester', 'create', user, notes, {
      permitNo,
      exitTypeCode: exitType.code,
      exitTypeName: exitType.name,
      requiresReturn,
      itemCount: validatedItems.length,
    }),
    auditStatement(
      db,
      user,
      'create_exit_permit',
      permitId,
      `ثبت مجوز خروج ${permitNo} (${exitType.name}) برای «${recipientName}»`,
      {},
      { permitNo, exitTypeCode: exitType.code, recipientName, plannedExitDate, expectedReturnDate, items: validatedItems }
    ),
  ];

  return { id: permitId, permitNo, statements };
}

function checkRevision(permit, payload) {
  if (typeof payload.revision !== 'number' || !Number.isSafeInteger(payload.revision) || permit.revision !== payload.revision) {
    fail('وضعیت این مجوز خروج تغییر کرده است؛ صفحه را تازه‌سازی کنید.', 409);
  }
}

export async function warehouseApproveExitPermit(db, user, payload) {
  if (!canWarehouseExitPermit(user)) fail('تأیید مرحلهٔ انبار فقط برای انباردار مجاز فعال است.', 403);
  const { permit } = await readExitPermit(db, user, payload.id);
  if (permit.status !== 'pending_warehouse') {
    fail('این مجوز در مرحلهٔ تأیید انباردار نیست.', 409);
  }
  checkRevision(permit, payload);

  const note = cleanText(payload.note, 1000);
  const adjustments = Array.isArray(payload.items) ? payload.items : [];
  const adjustById = new Map(adjustments.map((entry) => [String(entry?.id || ''), entry]));

  const stock = await permitStock(db);
  const guards = [stock.guard, await permitLinesGuard(db, permit, { approval: true })];
  const updatedItems = [];
  const seenStockIds = new Set();
  const changesSummary = [];

  for (const existing of permit.items) {
    const patch = adjustById.get(existing.id);
    const nextStockId = patch?.inventoryItemId ? cleanText(patch.inventoryItemId, 100) : existing.inventoryItemId;
    if (seenStockIds.has(nextStockId)) {
      fail('یک ردیف موجودی/Lot نمی‌تواند در دو سطر مجوز تکرار شود.');
    }
    seenStockIds.add(nextStockId);

    const stockRow = await db
      .prepare(
        `SELECT i.id, i.warehouse_id AS warehouseId, w.name AS warehouseName,
                i.catalog_item_id AS catalogItemId, i.item_name AS itemName,
                i.unit, i.lot_number AS lotNumber, i.current_qty AS currentQty
         FROM inventory_items i
         JOIN warehouses w ON w.id = i.warehouse_id AND w.is_active = 1
         WHERE i.id = ? AND i.warehouse_id = ?`
      )
      .bind(nextStockId, existing.warehouseId)
      .first();
    if (!stockRow) fail(`ردیف موجودی انتخاب‌شده برای «${existing.itemName}» در انبار مربوطه پیدا نشد.`, 400);
    if (stockRow.itemName !== existing.itemName || (stockRow.catalogItemId || '') !== existing.catalogItemId ||
        (nextStockId === existing.inventoryItemId && (stockRow.lotNumber || '') !== existing.lotNumber)) {
      fail(`فقط انتخاب سری دیگری از همان کالای «${existing.itemName}» مجاز است.`, 409);
    }
    if (stockRow.unit !== existing.unit) {
      fail(`واحد ردیف انتخاب‌شده برای «${existing.itemName}» باید «${existing.unit}» باشد.`, 400);
    }

    const nextQty = patch && patch.approvedQty !== undefined
      ? parseQuantity(patch.approvedQty, stockRow.unit)
      : existing.approvedQty;
    const lot = await checkOutboundAvailability(db, stock, stockRow, requiredOutboundStock(String(nextQty), nextQty));
    guards.push(lot.guard);

    if (nextQty !== existing.approvedQty || nextStockId !== existing.inventoryItemId) {
      changesSummary.push({
        lineId: existing.id,
        itemName: stockRow.itemName,
        previousQty: existing.approvedQty,
        approvedQty: nextQty,
        previousLot: existing.lotNumber,
        lotNumber: stockRow.lotNumber || '',
      });
    }
    updatedItems.push({
      id: existing.id,
      inventoryItemId: stockRow.id,
      catalogItemId: stockRow.catalogItemId || '',
      itemName: stockRow.itemName,
      lotNumber: stockRow.lotNumber || '',
      approvedQty: nextQty,
    });
  }

  const statements = [
    db
      .prepare(
        `SELECT CASE WHEN EXISTS(
           SELECT 1 FROM exit_permits WHERE id = ? AND status = 'pending_warehouse' AND revision = ?
         ) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`
      )
      .bind(permit.id, permit.revision),
    ...guards,
    ...updatedItems.map((line) =>
      db
        .prepare(
          `UPDATE exit_permit_items
           SET inventory_item_id = ?, catalog_item_id = ?, item_name = ?, lot_number = ?, approved_qty = ?
           WHERE id = ? AND permit_id = ?`
        )
        .bind(line.inventoryItemId, line.catalogItemId, line.itemName, line.lotNumber, line.approvedQty, line.id, permit.id)
    ),
    db
      .prepare(
        `UPDATE exit_permits
         SET status = 'pending_security',
             revision = revision + 1,
             warehouse_reviewer_id = ?,
             warehouse_reviewer_name = ?,
             warehouse_reviewed_at = CURRENT_TIMESTAMP,
             warehouse_note = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'pending_warehouse' AND revision = ?`
      )
      .bind(user.id, user.displayName, note, permit.id, permit.revision),
    db.prepare("SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END"),
    historyStatement(db, permit.id, 'warehouse', 'approve', user, note, { adjustments: changesSummary }),
    auditStatement(
      db,
      user,
      'warehouse_approve_exit_permit',
      permit.id,
      `تأیید انباردار برای مجوز خروج ${permit.permitNo}`,
      { status: permit.status, revision: permit.revision },
      { status: 'pending_security', note, adjustments: changesSummary }
    ),
  ];
  return { id: permit.id, statements };
}

export async function warehouseRejectExitPermit(db, user, payload) {
  if (!canWarehouseExitPermit(user)) fail('رد مرحلهٔ انبار فقط برای انباردار مجاز فعال است.', 403);
  const { permit } = await readExitPermit(db, user, payload.id);
  if (permit.status !== 'pending_warehouse') fail('این مجوز در مرحلهٔ تأیید انباردار نیست.', 409);
  checkRevision(permit, payload);
  const reason = cleanText(payload.reason, 1000);
  if (!reason) fail('علت رد مجوز را وارد کنید.');

  const statements = [
    db
      .prepare(
        `UPDATE exit_permits
         SET status = 'rejected',
             revision = revision + 1,
             rejection_stage = 'warehouse',
             rejection_reason = ?,
             rejected_by_id = ?,
             rejected_by_name = ?,
             rejected_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'pending_warehouse' AND revision = ?`
      )
      .bind(reason, user.id, user.displayName, permit.id, permit.revision),
    db.prepare("SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END"),
    historyStatement(db, permit.id, 'warehouse', 'reject', user, reason, {}),
    auditStatement(
      db,
      user,
      'warehouse_reject_exit_permit',
      permit.id,
      `رد مجوز خروج ${permit.permitNo} در مرحلهٔ انباردار`,
      { status: permit.status },
      { status: 'rejected', reason }
    ),
  ];
  return { id: permit.id, statements };
}

export async function securityApproveExitPermit(db, user, payload) {
  if (!canSecurityExitPermit(user)) fail('تأیید مرحلهٔ نگهبانی فقط برای نقش نگهبانی فعال است.', 403);
  const { permit } = await readExitPermit(db, user, payload.id);
  if (permit.status !== 'pending_security' || !permit.warehouseReviewedAt) {
    fail('این مجوز هنوز به مرحلهٔ تأیید نگهبانی نرسیده است؛ ترتیب تأیید اجباری است.', 409);
  }
  checkRevision(permit, payload);
  const note = cleanText(payload.note, 1000);

  const statements = [
    db
      .prepare(
        `UPDATE exit_permits
         SET status = 'pending_management',
             revision = revision + 1,
             security_reviewer_id = ?,
             security_reviewer_name = ?,
             security_reviewed_at = CURRENT_TIMESTAMP,
             security_note = ?,
             rejection_stage = '',
             rejection_reason = '',
             rejected_by_id = '',
             rejected_by_name = '',
             rejected_at = '',
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'pending_security' AND revision = ? AND warehouse_reviewed_at <> ''`
      )
      .bind(user.id, user.displayName, note, permit.id, permit.revision),
    db.prepare("SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END"),
    historyStatement(db, permit.id, 'security', 'approve', user, note, {}),
    auditStatement(
      db,
      user,
      'security_approve_exit_permit',
      permit.id,
      `تأیید نگهبانی برای مجوز خروج ${permit.permitNo}`,
      { status: permit.status },
      { status: 'pending_management', note }
    ),
  ];
  return { id: permit.id, statements };
}

export async function securityRejectExitPermit(db, user, payload) {
  if (!canSecurityExitPermit(user)) fail('رد مرحلهٔ نگهبانی فقط برای نقش نگهبانی فعال است.', 403);
  const { permit } = await readExitPermit(db, user, payload.id);
  if (permit.status !== 'pending_security') fail('این مجوز در مرحلهٔ تأیید نگهبانی نیست.', 409);
  checkRevision(permit, payload);
  const reason = cleanText(payload.reason, 1000);
  if (!reason) fail('علت رد مجوز را وارد کنید.');

  const statements = [
    db
      .prepare(
        `UPDATE exit_permits
         SET status = 'rejected',
             revision = revision + 1,
             rejection_stage = 'security',
             rejection_reason = ?,
             rejected_by_id = ?,
             rejected_by_name = ?,
             rejected_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'pending_security' AND revision = ?`
      )
      .bind(reason, user.id, user.displayName, permit.id, permit.revision),
    db.prepare("SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END"),
    historyStatement(db, permit.id, 'security', 'reject', user, reason, {}),
    auditStatement(
      db,
      user,
      'security_reject_exit_permit',
      permit.id,
      `رد مجوز خروج ${permit.permitNo} در مرحلهٔ نگهبانی`,
      { status: permit.status },
      { status: 'rejected', reason }
    ),
  ];
  return { id: permit.id, statements };
}

export async function managementApproveExitPermit(db, user, payload) {
  if (!canManagementExitPermit(user)) fail('امضای نهایی و صدور مجوز خروج فقط برای مدیریت فعال است.', 403);
  const { permit } = await readExitPermit(db, user, payload.id);
  if (permit.status !== 'pending_management' || !permit.warehouseReviewedAt || !permit.securityReviewedAt) {
    fail('امضای مدیریت تنها پس از تأیید انباردار و نگهبانی ممکن است.', 409);
  }
  checkRevision(permit, payload);
  const note = cleanText(payload.note, 1000);

  // IMPORTANT: No inventory deduction happens on management approval!
  // Stock is deducted exclusively at Step 5 (actual gate exit).
  const statements = [
    db
      .prepare(
        `UPDATE exit_permits
         SET status = 'approved_for_exit',
             revision = revision + 1,
             management_reviewer_id = ?,
             management_reviewer_name = ?,
             management_reviewed_at = CURRENT_TIMESTAMP,
             management_note = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'pending_management' AND revision = ?
           AND warehouse_reviewed_at <> '' AND security_reviewed_at <> ''`
      )
      .bind(user.id, user.displayName, note, permit.id, permit.revision),
    db.prepare("SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END"),
    historyStatement(db, permit.id, 'management', 'approve', user, note, {}),
    auditStatement(
      db,
      user,
      'management_approve_exit_permit',
      permit.id,
      `امضای نهایی و صدور مجوز خروج ${permit.permitNo}`,
      { status: permit.status },
      { status: 'approved_for_exit', note }
    ),
  ];
  return { id: permit.id, statements };
}

export async function managementRejectExitPermit(db, user, payload) {
  if (!canManagementExitPermit(user)) fail('رد و برگشت مرحلهٔ مدیریت فقط برای مدیریت فعال است.', 403);
  const { permit } = await readExitPermit(db, user, payload.id);
  if (permit.status !== 'pending_management') fail('این مجوز در مرحلهٔ امضای مدیریت نیست.', 409);
  checkRevision(permit, payload);
  const reason = cleanText(payload.reason, 1000);
  if (!reason) fail('علت رد و برگشت به مرحلهٔ قبل را وارد کنید.');

  // Step 4 rejection returns the permit to the previous stage (pending_security)
  // so security must re-verify before sending back to management.
  const statements = [
    db
      .prepare(
        `UPDATE exit_permits
         SET status = 'pending_security',
             revision = revision + 1,
             security_reviewer_id = '',
             security_reviewer_name = '',
             security_reviewed_at = '',
             security_note = '',
             management_reviewer_id = '',
             management_reviewer_name = '',
             management_reviewed_at = '',
             management_note = '',
             rejection_stage = 'management',
             rejection_reason = ?,
             rejected_by_id = ?,
             rejected_by_name = ?,
             rejected_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'pending_management' AND revision = ?`
      )
      .bind(reason, user.id, user.displayName, permit.id, permit.revision),
    db.prepare("SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END"),
    historyStatement(db, permit.id, 'management', 'return_to_previous', user, reason, {
      returnedTo: 'pending_security',
    }),
    auditStatement(
      db,
      user,
      'management_reject_exit_permit',
      permit.id,
      `رد و برگشت مجوز خروج ${permit.permitNo} به مرحلهٔ نگهبانی`,
      { status: permit.status },
      { status: 'pending_security', reason }
    ),
  ];
  return { id: permit.id, statements };
}

function gateSelections(permit, payload, actualExitAt) {
  const { gateLines } = payload;
  const selected = new Map();
  if ('sterileDispatchId' in payload || 'dispatchId' in payload) fail('حواله را برای هر ردیف جداگانه انتخاب کنید.');
  if (gateLines === undefined) {
    if (permit.items.some(line => line.requiresGateChoice)) {
      fail('حوالهٔ استریل یا خروج مستقل را برای هر قلم انتخاب کنید. صفحه را تازه‌سازی کنید.', 409);
    }
    return selected;
  }
  if (!Array.isArray(gateLines) || gateLines.length !== permit.items.length) fail('انتخاب همهٔ ردیف‌های خروج الزامی است.');
  for (const line of permit.items) {
    const choice = gateLines.find(entry => entry?.lineId === line.id);
    if (!choice) fail('ردیف انتخابی با مجوز خروج سازگار نیست.', 409);
    if (choice.ordinary === true && Object.keys(choice).length === 2) continue;
    const dispatch = line.sterileOptions?.find(option => option.id === choice.sterileDispatchId);
    if (!dispatch || !dispatch.id.trim() || dispatch.version !== choice.dispatchVersion || Object.keys(choice).length !== 3) {
      fail('حوالهٔ استریل معتبر نیست، تغییر کرده یا قبلاً در درب ثبت شده است. فهرست را تازه‌سازی کنید.', 409);
    }
    const dispatchAt = `${productionDateKey(dispatch.dispatchDate)} ${normalizeTime24(dispatch.dispatchTime, '00:00')}`;
    if (actualExitAt < dispatchAt) fail('زمان عبور واقعی نمی‌تواند پیش از حوالهٔ استریل باشد.', 409);
    selected.set(line.id, dispatch);
  }
  return selected;
}

function linkGateMovement(db, line, movementId) {
  return [
    db.prepare("UPDATE exit_permit_items SET out_movement_id = ? WHERE id = ? AND permit_id = ? AND out_movement_id = ''")
      .bind(movementId, line.id, line.permitId),
    db.prepare("SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END"),
  ];
}

export async function recordGateExit(db, user, payload) {
  if (!canSecurityExitPermit(user)) fail('ثبت خروج واقعی در درب فقط برای نقش نگهبانی فعال است.', 403);
  const { permit } = await readExitPermit(db, user, payload.id);
  if (
    permit.status !== 'approved_for_exit' ||
    !permit.warehouseReviewedAt ||
    !permit.securityReviewedAt ||
    !permit.managementReviewedAt
  ) {
    fail('ثبت خروج در درب فقط پس از تکمیل تأیید انباردار، نگهبانی و امضای مدیریت مجاز است.', 409);
  }
  checkRevision(permit, payload);

  const actualExitDate = productionDateKey(payload.actualExitDate || todayInTehran());
  if (!actualExitDate) fail('تاریخ خروج واقعی معتبر نیست.');
  const actualExitTime = normalizeTime24(payload.actualExitTime, tehranTimeNow());
  const actualExitAt = `${actualExitDate} ${actualExitTime}`;
  const note = cleanText(payload.note, 1000);

  const selections = gateSelections(permit, payload, actualExitAt);
  const stock = selections.size === permit.items.length ? null : await permitStock(db);
  const stockStatements = [await permitLinesGuard(db, permit)];
  if (stock) stockStatements.push(stock.guard);
  // An old form cannot silently debit an item dispatched after that form was read.
  if (payload.gateLines === undefined && !permit.requiresReturn) {
    stockStatements.push(db.prepare(`SELECT CASE WHEN NOT EXISTS (
      SELECT 1 FROM exit_permit_items l JOIN sterile_dispatches d ON d.inventory_item_id=l.inventory_item_id
      WHERE l.permit_id=?
    ) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(permit.id));
  }
  const movementIds = [];
  const sterileLinks = [];

  for (const line of permit.items) {
    const dispatch = selections.get(line.id);
    if (dispatch) {
      const { id, dispatchNo, dispatchDate, dispatchTime, movementId, status, destinationName } = dispatch;
      sterileLinks.push({ lineId: line.id, dispatchId: id, dispatchNo, dispatchDate, dispatchTime, movementId });
      movementIds.push(movementId);
      stockStatements.push(
        db.prepare(`SELECT CASE WHEN EXISTS (SELECT 1 ${STERILE_MATCH}
          AND l.id=? AND d.id=? AND d.dispatch_no=? AND d.dispatch_date=? AND d.dispatch_time=?
          AND d.status=? AND d.destination_name=? AND m.id=?
        ) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`)
          .bind(line.id, id, dispatchNo, dispatchDate, dispatchTime, status, destinationName, movementId),
        ...linkGateMovement(db, line, movementId),
        sterileCaseEvent(db, id, 'gate_exit', user, {
          permitId: permit.id, permitNo: permit.permitNo, lineId: line.id, movementId, actualExitAt,
        })
      );
      continue;
    }
    const stockRow = await db
      .prepare(
        `SELECT i.id, i.warehouse_id AS warehouseId, w.keeper_user_id AS keeperUserId,
                w.keeper_name AS keeperName, i.catalog_item_id AS catalogItemId,
                i.item_name AS itemName, i.unit, i.lot_number AS lotNumber,
                i.current_qty AS currentQty
         FROM inventory_items i
         JOIN warehouses w ON w.id = i.warehouse_id AND w.is_active = 1
         WHERE i.id = ? AND i.warehouse_id = ?`
      )
      .bind(line.inventoryItemId, line.warehouseId)
      .first();
    if (!stockRow) {
      fail(`ردیف موجودی «${line.itemName}» در انبار مربوطه پیدا نشد؛ خروج انجام نشد.`, 409);
    }
    const qty = Number(line.approvedQty);
    const requiredQty = requiredOutboundStock(String(qty), qty);
    const lotGuard = await checkOutboundAvailability(db, stock, stockRow, requiredQty);
    const balance = exactTransferBalance(db, stockRow.id, stockRow.warehouseId, Number(stockRow.currentQty), -qty, true);
    const movementId = `MOV-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    movementIds.push(movementId);
    const movementNote = `مجوز خروج ${permit.permitNo} (${permit.exitTypeName}) — گیرنده: ${permit.recipientName}${note ? ' · ' + note : ''}`;

    stockStatements.push(
      await qcStockMovementGuard(db, stockRow.itemName, stockRow.lotNumber || ''),
      lotGuard.guard,
      stockResultGuard(db, stockRow.id, stockRow.warehouseId, -qty),
      balance.guard,
      stockTransactionGuard(db, stockRow.id, stockRow.warehouseId, requiredQty),
      db
        .prepare(
          `SELECT CASE WHEN
             (SELECT COALESCE(SUM(current_qty), 0) FROM inventory_items WHERE warehouse_id = ? AND item_name = ?) -
             (SELECT COALESCE(SUM(MAX(quantity - fulfilled_qty, 0)), 0) FROM stock_reservations WHERE warehouse_id = ? AND item_name = ? AND status = 'active') >= ?
           THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`
        )
        .bind(stockRow.warehouseId, stockRow.itemName, stockRow.warehouseId, stockRow.itemName, requiredQty),
      db
        .prepare('UPDATE inventory_items SET current_qty = ?, last_movement_at = ? WHERE id = ?')
        .bind(balance.nextQuantity, actualExitDate, stockRow.id),
      db
        .prepare(
          `INSERT INTO inventory_movements(
             id, movement_type, warehouse_id, item_id, item_name, unit, quantity, supplier, lot_number, movement_date,
             requester_user_id, requester_name, deliverer_user_id, deliverer_name, keeper_user_id, keeper_name,
             reference_no, notes, created_by_user_id, created_by_name
           ) VALUES (?, 'out', ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          movementId,
          stockRow.warehouseId,
          stockRow.id,
          line.itemName,
          line.unit,
          qty,
          line.lotNumber,
          actualExitDate,
          permit.requesterUserId,
          permit.requesterName,
          user.id,
          user.displayName,
          stockRow.keeperUserId || permit.warehouseReviewerId || user.id,
          stockRow.keeperName || permit.warehouseReviewerName || user.displayName,
          permit.permitNo,
          movementNote,
          user.id,
          user.displayName
        ),
      ...linkGateMovement(db, line, movementId)
    );
  }

  const statements = [
    db
      .prepare(
        `SELECT CASE WHEN EXISTS(
           SELECT 1 FROM exit_permits
           WHERE id = ? AND status = 'approved_for_exit' AND revision = ? AND actual_exit_at = '' AND requires_return = ?
             AND warehouse_reviewed_at <> '' AND security_reviewed_at <> '' AND management_reviewed_at <> ''
         ) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`
      )
      .bind(permit.id, permit.revision, Number(permit.requiresReturn)),
    ...stockStatements,
    db
      .prepare(
        `UPDATE exit_permits
         SET status = 'exited',
             revision = revision + 1,
             gate_actor_id = ?,
             gate_actor_name = ?,
             actual_exit_date = ?,
             actual_exit_at = ?,
             gate_note = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'approved_for_exit' AND revision = ? AND actual_exit_at = ''`
      )
      .bind(user.id, user.displayName, actualExitDate, actualExitAt, note, permit.id, permit.revision),
    db.prepare("SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END"),
    historyStatement(db, permit.id, 'gate', 'gate_exit', user, note, {
      actualExitDate,
      actualExitAt,
      movementIds,
      sterileLinks,
    }),
    auditStatement(
      db,
      user,
      'gate_exit_permit',
      permit.id,
      `ثبت عبور در درب برای مجوز ${permit.permitNo}، ${sterileLinks.length} ردیف استریل و ${movementIds.length - sterileLinks.length} ردیف خروج مستقل`,
      { status: permit.status },
      { status: 'exited', actualExitDate, actualExitAt, movementIds, sterileLinks }
    ),
  ];
  return { id: permit.id, movementIds, statements };
}

export async function recordExitPermitReturn(db, user, payload) {
  if (!canWarehouseExitPermit(user)) fail('ثبت سند برگشت فقط برای انباردار مجاز فعال است.', 403);
  const { permit } = await readExitPermit(db, user, payload.id);
  if (!permit.requiresReturn) {
    fail('این نوع خروج نیاز به ثبت برگشت ندارد.', 409);
  }
  if (permit.status !== 'exited' || !permit.actualExitAt) {
    fail('ثبت برگشت فقط برای مجوزهای خارج‌شدهٔ در انتظار برگشت مجاز است.', 409);
  }
  checkRevision(permit, payload);

  const actualReturnDate = productionDateKey(payload.actualReturnDate || todayInTehran());
  if (!actualReturnDate) fail('تاریخ برگشت معتبر نیست.');
  if (permit.actualExitDate && actualReturnDate < permit.actualExitDate) {
    fail('تاریخ برگشت نمی‌تواند پیش از تاریخ خروج واقعی باشد.');
  }
  const note = cleanText(payload.note, 1000);

  const stockStatements = [await permitLinesGuard(db, permit, { returning: true })];
  const movementIds = [];

  for (const line of permit.items) {
    const stockRow = await db
      .prepare(
        `SELECT i.id, i.warehouse_id AS warehouseId, w.keeper_user_id AS keeperUserId,
                w.keeper_name AS keeperName, i.current_qty AS currentQty
         FROM inventory_items i
         JOIN warehouses w ON w.id = i.warehouse_id AND w.is_active = 1
         WHERE i.id = ? AND i.warehouse_id = ?`
      )
      .bind(line.inventoryItemId, line.warehouseId)
      .first();
    if (!stockRow) {
      fail(`ردیف موجودی «${line.itemName}» برای بازگشت موجودی پیدا نشد.`, 409);
    }
    const qty = Number(line.approvedQty);
    const balance = exactTransferBalance(db, stockRow.id, stockRow.warehouseId, Number(stockRow.currentQty), qty, true);
    const movementId = `MOV-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    movementIds.push(movementId);
    const movementNote = `برگشت مجوز خروج ${permit.permitNo} (${permit.exitTypeName})${note ? ' · ' + note : ''}`;

    stockStatements.push(
      stockResultGuard(db, stockRow.id, stockRow.warehouseId, qty),
      balance.guard,
      db
        .prepare('UPDATE inventory_items SET current_qty = ?, last_movement_at = ? WHERE id = ?')
        .bind(balance.nextQuantity, actualReturnDate, stockRow.id),
      db
        .prepare(
          `INSERT INTO inventory_movements(
             id, movement_type, warehouse_id, item_id, item_name, unit, quantity, supplier, lot_number, movement_date,
             requester_user_id, requester_name, deliverer_user_id, deliverer_name, keeper_user_id, keeper_name,
             reference_no, notes, created_by_user_id, created_by_name
           ) VALUES (?, 'in', ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          movementId,
          stockRow.warehouseId,
          stockRow.id,
          line.itemName,
          line.unit,
          qty,
          line.lotNumber,
          actualReturnDate,
          permit.requesterUserId,
          permit.requesterName,
          user.id,
          user.displayName,
          stockRow.keeperUserId || user.id,
          stockRow.keeperName || user.displayName,
          permit.permitNo,
          movementNote,
          user.id,
          user.displayName
        ),
      db
        .prepare("UPDATE exit_permit_items SET return_movement_id = ? WHERE id = ? AND permit_id = ? AND return_movement_id = ''")
        .bind(movementId, line.id, permit.id),
      db.prepare("SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END")
    );
  }

  const statements = [
    db
      .prepare(
        `SELECT CASE WHEN EXISTS(
           SELECT 1 FROM exit_permits
           WHERE id = ? AND status = 'exited' AND requires_return = 1 AND revision = ? AND actual_return_at = ''
         ) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`
      )
      .bind(permit.id, permit.revision),
    ...stockStatements,
    db
      .prepare(
        `UPDATE exit_permits
         SET status = 'returned',
             revision = revision + 1,
             return_actor_id = ?,
             return_actor_name = ?,
             actual_return_date = ?,
             actual_return_at = CURRENT_TIMESTAMP,
             return_note = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'exited' AND requires_return = 1 AND revision = ? AND actual_return_at = ''`
      )
      .bind(user.id, user.displayName, actualReturnDate, note, permit.id, permit.revision),
    db.prepare("SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END"),
    historyStatement(db, permit.id, 'return', 'record_return', user, note, {
      actualReturnDate,
      movementIds,
    }),
    auditStatement(
      db,
      user,
      'return_exit_permit',
      permit.id,
      `ثبت برگشت و بازگشت موجودی برای مجوز ${permit.permitNo}`,
      { status: permit.status },
      { status: 'returned', actualReturnDate, movementIds }
    ),
  ];
  return { id: permit.id, movementIds, statements };
}
