import { useState } from "react";
import { createRoot } from "react-dom/client";
import {AuditRouteDirectory} from '../../app/page';
import {CleanroomRequestsView} from '../../app/components/workspaces/CleanroomRequestsView';
import {FormsView} from '../../app/components/workspaces/FormsView';
import {TransfersView} from '../../app/components/workspaces/TransfersView';
import {WarehouseView} from '../../app/components/workspaces/WarehouseView';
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
  if(url.pathname==='/api/catalog-identities')return Response.json({catalog:catalogItems,products:[],links:[],canEdit:false});
  if(url.pathname==='/api/warehouses' && url.searchParams.get('batches')==='1'){
    return Response.json({suggestions:Array.from({length:31},(_,i)=>({id:`R-${i}`,sourceId:`SRC-${i}`,releaseNo:`QC-${i}`,releaseStatus:'pending_qc',
      target:'انبار آزمایشی',kind:'injection',workDate:'1405/07/03',itemName:'قطعه نمونه',lotNumber:`OUT-${i}`,unit:'عدد',quantity:3,received:5,expected:8}))});
  }
  if(url.pathname==='/api/warehouses' && url.searchParams.get('action')==='movement-history'){
    const q=url.searchParams.get('q')?.trim()||'',page=Number(url.searchParams.get('page')||0),pageSize=Number(url.searchParams.get('pageSize')||20);
    const filtered=movements.filter(row=>!q||`${row.itemName} ${row.movementDate} ${row.lotNumber}`.includes(q));
    return Response.json({movements:filtered.slice(page*pageSize,(page+1)*pageSize),total:filtered.length,page,pageSize});
  }
  return Response.json({ requests: [], materials: [], definitions: [] });
};
const permissions = { canManage: true, canCreate: true, canImport: true, canMove: true, recordWarehouseIds: ['W-1'] };
const sections = ['stock', 'history', 'define', 'import', 'access', 'catalog', 'suggestions', 'injection', 'in', 'out', 'return', 'daily-history', 'transfer-history', 'cleanroom-history'];
const transfers = Array.from({length:240},(_,index)=>({id:`TR-${index}`,transferNo:`HVL-${index}`,status:'requested' as const,
  sourceWarehouseId:'W-1',targetWarehouseId:'W-1',sourceWarehouseName:'انبار آزمایشی',targetWarehouseName:'انبار آزمایشی',
  itemId:`I-${index}`,itemName:`حواله آزمایشی ${index}`,unit:'عدد',quantity:1,lotNumber:`LOT-${index}`,
  requestedByName:'ممیز آزمایشی',requestedAt:'1405/07/03',qcStatus:'not_required' as const,
  qcByName:'',qcComment:'',qcAt:'',supplier:'',notes:'',dispatchedByName:'',receivedByName:'',dispatchedAt:'',receivedAt:''}));
const releases = Array.from({length:300},(_,index)=>({id:`REL-${index}`,releaseNo:`BATCH-${index}`,sourceType:'production' as const,
  sourceRecordId:'SOURCE',targetWarehouseId:'W-1',targetWarehouseName:'انبار آزمایشی',itemName:`بچ آزمایشی ${index}`,
  unit:'عدد',quantity:1,lotNumber:`LOT-${index}`,status:'pending_qc' as const,qcByName:'',qcComment:'',qcAt:'',
  receivedByName:'',receivedAt:'',createdByName:user.displayName,createdAt:'2026-09-25'}));
const cleanroomRequests = Array.from({length:320},(_,index)=>({id:`CRQ-${index}`,requestNo:`CR-${index}`,
  productName:`محصول ${index}`,orderCode:'',neededDate:'1405/07/03',productionOrderId:'',bomRevisionId:'',bomRevisionNo:0,
  cleanroomWarehouseId:'W-1',requestedByUserId:user.id,createdAt:'2026-09-25',requestedByName:user.displayName,
  completedByName:'',completedAt:'',notes:'',status:'requested' as const,
  lines:[{id:`LINE-${index}`,requestId:`CRQ-${index}`,bomLineId:'',section:'مونتاژ',itemName:`قطعه ${index}`,itemCode:'',unit:'عدد',perProductQty:0,requestedQty:0,deliveredQty:0,consumedQty:0,inventoryItemId:'',lotNumber:'',updatedAt:''}]}));
