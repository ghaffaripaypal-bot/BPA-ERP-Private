import { getD1 } from "../../../db";
import { hasRolePermission, requireRolePermission, requireSessionUser } from "../../../db/auth";
import { writeAudit } from "../../../db/audit";

const personnelSeeds = [
  ["فاطمه رستمی", "اداری", "کارمند اداری"], ["سکینه عبدلی", "کنترل کیفیت", "کارشناس کنترل کیفیت"],
  ["نگار قوام زاده", "انبار", "انباردار"], ["قربانعلی مومیوند", "تاسیسات", "تاسیسات"],
  ["مژگان عزیزی", "مونتاژ", "مونتاژکار"], ["شیوا رجبی", "مونتاژ", "مونتاژکار"],
  ["خاطره کریمی", "کنترل کیفیت", "کارشناس کنترل کیفیت"], ["امیرحسین امینی", "خدمات", "خدمات"],
  ["ناصر رحیمی", "نگهبانی", "نگهبان"], ["محمدولی باجلان", "تاسیسات", "تاسیسات"],
  ["زهرا منصوری", "مونتاژ", "مونتاژکار"], ["محمد عارف نیا", "تزریق", "اپراتور تزریق"],
  ["سمیه خزائی", "مونتاژ", "مونتاژکار"], ["فیروزه بهرامی رضایی", "مونتاژ", "مونتاژکار"],
  ["سمانه ملک زاده", "مونتاژ", "مونتاژکار"], ["یاسمین سقائیان", "اداری", "کارمند اداری"],
  ["مهرسا محمدی", "مونتاژ", "مونتاژکار"], ["مینا باریکانی", "فنی", "مسئول فنی"],
  ["مهتاب قوردوئی میلان", "مونتاژ", "مونتاژکار"], ["اسحاق اسماعیل پورپنجک", "خدمات", "خدمات"],
  ["یزدان شش یکانی", "تولید", "سرپرست تولید"], ["مریم خوشدل کیسم جوکل", "مونتاژ", "مونتاژکار"],
  ["مهوش یوسفوند", "مونتاژ", "مونتاژکار"], ["زهره قدیانی", "مونتاژ", "مونتاژکار"],
  ["میترا محمدی", "مونتاژ", "مونتاژکار"], ["مصطفی شعبانپور", "تهران", "تهران"],
  ["خدیجه برکی", "مونتاژ", "مونتاژکار"], ["ساناز حقیقت نیا", "مونتاژ", "مونتاژکار"],
  ["فاطمه ارغون دو", "مونتاژ", "مونتاژکار"], ["حدیثه حبیب خدایی", "مونتاژ", "مونتاژکار"],
  ["شیوا غابشی پور", "مونتاژ", "مونتاژکار"], ["زهرا امیری", "مونتاژ", "مونتاژکار"],
  ["مریم وحدتی", "مونتاژ", "مونتاژکار"], ["محبوبه باقری", "مونتاژ", "مونتاژکار"],
  ["سمیه ساعی کوسه صفر", "مونتاژ", "مونتاژکار"], ["عاطفه کیانی", "مونتاژ", "مونتاژکار"],
  ["آمنه دانشی کهن", "بسته‌بندی", "بسته‌بندی"], ["سجاد ویس کرمی", "تزریق", "اپراتور تزریق"],
  ["فرزانه شیخ مطهر واحدی", "مونتاژ", "مونتاژکار"], ["سلیمان ابراهیم پور", "تزریق", "اپراتور تزریق"],
  ["زهره عزیزی", "مونتاژ", "مونتاژکار"], ["زهرا قربان", "مونتاژ", "مونتاژکار"],
] as const;

function number(payload: Record<string, unknown>, key: string) {
  return Math.max(0, Number(payload[key]) || 0);
}

function integer(payload: Record<string, unknown>, key: string) {
  return Math.max(0, Math.trunc(Number(payload[key]) || 0));
}

