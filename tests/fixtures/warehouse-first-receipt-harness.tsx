import {createRoot} from 'react-dom/client';
import Home from '../../app/page';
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
  ],
};
const warehouse = {id: 'TEST-RAW', code: 'WH-RAW', name: 'انبار مواد اولیه', warehouseType: 'raw', isActive: 1};
const catalogItems = [
  {id: 'TEST-PPA2', code: 'EW061', name: 'PPA2'},
  {id: 'TEST-OTHER', code: 'TEST-RAW-OTHER', name: 'ماده آزمایشی'},
].map(item => ({...item, baseUnit: 'کیلوگرم', category: 'مواد اولیه', isActive: 1, assignedWarehouseIds: [warehouse.id]}));
const unstockedCatalog = catalogItems.map(item => ({
  warehouseId: warehouse.id, catalogItemId: item.id, code: item.code,
  itemName: item.name, unit: item.baseUnit, canOpenFirstReceipt: !limited,
}));
const items: Record<string, unknown>[] = [];
const stock = () => ({
  warehouses: [warehouse], items, catalogItems, movements: [],
  permissions: {canMove: !limited, canManage: false, recordWarehouseIds: limited ? [] : [warehouse.id]},
});

window.fetch = async (input, init = {}) => {
  const url = new URL(input instanceof Request ? input.url : String(input), location.href);
  if (url.origin !== location.origin) throw Error('External requests disabled');
  if (url.pathname === '/api/warehouses' && init.method === 'POST') {
    const body = JSON.parse(String(init.body));
    document.body.dataset.fixtureMovement = JSON.stringify(body);
    items.push({
      id: 'FIXTURE-STOCK', warehouseId: warehouse.id, catalogItemId: body.catalogItemId,
      itemName: catalogItems.find(item => item.id === body.catalogItemId)?.name, itemCategory: 'مواد اولیه',
      unit: 'کیلوگرم', currentQty: body.quantity, lotNumber: body.lotNumber, minQty: 0,
    });
    return Response.json(stock(), {status: 201});
  }
  if (url.pathname === '/api/auth/activity') return Response.json({});
  if (init.method && init.method !== 'GET') throw Error('Unexpected fixture write');
  if (url.pathname === '/api/auth/me') return Response.json({user});
  if (url.pathname === '/api/appearance') return Response.json({preferences: {theme: 'light', backgroundKey: ''}});
  if (url.pathname === '/api/warehouses') return Response.json(stock());
  if (url.pathname === '/api/inventory-adjustments') return Response.json({
    warehouses: [{...warehouse, canAdjust: true}], items: [], unstockedCatalog,
  });
  return Response.json({});
};
createRoot(document.getElementById('root')!).render(<Home/>);
