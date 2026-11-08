import { createRoot } from "react-dom/client";
import { ProductionOrdersView } from "../../app/page";
import { ProductionDossierView } from "../../app/components/workspaces/ProductionDossierView";

const user = {
  id: "planner",
  username: "planner",
  displayName: "Planner",
  roleTitle: "مدیر تولید",
  isActive: true,
  permissions: [{ roleTitle: "مدیر تولید", viewId: "work-orders", canView: true, canRecord: true, canEdit: true, canApprove: true }],
};
const plans = [
  { id: "plan-1", status: "active", productName: "Product A", planMonth: "شهریور", targetCount: 100, planCode: "PLAN-A" },
  { id: "plan-2", status: "active", productName: "Product B", planMonth: "شهریور", targetCount: 200, planCode: "PLAN-B" },
];
const orders = [
  { id: "order-1", status: "released", orderCode: "ORDER-A", planCode: "PLAN-A", planId: "plan-1", productName: "Product A", responsibleName: "Planner", workDate: "1405/06/10", targetCount: 100, bomRevisionId: "bom-a", bomRevisionNo: 1, completedDate: "", closedAt: "" },
  { id: "order-2", status: "released", orderCode: "ORDER-B", planCode: "PLAN-B", planId: "plan-2", productName: "Product B", responsibleName: "Planner", workDate: "1405/06/11", targetCount: 200, bomRevisionId: "bom-b", bomRevisionNo: 1, completedDate: "", closedAt: "" },
];
const products = [
  { id: "product-a", name: "Product A", code: "A" },
  { id: "product-b", name: "Product B", code: "B" },
];

function Harness() {
  return (
    <main dir="rtl">
      <div id="work-orders-harness">
        <ProductionOrdersView
          currentUser={user as never}
          users={[]}
          plans={plans as never}
          products={products as never}
          revisions={[]}
          lines={[]}
          orders={orders as never}
          onChanged={async () => undefined}
        />
      </div>
      <div id="dossier-harness">
        <ProductionDossierView
          plans={plans as never}
          orders={orders as never}
          records={[]}
          cleanroomRequests={[]}
          qualityReleases={[]}
          packagingBatches={[]}
          sterileDispatches={[]}
          products={products as never}
          revisions={[]}
          onNavigate={() => undefined}
        />
      </div>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