function text(payload: Record<string, unknown>, key: string) {
  return String(payload[key] ?? "").trim();
}

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS personnel (
      id TEXT PRIMARY KEY NOT NULL, personnel_no TEXT NOT NULL UNIQUE, full_name TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT 'مونتاژ', job_title TEXT NOT NULL DEFAULT 'اپراتور', mobile TEXT NOT NULL DEFAULT '',
      default_shift_id TEXT NOT NULL DEFAULT 'SHIFT-1', service_route TEXT NOT NULL DEFAULT '', is_active INTEGER NOT NULL DEFAULT 1,
      created_by_user_id TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_personnel_department_active ON personnel(department, is_active, full_name)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS work_shifts (
      id TEXT PRIMARY KEY NOT NULL, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL,
      break_minutes INTEGER NOT NULL DEFAULT 90, is_active INTEGER NOT NULL DEFAULT 1, created_by_user_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS payroll_entries (
      id TEXT PRIMARY KEY NOT NULL, period_label TEXT NOT NULL, personnel_id TEXT NOT NULL, personnel_name TEXT NOT NULL,
      work_days REAL NOT NULL DEFAULT 0, base_salary REAL NOT NULL DEFAULT 0,
      overtime_minutes INTEGER NOT NULL DEFAULT 0, overtime_amount REAL NOT NULL DEFAULT 0,
      undertime_minutes INTEGER NOT NULL DEFAULT 0, undertime_amount REAL NOT NULL DEFAULT 0,
      lunch_cost REAL NOT NULL DEFAULT 0, disciplinary_fine REAL NOT NULL DEFAULT 0, performance_reward REAL NOT NULL DEFAULT 0,
      advance_deduction REAL NOT NULL DEFAULT 0, advance_sequence INTEGER NOT NULL DEFAULT 0,
      insurance_deduction REAL NOT NULL DEFAULT 0, tax_deduction REAL NOT NULL DEFAULT 0,
      other_earnings REAL NOT NULL DEFAULT 0, other_deductions REAL NOT NULL DEFAULT 0,
      service_driver_cost REAL NOT NULL DEFAULT 0, gross_pay REAL NOT NULL DEFAULT 0,
      total_deductions REAL NOT NULL DEFAULT 0, net_pay REAL NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(period_label, personnel_id))`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_payroll_period_created ON payroll_entries(period_label, created_at DESC)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS attendance_records (
      id TEXT PRIMARY KEY NOT NULL, personnel_id TEXT NOT NULL DEFAULT '', personnel_name TEXT NOT NULL DEFAULT '', device_code TEXT NOT NULL DEFAULT '',
      work_date TEXT NOT NULL, weekday TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '', first_in TEXT NOT NULL DEFAULT '', last_out TEXT NOT NULL DEFAULT '',
      worked_minutes INTEGER NOT NULL DEFAULT 0, overtime_minutes INTEGER NOT NULL DEFAULT 0, undertime_minutes INTEGER NOT NULL DEFAULT 0,
      delay_minutes INTEGER NOT NULL DEFAULT 0, early_leave_minutes INTEGER NOT NULL DEFAULT 0, hourly_leave_minutes INTEGER NOT NULL DEFAULT 0,
      source_file TEXT NOT NULL DEFAULT '', created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(device_code, work_date))`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_attendance_period_person ON attendance_records(work_date, personnel_id, device_code)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS personnel_leaves (
      id TEXT PRIMARY KEY NOT NULL, personnel_id TEXT NOT NULL, personnel_name TEXT NOT NULL,
      leave_type TEXT NOT NULL, leave_date TEXT NOT NULL, start_time TEXT NOT NULL DEFAULT '', end_time TEXT NOT NULL DEFAULT '',
      minutes INTEGER NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'registered',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_personnel_leaves_date_person ON personnel_leaves(leave_date DESC, personnel_id)"),
    d1.prepare(`INSERT OR IGNORE INTO work_shifts
      (id, code, name, start_time, end_time, break_minutes, created_by_user_id)
      VALUES ('SHIFT-1', '1', 'شیفت ۱', '07:00', '17:00', 90, 'system')`),
  ]);
  const personnelColumns = await d1.prepare("PRAGMA table_info(personnel)").all<{ name: string }>();
  const existingColumns = new Set(personnelColumns.results.map((column) => column.name));
  const profileColumns: Array<[string, string]> = [
    ["employment_start_date", "ALTER TABLE personnel ADD COLUMN employment_start_date TEXT NOT NULL DEFAULT ''"],
    ["marital_status", "ALTER TABLE personnel ADD COLUMN marital_status TEXT NOT NULL DEFAULT ''"],
    ["children_count", "ALTER TABLE personnel ADD COLUMN children_count INTEGER NOT NULL DEFAULT 0"],
    ["children_status", "ALTER TABLE personnel ADD COLUMN children_status TEXT NOT NULL DEFAULT ''"],
    ["insurance_history", "ALTER TABLE personnel ADD COLUMN insurance_history TEXT NOT NULL DEFAULT ''"],
    ["bank_name", "ALTER TABLE personnel ADD COLUMN bank_name TEXT NOT NULL DEFAULT ''"],
    ["card_no", "ALTER TABLE personnel ADD COLUMN card_no TEXT NOT NULL DEFAULT ''"],
    ["iban", "ALTER TABLE personnel ADD COLUMN iban TEXT NOT NULL DEFAULT ''"],
    ["account_holder_name", "ALTER TABLE personnel ADD COLUMN account_holder_name TEXT NOT NULL DEFAULT ''"],
  ];
  const missingProfileColumns = profileColumns.filter(([name]) => !existingColumns.has(name));
  if (missingProfileColumns.length) await d1.batch(missingProfileColumns.map(([, statement]) => d1.prepare(statement)));
  const seeded = await d1.prepare("SELECT COUNT(*) as count FROM personnel WHERE created_by_user_id = 'excel-import'").first<{ count: number }>();
  if (Number(seeded?.count || 0) < personnelSeeds.length) {
    await d1.batch(personnelSeeds.map(([fullName, department, jobTitle], index) => d1.prepare(`INSERT INTO personnel
      (id, personnel_no, full_name, department, job_title, default_shift_id, is_active, created_by_user_id)
      SELECT ?, ?, ?, ?, ?, 'SHIFT-1', 1, 'excel-import'
      WHERE NOT EXISTS (SELECT 1 FROM personnel WHERE trim(full_name) = trim(?))`)
      .bind(`PER-HR-${String(index + 1).padStart(3, "0")}`, `HR-${String(index + 1).padStart(3, "0")}`, fullName, department, jobTitle, fullName)));
  }
  return d1;
}

