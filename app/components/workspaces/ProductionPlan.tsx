"use client";
import {usePlanningWorkspace} from '../PlanningWorkspace';
import {usePlanProgress} from '../usePlanProgress';
import {matchesPlanningScope} from '../../lib/planning-workspace.mjs';
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {DraftForm,useDraftState} from "../FormDraft";
import {authorizedPrint} from '../../lib/access-output-client.mjs';

import {PlanningMaterialOverview} from '../PlanningMaterialOverview';
import {ProductionPlanShortage,useProductionPlanShortages} from '../ProductionPlanShortage';
import {planDeadline} from '../../lib/production-plan-deadline.mjs';
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {permissionAllows} from "../../lib/access-policy.mjs";
import {CollectionTable} from "../../components/CollectionTable";
import {readableError} from "../../lib/ui-feedback.mjs";
import {observeAppLocation,pushAppLocation} from "../../lib/app-history.mjs";
import { displayDigits } from "../../lib/display-format.mjs";
import { isQaOwner } from "../../lib/qa-role.mjs";
import {planCalendarIssue} from '../../lib/factory-integrity.mjs';
import {
  FormEvent,
  useEffect,
  useRef,
  useState,
} from "react";










import type {FactoryUser,CatalogProduct,BomRevision,ProductionPlanRecord} from './WorkspaceTypes';
import {loadXlsx,writeRtlWorkbook,useActionDialog,DataFeedback,readApiJson,IntegerInput,userCan,formatNumber,toJalaliString,normalizeJalaliDate,JalaliDatePicker} from "./WorkspaceShared";
import {OperationFeedback,JalaliMonthPicker} from './WorkspacePrivate';


