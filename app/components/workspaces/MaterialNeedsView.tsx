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


export function MaterialNeedsView({
  parentPlanVisible = true,
  issuedOrders = [],
  plans,
  loading = false,
  loadError = "",
  products,
  revisions,
  lines,
  items,
  catalogItems,
  onOpenPurchase,
  canCreatePurchase,
}: {
  parentPlanVisible?:boolean;
  issuedOrders?:IssuedMaterialOrder[];
  plans: ProductionPlanRecord[];
  loading?: boolean;
  loadError?: string;
  products: CatalogProduct[];
  revisions: BomRevision[];
  lines: BomLine[];
  items: InventoryItem[];
  catalogItems: InventoryCatalogItem[];
  onOpenPurchase: () => void;
  canCreatePurchase: boolean;
}) {
  const [selectedPlanId, setSelectedPlanId] = useState("all");
  const availableItems=items;
  const availableCatalogItems=catalogItems;
  const effectivePlans:ProductionPlanRecord[]=parentPlanVisible?plans:issuedOrders.map(order=>({id:order.id,planCode:order.orderCode||order.id,planBatchCode:"",planMonth:"",productName:order.productName,bomRevisionId:order.bomRevisionId||"",bomRevisionNo:order.bomRevisionNo||0,targetCount:order.targetCount,startDate:"",dueDate:"",lotNumber:"",priority:"normal",status:"active",notes:"",createdByUserId:"",createdByName:"",createdAt:""}));
  const activePlans = effectivePlans.filter((plan) => plan.status === "active");
  const filteredPlans =
    selectedPlanId === "all"
      ? activePlans
      : activePlans.filter((plan) => plan.id === selectedPlanId);
  // محاسبه باید دقیقاً با همان انتخاب فعلی کاربر انجام شود؛ با تغییر برنامه،
  // حتی اگر داده های انبار هنوز در حال تازه سازی باشند، نتیجه قبلی نمایش داده نشود.
  const needs = calculateMaterialNeeds(
    filteredPlans,
    products,
    revisions,
    lines,
    availableItems,
    availableCatalogItems,
  );
  const missingBomIssues = needs.issues.filter(issue => issue.lineId.startsWith("plan:"));
  const shortageCount = needs.filter((item) => item.shortage > 0).length;
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">{parentPlanVisible?"BOM فعال × برنامه‌های ماهانه × موجودی انبار":"نیاز دستورهای ابلاغ‌شده × موجودی انبار مجاز"}</p>
          <h1>کسری مواد و پیشنهاد خرید</h1>
          <p className="muted">
            {parentPlanVisible?"نمای پیش‌فرض، نیاز تجمیعی همه برنامه‌های فعال است. برای بررسی یک برنامه، آن را از فیلتر انتخاب کنید.":"این بخش فقط نیاز دستورهای ابلاغ‌شده را نشان می‌دهد؛ برنامهٔ ماهانه و هدف‌های ابلاغ‌نشده نمایش داده نمی‌شوند."}
          </p>
        </div>
        {canCreatePurchase && (
          <button type="button" className="primary" onClick={onOpenPurchase} disabled={needs.issues.length > 0} title={needs.issues.length ? "ابتدا ابهام مقدار، واحد یا BOM را رفع کنید." : ""}>
            ثبت درخواست خرید
          </button>
        )}
      </div>
      <article className="panel">
        <div className="fields two">
          <label>
            {parentPlanVisible?"مبنای محاسبه MRP":"مبنای نیاز دستورهای ابلاغ‌شده"}
            <select
              value={selectedPlanId}
              onChange={(event) => setSelectedPlanId(event.target.value)}
            >
              <option value="all">{parentPlanVisible?"تجمیع همه برنامه‌های فعال":"همهٔ دستورهای ابلاغ‌شده"}</option>
              {activePlans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.planCode} · {plan.productName} ·{" "}
                  {formatNumber(plan.targetCount)} عدد
                </option>
              ))}
            </select>
          </label>
          <div className="form-hint">
            {selectedPlanId === "all"
              ? `${formatNumber(activePlans.length)} ${parentPlanVisible?"برنامه فعال":"دستور ابلاغ‌شده"} در محاسبه هستند.`
              : parentPlanVisible?"نیاز و کسری فقط برای برنامه انتخاب‌شده محاسبه می‌شود.":"نیاز و کسری فقط برای دستور انتخاب‌شده محاسبه می‌شود."}
          </div>
        </div>
      </article>
      <DataFeedback loading={loading} error={loadError} label="اطلاعات گزارش تولید و موجودی"/>
      {!loading && !loadError && missingBomIssues.length > 0 && <div className="notice bom-calculation-warning" role="alert">
        <b>نیاز مواد بعضی برنامه‌ها نامشخص است؛ محاسبهٔ MRP آن‌ها متوقف شد.</b>
        <p>برای برنامه‌های بدون BOM معتبر، عدد صفر فرض نشده و درخواست خرید تا رفع ابهام فعال نیست.</p>
        <ul>{missingBomIssues.map(issue => <li key={issue.lineId}>{issue.itemName} — {issue.reason}</li>)}</ul>
        <a href="?view=bom">تکمیل و انتخاب BOM</a>
      </div>}
      {!loading&&!loadError&&<BomCalculationWarning productIds={filteredPlans.map(p=>catalogProductForPlan(products,p.productName)?.id||"")} revisions={revisions} lines={lines} catalogItems={availableCatalogItems}/>}
      {!loading && !loadError && <div className="report-kpis">
        <article className="panel">
          <span>{parentPlanVisible?"برنامه در محاسبه":"دستور در محاسبه"}</span>
          <strong>{formatNumber(filteredPlans.length)}</strong>
          <small>
            {selectedPlanId === "all"
              ? (parentPlanVisible?"تجمیع برنامه‌های فعال":"تجمیع دستورهای ابلاغ‌شده")
              : (parentPlanVisible?"فیلتر برنامه انتخاب‌شده":"فیلتر دستور انتخاب‌شده")}
          </small>
        </article>
        <article className="panel">
          <span>اقلام دارای کسری</span>
          <strong className={shortageCount ? "red-text" : "green-text"}>
            {formatNumber(shortageCount)}
          </strong>
          <small>
            {shortageCount ? "نیازمند تامین یا انتقال" : "کسری محاسبه نشد"}
          </small>
        </article>
        <article className="panel">
          <span>ردیف‌های BOM محاسبه‌شده</span>
          <strong>{formatNumber(needs.length)}</strong>
          <small>نسخه فعال محصول</small>
        </article>
        <article className="panel">
          <span>وضعیت موجودی</span>
          <strong>{shortageCount ? "نیازمند اقدام" : "کافی"}</strong>
          <small>موجودی انبارهای مجاز تجمیع شده است</small>
        </article>
      </div>}
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>ریز نیاز مواد و قطعات</h3>
            <p>ردیف‌های قرمز یعنی موجودی ثبت‌شده برای پوشش برنامه کافی نیست.</p>
          </div>
          <span className={`badge ${shortageCount ? "red" : "green"}`}>
            {formatNumber(shortageCount)} کسری
          </span>
        </div>
        <div className="responsive-table">
          <CollectionTable label="نیاز مواد" loading={loading} error={loadError}>
            <thead>
              <tr>
                <th>قلم</th>
                <th>{parentPlanVisible?"برنامه‌های مرتبط":"دستورهای مرتبط"}</th>
                <th>نیاز برنامه</th>
                <th>موجودی ثبت‌شده</th>
                <th>کسری / مازاد</th>
              </tr>
            </thead>
            <tbody>
              {needs.length ? (
                needs.map((item) => (
                  <tr key={`${item.itemName}-${item.unit}`}>
                    <td>
                      <b>{item.itemName}</b>
                      <small className="table-subline">{item.unit}</small>
                    </td>
                    <td>{item.plans.join("، ")}</td>
                    <td>
                      {formatNumber(item.required)} {item.unit}
                    </td>
                    <td>
                      {formatNumber(item.stock)} {item.unit}
                    </td>
                    <td className={item.shortage ? "red-text" : "green-text"}>
                      {item.shortage
                        ? `${formatNumber(item.shortage)} کسری`
                        : "کافی"}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="empty-cell">
                    {parentPlanVisible?"برای محاسبه، برنامه فعال و BOM دارای مقدار مصرف لازم است.":"دستور ابلاغ‌شده با BOM معتبر برای محاسبه پیدا نشد."}
                  </td>
                </tr>
              )}
            </tbody>
          </CollectionTable>
        </div>
      </article>
    </section>
  );
}
