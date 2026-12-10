import { sql } from "drizzle-orm";
import { type AnySQLiteColumn, check, foreignKey, index, integer, primaryKey, real, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core";

export const dailyWorkReports = sqliteTable('daily_work_reports',{
  id:text('id').primaryKey().notNull(),userId:text('user_id').notNull(),reportDate:text('report_date').notNull(),
  authorName:text('author_name').notNull(),authorRole:text('author_role').notNull(),recipientUserId:text('recipient_user_id').notNull(),
  title:text('title').notNull().default(''),body:text('body').notNull().default(''),attachments:text('attachments').notNull().default('[]'),
  status:text('status').notNull().default('draft'),submittedAt:text('submitted_at').notNull().default(''),seenAt:text('seen_at').notNull().default(''),
  revision:integer('revision').notNull().default(1),lastRequestId:text('last_request_id').notNull(),requestHash:text('request_hash').notNull(),createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull(),
},table=>[uniqueIndex('idx_daily_reports_user_date').on(table.userId,table.reportDate),index('idx_daily_reports_recipient_date').on(table.recipientUserId,table.reportDate,table.status),check('daily_report_status',sql`${table.status} IN ('draft','submitted')`)]);
export const dailyReportReviews=sqliteTable('daily_report_reviews',{
 reportId:text('report_id').primaryKey(),score:integer('score').notNull(),revision:integer('revision').notNull().default(1),reviewedByUserId:text('reviewed_by_user_id').notNull(),reviewedByName:text('reviewed_by_name').notNull(),reviewedAt:text('reviewed_at').notNull(),lastRequestId:text('last_request_id').notNull(),
});
export const dailyReportWorkdays = sqliteTable('daily_report_workdays',{
  userId:text('user_id').notNull(),reportDate:text('report_date').notNull(),isRequired:integer('is_required').notNull(),deadlineAt:text('deadline_at').notNull(),configuredBy:text('configured_by').notNull(),configuredAt:text('configured_at').notNull(),
},table=>[primaryKey({columns:[table.userId,table.reportDate]}),index('idx_daily_workdays_deadline').on(table.isRequired,table.deadlineAt),check('daily_workday_required',sql`${table.isRequired} IN (0,1)`)]);
export const dailyReportBreaches = sqliteTable('daily_report_breaches',{
  id:text('id').primaryKey().notNull(),userId:text('user_id').notNull(),reportDate:text('report_date').notNull(),deadlineAt:text('deadline_at').notNull(),detectedAt:text('detected_at').notNull(),status:text('status').notNull().default('pending_rule'),
},table=>[uniqueIndex('idx_daily_breaches_user_date').on(table.userId,table.reportDate)]);

export const dailyReportReminders = sqliteTable('daily_report_reminders',{
 id:text('id').primaryKey(),userId:text('user_id').notNull(),reportDate:text('report_date').notNull(),kind:text('kind').notNull(),status:text('status').notNull(),attemptedAt:text('attempted_at').notNull(),finishedAt:text('finished_at').notNull().default(''),provider:text('provider').notNull().default(''),reason:text('reason').notNull().default(''),
},table=>[uniqueIndex('idx_daily_reminders_user_date_kind').on(table.userId,table.reportDate,table.kind)]);

export const dailyReportPenaltyLinks=sqliteTable('daily_report_penalty_links',{
 userId:text('user_id').primaryKey(),personnelId:text('personnel_id').notNull().unique(),source:text('source').notNull(),createdAt:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
});
export const dailyReportPenalties=sqliteTable('daily_report_penalties',{
 id:text('id').primaryKey(),userId:text('user_id').notNull(),personnelId:text('personnel_id').notNull().default(''),reportDate:text('report_date').notNull(),periodLabel:text('period_label').notNull(),ordinal:integer('ordinal').notNull(),amountRial:integer('amount_rial').notNull(),status:text('status').notNull(),createdAt:text('created_at').notNull(),
},t=>[uniqueIndex('idx_report_penalties_day').on(t.userId,t.reportDate),uniqueIndex('idx_report_penalties_ordinal').on(t.userId,t.periodLabel,t.ordinal)]);

export const operationRequests = sqliteTable("operation_requests", {
  userId: text("user_id").notNull(),
  scope: text("scope").notNull(),
  requestKey: text("request_key").notNull(),
  payloadHash: text("payload_hash").notNull(),
  entityId: text("entity_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, table => [primaryKey({columns:[table.userId,table.scope,table.requestKey]})]);

export const operationCancellations = sqliteTable("operation_cancellations", {
  userId: text("user_id").notNull(),
  scope: text("scope").notNull(),
  requestKey: text("request_key").notNull(),
  payloadHash: text("payload_hash").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, table => [primaryKey({columns:[table.userId,table.scope,table.requestKey]})]);

// Views and database period guards are maintained by migration 0051.
export const productionCalendarMonths = sqliteTable("production_calendar_months", {
  periodKey: text("period_key").primaryKey(),
  gregorianStart: text("gregorian_start").notNull(),
  gregorianEnd: text("gregorian_end").notNull(),
});

export const operationRevision = sqliteTable("operation_revision", {
  id: integer("id").primaryKey(),
  revision: integer("revision").notNull().default(0),
});

export const moduleRecords = sqliteTable("module_records", {
  id: text("id").primaryKey(),
  workDate: text("work_date").notNull(),
  operatorUserId: text("operator_user_id").notNull().default(""),
  operatorName: text("operator_name").notNull(),
  shift: text("shift").notNull().default("1"),
  moduleName: text("module_name").notNull(),
  productName: text("product_name").notNull(),
  workOrder: text("work_order").notNull(),
  totalCount: integer("total_count").notNull(),
  healthyCount: integer("healthy_count").notNull(),
  repairedCount: integer("repaired_count").notNull().default(0),
  repairPendingCount: integer("repair_pending_count").notNull().default(0),
  washingCount: integer("washing_count").notNull().default(0),
  returnedCount: integer("returned_count").notNull().default(0),
  scrapCount: integer("scrap_count").notNull().default(0),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  actualMinutes: integer("actual_minutes").notNull(),
  downtimeMinutes: integer("downtime_minutes").notNull().default(0),
  downtimeReason: text("downtime_reason").notNull().default(""),
  scrapDetails: text("scrap_details").notNull().default("[]"),
  performanceMinPerHour: real("performance_min_per_hour").notNull().default(0),
  performanceMaxPerHour: real("performance_max_per_hour").notNull().default(0),
  performanceState: text("performance_state").notNull().default("not_applicable"),
  supervisorReviewName: text("supervisor_review_name").notNull().default(""),
  supervisorReviewAt: text("supervisor_review_at").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_module_records_work_date").on(table.workDate, table.createdAt),
]);

export const factoryUsers = sqliteTable("factory_users", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  displayName: text("display_name").notNull(),
  roleTitle: text("role_title").notNull(),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  email: text("email").notNull().default(""),
  mobile: text("mobile").notNull().default(""),
  avatarKey: text("avatar_key").notNull().default(""),
  pinHash: text("pin_hash").notNull().default(""),
  pinSalt: text("pin_salt").notNull().default(""),
  pinIterations: integer("pin_iterations").notNull().default(0),
  mustChangePin: integer("must_change_pin", { mode: "boolean" }).notNull().default(true),
  passwordPolicyVersion: integer("password_policy_version").notNull().default(0),
  failedLoginCount: integer("failed_login_count").notNull().default(0),
  lockedUntil: text("locked_until").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_factory_users_mobile").on(table.mobile),
]);

export const orgChartPublications = sqliteTable("org_chart_publications", {
  sourceHash: text("source_hash").primaryKey().notNull(),
  revision: text("revision").notNull(),
  holdersJson: text("holders_json").notNull(),
  createdByUserId: text("created_by_user_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [check("org_chart_publications_valid_holders", sql`json_valid(${table.holdersJson})`)]);

export const personnel = sqliteTable("personnel", {
  id: text("id").primaryKey(),
  personnelNo: text("personnel_no").notNull().unique(),
  fullName: text("full_name").notNull(),
  department: text("department").notNull().default("مونتاژ"),
  jobTitle: text("job_title").notNull().default("اپراتور"),
  mobile: text("mobile").notNull().default(""),
  employmentStartDate: text("employment_start_date").notNull().default(""),
  maritalStatus: text("marital_status").notNull().default(""),
  childrenCount: integer("children_count").notNull().default(0),
  childrenStatus: text("children_status").notNull().default(""),
  insuranceHistory: text("insurance_history").notNull().default(""),
  bankName: text("bank_name").notNull().default(""),
  cardNo: text("card_no").notNull().default(""),
  iban: text("iban").notNull().default(""),
  accountHolderName: text("account_holder_name").notNull().default(""),
  defaultShiftId: text("default_shift_id").notNull().default("SHIFT-1"),
  serviceRoute: text("service_route").notNull().default(""),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdByUserId: text("created_by_user_id").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_personnel_department_active").on(table.department, table.isActive, table.fullName),
]);

export const attendancePersonnelAliases = sqliteTable("attendance_personnel_aliases", {
  id: text("id").primaryKey(),
  sourceKey: text("source_key").notNull().unique(),
  printedName: text("printed_name").notNull(),
  personnelId: text("personnel_id").notNull().references(() => personnel.id),
  createdByUserId: text("created_by_user_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, table => [index("idx_attendance_personnel_alias_target").on(table.personnelId)]);

export const workShifts = sqliteTable("work_shifts", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  breakMinutes: integer("break_minutes").notNull().default(90),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdByUserId: text("created_by_user_id").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const payrollEntries = sqliteTable("payroll_entries", {
  id: text("id").primaryKey(),
  periodLabel: text("period_label").notNull(),
  personnelId: text("personnel_id").notNull(),
  personnelName: text("personnel_name").notNull(),
  workDays: real("work_days").notNull().default(0),
  reportedLeaveDays: real("reported_leave_days").notNull().default(0),
  reportedLeaveMinutes: integer("reported_leave_minutes").notNull().default(0),
  totalLeaveUsedText: text("total_leave_used_text").notNull().default(""),
  baseSalary: real("base_salary").notNull().default(0),
  overtimeMinutes: integer("overtime_minutes").notNull().default(0),
  overtimeAmount: real("overtime_amount").notNull().default(0),
  undertimeMinutes: integer("undertime_minutes").notNull().default(0),
  undertimeAmount: real("undertime_amount").notNull().default(0),
  lunchCost: real("lunch_cost").notNull().default(0),
  dailyReportFine:real("daily_report_fine").notNull().default(0),
  disciplinaryFine: real("disciplinary_fine").notNull().default(0),
  performanceFine: real("performance_fine").notNull().default(0),
  performanceReward: real("performance_reward").notNull().default(0),
  advanceDeduction: real("advance_deduction").notNull().default(0),
  advanceSequence: integer("advance_sequence").notNull().default(0),
  insuranceDeduction: real("insurance_deduction").notNull().default(0),
  taxDeduction: real("tax_deduction").notNull().default(0),
  otherEarnings: real("other_earnings").notNull().default(0),
  otherDeductions: real("other_deductions").notNull().default(0),
  serviceDriverCost: real("service_driver_cost").notNull().default(0),
  grossPay: real("gross_pay").notNull().default(0),
  totalDeductions: real("total_deductions").notNull().default(0),
  netPay: real("net_pay").notNull().default(0),
  notes: text("notes").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("idx_payroll_period_personnel").on(table.periodLabel, table.personnelId),
  index("idx_payroll_period_created").on(table.periodLabel, table.createdAt),
]);

export const payrollOvertimeSources = sqliteTable("payroll_overtime_sources", {
  entryId: text("entry_id").primaryKey().references(() => payrollEntries.id, {onDelete:"cascade"}),
  monthlyBaseRial: real("monthly_base_rial"),
  legacyHold: integer("legacy_hold").notNull().default(0),
  agreedBasis: integer("agreed_basis").notNull(),
  sourceMinutes: integer("source_minutes").notNull(),
  sourceAmountRial: real("source_amount_rial").notNull(),
});

export const personnelLeaves = sqliteTable("personnel_leaves", {
  id: text("id").primaryKey(),
  personnelId: text("personnel_id").notNull(),
  personnelName: text("personnel_name").notNull(),
  leaveCategory: text("leave_category").notNull().default("annual"),
  leaveType: text("leave_type").notNull(),
  leaveDate: text("leave_date").notNull(),
  leaveEndDate: text("leave_end_date").notNull().default(""),
  durationDays: integer("duration_days").notNull().default(1),
  coveredDates: text("covered_dates").notNull().default("[]"),
  startTime: text("start_time").notNull().default(""),
  endTime: text("end_time").notNull().default(""),
  minutes: integer("minutes").notNull().default(0),
  notes: text("notes").notNull().default(""),
  status: text("status").notNull().default("registered"),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_personnel_leaves_date_person").on(table.leaveDate, table.personnelId),
]);

export const hrRequestAmendments = sqliteTable('hr_request_amendments', {
  id:text('id').primaryKey().notNull(),kind:text('kind').notNull(),entityId:text('entity_id').notNull(),
  personnelId:text('personnel_id').notNull(),baseRevision:text('base_revision').notNull(),fieldsJson:text('fields_json').notNull(),
  reason:text('reason').notNull(),status:text('status').notNull(),revision:integer('revision').notNull().default(1),
  submittedByUserId:text('submitted_by_user_id').notNull(),supervisorUserId:text('supervisor_user_id').notNull().default(''),
  finalUserId:text('final_user_id').notNull().default(''),rejectionReason:text('rejection_reason').notNull().default(''),
  createdAt:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
},table=>[
  index('idx_hr_request_amendments_entity').on(table.kind,table.entityId),
  uniqueIndex('idx_hr_request_amendments_pending').on(table.kind,table.entityId)
    .where(sql`${table.status} IN ('pending_supervisor','pending_manager')`),
  check('hr_request_amendment_kind',sql`${table.kind} IN ('leave','overtime')`),
  check('hr_request_amendment_status',sql`${table.status} IN ('pending_supervisor','pending_manager','approved','rejected')`),
  check('hr_request_amendment_revision',sql`${table.revision}>0`),
  check('hr_request_amendment_fields',sql`json_valid(${table.fieldsJson}) AND json_type(${table.fieldsJson})='object'`),
]);

export const personnelLeaveOpenings = sqliteTable("personnel_leave_openings", {
 personnelId:text("personnel_id").primaryKey().references(()=>personnel.id),
 asOfDate:text("as_of_date").notNull(),
 usedDays:real("used_days").notNull().default(0),
 usedMinutes:integer("used_minutes").notNull().default(0),
 notes:text("notes").notNull().default(""),
 updatedBy:text("updated_by").notNull(),
 updatedAt:text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const payrollAdvances = sqliteTable("payroll_advances", {
  id: text("id").primaryKey(),
  advanceNo: text("advance_no").notNull().unique(),
  personnelId: text("personnel_id").notNull(),
  personnelName: text("personnel_name").notNull(),
  requestDate: text("request_date").notNull(),
  amount: real("amount").notNull(),
  installmentCount: integer("installment_count").notNull().default(1),
  installmentAmount: real("installment_amount").notNull().default(0),
  firstDeductionPeriod: text("first_deduction_period").notNull().default(""),
  status: text("status").notNull().default("active"),
  notes: text("notes").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_payroll_advances_person_status").on(table.personnelId, table.status, table.requestDate),
]);

export const payrollImportBatches = sqliteTable("payroll_import_batches", {
  id: text("id").primaryKey(),
  importType: text("import_type").notNull(),
  periodLabel: text("period_label").notNull().default(""),
  sourceFile: text("source_file").notNull(),
  totalRows: integer("total_rows").notNull().default(0),
  matchedRows: integer("matched_rows").notNull().default(0),
  unmatchedRows: integer("unmatched_rows").notNull().default(0),
  detailJson: text("detail_json").notNull().default("[]"),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_payroll_import_batches_created").on(table.createdAt),
]);

export const appSessions = sqliteTable("app_sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  expiresAt: text("expires_at").notNull(),
  passwordPolicyVersion: integer("password_policy_version").notNull().default(0),
  deviceLabel: text("device_label").notNull().default(""),
  browserLabel: text("browser_label").notNull().default(""),
  lastActiveAt: text("last_active_at"),
  revokedAt: text("revoked_at").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_app_sessions_expiry").on(table.expiresAt),
  index("idx_app_sessions_user_active").on(table.userId,table.revokedAt,table.expiresAt),
]);

export const rolePermissions = sqliteTable("role_permissions", {
  id: text("id").primaryKey(),
  roleTitle: text("role_title").notNull(),
  viewId: text("view_id").notNull(),
  canView: integer("can_view", { mode: "boolean" }).notNull().default(false),
  canRecord: integer("can_record", { mode: "boolean" }).notNull().default(false),
  canEdit: integer("can_edit", { mode: "boolean" }).notNull().default(false),
  canApprove: integer("can_approve", { mode: "boolean" }).notNull().default(false),
  updatedByUserId: text("updated_by_user_id").notNull().default(""),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("idx_role_permissions_role_view").on(table.roleTitle, table.viewId),
]);

export const apiAccessTokens = sqliteTable("api_access_tokens", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  label: text("label").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  tokenPrefix: text("token_prefix").notNull(),
  scopes: text("scopes").notNull().default("[]"),
  expiresAt: text("expires_at").notNull().default(""),
  lastUsedAt: text("last_used_at").notNull().default(""),
  revokedAt: text("revoked_at").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_api_access_tokens_hash").on(table.tokenHash),
]);

export const productionPlans = sqliteTable("production_plans", {
  id: text("id").primaryKey(),
  planCode: text("plan_code").notNull().unique(),
  planBatchCode: text("plan_batch_code").notNull().default(""),
  planMonth: text("plan_month").notNull(),
  productName: text("product_name").notNull(),
  productId: text("product_id").references(() => products.id, { onDelete: "restrict" }),
  bomRevisionId: text("bom_revision_id").notNull().default(""),
  bomRevisionNo: integer("bom_revision_no").notNull().default(0),
  targetCount: integer("target_count").notNull(),
  startDate: text("start_date").notNull(),
  dueDate: text("due_date").notNull(),
  lotNumber: text("lot_number").notNull().default(""),
  priority: text("priority").notNull().default("normal"),
  status: text("status").notNull().default("active"),
  notes: text("notes").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_production_plans_created_at").on(table.createdAt),
]);

export const workflowRecords = sqliteTable("workflow_records", {
  id: text("id").primaryKey(),
  formType: text("form_type").notNull(),
  planId: text("plan_id").notNull(),
  planCode: text("plan_code").notNull(),
  workOrderCode: text("work_order_code").notNull(),
  cleanroomRequestId: text("cleanroom_request_id").notNull().default(""),
  injectionMaterialRequestId: text("injection_material_request_id").notNull().default(""),
  productName: text("product_name").notNull(),
  bomRevisionId: text("bom_revision_id").notNull().default(""),
  bomRevisionNo: integer("bom_revision_no").notNull().default(0),
  workDate: text("work_date").notNull(),
  shift: text("shift").notNull().default("1"),
  moduleName: text("module_name").notNull().default(""),
  machineCode: text("machine_code").notNull().default(""),
  moldCode: text("mold_code").notNull().default(""),
  materialName: text("material_name").notNull().default(""),
  colorName: text("color_name").notNull().default(""),
  materialLot: text("material_lot").notNull().default(""),
  qcStage: text("qc_stage").notNull().default(""),
  plannedCount: integer("planned_count").notNull().default(0),
  totalCount: integer("total_count").notNull().default(0),
  acceptedCount: integer("accepted_count").notNull().default(0),
  repairedCount: integer("repaired_count").notNull().default(0),
  scrapCount: integer("scrap_count").notNull().default(0),
  rejectedCount: integer("rejected_count").notNull().default(0),
  cycleSeconds: real("cycle_seconds").notNull().default(0),
  materialKg: real("material_kg").notNull().default(0),
  startTime: text("start_time").notNull().default(""),
  endTime: text("end_time").notNull().default(""),
  result: text("result").notNull().default(""),
  inspectionDetails: text("inspection_details").notNull().default("[]"),
  operatorPersonnelId: text("operator_personnel_id").notNull().default(""),
  operatorNameSnapshot: text("operator_name_snapshot").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_workflow_records_plan_type").on(table.planId, table.formType, table.createdAt),
]);

export const productionWasteRows = sqliteTable("production_waste_rows", {
  id: text("id").primaryKey(),
  workflowRecordId: text("workflow_record_id").notNull().references(() => workflowRecords.id, { onDelete: "restrict" }),
  sortOrder: integer("sort_order").notNull(),
  itemName: text("item_name").notNull(),
  quantity: integer("quantity").notNull(),
  reason: text("reason").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_production_waste_workflow_order").on(table.workflowRecordId, table.sortOrder, table.createdAt),
]);

export const productionInProcessInspections = sqliteTable("production_in_process_inspections", {
  id: text("id").primaryKey(),
  workflowRecordId: text("workflow_record_id").notNull().references(() => workflowRecords.id, { onDelete: "restrict" }),
  sortOrder: integer("sort_order").notNull(),
  productNameSnapshot: text("product_name_snapshot").notNull(),
  productFamilySnapshot: text("product_family_snapshot").notNull(),
  operatorPersonnelId: text("operator_personnel_id").notNull().references(() => personnel.id, { onDelete: "restrict" }),
  operatorNameSnapshot: text("operator_name_snapshot").notNull(),
  inspectionTime: text("inspection_time").notNull(),
  cumulativeTotalCount: integer("cumulative_total_count").notNull(),
  sampleCount: integer("sample_count").notNull(),
  healthyCount: integer("healthy_count").notNull(),
  rejectedCount: integer("rejected_count").notNull(),
  result: text("result").notNull(),
  notes: text("notes").notNull().default(""),
  criteriaTemplateId: text("criteria_template_id").notNull().default(""),
  criteriaTemplateNameSnapshot: text("criteria_template_name_snapshot").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_production_inspection_workflow_order").on(table.workflowRecordId, table.sortOrder, table.inspectionTime, table.createdAt),
]);

export const productionInspectionParameterResults = sqliteTable("production_inspection_parameter_results", {
  id: text("id").primaryKey(),
  inspectionId: text("inspection_id").notNull().references(() => productionInProcessInspections.id, { onDelete: "restrict" }),
  sortOrder: integer("sort_order").notNull(),
  criteriaTemplateId: text("criteria_template_id").notNull(),
  criterionId: text("criterion_id").notNull(),
  criterionSnapshot: text("criterion_snapshot").notNull(),
  specificationSnapshot: text("specification_snapshot").notNull().default(""),
  resultValue: text("result_value").notNull().default(""),
  status: text("status").notNull(),
  notes: text("notes").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_production_parameter_inspection_order").on(table.inspectionId, table.sortOrder, table.createdAt),
]);

export const workflowModuleOutputs = sqliteTable("workflow_module_outputs", {
  workflowRecordId: text("workflow_record_id").primaryKey().references(() => workflowRecords.id, { onDelete: "restrict" }),
  moduleRecordId: text("module_record_id").notNull().references(() => moduleRecords.id, { onDelete: "restrict" }),
  quantity: integer("quantity").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [index("idx_workflow_module_outputs_module").on(table.moduleRecordId)]);

export const assemblyConsumptions = sqliteTable("assembly_consumptions", {
  id: text("id").primaryKey(),
  workflowRecordId: text("workflow_record_id").notNull(),
  productionOrderId: text("production_order_id").notNull(),
  cleanroomRequestId: text("cleanroom_request_id").notNull(),
  requestLineId: text("request_line_id").notNull(),
  itemName: text("item_name").notNull(),
  unit: text("unit").notNull(),
  quantity: real("quantity").notNull(),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_assembly_consumptions_request_line").on(table.cleanroomRequestId, table.requestLineId),
  index("idx_assembly_consumptions_workflow").on(table.workflowRecordId),
]);

export const packagingBatches = sqliteTable("packaging_batches", {
  id: text("id").primaryKey(),
  batchNo: text("batch_no").notNull().unique(),
  sourceReleaseId: text("source_release_id").notNull(),
  sourceWorkflowRecordId: text("source_workflow_record_id").notNull(),
  sourceInventoryItemId: text("source_inventory_item_id").notNull(),
  productName: text("product_name").notNull(),
  bomRevisionId: text("bom_revision_id").notNull(),
  bomRevisionNo: integer("bom_revision_no").notNull(),
  sourceLot: text("source_lot").notNull(),
  finalLot: text("final_lot").notNull(),
  packedQty: integer("packed_qty").notNull(),
  scrapQty: integer("scrap_qty").notNull().default(0),
  returnedToAssemblyQty: integer("returned_to_assembly_qty").notNull().default(0),
  packagingDate: text("packaging_date").notNull(),
  packagingCounter: text("packaging_counter").notNull().default(""),
  deliveredQty: integer("delivered_qty").notNull().default(0),
  boxConsumedQty: integer("box_consumed_qty").notNull().default(0),
  boxScrapQty: integer("box_scrap_qty").notNull().default(0),
  cartonConsumedQty: integer("carton_consumed_qty").notNull().default(0),
  cartonScrapQty: integer("carton_scrap_qty").notNull().default(0),
  discrepancyQty: integer("discrepancy_qty").notNull().default(0),
  status: text("status").notNull().default("pending_final_qc"),
  notes: text("notes").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_packaging_batches_source_created").on(table.sourceReleaseId, table.createdAt),
  index("idx_packaging_batches_status_created").on(table.status, table.createdAt),
]);

export const packagingReceipts = sqliteTable("packaging_receipts", {
  sourceReleaseId: text("source_release_id").primaryKey(),
  declaredQty: integer("declared_qty").notNull(),
  receivedQty: integer("received_qty").notNull(),
  discrepancyReason: text("discrepancy_reason").notNull().default(""),
  receivedByUserId: text("received_by_user_id").notNull(),
  receivedByName: text("received_by_name").notNull(),
  receivedAt: text("received_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const packagingConsumptions = sqliteTable("packaging_consumptions", {
  id: text("id").primaryKey(),
  packagingBatchId: text("packaging_batch_id").notNull(),
  bomLineId: text("bom_line_id").notNull(),
  inventoryItemId: text("inventory_item_id").notNull(),
  itemName: text("item_name").notNull(),
  lotNumber: text("lot_number").notNull().default(""),
  unit: text("unit").notNull(),
  quantity: real("quantity").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_packaging_consumptions_batch").on(table.packagingBatchId),
]);

export const readyPackagingEvidence = sqliteTable("ready_packaging_evidence", {
  packagingBatchId: text("packaging_batch_id").primaryKey().notNull(),
  productCode: text("product_code").notNull(),
  ruleVersion: text("rule_version").notNull(),
  width15Count: integer("width15_count").notNull().default(0),
  width20Count: integer("width20_count").notNull().default(0),
  authenticityLabelCount: integer("authenticity_label_count").notNull(),
  snapshotJson: text("snapshot_json").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const sterileDispatches = sqliteTable("sterile_dispatches", {
  id: text("id").primaryKey(),
  dispatchNo: text("dispatch_no").notNull().unique(),
  warehouseId: text("warehouse_id").notNull(),
  inventoryItemId: text("inventory_item_id").notNull(),
  itemName: text("item_name").notNull(),
  unit: text("unit").notNull().default("عدد"),
  quantity: real("quantity").notNull(),
  lotNumber: text("lot_number").notNull(),
  dispatchDate: text("dispatch_date").notNull(),
  dispatchTime: text("dispatch_time").notNull().default(""),
  destinationName: text("destination_name").notNull(),
  waybillNo: text("waybill_no").notNull().default(""),
  recipientName: text("recipient_name").notNull(),
  driverName: text("driver_name").notNull().default(""),
  vehiclePlate: text("vehicle_plate").notNull().default(""),
  notes: text("notes").notNull().default(""),
  status: text("status").notNull().default("dispatched_open"),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_sterile_dispatches_date_created").on(table.dispatchDate, table.createdAt),
  index("idx_sterile_dispatches_item_lot").on(table.inventoryItemId, table.lotNumber),
]);

export const sterileDispatchDocuments = sqliteTable("sterile_dispatch_documents", {
  id:text("id").primaryKey(),
  dispatchId:text("dispatch_id").notNull().references(()=>sterileDispatches.id),
  documentType:text("document_type").notNull(),
  fileKey:text("file_key").notNull().unique(),
  fileName:text("file_name").notNull(),
  contentType:text("content_type").notNull(),
  sizeBytes:integer("size_bytes").notNull(),
  createdByUserId:text("created_by_user_id").notNull(),
  createdByName:text("created_by_name").notNull(),
  createdAt:text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
},table=>[index("idx_sterile_documents_dispatch").on(table.dispatchId,table.createdAt)]);

export const sterileDispatchEvents = sqliteTable("sterile_dispatch_events", {
  id:text("id").primaryKey(),
  dispatchId:text("dispatch_id").notNull().references(()=>sterileDispatches.id),
  eventType:text("event_type").notNull(),
  detailsJson:text("details_json").notNull().default("{}"),
  createdByUserId:text("created_by_user_id").notNull(),
  createdByName:text("created_by_name").notNull(),
  createdAt:text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
},table=>[index("idx_sterile_events_dispatch").on(table.dispatchId,table.createdAt)]);

export const warehouses = sqliteTable("warehouses", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  warehouseType: text("warehouse_type").notNull().default("general"),
  keeperUserId: text("keeper_user_id").notNull().default(""),
  keeperName: text("keeper_name").notNull().default(""),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdByUserId: text("created_by_user_id").notNull().default("system"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const productionOrders = sqliteTable("production_orders", {
  id: text("id").primaryKey(),
  orderCode: text("order_code").notNull().unique(),
  planId: text("plan_id").notNull(),
  planCode: text("plan_code").notNull(),
  productName: text("product_name").notNull(),
  bomRevisionId: text("bom_revision_id").notNull(),
  bomRevisionNo: integer("bom_revision_no").notNull(),
  workDate: text("work_date").notNull(),
  lotNumber: text("lot_number").notNull().default(""),
  targetCount: integer("target_count").notNull(),
  responsibleName: text("responsible_name").notNull(),
  status: text("status").notNull().default("released"),
  notes: text("notes").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_production_orders_plan_date").on(table.planId, table.workDate, table.createdAt),
]);

export const cleanroomMaterialRequests = sqliteTable("cleanroom_material_requests", {
  id: text("id").primaryKey(),
  requestNo: text("request_no").notNull().unique(),
  productionOrderId: text("production_order_id").notNull(),
  orderCode: text("order_code").notNull(),
  productName: text("product_name").notNull(),
  bomRevisionId: text("bom_revision_id").notNull(),
  bomRevisionNo: integer("bom_revision_no").notNull(),
  cleanroomWarehouseId: text("cleanroom_warehouse_id").notNull(),
  status: text("status").notNull().default("requested"),
  neededDate: text("needed_date").notNull(),
  notes: text("notes").notNull().default(""),
  requestedByUserId: text("requested_by_user_id").notNull(),
  requestedByName: text("requested_by_name").notNull(),
  completedByUserId: text("completed_by_user_id").notNull().default(""),
  completedByName: text("completed_by_name").notNull().default(""),
  completedAt: text("completed_at").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_cleanroom_requests_status_created").on(table.status, table.createdAt),
  index("idx_cleanroom_requests_order").on(table.productionOrderId),
]);

export const cleanroomMaterialRequestLines = sqliteTable("cleanroom_material_request_lines", {
  id: text("id").primaryKey(),
  requestId: text("request_id").notNull(),
  bomLineId: text("bom_line_id").notNull(),
  section: text("section").notNull().default(""),
  itemName: text("item_name").notNull(),
  itemCode: text("item_code").notNull().default(""),
  unit: text("unit").notNull(),
  perProductQty: real("per_product_qty").notNull().default(0),
  requestedQty: real("requested_qty").notNull(),
  deliveredQty: real("delivered_qty").notNull().default(0),
  inventoryItemId: text("inventory_item_id").notNull().default(""),
  lotNumber: text("lot_number").notNull().default(""),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_cleanroom_request_lines_request").on(table.requestId),
]);

export const cleanroomMaterialRequestHistory = sqliteTable("cleanroom_material_request_history", {
  id: text("id").primaryKey(),
  requestId: text("request_id").notNull(),
  action: text("action").notNull(),
  detail: text("detail").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_cleanroom_request_history_request").on(table.requestId, table.createdAt),
]);

export const inventoryItems = sqliteTable("inventory_items", {
  id: text("id").primaryKey(),
  warehouseId: text("warehouse_id").notNull(),
  catalogItemId: text("catalog_item_id").notNull().default(""),
  itemName: text("item_name").notNull(),
  barcode: text("barcode").notNull().default(""),
  itemCategory: text("item_category").notNull().default(""),
  unit: text("unit").notNull().default("عدد"),
  supplier: text("supplier").notNull().default(""),
  lotNumber: text("lot_number").notNull().default(""),
  currentQty: real("current_qty").notNull().default(0),
  minQty: real("min_qty").notNull().default(0),
  reorderQty: real("reorder_qty").notNull().default(0),
  lastMovementAt: text("last_movement_at").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_inventory_items_warehouse_lot").on(table.warehouseId, table.itemName, table.lotNumber),
  index("idx_inventory_items_catalog_warehouse").on(table.catalogItemId, table.warehouseId),
]);

export const inventoryCatalog = sqliteTable("inventory_catalog", {
  id: text("id").primaryKey(),
  code: text("code").notNull().default(""),
  name: text("name").notNull().unique(),
  category: text("category").notNull().default(""),
  baseUnit: text("base_unit").notNull().default("عدد"),
  barcode: text("barcode").notNull().default(""),
  description: text("description").notNull().default(""),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdByUserId: text("created_by_user_id").notNull().default("system"),
  createdByName: text("created_by_name").notNull().default("سیستم"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("idx_inventory_catalog_code").on(table.code),
  index("idx_inventory_catalog_active_name").on(table.isActive, table.name),
]);

export const warehouseCatalogAssignments = sqliteTable("warehouse_catalog_assignments", {
  warehouseId: text("warehouse_id").notNull().references(() => warehouses.id),
  catalogItemId: text("catalog_item_id").notNull().references(() => inventoryCatalog.id),
}, (table) => [primaryKey({ columns: [table.warehouseId, table.catalogItemId] })]);

export const warehouseStockLocations = sqliteTable("warehouse_stock_locations", {
  warehouseId: text("warehouse_id").notNull().references(() => warehouses.id, { onDelete: "cascade" }),
  catalogItemId: text("catalog_item_id").notNull().references(() => inventoryCatalog.id, { onDelete: "cascade" }),
  location: text("location").notNull(),
}, (table) => [
  primaryKey({ columns: [table.warehouseId, table.catalogItemId] }),
  check("warehouse_stock_location_length", sql`length(trim(${table.location})) BETWEEN 1 AND 80`),
]);

export const stockReservations = sqliteTable("stock_reservations", {
  id: text("id").primaryKey(),
  warehouseId: text("warehouse_id").notNull(),
  catalogItemId: text("catalog_item_id").notNull().default(""),
  itemName: text("item_name").notNull(),
  sourceType: text("source_type").notNull(),
  sourceId: text("source_id").notNull(),
  sourceLineId: text("source_line_id").notNull(),
  quantity: real("quantity").notNull(),
  fulfilledQty: real("fulfilled_qty").notNull().default(0),
  status: text("status").notNull().default("active"),
  neededDate: text("needed_date").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_stock_reservations_item_status").on(table.warehouseId, table.itemName, table.status),
  uniqueIndex("idx_stock_reservations_source_line").on(table.sourceType, table.sourceLineId),
]);

export const inventoryMovements = sqliteTable("inventory_movements", {
  id: text("id").primaryKey(),
  movementType: text("movement_type").notNull(),
  warehouseId: text("warehouse_id").notNull(),
  itemId: text("item_id").notNull().default(""),
  itemName: text("item_name").notNull(),
  unit: text("unit").notNull(),
  quantity: real("quantity").notNull(),
  supplier: text("supplier").notNull().default(""),
  lotNumber: text("lot_number").notNull().default(""),
  movementDate: text("movement_date").notNull(),
  requesterUserId: text("requester_user_id").notNull().default(""),
  requesterName: text("requester_name").notNull().default(""),
  delivererUserId: text("deliverer_user_id").notNull().default(""),
  delivererName: text("deliverer_name").notNull().default(""),
  keeperUserId: text("keeper_user_id").notNull().default(""),
  keeperName: text("keeper_name").notNull().default(""),
  referenceNo: text("reference_no").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  invoiceNo: text("invoice_no").notNull().default(""),
}, (table) => [
  index("idx_inventory_movements_warehouse_created").on(table.warehouseId, table.createdAt),
]);

export const purchaseRequests = sqliteTable("purchase_requests", {
  id: text("id").primaryKey(),
  requestNo: text("request_no").notNull().unique(),
  status: text("status").notNull().default("pending"),
  subject: text("subject").notNull(),
  warehouseId: text("warehouse_id").notNull().default(""),
  supplierName: text("supplier_name").notNull().default(""),
  priority: text("priority").notNull().default("normal"),
  items: text("items").notNull().default("[]"),
  notes: text("notes").notNull().default(""),
  approvalComment: text("approval_comment").notNull().default(""),
  attachmentUrl: text("attachment_url").notNull().default(""),
  requestedByUserId: text("requested_by_user_id").notNull(),
  requestedByName: text("requested_by_name").notNull(),
  approvedByUserId: text("approved_by_user_id").notNull().default(""),
  approvedByName: text("approved_by_name").notNull().default(""),
  approvedAt: text("approved_at").notNull().default(""),
  buyerUserId: text("buyer_user_id").notNull().default(""),
  buyerName: text("buyer_name").notNull().default(""),
  purchasedAt: text("purchased_at").notNull().default(""),
  receivedAt: text("received_at").notNull().default(""),
  receiptTrackingVersion: integer('receipt_tracking_version').notNull().default(0),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_purchase_requests_status_created").on(table.status, table.createdAt),
  check('purchase_receipt_tracking_version',sql`${table.receiptTrackingVersion} IN (0,1)`),
]);

export const purchaseReceipts=sqliteTable('purchase_receipts',{
  id:text('id').primaryKey().notNull(),requestId:text('request_id').notNull().references(()=>purchaseRequests.id),
  receiptNo:text('receipt_no').notNull().unique(),operationKey:text('operation_key').notNull(),
  receivedByUserId:text('received_by_user_id').notNull(),receivedByName:text('received_by_name').notNull(),
  receivedAt:text('received_at').notNull().default(sql`CURRENT_TIMESTAMP`),movementDate:text('movement_date').notNull(),
  invoiceNo:text('invoice_no').notNull().default(''),
},table=>[uniqueIndex('purchase_receipts_operation').on(table.receivedByUserId,table.operationKey),index('purchase_receipts_request').on(table.requestId,table.receivedAt,table.id)]);

export const purchaseReceiptLines=sqliteTable('purchase_receipt_lines',{
  id:text('id').primaryKey().notNull(),receiptId:text('receipt_id').notNull().references(()=>purchaseReceipts.id),requestId:text('request_id').notNull().references(()=>purchaseRequests.id),
  requestLineId:text('request_line_id').notNull(),catalogItemId:text('catalog_item_id').notNull().default(''),itemCode:text('item_code').notNull().default(''),itemName:text('item_name').notNull(),
  unit:text('unit').notNull(),warehouseId:text('warehouse_id').notNull(),supplierName:text('supplier_name').notNull().default(''),lotNumber:text('lot_number').notNull().default(''),
  quantity:real('quantity').notNull(),quantityText:text('quantity_text').notNull(),overageQuantityText:text('overage_quantity_text').notNull().default('0'),inventoryItemId:text('inventory_item_id').notNull().references(()=>inventoryItems.id),movementId:text('movement_id').notNull().unique().references(()=>inventoryMovements.id),
},table=>[uniqueIndex('purchase_receipt_lines_original').on(table.receiptId,table.requestLineId),index('purchase_receipt_lines_request').on(table.requestId,table.requestLineId),check('purchase_receipt_quantity',sql`${table.quantity}>0 AND ${table.quantity}<=9007199254740991`)]);

export const purchaseRequestHistory = sqliteTable("purchase_request_history", {
  id: text("id").primaryKey(),
  purchaseRequestId: text("purchase_request_id").notNull(),
  requestNo: text("request_no").notNull(),
  action: text("action").notNull(),
  comment: text("comment").notNull().default(""),
  beforeData: text("before_data").notNull().default("{}"),
  afterData: text("after_data").notNull().default("{}"),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_purchase_history_request_created").on(table.purchaseRequestId, table.createdAt),
]);

export const warehouseTransfers = sqliteTable("warehouse_transfers", {
  id: text("id").primaryKey(),
  transferNo: text("transfer_no").notNull().unique(),
  status: text("status").notNull().default("requested"),
  sourceWarehouseId: text("source_warehouse_id").notNull(),
  targetWarehouseId: text("target_warehouse_id").notNull(),
  itemId: text("item_id").notNull(),
  rawPartsCatalogId: text("raw_parts_catalog_id").references(() => inventoryCatalog.id, { onDelete: "restrict" }),
  itemName: text("item_name").notNull(),
  unit: text("unit").notNull(),
  quantity: real("quantity").notNull(),
  lotNumber: text("lot_number").notNull().default(""),
  supplier: text("supplier").notNull().default(""),
  notes: text("notes").notNull().default(""),
  requestedByUserId: text("requested_by_user_id").notNull(),
  requestedByName: text("requested_by_name").notNull(),
  dispatchedByUserId: text("dispatched_by_user_id").notNull().default(""),
  dispatchedByName: text("dispatched_by_name").notNull().default(""),
  receivedByUserId: text("received_by_user_id").notNull().default(""),
  receivedByName: text("received_by_name").notNull().default(""),
  requestedAt: text("requested_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  dispatchedAt: text("dispatched_at").notNull().default(""),
  receivedAt: text("received_at").notNull().default(""),
  qcStatus: text("qc_status").notNull().default("not_required"),
  qcByUserId: text("qc_by_user_id").notNull().default(""),
  qcByName: text("qc_by_name").notNull().default(""),
  qcComment: text("qc_comment").notNull().default(""),
  qcAt: text("qc_at").notNull().default(""),
}, (table) => [
  index("idx_warehouse_transfers_status_created").on(table.status, table.requestedAt),
]);

export const qualityReleases = sqliteTable("quality_releases", {
  id: text("id").primaryKey(),
  releaseNo: text("release_no").notNull().unique(),
  sourceType: text("source_type").notNull(),
  sourceRecordId: text("source_record_id").notNull(),
  targetWarehouseId: text("target_warehouse_id").notNull(),
  itemName: text("item_name").notNull(),
  unit: text("unit").notNull().default("عدد"),
  quantity: real("quantity").notNull(),
  lotNumber: text("lot_number").notNull().default(""),
  status: text("status").notNull().default("pending_qc"),
  qcStatus: text("qc_status").notNull().default(""),
  qcByUserId: text("qc_by_user_id").notNull().default(""),
  qcByName: text("qc_by_name").notNull().default(""),
  qcComment: text("qc_comment").notNull().default(""),
  qcAt: text("qc_at").notNull().default(""),
  receivedByUserId: text("received_by_user_id").notNull().default(""),
  receivedByName: text("received_by_name").notNull().default(""),
  receivedAt: text("received_at").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_quality_releases_status_created").on(table.status, table.createdAt),
]);

export const injectionOutputReceipts = sqliteTable('injection_output_receipts',{
 workflowRecordId:text('workflow_record_id').primaryKey().notNull().references(()=>workflowRecords.id),
 warehouseId:text('warehouse_id').notNull().references(()=>warehouses.id),
 catalogItemId:text('catalog_item_id').notNull().references(()=>inventoryCatalog.id),
 inventoryItemId:text('inventory_item_id').notNull().unique().references(()=>inventoryItems.id),
 quantity:integer('quantity').notNull(),createdMovementId:text('created_movement_id').unique().references(()=>inventoryMovements.id),
 createdByUserId:text('created_by_user_id').notNull(),createdByName:text('created_by_name').notNull(),
 createdAt:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
},table=>[check('injection_output_quantity',sql`${table.quantity}>=0 AND ${table.quantity}<=9007199254740991`),check('injection_output_integer',sql`typeof(${table.quantity})='integer'`)]);
export const injectionOutputHandoffs = sqliteTable('injection_output_handoffs',{
 workflowRecordId:text('workflow_record_id').primaryKey().notNull().references(()=>injectionOutputReceipts.workflowRecordId),
 releaseId:text('release_id').notNull().unique().references(()=>qualityReleases.id),
 transferId:text('transfer_id').unique().references(()=>warehouseTransfers.id),
 sourceMovementId:text('source_movement_id').unique().references(()=>inventoryMovements.id),
 scrapMovementId:text('scrap_movement_id').unique().references(()=>inventoryMovements.id),
 receivedQuantity:integer('received_quantity').notNull(),scrapQuantity:integer('scrap_quantity').notNull(),
 actorId:text('actor_id').notNull(),actorName:text('actor_name').notNull(),createdAt:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
},table=>[check('injection_handoff_received_quantity',sql`${table.receivedQuantity}>=0 AND ${table.receivedQuantity}<=9007199254740991`),check('injection_handoff_scrap_quantity',sql`${table.scrapQuantity}>=0 AND ${table.scrapQuantity}<=9007199254740991`),check('injection_handoff_nonempty',sql`${table.receivedQuantity}+${table.scrapQuantity}>0`),check('injection_handoff_integer',sql`typeof(${table.receivedQuantity})='integer' AND typeof(${table.scrapQuantity})='integer'`),check('injection_handoff_transfer_lineage',sql`(${table.receivedQuantity}=0 AND ${table.transferId} IS NULL AND ${table.sourceMovementId} IS NULL) OR (${table.receivedQuantity}>0 AND ${table.transferId} IS NOT NULL AND ${table.sourceMovementId} IS NOT NULL)`),check('injection_handoff_scrap_lineage',sql`(${table.scrapQuantity}=0 AND ${table.scrapMovementId} IS NULL) OR (${table.scrapQuantity}>0 AND ${table.scrapMovementId} IS NOT NULL)`)]);

export const injectionReceiptVariances = sqliteTable('injection_receipt_variances',{
  releaseId:text('release_id').primaryKey().notNull().references(()=>injectionOutputHandoffs.releaseId),
  closedBy:text('closed_by'), closedByName:text('closed_by_name'), closedAt:text('closed_at'), resolution:text('resolution'),
  expectedQuantity:integer('expected_quantity').notNull(),
  countedQuantity:integer('counted_quantity').notNull(),
  reason:text('reason').notNull(),
  status:text('status').notNull().default('open'),
  actorId:text('actor_id').notNull(),
  actorName:text('actor_name').notNull(),
  createdAt:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const qcTemplates = sqliteTable("qc_templates", {
  catalogItemId: text("catalog_item_id").notNull().default(""),
  layoutJson: text("layout_json").notNull().default("{}"),
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  stage: text("stage").notNull(),
  productPattern: text("product_pattern").notNull().default("*"),
  modulePattern: text("module_pattern").notNull().default("*"),
  sourceType: text("source_type").notNull().default(""),
  governanceStatus: text("governance_status").notNull().default("Candidate"),
  erpReady: integer("erp_ready", { mode: "boolean" }).notNull().default(false),
  productId: text("product_id").notNull().default(""),
  productFamily: text("product_family").notNull().default(""),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdByUserId: text("created_by_user_id").notNull().default("system"),
  createdByName: text("created_by_name").notNull().default("سیستم"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_qc_templates_stage_active").on(table.stage, table.isActive),
  index("idx_qc_templates_official_product").on(
    table.stage,
    table.governanceStatus,
    table.erpReady,
    table.productId,
    table.productFamily,
    table.isActive,
  ),
]);

export const qcTemplateItems = sqliteTable("qc_template_items", {
  id: text("id").primaryKey(),
  templateId: text("template_id").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  category: text("category").notNull().default(""),
  criterion: text("criterion").notNull(),
  specification: text("specification").notNull().default(""),
  resultType: text("result_type").notNull().default("pass_fail"),
  optionsJson: text("options_json").notNull().default("[]"),
  minValue: real("min_value"),
  maxValue: real("max_value"),
  unit: text("unit").notNull().default(""),
  methodTool: text("method_tool").notNull().default(""),
  checkFrequency: text("check_frequency").notNull().default(""),
  isRequired: integer("is_required", { mode: "boolean" }).notNull().default(true),
}, (table) => [
  index("idx_qc_template_items_template_sort").on(table.templateId, table.sortOrder),
]);

export const qcSourceCatalogLinks = sqliteTable("qc_source_catalog_links", {
  sourceKey: text("source_key").primaryKey(),
  catalogItemId: text("catalog_item_id").notNull(),
  linkedByUserId: text("linked_by_user_id").notNull(),
  linkedByName: text("linked_by_name").notNull(),
  linkedAt: text("linked_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const qcInspections = sqliteTable("qc_inspections", {
  inventoryItemId: text("inventory_item_id").notNull().default(""),
  sourceMold: text("source_mold").notNull().default(""),
  repairQty: integer("repair_qty").notNull().default(0),
  repairCorrectedQty: integer("repair_corrected_qty").notNull().default(0),
  scrapDetails: text("scrap_details").notNull().default("[]"),
  partName: text("part_name").notNull().default(""),
  traceReference: text("trace_reference").notNull().default(""),
  id: text("id").primaryKey(),
  inspectionNo: text("inspection_no").notNull().unique(),
  templateId: text("template_id").notNull(),
  templateName: text("template_name").notNull(),
  stage: text("stage").notNull(),
  sourceReleaseId: text("source_release_id").notNull().default(""),
  productName: text("product_name").notNull(),
  lotNumber: text("lot_number").notNull().default(""),
  invoiceNo: text("invoice_no").notNull().default(""),
  supplierName: text("supplier_name").notNull().default(""),
  moduleName: text("module_name").notNull().default(""),
  sourceMachine: text("source_machine").notNull().default(""),
  sourceMaterial: text("source_material").notNull().default(""),
  sourceOperatorPersonnelId: text("source_operator_personnel_id").notNull().default(""),
  sourceOperator: text("source_operator").notNull().default(""),
  stopFormNo: text("stop_form_no").notNull().default(""),
  stopEventsJson: text("stop_events_json").notNull().default("[]"),
  productionDate: text("production_date").notNull().default(""),
  batchCounter: text("batch_counter").notNull().default(""),
  inspectionTime: text("inspection_time").notNull().default(""),
  receivedQty: real("received_qty").notNull().default(0),
  sampleSize: integer("sample_size").notNull().default(0),
  acceptedQty: real("accepted_qty").notNull().default(0),
  rejectedQty: real("rejected_qty").notNull().default(0),
  result: text("result").notNull(),
  finalizedRelease: integer("finalized_release", { mode: "boolean" }).notNull().default(false),
  notes: text("notes").notNull().default(""),
  inspectedByUserId: text("inspected_by_user_id").notNull(),
  inspectedByName: text("inspected_by_name").notNull(),
  inspectedAt: text("inspected_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_qc_inspections_release_created").on(table.sourceReleaseId, table.inspectedAt),
  index("idx_qc_inspections_lot_created").on(table.lotNumber, table.inspectedAt),
]);

export const qcInspectionResults = sqliteTable("qc_inspection_results", {
  visitNo: integer("visit_no"),
  id: text("id").primaryKey(),
  inspectionId: text("inspection_id").notNull(),
  templateItemId: text("template_item_id").notNull(),
  criterion: text("criterion").notNull(),
  specification: text("specification").notNull().default(""),
  resultValue: text("result_value").notNull().default(""),
  status: text("status").notNull(),
  notes: text("notes").notNull().default(""),
}, (table) => [
  index("idx_qc_inspection_results_inspection").on(table.inspectionId),
]);

export const qualityNonconformities = sqliteTable("quality_nonconformities", {
  id: text("id").primaryKey(),
  ncrNo: text("ncr_no").notNull().unique(),
  inspectionId: text("inspection_id").notNull(),
  sourceReleaseId: text("source_release_id").notNull(),
  productName: text("product_name").notNull(),
  lotNumber: text("lot_number").notNull().default(""),
  sourceType: text("source_type").notNull().default(""),
  unit: text("unit").notNull().default("عدد"),
  rejectedQty: real("rejected_qty").notNull().default(0),
  status: text("status").notNull().default("awaiting_disposition"),
  disposition: text("disposition").notNull().default(""),
  reason: text("reason").notNull().default(""),
  assignedToUserId: text("assigned_to_user_id").notNull().default(""),
  assignedToName: text("assigned_to_name").notNull().default(""),
  dueDate: text("due_date").notNull().default(""),
  dispositionNotes: text("disposition_notes").notNull().default(""),
  followupReleaseId: text("followup_release_id").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  closedByName: text("closed_by_name").notNull().default(""),
  closedAt: text("closed_at").notNull().default(""),
}, (table) => [
  index("idx_quality_ncr_status_created").on(table.status, table.createdAt),
  index("idx_quality_ncr_release").on(table.sourceReleaseId),
  index("idx_quality_ncr_followup_release").on(table.followupReleaseId),
]);

export const qualityNonconformityHistory = sqliteTable("quality_nonconformity_history", {
  id: text("id").primaryKey(),
  ncrId: text("ncr_id").notNull(),
  action: text("action").notNull(),
  detail: text("detail").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_quality_ncr_history_ncr_created").on(table.ncrId, table.createdAt),
]);

export const monthlyClosings = sqliteTable("monthly_closings", {
  id: text("id").primaryKey(),
  closeNo: text("close_no").notNull().unique(),
  planMonth: text("plan_month").notNull().unique(),
  status: text("status").notNull().default("closed"),
  snapshotJson: text("snapshot_json").notNull().default("{}"),
  notes: text("notes").notNull().default(""),
  varianceNotes: text("variance_notes").notNull().default(""),
  closedByUserId: text("closed_by_user_id").notNull(),
  closedByName: text("closed_by_name").notNull(),
  closedAt: text("closed_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  reopenedByName: text("reopened_by_name").notNull().default(""),
  reopenedAt: text("reopened_at").notNull().default(""),
  reopenReason: text("reopen_reason").notNull().default(""),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_monthly_closings_status_month").on(table.status, table.planMonth),
]);

export const monthlyClosingHistory = sqliteTable("monthly_closing_history", {
  id: text("id").primaryKey(),
  closingId: text("closing_id").notNull(),
  action: text("action").notNull(),
  detail: text("detail").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_monthly_closing_history_closing").on(table.closingId, table.createdAt),
]);

export const inventoryCounts = sqliteTable("inventory_counts", {
  id: text("id").primaryKey(),
  countNo: text("count_no").notNull().unique(),
  warehouseId: text("warehouse_id").notNull(),
  warehouseName: text("warehouse_name").notNull(),
  countDate: text("count_date").notNull(),
  status: text("status").notNull().default("draft"),
  notes: text("notes").notNull().default(""),
  approvalComment: text("approval_comment").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  submittedByName: text("submitted_by_name").notNull().default(""),
  submittedAt: text("submitted_at").notNull().default(""),
  approvedByName: text("approved_by_name").notNull().default(""),
  approvedAt: text("approved_at").notNull().default(""),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_inventory_counts_warehouse_status").on(table.warehouseId, table.status, table.countDate),
]);

export const inventoryCountLines = sqliteTable("inventory_count_lines", {
  id: text("id").primaryKey(),
  countId: text("count_id").notNull(),
  inventoryItemId: text("inventory_item_id").notNull(),
  itemName: text("item_name").notNull(),
  barcode: text("barcode").notNull().default(""),
  lotNumber: text("lot_number").notNull().default(""),
  unit: text("unit").notNull(),
  systemQty: real("system_qty").notNull().default(0),
  actualQty: real("actual_qty"),
  varianceQty: real("variance_qty").notNull().default(0),
  notes: text("notes").notNull().default(""),
  countedByUserId: text("counted_by_user_id").notNull().default(""),
  countedByName: text("counted_by_name").notNull().default(""),
  countedAt: text("counted_at").notNull().default(""),
}, (table) => [
  index("idx_inventory_count_lines_count").on(table.countId, table.itemName),
]);

export const inventoryCountHistory = sqliteTable("inventory_count_history", {
  id: text("id").primaryKey(),
  countId: text("count_id").notNull(),
  action: text("action").notNull(),
  detail: text("detail").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_inventory_count_history_count").on(table.countId, table.createdAt),
]);

export const userNotifications = sqliteTable("user_notifications", {
  id: text("id").primaryKey(),
  dedupeKey: text("dedupe_key").notNull().unique(),
  userId: text("user_id").notNull(),
  title: text("title").notNull(),
  detail: text("detail").notNull().default(""),
  targetView: text("target_view").notNull().default("dashboard"),
  isRead: integer("is_read", { mode: "boolean" }).notNull().default(false),
  readAt: text("read_at").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_user_notifications_user_created").on(table.userId, table.createdAt),
]);

export const warehouseUserAccess = sqliteTable("warehouse_user_access", {
  id: text("id").primaryKey(),
  warehouseId: text("warehouse_id").notNull(),
  userId: text("user_id").notNull(),
  canView: integer("can_view", { mode: "boolean" }).notNull().default(true),
  canRecord: integer("can_record", { mode: "boolean" }).notNull().default(false),
  canEdit: integer("can_edit", { mode: "boolean" }).notNull().default(false),
  canApprove: integer("can_approve", { mode: "boolean" }).notNull().default(false),
  updatedByUserId: text("updated_by_user_id").notNull().default("system"),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_warehouse_user_access_warehouse_user").on(table.warehouseId, table.userId),
]);

export const products = sqliteTable("products", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  family: text("family").notNull().default("تروکار"),
  variant: text("variant").notNull().default(""),
  bomStatus: text("bom_status").notNull().default("ready"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdByUserId: text("created_by_user_id").notNull().default("system"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const masterDefinitions = sqliteTable("master_definitions", {
  id:text("id").primaryKey(),category:text("category").notNull(),code:text("code").notNull(),name:text("name").notNull(),
  sortOrder:integer("sort_order").notNull().default(0),isActive:integer("is_active").notNull().default(1),
  createdByUserId:text("created_by_user_id").notNull().default("system"),createdByName:text("created_by_name").notNull().default("سیستم"),
  createdAt:text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),updatedAt:text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, table=>[uniqueIndex("idx_master_definitions_category_code").on(table.category,table.code)]);

export const injectionChangeoverTimes = sqliteTable("injection_changeover_times", {
  machineId: text("machine_id").notNull(),
  machineDefinitionCode: text("machine_definition_code").notNull(),
  machineName: text("machine_name").notNull(),
  moldId: text("mold_id").notNull(),
  moldCode: text("mold_code").notNull(),
  moldName: text("mold_name").notNull(),
  removeMinutes: integer("remove_minutes").notNull(),
  setupMinutes: integer("setup_minutes").notNull(),
  revision: integer("revision").notNull(),
  actorUserId: text("actor_user_id").notNull(),
  actorName: text("actor_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, table => [
  primaryKey({columns: [table.machineId,table.moldId,table.revision]}),
  check("injection_changeover_remove_minutes",sql`typeof(${table.removeMinutes}) = 'integer' AND ${table.removeMinutes} >= 0`),
  check("injection_changeover_setup_minutes",sql`typeof(${table.setupMinutes}) = 'integer' AND ${table.setupMinutes} >= 0`),
  check("injection_changeover_revision",sql`typeof(${table.revision}) = 'integer' AND ${table.revision} > 0`),
]);

export const bomRevisionLocks = sqliteTable("bom_revision_locks", {
  bomRevisionId: text("bom_revision_id").primaryKey().notNull(),
  firstUsedAt: text("first_used_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const bomRevisions = sqliteTable("bom_revisions", {
  id: text("id").primaryKey(),
  productId: text("product_id").notNull(),
  revisionNo: integer("revision_no").notNull(),
  status: text("status").notNull().default("active"),
  bomName: text("bom_name").notNull().default(""),
  sourceName: text("source_name").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull().default("system"),
  createdByName: text("created_by_name").notNull().default("سیستم"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_bom_revisions_product_revision").on(table.productId, table.revisionNo),
]);

export const bomLines = sqliteTable("bom_lines", {
  id: text("id").primaryKey(),
  bomRevisionId: text("bom_revision_id").notNull(),
  section: text("section").notNull().default(""),
  itemName: text("item_name").notNull(),
  itemCode: text("item_code").notNull().default(""),
  catalogItemId: text("catalog_item_id").notNull().default(""),
  quantity: text("quantity").notNull().default(""),
  unit: text("unit").notNull().default(""),
  notes: text("notes").notNull().default(""),
}, (table) => [
  index("idx_bom_lines_revision").on(table.bomRevisionId),
]);

export const formCorrections = sqliteTable("form_corrections", {
  id: text("id").primaryKey(),
  sourceType: text("source_type").notNull(),
  sourceId: text("source_id").notNull(),
  reason: text("reason").notNull(),
  correctionData: text("correction_data").notNull().default("{}"),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_form_corrections_source").on(table.sourceType, table.sourceId, table.createdAt),
]);

export const auditEvents = sqliteTable("audit_events", {
  id: text("id").primaryKey(),
  area: text("area").notNull(),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull().default(""),
  summary: text("summary").notNull(),
  beforeData: text("before_data").notNull().default("{}"),
  afterData: text("after_data").notNull().default("{}"),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_audit_report_created_id").on(sql`${table.createdAt} DESC`, sql`${table.id} DESC`),
  index("idx_audit_report_area_created_id").on(table.area, sql`${table.createdAt} DESC`, sql`${table.id} DESC`),
  index("idx_audit_report_user_created_id").on(table.createdByName, sql`${table.createdAt} DESC`, sql`${table.id} DESC`),
  index("idx_audit_events_area_created").on(table.area, table.createdAt),
  index("idx_audit_events_entity_created").on(table.entityType, table.entityId, table.createdAt),
]);

export const injectionReturnStockOrigins = sqliteTable("injection_return_stock_origins", {
  itemId: text("item_id").primaryKey().notNull().references(() => inventoryItems.id, {onDelete:"restrict"}),
  returnAuditId: text("return_audit_id").notNull().references(() => auditEvents.id, {onDelete:"restrict"}),
}, table => [
  index("idx_injection_return_stock_origins_receipt").on(table.returnAuditId),
]);

export const maintenanceResetTokens = sqliteTable("maintenance_reset_tokens", {
  id: text("id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  requestedByUserId: text("requested_by_user_id").notNull(),
  expiresAt: text("expires_at").notNull(),
  usedAt: text("used_at").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  snapshotJson: text("snapshot_json").notNull().default(""),
});

export const conversations = sqliteTable("conversations", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  directKey: text("direct_key").notNull().default(""),
  title: text("title").notNull().default(""),
  description: text("description").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("idx_conversations_direct_key").on(table.directKey).where(sql`${table.directKey} <> ''`),
  index("idx_conversations_type_updated").on(table.type, table.updatedAt),
]);

export const conversationMembers = sqliteTable("conversation_members", {
  id: text("id").primaryKey(),
  conversationId: text("conversation_id").notNull(),
  userId: text("user_id").notNull(),
  role: text("role").notNull().default("member"),
  lastReadAt: text("last_read_at").notNull().default(""),
  lastReadMessageId: text("last_read_message_id").notNull().default(""),
  joinedAt: text("joined_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("idx_conversation_members_conversation_user").on(table.conversationId, table.userId),
  index("idx_conversation_members_user").on(table.userId, table.conversationId),
]);

export const conversationMessages = sqliteTable("conversation_messages", {
  id: text("id").primaryKey(),
  conversationId: text("conversation_id").notNull(),
  senderUserId: text("sender_user_id").notNull(),
  senderName: text("sender_name").notNull(),
  body: text("body").notNull(),
  editedAt: text("edited_at").notNull().default(""),
  deletedAt: text("deleted_at").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_conversation_messages_conversation_created").on(table.conversationId, table.createdAt),
  index("idx_conversation_messages_sender").on(table.senderUserId, table.createdAt),
]);

export const maintenanceBackupHistory = sqliteTable("maintenance_backup_history", {
  id: text("id").primaryKey(),
  action: text("action").notNull(),
  fileName: text("file_name").notNull().default(""),
  schemaVersion: integer("schema_version").notNull().default(0),
  tableCount: integer("table_count").notNull().default(0),
  recordCount: integer("record_count").notNull().default(0),
  detail: text("detail").notNull().default(""),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_maintenance_backup_history_created").on(table.createdAt),
]);

export const injectionWeeklyPlans = sqliteTable("injection_weekly_plans", {
  id: text("id").primaryKey(),
  batchId: text('batch_id').notNull().default(''),
  batchRowNo: integer('batch_row_no').notNull().default(0),
  estimatedMinutes: real('estimated_minutes').notNull().default(0),
  availableMinutes: real('available_minutes').notNull().default(0),
  weekLabel: text("week_label").notNull(),
  planId: text("plan_id").notNull().default(""),
  productName: text("product_name").notNull(),
  targetCount: integer("target_count").notNull(),
  machineCode: text("machine_code").notNull().default(""),
  replacementMoldCode: text("replacement_mold_code").notNull().default(""),
  replacementTargetCount: integer("replacement_target_count").notNull().default(0),
  replacementMaterialName: text("replacement_material_name").notNull().default(""),
  replacementColorName: text("replacement_color_name").notNull().default(""),
  moldCode: text("mold_code").notNull().default(""),
  partName: text("part_name").notNull().default(""),
  startDate: text("start_date").notNull().default(""),
  endDate: text("end_date").notNull().default(""),
  materialName: text("material_name").notNull().default(""),
  colorName: text("color_name").notNull().default(""),
  protocolNotes: text("protocol_notes").notNull().default(""),
  status: text("status").notNull().default("announced"),
  notes: text("notes").notNull().default(""),
  announcedByUserId: text("announced_by_user_id").notNull(),
  announcedByName: text("announced_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedByName: text("updated_by_name").notNull().default(""),
  updatedAt: text("updated_at").notNull().default(""),
}, (table) => [
  index("idx_injection_weekly_plans_week").on(table.weekLabel, table.createdAt),
]);

export const injectionPlanSuccessions = sqliteTable("injection_plan_successions", {
  oldProgramId: text("old_program_id").primaryKey().references(() => injectionWeeklyPlans.id),
  newProgramId: text("new_program_id").notNull().unique().references(() => injectionWeeklyPlans.id),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const injectionWorkflowProgramLinks = sqliteTable("injection_workflow_program_links", {
  workflowRecordId: text("workflow_record_id").primaryKey().references(() => workflowRecords.id),
  programRowId: text("program_row_id").notNull().references(() => injectionWeeklyPlans.id),
  createdByUserId: text("created_by_user_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, table => [index('injection_workflow_program_by_program').on(table.programRowId,table.workflowRecordId)]);

export const injectionMaterialRequests = sqliteTable("injection_material_requests", {
  id: text("id").primaryKey(),
  requestNo: text("request_no").notNull().unique(),
  requestDate: text("request_date").notNull(),
  machineCode: text("machine_code").notNull(),
  moldCode: text("mold_code").notNull().default(""),
  partName: text("part_name").notNull().default(""),
  materialItemId: text("material_item_id").notNull(),
  requestedMaterialCatalogId: text("requested_material_catalog_id").references(() => inventoryCatalog.id, { onDelete: "restrict" }),
  materialName: text("material_name").notNull(),
  materialLot: text("material_lot").notNull().default(""),
  requestedKg: real("requested_kg").notNull(),
  approvedKg: real("approved_kg").notNull().default(0),
  deliveredKg: real("delivered_kg").notNull().default(0),
  consumedKg: real("consumed_kg").notNull().default(0),
  colorType: text("color_type").notNull().default(""),
  colorName: text("color_name").notNull().default(""),
  colorCode: text("color_code").notNull().default(""),
  colorWeightKg: real("color_weight_kg").notNull().default(0),
  colorPercent: real("color_percent").notNull().default(0),
  softenerWeightGrams: real("softener_weight_grams"),
  dryingTemperature: real("drying_temperature").notNull().default(0),
  dryingDurationMinutes: integer("drying_duration_minutes").notNull().default(0),
  deliveredColorGrams: real("delivered_color_grams"),
  deliveredColorItemId: text("delivered_color_item_id").notNull().default(""),
  deliveredColorName: text("delivered_color_name").notNull().default(""),
  deliveredColorLot: text("delivered_color_lot").notNull().default(""),
  deliveryRequestKey: text("delivery_request_key").notNull().default(""),
  deliveryUserId: text("delivery_user_id").notNull().default(""),
  deliveryOriginalKg: real("delivery_original_kg"),
  status: text("status").notNull().default("requested"),
  notes: text("notes").notNull().default(""),
  requestedByUserId: text("requested_by_user_id").notNull(),
  requestedByName: text("requested_by_name").notNull(),
  approvedByName: text("approved_by_name").notNull().default(""),
  approvedAt: text("approved_at").notNull().default(""),
  deliveredByName: text("delivered_by_name").notNull().default(""),
  deliveredAt: text("delivered_at").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_injection_material_requests_status_date").on(table.status, table.requestDate),
  index("idx_injection_material_requests_material").on(table.materialItemId, table.materialLot),
  check('injection_softener_nonnegative',sql`${table.softenerWeightGrams} IS NULL OR ${table.softenerWeightGrams} >= 0`),
]);


export const injectionSoftenerDeliveries = sqliteTable('injection_softener_deliveries', {
  requestId: text('request_id').primaryKey().notNull().references(() => injectionMaterialRequests.id),
  grams: real('grams').notNull(),
  stockItemId: text('stock_item_id').references(() => inventoryItems.id),
  itemName: text('item_name').notNull().default(''),
  lotNumber: text('lot_number').notNull().default(''),
}, table => [
  check('softener_grams_nonnegative', sql`${table.grams} >= 0`),
  check('softener_stock_for_positive_weight', sql`(${table.grams} = 0 AND ${table.stockItemId} IS NULL) OR (${table.grams} > 0 AND ${table.stockItemId} IS NOT NULL)`),
]);

export const injectionMaterialAllocations = sqliteTable('injection_material_allocations',{
 id:text('id').primaryKey().notNull(),
 workflowRecordId:text('workflow_record_id').notNull().references(()=>workflowRecords.id),
 requestId:text('request_id').notNull().references(()=>injectionMaterialRequests.id),
 revisionNo:integer('revision_no').notNull(),quantityDeltaKg:real('quantity_delta_kg').notNull(),
 materialItemId:text('material_item_id').notNull(),materialLot:text('material_lot').notNull().default(''),
 createdByUserId:text('created_by_user_id').notNull(),createdByName:text('created_by_name').notNull(),
 createdAt:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
},table=>[
 uniqueIndex('idx_injection_material_allocation_revision').on(table.workflowRecordId,table.requestId,table.revisionNo),
 index('idx_injection_material_allocations_request').on(table.requestId,table.workflowRecordId),
 check('injection_material_allocation_revision_nonnegative',sql`${table.revisionNo}>=0`),
 check('injection_material_allocation_delta_nonzero',sql`${table.quantityDeltaKg}<>0`),
]);

export const purchaseCleanroomCustody=sqliteTable('purchase_cleanroom_custody',{
 receiptLineId:text('receipt_line_id').primaryKey().notNull().references(()=>purchaseReceiptLines.id),
 sourceWarehouseId:text('source_warehouse_id').notNull().references(()=>warehouses.id),
 targetWarehouseId:text('target_warehouse_id').notNull().references(()=>warehouses.id),
},table=>[check('purchase_cleanroom_distinct_warehouses',sql`${table.sourceWarehouseId}<>${table.targetWarehouseId}`)]);
export const purchaseCleanroomHandoffs=sqliteTable('purchase_cleanroom_handoffs',{
 transferId:text('transfer_id').primaryKey().notNull().references(()=>warehouseTransfers.id),
 receiptLineId:text('receipt_line_id').notNull().references(()=>purchaseCleanroomCustody.receiptLineId),
 dispatchMovementId:text('dispatch_movement_id').notNull().unique().references(()=>inventoryMovements.id),
},table=>[index('purchase_cleanroom_handoffs_line').on(table.receiptLineId)]);
export const purchaseCleanroomCounts=sqliteTable('purchase_cleanroom_counts',{
 id:text('id').primaryKey().notNull(),transferId:text('transfer_id').notNull().references(()=>purchaseCleanroomHandoffs.transferId),
 quantity:real('quantity').notNull(),quantityText:text('quantity_text').notNull(),
 inventoryItemId:text('inventory_item_id').notNull().references(()=>inventoryItems.id),movementId:text('movement_id').notNull().unique().references(()=>inventoryMovements.id),
 completesHandoff:integer('completes_handoff').notNull().default(0),reason:text('reason').notNull().default(''),
 countedByUserId:text('counted_by_user_id').notNull(),countedByName:text('counted_by_name').notNull(),
 countedAt:text('counted_at').notNull().default(sql`CURRENT_TIMESTAMP`),movementDate:text('movement_date').notNull(),
},table=>[index('purchase_cleanroom_counts_transfer').on(table.transferId),uniqueIndex('purchase_cleanroom_one_completion').on(table.transferId).where(sql`${table.completesHandoff}=1`),check('purchase_cleanroom_count_quantity',sql`${table.quantity}>0 AND ${table.quantity}<=9007199254740991`),check('purchase_cleanroom_completion_boolean',sql`${table.completesHandoff} IN (0,1)`)]);



// FIN-03 identity reference; transactions keep their original text snapshot.
export const financeCounterparties=sqliteTable('finance_counterparties',{
 id:text('id').primaryKey().notNull(),name:text('name').notNull(),nameKey:text('name_key').notNull(),
 kind:text('kind').notNull().default(''),code:text('code').notNull().default(''),codeKey:text('code_key').notNull().default(''),isActive:integer('is_active').notNull().default(1),
 canonicalId:text('canonical_id').notNull().references(():AnySQLiteColumn=>financeCounterparties.id,{onDelete:'restrict'}),
 version:integer('version').notNull().default(1),createdByUserId:text('created_by_user_id').notNull(),createdByName:text('created_by_name').notNull(),
 createdAt:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),updatedAt:text('updated_at').notNull().default(sql`CURRENT_TIMESTAMP`),
},table=>[uniqueIndex('finance_counterparties_kind_name_code').on(table.kind,table.nameKey,table.codeKey),uniqueIndex('idx_finance_counterparties_kind_code').on(table.kind,table.codeKey).where(sql`${table.codeKey}<>''`),index('idx_finance_counterparties_canonical').on(table.canonicalId),check('finance_counterparties_name',sql`length(trim(${table.name})) BETWEEN 1 AND 160`),check('finance_counterparties_kind',sql`${table.kind} IN ('','personnel','supplier','customer','other')`),check('finance_counterparties_active',sql`${table.isActive} IN (0,1)`)]);

export const purchaseStageReminderClaims = sqliteTable("purchase_stage_reminder_claims", {
 dedupeKey: text("dedupe_key").primaryKey().notNull(),
 requestId: text("request_id").notNull().references(()=>purchaseRequests.id),
 episodeId: text("episode_id").notNull().references(()=>purchaseRequestHistory.id),
 stage: text("stage").notNull(), recipientUserId: text("recipient_user_id").notNull().references(()=>factoryUsers.id),
 cycle: integer("cycle").notNull(), attemptedAt: text("attempted_at").notNull(),
}, table=>[uniqueIndex("purchase_stage_reminder_claims_episode").on(table.requestId,table.episodeId,table.stage,table.recipientUserId,table.cycle),check("purchase_stage_claim_stage",sql`${table.stage} IN ('buyer','manager','delivery')`),check("purchase_stage_claim_cycle",sql`${table.cycle}>=1`)]);
export const purchaseStageReminderEvents = sqliteTable("purchase_stage_reminder_events", {
 id: text("id").primaryKey().notNull(), claimKey: text("claim_key").notNull().default(""),
 requestId: text("request_id").notNull().references(()=>purchaseRequests.id), status: text("status").notNull(),
 reason: text("reason").notNull().default(""), createdAt: text("created_at").notNull(),
}, table=>[index("purchase_stage_reminder_events_date").on(table.createdAt,table.id),check("purchase_stage_event_status",sql`${table.status} IN ('attempted','accepted','failed','ambiguous','skipped','unknown')`)]);

// FIN-05 additive mirrors. SQL migration0111 is the compatibility authority.
// The finance parent tables are intentionally absent from this incomplete ORM schema.
// These PRIVATE, UNEXPORTED key anchors express only already-existing SQL PK targets;
// never export them, add inferred finance columns, or use them as migration authority.
// Drizzle tooling scans exported tables only; tests verify it does not discover anchors.
const bankFinanceAccountKeyAnchor=sqliteTable('finance_accounts',{
 id:text('id').primaryKey().notNull(),
});
const bankFinanceTransactionKeyAnchor=sqliteTable('finance_transactions',{
 id:text('id').primaryKey().notNull(),
});
export const bankReconciliationSettings=sqliteTable('bank_reconciliation_settings',{
 accountId:text('account_id').primaryKey().notNull().references(()=>bankFinanceAccountKeyAnchor.id,{onDelete:'restrict'}),
 dateToleranceDays:integer('date_tolerance_days').notNull().default(3),
 amountTolerance:integer('amount_tolerance').notNull().default(0),version:integer('version').notNull().default(1),
 updatedByUserId:text('updated_by_user_id').notNull(),updatedByName:text('updated_by_name').notNull(),
 updatedAt:text('updated_at').notNull().default(sql`CURRENT_TIMESTAMP`),
},table=>[
 check('bank_settings_date_tolerance',sql`typeof(${table.dateToleranceDays})='integer' AND ${table.dateToleranceDays} BETWEEN 0 AND 366`),
 check('bank_settings_amount_tolerance',sql`typeof(${table.amountTolerance})='integer' AND ${table.amountTolerance} BETWEEN 0 AND 10000000000000`),
]);
export const bankStatementImports=sqliteTable('bank_statement_imports',{
 id:text('id').primaryKey().notNull(),
 accountId:text('account_id').notNull().references(()=>bankFinanceAccountKeyAnchor.id,{onDelete:'restrict'}),
 contentHash:text('content_hash').notNull(),sourceName:text('source_name').notNull(),
 createdByUserId:text('created_by_user_id').notNull(),createdByName:text('created_by_name').notNull(),
 createdAt:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
},table=>[
 unique('bank_statement_imports_account_content').on(table.accountId,table.contentHash),
 unique('bank_statement_imports_id_account').on(table.id,table.accountId),
]);
export const bankStatementRows=sqliteTable('bank_statement_rows',{
 id:text('id').primaryKey().notNull(),accountId:text('account_id').notNull(),importId:text('import_id').notNull(),
 rowOrdinal:integer('row_ordinal').notNull(),canonicalDate:text('canonical_date').notNull(),epochDay:integer('epoch_day').notNull(),
 amount:integer('amount').notNull(),description:text('description').notNull().default(''),referenceNo:text('reference_no').notNull().default(''),
},table=>[
 foreignKey({columns:[table.importId,table.accountId],foreignColumns:[bankStatementImports.id,bankStatementImports.accountId]}).onDelete('restrict'),
 unique('bank_statement_rows_import_ordinal').on(table.importId,table.rowOrdinal),
 unique('bank_statement_rows_id_account').on(table.id,table.accountId),
 index('idx_bank_statement_account_id').on(table.accountId,table.id),
 check('bank_statement_row_ordinal',sql`typeof(${table.rowOrdinal})='integer' AND ${table.rowOrdinal}>0`),
 check('bank_statement_row_amount',sql`typeof(${table.amount})='integer' AND ${table.amount}<>0 AND abs(${table.amount})<=10000000000000`),
]);
export const bankReconciliationMatches=sqliteTable('bank_reconciliation_matches',{
 id:text('id').primaryKey().notNull(),accountId:text('account_id').notNull(),bankRowId:text('bank_row_id').notNull(),
 bankSnapshot:text('bank_snapshot').notNull(),settingsSnapshot:text('settings_snapshot').notNull(),
 confirmedByUserId:text('confirmed_by_user_id').notNull(),confirmedByName:text('confirmed_by_name').notNull(),
 confirmedAt:text('confirmed_at').notNull().default(sql`CURRENT_TIMESTAMP`),
 auditEventId:text('audit_event_id').notNull().unique().references(()=>auditEvents.id,{onDelete:'restrict'}),
 revokedAt:text('revoked_at'),revokedByUserId:text('revoked_by_user_id'),revokedByName:text('revoked_by_name'),
 revocationReason:text('revocation_reason'),revocationAuditId:text('revocation_audit_id').unique().references(()=>auditEvents.id,{onDelete:'restrict'}),
},table=>[
 foreignKey({columns:[table.bankRowId,table.accountId],foreignColumns:[bankStatementRows.id,bankStatementRows.accountId]}).onDelete('restrict'),
 unique('bank_reconciliation_matches_id_account').on(table.id,table.accountId),
 uniqueIndex('uq_bank_active_row').on(table.bankRowId).where(sql`${table.revokedAt} IS NULL`),
 index('idx_bank_matches_account').on(table.accountId,table.bankRowId,table.id),
 check('bank_match_revocation',sql`(${table.revokedAt} IS NULL AND ${table.revocationReason} IS NULL AND ${table.revocationAuditId} IS NULL) OR (${table.revokedAt} IS NOT NULL AND length(trim(${table.revocationReason}))>0 AND ${table.revocationAuditId} IS NOT NULL)`),
]);
export const bankReconciliationMatchMembers=sqliteTable('bank_reconciliation_match_members',{
 matchId:text('match_id').notNull(),accountId:text('account_id').notNull(),
 transactionId:text('transaction_id').notNull().references(()=>bankFinanceTransactionKeyAnchor.id,{onDelete:'restrict'}),
 ledgerSnapshot:text('ledger_snapshot').notNull(),revokedAt:text('revoked_at'),
},table=>[
 primaryKey({columns:[table.matchId,table.transactionId]}),
 foreignKey({columns:[table.matchId,table.accountId],foreignColumns:[bankReconciliationMatches.id,bankReconciliationMatches.accountId]}).onDelete('restrict'),
 uniqueIndex('uq_bank_active_transaction').on(table.transactionId).where(sql`${table.revokedAt} IS NULL`),
]);

// PUR-04 private key anchor references the existing SQL claim ledger only.
const purchaseCoverageClaimKeyAnchor=sqliteTable('purchase_shortage_claims',{
 requestId:text('request_id').notNull(),lineId:text('line_id').notNull(),orderId:text('order_id').notNull(),
},table=>[primaryKey({columns:[table.requestId,table.lineId,table.orderId]})]);
export const purchaseShortageCoverage=sqliteTable('purchase_shortage_coverage',{
 requestId:text('request_id').notNull(),lineId:text('line_id').notNull(),orderId:text('order_id').notNull(),
 quantityText:text('quantity_text').notNull(),receivedQuantityText:text('received_quantity_text').notNull().default('0'),
},table=>[primaryKey({columns:[table.requestId,table.lineId,table.orderId]}),foreignKey({columns:[table.requestId,table.lineId,table.orderId],foreignColumns:[purchaseCoverageClaimKeyAnchor.requestId,purchaseCoverageClaimKeyAnchor.lineId,purchaseCoverageClaimKeyAnchor.orderId]}).onDelete('cascade'),check('purchase_coverage_nonnegative',sql`CAST(${table.quantityText} AS REAL)>=0`),check('purchase_coverage_received_nonnegative',sql`CAST(${table.receivedQuantityText} AS REAL)>=0`)]);
export const purchaseShortageReceiptCoverage=sqliteTable('purchase_shortage_receipt_coverage',{
 receiptLineId:text('receipt_line_id').notNull().references(()=>purchaseReceiptLines.id),orderId:text('order_id').notNull(),quantityText:text('quantity_text').notNull(),
},table=>[primaryKey({columns:[table.receiptLineId,table.orderId]}),check('purchase_receipt_coverage_nonnegative',sql`CAST(${table.quantityText} AS REAL)>=0`)]);


export const accessOperationGrants = sqliteTable('access_operation_grants', {
  subjectType:text('subject_type').notNull(),subjectId:text('subject_id').notNull(),
  scope:text('scope').notNull(),action:text('action').notNull(),allowed:integer('allowed').notNull().default(0),
}, table=>[primaryKey({columns:[table.subjectType,table.subjectId,table.scope,table.action]})]);

const assemblyFlowVersionKeyAnchor=sqliteTable('assembly_flow_versions',{id:text('id').primaryKey()});
export const assemblyFlowRecipeRevisions=sqliteTable('assembly_flow_recipe_revisions',{
 id:text('id').primaryKey().notNull(),flowVersionId:text('flow_version_id').notNull().references(()=>assemblyFlowVersionKeyAnchor.id),revisionNo:integer('revision_no').notNull(),
 previousId:text('previous_id').notNull(),recipesJson:text('recipes_json').notNull(),reason:text('reason').notNull(),
 actorId:text('actor_id').notNull(),actorName:text('actor_name').notNull(),createdAt:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
},table=>[unique().on(table.flowVersionId,table.revisionNo),check('assembly_flow_recipe_revision_positive',sql`${table.revisionNo}>0`),
 check('assembly_flow_recipes_shape',sql`json_valid(${table.recipesJson}) AND json_type(${table.recipesJson})='object'`)]);

export const assemblyModuleRevisions=sqliteTable('assembly_module_revisions',{
 id:text('id').primaryKey(),parentRevisionId:text('parent_revision_id').notNull(),definitionsJson:text('definitions_json').notNull(),reason:text('reason').notNull(),createdByUserId:text('created_by_user_id').notNull(),createdByName:text('created_by_name').notNull(),createdAt:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
});
export const assemblyModuleHead=sqliteTable('assembly_module_head',{
 singleton:integer('singleton').primaryKey(),revisionId:text('revision_id').notNull().references(()=>assemblyModuleRevisions.id),
});
export const assemblyModuleReceipts=sqliteTable('assembly_module_receipts',{
 id:text('id').primaryKey(),recordId:text('record_id').notNull(),revisionNo:integer('revision_no').notNull(),definitionRevisionId:text('definition_revision_id').notNull(),definitionJson:text('definition_json').notNull(),receiptJson:text('receipt_json').notNull(),createdAt:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
},table=>[uniqueIndex('idx_assembly_module_receipt_revision').on(table.recordId,table.revisionNo)]);
export const assemblyModuleOutputLinks=sqliteTable('assembly_module_output_links',{
 itemId:text('item_id').primaryKey().references(()=>inventoryItems.id),receiptId:text('receipt_id').notNull().references(()=>assemblyModuleReceipts.id),family:text('family').notNull(),moduleId:text('module_id').notNull(),outputName:text('output_name').notNull(),disposition:text('disposition').notNull(),
});
export const assemblyModuleReuseClaims=sqliteTable('assembly_module_reuse_claims',{
 id:text('id').primaryKey(),itemId:text('item_id').notNull().references(()=>inventoryItems.id),sourceReceiptId:text('source_receipt_id').notNull().references(()=>assemblyModuleReceipts.id),recordId:text('record_id').notNull(),executionReceiptId:text('execution_receipt_id').notNull().references(()=>assemblyModuleReceipts.id),movementId:text('movement_id').notNull().unique().references(()=>inventoryMovements.id),quantity:integer('quantity').notNull(),createdAt:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
});
export const assemblyModuleTraceIdentities=sqliteTable('assembly_module_trace_identities',{
 id:text('id').primaryKey(),role:text('role').notNull(),code:text('code').notNull(),rootItemId:text('root_item_id').notNull().references(()=>inventoryItems.id),createdRecordId:text('created_record_id').notNull(),
},table=>[uniqueIndex('idx_assembly_trace_identity').on(table.role,table.code)]);
export const assemblyModuleTracePairs=sqliteTable('assembly_module_trace_pairs',{
 pairCode:text('pair_code').primaryKey(),holderIdentityId:text('holder_identity_id').notNull().references(()=>assemblyModuleTraceIdentities.id),anvilIdentityId:text('anvil_identity_id').notNull().references(()=>assemblyModuleTraceIdentities.id),holderSourceItemId:text('holder_source_item_id').notNull().references(()=>inventoryItems.id),anvilSourceItemId:text('anvil_source_item_id').notNull().references(()=>inventoryItems.id),recordId:text('record_id').notNull(),reason:text('reason').notNull(),replacedPairsJson:text('replaced_pairs_json').notNull().default('[]'),createdAt:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
});
export const assemblyModuleTraceBindings=sqliteTable('assembly_module_trace_bindings',{
 identityId:text('identity_id').primaryKey().references(()=>assemblyModuleTraceIdentities.id),pairCode:text('pair_code').notNull().references(()=>assemblyModuleTracePairs.pairCode),
});
export const assemblyModuleTracePositions=sqliteTable('assembly_module_trace_positions',{
 identityId:text('identity_id').primaryKey().references(()=>assemblyModuleTraceIdentities.id),itemId:text('item_id').notNull().references(()=>inventoryItems.id),receiptId:text('receipt_id').notNull().default(''),movementCount:integer('movement_count').notNull(),
});
export const assemblyModuleTraceUses=sqliteTable('assembly_module_trace_uses',{
 id:text('id').primaryKey(),recordId:text('record_id').notNull(),receiptId:text('receipt_id').notNull().default(''),pairCode:text('pair_code').notNull().references(()=>assemblyModuleTracePairs.pairCode),cartridgeCode:text('cartridge_code').notNull().default(''),event:text('event').notNull(),createdAt:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
});
export const assemblyModuleBrandMarks=sqliteTable('assembly_module_brand_marks',{
 recordId:text('record_id').primaryKey(),brandText:text('brand_text').notNull(),quantity:integer('quantity').notNull(),createdAt:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
});
