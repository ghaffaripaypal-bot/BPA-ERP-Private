import { useState } from "react";
import { createRoot } from "react-dom/client";
import {Login} from '../../app/page';
import {FormsView} from '../../app/components/workspaces/FormsView';
import {FormDraftProvider} from '../../app/components/FormDraft';
import "../../app/globals.css";

type FormsViewProps = Parameters<typeof FormsView>[0];

const families = [
  { id: "trocar", name: "Trocar 10D", family: "Trocar" },
  { id: "stapler", name: "Stapler 60", family: "Stapler" },
  { id: "clips", name: "Polymer Clips M", family: "Polymer Clips" },
];
if(new URLSearchParams(location.search).has('handoff'))families[1].name='استپلر 60P';

const products = families.map((product) => ({
  ...product,
  code: `PRD-${product.id.toUpperCase()}`,
  variant: "synthetic",
  bomStatus: "ready",
  isActive: 1,
  createdAt: "2026-09-01",
}));
const revisions = families.map((product, index) => ({
  id: `revision-${product.id}`,
  productId: product.id,
  revisionNo: index + 1,
  status: "active",
  bomName: `BOM ${product.name}`,
  sourceName: "isolated-browser-fixture",
  notes: "",
  createdByName: "Harness",
  createdAt: "2026-09-01",
}));
const plans = families.map((product, index) => ({
  id: `plan-${product.id}`,
  planCode: `PLAN-${index + 1}`,
  planBatchCode: `BATCH-${index + 1}`,
  planMonth: "شهریور ۱۴۰۵",
  productName: product.name,
  bomRevisionId: `revision-${product.id}`,
  bomRevisionNo: index + 1,
  targetCount: 120,
  startDate: "1405/06/01",
  dueDate: "1405/06/31",
  lotNumber: `LOT-${index + 1}`,
  priority: "normal",
  status: "active",
  notes: "",
  createdByUserId: "harness",
  createdByName: "Harness",
  createdAt: "2026-09-01",
}));
const productionOrders = families.map((product, index) => ({
  id: `order-${product.id}`,
  orderCode: `ORDER-${index + 1}`,
  planId: `plan-${product.id}`,
  planCode: `PLAN-${index + 1}`,
  productName: product.name,
  bomRevisionId: `revision-${product.id}`,
  bomRevisionNo: index + 1,
  workDate: "1405/06/10",
  lotNumber: `LOT-${index + 1}`,
  targetCount: 120,
  responsibleName: "Harness",
  completedDate: "",
  completedByName: "",
  closedAt: "",
  status: "released",
  notes: "",
  createdByUserId: "harness",
  createdByName: "Harness",
  createdAt: "2026-09-01",
}));
const bomLines = families.map((product) => ({
  id: `line-${product.id}`,
  bomRevisionId: `revision-${product.id}`,
  section: "assembly",
  itemName: `Waste item ${product.family}`,
  itemCode: `ITEM-${product.id}`,
  catalogItemId: `catalog-${product.id}`,
  quantity: "1",
  unit: "عدد",
  notes: "",
}));
const criteriaTemplates = [
  {
    id: "official-trocar",
    name: "Official Trocar In-Process",
    governanceStatus: "Official Controlled Current",
    ready: true,
    productId: "trocar",
    productFamily: "Trocar",
    parameters: [
      {
        id: "trocar-visual",
        category: "visual",
        criterion: "Official visual criterion",
        specification: "Pass approved visual specification",
        resultType: "pass_fail",
        minValue: null,
        maxValue: null,
        unit: "",
        methodTool: "Approved method",
        checkFrequency: "Each inspection",
        isRequired: 1,
      },
      {
        id: "trocar-length",
        category: "dimension",
        criterion: "Official length criterion",
        specification: "10–12 mm",
        resultType: "number",
        minValue: 10,
        maxValue: 12,
        unit: "mm",
        methodTool: "Caliper",
        checkFrequency: "Each inspection",
        isRequired: 1,
      },
    ],
  },
  {
    id: "official-stapler",
    name: "Official Stapler In-Process",
    governanceStatus: "Official Controlled Current",
    ready: true,
    productId: "stapler",
    productFamily: "Stapler",
    parameters: [{
      id: "stapler-function",
      category: "function",
      criterion: "Official functional criterion",
      specification: "Pass approved functional test",
      resultType: "pass_fail",
      minValue: null,
      maxValue: null,
      unit: "",
      methodTool: "Approved fixture",
      checkFrequency: "Each inspection",
      isRequired: 1,
    }],
  },
];
const historicalRecord: FormsViewProps["records"][number] = {
  id: "WF-HISTORICAL-NO-CHILD",
  formType: "production",
  planId: "plan-trocar",
  planCode: "PLAN-HIST",
  workOrderCode: "ORDER-HIST",
  cleanroomRequestId: "",
  injectionMaterialRequestId: "",
  productName: "Historical Product",
  bomRevisionId: "revision-trocar",
  bomRevisionNo: 1,
  workDate: "1405/05/30",
  shift: "1",
  moduleName: "Historical module",
  machineCode: "",
  moldCode: "",
  materialName: "",
  colorName: "",
  materialLot: "",
  qcStage: "",
  plannedCount: 10,
  totalCount: 10,
  acceptedCount: 9,
  repairedCount: 1,
  scrapCount: 0,
  rejectedCount: 0,
  cycleSeconds: 0,
  materialKg: 0,
  startTime: "",
  endTime: "",
  result: "healthy",
  inspectionDetails: "[]",
  operatorPersonnelId: "",
  operatorNameSnapshot: "",
  wasteRows: [],
  inspections: [],
  notes: "Historical record without child inspections",
  createdByName: "Historical User",
  createdAt: "2026-08-01",
};

