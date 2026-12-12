import { getRuntimeD1, RUNTIME_SCHEMA_MISSING, runtimeSchemaErrorMessage } from "../../../db/runtime-schema";
import { AuthUser, isProductionManager, requireSessionUser } from "../../../db/auth";
import { isQaOwner } from "../../lib/qa-role.mjs";
import { isFactoryManager } from "../../lib/system-access.mjs";
import { permissionAllows } from "../../lib/access-policy.mjs";

const ncrFields = `SELECT n.id, n.ncr_no as ncrNo, n.inspection_id as inspectionId,
  n.source_release_id as sourceReleaseId, n.product_name as productName, n.lot_number as lotNumber,
  n.source_type as sourceType, n.unit, n.rejected_qty as rejectedQty, n.status, n.disposition,
  n.reason, n.assigned_to_user_id as assignedToUserId, n.assigned_to_name as assignedToName,
  n.due_date as dueDate, n.disposition_notes as dispositionNotes, n.followup_release_id as followupReleaseId,
  n.created_by_name as createdByName, n.created_at as createdAt, n.updated_at as updatedAt,
  n.closed_by_name as closedByName, n.closed_at as closedAt FROM quality_nonconformities n`;

function canView(user: AuthUser) {
  return isProductionManager(user) || (isFactoryManager(user)&&permissionAllows(user,'nonconformities','view')) || /QC|سرپرست تولید|کمک.?سرپرست تولید|تزریق|انبار/.test(user.roleTitle);
}
function canDisposition(user: AuthUser) { return user.roleTitle.includes("سرپرست QC") || isQaOwner(user); }
const eligibleAssignee = "is_active = 1 AND (role_title LIKE '%تولید%' OR role_title LIKE '%تزریق%')";
function canCompleteAny(user: AuthUser) {
  return /سرپرست تولید|کمک.?سرپرست تولید|سرپرست تزریق/.test(user.roleTitle) || isQaOwner(user);
}
function assigneeGuard(d1: D1Database, userId: string) {
  return d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM factory_users WHERE id=? AND ${eligibleAssignee})
    THEN 1 ELSE json_extract('[]','$..NCR_ASSIGNEE_CHANGED') END`).bind(userId);
}
function text(payload: Record<string, unknown>, key: string) { return String(payload[key] ?? "").trim(); }

const historyFields = `SELECT h.id,h.ncr_id AS ncrId,h.action,h.detail,h.created_by_name AS createdByName,
  h.created_at AS createdAt FROM quality_nonconformity_history h`;

async function registerOptions(d1: D1Database, user: AuthUser) {
  const [people,warehouses]=await Promise.all([
    d1.prepare(`SELECT id, display_name as displayName, role_title as roleTitle FROM factory_users
      WHERE ${eligibleAssignee} ORDER BY display_name`).all<{id:string}>(),
    d1.prepare(`SELECT id, code, name FROM warehouses WHERE is_active = 1 AND code IN ('WH-SCRAP','WH-MILL') ORDER BY code`).all(),
  ]);
  return {people:people.results, warehouses:warehouses.results, permissions:{canDisposition:canDisposition(user),currentUserId:people.results.some(row=>row.id===user.id)?user.id:null,
    canCompleteAny:canCompleteAny(user)}};
}

// Keep the existing single-response contract for legacy clients and POST callers.
async function loadData(d1: D1Database, user: AuthUser, focusId = "") {
  const [ncrs,options]=await Promise.all([
    d1.prepare(`${ncrFields} ORDER BY CASE WHEN n.id=? THEN 0 ELSE 1 END,n.created_at DESC,n.id DESC LIMIT 300`).bind(focusId).all<{id:string}>(),
    registerOptions(d1,user),
  ]);
  const history=await d1.prepare(`${historyFields} WHERE h.ncr_id IN (SELECT value FROM json_each(?)) ORDER BY h.created_at DESC,h.id DESC`)
    .bind(JSON.stringify(ncrs.results.map(row=>row.id))).all<{ncrId:string}>();
  const grouped=new Map<string,typeof history.results>();
  for(const row of history.results){const group=grouped.get(row.ncrId); if(group)group.push(row);else grouped.set(row.ncrId,[row]);}
  return {...options,ncrs:ncrs.results.map(row=>({...row,history:grouped.get(row.id)||[]}))};
}

async function registerPage(d1: D1Database,user: AuthUser,kind: string,after: string) {
  const history=kind==='history';
  const select=history?`${historyFields} JOIN quality_nonconformities n ON n.id=h.ncr_id`:ncrFields;
  const key=history?'h.id':'n.id';
  const rows=await d1.prepare(`${select} WHERE ${key}>? ORDER BY ${key} LIMIT 101`).bind(after).all<{id:string}>();
  const page=rows.results.slice(0,100);
  const options=!history&&!after?await registerOptions(d1,user):{};
  return {...options,[history?'history':'ncrs']:page,nextCursor:rows.results.length>100?page[99].id:null};
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!canView(user)) return Response.json({ error: "دسترسی مشاهده عدم انطباق برای شما فعال نیست." }, { status: 403 });
    const query=new URL(request.url).searchParams;
    const register=query.get('register');
    if(register==='cases'||register==='history'){
      return Response.json(await registerPage(getRuntimeD1(),user,register,query.get('after')||''),{headers:{'Cache-Control':'private, no-store'}});
    }
    if(query.get('report')==='1'){
      const {readReportPage}=await import('../../lib/report-page.mjs');
      const page=await readReportPage(getRuntimeD1(),`SELECT id,product_name AS productName,status,created_at AS createdAt,created_at AS pageAt FROM quality_nonconformities`,'created_at',query,['createdAt']);
      return Response.json({ncrs:page.rows,nextCursor:page.nextCursor});
    }
    return Response.json(await loadData(getRuntimeD1(), user,(new URL(request.url).searchParams.get("focus")||"").slice(0,120)));
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const unauthorized = error instanceof Error && error.message === "AUTH_REQUIRED";
    const message = unauthorized ? "ابتدا وارد سامانه شوید." : runtimeSchemaErrorMessage(error, "دریافت عدم انطباق‌ها انجام نشد.");
    return Response.json({ error: message }, { status: unauthorized ? 401 : message.startsWith(RUNTIME_SCHEMA_MISSING) ? 503 : 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request); const payload = await request.json() as Record<string, unknown>;
    const d1 = getRuntimeD1(); const action = text(payload, "action"); const id = text(payload, "id");
    const current = id ? await d1.prepare(`${ncrFields} WHERE n.id = ?`).bind(id).first<{
      id: string; ncrNo: string; sourceReleaseId: string; sourceType: string; productName: string; lotNumber: string;
      unit: string; rejectedQty: number; status: string; assignedToUserId: string; inspectionId: string; followupReleaseId: string;
    }>() : null;
    if (!current) return Response.json({ error: "عدم انطباق پیدا نشد." }, { status: 404 });
    // Validate the same case and source inside the transaction that creates its child.
    // Independent inspections have no source release. Old cases may lack an inspection row.
    const guard = (physical: boolean, destination = "") => d1.prepare(`SELECT CASE WHEN EXISTS (
      SELECT 1 FROM quality_nonconformities n
      LEFT JOIN quality_releases q ON q.id=n.source_release_id
      LEFT JOIN qc_inspections i ON i.id=n.inspection_id AND i.source_release_id=q.id
      WHERE n.id=? AND n.status=? AND n.rejected_qty=? AND n.assigned_to_user_id=?
        AND n.inspection_id=? AND n.followup_release_id=? AND n.source_release_id=?
        AND n.lot_number=? AND n.unit=? AND n.product_name=?
        AND (?=0 OR n.source_release_id='' OR (
          q.status IN ('pending_qc','qc_approved','qc_rejected','rejected','quarantine','quarantined','hold','received')
          AND q.item_name=n.product_name AND q.unit=n.unit AND q.lot_number=n.lot_number
          AND q.quantity>=n.rejected_qty AND (i.id IS NULL OR (i.received_qty=q.quantity AND i.rejected_qty>=n.rejected_qty))
          AND (?='' OR q.target_warehouse_id=?)))
      ) THEN 1 ELSE json_extract('[]','$..NCR_CONFLICT') END`)
      .bind(id,current.status,current.rejectedQty,current.assignedToUserId,current.inspectionId,current.followupReleaseId,
        current.sourceReleaseId,current.lotNumber,current.unit,current.productName,Number(physical),destination,destination);

    if (action === "set-disposition") {
      if (!canDisposition(user)) return Response.json({ error: "تعیین تکلیف فقط برای سرپرست QC فعال است." }, { status: 403 });
      if (!["awaiting_disposition", "quarantined", "reopened"].includes(current.status)) return Response.json({ error: "این عدم انطباق در مرحله تعیین تکلیف نیست." }, { status: 400 });
      const disposition = text(payload, "disposition"); const reason = text(payload, "reason"); const notes = text(payload, "notes");
      if (!reason || !["quarantine", "rework", "scrap", "mill"].includes(disposition)) return Response.json({ error: "نوع تعیین تکلیف و علت الزامی است." }, { status: 400 });
      const statements: D1PreparedStatement[] = [guard(disposition !== "quarantine")];
      let assignedToUserId = ""; let assignedToName = ""; let followupReleaseId = ""; let status = "quarantined";
      if (disposition === "rework") {
        if (current.sourceType === "incoming" || current.sourceType.startsWith("injection")) return Response.json({ error: "اقلام ورودی و قطعات تزریقی مسیر اصلاح ندارند؛ فقط قرنطینه یا ضایعات/آسیاب مجاز است." }, { status: 400 });
        if (!current.sourceReleaseId) return Response.json({ error: "بچ مرجع برای کنترل مجدد مشخص نیست." }, { status: 409 });
        if (!Number.isFinite(current.rejectedQty) || current.rejectedQty <= 0) return Response.json({ error: "تعداد مردود برای اصلاح باید بیشتر از صفر باشد." }, { status: 400 });
        assignedToUserId = text(payload, "assignedToUserId");
        const assignee = await d1.prepare(`SELECT display_name as displayName FROM factory_users WHERE id = ? AND ${eligibleAssignee}`).bind(assignedToUserId).first<{ displayName: string }>();
        if (!assignee) return Response.json({ error: "مسئول اصلاح را انتخاب کنید." }, { status: 400 });
        statements.push(assigneeGuard(d1,assignedToUserId));
        assignedToName = assignee.displayName; status = "rework_assigned";
      } else if (disposition === "scrap" || disposition === "mill") {
        if (!Number.isFinite(current.rejectedQty) || current.rejectedQty <= 0) return Response.json({ error: "تعداد Lot ضایعات یا آسیاب باید عدد معتبر بیشتر از صفر باشد." }, { status: 400 });
        if (disposition === "mill" && !current.sourceType.startsWith("injection")) return Response.json({ error: "انبار آسیاب فقط برای ضایعات تزریق قابل انتخاب است." }, { status: 400 });
        const code = disposition === "mill" ? "WH-MILL" : "WH-SCRAP";
        const warehouse = await d1.prepare("SELECT id, name FROM warehouses WHERE code = ? AND is_active = 1").bind(code).first<{ id: string; name: string }>();
        if (!warehouse) return Response.json({ error: `انبار مقصد ${disposition === "mill" ? "آسیاب" : "ضایعات"} تعریف نشده است.` }, { status: 400 });
        followupReleaseId = `QREL-${crypto.randomUUID().slice(0, 10).toUpperCase()}`; const releaseNo = `QR-${String(Date.now()).slice(-9)}-${followupReleaseId.slice(5,9)}`;
        statements.push(d1.prepare(`INSERT INTO quality_releases (id, release_no, source_type, source_record_id,
          target_warehouse_id, item_name, unit, quantity, lot_number, status, qc_by_user_id, qc_by_name, qc_comment,
          qc_at, created_by_user_id, created_by_name) VALUES (?, ?, 'ncr_disposal', ?, ?, ?, ?, ?, ?, 'pending_qc', ?, ?, ?, CURRENT_TIMESTAMP, ?, ?)`)
          .bind(followupReleaseId, releaseNo, current.id, warehouse.id, current.productName, current.unit,
            current.rejectedQty, current.lotNumber, user.id, user.displayName, `${current.ncrNo} · تعیین تکلیف ${disposition === "mill" ? "آسیاب" : "ضایعات"}`, user.id, user.displayName));
        status = "awaiting_warehouse";
      }
      statements.push(
        d1.prepare(`UPDATE quality_nonconformities SET status = ?, disposition = ?, reason = ?, assigned_to_user_id = ?,
          assigned_to_name = ?, due_date = ?, disposition_notes = ?, followup_release_id = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?`).bind(status, disposition, reason, assignedToUserId, assignedToName, text(payload, "dueDate"), notes, followupReleaseId, id),
        d1.prepare(`INSERT INTO quality_nonconformity_history (id, ncr_id, action, detail, created_by_user_id, created_by_name)
          VALUES (?, ?, 'disposition', ?, ?, ?)`).bind(`NCH-${crypto.randomUUID().slice(0, 10)}`, id,
            `${disposition} · ${reason}${assignedToName ? ` · مسئول: ${assignedToName}` : ""}${notes ? ` · ${notes}` : ""}`, user.id, user.displayName),
      );
      if (assignedToUserId) statements.push(d1.prepare(`INSERT OR IGNORE INTO user_notifications
        (id, dedupe_key, user_id, title, detail, target_view) VALUES (?, ?, ?, ?, ?, 'nonconformities')`)
        .bind(`NOT-${crypto.randomUUID().slice(0, 10)}`, `ncr-assigned:${id}:${assignedToUserId}`, assignedToUserId,
          `اقدام اصلاحی ${current.ncrNo}`, `${current.productName} · Lot ${current.lotNumber || "—"} · ${current.rejectedQty} ${current.unit}`));
      await d1.batch(statements);
    } else if (action === "complete-rework") {
      if (current.status !== "rework_assigned") return Response.json({ error: "این مورد در انتظار تکمیل اصلاح نیست." }, { status: 400 });
      const assignedOnly = !canCompleteAny(user);
      if (assignedOnly && (user.id !== current.assignedToUserId || !/تولید|تزریق/.test(user.roleTitle))) return Response.json({ error: "ثبت پایان اصلاح فقط برای مسئول تعیین‌شده یا سرپرست واحد فعال است." }, { status: 403 });
      const original = await d1.prepare(`SELECT source_type as sourceType, target_warehouse_id as targetWarehouseId,
        item_name as itemName, unit, lot_number as lotNumber FROM quality_releases WHERE id = ?`).bind(current.sourceReleaseId)
        .first<{ sourceType: string; targetWarehouseId: string; itemName: string; unit: string; lotNumber: string }>();
      if (!original) return Response.json({ error: "بچ مرجع برای کنترل مجدد پیدا نشد." }, { status: 400 });
      const rawQuantity = payload.quantity === undefined ? current.rejectedQty : payload.quantity;
      const quantity = Number(rawQuantity);
      if (!["number", "string"].includes(typeof rawQuantity) || !String(rawQuantity).trim() || !Number.isFinite(quantity) || !Number.isFinite(current.rejectedQty) || !(quantity > 0) || quantity > current.rejectedQty) return Response.json({ error: "تعداد اصلاح‌شده باید عدد معتبر بیشتر از صفر و حداکثر برابر تعداد مردود باشد." }, { status: 400 });
      const releaseId = `QREL-${crypto.randomUUID().slice(0, 10).toUpperCase()}`; const releaseNo = `QR-${String(Date.now()).slice(-9)}-${releaseId.slice(5,9)}`;
      await d1.batch([
        guard(true, original.targetWarehouseId),
        ...(assignedOnly ? [assigneeGuard(d1,user.id)] : []),
        d1.prepare(`INSERT INTO quality_releases (id, release_no, source_type, source_record_id, target_warehouse_id,
          item_name, unit, quantity, lot_number, status, created_by_user_id, created_by_name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_qc', ?, ?)`).bind(releaseId, releaseNo, original.sourceType, current.id,
            original.targetWarehouseId, original.itemName, original.unit, quantity, original.lotNumber, user.id, user.displayName),
        d1.prepare(`UPDATE quality_nonconformities SET status = 'awaiting_reinspection', followup_release_id = ?,
          updated_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(releaseId, id),
        d1.prepare(`INSERT INTO quality_nonconformity_history (id, ncr_id, action, detail, created_by_user_id, created_by_name)
          VALUES (?, ?, 'rework_completed', ?, ?, ?)`).bind(`NCH-${crypto.randomUUID().slice(0, 10)}`, id,
            `اصلاح ${quantity} ${current.unit} تکمیل و بچ ${releaseNo} برای کنترل مجدد ساخته شد.${text(payload, "notes") ? ` · ${text(payload, "notes")}` : ""}`, user.id, user.displayName),
      ]);
    } else return Response.json({ error: "عملیات عدم انطباق شناخته نشد." }, { status: 400 });
    return Response.json(payload.ackOnly===true?{ok:true}:await loadData(d1, user), { status: 201 });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if (error instanceof Error && error.message.includes("NCR_ASSIGNEE_CHANGED")) return Response.json({ error: "دسترسی مسئول اصلاح تغییر کرده است. فهرست را تازه کنید." }, { status: 409 });
    if (error instanceof Error && error.message.includes("NCR_CONFLICT")) return Response.json({ error: "پرونده یا بچ مرجع تغییر کرده است. وضعیت، تعداد و سری را دوباره بررسی کنید." }, { status: 409 });
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    const unauthorized = error instanceof Error && error.message === "AUTH_REQUIRED";
    return Response.json({ error: unauthorized ? "ابتدا وارد سامانه شوید." : runtimeSchemaErrorMessage(error, "ثبت اقدام عدم انطباق انجام نشد.") }, { status: unauthorized ? 401 : 500 });
  }
}