const cleanroomHistory = Array.from({length:540},(_,index)=>({id:`EVENT-${index}`,requestId:`CRQ-${index%320}`,action:'created',detail:`رویداد ${index}`,createdByName:user.displayName,createdAt:'2026-09-25'}));
const dailyRecords = Array.from({length:320},(_,index)=>({id:`FORM-${index}`,formType:'production',workDate:'1405/07/03',workOrderCode:index===319?'ORDER-OLDEST-319':`ORDER-${index}`,
  productName:`قطعه آزمایشی ${index}`,planCode:'PLAN',moduleName:'مونتاژ',createdByName:'ممیز آزمایشی',acceptedCount:1,repairedCount:0,scrapCount:0,rejectedCount:0,totalCount:1,
  bomRevisionNo:1,operationDetails:'',qcStage:''}));

function Harness() {
  const [section, setSection] = useState('stock');
  const [focusTransferId,setFocusTransferId] = useState('');
  const [focusReleaseId,setFocusReleaseId] = useState('');
  const [focusCleanroomId,setFocusCleanroomId] = useState('');
  return <main dir="rtl" style={{ padding: 12 }}>
    <h1>آزمون محلی انبار؛ دادهٔ ساختگی</h1>
    <AuditRouteDirectory {...({allowedViews:new Set(['dashboard','qc-inspections','warehouse','finance','payroll','forms','injection-plan']),onNavigate:(view:string,subsection:string)=>{
      document.getElementById('audit-target')!.textContent=`${view}:${subsection}`;
    }} as Parameters<typeof AuditRouteDirectory>[0])} />
    <output id="audit-target" />
    <nav>{sections.map(value => <button key={value} type="button" data-section={value} onClick={() => {setSection(value);setFocusTransferId('');setFocusReleaseId('');setFocusCleanroomId('');}}>{value}</button>)}</nav>
    {section==='daily-history' ? <FormsView {...({currentUser:user,plans:[],productionOrders:[],cleanroomRequests:[],records:dailyRecords,products:[],revisions:[],bomLines:[],
      personnel:[],productionCriteriaTemplates:[],warehouses:[],items:[],onChanged:async()=>{}} as unknown as Parameters<typeof FormsView>[0])} /> : section==='transfer-history' ? <>
      <button type="button" data-focus-transfer onClick={()=>setFocusTransferId('TR-239')}>بازکردن حوالهٔ اعلان</button>
      <button type="button" data-focus-release onClick={()=>setFocusReleaseId('REL-299')}>بازکردن بچ اعلان</button>
      <TransfersView {...({currentUser:user,warehouses,items,transfers,permissions:{recordWarehouseIds:[],approveWarehouseIds:[],canQc:false},
        releases,focusTransferId,focusReleaseId,onChanged:async()=>{}} as unknown as Parameters<typeof TransfersView>[0])} />
    </> : section==='cleanroom-history' ? <>
      <button type="button" data-focus-cleanroom onClick={()=>setFocusCleanroomId('CRQ-319')}>بازکردن درخواست اعلان</button>
      <CleanroomRequestsView {...({canDeliver:true,currentUser:user,products:[],revisions:[],bomLines:[],orders:[],cleanroomStock:[],requests:cleanroomRequests,
        history:cleanroomHistory,focusRequestId:focusCleanroomId,onChanged:async()=>{}} as unknown as Parameters<typeof CleanroomRequestsView>[0])} />
    </> : <div className={`warehouse-workspace warehouse-mode-${section}`}>
      <WarehouseView key={section} activeSection={section} {...({ currentUser: user, users: [user], warehouses, items, catalogItems,
        movements:movements.slice(0,250), workflowRecords: [], accesses: [], permissions, onChanged: () => {} } as Parameters<typeof WarehouseView>[0])} />
    </div>}
  </main>;
}

createRoot(document.getElementById('root')!).render(<Harness />);