function Harness() {
  const testRole=new URLSearchParams(location.search).get("form")==="injection"?"مسئول تزریق":"سرپرست تولید";
  const authenticated = sessionStorage.getItem("bpa-harness-auth") === "1";
  const requestedView = new URLSearchParams(location.search).get("view");
  const [loggedIn, setLoggedIn] = useState(authenticated);
  const [view, setView] = useState(authenticated && requestedView === "forms" ? "forms" : "dashboard");
  const navigate = (next: "dashboard" | "forms") => {
    history.replaceState({}, "", `?view=${next}`);
    setView(next);
  };
  if (!loggedIn) {
    return <Login onLogin={async () => {
      sessionStorage.setItem("bpa-harness-auth", "1");
      history.replaceState({}, "", "?view=dashboard");
      setView("dashboard");
      setLoggedIn(true);
      return null;
    }} />;
  }
  if (view === "dashboard") {
    return (
      <main dir="rtl" className="content">
        <h1 data-testid="active-view">Dashboard</h1>
        <button className="primary" onClick={() => navigate("forms")}>Open Forms View</button>
      </main>
    );
  }
  return (
    <main dir="rtl" className="content" data-production-harness="forms">
      <div className="page-actions">
        <button onClick={() => navigate("dashboard")}>Dashboard</button>
        <b data-testid="active-view">Forms View</b>
      </div>
      <FormsView
        initialOrderId={new URLSearchParams(location.search).get("order")||""}
        plans={(new URLSearchParams(location.search).has("withoutPlans") ? [] : plans) as FormsViewProps["plans"]}
        productionOrders={(new URLSearchParams(location.search).has("availability") ? productionOrders.slice(0,1) : productionOrders.map(order=>order.id==='order-stapler'&&new URLSearchParams(location.search).has('orderState')?{...order,status:new URLSearchParams(location.search).get('orderState')}:order)) as FormsViewProps["productionOrders"]}
        cleanroomRequests={[]}
        currentUser={{
          id: new URLSearchParams(location.search).get("actor")||"user-harness",
          username: "harness",
          displayName: "Harness User",
          roleTitle: testRole,
          email: "",
          mobile: "",
          isActive: 1,
          permissions: [{ roleTitle: testRole, viewId: "forms", canView: new URLSearchParams(location.search).has("denyForms")?0:1, canRecord: 1, canEdit: 1, canApprove: 0 }],
        } as FormsViewProps["currentUser"]}
        records={[historicalRecord]}
        products={products as FormsViewProps["products"]}
        revisions={revisions as FormsViewProps["revisions"]}
        bomLines={bomLines as FormsViewProps["bomLines"]}
        personnel={[
          { id: "PER-001", personnelNo: "001", fullName: "Operator One", department: "Production", jobTitle: "Operator", defaultShiftId: "" },
          { id: "PER-002", personnelNo: "002", fullName: "Operator Two", department: "Production", jobTitle: "Operator", defaultShiftId: "" },
        ]}
        productionCriteriaTemplates={criteriaTemplates as FormsViewProps["productionCriteriaTemplates"]}
        warehouses={[{ id: "WH-PACK-ID", code: "WH-PACK", name: "Packing", warehouseType: "packing", keeperUserId: "", keeperName: "", isActive: 1 }]}
        items={[]}
        onChanged={async () => {}}
      />
    </main>
  );
}

const actor=new URLSearchParams(location.search).get("actor");
createRoot(document.getElementById("root")!).render(actor?<FormDraftProvider userId={actor}><Harness /></FormDraftProvider>:<Harness />);
