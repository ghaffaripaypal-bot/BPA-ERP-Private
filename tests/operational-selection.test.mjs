import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");

test("UX-009 mutation warehouse contexts start empty and block missing selection", () => {
  assert.match(page, /const \[selectedWarehouseId, setSelectedWarehouseId\] = useState\(""\)/);
  assert.match(page, /const \[warehouseIdForImport, setWarehouseIdForImport\] = useState\(""\)/);
  assert.match(page, /const \[accessWarehouseId, setAccessWarehouseId\] = useState\(""\)/);
  assert.doesNotMatch(page, /setSelectedWarehouseId\(activeWarehouses\[0\]\.id\)/);
  assert.doesNotMatch(page, /setWarehouseIdForImport\(activeWarehouses\[0\]\.id\)/);
  assert.doesNotMatch(page, /setAccessWarehouseId\(activeWarehouses\[0\]\.id\)/);
  assert.match(page, /if \(!selectedWarehouseId\)[\s\S]{0,180}setMovementError/);
  assert.match(page, /if \(!warehouseIdForImport\)[\s\S]{0,180}setMovementError/);
  assert.match(page, /<option value="">[^<]*انبار/);
  assert.match(page, /disabled=\{saving \|\| !selectedWarehouseId\}/);
  assert.match(page, /disabled=\{[\s\S]{0,180}!warehouseIdForImport/);
});

test("UX-010 multi-product, multi-plan, and multi-order mutations do not invent first-record context", () => {
  const moduleForm = page.slice(page.indexOf("function ModuleForm"), page.indexOf("function ProductionPlanView"));
  const productionPlan = page.slice(page.indexOf("function ProductionPlan("), page.indexOf("function ProductionOrdersView"));
  const workOrdersView = page.slice(page.indexOf("function ProductionOrdersView"), page.indexOf("function CleanroomRequestsView"));
  const bomView = page.slice(page.indexOf("function BomView("), page.indexOf("function InjectionMaterialRequestsPanel"));
  const formsView = page.slice(page.indexOf("function FormsView"), page.indexOf("function InjectionPlanView"));
  const dossierView = page.slice(page.indexOf("function ProductionDossierView"), page.indexOf("function PerformanceReviewView"));
  assert.match(moduleForm, /const \[productName, setProductName\] = useState\(""\)/);
  assert.doesNotMatch(moduleForm, /setProductName\(moduleProducts\[0\]\.name\)/);
  assert.doesNotMatch(moduleForm, /setModule\(moduleOptions\[0\]\)/);
  assert.match(formsView, /const \[selectedPlanId, setSelectedPlanId\] = useState\(""\)/);
  assert.match(formsView, /const \[selectedOrderId, setSelectedOrderId\] = useState\(""\)/);
  assert.doesNotMatch(formsView, /\|\|\s*plans\[0\]/);
  assert.doesNotMatch(formsView, /\|\|\s*productionOrders\.find\(\(order\) => order\.status === "released"\)/);
  assert.match(formsView, /<option value="">[^<]*(?:برنامه|دستور)/);
  assert.match(formsView, /contextReady/);
  assert.match(formsView, /setError\([^)]*(?:برنامه|دستور|محصول)/);
  assert.doesNotMatch(productionPlan, /productId:\s*activeProducts\[0\]/);
  assert.match(workOrdersView, /const \[selectedPlanId, setSelectedPlanId\] = useState\(""\)/);
  assert.doesNotMatch(workOrdersView, /activePlans\[0\]/);
  assert.match(workOrdersView, /activePlans\.find\(\s*\(plan\) => plan\.id === selectedPlanId/);
  assert.match(dossierView, /const \[selectedOrderId, setSelectedOrderId\] = useState\(""\)/);
  assert.doesNotMatch(dossierView, /(?:activeOrders|visibleOrders|filteredOrders)\[0\]/);
  assert.match(dossierView, /visibleOrders\.find\(\s*\(item\) => item\.id === selectedOrderId/);
  assert.match(bomView, /const \[selectedProductId, setSelectedProductId\] = useState\(""\)/);
  assert.doesNotMatch(bomView, /product\.code === "BPD-10"|products\[0\]/);
  assert.doesNotMatch(bomView, /setSelectedProductId\(selectedProduct\.id\)/);
});
