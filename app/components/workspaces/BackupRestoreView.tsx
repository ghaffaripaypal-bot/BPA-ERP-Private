"use client";
import {loadAlertSources} from '../../lib/alert-sources.mjs';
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
import type {View,ActionDialogField,ActionDialogOptions,MasterDefinition,ModuleRecord,FactoryUser,RolePermission,ChatMode,BackupHistory,PersonnelRecord,WorkShift,PayrollEntry,AttendanceRecord,PersonnelLeave,PayrollAdvance,PayrollImportBatch,FinanceAccount,FinanceTransaction,ApiToken,AuditEvent,MaintenanceCount,Warehouse,InventoryItem,PackagingStockItem,CleanroomStockItem,InventoryCatalogItem,InventoryMovement,InventoryCardex,TransferPermissions,WarehousePermissions,WarehouseAccess,InventoryCount,InventoryCountLine,InventoryCountHistory,ConsumptionVarianceOrder,ConsumptionVarianceRow,ConsumptionVarianceReport,CatalogProduct,BomRevision,BomLine,FormCorrection,PurchaseRequest,SmsRelayRequest,PurchaseHistory,WarehouseTransfer,QualityRelease,QcTemplateItem,QcTemplate,ProductionCriteriaTemplate,QcInspectionResult,QcInspection,NonconformityHistory,Nonconformity,NcrPerson,MonthlyReportRow,MonthlyReport,MonthlyClosing,MonthlyClosingHistory,UserNotification,InjectionWeeklyPlan,InjectionMaterial,InjectionMaterialRequest,ProductionPlanRecord,ProductionOrder,CleanroomRequestLine,CleanroomMaterialRequest,CleanroomRequestHistory,PackagingSource,PackagingConsumption,PackagingBatch,SterileDispatch,LotTraceEvent,LotTrace,WorkflowRecord,ProductionPersonnel,NavGroup,IntegerInputProps,PerformanceStandard,PayrollTab,DailyFormTab,InjectionTab,IssuedMaterialOrder,MaterialNeedsSnapshot,ActionAlert,ManagementReportTab} from './WorkspaceTypes';
import {ProductionSupplyPanel,XLSX,loadXlsx,writeRtlWorkbook,ActionDialog,useActionDialog,DataFeedback,readApiJson,navItems,roleVisibleViews,userVisibleViews,IntegerInput,userCan,formatNumber,UserAvatar,allowedWorkflowTypes,persianDateFormatter,jalaliMonths,jalaliWeekdays,jalaliDateCache,jalaliParts,toJalaliString,normalizeJalaliDate,findGregorianDate,JalaliDatePicker,auditWarehouseTabs,auditFinanceTabs,auditPayrollTabs,auditDailyFormTabs,auditInjectionTabs,AuditRouteDirectory} from "./WorkspaceShared";
import {QcSourceImport,AuditReport,ManualAttendance,BankReconciliationPanel,FinanceCounterpartyPicker,FinanceCounterpartiesPanel,PhysicalPackagingPanel,SterileCasePanel,AssemblyOpeningStock,ComponentProcessing,FlowReconciliationReport,ReadyProductPackaging,InjectionBatchForm,CatalogIdentityPanel,PersonnelSummary,ProductionKpiScopePanel,OperationFeedback,maintenanceTableLabels,emptyProductionInspection,isOperationalQcTemplate,useMasterDefinitions,moldOptions,injectionMaterials,colorOptions,scrapReasonOptions,partsForModule,catalogProductForPlan,qcChecklist,MAX_ATTACHMENT_BYTES,uploadPrivateAttachment,deliverSignedSmsRelay,workflowTabs,formatJalaliDateTime,jalaliMonthHasEnded,jalaliDateRange,PayrollPeriodPicker,JalaliMonthPicker,OperationDetails,effectiveWorkMinutes,parseBomQuantity,bomLineUnit,normalizeMaterialKey,normalizeMaterialUnit,convertMaterialQuantity,calculateMaterialNeeds,isPackagingBomLine} from './WorkspacePrivate';


