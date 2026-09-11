import { getD1 } from "../../../db";
import { canCreatePurchaseRequest, hasRolePermission, isPurchaseWarehouseReceiver, isPurchaser, requireRolePermission, requireSessionUser } from "../../../db/auth";
import { storePrivateAttachment } from "../../../db/files";
import { sendWorkflowSms, workflowSmsDateTime } from "../../../db/sms";

const selectFields = `SELECT id, request_no as requestNo, status, subject, warehouse_id as warehouseId,
  supplier_name as supplierName, priority, items, notes, approval_comment as approvalComment, attachment_url as attachmentUrl,
  attachment_name as attachmentName, attachment_type as attachmentType, attachment_data as attachmentData,
  requested_by_user_id as requestedByUserId, requested_by_name as requestedByName,
  approved_by_user_id as approvedByUserId, approved_by_name as approvedByName, approved_at as approvedAt,
  buyer_user_id as buyerUserId, buyer_name as buyerName, purchased_at as purchasedAt,
  received_at as receivedAt, created_at as createdAt FROM purchase_requests`;

function purchaseSmsParameters(requestNo: string, actorName: string, subject = "") {
  const stamp = workflowSmsDateTime();
  const [date = stamp, time = ""] = stamp.split("،").map((part) => part.trim());
  // The approved purchase patterns in IPPanel were created with request,
  // requester, date and time. The aliases keep either manager/buyer wording
  // usable without changing the pattern again.
  return {
    request: requestNo,
    requester: actorName,
    user: actorName,
    manager: actorName,
    approver: actorName,
    date,
    time,
    datetime: stamp,
    subject: subject || "درخواست خرید BPA",
  };
}

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS warehouses (
      id TEXT PRIMARY KEY NOT NULL, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      warehouse_type TEXT NOT NULL DEFAULT 'general', keeper_user_id TEXT NOT NULL DEFAULT '',
      keeper_name TEXT NOT NULL DEFAULT '', is_active INTEGER NOT NULL DEFAULT 1,
      created_by_user_id TEXT NOT NULL DEFAULT 'system', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS inventory_items (
      id TEXT PRIMARY KEY NOT NULL, warehouse_id TEXT NOT NULL, item_name TEXT NOT NULL,
      item_category TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT 'عدد', supplier TEXT NOT NULL DEFAULT '',
      lot_number TEXT NOT NULL DEFAULT '', current_qty REAL NOT NULL DEFAULT 0, min_qty REAL NOT NULL DEFAULT 0,
      last_movement_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS inventory_movements (
      id TEXT PRIMARY KEY NOT NULL, movement_type TEXT NOT NULL, warehouse_id TEXT NOT NULL,
      item_id TEXT NOT NULL DEFAULT '', item_name TEXT NOT NULL, unit TEXT NOT NULL, quantity REAL NOT NULL,
      supplier TEXT NOT NULL DEFAULT '', lot_number TEXT NOT NULL DEFAULT '', movement_date TEXT NOT NULL,
      requester_user_id TEXT NOT NULL DEFAULT '', requester_name TEXT NOT NULL DEFAULT '',
      deliverer_user_id TEXT NOT NULL DEFAULT '', deliverer_name TEXT NOT NULL DEFAULT '',
      keeper_user_id TEXT NOT NULL DEFAULT '', keeper_name TEXT NOT NULL DEFAULT '',
      reference_no TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS purchase_requests (
      id TEXT PRIMARY KEY NOT NULL, request_no TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'pending',
      subject TEXT NOT NULL, warehouse_id TEXT NOT NULL DEFAULT '', supplier_name TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'normal', items TEXT NOT NULL DEFAULT '[]', notes TEXT NOT NULL DEFAULT '', approval_comment TEXT NOT NULL DEFAULT '',
      attachment_url TEXT NOT NULL DEFAULT '', requested_by_user_id TEXT NOT NULL, requested_by_name TEXT NOT NULL,
      approved_by_user_id TEXT NOT NULL DEFAULT '', approved_by_name TEXT NOT NULL DEFAULT '', approved_at TEXT NOT NULL DEFAULT '',
      buyer_user_id TEXT NOT NULL DEFAULT '', buyer_name TEXT NOT NULL DEFAULT '', purchased_at TEXT NOT NULL DEFAULT '',
      received_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_purchase_requests_status_created ON purchase_requests(status, created_at DESC)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS purchase_request_history (
      id TEXT PRIMARY KEY NOT NULL, purchase_request_id TEXT NOT NULL, request_no TEXT NOT NULL,
      action TEXT NOT NULL, comment TEXT NOT NULL DEFAULT '', before_data TEXT NOT NULL DEFAULT '{}', after_data TEXT NOT NULL DEFAULT '{}',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_purchase_history_request_created ON purchase_request_history(purchase_request_id, created_at DESC)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS user_notifications (
      id TEXT PRIMARY KEY NOT NULL, dedupe_key TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL,
      title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', target_view TEXT NOT NULL DEFAULT 'dashboard',
      is_read INTEGER NOT NULL DEFAULT 0, read_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_user_notifications_user_created ON user_notifications(user_id, created_at DESC)"),
  ]);
  const purchaseColumns = await d1.prepare("PRAGMA table_info(purchase_requests)").all<{ name: string }>();
  if (!purchaseColumns.results.some((column) => column.name === "approval_comment")) {
    await d1.prepare("ALTER TABLE purchase_requests ADD COLUMN approval_comment TEXT NOT NULL DEFAULT ''").run();
  }
  const attachmentColumns = [
    ["attachment_name", "ALTER TABLE purchase_requests ADD COLUMN attachment_name TEXT NOT NULL DEFAULT ''"],
    ["attachment_type", "ALTER TABLE purchase_requests ADD COLUMN attachment_type TEXT NOT NULL DEFAULT ''"],
    ["attachment_data", "ALTER TABLE purchase_requests ADD COLUMN attachment_data TEXT NOT NULL DEFAULT ''"],
  ] as const;
  const missingAttachmentColumns = attachmentColumns.filter(([name]) => !purchaseColumns.results.some((column) => column.name === name));
  if (missingAttachmentColumns.length) await d1.batch(missingAttachmentColumns.map(([, sql]) => d1.prepare(sql)));
  return d1;
}

async function addPurchaseNotification(
  d1: D1Database,
  userId: string,
  dedupeKey: string,
  title: string,
  detail: string,
) {
  if (!userId) return;
  await d1.prepare(`INSERT OR IGNORE INTO user_notifications
    (id, dedupe_key, user_id, title, detail, target_view)
    VALUES (?, ?, ?, ?, ?, 'purchase')`)
    .bind(`NTF-${crypto.randomUUID().slice(0, 12)}`, dedupeKey, userId, title, detail)
    .run();
}

async function addHistory(d1: D1Database, requestId: string, requestNo: string, action: string, comment: string, before: unknown, after: unknown, user: { id: string; displayName: string }) {
  await d1.prepare(`INSERT INTO purchase_request_history (id, purchase_request_id, request_no, action, comment, before_data, after_data, created_by_user_id, created_by_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(`PRH-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`, requestId, requestNo, action, comment, JSON.stringify(before ?? {}), JSON.stringify(after ?? {}), user.id, user.displayName).run();
}

const text = (payload: Record<string, unknown>, key: string) => String(payload[key] ?? "").trim();

type PurchaseItem = { itemName: string; quantity: number; unit: string; description: string; warehouseId: string; supplierName: string; attachmentUrl: string; attachmentName: string; attachmentType: string; attachmentData: string };

function readItems(value: string): PurchaseItem[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map((row) => {
      const item = row as Record<string, unknown>;
      return {
        itemName: String(item.itemName ?? "").trim(), quantity: Number(item.quantity) || 0,
        unit: String(item.unit ?? "عدد").trim() || "عدد", description: String(item.description ?? "").trim(),
        warehouseId: String(item.warehouseId ?? "").trim(), supplierName: String(item.supplierName ?? "").trim(),
        attachmentUrl: String(item.attachmentUrl ?? "").trim(),
        attachmentName: String(item.attachmentName ?? "").trim().slice(0, 180),
        attachmentType: String(item.attachmentType ?? "").trim().slice(0, 120),
        attachmentData: String(item.attachmentData ?? "").trim(),
      };
    }).filter((item) => item.itemName && item.quantity > 0);
  } catch { return []; }
}

function todayJalali() {
  const parts = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))) || "";
  return `${value("year")}/${value("month")}/${value("day")}`;
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user, "purchase", "view");
    const d1 = await ensureSchema();
    const canManageRequests = await hasRolePermission(user, "purchase", "edit") || await hasRolePermission(user, "purchase", "approve");
    const requestScope = canManageRequests
      ? ""
      : isPurchaser(user)
        ? " WHERE status IN ('approved', 'purchased', 'received')"
        : isPurchaseWarehouseReceiver(user)
          ? " WHERE status IN ('purchased', 'received')"
          : " WHERE requested_by_user_id = ?";
    const requestQuery = d1.prepare(`${selectFields}${requestScope} ORDER BY created_at DESC LIMIT 200`);
    const requests = canManageRequests || isPurchaser(user) || isPurchaseWarehouseReceiver(user)
      ? await requestQuery.all()
      : await requestQuery.bind(user.id).all();
    const visibleIds = (requests.results as Array<{ id: string }>).map((row) => row.id);
    const history = visibleIds.length ? await d1.prepare(`SELECT id, purchase_request_id as purchaseRequestId, request_no as requestNo, action, comment,
      before_data as beforeData, after_data as afterData, created_by_name as createdByName, created_at as createdAt
      FROM purchase_request_history WHERE purchase_request_id IN (${visibleIds.map(() => "?").join(",")}) ORDER BY created_at ASC, id ASC LIMIT 300`).bind(...visibleIds).all() : { results: [] };
    // Purchase destination metadata only; does not grant inventory access.
    const destinations = await d1.prepare("SELECT id, code, name, is_active as isActive FROM warehouses WHERE is_active = 1 ORDER BY name").all();
    return Response.json({ requests: requests.results, history: history.results, destinations: destinations.results });
  } catch (error) {
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: error instanceof Error ? error.message : "دریافت درخواست‌های خرید انجام نشد." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = text(payload, "action");
    if (action === "test-manager-sms" || action === "test-buyer-sms") {
      if (!await hasRolePermission(user, "purchase", "approve")) return Response.json({ error: "اجازه آزمون پیامک خرید برای نقش شما فعال نیست." }, { status: 403 });
      const d1 = await ensureSchema();
      const isBuyerTest = action === "test-buyer-sms";
      const recipient = isBuyerTest
        ? await d1.prepare("SELECT mobile FROM factory_users WHERE id = 'usr-saghian' OR username = 'saghian' ORDER BY CASE WHEN id = 'usr-saghian' THEN 0 ELSE 1 END LIMIT 1").first<{ mobile: string }>()
        : await d1.prepare("SELECT mobile FROM factory_users WHERE role_title LIKE '%مدیر تولید%' AND is_active = 1 ORDER BY CASE WHEN id = 'usr-milad-zamani' THEN 0 ELSE 1 END LIMIT 1").first<{ mobile: string }>();
      const requestNo = `TEST-${String(Date.now()).slice(-6)}`;
      const message = isBuyerTest
        ? `درخواست خرید ${requestNo} در ${workflowSmsDateTime()} توسط میلاد زمانی تأیید شد و برای اقدام خرید به شما ارجاع شد.`
        : `درخواست خرید ${requestNo} توسط خانم قوام‌زاده در ${workflowSmsDateTime()} ثبت شد و منتظر تأیید شماست. موضوع: تست پیامک درخواست خرید BPA`;
      const sms = await sendWorkflowSms(recipient?.mobile || "", message, isBuyerTest ? "purchase_approved_test" : "purchase_created_test", requestNo.slice(-6), purchaseSmsParameters(requestNo, "میلاد زمانی", "تست پیامک درخواست خرید BPA"));
      const relayRequest = "relayRequest" in sms ? sms.relayRequest : null;
      return Response.json({ sent: sms.sent, reason: sms.reason || "", provider: "provider" in sms ? sms.provider : "", patternCode: "patternCode" in sms ? sms.patternCode : "", messageId: "messageId" in sms ? sms.messageId : "", relayRequest, message, recipient: isBuyerTest ? "خانم سقاییان" : "میلاد زمانی", mobile: recipient?.mobile ? `${recipient.mobile.slice(0, 4)}***${recipient.mobile.slice(-3)}` : "" }, { status: sms.sent || relayRequest ? 200 : 502 });
    }
    await requireRolePermission(user, "purchase", action === "approve" || action === "reject" ? "approve" : action === "edit-request" ? "edit" : "record");
    const d1 = await ensureSchema();
    if (action === "create") {
      if (!canCreatePurchaseRequest(user)) return Response.json({ error: "ثبت درخواست خرید برای این حساب فعال نیست." }, { status: 403 });
      const items = Array.isArray(payload.items) ? payload.items.filter((item) => typeof item === "object") : [];
      const normalizedItems = readItems(JSON.stringify(items));
      if (!normalizedItems.length || normalizedItems.some((item) => !item.warehouseId)) return Response.json({ error: "برای هر قلم، انبار مقصد و مقدار معتبر را انتخاب کنید." }, { status: 400 });
      const uniqueWarehouses = [...new Set(normalizedItems.map((item) => item.warehouseId))];
      const uniqueSuppliers = [...new Set(normalizedItems.map((item) => item.supplierName).filter(Boolean))];
      const generatedSubject = normalizedItems.length === 1 ? normalizedItems[0].itemName : `خرید ${normalizedItems.length} قلم کالا`;
      const id = `PR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const requestNo = `DRK-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;
      const attachment = payload.attachment && typeof payload.attachment === "object" ? payload.attachment as Record<string, unknown> : null;
      const attachmentName = String(attachment?.name || "").trim().slice(0, 180);
      const attachmentType = String(attachment?.type || "").trim().slice(0, 120);
      const attachmentData = String(attachment?.data || "");
      if (attachmentData && (!attachmentName || (!attachmentData.startsWith("data:") && !attachmentData.startsWith("r2:")) || (attachmentData.startsWith("data:") && attachmentData.length > 2_800_000))) return Response.json({ error: "پیوست معتبر نیست." }, { status: 400 });
      const storedAttachment = attachmentData ? await storePrivateAttachment({ kind: "purchase", ownerUserId: user.id, requestId: id }, attachmentName, attachmentType, attachmentData) : "";
      await d1.prepare(`INSERT INTO purchase_requests (id, request_no, status, subject, warehouse_id, supplier_name, priority, items, notes, attachment_url, attachment_name, attachment_type, attachment_data, requested_by_user_id, requested_by_name)
        VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, requestNo, generatedSubject, uniqueWarehouses.length === 1 ? uniqueWarehouses[0] : "", uniqueSuppliers.length === 1 ? uniqueSuppliers[0] : "", text(payload, "priority") || "normal", JSON.stringify(normalizedItems), text(payload, "notes"), "", attachmentName, attachmentType, storedAttachment, user.id, user.displayName).run();
      const purchaseRequest = await d1.prepare(`${selectFields} WHERE id = ?`).bind(id).first();
      await addHistory(d1, id, requestNo, "create", "ثبت درخواست خرید", {}, purchaseRequest, user);
      const manager = await d1.prepare("SELECT id, mobile FROM factory_users WHERE role_title LIKE '%مدیر تولید%' AND is_active = 1 ORDER BY CASE WHEN id = 'usr-milad-zamani' THEN 0 ELSE 1 END LIMIT 1").first<{ id: string; mobile: string }>();
      await addPurchaseNotification(d1, manager?.id || "", `purchase-approve-${id}-${manager?.id || ""}`, "تأیید درخواست خرید", `${requestNo} · ${generatedSubject}`);
      const sms = await sendWorkflowSms(manager?.mobile || "", `درخواست خرید ${requestNo} توسط ${user.displayName} در ${workflowSmsDateTime()} ثبت شد و منتظر تأیید شماست. اقلام: ${generatedSubject}`, "purchase_created", requestNo.slice(-6), purchaseSmsParameters(requestNo, user.displayName, generatedSubject));
      const relayRequest = "relayRequest" in sms ? sms.relayRequest : null;
      await addHistory(d1, id, requestNo, "sms_manager", sms.sent ? "اطلاع به مدیر ارسال شد" : relayRequest ? "اطلاع به مدیر در صف ارسال است" : "ارسال اطلاع به مدیر ناموفق بود", {}, {}, user);
      return Response.json({ purchaseRequest, relayRequest }, { status: 201 });
    }
    const id = text(payload, "id");
    const current = id ? await d1.prepare(`${selectFields} WHERE id = ?`).bind(id).first<{ status: string; subject: string; warehouseId: string; items: string; supplierName: string; requestNo: string; notes: string; requestedByUserId: string; requestedByName: string; buyerUserId: string; buyerName: string }>() : null;
    if (!current) return Response.json({ error: "درخواست خرید پیدا نشد." }, { status: 404 });
    let clientRelayRequest: unknown = null;
    if (action === "edit-request") {
      if (current.status !== "pending") return Response.json({ error: "فقط درخواست در انتظار تأیید قابل ویرایش است." }, { status: 400 });
      const items = Array.isArray(payload.items) ? payload.items.filter((item) => typeof item === "object") : [];
      const normalizedItems = readItems(JSON.stringify(items));
      if (!normalizedItems.length || normalizedItems.some((item) => !item.warehouseId)) return Response.json({ error: "برای هر قلم، انبار مقصد و مقدار معتبر را انتخاب کنید." }, { status: 400 });
      const uniqueWarehouses = [...new Set(normalizedItems.map((item) => item.warehouseId))];
      const uniqueSuppliers = [...new Set(normalizedItems.map((item) => item.supplierName).filter(Boolean))];
      const generatedSubject = normalizedItems.length === 1 ? normalizedItems[0].itemName : `خرید ${normalizedItems.length} قلم کالا`;
      await d1.prepare("UPDATE purchase_requests SET subject = ?, warehouse_id = ?, supplier_name = ?, priority = ?, items = ?, notes = ? WHERE id = ?")
        .bind(generatedSubject, uniqueWarehouses.length === 1 ? uniqueWarehouses[0] : "", uniqueSuppliers.length === 1 ? uniqueSuppliers[0] : "", text(payload, "priority") || "normal", JSON.stringify(normalizedItems), text(payload, "notes"), id).run();
      const after = await d1.prepare(`${selectFields} WHERE id = ?`).bind(id).first();
      await addHistory(d1, id, current.requestNo, "edit", text(payload, "editComment") || "ویرایش درخواست پیش از تأیید", current, after, user);
    } else if (action === "approve" || action === "reject") {
      if (current.status !== "pending") return Response.json({ error: "این درخواست قبلاً تعیین تکلیف شده است." }, { status: 400 });
      const status = action === "approve" ? "approved" : "rejected";
      await d1.prepare("UPDATE purchase_requests SET status = ?, approval_comment = ?, approved_by_user_id = ?, approved_by_name = ?, approved_at = CURRENT_TIMESTAMP WHERE id = ?").bind(status, text(payload, "approvalComment"), user.id, user.displayName, id).run();
      const after = await d1.prepare(`${selectFields} WHERE id = ?`).bind(id).first();
      await addHistory(d1, id, current.requestNo, action, text(payload, "approvalComment"), current, after, user);
      if (action === "approve") {
        const buyer = await d1.prepare("SELECT id, mobile FROM factory_users WHERE id = 'usr-saghian' OR username = 'saghian' ORDER BY CASE WHEN id = 'usr-saghian' THEN 0 ELSE 1 END LIMIT 1").first<{ id: string; mobile: string }>();
        await addPurchaseNotification(d1, buyer?.id || "", `purchase-buy-${id}-${buyer?.id || ""}`, "درخواست آماده خرید", `${current.requestNo} · ${current.subject}`);
        const sms = await sendWorkflowSms(buyer?.mobile || "", `درخواست خرید ${current.requestNo} در ${workflowSmsDateTime()} توسط ${user.displayName} تأیید شد و برای اقدام خرید به شما ارجاع شد.`, "purchase_approved", current.requestNo.slice(-6), purchaseSmsParameters(current.requestNo, user.displayName));
        clientRelayRequest = "relayRequest" in sms ? sms.relayRequest : null;
        await addHistory(d1, id, current.requestNo, "sms_buyer", sms.sent ? "اطلاع به مسئول خرید ارسال شد" : clientRelayRequest ? "اطلاع به مسئول خرید در صف ارسال است" : "ارسال اطلاع به مسئول خرید ناموفق بود", {}, {}, user);
      } else {
        await addPurchaseNotification(d1, current.requestedByUserId, `purchase-rejected-${id}-${current.requestedByUserId}`, "درخواست خرید رد شد", `${current.requestNo} · ${text(payload, "approvalComment") || current.subject}`);
      }
    } else if (action === "mark-purchased") {
      if (!isPurchaser(user)) return Response.json({ error: "ثبت خرید فقط برای مسئول خرید فعال است." }, { status: 403 });
      if (current.status !== "approved") return Response.json({ error: "فقط درخواست تأییدشده قابل ثبت به‌عنوان خریداری‌شده است." }, { status: 400 });
      await d1.prepare("UPDATE purchase_requests SET status = 'purchased', buyer_user_id = ?, buyer_name = ?, purchased_at = CURRENT_TIMESTAMP WHERE id = ?").bind(user.id, user.displayName, id).run();
      const after = await d1.prepare(`${selectFields} WHERE id = ?`).bind(id).first();
      await addHistory(d1, id, current.requestNo, "mark-purchased", "ثبت انجام خرید", current, after, user);
      await addPurchaseNotification(d1, current.requestedByUserId, `purchase-receive-${id}-${current.requestedByUserId}`, "خرید آماده تحویل به انبار", `${current.requestNo} · ${current.subject}`);
    } else if (action === "mark-received") {
      if (!isPurchaseWarehouseReceiver(user)) return Response.json({ error: "ثبت رسید خرید فقط برای خانم قوام‌زاده فعال است." }, { status: 403 });
      if (current.status !== "purchased") return Response.json({ error: "فقط خرید انجام‌شده قابل تحویل به انبار است." }, { status: 400 });
      const items = readItems(current.items);
      if (!items.length) return Response.json({ error: "اقلام درخواست خرید قابل ثبت در انبار نیستند." }, { status: 400 });
      const receivedLots = payload.lots && typeof payload.lots === "object" ? payload.lots as Record<string, unknown> : {};
      const date = todayJalali();
      const statements: D1PreparedStatement[] = [];
      for (const [index, line] of items.entries()) {
        const warehouse = await d1.prepare("SELECT id, keeper_user_id as keeperUserId, keeper_name as keeperName FROM warehouses WHERE id = ? AND is_active = 1").bind(line.warehouseId || current.warehouseId).first<{ id: string; keeperUserId: string; keeperName: string }>();
        if (!warehouse) return Response.json({ error: `انبار مقصدِ فعال برای «${line.itemName}» پیدا نشد.` }, { status: 400 });
        const lotNumber = String(receivedLots[String(index)] ?? "").trim();
        if (!lotNumber) return Response.json({ error: `Lot دریافتیِ «${line.itemName}» را ثبت کنید.` }, { status: 400 });
        const supplier = line.supplierName || current.supplierName;
        const existing = await d1.prepare("SELECT id FROM inventory_items WHERE warehouse_id = ? AND item_name = ? AND lot_number = ? AND supplier = ? LIMIT 1").bind(warehouse.id, line.itemName, lotNumber, supplier).first<{ id: string }>();
        const itemId = existing?.id || `ITEM-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
        if (!existing) statements.push(d1.prepare(`INSERT INTO inventory_items (id, warehouse_id, item_name, item_category, unit, supplier, lot_number, current_qty, min_qty, last_movement_at)
          VALUES (?, ?, ?, 'purchase', ?, ?, ?, 0, 0, ?)`).bind(itemId, warehouse.id, line.itemName, line.unit, supplier, lotNumber, date));
        statements.push(
          d1.prepare("UPDATE inventory_items SET current_qty = current_qty + ?, unit = ?, supplier = CASE WHEN ? <> '' THEN ? ELSE supplier END, last_movement_at = ? WHERE id = ?").bind(line.quantity, line.unit, supplier, supplier, date, itemId),
          d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity, supplier, lot_number, movement_date,
            requester_user_id, requester_name, deliverer_user_id, deliverer_name, keeper_user_id, keeper_name, reference_no, notes, created_by_user_id, created_by_name)
            VALUES (?, 'in', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
            `MOV-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`, warehouse.id, itemId, line.itemName, line.unit, line.quantity, supplier, lotNumber, date,
            current.requestedByUserId || user.id, current.requestedByName || user.displayName, current.buyerUserId || "", current.buyerName || "",
            warehouse.keeperUserId || user.id, warehouse.keeperName || user.displayName, current.requestNo, line.description || current.notes || "رسید خرید", user.id, user.displayName,
          ),
        );
      }
      statements.push(d1.prepare("UPDATE purchase_requests SET status = 'received', received_at = CURRENT_TIMESTAMP WHERE id = ?").bind(id));
      await d1.batch(statements);
      const after = await d1.prepare(`${selectFields} WHERE id = ?`).bind(id).first();
      await addHistory(d1, id, current.requestNo, "mark-received", "تحویل اقلام خرید به انبار", current, after, user);
    } else return Response.json({ error: "عملیات خرید شناخته نشد." }, { status: 400 });
    const purchaseRequest = await d1.prepare(`${selectFields} WHERE id = ?`).bind(id).first();
    return Response.json({ purchaseRequest, relayRequest: clientRelayRequest });
  } catch (error) {
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: error instanceof Error ? error.message : "ثبت گردش خرید انجام نشد." }, { status: 500 });
  }
}