export function ProductionPlan({
  plans,
  loading,
  loadError,
  currentUser,
  products,
  onChanged,
  onRetry,
}: {
  plans: ProductionPlanRecord[];
  loading: boolean;
  loadError: string;
  currentUser: FactoryUser;
  products: CatalogProduct[];
  revisions: BomRevision[];
  onChanged: () => Promise<void>;
  onRetry: () => void;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const planning=usePlanningWorkspace();
  const materialShortages=useProductionPlanShortages(plans);
  const canReadProgress=Boolean(planning&&["progress","ppc","reports"].some(view=>permissionAllows(currentUser,view,"view")));
  const planProgress=usePlanProgress(plans,canReadProgress);
  const [showForm, setShowForm] = useState(false);
  const [showArchive, setShowArchive] = useState(false);
  const [focusedPlanId,setFocusedPlanId]=useState(()=>typeof window==='undefined'?'':new URLSearchParams(window.location.search).get("plan")||'');
  useEffect(()=>observeAppLocation(()=>setFocusedPlanId(new URLSearchParams(location.search).get("plan")||'')),[]);
  const focusedArchive=Boolean(focusedPlanId&&plans.some(plan=>plan.id===focusedPlanId&&plan.status==="closed"));
  useEffect(()=>{if(focusedArchive)setShowArchive(true);},[focusedArchive]);
  const focusedPlans=plans.filter(plan=>focusedPlanId ? plan.id===focusedPlanId : !planning || matchesPlanningScope(plan,planning.scope,planning.months));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedCode, setSavedCode] = useState("");
  const [planLines, setPlanLines] = useDraftState('production-plan', "planLines", [
    { key: "line-1", productId: "", targetCount: "", priority: "normal" },
  ]);
  const planLineSequence = useRef(1);
  const activePlans = focusedPlans.filter((plan) => plan.status !== "closed");
  const archivedPlans = focusedPlans.filter((plan) => plan.status === "closed");
  const latestPlan = activePlans[0];
  const today = new Date();
  const due = new Date(today);
  due.setDate(due.getDate() + 30);
  const activeProducts = products.filter((product) =>
    Boolean(product.isActive),
  );
  const canCreatePlan =
    (currentUser.roleTitle.includes("مدیر تولید") || isQaOwner(currentUser) ||
      /برنامه.?ریزی/.test(currentUser.roleTitle)) &&
    userCan(currentUser, "plan", "record");
  const canEditPlan =
    (currentUser.roleTitle.includes("مدیر تولید") || isQaOwner(currentUser) ||
      /برنامه.?ریزی/.test(currentUser.roleTitle)) &&
    userCan(currentUser, "plan", "edit");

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
          lines: planLines.map((line) => ({
            productId: line.productId,
            productName:
              activeProducts.find((product) => product.id === line.productId)
                ?.name || "",
            targetCount: line.targetCount,
            priority: line.priority,
          })),
          notes: form.get("notes"),
          createdByUserId: currentUser.id,
          createdByName: currentUser.displayName,
        }),
      });
      const data = await readApiJson<{ batchCode?: string; error?: string }>(
        response,
        "ثبت برنامه انجام نشد",
      );
      if (!response.ok) throw new Error(data.error || "ثبت برنامه انجام نشد.");
      setSavedCode(data.batchCode || "برنامه جدید");
      markFormCommitted(formElement);formElement.reset();
      setPlanLines([
        {
          key: `line-${++planLineSequence.current}`,
          productId: "",
          targetCount: "",
          priority: "normal",
        },
      ]);
      setShowForm(false);
      await onChanged();
      window.setTimeout(() => setSavedCode(""), 4000);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "ثبت برنامه انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };

  const correctBatchMonth=async(plan:ProductionPlanRecord)=>{
    const batchCode=plan.planBatchCode||plan.planCode;
    const values=await openDialog({draftId:`production-plan-month:${batchCode}`,title:`اصلاح ماه برنامه ${batchCode}`,description:'ماه همهٔ ردیف‌های همین برنامه اصلاح می‌شود؛ شناسه‌ها، هدف‌ها و سوابق تولید حفظ می‌شوند. ماه بسته‌شده قابل تغییر مستقیم نیست.',confirmLabel:'ثبت اصلاح ماه با سابقه',fields:[{name:'planMonth',label:'ماه و سال درست، مانند مهر 1405',required:true},{name:'reason',label:'علت اصلاح ماه',type:'textarea',required:true}]});
    if(!values)return;setSaving(true);setError('');
    try{const r=await fetch('/api/production-plans',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'correct-batch-month',batchCode,expectedMonth:plan.planMonth,...values})});const result=await r.json();if(!r.ok)throw Error(result.error);markFormCommitted(values);await onChanged();setSavedCode(`ماه برنامه ${batchCode} اصلاح شد؛ سابقهٔ تغییر ثبت شد.`);}catch(e){setError(readableError(e));}finally{setSaving(false);}
  };

  const editPlan = async (plan: ProductionPlanRecord) => {
    const values = await openDialog({
      draftId:`production-plan-edit:${plan.id}`,
      title: `اصلاح برنامه ${plan.planCode}`,
      description: "تغییرات با سابقه کاربر و زمان ثبت می‌شوند.",
      confirmLabel: "ذخیره اصلاح",
      fields: [
        {
          name: "targetCount",
          label: "تعداد هدف جدید",
          type: "number",
          min: 1,
          value: plan.targetCount,
          required: true,
        },
        {
          name: "startDate",
          label: "تاریخ شروع شمسی",
          value: plan.startDate,
          required: true,
        },
        {
          name: "dueDate",
          label: "تاریخ پایان شمسی",
          value: plan.dueDate,
          required: true,
        },
        {
          name: "notes",
          label: "توضیحات اصلاح",
          type: "textarea",
          value: plan.notes,
        },
      ],
    });
    if (!values) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/production-plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          planId: plan.id,
          targetCount: values.targetCount,
          startDate: values.startDate,
          dueDate: values.dueDate,
          priority: plan.priority,
          notes: values.notes,
        }),
      });
      const data = await readApiJson<{ error?: string }>(
        response,
        "اصلاح برنامه انجام نشد",
      );
      if (!response.ok)
        throw new Error(data.error || "اصلاح برنامه انجام نشد.");
      markFormCommitted(values);setSavedCode(`اصلاح ${plan.planCode}`);
      await onChanged();
      window.setTimeout(() => setSavedCode(""), 4000);
    } catch (editError) {
      setError(
        editError instanceof Error
          ? editError.message
          : "اصلاح برنامه انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };

  const closePlan = async (plan: ProductionPlanRecord) => {
    const confirmed = await openDialog({
      title: "بستن برنامه تولید",
      description: `برنامه ${plan.planCode} از محاسبات فعال PPC و MRP خارج و به آرشیو منتقل می‌شود.`,
      confirmLabel: "بستن و انتقال به آرشیو",
      tone: "danger",
    });
    if (!confirmed) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/production-plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "close", planId: plan.id }),
      });
      const data = await readApiJson<{ error?: string }>(
        response,
        "بستن برنامه انجام نشد",
      );
      if (!response.ok) throw new Error(data.error || "بستن برنامه انجام نشد.");
      setSavedCode(`بستن ${plan.planCode}`);
      await onChanged();
      window.setTimeout(() => setSavedCode(""), 4000);
    } catch (closeError) {
      setError(
        closeError instanceof Error
          ? closeError.message
          : "بستن برنامه انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };

  const exportPlans = async () => {
    const XLSX = await loadXlsx();
    const rows = plans.map((plan) => ({
      "کد برنامه": plan.planCode,
      "کد برنامه ماهانه": plan.planBatchCode || plan.planCode,
      ماه: plan.planMonth,
      محصول: plan.productName,
      "تعداد هدف": plan.targetCount,
      "تاریخ شروع شمسی": normalizeJalaliDate(plan.startDate),
      "مهلت پایان شمسی": normalizeJalaliDate(plan.dueDate),
      اولویت: plan.priority,
      ثبت‌کننده: plan.createdByName,
      وضعیت:
        plan.status === "closed"
          ? "بسته"
          : planDeadline(plan.dueDate,materialShortages.today).overdue===true
            ? "سررسید گذشته"
            : "فعال",
    }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(rows),
      "برنامه تولید",
    );
    await writeRtlWorkbook(
      workbook,
      `BPA-production-plans-${toJalaliString(new Date()).replaceAll("/", "-")}.xlsx`,
    );
  };

  const listSummary = <section className="kpi-grid plan-kpis">
        <article className="kpi-card">
          <span>تعداد برنامه‌های ثبت‌شده</span>
          <strong>{loading ? "در حال دریافت…" : loadError ? "نامشخص" : formatNumber(plans.length)}</strong>
          <small>بدون داده نمایشی</small>
        </article>
        <article className="kpi-card">
          <span>ماه آخرین برنامه</span>
          <strong className="plan-text-value">
            {latestPlan?.planMonth || "—"}
          </strong>
          <small>
            {latestPlan
              ? `شروع ${displayDigits(normalizeJalaliDate(latestPlan.startDate))}`
              : "—"}
          </small>
        </article>
        <article className="kpi-card">
          <span>مهلت پایان</span>
          <strong className="plan-text-value">
            {latestPlan ? displayDigits(normalizeJalaliDate(latestPlan.dueDate)) : "—"}
          </strong>
          <small>{latestPlan ? "در انتظار ساخت دستور تولید" : "—"}</small>
        </article>
      </section>;

  return (
    <section>
      {focusedPlanId&&<p className="notice" role="status">{focusedPlans.length?"برنامه انتخاب‌شده از پیوند منبع":"شناسه برنامه در داده‌های مجاز یافت نشد"} · <bdi>{focusedPlanId}</bdi> <button type="button" className="secondary" onClick={()=>{const url=new URL(location.href);url.searchParams.delete("plan");if(pushAppLocation(window.history.state,"",url.pathname+url.search))setFocusedPlanId('');}}>نمایش همه برنامه‌ها</button></p>}
      <div className="welcome-row compact">
        <div>
          {planning ? <h2>برنامهٔ ماهانه</h2> : <h1>برنامه تولید ماهانه</h1>}
          <details className="planning-guide">
            <summary>مبنای کسری و سررسید</summary>
            <p className="muted">کسری ماهانه بر پایهٔ BOM، موجودی انبارهای فعال و پیش‌تولید مستند است. برنامه در سررسید خودکار بسته نمی‌شود و مهلت آن با ثبت سابقه قابل تمدید است.</p>
          </details>
        </div>
        <div className="page-actions no-print">
          <button
            className="secondary"
            onClick={exportPlans}
            disabled={!plans.length}
          >
            خروجی Excel
          </button>
          <button className="secondary" type="button" onClick={materialShortages.retry} disabled={materialShortages.loading}>تازه‌سازی کسری قطعات</button>
          <button
            className="secondary"
            onClick={() => void authorizedPrint()}
            disabled={!plans.length}
          >
            چاپ / ذخیره PDF
          </button>
          {canCreatePlan && (
            <button
              className="primary"
              onClick={() => {
                setShowForm(!showForm);
                setError("");
              }}
            >
              {showForm ? "بستن فرم" : "＋ برنامه جدید"}
            </button>
          )}
        </div>
      </div>
      <DataFeedback
        loading={loading && !plans.length}
        error={loadError}
        onRetry={onRetry}
        label="برنامه‌های تولید"
      />

      {showForm && (
        <DraftForm draftId={'production-plan'} className="panel production-plan-form" onSubmit={submit}>
          <div className="panel-head">
            <div>
              <h3>ثبت برنامه ماهانه جدید</h3>
              <p>
                یک برنامه ماهانه می‌تواند چند محصول داشته باشد؛ هر محصول یک ردیف
                برنامه مستقل و قابل‌پیگیری خواهد داشت.
              </p>
            </div>
            <span className="badge blue">
              ثبت‌کننده: {currentUser.displayName}
            </span>
          </div>
          <div className="fields three">
            <JalaliMonthPicker />
            <JalaliDatePicker
              label="تاریخ شروع"
              name="startDate"
              defaultValue={toJalaliString(today)}
            />
            <JalaliDatePicker
              label="مهلت پایان"
              name="dueDate"
              defaultValue={toJalaliString(due)}
            />
          </div>
          <div className="plan-lines">
            <div className="plan-lines-head">
              <b>ردیف‌های محصولات برنامه</b>
              <small>
                در این مرحله فقط محصول و تعداد برنامه ثبت می‌شود؛ BOM و Lot در
                گردش تولید و بسته‌بندی تعیین می‌شوند.
              </small>
            </div>
            {planLines.map((line, index) => (
              <div className="plan-product-row" key={line.key}>
                <b>{formatNumber(index + 1)}</b>
                <label>
                  محصول
                  <select
                    value={line.productId}
                    onChange={(event) =>
                      setPlanLines((current) =>
                        current.map((item) =>
                          item.key === line.key
                            ? { ...item, productId: event.target.value }
                            : item,
                        ),
                      )
                    }
                    required
                  >
                    <option value="">انتخاب محصول</option>
                    {activeProducts.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name} · {product.code}
                      </option>
                    ))}
                  </select>
                </label>
                <label htmlFor={`plan-target-${line.key}`}>
                  تعداد هدف
                  <IntegerInput
                    id={`plan-target-${line.key}`}
                    min={1}
                    value={line.targetCount}
                    onValueChange={(targetCount) =>
                      setPlanLines((current) =>
                        current.map((item) =>
                          item.key === line.key
                            ? { ...item, targetCount: String(targetCount) }
                            : item,
                        ),
                      )
                    }
                    placeholder="مثلاً ۲٬۵۰۰"
                    required
                  />
                </label>
                <label>
                  اولویت
                  <select
                    value={line.priority}
                    onChange={(event) =>
                      setPlanLines((current) =>
                        current.map((item) =>
                          item.key === line.key
                            ? { ...item, priority: event.target.value }
                            : item,
                        ),
                      )
                    }
                  >
                    <option value="normal">عادی</option>
                    <option value="high">بالا</option>
                    <option value="urgent">فوری</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="row-delete"
                  disabled={planLines.length === 1}
                  onClick={() =>
                    setPlanLines((current) =>
                      current.filter((item) => item.key !== line.key),
                    )
                  }
                >
                  حذف
                </button>
              </div>
            ))}
            <button
              type="button"
              className="add-row"
              onClick={() =>
                setPlanLines((current) => [
                  ...current,
                  {
                    key: `line-${++planLineSequence.current}`,
                    productId: "",
                    targetCount: "",
                    priority: "normal",
                  },
                ])
              }
            >
              ＋ افزودن محصول به برنامه
            </button>
          </div>
          <label className="full-field note-field">
            توضیحات برنامه
            <textarea
              name="notes"
              placeholder="توضیح، اولویت مشتری یا نکته مدیریتی…"
            />
          </label>
          {error && <div className="form-error">{readableError(error)}</div>}
          <div className="form-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setShowForm(false)}
            >
              انصراف
            </button>
            <button type="submit" className="primary" disabled={saving}>
              {saving ? "در حال ذخیره…" : "ثبت برنامه تولید"}
            </button>
          </div>
        </DraftForm>
      )}

      {planning ? <details className="planning-guide">
        <summary>آمار فهرست و آخرین برنامه</summary>
        {listSummary}
      </details> : listSummary}

      {planning ? <PlanningMaterialOverview
        plans={activePlans} summaries={materialShortages.plans} loading={materialShortages.loading}
        error={materialShortages.error} today={materialShortages.today} loadingPlans={loading} planError={loadError}
        onRetry={()=>{onRetry();materialShortages.retry();}}
        onPreview={planning.available.includes('work-orders')?()=>planning.navigate('work-orders'):undefined}
        Table={CollectionTable}
        progress={canReadProgress?plan=>{
          const declared=planProgress.totals.get(plan.id)?.completed;
          const known=!planProgress.loading&&!planProgress.error&&declared!==undefined&&Number.isSafeInteger(declared)&&declared>=0;
          return <details><summary>پیشرفت ثبت‌شده</summary><small className="table-subline">تولید ثبت‌شده: {known?formatNumber(declared):'نامشخص'}</small><small className="table-subline">مانده: {known?formatNumber(Math.max(0,plan.targetCount-declared)):'نامشخص'}</small>{planProgress.error&&<button type="button" className="secondary" onClick={planProgress.retry}>تلاش دوباره برای آمار</button>}</details>;
        }:undefined}
        renderActions={canEditPlan?plan=><details className="row-menu"><summary>اقدامات برنامه</summary><div className="page-actions">
          <button type="button" className="row-edit" onClick={()=>void editPlan(plan)}>{planDeadline(plan.dueDate,materialShortages.today).overdue?'تمدید / اصلاح':'ویرایش با سابقه'}</button>
          {planCalendarIssue(plan)&&<button type="button" className="secondary" disabled={saving} onClick={()=>void correctBatchMonth(plan)}>اصلاح ماه برنامه</button>}
          <button type="button" className="row-delete" onClick={()=>void closePlan(plan)}>بستن برنامه</button>
        </div></details>:undefined}
      /> : <>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>برنامه‌های فعال تولید</h3>

          </div>
          <span className={`badge ${activePlans.length ? "green" : "neutral"}`}>
            {loading
              ? "در حال دریافت…"
              : `${formatNumber(activePlans.length)} ردیف فعال`}
          </span>
        </div>
        <div className="responsive-table">
          {canReadProgress&&planProgress.error&&<p role="status">{planProgress.error} <button type="button" className="secondary" onClick={planProgress.retry}>تلاش دوباره برای آمار</button></p>}
          <CollectionTable label="برنامه‌های تولید" loading={loading} error={loadError}>
            <thead>
              <tr>
                <th>کد برنامه / ردیف</th>
                <th>ماه / محصول</th>
                <th>هدف</th>
                {canReadProgress&&[<th key="completed">تولید ثبت‌شده</th>,<th key="remaining">مانده</th>]}
                <th title="مرتب‌سازی این ستون بر اساس مهلت پایان برنامه است">کسری قطعات / مهلت پایان</th>
                <th>بازه برنامه</th>
                <th>وضعیت</th>
                {canEditPlan && <th>اقدام</th>}
              </tr>
            </thead>
            <tbody>
              {activePlans.length ? (
                activePlans.map((plan) => {
                  const overdue = planDeadline(plan.dueDate,materialShortages.today).overdue===true;
                  const declared = planProgress.totals.get(plan.id)?.completed;
                  const completed = planProgress.loading || planProgress.error || declared===undefined || !Number.isSafeInteger(declared) || declared<0 ? undefined : declared;
                  return (
                    <tr key={plan.id} data-workbench-record={plan.id} tabIndex={-1}>
                      <td>
                        <b><bdi>{plan.planBatchCode || plan.planCode}</bdi></b>
                        <details>
                          <summary>مشخصات برنامه</summary>
                          <small className="table-subline"><bdi>{plan.planCode}</bdi></small>
                          <small className="table-subline">ثبت‌کننده: {plan.createdByName || "ثبت نشده"}</small>
                          <small className="table-subline">{plan.planBatchCode?"ردیف برنامهٔ دوره‌ای":"برنامهٔ تک‌محصولی"}</small>
                        </details>
                      </td>
                      <td>
                        <b>{plan.productName}</b>
                        <small className="table-subline">
                          {displayDigits(plan.planMonth)}
                        </small>
                      </td>
                      <td>{formatNumber(plan.targetCount)}</td>
                      {canReadProgress&&[
                        <td key="completed">{completed===undefined?"نامشخص":formatNumber(completed)}</td>,
                        <td key="remaining">{completed===undefined?"نامشخص":formatNumber(Math.max(0,plan.targetCount-completed))}</td>,
                      ]}
                      <td data-sort-value={planDeadline(plan.dueDate,materialShortages.today).date}><ProductionPlanShortage dueDate={plan.dueDate} today={materialShortages.today} summary={materialShortages.plans.get(plan.id)} loading={materialShortages.loading} loadingMessage={materialShortages.loadingMessage} error={materialShortages.error}/></td>
                      <td>
                        {displayDigits(normalizeJalaliDate(plan.startDate))}
                        <small className="table-subline">
                          تا {displayDigits(normalizeJalaliDate(plan.dueDate))}
                        </small>
                      </td>
                      <td>
                        <span
                          className={`status ${overdue ? "pending" : "active"}`}
                        >
                          {overdue ? "سررسید گذشته" : "فعال"}
                        </span>
                        {plan.productionOrderCount===0&&<small className="table-subline status pending" role="status" data-plan-order-warning>بدون دستور تولید؛ صدور دستور را بررسی کنید.</small>}
                      </td>
                      {canEditPlan && (
                        <td>
                          <details className="row-menu"><summary>اقدامات برنامه</summary><div className="page-actions">
                            <button
                              type="button"
                              className="row-edit"
                              onClick={() => void editPlan(plan)}
                            >
                              {overdue ? "تمدید / اصلاح" : "ویرایش با سابقه"}
                            </button>{planCalendarIssue(plan)&&<button type="button" className="secondary" disabled={saving} onClick={()=>void correctBatchMonth(plan)}>اصلاح ماه برنامه</button>}
                            <button
                              type="button"
                              className="row-delete"
                              onClick={() => void closePlan(plan)}
                            >
                              بستن برنامه
                            </button>
                          </div></details>
                        </td>
                      )}
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={(canEditPlan ? 7 : 6)+(canReadProgress?2:0)} className="empty-cell">
                    برنامه فعالی وجود ندارد.
                  </td>
                </tr>
              )}
            </tbody>
          </CollectionTable>
        </div>
      </article>
      </>}
      <article className="panel table-panel archive-panel">
        <div className="panel-head">
          <div>
            <h3>آرشیو برنامه‌های بسته‌شده</h3>
            <p>
              برنامه‌های بسته از عملیات روزانه کنار می‌روند اما برای گزارش،
              ردیابی و خروجی باقی می‌مانند.
            </p>
          </div>
          <button
            type="button"
            className="secondary"
            onClick={() => setShowArchive((visible) => !visible)}
          >
            {showArchive
              ? "بستن آرشیو"
              : `مشاهده آرشیو (${formatNumber(archivedPlans.length)})`}
          </button>
        </div>
        {showArchive && (
          <div className="responsive-table">
            <CollectionTable label="برنامه‌های تولید" loading={loading} error={loadError}>
              <thead>
                <tr>
                  <th>کد برنامه / ردیف</th>
                  <th>ماه / محصول</th>
                  <th>تعداد هدف</th>
                  <th>بازه برنامه</th>
                  <th>ثبت‌کننده</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {archivedPlans.length ? (
                  archivedPlans.map((plan) => (
                    <tr key={plan.id} data-workbench-record={plan.id} tabIndex={-1}>
                      <td>
                        <b>{plan.planBatchCode || plan.planCode}</b>
                        <small className="table-subline">
                          {plan.planBatchCode
                            ? `ردیف: ${plan.planCode.slice(-2)}`
                            : "برنامه تک‌محصولی"}
                        </small>
                      </td>
                      <td>
                        <b>{plan.productName}</b>
                        <small className="table-subline">
                          {displayDigits(plan.planMonth)}
                        </small>
                      </td>
                      <td>{formatNumber(plan.targetCount)}</td>
                      <td>
                        {displayDigits(normalizeJalaliDate(plan.startDate))}
                        <small className="table-subline">
                          تا {displayDigits(normalizeJalaliDate(plan.dueDate))}
                        </small>
                      </td>
                      <td>{plan.createdByName}</td>
                      <td>
                        <span className="status done">بسته</span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="empty-cell">
                      برنامه بسته‌شده‌ای وجود ندارد.
                    </td>
                  </tr>
                )}
              </tbody>
            </CollectionTable>
          </div>
        )}
      </article>
      {!showForm && (
        <OperationFeedback
          error={error}
          message={savedCode ? "برنامه تولید با موفقیت ذخیره شد" : ""}
          documentNo={savedCode}
        />
      )}
      {dialogNode}
    </section>
  );
}
