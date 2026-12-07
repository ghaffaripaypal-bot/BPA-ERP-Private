import {createRoot} from 'react-dom/client';
import Home from '../../app/page';
import type {InventoryMovement} from '../../app/components/workspaces/WorkspaceTypes';
import '../../app/theme-tokens.css';
import '../../app/globals.css';
import '../../app/release-theme.css';
import '../../app/appearance.css';

if (location.hostname !== '127.0.0.1') throw Error('Local fixture only');

const limited = new URLSearchParams(location.search).has('reader');
const user = {
  id: 'opening-fixture-user', username: 'local-opening', displayName: 'آزمایش انبار',
  roleTitle: 'مدیر تولید', accessResolved: true, mustChangePin: 0,
  permissions: [
    {viewId: 'dashboard', canView: 1},
    {viewId: 'inventory-counts', canView: 1, canApprove: 1},
    {viewId: 'warehouse', canView: 1, canRecord: Number(!limited)},
    {viewId: 'warehouse:in', canView: 1, canRecord: Number(!limited)},
    {viewId: 'warehouse:history', canView: 1},
  ],
};
const warehouse = {id: 'TEST-RAW', code: 'WH-RAW', name: 'انبار مواد اولیه', warehouseType: 'raw', isActive: 1};
const consumables = {id: 'TEST-CONS', code: 'WH-CONS', name: 'انبار مصرفی', warehouseType: 'consumable', isActive: 1};
const warehouses = [warehouse, consumables];
const catalogItems = [
  {id: 'TEST-PPA2', code: 'EW061', name: 'PPA2'},
  {id: 'TEST-OTHER', code: 'TEST-RAW-OTHER', name: 'ماده آزمایشی'},
].map(item => ({...item, baseUnit: 'کیلوگرم', category: 'مواد اولیه', isActive: 1, assignedWarehouseIds: [warehouse.id]}));
catalogItems.push({id: 'TEST-CONS-ITEM', code: 'TEST-CONS-ITEM', name: 'قلم مصرفی آزمایشی', baseUnit: 'عدد', category: 'مصرفی', isActive: 1, assignedWarehouseIds: [consumables.id]});
const unstockedCatalog = catalogItems.filter(item => item.assignedWarehouseIds.includes(warehouse.id)).map(item => ({
  warehouseId: warehouse.id, catalogItemId: item.id, code: item.code,
  itemName: item.name, unit: item.baseUnit, canOpenFirstReceipt: !limited,
}));
const items: Record<string, unknown>[] = [];
const ledgerKey = 'fixture-warehouse-inbound-history';
const movements: InventoryMovement[] = JSON.parse(sessionStorage.getItem(ledgerKey) || '[]');
const stock = () => ({
  warehouses, items, catalogItems, movements,
  permissions: {canMove: !limited, canManage: false, recordWarehouseIds: limited ? [] : warehouses.map(row => row.id)},
});

window.fetch = async (input, init = {}) => {
  const url = new URL(input instanceof Request ? input.url : String(input), location.href);
  if (url.origin !== location.origin) throw Error('External requests disabled');
  if (url.pathname === '/api/warehouses' && init.method === 'POST') {
    const body = JSON.parse(String(init.body));
    const target = warehouses.find(row => row.id === body.warehouseId);
    const catalog = catalogItems.find(item => item.id === body.catalogItemId);
    if (limited || !target || !catalog) return Response.json({error: 'ثبت آزمایشی مجاز نیست.'}, {status: 403});
    document.body.dataset.fixtureMovement = JSON.stringify(body);
    const itemId = 'FIXTURE-STOCK-' + catalog.id;
    items.push({
      id: itemId, warehouseId: target.id, catalogItemId: catalog.id,
      itemName: catalog.name, itemCategory: catalog.category,
      unit: catalog.baseUnit, currentQty: body.quantity, lotNumber: body.lotNumber, minQty: 0,
    });
    movements.push({
      id: 'FIXTURE-MOV-' + String(movements.length + 1), movementType: 'in', ledgerType: 'in',
      warehouseId: target.id, warehouseName: target.name, itemId, itemName: catalog.name,
      unit: catalog.baseUnit, quantity: body.quantity, supplier: body.supplier || '', lotNumber: body.lotNumber || '',
      movementDate: body.movementDate, requesterName: body.requesterName, delivererName: body.delivererName,
      keeperName: user.displayName, referenceNo: body.referenceNo || '', notes: body.notes,
      createdByName: user.displayName, createdAt: '2026-12-01 10:00:00',
    });
    sessionStorage.setItem(ledgerKey, JSON.stringify(movements));
    return Response.json(stock(), {status: 201});
  }
  if (url.pathname === '/api/auth/activity') return Response.json({});
  if (init.method && init.method !== 'GET') throw Error('Unexpected fixture write');
  if (url.pathname === '/api/auth/me') return Response.json({user});
  if (url.pathname === '/api/appearance') return Response.json({preferences: {theme: 'light', backgroundKey: ''}});
  if (url.pathname === '/api/warehouses') return Response.json(url.searchParams.get('action') === 'movement-history'
    ? {movements, total: movements.length}
    : stock());
  if (url.pathname === '/api/inventory-adjustments') return Response.json({
    warehouses: [{...warehouse, canAdjust: true}], items: [], unstockedCatalog,
  });
  return Response.json({});
};
createRoot(document.getElementById('root')!).render(<Home/>);
