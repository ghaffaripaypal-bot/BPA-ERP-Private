import { useState } from "react";
import { createRoot } from "react-dom/client";
import { PurchaseView } from "../../app/components/workspaces/PurchaseView";

window.fetch = async () =>
  new Response(JSON.stringify({ definitions: [] }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

const requester = {
  id: "usr-ghavamzadeh",
  username: "focus-test-requester",
  displayName: "Focus Test Requester",
  roleTitle: "انباردار کل",
  email: "",
  mobile: "",
  isActive: true,
  permissions: [
    {
      roleTitle: "انباردار کل",
      viewId: "purchase",
      canView: true,
      canRecord: true,
      canEdit: false,
      canApprove: false,
    },
  ],
};

function PurchaseFocusHarness() {
  const [purchaseSection, setPurchaseSection] = useState("requests");

  return (
    <main className={`purchase-mode-${purchaseSection}`} dir="rtl">
      <PurchaseView
        key={purchaseSection}
        initialShowForm={purchaseSection === "new"}
        onOpenNewRequest={() => setPurchaseSection("new")}
        currentUser={requester}
        warehouses={[]}
        requests={[]}
        history={[]}
        onChanged={async () => undefined}
      />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<PurchaseFocusHarness />);
