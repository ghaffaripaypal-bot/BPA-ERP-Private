"use client";

import { FormEvent, Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";

type View = "dashboard" | "chat" | "ppc" | "module" | "plan" | "work-orders" | "production-dossier" | "progress" | "injection-plan" | "qc-inspections" | "nonconformities" | "bom" | "material-needs" | "warehouse" | "inventory-counts" | "cleanroom-requests" | "packaging" | "sterile-dispatch" | "transfer" | "purchase" | "finance" | "forms" | "reports" | "monthly-closing" | "consumption-variance" | "lot-traceability" | "performance" | "payroll" | "shift-definitions" | "admin" | "backup" | "profile";

type ModuleRecord = {
  id: string;
  workDate: string;
  operatorUserId: string;
  operatorName: string;
  shift: string;
  moduleName: string;
  productName: string;
  workOrder: string;
  totalCount: number;
  healthyCount: number;
  repairedCount: number;
  repairPendingCount: number;
  washingCount: number;
  returnedCount: number;
  scrapCount: number;
  actualMinutes: number;
  downtimeMinutes: number;
  downtimeReason: string;
  performanceMinPerHour: number;
  performanceMaxPerHour: number;
  performanceState: "pending_supervisor" | "approved" | "returned" | "not_applicable";
  supervisorReviewName: string;
  supervisorReviewAt: string;
  createdAt: string;
};

type FactoryUser = {
  id: string;
  username: string;
  displayName: string;
  roleTitle: string;
  email: string;
  mobile: string;
  avatarKey?: string;
  isActive: number | boolean;
  mustChangePin?: number | boolean;
  permissions?: RolePermission[];
};

type RolePermission = { roleTitle: string; viewId: string; canView: number | boolean; canRecord: number | boolean; canEdit: number | boolean; canApprove: number | boolean };

type ChatMode = "direct" | "group" | "channel";
type ChatMember = { userId: string; displayName: string; roleTitle: string; role: string; lastSeenAt: string; avatarKey?: string };
type ChatConversation = { id: string; type: ChatMode; title: string; description: string; currentRole: string; lastMessage: string; lastSender: string; unreadCount: number; updatedAt: string; members: ChatMember[] };
type ChatMessage = { id: string; conversationId: string; senderUserId: string; senderName: string; body: string; attachmentName: string; attachmentType: string; attachmentData: string; editedAt: string; deletedAt: string; createdAt: string };
type BackupHistory = { id: string; action: string; fileName: string; schemaVersion: number; tableCount: number; recordCount: number; detail: string; createdByName: string; createdAt: string };
type PersonnelRecord = { id: string; personnelNo: string; fullName: string; department: string; jobTitle: string; mobile: string; defaultShiftId: string; serviceRoute: string; isActive: number | boolean; createdAt: string; updatedAt: string };
type WorkShift = { id: string; code: string; name: string; startTime: string; endTime: string; breakMinutes: number; isActive: number | boolean; createdAt: string; updatedAt: string };
type PayrollEntry = { id: string; periodLabel: string; personnelId: string; personnelName: string; workDays: number; baseSalary: number; overtimeMinutes: number; overtimeAmount: number; undertimeMinutes: number; undertimeAmount: number; lunchCost: number; disciplinaryFine: number; performanceReward: number; advanceDeduction: number; advanceSequence: number; insuranceDeduction: number; taxDeduction: number; otherEarnings: number; otherDeductions: number; serviceDriverCost: number; grossPay: number; totalDeductions: number; netPay: number; notes: string; createdByName: string; createdAt: string; updatedAt: string };
type AttendanceRecord = { id: string; personnelId: string; personnelName: string; deviceCode: string; workDate: string; weekday: string; status: string; firstIn: string; lastOut: string; workedMinutes: number; overtimeMinutes: number; undertimeMinutes: number; delayMinutes: number; earlyLeaveMinutes: number; hourlyLeaveMinutes: number; sourceFile: string; createdAt: string };
type PersonnelLeave = { id: string; personnelId: string; personnelName: string; leaveType: string; leaveDate: string; startTime: string; endTime: string; minutes: number; notes: string; status: string; createdByName: string; createdAt: string };
type FinanceAccount = { id: string; accountType: string; name: string; bankName: string; accountNo: string; cardNo: string; iban: string; openingBalance: number; isActive: number | boolean };
type FinanceTransaction = { id: string; accountId: string; accountName: string; transactionDate: string; transactionType: string; counterparty: string; description: string; category: string; debit: number; credit: number; referenceNo: string; notes: string; createdByName: string; createdAt: string };

type ApiToken = { id: string; label: string; prefix: string; lastUsedAt: string; createdAt: string };
type AuditEvent = { id: string; area: string; action: string; entityType: string; entityId: string; summary: string; beforeData: string; afterData: string; createdByName: string; createdAt: string };
type MaintenanceCount = { table: string; total: number };

type Warehouse = { id: string; code: string; name: string; warehouseType: string; keeperUserId: string; keeperName: string; isActive: number | boolean };
type InventoryItem = { id: string; warehouseId: string; catalogItemId: string; itemName: string; barcode: string; itemCategory: string; unit: string; supplier: string; lotNumber: string; currentQty: number; minQty: number; reorderQty: number; lastMovementAt: string };
type InventoryCatalogItem = { id: string; code: string; name: string; category: string; baseUnit: string; barcode: string; description: string; isActive: number | boolean; onHandQty: number; reservedQty: number; availableQty: number; updatedAt: string };
type InventoryMovement = { id: string; movementType: "in" | "out" | "return" | "initial_import" | "count_adjustment_in" | "count_adjustment_out"; warehouseId: string; warehouseName: string; itemId: string; itemName: string; unit: string; quantity: number; supplier: string; lotNumber: string; movementDate: string; requesterName: string; delivererName: string; keeperName: string; referenceNo: string; notes: string; createdByName: string; createdAt: string };
type WarehousePermissions = { canManage: boolean; canMove: boolean; access?: WarehouseAccess[] };
type WarehouseAccess = { warehouseId: string; userId: string; canView: number | boolean; canRecord: number | boolean; canEdit: number | boolean; canApprove: number | boolean; updatedAt?: string };
type InventoryCount = { id: string; countNo: string; warehouseId: string; warehouseName: string; countDate: string; status: "draft" | "submitted" | "returned" | "approved"; notes: string; approvalComment: string; createdByUserId: string; createdByName: string; submittedByName: string; submittedAt: string; approvedByName: string; approvedAt: string; updatedAt: string };
type InventoryCountLine = { id: string; countId: string; inventoryItemId: string; itemName: string; barcode: string; lotNumber: string; unit: string; systemQty: number; actualQty: number | null; varianceQty: number; notes: string; countedByName: string; countedAt: string };
type InventoryCountHistory = { id: string; countId: string; action: string; detail: string; createdByName: string; createdAt: string };
type ConsumptionVarianceOrder = { id: string; orderCode: string; planId: string; productName: string; bomRevisionId: string; bomRevisionNo: number; workDate: string; targetCount: number; responsibleName: string; status: string; planMonth: string };
type ConsumptionVarianceRow = { bomLineId: string; stage: "assembly" | "packaging"; section: string; itemName: string; itemCode: string; bomQuantity: string; unit: string; perUnitQty: number; basisQty: number; standardQty: number; actualQty: number; varianceQty: number; variancePercent: number | null; actualItemName: string; status: "balanced" | "over" | "under" | "missing_actual" | "unconfigured" | "no_basis" };
type ConsumptionVarianceReport = { order: ConsumptionVarianceOrder; rows: ConsumptionVarianceRow[]; excludedRows: Array<{ itemName: string; section: string; quantity: string; unit: string; reason: string }>; summary: { target: number; processed: number; accepted: number; productionScrap: number; packed: number; packagingScrap: number; balanced: number; over: number; under: number; unconfigured: number; noBasis: number }; generatedAt: string };
type CatalogProduct = { id: string; code: string; name: string; family: string; variant: string; bomStatus: "ready" | "needs_source"; isActive: number | boolean; createdAt: string };
type BomRevision = { id: string; productId: string; revisionNo: number; status: string; bomName: string; sourceName: string; notes: string; createdByName: string; createdAt: string };
type BomLine = { id: string; bomRevisionId: string; section: string; itemName: string; itemCode: string; quantity: string; unit: string; notes: string };
type FormCorrection = { id: string; sourceType: string; sourceId: string; reason: string; correctionData: string; createdByName: string; createdAt: string };
type PurchaseRequest = { id: string; requestNo: string; status: "pending" | "approved" | "rejected" | "purchased" | "received"; subject: string; warehouseId: string; supplierName: string; priority: string; items: string; notes: string; approvalComment: string; attachmentUrl: string; attachmentName: string; attachmentType: string; attachmentData: string; requestedByName: string; approvedByName: string; approvedAt: string; buyerName: string; purchasedAt: string; receivedAt: string; createdAt: string };
type PurchaseHistory = { id: string; purchaseRequestId: string; requestNo: string; action: string; comment: string; beforeData: string; afterData: string; createdByName: string; createdAt: string };
type WarehouseTransfer = { id: string; transferNo: string; status: "requested" | "dispatched" | "received"; qcStatus: "pending" | "approved" | "rejected" | "not_required"; qcByName: string; qcComment: string; qcAt: string; sourceWarehouseId: string; targetWarehouseId: string; itemId: string; itemName: string; unit: string; quantity: number; lotNumber: string; supplier: string; notes: string; requestedByName: string; dispatchedByName: string; receivedByName: string; requestedAt: string; dispatchedAt: string; receivedAt: string; sourceWarehouseName: string; targetWarehouseName: string };
type QualityRelease = { id: string; releaseNo: string; sourceType: "injection" | "production" | "packaging"; sourceRecordId: string; targetWarehouseId: string; targetWarehouseName: string; targetKeeperUserId: string; itemName: string; moduleName?: string; unit: string; quantity: number; lotNumber: string; status: "pending_qc" | "qc_approved" | "qc_rejected" | "received"; qcByName: string; qcComment: string; qcAt: string; receivedByName: string; receivedAt: string; createdByUserId: string; createdByName: string; createdAt: string };
type QcTemplateItem = { id: string; templateId: string; sortOrder: number; category: string; criterion: string; specification: string; resultType: "pass_fail" | "number"; minValue: number | null; maxValue: number | null; unit: string; methodTool: string; checkFrequency: string; isRequired: number | boolean };
type QcTemplate = { id: string; name: string; stage: "incoming" | "injection" | "in_process" | "final"; productPattern: string; modulePattern: string; sourceType: string; isActive: number | boolean; items: QcTemplateItem[] };
type QcInspectionResult = { id: string; inspectionId: string; templateItemId: string; criterion: string; specification: string; resultValue: string; status: "pass" | "fail"; notes: string };
type QcInspection = { id: string; inspectionNo: string; templateId: string; templateName: string; stage: string; sourceReleaseId: string; productName: string; moduleName: string; productionDate: string; batchCounter: string; inspectionTime: string; lotNumber: string; supplierName: string; sourceMachine: string; sourceMaterial: string; sourceOperator: string; stopFormNo: string; receivedQty: number; sampleSize: number; acceptedQty: number; rejectedQty: number; result: "pass" | "fail"; finalizedRelease: number; notes: string; inspectedByName: string; inspectedAt: string; results: QcInspectionResult[] };
type NonconformityHistory = { id: string; ncrId: string; action: string; detail: string; createdByName: string; createdAt: string };
type Nonconformity = { id: string; ncrNo: string; inspectionId: string; sourceReleaseId: string; productName: string; lotNumber: string; sourceType: string; unit: string; rejectedQty: number; status: string; disposition: string; reason: string; assignedToUserId: string; assignedToName: string; dueDate: string; dispositionNotes: string; followupReleaseId: string; createdByName: string; createdAt: string; updatedAt: string; closedByName: string; closedAt: string; history: NonconformityHistory[] };
type NcrPerson = { id: string; displayName: string; roleTitle: string };
type MonthlyReportRow = { productName: string; target: number; production: number; productionScrap: number; injectionAccepted: number; injectionScrap: number; packed: number; packagingScrap: number; finalReceived: number; remaining: number; achievement: number };
type MonthlyReport = { planMonth: string; rows: MonthlyReportRow[]; materials: Array<{ productName: string; itemName: string; unit: string; quantity: number; source: string }>; totals: { target: number; production: number; packed: number; finalReceived: number; scrap: number }; blockers: { pendingQc: number; openNcr: number; openCleanroom: number }; warnings: { lowStock: number; openPurchases: number }; readyToClose: boolean };
type MonthlyClosing = { id: string; closeNo: string; planMonth: string; status: string; snapshotJson: string; notes: string; varianceNotes: string; closedByName: string; closedAt: string; reopenedByName: string; reopenedAt: string; reopenReason: string; updatedAt: string };
type MonthlyClosingHistory = { id: string; closingId: string; action: string; detail: string; createdByName: string; createdAt: string };
type UserNotification = { id: string; title: string; detail: string; targetView: View; isRead: number | boolean; readAt: string; createdAt: string };
type InjectionWeeklyPlan = { id: string; weekLabel: string; planId: string; productName: string; targetCount: number; machineCode: string; replacementMoldCode: string; moldCode: string; partName: string; startDate: string; endDate: string; materialName: string; colorName: string; protocolNotes: string; status: string; notes: string; announcedByUserId: string; announcedByName: string; createdAt: string; updatedByName?: string; updatedAt?: string };
type InjectionMaterial = { id: string; itemName: string; lotNumber: string; currentQty: number; unit: string; supplier: string };
type InjectionMaterialRequest = { id: string; requestNo: string; requestDate: string; machineCode: string; moldCode: string; partName: string; materialItemId: string; materialName: string; materialLot: string; requestedKg: number; approvedKg: number; deliveredKg: number; consumedKg: number; colorType: string; colorName: string; colorCode: string; colorWeightKg: number; colorPercent: number; dryingTemperature: number; status: string; notes: string; requestedByName: string; approvedByName: string; deliveredByName: string; createdAt: string };

type ProductionPlanRecord = {
  id: string;
  planCode: string;
  planBatchCode: string;
  planMonth: string;
  productName: string;
  bomRevisionId: string;
  bomRevisionNo: number;
  targetCount: number;
  startDate: string;
  dueDate: string;
  lotNumber: string;
  priority: string;
  status: string;
  notes: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
};

type ProductionOrder = { id: string; orderCode: string; planId: string; planCode: string; productName: string; bomRevisionId: string; bomRevisionNo: number; workDate: string; targetCount: number; responsibleName: string; status: "released" | "closed" | "cancelled"; notes: string; createdByUserId: string; createdByName: string; createdAt: string };
type CleanroomRequestLine = { id: string; requestId: string; bomLineId: string; section: string; itemName: string; itemCode: string; unit: string; perProductQty: number; requestedQty: number; deliveredQty: number; consumedQty: number; inventoryItemId: string; lotNumber: string; updatedAt: string };
type CleanroomMaterialRequest = { id: string; requestNo: string; productionOrderId: string; orderCode: string; productName: string; bomRevisionId: string; bomRevisionNo: number; cleanroomWarehouseId: string; status: "requested" | "partially_delivered" | "delivered" | "cancelled"; neededDate: string; notes: string; requestedByUserId: string; requestedByName: string; completedByName: string; completedAt: string; createdAt: string; lines: CleanroomRequestLine[] };
type CleanroomRequestHistory = { id: string; requestId: string; action: string; detail: string; createdByName: string; createdAt: string };
type PackagingSource = { id: string; releaseNo: string; sourceWorkflowRecordId: string; productName: string; quantity: number; lotNumber: string; receivedAt: string; warehouseId: string; warehouseName: string; bomRevisionId: string; bomRevisionNo: number; sourceInventoryItemId: string; currentQty: number; remainingReleaseQty: number };
type PackagingConsumption = { id: string; packagingBatchId: string; bomLineId: string; inventoryItemId: string; itemName: string; lotNumber: string; unit: string; quantity: number };
type PackagingBatch = { id: string; batchNo: string; sourceReleaseId: string; productName: string; bomRevisionId: string; bomRevisionNo: number; sourceLot: string; finalLot: string; packedQty: number; scrapQty: number; packagingCounter: string; deliveredQty: number; boxConsumedQty: number; boxScrapQty: number; cartonConsumedQty: number; cartonScrapQty: number; discrepancyQty: number; packagingDate: string; status: string; notes: string; createdByName: string; createdAt: string; consumptions: PackagingConsumption[] };
type SterileDispatch = { id: string; dispatchNo: string; warehouseId: string; inventoryItemId: string; itemName: string; unit: string; quantity: number; lotNumber: string; dispatchDate: string; dispatchTime: string; destinationName: string; waybillNo: string; recipientName: string; driverName: string; vehiclePlate: string; notes: string; status: string; createdByName: string; createdAt: string };
type LotTraceEvent = { id: string; stage: string; title: string; date: string; detail: string; user: string; quantity: number; unit: string; lot: string; rank: number };
type LotTrace = { requestedLot: string; relatedLots: string[]; productName: string; events: LotTraceEvent[]; inputs: { injectionMaterials: Array<{ itemName: string; lotNumber: string }>; assemblyParts: Array<{ itemName: string; lotNumber: string; quantity: number; unit: string }>; packagingMaterials: Array<{ itemName: string; lotNumber: string; quantity: number; unit: string }> }; totals: { packed: number; finishedStock: number; dispatched: number } };

type WorkflowRecord = {
  id: string;
  formType: "production" | "injection" | "qc";
  planId: string;
  planCode: string;
  workOrderCode: string;
  cleanroomRequestId: string;
  injectionMaterialRequestId: string;
  productName: string;
  bomRevisionId: string;
  bomRevisionNo: number;
  workDate: string;
  shift: string;
  moduleName: string;
  machineCode: string;
  moldCode: string;
  materialName: string;
  colorName: string;
  materialLot: string;
  qcStage: string;
  plannedCount: number;
  totalCount: number;
  acceptedCount: number;
  repairedCount: number;
  scrapCount: number;
  rejectedCount: number;
  cycleSeconds: number;
  materialKg: number;
  startTime: string;
  endTime: string;
  result: string;
  inspectionDetails: string;
  notes: string;
  createdByName: string;
  createdAt: string;
};

type NavGroup = "داشبورد" | "گفت‌وگو" | "برنامه‌ریزی و تولید" | "تولید" | "تزریق" | "کنترل کیفیت" | "انبار" | "خرید و تدارکات" | "مالی" | "حقوق و دستمزد" | "تعاریف پایه" | "گزارش‌ها" | "تنظیمات";
const navItems: { id: View; label: string; icon: string; group: NavGroup }[] = [
  { id: "dashboard", label: "نمای کلی و کارهای من", icon: "⌂", group: "داشبورد" },
  { id: "chat", label: "گفت‌وگوی سازمانی", icon: "◌", group: "گفت‌وگو" },
  { id: "plan", label: "برنامه تولید ماهانه", icon: "▦", group: "برنامه‌ریزی و تولید" },
  { id: "ppc", label: "مرکز برنامه‌ریزی PPC", icon: "◎", group: "برنامه‌ریزی و تولید" },
  { id: "work-orders", label: "دستور تولید روزانه", icon: "☷", group: "تولید" },
  { id: "production-dossier", label: "پرونده تولید", icon: "◉", group: "تولید" },
  { id: "progress", label: "پیشرفت برنامه", icon: "◔", group: "تولید" },
  { id: "injection-plan", label: "برنامه تزریق", icon: "◫", group: "تزریق" },
  { id: "forms", label: "ثبت روزانه واحد", icon: "□", group: "تولید" },
  { id: "module", label: "ثبت آمار ماژول", icon: "＋", group: "تولید" },
  { id: "qc-inspections", label: "فرم‌ها و بازرسی QC", icon: "✓", group: "کنترل کیفیت" },
  { id: "nonconformities", label: "NCR، اصلاح و ضایعات", icon: "!", group: "کنترل کیفیت" },
  { id: "warehouse", label: "موجودی، ورود و خروج", icon: "▣", group: "انبار" },
  { id: "inventory-counts", label: "انبارگردانی", icon: "#", group: "انبار" },
  { id: "packaging", label: "بسته‌بندی و محصول نهایی", icon: "▤", group: "انبار" },
  { id: "sterile-dispatch", label: "خروج کارخانه برای استریل", icon: "↗", group: "انبار" },
  { id: "transfer", label: "انتقال بین انبارها", icon: "⇄", group: "انبار" },
  { id: "purchase", label: "درخواست و پیگیری خرید", icon: "▤", group: "خرید و تدارکات" },
  { id: "material-needs", label: "کسری مواد و پیشنهاد خرید", icon: "!", group: "برنامه‌ریزی و تولید" },
  { id: "finance", label: "بانک، تنخواه و گردش مالی", icon: "¤", group: "مالی" },
  { id: "bom", label: "محصولات و BOM", icon: "⌘", group: "تعاریف پایه" },
  { id: "reports", label: "گزارش‌های مدیریتی", icon: "↗", group: "گزارش‌ها" },
  { id: "monthly-closing", label: "بستن ماه و مغایرت", icon: "✓", group: "گزارش‌ها" },
  { id: "consumption-variance", label: "انحراف مصرف از BOM", icon: "≠", group: "گزارش‌ها" },
  { id: "lot-traceability", label: "ردیابی Lot", icon: "⌕", group: "گزارش‌ها" },
  { id: "performance", label: "عملکرد پرسنل", icon: "◷", group: "گزارش‌ها" },
  { id: "payroll", label: "پرسنل، حضور و حقوق", icon: "◷", group: "حقوق و دستمزد" },
  { id: "shift-definitions", label: "تعریف شیفت‌ها", icon: "◷", group: "تعاریف پایه" },
  { id: "admin", label: "کاربران، دسترسی و سامانه", icon: "⚙", group: "تنظیمات" },
  { id: "backup", label: "پشتیبان‌گیری و بازیابی", icon: "⇩", group: "تنظیمات" },
  { id: "profile", label: "پروفایل من", icon: "◉", group: "تنظیمات" },
];

function roleVisibleViews(roleTitle: string): Set<View> {
  const base: View[] = ["dashboard", "chat"];
  if (roleTitle.includes("مدیر تولید")) return new Set([...navItems.map((item) => item.id), "profile"].filter((view) => !["forms", "module"].includes(view)) as View[]);
  if (/برنامه.?ریزی/.test(roleTitle)) return new Set([...base, "ppc", "plan", "work-orders", "production-dossier", "progress", "injection-plan", "material-needs", "reports", "consumption-variance", "lot-traceability", "profile"]);
  if (/سرپرست تولید|کمک.?سرپرست تولید/.test(roleTitle)) return new Set([...base, "module", "plan", "work-orders", "production-dossier", "progress", "forms", "qc-inspections", "nonconformities", "bom", "material-needs", "cleanroom-requests", "transfer", "reports", "monthly-closing", "consumption-variance", "lot-traceability", "performance", "profile"]);
  if (roleTitle.includes("تزریق")) return new Set([...base, "injection-plan", "forms", "nonconformities", "profile"]);
  if (roleTitle.includes("QC")) return new Set([...base, "forms", "qc-inspections", "nonconformities", "transfer", "profile"]);
  if (roleTitle.includes("سرپرست انبارها")) return new Set([...base, "bom", "warehouse", "inventory-counts", "cleanroom-requests", "packaging", "sterile-dispatch", "transfer", "material-needs", "consumption-variance", "purchase", "profile"]);
  if (roleTitle.includes("کلین‌روم")) return new Set([...base, "injection-plan", "warehouse", "inventory-counts", "cleanroom-requests", "transfer", "profile"]);
  if (roleTitle.includes("بسته‌بندی")) return new Set([...base, "module", "forms", "warehouse", "inventory-counts", "packaging", "transfer", "profile"]);
  if (roleTitle.includes("کارمند اداری")) return new Set([...base, "purchase", "finance", "payroll", "shift-definitions", "profile"]);
  return new Set([...base, "profile"]);
}

function userVisibleViews(user: FactoryUser): Set<View> {
  if (user.permissions?.length) {
    const views = new Set(user.permissions.filter((permission) => Boolean(permission.canView)).map((permission) => permission.viewId as View));
    views.add("dashboard"); views.add("chat"); views.add("profile");
    if (user.id === "usr-ghavamzadeh" || user.username === "ghavamzadeh") views.add("bom");
    return views;
  }
  return roleVisibleViews(user.roleTitle);
}

function WorkspaceSubnav({ label, items, active, onChange }: { label: string; items: Array<{ id: string; label: string }>; active: string; onChange: (id: string) => void }) {
  return <div className="workspace-subnav no-print" role="tablist" aria-label={label}>{items.map((item) => <button type="button" role="tab" aria-selected={active === item.id} className={active === item.id ? "active" : ""} key={item.id} onClick={() => onChange(item.id)}>{item.label}</button>)}</div>;
}

function userCan(user: FactoryUser, viewId: View, action: "record" | "edit" | "approve") {
  const permission = user.permissions?.find((row) => row.viewId === viewId);
  if (!permission) return true;
  return Boolean(action === "record" ? permission.canRecord : action === "edit" ? permission.canEdit : permission.canApprove);
}

const moduleDefinitions = [
  { name: "ماژول ۱ — تیغ و شفت", checks: [["blade", "قرار دادن تیغ در شفت", "درست قرار گرفتن تیغ در شفت"], ["blade-guard", "جاگذاری محافظ تیغ در محافظ شفت", "عدم شکستگی هنگام جاگذاری"], ["upper-cap", "جاگذاری درب آپرکپ روی محافظ شفت", "روان بودن درب آپرکپ روی محافظ شفت"], ["blade-assembly", "مونتاژ تیغ و شفت درون محافظ", "روان بودن تیغ و شفت درون محافظ شفت"], ["h-press", "پرس قطعه H روی شفت", "جاگذاری صحیح، شل نبودن و دفرمه نشدن H"]] },
  { name: "ماژول ۲ — ماندرن", checks: [["key", "مونتاژ کلید روی آپرکپ", "هرز نبودن کلید و نداشتن تأخیر"], ["upper-cap-press", "پرس درب آپرکپ روی آپرکپ", "بسته‌شدن کامل، بدون درز و دفرمه‌شدن"], ["mandrel-test", "تست ماندرن", "روان بودن ماندرن داخل کانولا"], ["size-print", "چک طاهری", "چاپ سایز خوانا و موجود باشد"]] },
  { name: "ماژول ۳ — شیر و کانولا", checks: [["valve", "نصب شیر روی کانولا", "کج نبودن شیر، جاگذاری صحیح و مقدار مناسب حلال"], ["valve-core", "نصب مغزی شیر درون شیر", "روغن سیلیکون کافی و باز و بسته‌شدن روان مغزی"]] },
  { name: "ماژول ۴ — فنر و درب کانولا", checks: [["springs", "جاگذاری فنرها درون درب کانولا", "فنر صحیح روی پایه، بدون دفرمگی و پایه تزریق کامل"]] },
  { name: "ماژول ۵ — کانولا", checks: [["cannula-lock", "جاگذاری قفل‌های کانولا روی فنرها", "سفت نبودن فنر درون قفل"], ["silicone", "قرارگیری صحیح سیلیکون", "بدون آلودگی، کثیفی یا پارگی"], ["cannula-press", "پرس کانولا", "باز نشدن درب، بدون دفرمگی و تنظیم بودن پرس و فیکسچر"]] },
  { name: "ماژول ۶ — ولو", checks: [["holder", "مونتاژ ناخنی و سیلیکون کف روی هولدر", "بدون پلیسه، پارگی، آلودگی و کثیفی"], ["silicone-4", "مونتاژ سیلیکون ۴تکه روی هولدر", "عدم پارگی و آلودگی سیلیکون‌ها"]] },
  { name: "ماژول ۷ — التراسونیک", checks: [["ultrasonic-4", "پرس التراسونیک ۴تکه و ناخنی", "دفرمه نشدن قطعات و سیلیکون"], ["ultrasonic-main", "پرس التراسونیک پایین و بالا", "جوش صحیح، بدون درز و روان بودن ولو"], ["valve-oil", "روغن زدن به ولوها", "روغن به اندازه و صحیح زده شود"]] },
  { name: "ماژول ۸ — تست عملکرد نهایی", checks: [["final-appearance", "تست عملکرد و چک ظاهری", "بدون آلودگی، پلیسه یا زدگی و مونتاژ نهایی صحیح"], ["trocar-function", "چک عملکرد تروکار", "کلید هرز نباشد، ماندرن روان باشد و سیلیکون پاره نباشد"]] },
  { name: "ماژول ۹ — تست نشتی", checks: [["leakage", "تست نشتی", "عدم نشتی کانولا، شیر، مغزی و التراسونیک"], ["pressure", "فشار تست", "۱۰ تا ۶۰ pa، مدت ۱۲ ثانیه با شفت ۵ میل در چهار جهت"], ["final-oil", "روغن نهایی", "روغن ناخنی به اندازه باشد"]] },
  { name: "ماژول ۱۰ — بسته‌بندی اولیه", checks: [["clean", "تمیزکاری محصول", "چاپ سایز، برند و نظافت صحیح"], ["holder", "قرار دادن تروکار در هولدر", "جاگذاری صحیح ماندرن و کانولا در حفره مربوط"], ["final-qc", "QC نهایی و ظاهری", "چک سیلیکون‌های تروکار"], ["labels", "نصب لیبل‌ها", "برچسب ۴تکه، اصالت، اندیکاتور و محصول کامل و خوانا"], ["tyvek", "بسته‌بندی اولیه تایوک", "قرارگیری صحیح، دوخت سالم، بدون پارگی و آلودگی"]] },
] as const;
const modules = moduleDefinitions.flatMap((module) => [`${module.name} — سایز ۱۰`, `${module.name} — سایز ۱۲`]);
const trocar5Modules = [
  "ماژول ۱ — تیغ و شفت — سایز ۵",
  "ماژول ۲ — ماندرن — سایز ۵",
  "ماژول ۳ — شیر و مغزی — سایز ۵",
  "ماژول ۴ — سیلیکون و پرس کانولا — سایز ۵",
  "ماژول ۵ — تست عملکرد تروکار — سایز ۵",
  "ماژول ۶ — تست نشتی کانولا — سایز ۵",
  "مرحله بسته‌بندی اولیه تایوک — سایز ۵",
];

const moldOptions = [
  ["TM01", "آپرکپ"], ["TM02", "U"], ["TM03", "H"], ["TM04", "کلید"], ["TM05", "محافظ شفت"],
  ["TM06", "در آپرکپ"], ["TM07", "در کانولا ۵"], ["TM08", "محافظ تیغ"], ["TM09", "التراسونیک بالا"],
  ["TM10", "هولدر سیلیکون"], ["TM11", "ناخنی"], ["TM12", "التراسونیک پایین"], ["TM13", "در کانولا ۱۰/۱۲"],
  ["TM14", "قفل کانولا"], ["TM15", "کانولا ۵"], ["TM16", "کانولا ۱۰"], ["TM17", "کانولا ۱۲"],
  ["TM18", "شیر"], ["TM19", "مغزی شیر"], ["TM20", "هولدر کانولا"], ["TM22", "پین و شفت"],
  ["SM01", "کارتریج 60P"], ["SM04_03", "پوشر AZ"], ["SM05", "محافظ شفت کوچک"], ["CM04", "کلیپس L"],
] as const;

const injectionMaterials = ["پلی‌کربنات PC 121R", "ABS 757K", "POM Customized", "LDPE MG70", "PP 340R", "PPA HTN51", "PEI 2110", "PEI 2200", "LCP 22H03", "TPE"];
const colorOptions = ["بدون رنگ", "پیگمنت آبی", "پیگمنت قرمز", "پیگمنت مشکی", "پیگمنت بنفش", "پیگمنت سفید", "پیگمنت نارنجی", "پیگمنت طلایی", "مستربچ آبی", "مستربچ قرمز", "مستربچ مشکی", "مستربچ بنفش", "مستربچ سفید", "مستربچ نارنجی", "مستربچ طلایی", "مستربچ سبز", "مستربچ زرد"];
const moduleParts = ["تیغ", "محافظ شفت", "محافظ تیغ", "H", "فنر کف", "کلید", "U", "شیر", "مغزی", "درب کانولا", "قفل کانولا", "سیلیکون", "هولدر کف", "ناخنی", "سیلیکون ۴تکه", "سیلیکون ۱تکه", "التراسونیک بالا", "التراسونیک پایین", "کانولا", "ماندرن", "لیبل ۴تکه", "تایوک", "هولدر نگهدارنده", "سایر"];
const scrapReasonOptions = ["پلیسه", "جوش ناقص", "شکستگی", "آلودگی ظاهری", "عدم انطباق ابعادی", "تغییر رنگ", "نشتی", "سایر"];

function partsForModule(moduleName: string) {
  if (moduleName.includes("ماژول ۱")) return ["تیغ", "شفت", "محافظ شفت", "محافظ تیغ", "H", "درب آپرکپ", "سایر"];
  if (moduleName.includes("ماژول ۲")) return ["کلید", "آپرکپ", "درب آپرکپ", "ماندرن", "کانولا", "سایر"];
  if (moduleName.includes("ماژول ۳")) return ["شیر", "مغزی", "کانولا", "سیلیکون", "سایر"];
  if (moduleName.includes("ماژول ۴")) return ["فنر کف", "فنر قفل کانولا", "درب کانولا", "سایر"];
  if (moduleName.includes("ماژول ۵")) return ["کلید", "آپرکپ", "درب آپرکپ", "ماندرن", "کانولا", "سیلیکون", "سایر"];
  if (moduleName.includes("ماژول ۶") || moduleName.includes("تست عملکرد")) return ["ماندرن", "کانولا", "شیر", "مغزی", "سیلیکون", "سایر"];
  if (moduleName.includes("ماژول ۷") || moduleName.includes("تست نشتی")) return ["کانولا", "شیر", "مغزی", "سیلیکون", "التراسونیک بالا", "التراسونیک پایین", "سایر"];
  if (moduleName.includes("ماژول ۸")) return ["ماندرن", "کانولا", "شیر", "سیلیکون", "کلید", "سایر"];
  if (moduleName.includes("ماژول ۹")) return ["کانولا", "شیر", "مغزی", "سیلیکون", "التراسونیک بالا", "التراسونیک پایین", "سایر"];
  if (moduleName.includes("ماژول ۱۰") || moduleName.includes("بسته‌بندی")) return ["تایوک", "هولدر نگهدارنده", "لیبل ۴تکه", "لیبل اصالت", "اندیکاتور", "سایر"];
  return moduleParts;
}

function catalogProductForPlan(products: CatalogProduct[], productName: string) {
  const exact = products.find((product) => product.name.trim() === productName.trim());
  if (exact) return exact;
  const normalized = productName.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).toUpperCase();
  const size = ["5", "10", "12"].find((value) => new RegExp(`(^|\\D)${value}(\\D|$)`).test(normalized));
  if (!size) return undefined;
  const variant = /اپتیک|OPTICAL/.test(normalized) ? "BPO" : /دوقلو|DUAL|\dD\b/.test(normalized) ? "BPD" : /سینگل|SINGLE|\dS\b/.test(normalized) ? "BPS" : "";
  return products.find((product) => product.code === (variant ? `${variant}-${size}` : "")) || products.find((product) => product.code.endsWith(`-${size}`));
}
const assemblyPersonnel = ["زهره عزیزی", "زهرا کیانی", "افسانه سادات کبیری", "مژگان عزیزی", "مریک پرنیا جمایران", "شیوا رجبی", "لیلا معرف زاده", "سمیه ساعی کوسه صفر", "زهرا منصوری", "عاطفه کیانی علی آبادی", "سمیه خزائی", "فیروزه بهرامی رضایی", "محبوبه باقری", "سمانه ملک زاده", "مهرسا محمدی", "مریم وحدتی", "مهتاب قوردوئی میلان", "آمنه دانشی کهن", "فرزانه شیخ مطهر واحدی", "مریم خوشدل", "مهوش یوسفوند", "زهره قدیانی", "میترا محمدی", "خدیجه برکی", "ساناز حقیقت نیا", "فاطمه ارغون دو", "حدیثه حبیب خدایی", "شیوا غابشی پور"];
type PerformanceStandard = { moduleName: string; minPerHour: number; maxPerHour: number };
const performanceStandards: PerformanceStandard[] = [
  { moduleName: "QC قفل", minPerHour: 81, maxPerHour: 91 },
  { moduleName: "پرچ بغل", minPerHour: 120, maxPerHour: 130 },
  { moduleName: "پرس کلیپس", minPerHour: 250, maxPerHour: 275 },
  { moduleName: "مونتاژ کلیپس", minPerHour: 106, maxPerHour: 116 },
  { moduleName: "چک قفل و پرس لوله", minPerHour: 95, maxPerHour: 105 },
  { moduleName: "مغزی کانولا", minPerHour: 120, maxPerHour: 175 },
  { moduleName: "مونتاژ شیر کانولا", minPerHour: 120, maxPerHour: 175 },
  { moduleName: "پرس لوله و قفل", minPerHour: 95, maxPerHour: 105 },
  { moduleName: "مونتاژ فک فلزی", minPerHour: 40, maxPerHour: 45 },
  { moduleName: "هولدر اسلایدر", minPerHour: 75, maxPerHour: 85 },
  { moduleName: "ماندرن ۲", minPerHour: 42, maxPerHour: 55 },
  { moduleName: "QC پوشر", minPerHour: 56, maxPerHour: 62 },
  { moduleName: "QC نهایی", minPerHour: 56, maxPerHour: 62 },
  { moduleName: "ربات پوشر", minPerHour: 64, maxPerHour: 68 },
  { moduleName: "QC سوزن", minPerHour: 56, maxPerHour: 62 },
  { moduleName: "مونتاژ ناخنی", minPerHour: 105, maxPerHour: 115 },
  { moduleName: "ماندرن ۱", minPerHour: 68, maxPerHour: 81 },
  { moduleName: "بسته‌بندی تروکار ۱۰ دوقلو", minPerHour: 70, maxPerHour: 85 },
  { moduleName: "ماژول ۲ ماندرن", minPerHour: 68, maxPerHour: 81 },
];

const qcChecklist = {
  incoming: [
    ["visual", "ظاهر و سلامت بسته‌بندی", "عدم پارگی، آلودگی یا صدمه ظاهری"],
    ["identity", "مشخصات کالا و Lot", "تطابق نام، کد، Lot و تعداد با مدارک ورودی"],
    ["quantity", "تعداد / وزن دریافتی", "مطابق مقدار اعلام‌شده و واحد اندازه‌گیری"],
    ["test", "آزمون یا ابزار کنترلی", "طبق پروتکل مورد تأیید QC"],
  ],
  "in-process": [
    ["ultrasonic", "پرس التراسونیک ۴تکه و ناخنی", "جوش صحیح، بدون له‌شدگی قطعات یا سیلیکون و بدون فرورفتگی ناخواسته"],
    ["cannula", "کانولا و قفل کانولا", "مونتاژ صحیح، سلامت ظاهری و عملکرد صحیح"],
    ["valve", "ولو / اجزای سیلیکونی", "قرارگیری صحیح، نبود آسیب و عملکرد قابل قبول"],
    ["appearance", "کنترل ظاهری قطعه", "بدون پلیسه، آلودگی، ترک یا تغییر شکل"],
  ],
  final: [
    ["secondary-pack", "بسته‌بندی ثانویه", "چیدمان صحیح ۶ عدد تایوک در جعبه و سلامت جعبه"],
    ["box-label", "برچسب کف جعبه", "نصب صحیح و خوانا بودن اطلاعات چاپ‌شده"],
    ["box-weight", "وزن جعبه تکمیل‌شده سایز ۱۰", "۸۴۰ ± ۲۰ گرم"],
    ["master-carton", "کارتن مادر", "سالم، تمیز و دارای برچسب و برچسب تعیین سایز صحیح"],
    ["carton-count", "تعداد جعبه در کارتن مادر", "۱۲ عدد جعبه"],
  ],
} as const;

const formatNumber = (value: number) => new Intl.NumberFormat("fa-IR").format(value || 0);
const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;

async function uploadPrivateAttachment(file: File, kind: "chat" | "purchase", conversationId = "") {
  if (file.size > MAX_ATTACHMENT_BYTES) throw new Error("حجم پیوست حداکثر ۵۰ مگابایت است.");
  const params = new URLSearchParams({ kind });
  if (conversationId) params.set("conversationId", conversationId);
  const response = await fetch(`/api/files?${params.toString()}`, {
    method: "POST",
    headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) },
    body: file,
  });
  const data = await response.json() as { attachment?: { name: string; type: string; data: string }; error?: string };
  if (!response.ok || !data.attachment) throw new Error(data.error || "بارگذاری فایل انجام نشد.");
  return data.attachment;
}

function UserAvatar({ name, avatarKey, large = false }: { name: string; avatarKey?: string; large?: boolean }) {
  return <span className={`user-avatar ${large ? "large" : ""}`}>{avatarKey ? <img src={`/api/files?key=${encodeURIComponent(avatarKey)}`} alt={`عکس ${name}`} /> : name.slice(0, 1)}</span>;
}

const workflowTabs: { id: WorkflowRecord["formType"]; label: string; step: string }[] = [
  { id: "production", label: "تولید و مونتاژ", step: "۱" },
  { id: "injection", label: "تزریق", step: "۲" },
  { id: "qc", label: "کنترل کیفیت", step: "۳" },
];

function allowedWorkflowTypes(roleTitle: string): WorkflowRecord["formType"][] {
  if (roleTitle.includes("تزریق")) return ["injection"];
  if (roleTitle.includes("QC")) return ["qc"];
  if (/سرپرست تولید|کمک.سرپرست تولید|بسته.بندی/.test(roleTitle)) return ["production"];
  return [];
}

function canRecordModuleStats(roleTitle: string) {
  return /سرپرست تولید|کمک.سرپرست تولید|بسته.بندی/.test(roleTitle);
}

const persianDateFormatter = new Intl.DateTimeFormat("en-US-u-ca-persian", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Tehran",
});
const jalaliMonths = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
const jalaliWeekdays = ["ش", "ی", "د", "س", "چ", "پ", "ج"];
const jalaliDateCache = new Map<string, number>();

function jalaliParts(date: Date) {
  const parts = persianDateFormatter.formatToParts(date);
  const numberPart = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { year: numberPart("year"), month: numberPart("month"), day: numberPart("day") };
}

function toJalaliString(date: Date) {
  const parts = jalaliParts(date);
  return `${parts.year}/${String(parts.month).padStart(2, "0")}/${String(parts.day).padStart(2, "0")}`;
}

function normalizeJalaliDate(value: string) {
  if (/^\d{4}-\d{2}-\d{2}/.test(value) && Number(value.slice(0, 4)) > 1500) {
    return toJalaliString(new Date(value.length === 10 ? `${value}T00:00:00Z` : value));
  }
  return value.replaceAll("-", "/");
}

function findGregorianDate(year: number, month: number, day: number) {
  const key = `${year}/${month}/${day}`;
  const cached = jalaliDateCache.get(key);
  if (cached) return new Date(cached);
  const start = Date.UTC(year + 621, 2, 1);
  for (let offset = 0; offset < 430; offset += 1) {
    const candidate = new Date(start + offset * 86_400_000);
    const parts = jalaliParts(candidate);
    if (parts.year === year && parts.month === month && parts.day === day) {
      jalaliDateCache.set(key, candidate.getTime());
      return candidate;
    }
  }
  return null;
}

function JalaliDatePicker({ label, name = "", defaultValue = "", value: controlledValue, onChange }: { label: string; name?: string; defaultValue?: string; value?: string; onChange?: (value: string) => void }) {
  const normalizedDefault = normalizeJalaliDate(controlledValue ?? defaultValue);
  const initial = normalizedDefault.split("/").map(Number);
  const todayValue = toJalaliString(new Date());
  const [internalValue, setInternalValue] = useState(normalizedDefault || todayValue);
  const value = controlledValue ?? internalValue;
  const setValue = (nextValue: string) => { setInternalValue(nextValue); onChange?.(nextValue); };
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(initial[0] || Number(todayValue.slice(0, 4)));
  const [viewMonth, setViewMonth] = useState(initial[1] || Number(todayValue.slice(5, 7)));
  const daysInMonth = viewMonth <= 6 ? 31 : viewMonth <= 11 ? 30 : findGregorianDate(viewYear, 12, 30) ? 30 : 29;
  const firstDate = findGregorianDate(viewYear, viewMonth, 1);
  const startOffset = firstDate ? (firstDate.getUTCDay() + 1) % 7 : 0;

  const changeMonth = (amount: number) => {
    let nextMonth = viewMonth + amount;
    let nextYear = viewYear;
    if (nextMonth < 1) { nextMonth = 12; nextYear -= 1; }
    if (nextMonth > 12) { nextMonth = 1; nextYear += 1; }
    setViewMonth(nextMonth);
    setViewYear(nextYear);
  };

  const selectDate = (day: number) => {
    setValue(`${viewYear}/${String(viewMonth).padStart(2, "0")}/${String(day).padStart(2, "0")}`);
    setOpen(false);
  };

  const goToday = () => {
    const [year, month] = todayValue.split("/").map(Number);
    setViewYear(year);
    setViewMonth(month);
    setValue(todayValue);
    setOpen(false);
  };

  return <label className="jalali-field"><span>{label}</span><div className="jalali-picker"><input name={name} value={value} readOnly onClick={() => setOpen(!open)} aria-label={`${label} شمسی`} /><button type="button" className="calendar-trigger" onClick={() => setOpen(!open)}>▦</button>{open && <div className="calendar-popover"><div className="calendar-head"><button type="button" onClick={() => changeMonth(1)}>‹</button><b>{jalaliMonths[viewMonth - 1]} {formatNumber(viewYear)}</b><button type="button" onClick={() => changeMonth(-1)}>›</button></div><div className="calendar-week">{jalaliWeekdays.map((day) => <span key={day}>{day}</span>)}</div><div className="calendar-days">{Array.from({ length: startOffset }).map((_, index) => <i key={`blank-${index}`} />)}{Array.from({ length: daysInMonth }, (_, index) => index + 1).map((day) => { const dateValue = `${viewYear}/${String(viewMonth).padStart(2, "0")}/${String(day).padStart(2, "0")}`; return <button type="button" className={dateValue === value ? "selected" : dateValue === todayValue ? "today" : ""} key={day} onClick={() => selectDate(day)}>{formatNumber(day)}</button>; })}</div><button type="button" className="calendar-today" onClick={goToday}>امروز · {todayValue}</button></div>}</div></label>;
}

function PayrollPeriodPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [yearValue, monthValue] = (value || toJalaliString(new Date()).slice(0, 7)).split("/");
  const currentYear = Number(toJalaliString(new Date()).slice(0, 4));
  const years = Array.from({ length: 7 }, (_, index) => currentYear - 3 + index);
  const months = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
  const update = (year: string, month: string) => onChange(`${year}/${String(month).padStart(2, "0")}`);
  return <div className="panel"><div className="panel-head"><div><h3>انتخاب دوره حقوق</h3><p>سال و ماه دوره را از فهرست انتخاب کنید.</p></div></div><div className="fields two"><label>سال<select value={yearValue} onChange={(event) => update(event.target.value, monthValue)}>{years.map((year) => <option key={year} value={year}>{year.toLocaleString("fa-IR", { useGrouping: false })}</option>)}</select></label><label>ماه<select value={Number(monthValue)} onChange={(event) => update(yearValue, event.target.value)}>{months.map((month, index) => <option value={index + 1} key={month}>{month}</option>)}</select></label></div></div>;
}

function JalaliMonthPicker({ name = "planMonth" }: { name?: string }) {
  const current = jalaliParts(new Date());
  const [year, setYear] = useState(current.year);
  const [month, setMonth] = useState(current.month);
  const years = Array.from({ length: 8 }, (_, index) => current.year - 2 + index);
  return <label><span>ماه و سال برنامه</span><div className="inline-inputs month-year-picker"><label><span>ماه</span><select value={month} onChange={(event) => setMonth(Number(event.target.value))} aria-label="ماه برنامه">{jalaliMonths.map((label, index) => <option value={index + 1} key={label}>{label}</option>)}</select></label><label><span>سال</span><select value={year} onChange={(event) => setYear(Number(event.target.value))} aria-label="سال برنامه">{years.map((value) => <option value={value} key={value}>{value.toLocaleString("fa-IR", { useGrouping: false })}</option>)}</select></label></div><input type="hidden" name={name} value={`${jalaliMonths[month - 1]} ${year.toLocaleString("fa-IR", { useGrouping: false })}`} /></label>;
}

function Login({ onLogin }: { onLogin: (identity: string, pin: string) => Promise<string | null> }) {
  const [identity, setIdentity] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryIdentity, setRecoveryIdentity] = useState("");
  const [recoveryContact, setRecoveryContact] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryNewPin, setRecoveryNewPin] = useState("");
  const [recoveryConfirmPin, setRecoveryConfirmPin] = useState("");
  const [recoveryStep, setRecoveryStep] = useState<"request" | "reset">("request");
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!identity.trim()) return;
    setSubmitting(true);
    setError("");
    const loginError = await onLogin(identity, pin);
    if (loginError) setError(loginError);
    setSubmitting(false);
  };
  const requestRecovery = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true); setRecoveryMessage("");
    try {
      const response = await fetch("/api/auth/pin-recovery", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "request", identity: recoveryIdentity, contact: recoveryContact }) });
      const data = await response.json() as { message?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "ارسال کد انجام نشد.");
      setRecoveryStep("reset"); setRecoveryMessage(data.message || "کد بازیابی ارسال شد.");
    } catch (recoveryError) { setRecoveryMessage(recoveryError instanceof Error ? recoveryError.message : "ارتباط با سامانه برقرار نشد."); }
    finally { setSubmitting(false); }
  };

  return (
    <main className="login-page" dir="rtl">
      <section className="login-brand">
        <div className="brand-mark brand-mark-large"><img src="/persian-arsa-logo.png" alt="لوگوی پرشین ارسا" /></div>
        <div>
          <p className="eyebrow light">سامانه یکپارچه کارخانه</p>
          <h1>BPA ERP</h1>
          <p className="brand-copy">تولید، کنترل کیفیت، انبار و گزارش مدیریت؛ همه در یک مسیر متصل.</p>
        </div>
        <div className="login-flow">
          <div><b>۱</b><span>برنامه ماهانه</span></div>
          <i />
          <div><b>۲</b><span>تولید روزانه</span></div>
          <i />
          <div><b>۳</b><span>گزارش مدیریت</span></div>
        </div>
      </section>

      <section className="login-panel">
        <div className="demo-pill"><span /> ورود امن کارکنان BPA</div>
        <div className="login-card">
          <div className="mobile-brand"><div className="brand-mark"><img src="/persian-arsa-logo.png" alt="لوگوی پرشین ارسا" /></div><b>BPA ERP</b></div>
          <p className="eyebrow">ورود به سامانه</p>
          <h2>خوش آمدید</h2>
          <p className="muted">نام کاربری و PIN شخصی خود را وارد کنید؛ دسترسی‌ها متناسب با نقش شما اعمال می‌شود.</p>
          <form onSubmit={submit}>
            <label>نام کاربری یا ایمیل<input value={identity} onChange={(event) => setIdentity(event.target.value)} autoComplete="username" placeholder="مثلاً milad.zamani" required /></label>
            <label>PIN ورود<input type="password" inputMode="numeric" autoComplete="current-password" value={pin} onChange={(event) => setPin(event.target.value)} placeholder="۶ رقم" minLength={6} maxLength={12} required /></label>
            {error && <div className="form-error">{error}</div>}
            <button className="primary login-button" type="submit" disabled={!identity.trim() || pin.length < 6 || submitting}>{submitting ? "در حال ورود…" : <>ورود به سامانه <span>←</span></>}</button>
          </form>
          <button type="button" className="wide-link" onClick={() => { setRecoveryOpen((open) => !open); setRecoveryStep("request"); setRecoveryMessage(""); }}>PIN را فراموش کرده‌ام</button>
          {!recoveryOpen && recoveryMessage && <div className="profile-success">{recoveryMessage}</div>}
          {recoveryOpen && (recoveryStep === "request" ? <form className="login-recovery" onSubmit={requestRecovery}><p>نام کاربری و شماره موبایل ثبت‌شده را وارد کنید تا کد بازیابی برای همان شماره پیامک شود.</p><label>نام کاربری یا ایمیل<input value={recoveryIdentity} onChange={(event) => setRecoveryIdentity(event.target.value)} required /></label><label>شماره موبایل ثبت‌شده<input type="tel" dir="ltr" value={recoveryContact} onChange={(event) => setRecoveryContact(event.target.value)} placeholder="0912xxxxxxx" required /></label><button className="secondary" type="submit" disabled={submitting || !recoveryIdentity.trim() || !recoveryContact.trim()}>{submitting ? "در حال ارسال…" : "ارسال کد پیامکی"}</button>{recoveryMessage && <div className="profile-success">{recoveryMessage}</div>}</form> : <form className="login-recovery" onSubmit={async (event) => { event.preventDefault(); if (recoveryNewPin !== recoveryConfirmPin) { setRecoveryMessage("تکرار PIN یکسان نیست."); return; } setSubmitting(true); try { const response = await fetch("/api/auth/pin-recovery", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "reset", identity: recoveryIdentity, code: recoveryCode, newPin: recoveryNewPin }) }); const data = await response.json() as { error?: string; message?: string }; if (!response.ok) throw new Error(data.error || "بازنشانی انجام نشد."); setRecoveryMessage(data.message || "رمز با موفقیت تغییر کرد؛ اکنون با رمز جدید وارد شوید."); setRecoveryOpen(false); setRecoveryStep("request"); setPin(""); } catch (resetError) { setRecoveryMessage(resetError instanceof Error ? resetError.message : "بازنشانی انجام نشد."); } finally { setSubmitting(false); } }}><p>کد پیامک‌شده و PIN جدید را وارد کنید. کد فقط ۵ دقیقه اعتبار دارد.</p><label>کد پیامکی<input value={recoveryCode} onChange={(event) => setRecoveryCode(event.target.value)} inputMode="numeric" maxLength={6} required /></label><label>PIN جدید<input value={recoveryNewPin} onChange={(event) => setRecoveryNewPin(event.target.value)} type="password" inputMode="numeric" minLength={6} required /></label><label>تکرار PIN جدید<input value={recoveryConfirmPin} onChange={(event) => setRecoveryConfirmPin(event.target.value)} type="password" inputMode="numeric" minLength={6} required /></label><button className="secondary" type="submit" disabled={submitting}>{submitting ? "در حال ثبت…" : "ثبت PIN جدید"}</button><button type="button" className="wide-link" onClick={() => setRecoveryStep("request")}>ارسال دوباره کد</button>{recoveryMessage && <div className="profile-success">{recoveryMessage}</div>}</form>)}
          <p className="demo-note">پس از پنج تلاش ناموفق، ورود برای ۱۵ دقیقه موقتاً قفل می‌شود.</p>
        </div>
      </section>
    </main>
  );
}

function Dashboard({ setView, records, plans, inventoryItems, transfers, loading, canRecordModule, canReviewPerformance }: { setView: (view: View) => void; records: ModuleRecord[]; plans: ProductionPlanRecord[]; inventoryItems: InventoryItem[]; transfers: WarehouseTransfer[]; loading: boolean; canRecordModule: boolean; canReviewPerformance: boolean }) {
  const today = toJalaliString(new Date());
  const totals = records.reduce((sum, record) => ({
    total: sum.total + record.totalCount,
    healthy: sum.healthy + record.healthyCount + record.repairedCount,
    scrap: sum.scrap + record.scrapCount,
    minutes: sum.minutes + record.actualMinutes,
  }), { total: 0, healthy: 0, scrap: 0, minutes: 0 });
  const scrapRate = totals.total ? Math.round((totals.scrap / totals.total) * 1000) / 10 : 0;
  const activePlans = plans.filter((plan) => plan.status === "active");
  const todayPlans = activePlans.filter((plan) => plan.startDate <= today && plan.dueDate >= today);
  const visiblePlans = todayPlans.length ? todayPlans : activePlans.slice(0, 4);
  const lowStock = inventoryItems.filter((item) => Number(item.minQty) > 0 && Number(item.currentQty) <= Number(item.minQty));
  const pendingPerformance = records.filter((record) => record.performanceState === "pending_supervisor");
  const pendingTransfers = transfers.filter((transfer) => transfer.status !== "received");
  const todayRecords = records.filter((record) => record.workDate === today);
  const latestPlan = activePlans[0] || plans[0];
  const latestBatchCode = latestPlan?.planBatchCode || latestPlan?.planCode || "";
  const latestPlanRows = latestPlan ? plans.filter((plan) => (plan.planBatchCode || plan.planCode) === latestBatchCode) : [];
  const latestBatchTarget = latestPlanRows.reduce((sum, plan) => sum + Number(plan.targetCount), 0);
  return (
    <>
      <section className="welcome-row">
        <div>
          <p className="eyebrow">نمای کلی امروز</p>
          <h1>تابلوی تولید کارخانه</h1>
          <p className="muted">پیگیری برنامه تیر، ماژول‌های تولید و وضعیت کنترل کیفیت</p>
        </div>
        <button className="primary" onClick={() => setView(canRecordModule ? "module" : "reports")}><span>{canRecordModule ? "＋" : "↗"}</span> {canRecordModule ? "ثبت آمار امروز" : "مشاهده گزارش‌ها"}</button>
      </section>

      <section className="notice"><div className="pulse" /><b>تابلوی امروز کارخانه</b><span>{loading ? "در حال دریافت اطلاعات…" : `${formatNumber(todayRecords.length)} ثبت امروز · ${formatNumber(visiblePlans.length)} برنامه در جریان · بدون داده آزمایشی`}</span></section>

      <section className="kpi-grid">
        <article className="kpi-card accent-card"><div className="kpi-top"><span>آخرین برنامه ماهانه</span><b className={`badge ${latestPlan ? "green" : "neutral"}`}>{latestPlan ? `${formatNumber(latestPlanRows.length)} محصول` : "بدون برنامه"}</b></div><strong>{latestPlan ? formatNumber(latestBatchTarget) : "—"}</strong><div className="progress"><i style={{ width: latestPlan ? "8%" : "0%" }} /></div><small>{latestPlan ? `${latestPlanRows.map((plan) => plan.productName).join("، ")} · ${latestPlan.planMonth}` : "از بخش برنامه تولید، اولین برنامه را ثبت کنید."}</small></article>
        <article className="kpi-card"><div className="kpi-top"><span>تولید سالم ثبت‌شده</span><b className="badge blue">داده واقعی</b></div><strong>{formatNumber(totals.healthy)}</strong><small>از {formatNumber(totals.total)} عدد تولید ناخالص</small></article>
        <article className="kpi-card"><div className="kpi-top"><span>نفر–محصول ثبت‌شده</span><b className="badge neutral">{formatNumber(new Set(records.map((item) => item.operatorName)).size)} اپراتور</b></div><strong>{(totals.minutes / 60).toLocaleString("fa-IR", { maximumFractionDigits: 1 })}</strong><small>ساعت کارکرد واقعی ثبت‌شده</small></article>
        <article className="kpi-card"><div className="kpi-top"><span>نرخ ضایعات ثبت‌شده</span><b className="badge amber">محاسبه خودکار</b></div><strong>{scrapRate.toLocaleString("fa-IR")}٪</strong><small>{formatNumber(totals.scrap)} قطعه ضایعات ثبت‌شده</small></article>
      </section>

      <section className="factory-board">
        <article className="panel board-card plan-board"><div className="panel-head"><div><p className="eyebrow">۱. کار امروز</p><h3>برنامه‌های در جریان</h3></div><span className="badge blue">{formatNumber(visiblePlans.length)} برنامه</span></div>{visiblePlans.length ? <ul className="board-list">{visiblePlans.slice(0, 3).map((plan) => <li key={plan.id}><span>▦</span><div><b>{plan.productName}</b><small>{plan.planCode} · هدف {formatNumber(plan.targetCount)} · تا {normalizeJalaliDate(plan.dueDate)}</small></div></li>)}</ul> : <p className="board-empty">برای امروز برنامهٔ فعالی ثبت نشده است.</p>}<button className="wide-link" onClick={() => setView("plan")}>برنامه تولید را باز کن ←</button></article>
        <article className={`panel board-card ${lowStock.length ? "alert-board" : "safe-board"}`}><div className="panel-head"><div><p className="eyebrow">۲. تامین و انبار</p><h3>هشدار موجودی</h3></div><span className={`badge ${lowStock.length ? "red" : "green"}`}>{lowStock.length ? `${formatNumber(lowStock.length)} هشدار` : "کافی"}</span></div>{lowStock.length ? <ul className="board-list">{lowStock.slice(0, 3).map((item) => <li key={item.id}><span>!</span><div><b>{item.itemName}</b><small>{formatNumber(item.currentQty)} از حداقل {formatNumber(item.minQty)} {item.unit} · {item.lotNumber || "بدون Lot"}</small></div></li>)}</ul> : <p className="board-empty">هیچ قلمی در حداقل موجودی نیست.</p>}<button className="wide-link" onClick={() => setView("warehouse")}>موجودی و هشدارها ←</button></article>
        <article className={`panel board-card ${pendingPerformance.length || pendingTransfers.length ? "attention-board" : "safe-board"}`}><div className="panel-head"><div><p className="eyebrow">۳. اقدام سرپرست</p><h3>موارد منتظر تأیید</h3></div><span className={`badge ${pendingPerformance.length || pendingTransfers.length ? "amber" : "green"}`}>{formatNumber(pendingPerformance.length + pendingTransfers.length)} مورد</span></div><ul className="board-list"><li><span>◷</span><div><b>عملکرد پرسنل</b><small>{pendingPerformance.length ? `${formatNumber(pendingPerformance.length)} فرم منتظر تأیید سرپرست` : "فرم تأییدنشده‌ای وجود ندارد"}</small></div></li><li><span>⇄</span><div><b>حواله‌های انبار</b><small>{pendingTransfers.length ? `${formatNumber(pendingTransfers.length)} حواله منتظر ارسال یا دریافت` : "حواله بازی وجود ندارد"}</small></div></li></ul><button className="wide-link" onClick={() => setView(canReviewPerformance ? "performance" : "transfer")}>{canReviewPerformance ? "کارپوشه تأیید عملکرد ←" : "مشاهده حواله‌ها ←"}</button></article>
      </section>

      <section className="dashboard-grid">
        <article className="panel activity-panel"><div className="panel-head"><div><h3>آخرین ثبت‌های امروز</h3><p>ماژول‌های ثبت‌شده در تاریخ {today}</p></div><span className="live"><i /> زنده</span></div><ul className="activity-list">{todayRecords.length ? todayRecords.slice(0, 5).map((record) => <li key={record.id}><span className="activity-icon done">✓</span><div><b>{record.moduleName}</b><small>ثبت توسط {record.operatorName}</small></div><strong>{formatNumber(record.healthyCount + record.repairedCount)} سالم</strong></li>) : <li><span className="activity-icon wait">…</span><div><b>هنوز ثبت امروز نداریم</b><small>اولین فرم ماژول را ثبت کنید.</small></div><strong>باز</strong></li>}</ul><button className="wide-link" onClick={() => setView(canRecordModule ? "module" : "reports")}>{canRecordModule ? "ثبت آمار امروز ←" : "مشاهده گزارش ماژول‌ها ←"}</button></article>
      </section>

      <section className="panel today-plan">
        <div className="panel-head"><div><h3>{latestPlan ? `برنامه فعال ${latestPlan.productName}` : "هنوز برنامه تولیدی ثبت نشده است"}</h3><p>{latestPlan ? `هدف ${formatNumber(latestPlan.targetCount)} عدد · موعد ${normalizeJalaliDate(latestPlan.dueDate)}` : "اولین برنامه واقعی را ثبت کنید؛ برنامه نمونه حذف شده است."}</p></div><button className="ghost" onClick={() => setView("plan")}>{latestPlan ? "مشاهده برنامه" : "ثبت برنامه"}</button></div>
        <div className="empty-plan-flow"><span>{latestPlan ? "مرحله بعد" : "شروع"}</span><div><b>{latestPlan ? "ساخت دستور تولید و برنامه هفتگی" : "ثبت برنامه ماهانه توسط مدیر تولید"}</b><small>{latestPlan ? "این اتصال در مرحله بعد ساخته می‌شود." : "هیچ عدد آزمایشی در این بخش نمایش داده نمی‌شود."}</small></div></div>
      </section>
    </>
  );
}

function moduleOptionsForProduct(productName: string) {
  const normalized = productName.replace(/۰/g, "0").replace(/۱/g, "1").replace(/۲/g, "2");
  if (/(^|\D)5(\D|$)/.test(normalized)) return trocar5Modules;
  if (/(^|\D)10(\D|$)/.test(normalized)) return modules.filter((item) => item.includes("سایز ۱۰"));
  if (/(^|\D)12(\D|$)/.test(normalized)) return modules.filter((item) => item.includes("سایز ۱۲"));
  return [];
}

function effectiveWorkMinutes(startTime: string, endTime: string, downtimeMinutes: number) {
  const toMinutes = (value: string) => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(value);
    if (!match) return 0;
    return Number(match[1]) * 60 + Number(match[2]);
  };
  const start = toMinutes(startTime); const end = toMinutes(endTime);
  const elapsed = end > start ? end - start : end < start ? end + 1440 - start : 0;
  return Math.max(0, elapsed - Math.max(0, Math.trunc(downtimeMinutes || 0)));
}

function ModuleForm({ onSaved, records, currentUser, products }: { onSaved: () => Promise<void>; records: ModuleRecord[]; currentUser: FactoryUser; products: CatalogProduct[] }) {
  const moduleProducts = products.filter((product) => Boolean(product.isActive));
  const [productName, setProductName] = useState(moduleProducts[0]?.name || "");
  const [module, setModule] = useState("");
  const [personnel, setPersonnel] = useState<PersonnelRecord[]>([]);
  const [shifts, setShifts] = useState<WorkShift[]>([]);
  const [operatorName, setOperatorName] = useState("");
  const [total, setTotal] = useState(0);
  const [healthy, setHealthy] = useState(0);
  const [repaired, setRepaired] = useState(0);
  const [repairPending, setRepairPending] = useState(0);
  const [washing, setWashing] = useState(0);
  const [returned, setReturned] = useState(0);
  const [scrap, setScrap] = useState(0);
  const [startTime, setStartTime] = useState("07:00");
  const [endTime, setEndTime] = useState("17:00");
  const [downtimeMinutes, setDowntimeMinutes] = useState(0);
  const [defectRows, setDefectRows] = useState([{ part: "سایر", count: 0, reason: "سایر", detail: "" }]);
  const [savedId, setSavedId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const yieldRate = total ? Math.round(((healthy + repaired) / total) * 1000) / 10 : 0;
  const defectTotal = defectRows.reduce((sum, row) => sum + Number(row.count || 0), 0);
  const moduleOptions = useMemo(() => moduleOptionsForProduct(productName), [productName]);
  const defectParts = useMemo(() => partsForModule(module), [module]);
  const actualMinutes = effectiveWorkMinutes(startTime, endTime, downtimeMinutes);
  const performanceStandard = performanceStandards.find((standard) => standard.moduleName === module);
  const performanceOutput = healthy + repaired;
  const effectiveHours = actualMinutes / 60;
  const expectedMinimum = performanceStandard ? performanceStandard.minPerHour * effectiveHours : 0;
  const expectedMaximum = performanceStandard ? performanceStandard.maxPerHour * effectiveHours : 0;
  const performanceResult = !performanceStandard || !actualMinutes ? "ثبت ساعت مفید لازم است" : performanceOutput < expectedMinimum ? "کمتر از حداقل" : performanceOutput > expectedMaximum ? "بالاتر از حداکثر" : "داخل بازه";

  useEffect(() => {
    void fetch("/api/payroll", { cache: "no-store" }).then(async (response) => {
      const data = await response.json() as { personnel?: PersonnelRecord[]; shifts?: WorkShift[] };
      if (response.ok) { setPersonnel(data.personnel || []); setShifts(data.shifts || []); }
    });
  }, []);

  const assemblyOperators = personnel.filter((person) => Boolean(person.isActive) && /مونتاژ|بسته.?بندی/.test(person.department));

  useEffect(() => {
    if (moduleProducts.length && !moduleProducts.some((product) => product.name === productName)) setProductName(moduleProducts[0].name);
  }, [moduleProducts, productName]);

  useEffect(() => {
    if (moduleOptions.length && !moduleOptions.includes(module)) setModule(moduleOptions[0]);
    if (!moduleOptions.length && module) setModule("");
  }, [module, moduleOptions]);

  useEffect(() => {
    setDefectRows([{ part: defectParts[0] || "سایر", count: 0, reason: "سایر", detail: "" }]);
  }, [defectParts]);

  const saveDraft = (form: HTMLFormElement) => {
    const values = Object.fromEntries(new FormData(form).entries());
    localStorage.setItem(`bpa-module-draft-${currentUser.id}`, JSON.stringify({ values, productName, module, total, healthy, repairPending, repaired, washing, returned, scrap, actualMinutes, downtimeMinutes, defectRows }));
    setSavedId("پیش‌نویس روی همین دستگاه ذخیره شد");
    window.setTimeout(() => setSavedId(""), 3500);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (healthy + repairPending + repaired + scrap !== total) return;
    if (!productName || !module) { setError("ابتدا محصول و سپس ماژول همان محصول را انتخاب کنید."); return; }
    if (!operatorName) { setError("نام پرسنل مونتاژ را انتخاب کنید."); return; }
    if (actualMinutes <= 0) { setError("ساعت شروع، پایان و توقف باید کارکرد مفید بیشتر از صفر ایجاد کنند."); return; }
    if (scrap > 0 && defectTotal !== scrap) { setError("جمع ردیف‌های جزئیات ضایعات باید با تعداد ضایعات برابر باشد."); return; }
    setSaving(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/module-records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workDate: form.get("workDate"),
          operatorUserId: currentUser.id,
          operatorName,
          shift: form.get("shift"),
          moduleName: module,
          productName,
          workOrder: `WO-${productName}`,
          totalCount: total,
          healthyCount: healthy,
          repairedCount: repaired,
          repairPendingCount: repairPending,
          washingCount: washing,
          returnedCount: returned,
          scrapCount: scrap,
          startTime,
          endTime,
          actualMinutes,
          downtimeMinutes,
          downtimeReason: form.get("downtimeReason"),
          scrapDetails: defectRows.filter((row) => Number(row.count) > 0),
          performanceMinPerHour: performanceStandard?.minPerHour || 0,
          performanceMaxPerHour: performanceStandard?.maxPerHour || 0,
          notes: form.get("notes"),
        }),
      });
      const data = await response.json() as { record?: { id?: string }; error?: string };
      if (!response.ok) throw new Error(data.error || "ثبت فرم انجام نشد.");
      setSavedId(data.record?.id || "ثبت جدید");
      await onSaved();
      window.setTimeout(() => setSavedId(""), 4500);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "ثبت فرم انجام نشد.");
    } finally {
      setSaving(false);
    }
  };

  const requestModuleCorrection = async (record: ModuleRecord) => {
    const reason = window.prompt("علت اصلاحیه را ثبت کنید. فرم اصلی تغییر نمی‌کند و این اصلاحیه با تاریخ، ساعت و نام کاربر ذخیره می‌شود:");
    if (!reason?.trim()) return;
    const details = window.prompt("شرح مقدار یا اطلاعات صحیح (اختیاری):", "") || "";
    const response = await fetch("/api/form-corrections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sourceType: "module", sourceId: record.id, reason, correctionData: { details } }) });
    const data = await response.json() as { error?: string };
    if (!response.ok) { setError(data.error || "ثبت اصلاحیه انجام نشد."); return; }
    setSavedId("اصلاحیه با سابقه ثبت شد"); window.setTimeout(() => setSavedId(""), 4000);
  };

  return (
    <section className="form-page">
      <div className="welcome-row compact"><div><p className="eyebrow">فرم روزانه اپراتور</p><h1>ثبت آمار ماژول</h1><p className="muted">هر ثبت متعلق به یک ماژول، یک اپراتور و یک بازه کاری است.</p></div><span className="draft-chip">● پیش‌نویس خودکار</span></div>
      <div className="module-layout">
        <form className="panel module-form" onSubmit={submit}>
          <div className="form-section-head"><span>۱</span><div><h3>مشخصات کار</h3><p>ماژول انجام‌شده را انتخاب کنید.</p></div></div>
          <div className="fields four">
            <JalaliDatePicker label="تاریخ" name="workDate" defaultValue={toJalaliString(new Date())} />
            <label>محصول<select value={productName} onChange={(event) => { setProductName(event.target.value); setModule(""); }} required><option value="">انتخاب محصول</option>{moduleProducts.map((product) => <option key={product.id} value={product.name}>{product.name}</option>)}</select></label>
            <label>پرسنل مونتاژ<select name="operatorName" value={operatorName} onChange={(event) => setOperatorName(event.target.value)} required><option value="">{assemblyOperators.length ? "انتخاب پرسنل" : "ابتدا فهرست پرسنل را تعریف کنید"}</option>{assemblyOperators.map((person) => <option key={person.id} value={person.fullName}>{person.fullName} · {person.personnelNo}</option>)}</select></label>
            <label>شیفت<select name="shift" defaultValue={shifts.find((shift) => Boolean(shift.isActive))?.code || "1"}>{shifts.filter((shift) => Boolean(shift.isActive)).map((shift) => <option value={shift.code} key={shift.id}>{shift.name} · {shift.startTime} تا {shift.endTime}</option>)}</select></label>
          </div>
          <label className="full-field">نام ماژول<select value={module} onChange={(e) => setModule(e.target.value)} required disabled={!productName || !moduleOptions.length}><option value="">{productName ? moduleOptions.length ? "انتخاب ماژول" : "برای این محصول هنوز ماژول تعریف نشده" : "ابتدا محصول را انتخاب کنید"}</option>{moduleOptions.map((item) => { const standard = performanceStandards.find((row) => row.moduleName === item); return <option key={item} value={item}>{item}{standard ? ` · استاندارد ${standard.minPerHour} تا ${standard.maxPerHour} در ساعت` : ""}</option>; })}</select></label>
          <div className="context-strip"><span>محصول مرتبط</span><b>{productName || "انتخاب نشده"}</b><span>ماژول‌های قابل انتخاب</span><b>{formatNumber(moduleOptions.length)} مورد</b></div>

          <div className="form-section-head separated"><span>۲</span><div><h3>آمار تولید</h3><p>تعداد قطعات این بازه کاری را وارد کنید.</p></div></div>
          <div className="fields four numeric-fields">
            <label>تعداد کل<input type="number" min="0" value={total} onChange={(e) => setTotal(+e.target.value)} /></label>
            <label className="healthy">تعداد سالم<input type="number" min="0" value={healthy} onChange={(e) => setHealthy(+e.target.value)} /></label>
            <label>نیازمند تعمیر<input type="number" min="0" value={repairPending} onChange={(e) => setRepairPending(+e.target.value)} /></label>
            <label>تعمیری اصلاح‌شده<input type="number" min="0" value={repaired} onChange={(e) => setRepaired(+e.target.value)} /></label>
            <label className="scrap">ضایعات<input type="number" min="0" value={scrap} onChange={(e) => setScrap(+e.target.value)} /></label>
            <label>تعداد شست‌وشو<input type="number" min="0" value={washing} onChange={(e) => setWashing(+e.target.value)} /></label>
            <label>تعداد برگشتی<input type="number" min="0" value={returned} onChange={(e) => setReturned(+e.target.value)} /></label>
          </div>
          <div className={`balance-check ${healthy + repairPending + repaired + scrap === total ? "ok" : "bad"}`}><span>{healthy + repairPending + repaired + scrap === total ? "✓" : "!"}</span><div><b>{healthy + repairPending + repaired + scrap === total ? "تراز تعداد صحیح است" : "جمع مقادیر با تعداد کل برابر نیست"}</b><small>سالم + نیازمند تعمیر + تعمیری اصلاح‌شده + ضایعات = {formatNumber(healthy + repairPending + repaired + scrap)}</small></div><strong>بازده {yieldRate.toLocaleString("fa-IR")}٪</strong></div>

          <div className="form-section-head separated"><span>۳</span><div><h3>زمان و توقف</h3><p>زمان خالص کارکرد از زمان حضور جدا ثبت می‌شود.</p></div></div>
          <div className="fields three"><label>ساعت شروع<input name="startTime" type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} required /></label><label>ساعت پایان<input name="endTime" type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} required /></label><label>کارکرد مفید (دقیقه)<input name="actualMinutes" type="number" value={actualMinutes} readOnly aria-readonly="true" /><small className="table-subline">پایان − شروع − توقف</small></label></div>
          <div className="fields two"><label>مدت توقف (دقیقه)<input name="downtimeMinutes" type="number" min="0" value={downtimeMinutes || ""} onChange={(event) => setDowntimeMinutes(Math.max(0, Number(event.target.value)))} /></label><label>علت توقف<select name="downtimeReason" defaultValue=""><option value="">بدون توقف</option><option>تنظیم دستگاه</option><option>کمبود قطعه</option><option>انتظار QC</option><option>استراحت</option><option>سایر</option></select></label></div>
          <div className={`balance-check ${performanceResult === "داخل بازه" ? "ok" : performanceResult === "ثبت ساعت مفید لازم است" ? "" : "bad"}`}><span>◷</span><div><b>ارزیابی عملکرد با ساعت مفید</b><small>{performanceStandard ? `خروجی محاسبه‌شده (سالم + تعمیری): ${formatNumber(performanceOutput)} · بازه مجاز این زمان: ${formatNumber(Math.round(expectedMinimum))} تا ${formatNumber(Math.round(expectedMaximum))}` : "برای این ماژول هنوز استاندارد تاریخی تعریف نشده است."}</small></div><strong>{performanceResult}</strong></div>

          <div className="form-section-head separated"><span>۴</span><div><h3>جزئیات ضایعات</h3><p>قطعه، تعداد و علت ضایعات قابل رهگیری است.</p></div></div>
          {defectRows.map((row, index) => <div className="defect-row detailed" key={index}><select value={row.part} onChange={(event) => setDefectRows((all) => all.map((item, i) => i === index ? { ...item, part: event.target.value } : item))}>{defectParts.map((part) => <option key={part}>{part}</option>)}</select><input type="number" min="0" value={row.count} onChange={(event) => setDefectRows((all) => all.map((item, i) => i === index ? { ...item, count: Number(event.target.value) } : item))} aria-label={`تعداد ضایعات ${index + 1}`} /><select value={row.reason} onChange={(event) => setDefectRows((all) => all.map((item, i) => i === index ? { ...item, reason: event.target.value } : item))}>{scrapReasonOptions.map((reason) => <option key={reason}>{reason}</option>)}</select><input value={row.detail} onChange={(event) => setDefectRows((all) => all.map((item, i) => i === index ? { ...item, detail: event.target.value } : item))} placeholder="شرح دقیق عیب / محل خرابی" /><button type="button" onClick={() => setDefectRows((all) => all.length > 1 ? all.filter((_, i) => i !== index) : all)} aria-label="حذف ردیف">×</button></div>)}
          <div className={`form-hint ${scrap === defectTotal ? "" : "form-error"}`}>جمع جزئیات ضایعات: {formatNumber(defectTotal)} از {formatNumber(scrap)}</div>
          <button type="button" className="add-row" onClick={() => setDefectRows((all) => [...all, { part: defectParts[0] || "سایر", count: 0, reason: "سایر", detail: "" }])}>＋ افزودن ردیف ضایعات</button>
          <label className="full-field note-field">توضیحات اپراتور<textarea name="notes" placeholder="در صورت نیاز توضیح تکمیلی بنویسید…" /></label>
          {error && <div className="form-error">{error}</div>}
          <div className="form-actions"><button type="button" className="secondary" onClick={(event) => saveDraft(event.currentTarget.form!)}>ذخیره پیش‌نویس</button><button className="primary" type="submit" disabled={saving || healthy + repairPending + repaired + scrap !== total || (scrap > 0 && defectTotal !== scrap)}>{saving ? "در حال ذخیره…" : "ثبت نهایی فرم"}</button></div>
        </form>
        <aside className="side-summary">
          <article className="panel summary-card"><p className="eyebrow">خلاصه ثبت</p><h3>{module}</h3><dl><div><dt>کل تولید</dt><dd>{formatNumber(total)}</dd></div><div><dt>خروجی قابل قبول</dt><dd className="green-text">{formatNumber(healthy + repaired)}</dd></div><div><dt>ضایعات</dt><dd className="red-text">{formatNumber(scrap)}</dd></div><div><dt>بازده</dt><dd>{yieldRate.toLocaleString("fa-IR")}٪</dd></div></dl></article>
          <article className="panel help-card"><span>i</span><div><b>قاعده ثبت فرم</b><p>اگر اپراتور در یک روز روی دو ماژول کار کرد، برای هر ماژول یک ثبت جدا ایجاد می‌کند.</p></div></article>
        </aside>
      </div>
      <article className="panel table-panel recent-records"><div className="panel-head"><div><h3>سوابق ثبت‌شده</h3><p>فرم اصلی قفل است؛ اصلاحیه با تاریخ، ساعت و کاربر ثبت می‌شود.</p></div><span className="badge blue">{formatNumber(records.length)} ثبت</span></div><div className="responsive-table"><table><thead><tr><th>تاریخ</th><th>ماژول</th><th>اپراتور</th><th>کل</th><th>سالم</th><th>ضایعات</th><th>کارکرد واقعی</th><th>اصلاحیه</th></tr></thead><tbody>{records.length ? records.slice(0, 10).map((record) => <tr key={record.id}><td>{record.workDate}</td><td><b>{record.moduleName}</b></td><td>{record.operatorName}</td><td>{formatNumber(record.totalCount)}</td><td className="green-text">{formatNumber(record.healthyCount + record.repairedCount)}</td><td className="red-text">{formatNumber(record.scrapCount)}</td><td>{formatNumber(record.actualMinutes)} دقیقه</td><td>{(currentUser.roleTitle.includes("مدیر تولید") || record.operatorUserId === currentUser.id) ? <button type="button" className="row-edit" onClick={() => void requestModuleCorrection(record)}>ثبت اصلاحیه</button> : "—"}</td></tr>) : <tr><td colSpan={8} className="empty-cell">هنوز فرمی ثبت نشده است.</td></tr>}</tbody></table></div></article>
      {savedId && <div className="toast"><span>✓</span><div><b>فرم در پایگاه داده ذخیره شد</b><small>شناسه ثبت: {savedId}</small></div></div>}
    </section>
  );
}

function ProductionPlan({ plans, loading, currentUser, products, revisions, onChanged }: { plans: ProductionPlanRecord[]; loading: boolean; currentUser: FactoryUser; products: CatalogProduct[]; revisions: BomRevision[]; onChanged: () => Promise<void> }) {
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedCode, setSavedCode] = useState("");
  const [planLines, setPlanLines] = useState([{ key: "line-1", productId: "", targetCount: "", priority: "normal" }]);
  const latestPlan = plans[0];
  const today = new Date();
  const due = new Date(today);
  due.setDate(due.getDate() + 30);
  const activeProducts = products.filter((product) => Boolean(product.isActive));
  const canEditPlan = (currentUser.roleTitle.includes("مدیر تولید") || /برنامه.?ریزی/.test(currentUser.roleTitle)) && userCan(currentUser, "plan", "edit");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/production-plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create-batch",
          planMonth: form.get("planMonth"),
          startDate: form.get("startDate"),
          dueDate: form.get("dueDate"),
          lines: planLines.map((line) => ({ productName: activeProducts.find((product) => product.id === line.productId)?.name || "", targetCount: line.targetCount, priority: line.priority })),
          notes: form.get("notes"),
          createdByUserId: currentUser.id,
          createdByName: currentUser.displayName,
        }),
      });
      const data = await response.json() as { batchCode?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "ثبت برنامه انجام نشد.");
      setSavedCode(data.batchCode || "برنامه جدید");
      formElement.reset();
      setPlanLines([{ key: `line-${Date.now()}`, productId: activeProducts[0]?.id || "", targetCount: "", priority: "normal" }]);
      setShowForm(false);
      await onChanged();
      window.setTimeout(() => setSavedCode(""), 4000);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "ثبت برنامه انجام نشد.");
    } finally {
      setSaving(false);
    }
  };

  const editPlan = async (plan: ProductionPlanRecord) => {
    const targetCount = window.prompt("تعداد هدف جدید", String(plan.targetCount));
    if (targetCount === null) return;
    const startDate = window.prompt("تاریخ شروع شمسی", plan.startDate);
    if (startDate === null) return;
    const dueDate = window.prompt("تاریخ پایان شمسی", plan.dueDate);
    if (dueDate === null) return;
    const notes = window.prompt("توضیحات اصلاح", plan.notes || "");
    if (notes === null) return;
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/production-plans", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "update", planId: plan.id, targetCount, startDate, dueDate, priority: plan.priority, notes }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "اصلاح برنامه انجام نشد.");
      setSavedCode(`اصلاح ${plan.planCode}`); await onChanged(); window.setTimeout(() => setSavedCode(""), 4000);
    } catch (editError) { setError(editError instanceof Error ? editError.message : "اصلاح برنامه انجام نشد."); }
    finally { setSaving(false); }
  };

  const closePlan = async (plan: ProductionPlanRecord) => {
    if (!window.confirm(`برنامه ${plan.planCode} بسته شود؟ پس از بستن از محاسبات فعال PPC و MRP خارج می‌شود.`)) return;
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/production-plans", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "close", planId: plan.id }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "بستن برنامه انجام نشد.");
      setSavedCode(`بستن ${plan.planCode}`); await onChanged(); window.setTimeout(() => setSavedCode(""), 4000);
    } catch (closeError) { setError(closeError instanceof Error ? closeError.message : "بستن برنامه انجام نشد."); }
    finally { setSaving(false); }
  };

  const exportPlans = () => {
    const rows = plans.map((plan) => ({
      "کد برنامه": plan.planCode,
      "کد برنامه ماهانه": plan.planBatchCode || plan.planCode,
      "ماه": plan.planMonth,
      "محصول": plan.productName,
      "تعداد هدف": plan.targetCount,
      "تاریخ شروع شمسی": normalizeJalaliDate(plan.startDate),
      "مهلت پایان شمسی": normalizeJalaliDate(plan.dueDate),
      "اولویت": plan.priority,
      "ثبت‌کننده": plan.createdByName,
      "وضعیت": plan.status === "closed" ? "بسته" : plan.dueDate < toJalaliString(new Date()) ? "سررسید گذشته" : "فعال",
    }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "برنامه تولید");
    XLSX.writeFile(workbook, `BPA-production-plans-${toJalaliString(new Date()).replaceAll("/", "-")}.xlsx`);
  };

  return (
    <section>
      <div className="welcome-row compact"><div><p className="eyebrow">از برنامه ماهانه تا دستور تولید</p><h1>برنامه تولید</h1><p className="muted">برنامه پس از پایان مهلت خودکار حذف یا بسته نمی‌شود؛ با وضعیت «سررسید گذشته» باقی می‌ماند و از ویرایش با سابقه می‌توانید مهلت را تمدید کنید.</p></div><div className="page-actions no-print"><button className="secondary" onClick={exportPlans} disabled={!plans.length}>خروجی Excel</button><button className="secondary" onClick={() => window.print()} disabled={!plans.length}>چاپ / ذخیره PDF</button><button className="primary" onClick={() => { setShowForm(!showForm); setError(""); }}>{showForm ? "بستن فرم" : "＋ برنامه جدید"}</button></div></div>

      {showForm && <form className="panel production-plan-form" onSubmit={submit}>
        <div className="panel-head"><div><h3>ثبت برنامه ماهانه جدید</h3><p>یک برنامه ماهانه می‌تواند چند محصول داشته باشد؛ هر محصول یک ردیف برنامه مستقل و قابل‌پیگیری خواهد داشت.</p></div><span className="badge blue">ثبت‌کننده: {currentUser.displayName}</span></div>
        <div className="fields three">
          <JalaliMonthPicker />
          <JalaliDatePicker label="تاریخ شروع" name="startDate" defaultValue={toJalaliString(today)} />
          <JalaliDatePicker label="مهلت پایان" name="dueDate" defaultValue={toJalaliString(due)} />
        </div>
        <div className="plan-lines"><div className="plan-lines-head"><b>ردیف‌های محصولات برنامه</b><small>در این مرحله فقط محصول و تعداد برنامه ثبت می‌شود؛ BOM و Lot در گردش تولید و بسته‌بندی تعیین می‌شوند.</small></div>{planLines.map((line, index) => <div className="plan-product-row" key={line.key}><b>{index + 1}</b><label>محصول<select value={line.productId} onChange={(event) => setPlanLines((current) => current.map((item) => item.key === line.key ? { ...item, productId: event.target.value } : item))} required><option value="">انتخاب محصول</option>{activeProducts.map((product) => <option key={product.id} value={product.id}>{product.name} · {product.code}</option>)}</select></label><label>تعداد هدف<input type="number" min="1" value={line.targetCount} onChange={(event) => setPlanLines((current) => current.map((item) => item.key === line.key ? { ...item, targetCount: event.target.value } : item))} placeholder="مثلاً ۲۵۰۰" required /></label><label>اولویت<select value={line.priority} onChange={(event) => setPlanLines((current) => current.map((item) => item.key === line.key ? { ...item, priority: event.target.value } : item))}><option value="normal">عادی</option><option value="high">بالا</option><option value="urgent">فوری</option></select></label><button type="button" className="row-delete" disabled={planLines.length === 1} onClick={() => setPlanLines((current) => current.filter((item) => item.key !== line.key))}>حذف</button></div>)}<button type="button" className="add-row" onClick={() => setPlanLines((current) => [...current, { key: `line-${Date.now()}`, productId: "", targetCount: "", priority: "normal" }])}>＋ افزودن محصول به برنامه</button></div>
        <label className="full-field note-field">توضیحات برنامه<textarea name="notes" placeholder="توضیح، اولویت مشتری یا نکته مدیریتی…" /></label>
        {error && <div className="form-error">{error}</div>}
        <div className="form-actions"><button type="button" className="secondary" onClick={() => setShowForm(false)}>انصراف</button><button type="submit" className="primary" disabled={saving}>{saving ? "در حال ذخیره…" : "ثبت برنامه تولید"}</button></div>
      </form>}

      <section className="kpi-grid plan-kpis">
        <article className="kpi-card"><span>تعداد برنامه‌های ثبت‌شده</span><strong>{formatNumber(plans.length)}</strong><small>بدون داده نمایشی</small></article>
        <article className="kpi-card"><span>ماه آخرین برنامه</span><strong className="plan-text-value">{latestPlan?.planMonth || "—"}</strong><small>{latestPlan ? `شروع ${normalizeJalaliDate(latestPlan.startDate)}` : "—"}</small></article>
        <article className="kpi-card"><span>مهلت پایان</span><strong className="plan-text-value">{latestPlan ? normalizeJalaliDate(latestPlan.dueDate) : "—"}</strong><small>{latestPlan ? "در انتظار ساخت دستور تولید" : "—"}</small></article>
      </section>

      <article className="panel table-panel"><div className="panel-head"><div><h3>برنامه‌های تولید ثبت‌شده</h3><p>در سررسید، برنامه حذف نمی‌شود و «سررسید گذشته» می‌ماند؛ می‌توانید آن را تمدید یا پس از تعیین تکلیف دستی ببندید.</p></div><span className={`badge ${plans.length ? "green" : "neutral"}`}>{loading ? "در حال دریافت…" : `${formatNumber(plans.length)} ردیف`}</span></div><div className="responsive-table"><table><thead><tr><th>کد برنامه / ردیف</th><th>ماه / محصول</th><th>تعداد هدف</th><th>بازه برنامه</th><th>ثبت‌کننده</th><th>وضعیت</th>{canEditPlan && <th>اقدام</th>}</tr></thead><tbody>{plans.length ? plans.map((plan) => { const overdue = plan.status === "active" && plan.dueDate < toJalaliString(new Date()); return <tr key={plan.id}><td><b>{plan.planBatchCode || plan.planCode}</b><small className="table-subline">{plan.planBatchCode ? `ردیف: ${plan.planCode.slice(-2)}` : "برنامه تک‌محصولی"}</small></td><td><b>{plan.productName}</b><small className="table-subline">{plan.planMonth}</small></td><td>{formatNumber(plan.targetCount)}</td><td>{normalizeJalaliDate(plan.startDate)}<small className="table-subline">تا {normalizeJalaliDate(plan.dueDate)}</small></td><td>{plan.createdByName}</td><td><span className={`status ${plan.status === "closed" ? "done" : overdue ? "pending" : "active"}`}>{plan.status === "closed" ? "بسته" : overdue ? "سررسید گذشته" : "فعال"}</span></td>{canEditPlan && <td><div className="page-actions">{plan.status === "active" && <button type="button" className="row-edit" onClick={() => void editPlan(plan)}>{overdue ? "تمدید / اصلاح" : "ویرایش با سابقه"}</button>}{plan.status === "active" && <button type="button" className="row-delete" onClick={() => void closePlan(plan)}>بستن برنامه</button>}</div></td>}</tr>; }) : <tr><td colSpan={canEditPlan ? 7 : 6} className="empty-cell">هیچ برنامه‌ای ثبت نشده است. روی «برنامه جدید» بزنید.</td></tr>}</tbody></table></div></article>
      {error && !showForm && <div className="form-error">{error}</div>}
      {savedCode && <div className="toast"><span>✓</span><div><b>برنامه تولید ذخیره شد</b><small>کد برنامه: {savedCode}</small></div></div>}
    </section>
  );
}

const bomRows = [
  ["شفت سایز ۱۰", "ماندرن", "AL-LY12", "۱", "عدد"],
  ["تیغ سایز ۱۰", "ماندرن", "420J2", "۱", "عدد"],
  ["پین", "ماندرن", "SS303", "۲", "عدد"],
  ["فنر پین", "ماندرن", "—", "۲", "عدد"],
  ["فنر وسط", "ماندرن", "—", "۱", "عدد"],
  ["فنر کلید", "ماندرن", "—", "۱", "عدد"],
  ["فنر قفل کانولا", "کانولا", "—", "۸", "عدد"],
  ["سیلیکون سایز ۱۰", "کانولا", "LSR Valve 1", "۲", "عدد"],
  ["سیلیکون ۴ تکه", "التراسونیک", "Valve 3", "۸", "عدد"],
  ["سیلیکون کف", "التراسونیک", "Valve 2", "۲", "عدد"],
  ["سیلیکون کامل کوچک", "التراسونیک", "Valve 4", "۲", "عدد"],
  ["ABS", "مواد اولیه تزریق", "757K", "۴۶٫۹۳", "گرم"],
  ["پلی‌کربنات PC121", "مواد اولیه تزریق", "121R", "۶۸٫۰۶", "گرم"],
  ["PE", "مواد اولیه تزریق", "LDPE-MG70", "۳٫۸۱", "گرم"],
  ["TPE", "مواد اولیه تزریق", "—", "۱۶٫۳", "گرم"],
  ["مستربچ", "مواد اولیه تزریق", "—", "۲۹٫۱۱", "گرم"],
  ["روغن سیلیکون", "مواد مصرفی", "—", "۰٫۴", "گرم"],
  ["حلال پلی‌کربنات", "مواد مصرفی", "—", "۰٫۱۹", "cc"],
  ["پاکت چاپ‌دار سایز ۱۰", "بسته‌بندی کلین‌روم", "عرض ۲۰", "۱", "عدد"],
  ["جعبه سایز ۱۰", "بسته‌بندی ثانویه", "—", "۱/۶", "عدد"],
  ["کارتن مادر سایز ۱۰", "بسته‌بندی ثانویه", "—", "۱/۷۲", "عدد"],
  ["لیبل اصالت کالا", "بسته‌بندی ثانویه", "—", "۱", "عدد"],
  ["لیبل سایز کارتن مادر", "بسته‌بندی ثانویه", "—", "۱", "عدد"],
  ["لیبل ۴ تکه", "بسته‌بندی ثانویه", "—", "۱", "عدد"],
] as const;

function ProductionOrdersView({ currentUser, users, plans, products, revisions, orders, onChanged }: { currentUser: FactoryUser; users: FactoryUser[]; plans: ProductionPlanRecord[]; products: CatalogProduct[]; revisions: BomRevision[]; orders: ProductionOrder[]; onChanged: () => Promise<void> }) {
  const activePlans = plans.filter((plan) => plan.status === "active");
  const [selectedPlanId, setSelectedPlanId] = useState(activePlans[0]?.id || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const selectedPlan = activePlans.find((plan) => plan.id === selectedPlanId) || activePlans[0];
  const selectedProduct = catalogProductForPlan(products, selectedPlan?.productName || "");
  const matchingRevisions = revisions.filter((revision) => revision.productId === selectedProduct?.id).sort((a, b) => b.revisionNo - a.revisionNo);
  const canCreate = /مدیر تولید|برنامه.?ریزی/.test(currentUser.roleTitle) && userCan(currentUser, "work-orders", "record");
  const canClose = /مدیر تولید|برنامه.?ریزی|سرپرست تولید|کمک.?سرپرست تولید/.test(currentUser.roleTitle);
  const executors = users.filter((person) => Boolean(person.isActive) && /سرپرست تولید|کمک.?سرپرست تولید/.test(person.roleTitle));
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setError(""); setMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const response = await fetch("/api/production-orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ planId: selectedPlan?.id, bomRevisionId: form.get("bomRevisionId"), workDate: form.get("workDate"), targetCount: form.get("targetCount"), responsibleName: form.get("responsibleName"), notes: form.get("notes") }) });
      const data = await response.json() as { order?: ProductionOrder; error?: string };
      if (!response.ok) throw new Error(data.error || "ثبت دستور تولید انجام نشد.");
      setMessage(`دستور ${data.order?.orderCode || "جدید"} ثبت شد.`); formElement.reset(); await onChanged();
    } catch (submitError) { setError(submitError instanceof Error ? submitError.message : "ثبت دستور تولید انجام نشد."); }
    finally { setSaving(false); }
  };
  const closeOrder = async (id: string) => { await fetch("/api/production-orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "close", id }) }); await onChanged(); };
  return <section><div className="welcome-row compact"><div><p className="eyebrow">خردکردن برنامه ماهانه توسط PPC</p><h1>ابلاغ دستور تولید</h1><p className="muted">مدیر برنامه ماهانه را ثبت می‌کند؛ PPC تعداد را با نسخه BOM تقسیم و برای سرپرست تولید به‌عنوان مجری ابلاغ می‌کند.</p></div><span className="revision-chip">{canCreate ? "کارپوشه PPC" : "کارپوشه مجری"}</span></div>
    {canCreate && <form className="panel production-plan-form" onSubmit={submit}><div className="panel-head"><div><h3>خردکردن و ابلاغ برنامه</h3><p>جمع ابلاغ‌ها نمی‌تواند از هدف برنامه ماهانه بیشتر شود و نسخه BOM هر ابلاغ ثابت می‌ماند.</p></div></div><div className="fields three"><label>محصول از برنامه ماهانه<select value={selectedPlan?.id || ""} onChange={(event) => setSelectedPlanId(event.target.value)} required><option value="">انتخاب برنامه</option>{activePlans.map((plan) => <option value={plan.id} key={plan.id}>{plan.productName} · {plan.planMonth} · هدف {formatNumber(plan.targetCount)}</option>)}</select></label><label>BOM مصرفی<select name="bomRevisionId" required disabled={!matchingRevisions.length}><option value="">{matchingRevisions.length ? "انتخاب BOM" : "BOM تعریف نشده"}</option>{matchingRevisions.map((revision) => <option value={revision.id} key={revision.id}>{revision.bomName || `BOM ${revision.revisionNo}`}</option>)}</select></label><JalaliDatePicker label="تاریخ اجرا" name="workDate" defaultValue={toJalaliString(new Date())} /></div><div className="fields two"><label>تعداد این ابلاغ<input name="targetCount" type="number" min="1" required /></label><label>مجری تولید<select name="responsibleName" defaultValue={executors.find((person) => person.username === "yazdan")?.displayName || ""} required><option value="">انتخاب مجری</option>{executors.map((person) => <option key={person.id}>{person.displayName}</option>)}</select></label></div><label className="full-field note-field">توضیحات ابلاغ<textarea name="notes" placeholder="اولویت، شیفت یا توضیح اجرایی PPC" /></label>{error && <div className="form-error">{error}</div>}{message && <div className="profile-success">{message}</div>}<div className="form-actions"><button className="primary" disabled={saving || !activePlans.length || !matchingRevisions.length || !executors.length}>{saving ? "در حال ثبت…" : "ثبت و ابلاغ به مجری"}</button></div></form>}
    <article className="panel table-panel"><div className="panel-head"><div><h3>ابلاغ‌های ثبت‌شده</h3><p>مجری محصول، تعداد و BOM همان ابلاغ را می‌بیند و پس از پایان آن را می‌بندد.</p></div><span className="badge blue">{formatNumber(orders.length)} ابلاغ</span></div><div className="responsive-table"><table><thead><tr><th>کد ابلاغ</th><th>تاریخ</th><th>محصول</th><th>BOM</th><th>تعداد</th><th>مجری</th><th>PPC</th><th>وضعیت</th></tr></thead><tbody>{orders.length ? orders.map((order) => <tr key={order.id}><td><b>{order.orderCode}</b><small className="table-subline">{order.planCode}</small></td><td>{order.workDate}</td><td>{order.productName}</td><td>BOM {order.bomRevisionNo}</td><td>{formatNumber(order.targetCount)}</td><td>{order.responsibleName}</td><td>{order.createdByName}</td><td>{order.status === "released" ? canClose ? <button type="button" className="row-edit" onClick={() => void closeOrder(order.id)}>بستن ابلاغ</button> : <span className="status active">در اجرا</span> : <span className="status done">بسته</span>}</td></tr>) : <tr><td colSpan={8} className="empty-cell">هنوز ابلاغی ثبت نشده است.</td></tr>}</tbody></table></div></article>
  </section>;
}

function parseBomQuantity(value: string) {
  const normalized = value.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).replace(/[٫,]/g, ".").trim();
  if (normalized.includes("/")) {
    const [numerator, denominator] = normalized.split("/").map(Number);
    return denominator ? numerator / denominator : 0;
  }
  return Number(normalized) || 0;
}

function normalizeMaterialKey(value: string) {
  return value.toLowerCase().replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).replaceAll("‌", " ").replace(/[^a-z0-9آ-ی]+/g, "");
}

function calculateMaterialNeeds(plans: ProductionPlanRecord[], products: CatalogProduct[], revisions: BomRevision[], lines: BomLine[], items: InventoryItem[]) {
  const grouped = new Map<string, { itemName: string; unit: string; required: number; plans: string[]; products: string[] }>();
  for (const plan of plans.filter((item) => item.status === "active")) {
    const product = catalogProductForPlan(products, plan.productName);
    const revision = revisions.filter((item) => item.productId === product?.id).sort((a, b) => (a.status === "active" ? -1 : 0) - (b.status === "active" ? -1 : 0) || b.revisionNo - a.revisionNo)[0];
    if (!revision) continue;
    for (const line of lines.filter((item) => item.bomRevisionId === revision.id)) {
      const perUnit = parseBomQuantity(line.quantity);
      if (!perUnit) continue;
      const unit = line.unit || (line.quantity.match(/[آ-یa-zA-Z]+(?:\s*[آ-یa-zA-Z]+)?/)?.[0] || "واحد");
      const key = `${normalizeMaterialKey(line.itemName)}-${normalizeMaterialKey(unit)}`;
      const current = grouped.get(key) || { itemName: line.itemName, unit, required: 0, plans: [], products: [] };
      current.required += perUnit * Number(plan.targetCount || 0);
      if (!current.plans.includes(plan.planCode)) current.plans.push(plan.planCode);
      if (!current.products.includes(plan.productName)) current.products.push(plan.productName);
      grouped.set(key, current);
    }
  }
  return Array.from(grouped.values()).map((need) => {
    const itemKey = normalizeMaterialKey(need.itemName);
    const stock = items.filter((item) => { const key = normalizeMaterialKey(item.itemName); return key.includes(itemKey) || itemKey.includes(key); }).reduce((sum, item) => sum + Number(item.currentQty || 0), 0);
    const key = `${need.itemName}-${need.unit}`;
    return { ...need, stock, shortage: Math.max(0, need.required - stock), needed: need.required, onHand: stock, plan: { id: key, productName: need.products.join("، ") }, line: { id: key, itemName: need.itemName, unit: need.unit } };
  }).sort((a, b) => b.shortage - a.shortage || a.itemName.localeCompare(b.itemName, "fa"));
}

function isAssemblyBomLine(line: BomLine) {
  const value = `${line.section} ${line.itemName}`;
  return !/مواد اولیه|تزریق|پلیمر|گرانول|مستربچ|پیگمنت|مصرفی|بسته.?بندی|لیبل|جعبه|کارتن|تایوک|Tyvek/i.test(value);
}

function CleanroomRequestsView({ currentUser, orders, bomLines, warehouses, inventoryItems, requests, history, onChanged }: {
  currentUser: FactoryUser; orders: ProductionOrder[]; bomLines: BomLine[]; warehouses: Warehouse[]; inventoryItems: InventoryItem[];
  requests: CleanroomMaterialRequest[]; history: CleanroomRequestHistory[]; onChanged: () => Promise<void>;
}) {
  const openOrders = orders.filter((order) => order.status === "released" && !requests.some((request) => request.productionOrderId === order.id && request.status !== "cancelled"));
  const [orderId, setOrderId] = useState("");
  const [selectedLineIds, setSelectedLineIds] = useState<string[]>([]);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [deliveryDraft, setDeliveryDraft] = useState<Record<string, { inventoryItemId: string; quantity: string }>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const selectedOrder = openOrders.find((order) => order.id === orderId);
  const suggestedLines = bomLines.filter((line) => line.bomRevisionId === selectedOrder?.bomRevisionId && isAssemblyBomLine(line));
  const cleanroom = warehouses.find((warehouse) => warehouse.code === "WH-CLEAN") || warehouses.find((warehouse) => warehouse.warehouseType === "cleanroom");
  const cleanroomItems = inventoryItems.filter((item) => item.warehouseId === cleanroom?.id);
  const canCreate = /سرپرست تولید|کمک.?سرپرست تولید/.test(currentUser.roleTitle);
  const canDeliver = currentUser.roleTitle.includes("انبار کلین‌روم") || currentUser.roleTitle.includes("سرپرست انبارها");

  const chooseOrder = (id: string) => {
    setOrderId(id);
    const order = openOrders.find((item) => item.id === id);
    const lines = bomLines.filter((line) => line.bomRevisionId === order?.bomRevisionId && isAssemblyBomLine(line));
    setSelectedLineIds(lines.map((line) => line.id));
    setQuantities(Object.fromEntries(lines.map((line) => [line.id, String(Math.round(parseBomQuantity(line.quantity) * Number(order?.targetCount || 0) * 1000) / 1000)])));
  };

  const createRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setError(""); setMessage("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/cleanroom-material-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create", productionOrderId: orderId, neededDate: form.get("neededDate"), notes: form.get("notes"), lines: selectedLineIds.map((bomLineId) => ({ bomLineId, requestedQty: quantities[bomLineId] })) }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "ثبت درخواست انجام نشد.");
      setMessage("درخواست قطعات کلین‌روم ثبت و برای مسئول انبار ارسال شد."); setOrderId(""); await onChanged();
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : "ثبت درخواست انجام نشد."); }
    finally { setSaving(false); }
  };

  const deliver = async (request: CleanroomMaterialRequest) => {
    setSaving(true); setError(""); setMessage("");
    try {
      const fulfillments = request.lines.map((line) => ({ lineId: line.id, inventoryItemId: deliveryDraft[line.id]?.inventoryItemId || "", quantity: deliveryDraft[line.id]?.quantity || "" }));
      const response = await fetch("/api/cleanroom-material-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "deliver", requestId: request.id, deliveryDate: toJalaliString(new Date()), fulfillments, comment: "تحویل دستی قطعات به مونتاژ" }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "ثبت تحویل انجام نشد.");
      setMessage("مقدار تحویل ثبت و موجودی کلین‌روم به‌روزرسانی شد."); setDeliveryDraft({}); await onChanged();
    } catch (deliveryError) { setError(deliveryError instanceof Error ? deliveryError.message : "ثبت تحویل انجام نشد."); }
    finally { setSaving(false); }
  };

  const statusLabel: Record<string, string> = { requested: "در انتظار تحویل", partially_delivered: "تحویل ناقص", delivered: "تحویل کامل", cancelled: "لغو شده" };
  return <section><div className="welcome-row compact"><div><p className="eyebrow">اتصال BOM، دستور تولید و موجودی</p><h1>درخواست قطعات از انبار کلین‌روم</h1><p className="muted">سرپرست تولید درخواست را از روی BOM می‌سازد؛ مسئول کلین‌روم قلم واقعی موجودی و تعداد تحویلی را دستی ثبت می‌کند.</p></div><span className="revision-chip">{canCreate ? "ثبت درخواست" : canDeliver ? "کارپوشه تحویل" : "مشاهده مدیریتی"}</span></div>
    {canCreate && <form className="panel production-plan-form" onSubmit={createRequest}><div className="panel-head"><div><h3>درخواست جدید مونتاژ</h3><p>اقلام غیرمونتاژی مثل پلیمر، مواد تزریق و بسته‌بندی از پیشنهاد خودکار کنار گذاشته شده‌اند.</p></div></div><div className="fields two"><label>دستور تولید<select value={orderId} onChange={(event) => chooseOrder(event.target.value)} required><option value="">انتخاب دستور باز</option>{openOrders.map((order) => <option key={order.id} value={order.id}>{order.orderCode} · {order.productName} · {formatNumber(order.targetCount)} عدد · BOM {order.bomRevisionNo}</option>)}</select></label><JalaliDatePicker label="تاریخ نیاز" name="neededDate" defaultValue={toJalaliString(new Date())} /></div>{selectedOrder && <div className="responsive-table"><table><thead><tr><th>انتخاب</th><th>ماژول / گروه</th><th>قطعه</th><th>کد</th><th>مصرف BOM</th><th>تعداد درخواستی</th></tr></thead><tbody>{suggestedLines.length ? suggestedLines.map((line) => <tr key={line.id}><td><input type="checkbox" checked={selectedLineIds.includes(line.id)} onChange={(event) => setSelectedLineIds((ids) => event.target.checked ? [...ids, line.id] : ids.filter((id) => id !== line.id))} /></td><td>{line.section || "—"}</td><td><b>{line.itemName}</b></td><td>{line.itemCode || "—"}</td><td>{line.quantity} {line.unit}</td><td><input className="table-input" type="number" min="0.001" step="0.001" value={quantities[line.id] || ""} onChange={(event) => setQuantities((values) => ({ ...values, [line.id]: event.target.value }))} disabled={!selectedLineIds.includes(line.id)} /></td></tr>) : <tr><td colSpan={6} className="empty-cell">در BOM این دستور، ردیف مونتاژی قابل پیشنهاد پیدا نشد.</td></tr>}</tbody></table></div>}<label className="full-field note-field">توضیحات درخواست<textarea name="notes" placeholder="اولویت یا توضیح مونتاژ" /></label><div className="form-actions"><button className="primary" disabled={saving || !selectedLineIds.length}>{saving ? "در حال ثبت…" : "ارسال درخواست به کلین‌روم"}</button></div></form>}
    {error && <div className="form-error">{error}</div>}{message && <div className="profile-success">{message}</div>}
    <div className="request-board">{requests.map((request) => <article className="panel table-panel" key={request.id}><div className="panel-head"><div><h3>{request.requestNo} · {request.productName}</h3><p>{request.orderCode} · نیاز: {request.neededDate} · درخواست‌کننده: {request.requestedByName}</p></div><span className={`status ${request.status === "delivered" ? "done" : "active"}`}>{statusLabel[request.status]}</span></div><div className="responsive-table"><table><thead><tr><th>گروه</th><th>قطعه</th><th>درخواست</th><th>تحویل‌شده</th><th>مصرف مونتاژ</th>{canDeliver && request.status !== "delivered" && <><th>قلم موجودی کلین‌روم</th><th>تحویل جدید</th></>}</tr></thead><tbody>{request.lines.map((line) => { const remaining = Math.max(0, Number(line.requestedQty) - Number(line.deliveredQty)); const usable = Math.max(0, Number(line.deliveredQty) - Number(line.consumedQty || 0)); const automaticItem = cleanroomItems.find((item) => item.itemName.includes(line.itemName) || line.itemName.includes(item.itemName)); const draft = deliveryDraft[line.id] || { inventoryItemId: automaticItem?.id || "", quantity: "" }; return <tr key={line.id}><td>{line.section || "—"}</td><td><b>{line.itemName}</b><small className="table-subline">{line.itemCode || "بدون کد"}</small></td><td>{formatNumber(line.requestedQty)} {line.unit}</td><td>{formatNumber(line.deliveredQty)}<small className="table-subline">مانده تحویل: {formatNumber(remaining)}</small></td><td>{formatNumber(line.consumedQty || 0)}<small className="table-subline">قابل مصرف: {formatNumber(usable)}</small></td>{canDeliver && request.status !== "delivered" && <><td><select value={draft.inventoryItemId} onChange={(event) => setDeliveryDraft((all) => ({ ...all, [line.id]: { ...draft, inventoryItemId: event.target.value } }))}><option value="">انتخاب قلم واقعی</option>{cleanroomItems.map((item) => <option key={item.id} value={item.id}>{item.itemName} · موجودی {formatNumber(item.currentQty)} {item.unit} · Lot {item.lotNumber || "—"}</option>)}</select></td><td><input className="table-input" type="number" min="0" max={remaining} step="0.001" value={draft.quantity} onChange={(event) => setDeliveryDraft((all) => ({ ...all, [line.id]: { ...draft, quantity: event.target.value } }))} placeholder={String(remaining)} /></td></>}</tr>; })}</tbody></table></div>{canDeliver && request.status !== "delivered" && <div className="form-actions"><button type="button" className="primary" disabled={saving} onClick={() => void deliver(request)}>ثبت تحویل دستی</button></div>}</article>)}</div>
    <article className="panel table-panel"><div className="panel-head"><div><h3>تاریخچه درخواست و تحویل</h3><p>هر ثبت و تحویل با کاربر و زمان نگهداری می‌شود.</p></div><span className="badge blue">{formatNumber(history.length)} رویداد</span></div><div className="responsive-table"><table><thead><tr><th>زمان</th><th>درخواست</th><th>عملیات</th><th>شرح</th><th>کاربر</th></tr></thead><tbody>{history.length ? history.slice(0, 100).map((entry) => <tr key={entry.id}><td>{normalizeJalaliDate(entry.createdAt)}</td><td>{requests.find((request) => request.id === entry.requestId)?.requestNo || "—"}</td><td>{entry.action === "created" ? "ثبت درخواست" : entry.action === "delivered" ? "تحویل کامل" : "تحویل ناقص"}</td><td>{entry.detail}</td><td>{entry.createdByName}</td></tr>) : <tr><td colSpan={5} className="empty-cell">هنوز رویدادی ثبت نشده است.</td></tr>}</tbody></table></div></article>
  </section>;
}

function isPackagingBomLine(line: BomLine) {
  return /بسته.?بندی|لیبل|جعبه|کارتن|تایوک|Tyvek|پاکت/i.test(`${line.section} ${line.itemName}`);
}

function PackagingView({ currentUser, sources, batches, bomLines, warehouses, inventoryItems, onChanged }: {
  currentUser: FactoryUser; sources: PackagingSource[]; batches: PackagingBatch[]; bomLines: BomLine[];
  warehouses: Warehouse[]; inventoryItems: InventoryItem[]; onChanged: () => Promise<void>;
}) {
  const availableSources = sources.filter((source) => Number(source.remainingReleaseQty) > 0 && Number(source.currentQty) > 0);
  const [sourceId, setSourceId] = useState("");
  const [packedQty, setPackedQty] = useState(0);
  const [scrapQty, setScrapQty] = useState(0);
  const [draft, setDraft] = useState<Record<string, { inventoryItemId: string; quantity: string }>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const selectedSource = availableSources.find((source) => source.id === sourceId);
  const packagingLines = bomLines.filter((line) => line.bomRevisionId === selectedSource?.bomRevisionId && isPackagingBomLine(line));
  const packagingWarehouse = warehouses.find((warehouse) => warehouse.code === "WH-PACK");
  const packagingItems = inventoryItems.filter((item) => item.warehouseId === packagingWarehouse?.id && item.id !== selectedSource?.sourceInventoryItemId && Number(item.currentQty) > 0);
  const canCreate = currentUser.roleTitle.includes("بسته‌بندی") && userCan(currentUser, "packaging", "record");

  const chooseSource = (id: string) => { setSourceId(id); setPackedQty(0); setScrapQty(0); setDraft({}); setError(""); };
  const updatePackedQty = (value: number) => {
    const safeValue = Math.max(0, value); setPackedQty(safeValue);
    setDraft((current) => Object.fromEntries(packagingLines.map((line) => [line.id, { inventoryItemId: current[line.id]?.inventoryItemId || "", quantity: String(Math.round(parseBomQuantity(line.quantity) * safeValue * 1000) / 1000) }])));
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setError(""); setMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const response = await fetch("/api/packaging-batches", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sourceReleaseId: sourceId, packagingDate: form.get("packagingDate"), finalLot: form.get("finalLot"), packagingCounter: form.get("packagingCounter"), deliveredQty: form.get("deliveredQty"), boxConsumedQty: form.get("boxConsumedQty"), boxScrapQty: form.get("boxScrapQty"), cartonConsumedQty: form.get("cartonConsumedQty"), cartonScrapQty: form.get("cartonScrapQty"), packedQty, scrapQty, notes: form.get("notes"), consumptions: packagingLines.map((line) => ({ bomLineId: line.id, inventoryItemId: draft[line.id]?.inventoryItemId || "", quantity: draft[line.id]?.quantity || "" })) }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "ثبت بسته‌بندی انجام نشد.");
      setMessage("بچ بسته‌بندی ثبت شد و خروجی برای QC نهایی ارسال گردید."); setSourceId(""); setPackedQty(0); setScrapQty(0); setDraft({}); await onChanged();
    } catch (submitError) { setError(submitError instanceof Error ? submitError.message : "ثبت بسته‌بندی انجام نشد."); }
    finally { setSaving(false); }
  };
  const statusLabel: Record<string, string> = { pending_qc: "در انتظار QC نهایی", qc_approved: "تأیید QC؛ آماده انبار نهایی", qc_rejected: "رد QC", received: "وارد محصول نهایی شد", pending_final_qc: "در انتظار QC نهایی" };
  return <section><div className="welcome-row compact"><div><p className="eyebrow">تکمیل محصول و ردیابی Lot</p><h1>ثبت بسته‌بندی محصول</h1><p className="muted">محصول مونتاژشده از بچ دریافت‌شده انتخاب می‌شود؛ مصرف تایوک، لیبل، جعبه و کارتن از موجودی واقعی کم و خروجی برای QC نهایی ارسال می‌شود.</p></div><span className="revision-chip">{canCreate ? "ثبت خانم دانش" : "مشاهده مدیریتی"}</span></div>
    {canCreate && <form className="panel production-plan-form" onSubmit={submit}><div className="panel-head"><div><h3>بچ بسته‌بندی جدید</h3><p>منبع فقط بچ مونتاژی است که QC شده و وارد انبار بسته‌بندی شده باشد.</p></div></div><div className="fields four"><label>بچ مونتاژ دریافت‌شده<select value={sourceId} onChange={(event) => chooseSource(event.target.value)} required><option value="">انتخاب بچ</option>{availableSources.map((source) => <option key={source.id} value={source.id}>{source.releaseNo} · {source.productName} · Lot {source.lotNumber} · مانده {formatNumber(Math.min(source.remainingReleaseQty, source.currentQty))}</option>)}</select></label><JalaliDatePicker label="تاریخ بسته‌بندی" name="packagingDate" defaultValue={toJalaliString(new Date())} /><label>کانتر بسته‌بندی<input name="packagingCounter" /></label><label>Lot محصول نهایی<input key={selectedSource?.id || "no-source"} name="finalLot" defaultValue={selectedSource?.lotNumber || ""} required /></label></div><div className="fields four"><label>تعداد تحویلی از مونتاژ<input name="deliveredQty" type="number" min="1" defaultValue={selectedSource?.remainingReleaseQty || ""} required /></label><label>تعداد بسته‌بندی‌شده<input type="number" min="1" max={selectedSource ? Math.min(selectedSource.remainingReleaseQty, selectedSource.currentQty) : undefined} value={packedQty || ""} onChange={(event) => updatePackedQty(Number(event.target.value))} required /></label><label>ضایعات بسته‌بندی<input type="number" min="0" value={scrapQty || ""} onChange={(event) => setScrapQty(Math.max(0, Number(event.target.value)))} /></label><label>نسخه BOM<input value={selectedSource ? `BOM ${selectedSource.bomRevisionNo}` : "—"} disabled /></label></div><div className="fields four"><label>جعبه مصرفی<input name="boxConsumedQty" type="number" min="0" /></label><label>ضایعات جعبه<input name="boxScrapQty" type="number" min="0" /></label><label>کارتن مصرفی<input name="cartonConsumedQty" type="number" min="0" /></label><label>ضایعات کارتن<input name="cartonScrapQty" type="number" min="0" /></label></div>{selectedSource && <div className="responsive-table"><table><thead><tr><th>گروه</th><th>قلم BOM</th><th>مصرف استاندارد</th><th>قلم واقعی انبار بسته‌بندی</th><th>مصرف واقعی</th></tr></thead><tbody>{packagingLines.length ? packagingLines.map((line) => { const row = draft[line.id] || { inventoryItemId: "", quantity: "" }; return <tr key={line.id}><td>{line.section}</td><td><b>{line.itemName}</b><small className="table-subline">{line.itemCode || "بدون کد"}</small></td><td>{line.quantity} {line.unit}</td><td><select value={row.inventoryItemId} onChange={(event) => setDraft((all) => ({ ...all, [line.id]: { ...row, inventoryItemId: event.target.value } }))} required><option value="">انتخاب موجودی</option>{packagingItems.map((item) => <option key={item.id} value={item.id}>{item.itemName} · Lot {item.lotNumber || "—"} · مانده {formatNumber(item.currentQty)} {item.unit}</option>)}</select></td><td><input className="table-input" type="number" min="0.001" step="0.001" value={row.quantity} onChange={(event) => setDraft((all) => ({ ...all, [line.id]: { ...row, quantity: event.target.value } }))} required /></td></tr>; }) : <tr><td colSpan={5} className="empty-cell">در BOM این محصول اقلام بسته‌بندی تعریف نشده است.</td></tr>}</tbody></table></div>}<label className="full-field note-field">توضیحات<textarea name="notes" placeholder="مغایرت چاپ، لیبل، جعبه یا توضیحات بچ" /></label>{error && <div className="form-error">{error}</div>}<div className="form-actions"><button className="primary" disabled={saving || !selectedSource || !packedQty || !packagingLines.length}>{saving ? "در حال ثبت…" : "ثبت و ارسال برای QC نهایی"}</button></div></form>}
    {error && !canCreate && <div className="form-error">{error}</div>}{message && <div className="profile-success">{message}</div>}
    <article className="panel table-panel"><div className="panel-head"><div><h3>سوابق بچ‌های بسته‌بندی</h3><p>مصرف اقلام، Lot اولیه و نهایی و وضعیت QC غیرقابل حذف نگهداری می‌شود.</p></div><span className="badge blue">{formatNumber(batches.length)} بچ</span></div><div className="responsive-table"><table><thead><tr><th>بچ</th><th>محصول / BOM</th><th>Lot اولیه → نهایی</th><th>سالم / ضایعات</th><th>اقلام مصرفی</th><th>ثبت‌کننده</th><th>وضعیت</th></tr></thead><tbody>{batches.length ? batches.map((batch) => <tr key={batch.id}><td><b>{batch.batchNo}</b><small className="table-subline">{batch.packagingDate}</small></td><td>{batch.productName}<small className="table-subline">BOM {batch.bomRevisionNo}</small></td><td>{batch.sourceLot} → <b>{batch.finalLot}</b></td><td className="green-text">{formatNumber(batch.packedQty)}<small className="table-subline red-text">ضایعات: {formatNumber(batch.scrapQty)}</small></td><td>{batch.consumptions.map((item) => `${item.itemName}: ${formatNumber(item.quantity)} ${item.unit}`).join("، ")}</td><td>{batch.createdByName}</td><td><span className={`status ${batch.status === "received" ? "done" : batch.status === "qc_rejected" ? "pending" : "active"}`}>{statusLabel[batch.status] || batch.status}</span></td></tr>) : <tr><td colSpan={7} className="empty-cell">هنوز بچ بسته‌بندی ثبت نشده است.</td></tr>}</tbody></table></div></article>
  </section>;
}

function SterileDispatchView({ items, dispatches, canCreate, onChanged }: {
  items: InventoryItem[]; dispatches: SterileDispatch[]; canCreate: boolean; onChanged: () => Promise<void>;
}) {
  const [itemId, setItemId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const selectedItem = items.find((item) => item.id === itemId);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setError(""); setMessage("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/sterile-dispatches", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        inventoryItemId: itemId, quantity: form.get("quantity"), dispatchDate: form.get("dispatchDate"),
        dispatchTime: form.get("dispatchTime"), destinationName: form.get("destinationName"),
        waybillNo: form.get("waybillNo"), recipientName: form.get("recipientName"),
        driverName: form.get("driverName"), vehiclePlate: form.get("vehiclePlate"), notes: form.get("notes"),
      }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "ثبت خروج از کارخانه انجام نشد.");
      formElement.reset(); setItemId(""); setMessage("حواله خروج ثبت شد؛ موجودی محصول نهایی کاهش یافت و گردش کارخانه برای این مقدار پایان یافت."); await onChanged();
    } catch (submitError) { setError(submitError instanceof Error ? submitError.message : "ثبت خروج از کارخانه انجام نشد."); }
    finally { setSaving(false); }
  };
  return <section>
    <div className="welcome-row compact"><div><p className="eyebrow">آخرین مرحله گردش داخل کارخانه</p><h1>خروج محصول نهایی برای استریل</h1><p className="muted">این فرم فقط خروج از کارخانه را ثبت می‌کند. پیگیری، برگشت و نتیجه استریل در دفتر مرکزی انجام می‌شود.</p></div><span className="revision-chip">پایان گردش کارخانه</span></div>
    {canCreate && <form className="panel production-plan-form" onSubmit={submit}><div className="panel-head"><div><h3>حواله خروج جدید</h3><p>محصول فقط از موجودی تأییدشده انبار محصول نهایی و بر اساس Lot انتخاب می‌شود.</p></div></div>
      <div className="fields three"><label>محصول و Lot<select value={itemId} onChange={(event) => setItemId(event.target.value)} required><option value="">انتخاب موجودی محصول نهایی</option>{items.map((item) => <option key={item.id} value={item.id}>{item.itemName} · Lot {item.lotNumber || "—"} · موجودی {formatNumber(item.currentQty)} {item.unit}</option>)}</select></label><label>تعداد خروج<input name="quantity" type="number" min={selectedItem?.unit === "عدد" ? 1 : 0.001} max={selectedItem?.currentQty} step={selectedItem?.unit === "عدد" ? 1 : 0.001} required /></label><JalaliDatePicker label="تاریخ خروج" name="dispatchDate" defaultValue={toJalaliString(new Date())} /><label>ساعت خروج<input name="dispatchTime" type="time" /></label><label>مقصد استریل<input name="destinationName" placeholder="نام مرکز استریل" required /></label><label>تحویل‌گیرنده<input name="recipientName" placeholder="نام شخص یا شرکت حمل" required /></label></div>
      <div className="fields three"><label>شماره حواله / بارنامه<input name="waybillNo" /></label><label>نام راننده<input name="driverName" /></label><label>پلاک خودرو<input name="vehiclePlate" /></label></div>
      <label className="full-field note-field">توضیحات<textarea name="notes" placeholder="شرایط تحویل، تعداد کارتن یا توضیح تکمیلی" /></label>{error && <div className="form-error">{error}</div>}<div className="form-actions"><button className="primary" disabled={saving || !selectedItem}>{saving ? "در حال ثبت…" : "ثبت خروج و کسر موجودی"}</button></div>
    </form>}
    {error && !canCreate && <div className="form-error">{error}</div>}{message && <div className="profile-success">{message}</div>}
    <article className="panel table-panel"><div className="panel-head"><div><h3>دفتر حواله‌های خروج برای استریل</h3><p>سوابق ثبت‌شده حذف نمی‌شوند و برای دفتر مرکزی قابل گزارش‌گیری هستند.</p></div><span className="badge blue">{formatNumber(dispatches.length)} حواله</span></div><div className="responsive-table"><table><thead><tr><th>حواله</th><th>تاریخ و ساعت</th><th>محصول / Lot</th><th>مقدار</th><th>مقصد / تحویل‌گیرنده</th><th>حمل</th><th>ثبت‌کننده</th><th>وضعیت</th></tr></thead><tbody>{dispatches.length ? dispatches.map((dispatch) => <tr key={dispatch.id}><td><b>{dispatch.dispatchNo}</b><small className="table-subline">{dispatch.waybillNo ? `بارنامه ${dispatch.waybillNo}` : "بدون بارنامه"}</small></td><td>{dispatch.dispatchDate}<small className="table-subline">{dispatch.dispatchTime || "ساعت ثبت نشده"}</small></td><td><b>{dispatch.itemName}</b><small className="table-subline">Lot: {dispatch.lotNumber || "—"}</small></td><td>{formatNumber(dispatch.quantity)} {dispatch.unit}</td><td>{dispatch.destinationName}<small className="table-subline">تحویل: {dispatch.recipientName}</small></td><td>{dispatch.driverName || "—"}<small className="table-subline">{dispatch.vehiclePlate || "پلاک ثبت نشده"}</small></td><td>{dispatch.createdByName}</td><td><span className="status done">خارج‌شده؛ پایان کارخانه</span></td></tr>) : <tr><td colSpan={8} className="empty-cell">هنوز خروجی برای استریل ثبت نشده است.</td></tr>}</tbody></table></div></article>
  </section>;
}

function LegacyBomView({ currentUser, products, revisions, lines, onChanged }: { currentUser: FactoryUser; products: CatalogProduct[]; revisions: BomRevision[]; lines: BomLine[]; onChanged: () => Promise<void> }) {
  const [query, setQuery] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [notice, setNotice] = useState("");
  const isManager = currentUser.roleTitle.includes("مدیر تولید");
  const selectedProduct = products.find((product) => product.id === selectedProductId) || products.find((product) => product.code === "BPD-10") || products[0];
  const productRevisions = revisions.filter((revision) => revision.productId === selectedProduct?.id);
  const activeRevision = productRevisions.find((revision) => revision.status === "active") || productRevisions[0];
  const rows = lines.filter((line) => line.bomRevisionId === activeRevision?.id && `${line.section} ${line.itemName} ${line.itemCode}`.includes(query));
  useEffect(() => { if (!selectedProductId && selectedProduct) setSelectedProductId(selectedProduct.id); }, [selectedProduct, selectedProductId]);
  const mutate = async (payload: Record<string, unknown>) => { const response = await fetch("/api/catalog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }); const data = await response.json() as { error?: string }; if (!response.ok) throw new Error(data.error || "ذخیره انجام نشد."); await onChanged(); };
  const addProduct = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const formElement = event.currentTarget; const form = new FormData(formElement); try { await mutate({ action: "create-product", code: form.get("code"), name: form.get("name"), variant: form.get("variant") }); setNotice("محصول جدید ثبت شد؛ سپس نسخه BOM آن را ایجاد کنید."); formElement.reset(); } catch (error) { setNotice(error instanceof Error ? error.message : "ثبت محصول انجام نشد."); } };
  const addRevision = async () => { if (!selectedProduct) return; const sourceName = window.prompt("مرجع نسخه جدید BOM (مثلاً نام کاردکس):", ""); if (sourceName === null) return; try { await mutate({ action: "create-revision", productId: selectedProduct.id, sourceName, notes: "نسخه جدید توسط مدیر تولید" }); setNotice("نسخه جدید ساخته شد؛ اقلام آن را وارد کنید."); } catch (error) { setNotice(error instanceof Error ? error.message : "ایجاد نسخه انجام نشد."); } };
  const addLine = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); if (!activeRevision) return; const formElement = event.currentTarget; const form = new FormData(formElement); try { await mutate({ action: "add-line", bomRevisionId: activeRevision.id, section: form.get("section"), itemName: form.get("itemName"), itemCode: form.get("itemCode"), quantity: form.get("quantity"), unit: form.get("unit") }); setNotice("قلم به نسخه فعال BOM اضافه شد."); formElement.reset(); } catch (error) { setNotice(error instanceof Error ? error.message : "ثبت قلم انجام نشد."); } };
  const quickAddLine = async () => { if (!activeRevision) { setNotice("ابتدا BOM نسخه فعال را ایجاد کنید."); return; } const section = window.prompt("گروه قلم:", ""); if (section === null) return; const itemName = window.prompt("شرح قلم:", ""); if (!itemName?.trim()) return; const itemCode = window.prompt("کد یا گرید:", "") || ""; const quantity = window.prompt("مقدار مصرف:", "") || ""; const unit = window.prompt("واحد:", "عدد") || ""; try { await mutate({ action: "add-line", bomRevisionId: activeRevision.id, section, itemName, itemCode, quantity, unit }); setNotice("ردیف جدید به BOM فعال اضافه شد."); } catch (error) { setNotice(error instanceof Error ? error.message : "ثبت قلم انجام نشد."); } };
  const editLine = async (line: BomLine) => { const section = window.prompt("گروه:", line.section); if (section === null) return; const itemName = window.prompt("شرح قلم:", line.itemName); if (!itemName?.trim()) return; const itemCode = window.prompt("کد / گرید:", line.itemCode); if (itemCode === null) return; const quantity = window.prompt("مقدار مصرف:", line.quantity); if (quantity === null) return; const unit = window.prompt("واحد:", line.unit); if (unit === null) return; try { await mutate({ action: "update-line", lineId: line.id, section, itemName, itemCode, quantity, unit }); setNotice("ردیف BOM ویرایش شد."); } catch (error) { setNotice(error instanceof Error ? error.message : "ویرایش ردیف انجام نشد."); } };
  const deleteLine = async (line: BomLine) => { if (!window.confirm(`ردیف «${line.itemName}» از BOM نسخه فعال حذف شود؟`)) return; try { await mutate({ action: "delete-line", lineId: line.id }); setNotice("ردیف از BOM حذف شد."); } catch (error) { setNotice(error instanceof Error ? error.message : "حذف ردیف انجام نشد."); } };
  return <section><div className="welcome-row compact"><div><p className="eyebrow">کاتالوگ محصول و BOM نسخه‌ای</p><h1>{selectedProduct ? `BOM ${selectedProduct.name}` : "BOM محصولات"}</h1><p className="muted">هر نسخه به‌صورت مستقل نگهداری می‌شود؛ ساخت یا تغییر BOM فقط برای مدیر تولید فعال است.</p></div><span className="revision-chip">{activeRevision ? `نسخه ${activeRevision.revisionNo}` : "نیازمند کاردکس"}</span></div><div className="bom-layout"><article className="panel bom-tree"><div className="panel-head"><div><h3>محصولات</h3><p>محصول موردنظر را انتخاب کنید.</p></div></div><div className="tree">{products.map((product) => <button type="button" className={`tree-node level-0 ${selectedProduct?.id === product.id ? "active" : ""}`} key={product.id} onClick={() => setSelectedProductId(product.id)}><span>{product.bomStatus === "ready" ? "✓" : "!"}</span><b>{product.name}</b><small>{product.code} · {product.variant} · {product.bomStatus === "ready" ? "BOM آماده" : "کاردکس لازم"}</small></button>)}</div></article><article className="panel bom-table"><div className="panel-head"><div><h3>اقلام نسخه فعال</h3><p>{activeRevision?.sourceName || "برای این مدل هنوز کاردکس وارد نشده است."}</p></div><input className="search" placeholder="جست‌وجوی قلم…" value={query} onChange={(e) => setQuery(e.target.value)} /></div><div className="responsive-table"><table><thead><tr><th>گروه</th><th>شرح قلم</th><th>کد / گرید</th><th>مقدار مصرف</th>{isManager && <th>عملیات</th>}</tr></thead><tbody>{rows.length ? rows.map((row) => <tr key={row.id}><td>{row.section}</td><td><b>{row.itemName}</b></td><td>{row.itemCode || "—"}</td><td>{row.quantity} {row.unit}</td>{isManager && <td><button type="button" className="row-edit" onClick={() => void editLine(row)}>ویرایش</button><button type="button" className="row-edit" onClick={() => void deleteLine(row)}>حذف</button></td>}</tr>) : <tr><td colSpan={isManager ? 5 : 4} className="empty-cell">برای این محصول BOM آماده نیست. لطفاً کاردکس یا نسخه BOM را ثبت کنید.</td></tr>}</tbody></table></div><div className="bom-foot"><span>{rows.length.toLocaleString("fa-IR")} قلم در نسخه فعال</span><b>{activeRevision ? `ثبت‌کننده نسخه: ${activeRevision.createdByName}` : ""}</b></div></article></div>{isManager && <div className="warehouse-admin-grid"><form className="panel warehouse-form" onSubmit={addProduct}><div className="panel-head"><div><h3>تعریف محصول</h3><p>این بخش برای افزودن محصول جدید فعال است.</p></div></div><div className="fields two"><label>کد محصول<input name="code" placeholder="مثلاً BPO-10" required /></label><label>نام محصول<input name="name" placeholder="مثلاً تروکار 10 اپتیک" required /></label><label>گونه<select name="variant"><option>سینگل</option><option>دوقلو</option><option>اپتیک</option><option>سایر</option></select></label></div><div className="form-actions"><button className="secondary" type="submit">ثبت محصول</button></div></form><article className="panel warehouse-form"><div className="panel-head"><div><h3>نسخه‌بندی و تکمیل BOM</h3><p>نسخه قبل بایگانی می‌شود و سابقه آن باقی می‌ماند.</p></div></div><div className="form-actions"><button type="button" className="secondary" onClick={() => void addRevision()} disabled={!selectedProduct}>ایجاد BOM نسخه جدید</button></div>{activeRevision && <form className="fields four" onSubmit={addLine}><label>گروه<input name="section" placeholder="مواد اولیه" /></label><label>شرح قلم<input name="itemName" required /></label><label>کد<input name="itemCode" /></label><label>مقدار<input name="quantity" required /></label><label>واحد<input name="unit" placeholder="عدد / گرم" /></label><div className="form-actions"><button className="primary" type="submit">افزودن قلم</button></div></form>}</article></div>}{notice && <div className="toast"><span>✓</span><div><b>{notice}</b></div></div>}</section>;
}

function BomView({ currentUser, products, revisions, lines, onChanged }: { currentUser: FactoryUser; products: CatalogProduct[]; revisions: BomRevision[]; lines: BomLine[]; onChanged: () => Promise<void> }) {
  const [query, setQuery] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [notice, setNotice] = useState("");
  const isManager = currentUser.roleTitle.includes("مدیر تولید") || currentUser.id === "usr-ghavamzadeh" || currentUser.username === "ghavamzadeh";
  const selectedProduct = products.find((product) => product.id === selectedProductId) || products.find((product) => product.code === "BPD-10") || products[0];
  const productRevisions = revisions.filter((revision) => revision.productId === selectedProduct?.id);
  const activeRevision = productRevisions.find((revision) => revision.status === "active") || productRevisions[0];
  const rows = lines.filter((line) => line.bomRevisionId === activeRevision?.id && `${line.section} ${line.itemName} ${line.itemCode}`.includes(query));

  useEffect(() => { if (!selectedProductId && selectedProduct) setSelectedProductId(selectedProduct.id); }, [selectedProduct, selectedProductId]);
  const mutate = async (payload: Record<string, unknown>) => {
    const response = await fetch("/api/catalog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const data = await response.json() as { error?: string };
    if (!response.ok) throw new Error(data.error || "ذخیره انجام نشد.");
    await onChanged();
  };
  const addProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await mutate({ action: "create-product", code: form.get("code"), name: form.get("name"), variant: form.get("variant") });
      setNotice("محصول جدید ثبت شد؛ اکنون می‌توانید برای آن BOM بسازید.");
      formElement.reset();
    } catch (error) { setNotice(error instanceof Error ? error.message : "ثبت محصول انجام نشد."); }
  };
  const addRevision = async () => {
    if (!selectedProduct) return;
    const bomName = window.prompt("نام BOM جدید:", `BOM ${productRevisions.length + 1}`);
    if (!bomName?.trim()) return;
    const sourceName = window.prompt("مرجع / نام کاردکس (اختیاری):", "");
    if (sourceName === null) return;
    try {
      await mutate({ action: "create-revision", productId: selectedProduct.id, bomName, sourceName, notes: "نسخه جدید توسط مدیر تولید" });
      setNotice(`«${bomName}» ساخته شد و نسخه فعال محصول است.`);
    } catch (error) { setNotice(error instanceof Error ? error.message : "ایجاد BOM انجام نشد."); }
  };
  const editRevision = async () => {
    if (!activeRevision) return;
    const bomName = window.prompt("نام BOM:", activeRevision.bomName || `BOM ${activeRevision.revisionNo}`);
    if (!bomName?.trim()) return;
    const sourceName = window.prompt("مرجع / نام کاردکس:", activeRevision.sourceName);
    if (sourceName === null) return;
    const notes = window.prompt("یادداشت:", activeRevision.notes);
    if (notes === null) return;
    try {
      await mutate({ action: "update-revision", revisionId: activeRevision.id, bomName, sourceName, notes });
      setNotice("نام و مشخصات BOM ویرایش شد.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "ویرایش BOM انجام نشد."); }
  };
  const deleteRevision = async () => {
    if (!activeRevision || !window.confirm(`BOM «${activeRevision.bomName || activeRevision.revisionNo}» و تمام ردیف‌هایش حذف شود؟`)) return;
    try {
      await mutate({ action: "delete-revision", revisionId: activeRevision.id });
      setNotice("BOM حذف شد؛ اگر نسخه دیگری وجود داشته باشد، آخرین نسخه فعال شد.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "حذف BOM انجام نشد."); }
  };
  const deleteProduct = async () => {
    if (!selectedProduct || !window.confirm(`محصول «${selectedProduct.name}» و همه BOMهای آن حذف شود؟ سوابق تولید ثبت‌شده حذف نمی‌شوند.`)) return;
    try {
      await mutate({ action: "delete-product", productId: selectedProduct.id });
      setSelectedProductId("");
      setNotice("محصول و BOMهای آن از کاتالوگ حذف شد.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "حذف محصول انجام نشد."); }
  };
  const addLine = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!activeRevision) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await mutate({ action: "add-line", bomRevisionId: activeRevision.id, section: form.get("section"), itemName: form.get("itemName"), itemCode: form.get("itemCode"), quantity: form.get("quantity"), unit: form.get("unit") });
      setNotice("قلم به BOM فعال اضافه شد."); formElement.reset();
    } catch (error) { setNotice(error instanceof Error ? error.message : "ثبت قلم انجام نشد."); }
  };
  const editLine = async (line: BomLine) => {
    const section = window.prompt("گروه:", line.section); if (section === null) return;
    const itemName = window.prompt("شرح قلم:", line.itemName); if (!itemName?.trim()) return;
    const itemCode = window.prompt("کد / گرید:", line.itemCode); if (itemCode === null) return;
    const quantity = window.prompt("مقدار مصرف:", line.quantity); if (quantity === null) return;
    const unit = window.prompt("واحد:", line.unit); if (unit === null) return;
    try { await mutate({ action: "update-line", lineId: line.id, section, itemName, itemCode, quantity, unit }); setNotice("ردیف BOM ویرایش شد."); }
    catch (error) { setNotice(error instanceof Error ? error.message : "ویرایش ردیف انجام نشد."); }
  };
  const deleteLine = async (line: BomLine) => {
    if (!window.confirm(`ردیف «${line.itemName}» حذف شود؟`)) return;
    try { await mutate({ action: "delete-line", lineId: line.id }); setNotice("ردیف از BOM حذف شد."); }
    catch (error) { setNotice(error instanceof Error ? error.message : "حذف ردیف انجام نشد."); }
  };

  return <section>
    <div className="welcome-row compact"><div><p className="eyebrow">کاتالوگ محصول و BOM نسخه‌ای</p><h1>{selectedProduct ? `BOM ${selectedProduct.name}` : "BOM محصولات"}</h1><p className="muted">هر نسخه مستقل نگهداری می‌شود؛ حذف، فقط تنظیمات کاتالوگ را پاک می‌کند و سوابق ثبت‌شده باقی می‌ماند.</p></div><span className="revision-chip">{activeRevision ? (activeRevision.bomName || `BOM ${activeRevision.revisionNo}`) : "نیازمند BOM"}</span></div>
    <div className="bom-layout">
      <article className="panel bom-tree"><div className="panel-head"><div><h3>محصولات</h3><p>محصول موردنظر را انتخاب کنید.</p></div></div><div className="tree">{products.map((product) => <button type="button" className={`tree-node level-0 ${selectedProduct?.id === product.id ? "active" : ""}`} key={product.id} onClick={() => setSelectedProductId(product.id)}><span>{product.bomStatus === "ready" ? "✓" : "!"}</span><b>{product.name}</b><small>{product.code} · {product.variant} · {product.bomStatus === "ready" ? "BOM آماده" : "نیازمند BOM"}</small></button>)}</div></article>
      <article className="panel bom-table"><div className="panel-head"><div><h3>{activeRevision ? `اقلام ${activeRevision.bomName || `BOM ${activeRevision.revisionNo}`}` : "اقلام BOM"}</h3><p>{activeRevision?.sourceName || "برای این مدل BOM آماده نشده است."}</p></div><div className="row-actions"><input className="search" placeholder="جست‌وجوی قلم…" value={query} onChange={(e) => setQuery(e.target.value)} />{isManager && activeRevision && <><button type="button" className="row-edit" onClick={() => void editRevision()}>ویرایش نام BOM</button><button type="button" className="row-delete" onClick={() => void deleteRevision()}>حذف BOM</button></>}</div></div>
        <div className="responsive-table"><table><thead><tr><th>گروه</th><th>شرح قلم</th><th>کد / گرید</th><th>مقدار مصرف</th>{isManager && <th>عملیات</th>}</tr></thead><tbody>{rows.length ? rows.map((row) => <tr key={row.id}><td>{row.section}</td><td><b>{row.itemName}</b></td><td>{row.itemCode || "—"}</td><td>{row.quantity} {row.unit}</td>{isManager && <td><button type="button" className="row-edit" onClick={() => void editLine(row)}>ویرایش</button><button type="button" className="row-delete" onClick={() => void deleteLine(row)}>حذف</button></td>}</tr>) : <tr><td colSpan={isManager ? 5 : 4} className="empty-cell">برای این محصول BOM آماده نیست.</td></tr>}</tbody></table></div>
        <div className="bom-foot"><span>{rows.length.toLocaleString("fa-IR")} قلم در نسخه فعال</span><b>{activeRevision ? `ثبت‌کننده: ${activeRevision.createdByName}` : ""}</b></div>
      </article>
    </div>
    {isManager && <div className="warehouse-admin-grid">
      <form className="panel warehouse-form" onSubmit={addProduct}><div className="panel-head"><div><h3>تعریف محصول</h3><p>افزودن محصول جدید به کاتالوگ.</p></div></div><div className="fields two"><label>کد محصول<input name="code" placeholder="مثلاً BPO-10" required /></label><label>نام محصول<input name="name" placeholder="مثلاً تروکار 10 اپتیک" required /></label><label>گونه<select name="variant"><option>سینگل</option><option>دوقلو</option><option>اپتیک</option><option>سایر</option></select></label></div><div className="form-actions"><button className="secondary" type="submit">ثبت محصول</button><button className="row-delete" type="button" onClick={() => void deleteProduct()} disabled={!selectedProduct}>حذف محصول انتخابی</button></div></form>
      <article className="panel warehouse-form"><div className="panel-head"><div><h3>نسخه‌بندی و تکمیل BOM</h3><p>نام BOM را خودتان تعیین یا ویرایش می‌کنید؛ آخرین نسخه، نسخه فعال است.</p></div></div><div className="form-actions"><button type="button" className="secondary" onClick={() => void addRevision()} disabled={!selectedProduct}>ایجاد BOM جدید</button></div>{activeRevision && <form className="fields four" onSubmit={addLine}><label>گروه<input name="section" placeholder="مواد اولیه" /></label><label>شرح قلم<input name="itemName" required /></label><label>کد<input name="itemCode" /></label><label>مقدار<input name="quantity" required /></label><label>واحد<input name="unit" placeholder="عدد / گرم" /></label><div className="form-actions"><button className="primary" type="submit">افزودن قلم</button></div></form>}</article>
    </div>}
    {notice && <div className="toast"><span>✓</span><div><b>{notice}</b></div></div>}
  </section>;
}

function InjectionMaterialRequestsPanel({ currentUser, compact = false, onUpdated }: { currentUser: FactoryUser; compact?: boolean; onUpdated?: (requests: InjectionMaterialRequest[]) => void }) {
  const [requests, setRequests] = useState<InjectionMaterialRequest[]>([]); const [materials, setMaterials] = useState<InjectionMaterial[]>([]);
  const [error, setError] = useState(""); const [saving, setSaving] = useState(false);
  const canCreate = (currentUser.roleTitle.includes("تزریق") || currentUser.roleTitle.includes("مدیر تولید")) && userCan(currentUser, "forms", "record");
  const canWarehouse = (currentUser.roleTitle.includes("انبار") || currentUser.roleTitle.includes("مدیر تولید")) && userCan(currentUser, "warehouse", "approve");
  const load = useCallback(async () => { const response = await fetch("/api/injection-material-requests", { cache: "no-store" }); const data = await response.json() as { requests?: InjectionMaterialRequest[]; materials?: InjectionMaterial[]; error?: string }; if (!response.ok) { setError(data.error || "دریافت درخواست مواد انجام نشد."); return; } setRequests(data.requests || []); setMaterials(data.materials || []); onUpdated?.(data.requests || []); }, [onUpdated]);
  useEffect(() => { void load(); }, [load]);
  const submit = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const formElement = event.currentTarget; const form = new FormData(formElement); setSaving(true); setError(""); try { const response = await fetch("/api/injection-material-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create", requestDate: form.get("requestDate"), machineCode: form.get("machineCode"), moldCode: form.get("moldCode"), partName: form.get("partName"), materialItemId: form.get("materialItemId"), requestedKg: form.get("requestedKg"), colorType: form.get("colorType"), colorName: form.get("colorName"), colorCode: form.get("colorCode"), colorWeightKg: form.get("colorWeightKg"), colorPercent: form.get("colorPercent"), dryingTemperature: form.get("dryingTemperature"), notes: form.get("notes") }) }); const data = await response.json() as { error?: string }; if (!response.ok) throw new Error(data.error || "ثبت درخواست مواد انجام نشد."); formElement.reset(); await load(); } catch (e) { setError(e instanceof Error ? e.message : "ثبت درخواست مواد انجام نشد."); } finally { setSaving(false); } };
  const act = async (row: InjectionMaterialRequest, action: "approve" | "deliver" | "return-remainder") => { const suggested = action === "approve" ? row.requestedKg : action === "deliver" ? row.approvedKg : row.deliveredKg - row.consumedKg; const entered = action === "return-remainder" ? suggested : Number(window.prompt(action === "approve" ? "وزن تأییدشده (kg):" : "وزن تحویلی (kg):", String(suggested))); if (action !== "return-remainder" && (!Number.isFinite(entered) || entered <= 0)) return; setError(""); const response = await fetch("/api/injection-material-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, id: row.id, approvedKg: entered, deliveredKg: entered }) }); const data = await response.json() as { error?: string }; if (!response.ok) { setError(data.error || "عملیات درخواست مواد انجام نشد."); return; } await load(); };
  const statusLabel: Record<string, string> = { requested: "در انتظار تأیید انبار", approved: "تأییدشده", delivered: "تحویل تزریق", in_use: "در حال مصرف", consumed: "مصرف کامل", closed: "بسته / مانده برگشت" };
  return <article className={`panel table-panel injection-material-panel ${compact ? "compact" : ""}`}><div className="panel-head"><div><h3>درخواست روزانه مواد تزریق</h3><p>درخواست سرپرست تزریق، تأیید و تحویل انبار مواد اولیه، مصرف واقعی و برگشت مانده در یک زنجیره ثبت می‌شود.</p></div><span className="badge blue">{formatNumber(requests.length)} درخواست</span></div>
    {canCreate && <form className="warehouse-form" onSubmit={submit}><div className="fields four"><JalaliDatePicker label="تاریخ درخواست" name="requestDate" defaultValue={toJalaliString(new Date())} /><label>دستگاه<select name="machineCode"><option>60 تن</option><option>120-1</option><option>120-2</option></select></label><label>قالب<select name="moldCode" required><option value="">انتخاب قالب</option>{moldOptions.map(([code, name]) => <option key={code} value={code}>{code} — {name}</option>)}</select></label><label>قطعه<input name="partName" required /></label></div><div className="fields four"><label>ماده و Lot<select name="materialItemId" required><option value="">انتخاب از موجودی مواد اولیه</option>{materials.filter((item) => Number(item.currentQty) > 0).map((item) => <option key={item.id} value={item.id}>{item.itemName} · Lot {item.lotNumber || "—"} · {formatNumber(item.currentQty)} {item.unit}</option>)}</select></label><label>وزن درخواستی kg<input name="requestedKg" type="number" min="0.001" step="0.001" required /></label><label>نوع رنگ<select name="colorType"><option value="">بدون رنگ</option><option>پیگمنت</option><option>مستربچ</option></select></label><label>رنگ<select name="colorName"><option value="">—</option>{colorOptions.map((item) => <option key={item}>{item}</option>)}</select></label></div><div className="fields four"><label>کد رنگ<input name="colorCode" /></label><label>وزن رنگ kg<input name="colorWeightKg" type="number" min="0" step="0.001" /></label><label>درصد رنگ<input name="colorPercent" type="number" min="0" step="0.01" /></label><label>دمای خشک‌کن °C<input name="dryingTemperature" type="number" min="0" step="1" /></label></div><label className="full-field">توضیحات<textarea name="notes" /></label><div className="form-actions"><button className="primary" disabled={saving}>{saving ? "در حال ثبت…" : "ارسال درخواست به انبار"}</button></div></form>}
    {error && <div className="form-error">{error}</div>}<div className="responsive-table"><table><thead><tr><th>شماره / تاریخ</th><th>دستگاه / قالب</th><th>قطعه</th><th>ماده / Lot</th><th>درخواست / تحویل / مصرف</th><th>رنگ</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>{requests.length ? requests.map((row) => <tr key={row.id}><td><b>{row.requestNo}</b><small className="table-subline">{normalizeJalaliDate(row.requestDate)}</small></td><td>{row.machineCode}<small className="table-subline">{row.moldCode}</small></td><td>{row.partName}</td><td><b>{row.materialName}</b><small className="table-subline">Lot {row.materialLot || "—"}</small></td><td>{formatNumber(row.requestedKg)} / {formatNumber(row.deliveredKg)} / {formatNumber(row.consumedKg)} kg</td><td>{row.colorType || "—"} {row.colorName || ""}<small className="table-subline">{row.colorPercent ? `${row.colorPercent}%` : ""}</small></td><td><span className={`status ${["consumed", "closed"].includes(row.status) ? "done" : "active"}`}>{statusLabel[row.status] || row.status}</span></td><td><div className="row-actions">{canWarehouse && row.status === "requested" && <button type="button" className="row-edit" onClick={() => void act(row, "approve")}>تأیید وزن</button>}{canWarehouse && row.status === "approved" && <button type="button" className="row-edit" onClick={() => void act(row, "deliver")}>ثبت تحویل</button>}{canWarehouse && ["delivered", "in_use"].includes(row.status) && row.deliveredKg > row.consumedKg && <button type="button" className="secondary small-action" onClick={() => void act(row, "return-remainder")}>برگشت مانده</button>}</div></td></tr>) : <tr><td colSpan={8} className="empty-cell">هنوز درخواست مواد تزریق ثبت نشده است.</td></tr>}</tbody></table></div></article>;
}

function FormsView({ plans, productionOrders, cleanroomRequests, currentUser, records, products, revisions, warehouses, items, onChanged }: { plans: ProductionPlanRecord[]; productionOrders: ProductionOrder[]; cleanroomRequests: CleanroomMaterialRequest[]; currentUser: FactoryUser; records: WorkflowRecord[]; products: CatalogProduct[]; revisions: BomRevision[]; warehouses: Warehouse[]; items: InventoryItem[]; onChanged: () => Promise<void> }) {
  const allowedFormTypes = allowedWorkflowTypes(currentUser.roleTitle);
  const roleDefault: WorkflowRecord["formType"] = allowedFormTypes[0] || "production";
  const [formType, setFormType] = useState<WorkflowRecord["formType"]>(roleDefault);
  const [selectedPlanId, setSelectedPlanId] = useState(plans.find((plan) => plan.status === "active")?.id || plans[0]?.id || "");
  const [selectedOrderId, setSelectedOrderId] = useState(productionOrders.find((order) => order.status === "released")?.id || "");
  const [selectedCleanroomRequestId, setSelectedCleanroomRequestId] = useState("");
  const [total, setTotal] = useState(0);
  const [accepted, setAccepted] = useState(0);
  const [repaired, setRepaired] = useState(0);
  const [scrap, setScrap] = useState(0);
  const [rejected, setRejected] = useState(0);
  const [qcStage, setQcStage] = useState<"incoming" | "in-process" | "final">("in-process");
  const [qcChecks, setQcChecks] = useState<Record<string, string>>({});
  const [qcDefects, setQcDefects] = useState([{ part: "سایر", count: 0, reason: "سایر" }]);
  const [selectedBomRevisionId, setSelectedBomRevisionId] = useState("");
  const [injectionMaterialRequestId, setInjectionMaterialRequestId] = useState("");
  const [injectionMaterialRequests, setInjectionMaterialRequests] = useState<InjectionMaterialRequest[]>([]);
  const [injectionOutputItemName, setInjectionOutputItemName] = useState("");
  const [productionOutputItemName, setProductionOutputItemName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedId, setSavedId] = useState("");
  const selectedOrder = productionOrders.find((order) => order.id === selectedOrderId && order.status === "released") || productionOrders.find((order) => order.status === "released");
  const eligibleCleanroomRequests = cleanroomRequests.filter((request) => request.productionOrderId === selectedOrder?.id && ["partially_delivered", "delivered"].includes(request.status));
  const selectedCleanroomRequest = eligibleCleanroomRequests.find((request) => request.id === selectedCleanroomRequestId) || eligibleCleanroomRequests[0];
  const selectedPlan = formType === "production" && selectedOrder ? plans.find((plan) => plan.id === selectedOrder.planId) : plans.find((plan) => plan.id === selectedPlanId) || plans.find((plan) => plan.status === "active") || plans[0];
  const selectedProduct = catalogProductForPlan(products, selectedPlan?.productName || "");
  const productRevisions = revisions.filter((revision) => revision.productId === selectedProduct?.id).sort((a, b) => b.revisionNo - a.revisionNo);
  const selectedBomRevision = formType === "production" && selectedOrder ? productRevisions.find((revision) => revision.id === selectedOrder.bomRevisionId) : productRevisions.find((revision) => revision.id === selectedBomRevisionId) || productRevisions.find((revision) => revision.status === "active") || productRevisions[0];
  const rawWarehouse = warehouses.find((warehouse) => warehouse.code === "WH-RAW" && warehouse.isActive);
  const packingWarehouse = warehouses.find((warehouse) => warehouse.code === "WH-PACK" && warehouse.isActive);
  const usableInjectionRequests = injectionMaterialRequests.filter((row) => ["delivered", "in_use"].includes(row.status) && Number(row.deliveredKg) > Number(row.consumedKg));
  const selectedInjectionRequest = usableInjectionRequests.find((row) => row.id === injectionMaterialRequestId);
  const workOrderCode = formType === "production" ? selectedOrder?.orderCode || "—" : formType === "injection" ? selectedInjectionRequest?.requestNo || "درخواست مواد" : selectedPlan ? `WO-${selectedPlan.planCode}` : "—";
  const labels = { production: "تولید و مونتاژ", injection: "تزریق", qc: "کنترل کیفیت" };
  const activeQcChecks = qcChecklist[qcStage];
  const qcReady = formType !== "qc" || activeQcChecks.every(([key]) => Boolean(qcChecks[key]));
  const qcDefectTotal = qcDefects.reduce((sum, row) => sum + Number(row.count || 0), 0);
  const qcDefectsReady = formType !== "qc" || rejected === 0 || qcDefectTotal === rejected;
  const isManager = currentUser.roleTitle.includes("مدیر تولید");
  const visibleRecords = records.filter((record) => allowedFormTypes.includes(record.formType));
  const requestCorrection = async (record: WorkflowRecord) => {
    const reason = window.prompt("علت اصلاحیه را ثبت کنید. فرم اصلی تغییر نمی‌کند و این اصلاحیه با تاریخ، ساعت و نام کاربر ذخیره می‌شود:");
    if (!reason?.trim()) return;
    const details = window.prompt("شرح مقدار یا اطلاعات صحیح (اختیاری):", "") || "";
    const response = await fetch("/api/form-corrections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sourceType: "workflow", sourceId: record.id, reason, correctionData: { details } }) });
    const data = await response.json() as { error?: string };
    if (!response.ok) { setError(data.error || "ثبت اصلاحیه انجام نشد."); return; }
    setSavedId("اصلاحیه با سابقه ثبت شد"); window.setTimeout(() => setSavedId(""), 4000);
  };

  useEffect(() => {
    const firstActivePlan = plans.find((plan) => plan.status === "active") || plans[0];
    if (firstActivePlan && (!selectedPlanId || !plans.some((plan) => plan.id === selectedPlanId && plan.status === "active"))) setSelectedPlanId(firstActivePlan.id);
  }, [plans, selectedPlanId]);

  useEffect(() => {
    if (!productionOrders.some((order) => order.id === selectedOrderId && order.status === "released")) setSelectedOrderId(productionOrders.find((order) => order.status === "released")?.id || "");
  }, [productionOrders, selectedOrderId]);

  useEffect(() => {
    if (!productRevisions.some((revision) => revision.id === selectedBomRevisionId)) {
      setSelectedBomRevisionId(productRevisions.find((revision) => revision.status === "active")?.id || productRevisions[0]?.id || "");
    }
  }, [productRevisions, selectedBomRevisionId]);

  useEffect(() => {
    if (!allowedFormTypes.includes(formType) && allowedFormTypes[0]) setFormType(allowedFormTypes[0]);
  }, [allowedFormTypes, formType]);

  useEffect(() => {
    setTotal(0); setAccepted(0); setRepaired(0); setScrap(0); setRejected(0); setQcDefects([{ part: "سایر", count: 0, reason: "سایر" }]); setError("");
  }, [formType]);

  useEffect(() => { if (injectionMaterialRequestId && !usableInjectionRequests.some((row) => row.id === injectionMaterialRequestId)) setInjectionMaterialRequestId(""); }, [injectionMaterialRequestId, usableInjectionRequests]);

  useEffect(() => {
    if (!productionOutputItemName && selectedPlan?.productName) setProductionOutputItemName(selectedPlan.productName);
  }, [productionOutputItemName, selectedPlan?.productName]);

  const balanced = formType === "production" ? accepted + repaired + scrap === total : formType === "injection" ? accepted + scrap === total : accepted + rejected === total;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!allowedFormTypes.includes(formType) || (formType !== "injection" && !selectedPlan) || !balanced || total <= 0 || !qcReady || !qcDefectsReady || (formType === "production" && (!selectedBomRevision || !selectedOrder || !selectedCleanroomRequest))) return;
    if (formType === "injection" && (!injectionMaterialRequestId || !injectionOutputItemName.trim() || !String(form.get("outputLotNumber") ?? "").trim())) { setError("ابتدا درخواست مواد تحویل‌شده، نام قطعه و Lot خروجی را مشخص کنید."); return; }
    if (formType === "production" && (!packingWarehouse || !productionOutputItemName.trim() || !String(form.get("outputLotNumber") ?? "").trim())) { setError("انبار بسته‌بندی، نام محصول خروجی و Lot تحویل را مشخص کنید."); return; }
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/workflow-records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          formType, planId: formType === "injection" ? "" : selectedPlan?.id || "", planCode: formType === "injection" ? "" : selectedPlan?.planCode || "", workOrderCode,
          productName: formType === "injection" ? selectedInjectionRequest?.partName || injectionOutputItemName : selectedPlan?.productName || "", bomRevisionId: formType === "production" ? selectedBomRevision?.id : "", bomRevisionNo: formType === "production" ? selectedBomRevision?.revisionNo : 0, productionOrderId: formType === "production" ? selectedOrder?.id : "", cleanroomRequestId: formType === "production" ? selectedCleanroomRequest?.id : "", workDate: form.get("workDate"), shift: form.get("shift"),
          moduleName: formType === "injection" ? form.get("outputItemName") : form.get("moduleName"), machineCode: form.get("machineCode"), moldCode: form.get("moldCode"),
          injectionMaterialRequestId, materialName: selectedInjectionRequest?.materialName || form.get("materialName"), colorName: selectedInjectionRequest?.colorName || form.get("colorName"), materialLot: selectedInjectionRequest?.materialLot || form.get("materialLot"), qcStage,
          plannedCount: form.get("plannedCount"), totalCount: total, acceptedCount: accepted,
          repairedCount: repaired, scrapCount: scrap, rejectedCount: rejected,
          cycleSeconds: form.get("cycleSeconds"), materialKg: form.get("materialKg"),
          materialItemId: selectedInjectionRequest?.materialItemId || "", outputWarehouseId: formType === "production" ? packingWarehouse?.id : "", outputItemName: form.get("outputItemName"), outputLotNumber: form.get("outputLotNumber"),
          startTime: form.get("startTime"), endTime: form.get("endTime"), result: form.get("result"), inspectionDetails: JSON.stringify({ checks: activeQcChecks.map(([key, item, requirement]) => ({ key, item, requirement, status: qcChecks[key] || "" })), defects: formType === "qc" ? qcDefects.filter((row) => Number(row.count) > 0) : [], injection: formType === "injection" ? { scrapPartWeightKg: form.get("scrapPartWeightKg"), runnerScrapKg: form.get("runnerScrapKg"), clumpKg: form.get("clumpKg"), returnedMaterialKg: form.get("returnedMaterialKg"), polystyreneKg: form.get("polystyreneKg") } : undefined }), notes: form.get("notes"),
          createdByUserId: currentUser.id, createdByName: currentUser.displayName,
        }),
      });
      const data = await response.json() as { record?: WorkflowRecord; error?: string };
      if (!response.ok) throw new Error(data.error || "ثبت فرم انجام نشد.");
      setSavedId(data.record?.id || "ثبت جدید");
      setTotal(0); setAccepted(0); setRepaired(0); setScrap(0); setRejected(0);
      await onChanged();
      window.setTimeout(() => setSavedId(""), 4000);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "ثبت فرم انجام نشد.");
    } finally { setSaving(false); }
  };

  return <section><div className="welcome-row compact"><div><p className="eyebrow">گردش متصل کارخانه</p><h1>{isManager ? "فرم‌های تولید، تزریق و QC" : `فرم روزانه ${labels[roleDefault]}`}</h1><p className="muted">دسترسی این صفحه بر اساس سمت کاربر محدود شده و هر ثبت به دستور تولید متصل می‌شود.</p></div><span className="revision-chip">دسترسی نقش: {currentUser.roleTitle}</span></div>
    <div className="workflow-tabs">{workflowTabs.filter((tab) => allowedFormTypes.includes(tab.id)).map((tab, index, tabs) => <Fragment key={tab.id}><button className={formType === tab.id ? "active" : ""} onClick={() => setFormType(tab.id)}><b>{tab.step}</b><span>{tab.label}</span></button>{index < tabs.length - 1 && <i>←</i>}</Fragment>)}</div>
    {formType === "injection" && <InjectionMaterialRequestsPanel currentUser={currentUser} compact onUpdated={setInjectionMaterialRequests} />}
    {formType === "production" && !productionOrders.some((order) => order.status === "released") ? <div className="notice"><div className="pulse" /><b>ابتدا دستور تولید روزانه ثبت کنید</b><span>فرم تولید فقط از روی دستور بازِ دارای محصول، تعداد و BOM قابل ثبت است.</span></div> : formType !== "injection" && !plans.length ? <div className="notice"><div className="pulse" /><b>ابتدا برنامه تولید ثبت کنید</b><span>بدون برنامه فعال، فرم‌های تولید و QC قابل ثبت نیستند.</span></div> : <form key={formType} className="panel workflow-form" onSubmit={submit}>
      <div className="panel-head"><div><h3>فرم روزانه {labels[formType]}</h3><p>ثبت‌کننده: {currentUser.displayName} · {currentUser.roleTitle}</p></div><span className="badge blue">{workOrderCode}</span></div>
      <div className="workflow-link-strip"><div><span>{formType === "injection" ? "درخواست مواد" : "برنامه تولید"}</span><b>{formType === "injection" ? selectedInjectionRequest?.requestNo || "انتخاب نشده" : selectedPlan?.planCode}</b></div><div><span>{formType === "injection" ? "قطعه تزریقی" : "محصول"}</span><b>{formType === "injection" ? selectedInjectionRequest?.partName || "—" : selectedPlan?.productName}</b></div><div><span>{formType === "injection" ? "مرجع روزانه" : "دستور تولید"}</span><b>{workOrderCode}</b></div>{formType === "production" && <div><span>BOM مصرف‌شده امروز</span><b>{selectedBomRevision ? `BOM ${selectedBomRevision.revisionNo}` : "تعریف نشده"}</b></div>}</div>
      <div className="fields three">{formType === "production" ? <label>دستور تولید<select value={selectedOrder?.id || ""} onChange={(event) => { setSelectedOrderId(event.target.value); setSelectedCleanroomRequestId(""); setProductionOutputItemName(""); }}>{productionOrders.filter((order) => order.status === "released").map((order) => <option value={order.id} key={order.id}>{order.orderCode} · {order.productName} · {formatNumber(order.targetCount)} عدد</option>)}</select></label> : formType === "injection" ? <label>مرجع فرم<input value={selectedInjectionRequest?.requestNo || "از بخش درخواست مواد انتخاب کنید"} readOnly /></label> : <label>محصول / ردیف برنامه<select value={selectedPlanId} onChange={(event) => { setSelectedPlanId(event.target.value); setSelectedBomRevisionId(""); }}>{plans.filter((plan) => plan.status === "active").map((plan) => <option value={plan.id} key={plan.id}>{plan.productName} · هدف: {formatNumber(plan.targetCount)} · {plan.planMonth}</option>)}</select></label>}<JalaliDatePicker label="تاریخ" name="workDate" defaultValue={selectedOrder?.workDate || toJalaliString(new Date())} /><label>شیفت<select name="shift" defaultValue="1"><option value="1">شیفت ۱ · ۰۷ تا ۱۷</option></select></label></div>
      {formType === "production" && <><div className="fields two"><label>هدف روزانه محصول<input name="plannedCount" type="number" min="0" value={selectedOrder?.targetCount || 0} readOnly /></label><label>بازه کار<div className="inline-inputs"><input name="startTime" type="time" defaultValue="07:00" /><input name="endTime" type="time" defaultValue="17:00" /></div></label></div><div className="fields two"><label>نسخه BOM تثبیت‌شده در دستور<input value={selectedBomRevision ? `${selectedBomRevision.bomName || `BOM ${selectedBomRevision.revisionNo}`} · نسخه ${selectedBomRevision.revisionNo}` : "تعریف نشده"} disabled /></label><p className="form-hint">BOM در زمان صدور دستور توسط سرپرست انتخاب شده و در فرم روزانه قابل تغییر نیست. مسئول اجرا: {selectedOrder?.responsibleName || "—"}</p></div><div className="fields two"><label>درخواست قطعات کلین‌روم<select value={selectedCleanroomRequest?.id || ""} onChange={(event) => setSelectedCleanroomRequestId(event.target.value)} required><option value="">انتخاب درخواست تحویل‌شده</option>{eligibleCleanroomRequests.map((request) => <option value={request.id} key={request.id}>{request.requestNo} · {request.status === "delivered" ? "تحویل کامل" : "تحویل ناقص"}</option>)}</select></label><p className="form-hint">مصرف هر قطعه متناسب با تعداد کل تولید محاسبه می‌شود. اگر مانده قطعه کافی نباشد، ثبت فرم متوقف خواهد شد.</p></div>{!eligibleCleanroomRequests.length && <div className="form-error">برای این دستور هنوز درخواست قطعات کلین‌رومِ تحویل‌شده وجود ندارد.</div>}<div className="fields three"><label>محصول تحویلی به بسته‌بندی<input name="outputItemName" value={productionOutputItemName} onChange={(event) => setProductionOutputItemName(event.target.value)} required /></label><label>Lot تحویل مونتاژ<input name="outputLotNumber" defaultValue={selectedPlan?.lotNumber || ""} required /></label><label>انبار مقصد خروجی مونتاژ<input value={packingWarehouse?.name || "انبار بسته‌بندی تعریف نشده"} disabled /></label></div><p className="form-hint">با ثبت فرم، مصرف قطعات به درخواست کلین‌روم متصل می‌شود و خروجی سالم و تعمیری با همین Lot در انتظار QC قرار می‌گیرد؛ ورود به انبار بسته‌بندی فقط پس از تأیید QC و ثبت دریافت انجام می‌شود.</p></>}
      {formType === "injection" && <><div className="fields three"><label>درخواست مواد تحویل‌شده<select value={injectionMaterialRequestId} onChange={(event) => { const id = event.target.value; setInjectionMaterialRequestId(id); const row = usableInjectionRequests.find((item) => item.id === id); if (row) setInjectionOutputItemName(row.partName); }} required><option value="">انتخاب درخواست</option>{usableInjectionRequests.map((row) => <option key={row.id} value={row.id}>{row.requestNo} · {row.materialName} · Lot {row.materialLot || "—"} · مانده {formatNumber(row.deliveredKg - row.consumedKg)} kg</option>)}</select></label><label>دستگاه<input name="machineCode" value={selectedInjectionRequest?.machineCode || ""} readOnly /></label><label>قالب<input name="moldCode" value={selectedInjectionRequest?.moldCode || ""} readOnly /></label></div><div className="fields four"><label>ماده / Lot<input value={selectedInjectionRequest ? `${selectedInjectionRequest.materialName} · ${selectedInjectionRequest.materialLot || "بدون Lot"}` : "ابتدا درخواست را انتخاب کنید"} readOnly /></label><label>رنگ / مستربچ<input name="colorName" value={selectedInjectionRequest?.colorName || "بدون رنگ"} readOnly /></label><label>سیکل تزریق (ثانیه)<input name="cycleSeconds" type="number" min="0" step="0.1" /></label><label>مصرف ماده (kg)<input name="materialKg" type="number" min="0.001" max={selectedInjectionRequest ? selectedInjectionRequest.deliveredKg - selectedInjectionRequest.consumedKg : undefined} step="0.001" required /></label></div><div className="fields three"><label>ضایعات قطعه (kg)<input name="scrapPartWeightKg" type="number" min="0" step="0.001" /></label><label>راهگاه (kg)<input name="runnerScrapKg" type="number" min="0" step="0.001" /></label><label>کلوخه (kg)<input name="clumpKg" type="number" min="0" step="0.001" /></label><label>مواد برگشتی (kg)<input name="returnedMaterialKg" type="number" min="0" step="0.001" /></label><label>پلی‌استایرن (kg)<input name="polystyreneKg" type="number" min="0" step="0.001" /></label><label>هدف تزریق<input name="plannedCount" type="number" min="0" placeholder="تعداد برنامه امروز" /></label></div><div className="fields two"><label>قطعه خروجی<input name="outputItemName" value={injectionOutputItemName} onChange={(event) => setInjectionOutputItemName(event.target.value)} placeholder="مثلاً کانولای 10D" required /></label><label>Lot قطعه خروجی<input name="outputLotNumber" defaultValue={selectedPlan?.lotNumber || ""} required /></label></div><p className="form-hint">ماده هنگام تحویل انبار از موجودی کم شده است؛ این فرم فقط مصرف واقعی را روی همان درخواست جمع می‌کند. باقی‌مانده نو در پایان برنامه توسط انبار به انبار مواد اولیه برگشت می‌خورد.</p></>}
      {formType === "qc" && <><div className="fields three"><label>مرحله کنترل<select value={qcStage} onChange={(event) => { setQcStage(event.target.value as "incoming" | "in-process" | "final"); setQcChecks({}); }}><option value="in-process">کنترل حین تولید</option><option value="incoming">کنترل اقلام ورودی</option><option value="final">کنترل محصول نهایی</option></select></label><label>نتیجه نهایی<select name="result"><option value="pass">تأیید</option><option value="conditional">تأیید مشروط</option><option value="fail">عدم تأیید</option></select></label><label>شماره Lot<input name="materialLot" defaultValue={selectedPlan?.lotNumber} /></label></div><div className="qc-checklist"><div className="qc-checklist-head"><b>چک‌لیست {qcStage === "final" ? "محصول نهایی تروکار 10" : qcStage === "incoming" ? "اقلام ورودی" : "حین تولید تروکار 10"}</b><small>وضعیت همه موارد را قبل از ثبت مشخص کنید.</small></div>{activeQcChecks.map(([key, item, requirement]) => <div className="qc-check-row" key={key}><div><b>{item}</b><small>{requirement}</small></div><select aria-label={`وضعیت ${item}`} value={qcChecks[key] || ""} onChange={(event) => setQcChecks((current) => ({ ...current, [key]: event.target.value }))}><option value="">وضعیت</option><option value="ok">تأیید</option><option value="ng">عدم تأیید</option><option value="na">نامرتبط</option></select></div>)}</div><div className="form-section-head separated"><span>ض</span><div><h3>علت ردیف‌های ردشده</h3><p>اگر نمونه رد شده دارید، جمع این ردیف‌ها باید با تعداد رد برابر باشد.</p></div></div>{qcDefects.map((row, index) => <div className="defect-row" key={index}><select value={row.part} onChange={(event) => setQcDefects((all) => all.map((item, i) => i === index ? { ...item, part: event.target.value } : item))}>{moduleParts.map((part) => <option key={part}>{part}</option>)}</select><input type="number" min="0" value={row.count} onChange={(event) => setQcDefects((all) => all.map((item, i) => i === index ? { ...item, count: Number(event.target.value) } : item))} aria-label={`تعداد رد QC ${index + 1}`} /><select value={row.reason} onChange={(event) => setQcDefects((all) => all.map((item, i) => i === index ? { ...item, reason: event.target.value } : item))}>{scrapReasonOptions.map((reason) => <option key={reason}>{reason}</option>)}</select><button type="button" onClick={() => setQcDefects((all) => all.length > 1 ? all.filter((_, i) => i !== index) : all)} aria-label="حذف ردیف">×</button></div>)}<div className={`form-hint ${qcDefectsReady ? "" : "form-error"}`}>جمع علل رد: {formatNumber(qcDefectTotal)} از {formatNumber(rejected)}</div><button type="button" className="add-row" onClick={() => setQcDefects((all) => [...all, { part: "سایر", count: 0, reason: "سایر" }])}>＋ افزودن علت رد</button></>}
      <div className={`fields ${formType === "production" ? "four" : "three"} numeric-fields workflow-counts`}><label>{formType === "qc" ? "تعداد نمونه" : "تعداد کل"}<input type="number" min="0" value={total} onChange={(event) => setTotal(+event.target.value)} /></label><label className="healthy">{formType === "qc" ? "تعداد قبول" : "تعداد سالم"}<input type="number" min="0" value={accepted} onChange={(event) => setAccepted(+event.target.value)} /></label>{formType === "production" && <label>تعمیری اصلاح‌شده<input type="number" min="0" value={repaired} onChange={(event) => setRepaired(+event.target.value)} /></label>}{formType === "qc" ? <label className="scrap">تعداد رد<input type="number" min="0" value={rejected} onChange={(event) => setRejected(+event.target.value)} /></label> : <label className="scrap">ضایعات<input type="number" min="0" value={scrap} onChange={(event) => setScrap(+event.target.value)} /></label>}</div>
      <div className={`balance-check ${balanced && total > 0 ? "ok" : "bad"}`}><span>{balanced && total > 0 ? "✓" : "!"}</span><div><b>{balanced && total > 0 ? "تراز تعداد صحیح است" : "جمع مقادیر با تعداد کل برابر نیست"}</b><small>{formType === "production" ? "سالم + تعمیری + ضایعات" : formType === "injection" ? "سالم + ضایعات" : "قبول + رد"} = {formatNumber(formType === "production" ? accepted + repaired + scrap : formType === "injection" ? accepted + scrap : accepted + rejected)}</small></div></div>
      <label className="full-field note-field">توضیحات<textarea name="notes" placeholder="توقف، مغایرت، اقدام اصلاحی یا توضیح تکمیلی…" /></label>{formType === "qc" && !qcReady && <div className="form-hint">برای ثبت فرم QC، وضعیت همه ردیف‌های چک‌لیست را مشخص کنید.</div>}{formType === "qc" && !qcDefectsReady && <div className="form-hint form-error">جمع علت‌های رد باید با تعداد رد QC برابر باشد.</div>}{error && <div className="form-error">{error}</div>}<div className="form-actions"><button className="primary" type="submit" disabled={saving || !balanced || total <= 0 || !qcReady || !qcDefectsReady || (formType === "production" && !selectedCleanroomRequest)}>{saving ? "در حال ذخیره…" : `ثبت نهایی فرم ${labels[formType]}`}</button></div>
    </form>}
    <article className="panel table-panel workflow-history"><div className="panel-head"><div><h3>سوابق فرم‌های قابل مشاهده</h3><p>هر ثبت پس از نهایی‌شدن قفل می‌شود؛ در صورت اشتباه، اصلاحیه جداگانه همراه تاریخ، ساعت و نام کاربر ثبت می‌شود.</p></div><span className="badge green">{formatNumber(visibleRecords.length)} ثبت</span></div><div className="responsive-table"><table><thead><tr><th>نوع فرم</th><th>تاریخ</th><th>دستور تولید</th><th>BOM</th><th>شرح</th><th>کل/نمونه</th><th>قبول</th><th>ضایعات/رد</th><th>ثبت‌کننده</th><th>وضعیت</th><th>اصلاحیه</th></tr></thead><tbody>{visibleRecords.length ? visibleRecords.map((record) => <tr key={record.id}><td><span className="status active">{labels[record.formType]}</span></td><td>{normalizeJalaliDate(record.workDate)}</td><td><b>{record.workOrderCode}</b></td><td>{record.formType === "production" && record.bomRevisionNo ? `BOM ${record.bomRevisionNo}` : "—"}</td><td>{record.moduleName || record.machineCode || ({ "in-process": "کنترل حین تولید", incoming: "کنترل ورودی", final: "کنترل نهایی" }[record.qcStage] ?? record.qcStage)}</td><td>{formatNumber(record.totalCount)}</td><td className="green-text">{formatNumber(record.acceptedCount + record.repairedCount)}</td><td className="red-text">{formatNumber(record.scrapCount + record.rejectedCount)}</td><td>{record.createdByName}</td><td><span className="status done">قفل‌شده</span></td><td>{(isManager || record.createdByName === currentUser.displayName) ? <button type="button" className="row-edit" onClick={() => void requestCorrection(record)}>ثبت اصلاحیه</button> : "—"}</td></tr>) : <tr><td colSpan={11} className="empty-cell">هنوز فرمی برای این واحد ثبت نشده است.</td></tr>}</tbody></table></div></article>{savedId && <div className="toast"><span>✓</span><div><b>{savedId.includes("اصلاحیه") ? "اصلاحیه در سابقه فرم ثبت شد" : "فرم به دستور تولید متصل و ذخیره شد"}</b><small>{savedId}</small></div></div>}
  </section>;
}

function MaterialNeedsView({ plans, products, revisions, lines, items, onOpenPurchase, canCreatePurchase }: { plans: ProductionPlanRecord[]; products: CatalogProduct[]; revisions: BomRevision[]; lines: BomLine[]; items: InventoryItem[]; onOpenPurchase: () => void; canCreatePurchase: boolean }) {
  const needs = useMemo(() => calculateMaterialNeeds(plans, products, revisions, lines, items), [plans, products, revisions, lines, items]);
  const shortageCount = needs.filter((item) => item.shortage > 0).length;
  return <section><div className="welcome-row compact"><div><p className="eyebrow">BOM فعال × برنامه‌های ماهانه × موجودی انبار</p><h1>کسری مواد و پیشنهاد خرید</h1><p className="muted">نیاز هر برنامه از BOM فعال محاسبه می‌شود. تا قبل از ثبت مصرف واقعی روزانه، این اعداد برای برنامه‌ریزی و پیشنهاد خرید هستند.</p></div>{canCreatePurchase && <button className="primary" onClick={onOpenPurchase}>ثبت درخواست خرید</button>}</div><div className="report-kpis"><article className="panel"><span>برنامه فعال</span><strong>{formatNumber(plans.filter((item) => item.status === "active").length)}</strong><small>مبنای محاسبه نیاز</small></article><article className="panel"><span>اقلام دارای کسری</span><strong className={shortageCount ? "red-text" : "green-text"}>{formatNumber(shortageCount)}</strong><small>{shortageCount ? "نیازمند تامین یا انتقال" : "کسری محاسبه نشد"}</small></article><article className="panel"><span>ردیف‌های BOM محاسبه‌شده</span><strong>{formatNumber(needs.length)}</strong><small>نسخه فعال محصول</small></article><article className="panel"><span>وضعیت موجودی</span><strong>{shortageCount ? "نیازمند اقدام" : "کافی"}</strong><small>موجودی همه انبارها تجمیع شده است</small></article></div><article className="panel table-panel"><div className="panel-head"><div><h3>ریز نیاز مواد و قطعات</h3><p>ردیف‌های قرمز یعنی موجودی ثبت‌شده برای پوشش برنامه کافی نیست.</p></div><span className={`badge ${shortageCount ? "red" : "green"}`}>{formatNumber(shortageCount)} کسری</span></div><div className="responsive-table"><table><thead><tr><th>قلم</th><th>برنامه‌های مرتبط</th><th>نیاز برنامه</th><th>موجودی ثبت‌شده</th><th>کسری / مازاد</th></tr></thead><tbody>{needs.length ? needs.map((item) => <tr key={`${item.itemName}-${item.unit}`}><td><b>{item.itemName}</b><small className="table-subline">{item.unit}</small></td><td>{item.plans.join("، ")}</td><td>{formatNumber(item.required)} {item.unit}</td><td>{formatNumber(item.stock)} {item.unit}</td><td className={item.shortage ? "red-text" : "green-text"}>{item.shortage ? `${formatNumber(item.shortage)} کسری` : "کافی"}</td></tr>) : <tr><td colSpan={5} className="empty-cell">برای محاسبه، برنامه فعال و BOM دارای مقدار مصرف لازم است.</td></tr>}</tbody></table></div></article></section>;
}

function WarehouseView({ currentUser, users, warehouses, items, catalogItems, movements, workflowRecords, accesses, permissions, onChanged, initialMovementType = "in" }: {
  currentUser: FactoryUser; users: FactoryUser[]; warehouses: Warehouse[]; items: InventoryItem[]; movements: InventoryMovement[]; workflowRecords: WorkflowRecord[];
  catalogItems: InventoryCatalogItem[]; accesses: WarehouseAccess[]; permissions: WarehousePermissions; onChanged: (data: { warehouses?: Warehouse[]; items?: InventoryItem[]; catalogItems?: InventoryCatalogItem[]; movements?: InventoryMovement[]; accesses?: WarehouseAccess[] }) => void; initialMovementType?: "in" | "out" | "return";
}) {
  const [movementType, setMovementType] = useState<"in" | "out" | "return">(initialMovementType);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState("");
  const [warehouseIdForImport, setWarehouseIdForImport] = useState("");
  const [movementError, setMovementError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [fileHeaders, setFileHeaders] = useState<string[]>([]);
  const [fileRows, setFileRows] = useState<string[][]>([]);
  const [importMap, setImportMap] = useState<Record<string, number>>({});
  const [importing, setImporting] = useState(false);
  const [stockQuery, setStockQuery] = useState("");
  const [stockWarehouseId, setStockWarehouseId] = useState("all");
  const activeWarehouses = warehouses.filter((warehouse) => Boolean(warehouse.isActive));
  const warehouseSuggestions = workflowRecords.filter((record) => record.formType === "injection" && (record.acceptedCount > 0 || record.scrapCount > 0)).flatMap((record) => [
    ...(record.acceptedCount > 0 ? [{ id: `${record.id}-clean`, itemName: record.moduleName || record.moldCode || record.productName, quantity: record.acceptedCount, unit: "عدد", target: "انبار کلین‌روم", reason: "قطعه سالم تزریق پس از تأیید QC", lotNumber: record.materialLot, workDate: record.workDate }] : []),
    ...(record.scrapCount > 0 ? [{ id: `${record.id}-mill`, itemName: record.moduleName || record.moldCode || record.productName, quantity: record.scrapCount, unit: "عدد", target: "انبار آسیاب", reason: "ضایعات پلیمری تزریق", lotNumber: record.materialLot, workDate: record.workDate }] : []),
  ]).filter((suggestion) => {
    const targetId = activeWarehouses.find((warehouse) => warehouse.name === suggestion.target)?.id;
    return !movements.some((movement) => movement.warehouseId === targetId && movement.itemName === suggestion.itemName && Number(movement.quantity) >= Number(suggestion.quantity));
  }).slice(0, 30);
  const stockForMovement = items.filter((item) => item.warehouseId === selectedWarehouseId && Number(item.currentQty) > 0);
  const reorderAlerts = items.filter((item) => Number(item.minQty) > 0 && Number(item.currentQty) <= Number(item.minQty));
  const movementLabel = movementType === "in" ? "ورود کالا" : movementType === "out" ? "خروج / تحویل کالا" : "برگشت به انبار";
  const movementLabels: Record<InventoryMovement["movementType"], string> = { in: "ورود", out: "خروج", return: "برگشت", initial_import: "موجودی اولیه", count_adjustment_in: "اصلاح افزایشی انبارگردانی", count_adjustment_out: "اصلاح کاهشی انبارگردانی" };

  useEffect(() => {
    if (!selectedWarehouseId && activeWarehouses.length) setSelectedWarehouseId(activeWarehouses[0].id);
    if (!warehouseIdForImport && activeWarehouses.length) setWarehouseIdForImport(activeWarehouses[0].id);
  }, [activeWarehouses, selectedWarehouseId, warehouseIdForImport]);
  useEffect(() => {
    const input = document.querySelector<HTMLInputElement>('.warehouse-movement-form input[name="itemName"]');
    if (input) input.setAttribute("list", "warehouse-catalog-options");
  }, [movementType, selectedWarehouseId]);

  const [accessWarehouseId, setAccessWarehouseId] = useState("");
  const [accessUserId, setAccessUserId] = useState("");
  const [accessLevel, setAccessLevel] = useState("view");
  const applyResponse = (data: { warehouses?: Warehouse[]; items?: InventoryItem[]; catalogItems?: InventoryCatalogItem[]; movements?: InventoryMovement[]; accesses?: WarehouseAccess[] }) => onChanged(data);

  const saveCatalogItem = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const formElement = event.currentTarget; setMovementError(""); setMessage(""); const form = new FormData(formElement);
    const response = await fetch("/api/warehouses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create-catalog-item", code: form.get("code"), name: form.get("name"), category: form.get("category"), baseUnit: form.get("baseUnit"), barcode: form.get("barcode"), description: form.get("description") }) });
    const data = await response.json() as { error?: string; warehouses?: Warehouse[]; items?: InventoryItem[]; catalogItems?: InventoryCatalogItem[]; movements?: InventoryMovement[] };
    if (!response.ok) { setMovementError(data.error || "ثبت شناسنامه کالا انجام نشد."); return; }
    applyResponse(data); formElement.reset(); setMessage("شناسنامه مرکزی کالا ثبت شد.");
  };
  const editCatalogItem = async (item: InventoryCatalogItem) => {
    const name = window.prompt("نام کالا:", item.name); if (name === null) return;
    const code = window.prompt("کد یکتای کالا:", item.code); if (code === null) return;
    const category = window.prompt("گروه کالا:", item.category); if (category === null) return;
    const baseUnit = window.prompt("واحد پایه:", item.baseUnit); if (baseUnit === null) return;
    const response = await fetch("/api/warehouses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "update-catalog-item", id: item.id, code, name, category, baseUnit, barcode: item.barcode, description: item.description }) });
    const data = await response.json() as { error?: string; warehouses?: Warehouse[]; items?: InventoryItem[]; catalogItems?: InventoryCatalogItem[]; movements?: InventoryMovement[] };
    if (!response.ok) { setMovementError(data.error || "ویرایش شناسنامه انجام نشد."); return; } applyResponse(data); setMessage("شناسنامه کالا و موجودی‌های مرتبط به‌روزرسانی شد.");
  };
  const toggleCatalogItem = async (item: InventoryCatalogItem) => {
    const active = !Boolean(item.isActive); if (!window.confirm(`کالای «${item.name}» ${active ? "فعال" : "غیرفعال"} شود؟`)) return;
    const response = await fetch("/api/warehouses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "set-catalog-item-active", id: item.id, isActive: active }) });
    const data = await response.json() as { error?: string; warehouses?: Warehouse[]; items?: InventoryItem[]; catalogItems?: InventoryCatalogItem[]; movements?: InventoryMovement[] };
    if (!response.ok) { setMovementError(data.error || "تغییر وضعیت کالا انجام نشد."); return; } applyResponse(data); setMessage(`کالا ${active ? "فعال" : "غیرفعال"} شد.`);
  };

  const submitWarehouse = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMovementError(""); setMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const response = await fetch("/api/warehouses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      action: "create-warehouse", code: form.get("code"), name: form.get("name"), warehouseType: form.get("warehouseType"), keeperUserId: form.get("keeperUserId"),
    }) });
    const data = await response.json() as { error?: string; warehouses?: Warehouse[]; items?: InventoryItem[]; movements?: InventoryMovement[] };
    if (!response.ok) { setMovementError(data.error || "تعریف انبار انجام نشد."); return; }
    applyResponse(data); formElement.reset(); setMessage("انبار جدید تعریف شد.");
  };
  const saveAccess = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setMovementError("");
    if (!accessWarehouseId || !accessUserId) { setMovementError("انبار و کاربر را انتخاب کنید."); return; }
    const response = await fetch("/api/warehouses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "set-access", warehouseId: accessWarehouseId, userId: accessUserId, canView: true, canRecord: accessLevel !== "view", canEdit: accessLevel === "edit", canApprove: accessLevel === "approve" }) });
    const data = await response.json() as { error?: string; warehouses?: Warehouse[]; items?: InventoryItem[]; movements?: InventoryMovement[]; accesses?: WarehouseAccess[] };
    if (!response.ok) { setMovementError(data.error || "ذخیره دسترسی انجام نشد."); return; }
    applyResponse(data); setMessage("سطح دسترسی انبار ذخیره شد.");
  };
  const setReorder = async (item: InventoryItem) => {
    const minQty = window.prompt(`حداقل موجودی هشدار برای «${item.itemName}» (${item.unit}):`, String(item.minQty || 0));
    if (minQty === null) return;
    const reorderQty = window.prompt(`حداقل مقدار سفارش پیشنهادی برای «${item.itemName}» (${item.unit}):`, String(item.reorderQty || 0));
    if (reorderQty === null) return;
    const response = await fetch("/api/warehouses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "set-reorder", itemId: item.id, minQty, reorderQty }) });
    const data = await response.json() as { error?: string; warehouses?: Warehouse[]; items?: InventoryItem[]; movements?: InventoryMovement[]; accesses?: WarehouseAccess[] };
    if (!response.ok) { setMovementError(data.error || "تنظیم حداقل سفارش انجام نشد."); return; }
    applyResponse(data); setMessage("حداقل موجودی و سفارش پیشنهادی ذخیره شد.");
  };

  const submitMovement = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setMovementError(""); setMessage(""); setSaving(true);
    try {
      const form = new FormData(formElement);
      const response = await fetch("/api/warehouses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        action: "record-movement", movementType, warehouseId: form.get("warehouseId"), itemId: form.get("itemId"), itemName: form.get("itemName"), itemCategory: form.get("itemCategory"),
        quantity: form.get("quantity"), unit: form.get("unit"), supplier: movementType === "out" ? "" : form.get("supplier"), lotNumber: form.get("lotNumber"), movementDate: form.get("movementDate"),
        requesterName: form.get("requesterName"), delivererName: form.get("delivererName"), referenceNo: form.get("referenceNo"), notes: form.get("notes"),
      }) });
      const data = await response.json() as { error?: string; warehouses?: Warehouse[]; items?: InventoryItem[]; movements?: InventoryMovement[] };
      if (!response.ok) throw new Error(data.error || "ثبت گردش انجام نشد.");
      applyResponse(data); formElement.reset(); setMessage(`${movementLabel} با نام درخواست‌کننده، تحویل‌دهنده و انباردار ثبت شد.`);
    } catch (error) { setMovementError(error instanceof Error ? error.message : "ثبت گردش انجام نشد."); }
    finally { setSaving(false); }
  };

  const columnIndex = (headers: string[], words: string[]) => headers.findIndex((header) => words.some((word) => header.replaceAll("‌", " ").toLowerCase().includes(word)));
  const parseFile = async (file: File) => {
    setMovementError(""); setMessage("");
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const data = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false }) as unknown[][];
      const headers = (data[0] ?? []).map((value, index) => String(value || `ستون ${index + 1}`).trim());
      const rows = data.slice(1).map((row) => headers.map((_, index) => String(row[index] ?? "").trim())).filter((row) => row.some(Boolean));
      if (!headers.length || !rows.length) throw new Error("فایل Excel دارای سطر عنوان و داده قابل خواندن نیست.");
      setFileHeaders(headers); setFileRows(rows);
      setImportMap({ itemName: columnIndex(headers, ["نام کالا", "کالا", "شرح", "قطعه", "item"]), barcode: columnIndex(headers, ["بارکد", "barcode", "کد کالا", "item code"]), quantity: columnIndex(headers, ["موجودی", "مقدار", "تعداد", "وزن", "qty"]), unit: columnIndex(headers, ["واحد", "unit"]), lotNumber: columnIndex(headers, ["لات", "lot"]), supplier: columnIndex(headers, ["تامین", "تأمین", "supplier"]) });
    } catch (error) { setFileHeaders([]); setFileRows([]); setMovementError(error instanceof Error ? error.message : "خواندن فایل Excel انجام نشد."); }
  };

  const normalizeNumber = (value: string) => Number(value.replace(/[۰-۹]/g, (digit) => "۰۱۲۳۴۵۶۷۸۹".indexOf(digit).toString()).replaceAll(",", "").replaceAll("٫", "."));
  const parsedImportRows = fileRows.map((row) => {
    const quantityText = importMap.quantity >= 0 ? row[importMap.quantity].trim() : "";
    return {
      itemName: importMap.itemName >= 0 ? row[importMap.itemName] : "",
      quantityText,
      quantity: quantityText ? normalizeNumber(quantityText) : Number.NaN,
      barcode: importMap.barcode >= 0 ? row[importMap.barcode] : "",
      unit: importMap.unit >= 0 ? row[importMap.unit] : "عدد",
      lotNumber: importMap.lotNumber >= 0 ? row[importMap.lotNumber] : "",
      supplier: importMap.supplier >= 0 ? row[importMap.supplier] : "",
    };
  });
  const invalidImportRows = parsedImportRows.filter((row) => row.itemName && (!row.quantityText || !Number.isFinite(row.quantity) || row.quantity < 0));
  const normalizedImportRows = parsedImportRows.filter((row) => row.itemName && row.quantityText && Number.isFinite(row.quantity) && row.quantity >= 0).map(({ quantityText: _quantityText, ...row }) => row);
  const normalizedStockQuery = stockQuery.trim().toLocaleLowerCase("fa-IR");
  const visibleStockItems = items.filter((item) => (stockWarehouseId === "all" || item.warehouseId === stockWarehouseId) && (!normalizedStockQuery || [item.itemName, item.barcode, item.lotNumber, item.supplier].some((value) => value.toLocaleLowerCase("fa-IR").includes(normalizedStockQuery))));
  const exportStock = () => {
    const rows = visibleStockItems.map((item) => ({ انبار: warehouses.find((warehouse) => warehouse.id === item.warehouseId)?.name || "—", کالا: item.itemName, بارکد: item.barcode, Lot: item.lotNumber, موجودی: item.currentQty, حداقل_موجودی: item.minQty, حداقل_سفارش: item.reorderQty, واحد: item.unit, تامین_کننده: item.supplier }));
    const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), "موجودی"); XLSX.writeFile(book, "BPA-inventory.xlsx");
  };

  const importInitial = async () => {
    setMovementError(""); setMessage("");
    if (invalidImportRows.length) { setMovementError(`${formatNumber(invalidImportRows.length)} ردیف دارای مقدار خالی، نامعتبر یا منفی است. مقدار هر ردیف را در Excel اصلاح کنید.`); return; }
    if (!warehouseIdForImport || !normalizedImportRows.length) { setMovementError("ستون نام کالا و مقدار را انتخاب کنید تا حداقل یک ردیف معتبر پیدا شود."); return; }
    if (!window.confirm(`موجودی اولیه ${formatNumber(normalizedImportRows.length)} ردیف در انبار انتخاب‌شده ثبت شود؟ این کار فقط یک بار برای هر انبار مجاز است.`)) return;
    setImporting(true);
    try {
      const response = await fetch("/api/warehouses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "import-initial", warehouseId: warehouseIdForImport, movementDate: toJalaliString(new Date()), rows: normalizedImportRows }) });
      const data = await response.json() as { error?: string; imported?: number; warehouses?: Warehouse[]; items?: InventoryItem[]; movements?: InventoryMovement[] };
      if (!response.ok) throw new Error(data.error || "ورود موجودی اولیه انجام نشد.");
      applyResponse(data); setMessage(`${formatNumber(data.imported || 0)} ردیف موجودی اولیه از Excel ثبت شد.`); setFileHeaders([]); setFileRows([]); setImportMap({});
    } catch (error) { setMovementError(error instanceof Error ? error.message : "ورود موجودی اولیه انجام نشد."); }
    finally { setImporting(false); }
  };

  return <section><div className="welcome-row compact"><div><p className="eyebrow">انبار، موجودی و گردش قابل پیگیری</p><h1>انبارهای BPA</h1><p className="muted">هر گردش به انبار، کالا، Lot، درخواست‌کننده، تحویل‌دهنده و انباردار متصل می‌شود. موجودی اولیه هر انبار یک‌بار از Excel وارد می‌شود.</p></div><span className="revision-chip">{formatNumber(items.length)} قلم فعال</span></div>
    <InjectionMaterialRequestsPanel currentUser={currentUser} />
    <div className="warehouse-kpis"><article className="panel"><span>انبارهای فعال</span><strong>{formatNumber(activeWarehouses.length)}</strong><small>قابل تعریف و ویرایش توسط سرپرست انبارها</small></article><article className="panel"><span>موجودی ثبت‌شده</span><strong>{formatNumber(items.filter((item) => Number(item.currentQty) > 0).length)}</strong><small>قلم / Lot با مانده بیشتر از صفر</small></article><article className="panel"><span>آخرین گردش‌ها</span><strong>{formatNumber(movements.length)}</strong><small>۲۵۰ گردش آخر قابل مشاهده است</small></article></div>
    {permissions.canManage && <div className="warehouse-admin-grid"><form className="panel warehouse-form" onSubmit={submitWarehouse}><div className="panel-head"><div><h3>تعریف انبار جدید</h3><p>این بخش برای خانم قوام‌زاده و مدیر تولید فعال است.</p></div></div><div className="fields two"><label>کد انبار<input name="code" placeholder="مثلاً WH-QC" required /></label><label>نام انبار<input name="name" placeholder="مثلاً انبار قرنطینه QC" required /></label><label>نوع انبار<select name="warehouseType"><option value="general">عمومی</option><option value="raw">مواد اولیه</option><option value="cleanroom">کلین‌روم</option><option value="packaging">بسته‌بندی</option><option value="finished">محصول نهایی</option><option value="scrap">ضایعات</option></select></label><label>انباردار مسئول<select name="keeperUserId"><option value="">انتخاب بعداً</option>{users.map((person) => <option key={person.id} value={person.id}>{person.displayName} — {person.roleTitle}</option>)}</select></label></div><div className="form-actions"><button className="secondary" type="submit">تعریف انبار</button></div></form>
      <article className="panel import-panel"><div className="panel-head"><div><h3>ورود اولیه از Excel</h3><p>اول فایل را انتخاب کنید، ستون‌ها و پیش‌نمایش را کنترل کنید، سپس ثبت نهایی را بزنید.</p></div><span className="badge blue">فقط یک‌بار</span></div><div className="fields two"><label>انبار مقصد<select value={warehouseIdForImport} onChange={(event) => setWarehouseIdForImport(event.target.value)}>{activeWarehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select></label><label>فایل موجودی (.xlsx / .xls / .csv)<input type="file" accept=".xlsx,.xls,.csv" onChange={(event) => { const file = event.target.files?.[0]; if (file) void parseFile(file); }} /></label></div>{fileHeaders.length > 0 && <><div className="import-mapping"><b>ستون‌های فایل</b>{([['itemName', 'نام کالا'], ['barcode', 'بارکد / کد کالا'], ['quantity', 'مقدار / موجودی'], ['unit', 'واحد'], ['lotNumber', 'Lot'], ['supplier', 'تأمین‌کننده']] as const).map(([key, label]) => <label key={key}>{label}<select value={importMap[key] ?? -1} onChange={(event) => setImportMap((current) => ({ ...current, [key]: Number(event.target.value) }))}><option value={-1}>— ندارد —</option>{fileHeaders.map((header, index) => <option key={`${header}-${index}`} value={index}>{header}</option>)}</select></label>)}</div><div className="import-preview"><b>پیش‌نمایش: {formatNumber(normalizedImportRows.length)} ردیف معتبر از {formatNumber(fileRows.length)} ردیف</b>{invalidImportRows.length > 0 && <small className="red-text">{formatNumber(invalidImportRows.length)} ردیف مقدار خالی، نامعتبر یا منفی دارد و ثبت نمی‌شود.</small>}<div className="responsive-table"><table><thead><tr><th>کالا</th><th>بارکد</th><th>مقدار</th><th>واحد</th><th>Lot</th><th>تأمین‌کننده</th></tr></thead><tbody>{normalizedImportRows.slice(0, 5).map((row, index) => <tr key={`${row.itemName}-${index}`}><td>{row.itemName}</td><td>{row.barcode || "—"}</td><td>{formatNumber(row.quantity)}</td><td>{row.unit}</td><td>{row.lotNumber || "—"}</td><td>{row.supplier || "—"}</td></tr>)}</tbody></table></div></div><div className="form-actions"><button className="primary" type="button" onClick={() => void importInitial()} disabled={importing || !normalizedImportRows.length || Boolean(invalidImportRows.length)}>{importing ? "در حال ثبت موجودی…" : "ثبت موجودی اولیه از Excel"}</button></div></>}</article></div>}
    {permissions.canManage && <article className="panel warehouse-form warehouse-history"><div className="panel-head"><div><h3>سطح دسترسی هر انبار</h3><p>مشاهده فقط، ثبت گردش، ویرایش یا تأیید را برای هر کاربر جداگانه تعیین کنید.</p></div></div><form className="fields four" onSubmit={saveAccess}><label>انبار<select value={accessWarehouseId} onChange={(event) => setAccessWarehouseId(event.target.value)}><option value="">انتخاب انبار</option>{activeWarehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select></label><label>کاربر<select value={accessUserId} onChange={(event) => setAccessUserId(event.target.value)}><option value="">انتخاب کاربر</option>{users.filter((person) => Boolean(person.isActive)).map((person) => <option key={person.id} value={person.id}>{person.displayName}</option>)}</select></label><label>سطح<select value={accessLevel} onChange={(event) => setAccessLevel(event.target.value)}><option value="view">مشاهده</option><option value="record">ثبت گردش</option><option value="edit">ثبت و ویرایش</option><option value="approve">ثبت و تأیید</option></select></label><div className="form-actions"><button className="primary" type="submit">ذخیره دسترسی</button></div></form><div className="responsive-table"><table><thead><tr><th>انبار</th><th>کاربر</th><th>سطح</th></tr></thead><tbody>{accesses.length ? accesses.map((access) => <tr key={`${access.warehouseId}-${access.userId}`}><td>{warehouses.find((warehouse) => warehouse.id === access.warehouseId)?.name || "—"}</td><td>{users.find((person) => person.id === access.userId)?.displayName || "—"}</td><td>{access.canApprove ? "ثبت و تأیید" : access.canEdit ? "ثبت و ویرایش" : access.canRecord ? "ثبت گردش" : "مشاهده"}</td></tr>) : <tr><td colSpan={3} className="empty-cell">دسترسی اختصاصی هنوز ثبت نشده است.</td></tr>}</tbody></table></div></article>}
    {permissions.canManage && <article className="panel warehouse-catalog-panel"><div className="panel-head"><div><h3>شناسنامه مرکزی کالا</h3><p>هر کالا یک کد و واحد پایه دارد؛ موجودی همه Lotها، رزرو درخواست‌های مونتاژ و مقدار آزاد یکجا محاسبه می‌شود.</p></div><span className="badge blue">{formatNumber(catalogItems.length)} کالا</span></div><form className="fields four" onSubmit={saveCatalogItem}><label>کد یکتا<input name="code" placeholder="مثلاً PART-UPPER-10" required /></label><label>نام کالا<input name="name" required /></label><label>گروه<input name="category" placeholder="تزریقی، مونتاژ، بسته‌بندی…" /></label><label>واحد پایه<select name="baseUnit"><option>عدد</option><option>گرم</option><option>کیلوگرم</option><option>رول</option><option>بسته</option></select></label><label>بارکد<input name="barcode" /></label><label className="full-field">توضیحات<input name="description" /></label><div className="form-actions"><button className="primary">افزودن کالا</button></div></form><div className="responsive-table"><table><thead><tr><th>کد / کالا</th><th>گروه</th><th>موجودی کل</th><th>رزروشده</th><th>قابل مصرف آزاد</th><th>واحد</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>{catalogItems.length ? catalogItems.map((item) => <tr key={item.id}><td><b>{item.name}</b><small className="table-subline">{item.code}</small></td><td>{item.category || "—"}</td><td>{formatNumber(item.onHandQty)}</td><td className={Number(item.reservedQty) ? "amber-text" : ""}>{formatNumber(item.reservedQty)}</td><td className={Number(item.availableQty) <= 0 && Number(item.onHandQty) > 0 ? "red-text" : "green-text"}>{formatNumber(item.availableQty)}</td><td>{item.baseUnit}</td><td><span className={`status ${item.isActive ? "done" : "pending"}`}>{item.isActive ? "فعال" : "غیرفعال"}</span></td><td><div className="row-actions"><button type="button" className="row-edit" onClick={() => void editCatalogItem(item)}>ویرایش</button><button type="button" className={item.isActive ? "row-delete" : "secondary small-action"} onClick={() => void toggleCatalogItem(item)}>{item.isActive ? "غیرفعال" : "فعال"}</button></div></td></tr>) : <tr><td colSpan={8} className="empty-cell">با ثبت یا ورود موجودی، شناسنامه کالا به‌صورت خودکار ساخته می‌شود.</td></tr>}</tbody></table></div></article>}
    {permissions.canMove && <form className="panel warehouse-form warehouse-movement-form" onSubmit={submitMovement}><datalist id="warehouse-people">{users.map((person) => <option value={person.displayName} key={person.id} />)}</datalist><div className="panel-head"><div><h3>{movementLabel}</h3><p>در خروج، کالا و Lot از موجودی همان انبار انتخاب می‌شود و مانده به‌صورت خودکار به‌روزرسانی می‌شود.</p></div><div className="warehouse-switch"><button type="button" className={movementType === "in" ? "active" : ""} onClick={() => setMovementType("in")}>ورود</button><button type="button" className={movementType === "out" ? "active" : ""} onClick={() => setMovementType("out")}>خروج</button><button type="button" className={movementType === "return" ? "active" : ""} onClick={() => setMovementType("return")}>برگشت</button></div></div><div className="fields four"><label>انبار<select name="warehouseId" value={selectedWarehouseId} onChange={(event) => setSelectedWarehouseId(event.target.value)}>{activeWarehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select></label><label>{movementType === "out" ? "کالا / Lot موجود" : "نام کالا"}{movementType === "out" ? <select name="itemId" required><option value="">انتخاب کالا</option>{stockForMovement.map((item) => <option key={item.id} value={item.id}>{item.itemName} · Lot: {item.lotNumber || "—"} · مانده: {formatNumber(item.currentQty)} {item.unit}</option>)}</select> : <input name="itemName" required placeholder="نام کالا یا قطعه" />}</label><label>مقدار<input name="quantity" type="number" min="0.001" step="0.001" required /></label><label>واحد<select name="unit" defaultValue="عدد"><option>عدد</option><option>گرم</option><option>کیلوگرم</option><option>رول</option><option>بسته</option></select></label></div><div className="fields four"><label>Lot<input name="lotNumber" disabled={movementType === "out"} placeholder={movementType === "out" ? "از کالا خوانده می‌شود" : "Lot (در صورت وجود)"} /></label>{movementType !== "out" && <label>تأمین‌کننده<input name="supplier" placeholder="برای ورود کالا" /></label>}<label>درخواست‌کننده<input name="requesterName" list="warehouse-people" defaultValue={currentUser.displayName} placeholder="نام را انتخاب یا تایپ کنید" /></label><label>تحویل‌دهنده<input name="delivererName" list="warehouse-people" defaultValue={currentUser.displayName} placeholder="نام را انتخاب یا تایپ کنید" /></label></div><div className="fields three"><JalaliDatePicker label="تاریخ ثبت ورود / خروج" name="movementDate" defaultValue={toJalaliString(new Date())} /><label>شماره فاکتور<input name="referenceNo" placeholder="اختیاری" /></label><label>توضیحات<textarea name="notes" placeholder="علت، مقصد یا توضیح تکمیلی" /></label></div><p className="form-hint">تاریخ ثبت، همان تاریخ واقعی گردش ورود، خروج یا برگشت کالا است.</p><div className="context-strip"><span>ثبت‌کننده</span><b>{currentUser.displayName}</b><span>انباردار ثبت‌شده</span><b>{activeWarehouses.find((warehouse) => warehouse.id === selectedWarehouseId)?.keeperName || currentUser.displayName}</b></div><div className="form-actions"><button className="primary" type="submit" disabled={saving}>{saving ? "در حال ثبت…" : `ثبت ${movementLabel}`}</button></div></form>}
    <datalist id="warehouse-catalog-options">{catalogItems.filter((item) => Boolean(item.isActive)).map((item) => <option value={item.name} key={item.id}>{item.code} · {item.baseUnit}</option>)}</datalist>
    {(movementError || message) && <div className={movementError ? "form-error" : "profile-success"}>{movementError || message}</div>}
    {reorderAlerts.length > 0 && <article className="panel alert-board"><div className="panel-head"><div><h3>هشدار نقطه سفارش انبار</h3><p>این هشدار مستقل از برنامه تولید و فقط بر اساس حداقل موجودی تعریف‌شده هر انبار است.</p></div><span className="badge red">{formatNumber(reorderAlerts.length)} قلم</span></div><div className="responsive-table"><table><thead><tr><th>انبار</th><th>کالا / Lot</th><th>موجودی</th><th>نقطه سفارش</th><th>مقدار سفارش پیشنهادی</th></tr></thead><tbody>{reorderAlerts.map((item) => <tr key={item.id}><td>{warehouses.find((warehouse) => warehouse.id === item.warehouseId)?.name || "—"}</td><td><b>{item.itemName}</b><small className="table-subline">{item.lotNumber || "بدون Lot"}</small></td><td className="red-text">{formatNumber(item.currentQty)} {item.unit}</td><td>{formatNumber(item.minQty)}</td><td>{formatNumber(item.reorderQty)} {item.unit}</td></tr>)}</tbody></table></div></article>}
    <article className="panel"><div className="panel-head"><div><h3>نمای موجودی تعدادی</h3><p>برای مشاهده تفکیکی، یک انبار را انتخاب کنید؛ خروجی بر اساس همین فیلتر ساخته می‌شود.</p></div><div className="form-actions"><button type="button" className="secondary" onClick={exportStock}>خروجی Excel موجودی</button><button type="button" className="secondary" onClick={() => window.print()}>PDF / چاپ</button></div></div><div className="fields two"><label>انبار<select value={stockWarehouseId} onChange={(event) => setStockWarehouseId(event.target.value)}><option value="all">همه انبارها</option>{activeWarehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select></label><label>جست‌وجوی موجودی<input value={stockQuery} onChange={(event) => setStockQuery(event.target.value)} placeholder="نام کالا، بارکد، Lot یا تأمین‌کننده" /></label></div></article>
    <article className="panel table-panel warehouse-history"><div className="panel-head"><div><h3>پیشنهادهای انبار از تولید و QC</h3><p>این‌ها موجودی را جابه‌جا نمی‌کنند؛ مسئول انبار پس از کنترل فیزیکی و QC، گردش واقعی را دستی ثبت می‌کند.</p></div><span className="badge amber">{formatNumber(warehouseSuggestions.length)} پیشنهاد</span></div><div className="responsive-table"><table><thead><tr><th>تاریخ</th><th>کالا / قطعه</th><th>تعداد</th><th>مقصد پیشنهادی</th><th>علت</th><th>Lot ماده</th></tr></thead><tbody>{warehouseSuggestions.length ? warehouseSuggestions.map((suggestion) => <tr key={suggestion.id}><td>{normalizeJalaliDate(suggestion.workDate)}</td><td><b>{suggestion.itemName}</b></td><td>{formatNumber(suggestion.quantity)} {suggestion.unit}</td><td>{suggestion.target}</td><td>{suggestion.reason}</td><td>{suggestion.lotNumber || "—"}</td></tr>) : <tr><td colSpan={6} className="empty-cell">پس از ثبت تزریق، پیشنهاد تحویل قطعه سالم به کلین‌روم یا ضایعات پلیمری به آسیاب اینجا نمایش داده می‌شود.</td></tr>}</tbody></table></div></article>
    <article className="panel table-panel warehouse-stock-table"><div className="panel-head"><div><h3>موجودی فعلی به تفکیک انبار و Lot</h3><p>ردیف‌های با موجودی صفر نیز برای تعیین حداقل سفارش و ورود بعدی نگهداری می‌شوند.</p></div><label className="table-search">جست‌وجوی کالا یا بارکد<input value={stockQuery} onChange={(event) => setStockQuery(event.target.value)} placeholder="نام، بارکد، Lot یا تأمین‌کننده" /></label></div><div className="responsive-table"><table><thead><tr><th>انبار</th><th>کالا</th><th>بارکد</th><th>Lot</th><th>موجودی</th><th>حداقل موجودی</th><th>حداقل سفارش</th><th>واحد</th><th>تأمین‌کننده</th><th>آخرین گردش</th>{permissions.canManage && <th>تنظیم</th>}</tr></thead><tbody>{visibleStockItems.length ? visibleStockItems.map((item) => { const low = Number(item.minQty) > 0 && Number(item.currentQty) <= Number(item.minQty); return <tr key={item.id}><td>{warehouses.find((warehouse) => warehouse.id === item.warehouseId)?.name || "—"}</td><td><b>{item.itemName}</b></td><td>{item.barcode || "—"}</td><td>{item.lotNumber || "—"}</td><td className={low || Number(item.currentQty) < 0 ? "red-text" : "green-text"}>{formatNumber(item.currentQty)}{low && " ⚠"}</td><td>{Number(item.minQty) ? formatNumber(item.minQty) : "—"}</td><td>{Number(item.reorderQty) ? formatNumber(item.reorderQty) : "—"}</td><td>{item.unit}</td><td>{item.supplier || "—"}</td><td>{normalizeJalaliDate(item.lastMovementAt) || "—"}</td>{permissions.canManage && <td><button type="button" className="row-edit" onClick={() => void setReorder(item)}>تنظیم</button></td>}</tr>; }) : <tr><td colSpan={permissions.canManage ? 11 : 10} className="empty-cell">{items.length ? "موردی مطابق جست‌وجو پیدا نشد." : "هنوز موجودی ثبت نشده است. خانم قوام‌زاده می‌تواند فایل Excel موجودی اولیه را وارد کند."}</td></tr>}</tbody></table></div></article>
    <article className="panel table-panel warehouse-history"><div className="panel-head"><div><h3>گردش‌های ورود و خروج</h3><p>این سوابق حذف نمی‌شوند تا ردگیری انبار حفظ شود.</p></div><span className="badge blue">{formatNumber(movements.length)} گردش</span></div><div className="responsive-table"><table><thead><tr><th>نوع</th><th>تاریخ</th><th>انبار</th><th>کالا</th><th>مقدار</th><th>Lot</th><th>درخواست‌کننده</th><th>تحویل‌دهنده</th><th>انباردار</th></tr></thead><tbody>{movements.length ? movements.map((movement) => <tr key={movement.id}><td><span className={`status ${movement.movementType === "out" ? "pending" : "done"}`}>{movementLabels[movement.movementType]}</span></td><td>{normalizeJalaliDate(movement.movementDate)}</td><td>{movement.warehouseName}</td><td><b>{movement.itemName}</b></td><td>{formatNumber(movement.quantity)} {movement.unit}</td><td>{movement.lotNumber || "—"}</td><td>{movement.requesterName || "—"}</td><td>{movement.delivererName || "—"}</td><td>{movement.keeperName || "—"}</td></tr>) : <tr><td colSpan={9} className="empty-cell">هنوز گردش انباری ثبت نشده است.</td></tr>}</tbody></table></div></article>
  </section>;
}

function QcInspectionsView({ products, revisions, bomLines, onChanged }: { products: CatalogProduct[]; revisions: BomRevision[]; bomLines: BomLine[]; onChanged: () => Promise<void> }) {
  const [templates, setTemplates] = useState<QcTemplate[]>([]);
  const [releases, setReleases] = useState<QualityRelease[]>([]);
  const [inspections, setInspections] = useState<QcInspection[]>([]);
  const [incomingItems, setIncomingItems] = useState<string[]>([]);
  const [incomingProductName, setIncomingProductName] = useState("");
  const [permissions, setPermissions] = useState({ canInspect: false, canManage: false });
  const [mode, setMode] = useState<"release" | "incoming" | "independent">("independent");
  const [independentStage, setIndependentStage] = useState<"injection" | "in_process" | "final">("in_process");
  const [qcProductId, setQcProductId] = useState("");
  const [qcModule, setQcModule] = useState("");
  const [qcPart, setQcPart] = useState("");
  const [releaseId, setReleaseId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [templateQuery, setTemplateQuery] = useState("");
  const [results, setResults] = useState<Record<string, { resultValue: string; status: string; notes: string }>>({});
  const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch("/api/qc-inspections", { cache: "no-store" });
    const data = await response.json() as { templates?: QcTemplate[]; releases?: QualityRelease[]; inspections?: QcInspection[]; incomingItems?: string[]; permissions?: { canInspect: boolean; canManage: boolean }; error?: string };
    if (!response.ok) { setError(data.error || "دریافت کنترل‌های کیفیت انجام نشد."); return; }
    setTemplates(data.templates || []); setReleases(data.releases || []); setInspections(data.inspections || []); setIncomingItems(data.incomingItems || []); setPermissions(data.permissions || { canInspect: false, canManage: false });
  }, []);
  useEffect(() => { void load(); }, [load]);

  const selectedRelease = releases.find((release) => release.id === releaseId);
  const qcProduct = products.find((product) => product.id === qcProductId);
  const qcRevision = revisions.filter((revision) => revision.productId === qcProductId).sort((a, b) => (a.status === "active" ? -1 : 0) - (b.status === "active" ? -1 : 0) || b.revisionNo - a.revisionNo)[0];
  const qcProductLines = bomLines.filter((line) => line.bomRevisionId === qcRevision?.id);
  const qcModules = Array.from(new Set(qcProductLines.map((line) => line.section).filter(Boolean)));
  const qcParts = qcProductLines.filter((line) => !qcModule || line.section === qcModule).map((line) => ({ id: line.id, name: line.itemName, code: line.itemCode }));
  const releaseStage = selectedRelease?.sourceType === "injection" ? "injection" : selectedRelease?.sourceType === "packaging" ? "final" : "in_process";
  const eligibleTemplates = templates.filter((template) => {
    if (!template.isActive) return false;
    if (mode === "incoming") return template.stage === "incoming" && (template.productPattern === "*" || incomingProductName.includes(template.productPattern));
    if (mode === "independent") return template.stage === independentStage
      && (template.productPattern === "*" || (qcProduct?.name || "").includes(template.productPattern))
      && (!template.modulePattern || template.modulePattern === "*" || `${qcModule} ${qcPart}`.includes(template.modulePattern));
    if (!selectedRelease || template.stage !== releaseStage) return false;
    return (!template.sourceType || selectedRelease.sourceType.startsWith(template.sourceType))
      && (template.productPattern === "*" || selectedRelease.itemName.includes(template.productPattern))
      && (!template.modulePattern || template.modulePattern === "*" || (selectedRelease.moduleName || "").includes(template.modulePattern));
  }).sort((a, b) => {
    const moduleSpecificity = Number(b.modulePattern !== "*") - Number(a.modulePattern !== "*");
    if (moduleSpecificity) return moduleSpecificity;
    return b.productPattern.length - a.productPattern.length;
  });
  const selectedTemplate = eligibleTemplates.find((template) => template.id === templateId);
  useEffect(() => {
    const next = eligibleTemplates.some((template) => template.id === templateId) ? templateId : eligibleTemplates[0]?.id || "";
    if (next !== templateId) { setTemplateId(next); setResults({}); }
  }, [eligibleTemplates, templateId]);

  const setResult = (id: string, patch: Partial<{ resultValue: string; status: string; notes: string }>) => setResults((current) => ({ ...current, [id]: { ...(current[id] || { resultValue: "", status: "", notes: "" }), ...patch } }));
  const submitInspection = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setError(""); setMessage("");
    const form = new FormData(event.currentTarget);
    const payload = {
      action: mode === "release" ? "inspect-release" : mode === "incoming" ? "inspect-incoming" : "inspect-independent", sourceReleaseId: releaseId, templateId,
      stage: independentStage,
      productName: mode === "incoming" ? incomingProductName : mode === "independent" ? qcProduct?.name : form.get("productName"),
      moduleName: mode === "independent" ? [qcModule, qcPart].filter(Boolean).join(" · ") : form.get("moduleName"), lotNumber: form.get("lotNumber"), supplierName: form.get("supplierName"),
      sourceMachine: form.get("sourceMachine"), sourceMaterial: form.get("sourceMaterial"), sourceOperator: form.get("sourceOperator"), stopFormNo: form.get("stopFormNo"),
      productionDate: form.get("productionDate"), batchCounter: form.get("batchCounter"), inspectionTime: form.get("inspectionTime"),
      receivedQty: form.get("receivedQty"), sampleSize: form.get("sampleSize"), rejectedQty: form.get("rejectedQty"), notes: form.get("notes"),
      finalizeRelease: form.get("finalizeRelease") === "on",
      results: (selectedTemplate?.items || []).map((item) => ({ templateItemId: item.id, ...(results[item.id] || {}) })),
    };
    try {
      const response = await fetch("/api/qc-inspections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await response.json() as { error?: string; templates?: QcTemplate[]; releases?: QualityRelease[]; inspections?: QcInspection[] };
      if (!response.ok) throw new Error(data.error || "ثبت کنترل کیفیت انجام نشد.");
      setTemplates(data.templates || []); setReleases(data.releases || []); setInspections(data.inspections || []); setResults({}); setReleaseId(""); if (mode === "incoming") setIncomingProductName(""); setMessage("نتیجه QC ثبت و وضعیت بچ به‌روزرسانی شد.");
      await onChanged();
    } catch (submitError) { setError(submitError instanceof Error ? submitError.message : "ثبت کنترل کیفیت انجام نشد."); }
    finally { setSaving(false); }
  };

  const createTemplate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const formElement = event.currentTarget; const form = new FormData(formElement); setError("");
    const response = await fetch("/api/qc-inspections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create-template", name: form.get("name"), stage: form.get("stage"), productPattern: form.get("productPattern"), modulePattern: form.get("modulePattern"), sourceType: form.get("sourceType") }) });
    const data = await response.json() as { error?: string; templates?: QcTemplate[]; releases?: QualityRelease[]; inspections?: QcInspection[] };
    if (!response.ok) { setError(data.error || "قالب ساخته نشد."); return; } setTemplates(data.templates || []); setReleases(data.releases || []); setInspections(data.inspections || []); formElement.reset(); setMessage("قالب QC ساخته شد؛ اکنون مشخصه‌های آن را اضافه کنید.");
  };
  const addCriterion = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const formElement = event.currentTarget; const form = new FormData(formElement); setError("");
    const response = await fetch("/api/qc-inspections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "add-template-item", templateId: form.get("templateId"), category: form.get("category"), criterion: form.get("criterion"), specification: form.get("specification"), resultType: form.get("resultType"), minValue: form.get("minValue"), maxValue: form.get("maxValue"), unit: form.get("unit"), methodTool: form.get("methodTool"), checkFrequency: form.get("checkFrequency") }) });
    const data = await response.json() as { error?: string; templates?: QcTemplate[]; releases?: QualityRelease[]; inspections?: QcInspection[] };
    if (!response.ok) { setError(data.error || "مشخصه اضافه نشد."); return; } setTemplates(data.templates || []); setReleases(data.releases || []); setInspections(data.inspections || []); formElement.reset(); setMessage("مشخصه کنترلی به قالب اضافه شد.");
  };
  const manageQc = async (payload: Record<string, unknown>, success: string) => {
    setError(""); setMessage("");
    const response = await fetch("/api/qc-inspections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const data = await response.json() as { error?: string; templates?: QcTemplate[]; releases?: QualityRelease[]; inspections?: QcInspection[] };
    if (!response.ok) { setError(data.error || "تغییر قالب QC انجام نشد."); return; }
    setTemplates(data.templates || []); setReleases(data.releases || []); setInspections(data.inspections || []); setMessage(success);
  };
  const editTemplate = async (template: QcTemplate) => {
    const name = window.prompt("نام قالب:", template.name); if (name === null) return;
    const productPattern = window.prompt("عبارت محصول (* برای همه):", template.productPattern); if (productPattern === null) return;
    const modulePattern = window.prompt("عبارت ماژول (* برای همه):", template.modulePattern); if (modulePattern === null) return;
    await manageQc({ action: "update-template", templateId: template.id, name, stage: template.stage, productPattern, modulePattern, sourceType: template.sourceType }, "قالب QC ویرایش شد.");
  };
  const toggleTemplate = async (template: QcTemplate) => {
    const active = !Boolean(template.isActive); if (!window.confirm(`قالب «${template.name}» ${active ? "فعال" : "غیرفعال"} شود؟`)) return;
    await manageQc({ action: "set-template-active", templateId: template.id, isActive: active }, `قالب ${active ? "فعال" : "غیرفعال"} شد.`);
  };
  const deleteTemplate = async (template: QcTemplate) => {
    if (!window.confirm(`قالب «${template.name}» و همه مشخصه‌های بدون سابقه آن حذف شود؟`)) return;
    await manageQc({ action: "delete-template", templateId: template.id }, "قالب بدون سابقه حذف شد.");
  };
  const editCriterion = async (item: QcTemplateItem) => {
    const criterion = window.prompt("عنوان مشخصه:", item.criterion); if (criterion === null) return;
    const specification = window.prompt("استاندارد پذیرش:", item.specification); if (specification === null) return;
    const methodTool = window.prompt("روش یا ابزار کنترل:", item.methodTool); if (methodTool === null) return;
    const checkFrequency = window.prompt("تناوب کنترل:", item.checkFrequency); if (checkFrequency === null) return;
    await manageQc({ action: "update-template-item", itemId: item.id, category: item.category, criterion, specification, resultType: item.resultType, minValue: item.minValue, maxValue: item.maxValue, unit: item.unit, methodTool, checkFrequency, isRequired: Boolean(item.isRequired) }, "مشخصه QC ویرایش شد.");
  };
  const deleteCriterion = async (item: QcTemplateItem) => {
    if (!window.confirm(`مشخصه «${item.criterion}» حذف شود؟`)) return;
    await manageQc({ action: "delete-template-item", itemId: item.id }, "مشخصه بدون سابقه حذف شد.");
  };
  const visibleAdminTemplates = templates.filter((template) => !templateQuery.trim() || [template.name, template.productPattern, template.modulePattern].some((value) => value.toLocaleLowerCase("fa-IR").includes(templateQuery.trim().toLocaleLowerCase("fa-IR"))));
  const exportQc = () => {
    const rows = inspections.map((inspection) => ({ شماره: inspection.inspectionNo, تاریخ: normalizeJalaliDate(inspection.inspectedAt), ساعت: inspection.inspectionTime, مرحله: inspection.templateName, محصول: inspection.productName, Lot: inspection.lotNumber, تامین_کننده: inspection.supplierName, دستگاه: inspection.sourceMachine, جنس_مواد: inspection.sourceMaterial, اپراتور_منبع: inspection.sourceOperator, فرم_توقف_یا_نامنطبق: inspection.stopFormNo, دریافت: inspection.receivedQty, نمونه: inspection.sampleSize, قبول: inspection.acceptedQty, رد: inspection.rejectedQty, نتیجه: inspection.result === "pass" ? "قبول" : "رد", بازرس: inspection.inspectedByName, توضیحات: inspection.notes }));
    const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "سوابق QC"); XLSX.writeFile(workbook, `BPA-QC-${toJalaliString(new Date()).replaceAll("/", "-")}.xlsx`);
  };

  return <section className="qc-inspection-page"><div className="welcome-row compact"><div><p className="eyebrow">کنترل محصول‌محور و متصل به Lot</p><h1>کنترل کیفیت تخصصی</h1><p className="muted">تأیید یا رد بچ فقط از روی چک‌لیست مرحله و محصول انجام می‌شود؛ پس از قبولی، انبار مقصد اجازه دریافت دارد.</p></div><div className="row-actions no-print"><button className="secondary" type="button" onClick={exportQc}>خروجی Excel</button><button className="secondary" type="button" onClick={() => window.print()}>چاپ / ذخیره PDF</button></div></div>
    <div className="warehouse-kpis"><article className="panel"><span>در انتظار QC</span><strong>{formatNumber(releases.length)}</strong><small>بچ تزریق، مونتاژ یا بسته‌بندی</small></article><article className="panel"><span>بازرسی ثبت‌شده</span><strong>{formatNumber(inspections.length)}</strong><small>سوابق غیرقابل حذف</small></article><article className="panel"><span>ردشده</span><strong>{formatNumber(inspections.filter((row) => row.result === "fail").length)}</strong><small>نیازمند اقدام اصلاحی یا ضایعات</small></article></div>
    {permissions.canInspect && <form className="panel warehouse-form qc-form" onSubmit={submitInspection}><div className="panel-head"><div><h3>ثبت نتیجه کنترل</h3><p>کنترل مستقل برای ثبت روزانه محصول/ماژول/قطعه است؛ کنترل بچ برای آزادسازی انبار استفاده می‌شود.</p></div><div className="warehouse-switch"><button type="button" className={mode === "independent" ? "active" : ""} onClick={() => { setMode("independent"); setTemplateId(""); setResults({}); }}>کنترل مستقل</button><button type="button" className={mode === "release" ? "active" : ""} onClick={() => { setMode("release"); setTemplateId(""); setResults({}); }}>تعیین تکلیف بچ</button><button type="button" className={mode === "incoming" ? "active" : ""} onClick={() => { setMode("incoming"); setTemplateId(""); setResults({}); }}>اقلام ورودی</button></div></div>
      {mode === "release" ? <div className="fields two"><label>بچ منتظر کنترل<select value={releaseId} onChange={(event) => { setReleaseId(event.target.value); setTemplateId(""); setResults({}); }} required><option value="">انتخاب بچ</option>{releases.map((release) => <option key={release.id} value={release.id}>{release.releaseNo} · {release.itemName}{release.moduleName ? ` · ${release.moduleName}` : ""} · Lot {release.lotNumber || "—"} · {formatNumber(release.quantity)} {release.unit}</option>)}</select></label><label>قالب متناسب<select value={templateId} onChange={(event) => { setTemplateId(event.target.value); setResults({}); }} required><option value="">انتخاب قالب</option>{eligibleTemplates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</select></label></div> : mode === "incoming" ? <><div className="fields four"><label>کالای ورودی<select value={incomingProductName} onChange={(event) => { setIncomingProductName(event.target.value); setTemplateId(""); setResults({}); }} required><option value="">انتخاب کالا</option>{incomingItems.map((item) => <option key={item} value={item}>{item}</option>)}</select></label><label>Lot / پارت<input name="lotNumber" /></label><label>تأمین‌کننده<input name="supplierName" /></label><label>قالب ورودی<select value={templateId} onChange={(event) => { setTemplateId(event.target.value); setResults({}); }} required><option value="">انتخاب قالب</option>{eligibleTemplates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</select></label></div><div className="fields four"><label>دستگاه / قالب<input name="sourceMachine" /></label><label>جنس مواد<input name="sourceMaterial" /></label><label>اپراتور تزریق / منبع<input name="sourceOperator" /></label><label>شماره فرم توقف / نامنطبق<input name="stopFormNo" /></label></div></> : <><div className="fields four"><label>مرحله کنترل<select value={independentStage} onChange={(event) => { setIndependentStage(event.target.value as typeof independentStage); setTemplateId(""); setResults({}); }}><option value="injection">قطعات تزریقی</option><option value="in_process">حین تولید / مونتاژ</option><option value="final">محصول نهایی</option></select></label><label>محصول<select value={qcProductId} onChange={(event) => { setQcProductId(event.target.value); setQcModule(""); setQcPart(""); setTemplateId(""); setResults({}); }} required><option value="">انتخاب محصول</option>{products.filter((product) => Boolean(product.isActive)).map((product) => <option value={product.id} key={product.id}>{product.name}</option>)}</select></label><label>ماژول<select value={qcModule} onChange={(event) => { setQcModule(event.target.value); setQcPart(""); setTemplateId(""); setResults({}); }}><option value="">کل محصول / بدون ماژول</option>{qcModules.map((module) => <option value={module} key={module}>{module}</option>)}</select></label><label>قطعه<select value={qcPart} onChange={(event) => { setQcPart(event.target.value); setTemplateId(""); setResults({}); }}><option value="">کل ماژول / بدون قطعه</option>{qcParts.map((part) => <option value={part.name} key={part.id}>{part.name}{part.code ? ` · ${part.code}` : ""}</option>)}</select></label></div><div className="fields four"><label>قالب QC<select value={templateId} onChange={(event) => { setTemplateId(event.target.value); setResults({}); }} required><option value="">انتخاب قالب متناسب</option>{eligibleTemplates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</select></label><label>Lot / پارت<input name="lotNumber" /></label><label>دستگاه / قالب<input name="sourceMachine" /></label><label>اپراتور / منبع<input name="sourceOperator" /></label></div></>}
      {selectedTemplate?.id.startsWith("QCT-FR-QC-0") && <div className="qc-source-strip"><span>فرم مرجع</span><b>{selectedTemplate.id.startsWith("QCT-FR-QC-01") ? "FR-QC-01" : "FR-QC-02"} · بازنگری 02</b><span>تناوب</span><b>هر ساعت · نمونه ۱۰ عددی</b><span>{mode === "incoming" ? "کالا" : mode === "independent" ? "محصول / ماژول / قطعه" : "ماژول"}</span><b>{mode === "incoming" ? incomingProductName || "—" : mode === "independent" ? [qcProduct?.name, qcModule, qcPart].filter(Boolean).join(" · ") || "—" : selectedRelease?.moduleName || "—"}</b></div>}
      <div className="fields four"><JalaliDatePicker label="تاریخ تولید / ورود" name="productionDate" defaultValue={toJalaliString(new Date())} /><label>کانتر / شماره بچ<input name="batchCounter" /></label><label>ساعت بازرسی<input name="inspectionTime" type="time" required /></label><label>تعداد دریافتی<input key={selectedRelease?.id || incomingProductName || "incoming-qty"} name="receivedQty" type="number" min="0" step="0.001" defaultValue={selectedRelease?.quantity || ""} required /></label></div>
      <div className="fields three"><label>تعداد نمونه<input key={selectedTemplate?.id || "sample"} name="sampleSize" type="number" min="1" step="1" defaultValue={selectedTemplate?.id.startsWith("QCT-FR-QC-0") ? 10 : undefined} required /></label><label>تعداد ردشده<input name="rejectedQty" type="number" min="0" step="0.001" defaultValue="0" required /></label><label>توضیحات کلی<input name="notes" /></label></div>
      {mode === "release" && <label key={selectedRelease?.id || "release-finalize"} className="qc-finalize-check"><input name="finalizeRelease" type="checkbox" /><span><b>پایان کنترل این بچ و تعیین تکلیف انبار</b><small>برای بازدیدهای ساعتی تیک نزنید؛ فقط در آخرین کنترلِ قابل قبول فعال شود.</small></span></label>}
      {selectedTemplate && <div className="responsive-table qc-checklist"><table><thead><tr><th>گروه</th><th>مشخصه</th><th>استاندارد پذیرش</th><th>روش / تناوب</th><th>نتیجه</th><th>یادداشت</th></tr></thead><tbody>{selectedTemplate.items.map((item) => { const row = results[item.id] || { resultValue: "", status: "", notes: "" }; const numeric = Number(row.resultValue); const numericStatus = row.resultValue && Number.isFinite(numeric) ? ((item.minValue == null || numeric >= item.minValue) && (item.maxValue == null || numeric <= item.maxValue) ? "pass" : "fail") : ""; return <tr key={item.id}><td>{item.category || "—"}</td><td><b>{item.criterion}</b></td><td>{item.specification}<small className="table-subline">{item.resultType === "number" ? `${item.minValue ?? "—"} تا ${item.maxValue ?? "—"} ${item.unit}` : ""}</small></td><td>{item.methodTool || "—"}<small className="table-subline">{item.checkFrequency || "—"}</small></td><td>{item.resultType === "number" ? <div><input type="number" step="any" value={row.resultValue} onChange={(event) => setResult(item.id, { resultValue: event.target.value })} required /><span className={`status ${numericStatus === "pass" ? "done" : numericStatus === "fail" ? "pending" : "active"}`}>{numericStatus === "pass" ? "قبول" : numericStatus === "fail" ? "رد" : "اندازه‌گیری"}</span></div> : <select value={row.status} onChange={(event) => setResult(item.id, { status: event.target.value })} required><option value="">انتخاب</option><option value="pass">قبول</option><option value="fail">رد</option></select>}</td><td><input value={row.notes} onChange={(event) => setResult(item.id, { notes: event.target.value })} placeholder="اختیاری" /></td></tr>; })}</tbody></table></div>}
      <div className="form-actions"><button className="primary" disabled={saving || !selectedTemplate}>{saving ? "در حال ثبت…" : "ثبت نهایی کنترل کیفیت"}</button></div></form>}
    {(error || message) && <div data-scope="warehouse-transfer" className={error ? "form-error" : "profile-success"}>{error || message}</div>}
    {permissions.canManage && <details className="panel qc-template-admin no-print"><summary><b>مدیریت قالب‌ها و مشخصه‌های QC</b><span>ساخت، ویرایش، غیرفعال‌سازی و حذف امن</span></summary><div className="qc-admin-grid"><form onSubmit={createTemplate}><h3>قالب جدید</h3><div className="fields two"><label>نام قالب<input name="name" required /></label><label>مرحله<select name="stage"><option value="incoming">اقلام ورودی</option><option value="injection">تزریق</option><option value="in_process">حین تولید</option><option value="final">محصول نهایی</option></select></label><label>عبارت محصول<input name="productPattern" placeholder="مثلاً تروکار 10 یا *" /></label><label>عبارت ماژول<input name="modulePattern" placeholder="مثلاً ماندرن یا *" /></label><label>نوع منبع<select name="sourceType"><option value="">عمومی</option><option value="injection">تزریق</option><option value="production">تولید</option><option value="packaging">بسته‌بندی</option></select></label></div><button className="secondary">ساخت قالب</button></form><form onSubmit={addCriterion}><h3>افزودن مشخصه</h3><div className="fields two"><label>قالب<select name="templateId" required><option value="">انتخاب</option>{templates.map((template) => <option value={template.id} key={template.id}>{template.name}</option>)}</select></label><label>گروه<input name="category" /></label><label>عنوان مشخصه<input name="criterion" required /></label><label>استاندارد پذیرش<input name="specification" /></label><label>روش / ابزار کنترل<input name="methodTool" placeholder="کولیس، ترازو، تست دستی…" /></label><label>تناوب کنترل<input name="checkFrequency" placeholder="هر ساعت، هر بچ…" /></label><label>نوع نتیجه<select name="resultType"><option value="pass_fail">قبول / رد</option><option value="number">عددی</option></select></label><label>واحد<input name="unit" /></label><label>حداقل<input name="minValue" type="number" step="any" /></label><label>حداکثر<input name="maxValue" type="number" step="any" /></label></div><button className="secondary">افزودن مشخصه</button></form></div><div className="qc-template-library"><label className="table-search">جست‌وجوی قالب<input value={templateQuery} onChange={(event) => setTemplateQuery(event.target.value)} placeholder="نام محصول، ماژول یا قالب" /></label>{visibleAdminTemplates.map((template) => <details key={template.id} className="qc-template-row"><summary><span><b>{template.name}</b><small>{template.stage} · {template.productPattern} · {formatNumber(template.items.length)} مشخصه</small></span><span className={`status ${template.isActive ? "done" : "pending"}`}>{template.isActive ? "فعال" : "غیرفعال"}</span></summary><div className="row-actions"><button type="button" className="row-edit" onClick={() => void editTemplate(template)}>ویرایش قالب</button><button type="button" className="secondary small-action" onClick={() => void toggleTemplate(template)}>{template.isActive ? "غیرفعال‌سازی" : "فعال‌سازی"}</button><button type="button" className="row-delete" onClick={() => void deleteTemplate(template)}>حذف امن</button></div><div className="responsive-table"><table><thead><tr><th>مشخصه</th><th>استاندارد</th><th>روش / تناوب</th><th>عملیات</th></tr></thead><tbody>{template.items.map((item) => <tr key={item.id}><td><b>{item.criterion}</b><small className="table-subline">{item.category || "—"}</small></td><td>{item.specification || "—"}</td><td>{item.methodTool || "—"}<small className="table-subline">{item.checkFrequency || "—"}</small></td><td><div className="row-actions"><button type="button" className="row-edit" onClick={() => void editCriterion(item)}>ویرایش</button><button type="button" className="row-delete" onClick={() => void deleteCriterion(item)}>حذف</button></div></td></tr>)}</tbody></table></div></details>)}</div></details>}
    <article className="panel table-panel"><div className="panel-head"><div><h3>سوابق کنترل کیفیت</h3><p>نتیجه، بازرس، Lot و جزئیات هر مشخصه نگهداری می‌شود.</p></div><span className="badge blue">{formatNumber(inspections.length)} رکورد</span></div><div className="responsive-table"><table><thead><tr><th>شماره / تاریخ</th><th>قالب / محصول</th><th>Lot</th><th>نمونه</th><th>نوع بازدید</th><th>قبول / رد</th><th>بازرس</th><th>جزئیات</th></tr></thead><tbody>{inspections.length ? inspections.map((inspection) => <tr key={inspection.id}><td><b>{inspection.inspectionNo}</b><small className="table-subline">{normalizeJalaliDate(inspection.inspectedAt)} · {inspection.inspectionTime || "—"}</small></td><td><b>{inspection.productName}</b><small className="table-subline">{inspection.templateName}</small></td><td>{inspection.lotNumber || "—"}</td><td>{formatNumber(inspection.sampleSize)}</td><td><span className={`status ${inspection.finalizedRelease ? "done" : "active"}`}>{inspection.finalizedRelease ? "نهایی" : "مرحله‌ای"}</span></td><td><span className={`status ${inspection.result === "pass" ? "done" : "pending"}`}>{inspection.result === "pass" ? "قبول" : "رد"}</span><small className="table-subline">{formatNumber(inspection.acceptedQty)} / {formatNumber(inspection.rejectedQty)}</small></td><td>{inspection.inspectedByName}</td><td><details><summary>مشاهده</summary><ul className="qc-result-list">{inspection.results.map((result) => <li key={result.id} className={result.status === "pass" ? "green-text" : "red-text"}>{result.criterion}: {result.resultValue || (result.status === "pass" ? "قبول" : "رد")}</li>)}</ul></details></td></tr>) : <tr><td colSpan={8} className="empty-cell">هنوز بازرسی تخصصی ثبت نشده است.</td></tr>}</tbody></table></div></article>
  </section>;
}

function NonconformitiesView({ onChanged }: { onChanged: () => Promise<void> }) {
  const [ncrs, setNcrs] = useState<Nonconformity[]>([]); const [people, setPeople] = useState<NcrPerson[]>([]);
  const [permissions, setPermissions] = useState({ canDisposition: false, currentUserId: "", canCompleteAny: false });
  const [selected, setSelected] = useState<Nonconformity | null>(null); const [disposition, setDisposition] = useState("quarantine");
  const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    const response = await fetch("/api/nonconformities", { cache: "no-store" });
    const data = await response.json() as { ncrs?: Nonconformity[]; people?: NcrPerson[]; permissions?: { canDisposition: boolean; currentUserId: string; canCompleteAny: boolean }; error?: string };
    if (!response.ok) { setError(data.error || "دریافت عدم انطباق‌ها انجام نشد."); return; }
    setNcrs(data.ncrs || []); setPeople(data.people || []); setPermissions(data.permissions || { canDisposition: false, currentUserId: "", canCompleteAny: false });
  }, []);
  useEffect(() => { void load(); }, [load]);
  const statusLabels: Record<string, string> = { awaiting_disposition: "در انتظار تعیین تکلیف", quarantined: "قرنطینه", rework_assigned: "در حال اصلاح", awaiting_reinspection: "در انتظار کنترل مجدد", awaiting_warehouse: "در انتظار دریافت انبار", reopened: "مردود در کنترل مجدد", closed_released: "بسته؛ قبول مجدد", closed_disposed: "بسته؛ تحویل ضایعات/آسیاب" };
  const dispositionLabels: Record<string, string> = { quarantine: "قرنطینه", rework: "اصلاح", scrap: "ضایعات", mill: "آسیاب" };
  const submitDisposition = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!selected) return; setSaving(true); setError(""); setMessage(""); const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/nonconformities", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "set-disposition", id: selected.id, disposition, reason: form.get("reason"), assignedToUserId: form.get("assignedToUserId"), dueDate: form.get("dueDate"), notes: form.get("notes") }) });
      const data = await response.json() as { ncrs?: Nonconformity[]; people?: NcrPerson[]; permissions?: typeof permissions; error?: string };
      if (!response.ok) throw new Error(data.error || "تعیین تکلیف انجام نشد."); setNcrs(data.ncrs || []); setPeople(data.people || []); if (data.permissions) setPermissions(data.permissions); setSelected(null); setMessage("تعیین تکلیف ثبت و به کارپوشه مسئول بعدی ارسال شد."); await onChanged();
    } catch (submitError) { setError(submitError instanceof Error ? submitError.message : "تعیین تکلیف انجام نشد."); } finally { setSaving(false); }
  };
  const completeRework = async (ncr: Nonconformity) => {
    const quantity = window.prompt(`تعداد اصلاح‌شده «${ncr.productName}» برای کنترل مجدد:`, String(ncr.rejectedQty)); if (quantity === null) return;
    const notes = window.prompt("توضیحات اقدام اصلاحی انجام‌شده:", "") ?? ""; setError("");
    const response = await fetch("/api/nonconformities", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "complete-rework", id: ncr.id, quantity, notes }) });
    const data = await response.json() as { ncrs?: Nonconformity[]; people?: NcrPerson[]; permissions?: typeof permissions; error?: string };
    if (!response.ok) { setError(data.error || "ثبت پایان اصلاح انجام نشد."); return; } setNcrs(data.ncrs || []); setPeople(data.people || []); if (data.permissions) setPermissions(data.permissions); setMessage("بچ اصلاح‌شده برای کنترل مجدد QC ساخته شد."); await onChanged();
  };
  const exportNcr = () => {
    const rows = ncrs.map((ncr) => ({ شماره: ncr.ncrNo, تاریخ: normalizeJalaliDate(ncr.createdAt), محصول: ncr.productName, Lot: ncr.lotNumber, تعداد_مردود: ncr.rejectedQty, واحد: ncr.unit, وضعیت: statusLabels[ncr.status] || ncr.status, تعیین_تکلیف: dispositionLabels[ncr.disposition] || ncr.disposition, علت: ncr.reason, مسئول: ncr.assignedToName, مهلت: ncr.dueDate, توضیحات: ncr.dispositionNotes, بسته_توسط: ncr.closedByName }));
    const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "عدم انطباق"); XLSX.writeFile(workbook, `BPA-NCR-${toJalaliString(new Date()).replaceAll("/", "-")}.xlsx`);
  };
  const openCount = ncrs.filter((ncr) => !ncr.status.startsWith("closed_")).length;
  return <section className="ncr-page"><div className="welcome-row compact"><div><p className="eyebrow">از رد QC تا تعیین تکلیف نهایی</p><h1>عدم انطباق، اصلاح و ضایعات</h1><p className="muted">هر رد QC پرونده مستقل می‌سازد؛ هیچ موردی بدون تعیین تکلیف، کنترل مجدد یا دریافت انبار بسته نمی‌شود.</p></div><div className="row-actions no-print"><button className="secondary" onClick={exportNcr}>خروجی Excel</button><button className="secondary" onClick={() => window.print()}>چاپ / ذخیره PDF</button></div></div>
    <div className="warehouse-kpis"><article className="panel"><span>پرونده باز</span><strong>{formatNumber(openCount)}</strong><small>نیازمند اقدام</small></article><article className="panel"><span>در حال اصلاح</span><strong>{formatNumber(ncrs.filter((ncr) => ncr.status === "rework_assigned").length)}</strong><small>در کارپوشه تولید یا تزریق</small></article><article className="panel"><span>بسته‌شده</span><strong>{formatNumber(ncrs.filter((ncr) => ncr.status.startsWith("closed_")).length)}</strong><small>قبول مجدد یا تحویل انبار مقصد</small></article></div>
    {permissions.canDisposition && selected && <form className="panel ncr-action-form" onSubmit={submitDisposition}><div className="panel-head"><div><h3>تعیین تکلیف {selected.ncrNo}</h3><p>{selected.productName} · Lot {selected.lotNumber || "—"} · {formatNumber(selected.rejectedQty)} {selected.unit}</p></div><button type="button" className="row-delete" onClick={() => setSelected(null)}>بستن</button></div><div className="fields four"><label>تصمیم<select value={disposition} onChange={(event) => setDisposition(event.target.value)}><option value="quarantine">قرنطینه</option>{selected.sourceType !== "incoming" && !selected.sourceType.startsWith("injection") && <option value="rework">ارجاع برای اصلاح</option>}<option value="scrap">انبار ضایعات</option>{selected.sourceType.startsWith("injection") && <option value="mill">انبار آسیاب</option>}</select></label><label>علت<input name="reason" placeholder="علت عدم انطباق / تصمیم" required /></label>{disposition === "rework" && <><label>مسئول اصلاح<select name="assignedToUserId" required><option value="">انتخاب مسئول</option>{people.map((person) => <option value={person.id} key={person.id}>{person.displayName} · {person.roleTitle}</option>)}</select></label><JalaliDatePicker label="مهلت اصلاح" name="dueDate" defaultValue={toJalaliString(new Date())} /></>}</div><label className="full-field">توضیحات تصمیم<textarea name="notes" placeholder="اقدام مورد انتظار، شرایط قرنطینه یا توضیحات تحویل" /></label><div className="form-actions"><button className="primary" disabled={saving}>{saving ? "در حال ثبت…" : "ثبت تعیین تکلیف"}</button></div></form>}
    {(error || message) && <div data-scope="purchase" className={error ? "form-error" : "profile-success"}>{error || message}</div>}
    <article className="panel table-panel"><div className="panel-head"><div><h3>کارپوشه عدم انطباق‌ها</h3><p>تاریخچه تصمیم و اقدام هر پرونده حفظ می‌شود.</p></div><span className="badge amber">{formatNumber(ncrs.length)} پرونده</span></div><div className="responsive-table"><table><thead><tr><th>پرونده / تاریخ</th><th>محصول / Lot</th><th>مقدار مردود</th><th>وضعیت</th><th>تصمیم / مسئول</th><th>علت</th><th>عملیات</th><th>تاریخچه</th></tr></thead><tbody>{ncrs.length ? ncrs.map((ncr) => { const canComplete = ncr.status === "rework_assigned" && (permissions.canCompleteAny || permissions.currentUserId === ncr.assignedToUserId); const canDecide = permissions.canDisposition && ["awaiting_disposition", "quarantined", "reopened"].includes(ncr.status); return <tr key={ncr.id}><td><b>{ncr.ncrNo}</b><small className="table-subline">{normalizeJalaliDate(ncr.createdAt)}</small></td><td><b>{ncr.productName}</b><small className="table-subline">Lot: {ncr.lotNumber || "—"}</small></td><td>{formatNumber(ncr.rejectedQty)} {ncr.unit}</td><td><span className={`status ${ncr.status.startsWith("closed_") ? "done" : ncr.status === "reopened" ? "pending" : "active"}`}>{statusLabels[ncr.status] || ncr.status}</span></td><td>{dispositionLabels[ncr.disposition] || "—"}<small className="table-subline">{ncr.assignedToName || (ncr.status === "awaiting_warehouse" ? "مسئول انبار مقصد" : "—")}</small></td><td>{ncr.reason || "—"}</td><td><div className="row-actions">{canDecide && <button type="button" className="row-edit" onClick={() => { setSelected(ncr); setDisposition(ncr.disposition || "quarantine"); }}>تعیین تکلیف</button>}{canComplete && <button type="button" className="row-edit" onClick={() => void completeRework(ncr)}>پایان اصلاح</button>}{ncr.status === "awaiting_reinspection" && <span className="muted">در کارپوشه QC</span>}{ncr.status === "awaiting_warehouse" && <span className="muted">دریافت از منوی انتقال</span>}</div></td><td><details><summary>مشاهده</summary><ul className="ncr-history">{ncr.history.map((row) => <li key={row.id}><b>{normalizeJalaliDate(row.createdAt)} · {row.createdByName}</b><span>{row.detail}</span></li>)}</ul></details></td></tr>; }) : <tr><td colSpan={8} className="empty-cell">عدم انطباقی ثبت نشده است.</td></tr>}</tbody></table></div></article>
  </section>;
}

function TransfersView({ currentUser, warehouses, items, transfers, releases, onChanged }: { currentUser: FactoryUser; warehouses: Warehouse[]; items: InventoryItem[]; transfers: WarehouseTransfer[]; releases: QualityRelease[]; onChanged: () => Promise<void> }) {
  const [sourceWarehouseId, setSourceWarehouseId] = useState(""); const [targetWarehouseId, setTargetWarehouseId] = useState(""); const [error, setError] = useState(""); const [saving, setSaving] = useState(false); const [qcComments, setQcComments] = useState<Record<string, string>>({});
  const activeWarehouses = warehouses.filter((warehouse) => warehouse.isActive);
  const sourceItems = items.filter((item) => item.warehouseId === sourceWarehouseId && Number(item.currentQty) > 0);
  const isManager = currentUser.roleTitle.includes("سرپرست انبارها");
  const isQc = currentUser.roleTitle.includes("QC");
  const submit = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const formElement = event.currentTarget; setSaving(true); setError(""); const form = new FormData(formElement); try { const response = await fetch("/api/warehouse-transfers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create", sourceWarehouseId, targetWarehouseId, itemId: form.get("itemId"), quantity: form.get("quantity"), movementDate: form.get("movementDate"), notes: form.get("notes") }) }); const data = await response.json() as { error?: string }; if (!response.ok) throw new Error(data.error || "ثبت حواله انجام نشد."); formElement.reset(); setTargetWarehouseId(""); await onChanged(); } catch (e) { setError(e instanceof Error ? e.message : "ثبت حواله انجام نشد."); } finally { setSaving(false); } };
  const act = async (transfer: WarehouseTransfer, action: "dispatch" | "receive" | "qc-approve" | "qc-reject") => { setError(""); const response = await fetch("/api/warehouse-transfers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, id: transfer.id, movementDate: toJalaliString(new Date()), comment: qcComments[`transfer-${transfer.id}`] || "" }) }); const data = await response.json() as { error?: string }; if (!response.ok) { setError(data.error || "عملیات حواله انجام نشد."); return; } await onChanged(); };
  const receiveRelease = async (release: QualityRelease) => { setError(""); const response = await fetch("/api/quality-releases", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "receive", id: release.id, comment: "دریافت پس از بازرسی تخصصی QC" }) }); const data = await response.json() as { error?: string }; if (!response.ok) { setError(data.error || "ثبت ورود بچ انجام نشد."); return; } await onChanged(); };
  const statusLabel: Record<WarehouseTransfer["status"], string> = { requested: "در انتظار ارسال مبدا", dispatched: "ارسال شد - منتظر تایید مقصد", received: "دریافت و تکمیل شد" };
  const quickRoutes = [["WH-CLEAN", "WH-PACK", "کلین‌روم → بسته‌بندی"], ["WH-PACK", "WH-FIN", "بسته‌بندی → محصول نهایی"], ["WH-RAW", "WH-CLEAN", "مواد اولیه → کلین‌روم"], ["WH-CLEAN", "WH-SCRAP", "کلین‌روم → ضایعات"], ["WH-SCRAP", "WH-MILL", "ضایعات پلیمری → آسیاب"]] as const;
  return <section><div className="welcome-row compact"><div><p className="eyebrow">حواله، QC و تأیید دریافت مقصد</p><h1>انتقال بین انبارها</h1><p className="muted">در مسیرهای کلین‌روم، بسته‌بندی و محصول نهایی، ورود مقصد فقط پس از تأیید QC فعال می‌شود و Lot در تمام مسیر حفظ می‌گردد.</p></div><span className="revision-chip">چرخه کنترل‌شده</span></div><form className="panel transfer-form" onSubmit={submit}><div className="panel-head"><div><h3>ثبت حواله انتقال</h3><p>برای تحویل قطعه به کلین‌روم، انتقال به بسته‌بندی، محصول نهایی و ضایعات از مسیر آماده استفاده کنید.</p></div></div><div className="quick-routes"><b>مسیر آماده:</b>{quickRoutes.map(([sourceCode, targetCode, label]) => <button type="button" key={label} onClick={() => { setSourceWarehouseId(activeWarehouses.find((warehouse) => warehouse.code === sourceCode)?.id || ""); setTargetWarehouseId(activeWarehouses.find((warehouse) => warehouse.code === targetCode)?.id || ""); }}>{label}</button>)}</div><div className="fields four"><label>انبار مبدا<select value={sourceWarehouseId} onChange={(event) => { setSourceWarehouseId(event.target.value); if (event.target.value === targetWarehouseId) setTargetWarehouseId(""); }} required><option value="">انتخاب مبدا</option>{activeWarehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select></label><label>انبار مقصد<select value={targetWarehouseId} onChange={(event) => setTargetWarehouseId(event.target.value)} required><option value="">انتخاب مقصد</option>{activeWarehouses.filter((warehouse) => warehouse.id !== sourceWarehouseId).map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select></label><label>کالا / Lot مبدا<select name="itemId" required disabled={!sourceWarehouseId}><option value="">انتخاب کالا</option>{sourceItems.map((item) => <option key={item.id} value={item.id}>{item.itemName} · Lot {item.lotNumber || "—"} · مانده {formatNumber(item.currentQty)} {item.unit}</option>)}</select></label><label>مقدار<input name="quantity" type="number" min="0.001" step="0.001" required /></label></div><div className="fields two"><JalaliDatePicker label="تاریخ حواله" name="movementDate" defaultValue={toJalaliString(new Date())} /><label>توضیحات<textarea name="notes" placeholder="مثلاً تحویل قطعه تزریق‌شده به کلین‌روم" /></label></div>{error && <div className="form-error">{error}</div>}<div className="form-actions"><button className="primary" disabled={saving}>{saving ? "در حال ثبت…" : "ثبت حواله"}</button></div></form>
    <article className="panel table-panel quality-release-table"><div className="panel-head"><div><h3>بچ‌های خروجی تولید در انتظار QC</h3><p>تعیین نتیجه فقط در منوی «کنترل کیفیت تخصصی» انجام می‌شود؛ اینجا انبار مقصد فقط بچ تأییدشده را دریافت می‌کند.</p></div><span className="badge amber">{formatNumber(releases.filter((release) => release.status !== "received").length)} باز</span></div><div className="responsive-table"><table><thead><tr><th>بچ</th><th>مبدأ / مقصد</th><th>کالا و Lot</th><th>تعداد</th><th>وضعیت</th><th>توضیح QC</th><th>عملیات</th></tr></thead><tbody>{releases.length ? releases.map((release) => { const canReceiveRelease = isManager || release.targetKeeperUserId === currentUser.id; return <tr key={release.id}><td><b>{release.releaseNo}</b><small className="table-subline">{normalizeJalaliDate(release.createdAt)}</small></td><td>{release.sourceType === "injection" ? "تزریق" : release.sourceType === "packaging" ? "بسته‌بندی" : "مونتاژ"} → {release.targetWarehouseName}</td><td><b>{release.itemName}</b><small className="table-subline">Lot: {release.lotNumber || "—"}</small></td><td>{formatNumber(release.quantity)} {release.unit}</td><td><span className={`status ${release.status === "received" ? "done" : release.status === "qc_rejected" ? "pending" : "active"}`}>{release.status === "pending_qc" ? "در انتظار QC تخصصی" : release.status === "qc_approved" ? "تأیید QC؛ آماده دریافت" : release.status === "qc_rejected" ? "رد QC" : "وارد انبار شد"}</span></td><td>{release.qcComment || (release.status === "pending_qc" ? "از فرم تخصصی ثبت شود" : "—")}</td><td><div className="row-actions">{release.status === "pending_qc" && <span className="muted">منتظر چک‌لیست QC</span>}{release.status === "qc_approved" && canReceiveRelease && <button type="button" className="row-edit" onClick={() => void receiveRelease(release)}>ثبت ورود انبار</button>}</div></td></tr>; }) : <tr><td colSpan={7} className="empty-cell">هنوز خروجی تولیدی برای کنترل و تحویل ثبت نشده است.</td></tr>}</tbody></table></div></article>
    <article className="panel table-panel transfer-table"><div className="panel-head"><div><h3>کارپوشه حواله‌های انبار</h3><p>پس از ارسال مبدا، حواله‌های حساس باید توسط QC تأیید شوند و سپس مسئول مقصد دریافت را ثبت کند.</p></div><span className="badge blue">{formatNumber(transfers.length)} حواله</span></div><div className="responsive-table"><table><thead><tr><th>حواله</th><th>مسیر</th><th>کالا / Lot</th><th>مقدار</th><th>ثبت‌کننده</th><th>وضعیت / QC</th><th>عملیات</th></tr></thead><tbody>{transfers.length ? transfers.map((transfer) => { const source = warehouses.find((warehouse) => warehouse.id === transfer.sourceWarehouseId); const target = warehouses.find((warehouse) => warehouse.id === transfer.targetWarehouseId); const canDispatch = isManager || source?.keeperUserId === currentUser.id; const canReceive = (isManager || target?.keeperUserId === currentUser.id) && ["approved", "not_required"].includes(transfer.qcStatus); return <tr key={transfer.id}><td><b>{transfer.transferNo}</b><small className="table-subline">{normalizeJalaliDate(transfer.requestedAt)}</small></td><td>{transfer.sourceWarehouseName} → {transfer.targetWarehouseName}</td><td><b>{transfer.itemName}</b><small className="table-subline">Lot: {transfer.lotNumber || "—"}</small></td><td>{formatNumber(transfer.quantity)} {transfer.unit}</td><td>{transfer.requestedByName}</td><td><span className={`status ${transfer.status === "received" ? "done" : "active"}`}>{statusLabel[transfer.status]}</span>{transfer.qcStatus !== "not_required" && <small className="table-subline">QC: {transfer.qcStatus === "pending" ? "در انتظار" : transfer.qcStatus === "approved" ? `تأیید ${transfer.qcByName}` : `رد ${transfer.qcByName}`}</small>}</td><td><div className="row-actions">{transfer.status === "requested" && canDispatch && <button type="button" className="row-edit" onClick={() => void act(transfer, "dispatch")}>ارسال از مبدا</button>}{transfer.status === "dispatched" && transfer.qcStatus === "pending" && isQc && <><textarea className="approval-comment compact-comment" value={qcComments[`transfer-${transfer.id}`] || ""} onChange={(event) => setQcComments((comments) => ({ ...comments, [`transfer-${transfer.id}`]: event.target.value }))} placeholder="توضیح QC…" /><button type="button" className="row-edit" onClick={() => void act(transfer, "qc-approve")}>تأیید QC</button><button type="button" className="row-delete" onClick={() => void act(transfer, "qc-reject")}>رد QC</button></>}{transfer.status === "dispatched" && canReceive && <button type="button" className="row-edit" onClick={() => void act(transfer, "receive")}>تأیید دریافت</button>}</div></td></tr>; }) : <tr><td colSpan={7} className="empty-cell">هنوز حواله انتقالی ثبت نشده است.</td></tr>}</tbody></table></div></article></section>;
}

function PurchaseView({ currentUser, warehouses, requests, history, onChanged, initialShowForm = false }: { currentUser: FactoryUser; warehouses: Warehouse[]; requests: PurchaseRequest[]; history: PurchaseHistory[]; onChanged: () => Promise<void>; initialShowForm?: boolean }) {
  type PurchaseItem = { itemName: string; quantity: string; unit: string; description: string };
  const emptyItem: PurchaseItem = { itemName: "", quantity: "", unit: "عدد", description: "" };
  const [showForm, setShowForm] = useState(initialShowForm); const [rows, setRows] = useState<PurchaseItem[]>([{ ...emptyItem }]); const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [saving, setSaving] = useState(false); const [smsTesting, setSmsTesting] = useState(false); const [uploadingAttachment, setUploadingAttachment] = useState(false); const [attachment, setAttachment] = useState<{ name: string; type: string; data: string } | null>(null); const attachmentInputRef = useRef<HTMLInputElement>(null);
  const [editingRequest, setEditingRequest] = useState<PurchaseRequest | null>(null); const [editRows, setEditRows] = useState<PurchaseItem[]>([{ ...emptyItem }]); const [reviewComments, setReviewComments] = useState<Record<string, string>>({});
  const [detailRequest, setDetailRequest] = useState<PurchaseRequest | null>(null);
  const isManager = currentUser.roleTitle.includes("مدیر تولید"); const isRequester = currentUser.roleTitle.includes("سرپرست انبارها"); const isBuyer = currentUser.id === "usr-saghian" || currentUser.username === "saghian" || currentUser.roleTitle.includes("مسئول خرید");
  const labels: Record<PurchaseRequest["status"], string> = { pending: "در انتظار تأیید", approved: "تأییدشده", rejected: "ردشده", purchased: "خرید انجام شد", received: "تحویل انبار" };
  const chooseAttachment = async (file?: File) => { if (!file) return; setUploadingAttachment(true); setError(""); try { setAttachment(await uploadPrivateAttachment(file, "purchase")); } catch (uploadError) { setAttachment(null); if (attachmentInputRef.current) attachmentInputRef.current.value = ""; setError(uploadError instanceof Error ? uploadError.message : "بارگذاری فایل انجام نشد."); } finally { setUploadingAttachment(false); } };
  const submit = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); setSaving(true); setError(""); const form = new FormData(event.currentTarget); const items = rows.filter((row) => row.itemName && Number(row.quantity) > 0); try { const response = await fetch("/api/purchase-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create", subject: form.get("subject"), warehouseId: form.get("warehouseId"), supplierName: form.get("supplierName"), priority: form.get("priority"), notes: form.get("notes"), attachmentUrl: form.get("attachmentUrl"), attachment, items }) }); const data = await response.json() as { error?: string }; if (!response.ok) throw new Error(data.error || "ثبت درخواست انجام نشد."); setShowForm(false); setRows([{ itemName: "", quantity: "", unit: "عدد", description: "" }]); setAttachment(null); if (attachmentInputRef.current) attachmentInputRef.current.value = ""; await onChanged(); } catch (e) { setError(e instanceof Error ? e.message : "ثبت درخواست انجام نشد."); } finally { setSaving(false); } };
  const changeStatus = async (request: PurchaseRequest, action: "approve" | "reject" | "mark-purchased" | "mark-received") => { setError(""); const payload: { action: string; id: string; lots?: Record<string, string>; approvalComment?: string } = { action, id: request.id }; if (action === "approve" || action === "reject") payload.approvalComment = reviewComments[request.id]?.trim() || ""; if (action === "mark-received") { let receivedItems: { itemName: string }[] = []; try { receivedItems = JSON.parse(request.items); } catch {} const lots: Record<string, string> = {}; for (const [index, item] of receivedItems.entries()) { const lot = window.prompt(`Lot دریافتی برای «${item.itemName}» را وارد کنید:`, ""); if (lot === null) return; if (!lot.trim()) { setError(`Lot «${item.itemName}» الزامی است.`); return; } lots[String(index)] = lot.trim(); } payload.lots = lots; } const response = await fetch("/api/purchase-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }); const data = await response.json() as { error?: string }; if (!response.ok) { setError(data.error || "عملیات انجام نشد."); return; } setReviewComments((comments) => ({ ...comments, [request.id]: "" })); await onChanged(); };
  const startEdit = (request: PurchaseRequest) => { let parsed: PurchaseItem[] = []; try { parsed = JSON.parse(request.items); } catch {} setEditingRequest(request); setEditRows(parsed.length ? parsed : [{ ...emptyItem }]); setError(""); };
  const saveEdit = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); if (!editingRequest) return; setSaving(true); setError(""); const form = new FormData(event.currentTarget); const items = editRows.filter((row) => row.itemName && Number(row.quantity) > 0); try { const response = await fetch("/api/purchase-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "edit-request", id: editingRequest.id, subject: form.get("subject"), warehouseId: form.get("warehouseId"), supplierName: form.get("supplierName"), priority: form.get("priority"), notes: form.get("notes"), editComment: form.get("editComment"), items }) }); const data = await response.json() as { error?: string }; if (!response.ok) throw new Error(data.error || "ویرایش درخواست انجام نشد."); setEditingRequest(null); await onChanged(); } catch (e) { setError(e instanceof Error ? e.message : "ویرایش درخواست انجام نشد."); } finally { setSaving(false); } };
  const testManagerSms = async () => { setSmsTesting(true); setError(""); setMessage(""); try { const response = await fetch("/api/purchase-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "test-manager-sms" }) }); const data = await response.json() as { sent?: boolean; message?: string; mobile?: string; reason?: string; error?: string }; if (!response.ok || !data.sent) throw new Error(data.error || data.reason || "پیامک آزمایشی ارسال نشد."); setMessage(`پیامک آزمایشی به ${data.mobile || "مدیر تولید"} ارسال شد: ${data.message || ""}`); } catch (smsError) { setError(smsError instanceof Error ? smsError.message : "پیامک آزمایشی ارسال نشد."); } finally { setSmsTesting(false); } };
  const historyLabels: Record<string, string> = { create: "ثبت درخواست", edit: "ویرایش", approve: "تأیید مدیر", reject: "رد مدیر", "mark-purchased": "ثبت خرید", "mark-received": "تحویل انبار" };
  const historyPanel = <article className="panel table-panel purchase-history"><div className="panel-head"><div><h3>تاریخچه غیرقابل حذف خرید</h3><p>همه ثبت‌ها، ویرایش‌ها و تغییر وضعیت‌ها همراه کاربر و زمان نگهداری می‌شوند. شماره درخواست را بزنید تا جزئیات کامل باز شود.</p></div><span className="badge blue">{formatNumber(history.length)} رویداد</span></div><div className="responsive-table"><table><thead><tr><th>زمان</th><th>درخواست</th><th>عملیات</th><th>توضیح</th><th>کاربر</th></tr></thead><tbody>{history.length ? history.map((entry) => { const request = requests.find((item) => item.id === entry.purchaseRequestId); return <tr key={entry.id}><td>{normalizeJalaliDate(entry.createdAt)}</td><td>{request ? <button type="button" className="text-button" onClick={() => setDetailRequest(request)}>{entry.requestNo}</button> : <b>{entry.requestNo}</b>}</td><td>{historyLabels[entry.action] || entry.action}</td><td>{entry.comment || "—"}</td><td>{entry.createdByName}</td></tr>; }) : <tr><td colSpan={5} className="empty-cell">تاریخچه درخواست‌های جدید از این نسخه ثبت می‌شود.</td></tr>}</tbody></table></div></article>;
  return <section><div className="welcome-row compact"><div><p className="eyebrow">درخواست، تأیید، خرید و رسید انبار</p><h1>خرید و تدارکات</h1><p className="muted">چرخه: خانم قوام‌زاده درخواست می‌دهد، میلاد زمانی تأیید می‌کند، خانم سقاییان خرید را ثبت می‌کند و سپس تحویل انبار انجام می‌شود.</p></div><div className="row-actions">{isManager && <button type="button" className="secondary" disabled={smsTesting} onClick={() => void testManagerSms()}>{smsTesting ? "در حال ارسال…" : "تست پیامک درخواست"}</button>}{isRequester && <button className="primary" onClick={() => setShowForm(!showForm)}>＋ درخواست خرید</button>}</div></div>{(error || message) && <div className={error ? "form-error" : "notice"}>{error || message}</div>}{historyPanel}
    {showForm && <form className="panel purchase-form" onSubmit={submit}><div className="panel-head"><div><h3>درخواست خرید جدید</h3><p>هر قلم با تعداد، واحد و توضیحات مستقل ثبت می‌شود.</p></div><span className="badge blue">ثبت‌کننده: {currentUser.displayName}</span></div><div className="fields three"><label>موضوع درخواست<input name="subject" placeholder="مثلاً مواد اولیه تزریق مرداد" required /></label><label>انبار مقصد<select name="warehouseId" required><option value="">انتخاب انبار</option>{warehouses.filter((w) => w.isActive).map((w) => <option value={w.id} key={w.id}>{w.name}</option>)}</select></label><label>فوریت<select name="priority" defaultValue="normal"><option value="normal">عادی</option><option value="high">بالا</option><option value="urgent">فوری</option></select></label></div><div className="fields two"><label>تأمین‌کننده پیشنهادی<input name="supplierName" placeholder="اختیاری" /></label><label>لینک تصویر یا پیوست<input name="attachmentUrl" type="url" placeholder="اختیاری" /></label></div><div className="fields two"><label>پیوست درخواست (حداکثر ۵۰MB)<input ref={attachmentInputRef} type="file" onChange={(event) => void chooseAttachment(event.target.files?.[0])} /></label><div className="form-hint">{uploadingAttachment ? "در حال بارگذاری مستقیم در فضای فایل…" : attachment ? <>📎 {attachment.name} <button type="button" className="text-button" onClick={() => { setAttachment(null); if (attachmentInputRef.current) attachmentInputRef.current.value = ""; }}>حذف فایل</button></> : "PDF، تصویر، Excel یا فایل مشخصات فنی"}</div></div><div className="purchase-items"><b>اقلام درخواست</b>{rows.map((row, index) => <div className="purchase-item-row" key={index}><input value={row.itemName} onChange={(e) => setRows((all) => all.map((item, i) => i === index ? { ...item, itemName: e.target.value } : item))} placeholder="نام کالا" required /><input value={row.quantity} onChange={(e) => setRows((all) => all.map((item, i) => i === index ? { ...item, quantity: e.target.value } : item))} type="number" min="0.001" step="0.001" placeholder="تعداد" required /><select value={row.unit} onChange={(e) => setRows((all) => all.map((item, i) => i === index ? { ...item, unit: e.target.value } : item))}><option>عدد</option><option>گرم</option><option>کیلوگرم</option><option>رول</option><option>بسته</option></select><input value={row.description} onChange={(e) => setRows((all) => all.map((item, i) => i === index ? { ...item, description: e.target.value } : item))} placeholder="توضیحات کالا" />{rows.length > 1 && <button type="button" className="row-delete" onClick={() => setRows((all) => all.filter((_, i) => i !== index))}>×</button>}</div>)}<button type="button" className="add-row" onClick={() => setRows((all) => [...all, { itemName: "", quantity: "", unit: "عدد", description: "" }])}>＋ افزودن قلم</button></div><label className="full-field note-field">توضیحات درخواست<textarea name="notes" placeholder="علت خرید، برند مورد نیاز یا مشخصات فنی…" /></label>{error && <div className="form-error">{error}</div>}<div className="form-actions"><button type="button" className="secondary" onClick={() => setShowForm(false)}>انصراف</button><button className="primary" disabled={saving || uploadingAttachment}>{uploadingAttachment ? "در حال بارگذاری…" : saving ? "در حال ثبت…" : "ارسال برای تأیید"}</button></div></form>}
    {editingRequest && <form className="panel purchase-form purchase-edit-form" onSubmit={saveEdit}><div className="panel-head"><div><h3>ویرایش درخواست {editingRequest.requestNo}</h3><p>ویرایش فقط تا پیش از تأیید مدیر امکان‌پذیر است و در تاریخچه باقی می‌ماند.</p></div><span className="badge amber">در انتظار تأیید</span></div><div className="fields three"><label>موضوع درخواست<input name="subject" defaultValue={editingRequest.subject} required /></label><label>انبار مقصد<select name="warehouseId" defaultValue={editingRequest.warehouseId} required>{warehouses.filter((w) => w.isActive).map((w) => <option value={w.id} key={w.id}>{w.name}</option>)}</select></label><label>فوریت<select name="priority" defaultValue={editingRequest.priority}><option value="normal">عادی</option><option value="high">بالا</option><option value="urgent">فوری</option></select></label></div><label className="full-field">تأمین‌کننده پیشنهادی<input name="supplierName" defaultValue={editingRequest.supplierName} /></label><div className="purchase-items"><b>اقلام درخواست</b>{editRows.map((row, index) => <div className="purchase-item-row" key={index}><input value={row.itemName} onChange={(e) => setEditRows((all) => all.map((item, i) => i === index ? { ...item, itemName: e.target.value } : item))} placeholder="نام کالا" required /><input value={row.quantity} onChange={(e) => setEditRows((all) => all.map((item, i) => i === index ? { ...item, quantity: e.target.value } : item))} type="number" min="0.001" step="0.001" placeholder="تعداد" required /><select value={row.unit} onChange={(e) => setEditRows((all) => all.map((item, i) => i === index ? { ...item, unit: e.target.value } : item))}><option>عدد</option><option>گرم</option><option>کیلوگرم</option><option>رول</option><option>بسته</option></select><input value={row.description || ""} onChange={(e) => setEditRows((all) => all.map((item, i) => i === index ? { ...item, description: e.target.value } : item))} placeholder="توضیحات کالا" />{editRows.length > 1 && <button type="button" className="row-delete" onClick={() => setEditRows((all) => all.filter((_, i) => i !== index))}>×</button>}</div>)}<button type="button" className="add-row" onClick={() => setEditRows((all) => [...all, { ...emptyItem }])}>＋ افزودن قلم</button></div><div className="fields two"><label>توضیحات درخواست<textarea name="notes" defaultValue={editingRequest.notes} /></label><label>علت ویرایش<textarea name="editComment" placeholder="مثلاً اصلاح تعداد یا تأمین‌کننده" required /></label></div>{error && <div className="form-error">{error}</div>}<div className="form-actions"><button type="button" className="secondary" onClick={() => setEditingRequest(null)}>انصراف</button><button className="primary" disabled={saving}>{saving ? "در حال ذخیره…" : "ذخیره تغییرات"}</button></div></form>}
    {error && !showForm && !editingRequest && <div className="form-error">{error}</div>}{detailRequest && (() => { let lines: PurchaseItem[] = []; try { lines = JSON.parse(detailRequest.items); } catch {} const requestHistory = history.filter((row) => row.purchaseRequestId === detailRequest.id); return <article className="panel purchase-detail"><div className="panel-head"><div><h3>جزئیات {detailRequest.requestNo}</h3><p>{detailRequest.subject} · ثبت {normalizeJalaliDate(detailRequest.createdAt)}</p></div><button type="button" className="secondary" onClick={() => setDetailRequest(null)}>بستن</button></div><div className="report-kpis"><article><span>درخواست‌کننده</span><strong>{detailRequest.requestedByName}</strong></article><article><span>وضعیت</span><strong>{labels[detailRequest.status]}</strong></article><article><span>تأییدکننده</span><strong>{detailRequest.approvedByName || "—"}</strong></article><article><span>مسئول خرید</span><strong>{detailRequest.buyerName || "—"}</strong></article></div><div className="responsive-table"><table><thead><tr><th>ردیف</th><th>کالا</th><th>مقدار</th><th>واحد سنجش</th><th>توضیحات</th></tr></thead><tbody>{lines.map((line, index) => <tr key={index}><td>{formatNumber(index + 1)}</td><td><b>{line.itemName}</b></td><td>{formatNumber(Number(line.quantity))}</td><td>{line.unit}</td><td>{line.description || "—"}</td></tr>)}</tbody></table></div><div className="purchase-history-list"><h4>تاریخچه کامل درخواست</h4>{requestHistory.map((row) => <div key={row.id}><b>{row.createdByName}</b><span>{row.comment || row.action}</span><time>{normalizeJalaliDate(row.createdAt)}</time></div>)}</div></article>; })()}<article className="panel table-panel purchase-table"><div className="panel-head"><div><h3>کارپوشه درخواست‌های خرید</h3><p>هر درخواست را باز کنید تا اقلام، تعداد، واحد، توضیحات و تاریخچه آن جداگانه دیده شود.</p></div><span className="badge green">{formatNumber(requests.length)} درخواست</span></div><div className="responsive-table"><table><thead><tr><th>شماره</th><th>موضوع</th><th>درخواست‌کننده</th><th>وضعیت</th><th>نظر مدیر</th><th>خرید</th><th>عملیات</th></tr></thead><tbody>{requests.length ? requests.map((request) => { const attachmentHref = request.attachmentData.startsWith("r2:") ? `/api/files?key=${encodeURIComponent(request.attachmentData.slice(3))}` : request.attachmentData; return <tr key={request.id}><td><b>{request.requestNo}</b><small className="table-subline">{normalizeJalaliDate(request.createdAt)}</small></td><td><button type="button" className="text-button" onClick={() => setDetailRequest(request)}>{request.subject}</button></td><td>{request.requestedByName}{request.attachmentData ? <a className="table-subline file-link" href={attachmentHref} download={request.attachmentName || "پیوست"}>📎 {request.attachmentName || "پیوست"}</a> : null}</td><td><span className={`status ${request.status === "rejected" ? "pending" : request.status === "received" ? "done" : "active"}`}>{labels[request.status]}</span></td><td>{isManager && request.status === "pending" ? <textarea className="approval-comment" value={reviewComments[request.id] || ""} onChange={(e) => setReviewComments((comments) => ({ ...comments, [request.id]: e.target.value }))} placeholder="توضیح قبل از تأیید یا رد…" /> : request.approvalComment || request.approvedByName || "—"}</td><td>{request.buyerName || "—"}</td><td><div className="row-actions"><button type="button" className="secondary small-action" onClick={() => setDetailRequest(request)}>مشاهده جزئیات</button>{isManager && request.status === "pending" && <><button type="button" className="secondary small-action" onClick={() => startEdit(request)}>ویرایش</button><button type="button" className="row-edit" onClick={() => void changeStatus(request, "approve")}>تأیید</button><button type="button" className="row-delete" onClick={() => void changeStatus(request, "reject")}>رد</button></>}{isBuyer && request.status === "approved" && <button type="button" className="row-edit" onClick={() => void changeStatus(request, "mark-purchased")}>ثبت خرید</button>}{isRequester && request.status === "purchased" && <button type="button" className="row-edit" onClick={() => void changeStatus(request, "mark-received")}>تحویل انبار</button>}</div></td></tr>; }) : <tr><td colSpan={7} className="empty-cell">هنوز درخواست خریدی ثبت نشده است.</td></tr>}</tbody></table></div></article></section>;
}

function UserAdminView({ users, products, currentUser, onChanged, onCatalogChanged, onSessionChanged }: { users: FactoryUser[]; products: CatalogProduct[]; currentUser: FactoryUser; onChanged: (users: FactoryUser[]) => void; onCatalogChanged: () => Promise<void>; onSessionChanged: (user: FactoryUser) => void }) {
  const [selected, setSelected] = useState<FactoryUser | null>(null);
  const [adminTab, setAdminTab] = useState<"roles" | "users" | "products" | "audit" | "maintenance">("roles");
  const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [saving, setSaving] = useState(false);
  const [roles, setRoles] = useState<string[]>([]); const [selectedRole, setSelectedRole] = useState(""); const [newRoleName, setNewRoleName] = useState(""); const [permissions, setPermissions] = useState<RolePermission[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]); const [maintenanceCounts, setMaintenanceCounts] = useState<MaintenanceCount[]>([]); const [resetToken, setResetToken] = useState("");

  const refreshRoleAccess = useCallback(async () => {
    const response = await fetch("/api/admin/roles", { cache: "no-store" });
    const data = await response.json() as { roles?: string[]; permissions?: RolePermission[]; error?: string };
    if (!response.ok) { setError(data.error || "دریافت سطح دسترسی انجام نشد."); return; }
    setRoles(data.roles ?? []); setPermissions(data.permissions ?? []); setSelectedRole((current) => current || data.roles?.[0] || "");
  }, []);
  useEffect(() => { void refreshRoleAccess(); }, [refreshRoleAccess]);

  const submit = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const formElement = event.currentTarget; setSaving(true); setError(""); setMessage(""); const form = new FormData(formElement); try { const response = await fetch("/api/admin/users", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ id:selected?.id || "", username:form.get("username"), displayName:form.get("displayName"), roleTitle:form.get("roleTitle"), email:form.get("email"), newPin:form.get("newPin"), isActive:form.get("isActive") === "on" }) }); const data = await response.json() as { users?: FactoryUser[]; error?: string }; if (!response.ok) throw new Error(data.error || "ذخیره انجام نشد."); onChanged(data.users || []); setSelected(null); setMessage("اطلاعات کاربر ذخیره شد."); formElement.reset(); await refreshRoleAccess(); } catch (e) { setError(e instanceof Error ? e.message : "ذخیره انجام نشد."); } finally { setSaving(false); } };
  const rolePermissions = navItems.map((item) => permissions.find((permission) => permission.roleTitle === selectedRole && permission.viewId === item.id) ?? { roleTitle: selectedRole, viewId: item.id, canView: false, canRecord: false, canEdit: false, canApprove: false });
  const setPermission = (viewId: string, field: keyof Pick<RolePermission, "canView" | "canRecord" | "canEdit" | "canApprove">, value: boolean) => setPermissions((all) => {
    const existing = all.find((permission) => permission.roleTitle === selectedRole && permission.viewId === viewId);
    const next = existing ? { ...existing, [field]: value } : { roleTitle: selectedRole, viewId, canView: field === "canView" ? value : false, canRecord: field === "canRecord" ? value : false, canEdit: field === "canEdit" ? value : false, canApprove: field === "canApprove" ? value : false };
    if (field !== "canView" && value) next.canView = true;
    if (field === "canView" && !value) { next.canRecord = false; next.canEdit = false; next.canApprove = false; }
    return [...all.filter((permission) => !(permission.roleTitle === selectedRole && permission.viewId === viewId)), next];
  });
  const toggleGroup = (group: NavGroup, enabled: boolean) => navItems.filter((item) => item.group === group).forEach((item) => {
    setPermission(item.id, "canView", enabled); setPermission(item.id, "canRecord", enabled); setPermission(item.id, "canEdit", enabled);
  });
  const savePermissions = async () => { setSaving(true); setError(""); setMessage(""); try { const response = await fetch("/api/admin/roles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ roleTitle: selectedRole, permissions: rolePermissions }) }); const data = await response.json() as { roles?: string[]; permissions?: RolePermission[]; error?: string }; if (!response.ok) throw new Error(data.error || "ذخیره دسترسی انجام نشد."); setRoles(data.roles ?? []); setPermissions(data.permissions ?? []); if (selectedRole === currentUser.roleTitle) { const sessionResponse = await fetch("/api/auth/me", { cache: "no-store" }); const session = await sessionResponse.json() as { user?: FactoryUser }; if (session.user) onSessionChanged(session.user); } setMessage(`سطح دسترسی نقش «${selectedRole}» ذخیره شد.`); } catch (e) { setError(e instanceof Error ? e.message : "ذخیره دسترسی انجام نشد."); } finally { setSaving(false); } };
  const createRole = async () => { const roleTitle = newRoleName.trim(); if (!roleTitle) return; setSaving(true); setError(""); try { const response = await fetch("/api/admin/roles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ roleTitle, permissions: [] }) }); const data = await response.json() as { roles?: string[]; permissions?: RolePermission[]; error?: string }; if (!response.ok) throw new Error(data.error || "تعریف نقش انجام نشد."); setRoles(data.roles ?? []); setPermissions(data.permissions ?? []); setSelectedRole(roleTitle); setNewRoleName(""); setMessage(`نقش «${roleTitle}» تعریف شد؛ اکنون دسترسی‌های آن را تنظیم کنید.`); } catch (e) { setError(e instanceof Error ? e.message : "تعریف نقش انجام نشد."); } finally { setSaving(false); } };
  const createProduct = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const formElement = event.currentTarget; setSaving(true); setError(""); const form = new FormData(formElement); try { const response = await fetch("/api/catalog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create-product", code: form.get("code"), name: form.get("name"), family: form.get("family"), variant: form.get("variant") }) }); const data = await response.json() as { error?: string }; if (!response.ok) throw new Error(data.error || "افزودن محصول انجام نشد."); formElement.reset(); await onCatalogChanged(); setMessage("محصول جدید اضافه شد و اکنون می‌توانید BOM آن را تعریف کنید."); } catch (e) { setError(e instanceof Error ? e.message : "افزودن محصول انجام نشد."); } finally { setSaving(false); } };
  const changeProductStatus = async (product: CatalogProduct, restore: boolean) => { if (!restore && !window.confirm(`محصول «${product.name}» از فهرست فعال حذف شود؟ سوابق و BOM آن پاک نمی‌شود.`)) return; setSaving(true); setError(""); try { const response = await fetch("/api/catalog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: restore ? "restore-product" : "deactivate-product", productId: product.id }) }); const data = await response.json() as { error?: string }; if (!response.ok) throw new Error(data.error || "تغییر وضعیت محصول انجام نشد."); await onCatalogChanged(); setMessage(restore ? "محصول به فهرست فعال برگشت." : "محصول از فهرست فعال حذف شد؛ سوابق آن محفوظ است."); } catch (e) { setError(e instanceof Error ? e.message : "تغییر وضعیت محصول انجام نشد."); } finally { setSaving(false); } };
  const deleteProduct = async (product: CatalogProduct) => { if (!window.confirm(`محصول «${product.name}» و BOMهای بدون سابقه آن برای همیشه حذف شود؟`)) return; setSaving(true); setError(""); try { const response = await fetch("/api/catalog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "delete-product", productId: product.id }) }); const data = await response.json() as { error?: string }; if (!response.ok) throw new Error(data.error || "حذف کامل محصول انجام نشد."); await onCatalogChanged(); setMessage("محصول و BOMهای بدون سابقه آن به‌طور کامل حذف شد."); } catch (e) { setError(e instanceof Error ? e.message : "حذف کامل محصول انجام نشد."); } finally { setSaving(false); } };
  const loadAudit = async () => { const response = await fetch("/api/audit-log", { cache: "no-store" }); const data = await response.json() as { events?: AuditEvent[]; error?: string }; if (!response.ok) { setError(data.error || "دریافت تاریخچه انجام نشد."); return; } setAuditEvents(data.events || []); };
  const loadMaintenance = async () => { const response = await fetch("/api/admin/system-maintenance", { cache: "no-store" }); const data = await response.json() as { counts?: MaintenanceCount[]; error?: string }; if (!response.ok) { setError(data.error || "بررسی داده‌های تست انجام نشد."); return; } setMaintenanceCounts(data.counts || []); };
  const downloadBackup = async () => {
    setSaving(true); setError(""); try { const response = await fetch("/api/admin/system-maintenance?action=backup", { cache: "no-store" }); const data = await response.json() as { backup?: unknown; resetToken?: string; counts?: MaintenanceCount[]; error?: string }; if (!response.ok || !data.backup || !data.resetToken) throw new Error(data.error || "تهیه پشتیبان انجام نشد.");
      const blob = new Blob([JSON.stringify(data.backup, null, 2)], { type: "application/json;charset=utf-8" }); const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = `BPA-before-go-live-${toJalaliString(new Date()).replaceAll("/", "-")}.json`; link.click(); URL.revokeObjectURL(url); setResetToken(data.resetToken); setMaintenanceCounts(data.counts || []); setMessage("پشتیبان داده‌های تست دانلود شد؛ مجوز پاک‌سازی ۳۰ دقیقه اعتبار دارد.");
    } catch (backupError) { setError(backupError instanceof Error ? backupError.message : "تهیه پشتیبان انجام نشد."); } finally { setSaving(false); }
  };
  const resetTestData = async () => {
    if (!resetToken) { setError("ابتدا پشتیبان JSON را دریافت کنید."); return; }
    const confirmation = window.prompt("برای پاک‌سازی تراکنش‌های تست، دقیقاً بنویسید: شروع واقعی BPA", ""); if (confirmation === null) return;
    if (!window.confirm("تمام برنامه‌ها، فرم‌ها، QCها، گردش‌های انبار و سایر تراکنش‌های آزمایشی پاک می‌شوند؛ تعاریف اصلی باقی می‌مانند. ادامه می‌دهید؟")) return;
    setSaving(true); setError(""); try { const response = await fetch("/api/admin/system-maintenance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmation, resetToken }) }); const data = await response.json() as { reset?: boolean; deleted?: number; error?: string }; if (!response.ok || !data.reset) throw new Error(data.error || "پاک‌سازی انجام نشد."); setResetToken(""); setMaintenanceCounts([]); setMessage(`${formatNumber(data.deleted || 0)} رکورد آزمایشی پاک شد؛ کاربران، نقش‌ها، انبارها، کالاها، محصولات، BOM و قالب‌های QC حفظ شدند.`);
    } catch (resetError) { setError(resetError instanceof Error ? resetError.message : "پاک‌سازی انجام نشد."); } finally { setSaving(false); }
  };
  useEffect(() => { if (adminTab === "audit") void loadAudit(); if (adminTab === "maintenance") void loadMaintenance(); }, [adminTab]);
  useEffect(() => { if (selected && adminTab === "users") window.requestAnimationFrame(() => document.querySelector(".user-admin-form")?.scrollIntoView({ behavior: "smooth", block: "start" })); }, [adminTab, selected]);
  const navGroups: NavGroup[] = ["داشبورد", "گفت‌وگو", "برنامه‌ریزی و تولید", "تولید", "تزریق", "کنترل کیفیت", "انبار", "خرید و تدارکات", "مالی", "حقوق و دستمزد", "تعاریف پایه", "گزارش‌ها", "تنظیمات"];

  return <section><div className="welcome-row compact"><div><p className="eyebrow">مدیریت توسط مدیر تولید</p><h1>کاربران، نقش‌ها و محصولات</h1><p className="muted">هر بخش مستقل است؛ ابتدا نقش و سطح دسترسی را تعریف کنید و سپس آن نقش را به کاربر اختصاص دهید.</p></div>{adminTab === "users" && <button type="button" className="secondary" onClick={() => { setSelected(null); setError(""); }}>＋ کاربر جدید</button>}</div>
    <div className="admin-section-tabs" role="tablist" aria-label="بخش مدیریت"><button type="button" role="tab" aria-selected={adminTab === "roles"} className={adminTab === "roles" ? "active" : ""} onClick={() => setAdminTab("roles")}><b>۱</b><span>تعریف نقش و دسترسی</span><small>{formatNumber(roles.length)} نقش</small></button><button type="button" role="tab" aria-selected={adminTab === "users"} className={adminTab === "users" ? "active" : ""} onClick={() => setAdminTab("users")}><b>۲</b><span>مدیریت کاربران</span><small>{formatNumber(users.length)} کاربر</small></button><button type="button" role="tab" aria-selected={adminTab === "products"} className={adminTab === "products" ? "active" : ""} onClick={() => setAdminTab("products")}><b>۳</b><span>مدیریت محصولات</span><small>{formatNumber(products.filter((product) => product.isActive).length)} محصول</small></button><button type="button" role="tab" aria-selected={adminTab === "audit"} className={adminTab === "audit" ? "active" : ""} onClick={() => setAdminTab("audit")}><b>۴</b><span>تاریخچه ممیزی</span><small>کاربر و زمان</small></button><button type="button" role="tab" aria-selected={adminTab === "maintenance"} className={adminTab === "maintenance" ? "active" : ""} onClick={() => setAdminTab("maintenance")}><b>۵</b><span>شروع بهره‌برداری</span><small>پشتیبان و پاک‌سازی</small></button></div>
    {error && <div className="form-error">{error}</div>}{message && <div className="notice"><div className="pulse" /><span>{message}</span></div>}
    {adminTab === "roles" && <article className="panel role-access-panel"><div className="panel-head"><div><h3>تعریف نقش و سطح دسترسی</h3><p>مانند ساختار انبارآنلاین، نقش جدید بسازید؛ سرتیتر هر گروه همه زیرمنوها را انتخاب می‌کند و هر زیرمنو نیز مستقل قابل تنظیم است.</p></div><div className="role-access-tools"><label className="role-picker">نقش<select value={selectedRole} onChange={(event) => setSelectedRole(event.target.value)}>{roles.map((role) => <option key={role}>{role}</option>)}</select></label><label>نقش جدید<span className="inline-role-create"><input value={newRoleName} onChange={(event) => setNewRoleName(event.target.value)} placeholder="مثلاً مسئول فنی" /><button type="button" className="secondary" disabled={saving || !newRoleName.trim()} onClick={() => void createRole()}>＋ ثبت نقش جدید</button></span></label></div></div>
      <div className="permission-legend"><span>منو / زیرمنو</span><span>مشاهده</span><span>ثبت</span><span>ویرایش</span><span>تأیید</span></div>
      {navGroups.map((group) => { const groupItems = navItems.filter((item) => item.group === group); const allChecked = groupItems.every((item) => Boolean(rolePermissions.find((permission) => permission.viewId === item.id)?.canView)); return <div className="permission-group" key={group}><div className="permission-group-head"><label><input type="checkbox" checked={allChecked} onChange={(event) => toggleGroup(group, event.target.checked)} /> <b>{group}</b></label><small>انتخاب همه زیرمنوها</small></div>{groupItems.map((item) => { const permission = rolePermissions.find((row) => row.viewId === item.id)!; return <div className="permission-row" key={item.id}><span>{item.icon} {item.label}</span>{(["canView", "canRecord", "canEdit", "canApprove"] as const).map((field) => <label key={field}><input type="checkbox" checked={Boolean(permission[field])} disabled={selectedRole.includes("مدیر تولید") && field === "canView" && (item.id === "dashboard" || item.id === "admin")} onChange={(event) => setPermission(item.id, field, event.target.checked)} /></label>)}</div>; })}</div>; })}
      <div className="form-actions"><button type="button" className="primary" disabled={saving || !selectedRole} onClick={() => void savePermissions()}>{saving ? "در حال ذخیره…" : "ذخیره سطح دسترسی نقش"}</button></div></article>}
    {adminTab === "products" && <article className="panel product-admin-panel"><div className="panel-head"><div><h3>مدیریت محصولات</h3><p>محصول دارای سابقه را غیرفعال کنید؛ حذف کامل فقط برای محصول و BOM بدون سابقه عملیاتی مجاز است.</p></div><span className="badge green">{formatNumber(products.filter((product) => product.isActive).length)} محصول فعال</span></div><form className="fields four" onSubmit={createProduct}><label>کد محصول<input name="code" dir="ltr" placeholder="BPD-10" required /></label><label>نام محصول<input name="name" placeholder="تروکار 10D" required /></label><label>خانواده<input name="family" placeholder="تروکار" required /></label><label>مدل / واریانت<input name="variant" placeholder="Dual" /></label><div className="form-actions full-field"><button className="primary" disabled={saving}>＋ افزودن محصول</button></div></form><div className="responsive-table"><table><thead><tr><th>کد</th><th>محصول</th><th>خانواده / مدل</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>{products.map((product) => <tr key={product.id}><td><b>{product.code}</b></td><td>{product.name}</td><td>{product.family}<small className="table-subline">{product.variant || "—"}</small></td><td><span className={`status ${product.isActive ? "done" : "pending"}`}>{product.isActive ? "فعال" : "غیرفعال"}</span></td><td><span className="row-actions">{product.isActive ? <button type="button" className="row-edit" onClick={() => void changeProductStatus(product, false)}>غیرفعال‌کردن</button> : <button type="button" className="row-edit" onClick={() => void changeProductStatus(product, true)}>بازگردانی</button>}<button type="button" className="row-delete" onClick={() => void deleteProduct(product)}>حذف کامل</button></span></td></tr>)}</tbody></table></div></article>}
    {adminTab === "users" && <><form key={selected?.id || "new-user"} className="panel user-admin-form" onSubmit={submit}><div className="panel-head"><div><h3>{selected ? `ویرایش ${selected.displayName}` : "تعریف کاربر جدید"}</h3><p>برای کاربر جدید PIN اولیه الزامی است و کاربر در اولین ورود باید آن را تغییر دهد.</p></div></div><div className="fields four"><label>نام و نام خانوادگی<input name="displayName" defaultValue={selected?.displayName || ""} required /></label><label>نام کاربری انگلیسی<input name="username" defaultValue={selected?.username || ""} required /></label><label>نقش<select name="roleTitle" defaultValue={selected?.roleTitle || "کارمند اداری"}>{(roles.length ? roles : ["مدیر تولید", "سرپرست تولید", "سرپرست تزریق", "سرپرست QC", "مسئول QC", "سرپرست انبارها", "مسئول انبار کلین‌روم", "مسئول واحد بسته‌بندی", "کمک‌سرپرست تولید", "کارمند اداری"]).map((role) => <option key={role}>{role}</option>)}</select></label><label>PIN جدید<input name="newPin" type="password" minLength={6} required={!selected} placeholder={selected ? "بدون تغییر" : "حداقل ۶ رقم"} /></label></div><div className="fields two"><label>ایمیل<input name="email" type="email" defaultValue={selected?.email || ""} /></label><label><span>وضعیت حساب</span><span className="checkbox-line"><input name="isActive" type="checkbox" defaultChecked={selected ? Boolean(selected.isActive) : true} /> فعال</span></label></div><div className="form-actions"><button className="primary" disabled={saving}>{saving ? "در حال ذخیره…" : "ذخیره کاربر"}</button></div></form><article className="panel table-panel"><div className="panel-head"><div><h3>فهرست کاربران</h3><p>برای ویرایش، روی دکمه همان ردیف بزنید.</p></div></div><div className="responsive-table"><table><thead><tr><th>نام</th><th>نام کاربری</th><th>نقش</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>{users.map((user) => <tr key={user.id}><td><b>{user.displayName}</b></td><td>{user.username}</td><td>{user.roleTitle}</td><td><span className={`status ${user.isActive ? "done" : "pending"}`}>{user.isActive ? "فعال" : "غیرفعال"}</span></td><td><button type="button" className="row-edit" onClick={() => { setSelected(user); setError(""); }}>ویرایش</button></td></tr>)}</tbody></table></div></article></>}
    {adminTab === "audit" && <article className="panel table-panel"><div className="panel-head"><div><h3>تاریخچه ممیزی سراسری</h3><p>تغییرات کاربران، دسترسی‌ها، انبار، کالا، BOM، قالب‌های QC و عملیات آماده‌سازی با کاربر و زمان ثبت می‌شوند.</p></div><button type="button" className="secondary" onClick={() => void loadAudit()}>به‌روزرسانی</button></div><div className="responsive-table"><table><thead><tr><th>تاریخ و ساعت</th><th>بخش</th><th>عملیات</th><th>شرح</th><th>کاربر</th><th>شناسه</th></tr></thead><tbody>{auditEvents.length ? auditEvents.map((event) => <tr key={event.id}><td>{normalizeJalaliDate(event.createdAt)}</td><td>{event.area}</td><td>{event.action}</td><td><b>{event.summary}</b></td><td>{event.createdByName}</td><td>{event.entityId || "—"}</td></tr>) : <tr><td colSpan={6} className="empty-cell">از این نسخه به بعد تغییرات اصلی سامانه در این بخش ثبت می‌شوند.</td></tr>}</tbody></table></div></article>}
    {adminTab === "maintenance" && <article className="panel maintenance-panel"><div className="panel-head"><div><h3>آماده‌سازی برای شروع واقعی</h3><p>ابتدا فایل پشتیبان JSON دانلود می‌شود؛ سپس با مجوز ۳۰ دقیقه‌ای فقط تراکنش‌های تست پاک می‌شوند.</p></div><span className="badge amber">عملیات حساس</span></div><div className="report-kpis"><article className="panel"><span>جداول تراکنشی</span><strong>{formatNumber(maintenanceCounts.length)}</strong><small>قابل پاک‌سازی</small></article><article className="panel"><span>رکوردهای تست</span><strong>{formatNumber(maintenanceCounts.reduce((sum, row) => sum + row.total, 0))}</strong><small>براساس شمارش فعلی</small></article><article className="panel"><span>اطلاعات پایه</span><strong>حفظ می‌شود</strong><small>کاربر، نقش، انبار، کالا، محصول، BOM و QC</small></article></div><div className="maintenance-steps"><div><b>۱. دریافت پشتیبان</b><p>نسخه کامل تراکنش‌های فعلی به‌صورت JSON روی کامپیوتر شما ذخیره می‌شود.</p><button type="button" className="secondary" disabled={saving} onClick={() => void downloadBackup()}>دریافت پشتیبان قبل از شروع</button></div><div><b>۲. پاک‌سازی داده تست</b><p>پس از پشتیبان، عبارت تأیید و هشدار نهایی نمایش داده می‌شود.</p><button type="button" className="row-delete" disabled={saving || !resetToken} onClick={() => void resetTestData()}>پاک‌سازی تراکنش‌های تست</button></div></div><div className="notice"><div className="pulse" /><span>این دکمه در پایان دیباگ استفاده می‌شود؛ الان هیچ داده‌ای خودکار پاک نمی‌شود.</span></div></article>}
  </section>;
}

function ProfileView({ currentUser, onChanged }: { currentUser: FactoryUser; onChanged: (user: FactoryUser) => void }) {
  const [email, setEmail] = useState(currentUser.email || "");
  const [mobile, setMobile] = useState(currentUser.mobile || "");
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [avatarData, setAvatarData] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [tokens, setTokens] = useState<ApiToken[]>([]);
  const [tokenLabel, setTokenLabel] = useState("اتصال گزارش‌گیری");
  const [newApiToken, setNewApiToken] = useState("");
  const isManager = currentUser.roleTitle.includes("مدیر تولید");
  const apiBase = typeof window === "undefined" ? "" : `${window.location.origin}/api/v1`;

  const refresh = useCallback(async () => {
    const response = await fetch("/api/profile", { cache: "no-store" });
    const data = await response.json() as { user?: FactoryUser; apiTokens?: ApiToken[] };
    if (response.ok) {
      if (data.user) { onChanged(data.user); setEmail(data.user.email || ""); setMobile(data.user.mobile || ""); }
      setTokens(data.apiTokens ?? []);
    }
  }, [onChanged]);

  useEffect(() => { void refresh(); }, [refresh]);

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(""); setMessage("");
    if (newPin && newPin !== confirmPin) { setError("PIN جدید و تکرار آن یکسان نیست."); return; }
    setSaving(true);
    try {
      const response = await fetch("/api/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, mobile, currentPin, newPin, avatarData }) });
      const data = await response.json() as { user?: FactoryUser; error?: string };
      if (!response.ok || !data.user) throw new Error(data.error || "ذخیره تغییرات انجام نشد.");
      onChanged(data.user); setCurrentPin(""); setNewPin(""); setConfirmPin(""); setAvatarData(""); setMessage("اطلاعات حساب شما ذخیره شد.");
    } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "ذخیره تغییرات انجام نشد."); }
    finally { setSaving(false); }
  };

  const chooseAvatar = (file?: File) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 2 * 1024 * 1024) { setError("عکس PNG، JPG یا WebP و حداکثر ۲ مگابایت انتخاب کنید."); return; }
    const reader = new FileReader(); reader.onload = () => setAvatarData(String(reader.result || "")); reader.readAsDataURL(file);
  };

  const createToken = async () => {
    setError(""); setNewApiToken("");
    const response = await fetch("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create-token", label: tokenLabel }) });
    const data = await response.json() as { apiToken?: { token: string }; error?: string };
    if (!response.ok || !data.apiToken) { setError(data.error || "ساخت کلید API انجام نشد."); return; }
    setNewApiToken(data.apiToken.token); await refresh();
  };

  const revokeToken = async (id: string) => {
    if (!window.confirm("این کلید API غیرفعال شود؟ اتصال استفاده‌کننده از آن قطع می‌شود.")) return;
    await fetch("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "revoke-token", id }) });
    await refresh();
  };

  return <section>{currentUser.mustChangePin && <div className="notice"><div className="pulse" /><b>تغییر PIN الزامی است</b><span>برای ادامه کار در سامانه، PIN اولیه را همین حالا به PIN شخصی تغییر دهید.</span></div>}<div className="welcome-row compact"><div><p className="eyebrow">حساب کاربری و اتصال‌ها</p><h1>پروفایل {currentUser.displayName}</h1><p className="muted">شماره موبایل، ایمیل، عکس و PIN شخصی خود را مدیریت کنید. تغییر PIN فقط با واردکردن PIN فعلی انجام می‌شود.</p></div><span className="revision-chip">{currentUser.roleTitle}</span></div>
    <article className="panel profile-photo-panel"><div><UserAvatar name={currentUser.displayName} avatarKey={avatarData ? undefined : currentUser.avatarKey} large />{avatarData && <img className="profile-avatar-preview" src={avatarData} alt="پیش‌نمایش عکس پروفایل" />}</div><span><b>عکس پروفایل</b><small>در چت و سربرگ حساب نمایش داده می‌شود.</small></span><label className="backup-file">انتخاب عکس<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => chooseAvatar(event.target.files?.[0])} /></label></article>
    <div className="profile-layout"><form className="panel profile-form" onSubmit={saveProfile}><div className="panel-head"><div><h3>اطلاعات ورود و تماس</h3><p>این تنظیمات فقط مربوط به حساب خود شماست.</p></div></div><div className="fields three"><label>نام کاربری<input value={currentUser.username} disabled /></label><label>شماره موبایل<input type="tel" inputMode="numeric" dir="ltr" value={mobile} onChange={(event) => setMobile(event.target.value)} placeholder="0912xxxxxxx" /></label><label>ایمیل<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" /></label></div><div className="form-section-head separated"><span>۱</span><div><h3>تغییر PIN</h3><p>اگر قصد تغییر PIN ندارید، این بخش را خالی بگذارید.</p></div></div><div className="fields three"><label>PIN فعلی<input type="password" value={currentPin} onChange={(event) => setCurrentPin(event.target.value)} /></label><label>PIN جدید<input type="password" minLength={6} value={newPin} onChange={(event) => setNewPin(event.target.value)} /></label><label>تکرار PIN جدید<input type="password" minLength={6} value={confirmPin} onChange={(event) => setConfirmPin(event.target.value)} /></label></div>{error && <div className="form-error">{error}</div>}{message && <div className="profile-success">{message}</div>}<div className="form-actions"><button className="primary" type="submit" disabled={saving}>{saving ? "در حال ذخیره…" : "ذخیره تغییرات"}</button></div></form>
      {isManager && <article className="panel api-panel"><div className="panel-head"><div><h3>اتصال API</h3><p>برای اتصال ابزار گزارش‌گیری یا نرم‌افزار دیگر به داده‌های BPA ERP.</p></div><span className="badge blue">v1</span></div><div className="fields two"><label>نام اتصال<input value={tokenLabel} onChange={(event) => setTokenLabel(event.target.value)} /></label><div className="api-create"><button className="secondary" type="button" onClick={() => void createToken()}>ساخت کلید API</button></div></div>{newApiToken && <div className="api-secret"><b>این کلید فقط همین یک‌بار نمایش داده می‌شود:</b><code>{newApiToken}</code><button type="button" className="row-edit" onClick={() => void navigator.clipboard?.writeText(newApiToken)}>کپی</button></div>}<div className="api-docs"><b>آدرس‌های اتصال</b><code>GET {apiBase}/health</code><code>GET {apiBase}/production-plans</code><code>GET {apiBase}/workflow-records?formType=qc&amp;from=1405/01/01</code><small>در هدر درخواست بفرستید: Authorization: Bearer کلید-API</small></div><div className="token-list">{tokens.length ? tokens.map((token) => <div key={token.id}><span><b>{token.label}</b><small>{token.prefix}… · آخرین استفاده: {token.lastUsedAt || "هنوز استفاده نشده"}</small></span><button type="button" className="row-delete" onClick={() => void revokeToken(token.id)}>غیرفعال‌کردن</button></div>) : <p className="muted">هنوز کلید API ساخته نشده است.</p>}</div></article>}
    </div></section>;
}

function InjectionWeeklyView({ currentUser, notices, onChanged }: { currentUser: FactoryUser; notices: InjectionWeeklyPlan[]; onChanged: () => Promise<void> }) {
  const [injectionTab, setInjectionTab] = useState<"schedule" | "archive" | "report">("schedule");
  const [machineCode, setMachineCode] = useState("120-1");
  const [moldCode, setMoldCode] = useState("");
  const [editing, setEditing] = useState<InjectionWeeklyPlan | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const canAnnounce = currentUser.id === "usr-vahedi" || currentUser.roleTitle.includes("مدیر تولید");
  const machines = ["60 تن", "120-1", "120-2"];
  const today = toJalaliString(new Date());
  const visibleNotices = injectionTab === "archive" ? notices.filter((notice) => notice.endDate && notice.endDate < today) : notices.filter((notice) => !notice.endDate || notice.endDate >= today);
  const injectionTabs = [{ id: "schedule", label: "برنامه تزریق" }, { id: "archive", label: "آرشیو برنامه‌های قبلی" }, { id: "report", label: "گزارش تزریق" }];
  const selectedMoldName = moldOptions.find(([code]) => code === moldCode)?.[1] || "";

  const startEdit = (notice: InjectionWeeklyPlan) => {
    setEditing(notice); setMachineCode(notice.machineCode || "120-1"); setMoldCode(notice.moldCode); setInjectionTab("schedule"); setError("");
    window.requestAnimationFrame(() => document.querySelector(".injection-plan-form")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const formElement = event.currentTarget; const form = new FormData(formElement); setSaving(true); setError("");
    try {
      const response = await fetch("/api/injection-weekly-plans", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        action: editing ? "update" : "create", id: editing?.id, weekLabel: form.get("weekLabel"), planId: "", productName: selectedMoldName,
        targetCount: form.get("targetCount"), machineCode, replacementMoldCode: form.get("replacementMoldCode"), moldCode, partName: selectedMoldName,
        startDate: form.get("startDate"), endDate: form.get("endDate"), materialName: form.get("materialName"), colorName: form.get("colorName"),
        protocolNotes: form.get("protocolNotes"), notes: form.get("notes"), editComment: form.get("editComment"),
      }) });
      const data = await response.json() as { error?: string }; if (!response.ok) throw new Error(data.error || "ثبت برنامه تزریق انجام نشد.");
      await onChanged(); formElement.reset(); setEditing(null); setMoldCode(""); setMachineCode("120-1");
    } catch (submitError) { setError(submitError instanceof Error ? submitError.message : "ثبت برنامه تزریق انجام نشد."); }
    finally { setSaving(false); }
  };
  const exportInjection = () => {
    const rows = notices.map((notice) => ({ "تاریخ ثبت": notice.weekLabel, "شروع": notice.startDate, "پایان": notice.endDate, "دستگاه": notice.machineCode, "قالب": notice.moldCode, "قالب جایگزین": notice.replacementMoldCode, "قطعه": notice.partName || notice.productName, "تعداد هدف": notice.targetCount, "ماده اولیه": notice.materialName, "رنگ": notice.colorName, "پروتکل": notice.protocolNotes, "توضیحات": notice.notes, "ثبت‌کننده": notice.announcedByName, "آخرین ویرایش": notice.updatedByName || "" }));
    const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "برنامه تزریق");
    XLSX.writeFile(workbook, `BPA-injection-plan-${today.replaceAll("/", "-")}.xlsx`);
  };

  return <section className="injection-plan-page"><div className="welcome-row compact"><div><p className="eyebrow">برنامه مستقل سه دستگاه تزریق</p><h1>برنامه تزریق</h1><p className="muted">قطعه از روی قالب انتخاب می‌شود؛ قالب جایگزین برای همان دستگاه ثبت می‌شود و برنامه به برنامه تولید ماهانه وابسته نیست.</p></div><div className="page-actions no-print"><button className="secondary" type="button" onClick={exportInjection} disabled={!notices.length}>خروجی Excel</button><button className="secondary" type="button" onClick={() => window.print()} disabled={!notices.length}>چاپ / ذخیره PDF</button><span className="revision-chip">{canAnnounce ? "ثبت و ویرایش فعال" : "مشاهده و خروجی"}</span></div></div>
    <WorkspaceSubnav label="کارپوشه تزریق" items={injectionTabs} active={injectionTab} onChange={(id) => setInjectionTab(id as "schedule" | "archive" | "report")} />
    {canAnnounce && injectionTab === "schedule" && <form key={editing?.id || "new-injection-plan"} className="panel production-plan-form injection-plan-form" onSubmit={submit}><div className="panel-head"><div><h3>{editing ? `ویرایش ردیف ${editing.partName || editing.productName}` : "ثبت ردیف برنامه تزریق"}</h3><p>برای هر قطعه و دستگاه یک ردیف ثبت کنید؛ نام قطعه از قالب انتخاب‌شده خوانده می‌شود.</p></div>{editing && <button type="button" className="secondary" onClick={() => { setEditing(null); setMoldCode(""); setMachineCode("120-1"); }}>انصراف از ویرایش</button>}</div>
      <div className="fields three"><JalaliDatePicker label="تاریخ ثبت برنامه" name="weekLabel" defaultValue={editing?.weekLabel || today} /><label>دستگاه<select name="machineCode" value={machineCode} onChange={(event) => setMachineCode(event.target.value)} required>{machines.map((machine) => <option key={machine}>{machine}</option>)}</select></label><label>تعداد هدف<input name="targetCount" type="number" min="1" defaultValue={editing?.targetCount || ""} required /></label></div>
      <div className="fields two"><label>قالب اصلی / قطعه<select name="moldCode" value={moldCode} onChange={(event) => setMoldCode(event.target.value)} required><option value="">انتخاب قالب</option>{moldOptions.map(([code, name]) => <option key={code} value={code}>{code} — {name}</option>)}</select></label><label>قالب جایگزین<select name="replacementMoldCode" defaultValue={editing?.replacementMoldCode || ""}><option value="">بدون قالب جایگزین</option>{moldOptions.filter(([code]) => code !== moldCode).map(([code, name]) => <option key={code} value={code}>{code} — {name}</option>)}</select></label></div>
      {selectedMoldName && <div className="notice"><span>✓</span><b>قطعه انتخاب‌شده: {selectedMoldName}</b><span>کد قالب: {moldCode}</span></div>}
      <div className="fields four"><JalaliDatePicker label="تاریخ شروع" name="startDate" defaultValue={editing?.startDate || today} /><JalaliDatePicker label="تاریخ پایان" name="endDate" defaultValue={editing?.endDate || today} /><label>ماده اولیه<select name="materialName" defaultValue={editing?.materialName || ""}><option value="">— انتخاب کنید —</option>{injectionMaterials.map((item) => <option key={item}>{item}</option>)}</select></label><label>رنگ / مستربچ<select name="colorName" defaultValue={editing?.colorName || ""}><option value="">بدون رنگ یا پروتکل</option>{colorOptions.map((item) => <option key={item}>{item}</option>)}</select></label></div>
      <div className="fields two"><label>پروتکل ماده<textarea name="protocolNotes" defaultValue={editing?.protocolNotes || ""} placeholder="مثلاً ۳٪ مستربچ آبی" /></label><label>توضیحات اجرایی<textarea name="notes" defaultValue={editing?.notes || ""} placeholder="اولویت، نکته قالب یا هماهنگی کلین‌روم" /></label></div>
      {editing && <label className="full-field">علت ویرایش<textarea name="editComment" placeholder="علت تغییر برنامه برای ثبت در تاریخچه" required /></label>}{error && <div className="form-error">{error}</div>}<div className="form-actions"><button className="primary" disabled={saving || !moldCode}>{saving ? "در حال ذخیره…" : editing ? "ذخیره ویرایش با سابقه" : "ثبت ردیف برنامه"}</button></div></form>}
    {injectionTab === "report" && <><section className="warehouse-kpis"><article className="panel"><span>ردیف‌های فعال</span><strong>{formatNumber(notices.filter((item) => !item.endDate || item.endDate >= today).length)}</strong><small>سه دستگاه تزریق</small></article><article className="panel"><span>هدف فعال</span><strong>{formatNumber(notices.filter((item) => !item.endDate || item.endDate >= today).reduce((sum, item) => sum + Number(item.targetCount), 0))}</strong><small>جمع برنامه‌های جاری</small></article><article className="panel"><span>آرشیو</span><strong>{formatNumber(notices.filter((item) => item.endDate && item.endDate < today).length)}</strong><small>برنامه پایان‌یافته</small></article></section></>}
    {injectionTab !== "report" && <article className="panel table-panel"><div className="panel-head"><div><h3>{injectionTab === "archive" ? "آرشیو برنامه‌های تزریق" : "برنامه ثبت‌شده"}</h3><p>سرپرست تزریق، خانم واحدی و مدیر تولید می‌توانند گزارش را ببینند.</p></div><span className="badge blue">{formatNumber(visibleNotices.length)} ردیف</span></div><div className="responsive-table"><table><thead><tr><th>تاریخ / بازه</th><th>دستگاه</th><th>قالب اصلی / جایگزین</th><th>قطعه</th><th>هدف</th><th>ماده / رنگ</th><th>ثبت و ویرایش</th></tr></thead><tbody>{visibleNotices.length ? visibleNotices.map((notice) => <tr key={notice.id}><td><b>{notice.weekLabel}</b><small className="table-subline">{notice.startDate || "—"} تا {notice.endDate || "—"}</small></td><td><b>{notice.machineCode || "—"}</b></td><td><b>{notice.moldCode || "—"}</b><small className="table-subline">جایگزین: {notice.replacementMoldCode || "—"}</small></td><td><b>{notice.partName || notice.productName}</b></td><td>{formatNumber(notice.targetCount)}</td><td>{notice.materialName || "—"}<small className="table-subline">{notice.colorName || "—"}</small></td><td>{notice.announcedByName}<small className="table-subline">{notice.updatedByName ? `ویرایش: ${notice.updatedByName} · ${normalizeJalaliDate(notice.updatedAt || "")}` : "بدون ویرایش"}</small>{canAnnounce && (currentUser.roleTitle.includes("مدیر تولید") || notice.announcedByUserId === currentUser.id) && <button type="button" className="row-edit no-print" onClick={() => startEdit(notice)}>ویرایش با سابقه</button>}</td></tr>) : <tr><td colSpan={7} className="empty-cell">ردیفی در این بخش وجود ندارد.</td></tr>}</tbody></table></div></article>}
    {injectionTab === "schedule" && <section className="machine-schedule">{machines.map((machine) => { const machineRows = visibleNotices.filter((notice) => notice.machineCode === machine); return <article className="panel" key={machine}><div className="panel-head"><div><p className="eyebrow">کارپوشه دستگاه</p><h3>{machine}</h3></div><span className="badge blue">{formatNumber(machineRows.length)} ردیف</span></div>{machineRows.length ? <ul className="board-list">{machineRows.slice(0, 8).map((notice) => <li key={notice.id}><span>▦</span><div><b>{notice.partName || notice.productName}</b><small>{notice.startDate} تا {notice.endDate} · {formatNumber(notice.targetCount)} عدد · قالب: {notice.moldCode || "—"} · جایگزین: {notice.replacementMoldCode || "—"}</small></div></li>)}</ul> : <p className="board-empty">برای این دستگاه برنامه‌ای ثبت نشده است.</p>}</article>; })}</section>}
  </section>;
}

function PpcView({ plans, orders, injectionPlans, records, products, revisions, lines, items, onNavigate }: { plans: ProductionPlanRecord[]; orders: ProductionOrder[]; injectionPlans: InjectionWeeklyPlan[]; records: WorkflowRecord[]; products: CatalogProduct[]; revisions: BomRevision[]; lines: BomLine[]; items: InventoryItem[]; onNavigate: (view: View) => void }) {
  const [tab, setTab] = useState("overview");
  const activePlans = plans.filter((plan) => plan.status === "active");
  const totalTarget = activePlans.reduce((sum, plan) => sum + Number(plan.targetCount), 0);
  const producedFor = (plan: ProductionPlanRecord) => records.filter((record) => record.formType === "production" && record.planId === plan.id).reduce((sum, record) => sum + Number(record.acceptedCount || 0) + Number(record.repairedCount || 0), 0);
  const totalProduced = activePlans.reduce((sum, plan) => sum + producedFor(plan), 0);
  const totalOpenOrders = orders.filter((order) => order.status === "released").length;
  const materialRows = useMemo(() => calculateMaterialNeeds(plans, products, revisions, lines, items).filter((row) => row.shortage > 0), [plans, products, revisions, lines, items]);
  const tabs = [{ id: "overview", label: "نمای کلی" }, { id: "schedule", label: "زمان‌بندی" }, { id: "capacity", label: "ظرفیت و پیشرفت" }, { id: "mrp", label: "نیاز مواد MRP" }];
  return <section className="ppc-page"><div className="welcome-row compact"><div><p className="eyebrow">برنامه‌ریزی، کنترل ظرفیت و نیاز مواد</p><h1>مرکز برنامه‌ریزی PPC</h1><p className="muted">تصمیم‌های ماهانه، اجرای روزانه، برنامه تزریق و کمبودهای BOM در یک کارپوشه.</p></div><div className="page-actions"><button type="button" className="secondary" onClick={() => onNavigate("material-needs")}>ریز MRP و پیشنهاد خرید</button><button type="button" className="primary" onClick={() => onNavigate("plan")}>مدیریت برنامه‌ها</button></div></div><WorkspaceSubnav label="بخش‌های PPC" items={tabs} active={tab} onChange={setTab} /><section className="kpi-grid plan-kpis"><article className="kpi-card"><span>هدف فعال</span><strong>{formatNumber(totalTarget)}</strong><small>{formatNumber(activePlans.length)} ردیف برنامه</small></article><article className="kpi-card"><span>تولید ثبت‌شده</span><strong>{formatNumber(totalProduced)}</strong><small>{totalTarget ? `${Math.round(totalProduced / totalTarget * 100)}٪ تحقق` : "—"}</small></article><article className="kpi-card"><span>دستور باز</span><strong>{formatNumber(totalOpenOrders)}</strong><small>نیازمند پیگیری سرپرست تولید</small></article><article className="kpi-card"><span>کسری مواد</span><strong>{formatNumber(materialRows.length)}</strong><small>ردیف نیازمند تأمین یا بررسی انبار</small></article></section>{tab === "overview" && <article className="panel table-panel"><div className="panel-head"><div><h3>برنامه در برابر عملکرد</h3><p>هر ردیف با ثبت تولید روزانه همان برنامه جمع می‌شود.</p></div></div><div className="responsive-table"><table><thead><tr><th>محصول</th><th>هدف</th><th>تولید</th><th>مانده</th><th>پیشرفت</th></tr></thead><tbody>{activePlans.length ? activePlans.map((plan) => { const produced = producedFor(plan); const ratio = plan.targetCount ? Math.min(100, Math.round(produced / plan.targetCount * 100)) : 0; return <tr key={plan.id}><td><b>{plan.productName}</b><small className="table-subline">{plan.planCode}</small></td><td>{formatNumber(plan.targetCount)}</td><td>{formatNumber(produced)}</td><td>{formatNumber(Math.max(0, plan.targetCount - produced))}</td><td><span className="status active">{ratio}٪</span></td></tr>; }) : <tr><td colSpan={5} className="empty-cell">برنامه فعال ثبت نشده است.</td></tr>}</tbody></table></div></article>}{tab === "schedule" && <section className="split-grid"><article className="panel table-panel"><div className="panel-head"><h3>دستورهای تولید</h3><button type="button" className="row-edit" onClick={() => onNavigate("work-orders")}>مشاهده همه</button></div><ul className="board-list">{orders.slice(0, 8).map((order) => <li key={order.id}><span>▦</span><div><b>{order.productName}</b><small>{order.workDate} · {formatNumber(order.targetCount)} عدد · BOM {order.bomRevisionNo}</small></div></li>)}</ul></article><article className="panel table-panel"><div className="panel-head"><h3>برنامه تزریق مستقل</h3><button type="button" className="row-edit" onClick={() => onNavigate("injection-plan")}>مشاهده همه</button></div><ul className="board-list">{injectionPlans.slice(0, 8).map((row) => <li key={row.id}><span>◉</span><div><b>{row.partName || row.productName}</b><small>{row.machineCode} · قالب {row.moldCode || "—"} · {formatNumber(row.targetCount)} عدد</small></div></li>)}</ul></article></section>}{tab === "capacity" && <article className="panel table-panel"><div className="panel-head"><div><h3>ظرفیت و پیشرفت محصولی</h3><p>برای جزئیات اپراتور و نفر-محصول، گزارش عملکرد را باز کنید.</p></div><button type="button" className="row-edit" onClick={() => onNavigate("performance")}>عملکرد نفر-محصول</button></div><div className="progress-list">{activePlans.map((plan) => { const done = producedFor(plan); const ratio = plan.targetCount ? Math.min(100, Math.round(done / plan.targetCount * 100)) : 0; return <div className="progress-row" key={plan.id}><span>{plan.productName}</span><div className="progress-track"><i style={{ width: `${ratio}%` }} /></div><b>{ratio}٪</b></div>; })}</div></article>}{tab === "mrp" && <article className="panel table-panel"><div className="panel-head"><div><h3>خلاصه کسری مواد از BOM فعال</h3><p>این جدول هشدار سریع PPC است؛ صفحه «ریز MRP و پیشنهاد خرید» همین محاسبه را به‌صورت تجمیعی و قابل اقدام نشان می‌دهد.</p></div><button type="button" className="row-edit" onClick={() => onNavigate("material-needs")}>باز کردن ریز MRP</button></div><div className="responsive-table"><table><thead><tr><th>محصول</th><th>قلم BOM</th><th>نیاز برنامه</th><th>موجودی</th><th>کسری</th></tr></thead><tbody>{materialRows.length ? materialRows.slice(0, 80).map((row, index) => <tr key={`${row.plan.id}-${row.line.id}-${index}`}><td>{row.plan.productName}</td><td><b>{row.line.itemName}</b><small className="table-subline">{row.line.unit}</small></td><td>{formatNumber(row.needed)}</td><td>{formatNumber(row.onHand)}</td><td><span className="status pending">{formatNumber(row.shortage)}</span></td></tr>) : <tr><td colSpan={5} className="empty-cell">برای BOMهای فعال، کسری قابل محاسبه‌ای دیده نمی‌شود.</td></tr>}</tbody></table></div></article>}</section>;
}

function ProgressView({ plans, records }: { plans: ProductionPlanRecord[]; records: WorkflowRecord[] }) {
  const today = toJalaliString(new Date());
  const rows = plans.map((plan) => {
    const planRecords = records.filter((record) => record.formType === "production" && record.planId === plan.id);
    const completed = planRecords.reduce((sum, record) => sum + Number(record.acceptedCount) + Number(record.repairedCount), 0);
    const scrap = planRecords.reduce((sum, record) => sum + Number(record.scrapCount), 0);
    const todayCompleted = planRecords.filter((record) => record.workDate === today).reduce((sum, record) => sum + Number(record.acceptedCount) + Number(record.repairedCount), 0);
    const percent = plan.targetCount ? Math.min(100, Math.round((completed / plan.targetCount) * 1000) / 10) : 0;
    return { plan, completed, scrap, todayCompleted, percent, remaining: Math.max(0, plan.targetCount - completed) };
  });
  const totalTarget = rows.reduce((sum, item) => sum + item.plan.targetCount, 0);
  const totalCompleted = rows.reduce((sum, item) => sum + item.completed, 0);
  return <section><div className="welcome-row compact"><div><p className="eyebrow">ثبت آقای یزدان در برابر هدف مدیر کارخانه</p><h1>پیشرفت برنامه‌های تولید</h1><p className="muted">فقط فرم «تولید و مونتاژ» در این گزارش جمع می‌شود؛ BOM در این مرحله دخالتی ندارد.</p></div><span className="revision-chip">تا امروز: {normalizeJalaliDate(today)}</span></div><div className="warehouse-kpis"><article className="panel"><span>هدف برنامه‌ها</span><strong>{formatNumber(totalTarget)}</strong><small>جمع برنامه‌های فعال</small></article><article className="panel"><span>تولید قابل قبول تجمعی</span><strong>{formatNumber(totalCompleted)}</strong><small>{totalTarget ? `${Math.round((totalCompleted / totalTarget) * 100)}٪ تحقق کل` : "بدون برنامه"}</small></article><article className="panel"><span>مانده کل برنامه</span><strong>{formatNumber(Math.max(0, totalTarget - totalCompleted))}</strong><small>براساس ثبت‌های روزانه سرپرست تولید</small></article></div><article className="panel table-panel"><div className="panel-head"><div><h3>مقایسه هر محصول با برنامه اصلی</h3><p>هر ردیف برنامه مستقلاً جمع می‌شود و پایان ماه قابل مقایسه است.</p></div></div><div className="responsive-table"><table><thead><tr><th>برنامه / محصول</th><th>هدف</th><th>امروز</th><th>تجمعی قابل قبول</th><th>مانده</th><th>ضایعات</th><th>تحقق</th></tr></thead><tbody>{rows.length ? rows.map(({ plan, completed, scrap, todayCompleted, remaining, percent }) => <tr key={plan.id}><td><b>{plan.productName}</b><small className="table-subline">{plan.planCode} · {plan.planMonth}</small></td><td>{formatNumber(plan.targetCount)}</td><td className="green-text">{formatNumber(todayCompleted)}</td><td className="green-text">{formatNumber(completed)}</td><td>{formatNumber(remaining)}</td><td className="red-text">{formatNumber(scrap)}</td><td><div className="progress"><i style={{ width: `${percent}%` }} /></div><small>{percent.toLocaleString("fa-IR")}٪</small></td></tr>) : <tr><td colSpan={7} className="empty-cell">ابتدا برنامه ماهانه ثبت کنید؛ سپس ثبت‌های روزانه آقای یزدان این جدول را تکمیل می‌کند.</td></tr>}</tbody></table></div></article></section>;
}

function ProductionDossierView({ plans, orders, records, cleanroomRequests, qualityReleases, packagingBatches, sterileDispatches, products, revisions }: { plans: ProductionPlanRecord[]; orders: ProductionOrder[]; records: WorkflowRecord[]; cleanroomRequests: CleanroomMaterialRequest[]; qualityReleases: QualityRelease[]; packagingBatches: PackagingBatch[]; sterileDispatches: SterileDispatch[]; products: CatalogProduct[]; revisions: BomRevision[] }) {
  const [selectedOrderId, setSelectedOrderId] = useState(orders[0]?.id || "");
  const [query, setQuery] = useState("");
  useEffect(() => { if (!orders.some((order) => order.id === selectedOrderId)) setSelectedOrderId(orders[0]?.id || ""); }, [orders, selectedOrderId]);
  const filteredOrders = orders.filter((order) => `${order.orderCode} ${order.planCode} ${order.productName} ${order.responsibleName}`.includes(query.trim()));
  const order = orders.find((item) => item.id === selectedOrderId) || filteredOrders[0] || orders[0];
  if (!order) return <section><div className="welcome-row compact"><div><p className="eyebrow">زنجیره یکپارچه برنامه تا خروج کارخانه</p><h1>پرونده تولید</h1><p className="muted">برای تشکیل پرونده، ابتدا از برنامه ماهانه یک دستور تولید روزانه صادر کنید.</p></div><span className="revision-chip">بدون پرونده</span></div><article className="panel empty-state"><h3>دستور تولیدی وجود ندارد</h3><p>هر دستور تولید، شناسه مرکزی اتصال BOM، فرم‌های روزانه، QC، انبار، بسته‌بندی و خروج کارخانه است.</p></article></section>;
  const plan = plans.find((item) => item.id === order.planId);
  const product = products.find((item) => item.name === order.productName);
  const revision = revisions.find((item) => item.id === order.bomRevisionId);
  const orderRecords = records.filter((record) => record.workOrderCode === order.orderCode || (record.planId === order.planId && record.productName === order.productName));
  const injectionRecords = orderRecords.filter((record) => record.formType === "injection");
  const productionRecords = orderRecords.filter((record) => record.formType === "production");
  const qcRecords = orderRecords.filter((record) => record.formType === "qc");
  const cleanroom = cleanroomRequests.filter((request) => request.productionOrderId === order.id || request.orderCode === order.orderCode);
  const recordIds = new Set(orderRecords.map((record) => record.id));
  const releases = qualityReleases.filter((release) => recordIds.has(release.sourceRecordId) || release.itemName.includes(order.productName) || order.productName.includes(release.itemName));
  const packages = packagingBatches.filter((batch) => batch.productName === order.productName && (!order.bomRevisionId || batch.bomRevisionId === order.bomRevisionId));
  const finalLots = new Set(packages.map((batch) => batch.finalLot).filter(Boolean));
  const dispatches = sterileDispatches.filter((dispatch) => finalLots.has(dispatch.lotNumber) || dispatch.itemName.includes(order.productName) || order.productName.includes(dispatch.itemName));
  const accepted = productionRecords.reduce((sum, record) => sum + Number(record.acceptedCount || 0) + Number(record.repairedCount || 0), 0);
  const scrap = orderRecords.reduce((sum, record) => sum + Number(record.scrapCount || 0), 0) + packages.reduce((sum, batch) => sum + Number(batch.scrapQty || 0), 0);
  const packed = packages.reduce((sum, batch) => sum + Number(batch.packedQty || 0), 0);
  const dispatched = dispatches.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const stages = [
    { label: "برنامه و دستور", done: Boolean(plan && order), detail: `${plan?.planCode || order.planCode} · ${formatNumber(order.targetCount)} عدد` },
    { label: "BOM", done: Boolean(revision), detail: revision ? `${revision.bomName || `BOM ${revision.revisionNo}`} · نسخه ${revision.revisionNo}` : "BOM متصل نیست" },
    { label: "تزریق و مواد", done: injectionRecords.length > 0, detail: injectionRecords.length ? `${formatNumber(injectionRecords.length)} ثبت تزریق` : "هنوز ثبت نشده" },
    { label: "QC و کلین‌روم", done: qcRecords.length > 0 || releases.some((release) => release.status !== "pending_qc"), detail: `${formatNumber(qcRecords.length)} فرم QC · ${formatNumber(cleanroom.length)} درخواست قطعه` },
    { label: "مونتاژ", done: productionRecords.length > 0, detail: `${formatNumber(accepted)} عدد قابل قبول` },
    { label: "بسته‌بندی و نهایی", done: packages.length > 0, detail: `${formatNumber(packed)} عدد بسته‌بندی` },
    { label: "خروج کارخانه", done: dispatches.length > 0, detail: `${formatNumber(dispatched)} عدد خارج‌شده` },
  ];
  const completedStages = stages.filter((stage) => stage.done).length;
  const achievement = order.targetCount ? Math.min(100, Math.round((accepted / order.targetCount) * 1000) / 10) : 0;
  const latestEvents = [
    ...orderRecords.map((record) => ({ date: record.createdAt, title: record.formType === "injection" ? "ثبت تزریق" : record.formType === "qc" ? "ثبت QC" : "ثبت تولید و مونتاژ", detail: `${record.moduleName || record.productName} · ${formatNumber(record.totalCount)} عدد`, user: record.createdByName })),
    ...cleanroom.map((request) => ({ date: request.createdAt, title: "درخواست قطعات کلین‌روم", detail: `${request.requestNo} · ${request.status}`, user: request.requestedByName })),
    ...packages.map((batch) => ({ date: batch.createdAt, title: "ثبت بسته‌بندی", detail: `${batch.batchNo} · Lot ${batch.finalLot || "—"}`, user: batch.createdByName })),
    ...dispatches.map((dispatch) => ({ date: dispatch.createdAt, title: "خروج از کارخانه", detail: `${dispatch.dispatchNo} · ${formatNumber(dispatch.quantity)} ${dispatch.unit}`, user: dispatch.createdByName })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  return <section className="production-dossier-page"><div className="welcome-row compact"><div><p className="eyebrow">یک شناسه از برنامه تا پایان گردش کارخانه</p><h1>پرونده تولید {order.orderCode}</h1><p className="muted">تمام ثبت‌های مرتبط با این دستور بدون ورود دوباره اطلاعات در یک نمای مدیریتی جمع شده‌اند.</p></div><span className="revision-chip">{completedStages} از {stages.length} مرحله</span></div>
    <div className="dossier-layout"><aside className="panel dossier-list"><div className="panel-head"><div><h3>دستورهای تولید</h3><p>یک پرونده را انتخاب کنید.</p></div></div><input className="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="جست‌وجوی محصول یا دستور…" />{filteredOrders.map((item) => <button type="button" key={item.id} className={item.id === order.id ? "active" : ""} onClick={() => setSelectedOrderId(item.id)}><b>{item.productName}</b><span>{item.orderCode}</span><small>{item.workDate} · {item.responsibleName}</small></button>)}</aside>
      <div className="dossier-main"><div className="warehouse-kpis"><article className="panel"><span>هدف دستور</span><strong>{formatNumber(order.targetCount)}</strong><small>{plan?.planMonth || "ماه نامشخص"}</small></article><article className="panel"><span>تولید قابل قبول</span><strong>{formatNumber(accepted)}</strong><small>{achievement.toLocaleString("fa-IR")}٪ تحقق</small></article><article className="panel"><span>بسته‌بندی / خروج</span><strong>{formatNumber(packed)} / {formatNumber(dispatched)}</strong><small>تا پایان گردش کارخانه</small></article><article className="panel"><span>ضایعات ثبت‌شده</span><strong>{formatNumber(scrap)}</strong><small>تولید و بسته‌بندی</small></article></div>
        <article className="panel dossier-header"><div><span>محصول</span><b>{order.productName}</b><small>{product?.code || "کد محصول نامشخص"}</small></div><div><span>نسخه ساخت</span><b>{revision?.bomName || `BOM ${order.bomRevisionNo || "—"}`}</b><small>{revision?.sourceName || "مرجع ثبت نشده"}</small></div><div><span>مسئول تولید</span><b>{order.responsibleName || "—"}</b><small>{order.workDate}</small></div><div><span>وضعیت دستور</span><b>{order.status === "closed" ? "بسته‌شده" : order.status === "cancelled" ? "لغوشده" : "در جریان"}</b><small>{order.notes || "بدون توضیح"}</small></div></article>
        <article className="panel"><div className="panel-head"><div><h3>مسیر اجرای پرونده</h3><p>مرحله سبز یعنی حداقل یک سند مرتبط در سامانه ثبت شده است.</p></div></div><div className="dossier-stages">{stages.map((stage, index) => <div className={stage.done ? "done" : "pending"} key={stage.label}><i>{stage.done ? "✓" : index + 1}</i><b>{stage.label}</b><small>{stage.detail}</small></div>)}</div></article>
        <article className="panel table-panel"><div className="panel-head"><div><h3>آخرین اسناد متصل</h3><p>کاربر، زمان و سند مبدأ برای پیگیری و ممیزی حفظ می‌شود.</p></div><span className="badge blue">{formatNumber(latestEvents.length)} رویداد</span></div><div className="responsive-table"><table><thead><tr><th>تاریخ</th><th>رویداد</th><th>جزئیات</th><th>ثبت‌کننده</th></tr></thead><tbody>{latestEvents.length ? latestEvents.slice(0, 40).map((event, index) => <tr key={`${event.date}-${index}`}><td>{normalizeJalaliDate(event.date)}</td><td><b>{event.title}</b></td><td>{event.detail}</td><td>{event.user || "—"}</td></tr>) : <tr><td colSpan={4} className="empty-cell">هنوز سند روزانه‌ای به این دستور متصل نشده است.</td></tr>}</tbody></table></div></article>
      </div></div></section>;
}

function PerformanceReviewView({ records, currentUser, onChanged }: { records: ModuleRecord[]; currentUser: FactoryUser; onChanged: () => Promise<void> }) {
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState("");
  const canReview = currentUser.roleTitle.includes("مدیر تولید") || currentUser.roleTitle.includes("سرپرست تولید");
  const performanceRecords = records.filter((record) => Number(record.performanceMaxPerHour) > 0);
  const pendingCount = performanceRecords.filter((record) => record.performanceState === "pending_supervisor").length;
  const approvedCount = performanceRecords.filter((record) => record.performanceState === "approved").length;

  const review = async (recordId: string, performanceState: "approved" | "returned") => {
    setSavingId(recordId); setError("");
    try {
      const response = await fetch("/api/module-records", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "review-performance", recordId, performanceState }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "ثبت تأیید انجام نشد.");
      await onChanged();
    } catch (reviewError) { setError(reviewError instanceof Error ? reviewError.message : "ثبت تأیید انجام نشد."); }
    finally { setSavingId(""); }
  };

  const resultFor = (record: ModuleRecord) => {
    const effectiveHours = Number(record.actualMinutes || 0) / 60;
    const output = Number(record.healthyCount || 0) + Number(record.repairedCount || 0);
    const minimum = Number(record.performanceMinPerHour || 0) * effectiveHours;
    const maximum = Number(record.performanceMaxPerHour || 0) * effectiveHours;
    const result = output < minimum ? "کمتر از حداقل" : output > maximum ? "بالاتر از حداکثر" : "داخل بازه";
    return { output, minimum, maximum, result };
  };
  const stateLabel = (state: ModuleRecord["performanceState"]) => state === "approved" ? "تأیید شده" : state === "returned" ? "برگشت برای بررسی" : state === "pending_supervisor" ? "در انتظار تأیید" : "بدون استاندارد";
  const approvedSummary = Array.from(performanceRecords.filter((record) => record.performanceState === "approved").reduce((map, record) => {
    const evaluation = resultFor(record);
    const current = map.get(record.operatorName) || { minutes: 0, below: 0, inside: 0, above: 0 };
    current.minutes += Number(record.actualMinutes || 0);
    if (evaluation.result === "کمتر از حداقل") current.below += 1;
    else if (evaluation.result === "بالاتر از حداکثر") current.above += 1;
    else current.inside += 1;
    map.set(record.operatorName, current);
    return map;
  }, new Map<string, { minutes: number; below: number; inside: number; above: number }>()).entries());

  return <section><div className="welcome-row compact"><div><p className="eyebrow">بررسی سرپرست تولید</p><h1>عملکرد پرسنل مونتاژ</h1><p className="muted">مبنای ارزیابی: خروجی سالم و تعمیری اصلاح‌شده نسبت به ساعت مفید. ضایعات در این محاسبه دخالت ندارد.</p></div><span className="revision-chip">تأیید انسانی الزامی</span></div>
    <div className="warehouse-kpis"><article className="panel"><span>ثبت دارای استاندارد</span><strong>{formatNumber(performanceRecords.length)}</strong><small>از فرم‌های ثبت‌شده</small></article><article className="panel"><span>در انتظار سرپرست</span><strong>{formatNumber(pendingCount)}</strong><small>بدون اثر در پاداش یا کسری</small></article><article className="panel"><span>تأیید شده</span><strong>{formatNumber(approvedCount)}</strong><small>قابل استفاده در گزارش ماهانه</small></article></div>
    <article className="panel table-panel"><div className="panel-head"><div><h3>کارپوشه تأیید عملکرد</h3><p>حداقل و حداکثر از رکوردهای تاریخی استخراج شده‌اند؛ نتیجه خودکار فقط پیشنهاد است.</p></div></div>{error && <div className="form-error">{error}</div>}<div className="responsive-table"><table><thead><tr><th>تاریخ</th><th>پرسنل / ماژول</th><th>ساعت مفید</th><th>استاندارد ساعتی</th><th>خروجی قابل محاسبه</th><th>بازه مجاز این ثبت</th><th>نتیجه پیشنهادی</th><th>تأیید سرپرست</th></tr></thead><tbody>{performanceRecords.length ? performanceRecords.map((record) => { const evaluation = resultFor(record); return <tr key={record.id}><td>{record.workDate}</td><td><b>{record.operatorName}</b><small className="table-subline">{record.moduleName}</small></td><td>{formatNumber(record.actualMinutes)} دقیقه</td><td>{formatNumber(record.performanceMinPerHour)} تا {formatNumber(record.performanceMaxPerHour)}</td><td className="green-text">{formatNumber(evaluation.output)}</td><td>{formatNumber(Math.round(evaluation.minimum))} تا {formatNumber(Math.round(evaluation.maximum))}</td><td className={evaluation.result === "داخل بازه" ? "green-text" : "red-text"}>{evaluation.result}</td><td><span className={record.performanceState === "approved" ? "badge green" : record.performanceState === "returned" ? "badge red" : "badge blue"}>{stateLabel(record.performanceState)}</span>{record.supervisorReviewName && <small className="table-subline">{record.supervisorReviewName}</small>}{canReview && record.performanceState === "pending_supervisor" && <span className="row-actions"><button type="button" className="row-edit" disabled={savingId === record.id} onClick={() => void review(record.id, "approved")}>تأیید</button><button type="button" className="row-delete" disabled={savingId === record.id} onClick={() => void review(record.id, "returned")}>برگشت</button></span>}</td></tr>; }) : <tr><td colSpan={8} className="empty-cell">هنوز ثبت ماژولی با استاندارد عملکرد وجود ندارد.</td></tr>}</tbody></table></div></article>
    <article className="panel table-panel"><div className="panel-head"><div><h3>جمع‌بندی پیشنهادی پاداش و کسری</h3><p>فقط ثبت‌های تأییدشدهٔ سرپرست وارد این جدول می‌شوند. این گزارش مبلغ حقوق محاسبه نمی‌کند.</p></div><span className="badge amber">نیازمند تصمیم مدیریت</span></div><div className="responsive-table"><table><thead><tr><th>پرسنل</th><th>ساعت مفید تأییدشده</th><th>داخل بازه</th><th>کمتر از حداقل</th><th>بالاتر از حداکثر</th><th>پیشنهاد بررسی</th></tr></thead><tbody>{approvedSummary.length ? approvedSummary.map(([name, item]) => <tr key={name}><td><b>{name}</b></td><td>{(item.minutes / 60).toLocaleString("fa-IR", { maximumFractionDigits: 1 })}</td><td className="green-text">{formatNumber(item.inside)}</td><td className="red-text">{formatNumber(item.below)}</td><td className="green-text">{formatNumber(item.above)}</td><td>{item.below ? "بررسی کسری" : item.above ? "بررسی پاداش" : "مطابق بازه"}</td></tr>) : <tr><td colSpan={6} className="empty-cell">پس از تأیید سرپرست، جمع‌بندی ماهانه اینجا ظاهر می‌شود.</td></tr>}</tbody></table></div></article>
  </section>;
}

function LotTraceabilityView() {
  const [query, setQuery] = useState("");
  const [recentLots, setRecentLots] = useState<Array<{ lot: string; lastDate: string }>>([]);
  const [trace, setTrace] = useState<LotTrace | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async (lot = "") => {
    setLoading(true); setError("");
    try {
      const response = await fetch(`/api/lot-traceability${lot ? `?lot=${encodeURIComponent(lot)}` : ""}`, { cache: "no-store" });
      const data = await response.json() as { recentLots?: Array<{ lot: string; lastDate: string }>; trace?: LotTrace | null; error?: string };
      if (!response.ok) throw new Error(data.error || "گزارش Lot دریافت نشد.");
      setRecentLots(data.recentLots ?? []); setTrace(data.trace ?? null);
    } catch (loadError) { setError(loadError instanceof Error ? loadError.message : "گزارش Lot دریافت نشد."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const search = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); if (query.trim()) await load(query.trim()); };
  const exportExcel = () => {
    if (!trace) return;
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(trace.events.map((event) => ({ مرحله: event.stage, تاریخ: event.date, شرح: event.title, جزئیات: event.detail, کاربر: event.user, تعداد: event.quantity, واحد: event.unit, Lot: event.lot }))), "مسیر Lot");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([
      ...trace.inputs.injectionMaterials.map((row) => ({ گروه: "مواد تزریق", قلم: row.itemName, Lot: row.lotNumber, مقدار: "", واحد: "" })),
      ...trace.inputs.assemblyParts.map((row) => ({ گروه: "قطعات مونتاژ", قلم: row.itemName, Lot: row.lotNumber, مقدار: row.quantity, واحد: row.unit })),
      ...trace.inputs.packagingMaterials.map((row) => ({ گروه: "اقلام بسته‌بندی", قلم: row.itemName, Lot: row.lotNumber, مقدار: row.quantity, واحد: row.unit })),
    ]), "مواد و قطعات");
    XLSX.writeFile(workbook, `BPA-Lot-${trace.requestedLot}.xlsx`);
  };
  const inputRows = trace ? [
    ...trace.inputs.injectionMaterials.map((row) => ({ group: "مواد تزریق", ...row, quantity: 0, unit: "" })),
    ...trace.inputs.assemblyParts.map((row) => ({ group: "قطعات مونتاژ", ...row })),
    ...trace.inputs.packagingMaterials.map((row) => ({ group: "اقلام بسته‌بندی", ...row })),
  ] : [];
  return <section>
    <div className="welcome-row compact"><div><p className="eyebrow">شناسنامه کامل ساخت تا خروج</p><h1>ردیابی یکپارچه Lot</h1><p className="muted">Lot محصول را جستجو کنید تا برنامه، تزریق، مونتاژ، QC، بسته‌بندی، موجودی نهایی و خروج از کارخانه یکجا نمایش داده شود.</p></div>{trace && <button type="button" className="secondary" onClick={exportExcel}>خروجی Excel</button>}</div>
    <form className="panel report-product-filter" onSubmit={search}><label>شماره Lot<input value={query} onChange={(event) => setQuery(event.target.value)} list="recent-lots" placeholder="Lot محصول یا بچ مونتاژ" required /><datalist id="recent-lots">{recentLots.map((row) => <option key={row.lot} value={row.lot} />)}</datalist></label><button className="primary" disabled={loading}>{loading ? "در حال ردیابی…" : "جستجوی Lot"}</button><small>آخرین Lotها: {recentLots.slice(0, 6).map((row) => row.lot).join("، ") || "هنوز Lot ثبت نشده است."}</small></form>
    {error && <div className="form-error">{error}</div>}
    {trace && <>
      <div className="report-kpis"><article className="panel"><span>محصول</span><strong>{trace.productName}</strong><small>{trace.relatedLots.length > 1 ? `Lotهای متصل: ${trace.relatedLots.join(" ← ")}` : `Lot: ${trace.requestedLot}`}</small></article><article className="panel"><span>بسته‌بندی‌شده</span><strong>{formatNumber(trace.totals.packed)}</strong><small>عدد ثبت‌شده برای Lot</small></article><article className="panel"><span>موجودی محصول نهایی</span><strong>{formatNumber(trace.totals.finishedStock)}</strong><small>موجودی فعلی همین Lot</small></article><article className="panel"><span>خارج‌شده از کارخانه</span><strong>{formatNumber(trace.totals.dispatched)}</strong><small>ارسال برای استریل</small></article></div>
      <article className="panel table-panel"><div className="panel-head"><div><h3>مسیر گردش Lot</h3><p>رویدادها بر اساس مرحله واقعی کارخانه مرتب شده‌اند.</p></div><span className="badge blue">{formatNumber(trace.events.length)} رویداد</span></div><div className="responsive-table"><table><thead><tr><th>مرحله</th><th>تاریخ</th><th>سند / شرح</th><th>تعداد</th><th>Lot</th><th>کاربر</th></tr></thead><tbody>{trace.events.length ? trace.events.map((event) => <tr key={event.id}><td><span className="status active">{event.stage}</span></td><td>{normalizeJalaliDate(event.date)}</td><td><b>{event.title}</b><small className="table-subline">{event.detail}</small></td><td>{formatNumber(event.quantity)} {event.unit}</td><td>{event.lot || "—"}</td><td>{event.user || "—"}</td></tr>) : <tr><td colSpan={6} className="empty-cell">برای این Lot رویداد متصلی پیدا نشد.</td></tr>}</tbody></table></div></article>
      <article className="panel table-panel"><div className="panel-head"><div><h3>مواد و قطعات مصرف‌شده</h3><p>ردیابی رو به عقب مواد تزریق، قطعات مونتاژ و اقلام بسته‌بندی.</p></div><span className="badge amber">{formatNumber(inputRows.length)} قلم</span></div><div className="responsive-table"><table><thead><tr><th>گروه</th><th>قلم</th><th>Lot ورودی</th><th>مقدار مصرف</th></tr></thead><tbody>{inputRows.length ? inputRows.map((row, index) => <tr key={`${row.group}-${row.itemName}-${row.lotNumber}-${index}`}><td>{row.group}</td><td><b>{row.itemName || "—"}</b></td><td>{row.lotNumber || "ثبت نشده"}</td><td>{row.quantity ? `${formatNumber(row.quantity)} ${row.unit}` : "—"}</td></tr>) : <tr><td colSpan={4} className="empty-cell">برای این Lot هنوز جزئیات مصرف متصل ثبت نشده است.</td></tr>}</tbody></table></div></article>
    </>}
  </section>;
}

function InventoryCountsView({ warehouses, onChanged }: { warehouses: Warehouse[]; onChanged: () => Promise<void> }) {
  const [counts, setCounts] = useState<InventoryCount[]>([]);
  const [lines, setLines] = useState<InventoryCountLine[]>([]);
  const [history, setHistory] = useState<InventoryCountHistory[]>([]);
  const [recordWarehouseIds, setRecordWarehouseIds] = useState<string[]>([]);
  const [approveWarehouseIds, setApproveWarehouseIds] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState<Record<string, { actualQty: string; notes: string }>>({});
  const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false); const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/inventory-counts", { cache: "no-store" });
      const data = await response.json() as { counts?: InventoryCount[]; lines?: InventoryCountLine[]; history?: InventoryCountHistory[]; permissions?: { recordWarehouseIds?: string[]; approveWarehouseIds?: string[] }; error?: string };
      if (!response.ok) throw new Error(data.error || "اطلاعات انبارگردانی دریافت نشد.");
      setCounts(data.counts || []); setLines(data.lines || []); setHistory(data.history || []);
      setRecordWarehouseIds(data.permissions?.recordWarehouseIds || []); setApproveWarehouseIds(data.permissions?.approveWarehouseIds || []);
      setSelectedId((current) => current && (data.counts || []).some((row) => row.id === current) ? current : data.counts?.[0]?.id || "");
    } catch (loadError) { setError(loadError instanceof Error ? loadError.message : "اطلاعات انبارگردانی دریافت نشد."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const selected = counts.find((row) => row.id === selectedId);
  const selectedLines = lines.filter((row) => row.countId === selectedId);
  const canRecord = Boolean(selected && recordWarehouseIds.includes(selected.warehouseId));
  const canApprove = Boolean(selected && approveWarehouseIds.includes(selected.warehouseId));
  const editable = Boolean(selected && canRecord && ["draft", "returned"].includes(selected.status));
  const showComparison = Boolean(selected && (canApprove || ["submitted", "approved"].includes(selected.status)));
  useEffect(() => {
    setDraft(Object.fromEntries(selectedLines.map((line) => [line.id, { actualQty: line.actualQty === null ? "" : String(line.actualQty), notes: line.notes || "" }])));
  }, [selectedId, lines]);
  const counted = selectedLines.filter((line) => draft[line.id]?.actualQty !== "").length;
  const varianceLines = selectedLines.filter((line) => line.actualQty !== null && Number(line.varianceQty) !== 0);
  const varianceIncrease = varianceLines.filter((line) => Number(line.varianceQty) > 0).reduce((sum, line) => sum + Number(line.varianceQty), 0);
  const varianceDecrease = varianceLines.filter((line) => Number(line.varianceQty) < 0).reduce((sum, line) => sum + Math.abs(Number(line.varianceQty)), 0);
  const statusLabel = (status: InventoryCount["status"]) => status === "draft" ? "پیش‌نویس شمارش" : status === "submitted" ? "در انتظار تأیید" : status === "returned" ? "برگشت برای اصلاح" : "تأیید و اعمال‌شده";
  const applyData = (data: { counts?: InventoryCount[]; lines?: InventoryCountLine[]; history?: InventoryCountHistory[]; permissions?: { recordWarehouseIds?: string[]; approveWarehouseIds?: string[] } }) => {
    setCounts(data.counts || []); setLines(data.lines || []); setHistory(data.history || []);
    if (data.permissions) { setRecordWarehouseIds(data.permissions.recordWarehouseIds || []); setApproveWarehouseIds(data.permissions.approveWarehouseIds || []); }
  };
  const createCount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setError(""); setMessage(""); const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/inventory-counts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create", warehouseId: form.get("warehouseId"), countDate: form.get("countDate"), notes: form.get("notes") }) });
      const data = await response.json() as { counts?: InventoryCount[]; lines?: InventoryCountLine[]; history?: InventoryCountHistory[]; permissions?: { recordWarehouseIds?: string[]; approveWarehouseIds?: string[] }; error?: string };
      if (!response.ok) throw new Error(data.error || "ایجاد انبارگردانی انجام نشد.");
      applyData(data); setSelectedId(data.counts?.[0]?.id || ""); setMessage("سند انبارگردانی ایجاد شد؛ شمارش واقعی ردیف‌ها را ثبت کنید.");
    } catch (createError) { setError(createError instanceof Error ? createError.message : "ایجاد انبارگردانی انجام نشد."); }
    finally { setSaving(false); }
  };
  const save = async (submit: boolean) => {
    if (!selected) return; setSaving(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/inventory-counts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: submit ? "submit" : "save", countId: selected.id, notes: selected.notes, rows: selectedLines.map((line) => ({ id: line.id, actualQty: draft[line.id]?.actualQty ?? "", notes: draft[line.id]?.notes ?? "" })) }) });
      const data = await response.json() as { counts?: InventoryCount[]; lines?: InventoryCountLine[]; history?: InventoryCountHistory[]; permissions?: { recordWarehouseIds?: string[]; approveWarehouseIds?: string[] }; error?: string };
      if (!response.ok) throw new Error(data.error || "ثبت شمارش انجام نشد."); applyData(data);
      setMessage(submit ? "شمارش برای تأیید نهایی ارسال شد." : "پیش‌نویس شمارش ذخیره شد."); await onChanged();
    } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "ثبت شمارش انجام نشد."); }
    finally { setSaving(false); }
  };
  const refreshBaseline = async () => {
    if (!selected || !window.confirm("موجودی سیستمِ مبنا با مانده فعلی انبار به‌روزرسانی شود؟ شمارش واقعی شما حذف نمی‌شود.")) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/inventory-counts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "refresh", countId: selected.id }) });
      const data = await response.json() as { counts?: InventoryCount[]; lines?: InventoryCountLine[]; history?: InventoryCountHistory[]; permissions?: { recordWarehouseIds?: string[]; approveWarehouseIds?: string[] }; error?: string };
      if (!response.ok) throw new Error(data.error || "به‌روزرسانی مبنا انجام نشد."); applyData(data); setMessage("موجودی مبنا با مانده فعلی سیستم به‌روزرسانی شد.");
    } catch (refreshError) { setError(refreshError instanceof Error ? refreshError.message : "به‌روزرسانی مبنا انجام نشد."); }
    finally { setSaving(false); }
  };
  const review = async (action: "approve" | "return") => {
    if (!selected) return; const comment = window.prompt(action === "approve" ? "توضیح تأیید مغایرت‌ها (اگر مغایرت وجود دارد الزامی است):" : "علت برگشت برای اصلاح:", "");
    if (comment === null || (action === "return" && !comment.trim())) return; if (action === "approve" && !window.confirm("پس از تأیید، موجودی واقعی جایگزین موجودی سیستم و اسناد اصلاحی ثبت می‌شود. ادامه می‌دهید؟")) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/inventory-counts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, countId: selected.id, comment }) });
      const data = await response.json() as { counts?: InventoryCount[]; lines?: InventoryCountLine[]; history?: InventoryCountHistory[]; permissions?: { recordWarehouseIds?: string[]; approveWarehouseIds?: string[] }; error?: string };
      if (!response.ok) throw new Error(data.error || "بررسی انبارگردانی انجام نشد."); applyData(data);
      setMessage(action === "approve" ? "انبارگردانی تأیید و مغایرت موجودی اعمال شد." : "سند برای اصلاح به شمارش‌کننده برگشت داده شد."); await onChanged();
    } catch (reviewError) { setError(reviewError instanceof Error ? reviewError.message : "بررسی انبارگردانی انجام نشد."); }
    finally { setSaving(false); }
  };
  const exportExcel = () => {
    if (!selected) return; const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(selectedLines.map((line) => ({ انبار: selected.warehouseName, سند: selected.countNo, تاریخ: selected.countDate, کالا: line.itemName, بارکد: line.barcode, Lot: line.lotNumber, واحد: line.unit, موجودی_سیستم: line.systemQty, شمارش_واقعی: line.actualQty, مغایرت: line.actualQty === null ? "" : line.varianceQty, توضیح: line.notes }))), "انبارگردانی");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(history.filter((row) => row.countId === selected.id).map((row) => ({ زمان: row.createdAt, عملیات: row.action, کاربر: row.createdByName, توضیح: row.detail }))), "تاریخچه");
    XLSX.writeFile(workbook, `BPA-Inventory-Count-${selected.countNo}.xlsx`);
  };
  const creatableWarehouses = warehouses.filter((warehouse) => Boolean(warehouse.isActive) && recordWarehouseIds.includes(warehouse.id));
  return <section className="inventory-count-page"><div className="welcome-row compact"><div><p className="eyebrow">شمارش فیزیکی، تأیید مغایرت و اصلاح کنترل‌شده</p><h1>انبارگردانی</h1><p className="muted">موجودی سیستم هنگام ایجاد سند ثابت می‌شود؛ انباردار مقدار واقعی را ثبت می‌کند و اصلاح موجودی فقط پس از تأیید مجاز انجام می‌شود.</p></div><div className="row-actions no-print"><button className="secondary" onClick={exportExcel} disabled={!selected}>خروجی Excel</button><button className="secondary" onClick={() => window.print()} disabled={!selected}>چاپ / ذخیره PDF</button></div></div>
    {creatableWarehouses.length > 0 && <form className="panel inventory-count-create no-print" onSubmit={createCount}><div className="panel-head"><div><h3>ایجاد شمارش جدید</h3><p>برای هر انبار فقط یک سند باز می‌تواند وجود داشته باشد.</p></div></div><div className="fields three"><label>انبار<select name="warehouseId" required><option value="">انتخاب انبار</option>{creatableWarehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select></label><JalaliDatePicker label="تاریخ شمارش" name="countDate" defaultValue={toJalaliString(new Date())} /><label>توضیح دوره<input name="notes" placeholder="مثلاً انبارگردانی پایان مرداد" /></label></div><div className="form-actions"><button className="primary" disabled={saving}>ایجاد فرم از موجودی فعلی</button></div></form>}
    <article className="panel inventory-count-selector"><label>سند انبارگردانی<select value={selectedId} onChange={(event) => setSelectedId(event.target.value)}><option value="">انتخاب سند</option>{counts.map((row) => <option key={row.id} value={row.id}>{row.countNo} · {row.warehouseName} · {statusLabel(row.status)}</option>)}</select></label>{selected && <div><span>وضعیت</span><b className={`status ${selected.status === "approved" ? "done" : selected.status === "returned" ? "danger" : "active"}`}>{statusLabel(selected.status)}</b></div>}</article>
    {loading && <div className="panel">در حال دریافت فرم‌های انبارگردانی…</div>}
    {selected && <><div className="report-kpis"><article className="panel"><span>ردیف‌های فرم</span><strong>{formatNumber(selectedLines.length)}</strong><small>{selected.warehouseName}</small></article><article className="panel"><span>شمارش‌شده</span><strong>{formatNumber(counted)}</strong><small>از {formatNumber(selectedLines.length)} ردیف</small></article><article className="panel"><span>مغایرت افزایشی</span><strong className="green-text">{showComparison ? formatNumber(varianceIncrease) : "—"}</strong><small>پس از ارسال قابل مشاهده است</small></article><article className="panel"><span>مغایرت کاهشی</span><strong className="red-text">{showComparison ? formatNumber(varianceDecrease) : "—"}</strong><small>پس از ارسال قابل مشاهده است</small></article></div>
      {selected.status === "returned" && <div className="form-error">علت برگشت: {selected.approvalComment}</div>}
      <article className="panel table-panel"><div className="panel-head"><div><h3>{selected.countNo} · {selected.warehouseName}</h3><p>{selected.countDate} · ایجادکننده: {selected.createdByName} · برای موجودی صفر نیز عدد ۰ وارد کنید.</p></div><span className={`badge ${selected.status === "approved" ? "green" : selected.status === "returned" ? "red" : "blue"}`}>{statusLabel(selected.status)}</span></div><div className="responsive-table"><table><thead><tr><th>کالا / کد</th><th>Lot</th><th>واحد</th><th>موجودی سیستم</th><th>شمارش واقعی</th><th>مغایرت</th><th>توضیح ردیف</th></tr></thead><tbody>{selectedLines.map((line) => { const actual = draft[line.id]?.actualQty ?? ""; const liveVariance = actual === "" ? null : Number(actual) - Number(line.systemQty); return <tr key={line.id}><td><b>{line.itemName}</b><small className="table-subline">{line.barcode || "بدون کد"}</small></td><td>{line.lotNumber || "—"}</td><td>{line.unit}</td><td>{showComparison ? formatNumber(line.systemQty) : <span className="muted">پس از ارسال</span>}</td><td>{editable ? <input className="count-input" type="number" min="0" step="any" value={actual} onChange={(event) => setDraft((current) => ({ ...current, [line.id]: { actualQty: event.target.value, notes: current[line.id]?.notes || "" } }))} aria-label={`موجودی واقعی ${line.itemName}`} /> : line.actualQty === null ? "ثبت نشده" : formatNumber(line.actualQty)}</td><td className={Number(liveVariance ?? line.varianceQty) < 0 ? "red-text" : Number(liveVariance ?? line.varianceQty) > 0 ? "green-text" : ""}>{showComparison && (line.actualQty !== null || liveVariance !== null) ? formatNumber(liveVariance ?? line.varianceQty) : "—"}</td><td>{editable ? <input value={draft[line.id]?.notes || ""} onChange={(event) => setDraft((current) => ({ ...current, [line.id]: { actualQty: current[line.id]?.actualQty || "", notes: event.target.value } }))} placeholder="اختیاری" /> : line.notes || "—"}</td></tr>; })}</tbody></table></div>
        {editable && <div className="inventory-count-actions no-print"><button className="secondary" onClick={() => void refreshBaseline()} disabled={saving}>به‌روزرسانی مبنا</button><button className="secondary" onClick={() => void save(false)} disabled={saving}>ذخیره پیش‌نویس</button><button className="primary" onClick={() => void save(true)} disabled={saving || counted !== selectedLines.length}>ارسال برای تأیید ({formatNumber(counted)}/{formatNumber(selectedLines.length)})</button></div>}
        {selected.status === "submitted" && canApprove && <div className="inventory-count-actions no-print"><button className="row-delete" onClick={() => void review("return")} disabled={saving}>برگشت برای اصلاح</button><button className="primary" onClick={() => void review("approve")} disabled={saving}>تأیید و اعمال مغایرت</button></div>}
      </article>
      <article className="panel table-panel warehouse-history"><div className="panel-head"><div><h3>تاریخچه غیرقابل حذف</h3><p>ایجاد، ذخیره، ارسال، برگشت و تأیید با نام کاربر و زمان ثبت می‌شود.</p></div></div><div className="responsive-table"><table><thead><tr><th>زمان</th><th>عملیات</th><th>کاربر</th><th>توضیح</th></tr></thead><tbody>{history.filter((row) => row.countId === selected.id).map((row) => <tr key={row.id}><td>{normalizeJalaliDate(row.createdAt)}</td><td>{row.action}</td><td>{row.createdByName}</td><td>{row.detail}</td></tr>)}</tbody></table></div></article>
    </>}{(error || message) && <div className={error ? "form-error" : "profile-success"}>{error || message}</div>}
  </section>;
}

function ConsumptionVarianceView() {
  const [orders, setOrders] = useState<ConsumptionVarianceOrder[]>([]); const [selectedId, setSelectedId] = useState("");
  const [report, setReport] = useState<ConsumptionVarianceReport | null>(null); const [stage, setStage] = useState<"all" | "assembly" | "packaging">("all");
  const [statusFilter, setStatusFilter] = useState("all"); const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false); const [error, setError] = useState("");
  const load = useCallback(async (orderId = "") => {
    setLoading(true); setError("");
    try {
      const response = await fetch(`/api/consumption-variance${orderId ? `?orderId=${encodeURIComponent(orderId)}` : ""}`, { cache: "no-store" });
      const data = await response.json() as { orders?: ConsumptionVarianceOrder[]; selectedId?: string; report?: ConsumptionVarianceReport | null; error?: string };
      if (!response.ok) throw new Error(data.error || "گزارش انحراف مصرف دریافت نشد.");
      setOrders(data.orders || []); setSelectedId(data.selectedId || ""); setReport(data.report || null);
    } catch (loadError) { setError(loadError instanceof Error ? loadError.message : "گزارش انحراف مصرف دریافت نشد."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const statusLabel: Record<ConsumptionVarianceRow["status"], string> = { balanced: "مطابق استاندارد", over: "اضافه‌مصرف", under: "کمتر از استاندارد", missing_actual: "مصرف ثبت نشده", unconfigured: "استاندارد ناقص", no_basis: "هنوز خروجی ندارد" };
  const stageLabel = (value: ConsumptionVarianceRow["stage"]) => value === "assembly" ? "مونتاژ" : "بسته‌بندی";
  const visibleRows = (report?.rows || []).filter((row) => (stage === "all" || row.stage === stage) && (statusFilter === "all" || row.status === statusFilter) && (!query.trim() || `${row.itemName} ${row.itemCode} ${row.section}`.toLocaleLowerCase("fa-IR").includes(query.trim().toLocaleLowerCase("fa-IR"))));
  const exportExcel = () => {
    if (!report) return; const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(report.rows.map((row) => ({ دستور: report.order.orderCode, محصول: report.order.productName, BOM: report.order.bomRevisionNo, مرحله: stageLabel(row.stage), گروه: row.section, قلم: row.itemName, کد: row.itemCode, مصرف_هر_محصول_BOM: row.perUnitQty, مبنای_تولید: row.basisQty, مصرف_استاندارد: row.standardQty, مصرف_واقعی: row.actualQty, مغایرت: row.varianceQty, درصد_انحراف: row.variancePercent === null ? "" : row.variancePercent, واحد: row.unit, وضعیت: statusLabel[row.status] }))), "انحراف مصرف");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(report.excludedRows.map((row) => ({ گروه: row.section, قلم: row.itemName, مقدار_BOM: row.quantity, واحد: row.unit, علت_عدم_محاسبه: row.reason }))), "موارد خارج گزارش");
    XLSX.writeFile(workbook, `BPA-BOM-Variance-${report.order.orderCode}.xlsx`);
  };
  return <section className="consumption-variance-page"><div className="welcome-row compact"><div><p className="eyebrow">مصرف استاندارد BOM در برابر مصرف ثبت‌شده</p><h1>انحراف مصرف دستور تولید</h1><p className="muted">استاندارد مونتاژ بر مبنای محصول سالم و تعمیری و استاندارد بسته‌بندی بر مبنای تعداد بسته‌بندی‌شده محاسبه می‌شود؛ مصرف مربوط به ضایعات به‌صورت اضافه‌مصرف دیده خواهد شد.</p></div><div className="row-actions no-print"><button className="secondary" onClick={exportExcel} disabled={!report}>خروجی Excel</button><button className="secondary" onClick={() => window.print()} disabled={!report}>چاپ / ذخیره PDF</button></div></div>
    <article className="panel variance-filter"><label>دستور تولید<select value={selectedId} onChange={(event) => { setSelectedId(event.target.value); void load(event.target.value); }}><option value="">انتخاب دستور تولید</option>{orders.map((order) => <option key={order.id} value={order.id}>{order.orderCode} · {order.productName} · BOM {order.bomRevisionNo} · {order.workDate}</option>)}</select></label><label>مرحله<select value={stage} onChange={(event) => setStage(event.target.value as typeof stage)}><option value="all">همه مراحل</option><option value="assembly">مونتاژ</option><option value="packaging">بسته‌بندی</option></select></label><label>وضعیت<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">همه وضعیت‌ها</option><option value="over">اضافه‌مصرف</option><option value="under">کمتر از استاندارد</option><option value="missing_actual">مصرف ثبت نشده</option><option value="balanced">مطابق</option><option value="unconfigured">استاندارد ناقص</option><option value="no_basis">بدون خروجی</option></select></label><label>جستجوی قلم<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="نام یا کد قطعه" /></label></article>
    {loading && <div className="panel">در حال محاسبه مصرف استاندارد و واقعی…</div>}{error && <div className="form-error">{error}</div>}
    {report && <><article className="panel variance-order"><div><span>دستور / محصول</span><b>{report.order.orderCode} · {report.order.productName}</b><small>{report.order.planMonth || "—"} · مسئول: {report.order.responsibleName} · BOM {report.order.bomRevisionNo}</small></div><div><span>روش محاسبه</span><b>واقعی منهای استاندارد</b><small>عدد مثبت = اضافه‌مصرف · عدد منفی = کمتر از استاندارد</small></div></article>
      <div className="report-kpis"><article className="panel"><span>هدف دستور</span><strong>{formatNumber(report.summary.target)}</strong><small>پردازش‌شده: {formatNumber(report.summary.processed)}</small></article><article className="panel"><span>خروجی قابل قبول</span><strong>{formatNumber(report.summary.accepted)}</strong><small>ضایعات تولید: {formatNumber(report.summary.productionScrap)}</small></article><article className="panel"><span>بسته‌بندی‌شده</span><strong>{formatNumber(report.summary.packed)}</strong><small>ضایعات بسته‌بندی: {formatNumber(report.summary.packagingScrap)}</small></article><article className="panel"><span>اقلام دارای انحراف</span><strong className={report.summary.over || report.summary.under ? "red-text" : "green-text"}>{formatNumber(report.summary.over + report.summary.under)}</strong><small>{formatNumber(report.summary.over)} اضافه · {formatNumber(report.summary.under)} کسری</small></article></div>
      <article className="panel table-panel"><div className="panel-head"><div><h3>ریز انحراف مواد و قطعات</h3><p>مقادیر مستقیماً از BOM انتخاب‌شده همان دستور و مصرف‌های متصل به آن خوانده می‌شوند.</p></div><span className={`badge ${report.summary.over || report.summary.under ? "amber" : "green"}`}>{formatNumber(visibleRows.length)} ردیف</span></div><div className="responsive-table"><table><thead><tr><th>مرحله / گروه</th><th>قلم BOM</th><th>استاندارد هر محصول</th><th>مبنای محاسبه</th><th>مصرف استاندارد</th><th>مصرف واقعی</th><th>مغایرت</th><th>درصد</th><th>وضعیت</th></tr></thead><tbody>{visibleRows.length ? visibleRows.map((row) => <tr key={row.bomLineId}><td><b>{stageLabel(row.stage)}</b><small className="table-subline">{row.section || "—"}</small></td><td><b>{row.itemName}</b><small className="table-subline">{row.itemCode || "بدون کد"}{row.actualItemName && row.actualItemName !== row.itemName ? ` · ثبت‌شده: ${row.actualItemName}` : ""}</small></td><td>{row.perUnitQty ? `${formatNumber(row.perUnitQty)} ${row.unit}` : row.bomQuantity || "تعریف نشده"}</td><td>{formatNumber(row.basisQty)} عدد</td><td>{row.status === "unconfigured" || row.status === "no_basis" ? "—" : `${formatNumber(row.standardQty)} ${row.unit}`}</td><td>{formatNumber(row.actualQty)} {row.unit}</td><td className={row.varianceQty > 0 ? "red-text" : row.varianceQty < 0 ? "green-text" : ""}>{row.status === "no_basis" ? "—" : formatNumber(row.varianceQty)}</td><td>{row.variancePercent === null ? "—" : `${row.variancePercent.toLocaleString("fa-IR")}٪`}</td><td><span className={`status ${row.status === "balanced" ? "done" : row.status === "over" || row.status === "missing_actual" ? "danger" : "pending"}`}>{statusLabel[row.status]}</span></td></tr>) : <tr><td colSpan={9} className="empty-cell">ردیفی با فیلتر انتخاب‌شده وجود ندارد.</td></tr>}</tbody></table></div></article>
      {(report.summary.unconfigured > 0 || report.summary.noBasis > 0) && <div className="form-hint">{report.summary.unconfigured > 0 ? `${formatNumber(report.summary.unconfigured)} ردیف BOM مقدار عددی استاندارد ندارد. ` : ""}{report.summary.noBasis > 0 ? `${formatNumber(report.summary.noBasis)} ردیف هنوز خروجی تولید یا بسته‌بندی برای محاسبه ندارد.` : ""}</div>}
      {report.excludedRows.length > 0 && <details className="panel variance-excluded"><summary>مواد تزریق و اقلام خارج از محاسبه این دستور ({formatNumber(report.excludedRows.length)} ردیف)</summary><p>برنامه تزریق مستقل از دستور مونتاژ ثبت می‌شود؛ تا وقتی استاندارد وزن ماده برای هر قطعه و اتصال آن به برنامه تزریق کامل نشود، این ردیف‌ها عمداً وارد مقایسه نمی‌شوند.</p><ul>{report.excludedRows.map((row, index) => <li key={`${row.itemName}-${index}`}><b>{row.itemName}</b><span>{row.quantity} {row.unit} · {row.section || "بدون گروه"}</span></li>)}</ul></details>}
    </>}
  </section>;
}

function MonthlyClosingView({ onChanged }: { onChanged: () => Promise<void> }) {
  const [months, setMonths] = useState<string[]>([]); const [selectedMonth, setSelectedMonth] = useState("");
  const [report, setReport] = useState<MonthlyReport | null>(null); const [closings, setClosings] = useState<MonthlyClosing[]>([]);
  const [history, setHistory] = useState<MonthlyClosingHistory[]>([]); const [canClose, setCanClose] = useState(false);
  const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [loading, setLoading] = useState(false); const [saving, setSaving] = useState(false);
  const load = useCallback(async (month = "") => { setLoading(true); setError(""); try { const response = await fetch(`/api/monthly-closing${month ? `?month=${encodeURIComponent(month)}` : ""}`, { cache: "no-store" }); const data = await response.json() as { months?: string[]; selectedMonth?: string; report?: MonthlyReport; closings?: MonthlyClosing[]; history?: MonthlyClosingHistory[]; permissions?: { canClose: boolean }; error?: string }; if (!response.ok) throw new Error(data.error || "گزارش ماهانه دریافت نشد."); setMonths(data.months || []); setSelectedMonth(data.selectedMonth || ""); setReport(data.report || null); setClosings(data.closings || []); setHistory(data.history || []); setCanClose(Boolean(data.permissions?.canClose)); } catch (loadError) { setError(loadError instanceof Error ? loadError.message : "گزارش ماهانه دریافت نشد."); } finally { setLoading(false); } }, []);
  useEffect(() => { void load(); }, [load]);
  const currentClosing = closings.find((row) => row.planMonth === selectedMonth);
  const submitClose = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); if (!report) return; setSaving(true); setError(""); setMessage(""); const form = new FormData(event.currentTarget); try { const response = await fetch("/api/monthly-closing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "close", planMonth: selectedMonth, varianceNotes: form.get("varianceNotes"), notes: form.get("notes") }) }); const data = await response.json() as { months?: string[]; selectedMonth?: string; report?: MonthlyReport; closings?: MonthlyClosing[]; history?: MonthlyClosingHistory[]; permissions?: { canClose: boolean }; error?: string }; if (!response.ok) throw new Error(data.error || "ماه بسته نشد."); setReport(data.report || null); setClosings(data.closings || []); setHistory(data.history || []); setMessage("ماه با تصویر ثابت گزارش و تاریخچه مدیریتی بسته شد."); await onChanged(); } catch (closeError) { setError(closeError instanceof Error ? closeError.message : "ماه بسته نشد."); } finally { setSaving(false); } };
  const reopen = async () => { const reason = window.prompt(`علت بازگشایی ماه ${selectedMonth}:`, ""); if (!reason) return; setError(""); const response = await fetch("/api/monthly-closing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "reopen", planMonth: selectedMonth, reason }) }); const data = await response.json() as { report?: MonthlyReport; closings?: MonthlyClosing[]; history?: MonthlyClosingHistory[]; error?: string }; if (!response.ok) { setError(data.error || "ماه بازگشایی نشد."); return; } setReport(data.report || null); setClosings(data.closings || []); setHistory(data.history || []); setMessage("ماه با ثبت علت بازگشایی شد."); await onChanged(); };
  const exportMonth = () => { if (!report) return; const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(report.rows.map((row) => ({ محصول: row.productName, برنامه: row.target, تولید: row.production, تزریق_سالم: row.injectionAccepted, بسته_بندی: row.packed, محصول_نهایی: row.finalReceived, ضایعات: row.productionScrap + row.injectionScrap + row.packagingScrap, مانده: row.remaining, تحقق: `${row.achievement}%` }))), "تولید"); XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(report.materials.map((row) => ({ محصول: row.productName, مرحله: row.source, قلم: row.itemName, مقدار: row.quantity, واحد: row.unit }))), "مصرف مواد"); XLSX.writeFile(workbook, `BPA-Month-${selectedMonth.replaceAll("/", "-")}.xlsx`); };
  const varianceExists = Boolean(report?.rows.some((row) => row.remaining > 0 || row.packed !== row.production || row.finalReceived !== row.packed));
  return <section className="monthly-close-page"><div className="welcome-row compact"><div><p className="eyebrow">تصویر نهایی تولید، QC، انبار و خرید</p><h1>بستن ماه و مغایرت‌گیری</h1><p className="muted">هر ماه پس از رفع کارهای باز با یک Snapshot غیرقابل تغییر بسته می‌شود؛ بازگشایی فقط با ثبت علت امکان دارد.</p></div><div className="row-actions no-print"><button className="secondary" onClick={exportMonth} disabled={!report}>خروجی Excel</button><button className="secondary" onClick={() => window.print()}>چاپ / ذخیره PDF</button></div></div>
    <article className="panel monthly-filter"><label>ماه گزارش<select value={selectedMonth} onChange={(event) => { setSelectedMonth(event.target.value); void load(event.target.value); }}><option value="">انتخاب ماه</option>{months.map((month) => <option key={month}>{month}</option>)}</select></label><div><span>وضعیت</span><b className={`status ${currentClosing?.status === "closed" ? "done" : "active"}`}>{currentClosing?.status === "closed" ? `بسته‌شده · ${currentClosing.closeNo}` : currentClosing?.status === "reopened" ? "بازگشایی‌شده" : "باز"}</b></div></article>
    {loading && <div className="panel">در حال محاسبه گزارش…</div>}{report && <><div className="report-kpis"><article className="panel"><span>برنامه</span><strong>{formatNumber(report.totals.target || 0)}</strong><small>{formatNumber(report.rows.length)} محصول</small></article><article className="panel"><span>تولید قابل قبول</span><strong>{formatNumber(report.totals.production || 0)}</strong><small>بسته‌بندی: {formatNumber(report.totals.packed || 0)}</small></article><article className="panel"><span>محصول نهایی</span><strong>{formatNumber(report.totals.finalReceived || 0)}</strong><small>دریافت‌شده در انبار</small></article><article className="panel"><span>کل ضایعات</span><strong>{formatNumber(report.totals.scrap || 0)}</strong><small>تزریق، مونتاژ و بسته‌بندی</small></article></div>
      <div className="monthly-blockers"><article className={`panel ${report.blockers.pendingQc ? "blocked" : "clear"}`}><b>{formatNumber(report.blockers.pendingQc)}</b><span>بچ QC باز</span></article><article className={`panel ${report.blockers.openNcr ? "blocked" : "clear"}`}><b>{formatNumber(report.blockers.openNcr)}</b><span>NCR باز</span></article><article className={`panel ${report.blockers.openCleanroom ? "blocked" : "clear"}`}><b>{formatNumber(report.blockers.openCleanroom)}</b><span>درخواست کلین‌روم باز</span></article><article className="panel warning"><b>{formatNumber(report.warnings.lowStock)}</b><span>هشدار حداقل موجودی</span></article><article className="panel warning"><b>{formatNumber(report.warnings.openPurchases)}</b><span>خرید باز</span></article></div>
      <article className="panel table-panel"><div className="panel-head"><div><h3>تطبیق برنامه تا محصول نهایی</h3><p>اختلاف هر ایستگاه جداگانه دیده می‌شود.</p></div><span className={`badge ${report.readyToClose ? "green" : "amber"}`}>{report.readyToClose ? "قابل بستن" : "دارای کار باز"}</span></div><div className="responsive-table"><table><thead><tr><th>محصول</th><th>برنامه</th><th>تولید</th><th>تزریق سالم / ضایعات</th><th>بسته‌بندی / ضایعات</th><th>محصول نهایی</th><th>مانده</th><th>تحقق</th></tr></thead><tbody>{report.rows.map((row) => <tr key={row.productName}><td><b>{row.productName}</b></td><td>{formatNumber(row.target)}</td><td>{formatNumber(row.production)}<small className="table-subline">ضایعات {formatNumber(row.productionScrap)}</small></td><td>{formatNumber(row.injectionAccepted)} / <span className="red-text">{formatNumber(row.injectionScrap)}</span></td><td>{formatNumber(row.packed)} / <span className="red-text">{formatNumber(row.packagingScrap)}</span></td><td>{formatNumber(row.finalReceived)}</td><td className={row.remaining ? "red-text" : "green-text"}>{formatNumber(row.remaining)}</td><td>{row.achievement.toLocaleString("fa-IR")}٪</td></tr>)}</tbody></table></div></article>
      <article className="panel table-panel warehouse-history"><div className="panel-head"><div><h3>مصرف ثبت‌شده مواد و قطعات</h3><p>مصرف تزریق، قطعات مونتاژ و اقلام بسته‌بندی متصل به همین برنامه‌های ماه.</p></div></div><div className="responsive-table"><table><thead><tr><th>محصول</th><th>مرحله</th><th>قلم</th><th>مقدار</th><th>واحد</th></tr></thead><tbody>{report.materials.length ? report.materials.map((row, index) => <tr key={`${row.productName}-${row.source}-${row.itemName}-${index}`}><td>{row.productName}</td><td>{row.source}</td><td><b>{row.itemName}</b></td><td>{formatNumber(row.quantity)}</td><td>{row.unit}</td></tr>) : <tr><td colSpan={5} className="empty-cell">مصرف متصل به این ماه ثبت نشده است.</td></tr>}</tbody></table></div></article>
      {canClose && currentClosing?.status === "closed" ? <article className="panel monthly-close-action"><div><h3>ماه بسته است</h3><p>{currentClosing.closedByName} · {normalizeJalaliDate(currentClosing.closedAt)}{currentClosing.varianceNotes ? ` · ${currentClosing.varianceNotes}` : ""}</p></div><button className="row-delete no-print" onClick={() => void reopen()}>بازگشایی با ثبت علت</button></article> : canClose && <form className="panel monthly-close-form no-print" onSubmit={submitClose}><div className="panel-head"><div><h3>تأیید بستن ماه</h3><p>{report.readyToClose ? "کارهای کنترلی باز وجود ندارد." : "ابتدا بچ‌های QC، NCR و درخواست‌های کلین‌روم را ببندید."}</p></div></div><div className="fields two"><label>توضیح مغایرت‌ها<textarea name="varianceNotes" required={varianceExists} placeholder={varianceExists ? "علت اختلاف برنامه، تولید، بسته‌بندی یا محصول نهایی الزامی است" : "اختیاری"} /></label><label>یادداشت مدیریت<textarea name="notes" placeholder="جمع‌بندی ماه" /></label></div><div className="form-actions"><button className="primary" disabled={saving || !report.readyToClose}>{saving ? "در حال بستن…" : "بستن قطعی ماه"}</button></div></form>}
    </>}{(error || message) && <div className={error ? "form-error" : "profile-success"}>{error || message}</div>}
    {currentClosing && <article className="panel table-panel warehouse-history"><div className="panel-head"><div><h3>تاریخچه بستن و بازگشایی</h3><p>نام کاربر، زمان و علت حذف نمی‌شود.</p></div></div><div className="responsive-table"><table><thead><tr><th>زمان</th><th>عملیات</th><th>کاربر</th><th>توضیح</th></tr></thead><tbody>{history.filter((row) => row.closingId === currentClosing.id).map((row) => <tr key={row.id}><td>{normalizeJalaliDate(row.createdAt)}</td><td>{row.action === "closed" ? "بستن ماه" : "بازگشایی"}</td><td>{row.createdByName}</td><td>{row.detail}</td></tr>)}</tbody></table></div></article>}
  </section>;
}

function ReportsView({ records, plans, workflowRecords, items, movements, purchaseRequests, corrections, currentUser, onPlansChanged }: { records: ModuleRecord[]; plans: ProductionPlanRecord[]; workflowRecords: WorkflowRecord[]; items: InventoryItem[]; movements: InventoryMovement[]; purchaseRequests: PurchaseRequest[]; corrections: FormCorrection[]; currentUser: FactoryUser; onPlansChanged: () => Promise<void> }) {
  const [reportProduct, setReportProduct] = useState("");
  const reportProducts = Array.from(new Set([...plans.map((plan) => plan.productName), ...records.map((record) => record.productName), ...workflowRecords.map((record) => record.productName)].filter(Boolean))).sort((a, b) => a.localeCompare(b, "fa"));
  const productPlans = reportProduct ? plans.filter((plan) => plan.productName === reportProduct) : plans;
  const productRecords = reportProduct ? records.filter((record) => record.productName === reportProduct) : records;
  const productWorkflowRecords = reportProduct ? workflowRecords.filter((record) => record.productName === reportProduct) : workflowRecords;
  const latestPlan = productPlans[0];
  const totals = productRecords.reduce((sum, record) => ({ total: sum.total + record.totalCount, healthy: sum.healthy + record.healthyCount, repaired: sum.repaired + record.repairedCount, scrap: sum.scrap + record.scrapCount, minutes: sum.minutes + record.actualMinutes }), { total: 0, healthy: 0, repaired: 0, scrap: 0, minutes: 0 });
  const target = productPlans.reduce((sum, plan) => sum + Number(plan.targetCount), 0);
  const accepted = totals.healthy + totals.repaired;
  const yieldRate = totals.total ? Math.round((accepted / totals.total) * 1000) / 10 : 0;
  const percent = (value: number) => `${target ? Math.min(100, Math.round((value / target) * 100)) : 0}%`;
  const grouped = Array.from(productRecords.reduce((map, record) => {
    const current = map.get(record.moduleName) || { healthy: 0, minutes: 0, scrap: 0 };
    current.healthy += record.healthyCount + record.repairedCount;
    current.minutes += record.actualMinutes;
    current.scrap += record.scrapCount;
    map.set(record.moduleName, current);
    return map;
  }, new Map<string, { healthy: number; minutes: number; scrap: number }>()).entries());
  const injection = productWorkflowRecords.filter((record) => record.formType === "injection");
  const injectionTotals = injection.reduce((sum, record) => ({ accepted: sum.accepted + record.acceptedCount, scrap: sum.scrap + record.scrapCount }), { accepted: 0, scrap: 0 });
  const qcRecords = productWorkflowRecords.filter((record) => record.formType === "qc");
  const qcTotals = qcRecords.reduce((sum, record) => ({ accepted: sum.accepted + record.acceptedCount, rejected: sum.rejected + record.rejectedCount }), { accepted: 0, rejected: 0 });
  const activeStock = items.filter((item) => Number(item.currentQty) > 0).length;
  const lowStock = items.filter((item) => Number(item.minQty) > 0 && Number(item.currentQty) <= Number(item.minQty)).length;
  const openPurchases = purchaseRequests.filter((request) => !["received", "rejected"].includes(request.status)).length;
  const planClosures = plans.map((plan) => {
    const planRecords = workflowRecords.filter((record) => record.planId === plan.id);
    const production = planRecords.filter((record) => record.formType === "production").reduce((sum, record) => sum + record.acceptedCount + record.repairedCount, 0);
    const injection = planRecords.filter((record) => record.formType === "injection").reduce((sum, record) => sum + record.acceptedCount, 0);
    const qc = planRecords.filter((record) => record.formType === "qc").reduce((sum, record) => ({ accepted: sum.accepted + record.acceptedCount, rejected: sum.rejected + record.rejectedCount }), { accepted: 0, rejected: 0 });
    return { plan, production, injection, qc, remaining: Math.max(0, Number(plan.targetCount) - production), percent: Number(plan.targetCount) ? Math.min(100, Math.round((production / Number(plan.targetCount)) * 100)) : 0 };
  });
  const closePlan = async (plan: ProductionPlanRecord) => {
    if (!window.confirm(`برنامه «${plan.planCode}» بسته شود؟ پس از بستن، در محاسبه کسری مواد برنامه فعال لحاظ نمی‌شود.`)) return;
    const response = await fetch("/api/production-plans", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "close", planId: plan.id }) });
    if (!response.ok) { window.alert("بستن برنامه انجام نشد."); return; }
    await onPlansChanged();
  };

  const exportReport = () => {
    const rows: (string | number)[][] = [
      ["گزارش تولید BPA", ""],
      ["تاریخ گزارش شمسی", toJalaliString(new Date())],
      ["محصول", reportProduct || "همه محصولات"],
      ["برنامه تولید", target],
      ["تولید ناخالص ماژول‌ها", totals.total],
      ["خروجی قابل قبول", accepted],
      ["ضایعات", totals.scrap],
      ["نفر-ساعت ثبت‌شده", (totals.minutes / 60).toFixed(1)],
      ["خروجی سالم تزریق", injectionTotals.accepted],
      ["قبول QC", qcTotals.accepted],
      ["رد QC", qcTotals.rejected],
      ["اقلام موجود انبار", activeStock],
      ["درخواست خرید باز", openPurchases],
      [],
      ["ماژول", "خروجی قابل قبول", "نفر-ساعت واقعی", "ضایعات"],
      ...grouped.map(([name, item]) => [name, item.healthy, (item.minutes / 60).toFixed(1), item.scrap]),
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "گزارش مدیریتی");
    XLSX.writeFile(workbook, `BPA-production-report-${toJalaliString(new Date()).replaceAll("/", "-")}.xlsx`);
  };

  return <section><div className="welcome-row compact"><div><p className="eyebrow">گزارش مدیریتی · داده ثبت‌شده</p><h1>عملکرد و گردش BPA</h1><p className="muted">این صفحه فقط از فرم‌های ثبت‌شده تغذیه می‌شود: برنامه، ماژول، تزریق، QC، انبار و خرید.</p></div><button className="secondary" onClick={exportReport}>خروجی Excel</button></div><div className="panel report-product-filter"><label>محصول گزارش<select value={reportProduct} onChange={(event) => setReportProduct(event.target.value)}><option value="">همه محصولات</option>{reportProducts.map((product) => <option key={product} value={product}>{product}</option>)}</select></label><small>با انتخاب محصول، شاخص‌ها و خروجی Excel فقط بر اساس همان محصول محاسبه می‌شوند.</small></div><div className="report-kpis"><article className="panel"><span>خروجی سالم تزریق</span><strong>{formatNumber(injectionTotals.accepted)}</strong><small>ضایعات تزریق: {formatNumber(injectionTotals.scrap)}</small></article><article className="panel"><span>کنترل کیفیت</span><strong>{formatNumber(qcTotals.accepted)}</strong><small>رد QC: {formatNumber(qcTotals.rejected)}</small></article><article className="panel"><span>موجودی فعال</span><strong>{formatNumber(activeStock)}</strong><small>{lowStock ? `${formatNumber(lowStock)} قلم در حد حداقل` : "بدون هشدار حداقل موجودی"}</small></article><article className="panel"><span>خریدهای باز</span><strong>{formatNumber(openPurchases)}</strong><small>{formatNumber(movements.length)} گردش انبار ثبت‌شده</small></article></div><article className="panel table-panel"><div className="panel-head"><div><h3>بستن ماه و مقایسه هر برنامه</h3><p>پس از کنترل تولید، QC و کسری مواد، مدیر تولید می‌تواند برنامه را ببندد.</p></div></div><div className="responsive-table"><table><thead><tr><th>برنامه / محصول</th><th>هدف</th><th>تولید ثبت‌شده</th><th>تزریق سالم</th><th>QC قبول / رد</th><th>مانده</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>{planClosures.length ? planClosures.map(({ plan, production, injection, qc, remaining, percent }) => <tr key={plan.id}><td><b>{plan.productName}</b><small className="table-subline">{plan.planCode} · {plan.planMonth}</small></td><td>{formatNumber(plan.targetCount)}</td><td>{formatNumber(production)} <small>{formatNumber(percent)}٪</small></td><td>{formatNumber(injection)}</td><td>{formatNumber(qc.accepted)} / <span className="red-text">{formatNumber(qc.rejected)}</span></td><td className={remaining ? "red-text" : "green-text"}>{remaining ? formatNumber(remaining) : "تکمیل"}</td><td><span className={`status ${plan.status === "closed" ? "done" : "active"}`}>{plan.status === "closed" ? "بسته‌شده" : "فعال"}</span></td><td>{currentUser.roleTitle.includes("مدیر تولید") && plan.status === "active" ? <button type="button" className="row-edit" onClick={() => void closePlan(plan)}>بستن ماه</button> : "—"}</td></tr>) : <tr><td colSpan={8} className="empty-cell">هنوز برنامه‌ای ثبت نشده است.</td></tr>}</tbody></table></div></article><div className="report-grid"><article className="panel report-main"><div className="panel-head"><div><h3>برنامه در مقابل عملکرد ثبت‌شده</h3><p>{latestPlan?.planMonth || "بدون برنامه فعال"}</p></div><span className="badge blue">{reportProduct || "همه محصولات"}</span></div><div className="report-bars"><div><span>برنامه تولید</span><i><b style={{ width: target ? "100%" : "0%" }} /></i><strong>{formatNumber(target)}</strong></div><div><span>تولید ناخالص ماژول‌ها</span><i><b style={{ width: percent(totals.total) }} /></i><strong>{formatNumber(totals.total)}</strong></div><div><span>خروجی قابل قبول</span><i><b style={{ width: percent(accepted) }} /></i><strong>{formatNumber(accepted)}</strong></div><div><span>ضایعات ثبت‌شده</span><i><b style={{ width: percent(totals.scrap) }} /></i><strong>{formatNumber(totals.scrap)}</strong></div></div></article><article className="panel donut-card"><div className="donut" style={{ background: totals.total ? `conic-gradient(var(--green) 0 ${yieldRate}%,#c2544c ${yieldRate}% 100%)` : "#e8edeb" }}><div><strong>{yieldRate.toLocaleString("fa-IR")}٪</strong><span>بازده ثبت‌شده</span></div></div><div className="legend"><span><i className="lg-green" /> سالم {formatNumber(totals.healthy)}</span><span><i className="lg-amber" /> تعمیری {formatNumber(totals.repaired)}</span><span><i className="lg-red" /> ضایعات {formatNumber(totals.scrap)}</span></div></article></div><article className="panel table-panel"><div className="panel-head"><div><h3>تحلیل نفر–محصول ماژول‌ها</h3><p>زمان استاندارد بعد از تأیید زمان‌سنجی هر ماژول افزوده می‌شود.</p></div></div><div className="responsive-table"><table><thead><tr><th>ماژول</th><th>تعداد قابل قبول</th><th>نفر–ساعت واقعی</th><th>نفر–ساعت استاندارد</th><th>انحراف زمان</th><th>ضایعات</th></tr></thead><tbody>{grouped.length ? grouped.map(([name, item]) => <tr key={name}><td><b>{name}</b></td><td>{formatNumber(item.healthy)}</td><td>{(item.minutes / 60).toLocaleString("fa-IR", { maximumFractionDigits: 1 })}</td><td>—</td><td>—</td><td>{formatNumber(item.scrap)}</td></tr>) : <tr><td colSpan={6} className="empty-cell">هنوز فرم ماژولی ثبت نشده است.</td></tr>}</tbody></table></div></article><article className="panel table-panel warehouse-history"><div className="panel-head"><div><h3>لاگ اصلاح فرم‌ها</h3><p>هر اصلاحیه با فرم مرجع، علت، کاربر و زمان ثبت حفظ می‌شود و حذف یا جایگزینی ندارد.</p></div><span className="badge blue">{formatNumber(corrections.length)} اصلاحیه</span></div><div className="responsive-table"><table><thead><tr><th>زمان</th><th>فرم مرجع</th><th>شناسه</th><th>علت</th><th>کاربر</th></tr></thead><tbody>{corrections.length ? corrections.map((correction) => <tr key={correction.id}><td>{normalizeJalaliDate(correction.createdAt)}</td><td>{correction.sourceType === "module" ? "آمار ماژول" : "فرم واحد"}</td><td>{correction.sourceId}</td><td>{correction.reason}</td><td>{correction.createdByName}</td></tr>) : <tr><td colSpan={5} className="empty-cell">هنوز اصلاحیه‌ای ثبت نشده است.</td></tr>}</tbody></table></div></article></section>;
}

type ManagementReportTab = "production" | "injection" | "quality" | "inventory" | "performance";

function ManagementReportsView({ records, plans, workflowRecords, items, movements, purchaseRequests, warehouses, initialTab = "production" }: { records: ModuleRecord[]; plans: ProductionPlanRecord[]; workflowRecords: WorkflowRecord[]; items: InventoryItem[]; movements: InventoryMovement[]; purchaseRequests: PurchaseRequest[]; warehouses: Warehouse[]; initialTab?: ManagementReportTab }) {
  const [tab, setTab] = useState<ManagementReportTab>(initialTab);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [product, setProduct] = useState("");
  const [person, setPerson] = useState("");
  const [injectionRequests, setInjectionRequests] = useState<InjectionMaterialRequest[]>([]);
  const [inspections, setInspections] = useState<QcInspection[]>([]);
  const [ncrs, setNcrs] = useState<Nonconformity[]>([]);
  const tabs: Array<{ id: ManagementReportTab; label: string; hint: string }> = [
    { id: "production", label: "برنامه و تولید", hint: "هدف، تولید، مانده و تحقق" },
    { id: "injection", label: "تزریق", hint: "دستگاه، قالب و مواد" },
    { id: "quality", label: "کیفیت و NCR", hint: "قبول، رد و عدم انطباق" },
    { id: "inventory", label: "انبار و خرید", hint: "گردش، کسری و درخواست باز" },
    { id: "performance", label: "عملکرد پرسنل", hint: "ساعت مفید و بازه استاندارد" },
  ];
  useEffect(() => { void (async () => {
    const [injectionResponse, qcResponse, ncrResponse] = await Promise.all([fetch("/api/injection-material-requests", { cache: "no-store" }), fetch("/api/qc-inspections", { cache: "no-store" }), fetch("/api/nonconformities", { cache: "no-store" })]);
    if (injectionResponse.ok) setInjectionRequests(((await injectionResponse.json()) as { requests?: InjectionMaterialRequest[] }).requests ?? []);
    if (qcResponse.ok) setInspections(((await qcResponse.json()) as { inspections?: QcInspection[] }).inspections ?? []);
    if (ncrResponse.ok) setNcrs(((await ncrResponse.json()) as { ncrs?: Nonconformity[] }).ncrs ?? []);
  })(); }, []);
  const inRange = (value: string) => { const date = normalizeJalaliDate(value); return (!fromDate || date >= fromDate) && (!toDate || date <= toDate); };
  const products = Array.from(new Set([...plans.map((row) => row.productName), ...workflowRecords.map((row) => row.productName), ...records.map((row) => row.productName), ...inspections.map((row) => row.productName)].filter(Boolean))).sort((a, b) => a.localeCompare(b, "fa"));
  const people = Array.from(new Set(records.map((row) => row.operatorName).filter(Boolean))).sort((a, b) => a.localeCompare(b, "fa"));
  const filteredWorkflow = workflowRecords.filter((row) => inRange(row.workDate || row.createdAt) && (!product || row.productName === product));
  const filteredModules = records.filter((row) => inRange(row.workDate || row.createdAt) && (!product || row.productName === product) && (!person || row.operatorName === person));
  const productionRows = plans.filter((row) => !product || row.productName === product).map((plan) => { const related = filteredWorkflow.filter((row) => row.planId === plan.id && row.formType === "production"); const actual = related.reduce((sum, row) => sum + Number(row.acceptedCount) + Number(row.repairedCount), 0); const scrap = related.reduce((sum, row) => sum + Number(row.scrapCount), 0); return { plan, actual, scrap, remaining: Math.max(0, Number(plan.targetCount) - actual), achievement: Number(plan.targetCount) ? Math.round(actual / Number(plan.targetCount) * 1000) / 10 : 0 }; });
  const productionTotals = productionRows.reduce((sum, row) => ({ target: sum.target + Number(row.plan.targetCount), actual: sum.actual + row.actual, scrap: sum.scrap + row.scrap }), { target: 0, actual: 0, scrap: 0 });
  const injectionRows = filteredWorkflow.filter((row) => row.formType === "injection");
  const materialRows = injectionRequests.filter((row) => inRange(row.requestDate || row.createdAt));
  const qualityRows = inspections.filter((row) => inRange(row.productionDate || row.inspectedAt) && (!product || row.productName === product));
  const qualityNcrs = ncrs.filter((row) => inRange(row.createdAt) && (!product || row.productName === product));
  const lowStock = items.filter((row) => Number(row.minQty) > 0 && Number(row.currentQty) <= Number(row.minQty));
  const openPurchases = purchaseRequests.filter((row) => !["received", "rejected"].includes(row.status));
  const performanceRows = filteredModules.map((row) => { const hours = Number(row.actualMinutes) / 60; const output = Number(row.healthyCount) + Number(row.repairedCount); const minimum = hours * Number(row.performanceMinPerHour); const maximum = hours * Number(row.performanceMaxPerHour); const result = !row.performanceMinPerHour || !row.performanceMaxPerHour ? "بدون استاندارد" : output < minimum ? "کمتر از حداقل" : output > maximum ? "بالاتر از حداکثر" : "داخل بازه"; return { row, hours, output, minimum, maximum, result }; });
  const exportRows = () => {
    const rows: (string | number)[][] = tab === "production" ? [["برنامه", "محصول", "هدف", "تولید", "مانده", "ضایعات", "تحقق٪"], ...productionRows.map((row) => [row.plan.planCode, row.plan.productName, row.plan.targetCount, row.actual, row.remaining, row.scrap, row.achievement])]
      : tab === "injection" ? [["تاریخ", "دستگاه", "قالب", "قطعه", "ماده", "Lot", "سالم", "ضایعات"], ...injectionRows.map((row) => [row.workDate, row.machineCode, row.moldCode, row.moduleName || row.productName, row.materialName, row.materialLot, row.acceptedCount, row.scrapCount])]
      : tab === "quality" ? [["شماره", "تاریخ", "محصول", "مرحله", "Lot", "نمونه", "قبول", "رد", "نتیجه"], ...qualityRows.map((row) => [row.inspectionNo, row.productionDate, row.productName, row.stage, row.lotNumber, row.sampleSize, row.acceptedQty, row.rejectedQty, row.result])]
      : tab === "inventory" ? [["انبار", "کالا", "Lot", "موجودی", "حداقل", "سفارش پیشنهادی", "واحد"], ...items.map((row) => [warehouses.find((warehouse) => warehouse.id === row.warehouseId)?.name || row.warehouseId, row.itemName, row.lotNumber, row.currentQty, row.minQty, row.reorderQty, row.unit])]
      : [["تاریخ", "پرسنل", "محصول", "ماژول", "ساعت مفید", "خروجی", "حداقل", "حداکثر", "نتیجه", "تأیید"], ...performanceRows.map(({ row, hours, output, minimum, maximum, result }) => [row.workDate, row.operatorName, row.productName, row.moduleName, hours, output, minimum, maximum, result, row.performanceState])];
    const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "گزارش"); XLSX.writeFile(workbook, `BPA-${tab}-${toJalaliString(new Date()).replaceAll("/", "-")}.xlsx`);
  };
  const card = (label: string, value: number | string, hint: string) => <article className="panel"><span>{label}</span><strong>{typeof value === "number" ? formatNumber(value) : value}</strong><small>{hint}</small></article>;
  return <section className="management-reports"><div className="welcome-row compact"><div><p className="eyebrow">پنج کارپوشه مدیریتی · داده زنده سامانه</p><h1>گزارش‌های مدیریتی BPA</h1><p className="muted">هر گزارش صفحه و خروجی مستقل دارد؛ اعداد فقط از ثبت‌های واقعی تولید، تزریق، QC، انبار و پرسنل محاسبه می‌شوند.</p></div><div className="row-actions no-print"><button className="secondary" type="button" onClick={exportRows}>خروجی Excel</button><button className="secondary" type="button" onClick={() => window.print()}>چاپ / ذخیره PDF</button></div></div>
    <div className="report-workspace-tabs no-print" role="tablist">{tabs.map((item, index) => <button type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? "active" : ""} onClick={() => setTab(item.id)} key={item.id}><b>{formatNumber(index + 1)}</b><span>{item.label}</span><small>{item.hint}</small></button>)}</div>
    <div className="panel report-global-filters no-print"><JalaliDatePicker label="از تاریخ" value={fromDate} onChange={setFromDate} /><JalaliDatePicker label="تا تاریخ" value={toDate} onChange={setToDate} /><label>محصول<select value={product} onChange={(event) => setProduct(event.target.value)}><option value="">همه محصولات</option>{products.map((name) => <option key={name}>{name}</option>)}</select></label>{tab === "performance" && <label>پرسنل<select value={person} onChange={(event) => setPerson(event.target.value)}><option value="">همه پرسنل</option>{people.map((name) => <option key={name}>{name}</option>)}</select></label>}</div>
    {tab === "production" && <><div className="report-kpis">{card("هدف برنامه", productionTotals.target, "جمع برنامه‌های انتخاب‌شده")}{card("تولید قابل قبول", productionTotals.actual, `${productionTotals.target ? Math.round(productionTotals.actual / productionTotals.target * 100) : 0}٪ تحقق`)}{card("مانده برنامه", Math.max(0, productionTotals.target - productionTotals.actual), "تا تکمیل برنامه")}{card("ضایعات تولید", productionTotals.scrap, "ثبت فرم تولید")}</div><article className="panel table-panel"><div className="panel-head"><div><h3>برنامه در مقابل عملکرد</h3><p>تولید قابل قبول = سالم + تعمیری اصلاح‌شده.</p></div></div><div className="responsive-table"><table><thead><tr><th>برنامه / محصول</th><th>هدف</th><th>تولید</th><th>مانده</th><th>ضایعات</th><th>تحقق</th></tr></thead><tbody>{productionRows.map((row) => <tr key={row.plan.id}><td><b>{row.plan.productName}</b><small className="table-subline">{row.plan.planCode} · {row.plan.planMonth}</small></td><td>{formatNumber(row.plan.targetCount)}</td><td>{formatNumber(row.actual)}</td><td>{formatNumber(row.remaining)}</td><td>{formatNumber(row.scrap)}</td><td><div className="progress"><i style={{ width: `${Math.min(100, row.achievement)}%` }} /></div><small>{row.achievement.toLocaleString("fa-IR")}٪</small></td></tr>)}</tbody></table></div></article></>}
    {tab === "injection" && <><div className="report-kpis">{card("رکورد تزریق", injectionRows.length, "در بازه انتخابی")}{card("قطعه سالم", injectionRows.reduce((sum, row) => sum + Number(row.acceptedCount), 0), "پس از ثبت تولید")}{card("ضایعات تزریق", injectionRows.reduce((sum, row) => sum + Number(row.scrapCount), 0), "قطعه ثبت‌شده")}{card("درخواست مواد", materialRows.length, "تحویل، مصرف و برگشت")}</div><article className="panel table-panel"><div className="panel-head"><div><h3>دستگاه، قالب و خروجی تزریق</h3><p>ردیف‌های روزانه تزریق به تفکیک دستگاه، قالب، ماده و Lot.</p></div></div><div className="responsive-table"><table><thead><tr><th>تاریخ</th><th>دستگاه / قالب</th><th>قطعه</th><th>ماده / Lot</th><th>سالم</th><th>ضایعات</th></tr></thead><tbody>{injectionRows.map((row) => <tr key={row.id}><td>{normalizeJalaliDate(row.workDate)}</td><td><b>{row.machineCode || "—"}</b><small className="table-subline">{row.moldCode || "—"}</small></td><td>{row.moduleName || row.productName}</td><td>{row.materialName || "—"}<small className="table-subline">Lot: {row.materialLot || "—"}</small></td><td>{formatNumber(row.acceptedCount)}</td><td className="red-text">{formatNumber(row.scrapCount)}</td></tr>)}</tbody></table></div></article><article className="panel table-panel"><div className="panel-head"><div><h3>تحویل، مصرف و برگشت مواد</h3><p>مانده پیشنهادی = تحویل‌شده منهای مصرف‌شده.</p></div></div><div className="responsive-table"><table><thead><tr><th>درخواست / تاریخ</th><th>دستگاه / قالب</th><th>ماده / Lot</th><th>درخواست</th><th>تحویل</th><th>مصرف</th><th>مانده</th></tr></thead><tbody>{materialRows.map((row) => <tr key={row.id}><td><b>{row.requestNo}</b><small className="table-subline">{row.requestDate}</small></td><td>{row.machineCode} / {row.moldCode}</td><td>{row.materialName}<small className="table-subline">{row.materialLot || "—"}</small></td><td>{formatNumber(row.requestedKg)}</td><td>{formatNumber(row.deliveredKg)}</td><td>{formatNumber(row.consumedKg)}</td><td>{formatNumber(Math.max(0, Number(row.deliveredKg) - Number(row.consumedKg)))} kg</td></tr>)}</tbody></table></div></article></>}
    {tab === "quality" && <><div className="report-kpis">{card("بازرسی‌ها", qualityRows.length, "در بازه انتخابی")}{card("قبول QC", qualityRows.filter((row) => row.result === "pass").length, "تعداد بازرسی")}{card("رد QC", qualityRows.filter((row) => row.result === "fail").length, "نیازمند تعیین تکلیف")}{card("NCR باز", qualityNcrs.filter((row) => !["closed", "scrapped"].includes(row.status)).length, "عدم انطباق فعال")}</div><article className="panel table-panel"><div className="panel-head"><div><h3>نتایج کنترل کیفیت</h3><p>محصول، مرحله، Lot، تعداد نمونه و نتیجه نهایی.</p></div></div><div className="responsive-table"><table><thead><tr><th>شماره / تاریخ</th><th>محصول / ماژول</th><th>مرحله / Lot</th><th>نمونه</th><th>قبول / رد</th><th>نتیجه</th></tr></thead><tbody>{qualityRows.map((row) => <tr key={row.id}><td><b>{row.inspectionNo}</b><small className="table-subline">{row.productionDate}</small></td><td>{row.productName}<small className="table-subline">{row.moduleName || "—"}</small></td><td>{row.stage}<small className="table-subline">{row.lotNumber || "—"}</small></td><td>{formatNumber(row.sampleSize)}</td><td>{formatNumber(row.acceptedQty)} / <span className="red-text">{formatNumber(row.rejectedQty)}</span></td><td><span className={`status ${row.result === "pass" ? "done" : "pending"}`}>{row.result === "pass" ? "قبول" : "رد"}</span></td></tr>)}</tbody></table></div></article></>}
    {tab === "inventory" && <><div className="report-kpis">{card("اقلام موجود", items.filter((row) => Number(row.currentQty) > 0).length, "به تفکیک انبار و Lot")}{card("زیر نقطه سفارش", lowStock.length, "نیازمند اقدام انبار")}{card("گردش ثبت‌شده", movements.filter((row) => inRange(row.movementDate || row.createdAt)).length, "ورود، خروج و برگشت")}{card("خرید باز", openPurchases.length, "تا پیش از تحویل انبار")}</div><article className="panel table-panel"><div className="panel-head"><div><h3>کسری موجودی و پیشنهاد سفارش</h3><p>فقط اقلامی که موجودی آن‌ها به حداقل تعریف‌شده رسیده است.</p></div></div><div className="responsive-table"><table><thead><tr><th>انبار</th><th>کالا / Lot</th><th>موجودی</th><th>حداقل</th><th>سفارش پیشنهادی</th><th>واحد</th></tr></thead><tbody>{lowStock.map((row) => <tr key={row.id}><td>{warehouses.find((warehouse) => warehouse.id === row.warehouseId)?.name || "—"}</td><td><b>{row.itemName}</b><small className="table-subline">{row.lotNumber || "—"}</small></td><td className="red-text">{formatNumber(row.currentQty)}</td><td>{formatNumber(row.minQty)}</td><td>{formatNumber(row.reorderQty)}</td><td>{row.unit}</td></tr>)}</tbody></table></div></article></>}
    {tab === "performance" && <><div className="report-kpis">{card("ثبت‌های عملکرد", performanceRows.length, "در بازه انتخابی")}{card("داخل بازه", performanceRows.filter((row) => row.result === "داخل بازه").length, "حداقل تا حداکثر")}{card("کمتر از حداقل", performanceRows.filter((row) => row.result === "کمتر از حداقل").length, "برای بررسی کسری")}{card("بالاتر از حداکثر", performanceRows.filter((row) => row.result === "بالاتر از حداکثر").length, "برای بررسی پاداش")}</div><article className="panel table-panel"><div className="panel-head"><div><h3>عملکرد ساعتی اپراتورها</h3><p>ضایعات در محاسبه وارد نمی‌شود؛ نتیجه نهایی پس از تأیید سرپرست معتبر است.</p></div></div><div className="responsive-table"><table><thead><tr><th>تاریخ</th><th>پرسنل / محصول</th><th>ماژول</th><th>ساعت مفید</th><th>خروجی</th><th>بازه مجاز</th><th>نتیجه</th><th>تأیید</th></tr></thead><tbody>{performanceRows.map(({ row, hours, output, minimum, maximum, result }) => <tr key={row.id}><td>{row.workDate}</td><td><b>{row.operatorName}</b><small className="table-subline">{row.productName}</small></td><td>{row.moduleName}</td><td>{hours.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}</td><td>{formatNumber(output)}</td><td>{formatNumber(Math.round(minimum))} تا {formatNumber(Math.round(maximum))}</td><td className={result === "داخل بازه" || result === "بالاتر از حداکثر" ? "green-text" : "red-text"}>{result}</td><td>{row.performanceState === "approved" ? "تأییدشده" : row.performanceState === "returned" ? "برگشتی" : "در انتظار"}</td></tr>)}</tbody></table></div></article></>}
  </section>;
}

function FinanceView() {
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]); const [transactions, setTransactions] = useState<FinanceTransaction[]>([]);
  const [tab, setTab] = useState("ledger"); const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [saving, setSaving] = useState(false);
  const [reconcileAccountId, setReconcileAccountId] = useState("");
  const [reconciliation, setReconciliation] = useState<{ bankCount: number; systemCount: number; bankTotal: number; systemTotal: number; unmatchedBank: Array<{ date: string; amount: number; description: string }>; unmatchedSystem: FinanceTransaction[] } | null>(null);
  const [permissions, setPermissions] = useState({ canManage: false, canRecord: false });
  const load = useCallback(async () => { const response = await fetch("/api/finance", { cache: "no-store" }); const data = await response.json() as { accounts?: FinanceAccount[]; transactions?: FinanceTransaction[]; permissions?: { canManage: boolean; canRecord: boolean }; error?: string }; if (!response.ok) { setError(data.error || "دریافت اطلاعات مالی انجام نشد."); return; } setAccounts(data.accounts || []); setTransactions(data.transactions || []); setPermissions(data.permissions || { canManage: false, canRecord: false }); }, []);
  useEffect(() => { void load(); }, [load]);
  const mutate = async (payload: Record<string, unknown>) => { setSaving(true); setError(""); setMessage(""); try { const response = await fetch("/api/finance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }); const data = await response.json() as { accounts?: FinanceAccount[]; transactions?: FinanceTransaction[]; error?: string }; if (!response.ok) throw new Error(data.error || "ثبت اطلاعات مالی انجام نشد."); setAccounts(data.accounts || []); setTransactions(data.transactions || []); setMessage("اطلاعات مالی با سابقه کاربر و زمان ثبت شد."); return true; } catch (mutationError) { setError(mutationError instanceof Error ? mutationError.message : "ثبت اطلاعات مالی انجام نشد."); return false; } finally { setSaving(false); } };
  const saveAccount = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const formElement = event.currentTarget; const form = new FormData(formElement); if (await mutate({ action: "save-account", accountType: form.get("accountType"), name: form.get("name"), bankName: form.get("bankName"), accountNo: form.get("accountNo"), cardNo: form.get("cardNo"), iban: form.get("iban"), openingBalance: form.get("openingBalance") })) formElement.reset(); };
  const saveTransaction = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const formElement = event.currentTarget; const form = new FormData(formElement); if (await mutate({ action: "save-transaction", accountId: form.get("accountId"), transactionDate: form.get("transactionDate"), counterparty: form.get("counterparty"), description: form.get("description"), category: form.get("category"), debit: form.get("debit"), credit: form.get("credit"), referenceNo: form.get("referenceNo"), notes: form.get("notes") })) formElement.reset(); };
  const balance = (account: FinanceAccount) => Number(account.openingBalance) + transactions.filter((row) => row.accountId === account.id).reduce((sum, row) => sum + Number(row.debit) - Number(row.credit), 0);
  const reconcileStatement = async (file?: File) => {
    if (!file || !reconcileAccountId) { setError("ابتدا حساب را انتخاب کنید."); return; }
    setError(""); setReconciliation(null);
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" }); const raw = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[workbook.SheetNames[0]], { header: 1, raw: false, defval: "" });
      const headerIndex = raw.findIndex((row) => row.some((cell) => /تاریخ|date/i.test(String(cell))) && row.some((cell) => /مبلغ|بدهکار|بستانکار|برداشت|واریز|amount/i.test(String(cell))));
      if (headerIndex < 0) throw new Error("ستون‌های تاریخ و مبلغ در صورت‌حساب پیدا نشد.");
      const headers = raw[headerIndex].map((cell) => String(cell).trim()); const find = (patterns: RegExp[]) => headers.findIndex((header) => patterns.some((pattern) => pattern.test(header)));
      const dateCol = find([/تاریخ/i, /date/i]); const debitCol = find([/بدهکار/i, /برداشت/i, /debit/i]); const creditCol = find([/بستانکار/i, /واریز/i, /credit/i]); const amountCol = find([/^مبلغ$/i, /amount/i]); const descCol = find([/شرح/i, /توضیح/i, /description/i]);
      const numeric = (value: unknown) => Number(String(value || "0").replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).replace(/[,٬\s]/g, "")) || 0;
      const bankRows = raw.slice(headerIndex + 1).map((row) => ({ date: String(row[dateCol] || "").trim(), amount: amountCol >= 0 ? numeric(row[amountCol]) : numeric(row[creditCol]) - numeric(row[debitCol]), description: descCol >= 0 ? String(row[descCol] || "") : "" })).filter((row) => row.date && row.amount !== 0);
      const systemRows = transactions.filter((row) => row.accountId === reconcileAccountId); const used = new Set<string>();
      const normalizeDate = (value: string) => value.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).replaceAll("-", "/").trim();
      const unmatchedBank = bankRows.filter((bankRow) => { const match = systemRows.find((row) => !used.has(row.id) && normalizeDate(row.transactionDate) === normalizeDate(bankRow.date) && Math.abs(Number(row.debit) - Number(row.credit) - bankRow.amount) < 1); if (match) used.add(match.id); return !match; });
      setReconciliation({ bankCount: bankRows.length, systemCount: systemRows.length, bankTotal: bankRows.reduce((sum, row) => sum + row.amount, 0), systemTotal: systemRows.reduce((sum, row) => sum + Number(row.debit) - Number(row.credit), 0), unmatchedBank, unmatchedSystem: systemRows.filter((row) => !used.has(row.id)) });
    } catch (reconcileError) { setError(reconcileError instanceof Error ? reconcileError.message : "مغایرت‌گیری انجام نشد."); }
  };
  const categories = ["مصرفی", "ارسال", "صبحانه", "ناهار پرسنل", "اداری", "تجهیزات", "خدمات", "متفرقه"];
  return <section><div className="welcome-row compact"><div><p className="eyebrow">مالی · ثبت ریالی و قابل ممیزی</p><h1>بانک، تنخواه و گردش مالی</h1><p className="muted">ساختار دفتر تنخواه خرداد: تاریخ، طرف حساب، شرح، بابت، دسته‌بندی، دریافت، پرداخت و مانده.</p></div></div><WorkspaceSubnav label="بخش مالی" items={[{ id: "ledger", label: "گردش و مانده" }, { id: "transaction", label: "ثبت دریافت / پرداخت" }, { id: "accounts", label: "تعریف بانک و تنخواه" }]} active={tab} onChange={setTab} />{error && <div className="form-error">{error}</div>}{message && <div className="profile-success">{message}</div>}
    {tab === "accounts" && permissions.canManage && <form className="panel" onSubmit={saveAccount}><div className="panel-head"><div><h3>تعریف حساب جدید</h3><p>حساب بانکی یا صندوق تنخواه مستقل تعریف کنید.</p></div></div><div className="fields four"><label>نوع حساب<select name="accountType"><option value="petty_cash">تنخواه</option><option value="bank">بانک</option><option value="cash">صندوق نقدی</option></select></label><label>نام حساب<input name="name" placeholder="مثلاً تنخواه پاسارگاد" required /></label><label>نام بانک<input name="bankName" /></label><label>مانده آغازین (ریال)<input name="openingBalance" type="number" defaultValue="0" /></label></div><div className="fields three"><label>شماره حساب<input name="accountNo" dir="ltr" /></label><label>شماره کارت<input name="cardNo" dir="ltr" /></label><label>شبا<input name="iban" dir="ltr" /></label></div><div className="form-actions"><button className="primary" disabled={saving}>ذخیره حساب</button></div></form>}
    {tab === "transaction" && permissions.canRecord && <form className="panel" onSubmit={saveTransaction}><div className="panel-head"><div><h3>ثبت گردش مالی</h3><p>برای هر ردیف فقط یکی از دریافت یا پرداخت را وارد کنید.</p></div></div><div className="fields four"><label>حساب<select name="accountId" required><option value="">انتخاب حساب</option>{accounts.filter((row) => row.isActive).map((row) => <option value={row.id} key={row.id}>{row.name}</option>)}</select></label><JalaliDatePicker label="تاریخ" name="transactionDate" required /><label>طرف حساب<input name="counterparty" placeholder="فروشنده، واریزکننده…" /></label><label>دسته‌بندی<select name="category"><option value="">انتخاب</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></label></div><div className="fields four"><label>شرح ردیف<input name="description" required /></label><label>دریافت / بدهکار (ریال)<input name="debit" type="number" min="0" defaultValue="0" /></label><label>پرداخت / بستانکار (ریال)<input name="credit" type="number" min="0" defaultValue="0" /></label><label>شماره سند<input name="referenceNo" /></label></div><label className="full-field">توضیحات<textarea name="notes" /></label><div className="form-actions"><button className="primary" disabled={saving}>ثبت گردش</button></div></form>}
    {tab === "ledger" && <><div className="report-kpis">{accounts.map((account) => <article className="panel" key={account.id}><span>{account.accountType === "bank" ? "حساب بانکی" : account.accountType === "petty_cash" ? "تنخواه" : "صندوق"}</span><strong>{formatNumber(balance(account))}</strong><small>{account.name} · ریال</small></article>)}</div><article className="panel table-panel"><div className="panel-head"><div><h3>دفتر گردش حساب</h3><p>دریافت مانده را افزایش و پرداخت مانده را کاهش می‌دهد.</p></div></div><div className="responsive-table"><table><thead><tr><th>تاریخ</th><th>حساب</th><th>طرف حساب</th><th>شرح / دسته</th><th>دریافت</th><th>پرداخت</th><th>ثبت‌کننده</th></tr></thead><tbody>{transactions.length ? transactions.map((row) => <tr key={row.id}><td>{row.transactionDate}</td><td>{row.accountName}</td><td>{row.counterparty || "—"}</td><td><b>{row.description}</b><small className="table-subline">{row.category || row.notes || "—"}</small></td><td className="green-text">{row.debit ? formatNumber(row.debit) : "—"}</td><td className="red-text">{row.credit ? formatNumber(row.credit) : "—"}</td><td>{row.createdByName}</td></tr>) : <tr><td colSpan={7} className="empty-cell">هنوز گردش مالی ثبت نشده است.</td></tr>}</tbody></table></div></article></>}
    <article className="panel"><div className="panel-head"><div><h3>مغایرت‌گیری صورت‌حساب بانک</h3><p>فایل Excel را با ثبت‌های حساب از نظر تاریخ، تعداد ردیف و مبلغ مقایسه کنید.</p></div></div><div className="fields two"><label>حساب سیستم<select value={reconcileAccountId} onChange={(event) => { setReconcileAccountId(event.target.value); setReconciliation(null); }}><option value="">انتخاب حساب</option>{accounts.filter((account) => account.isActive).map((account) => <option value={account.id} key={account.id}>{account.name}</option>)}</select></label><label>صورت‌حساب Excel<input type="file" accept=".xlsx,.xls,.csv" onChange={(event) => void reconcileStatement(event.target.files?.[0])} /></label></div>{reconciliation && <><div className="report-kpis"><article className="panel"><span>تعداد بانک / سیستم</span><strong>{formatNumber(reconciliation.bankCount)} / {formatNumber(reconciliation.systemCount)}</strong></article><article className="panel"><span>جمع خالص بانک / سیستم</span><strong>{formatNumber(reconciliation.bankTotal)} / {formatNumber(reconciliation.systemTotal)}</strong></article><article className="panel"><span>ردیف‌های مغایر</span><strong className={reconciliation.unmatchedBank.length || reconciliation.unmatchedSystem.length ? "red-text" : "green-text"}>{formatNumber(reconciliation.unmatchedBank.length + reconciliation.unmatchedSystem.length)}</strong></article></div><div className="responsive-table"><table><thead><tr><th>منبع</th><th>تاریخ</th><th>مبلغ خالص</th><th>شرح</th></tr></thead><tbody>{reconciliation.unmatchedBank.map((row, index) => <tr key={`bank-${index}`}><td>صورت‌حساب بانک</td><td>{row.date}</td><td>{formatNumber(row.amount)}</td><td>{row.description || "—"}</td></tr>)}{reconciliation.unmatchedSystem.map((row) => <tr key={row.id}><td>ثبت سیستم</td><td>{row.transactionDate}</td><td>{formatNumber(Number(row.debit) - Number(row.credit))}</td><td>{row.description}</td></tr>)}{!reconciliation.unmatchedBank.length && !reconciliation.unmatchedSystem.length && <tr><td colSpan={4} className="empty-cell">صورت‌حساب و ثبت‌های سیستم تطبیق دارند.</td></tr>}</tbody></table></div></>}</article>
  </section>;
}

function PayrollView({ initialTab = "payroll" }: { initialTab?: "payroll" | "attendance" | "personnel" | "leaves" | "shifts" }) {
  const [tab, setTab] = useState(initialTab);
  const [personnel, setPersonnel] = useState<PersonnelRecord[]>([]);
  const [shifts, setShifts] = useState<WorkShift[]>([]);
  const [entries, setEntries] = useState<PayrollEntry[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [leaves, setLeaves] = useState<PersonnelLeave[]>([]);
  const [permissions, setPermissions] = useState({ canManage: false, canEditPersonnel: false });
  const [selectedPerson, setSelectedPerson] = useState<PersonnelRecord | null>(null);
  const [selectedShift, setSelectedShift] = useState<WorkShift | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<PayrollEntry | null>(null);
  const [periodLabel, setPeriodLabel] = useState(toJalaliString(new Date()).slice(0, 7));
  const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [saving, setSaving] = useState(false);
  useEffect(() => {
    const selector = document.querySelector<HTMLSelectElement>('select[name="leaveType"]');
    if (!selector) return;
    const form = selector.closest("form");
    const start = form?.querySelector<HTMLInputElement>('input[name="startTime"]');
    const end = form?.querySelector<HTMLInputElement>('input[name="endTime"]');
    const syncLeaveTimeFields = () => {
      const isHourly = selector.value === "hourly";
      for (const field of [start, end]) {
        if (!field) continue;
        field.disabled = !isHourly;
        field.required = isHourly;
        if (!isHourly) field.value = "";
      }
    };
    syncLeaveTimeFields();
    selector.addEventListener("change", syncLeaveTimeFields);
    return () => selector.removeEventListener("change", syncLeaveTimeFields);
  });
  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/payroll", { cache: "no-store" });
      const data = await response.json() as { personnel?: PersonnelRecord[]; shifts?: WorkShift[]; payrollEntries?: PayrollEntry[]; attendance?: AttendanceRecord[]; leaves?: PersonnelLeave[]; permissions?: { canManage: boolean; canEditPersonnel: boolean }; error?: string };
      if (!response.ok) throw new Error(data.error || "دریافت اطلاعات حقوق انجام نشد.");
      setPersonnel(data.personnel || []); setShifts(data.shifts || []); setEntries(data.payrollEntries || []); setAttendance(data.attendance || []); setLeaves(data.leaves || []); setPermissions(data.permissions || { canManage: false, canEditPersonnel: false });
    } catch (loadError) { setError(loadError instanceof Error ? loadError.message : "دریافت اطلاعات حقوق انجام نشد."); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const mutate = async (payload: Record<string, unknown>) => {
    setSaving(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/payroll", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await response.json() as { personnel?: PersonnelRecord[]; shifts?: WorkShift[]; payrollEntries?: PayrollEntry[]; attendance?: AttendanceRecord[]; leaves?: PersonnelLeave[]; error?: string };
      if (!response.ok) throw new Error(data.error || "ذخیره انجام نشد.");
      setPersonnel(data.personnel || []); setShifts(data.shifts || []); setEntries(data.payrollEntries || []); setAttendance(data.attendance || []); setLeaves(data.leaves || []); setMessage("اطلاعات با سابقه ممیزی ذخیره شد.");
    } finally { setSaving(false); }
  };
  const savePersonnel = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const formElement = event.currentTarget; const form = new FormData(formElement); try { await mutate({ action: "save-personnel", id: selectedPerson?.id || "", personnelNo: form.get("personnelNo"), fullName: form.get("fullName"), department: form.get("department"), jobTitle: form.get("jobTitle"), mobile: form.get("mobile"), defaultShiftId: form.get("defaultShiftId"), serviceRoute: form.get("serviceRoute"), isActive: form.get("isActive") === "on" }); setSelectedPerson(null); formElement.reset(); } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "پرونده پرسنلی ذخیره نشد."); } };
  const changePersonnelArchive = async (person: PersonnelRecord) => { const archive = Boolean(person.isActive); if (archive && !window.confirm(`«${person.fullName}» بایگانی شود؟ سوابق حقوق و ممیزی او حذف نمی‌شود.`)) return; try { await mutate({ action: archive ? "archive-personnel" : "restore-personnel", id: person.id }); if (selectedPerson?.id === person.id) setSelectedPerson(null); setMessage(archive ? "پرسنل بایگانی شد؛ همه سوابق او محفوظ است." : "پرسنل به فهرست فعال بازگشت."); } catch (archiveError) { setError(archiveError instanceof Error ? archiveError.message : "تغییر وضعیت پرسنل انجام نشد."); } };
  const saveShift = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const formElement = event.currentTarget; const form = new FormData(formElement); try { await mutate({ action: "save-shift", id: selectedShift?.id || "", code: form.get("code"), name: form.get("name"), startTime: form.get("startTime"), endTime: form.get("endTime"), breakMinutes: form.get("breakMinutes"), isActive: form.get("isActive") === "on" }); setSelectedShift(null); formElement.reset(); } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "شیفت ذخیره نشد."); } };
  const saveLeave = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const formElement = event.currentTarget; const form = new FormData(formElement); try { await mutate({ action: "save-leave", personnelId: form.get("personnelId"), leaveType: form.get("leaveType"), leaveDate: form.get("leaveDate"), startTime: form.get("startTime"), endTime: form.get("endTime"), notes: form.get("notes") }); formElement.reset(); } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "مرخصی ذخیره نشد."); } };
  const savePayroll = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const formElement = event.currentTarget; const form = new FormData(formElement); try { await mutate({ action: "save-payroll", id: selectedEntry?.id || "", periodLabel: form.get("periodLabel"), personnelId: form.get("personnelId"), workDays: form.get("workDays"), baseSalary: form.get("baseSalary"), overtimeMinutes: form.get("overtimeMinutes"), overtimeAmount: form.get("overtimeAmount"), undertimeMinutes: form.get("undertimeMinutes"), undertimeAmount: form.get("undertimeAmount"), lunchCost: form.get("lunchCost"), disciplinaryFine: form.get("disciplinaryFine"), performanceReward: form.get("performanceReward"), advanceDeduction: form.get("advanceDeduction"), advanceSequence: form.get("advanceSequence"), insuranceDeduction: form.get("insuranceDeduction"), taxDeduction: form.get("taxDeduction"), otherEarnings: form.get("otherEarnings"), otherDeductions: form.get("otherDeductions"), serviceDriverCost: form.get("serviceDriverCost"), notes: form.get("notes") }); setSelectedEntry(null); formElement.reset(); } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "حقوق ذخیره نشد."); } };
  const visibleEntries = entries.filter((entry) => !periodLabel || entry.periodLabel === periodLabel);
  const exportPayroll = () => { const rows = visibleEntries.map((entry) => ({ دوره: entry.periodLabel, پرسنل: entry.personnelName, روز_کارکرد: entry.workDays, اضافه_کار_دقیقه: entry.overtimeMinutes, کسر_کار_دقیقه: entry.undertimeMinutes, هزینه_ناهار: entry.lunchCost, جریمه_انضباطی: entry.disciplinaryFine, پاداش_عملکرد: entry.performanceReward, کسر_مساعده: entry.advanceDeduction, نوبت_مساعده_سال: entry.advanceSequence, سایر_کسورات: entry.otherDeductions, هزینه_سرویس_راننده: entry.serviceDriverCost, ناخالص: entry.grossPay, کسورات: entry.totalDeductions, خالص: entry.netPay })); const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "حقوق و دستمزد"); XLSX.writeFile(workbook, `BPA-Payroll-${periodLabel.replaceAll("/", "-")}.xlsx`); };
  const tabs = initialTab === "shifts" ? [{ id: "shifts", label: "تعریف شیفت" }] : [{ id: "payroll", label: "محاسبات دوره" }, { id: "attendance", label: "حضور و غیاب" }, { id: "leaves", label: "مرخصی روزانه و ساعتی" }, { id: "personnel", label: "فهرست پرسنل" }];
  const timeMinutes = (value: unknown) => { const match = String(value || "").replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).match(/(\d+):(\d+)/); return match ? Number(match[1]) * 60 + Number(match[2]) : 0; };
  const importAttendance = async (file?: File) => { if (!file) return; setSaving(true); setError(""); try { const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" }); const raw = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[workbook.SheetNames[0]], { header: 1, raw: false, defval: "" }); const rows: Record<string, unknown>[] = []; for (let start = 0; start < raw.length; start += 41) { const header = raw.slice(start, start + 3).flat().map(String); const deviceCode = (header.find((cell, index) => /^\d+$/.test(cell.trim()) && index > 8) || "").replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))); const personnelName = header.find((cell) => cell.includes("نام") && !cell.includes("شناسه"))?.replace(/^.*نام[^:]*[:：]?/, "").trim() || `شناسه ${deviceCode}`; for (let rowIndex = start + 4; rowIndex < Math.min(start + 35, raw.length); rowIndex += 1) { const row = raw[rowIndex] || []; const workDate = String(row[35] || "").replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))); if (!/^\d{4}\/\d{2}\/\d{2}$/.test(workDate)) continue; rows.push({ deviceCode, personnelName, workDate, weekday: row[41], status: row[29], firstIn: row[27], lastOut: row[23], workedMinutes: timeMinutes(row[9]), overtimeMinutes: timeMinutes(row[2]), undertimeMinutes: timeMinutes(row[4]), delayMinutes: timeMinutes(row[8]), earlyLeaveMinutes: timeMinutes(row[6]), hourlyLeaveMinutes: timeMinutes(row[1]) }); } } if (!rows.length) throw new Error("ساختار فایل حضور‌وغیاب شناخته نشد."); await mutate({ action: "import-attendance", sourceFile: file.name, rows }); setMessage(`${formatNumber(rows.length)} ردیف حضور‌وغیاب از فایل دستگاه وارد شد.`); } catch (importError) { setError(importError instanceof Error ? importError.message : "ورود فایل حضور‌وغیاب انجام نشد."); } finally { setSaving(false); } };
  return <section className="payroll-page"><div className="welcome-row compact"><div><p className="eyebrow">پرونده پرسنلی، کارکرد و کسورات</p><h1>حقوق و دستمزد</h1><p className="muted">روز کارکرد محدود به ۳۱ نیست؛ اضافه‌کار، کسرکار، ناهار، پاداش، جریمه، مساعده، سایر کسورات و هزینه سرویس ثبت می‌شود.</p></div><div className="row-actions"><button type="button" className="secondary" onClick={exportPayroll}>خروجی Excel</button><button type="button" className="secondary" onClick={() => window.print()}>چاپ / PDF</button></div></div><WorkspaceSubnav label="بخش‌های حقوق" items={tabs} active={tab} onChange={setTab} />
    {(error || message) && <div className={error ? "form-error" : "profile-success"}>{error || message}</div>}
    {tab === "payroll" && <PayrollPeriodPicker value={periodLabel} onChange={setPeriodLabel} />}
    {tab === "leaves" && <><form className="panel warehouse-form" onSubmit={saveLeave}><div className="panel-head"><div><h3>ثبت مرخصی پرسنل</h3><p>مرخصی روزانه یا ساعتی با تاریخ، ساعت و ثبت‌کننده نگهداری می‌شود.</p></div></div><div className="fields four"><label>پرسنل<select name="personnelId" required><option value="">انتخاب پرسنل</option>{personnel.filter((person) => Boolean(person.isActive)).map((person) => <option key={person.id} value={person.id}>{person.fullName} · {person.personnelNo}</option>)}</select></label><label>نوع مرخصی<select name="leaveType" defaultValue="daily"><option value="daily">روزانه</option><option value="hourly">ساعتی</option></select></label><JalaliDatePicker label="تاریخ مرخصی" name="leaveDate" defaultValue={toJalaliString(new Date())} /><label>شروع (ساعتی)<input name="startTime" type="time" /></label><label>پایان (ساعتی)<input name="endTime" type="time" /></label><label>توضیحات<input name="notes" /></label></div><div className="form-actions"><button className="primary" disabled={saving}>ثبت مرخصی</button></div></form><article className="panel table-panel"><div className="responsive-table"><table><thead><tr><th>تاریخ</th><th>پرسنل</th><th>نوع</th><th>ساعت</th><th>مدت</th><th>توضیحات</th><th>ثبت‌کننده</th></tr></thead><tbody>{leaves.length ? leaves.map((leave) => <tr key={leave.id}><td>{leave.leaveDate}</td><td><b>{leave.personnelName}</b></td><td>{leave.leaveType === "hourly" ? "ساعتی" : "روزانه"}</td><td>{leave.leaveType === "hourly" ? `${leave.startTime} تا ${leave.endTime}` : "تمام روز"}</td><td>{leave.leaveType === "hourly" ? `${formatNumber(leave.minutes)} دقیقه` : "۱ روز"}</td><td>{leave.notes || "—"}</td><td>{leave.createdByName}</td></tr>) : <tr><td colSpan={7} className="empty-cell">مرخصی ثبت نشده است.</td></tr>}</tbody></table></div></article></>}
    {tab === "attendance" && <><article className="panel"><div className="panel-head"><div><h3>ورود فایل دستگاه حضور‌وغیاب</h3><p>ورود، خروج، کارکرد، تأخیر، تعجیل، اضافه‌کار، کسرکار و وضعیت روزانه خوانده می‌شود. برای اتصال خودکار، شماره پرسنلی را برابر شناسه دستگاه ثبت کنید.</p></div><label className="backup-file">انتخاب Excel<input type="file" accept=".xlsx,.xls" onChange={(event) => void importAttendance(event.target.files?.[0])} /></label></div></article><article className="panel table-panel"><div className="panel-head"><div><h3>ریز حضور و غیاب</h3><p>{formatNumber(attendance.length)} رکورد ثبت‌شده</p></div></div><div className="responsive-table"><table><thead><tr><th>تاریخ</th><th>پرسنل / شناسه</th><th>وضعیت</th><th>ورود / خروج</th><th>کارکرد</th><th>اضافه‌کار</th><th>کسرکار</th><th>تأخیر</th></tr></thead><tbody>{attendance.length ? attendance.map((row) => <tr key={row.id}><td>{row.workDate}<small className="table-subline">{row.weekday}</small></td><td><b>{row.personnelName}</b><small className="table-subline">{row.deviceCode}</small></td><td>{row.status}</td><td>{row.firstIn || "—"} / {row.lastOut || "—"}</td><td>{formatNumber(row.workedMinutes)} دقیقه</td><td>{formatNumber(row.overtimeMinutes)}</td><td>{formatNumber(row.undertimeMinutes)}</td><td>{formatNumber(row.delayMinutes)}</td></tr>) : <tr><td colSpan={8} className="empty-cell">هنوز فایل حضور‌وغیاب وارد نشده است.</td></tr>}</tbody></table></div></article></>}
    {tab === "personnel" && <>{permissions.canEditPersonnel ? <form key={selectedPerson?.id || "new-person"} className="panel warehouse-form" onSubmit={savePersonnel}><div className="panel-head"><div><h3>{selectedPerson ? "ویرایش پرونده پرسنلی" : "افزودن پرسنل"}</h3><p>فهرست مونتاژ فرم ماژول مستقیماً از افراد فعال واحد مونتاژ خوانده می‌شود.</p></div>{selectedPerson && <button type="button" className="row-delete" onClick={() => setSelectedPerson(null)}>انصراف</button>}</div><div className="fields four"><label>شماره پرسنلی<input name="personnelNo" defaultValue={selectedPerson?.personnelNo} required /></label><label>نام کامل<input name="fullName" defaultValue={selectedPerson?.fullName} required /></label><label>واحد<input name="department" defaultValue={selectedPerson?.department || "مونتاژ"} required /></label><label>سمت<input name="jobTitle" defaultValue={selectedPerson?.jobTitle || "اپراتور"} required /></label><label>موبایل<input name="mobile" defaultValue={selectedPerson?.mobile} /></label><label>شیفت پیش‌فرض<select name="defaultShiftId" defaultValue={selectedPerson?.defaultShiftId || "SHIFT-1"}>{shifts.filter((shift) => Boolean(shift.isActive)).map((shift) => <option value={shift.id} key={shift.id}>{shift.name}</option>)}</select></label><label>مسیر سرویس<input name="serviceRoute" defaultValue={selectedPerson?.serviceRoute} /></label><label className="inline-check"><input name="isActive" type="checkbox" defaultChecked={selectedPerson ? Boolean(selectedPerson.isActive) : true} /> فعال</label></div><div className="form-actions"><button className="primary" disabled={saving}>ذخیره پرونده</button></div></form> : <div className="notice"><span>🔒</span><b>این نقش فقط اجازه مشاهده فهرست پرسنل را دارد.</b></div>}<article className="panel table-panel"><div className="panel-head"><div><h3>فهرست پرسنل</h3><p>{formatNumber(personnel.filter((person) => Boolean(person.isActive)).length)} فعال · {formatNumber(personnel.filter((person) => !person.isActive).length)} بایگانی‌شده</p></div></div><div className="responsive-table"><table><thead><tr><th>شماره</th><th>نام</th><th>واحد / سمت</th><th>شیفت</th><th>مسیر سرویس</th><th>وضعیت</th>{permissions.canEditPersonnel && <th>عملیات</th>}</tr></thead><tbody>{personnel.map((person) => <tr key={person.id}><td>{person.personnelNo}</td><td><b>{person.fullName}</b></td><td>{person.department}<small className="table-subline">{person.jobTitle}</small></td><td>{shifts.find((shift) => shift.id === person.defaultShiftId)?.name || "—"}</td><td>{person.serviceRoute || "—"}</td><td><span className={`status ${person.isActive ? "done" : "pending"}`}>{person.isActive ? "فعال" : "بایگانی‌شده"}</span></td>{permissions.canEditPersonnel && <td><div className="row-actions"><button className="row-edit" type="button" onClick={() => setSelectedPerson(person)}>ویرایش</button><button className={person.isActive ? "row-delete" : "secondary"} type="button" disabled={saving} onClick={() => void changePersonnelArchive(person)}>{person.isActive ? "بایگانی" : "بازگردانی"}</button></div></td>}</tr>)}</tbody></table></div></article></>}
    {tab === "shifts" && <><form key={selectedShift?.id || "new-shift"} className="panel warehouse-form" onSubmit={saveShift}><div className="panel-head"><div><h3>{selectedShift ? "ویرایش شیفت" : "تعریف شیفت"}</h3><p>ساعت شروع، پایان و استراحت برای فرم‌های روزانه استفاده می‌شود.</p></div></div><div className="fields four"><label>کد<input name="code" defaultValue={selectedShift?.code} required /></label><label>نام<input name="name" defaultValue={selectedShift?.name} required /></label><label>شروع<input name="startTime" type="time" defaultValue={selectedShift?.startTime || "07:00"} required /></label><label>پایان<input name="endTime" type="time" defaultValue={selectedShift?.endTime || "17:00"} required /></label><label>استراحت (دقیقه)<input name="breakMinutes" type="number" min="0" defaultValue={selectedShift?.breakMinutes ?? 90} /></label><label className="inline-check"><input name="isActive" type="checkbox" defaultChecked={selectedShift ? Boolean(selectedShift.isActive) : true} /> فعال</label></div><div className="form-actions"><button className="primary" disabled={saving}>ذخیره شیفت</button></div></form><article className="panel table-panel"><div className="responsive-table"><table><thead><tr><th>کد</th><th>نام</th><th>شروع</th><th>پایان</th><th>استراحت</th><th>عملیات</th></tr></thead><tbody>{shifts.map((shift) => <tr key={shift.id}><td>{shift.code}</td><td>{shift.name}</td><td>{shift.startTime}</td><td>{shift.endTime}</td><td>{formatNumber(shift.breakMinutes)} دقیقه</td><td><button type="button" className="row-edit" onClick={() => setSelectedShift(shift)}>ویرایش</button></td></tr>)}</tbody></table></div></article></>}
    {tab === "payroll" && <><form key={selectedEntry?.id || "new-payroll"} className="panel warehouse-form" onSubmit={savePayroll}><div className="panel-head"><div><h3>{selectedEntry ? "ویرایش ردیف حقوق" : "ثبت کارکرد و حقوق ماهانه"}</h3><p>مبالغ پایه پس از دریافت لیست حقوقی نهایی تکمیل می‌شوند؛ همه تغییرات در ممیزی می‌مانند.</p></div></div><div className="fields four"><label>دوره<input name="periodLabel" value={selectedEntry?.periodLabel || periodLabel} onChange={(event) => setPeriodLabel(event.target.value)} placeholder="۱۴۰۵/۰۵" required /></label><label>پرسنل<select name="personnelId" defaultValue={selectedEntry?.personnelId || ""} required><option value="">انتخاب پرسنل</option>{personnel.filter((person) => Boolean(person.isActive)).map((person) => <option value={person.id} key={person.id}>{person.fullName} · {person.personnelNo}</option>)}</select></label><label>روزهای کارکرد<input name="workDays" type="number" min="0" step="0.5" defaultValue={selectedEntry?.workDays || 0} /></label><label>حقوق پایه<input name="baseSalary" type="number" min="0" defaultValue={selectedEntry?.baseSalary || 0} /></label><label>اضافه‌کار (دقیقه)<input name="overtimeMinutes" type="number" min="0" defaultValue={selectedEntry?.overtimeMinutes || 0} /></label><label>مبلغ اضافه‌کار<input name="overtimeAmount" type="number" min="0" defaultValue={selectedEntry?.overtimeAmount || 0} /></label><label>کسرکار (دقیقه)<input name="undertimeMinutes" type="number" min="0" defaultValue={selectedEntry?.undertimeMinutes || 0} /></label><label>مبلغ کسرکار<input name="undertimeAmount" type="number" min="0" defaultValue={selectedEntry?.undertimeAmount || 0} /></label><label>هزینه ناهار<input name="lunchCost" type="number" min="0" defaultValue={selectedEntry?.lunchCost || 0} /></label><label>جریمه انضباطی<input name="disciplinaryFine" type="number" min="0" defaultValue={selectedEntry?.disciplinaryFine || 0} /></label><label>پاداش عملکرد<input name="performanceReward" type="number" min="0" defaultValue={selectedEntry?.performanceReward || 0} /></label><label>کسر مساعده<input name="advanceDeduction" type="number" min="0" defaultValue={selectedEntry?.advanceDeduction || 0} /></label><label>چندمین مساعده سال<input name="advanceSequence" type="number" min="0" defaultValue={selectedEntry?.advanceSequence || 0} /></label><label>بیمه<input name="insuranceDeduction" type="number" min="0" defaultValue={selectedEntry?.insuranceDeduction || 0} /></label><label>مالیات<input name="taxDeduction" type="number" min="0" defaultValue={selectedEntry?.taxDeduction || 0} /></label><label>سایر مزایا<input name="otherEarnings" type="number" min="0" defaultValue={selectedEntry?.otherEarnings || 0} /></label><label>سایر کسورات<input name="otherDeductions" type="number" min="0" defaultValue={selectedEntry?.otherDeductions || 0} /></label><label>هزینه سرویس راننده<input name="serviceDriverCost" type="number" min="0" defaultValue={selectedEntry?.serviceDriverCost || 0} /></label></div><label className="full-field">توضیحات<textarea name="notes" defaultValue={selectedEntry?.notes} /></label><div className="form-actions"><button className="primary" disabled={saving}>ذخیره ردیف حقوق</button></div></form><article className="panel table-panel"><div className="panel-head"><label>نمایش دوره<input value={periodLabel} onChange={(event) => setPeriodLabel(event.target.value)} /></label><span className="badge blue">{formatNumber(visibleEntries.length)} نفر</span></div><div className="responsive-table"><table><thead><tr><th>پرسنل</th><th>کارکرد</th><th>اضافه‌کار</th><th>کسرکار</th><th>پاداش</th><th>مساعده</th><th>ناخالص</th><th>کسورات</th><th>خالص</th><th>عملیات</th></tr></thead><tbody>{visibleEntries.length ? visibleEntries.map((entry) => <tr key={entry.id}><td><b>{entry.personnelName}</b><small className="table-subline">{entry.periodLabel}</small></td><td>{entry.workDays.toLocaleString("fa-IR")}</td><td>{formatNumber(entry.overtimeMinutes)} دقیقه</td><td>{formatNumber(entry.undertimeMinutes)} دقیقه</td><td>{formatNumber(entry.performanceReward)}</td><td>{formatNumber(entry.advanceDeduction)}<small className="table-subline">نوبت {formatNumber(entry.advanceSequence)}</small></td><td>{formatNumber(entry.grossPay)}</td><td>{formatNumber(entry.totalDeductions)}</td><td className="green-text">{formatNumber(entry.netPay)}</td><td><button type="button" className="row-edit" onClick={() => { setSelectedEntry(entry); setPeriodLabel(entry.periodLabel); }}>ویرایش</button></td></tr>) : <tr><td colSpan={10} className="empty-cell">برای این دوره ردیفی ثبت نشده است.</td></tr>}</tbody></table></div></article></>}
  </section>;
}

function BackupRestoreView() {
  const [history, setHistory] = useState<BackupHistory[]>([]);
  const [backupFile, setBackupFile] = useState<{ name: string; data: unknown } | null>(null);
  const [resetToken, setResetToken] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async (announce = false) => {
    setRefreshing(true); setError(""); if (announce) setMessage("");
    try {
      const response = await fetch(`/api/admin/backups?refresh=${Date.now()}`, { cache: "no-store", headers: { Accept: "application/json" } });
      const data = await response.json() as { history?: BackupHistory[]; error?: string };
      if (!response.ok) throw new Error(data.error || "دریافت تاریخچه انجام نشد.");
      setHistory(data.history || []);
      if (announce) setMessage(`تاریخچه به‌روز شد؛ ${formatNumber(data.history?.length || 0)} رویداد نمایش داده می‌شود.`);
    } catch (loadError) { setError(loadError instanceof Error ? loadError.message : "دریافت تاریخچه انجام نشد."); }
    finally { setRefreshing(false); }
  }, []);
  useEffect(() => { void load(false); }, [load]);
  const download = async () => {
    setSaving(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/backups?action=export", { cache: "no-store" });
      const data = await response.json() as { backup?: unknown; fileName?: string; resetToken?: string; history?: BackupHistory[]; error?: string };
      if (!response.ok || !data.backup || !data.resetToken) throw new Error(data.error || "تهیه پشتیبان انجام نشد.");
      const fileName = data.fileName || `BPA-ERP-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const url = URL.createObjectURL(new Blob([JSON.stringify(data.backup, null, 2)], { type: "application/json;charset=utf-8" }));
      const link = document.createElement("a"); link.href = url; link.download = fileName; link.click(); URL.revokeObjectURL(url);
      setResetToken(data.resetToken); setHistory(data.history || []); setMessage("پشتیبان فعلی دانلود شد؛ مجوز بازیابی تا ۳۰ دقیقه فعال است.");
    } catch (downloadError) { setError(downloadError instanceof Error ? downloadError.message : "تهیه پشتیبان انجام نشد."); }
    finally { setSaving(false); }
  };
  const chooseFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; setError(""); setMessage(""); setBackupFile(null);
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as { system?: string; format?: string };
      if (parsed.system !== "BPA ERP" || parsed.format !== "bpa-backup-v1") throw new Error("این فایل پشتیبان معتبر BPA ERP نیست.");
      setBackupFile({ name: file.name, data: parsed }); setMessage("فایل معتبر است؛ قبل از بازیابی از وضعیت فعلی پشتیبان بگیرید.");
    } catch (fileError) { setError(fileError instanceof Error ? fileError.message : "خواندن فایل انجام نشد."); }
  };
  const chooseStoredBackup = async (key: string) => {
    setSaving(true); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/admin/backups?action=stored&key=${encodeURIComponent(key)}`, { cache: "no-store" });
      const data = await response.json() as { backup?: unknown; fileName?: string; resetToken?: string; history?: BackupHistory[]; error?: string };
      if (!response.ok || !data.backup || !data.resetToken) throw new Error(data.error || "خواندن نسخه خودکار انجام نشد.");
      setBackupFile({ name: data.fileName || key, data: data.backup }); setResetToken(data.resetToken); await load(false);
      setMessage("نسخه ذخیره‌شده انتخاب شد؛ دکمه بازیابی امن را بزنید.");
    } catch (storedError) { setError(storedError instanceof Error ? storedError.message : "خواندن نسخه خودکار انجام نشد."); }
    finally { setSaving(false); }
  };
  const restore = async () => {
    if (!backupFile) return;
    if (!resetToken) { setError("ابتدا دکمه «پشتیبان‌گیری از وضعیت فعلی» را بزنید."); return; }
    const confirmation = window.prompt("برای بازیابی عبارت «بازیابی BPA» را دقیق وارد کنید."); if (confirmation === null) return;
    if (!window.confirm("داده‌های فعلی با محتوای فایل جایگزین می‌شوند. ادامه می‌دهید؟")) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/backups", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "restore", confirmation, resetToken, fileName: backupFile.name, backup: backupFile.data }) });
      const data = await response.json() as { restored?: boolean; tableCount?: number; recordCount?: number; history?: BackupHistory[]; error?: string };
      if (!response.ok || !data.restored) throw new Error(data.error || "بازیابی انجام نشد.");
      setHistory(data.history || []); setResetToken(""); setBackupFile(null); setMessage(`${formatNumber(data.recordCount || 0)} رکورد از ${formatNumber(data.tableCount || 0)} جدول بازیابی شد.`);
    } catch (restoreError) { setError(restoreError instanceof Error ? restoreError.message : "بازیابی انجام نشد."); }
    finally { setSaving(false); }
  };
  return <section className="backup-page"><div className="welcome-row compact"><div><p className="eyebrow">تنظیمات · نگهداری اطلاعات</p><h1>پشتیبان‌گیری و بازیابی</h1><p className="muted">تعاریف و داده‌های عملیاتی در فایل JSON ذخیره می‌شوند؛ حساب کاربران، PIN و نشست‌های ورود وارد فایل نمی‌شوند.</p></div><span className="revision-chip">بازیابی کنترل‌شده</span></div>
    {(error || message) && <div className={error ? "form-error" : "notice"}>{!error && <div className="pulse" />}<span>{error || message}</span></div>}
    <div className="notice"><span>✓</span><b>پشتیبان خودکار هر روز ساعت ۰۰:۳۰ به وقت ایران در فضای خصوصی R2 ذخیره می‌شود و فقط ۷ نسخه روزانه آخر باقی می‌ماند.</b></div>
    <article className="panel"><div className="panel-head"><div><h3>انتخاب نسخه ذخیره‌شده برای بازیابی</h3><p>نسخه روزانه یا دستی را انتخاب کنید؛ پس از اعتبارسنجی، دکمه «بازیابی امن» فعال می‌شود.</p></div></div><div className="row-actions">{history.filter((row) => row.fileName.startsWith("backups/") && ["auto_export", "export"].includes(row.action)).slice(0, 10).map((row) => <button type="button" className="secondary" disabled={saving} key={row.id} onClick={() => void chooseStoredBackup(row.fileName)}>{row.action === "auto_export" ? "خودکار" : "دستی"} · {normalizeJalaliDate(row.createdAt)}</button>)}{!history.some((row) => row.fileName.startsWith("backups/") && ["auto_export", "export"].includes(row.action)) && <span className="muted">هنوز نسخه ذخیره‌شده‌ای وجود ندارد.</span>}</div></article>
    <div className="backup-actions"><article className="panel"><span>۱</span><div><h3>پشتیبان‌گیری دستی</h3><p>نسخه کامل تعاریف و داده‌های عملیاتی هم دانلود و هم در فضای خصوصی ذخیره می‌شود.</p><button type="button" className="primary" disabled={saving} onClick={() => void download()}>⇩ پشتیبان‌گیری از وضعیت فعلی</button></div></article><article className="panel"><span>۲</span><div><h3>انتخاب فایل بازیابی</h3><p>فقط فایل‌های ساخته‌شده توسط همین بخش پذیرفته می‌شوند.</p><label className="backup-file">انتخاب فایل JSON<input type="file" accept=".json,application/json" onChange={(event) => void chooseFile(event)} /></label>{backupFile && <small>{backupFile.name}</small>}</div></article><article className="panel danger"><span>۳</span><div><h3>بازیابی امن</h3><p>ابتدا پشتیبان فعلی بگیرید؛ سپس فایل با دو تأیید جایگزین می‌شود.</p><button type="button" className="row-delete" disabled={saving || !backupFile || !resetToken} onClick={() => void restore()}>بازیابی فایل انتخاب‌شده</button></div></article></div>
    <article className="panel table-panel"><div className="panel-head"><div><h3>تاریخچه پشتیبان و بازیابی</h3><p>نام کاربر، زمان، تعداد جدول و رکورد ثبت می‌شود. از همین جدول هم می‌توانید نسخه را انتخاب کنید.</p></div><button type="button" className="secondary" disabled={refreshing} onClick={() => void load(true)}>{refreshing ? "در حال به‌روزرسانی…" : "↻ به‌روزرسانی"}</button></div><div className="responsive-table"><table><thead><tr><th>زمان</th><th>عملیات</th><th>فایل</th><th>جدول</th><th>رکورد</th><th>کاربر</th><th>شرح</th><th>بازیابی</th></tr></thead><tbody>{history.length ? history.map((row) => <tr key={row.id}><td>{normalizeJalaliDate(row.createdAt)}</td><td><span className={`status ${row.action === "restore" ? "pending" : "done"}`}>{row.action === "restore" ? "بازیابی" : row.action === "auto_export" ? "خودکار روزانه" : "پشتیبان دستی"}</span></td><td>{row.fileName || "—"}</td><td>{formatNumber(row.tableCount)}</td><td>{formatNumber(row.recordCount)}</td><td>{row.createdByName}</td><td>{row.detail}</td><td>{row.fileName.startsWith("backups/") && ["auto_export", "export"].includes(row.action) ? <button type="button" className="row-edit" disabled={saving} onClick={() => void chooseStoredBackup(row.fileName)}>انتخاب</button> : "—"}</td></tr>) : <tr><td colSpan={8} className="empty-cell">هنوز پشتیبان ثبت‌شده‌ای وجود ندارد.</td></tr>}</tbody></table></div></article>
  </section>;
}

function ChatView({ currentUser, users, initialMode }: { currentUser: FactoryUser; users: FactoryUser[]; initialMode: ChatMode }) {
  const [mode, setMode] = useState<ChatMode>(initialMode);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [availableUsers, setAvailableUsers] = useState<FactoryUser[]>(users);
  const [selectedId, setSelectedId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [spaceTitle, setSpaceTitle] = useState("");
  const [spaceDescription, setSpaceDescription] = useState("");
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [attachment, setAttachment] = useState<{ name: string; type: string; data: string } | null>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const labels: Record<ChatMode, string> = { direct: "چت شخصی", group: "گروه‌ها", channel: "کانال‌ها" };
  const filtered = conversations.filter((item) => item.type === mode && (!search.trim() || conversationTitle(item).includes(search.trim())));
  const selected = conversations.find((item) => item.id === selectedId);

  function conversationTitle(item: ChatConversation) {
    if (item.type !== "direct") return item.title;
    return item.members.find((member) => member.userId !== currentUser.id)?.displayName || "گفت‌وگوی شخصی";
  }
  function conversationAvatarKey(item: ChatConversation) {
    if (item.type !== "direct") return undefined;
    return item.members.find((member) => member.userId !== currentUser.id)?.avatarKey;
  }
  function directLastSeen(item: ChatConversation) {
    const person = item.members.find((member) => member.userId !== currentUser.id);
    if (!person?.lastSeenAt) return "آخرین بازدید ثبت نشده";
    const seenAt = new Date(person.lastSeenAt.includes("T") ? person.lastSeenAt : `${person.lastSeenAt.replace(" ", "T")}Z`);
    const minutes = Math.max(0, Math.floor((Date.now() - seenAt.getTime()) / 60000));
    if (minutes < 2) return "آنلاین";
    if (minutes < 60) return `${formatNumber(minutes)} دقیقه پیش اینجا بود`;
    if (minutes < 1440) return `${formatNumber(Math.floor(minutes / 60))} ساعت پیش اینجا بود`;
    return `آخرین بازدید: ${normalizeJalaliDate(person.lastSeenAt)}`;
  }

  const loadList = useCallback(async () => {
    const response = await fetch("/api/chat", { cache: "no-store" });
    const data = await response.json() as { conversations?: ChatConversation[]; users?: FactoryUser[]; error?: string };
    if (!response.ok) { setError(data.error || "دریافت گفت‌وگوها انجام نشد."); return; }
    setConversations(data.conversations || []);
    setAvailableUsers(data.users || users);
  }, [users]);

  const loadMessages = useCallback(async (conversationId: string, quiet = false) => {
    if (!conversationId) { setMessages([]); return; }
    const response = await fetch(`/api/chat?conversationId=${encodeURIComponent(conversationId)}`, { cache: "no-store" });
    const data = await response.json() as { messages?: ChatMessage[]; error?: string };
    if (!response.ok) { if (!quiet) setError(data.error || "دریافت پیام‌ها انجام نشد."); return; }
    setMessages(data.messages || []);
    if (!quiet) await loadList();
  }, [loadList]);

  useEffect(() => { setMode(initialMode); setSelectedId(""); setShowCreate(false); }, [initialMode]);
  useEffect(() => { void loadList(); }, [loadList]);
  useEffect(() => {
    const first = conversations.find((item) => item.type === mode);
    if (!conversations.some((item) => item.id === selectedId && item.type === mode)) setSelectedId(first?.id || "");
  }, [conversations, mode, selectedId]);
  useEffect(() => {
    if (!selectedId) { setMessages([]); return; }
    void loadMessages(selectedId);
    const timer = window.setInterval(() => void loadMessages(selectedId, true), 2500);
    return () => window.clearInterval(timer);
  }, [loadMessages, selectedId]);
  useEffect(() => {
    const handleEnter = (event: KeyboardEvent) => {
      const target = event.target as HTMLTextAreaElement | null;
      if (event.key === "Enter" && !event.shiftKey && target?.closest(".chat-compose")) { event.preventDefault(); target.form?.requestSubmit(); }
    };
    document.addEventListener("keydown", handleEnter);
    return () => document.removeEventListener("keydown", handleEnter);
  }, []);

  const post = async (body: Record<string, unknown>) => {
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json() as { conversations?: ChatConversation[]; messages?: ChatMessage[]; conversationId?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "عملیات گفت‌وگو انجام نشد.");
      if (data.conversations) setConversations(data.conversations);
      if (data.messages) setMessages(data.messages);
      if (data.conversationId) setSelectedId(data.conversationId);
      return true;
    } catch (postError) { setError(postError instanceof Error ? postError.message : "عملیات گفت‌وگو انجام نشد."); return false; }
    finally { setSaving(false); }
  };

  const chooseAttachment = async (file?: File) => {
    if (!file) return;
    if (!selectedId) { setError("ابتدا یک گفت‌وگو را انتخاب کنید."); return; }
    setUploadingAttachment(true); setError("");
    try { setAttachment(await uploadPrivateAttachment(file, "chat", selectedId)); }
    catch (uploadError) { setAttachment(null); if (attachmentInputRef.current) attachmentInputRef.current.value = ""; setError(uploadError instanceof Error ? uploadError.message : "بارگذاری فایل انجام نشد."); }
    finally { setUploadingAttachment(false); }
  };
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!selectedId || (!draft.trim() && !attachment)) return;
    if (await post({ action: "send", conversationId: selectedId, body: draft, attachment })) { setDraft(""); setAttachment(null); if (attachmentInputRef.current) attachmentInputRef.current.value = ""; await loadMessages(selectedId, true); }
  };
  const createDirect = async (userId: string) => {
    if (!userId) return; if (await post({ action: "create-direct", otherUserId: userId })) setShowCreate(false);
  };
  const createSpace = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (await post({ action: "create-space", type: mode, title: spaceTitle, description: spaceDescription, memberUserIds: selectedMembers })) {
      setSpaceTitle(""); setSpaceDescription(""); setSelectedMembers([]); setShowCreate(false);
    }
  };
  const editMessage = async (message: ChatMessage) => {
    const body = window.prompt("متن اصلاح‌شده پیام:", message.body); if (body === null || !body.trim()) return;
    await post({ action: "edit-message", conversationId: selectedId, messageId: message.id, body });
  };
  const deleteMessage = async (message: ChatMessage) => {
    if (!window.confirm("این پیام حذف شود؟ سابقه حذف با نام کاربر و زمان ثبت می‌شود.")) return;
    await post({ action: "delete-message", conversationId: selectedId, messageId: message.id });
  };

  return <section className="chat-page"><div className="welcome-row compact"><div><p className="eyebrow">ارتباطات داخلی کارخانه</p><h1>گفت‌وگوی سازمانی</h1><p className="muted">پیام شخصی، هماهنگی گروهی و اطلاع‌رسانی کانال‌ها در یک فضای متمرکز و قابل‌کنترل.</p></div><button type="button" className="primary" onClick={() => setShowCreate((value) => !value)}>＋ {mode === "direct" ? "گفت‌وگوی جدید" : mode === "group" ? "گروه جدید" : "کانال جدید"}</button></div>
    <div className="chat-mode-tabs">{(["direct", "group", "channel"] as ChatMode[]).map((item) => <button type="button" className={mode === item ? "active" : ""} key={item} onClick={() => { setMode(item); setShowCreate(false); }}>{labels[item]}<small>{formatNumber(conversations.filter((conversation) => conversation.type === item).length)}</small></button>)}</div>
    {showCreate && <article className="panel chat-create-panel">{mode === "direct" ? <div className="fields two"><label>انتخاب همکار<select defaultValue="" onChange={(event) => void createDirect(event.target.value)}><option value="">نام همکار را انتخاب کنید</option>{availableUsers.filter((user) => user.id !== currentUser.id).map((user) => <option value={user.id} key={user.id}>{user.displayName} · {user.roleTitle}</option>)}</select></label><div className="chat-create-help"><b>چت شخصی</b><span>اگر قبلاً گفت‌وگویی وجود داشته باشد، همان سابقه باز می‌شود.</span></div></div> : <form onSubmit={createSpace}><div className="fields two"><label>نام {mode === "group" ? "گروه" : "کانال"}<input value={spaceTitle} onChange={(event) => setSpaceTitle(event.target.value)} required /></label><label>توضیحات<input value={spaceDescription} onChange={(event) => setSpaceDescription(event.target.value)} /></label></div><div className="chat-member-picker"><b>اعضا</b>{availableUsers.filter((user) => user.id !== currentUser.id).map((user) => <label key={user.id}><input type="checkbox" checked={selectedMembers.includes(user.id)} onChange={(event) => setSelectedMembers((current) => event.target.checked ? [...current, user.id] : current.filter((id) => id !== user.id))} /><span>{user.displayName}<small>{user.roleTitle}</small></span></label>)}</div><div className="form-actions"><button className="primary" disabled={saving}>ساخت {mode === "group" ? "گروه" : "کانال"}</button></div></form>}</article>}
    {error && <div className="form-error">{error}</div>}
    <div className="chat-layout panel"><aside className="chat-list"><label className="chat-search">جست‌وجو<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="نام یا عنوان…" /></label><div>{filtered.length ? filtered.map((conversation) => <button type="button" className={selectedId === conversation.id ? "active" : ""} key={conversation.id} onClick={() => setSelectedId(conversation.id)}><UserAvatar name={conversationTitle(conversation)} avatarKey={conversationAvatarKey(conversation)} /><span><b>{conversationTitle(conversation)}</b><small>{conversation.type === "direct" ? directLastSeen(conversation) : conversation.lastSender ? `${conversation.lastSender}: ${conversation.lastMessage || "پیام حذف‌شده"}` : conversation.description || "هنوز پیامی ثبت نشده"}</small></span>{Number(conversation.unreadCount) > 0 && <i>{formatNumber(conversation.unreadCount)}</i>}</button>) : <p className="chat-empty">در این بخش گفت‌وگویی ندارید.</p>}</div></aside>
      <div className="chat-room">{selected ? <><header><div><UserAvatar name={conversationTitle(selected)} avatarKey={conversationAvatarKey(selected)} large /><span><b>{conversationTitle(selected)}</b><small>{selected.type === "direct" ? directLastSeen(selected) : `${formatNumber(selected.members.length)} عضو · ${selected.type === "channel" ? "کانال اطلاع‌رسانی" : "گروه کاری"}`}</small></span></div></header><div className="chat-messages">{messages.length ? messages.map((message) => { const attachmentHref = message.attachmentData.startsWith("r2:") ? `/api/files?key=${encodeURIComponent(message.attachmentData.slice(3))}` : message.attachmentData; return <div className={`chat-bubble ${message.senderUserId === currentUser.id ? "mine" : ""} ${message.deletedAt ? "deleted" : ""}`} key={message.id}><div><b>{message.senderName}</b><time>{normalizeJalaliDate(message.createdAt)}</time></div><p>{message.deletedAt ? "این پیام حذف شده است." : message.body}</p>{!message.deletedAt && message.attachmentData && <a className="chat-attachment" href={attachmentHref} download={message.attachmentName || "پیوست"}>📎 {message.attachmentName || "دانلود پیوست"}</a>}{message.editedAt && !message.deletedAt && <small>ویرایش‌شده</small>}{message.senderUserId === currentUser.id && !message.deletedAt && <span className="chat-message-actions"><button type="button" onClick={() => void editMessage(message)}>ویرایش</button><button type="button" onClick={() => void deleteMessage(message)}>حذف</button></span>}</div>; }) : <div className="chat-welcome"><b>شروع گفت‌وگو</b><span>اولین پیام را برای این {selected.type === "channel" ? "کانال" : "گفت‌وگو"} ارسال کنید.</span></div>}</div><form className="chat-compose" onSubmit={send}><textarea value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={selected.type === "channel" && !["owner", "admin"].includes(selected.currentRole) ? "این کانال فقط برای مطالعه است." : "پیام خود را بنویسید…"} disabled={selected.type === "channel" && !["owner", "admin"].includes(selected.currentRole)} /><input ref={attachmentInputRef} className="chat-file-input" type="file" onChange={(event) => void chooseAttachment(event.target.files?.[0])} disabled={uploadingAttachment || (selected.type === "channel" && !["owner", "admin"].includes(selected.currentRole))} /><button type="button" className="chat-attachment-button" onClick={() => attachmentInputRef.current?.click()} disabled={uploadingAttachment || (selected.type === "channel" && !["owner", "admin"].includes(selected.currentRole))} title="پیوست فایل تا ۵۰ مگابایت">📎</button>{uploadingAttachment ? <span className="chat-attachment-preview">در حال بارگذاری…</span> : attachment && <span className="chat-attachment-preview">📎 {attachment.name}<button type="button" onClick={() => { setAttachment(null); if (attachmentInputRef.current) attachmentInputRef.current.value = ""; }}>×</button></span>}<button className="primary" disabled={saving || uploadingAttachment || (!draft.trim() && !attachment) || (selected.type === "channel" && !["owner", "admin"].includes(selected.currentRole))}>ارسال</button></form></> : <div className="chat-welcome"><b>{labels[mode]}</b><span>یک گفت‌وگو را انتخاب یا مورد جدید ایجاد کنید.</span></div>}</div>
    </div></section>;
}

export default function Home() {
  const [loggedIn, setLoggedIn] = useState(false);
  const [view, setView] = useState<View>("dashboard");
  const [warehouseSection, setWarehouseSection] = useState("stock");
  const [purchaseSection, setPurchaseSection] = useState("requests");
  const [reportSection, setReportSection] = useState<ManagementReportTab>("production");
  const [chatSection, setChatSection] = useState<ChatMode>("direct");
  const [currentUser, setCurrentUser] = useState<FactoryUser | null>(null);
  const [users, setUsers] = useState<FactoryUser[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  useEffect(() => {
    const applyUrlView = () => { const requested = new URLSearchParams(window.location.search).get("view") as View | null; if (requested && navItems.some((item) => item.id === requested)) setView(requested); };
    applyUrlView(); window.addEventListener("popstate", applyUrlView); return () => window.removeEventListener("popstate", applyUrlView);
  }, []);
  const [records, setRecords] = useState<ModuleRecord[]>([]);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [plans, setPlans] = useState<ProductionPlanRecord[]>([]);
  const [productionOrders, setProductionOrders] = useState<ProductionOrder[]>([]);
  const [cleanroomRequests, setCleanroomRequests] = useState<CleanroomMaterialRequest[]>([]);
  const [cleanroomRequestHistory, setCleanroomRequestHistory] = useState<CleanroomRequestHistory[]>([]);
  const [plansLoading, setPlansLoading] = useState(false);
  const [workflowRecords, setWorkflowRecords] = useState<WorkflowRecord[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [inventoryCatalogItems, setInventoryCatalogItems] = useState<InventoryCatalogItem[]>([]);
  const [inventoryMovements, setInventoryMovements] = useState<InventoryMovement[]>([]);
  const [purchaseRequests, setPurchaseRequests] = useState<PurchaseRequest[]>([]);
  const [purchaseHistory, setPurchaseHistory] = useState<PurchaseHistory[]>([]);
  const [formCorrections, setFormCorrections] = useState<FormCorrection[]>([]);
  const [warehouseTransfers, setWarehouseTransfers] = useState<WarehouseTransfer[]>([]);
  const [qualityReleases, setQualityReleases] = useState<QualityRelease[]>([]);
  const [packagingSources, setPackagingSources] = useState<PackagingSource[]>([]);
  const [packagingBatches, setPackagingBatches] = useState<PackagingBatch[]>([]);
  const [sterileDispatchItems, setSterileDispatchItems] = useState<InventoryItem[]>([]);
  const [sterileDispatches, setSterileDispatches] = useState<SterileDispatch[]>([]);
  const [canCreateSterileDispatch, setCanCreateSterileDispatch] = useState(false);
  const [userNotifications, setUserNotifications] = useState<UserNotification[]>([]);
  const [injectionWeeklyPlans, setInjectionWeeklyPlans] = useState<InjectionWeeklyPlan[]>([]);
  const [warehousePermissions, setWarehousePermissions] = useState<WarehousePermissions>({ canManage: false, canMove: false });
  const [warehouseAccesses, setWarehouseAccesses] = useState<WarehouseAccess[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<CatalogProduct[]>([]);
  const [bomRevisions, setBomRevisions] = useState<BomRevision[]>([]);
  const [bomLines, setBomLines] = useState<BomLine[]>([]);
  const [clock, setClock] = useState(() => new Date());
  const today = useMemo(() => {
    const parts = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).formatToParts(clock);
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value || "";
    return `${part("weekday")} ${part("day")} ${part("month")} ${part("year")}`;
  }, [clock]);
  const currentTime = useMemo(() => new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(clock), [clock]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    void (async () => {
      const sessionResponse = await fetch("/api/auth/me", { cache: "no-store" });
      if (sessionResponse.ok) {
        const sessionData = await sessionResponse.json() as { user?: FactoryUser };
        if (sessionData.user) {
          setCurrentUser(sessionData.user);
          const requestedView = new URLSearchParams(window.location.search).get("view") as View | null;
          setView(sessionData.user.mustChangePin ? "profile" : requestedView && navItems.some((item) => item.id === requestedView) ? requestedView : "dashboard");
          setLoggedIn(true);
        }
      }
    })();
  }, []);

  const refreshUsers = useCallback(async () => {
    const response = await fetch("/api/admin/users", { cache: "no-store" });
    const data = await response.json() as { users?: FactoryUser[] };
    if (response.ok) setUsers(data.users ?? []);
  }, []);

  const refreshRecords = useCallback(async () => {
    setRecordsLoading(true);
    try {
      const response = await fetch("/api/module-records", { cache: "no-store" });
      const data = await response.json() as { records?: ModuleRecord[] };
      if (response.ok) setRecords(data.records ?? []);
    } finally {
      setRecordsLoading(false);
    }
  }, []);

  const refreshPlans = useCallback(async () => {
    setPlansLoading(true);
    try {
      const response = await fetch("/api/production-plans", { cache: "no-store" });
      const data = await response.json() as { plans?: ProductionPlanRecord[] };
      if (response.ok) setPlans(data.plans ?? []);
    } finally {
      setPlansLoading(false);
    }
  }, []);

  const refreshProductionOrders = useCallback(async () => {
    const response = await fetch("/api/production-orders", { cache: "no-store" });
    const data = await response.json() as { orders?: ProductionOrder[] };
    if (response.ok) setProductionOrders(data.orders ?? []);
  }, []);

  const refreshCleanroomRequests = useCallback(async () => {
    const response = await fetch("/api/cleanroom-material-requests", { cache: "no-store" });
    const data = await response.json() as { requests?: CleanroomMaterialRequest[]; history?: CleanroomRequestHistory[] };
    if (response.ok) { setCleanroomRequests(data.requests ?? []); setCleanroomRequestHistory(data.history ?? []); }
  }, []);

  const refreshWorkflowRecords = useCallback(async () => {
    const response = await fetch("/api/workflow-records", { cache: "no-store" });
    const data = await response.json() as { records?: WorkflowRecord[] };
    if (response.ok) setWorkflowRecords(data.records ?? []);
  }, []);

  const refreshWarehouses = useCallback(async () => {
    const response = await fetch("/api/warehouses", { cache: "no-store" });
    const data = await response.json() as { warehouses?: Warehouse[]; items?: InventoryItem[]; catalogItems?: InventoryCatalogItem[]; movements?: InventoryMovement[]; accesses?: WarehouseAccess[]; permissions?: WarehousePermissions };
    if (response.ok) {
      setWarehouses(data.warehouses ?? []);
      setInventoryItems(data.items ?? []);
      setInventoryCatalogItems(data.catalogItems ?? []);
      setInventoryMovements(data.movements ?? []);
      setWarehousePermissions(data.permissions ?? { canManage: false, canMove: false });
      setWarehouseAccesses(data.accesses ?? []);
    }
  }, []);

  const refreshCatalog = useCallback(async () => {
    const response = await fetch("/api/catalog", { cache: "no-store" });
    const data = await response.json() as { products?: CatalogProduct[]; revisions?: BomRevision[]; lines?: BomLine[] };
    if (response.ok) { setCatalogProducts(data.products ?? []); setBomRevisions(data.revisions ?? []); setBomLines(data.lines ?? []); }
  }, []);

  const refreshPurchaseRequests = useCallback(async () => {
    const response = await fetch("/api/purchase-requests", { cache: "no-store" });
    const data = await response.json() as { requests?: PurchaseRequest[]; history?: PurchaseHistory[] };
    if (response.ok) { setPurchaseRequests(data.requests ?? []); setPurchaseHistory(data.history ?? []); }
  }, []);

  const refreshCorrections = useCallback(async () => {
    const response = await fetch("/api/form-corrections", { cache: "no-store" });
    const data = await response.json() as { corrections?: FormCorrection[] };
    if (response.ok) setFormCorrections(data.corrections ?? []);
  }, []);

  const refreshWarehouseTransfers = useCallback(async () => {
    const response = await fetch("/api/warehouse-transfers", { cache: "no-store" });
    const data = await response.json() as { transfers?: WarehouseTransfer[] };
    if (response.ok) setWarehouseTransfers(data.transfers ?? []);
  }, []);

  const refreshQualityReleases = useCallback(async () => {
    const response = await fetch("/api/quality-releases", { cache: "no-store" });
    const data = await response.json() as { releases?: QualityRelease[] };
    if (response.ok) setQualityReleases(data.releases ?? []);
  }, []);

  const refreshPackaging = useCallback(async () => {
    const response = await fetch("/api/packaging-batches", { cache: "no-store" });
    const data = await response.json() as { sources?: PackagingSource[]; batches?: PackagingBatch[] };
    if (response.ok) { setPackagingSources(data.sources ?? []); setPackagingBatches(data.batches ?? []); }
  }, []);

  const refreshSterileDispatches = useCallback(async () => {
    const response = await fetch("/api/sterile-dispatches", { cache: "no-store" });
    const data = await response.json() as { items?: InventoryItem[]; dispatches?: SterileDispatch[]; permissions?: { canCreate?: boolean } };
    if (response.ok) {
      setSterileDispatchItems(data.items ?? []);
      setSterileDispatches(data.dispatches ?? []);
      setCanCreateSterileDispatch(Boolean(data.permissions?.canCreate));
    }
  }, []);

  const refreshNotifications = useCallback(async () => {
    const response = await fetch("/api/notifications", { cache: "no-store" });
    const data = await response.json() as { notifications?: UserNotification[] };
    if (response.ok) setUserNotifications(data.notifications ?? []);
  }, []);

  const refreshInjectionWeeklyPlans = useCallback(async () => {
    const response = await fetch("/api/injection-weekly-plans", { cache: "no-store" });
    const data = await response.json() as { plans?: InjectionWeeklyPlan[] };
    if (response.ok) setInjectionWeeklyPlans(data.plans ?? []);
  }, []);

  useEffect(() => {
    if (loggedIn && currentUser && !currentUser.mustChangePin) {
      void refreshRecords();
      void refreshPlans();
      void refreshProductionOrders();
      void refreshCleanroomRequests();
      void refreshWorkflowRecords();
      void refreshWarehouses();
      void refreshPurchaseRequests();
      void refreshCorrections();
      void refreshWarehouseTransfers();
      void refreshQualityReleases();
      void refreshPackaging();
      void refreshSterileDispatches();
      void refreshNotifications();
      void refreshInjectionWeeklyPlans();
      void refreshCatalog();
      if (currentUser?.roleTitle.includes("مدیر تولید")) void refreshUsers();
    }
  }, [currentUser, loggedIn, refreshCatalog, refreshCleanroomRequests, refreshCorrections, refreshInjectionWeeklyPlans, refreshNotifications, refreshPackaging, refreshPlans, refreshProductionOrders, refreshPurchaseRequests, refreshQualityReleases, refreshRecords, refreshSterileDispatches, refreshUsers, refreshWarehouseTransfers, refreshWorkflowRecords, refreshWarehouses]);

  if (!loggedIn || !currentUser) return <Login onLogin={async (identity, pin) => {
    try {
      const response = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identity, pin }) });
      const data = await response.json() as { user?: FactoryUser; error?: string };
      if (!response.ok || !data.user) return data.error || "ورود انجام نشد.";
      setCurrentUser(data.user);
      const allowedForms = allowedWorkflowTypes(data.user.roleTitle);
      const requestedView = new URLSearchParams(window.location.search).get("view") as View | null;
      setView(data.user.mustChangePin ? "profile" : requestedView && navItems.some((item) => item.id === requestedView) ? requestedView : !data.user.roleTitle.includes("مدیر تولید") && allowedForms.length ? "forms" : "dashboard");
      setLoggedIn(true);
      return null;
    } catch {
      return "ارتباط با سامانه برقرار نشد.";
    }
  }} />;

  const allowedForms = allowedWorkflowTypes(currentUser.roleTitle);
  const isManager = currentUser.roleTitle.includes("مدیر تولید");
  const canReviewPerformance = (isManager || currentUser.roleTitle.includes("سرپرست تولید")) && userCan(currentUser, "performance", "approve");
  const canRecordModule = canRecordModuleStats(currentUser.roleTitle) && userCan(currentUser, "module", "record");
  const canUseForms = allowedForms.length > 0 && userCan(currentUser, "forms", "record");
  const allowedViews = userVisibleViews(currentUser);
  if (warehousePermissions.canManage || warehousePermissions.canMove || warehousePermissions.access?.some((access) => Boolean(access.canView) || Boolean(access.canApprove))) allowedViews.add("inventory-counts");
  const roleFormLabel = allowedForms[0] === "injection" ? "فرم روزانه تزریق" : allowedForms[0] === "qc" ? "فرم‌های کنترل کیفیت" : "فرم تولید و مونتاژ";
  const visibleNavItems = navItems
    .filter((item) => allowedViews.has(item.id) && (item.id !== "module" || canRecordModule) && (item.id !== "forms" || canUseForms) && (item.id !== "performance" || canReviewPerformance) && (item.id !== "admin" || isManager))
    .map((item) => item.id === "forms" ? { ...item, label: roleFormLabel } : item);
  const navGroups: NavGroup[] = ["داشبورد", "گفت‌وگو", "برنامه‌ریزی و تولید", "تولید", "تزریق", "کنترل کیفیت", "انبار", "خرید و تدارکات", "مالی", "حقوق و دستمزد", "تعاریف پایه", "گزارش‌ها", "تنظیمات"];
  const sidebarGroups = navGroups.map((title) => ({ title, items: visibleNavItems.filter((item) => item.group === title) })).filter((group) => group.items.length > 0);
  const isGroupCollapsed = (title: string) => collapsedGroups[title] !== false;
  const toggleSidebarGroup = (title: string) => setCollapsedGroups((current) => ({ ...current, [title]: !(current[title] !== false) }));
  const activeView: View = currentUser.mustChangePin ? "profile" : !allowedViews.has(view) || (view === "forms" && !canUseForms) || (view === "module" && !canRecordModule) || (view === "performance" && !canReviewPerformance) ? "dashboard" : view;
  const unreadNotifications = userNotifications.filter((notification) => !notification.isRead);
  const markNotification = async (notification: UserNotification) => {
    setView(notification.targetView);
    setNotificationsOpen(false);
    if (!notification.isRead) {
      const response = await fetch("/api/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "read", id: notification.id }) });
      const data = await response.json() as { notifications?: UserNotification[] };
      if (response.ok) setUserNotifications(data.notifications ?? []);
    }
  };
  const markAllNotifications = async () => {
    const response = await fetch("/api/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "read-all" }) });
    const data = await response.json() as { notifications?: UserNotification[] };
    if (response.ok) setUserNotifications(data.notifications ?? []);
  };
  const warehouseTabs = [
    { id: "stock", label: "همه انبارها" }, { id: "in", label: "ورود به انبار" }, { id: "out", label: "خروج و تحویل" }, { id: "return", label: "برگشت به انبار" },
    { id: "history", label: "گردش و سوابق" },
    { id: "catalog", label: "کالاها و لیبل‌ها" }, { id: "define", label: "تعریف انبارها" }, { id: "import", label: "ورود اولیه Excel" }, { id: "access", label: "دسترسی انبارها" },
  ];
  const purchaseTabs = [{ id: "requests", label: "درخواست‌ها" }, ...(currentUser.roleTitle.includes("سرپرست انبارها") ? [{ id: "new", label: "درخواست جدید" }] : []), { id: "history", label: "تاریخچه" }];

  const content = {
    dashboard: <Dashboard setView={setView} records={records} plans={plans} inventoryItems={inventoryItems} transfers={warehouseTransfers} loading={recordsLoading || plansLoading} canRecordModule={canRecordModule} canReviewPerformance={canReviewPerformance} />,
    chat: <ChatView key={chatSection} currentUser={currentUser} users={users} initialMode={chatSection} />,
    ppc: <PpcView plans={plans} orders={productionOrders} injectionPlans={injectionWeeklyPlans} records={workflowRecords} products={catalogProducts} revisions={bomRevisions} lines={bomLines} items={inventoryItems} onNavigate={setView} />,
    module: <ModuleForm onSaved={refreshRecords} records={records} currentUser={currentUser} products={catalogProducts} />,
    plan: <ProductionPlan plans={plans} loading={plansLoading} currentUser={currentUser} products={catalogProducts} revisions={bomRevisions} onChanged={refreshPlans} />,
    "work-orders": <ProductionOrdersView currentUser={currentUser} users={users} plans={plans} products={catalogProducts} revisions={bomRevisions} orders={productionOrders} onChanged={refreshProductionOrders} />,
    "production-dossier": <ProductionDossierView plans={plans} orders={productionOrders} records={workflowRecords} cleanroomRequests={cleanroomRequests} qualityReleases={qualityReleases} packagingBatches={packagingBatches} sterileDispatches={sterileDispatches} products={catalogProducts} revisions={bomRevisions} />,
    progress: <ProgressView plans={plans} records={workflowRecords} />,
    "injection-plan": <InjectionWeeklyView currentUser={currentUser} notices={injectionWeeklyPlans} onChanged={refreshInjectionWeeklyPlans} />,
    "qc-inspections": <QcInspectionsView products={catalogProducts} revisions={bomRevisions} bomLines={bomLines} onChanged={async () => { await Promise.all([refreshQualityReleases(), refreshWarehouses(), refreshNotifications()]); }} />,
    nonconformities: <NonconformitiesView onChanged={async () => { await Promise.all([refreshQualityReleases(), refreshWarehouses(), refreshNotifications()]); }} />,
    bom: <BomView currentUser={currentUser} products={catalogProducts} revisions={bomRevisions} lines={bomLines} onChanged={refreshCatalog} />,
    "material-needs": <MaterialNeedsView plans={plans} products={catalogProducts} revisions={bomRevisions} lines={bomLines} items={inventoryItems} canCreatePurchase={currentUser.roleTitle.includes("سرپرست انبارها")} onOpenPurchase={() => { setPurchaseSection("new"); setView("purchase"); }} />,
    warehouse: <div className={`warehouse-workspace warehouse-mode-${warehouseSection}`}><WorkspaceSubnav label="بخش‌های انبار" items={warehouseTabs} active={warehouseSection} onChange={setWarehouseSection} /><WarehouseView key={warehouseSection} initialMovementType={warehouseSection === "out" ? "out" : warehouseSection === "return" ? "return" : "in"} currentUser={currentUser} users={users} warehouses={warehouses} items={inventoryItems} catalogItems={inventoryCatalogItems} movements={inventoryMovements} workflowRecords={workflowRecords} accesses={warehouseAccesses} permissions={warehousePermissions} onChanged={(data) => { setWarehouses(data.warehouses ?? warehouses); setInventoryItems(data.items ?? inventoryItems); setInventoryCatalogItems(data.catalogItems ?? inventoryCatalogItems); setInventoryMovements(data.movements ?? inventoryMovements); if (data.accesses) setWarehouseAccesses(data.accesses); }} /></div>,
    "inventory-counts": <InventoryCountsView warehouses={warehouses} onChanged={async () => { await Promise.all([refreshWarehouses(), refreshNotifications()]); }} />,
    "cleanroom-requests": <CleanroomRequestsView currentUser={currentUser} orders={productionOrders} bomLines={bomLines} warehouses={warehouses} inventoryItems={inventoryItems} requests={cleanroomRequests} history={cleanroomRequestHistory} onChanged={async () => { await Promise.all([refreshCleanroomRequests(), refreshWarehouses(), refreshNotifications()]); }} />,
    packaging: <PackagingView currentUser={currentUser} sources={packagingSources} batches={packagingBatches} bomLines={bomLines} warehouses={warehouses} inventoryItems={inventoryItems} onChanged={async () => { await Promise.all([refreshPackaging(), refreshWarehouses(), refreshQualityReleases(), refreshNotifications()]); }} />,
    "sterile-dispatch": <SterileDispatchView items={sterileDispatchItems} dispatches={sterileDispatches} canCreate={canCreateSterileDispatch} onChanged={async () => { await Promise.all([refreshSterileDispatches(), refreshWarehouses()]); }} />,
    transfer: <TransfersView currentUser={currentUser} warehouses={warehouses} items={inventoryItems} transfers={warehouseTransfers} releases={qualityReleases} onChanged={async () => { await Promise.all([refreshWarehouseTransfers(), refreshQualityReleases(), refreshWarehouses(), refreshNotifications()]); }} />,
    purchase: <div className={`purchase-workspace purchase-mode-${purchaseSection}`}><WorkspaceSubnav label="بخش‌های خرید و تدارکات" items={purchaseTabs} active={purchaseSection} onChange={setPurchaseSection} /><PurchaseView key={purchaseSection} initialShowForm={purchaseSection === "new"} currentUser={currentUser} warehouses={warehouses} requests={purchaseRequests} history={purchaseHistory} onChanged={async () => { await Promise.all([refreshPurchaseRequests(), refreshWarehouses(), refreshNotifications()]); }} /></div>,
    finance: <FinanceView />,
    forms: <FormsView plans={plans} productionOrders={productionOrders} cleanroomRequests={cleanroomRequests} currentUser={currentUser} records={workflowRecords} products={catalogProducts} revisions={bomRevisions} warehouses={warehouses} items={inventoryItems} onChanged={async () => { await Promise.all([refreshWorkflowRecords(), refreshProductionOrders(), refreshCleanroomRequests(), refreshQualityReleases(), refreshWarehouses(), refreshNotifications()]); }} />,
    reports: <ManagementReportsView key={reportSection} initialTab={reportSection} records={records} plans={plans} workflowRecords={workflowRecords} items={inventoryItems} movements={inventoryMovements} purchaseRequests={purchaseRequests} warehouses={warehouses} />,
    "monthly-closing": <MonthlyClosingView onChanged={async () => { await Promise.all([refreshPlans(), refreshWorkflowRecords(), refreshWarehouses(), refreshNotifications()]); }} />,
    "consumption-variance": <ConsumptionVarianceView />,
    "lot-traceability": <LotTraceabilityView />,
    performance: <PerformanceReviewView records={records} currentUser={currentUser} onChanged={refreshRecords} />,
    payroll: <PayrollView />,
    "shift-definitions": <PayrollView initialTab="shifts" />,
    admin: <UserAdminView users={users} products={catalogProducts} currentUser={currentUser} onChanged={setUsers} onCatalogChanged={refreshCatalog} onSessionChanged={setCurrentUser} />,
    backup: <BackupRestoreView />,
    profile: <ProfileView currentUser={currentUser} onChanged={setCurrentUser} />,
  }[activeView];
  return (
    <main className={`app-shell ${sidebarCollapsed ? "sidebar-is-collapsed" : ""}`} dir="rtl">
      <aside className={`${menuOpen ? "sidebar open" : "sidebar"} ${sidebarCollapsed ? "collapsed" : ""}`}>
        <div className="sidebar-brand"><div className="brand-mark"><img src="/persian-arsa-logo.png" alt="لوگوی پرشین ارسا" /></div><div><b>BPA ERP</b><small>سامانه یکپارچه کارخانه</small></div><button type="button" className="sidebar-collapse-toggle" onClick={() => setSidebarCollapsed((value) => !value)} aria-label={sidebarCollapsed ? "باز کردن منوی سمت راست" : "بستن منوی سمت راست"} title={sidebarCollapsed ? "باز کردن منو" : "بستن منو"}>{sidebarCollapsed ? "›" : "‹"}</button></div>
        <nav>{sidebarGroups.map((group) => { const flat = group.title === "داشبورد" || group.title === "گفت‌وگو"; const collapsed = flat ? false : isGroupCollapsed(group.title); return <div className={`nav-group ${flat ? "flat" : ""} ${collapsed ? "collapsed" : ""}`} key={group.title}>
          {!flat &&
          <button type="button" className="nav-group-toggle" onClick={() => toggleSidebarGroup(group.title)} aria-expanded={!collapsed} aria-controls={`menu-${group.title}`}><span>{group.title}</span><b aria-hidden="true">{collapsed ? "＋" : "−"}</b></button>
          }
          {!collapsed && <div className="nav-section-items" id={`menu-${group.title}`}>{group.items.map((item) => <a href={`/?view=${item.id}`} key={item.id} className={activeView === item.id ? "active" : ""} onClick={(event) => { event.preventDefault(); window.history.pushState({}, "", `/?view=${item.id}`); setView(item.id); setMenuOpen(false); }}><span>{item.icon}</span>{item.label}{item.id === "forms" && !isManager && <i>فرم من</i>}</a>)}</div>}
        </div>; })}</nav>
        <div className="sidebar-bottom"><div className="shift-card"><span>شیفت فعال</span><b>شیفت ۱</b><small>۰۷:۰۰ — ۱۷:۰۰</small><i><b style={{ width: "63%" }} /></i></div><button className="logout" onClick={() => { void fetch("/api/auth/logout", { method: "POST" }); setLoggedIn(false); setCurrentUser(null); }}>خروج از حساب <span>←</span></button></div>
      </aside>
      <div className="main-area">
        <header className="topbar">
          <button className="menu-button" onClick={() => setMenuOpen(!menuOpen)}>☰</button>
          <div className="top-date"><b>{today}</b><span>کارخانه تجهیزات پزشکی BPA</span><time dir="ltr">{currentTime}</time></div>
          <div className="top-actions">
            <div className="notification-center">
              <button type="button" className="notification-button" aria-label="اعلان‌ها" aria-expanded={notificationsOpen} onClick={() => setNotificationsOpen((open) => !open)}>
                <span aria-hidden="true">🔔</span>
                {unreadNotifications.length > 0 && <b>{formatNumber(unreadNotifications.length)}</b>}
              </button>
              {notificationsOpen && <div className="notification-popover">
                <div className="notification-head"><div><strong>اعلان‌های من</strong><span>{formatNumber(unreadNotifications.length)} خوانده‌نشده از {formatNumber(userNotifications.length)}</span></div>{unreadNotifications.length > 0 && <button type="button" onClick={() => void markAllNotifications()}>خواندن همه</button>}</div>
                {userNotifications.length ? userNotifications.map((notification) => <button type="button" className={`notification-item ${notification.isRead ? "read" : "unread"}`} key={notification.id} onClick={() => void markNotification(notification)}><b>{notification.title}</b><small>{notification.detail}</small><i>{notification.isRead ? "خوانده‌شده" : "جدید"} · {normalizeJalaliDate(notification.createdAt)}</i></button>) : <div className="notification-empty">درخواست جدیدی برای اقدام شما وجود ندارد.</div>}
              </div>}
            </div>
            {activeView === "reports" && <button type="button" className="header-report no-print" onClick={() => window.print()}>ذخیره PDF <span>⇩</span></button>}
            {allowedViews.has("reports") && <button type="button" aria-label="بازکردن گزارش‌ها" className="header-report" onClick={() => setView("reports")}>گزارش‌ها <span>↗</span></button>}
            <button type="button" className="user-card user-card-button" onClick={() => { setNotificationsOpen(false); setView("profile"); }} aria-label="بازکردن پروفایل"><UserAvatar name={currentUser.displayName} avatarKey={currentUser.avatarKey} /><div><b>{currentUser.displayName}</b><small>{currentUser.roleTitle}</small></div></button>
          </div>
        </header>
        <div className="content">{content}</div>
      </div>
      <nav className="mobile-nav">{(!isManager && canUseForms ? [visibleNavItems.find((item) => item.id === "forms")!, ...visibleNavItems.filter((item) => item.id !== "forms")] : visibleNavItems).slice(0, 4).map((item) => <a href={`/?view=${item.id}`} key={item.id} className={activeView === item.id ? "active" : ""} onClick={(event) => { event.preventDefault(); window.history.pushState({}, "", `/?view=${item.id}`); setView(item.id); }}><span>{item.icon}</span>{item.label.split(" ")[0]}</a>)}</nav>
    </main>
  );
}