export function BackupRestoreView({ currentUser }: { currentUser: FactoryUser }) {
  const { openDialog, dialogNode } = useActionDialog();
  const [backupHealth,setBackupHealth]=useState<{status:string;lastSuccess:string;lastFailure:string;message:string;googleDriveStatus?:string;googleDriveWarning?:string}|null>(null);
  const [manualDriveConfigured,setManualDriveConfigured]=useState(false);
  const [driveCopyError,setDriveCopyError]=useState('');
  const [maintenanceScreen,setMaintenanceScreen]=useState(false);
  const [history, setHistory] = useState<BackupHistory[]>([]);
  const [backupFile, setBackupFile] = useState<{
    name: string;
    data: unknown;
  } | null>(null);
  const [resetToken, setResetToken] = useState("");
  const [cleanupCounts, setCleanupCounts] = useState<MaintenanceCount[]>([]);
  const [cleanupToken, setCleanupToken] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const canCreateBackup = userCan(currentUser, "backup", "record");
  const canRestoreBackup = userCan(currentUser, "backup", "approve");
  const canCopyBackup = userCan(currentUser, "backup", "record");
  const load = useCallback(async (announce = false) => {
    setRefreshing(true);
    setError("");
    if (announce) setMessage("");
    try {
      const response = await deadlineFetch(fetch,10000,"دریافت فهرست پشتیبان بیش از حد طول کشید؛ دوباره تلاش کنید.")(`/api/admin/backups?refresh=${Date.now()}`, {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      const data = (await response.json()) as {
        health?: {status:string;lastSuccess:string;lastFailure:string;message:string};
        historyError?: string;
        catalogError?: string;
        manualDriveConfigured?: boolean;
        fullHistory?: Array<{id:string;kind:string;status?:string;fileName:string;bytes:number;createdAt:string;tableCount:number;recordCount:number;downloadAvailable:boolean}>;
        history?: BackupHistory[];
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "دریافت تاریخچه انجام نشد.");
      if(!data.historyError)setHistory([...(data.fullHistory||[]).map(row=>({...row,action:'full_'+row.kind,backupStatus:row.status||'verified',schemaVersion:0,detail:'پشتیبان کامل رمزگذاری‌شده',createdByName:'سامانه'})),...(data.history||[])]);
      setBackupHealth(data.health||null);setError(data.historyError||'');
      setManualDriveConfigured(data.manualDriveConfigured===true);
      setMessage(data.catalogError||'');
      if (announce&&!data.historyError&&!data.catalogError)
        setMessage(
          `فهرست به‌روز شد؛ ${formatNumber((data.history?.length || 0)+(data.fullHistory?.length || 0))} نسخه پشتیبان ثبت شده است.`,
        );
    } catch (loadError) {
      setBackupHealth(null);
      setError(
        loadError instanceof Error
          ? loadError.message
          : "دریافت تاریخچه انجام نشد.",
      );
    } finally {
      setRefreshing(false);
    }
  }, []);
  const loadCleanupCounts = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/system-maintenance", {
        cache: "no-store",
      });
      const data = (await response.json()) as {
        counts?: MaintenanceCount[];
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "بررسی داده‌های عملیاتی انجام نشد.");
      setCleanupCounts(data.counts || []);
    } catch (cleanupError) {
      setError(
        cleanupError instanceof Error
          ? cleanupError.message
          : "بررسی داده‌های عملیاتی انجام نشد.",
      );
    }
  }, []);
  useEffect(() => {
    void load(false);
    void loadCleanupCounts();
  }, [load, loadCleanupCounts]);
  const copyToDrive = async (id:string) => {
    setSaving(true);setDriveCopyError('');setMessage('در حال کپی دستی در Google Drive و بررسی فایل…');
    try{
      const response=await fetch('/api/admin/backups',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'copy-drive',id}),cache:'no-store'});
      const result=await response.json() as {verified?:boolean;message?:string;error?:string;warning?:string};
      if(!response.ok||!result.verified)throw Error(result.error||'کپی دستی Google Drive تأیید نشد.');
      setMessage(result.message||'کپی Google Drive تأیید شد.');
      setDriveCopyError(result.warning||'');
    }catch(error){setMessage('');setDriveCopyError(error instanceof Error?error.message:'کپی دستی Google Drive انجام نشد.');}
    finally{setSaving(false);}
  };
  const download = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/backups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "export" }),
        cache: "no-store",
      });
      const data = (await response.json()) as {
        backup?: unknown;
        fileName?: string;
        resetToken?: string;
        history?: BackupHistory[];
        error?: string;
      };
      if (!response.ok || !data.backup || !data.resetToken)
        throw new Error(data.error || "تهیه پشتیبان انجام نشد.");
      const fileName =
        data.fileName ||
        `BPA-ERP-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data.backup, null, 2)], {
          type: "application/json;charset=utf-8",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(url);
      setResetToken(data.resetToken);
      setHistory(data.history || []);
      setMessage("پشتیبان فعلی دانلود شد؛ مجوز بازیابی تا ۳۰ دقیقه فعال است.");
    } catch (downloadError) {
      setError(
        downloadError instanceof Error
          ? downloadError.message
          : "تهیه پشتیبان انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const chooseFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setError("");
    setMessage("");
    setBackupFile(null);
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as {
        system?: string;
        format?: string;
      };
      if (parsed.system !== "BPA ERP" || parsed.format !== "bpa-backup-v1")
        throw new Error("این فایل پشتیبان معتبر BPA ERP نیست.");
      setBackupFile({ name: file.name, data: parsed });
      setMessage(
        "فایل معتبر است؛ قبل از بازیابی از وضعیت فعلی پشتیبان بگیرید.",
      );
    } catch (fileError) {
      setError(
        fileError instanceof Error
          ? fileError.message
          : "خواندن فایل انجام نشد.",
      );
    }
  };
  const chooseStoredBackup = async (key: string) => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        "/api/admin/backups",
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "stored", key }), cache: "no-store" },
      );
      const data = (await response.json()) as {
        backup?: unknown;
        fileName?: string;
        resetToken?: string;
        history?: BackupHistory[];
        error?: string;
      };
      if (!response.ok || !data.backup || !data.resetToken)
        throw new Error(data.error || "خواندن نسخه خودکار انجام نشد.");
      setBackupFile({ name: data.fileName || key, data: data.backup });
      setResetToken(data.resetToken);
      await load(false);
      setMessage("نسخه ذخیره‌شده انتخاب شد؛ دکمه بازیابی امن را بزنید.");
    } catch (storedError) {
      setError(
        storedError instanceof Error
          ? storedError.message
          : "خواندن نسخه خودکار انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const restore = async () => {
    if (!backupFile) return;
    if (!resetToken) {
      setError("ابتدا دکمه «پشتیبان‌گیری از وضعیت فعلی» را بزنید.");
      return;
    }
    const values = await openDialog({
      title: "بازیابی نسخه پشتیبان",
      description:
        "داده‌های فعلی با محتوای فایل انتخاب‌شده جایگزین می‌شوند. این عملیات با نام کاربر ثبت می‌شود.",
      confirmLabel: "بازیابی قطعی",
      tone: "danger",
      fields: [
        {
          name: "confirmation",
          label: "برای تأیید عبارت «بازیابی BPA» را وارد کنید",
          required: true,
        },
      ],
    });
    if (!values) return;
    const confirmation = values.confirmation.trim();
    if (confirmation !== "بازیابی BPA") {
      setError("عبارت تأیید بازیابی صحیح نیست.");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/backups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "restore",
          confirmation,
          resetToken,
          fileName: backupFile.name,
          backup: backupFile.data,
        }),
      });
      const data = (await response.json()) as {
        restored?: boolean;
        tableCount?: number;
        recordCount?: number;
        history?: BackupHistory[];
        error?: string;
      };
      if (!response.ok || !data.restored)
        throw new Error(data.error || "بازیابی انجام نشد.");
      setHistory(data.history || []);
      setResetToken("");
      setBackupFile(null);
      setMessage(
        `${formatNumber(data.recordCount || 0)} رکورد از ${formatNumber(data.tableCount || 0)} جدول بازیابی شد.`,
      );
    } catch (restoreError) {
      setError(
        restoreError instanceof Error
          ? restoreError.message
          : "بازیابی انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const prepareCleanup = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        "/api/admin/system-maintenance?action=backup",
        { cache: "no-store" },
      );
      const data = (await response.json()) as {
        backup?: unknown;
        resetToken?: string;
        counts?: MaintenanceCount[];
        error?: string;
      };
      if (!response.ok || !data.backup || !data.resetToken)
        throw new Error(data.error || "تهیه نسخه ایمنی انجام نشد.");
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data.backup, null, 2)], {
          type: "application/json;charset=utf-8",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `BPA-before-operational-clear-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setCleanupToken(data.resetToken);
      setCleanupCounts(data.counts || []);
      setMessage(
        "نسخه ایمنی داده‌های عملیاتی دانلود شد؛ مجوز پاک‌سازی تا ۳۰ دقیقه فعال است.",
      );
    } catch (cleanupError) {
      setError(
        cleanupError instanceof Error
          ? cleanupError.message
          : "تهیه نسخه ایمنی انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const clearOperationalData = async () => {
    if (!cleanupToken) {
      setError("ابتدا نسخه ایمنی داده‌های عملیاتی را دانلود کنید.");
      return;
    }
    const values = await openDialog({
      title: "پاک‌سازی اطلاعات عملیاتی",
      description:
        "تمام ثبت‌های عملیاتی حذف می‌شوند؛ کاربران، نقش‌ها، انبارها، کالاها، محصولات، BOM و قالب‌های QC باقی می‌مانند.",
      confirmLabel: "پاک‌سازی قطعی",
      tone: "danger",
      fields: [
        {
          name: "confirmation",
          label: "برای تأیید عبارت «شروع واقعی BPA» را وارد کنید",
          required: true,
        },
      ],
    });
    if (!values) return;
    const confirmation = values.confirmation.trim();
    if (confirmation !== "شروع واقعی BPA") {
      setError("عبارت تأیید پاک‌سازی صحیح نیست.");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/system-maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation, resetToken: cleanupToken }),
      });
      const data = (await response.json()) as {
        reset?: boolean;
        deleted?: number;
        error?: string;
      };
      if (!response.ok || !data.reset)
        throw new Error(data.error || "پاک‌سازی اطلاعات عملیاتی انجام نشد.");
      setCleanupToken("");
      setBackupFile(null);
      setResetToken("");
      await Promise.all([load(false), loadCleanupCounts()]);
      setMessage(
        `${formatNumber(data.deleted || 0)} رکورد عملیاتی پاک شد؛ کاربران، نقش‌ها، انبارها، کالاها، محصولات، BOM و قالب‌های QC حفظ شدند.`,
      );
    } catch (cleanupError) {
      setError(
        cleanupError instanceof Error
          ? cleanupError.message
          : "پاک‌سازی اطلاعات عملیاتی انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="backup-page">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">تنظیمات · نگهداری اطلاعات</p>
          <h1>{maintenanceScreen?"عملیات مدیریتی پرخطر":"پشتیبان‌گیری و بازیابی"}</h1>
          <p className="muted">
            تعاریف و داده‌های عملیاتی در فایل JSON ذخیره می‌شوند؛ حساب کاربران،
            رمزهای ورود و نشست‌های فعال وارد فایل نمی‌شوند.
          </p>
        </div>
        <span className="revision-chip">بازیابی کنترل‌شده</span>
      </div>
      <div className="workspace-subnav no-print"><button type="button" aria-pressed={!maintenanceScreen} onClick={()=>setMaintenanceScreen(false)}>پشتیبان و بازیابی</button>{canRestoreBackup&&<button type="button" aria-pressed={maintenanceScreen} onClick={()=>setMaintenanceScreen(true)}>عملیات مدیریتی پرخطر</button>}</div>
      {(error || message) && (
        <div className={error ? "form-error" : "notice"}>
          {!error && <div className="pulse" />}
          <span>{error ? readableError(error) : message}</span>
        </div>
      )}
      {!maintenanceScreen && <>
      {backupHealth&&!refreshing&&<article className={backupHealth.status==='healthy'||backupHealth.status==='pending'||backupHealth.status==='unknown'?"notice":"form-error"} role="status"><b>{backupHealth.message}</b><span>آخرین پشتیبان کامل روزانهٔ تأییدشده: {backupHealth.lastSuccess?formatJalaliDateTime(backupHealth.lastSuccess):'نامشخص؛ تا نخستین اجرای روزانه با ثبت شواهد کامل'}</span>{backupHealth.lastFailure&&<span>آخرین شکست: {formatJalaliDateTime(backupHealth.lastFailure)}</span>}</article>}
      <article className="notice" style={{display:'grid',gap:'0.5rem'}}><b>پشتیبان خودکار روی لیارا</b><span>هر روز ساعت ۰۰:۳۰ به وقت تهران، مستقل از روشن بودن کامپیوتر شما تهیه و بررسی می‌شود. Google Drive در اجرای خودکار استفاده نمی‌شود.</span></article>
      <article className="notice" style={{display:'grid',gap:'0.5rem'}}><b>نسخهٔ دستی برای شما</b><span>در فهرست پایین، آرشیو کامل را روی سیستم خود دانلود کنید یا همان نسخه را دستی در Google Drive کپی کنید.</span><span>{manualDriveConfigured?'اتصال Google Drive تنظیم شده است؛ اعتبار اتصال و صحت فایل هنگام کپی دستی بررسی می‌شود.':'Google Drive تنظیم نشده است؛ دانلود روی سیستم و بکاپ خودکار لیارا مستقل در دسترس‌اند.'}</span>{backupHealth?.googleDriveWarning&&<span>آخرین سابقهٔ Google Drive: {backupHealth.googleDriveWarning}</span>}</article>
      {driveCopyError&&<p className="form-error" role="alert">{driveCopyError}</p>}
      <p className="notice">سلامت بالا از شواهد پشتیبان کامل رمزگذاری‌شده خوانده می‌شود. نوع هر ردیف در فهرست مشخص است؛ خروجی JSON با آرشیو کامل رمزگذاری‌شدهٔ پایگاه داده و فایل‌های خصوصی یکسان نیست. خروجی JSON به‌تنهایی تأیید سلامت پشتیبان کامل نیست.</p>
      <div className="notice">
        <span>✓</span>
        <b>
          وضعیت آخرین پشتیبان روزانه و نسخه‌های موجود در فضای خصوصی را در همین
          صفحه بررسی کنید؛ اگر دریافت فهرست ناموفق بود، دوباره تلاش کنید.
        </b>
      </div>
      <div className="backup-actions">
        <article className="panel">
          <span>۱</span>
          <div>
            <h3>پشتیبان‌گیری دستی</h3>
            <p>
              خروجی JSON تعاریف و داده‌های قابل بازیابی داخل برنامه دانلود و ذخیره می‌شود؛ فایل‌های خصوصی و آرشیو کامل رمزگذاری‌شده در این خروجی نیستند.
            </p>
            <button
              type="button"
              className="primary"
              disabled={saving || !canCreateBackup}
              onClick={() => void download()}
            >
              ⇩ پشتیبان‌گیری از وضعیت فعلی
            </button>
          </div>
        </article>
      </div>
      <details className="backup-risk-area"><summary>بازیابی نسخهٔ پشتیبان — جایگزینی اطلاعات فعلی</summary><p>ابتدا نسخهٔ ایمنی بگیرید. بازیابی، اطلاعات فعلی را با فایل انتخابی جایگزین می‌کند و دو تأیید لازم دارد.</p><div className="backup-actions">
        <article className="panel">
          <span>۲</span>
          <div>
            <h3>انتخاب فایل بازیابی</h3>
            <p>فقط فایل‌های ساخته‌شده توسط همین بخش پذیرفته می‌شوند.</p>
            <label className="backup-file">
              انتخاب فایل JSON
              <input
                type="file"
                accept=".json,application/json"
                onChange={(event) => void chooseFile(event)}
              />
            </label>
            {backupFile && <small>{backupFile.name}</small>}
          </div>
        </article>
        <article className="panel danger">
          <span>۳</span>
          <div>
            <h3>بازیابی امن</h3>
            <p>
              ابتدا پشتیبان فعلی بگیرید؛ سپس فایل با دو تأیید جایگزین می‌شود.
            </p>
            <button
              type="button"
              className="row-delete"
              disabled={saving || !backupFile || !resetToken || !canRestoreBackup}
              onClick={() => void restore()}
            >
              بازیابی فایل انتخاب‌شده
            </button>
          </div>
        </article>
      </div></details>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>نسخه‌های پشتیبان نگهداری‌شده</h3>
            <span className="badge blue">{refreshing ? "در حال دریافت…" : error ? "نامشخص" : `${formatNumber(history.length)} نسخه`}</span>
            <p>
              این فهرست از سوابق ثبت‌شده خوانده می‌شود و به پاسخ فضای فایل وابسته نیست؛
              پشتیبان کامل و خروجی JSON جدا مشخص‌اند. اندازهٔ ثبت‌نشده «نامشخص» است.
            </p>
          </div>
          <button
            type="button"
            className="secondary"
            disabled={refreshing}
            onClick={() => void load(true)}
          >
            {refreshing ? "در حال به‌روزرسانی…" : "↻ به‌روزرسانی"}
          </button>
        </div>
        <DataFeedback loading={refreshing} error={error} label="فهرست پشتیبان‌ها" onRetry={() => void load(true)}/>
        <div className="responsive-table">
          <CollectionTable label="نسخه‌های پشتیبان" loading={refreshing} error={error}>
            <thead>
              <tr>
                <th>زمان</th>
                <th>عملیات</th>
                <th>فایل</th>
                <th>نوع و حجم</th>
                <th>جدول</th>
                <th>رکورد</th>
                <th>کاربر</th>
                <th>شرح</th>
                <th>بازیابی</th>
              </tr>
            </thead>
            <tbody>
              {history.length ? (
                history.map((row) => (
                  <tr key={row.id}>
                    <td>{formatJalaliDateTime(row.createdAt)}</td>
                    <td>
                      <span
                        className={`status ${row.backupStatus === "failed" ? "rejected" : row.action === "restore" || row.backupStatus === "running" ? "pending" : "done"}`}
                      >
                        {row.backupStatus === "failed" ? "ناموفق" : row.backupStatus === "running" ? "در حال تهیه" : row.action === "restore"
                          ? "بازیابی"
                          : row.action === "auto_export"
                            ? "خودکار روزانه"
                            : row.action.startsWith("full_") ? (row.action==="full_daily"?"کامل روزانه":row.action==="full_predeployment"?"پیش از انتشار":"کامل دستی") : "پشتیبان دستی"}
                      </span>
                    </td>
                    <td>{row.fileName || "کلید فایل قدیمی ثبت نشده"}</td>
                    <td>{row.action.startsWith("full_")?"کامل رمزگذاری‌شده":"خروجی JSON"}<small className="table-subline">{row.bytes?`${formatNumber(row.bytes)} بایت`:"حجم نامشخص"}</small></td>
                    <td>{row.metadataUnknown?'نامشخص':formatNumber(row.tableCount)}</td>
                    <td>{row.metadataUnknown?'نامشخص':formatNumber(row.recordCount)}</td>
                    <td>{row.createdByName}</td>
                    <td>{row.detail}</td>
                    <td>
                      {row.action.startsWith("full_") ? (row.downloadAvailable && currentUser.id==="usr-milad-zamani" ? <><a className="row-edit" href={`/api/admin/backups?download=${encodeURIComponent(row.id)}`}>دانلود رمزگذاری‌شده</a><button type="button" className="row-edit" disabled={saving||!manualDriveConfigured||!canCopyBackup} onClick={()=>void copyToDrive(row.id)}>کپی دستی در Google Drive</button></> : "دانلود در دسترس نیست") : row.fileName.startsWith("backups/") &&
                      ["auto_export", "export"].includes(row.action) ? (
                        <button
                          type="button"
                          className="row-edit"
                          disabled={saving}
                          onClick={() => void chooseStoredBackup(row.fileName)}
                        >
                          انتخاب
                        </button>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9} className="empty-cell">
                    هنوز پشتیبان ثبت‌شده‌ای وجود ندارد.
                  </td>
                </tr>
              )}
            </tbody>
          </CollectionTable>
        </div>
      </article>
      </>}
      {maintenanceScreen && canRestoreBackup && <details open className="backup-risk-area"><summary>منطقهٔ خطر — پاک‌سازی اطلاعات عملیاتی</summary><article className="panel danger-zone">
        <div className="panel-head">
          <div>
            <p className="eyebrow">آماده‌سازی بهره‌برداری واقعی</p>
            <h3>پاک‌سازی اطلاعات عملیاتی و خام‌کردن فرم‌ها</h3>
            <p>
              فقط داده‌های واردشده پاک می‌شوند؛ ساختار فرم‌ها، کاربران، نقش‌ها،
              سطح دسترسی، انبارها، کالاها، محصولات، BOM و قالب‌های QC باقی
              می‌مانند.
            </p>
          </div>
          <span className="badge red">فقط مدیر</span>
        </div>
        <div className="report-kpis">
          <div>
            <span>رکورد عملیاتی فعلی</span>
            <b>
              {formatNumber(
                cleanupCounts.reduce((sum, row) => sum + row.total, 0),
              )}
            </b>
          </div>
          <div>
            <span>جدول دارای داده</span>
            <b>
              {formatNumber(
                cleanupCounts.filter((row) => row.total > 0).length,
              )}
            </b>
          </div>
          <div>
            <span>وضعیت مجوز</span>
            <b>{cleanupToken ? "آماده" : "نیازمند نسخه ایمنی"}</b>
          </div>
        </div>
        {cleanupCounts.some((row) => row.total > 0) && (
          <details className="maintenance-counts">
            <summary>مشاهده ریز داده‌های باقی‌مانده</summary>
            <div className="responsive-table">
              <SortableTable>
                <thead>
                  <tr>
                    <th>بخش</th>
                    <th>تعداد رکورد</th>
                  </tr>
                </thead>
                <tbody>
                  {cleanupCounts
                    .filter((row) => row.total > 0)
                    .sort((first, second) => second.total - first.total)
                    .map((row) => (
                      <tr key={row.table}>
                        <td>{maintenanceTableLabels[row.table] || row.table}</td>
                        <td>{formatNumber(row.total)}</td>
                      </tr>
                    ))}
                </tbody>
              </SortableTable>
            </div>
          </details>
        )}
        <div className="row-actions">
          <button
            type="button"
            className="secondary"
            disabled={saving || !canCreateBackup}
            onClick={() => void prepareCleanup()}
          >
            ۱. دانلود نسخه ایمنی
          </button>
          <button
            type="button"
            className="row-delete"
            disabled={saving || !cleanupToken || !canRestoreBackup}
            onClick={() => void clearOperationalData()}
          >
            ۲. پاک‌سازی همه اطلاعات ثبت‌شده
          </button>
        </div>
        <div className="notice">
          <span>!</span>
          <b>
            این عملیات قابل بازگشت مستقیم نیست؛ برای همین قبل از فعال‌شدن دکمه
            پاک‌سازی، دانلود نسخه ایمنی و تأیید متنی مدیر الزامی است.
          </b>
        </div>
      </article></details>}
      {dialogNode}
    </section>
  );
}