async function responseData(d1: D1Database, includePayroll: boolean) {
  const [personnel, shifts] = await Promise.all([
    d1.prepare(`SELECT id, personnel_no as personnelNo, full_name as fullName, department, job_title as jobTitle,
      mobile, employment_start_date as employmentStartDate, marital_status as maritalStatus,
      children_count as childrenCount, children_status as childrenStatus, insurance_history as insuranceHistory,
      bank_name as bankName, card_no as cardNo, iban, account_holder_name as accountHolderName,
      default_shift_id as defaultShiftId, service_route as serviceRoute, is_active as isActive,
      created_at as createdAt, updated_at as updatedAt FROM personnel ORDER BY is_active DESC, full_name`).all(),
    d1.prepare(`SELECT id, code, name, start_time as startTime, end_time as endTime, break_minutes as breakMinutes,
      is_active as isActive, created_at as createdAt, updated_at as updatedAt FROM work_shifts ORDER BY is_active DESC, code`).all(),
  ]);
  const payrollEntries = includePayroll ? await d1.prepare(`SELECT id, period_label as periodLabel, personnel_id as personnelId,
    personnel_name as personnelName, work_days as workDays, base_salary as baseSalary,
    overtime_minutes as overtimeMinutes, overtime_amount as overtimeAmount,
    undertime_minutes as undertimeMinutes, undertime_amount as undertimeAmount,
    lunch_cost as lunchCost, disciplinary_fine as disciplinaryFine, performance_reward as performanceReward,
    advance_deduction as advanceDeduction, advance_sequence as advanceSequence,
    insurance_deduction as insuranceDeduction, tax_deduction as taxDeduction,
    other_earnings as otherEarnings, other_deductions as otherDeductions,
    service_driver_cost as serviceDriverCost, gross_pay as grossPay, total_deductions as totalDeductions,
    net_pay as netPay, notes, created_by_name as createdByName, created_at as createdAt, updated_at as updatedAt,
    (SELECT COUNT(*) FROM personnel_leaves l WHERE l.personnel_id = payroll_entries.personnel_id AND l.leave_type = 'daily'
      AND l.status = 'registered' AND l.leave_date LIKE payroll_entries.period_label || '/%') as leaveDays,
    COALESCE((SELECT SUM(l.minutes) FROM personnel_leaves l WHERE l.personnel_id = payroll_entries.personnel_id AND l.leave_type = 'hourly'
      AND l.status = 'registered' AND l.leave_date LIKE payroll_entries.period_label || '/%'), 0) as leaveMinutes
    FROM payroll_entries ORDER BY period_label DESC, personnel_name`).all() : { results: [] };
  const attendance = includePayroll ? await d1.prepare(`SELECT id, personnel_id as personnelId, personnel_name as personnelName, device_code as deviceCode,
    work_date as workDate, weekday, status, first_in as firstIn, last_out as lastOut, worked_minutes as workedMinutes,
    overtime_minutes as overtimeMinutes, undertime_minutes as undertimeMinutes, delay_minutes as delayMinutes,
    early_leave_minutes as earlyLeaveMinutes, hourly_leave_minutes as hourlyLeaveMinutes, source_file as sourceFile, created_at as createdAt
    FROM attendance_records ORDER BY work_date DESC, personnel_name LIMIT 5000`).all() : { results: [] };
  const leaves = includePayroll ? await d1.prepare(`SELECT id, personnel_id as personnelId, personnel_name as personnelName,
    leave_type as leaveType, leave_date as leaveDate, start_time as startTime, end_time as endTime, minutes, notes, status,
    created_by_name as createdByName, created_at as createdAt FROM personnel_leaves ORDER BY leave_date DESC, created_at DESC LIMIT 3000`).all() : { results: [] };
  return { personnel: personnel.results, shifts: shifts.results, payrollEntries: payrollEntries.results, attendance: attendance.results, leaves: leaves.results };
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const d1 = await ensureSchema();
    const includePayroll = await hasRolePermission(user, "payroll", "view");
    const canUseOperationalDirectory = includePayroll
      || await hasRolePermission(user, "module", "view")
      || await hasRolePermission(user, "forms", "view");
    if (!canUseOperationalDirectory) return Response.json({ error: "دسترسی مشاهده فهرست عملیاتی پرسنل برای این نقش فعال نیست." }, { status: 403 });
    const canEditPersonnel = await hasRolePermission(user, "payroll", "edit");
    return Response.json({ ...(await responseData(d1, includePayroll)), permissions: { canManage: includePayroll, canEditPersonnel } });
  } catch (error) {
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "دریافت اطلاعات پرسنل و حقوق انجام نشد." }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = text(payload, "action");
    await requireRolePermission(user, "payroll", action === "save-personnel" || action === "archive-personnel" || action === "restore-personnel" ? "edit" : "record");
    const d1 = await ensureSchema();

    if (action === "save-personnel") {
      const id = text(payload, "id") || `PER-${crypto.randomUUID().slice(0, 10)}`;
      const personnelNo = text(payload, "personnelNo"); const fullName = text(payload, "fullName");
      if (!personnelNo || !fullName) return Response.json({ error: "شماره پرسنلی و نام کامل الزامی است." }, { status: 400 });
      const before = await d1.prepare("SELECT * FROM personnel WHERE id = ?").bind(id).first();
      await d1.prepare(`INSERT INTO personnel (id, personnel_no, full_name, department, job_title, mobile,
        employment_start_date, marital_status, children_count, children_status, insurance_history,
        bank_name, card_no, iban, account_holder_name, default_shift_id,
        service_route, is_active, created_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET personnel_no = excluded.personnel_no, full_name = excluded.full_name,
        department = excluded.department, job_title = excluded.job_title, mobile = excluded.mobile,
        employment_start_date = excluded.employment_start_date, marital_status = excluded.marital_status,
        children_count = excluded.children_count, children_status = excluded.children_status,
        insurance_history = excluded.insurance_history, bank_name = excluded.bank_name, card_no = excluded.card_no,
        iban = excluded.iban, account_holder_name = excluded.account_holder_name,
        default_shift_id = excluded.default_shift_id, service_route = excluded.service_route,
        is_active = excluded.is_active, updated_at = CURRENT_TIMESTAMP`)
        .bind(id, personnelNo, fullName, text(payload, "department") || "مونتاژ", text(payload, "jobTitle") || "اپراتور",
          text(payload, "mobile"), text(payload, "employmentStartDate"), text(payload, "maritalStatus"), integer(payload, "childrenCount"),
          text(payload, "childrenStatus"), text(payload, "insuranceHistory"), text(payload, "bankName"), text(payload, "cardNo"),
          text(payload, "iban"), text(payload, "accountHolderName"), text(payload, "defaultShiftId") || "SHIFT-1", text(payload, "serviceRoute"),
          payload.isActive === false ? 0 : 1, user.id).run();
      await writeAudit(user, { area: "payroll", action: before ? "update_personnel" : "create_personnel", entityType: "personnel", entityId: id, summary: `پرونده پرسنلی ${fullName} ذخیره شد`, before, after: payload });
    } else if (action === "archive-personnel" || action === "restore-personnel") {
      const id = text(payload, "id");
      const before = id ? await d1.prepare("SELECT * FROM personnel WHERE id = ?").bind(id).first<Record<string, unknown>>() : null;
      if (!before) return Response.json({ error: "پرسنل موردنظر پیدا نشد." }, { status: 404 });
      const isActive = action === "restore-personnel" ? 1 : 0;
      await d1.prepare("UPDATE personnel SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(isActive, id).run();
      await writeAudit(user, { area: "payroll", action, entityType: "personnel", entityId: id,
        summary: `${String(before.full_name)} ${isActive ? "از بایگانی بازگردانده" : "بایگانی"} شد`, before, after: { isActive } });
    } else if (action === "save-shift") {
      const id = text(payload, "id") || `SHIFT-${crypto.randomUUID().slice(0, 8)}`;
      const code = text(payload, "code"); const name = text(payload, "name");
      if (!code || !name || !text(payload, "startTime") || !text(payload, "endTime")) return Response.json({ error: "کد، نام و ساعت شروع و پایان شیفت الزامی است." }, { status: 400 });
      const before = await d1.prepare("SELECT * FROM work_shifts WHERE id = ?").bind(id).first();
      await d1.prepare(`INSERT INTO work_shifts (id, code, name, start_time, end_time, break_minutes, is_active, created_by_user_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET code = excluded.code, name = excluded.name,
        start_time = excluded.start_time, end_time = excluded.end_time, break_minutes = excluded.break_minutes,
        is_active = excluded.is_active, updated_at = CURRENT_TIMESTAMP`)
        .bind(id, code, name, text(payload, "startTime"), text(payload, "endTime"), integer(payload, "breakMinutes"), payload.isActive === false ? 0 : 1, user.id).run();
      await writeAudit(user, { area: "payroll", action: before ? "update_shift" : "create_shift", entityType: "work_shift", entityId: id, summary: `شیفت ${name} ذخیره شد`, before, after: payload });
    } else if (action === "save-leave") {
      const personnelId = text(payload, "personnelId");
      const person = await d1.prepare("SELECT id, full_name as fullName FROM personnel WHERE id = ? AND is_active = 1").bind(personnelId).first<{ id: string; fullName: string }>();
      const leaveType = text(payload, "leaveType"); const leaveDate = text(payload, "leaveDate");
      if (!person || !leaveType || !leaveDate) return Response.json({ error: "پرسنل، نوع و تاریخ مرخصی الزامی است." }, { status: 400 });
      const startTime = text(payload, "startTime"); const endTime = text(payload, "endTime");
      const toMinutes = (value: string) => { const [hour, minute] = value.split(":").map(Number); return Number.isFinite(hour) && Number.isFinite(minute) ? hour * 60 + minute : 0; };
      const minutes = leaveType === "hourly" ? Math.max(0, toMinutes(endTime) - toMinutes(startTime)) : 0;
      if (leaveType === "hourly" && (!startTime || !endTime || minutes <= 0)) return Response.json({ error: "برای مرخصی ساعتی، ساعت شروع و پایان معتبر وارد کنید." }, { status: 400 });
      const id = `LEV-${crypto.randomUUID()}`;
      await d1.prepare(`INSERT INTO personnel_leaves (id, personnel_id, personnel_name, leave_type, leave_date, start_time, end_time, minutes, notes, created_by_user_id, created_by_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, person.id, person.fullName, leaveType, leaveDate, startTime, endTime, minutes, text(payload, "notes"), user.id, user.displayName).run();
      await writeAudit(user, { area: "payroll", action: "save_leave", entityType: "personnel_leave", entityId: id, summary: `مرخصی ${person.fullName} ثبت شد`, after: { personnelId, leaveType, leaveDate, startTime, endTime, minutes } });
    } else if (action === "import-attendance") {
      const rows = Array.isArray(payload.rows) ? payload.rows.slice(0, 10000) as Array<Record<string, unknown>> : [];
      if (!rows.length) return Response.json({ error: "ردیف معتبری از فایل حضور‌وغیاب پیدا نشد." }, { status: 400 });
      const personnel = await d1.prepare("SELECT id, personnel_no as personnelNo, full_name as fullName FROM personnel").all<{ id: string; personnelNo: string; fullName: string }>();
      const byCode = new Map(personnel.results.map((person) => [person.personnelNo.trim(), person]));
      const statements = rows.filter((row) => String(row.workDate || "").trim()).map((row) => {
        const deviceCode = String(row.deviceCode || "").trim(); const person = byCode.get(deviceCode);
        return d1.prepare(`INSERT INTO attendance_records (id, personnel_id, personnel_name, device_code, work_date, weekday, status, first_in, last_out,
          worked_minutes, overtime_minutes, undertime_minutes, delay_minutes, early_leave_minutes, hourly_leave_minutes, source_file, created_by_user_id, created_by_name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(device_code, work_date) DO UPDATE SET personnel_id=excluded.personnel_id, personnel_name=excluded.personnel_name,
          weekday=excluded.weekday, status=excluded.status, first_in=excluded.first_in, last_out=excluded.last_out,
          worked_minutes=excluded.worked_minutes, overtime_minutes=excluded.overtime_minutes, undertime_minutes=excluded.undertime_minutes,
          delay_minutes=excluded.delay_minutes, early_leave_minutes=excluded.early_leave_minutes, hourly_leave_minutes=excluded.hourly_leave_minutes,
          source_file=excluded.source_file, created_by_user_id=excluded.created_by_user_id, created_by_name=excluded.created_by_name`)
          .bind(`ATT-${crypto.randomUUID()}`, person?.id || "", person?.fullName || String(row.personnelName || `شناسه ${deviceCode}`), deviceCode,
            String(row.workDate || ""), String(row.weekday || ""), String(row.status || ""), String(row.firstIn || ""), String(row.lastOut || ""),
            integer(row, "workedMinutes"), integer(row, "overtimeMinutes"), integer(row, "undertimeMinutes"), integer(row, "delayMinutes"),
            integer(row, "earlyLeaveMinutes"), integer(row, "hourlyLeaveMinutes"), text(payload, "sourceFile"), user.id, user.displayName);
      });
      for (let index = 0; index < statements.length; index += 80) await d1.batch(statements.slice(index, index + 80));
      await writeAudit(user, { area: "payroll", action: "import_attendance", entityType: "attendance", entityId: text(payload, "sourceFile"), summary: `${statements.length} ردیف حضور‌وغیاب وارد شد`, after: { rows: statements.length, sourceFile: text(payload, "sourceFile") } });
    } else if (action === "save-payroll") {
      const periodLabel = text(payload, "periodLabel"); const personnelId = text(payload, "personnelId");
      const person = await d1.prepare("SELECT id, full_name as fullName FROM personnel WHERE id = ? AND is_active = 1").bind(personnelId).first<{ id: string; fullName: string }>();
      if (!periodLabel || !person) return Response.json({ error: "دوره حقوق و پرسنل فعال را انتخاب کنید." }, { status: 400 });
      const id = text(payload, "id") || `PAY-${crypto.randomUUID().slice(0, 10)}`;
      const grossPay = number(payload, "baseSalary") + number(payload, "overtimeAmount") + number(payload, "performanceReward") + number(payload, "otherEarnings");
      const totalDeductions = number(payload, "undertimeAmount") + number(payload, "lunchCost") + number(payload, "disciplinaryFine") + number(payload, "advanceDeduction") + number(payload, "insuranceDeduction") + number(payload, "taxDeduction") + number(payload, "otherDeductions");
      const netPay = Math.max(0, grossPay - totalDeductions);
      const before = await d1.prepare("SELECT * FROM payroll_entries WHERE period_label = ? AND personnel_id = ?").bind(periodLabel, personnelId).first();
      const existingId = before ? String((before as Record<string, unknown>).id) : id;
      await d1.prepare(`INSERT INTO payroll_entries (id, period_label, personnel_id, personnel_name, work_days, base_salary,
        overtime_minutes, overtime_amount, undertime_minutes, undertime_amount, lunch_cost, disciplinary_fine,
        performance_reward, advance_deduction, advance_sequence, insurance_deduction, tax_deduction,
        other_earnings, other_deductions, service_driver_cost, gross_pay, total_deductions, net_pay, notes,
        created_by_user_id, created_by_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(period_label, personnel_id) DO UPDATE SET personnel_name = excluded.personnel_name, work_days = excluded.work_days,
        base_salary = excluded.base_salary, overtime_minutes = excluded.overtime_minutes, overtime_amount = excluded.overtime_amount,
        undertime_minutes = excluded.undertime_minutes, undertime_amount = excluded.undertime_amount, lunch_cost = excluded.lunch_cost,
        disciplinary_fine = excluded.disciplinary_fine, performance_reward = excluded.performance_reward,
        advance_deduction = excluded.advance_deduction, advance_sequence = excluded.advance_sequence,
        insurance_deduction = excluded.insurance_deduction, tax_deduction = excluded.tax_deduction,
        other_earnings = excluded.other_earnings, other_deductions = excluded.other_deductions,
        service_driver_cost = excluded.service_driver_cost, gross_pay = excluded.gross_pay,
        total_deductions = excluded.total_deductions, net_pay = excluded.net_pay, notes = excluded.notes,
        updated_at = CURRENT_TIMESTAMP`)
        .bind(existingId, periodLabel, personnelId, person.fullName, number(payload, "workDays"), number(payload, "baseSalary"),
          integer(payload, "overtimeMinutes"), number(payload, "overtimeAmount"), integer(payload, "undertimeMinutes"), number(payload, "undertimeAmount"),
          number(payload, "lunchCost"), number(payload, "disciplinaryFine"), number(payload, "performanceReward"), number(payload, "advanceDeduction"),
          integer(payload, "advanceSequence"), number(payload, "insuranceDeduction"), number(payload, "taxDeduction"), number(payload, "otherEarnings"),
          number(payload, "otherDeductions"), number(payload, "serviceDriverCost"), grossPay, totalDeductions, netPay,
          text(payload, "notes"), user.id, user.displayName).run();
      await writeAudit(user, { area: "payroll", action: before ? "update_payroll" : "create_payroll", entityType: "payroll_entry", entityId: existingId, summary: `حقوق ${person.fullName} برای ${periodLabel} ذخیره شد`, before, after: { ...payload, grossPay, totalDeductions, netPay } });
    } else return Response.json({ error: "عملیات حقوق و پرسنل شناخته نشد." }, { status: 400 });

    return Response.json({ ...(await responseData(d1, true)), permissions: { canManage: true, canEditPersonnel: true } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status = message === "AUTH_REQUIRED" ? 401 : message === "ROLE_PERMISSION_DENIED" ? 403 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : status === 403 ? "سطح دسترسی لازم برای این عملیات فعال نیست." : message || "ذخیره اطلاعات حقوق انجام نشد." }, { status });
  }
}
