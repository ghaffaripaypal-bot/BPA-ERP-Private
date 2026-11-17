"use client";
import {DraftForm,useDraftState,useDraftActions} from '../FormDraft';
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {NumericInput} from '../NumericInput';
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


import { AssemblyModuleDefinitions } from "../AssemblyModuleDefinitions";
import { InjectionWeightEntry } from "../InjectionWeightEntry";
import { isSystemOwner } from "../../lib/system-access.mjs";

export function MasterDefinitionsView({ currentUser }: { currentUser: FactoryUser }) {
  const { openDialog, dialogNode } = useActionDialog();
  const { definitions, refresh } = useMasterDefinitions();
  const [category, setCategory] = useState("machine");
  const [editing, setEditing] = useState<MasterDefinition | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const canCreate = userCan(currentUser, "master-definitions", "record");
  const canEdit = userCan(currentUser, "master-definitions", "edit");
  const categories = [
    ["machine", "دستگاه‌ها"],
    ["mold", "قالب‌ها و قطعات"],
    ["material", "مواد اولیه تزریق"],
    ["color", "رنگ، پیگمنت و مستربچ"],
    ["unit", "واحدهای سنجش"],
    ["department", "واحدهای سازمانی"],
    ["job_title", "سمت‌های پرسنلی"],
    ["product_variant", "گونه‌های محصول"],
    ["marital_status", "وضعیت تأهل"],
    ["scrap_reason", "دلایل ضایعات"],
    ["assembly_module", "تعریف ماژول و اجزای آن"],
    ...(isSystemOwner(currentUser) && canEdit ? [["injection_weight", "وزن قطعات تزریقی"]] as const : []),
  ] as const;
  const rows = definitions.filter((row) => row.category === category);
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if ((editing && !canEdit) || (!editing && !canCreate)) {
      setError("اجازه ثبت یا ویرایش تعریف پایه برای نقش شما فعال نیست.");
      return;
    }
    // React clears currentTarget after an awaited update; retain the form before saving.
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/master-definitions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          id: editing?.id,
          category,
          code: form.get("code"),
          name: form.get("name"),
          sortOrder: form.get("sortOrder"),
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "ذخیره تعریف انجام نشد.");
      markFormCommitted(formElement);
      setEditing(null);
      formElement.reset();
      await refresh();
      setMessage("تعریف پایه ذخیره شد و در منوهای کشویی قابل استفاده است.");
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "ذخیره تعریف انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const toggle = async (row: MasterDefinition) => {
    const response = await fetch("/api/master-definitions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set-active",
        id: row.id,
        isActive: !row.isActive,
      }),
    });
    const data = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(data.error || "تغییر وضعیت انجام نشد.");
      return;
    }
    await refresh();
  };
  const remove = async (row: MasterDefinition) => {
    const confirmed = await openDialog({
      draftId:`master-definition-remove:${row.id}`,
      fields: [{name:"confirmCode",label:"کد تعریف را برای تأیید حذف وارد کنید",hint:row.code,required:true}],
      title: "حذف کامل تعریف پایه",
      description: `تعریف «${row.name}» حذف می‌شود؛ عنوان ذخیره‌شده در سوابق قدیمی تغییر نمی‌کند.`,
      confirmLabel: "حذف کامل",
      tone: "danger",
    });
    if (!confirmed) return;
    if(confirmed.confirmCode?.trim()!==row.code){setError("کد تأیید با تعریف انتخاب‌شده مطابقت ندارد؛ حذف انجام نشد.");return;}
    const response = await fetch("/api/master-definitions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", id: row.id }),
    });
    const data = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(data.error || "حذف تعریف انجام نشد.");
      return;
    }
    if (editing?.id === row.id) setEditing(null);
    markFormCommitted(confirmed);
    await refresh();
    setMessage("تعریف پایه حذف شد.");
  };
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">تعاریف پایه دسته‌بندی‌شده</p>
          <h1>دستگاه، قالب و گزینه‌های منو</h1>
          <p className="muted">
            هر گزینه یک کد یکتا دارد؛ حذف عملیاتی به‌صورت بایگانی انجام می‌شود
            تا سوابق قبلی خراب نشوند.
          </p>
        </div>
      </div>
      <WorkspaceSubnav
        label="دسته تعاریف"
        items={categories.map(([id, label]) => ({ id, label }))}
        active={category}
        onChange={(id) => {
          setCategory(id);
          setEditing(null);
        }}
      />
      {category === "injection_weight" ? <InjectionWeightEntry/> : category === "assembly_module" ? <AssemblyModuleDefinitions userId={currentUser.id}/> : <><DraftForm draftId={`master-definition:${category}:${editing?.id||'new'}`}

        key={editing?.id || `new-${category}`}
        className="panel warehouse-form"
        onSubmit={save}
      >
        <div className="panel-head">
          <div>
            <h3>{editing ? "ویرایش تعریف" : "افزودن تعریف جدید"}</h3>
            <p>{categories.find(([id]) => id === category)?.[1]}</p>
          </div>
          {editing && (
            <button
              type="button"
              className="secondary"
              onClick={() => setEditing(null)}
            >
              انصراف
            </button>
          )}
        </div>
        <div className="fields three">
          <label>
            کد یکتا
            <input
              name="code"
              defaultValue={editing?.code || ""}
              dir="ltr"
              required
            />
          </label>
          <label>
            عنوان فارسی
            <input name="name" defaultValue={editing?.name || ""} required />
          </label>
          <label>
            ترتیب نمایش (عدد کمتر، بالاتر)
            <NumericInput
              name="sortOrder"
              type="number"
              min="0"
              defaultValue={editing?.sortOrder || Math.max(0, ...rows.map((row) => row.sortOrder)) + 10}
            />
            <small>۱۰، ۲۰، ۳۰… فاصله‌گذاری عمدی است؛ مثلاً با ۱۵ می‌توانید گزینه‌ای را بین ۱۰ و ۲۰ قرار دهید.</small>
          </label>
        </div>
        {error && <div className="form-error">{readableError(error)}</div>}
        {message && <div className="profile-success">{message}</div>}
        <div className="form-actions">
          <button className="primary" disabled={saving}>
            {saving ? "در حال ذخیره…" : "ذخیره تعریف"}
          </button>
        </div>
      </DraftForm>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>{categories.find(([id]) => id === category)?.[1]}</h3>
            <p>
              فعال‌ها در Dropdown دیده می‌شوند؛ بایگانی سابقه را حفظ می‌کند و
              حذف کامل نیز با ثبت ممیزی در دسترس است.
            </p>
          </div>
          <span className="badge blue">{formatNumber(rows.length)} ردیف</span>
        </div>
        <div className="responsive-table">
          <SortableTable>
            <thead>
              <tr>
                <th>ترتیب</th>
                <th>کد</th>
                <th>عنوان</th>
                <th>وضعیت</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{formatNumber(row.sortOrder)}</td>
                  <td dir="ltr">{<bdi dir="ltr">{row.code}</bdi>}</td>
                  <td>
                    <b>{row.name}</b>
                  </td>
                  <td>
                    <span
                      className={`status ${row.isActive ? "done" : "pending"}`}
                    >
                      {row.isActive ? "فعال" : "بایگانی"}
                    </span>
                  </td>
                  <td>
                    <details className="row-action-menu"><summary>اقدامات تعریف</summary><div className="row-actions">
                      {canEdit && <button
                        type="button"
                        className="row-edit"
                        onClick={() => setEditing(row)}
                      >
                        ویرایش
                      </button>}
                      {canEdit && <button
                        type="button"
                        className={row.isActive ? "row-delete" : "secondary"}
                        onClick={() => void toggle(row)}
                      >
                        {row.isActive ? "بایگانی" : "بازگردانی"}
                      </button>}
                      {canEdit && <button
                        type="button"
                        className="row-delete"
                        onClick={() => void remove(row)}
                      >
                        حذف کامل
                      </button>}
                    </div></details>
                  </td>
                </tr>
              ))}
            </tbody>
          </SortableTable>
        </div>
      </article>
      </>}
      {dialogNode}
    </section>
  );
}
