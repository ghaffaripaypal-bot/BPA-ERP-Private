import { useState } from "react";
import { createRoot } from "react-dom/client";
import {FormDraftProvider} from '../../app/components/FormDraft';
import {ModuleForm} from '../../app/components/workspaces/ModuleForm';
import {CleanroomRequestsView} from '../../app/components/workspaces/CleanroomRequestsView';
import {QcInspectionsView} from '../../app/components/workspaces/QcInspectionsView';
import {LotTraceabilityView} from '../../app/components/workspaces/LotTraceabilityView';
import { decodeModuleDetails, encodeModuleDetails } from "../../app/lib/module-context.mjs";
import "../../app/globals.css";
import "../../app/release-theme.css";

const products = [
  { id: "P-STP", code: "STP-60P", name: "استپلر 60P", family: "استپلر", variant: "60P", isActive: 1 },
  { id: "P-CLIP", code: "HMC-L", name: "هموکلیپس Large", family: "هموکلیپس", variant: "Large", isActive: 1 },
  { id: "P-TROCAR", code: "BPD-12", name: "تروکار 12 دوقلو", family: "تروکار", variant: "دوقلو", isActive: 1 },
].map(row => ({ ...row, bomStatus: "ready", createdAt: "" }));
const revisions = products.map(row => ({ id: "B-" + row.id, productId: row.id, revisionNo: 1, status: "active", bomName: "", sourceName: "TEST ONLY", notes: "", createdByName: "", createdAt: "" }));
const lines = [
  ["P-CLIP", "ماژول مونتاژ Large", "کارتریج Large"],
  ["P-CLIP", "ماژول چسب Large", "ماژول مونتاژ Large"],
  ["P-CLIP", "ماژول چسب Large", "چسب"],
  ["P-TROCAR", "ماژول ۳", "کانولا ۱۲"],
].map(([productId, section, itemName], index) => ({ id: "L-" + index, bomRevisionId: "B-" + productId, section, itemName, itemCode: "", catalogItemId: "", quantity: "1", unit: "عدد", notes: "" }));
const cancellationMode=new URLSearchParams(location.search).get("moduleCancellation");
const cancellationScenario=Boolean(cancellationMode);
const monitorId=cancellationMode==="owner"?"usr-milad-zamani":cancellationMode==="factory"?"usr-c25f4657-3":cancellationMode==="other"?"usr-other-factory-manager":"";
const user = { id: monitorId||(cancellationScenario?"usr-azizi":"TEST"), username: "test", displayName: "کاربر آزمایشی", roleTitle: "سرپرست تولید", isActive: 1, email: "", mobile: "", avatarKey: "", permissions: [{ roleTitle: "سرپرست تولید", viewId: "module", canView: 1, canRecord: 1, canEdit: 0, canApprove: 0 }, { roleTitle: "سرپرست تولید", viewId: "cleanroom-requests", canView: 1, canRecord: 1, canEdit: 0, canApprove: 1 }] };
const personnel = [{ id: "PERSON-1", fullName: "اپراتور آزمایشی", personnelNo: "TEST-1", department: "مونتاژ", jobTitle: "اپراتور مونتاژ", isActive: 1 }];
personnel.push({ id: "PERSON-2", fullName: "نفر کمکی آزمایشی", personnelNo: "TEST-2", department: "مونتاژ", jobTitle: "اپراتور مونتاژ", isActive: 1 });
const shifts = [{ id: "SHIFT-1", name: "شیفت آزمایشی", code: "1", startTime: "07:00", endTime: "17:00", isActive: 1 }];
// Test-only session storage, on localhost. No request can reach production.
type StoredRecord = Parameters<typeof ModuleForm>[0]["records"][number] & { encoded: string };
const historyKey=cancellationScenario?"module-cancellation-history":"module-regression-records";
const stored = (): StoredRecord[] => {
  const previous=sessionStorage.getItem(historyKey);
  if(previous)return JSON.parse(previous);
  if(!cancellationScenario)return [];
  return ([
    {id:"MOD-OWN",moduleName:"قطعه ثبت خود",canCancel:!monitorId,...(monitorId?{cancellation:{
      status:"cancelled",...(cancellationMode!=="other"?{reason:"تعداد ثبت آزمایشی اشتباه بود",by:"عزیزی",at:"2026-11-24T05:00:00Z"}:{})
    }}:{})},
    {id:"MOD-OTHER",moduleName:"قطعه ثبت همکار",canCancel:false},
  ] as StoredRecord[]).map(row=>({...row,workDate:"1405/08/20",productName:"استپلر 60P",revision:2,
    operatorName:"آزمون",recordMode:"operational",totalCount:5,healthyCount:5,actualMinutes:60,encoded:"[]"}));
};
window.fetch = async (input, init) => {
  const path = String(input);
  if (path.startsWith("/api/module-records?optionsFor=")) {
    const product = decodeURIComponent(new URL(path, "http://localhost").searchParams.get("optionsFor") || "");
    const labels = product.includes("هموکلیپس") ? ["ماژول مونتاژ Large", "ماژول چسب Large"] : product.includes("تروکار") ? ["ماژول ۳"] : ["ربات پوشر"];
    return Response.json({ active: true, versionId: "LOCAL-TEST", routes: labels.map(label => ({ label, rateIdentity:product+label, title: label, group: "main", parts: [] })) });
  }
  if (path === "/api/master-definitions") return Response.json({ definitions: [] });
  if (path === "/api/payroll") return Response.json({ personnel, shifts });
  if (path.startsWith("/api/lot-traceability")) {
    const lot = new URL(path, "http://localhost").searchParams.get("lot");
    if (lot === "TEST-ERROR") return Response.json({ error: "خطای آزمایشی دریافت ردیابی" }, { status: 503 });
    return Response.json({ recentLots: [{ lot: "TEST-STOCK", lastDate: "1405/06/14" }], trace: lot ? {
      requestedLot: lot, relatedLots: [lot], productName: "محصول آزمایشی",
      events: lot === "TEST-STOCK" ? [{ id: "test-movement", stage: "گردش انبار", title: "قطعه آزمایشی", date: "1405/06/14", detail: "فقط تست", user: "آزمایشی", quantity: 7, unit: "عدد", lot, rank: 55 }] : [],
      inputs: { injectionMaterials: [], assemblyParts: [], packagingMaterials: [] }, totals: { packed: 0, finishedStock: 0, dispatched: 0 },
    } : null });
  }
  if (path === "/api/qc-inspections") {
    const submitted = init?.method === "POST" ? JSON.parse(String(init.body)) : null;
    if (submitted) sessionStorage.setItem("qc-regression-payload", JSON.stringify(submitted));
    const qcPayload = JSON.parse(sessionStorage.getItem("qc-regression-payload") || "null");
    return Response.json({ personnel, permissions: { canInspect: true, canManage: false }, releases: [], inspections: qcPayload ? [{ ...qcPayload, id: "QC-LOCAL", inspectionNo: "QC-LOCAL", inspectedAt: "1405/06/14", inspectedByName: "آزمایشی", templateName: "قالب آزمایشی", result: "pass", acceptedQty: qcPayload.sampleSize, traceReference: `module-record:${qcPayload.sourceModuleRecordId}`, results: [] }] : [],
      moduleSources: [{ id: "MOD-FIXTURE", productId: "P-CLIP", productName: "هموکلیپس Large", moduleName: "ماژول چسب Large", workDate: "1405/06/12", operatorName: "اپراتور آزمایشی", totalCount: 100, healthyCount: 90, repairPendingCount: 10, repairedCount: 2 }, ...stored().map(row => ({ ...row, productId: "P-CLIP" }))],
      templates: [{ id: "QC-TEST", name: "معیار صرفاً آزمایشی", stage: "in_process", sourceType: "production", productId: "P-CLIP", productFamily: "هموکلیپس", productPattern: "*", modulePattern: "*", governanceStatus: "Official Controlled Current", ready: true, isActive: 1,
        items: [{ id: "QC-TEST-1", criterion: "کنترل آزمایشی", specification: "فقط تست", resultType: "pass_fail", isRequired: 1 }] }],
    });
  }
  if (path === "/api/module-records" && init?.method === "POST") {
    const payload = JSON.parse(String(init.body));
    if (payload.action === "cancel-own-registration") {
      const cancellation={status:"cancelled",reason:payload.reason,by:"عزیزی",at:"2026-11-24T05:00:00Z"};
      sessionStorage.setItem("module-cancellation-post",JSON.stringify(payload));
      sessionStorage.setItem(historyKey,JSON.stringify(stored().map(row=>row.id===payload.id?{...row,canCancel:false,cancellation}:row)));
      return Response.json({id:payload.id,cancellation}, {headers:{"Idempotency-Key":new Headers(init.headers).get("Idempotency-Key")||"", "Idempotency-Status":"committed"}});
    }
    if (payload.action === "preview-inventory") return Response.json({ ready: true, preview: { inputs: [], issues: [], output: "TEST", outputQty: payload.healthyCount, destination: "TEST" } });
    const record = { ...payload, id: "MOD-TEST-" + (stored().length + 1), encoded: encodeModuleDetails(payload.previousModuleReturnDetails, payload.wasteRows), createdAt: "", performanceState: "not_applicable" };
    sessionStorage.setItem("module-regression-records", JSON.stringify([record, ...stored()]));
    return Response.json({ record }, { headers: { "Idempotency-Key": new Headers(init.headers).get("Idempotency-Key") || "", "Idempotency-Status": "committed" } });
  }
  if (path === "/api/module-records") return Response.json({ records: stored().map(row => { const details = decodeModuleDetails(row.encoded); return { ...row, previousModuleReturnDetails: JSON.stringify(details.returns), wasteRows: details.waste }; }) });
  if (path === "/api/cleanroom-material-requests" && init?.method === "POST") {
    sessionStorage.setItem("cleanroom-regression-payload", String(init.body));
    const key = new Headers(init.headers).get("Idempotency-Key") || "";
    return Response.json({ ok: true }, { headers: { "Idempotency-Key": key, "Idempotency-Status": "committed" } });
  }
  return Response.json({ error: "Unknown isolated test API" }, { status: 404 });
};
const request: Parameters<typeof CleanroomRequestsView>[0]["requests"][number] = {
  id: "CRQ-TEST", requestNo: "CR-TEST", productName: "هموکلیپس Large", orderCode: "", neededDate: "1405/06/14",
  productionOrderId: "", bomRevisionId: "B-P-CLIP", bomRevisionNo: 1, cleanroomWarehouseId: "W-TEST",
  requestedByUserId: "TEST", createdAt: "", requestedByName: "درخواست‌کننده آزمایشی", completedByName: "", completedAt: "",
  notes: "فقط داده آزمایشی", status: "requested",
  lines: [{ id: "CRL-TEST", requestId: "CRQ-TEST", bomLineId: "L-2", perProductQty: 1, inventoryItemId: "", lotNumber: "", updatedAt: "", itemName: "چسب", section: "ماژول چسب Large", itemCode: "", requestedQty: 0, deliveredQty: 0, consumedQty: 0, unit: "عدد" }],
};
function Harness() {
  const [readonly, setReadonly] = useState(Boolean(monitorId));
  const [tab, setTab] = useState("module");
  const [cleanroomPayload,setCleanroomPayload] = useState("");
  const [cleanroomRole, setCleanroomRole] = useState(user.roleTitle);
  const [cleanroomUi, setCleanroomUi] = useState<"loaded" | "loading" | "error">("loaded");
  const [records, setRecords] = useState(stored().map(row => ({ ...row, previousModuleReturnDetails: JSON.stringify(decodeModuleDetails(row.encoded).returns), wasteRows: decodeModuleDetails(row.encoded).waste })));
  const [bomLines, setBomLines] = useState(lines);
  const refresh = async () => setRecords((await (await fetch("/api/module-records")).json()).records);
  return <main style={{ padding: 24 }}>
    <h2>محیط آزمایشی جدا — هیچ داده واقعی تغییر نمی‌کند</h2>
    {tab === "cleanroom" && <nav><button onClick={() => setCleanroomRole("سرپرست تولید")}>نقش یزدان</button><button onClick={() => setCleanroomRole("کمک‌سرپرست تولید")}>نقش عزیزی</button><button onClick={() => setCleanroomRole("مسئول انبار کلین‌روم")}>نقش انبار</button><button onClick={() => setCleanroomUi("loading")}>شبیه‌سازی بارگیری کارپوشه</button><button onClick={() => setCleanroomUi("error")}>شبیه‌سازی خطای کارپوشه</button><button onClick={() => setCleanroomUi("loaded")}>بازگشت دادهٔ کارپوشه</button></nav>}
    <nav><button onClick={() => setReadonly(value => !value)}>{readonly ? "حالت ثبت اپراتور" : "حالت مشاهده مدیر"}</button><button onClick={() => setTab("module")}>تست آمار ماژول</button><button onClick={() => setTab("cleanroom")}>تست درخواست کلین‌روم</button><button onClick={() => setTab("qc")}>تست QC</button><button onClick={() => setTab("lot")}>تست ردیابی</button><button onClick={() => setBomLines([...lines])}>شبیه‌سازی تازه‌سازی BOM</button></nav>
    {tab === "module" ? <ModuleForm {...({ currentUser: user, records: readonly && !records.length ? [{ id: "READONLY-TEST", workDate: "1405/06/20", productName: "استپلر 60P با نام آزمایشی طولانی برای آزمون موبایل", moduleName: "ربات پوشر", operatorName: "اپراتور آزمایشی", totalCount: 123, healthyCount: 120, shift: "شیفت آزمایشی", wasteRows: [{part:"قطعه بلند آزمایشی",count:2,reason:"شکستگی",detail:"جزئیات ضایعات قابل خواندن"}], previousModuleReturnDetails: JSON.stringify([{part:"کارتریج آزمایشی",count:1,reason:"ایراد مونتاژ",detail:"مرجوعی مرحله قبل"}]), helpers: [{personnelId:"PERSON-2",name:"نفر کمکی آزمایشی اول",startTime:"07:00",endTime:"08:00",actualMinutes:60},{personnelId:"PERSON-3",name:"نفر کمکی آزمایشی دوم",startTime:"08:00",endTime:"09:00",actualMinutes:60}] }] : records, products, revisions, bomLines, canRecord: !readonly, onSaved: refresh } as Parameters<typeof ModuleForm>[0])} />
      : tab === "qc" ? <QcInspectionsView {...({ products, revisions, bomLines, onChanged: async () => {} } as Parameters<typeof QcInspectionsView>[0])} />
      : tab === "lot" ? <LotTraceabilityView />
      : <CleanroomRequestsView {...({ canDeliver: cleanroomRole === "مسئول انبار کلین‌روم", currentUser: {...user, roleTitle: cleanroomRole}, products, revisions, bomLines, orders: [], cleanroomStock: [{id:"I-1",itemName:"چسب",unit:"عدد",lotNumber:"TEST-LOT",currentQty:20},{id:"I-2",itemName:"کارتریج Large",unit:"عدد",lotNumber:"TEST-LOT-2",currentQty:30}], requests: cleanroomUi === "loaded" ? [request] : [], history: [], loading: cleanroomUi === "loading", loadError: cleanroomUi === "error" ? "ارتباط آزمایشی قطع شد." : "", loadedAt: cleanroomUi === "loaded" ? "۱۴۰۵/۰۷/۰۳ ۱۰:۰۰" : "", onChanged: async () => {setCleanroomPayload(sessionStorage.getItem("cleanroom-regression-payload") || "");} } as Parameters<typeof CleanroomRequestsView>[0])} />}
    {tab === "cleanroom" && <output data-testid="cleanroom-sent-payload">{cleanroomPayload}</output>}
  </main>;
}
createRoot(document.getElementById("root")!).render(<FormDraftProvider userId={user.id}><Harness /></FormDraftProvider>);
