"use client";
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {OrderPlanScenario,OrderPlanShortage,useProductionPlanShortages} from '../ProductionPlanShortage';
import {usePlanningWorkspace} from '../PlanningWorkspace';
import {matchesPlanningScope} from '../../lib/planning-workspace.mjs';
import {DraftForm,useDraftState} from "../FormDraft";
import {isFactoryManager,isProductionPlanner} from '../../lib/system-access.mjs';
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import {permissionAllows} from "../../lib/access-policy.mjs";
import { operationFetch } from "../../lib/operation-request.mjs";
import { OperationRecovery } from "../../components/OperationRecovery";
import { displayDigits } from "../../lib/display-format.mjs";
import { isQaOwner } from "../../lib/qa-role.mjs";
import {
  FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";










import type {FactoryUser,CatalogProduct,BomRevision,BomLine,ProductionPlanRecord,ProductionOrder} from './WorkspaceTypes';
import {ProductionSupplyPanel,useActionDialog,DataFeedback,IntegerInput,userCan,formatNumber,toJalaliString,JalaliDatePicker} from "./WorkspaceShared";
import {OperationFeedback,catalogProductForPlan} from './WorkspacePrivate';


export function ProductionOrdersView({
  loading=false, loadError="", onRetry,
  currentUser,
  users,
  plans,
  products,
  revisions,
  lines,
  orders,
  onChanged,
  onOpenProduction,
}: {
  loading?: boolean; loadError?: string; onRetry?: () => void;
  currentUser: FactoryUser;
  users: FactoryUser[];
  plans: ProductionPlanRecord[];
  products: CatalogProduct[];
  revisions: BomRevision[];
  lines: BomLine[];
  orders: ProductionOrder[];
  onChanged: () => Promise<void>;
  onOpenProduction?: (orderId: string) => void;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const orderFormRef=useRef<HTMLFormElement>(null);
  const planning = usePlanningWorkspace();
  const activePlans = plans.filter((plan) => plan.status === "active");
  const [selectedPlanId, setSelectedPlanId] = useDraftState('production-order', "selectedPlanId", "");
  const [selectedBomRevisionId, setSelectedBomRevisionId] = useDraftState('production-order', "selectedBomRevisionId", "");
  const [saving, setSaving] = useState(false);
  const [previewTargetCount, setPreviewTargetCount] = useState<number|null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const selectedPlan =
    activePlans.find((plan) => plan.id === selectedPlanId);
  const selectedProduct = selectedPlan?.productId
    ? products.find(product=>product.id===selectedPlan.productId)
    : catalogProductForPlan(products,selectedPlan?.productName || "");
  const matchingRevisions = revisions
    .filter((revision) => revision.productId === selectedProduct?.id&&['active','available'].includes(revision.status)&&lines.some(line => line.bomRevisionId === revision.id))
    .sort((a, b) => Number(b.status==='active')-Number(a.status==='active')||b.revisionNo - a.revisionNo);
  const selectedBomRevision = matchingRevisions.find(revision => revision.id === selectedBomRevisionId);
  useEffect(() => {
    if (selectedBomRevisionId && !selectedBomRevision) setSelectedBomRevisionId("");
  }, [selectedBomRevisionId, selectedBomRevision, setSelectedBomRevisionId]);
  const allocatedCount = orders.filter(order => order.planId === selectedPlan?.id && order.status !== "cancelled").reduce((sum, order) => sum + Number(order.targetCount || 0), 0);
  const remainingCount = Math.max(0, Number(selectedPlan?.targetCount || 0) - allocatedCount);
  const canCreate =
    isProductionPlanner(currentUser) &&
    userCan(currentUser, "work-orders", "record");
  const shortageRevision=useMemo(()=>({selectedPlanId,plans,orders}),[selectedPlanId,plans,orders]);
  const canViewPlanStock = canCreate && permissionAllows(currentUser,"plan","view") && permissionAllows(currentUser,"material-needs","view");
  const hasSupplySection = planning?.available.includes("material-needs");
  const shortages=useProductionPlanShortages(shortageRevision,canViewPlanStock&&Boolean(selectedPlan));
  const selectedShortage=selectedPlan ? shortages.plans.get(selectedPlan.id) : undefined;
  const monthlyBomDiffers=Boolean(selectedBomRevision && (selectedPlan?.bomRevisionId
    ? selectedBomRevision.id!==selectedPlan.bomRevisionId
    : selectedShortage?.estimatedBomRevisionNo && selectedBomRevision.revisionNo!==selectedShortage.estimatedBomRevisionNo));
  const canClose = userCan(currentUser, "work-orders", "record") &&
    (/مدیر تولید|برنامه.?ریزی|سرپرست تولید|کمک.?سرپرست تولید/.test(
      currentUser.roleTitle,
    ) || isQaOwner(currentUser));
  const canViewAll = canCreate || (isFactoryManager(currentUser) && permissionAllows(currentUser, "work-orders", "view"));
  const authorizedOrders = canViewAll
    ? orders
    : orders.filter(order => order.responsibleName === currentUser.displayName && order.status === "released");
  const visibleOrders = planning
    ? authorizedOrders.filter(order => matchesPlanningScope(order,planning.scope,planning.months))
    : authorizedOrders;
  const planChoices = planning
    ? activePlans.filter(plan => plan.id === selectedPlanId || matchesPlanningScope(plan,planning.scope,planning.months))
    : activePlans;
  const executors = users.filter(
    (person) =>
      Boolean(person.isActive) &&
      /سرپرست تولید|کمک.?سرپرست تولید/.test(person.roleTitle),
  );
  const workOrderSetupIssue = !activePlans.length
    ? "برای ثبت ابلاغ، ابتدا یک برنامه ماهانه فعال ثبت یا فعال کنید."
    : !selectedPlan
      ? "برای بررسی نیاز قطعات و ثبت ابلاغ، یک برنامهٔ ماهانه انتخاب کنید."
      : !selectedProduct
        ? "محصول برنامه در فهرست محصول‌ها پیدا نشد؛ ابتدا تعاریف محصول را تکمیل کنید."
        : !matchingRevisions.length
          ? "برای محصول انتخاب‌شده BOM فعال تعریف نشده است؛ ابتدا BOM را تکمیل و فعال کنید."
          : !executors.length
            ? "برای ابلاغ، حداقل یک سرپرست یا کمک‌سرپرست تولیدِ فعال لازم است."
            : "";
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading || loadError || saving) return;
    if (!selectedPlan) { setError("ابتدا برنامه ماهانه را انتخاب کنید."); return; }
    if (!selectedBomRevision) { setError("BOM مصرفی معتبر را از فهرست فعلی انتخاب کنید."); return; }
    setSaving(true);
    setError("");
    setMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const response = await operationFetch("/api/production-orders", {
        method: "POST",
        signal: AbortSignal.timeout(20000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: selectedPlan?.id,
          bomRevisionId: form.get("bomRevisionId"),
          workDate: form.get("workDate"),
          lotNumber: form.get("lotNumber"),
          targetCount: form.get("targetCount"),
          responsibleName: form.get("responsibleName"),
          notes: form.get("notes"),
        }),
      },currentUser.id);
      const data = (await response.json()) as {
        order?: ProductionOrder;
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "ثبت دستور تولید انجام نشد.");
      setMessage(`دستور ${data.order?.orderCode || "جدید"} ثبت شد.`);
      markFormCommitted(formElement);formElement.reset();
      setSelectedBomRevisionId("");
      await onChanged();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "ثبت دستور تولید انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const changeOrderBom = async (order: ProductionOrder) => {
    if (loading || loadError) return;
    if (!order.canChangeBom || currentUser.id !== "usr-milad-zamani") return;
    const oldRevision = revisions.find(row => row.id === order.bomRevisionId);
    const next = revisions.filter(row => row.productId === oldRevision?.productId && row.status === "active" && row.id !== order.bomRevisionId);
    if (next.length !== 1) {setError("ابتدا نسخهٔ جدید و فعال BOM همین محصول را با علت تأیید مدیر بسازید؛ سپس دستور شروع‌نشده را به آن متصل کنید.");return;}
    const values = await openDialog({draftId:`production-order-bom:${order.id}`,title:"استثنای تغییر BOM دستور شروع‌نشده",description:`${order.orderCode} از نسخه ${order.bomRevisionNo} به ${next[0].bomName || `نسخه ${next[0].revisionNo}`} منتقل می‌شود؛ تعداد، تاریخ و سوابق تولید تغییر نمی‌کنند.`,confirmLabel:"تأیید مدیر و تغییر نسخه",fields:[{name:"changeReason",label:"علت استثنا",required:true,type:"textarea"}]});
    if (!values?.changeReason.trim()) return;
    setError("");setMessage("");
    try {
      const response=await fetch("/api/production-orders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"change-bom",id:order.id,bomRevisionId:next[0].id,expectedBomRevisionId:order.bomRevisionId,changeReason:values.changeReason.trim()})});
      const data=await response.json() as {error?:string};if(!response.ok)throw Error(data.error || "تغییر نسخه انجام نشد.");
      markFormCommitted(values);setMessage("نسخهٔ دستور با تأیید مدیر و ثبت علت در تاریخچه تغییر کرد.");await onChanged();
    } catch(error){setError(error instanceof Error?error.message:"تغییر نسخه انجام نشد.");}
  };
  const closeOrder = async (id: string) => {
    if (loading || loadError) return;
    const values = await openDialog({
      draftId:`production-order-complete:${id}`,
      title: "ثبت انجام ابلاغ تولید",
      description:
        "تاریخ واقعی با تاریخ برنامه مقایسه و در گزارش زودتر/طبق برنامه/دیرتر ثبت می‌شود.",
      confirmLabel: "ثبت انجام",
      fields: [
        {
          name: "completedDate",
          label: "تاریخ واقعی انجام (شمسی)",
          value: toJalaliString(new Date()),
          required: true,
        },
      ],
    });
    if (!values?.completedDate) return;
    const completedDate = values.completedDate;
    const response = await fetch("/api/production-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "close", id, completedDate }),
    });
    const data = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(data.error || "ثبت انجام ابلاغ انجام نشد.");
      return;
    }
    markFormCommitted(values);setMessage(`انجام ابلاغ با تاریخ ${completedDate} ثبت شد.`);
    await onChanged();
  };
  return (
    <section>
      <DataFeedback loading={loading} error={loadError} onRetry={onRetry} label="برنامه و ابلاغ تولید"/>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">
            تبدیل برنامه ماهانه به ردیف‌های اجرایی توسط PPC
          </p>
          {planning ? <h2>ابلاغ برنامهٔ تولید</h2> : <h1>برنامه اجرایی تولید</h1>}
          <p className="muted">
            مدیر هدف ماهانه را ثبت می‌کند؛ PPC آن را براساس BOM، موجودی، مجری و
            موعد پایان به ردیف‌های قابل اجرا تبدیل و برای سرپرست تولید ابلاغ
            می‌کند.
          </p>
        </div>
        <span className="revision-chip">
          {canCreate ? "کارپوشه PPC" : "کارپوشه مجری"}
        </span>
      </div>
      {canCreate && <OperationRecovery endpoint="/api/production-orders" userId={currentUser.id} title="نتیجهٔ ابلاغ قبلی" onResolved={async (result)=>{
        if(result.status!=='committed')return;
        const form=orderFormRef.current;
        if(form){markFormCommitted(form);form.reset();}
        setSelectedBomRevisionId('');setError('');
        await onChanged();
      }}/>}
      {canCreate && (
        <DraftForm ref={orderFormRef} draftId={'production-order'} className="panel production-plan-form production-order-form" onSubmit={submit}>
          <div className="panel-head">
            <div>
              <h3>خردکردن و ابلاغ برنامه</h3>
              <p>
                جمع ابلاغ‌ها نمی‌تواند از هدف برنامه ماهانه بیشتر شود و نسخه BOM
                هر ابلاغ ثابت می‌ماند.
              </p>
            </div>
          </div>
          <div className="fields three">
            <label>
              محصول از برنامه ماهانه
              <select
                value={selectedPlan?.id || ""}
                onChange={(event) => { setSelectedPlanId(event.target.value); setSelectedBomRevisionId(""); }}
                required
              >
                <option value="">انتخاب برنامه</option>
                {planChoices.map((plan) => (
                  <option value={plan.id} key={plan.id}>
                    {plan.productName} · {displayDigits(plan.planMonth)} · هدف{" "}
                    {formatNumber(plan.targetCount)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              BOM مصرفی
              <select
                name="bomRevisionId"
                value={selectedBomRevision?.id || ""}
                onChange={(event) => setSelectedBomRevisionId(event.target.value)}
                required
                disabled={!matchingRevisions.length}
              >
                <option value="">
                  {matchingRevisions.length ? "انتخاب BOM" : "BOM تعریف نشده"}
                </option>
                {matchingRevisions.map((revision) => (
                  <option value={revision.id} key={revision.id}>
                    {revision.bomName || "BOM"} · {revision.notes?.trim() || "توضیحات ثبت نشده"}
                  </option>
                ))}
              </select>
            </label>
            <JalaliDatePicker
              label="تاریخ برنامه‌ریزی‌شدهٔ اجرا"
              name="workDate"
              defaultValue={toJalaliString(new Date())}
            />
            <p className="form-hint">این تاریخ برنامه است؛ تولید زودتر مجاز است و تاریخ واقعی در آمار تولید ثبت می‌شود.</p>
          </div>
          <div className="fields two">
            <label htmlFor="production-order-target-count">
              تعداد این ابلاغ
              <IntegerInput
                id="production-order-target-count"
                max={remainingCount}
                name="targetCount"
                onParsedValueChange={setPreviewTargetCount}
                min={1}
                placeholder="مثلاً ۲٬۵۰۰"
                required
              />
              <small>ابلاغ‌شده: {formatNumber(allocatedCount)} · مانده قابل ابلاغ: {formatNumber(remainingCount)}</small>
            </label>
            <label>
              مجری تولید
              <select
                name="responsibleName"
                defaultValue={
                  executors.find((person) => person.id === "usr-yazdan")
                    ?.displayName || ""
                }
                required
              >
                <option value="">انتخاب مجری</option>
                {executors.map((person) => (
                  <option key={person.id}>{person.displayName}</option>
                ))}
              </select>
            </label>
          </div>
          {canViewPlanStock && selectedPlan && selectedBomRevision && previewTargetCount !== null && previewTargetCount <= remainingCount &&
            <OrderPlanScenario
              key={JSON.stringify([selectedPlan.id,selectedBomRevision.id,previewTargetCount])}
              planId={selectedPlan.id}
              bomRevisionId={selectedBomRevision.id}
              targetCount={previewTargetCount}
              revision={shortageRevision}
              productName={selectedPlan.productName}
              planCode={selectedPlan.planCode}
              planMonth={selectedPlan.planMonth}
              planTargetCount={selectedPlan.targetCount}
              bomName={selectedBomRevision.bomName || ""}
              bomRevisionNo={selectedBomRevision.revisionNo}
            />}
          {selectedPlan && selectedBomRevision && previewTargetCount !== null && previewTargetCount > remainingCount &&
            <p className="form-hint">تعداد واردشده بیشتر از ماندهٔ قابل ابلاغ است.</p>}
          {canViewPlanStock && selectedPlan && selectedBomRevision && previewTargetCount === null && remainingCount > 0 &&
            <p className="form-hint">برای دیدن کسری همین ابلاغ، تعداد آن را وارد کنید.</p>}
          {selectedPlan && canViewPlanStock && <OrderPlanShortage dueDate={selectedPlan.dueDate} today={shortages.today} summary={selectedShortage} loading={shortages.loading} loadingMessage={shortages.loadingMessage} error={shortages.error} onRefresh={shortages.retry} bomChanged={monthlyBomDiffers}/>}
          {selectedBomRevision && (
            <details className="panel production-preview order-bom-preview" dir="rtl" data-selected-bom-preview>
              <summary>
                <strong>ترکیب مصرفی این ابلاغ</strong>
                <span className="revision-chip">نسخه {formatNumber(selectedBomRevision.revisionNo)} · {selectedBomRevision.status === "active" ? "فعال" : "قابل انتخاب"}</span>
              </summary>
              {selectedBomRevision.bomName && <p><b>{selectedBomRevision.bomName}</b></p>}
              <p className="form-hint">مقادیر زیر عین ردیف‌های این نسخه و به‌ازای مبنای تعریف‌شده در BOM هستند؛ مقدار کل ابلاغ نیستند. همین نسخه با ثبت ابلاغ ثابت می‌شود.</p>
              <div className="production-preview-table-wrap">
                <table className="production-preview-table" aria-label="اقلام ترکیب مصرفی">
                  <thead><tr><th scope="col">قطعه</th><th scope="col">بخش</th><th scope="col">مقدار پایه</th><th scope="col">واحد</th></tr></thead>
                  <tbody>{lines.filter(line => line.bomRevisionId === selectedBomRevision.id).map(line => (
                    <tr key={line.id}>
                      <th scope="row">{line.itemName}{line.itemCode && <small className="table-subline"><bdi dir="ltr">{line.itemCode}</bdi></small>}</th>
                      <td>{line.section || '—'}</td><td><bdi>{displayDigits(line.quantity)}</bdi></td><td>{line.unit || '—'}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </details>
          )}
          <label className="full-field note-field">
            توضیحات ابلاغ
            <textarea
              name="notes"
              placeholder="اولویت، شیفت یا توضیح اجرایی PPC"
            />
          </label>
          {workOrderSetupIssue && (
            <p className="form-hint" role="status">
              {workOrderSetupIssue}
            </p>
          )}
          <OperationFeedback error={error} message={message} />
          <div className="form-actions">
            <button
              className="primary"
              disabled={
                saving ||
                loading || Boolean(loadError) ||
                !activePlans.length ||
                !matchingRevisions.length ||
                !executors.length
              }
            >
              {saving ? "در حال ثبت…" : "ثبت و ابلاغ به مجری"}
            </button>
          </div>
        </DraftForm>
      )}
      {!canCreate && <OperationFeedback error={error} message={message} />}
      {canCreate && hasSupplySection && <button type="button" className="secondary" onClick={()=>planning?.navigate("material-needs")}>کسری مواد ابلاغ‌ها و اولویت تأمین</button>}
      {canCreate && !hasSupplySection && <fieldset disabled={loading || Boolean(loadError)} style={{border:0,padding:0,margin:0,minWidth:0}} onSubmitCapture={event=>{if(loading || loadError){event.preventDefault();event.stopPropagation();}}}><ProductionSupplyPanel DatePicker={JalaliDatePicker} refreshToken={orders}/></fieldset>}
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>{canViewAll ? "ابلاغ‌های ثبت‌شده" : "ابلاغ‌های اجرایی من"}</h3>
            <p>
              {canViewAll
                ? "هر ابلاغ تا ثبت انجام واقعی باز می‌ماند؛ ابلاغ‌های بسته در آرشیو پرونده تولید هستند."
                : "فقط ابلاغ‌های بازِ خودتان دیده می‌شود؛ ریز BOM فقط برای مشاهده است."}
            </p>
          </div>
          <span className="badge blue">
            {formatNumber(visibleOrders.length)} ابلاغ
          </span>
        </div>
        <div className="responsive-table">
          <SortableTable>
            <thead>
              <tr>
                <th>کد ابلاغ</th>
                <th>برنامه / تولید واقعی</th>
                <th>محصول</th>
                <th>ریز BOM</th>
                <th>تعداد</th>
                <th>مجری</th>
                <th>وضعیت / انجام</th>
              </tr>
            </thead>
            <tbody>
              {visibleOrders.length ? (
                visibleOrders.map((order) => {
                  const orderRevision = revisions.find(revision => revision.id === order.bomRevisionId && revision.revisionNo === order.bomRevisionNo);
                  const timing = !order.completedDate
                    ? ""
                    : order.completedDate === order.workDate
                      ? "طبق برنامه"
                      : order.completedDate < order.workDate
                        ? "زودتر از برنامه"
                        : "دیرتر از برنامه";
                  return (
                    <tr key={order.id} data-workbench-record={order.id} tabIndex={-1}>
                      <td>
                        <b>{<bdi dir="ltr">{order.orderCode}</bdi>}</b>
                        <small className="table-subline">
                          {order.planCode}
                        </small>
                      </td>
                      <td>برنامه: {displayDigits(order.workDate)}<small className="table-subline">{order.actualStartDate?`شروع واقعی: ${displayDigits(order.actualStartDate)} · آخرین تولید: ${displayDigits(order.actualLastDate||order.actualStartDate)}`:'آمار تولید ثبت نشده'}</small></td>
                      <td>{order.productName}</td>
                      <td>
                        <b>{orderRevision?.bomName || "مرجع BOM در فهرست فعلی یافت نشد"}</b>
                        <details>
                          <summary>اقلام مصرفی · نسخه {formatNumber(order.bomRevisionNo)}</summary>
                          <ul className="bom-preview">
                            {lines
                              .filter(
                                (line) =>
                                  line.bomRevisionId === order.bomRevisionId,
                              )
                              .map((line) => (
                                <li key={line.id}>
                                  {line.itemName} · {displayDigits(line.quantity)}
                                  {line.unit ? ` ${line.unit}` : ""}
                                </li>
                              ))}
                          </ul>
                        </details>
                      </td>
                      <td>{formatNumber(order.targetCount)}</td>
                      <td>{order.responsibleName}</td>
                      <td>
                        {order.status === "released" ? (
                          <div className="row-actions">
                            {order.canChangeBom && currentUser.id === "usr-milad-zamani" && <button type="button" className="secondary" disabled={loading || Boolean(loadError)} onClick={()=>void changeOrderBom(order)}>استثنای تغییر BOM</button>}
                            {onOpenProduction && <button type="button" className="secondary" disabled={loading || Boolean(loadError)} onClick={() => onOpenProduction(order.id)}>بازکردن فرم تولید</button>}
                            {canClose ? (
                              <button
                                type="button"
                                className="row-edit"
                                disabled={loading || Boolean(loadError)}
                                onClick={() => void closeOrder(order.id)}
                              >
                                ✓ ثبت انجام
                              </button>
                            ) : (
                              <span className="status active">در اجرا</span>
                            )}
                          </div>
                        ) : (
                          <span className="status done">
                            انجام: {order.completedDate || "تاریخ ثبت نشده"}
                            <small className="table-subline">{timing}</small>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    {canCreate
                      ? "هنوز ابلاغی ثبت نشده است."
                      : "ابلاغ باز برای شما وجود ندارد."}
                  </td>
                </tr>
              )}
            </tbody>
          </SortableTable>
        </div>
      </article>
      {dialogNode}
    </section>
  );
}
