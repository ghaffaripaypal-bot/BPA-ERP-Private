"use client";
import {DraftForm,useDraftState,useDraftActions} from '../FormDraft';
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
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
import {managerDailyLogScope,permissionAllows} from "../../lib/access-policy.mjs";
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


export function UserAdminView({
  users,
  currentUser,
  onChanged,
  onSessionChanged,
}: {
  users: FactoryUser[];
  currentUser: FactoryUser;
  onChanged: (users: FactoryUser[]) => void;
  onSessionChanged: (user: FactoryUser) => void;
}) {
  const [selected, setSelected] = useState<FactoryUser | null>(null);
  const [adminNewPassword, setAdminNewPassword] = useState("");
  const [adminPasswordUsername, setAdminPasswordUsername] = useState("");
  const [adminPasswordMobile, setAdminPasswordMobile] = useState("");
  const userDraftId=`settings-user:${selected?.id||'new'}`;
  const {hasDraft:hasUserDraft}=useDraftActions(userDraftId);
  const [adminPasswordRole, setAdminPasswordRole] = useDraftState(userDraftId,'roleTitle',"کارمند اداری");
  const [adminPasswordPolicy, setAdminPasswordPolicy] = useState<{key:string;minLength:6}|null>(null);
  const passwordPolicyKey = `${selected?.id || ""}|${adminPasswordRole}`;
  const adminPasswordMinimum = adminPasswordPolicy?.key === passwordPolicyKey ? adminPasswordPolicy.minLength : undefined;

  const canReadDailyLog=permissionAllows(currentUser,managerDailyLogScope);
  const defaultAdminTab=permissionAllows(currentUser,'admin:roles')?'roles':permissionAllows(currentUser,'admin:users')?'users':canReadDailyLog?'logs':'users';
  const [requestedAdminTab, setAdminTab] = useState<"roles" | "users" | "logs">(defaultAdminTab);
  const adminTab=requestedAdminTab==='logs'&&!canReadDailyLog?defaultAdminTab:requestedAdminTab;
  const changeAccessContext=(change:()=>void)=>{if(document.querySelector('.detailed-access[data-access-dirty="true"]')&&!window.confirm('تغییرات دسترسی ذخیره نشده است. کنار گذاشته شود؟'))return;change();};
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [roles, setRoles] = useState<string[]>([]);
  const [selectedRole, setSelectedRole] = useState("");
  const [newRoleName, setNewRoleName] = useDraftState('settings-role:new','roleTitle',"");
  const roleDraftActions=useDraftActions('settings-role:new');
  const [creatingRole, setCreatingRole] = useState(false);
  const [rolesLoading, setRolesLoading] = useState(true);
  const [rolesLoadError, setRolesLoadError] = useState("");
  const refreshRoleAccess = useCallback(async () => {
    if(!permissionAllows(currentUser,'admin:roles')){setRoles([...new Set(users.map(u=>u.roleTitle))]);setRolesLoading(false);return;}
    setRolesLoading(true);
    setRolesLoadError("");
    try {
      const response = await fetch("/api/admin/roles", { cache: "no-store" });
      const data = (await response.json()) as {
        roles?: string[];
        permissions?: RolePermission[];
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || "دریافت سطح دسترسی انجام نشد.");
      }
      setRoles(data.roles ?? []);
      setSelectedRole((current) => data.roles?.includes(current) ? current : data.roles?.[0] || "");
    } catch (error) { setRolesLoadError(error instanceof Error ? error.message : "دریافت نقش‌ها انجام نشد."); }
    finally { setRolesLoading(false); }
  }, [currentUser,users]);
  useEffect(() => {
    void refreshRoleAccess();
  }, [refreshRoleAccess]);

  useEffect(() => {
    setAdminNewPassword("");
    setAdminPasswordUsername(selected?.username || "");
    setAdminPasswordMobile(selected?.mobile || "");
    if(!hasUserDraft)setAdminPasswordRole(selected?.roleTitle || (roles.includes("کارمند اداری") ? "کارمند اداری" : roles[0] || "کارمند اداری"));
  }, [selected, roles,hasUserDraft,setAdminPasswordRole]);
  useEffect(() => {
    let active = true;
    setAdminPasswordPolicy(null);
    if (!permissionAllows(currentUser, 'admin:users', 'edit') || !adminPasswordRole) return;
    const query = new URLSearchParams({passwordPolicy:'1',id:selected?.id || '',roleTitle:adminPasswordRole});
    void fetch(`/api/admin/users?${query}`, {cache:'no-store'}).then(async response => {
      const data = await response.json() as {passwordPolicy?:{minLength?:number}};
      if (active && response.ok && (data.passwordPolicy?.minLength === 6)) setAdminPasswordPolicy({key:passwordPolicyKey,minLength:data.passwordPolicy.minLength});
    }).catch(() => { /* Generic conditions remain visible; server still enforces. */ });
    return () => { active = false; };
  }, [currentUser, selected?.id, adminPasswordRole, passwordPolicyKey]);

  const accessNavItems = navItems.filter((item) => item.id !== "profile" && item.id !== "injection-materials");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setSaving(true);
    setError("");
    setMessage("");
    const form = new FormData(formElement);
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selected?.id || "",
          username: form.get("username"),
          displayName: form.get("displayName"),
          roleTitle: form.get("roleTitle"),
          email: form.get("email"),
          mobile: form.get("mobile"),
          newPin: form.get("newPin"),
          isActive: form.get("isActive") === "on",
        }),
      });
      const data = (await response.json()) as {
        users?: FactoryUser[];
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "ذخیره انجام نشد.");
      markFormCommitted(formElement);
      onChanged(data.users || []);
      setSelected(null);
      setAdminNewPassword("");
      setMessage("اطلاعات کاربر ذخیره شد.");
      formElement.reset();
      await refreshRoleAccess();
    } catch (e) {
      setError(e instanceof Error ? e.message : "ذخیره انجام نشد.");
    } finally {
      setSaving(false);
    }
  };
  const createRole = async () => {
    const roleTitle = newRoleName.trim();
    if (!roleTitle) return;
    setSaving(true);
    setCreatingRole(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create-role", roleTitle }),
      });
      const data = (await response.json()) as {
        roleTitle?: string;
        created?: boolean;
        roles?: string[];
        permissions?: RolePermission[];
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "تعریف نقش انجام نشد.");
      setRoles(data.roles ?? []);
      const savedRole = data.roleTitle || roleTitle;
      if (!data.roles?.includes(savedRole)) throw new Error("پاسخ ثبت نقش کامل نیست؛ فهرست نقش‌ها را تازه‌سازی کنید.");
      roleDraftActions.commit();
      setSelectedRole(savedRole);
      setNewRoleName("");
      setMessage(
        data.created === false ? `نقش «${savedRole}» از قبل وجود دارد؛ دسترسی‌های قبلی آن حفظ شد.` : `نقش «${savedRole}» تعریف شد و در فهرست انتخاب نقش کاربر هم در دسترس است؛ اکنون دسترسی‌های آن را تنظیم کنید.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعریف نقش انجام نشد.");
    } finally {
      setSaving(false);
      setCreatingRole(false);
    }
  };
  useEffect(() => {
    if (selected && adminTab === "users")
      window.requestAnimationFrame(() =>
        document
          .querySelector(".user-admin-form")
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
  }, [adminTab, selected]);

  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">تعاریف پایه · امنیت سامانه</p>
          <h1>کاربران، نقش‌ها و سطح دسترسی</h1>
          <p className="muted">
            مدیریت محصول در «محصولات و BOM» و تاریخچه ممیزی در «گزارش‌ها» قرار
            دارد.
          </p>
        </div>
        {adminTab === "users" && permissionAllows(currentUser,'admin:users') && (
          <button
            type="button"
            className="secondary"
            onClick={() => {
              changeAccessContext(()=>{setSelected(null);setError("");});
            }}
          >
            ＋ کاربر جدید
          </button>
        )}
      </div>
      <div
        className="admin-section-tabs"
        role="tablist"
        aria-label="بخش مدیریت"
      >
        <button
          type="button"
          role="tab"
          aria-selected={adminTab === "roles"}
          className={adminTab === "roles" ? "active" : ""}
          disabled={!permissionAllows(currentUser,'admin:roles')}
          onClick={() => changeAccessContext(()=>setAdminTab("roles"))}
        >
          <b>۱</b>
          <span>تعریف نقش و دسترسی</span>
          <small>{formatNumber(roles.length)} نقش</small>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={adminTab === "users"}
          className={adminTab === "users" ? "active" : ""}
          disabled={!permissionAllows(currentUser,'admin:users')}
          onClick={() => changeAccessContext(()=>setAdminTab("users"))}
        >
          <b>۲</b>
          <span>مدیریت کاربران</span>
          <small>{formatNumber(users.length)} کاربر</small>
        </button>
      </div>
      {error && <div className="form-error">{readableError(error)}</div>}
      {message && (
        <div className="notice">
          <div className="pulse" />
          <span>{message}</span>
        </div>
      )}
      {canReadDailyLog && <button type="button" className="row-edit" aria-pressed={adminTab === "logs"} onClick={()=>changeAccessContext(()=>setAdminTab("logs"))}>سوابق روزانهٔ مدیر</button>}
      {adminTab === "logs" && canReadDailyLog && <ManagerDailyLog DatePicker={JalaliDatePicker}/>}
      {adminTab === "roles" && permissionAllows(currentUser,'admin:roles') && (
        <article className="panel role-access-panel">
          <div className="panel-head">
            <div>
              <h3>تعریف نقش و سطح دسترسی</h3>
              <p>
                نقش جدید بسازید و مجوزهای هر بخش را جدا تنظیم کنید. برای استثنای یک نفر، از مدیریت کاربران و ویرایش همان کاربر استفاده کنید.
              </p>
            </div>
            <div className="role-access-tools">
              <label className="role-picker">
                نقش
                <select
                  value={selectedRole}
                  onChange={(event) => changeAccessContext(()=>setSelectedRole(event.target.value))}
                >
                  {roles.map((role) => (
                    <option key={role}>{role}</option>
                  ))}
                </select>
              </label>
              <DraftForm draftId="settings-role:new" onSubmit={event=>{event.preventDefault();void createRole();}}><label>
                نقش جدید
                <span className="inline-role-create">
                  <input
                    value={newRoleName}
                    onChange={(event) => setNewRoleName(event.target.value)}
                    placeholder="مثلاً مسئول فنی"
                  />
                  <button
                    type="button"
                    className="secondary"
                    disabled={saving || rolesLoading || Boolean(rolesLoadError) || !newRoleName.trim()}
                    onClick={() => void createRole()}
                  >
                    {creatingRole ? "در حال تعریف نقش…" : "＋ ثبت نقش جدید"}
                  </button>
                </span>
              </label></DraftForm>
            </div>
          </div>
          {rolesLoading && <p role="status">در حال دریافت فهرست نقش‌ها…</p>}
          {rolesLoadError && <p className="form-error" role="alert">{readableError(rolesLoadError)}</p>}
          <button type="button" className="secondary" disabled={saving || rolesLoading} onClick={() => void refreshRoleAccess()}>تازه‌سازی فهرست نقش‌ها</button>
          {selectedRole && <DetailedAccessEditor key={selectedRole} kind="role" id={selectedRole} items={accessNavItems} canEdit={permissionAllows(currentUser,'admin:roles','edit')} onSaved={async()=>{await refreshRoleAccess(); const response=await fetch('/api/auth/me',{cache:'no-store'});const data=await response.json();if(response.ok&&data.user)onSessionChanged(data.user);}}/>}
        </article>
      )}
      {adminTab === "users" && permissionAllows(currentUser,'admin:users') && (
        <>
          <DraftForm draftId={`settings-user:${selected?.id||'new'}`}
            key={selected?.id || "new-user"}
            className="panel user-admin-form"
            onSubmit={submit}
          >
            <div className="panel-head">
              <div>
                <h3>
                  {selected
                    ? `ویرایش ${selected.displayName}`
                    : "تعریف کاربر جدید"}
                </h3>
                <p>
                  برای کاربر جدید رمز ورود اولیه الزامی است و کاربر در اولین ورود
                  باید آن را تغییر دهد.
                </p>
              </div>
            </div>
            <div className="fields four">
              <label>
                نام و نام خانوادگی
                <input
                  name="displayName"
                  defaultValue={selected?.displayName || ""}
                  required
                />
              </label>
              <label>
                نام کاربری انگلیسی
                <input
                  name="username"
                  onChange={event => setAdminPasswordUsername(event.target.value)}
                  defaultValue={selected?.username || ""}
                  required
                />
              </label>
              <label>
                نقش
                <select
                  name="roleTitle"
                  value={adminPasswordRole}
                  onChange={event => setAdminPasswordRole(event.target.value)}
                >
                  {(roles.length
                    ? roles
                    : [
                        "مدیر تولید",
                        "سرپرست تولید",
                        "سرپرست تزریق",
                        "سرپرست QC",
                        "مسئول QC",
                        "سرپرست انبارها",
                        "مسئول انبار کلین‌روم",
                        "مسئول واحد بسته‌بندی",
                        "کمک‌سرپرست تولید",
                        "کارمند اداری",
                      ]
                  ).map((role) => (
                    <option key={role}>{role}</option>
                  ))}
                </select>
              </label>
              <label>
                رمز ورود جدید
                <input
                  name="newPin"
                  autoComplete="new-password"
                  value={adminNewPassword}
                  onChange={event => setAdminNewPassword(event.target.value)}
                  type="password"
                style={{ textAlign: "right" }}
                  minLength={adminPasswordMinimum ?? 6}
                  required={!selected}
                  placeholder={selected ? "بدون تغییر" : "حداقل ۶ نویسه"}
                />
              </label>
            </div>
            <NewPasswordConditions password={adminNewPassword} username={adminPasswordUsername} mobile={adminPasswordMobile} minLength={adminPasswordMinimum} />
            <div className="fields three">
              <label>
                شماره موبایل برای ورود
                <input name="mobile" onChange={event => setAdminPasswordMobile(event.target.value)} type="tel" inputMode="tel" autoComplete="tel" dir="ltr" defaultValue={selected?.mobile || ""} placeholder="09xxxxxxxxx" />
              </label>
              <label>
                ایمیل
                <input
                  name="email"
                  type="email"
                  defaultValue={selected?.email || ""}
                />
              </label>
              <label>
                <span>وضعیت حساب</span>
                <span className="checkbox-line">
                  <input
                    name="isActive"
                    type="checkbox"
                    defaultChecked={
                      selected ? Boolean(selected.isActive) : true
                    }
                  />{" "}
                  فعال
                </span>
              </label>
            </div>
            <div className="form-actions">
              <button className="primary" disabled={saving}>
                {saving ? "در حال ذخیره…" : "ذخیره کاربر"}
              </button>
            </div>
          </DraftForm>
          {selected && <article className="panel"><DetailedAccessEditor key={selected.id} kind="user" id={selected.id} items={accessNavItems} canEdit={permissionAllows(currentUser,'admin:users','edit')} onSaved={async()=>{if(selected.id===currentUser.id){const response=await fetch('/api/auth/me',{cache:'no-store'});const data=await response.json();if(response.ok&&data.user)onSessionChanged(data.user);}}}/></article>}
          {selected && permissionAllows(currentUser,'admin:users','view') && permissionAllows(currentUser,'admin:users','edit') && <ActiveSessions key={'sessions:'+selected.id} targetUserId={selected.id}/>}
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>فهرست کاربران</h3>
                <p>برای ویرایش، روی دکمه همان ردیف بزنید.</p>
              </div>
            </div>
            <div className="responsive-table">
              <SortableTable>
                <thead>
                  <tr>
                    <th>نام</th>
                    <th>نام کاربری</th>
                    <th>نقش</th>
                    <th>وضعیت</th>
                    <th>عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((user) => (
                    <tr key={user.id}>
                      <td>
                        <b>{user.displayName}</b>
                      </td>
                      <td>{user.username}</td>
                      <td>{user.roleTitle}</td>
                      <td>
                        <span
                          className={`status ${user.isActive ? "done" : "pending"}`}
                        >
                          {user.isActive ? "فعال" : "غیرفعال"}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="row-edit"
                          onClick={() => {
                            changeAccessContext(()=>{setSelected(user);setError("");});
                          }}
                        >
                          ویرایش
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </SortableTable>
            </div>
          </article>
        </>
      )}
    </section>
  );
}
