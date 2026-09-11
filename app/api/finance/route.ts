import { getD1 } from "../../../db";
import { hasRolePermission, requireRolePermission, requireSessionUser } from "../../../db/auth";
import { writeAudit } from "../../../db/audit";

const text = (payload: Record<string, unknown>, key: string) => String(payload[key] ?? "").trim();
const number = (payload: Record<string, unknown>, key: string) => Number(payload[key]) || 0;

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS finance_accounts (
      id TEXT PRIMARY KEY NOT NULL, account_type TEXT NOT NULL, name TEXT NOT NULL, bank_name TEXT NOT NULL DEFAULT '',
      account_no TEXT NOT NULL DEFAULT '', card_no TEXT NOT NULL DEFAULT '', iban TEXT NOT NULL DEFAULT '', opening_balance REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1, created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS finance_transactions (
      id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL, transaction_date TEXT NOT NULL, transaction_type TEXT NOT NULL,
      counterparty TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '',
      debit REAL NOT NULL DEFAULT 0, credit REAL NOT NULL DEFAULT 0, reference_no TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_finance_transactions_account_date ON finance_transactions(account_id, transaction_date DESC, created_at DESC)"),
  ]);
  return d1;
}

async function listData(d1: D1Database) {
  const [accounts, transactions] = await Promise.all([
    d1.prepare(`SELECT id, account_type as accountType, name, bank_name as bankName, account_no as accountNo, card_no as cardNo,
      iban, opening_balance as openingBalance, is_active as isActive, created_at as createdAt, updated_at as updatedAt
      , opening_balance + COALESCE((SELECT SUM(t.debit - t.credit) FROM finance_transactions t WHERE t.account_id = finance_accounts.id), 0) as balance
      FROM finance_accounts ORDER BY is_active DESC, account_type, name`).all(),
    d1.prepare(`SELECT t.id, t.account_id as accountId, a.name as accountName, t.transaction_date as transactionDate,
      t.transaction_type as transactionType, t.counterparty, t.description, t.category, t.debit, t.credit,
      t.reference_no as referenceNo, t.notes, t.created_by_name as createdByName, t.created_at as createdAt
      FROM finance_transactions t JOIN finance_accounts a ON a.id = t.account_id ORDER BY t.transaction_date DESC, t.created_at DESC LIMIT 1000`).all(),
  ]);
  return { accounts: accounts.results, transactions: transactions.results };
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request); await requireRolePermission(user, "finance", "view");
    const d1 = await ensureSchema(); return Response.json({ ...(await listData(d1)), permissions: { canManage: await hasRolePermission(user, "finance", "edit"), canRecord: await hasRolePermission(user, "finance", "record") } });
  } catch (error) { const message = error instanceof Error ? error.message : ""; return Response.json({ error: message === "AUTH_REQUIRED" ? "ابتدا وارد سامانه شوید." : message === "ROLE_PERMISSION_DENIED" ? "دسترسی مالی برای نقش شما فعال نیست." : "دریافت اطلاعات مالی انجام نشد." }, { status: message === "AUTH_REQUIRED" ? 401 : message === "ROLE_PERMISSION_DENIED" ? 403 : 500 }); }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request); const payload = await request.json() as Record<string, unknown>; const action = text(payload, "action");
    await requireRolePermission(user, "finance", action === "save-account" ? "edit" : "record"); const d1 = await ensureSchema();
    if (action === "save-account") {
      const id = text(payload, "id") || `FAC-${crypto.randomUUID()}`; const name = text(payload, "name"); if (!name) return Response.json({ error: "نام حساب الزامی است." }, { status: 400 });
      const before = await d1.prepare("SELECT * FROM finance_accounts WHERE id = ?").bind(id).first();
      await d1.prepare(`INSERT INTO finance_accounts (id, account_type, name, bank_name, account_no, card_no, iban, opening_balance, is_active, created_by_user_id, created_by_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET account_type=excluded.account_type, name=excluded.name,
        bank_name=excluded.bank_name, account_no=excluded.account_no, card_no=excluded.card_no, iban=excluded.iban, opening_balance=excluded.opening_balance,
        is_active=excluded.is_active, updated_at=CURRENT_TIMESTAMP`).bind(id, text(payload, "accountType") || "petty_cash", name, text(payload, "bankName"), text(payload, "accountNo"), text(payload, "cardNo"), text(payload, "iban"), number(payload, "openingBalance"), payload.isActive === false ? 0 : 1, user.id, user.displayName).run();
      await writeAudit(user, { area: "finance", action: before ? "update_account" : "create_account", entityType: "finance_account", entityId: id, summary: `حساب مالی «${name}» ذخیره شد`, before, after: payload });
    } else if (action === "save-transaction") {
      const accountId = text(payload, "accountId"); const transactionDate = text(payload, "transactionDate"); const debit = number(payload, "debit"); const credit = number(payload, "credit");
      if (!accountId || !transactionDate || !Number.isFinite(Number(payload.debit ?? 0)) || !Number.isFinite(Number(payload.credit ?? 0)) || debit < 0 || credit < 0 || (debit <= 0 && credit <= 0) || (debit > 0 && credit > 0)) return Response.json({ error: "حساب، تاریخ و فقط یکی از مبالغ غیرمنفی دریافت یا پرداخت الزامی است." }, { status: 400 });
      const account = await d1.prepare("SELECT id FROM finance_accounts WHERE id = ? AND is_active = 1").bind(accountId).first();
      if (!account) return Response.json({ error: "حساب فعال و معتبر انتخاب کنید." }, { status: 400 });
      const id = `FTX-${crypto.randomUUID()}`;
      await d1.prepare(`INSERT INTO finance_transactions (id, account_id, transaction_date, transaction_type, counterparty, description, category, debit, credit, reference_no, notes, created_by_user_id, created_by_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, accountId, transactionDate, debit > 0 ? "receipt" : "payment", text(payload, "counterparty"), text(payload, "description"), text(payload, "category"), debit, credit, text(payload, "referenceNo"), text(payload, "notes"), user.id, user.displayName).run();
      await writeAudit(user, { area: "finance", action: "create_transaction", entityType: "finance_transaction", entityId: id, summary: `گردش مالی ${transactionDate} ثبت شد`, after: payload });
    } else return Response.json({ error: "عملیات مالی معتبر نیست." }, { status: 400 });
    return Response.json(await listData(d1));
  } catch (error) { const message = error instanceof Error ? error.message : ""; return Response.json({ error: message === "AUTH_REQUIRED" ? "ابتدا وارد سامانه شوید." : message === "ROLE_PERMISSION_DENIED" ? "اجازه ثبت اطلاعات مالی ندارید." : "ثبت اطلاعات مالی انجام نشد." }, { status: message === "AUTH_REQUIRED" ? 401 : message === "ROLE_PERMISSION_DENIED" ? 403 : 500 }); }
}
