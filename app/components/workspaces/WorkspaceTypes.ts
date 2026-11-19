import {loadAlertSources} from '../../lib/alert-sources.mjs';
import type {OutboundLotMetadata} from '../../lib/outbound-lot-metadata.mjs';
import type {auditPayrollTabs,auditDailyFormTabs,auditInjectionTabs} from './WorkspaceShared';
import {chartNumber,signedChartNumber} from '../../lib/report-chart.mjs';
import {ReportSourceLink} from '../../components/ReportSourceLink';
import LeaveEntitlement from '../../components/LeaveEntitlement';
import {VarianceOrderPicker} from '../../components/VarianceOrderPicker';
import type {EntitlementBalance} from '../../lib/leave-entitlement.mjs';
import {createPayrollResponseGate,payrollFormSnapshot} from "../../lib/payroll-response-state.mjs";
import {isDaneshDeferredLine} from '../../lib/assembly-label-handoff.mjs';
import {PHYSICAL_PACKAGING_VERSION,splitPhysicalPackaging} from '../../lib/physical-packaging-policy.mjs';
import {PAYROLL_INPUT_COLUMNS} from "../../lib/payroll-input-template.mjs";
import {ManagerDailyLog} from "../../sections/ManagerDailyLog";
import {loadWarehouseLedgerExport} from '../../lib/warehouse-ledger-export.mjs';
import {PAYROLL_MONEY_POLICY,PAYROLL_MONEY_COLUMNS,assertPayrollInputTemplate,assertPayrollRialHeaders} from "../../lib/payroll-money-unit.mjs";
import {readWarehouseLedgerFilters,writeWarehouseLedgerFilters,type WarehouseLedgerFilters} from '../../lib/warehouse-ledger-filters.mjs';
import {releaseCanReceive} from "../../lib/qc-receipt-policy.mjs";
import {PurchaseCatalogPicker} from "../../components/PurchaseCatalogPicker";
import {NewPasswordConditions} from "../../components/NewPasswordConditions";
import {ActiveSessions} from '../../components/ActiveSessions';
import {PersonnelIban} from "../../components/PersonnelIban";
import {dailyReportPolicy} from '../../lib/daily-report-policy.mjs';
import {flushSync} from "react-dom";
import {readLabelHandoff,packagingHandoffLines,calculateHandoffLabelQuantity} from '../../lib/assembly-label-handoff.mjs';
import {productionDeliveryPresentation} from '../../lib/production-delivery-presentation.mjs';
import {summarizeSupply} from '../../lib/production-supply-summary.mjs';
import {formatStockQuantity} from '../../lib/stock-quantity.mjs';
import {productionEntryAvailability} from "../../lib/production-entry-availability.mjs";
import {canReadMonthlyPlan} from '../../lib/monthly-plan-policy.mjs';
import {canReadFlowReport} from '../../lib/flow-report-policy.mjs';
import {PackagingReceiptPanel, type PackagingPendingReceipt} from '../../components/PackagingReceiptPanel';
import {InjectionMaterialDeliveryDialog} from "../../components/InjectionMaterialDeliveryDialog";
import {withStaplerPackagingRequirements} from "../../lib/stapler-packaging-rules.mjs";
import {calculatePackagingConsumption,packagingMaterialKind} from '../../lib/packaging-consumption.mjs';
import {downloadErpWorkbook} from '../../lib/erp-workbook.mjs';
import {InjectionPlanCards} from "../../components/InjectionPlanCards";
import {injectionProgramWindow} from "../../lib/injection-program-window.mjs";
import "../../injection-workspace.css";
import {WorkspaceHeading,WorkspaceSubnav,ActionButton} from "../../components/Workspace";
import "../../design-system.css";
import "../../reports-uiux.css";
import {CollectionFilterStatus} from '../../components/CollectionFilterStatus';
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import {loadReportData,reportSources} from '../../lib/management-report-data.mjs';
import {createDisplayClock,observeDisplayFetch,bindDisplayClockLifecycle,displayClockLabel} from '../../lib/display-clock.mjs';
import type {DisplayClock,ClockReading,DisplayClockSample} from '../../lib/display-clock.mjs';
import {matchesPurchaseList,purchasePersonKey} from '../../lib/purchase-list-filters.mjs';
import {reportRangeError,inReportRange} from '../../lib/management-report-filters.mjs';
import {reportLabel,reportTimestamp} from '../../lib/report-labels.mjs';
import {formatReportInstant} from '../../lib/report-time.mjs';
import {ReportTable} from '../../components/ReportTable';
import {performanceStandards} from '../../lib/production-standards.mjs';
import DetailedAccessEditor from "../../components/DetailedAccessEditor";
import {permissionAllows} from "../../lib/access-policy.mjs";
import {leakTestParts,duplicateProductionOriginal,productionRecordStatus,productionRecordStatusLabels,supportActivities,disassemblyActivity,activityProducts,isSharedTrocar,sharedTrocarName,requestStockLabel} from '../../lib/production-activity.mjs';
import {GramWeightField,InjectionMachineMoldFields} from "../../components/InjectionEntryFields";
import {InjectionConsumptionFields} from '../../components/InjectionConsumptionFields';
import {InjectionColorDescriptions,InjectionStopsEditor,InjectionDailySummary} from "../../components/InjectionDailyFields";
import {InjectionStatsEditor} from '../../sections/InjectionStatsEditor';
import {IndependentProductionStatistics} from '../../sections/IndependentProductionStatistics';
import {RECORD_MODE_STATISTICS,canRecordIndependentStatistics,productionRecordModeForUser,isStatisticsRecord} from '../../lib/production-record-mode.mjs';
import {DuplicateProductionCancel,ProductionRecordEditor,ProductionEditHistory,PersonnelWorkRecords,ProductionConsumptionStatus,type ProductionConsumption} from '../../sections/ProductionEdits';
import {canBackgroundRefresh,installBackgroundRefresh} from "../../lib/background-refresh.mjs";
import {committedPurchase,mergeCommittedPurchases,purchaseSnapshotCaughtUp} from "../../lib/purchase-committed-state.mjs";
import {injectionPlansForTab} from '../../lib/injection-workflow-policy.mjs';
import {injectionOperationFetch,deadlineFetch} from '../../lib/injection-plan-client.mjs';
import {loadInitialSession} from '../../lib/session-startup.mjs';
import {FinanceAmounts,FinanceAmountForm,FinanceAmountSubmit,FinanceTransactionReview} from "../../components/FinanceAmounts";
import {DetailDrawer} from "../../components/DetailDrawer";
import {MonthlyRecordValue} from '../../components/MonthlyRecordValue';
import {CollectionTable} from "../../components/CollectionTable";
import {LazyDetails} from "../../components/LazyDetails";
import {readableError,statusText,traceText,installPersianValidation,tableSearchText} from "../../lib/ui-feedback.mjs";
import {advanceMatchesSearch,summarizePayrollAdvances} from "../../lib/payroll-advance.mjs";
import {moneyEdit,normalizeFinanceSearch} from "../../lib/money-input.mjs";
import {financeLedgerWindow} from "../../lib/finance-ledger-window.mjs";
import {DailyWorkReports,DailyReportReminder} from '../../sections/DailyWorkReports';
import {leaveCategoryLabels} from "../../lib/personnel-summary.mjs";
import {sortPersonnel,leaveBalanceLabel,LEAVE_DAY_MINUTES} from "../../lib/payroll-leave.mjs";
import {purchaseSmsNotice} from "../../lib/purchase-sms-result.mjs";
import {completeSmsTest} from "../../lib/sms-diagnostics.mjs";
import { reconcileFinanceRows } from "../../lib/finance-reconciliation.mjs";
import qcProductionSources from '../../data/qc-production-sources.json';
import {qcProductionChoices} from '../../lib/qc-entry.mjs';
import {Time24Picker} from '../../components/Time24Picker';
import {FormReview,focusReviewTarget,type FormIssue} from "../../components/FormReview";
import {refreshCommittedRecord,productionExitReview} from "../../lib/form-review.mjs";
import {formFingerprint,markFormSaved,requestFormContextChange,changeFormSelect,requestWorkspaceChange} from "../../lib/form-context.mjs";
import {installAppHistory,pushAppLocation,replaceAppLocation} from "../../lib/app-history.mjs";
import {purchaseReceiptQuantity,purchaseItemsReview,purchaseQuantity,purchaseProgress,purchaseReceiptDraft,purchaseDelayLabel} from "../../lib/purchase-form.mjs";
import {PurchaseProgress} from "../../components/PurchaseProgress";
import {PurchaseReceiptEditor,PurchaseReceiptReadback,type PurchaseReceiptState,type PurchaseReceiptInput,type PurchaseDelay} from "../../components/purchase-receipt";
import {PurchaseCleanroomCustody} from "../../components/PurchaseCleanroomCustody";
import {warehouseQuantity,warehouseFormReview,clearDeliveredDraft} from "../../lib/warehouse-form.mjs";
import {selectCleanroomRequests} from '../../lib/cleanroom-request-list.mjs';
import {warehouseCatalog} from '../../lib/warehouse-catalog.mjs';
import {qcSection, qcSections} from '../../lib/qc-workspace.mjs';
import {injectionStatusLabels,isInjectionExecutor} from '../../lib/injection-workflow-policy.mjs';
import {ProductionProgressReport} from '../../sections/ProductionProgressReport';
import {NotificationCenter} from "../../components/NotificationCenter";
import {RoleWorkbench,type WorkbenchTask} from "../../sections/RoleWorkbench";
import {workbenchTarget} from "../../lib/workbench-navigation.mjs";
import {AppearanceProvider,AppearanceSettings} from '../../components/Appearance';
import {PushProvider,PushPreferences} from '../../components/PushPreferences';
import {findVisibleWorkbenchTarget} from '../../lib/workbench-focus.mjs';
import {PurchaseAttachment} from "../../components/PurchaseAttachment";
import { operationFetch } from "../../lib/operation-request.mjs";
import { OperationRecovery } from "../../components/OperationRecovery";
import { isStaplerPilotProduct } from "../../lib/stapler-output.mjs";
import { productionPeriod, periodHasEnded, sameProductionMonth } from "../../lib/production-period.mjs";
import { containDialogFocus } from "../../lib/dialog-focus.mjs";
import { cleanroomMatches, validDelivery, deliveryReview } from "../../lib/cleanroom-matching.mjs";
import { PersonnelPicker } from "../../sections/PersonnelPicker";
import { helperMinutes, moduleLaborMinutes, moduleParticipants, laborSummary } from "../../lib/module-labor.mjs";
import { definitionRequest } from "../../lib/qc-definition-request.mjs";
import { displayDigits, reportFilterSummary } from "../../lib/display-format.mjs";
import {cleanroomProductionQuantity,cleanroomProductionReport,cleanroomReportSheets,cleanroomProductionLot} from '../../lib/cleanroom-production-report.mjs';
import { STAPLER_STAGES } from "../../lib/stapler-pilot.mjs";
import { roleAllowsView } from "../../lib/role-policy.mjs";
import { isQaOwner, QA_ROLE_TITLE } from "../../lib/qa-role.mjs";
import {planCalendarIssue,productionDateKey,OPEN_PURCHASE_STATES,OPEN_CLEANROOM_STATES} from '../../lib/factory-integrity.mjs';
import {canReadScopedKpis} from '../../lib/report-plan-scope-client.mjs';
import {LoginMethods,SmsLogin} from '../../components/LoginMethods';
import {SecondFactorPrompt,SecondFactorSettings} from '../../components/SecondFactor';
import {watchIdleSession} from '../../lib/idle-session.mjs';
import {BomCalculationWarning} from '../../components/BomCalculationWarning';
import {safeBomAmount} from '../../lib/bom-amount.mjs';
import { bomReadiness } from "../../lib/definition-readiness.mjs";
import { parseIntegerInput } from "../../lib/integer-input.mjs";
import { buildModuleContext, moduleReturnParts, moduleWasteParts, modulePartLabel, previousModuleSources, parseReturnDetails, updateDetailRow, qualityYield, belongsToModule as matchesBomModule } from "../../lib/module-context.mjs";
import {SupportWorkFields,emptySupportWork} from '../../components/SupportWorkFields';
import {
  FormEvent,
  Fragment,
  InputHTMLAttributes,
  lazy,
  ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { WorkBook } from "xlsx-js-style";
import {
  authoritativeInjectionMolds,
  isAssemblyPersonnel,
  modulesForProduct,
} from "../../data/factory-source-data";
import {
  commitSelectValue,
  filterSelectOptions,
  nextEnabledOptionIndex,
  normalizeSelectSearch,
  shouldUseSelectSearch,
} from "../../lib/select-search.mjs";
import {
  extractAttendanceBlockIdentity,
  isDailyLeaveStatus,
} from "../../lib/personnel-identity.mjs";
import {
  OFFICIAL_CRITERIA_GAP_MESSAGE,
  applyProductionEditorAction,
  choosePersonnelId,
  createProductionInspection,
  deriveProductionParameterStatus,
  resolveInProcessCriteria,
  validateProductionChildren,
} from "../../lib/production-inspection.mjs";
import type {
  ProductionInspectionRow,
  ProductionWasteRow,
} from "../../lib/production-inspection";
export type View =
  | "dashboard"
  | "daily-reports"
  | "chat"
  | "ppc"
  | "module"
  | "plan"
  | "work-orders"
  | "production-dossier"
  | "progress"
  | "injection-plan"
  | "injection-materials"
  | "qc-inspections"
  | "nonconformities"
  | "bom"
  | "master-definitions"
  | "material-needs"
  | "warehouse"
  | "inventory-counts"
  | "inventory-adjustments"
  | "cleanroom-requests"
  | "packaging"
  | "sterile-dispatch"
  | "transfer"
  | "purchase"
  | "finance"
  | "forms"
  | "reports"
  | "monthly-closing"
  | "consumption-variance"
  | "lot-traceability"
  | "performance"
  | "payroll"
  | "leave"
  | "shift-definitions"
  | "system-alerts"
  | "admin"
  | "backup"
  | "profile";

export type ActionDialogField = {
  name: string;
  label: string;
  value?: string | number;
  placeholder?: string;
  required?: boolean;
  type?: "text" | "number" | "textarea" | "select";
  options?: string[];
  min?: number;
  step?: number;
  hint?: string;
  validate?: (value: string, values: Record<string, string>) => string;
};

export type ActionDialogOptions = {
    draftId?: string;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
  fields?: ActionDialogField[];
};

export type MasterDefinition = {
  id: string;
  category: string;
  code: string;
  name: string;
  sortOrder: number;
  isActive: number | boolean;
  updatedAt: string;
};

export type ModuleRecord = {
  consumption?:ProductionConsumption|null;
  recordMode?:string;
  revision?:number;editHistory?:string;startTime?:string;endTime?:string;notes?:string;
  operationDetails?: string;
  helpers?: Array<{ personnelId: string; verifiedPersonnelId?: string | null; verifiedPersonnelNumber?: string | null; name: string; startTime: string; endTime: string; downtimeMinutes: number; actualMinutes: number }>;
  id: string;
  workDate: string;
  operatorUserId: string;
  operatorPersonnelId?: string | null;
  operatorPersonnelNumber?: string | null;
  operatorName: string;
  shift: string;
  moduleName: string;
  productName: string;
  activityType: "production" | "support";
  activityName: string;
  workOrder: string;
  totalCount: number;
  healthyCount: number;
  repairedCount: number;
  repairPendingCount: number;
  washingCount: number;
  returnedCount: number;
  previousModuleReturnDetails?: string;
  wasteRows?: Array<{ part: string; count: number; reason: string; detail: string }>;
  actualMinutes: number;
  downtimeMinutes: number;
  downtimeReason: string;
  performanceMinPerHour: number;
  performanceMaxPerHour: number;
  performanceState:
    | "pending_supervisor"
    | "approved"
    | "returned"
    | "not_applicable";
  supervisorReviewName: string;
  supervisorReviewAt: string;
  createdAt: string;
};

export type FactoryUser = {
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

export type RolePermission = {
  canDelete?:number|boolean;canExport?:number|boolean;canPrint?:number|boolean;
  roleTitle: string;
  viewId: string;
  canView: number | boolean;
  canRecord: number | boolean;
  canEdit: number | boolean;
  canApprove: number | boolean;
};

export type ChatMode = "direct" | "group" | "channel";

export type BackupHistory = {
  bytes?: number | null;
  backupStatus?: string;
  downloadAvailable?: boolean;
  metadataUnknown?: boolean;
  id: string;
  action: string;
  fileName: string;
  schemaVersion: number;
  tableCount: number;
  recordCount: number;
  detail: string;
  createdByName: string;
  createdAt: string;
};

export type PersonnelRecord = {
  assemblyEligible?: boolean;
  id: string;
  personnelNo: string;
  fullName: string;
  department: string;
  jobTitle: string;
  mobile: string;
  agreedSalary: number;
  leaveUsedDaysTo14050601: number;
  leaveUsedMinutesTo14050601: number;
  employmentStartDate: string;
  maritalStatus: string;
  childrenCount: number;
  childrenStatus: string;
  insuranceHistory: string;
  bankName: string;
  cardNo: string;
  iban: string;
  accountHolderName: string;
  defaultShiftId: string;
  serviceRoute: string;
  isActive: number | boolean;
  createdAt: string;
  updatedAt: string;
};

export type WorkShift = {
  id: string;
  code: string;
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  isActive: number | boolean;
  createdAt: string;
  updatedAt: string;
};

export type PayrollEntry = {
  id: string;
  periodLabel: string;
  personnelId: string;
  personnelName: string;
  workDays: number;
  reportedLeaveDays: number;
  reportedLeaveMinutes: number;
  totalLeaveUsedText: string;
  leaveDays: number;
  leaveMinutes: number;
  baseSalary: number;
  overtimeMinutes: number;
  overtimeAmount: number;
  undertimeMinutes: number;
  undertimeAmount: number;
  lunchCost: number;
  disciplinaryFine: number;
  performanceFine: number;
  performanceReward: number;
  advanceDeduction: number;
  advanceSequence: number;
  insuranceDeduction: number;
  taxDeduction: number;
  otherEarnings: number;
  otherDeductions: number;
  serviceDriverCost: number;
  grossPay: number;
  totalDeductions: number;
  netPay: number;
  notes: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  dailyReportFine?:number;
};

export type AttendanceRecord = {
  id: string;
  personnelId: string;
  personnelName: string;
  deviceCode: string;
  workDate: string;
  weekday: string;
  status: string;
  firstIn: string;
  lastOut: string;
  workedMinutes: number;
  overtimeMinutes: number|null;
  undertimeMinutes: number|null;
  delayMinutes: number|null;
  earlyLeaveMinutes: number|null;
  hourlyLeaveMinutes: number|null;
  sourceFile: string;
  createdAt: string;
  calculationPending?:boolean;
  attendanceSource?:string;
};

export type PersonnelLeave = {
  id: string;
  personnelId: string;
  personnelName: string;
  leaveType: string;
  leaveDate: string;
  leaveEndDate: string;
  durationDays: number;
  coveredDates: string;
  startTime: string;
  endTime: string;
  minutes: number;
  notes: string;
  status: string;
  createdByName: string;
  createdAt: string;
  revision: string;
  leaveCategory?: "annual" | "sick" | "incentive" | "absence";
  annualMinutes?:number|null;
  unpaidMinutes?:number|null;
};

export type PayrollAdvance = {
  id: string;
  advanceNo: string;
  personnelId: string;
  personnelName: string;
  requestDate: string;
  amount: number;
  installmentCount: number;
  installmentAmount: number;
  firstDeductionPeriod: string;
  status: "active" | "settled" | "cancelled";
  notes: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  revision: string;
};

export type PayrollImportBatch = {
  id: string;
  importType: "payroll" | "attendance";
  periodLabel: string;
  sourceFile: string;
  totalRows: number;
  matchedRows: number;
  unmatchedRows: number;
  detailJson: string;
  createdByName: string;
  createdAt: string;
};

export type FinanceAccount = {
  revision: string;
  id: string;
  accountType: string;
  name: string;
  bankName: string;
  accountNo: string;
  cardNo: string;
  iban: string;
  openingBalance: number;
  balance: number;
  isActive: number | boolean;
};

export type FinanceTransaction = {
  status?:string;can_edit?:boolean;can_delete?:boolean;lock_reason?:string|null;cancellationReason?:string;cancelledAt?:string;cancelledByName?:string;
  isOfficialInvoice?: boolean;
  invoiceReceived?: boolean;
  entrySource?: "account" | "tehran";
  revision: string;
  runningBalance: number;
  id: string;
  accountId: string;
  accountName: string;
  transactionDate: string;
  transactionType: string;
  counterparty: string;
  counterpartyId?: string | null;
  description: string;
  category: string;
  debit: number;
  credit: number;
  referenceNo: string;
  notes: string;
  createdByName: string;
  createdAt: string;
};

export type ApiToken = {
  id: string;
  label: string;
  prefix: string;
  lastUsedAt: string;
  createdAt: string;
};

export type AuditEvent = {
  id: string;
  area: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  beforeData: string;
  afterData: string;
  createdByName: string;
  createdAt: string;
};

export type MaintenanceCount = { table: string; total: number };

export type Warehouse = {
  shortageAuthorized?: boolean;
  id: string;
  code: string;
  name: string;
  warehouseType: string;
  keeperUserId: string;
  keeperName: string;
  isActive: number | boolean;
};

export type InventoryItem = {
  createdAt?: string;
  storageLocation?: string;
  outboundLot?: OutboundLotMetadata;
  outboundAvailability?: {status:string;reason:string;physicalQty:number|null;pooledOnHandQty:number|null;pooledReservedQty:number|null;pooledAvailableQty:number|null;maxOutboundQty:number|null};
  id: string;
  warehouseId: string;
  catalogItemId: string;
  itemName: string;
  barcode: string;
  itemCategory: string;
  unit: string;
  supplier: string;
  lotNumber: string;
  currentQty: number;
  minQty: number;
  reorderQty: number;
  lastMovementAt: string;
};

export type PackagingStockItem = Pick<InventoryItem, "id" | "warehouseId" | "catalogItemId" | "itemName" | "unit" | "lotNumber" | "currentQty"> & {catalogCode?:string};

export type CleanroomStockItem = Pick<InventoryItem, "id" | "itemName" | "unit" | "lotNumber" | "currentQty"> & { catalogCode?: string };

export type InventoryCatalogItem = {
  id: string;
  code: string;
  name: string;
  category: string;
  baseUnit: string;
  barcode: string;
  description: string;
  isActive: number | boolean;
  onHandQty: number;
  reservedQty: number;
  availableQty: number;
  updatedAt: string;
  warehouseBalances?:{warehouseId:string;reservedQty:number}[];
};

export type InventoryMovement = {
  ledgerType?: "in"|"out"|"transfer"|"other";
  movementParts?: {id:string;itemId:string;quantity:number;lotNumber:string;notes:string}[];
  id: string;
  movementType:
    | "in"
    | "out"
    | "return"
    | "ledger_baseline_in"
    | "ledger_baseline_out"
    | "initial_import"
    | "count_adjustment_in"
    | "count_adjustment_out";
  warehouseId: string;
  warehouseName: string;
  itemId: string;
  itemName: string;
  unit: string;
  quantity: number;
  supplier: string;
  lotNumber: string;
  movementDate: string;
  requesterName: string;
  delivererName: string;
  keeperName: string;
  referenceNo: string;
  notes: string;
  createdByName: string;
  createdAt: string;
};

export type InventoryCardex = {
  catalogItem: { id: string; code: string; name: string; baseUnit: string };
  warehouseId: string;
  totalIn: number;
  totalOut: number;
  ledgerBalance?:number;reconciliationDifference?:number;
  reconciliation?:{id:string;itemName:string;lotNumber:string;unit:string;currentQty:number;ledgerBalance:number;difference:number}[];
  balance: number;
  entries: Array<
    InventoryMovement & {
      incomingQty: number;
      outgoingQty: number;
      runningBalance: number;
    }
  >;
};

export type TransferPermissions = { recordWarehouseIds: string[]; approveWarehouseIds: string[]; canQc: boolean };

export type WarehousePermissions = {
  canCreate?: boolean;
  canImport?: boolean;
  canReadAccess?: boolean;
  accessManageIds?: string[];
  settingsIds?: string[];
  displayNameIds?: string[];
  reorderIds?: string[];
  stockLocationWarehouseIds?: string[];
  catalogIds?: string[];
  importWarehouseIds?: string[];
  recordWarehouseIds?: string[];
  packingMovementWarehouseIds?: string[];
  assemblyMovementWarehouseIds?: string[];
  canManage: boolean;
  canMove: boolean;
  access?: WarehouseAccess[];
};

export type WarehouseAccess = {
  warehouseId: string;
  userId: string;
  canView: number | boolean;
  canRecord: number | boolean;
  canEdit: number | boolean;
  canApprove: number | boolean;
  updatedAt?: string;
};

export type InventoryCount = {
  id: string;
  countNo: string;
  warehouseId: string;
  warehouseName: string;
  countDate: string;
  status: "draft" | "submitted" | "returned" | "approved";
  notes: string;
  approvalComment: string;
  createdByUserId: string;
  createdByName: string;
  submittedByName: string;
  submittedAt: string;
  approvedByName: string;
  approvedAt: string;
  updatedAt: string;
};

export type InventoryCountLine = {
  id: string;
  countId: string;
  inventoryItemId: string;
  warehouseId?: string;
  catalogItemId?: string;
  catalogCode?: string;
  catalogName?: string;
  itemName: string;
  barcode: string;
  lotNumber: string;
  unit: string;
  systemQty: number;
  actualQty: number | null;
  varianceQty: number;
  notes: string;
  countedByName: string;
  countedAt: string;
};

export type InventoryCountHistory = {
  id: string;
  countId: string;
  action: string;
  detail: string;
  createdByName: string;
  createdAt: string;
};

export type ConsumptionVarianceOrder = {
  id: string;
  orderCode: string;
  planId: string;
  productName: string;
  bomRevisionId: string;
  bomRevisionNo: number;
  workDate: string;
  targetCount: number;
  responsibleName: string;
  status: string;
  planMonth: string;
  acceptedQty?: number;
  packedQty?: number;
};

export type ConsumptionVarianceRow = {
  bomLineId: string;
  stage: "assembly" | "packaging";
  section: string;
  itemName: string;
  itemCode: string;
  bomQuantity: string;
  unit: string;
  quantityError?: string;
  perUnitQty: number;
  basisQty: number;
  standardQty: number | null;
  actualQty: number | null;
  varianceQty: number | null;
  variancePercent: number | null;
  actualItemName: string;
  status:
    | "balanced"
    | "over"
    | "under"
    | "missing_actual"
    | "unconfigured"
    | "no_basis";
};

export type ConsumptionVarianceReport = {
  order: ConsumptionVarianceOrder;
  rows: ConsumptionVarianceRow[];
  excludedRows: Array<{
    itemName: string;
    section: string;
    quantity: string;
    unit: string;
    reason: string;
  }>;
  summary: {
    target: number;
    processed: number;
    accepted: number;
    productionScrap: number;
    packed: number;
    packagingScrap: number;
    balanced: number;
    over: number;
    under: number;
    unconfigured: number;
    noBasis: number;
  };
  generatedAt: string;
};

export type CatalogProduct = {
  id: string;
  code: string;
  name: string;
  family: string;
  variant: string;
  bomStatus: "ready" | "needs_source" | "needs_review";
  canCreateRevision?: boolean;
  requiresManagementChange?: boolean;
  isActive: number | boolean;
  createdAt: string;
};

export type BomRevision = {
  isUsed?: boolean;
  canEdit?: boolean;
  canEditMetadata?: boolean;
  metadataRevision?: number;
  id: string;
  productId: string;
  revisionNo: number;
  status: string;
  bomName: string;
  sourceName: string;
  notes: string;
  createdByName: string;
  createdAt: string;
};

export type BomLine = {
  id: string;
  bomRevisionId: string;
  section: string;
  itemName: string;
  itemCode: string;
  catalogItemId: string;
  quantity: string;
  unit: string;
  notes: string;
};

export type FormCorrection = {
  id: string;
  sourceType: string;
  sourceId: string;
  reason: string;
  correctionData: string;
  createdByName: string;
  createdAt: string;
};

export type PurchaseRequest = {
  sourceType?: string; source_type?: string;
  id: string;
  requestNo: string;
  status: "pending" | "under_review" | "approved" | "purchasing" | "awaiting_confirmation" | "rejected" | "purchased" | "partially_received" | "received" | "cancelled";
  receiptTrackingVersion?: number;
  receiptState?: PurchaseReceiptState;
  delay?: PurchaseDelay;
  subject: string;
  warehouseId: string;
  supplierName: string;
  priority: string;
  items: string;
  notes: string;
  approvalComment: string;
  attachmentUrl: string;
  attachmentName: string;
  attachmentType: string;
  attachmentData: string;
  requestedByUserId: string;
  requestedByName: string;
  approvedByName: string;
  approvedAt: string;
  buyerUserId?: string;
  buyerName: string;
  purchasedAt: string;
  receivedAt: string;
  createdAt: string;
};

export type SmsRelayRequest = {
  url: string;
  body: string;
  timestamp: string;
  signature: string;
};

export type PurchaseHistory = {
  id: string;
  purchaseRequestId: string;
  requestNo: string;
  action: string;
  comment: string;
  beforeData: string;
  afterData: string;
  createdByName: string;
  createdAt: string;
};

export type WarehouseTransfer = {
  isPurchaseCleanroom?: boolean;
  id: string;
  transferNo: string;
  status: "requested" | "dispatched" | "received";
  qcStatus: "pending" | "approved" | "rejected" | "not_required";
  qcByName: string;
  qcComment: string;
  qcAt: string;
  sourceWarehouseId: string;
  targetWarehouseId: string;
  itemId: string;
  itemName: string;
  unit: string;
  quantity: number;
  lotNumber: string;
  supplier: string;
  notes: string;
  requestedByName: string;
  dispatchedByName: string;
  receivedByName: string;
  requestedAt: string;
  dispatchedAt: string;
  receivedAt: string;
  sourceWarehouseName: string;
  targetWarehouseName: string;
};

export type QualityRelease = {
  id: string;
  releaseNo: string;
  sourceType: "injection" | "production" | "packaging" | "module_stapler_packaging" | "packaging_stapler";
  sourceRecordId: string;
  targetWarehouseId: string;
  targetWarehouseName: string;
  targetKeeperUserId: string;
  itemName: string;
  moduleName?: string;
  productId?: string;
  productFamily?: string;
  unit: string;
  quantity: number;
  lotNumber: string;
  status: "pending_qc" | "qc_approved" | "qc_rejected" | "received" | "voided" | "cancelled" | "rejected" | "quarantine" | "quarantined" | "hold";
  canReceive?: number | boolean;
  qcStatus?: string;
  qcGracePolicy?: {active:boolean;startsAt:string|null;expiresAt:string|null};
  qcByName: string;
  qcComment: string;
  qcAt: string;
  receivedByName: string;
  receivedAt: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
};

export type QcTemplateItem = {
  id: string;
  templateId: string;
  sortOrder: number;
  category: string;
  criterion: string;
  specification: string;
  resultType: "pass_fail" | "number";
  minValue: number | null;
  maxValue: number | null;
  unit: string;
  methodTool: string;
  checkFrequency: string;
  isRequired: number | boolean;
};

export type QcTemplate = {
  catalogItemId?: string;
  isLocked?: number | boolean;
  sourceTemplateId?: string;
  sourceReference?: string;
  id: string;
  name: string;
  stage: "incoming" | "injection" | "in_process" | "final";
  productPattern: string;
  modulePattern: string;
  sourceType: string;
  governanceStatus: string;
  ready: number | boolean;
  productId: string;
  productFamily: string;
  isActive: number | boolean;
  items: QcTemplateItem[];
};

export type ProductionCriteriaTemplate = Pick<
  QcTemplate,
  "id" | "name" | "governanceStatus" | "ready" | "productId" | "productFamily"
> & { parameters: QcTemplateItem[] };

export type QcInspectionResult = {
  id: string;
  inspectionId: string;
  templateItemId: string;
  criterion: string;
  specification: string;
  resultValue: string;
  status: "pass" | "fail";
  notes: string;
};

export type QcInspection = {
  visits?: Array<{ inspectionDate: string; inspectionTime: string; sampleSize: number }>;
  id: string;
  inspectionNo: string;
  templateId: string;
  templateName: string;
  stage: string;
  sourceReleaseId: string;
  productName: string;
  moduleName: string;
  partName: string;
  traceReference: string;
  productionDate: string;
  batchCounter: string;
  inspectionTime: string;
  lotNumber: string;
  supplierName: string;
  sourceMachine: string;
  sourceMaterial: string;
  sourceOperatorPersonnelId: string;
  sourceOperator: string;
  stopFormNo: string;
  receivedQty: number;
  sampleSize: number;
  acceptedQty: number;
  rejectedQty: number;
  result: "pass" | "fail";
  finalizedRelease: number;
  notes: string;
  inspectedByName: string;
  inspectedAt: string;
  results: QcInspectionResult[];
};

export type NonconformityHistory = {
  id: string;
  ncrId: string;
  action: string;
  detail: string;
  createdByName: string;
  createdAt: string;
};

export type Nonconformity = {
  id: string;
  ncrNo: string;
  inspectionId: string;
  sourceReleaseId: string;
  productName: string;
  lotNumber: string;
  sourceType: string;
  unit: string;
  rejectedQty: number;
  status: string;
  disposition: string;
  reason: string;
  assignedToUserId: string;
  assignedToName: string;
  dueDate: string;
  dispositionNotes: string;
  followupReleaseId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  closedByName: string;
  closedAt: string;
  history: NonconformityHistory[];
};

export type NcrPerson = { id: string; displayName: string; roleTitle: string };

export type MonthlyReportRow = {
  recordCounts?:{plans:number;production:number;injection:number;packaging:number;packagingScrap:number;finalReceived:number;materialEntries:number};
  productName: string;
  target: number;
  production: number;
  productionScrap: number;
  forcepsProductDefects?: number;
  injectionAccepted: number;
  injectionScrap: number;
  packed: number;
  packagingScrap: number;
  finalReceived: number;
  remaining: number;
  achievement: number;
};

export type MonthlyReport = {
  evidenceVersion?:number;
  recordCounts?:{production:number;injection:number;packaging:number;finalReceived:number};
  planMonth: string;
  rows: MonthlyReportRow[];
  materials: Array<{
    productName: string;
    itemName: string;
    unit: string;
    quantity: number;
    source: string;
  }>;
  totals: {
    target: number;
    production: number;
    packed: number;
    finalReceived: number;
    scrap: number;
  };
  blockers: { pendingReceipt?: number; pendingQc: number; openNcr: number; openCleanroom: number; openInjection?: number; unresolvedSources?: number; pendingOutput?: number };
  warnings: { lowStock: number; openPurchases: number; invalidForcepsDefectReceipts?: number };
  readyToClose: boolean;
};

export type MonthlyClosing = {
  id: string;
  closeNo: string;
  planMonth: string;
  status: string;
  snapshotJson: string;
  notes: string;
  varianceNotes: string;
  closedByName: string;
  closedAt: string;
  reopenedByName: string;
  reopenedAt: string;
  reopenReason: string;
  updatedAt: string;
};

export type MonthlyClosingHistory = {
  id: string;
  closingId: string;
  action: string;
  detail: string;
  createdByName: string;
  createdAt: string;
};

export type UserNotification = {
  dedupeKey?: string;
  requestKey?: string;
  id: string;
  title: string;
  detail: string;
  targetView: View;
  targetRecordId?: string;
  targetRecordType?: string;
  isRead: number | boolean;
  readAt: string;
  createdAt: string;
};

export type InjectionWeeklyPlan = {
  id: string;
  previousProgramId?:string;nextProgramId?:string;
  batchId?:string;batchRowNo?:number;estimatedMinutes?:number;availableMinutes?:number;
  weekLabel: string;
  planId: string;
  productName: string;
  targetCount: number;
  machineCode: string;
  replacementMoldCode: string;
  replacementTargetCount?: number;
  replacementMaterialName?: string;
  replacementColorName?: string;
  moldCode: string;
  partName: string;
  startDate: string;
  endDate: string;
  materialName: string;
  colorName: string;
  protocolNotes: string;
  status: string;
  notes: string;
  announcedByUserId: string;
  announcedByName: string;
  createdAt: string;
  updatedByName?: string;
  updatedAt?: string;
};

export type InjectionMaterial = {
  id: string;
  itemName: string;
  lotNumber: string;
  currentQty: number;
  unit: string;
  supplier: string;
  returnOriginId?: string | null;
};

export type InjectionMaterialRequest = {
  programRowId?:string;
  programStatus?:string;
  expectedOutputName?:string;
  id: string;
  requestNo: string;
  requestDate: string;
  machineCode: string;
  moldCode: string;
  partName: string;
  materialItemId: string;
  materialCatalogItemId?: string;
  returnOriginId?: string | null;
  materialWarehouseValid?: number;
  materialName: string;
  materialLot: string;
  requestedKg: number;
  approvedKg: number;
  deliveredKg: number;
  deliveryOriginalKg?: number | null;
  deliveredColorGrams?: number | null;
  deliveredColorItemId?: string;
  deliveredColorName?: string;
  deliveredColorLot?: string;
  consumedKg: number;
  colorType: string;
  colorName: string;
  colorCode: string;
  colorWeightKg: number;
  softenerWeightGrams: number | null;
  colorPercent: number;
  dryingTemperature: number;
  dryingDurationMinutes: number;
  status: string;
  notes: string;
  requestedByName: string;
  approvedByName: string;
  deliveredByName: string;
  createdAt: string;
};

export type ProductionPlanRecord = {
  productionOrderCount?: number;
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

export type ProductionOrder = {
  canChangeBom?: boolean;
  actualStartDate?:string;
  actualLastDate?:string;
  id: string;
  orderCode: string;
  planId: string;
  planCode: string;
  productName: string;
  bomRevisionId: string;
  bomRevisionNo: number;
  workDate: string;
  lotNumber: string;
  targetCount: number;
  responsibleName: string;
  completedDate: string;
  completedByName: string;
  closedAt: string;
  status: "released" | "closed" | "cancelled";
  notes: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
};

export type CleanroomRequestLine = {
  omitted?: number | boolean;
  id: string;
  requestId: string;
  bomLineId: string;
  section: string;
  itemName: string;
  itemCode: string;
  unit: string;
  perProductQty: number;
  requestedQty: number;
  deliveredQty: number;
  consumedQty: number;
  returnedQty?: number;
  remainingQty?: number;
  inventoryItemId: string;
  lotNumber: string;
  updatedAt: string;
};

export type CleanroomMaterialRequest = {
  id: string;
  revision?: number;
  requestNo: string;
  productionOrderId: string;
  orderCode: string;
  productionOrderStatus?: string;
  productName: string;
  bomRevisionId: string;
  bomRevisionNo: number;
  cleanroomWarehouseId: string;
  status: "requested" | "partially_delivered" | "delivered" | "cancelled";
  neededDate: string;
  notes: string;
  requestedByUserId: string;
  requestedByName: string;
  completedByName: string;
  completedAt: string;
  createdAt: string;
  lines: CleanroomRequestLine[];
};

export type CleanroomRequestHistory = {
  id: string;
  requestId: string;
  action: string;
  detail: string;
  createdByName: string;
  createdAt: string;
};

export type PackagingSource = {
  declaredQty?:number;
  receivedQty?:number|null;
  discrepancyReason?:string;
  receivedByName?:string;
  id: string;
  productId?:string;
  productCode?:string;
  releaseNo: string;
  sourceWorkflowRecordId: string;
  productName: string;
  quantity: number;
  lotNumber: string;
  receivedAt: string;
  warehouseId: string;
  warehouseName: string;
  bomRevisionId: string;
  bomRevisionNo: number;
  sourceInventoryItemId: string;
  currentQty: number;
  remainingReleaseQty: number;
  labelHandoff?:unknown;
};

export type PackagingConsumption = {
  id: string;
  packagingBatchId: string;
  bomLineId: string;
  inventoryItemId: string;
  itemName: string;
  lotNumber: string;
  unit: string;
  quantity: number;
};

export type PackagingBatch = {
  returnedToAssemblyQty?: number;
  id: string;
  batchNo: string;
  sourceReleaseId: string;
  productName: string;
  bomRevisionId: string;
  bomRevisionNo: number;
  sourceLot: string;
  finalLot: string;
  packedQty: number;
  scrapQty: number;
  packagingCounter: string;
  deliveredQty: number;
  boxConsumedQty: number;
  boxScrapQty: number;
  cartonConsumedQty: number;
  cartonScrapQty: number;
  discrepancyQty: number;
  packagingDate: string;
  status: string;
  notes: string;
  createdByName: string;
  createdAt: string;
  consumptions: PackagingConsumption[];
};

export type SterileDispatch = {
  id: string;
  dispatchNo: string;
  warehouseId: string;
  inventoryItemId: string;
  itemName: string;
  unit: string;
  quantity: number;
  lotNumber: string;
  dispatchDate: string;
  dispatchTime: string;
  destinationName: string;
  waybillNo: string;
  recipientName: string;
  driverName: string;
  vehiclePlate: string;
  notes: string;
  status: string;
  createdByName: string;
  createdAt: string;
};

export type LotTraceEvent = {
  id: string;
  stage: string;
  title: string;
  date: string;
  detail: string;
  user: string;
  quantity: number;
  unit: string;
  lot: string;
  rank: number;
};

export type LotTrace = {
  evidenceGaps?: string[];
  requestedLot: string;
  relatedLots: string[];
  productName: string;
  events: LotTraceEvent[];
  inputs: {
    injectionMaterials: Array<{ itemName: string; lotNumber: string }>;
    assemblyParts: Array<{
      itemName: string;
      lotNumber: string;
      quantity: number;
      unit: string;
    }>;
    packagingMaterials: Array<{
      itemName: string;
      lotNumber: string;
      quantity: number;
      unit: string;
    }>;
  };
  totals: { packed: number; finishedStock: number; dispatched: number };
};

export type WorkflowRecord = {
  productionOrderId?: string;
  consumption?:ProductionConsumption|null;
  recordMode?:string;
  revision?:number;editHistory?:string;
  operationDetails?: string;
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
  operatorPersonnelId: string;
  operatorNameSnapshot: string;
  wasteRows: Array<ProductionWasteRow & { id: string; sortOrder: number }>;
  inspections: Array<ProductionInspectionRow & {
    id: string;
    sortOrder: number;
    productNameSnapshot: string;
    productFamilySnapshot: string;
    operatorPersonnelId: string;
    operatorNameSnapshot: string;
  }>;
  notes: string;
  createdByName: string;
  createdByUserId?: string;
  createdAt: string;
  releaseStatus?:string;
};

export type ProductionPersonnel = Pick<
  PersonnelRecord,
  | "id"
  | "personnelNo"
  | "fullName"
  | "department"
  | "jobTitle"
  | "defaultShiftId"
>;

export type NavGroup =
  | "داشبورد"
  | "گفت‌وگو"
  | "برنامه‌ریزی و تولید"
  | "تولید"
  | "تزریق"
  | "کنترل کیفیت"
  | "انبار"
  | "خرید و تدارکات"
  | "مالی"
  | "حقوق و دستمزد"
  | "تعاریف پایه"
  | "گزارش‌ها"
  | "تنظیمات";

export type IntegerInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "defaultValue" | "onChange" | "min"
> & {
  value?: number | string;
  defaultValue?: number | string;
  min?: number;
  onValueChange?: (value: number) => void;
  onParsedValueChange?: (value: number | null) => void;
};

export type PerformanceStandard = {
  moduleName: string;
  minPerHour: number;
  maxPerHour: number;
};

export type PayrollTab = (typeof auditPayrollTabs)[number][0];

export type DailyFormTab = (typeof auditDailyFormTabs)[number][0];

export type InjectionTab = (typeof auditInjectionTabs)[number][0];

export type IssuedMaterialOrder={id:string;orderCode?:string;productName:string;targetCount:number;status:string;bomRevisionId?:string;bomRevisionNo?:number};

export type MaterialNeedsSnapshot={parentPlanVisible?:boolean;issuedOrders?:IssuedMaterialOrder[];plans:ProductionPlanRecord[];products:CatalogProduct[];revisions:BomRevision[];lines:BomLine[];items:InventoryItem[];catalogItems:InventoryCatalogItem[]};

export type ActionAlert = {
  id: string;
  level: "critical" | "warning" | "info";
  title: string;
  detail: string;
  target: View;
  count: number;
  owner: string;
  nextStep: string;
  buttonLabel: string;
  examples: string[];
};

export type ManagementReportTab =
  | "cleanroom"
  | "tehran"
  | "flow"
  | "production"
  | "injection"
  | "quality"
  | "inventory"
  | "performance"
  | "labor"
  | "audit";
