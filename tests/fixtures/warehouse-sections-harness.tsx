import { useState } from "react";
import { createRoot } from "react-dom/client";
import { AuditRouteDirectory, FormsView, WarehouseView } from "../../app/page";
import "../../app/globals.css";
import "../../app/release-theme.css";

if (!['127.0.0.1', 'localhost'].includes(location.hostname)) throw Error('Local fixture only');

const roleTitle = 'ممیز جامع سامانه';
const user = { id: 'usr-milad-zamani', username: 'local', displayName: 'ممیز آزمایشی', roleTitle, email: '', mobile: '', isActive: 1,
  permissions: ['warehouse', 'forms'].map(viewId => ({ roleTitle, viewId, canView: 1, canRecord: 1, canEdit: 1, canApprove: 1 })) };
const warehouses = [{ id: 'W-1', code: 'WH-TEST', name: 'انبار آزمایشی', warehouseType: 'general', isActive: 1, keeperUserId: user.id, keeperName: user.displayName }];
const items = Array.from({ length: 5000 }, (_, index) => ({ id: `I-${index}`, warehouseId: 'W-1', catalogItemId: `C-${index}`,
  itemName: `قطعه آزمایشی ${index}`, unit: 'عدد', currentQty: index + 1, minQty: 0, reorderQty: 0,
  supplier: '', lotNumber: `TEST-${index}`, barcode: '', itemCategory: '', lastMovementAt: '1405/07/03' }));
const catalogItems = items.map((item, index) => ({ id: item.catalogItemId, code: `T-${index}`, name: item.itemName, category: '',
  baseUnit: 'عدد', barcode: '', description: '', isActive: 1, onHandQty: index + 1, reservedQty: 0, availableQty: index + 1, updatedAt: '' }));
const movements = Array.from({ length: 320 }, (_, index) => ({ id: `M-${index}`, warehouseId: 'W-1', warehouseName: 'انبار آزمایشی',
  movementType: 'in' as const, movementDate: '1405/07/03', itemId: `I-${index}`, itemName: `قطعه ${index}`, quantity: 1, unit: 'عدد',
  supplier: '', lotNumber: `TEST-${index}`, requesterName: '', delivererName: '', keeperName: user.displayName,
  referenceNo: '', notes: '', createdByName: user.displayName, createdAt: '' }));
window.fetch = async input => {
  const url = new URL(String(input), location.origin);
  if(url.pathname==='/api/warehouses' && url.searchParams.get('action')==='movement-history'){
    const q=url.searchParams.get('q')?.trim()||'',page=Number(url.searchParams.get('page')||0),pageSize=Number(url.searchParams.get('pageSize')||20);
    const filtered=movements.filter(row=>!q||`${row.itemName} ${row.movementDate} ${row.lotNumber}`.includes(q));
    return Response.json({movements:filtered.slice(page*pageSize,(page+1)*pageSize),total:filtered.length,page,pageSize});
  }
  return Response.json({ requests: [], materials: [], definitions: [] });
};
const permissions = { canManage: true, canCreate: true, canImport: true, canMove: true, recordWarehouseIds: ['W-1'] };
const sections = ['stock', 'history', 'define', 'import', 'access', 'catalog', 'suggestions', 'injection', 'in', 'out', 'return', 'daily-history'];
const dailyRecords = Array.from({length:320},(_,index)=>({id:`FORM-${index}`,formType:'production',workDate:'1405/07/03',workOrderCode:index===319?'ORDER-OLDEST-319':`ORDER-${index}`,
  productName:`قطعه آزمایشی ${index}`,planCode:'PLAN',moduleName:'مونتاژ',createdByName:'ممیز آزمایشی',acceptedCount:1,repairedCount:0,scrapCount:0,rejectedCount:0,totalCount:1,
  bomRevisionNo:1,operationDetails:'',qcStage:''}));

function Harness() {
  const [section, setSection] = useState('stock');
  return <main dir="rtl" style={{ padding: 12 }}>
    <h1>آزمون محلی انبار؛ دادهٔ ساختگی</h1>
    <AuditRouteDirectory {...({allowedViews:new Set(['dashboard','qc-inspections','warehouse','finance','payroll','forms','injection-plan']),onNavigate:(view:string,subsection:string)=>{
      document.getElementById('audit-target')!.textContent=`${view}:${subsection}`;
    }} as Parameters<typeof AuditRouteDirectory>[0])} />
    <output id="audit-target" />
    <nav>{sections.map(value => <button key={value} type="button" data-section={value} onClick={() => setSection(value)}>{value}</button>)}</nav>
    {section==='daily-history' ? <FormsView {...({currentUser:user,plans:[],productionOrders:[],cleanroomRequests:[],records:dailyRecords,products:[],revisions:[],bomLines:[],
      personnel:[],productionCriteriaTemplates:[],warehouses:[],items:[],onChanged:async()=>{}} as unknown as Parameters<typeof FormsView>[0])} /> : <div className={`warehouse-workspace warehouse-mode-${section}`}>
      <WarehouseView key={section} activeSection={section} {...({ currentUser: user, users: [user], warehouses, items, catalogItems,
        movements:movements.slice(0,250), workflowRecords: [], accesses: [], permissions, onChanged: () => {} } as Parameters<typeof WarehouseView>[0])} />
    </div>}
  </main>;
}

createRoot(document.getElementById('root')!).render(<Harness />);
