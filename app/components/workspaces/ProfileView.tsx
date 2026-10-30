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


export function ProfileView({
  currentUser,
  onChanged,
  onNavigate,
}: {
  currentUser: FactoryUser;
  onChanged: (user: FactoryUser) => void;
  onNavigate: (view: View, qcSection?: string) => void;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const [username, setUsername] = useState(currentUser.username);
  const [email, setEmail] = useState(currentUser.email || "");
  const [mobile, setMobile] = useState(currentUser.mobile || "");
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [profilePasswordPolicy, setProfilePasswordPolicy] = useState<{id:string;minLength:6}|null>(null);
  const profilePasswordMinimum = profilePasswordPolicy?.id === currentUser.id ? profilePasswordPolicy.minLength : undefined;
  const [confirmPin, setConfirmPin] = useState("");
  const [avatarData, setAvatarData] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [tokens, setTokens] = useState<ApiToken[]>([]);
  const [tokenLabel, setTokenLabel] = useState("اتصال گزارش‌گیری");
  const [newApiToken, setNewApiToken] = useState("");
  const canManageApi = currentUser.id === "usr-milad-zamani";
  const apiBase =
    typeof window === "undefined" ? "" : `${window.location.origin}/api/v1`;

  const refresh = useCallback(async () => {
    const response = await fetch("/api/profile", { cache: "no-store" });
    const data = (await response.json()) as {
      user?: FactoryUser;
      apiTokens?: ApiToken[];
      passwordPolicy?: {minLength?: number};
    };
    if (response.ok) {
      if (data.user) {
        onChanged(data.user);
        setUsername(data.user.username);
        setEmail(data.user.email || "");
        setMobile(data.user.mobile || "");
      }
      if (data.user && (data.passwordPolicy?.minLength === 6)) setProfilePasswordPolicy({id:data.user.id,minLength:data.passwordPolicy.minLength});
      setTokens(data.apiTokens ?? []);
    }
  }, [onChanged]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    if (newPin && newPin !== confirmPin) {
      setError("رمز ورود جدید و تکرار آن یکسان نیست.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, email, mobile, currentPin, newPin, avatarData }),
      });
      const data = (await response.json()) as {
        user?: FactoryUser;
        error?: string;
      };
      if (!response.ok || !data.user)
        throw new Error(data.error || "ذخیره تغییرات انجام نشد.");
      onChanged(data.user);
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      setAvatarData("");
      setMessage("اطلاعات حساب شما ذخیره شد.");
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "ذخیره تغییرات انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };

  const chooseAvatar = (file?: File) => {
    if (!file) return;
    if (
      !/^image\/(png|jpeg|webp)$/.test(file.type) ||
      file.size > 2 * 1024 * 1024
    ) {
      setError("عکس PNG، JPG یا WebP و حداکثر ۲ مگابایت انتخاب کنید.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setAvatarData(String(reader.result || ""));
    reader.readAsDataURL(file);
  };

  const createToken = async () => {
    setError("");
    setNewApiToken("");
    const response = await fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create-token", label: tokenLabel }),
    });
    const data = (await response.json()) as {
      apiToken?: { token: string };
      error?: string;
    };
    if (!response.ok || !data.apiToken) {
      setError(data.error || "ساخت کلید API انجام نشد.");
      return;
    }
    setNewApiToken(data.apiToken.token);
    await refresh();
  };

  const revokeToken = async (id: string) => {
    const confirmed = await openDialog({
      title: "غیرفعال‌کردن کلید API",
      description:
        "اتصال هر نرم‌افزاری که از این کلید استفاده می‌کند بلافاصله قطع می‌شود.",
      confirmLabel: "غیرفعال‌کردن",
      tone: "danger",
    });
    if (!confirmed) return;
    await fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "revoke-token", id }),
    });
    await refresh();
  };

  return (
    <section className="profile-workspace">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">حساب کاربری و اتصال‌ها</p>
          <h1>پروفایل {currentUser.displayName}</h1>
          <p className="muted">
            شماره موبایل، ایمیل، عکس و رمز ورود شخصی خود را مدیریت کنید. تغییر رمز
            و تغییر شمارهٔ موبایل با واردکردن رمز ورود فعلی انجام می‌شود.
          </p>
        </div>
        <span className="revision-chip">{currentUser.roleTitle}</span>
      </div>

      <nav className="profile-section-nav" aria-label="بخش‌های حساب کاربری">{[['account','اطلاعات و رمز'],['appearance','ظاهر'],['notifications','اعلان‌ها'],['security','امنیت ورود']].map(([id,label])=><button type="button" className="secondary" key={id} aria-label={`بازکردن ${label}`} aria-controls={`profile-${id}`} onClick={()=>{const section=document.getElementById(`profile-${id}`) as HTMLDetailsElement|null;if(section){section.open=true;section.querySelector('summary')?.focus();section.scrollIntoView({block:'start'});}}}>{label}</button>)}</nav>
      <details className="profile-section" id="profile-account" open><summary>اطلاعات حساب، عکس و رمز عبور</summary>
      <article className="panel profile-photo-panel">
        <div>
          <UserAvatar
            name={currentUser.displayName}
            avatarKey={avatarData ? undefined : currentUser.avatarKey}
            large
          />
          {avatarData && (
            <img
              className="profile-avatar-preview"
              src={avatarData}
              alt="پیش‌نمایش عکس پروفایل"
            />
          )}
        </div>
        <span>
          <b>عکس پروفایل</b>
          <small>در چت و سربرگ حساب نمایش داده می‌شود.</small>
        </span>
        <label className="backup-file">
          انتخاب عکس
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => chooseAvatar(event.target.files?.[0])}
          />
        </label>
      </article>
        <form className="panel profile-form" onSubmit={saveProfile}>
          <div className="panel-head">
            <div>
              <h3>اطلاعات ورود و تماس</h3>
              <p>این تنظیمات فقط مربوط به حساب خود شماست.</p>
            </div>
          </div>
          <div className="fields three">
            <label>
              نام کاربری
              <input
                dir="ltr"
                value={username}
                onChange={(event) => setUsername(event.target.value.toLowerCase())}
                minLength={3}
                maxLength={32}
                pattern="[a-z0-9][a-z0-9._-]{2,31}"
                name="username" autoComplete="username"
                spellCheck={false}
                placeholder="مثال: zamani"
              />
              <small>برای ورود بعدی از نام جدید استفاده کنید.</small>
            </label>
            <label>
              شماره موبایل
              <input
                type="tel"
                inputMode="numeric"
                dir="ltr"
                value={mobile}
                onChange={(event) => setMobile(event.target.value)}
                placeholder="0912xxxxxxx"
              />
            </label>
            <label>
              ایمیل
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@company.com"
              />
            </label>
          </div>
          <div className="form-section-head separated">
            <span>۱</span>
            <div>
              <h3>تغییر رمز ورود</h3>
              <p>برای تغییر شمارهٔ موبایل یا رمز ورود، رمز فعلی را وارد کنید؛ در غیر این صورت این بخش را خالی بگذارید.</p>
            </div>
          </div>
          <div className="fields three">
            <label>
              رمز ورود فعلی
              <input
                type="password"
                style={{ textAlign: "right" }}
                name="currentPin" autoComplete="current-password" value={currentPin}
                onChange={(event) => setCurrentPin(event.target.value)}
              />
            </label>
            <label>
              رمز ورود جدید
              <input
                type="password"
                style={{ textAlign: "right" }}
                minLength={profilePasswordMinimum ?? 6}
                name="newPin" autoComplete="new-password" value={newPin}
                onChange={(event) => setNewPin(event.target.value)}
              />
            </label>
            <label>
              تکرار رمز ورود جدید
              <input
                type="password"
                style={{ textAlign: "right" }}
                minLength={profilePasswordMinimum ?? 6}
                name="confirmPin" autoComplete="new-password" value={confirmPin}
                onChange={(event) => setConfirmPin(event.target.value)}
              />
            </label>
          </div>
          <NewPasswordConditions password={newPin} username={username} mobile={mobile} minLength={profilePasswordMinimum} />
          {error && <div className="form-error" role="alert">{readableError(error)}</div>}
          {message && <div className="profile-success" role="status">{message}</div>}
          <div className="form-actions">
            <button className="primary" type="submit" disabled={saving}>
              {saving ? "در حال ذخیره…" : "ذخیره تغییرات"}
            </button>
          </div>
        </form>      </details>
      <details className="profile-section" id="profile-appearance"><summary>ظاهر و پس‌زمینه</summary><AppearanceSettings /></details>
      <details className="profile-section" id="profile-notifications"><summary>اعلان‌ها و دستگاه‌های من</summary><PushPreferences /></details>
      <details className="profile-section" id="profile-security"><summary>روش ورود، نشست‌ها و تأیید دومرحله‌ای</summary><ActiveSessions key={currentUser.id}/><LoginMethods /><SecondFactorSettings /></details>
        {canManageApi && (<details className="profile-section" id="profile-connections"><summary>اتصال‌های نرم‌افزاری</summary>
          <article className="panel api-panel">
            <div className="panel-head">
              <div>
                <h3>اتصال API</h3>
                <p>
                  برای اتصال ابزار گزارش‌گیری یا نرم‌افزار دیگر به داده‌های BPA
                  ERP.
                </p>
              </div>
              <span className="badge blue">v1</span>
            </div>
            <div className="fields two">
              <label>
                نام اتصال
                <input
                  value={tokenLabel}
                  onChange={(event) => setTokenLabel(event.target.value)}
                />
              </label>
              <div className="api-create">
                <button
                  className="secondary"
                  type="button"
                  onClick={() => void createToken()}
                >
                  ساخت کلید API
                </button>
              </div>
            </div>
            {newApiToken && (
              <div className="api-secret">
                <b>این کلید فقط همین یک‌بار نمایش داده می‌شود:</b>
                <code>{newApiToken}</code>
                <button
                  type="button"
                  className="row-edit"
                  onClick={() =>
                    void navigator.clipboard?.writeText(newApiToken)
                  }
                >
                  کپی
                </button>
              </div>
            )}
            <div className="api-docs">
              <b>آدرس‌های اتصال</b>
              <code>GET {apiBase}/health</code>
              <code>GET {apiBase}/production-plans</code>
              <code>
                GET {apiBase}/workflow-records?formType=qc&amp;from=1405/01/01
              </code>
              <small>
                در هدر درخواست بفرستید: Authorization: Bearer کلید-API
              </small>
            </div>
            <div className="token-list">
              {tokens.length ? (
                tokens.map((token) => (
                  <div key={token.id}>
                    <span>
                      <b>{token.label}</b>
                      <small>
                        {token.prefix}… · آخرین استفاده:{" "}
                        {token.lastUsedAt || "هنوز استفاده نشده"}
                      </small>
                    </span>
                    <button
                      type="button"
                      className="row-delete"
                      onClick={() => void revokeToken(token.id)}
                    >
                      غیرفعال‌کردن
                    </button>
                  </div>
                ))
              ) : (
                <p className="muted">هنوز کلید API ساخته نشده است.</p>
              )}
            </div>
          </article>
</details>)}
      {isQaOwner(currentUser)&&<details className="profile-section" id="profile-audit"><summary>نقشه دسترسی و ابزارهای مدیر</summary><AuditRouteDirectory allowedViews={userVisibleViews(currentUser)} onNavigate={onNavigate}/></details>}
      {dialogNode}
    </section>
  );
}
