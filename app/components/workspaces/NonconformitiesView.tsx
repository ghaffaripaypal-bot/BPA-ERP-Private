"use client";
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {DraftForm,useDraftState,useDraftActions} from "../FormDraft";
import {authorizedPrint} from '../../lib/access-output-client.mjs';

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


export function NonconformitiesView({
  onChanged,
}: {
  onChanged: () => Promise<void>;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const [loading,setLoading] = useState(true);
  const [loadError,setLoadError] = useState("");
  const [ncrs, setNcrs] = useState<Nonconformity[]>([]);
  const [people, setPeople] = useState<NcrPerson[]>([]);
  const [permissions, setPermissions] = useState({
    canDisposition: false,
    currentUserId: "",
    canCompleteAny: false,
  });
  const [selected, setSelected] = useState<Nonconformity | null>(null);
  const draftActions=useDraftActions(`ncr-disposition:${selected?.id||"new"}`);
  const [disposition, setDisposition] = useDraftState(`ncr-disposition:${selected?.id||"new"}`, "disposition", selected?.disposition||"quarantine");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);setLoadError("");
    try {
    const response = await fetch(`/api/nonconformities${new URLSearchParams(window.location.search).get("task")?"?focus="+encodeURIComponent(new URLSearchParams(window.location.search).get("task")!):""}`, { cache: "no-store" });
    const data = (await response.json()) as {
      ncrs?: Nonconformity[];
      people?: NcrPerson[];
      permissions?: {
        canDisposition: boolean;
        currentUserId: string;
        canCompleteAny: boolean;
      };
      error?: string;
    };
    if (!response.ok) {
      throw new Error(data.error || "دریافت عدم انطباق‌ها انجام نشد.");
    }
    setNcrs(data.ncrs || []);
    setPeople(data.people || []);
    setPermissions(
      data.permissions || {
        canDisposition: false,
        currentUserId: "",
        canCompleteAny: false,
      },
    );
    } catch(error){setLoadError(readableError(error));}
    finally {setLoading(false);}
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const statusLabels: Record<string, string> = {
    awaiting_disposition: "در انتظار تعیین تکلیف",
    quarantined: "قرنطینه",
    rework_assigned: "در حال اصلاح",
    awaiting_reinspection: "در انتظار کنترل مجدد",
    awaiting_warehouse: "در انتظار دریافت انبار",
    reopened: "مردود در کنترل مجدد",
    closed_released: "بسته؛ قبول مجدد",
    closed_disposed: "بسته؛ تحویل ضایعات/آسیاب",
  };
  const dispositionLabels: Record<string, string> = {
    quarantine: "قرنطینه",
    rework: "اصلاح",
    scrap: "ضایعات",
    mill: "آسیاب",
  };
  const submitDisposition = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || saving) return;
    const form = new FormData(event.currentTarget);
    const confirmation = await openDialog({title:"تأیید تعیین تکلیف عدم‌انطباق",description:`پرونده ${selected.ncrNo} · ${dispositionLabels[disposition] || disposition} · ${form.get("reason") || ""}`,tone:["scrap","mill"].includes(disposition)?"danger":"default",confirmLabel:"ثبت تصمیم و ارسال به مسئول بعدی"});
    if(!confirmation)return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/nonconformities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set-disposition",
          id: selected.id,
          disposition,
          reason: form.get("reason"),
          assignedToUserId: form.get("assignedToUserId"),
          dueDate: form.get("dueDate"),
          notes: form.get("notes"),
        }),
      });
      const data = (await response.json()) as {
        ncrs?: Nonconformity[];
        people?: NcrPerson[];
        permissions?: typeof permissions;
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "تعیین تکلیف انجام نشد.");
      setNcrs(data.ncrs || []);
      setPeople(data.people || []);
      if (data.permissions) setPermissions(data.permissions);
      draftActions.commit();setSelected(null);
      setMessage("تعیین تکلیف ثبت و به کارپوشه مسئول بعدی ارسال شد.");
      await onChanged();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "تعیین تکلیف انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const completeRework = async (ncr: Nonconformity) => {
    const values = await openDialog({
      draftId:`ncr-rework:${ncr.id}`,
      title: "پایان اصلاح و ارسال برای کنترل مجدد",
      description: `${ncr.productName} · پرونده ${ncr.ncrNo}`,
      confirmLabel: "ارسال به QC",
      fields: [
        {
          name: "quantity",
          label: "تعداد اصلاح‌شده",
          type: "number",
          min: 0.001,
          step: 0.001,
          value: ncr.rejectedQty,
          required: true,
        },
        {
          name: "notes",
          label: "شرح اقدام اصلاحی",
          type: "textarea",
          required: true,
        },
      ],
    });
    if (!values) return;
    const quantity = Number(values.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setError("تعداد اصلاح‌شده باید عددی بزرگ‌تر از صفر باشد.");
      return;
    }
    setError("");
    const response = await fetch("/api/nonconformities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "complete-rework",
        id: ncr.id,
        quantity,
        notes: values.notes,
      }),
    });
    const data = (await response.json()) as {
      ncrs?: Nonconformity[];
      people?: NcrPerson[];
      permissions?: typeof permissions;
      error?: string;
    };
    if (!response.ok) {
      setError(data.error || "ثبت پایان اصلاح انجام نشد.");
      return;
    }
    setNcrs(data.ncrs || []);
    setPeople(data.people || []);
    if (data.permissions) setPermissions(data.permissions);
    markFormCommitted(values);setMessage("بچ اصلاح‌شده برای کنترل مجدد QC ساخته شد.");
    await onChanged();
  };
  const exportNcr = async () => {
    const XLSX = await loadXlsx();
    const rows = ncrs.map((ncr) => ({
      شماره: ncr.ncrNo,
      تاریخ: normalizeJalaliDate(ncr.createdAt),
      محصول: ncr.productName,
      Lot: ncr.lotNumber,
      تعداد_مردود: ncr.rejectedQty,
      واحد: ncr.unit,
      وضعیت: statusLabels[ncr.status] || ncr.status,
      تعیین_تکلیف: dispositionLabels[ncr.disposition] || ncr.disposition,
      علت: ncr.reason,
      مسئول: ncr.assignedToName,
      مهلت: ncr.dueDate,
      توضیحات: ncr.dispositionNotes,
      بسته_توسط: ncr.closedByName,
    }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(rows),
      "عدم انطباق",
    );
    await writeRtlWorkbook(
      workbook,
      `BPA-NCR-${toJalaliString(new Date()).replaceAll("/", "-")}.xlsx`,
    );
  };
  const openCount = ncrs.filter(
    (ncr) => !ncr.status.startsWith("closed_"),
  ).length;
  return (
    <section className="ncr-page">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">از رد QC تا تعیین تکلیف نهایی</p>
          <h1>عدم انطباق، اصلاح و ضایعات</h1>
          <p className="muted">
            هر رد QC پرونده مستقل می‌سازد؛ هیچ موردی بدون تعیین تکلیف، کنترل
            مجدد یا دریافت انبار بسته نمی‌شود.
          </p>
        </div>
        <div className="row-actions no-print">
          <button className="secondary" onClick={exportNcr}>
            خروجی Excel
          </button>
          <button className="secondary" onClick={() => void authorizedPrint()}>
            چاپ / ذخیره PDF
          </button>
        </div>
      </div>
      <DataFeedback loading={loading} error={loadError} label="عدم‌انطباق‌ها" onRetry={load} />
      {!loading && !loadError && <div className="warehouse-kpis">
        <article className="panel">
          <span>پرونده باز</span>
          <strong>{formatNumber(openCount)}</strong>
          <small>نیازمند اقدام</small>
        </article>
        <article className="panel">
          <span>در حال اصلاح</span>
          <strong>
            {formatNumber(
              ncrs.filter((ncr) => ncr.status === "rework_assigned").length,
            )}
          </strong>
          <small>در کارپوشه تولید یا تزریق</small>
        </article>
        <article className="panel">
          <span>بسته‌شده</span>
          <strong>
            {formatNumber(
              ncrs.filter((ncr) => ncr.status.startsWith("closed_")).length,
            )}
          </strong>
          <small>قبول مجدد یا تحویل انبار مقصد</small>
        </article>
      </div>}
      {permissions.canDisposition && selected && (
        <DraftForm draftId={`ncr-disposition:${selected?.id||"new"}`} className="panel ncr-action-form" onSubmit={submitDisposition}>
          <div className="panel-head">
            <div>
              <h3>تعیین تکلیف {<bdi dir="ltr">{selected.ncrNo}</bdi>}</h3>
              <p>
                {selected.productName} · Lot {selected.lotNumber || "—"} ·{" "}
                {formatNumber(selected.rejectedQty)} {selected.unit}
              </p>
            </div>
            <button
              type="button"
              className="row-delete"
              onClick={() => setSelected(null)}
            >
              بستن
            </button>
          </div>
          <div className="fields four">
            <label>
              تصمیم
              <select
                value={disposition}
                onChange={(event) => setDisposition(event.target.value)}
              >
                <option value="quarantine">قرنطینه</option>
                {selected.sourceType !== "incoming" &&
                  !selected.sourceType.startsWith("injection") && (
                    <option value="rework">ارجاع برای اصلاح</option>
                  )}
                <option value="scrap">انبار ضایعات</option>
                {selected.sourceType.startsWith("injection") && (
                  <option value="mill">انبار آسیاب</option>
                )}
              </select>
            </label>
            <label>
              علت
              <input
                name="reason"
                placeholder="علت عدم انطباق / تصمیم"
                required
              />
            </label>
            {disposition === "rework" && (
              <>
                <label>
                  مسئول اصلاح
                  <select name="assignedToUserId" required>
                    <option value="">انتخاب مسئول</option>
                    {people.map((person) => (
                      <option value={person.id} key={person.id}>
                        {person.displayName} · {person.roleTitle}
                      </option>
                    ))}
                  </select>
                </label>
                <JalaliDatePicker
                  label="مهلت اصلاح"
                  name="dueDate"
                  defaultValue={toJalaliString(new Date())}
                />
              </>
            )}
          </div>
          <label className="full-field">
            توضیحات تصمیم
            <textarea
              name="notes"
              placeholder="اقدام مورد انتظار، شرایط قرنطینه یا توضیحات تحویل"
            />
          </label>
          <div className="form-actions">
            <button className="primary" disabled={saving}>
              {saving ? "در حال ثبت…" : "ثبت تعیین تکلیف"}
            </button>
          </div>
        </DraftForm>
      )}
      {(error || message) && (
        <div
          data-scope="purchase"
          className={error ? "form-error" : "profile-success"}
        >
          {error ? readableError(error) : message}
        </div>
      )}
      {!loading && !loadError && <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>کارپوشه عدم انطباق‌ها</h3>
            <p>تاریخچه تصمیم و اقدام هر پرونده حفظ می‌شود.</p>
          </div>
          <span className="badge amber">
            {formatNumber(ncrs.length)} پرونده
          </span>
        </div>
        <div className="responsive-table">
          <CollectionTable label="عدم‌انطباق‌ها">
            <thead>
              <tr>
                <th>پرونده / تاریخ</th>
                <th>محصول / Lot</th>
                <th>مقدار مردود</th>
                <th>وضعیت</th>
                <th>تصمیم / مسئول</th>
                <th>علت</th>
                <th>عملیات</th>
                <th>تاریخچه</th>
              </tr>
            </thead>
            <tbody>
              {ncrs.length ? (
                ncrs.map((ncr) => {
                  const canComplete =
                    ncr.status === "rework_assigned" &&
                    (permissions.canCompleteAny ||
                      permissions.currentUserId === ncr.assignedToUserId);
                  const canDecide =
                    permissions.canDisposition &&
                    [
                      "awaiting_disposition",
                      "quarantined",
                      "reopened",
                    ].includes(ncr.status);
                  return (
                    <tr key={ncr.id} data-workbench-record={ncr.id} tabIndex={-1}>
                      <td>
                        <b>{<bdi dir="ltr">{ncr.ncrNo}</bdi>}</b>
                        <small className="table-subline">
                          {displayDigits(normalizeJalaliDate(ncr.createdAt))}
                        </small>
                      </td>
                      <td>
                        <b>{ncr.productName}</b>
                        <small className="table-subline">
                          Lot: {ncr.lotNumber || "—"}
                        </small>
                      </td>
                      <td>
                        {formatNumber(ncr.rejectedQty)} {ncr.unit}
                      </td>
                      <td>
                        <span
                          className={`status ${ncr.status.startsWith("closed_") ? "done" : ncr.status === "reopened" ? "pending" : "active"}`}
                        >
                          {statusLabels[ncr.status] || ncr.status}
                        </span>
                      </td>
                      <td>
                        {dispositionLabels[ncr.disposition] || "—"}
                        <small className="table-subline">
                          {ncr.assignedToName ||
                            (ncr.status === "awaiting_warehouse"
                              ? "مسئول انبار مقصد"
                              : "—")}
                        </small>
                      </td>
                      <td>{ncr.reason || "—"}</td>
                      <td>
                        <div className="row-actions">
                          {canDecide && (
                            <button
                              type="button"
                              className="row-edit"
                              onClick={() => {
                                setSelected(ncr);

                              }}
                            >
                              تعیین تکلیف
                            </button>
                          )}
                          {canComplete && (
                            <button
                              type="button"
                              className="row-edit"
                              onClick={() => void completeRework(ncr)}
                            >
                              پایان اصلاح
                            </button>
                          )}
                          {ncr.status === "awaiting_reinspection" && (
                            <span className="muted">در کارپوشه QC</span>
                          )}
                          {ncr.status === "awaiting_warehouse" && (
                            <span className="muted">دریافت از منوی انتقال</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <details>
                          <summary>مشاهده</summary>
                          <ul className="ncr-history">
                            {ncr.history.map((row) => (
                              <li key={row.id}>
                                <b>
                                  {displayDigits(normalizeJalaliDate(row.createdAt))} ·{" "}
                                  {row.createdByName}
                                </b>
                                <span>{row.detail}</span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8} className="empty-cell">
                    عدم انطباقی ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </CollectionTable>
        </div>
      </article>}
      {dialogNode}
    </section>
  );
}
