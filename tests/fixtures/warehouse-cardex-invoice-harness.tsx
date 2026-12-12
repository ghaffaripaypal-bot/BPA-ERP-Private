// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- synthetic local fixture; never sends a production request.
import {createRoot} from 'react-dom/client';
import {WarehouseView} from '../../app/components/workspaces/WarehouseView';
import '../../app/globals.css';
import '../../app/release-theme.css';
import '../../app/appearance.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const roleTitle='ممیز جامع سامانه';
const user={id:'usr-milad-zamani',displayName:'آزمون',username:'test',roleTitle,isActive:1,permissions:[
 {viewId:'warehouse',roleTitle,canView:1,canRecord:1,canEdit:1,canApprove:1},
 {viewId:'warehouse:stock',roleTitle,canView:1,canRecord:1,canEdit:1,canApprove:1},
 {viewId:'warehouse:history',roleTitle,canView:1},
]};
const warehouse={id:'W1',code:'WH-RAW',name:'انبار مواد اولیه',isActive:1,warehouseType:'raw',keeperUserId:user.id,keeperName:user.displayName};
const catalogItem={id:'CP',code:'CP',name:'قطعهٔ خرید',baseUnit:'عدد',category:'آزمایشی',isActive:1,onHandQty:12,reservedQty:0,availableQty:12};
const item={id:'P1',warehouseId:'W1',catalogItemId:'CP',itemName:'قطعهٔ خرید',unit:'عدد',currentQty:12,lotNumber:'LOT-P',minQty:0,reorderQty:0,supplier:'',barcode:'',itemCategory:'آزمایشی',lastMovementAt:'1405/09/02'};
if(window.sterileCardex){
 const {entries,balance,catalogItem:product}=window.sterileCardex;
 Object.assign(warehouse,{name:entries[0].warehouseName,warehouseType:'finished',code:'WH-FP'});
 Object.assign(catalogItem,{name:product.name,onHandQty:balance,availableQty:balance});
 Object.assign(item,{itemName:product.name,currentQty:balance,lotNumber:entries[0].lotNumber,lastMovementAt:entries[0].movementDate});
}
const cardexEntries=[
 {id:'INV-IN',movementType:'in',ledgerType:'in',warehouseId:'W1',warehouseName:warehouse.name,itemId:'P1',itemName:item.itemName,unit:'عدد',
  quantity:5,incomingQty:5,outgoingQty:0,runningBalance:5,lotNumber:'LOT-P',movementDate:'1405/09/01',referenceNo:'PR-100',invoiceNo:'00034/ب',
  requesterName:'سارا احمدی',delivererName:'مسئول خرید',keeperName:user.displayName,createdByName:user.displayName,createdAt:'2026-12-01T07:20:00.000Z',notes:'رسید خرید'},
 {id:'LEGACY-IN',movementType:'in',ledgerType:'in',warehouseId:'W1',warehouseName:warehouse.name,itemId:'P1',itemName:item.itemName,unit:'عدد',
  quantity:7,incomingQty:7,outgoingQty:0,runningBalance:12,lotNumber:'LOT-P',movementDate:'1405/09/02',referenceNo:'PR-OLD',invoiceNo:'',
  requesterName:'',delivererName:'',keeperName:user.displayName,createdByName:user.displayName,createdAt:'2026-12-02T07:20:00.000Z',notes:'رسید قدیمی'},
];
window.fetch=async input=>{
 const url=String(input);
 if(url.startsWith('/api/warehouses?catalogItemId=CP')){
  return Response.json({cardex:window.sterileCardex||{catalogItem,warehouseId:'W1',totalIn:12,totalOut:0,balance:12,ledgerBalance:12,reconciliationDifference:0,reconciliation:[],entries:[...cardexEntries].reverse()}});
 }
 if(url.startsWith('/api/catalog-identities'))return Response.json({catalog:[catalogItem],products:[],links:[],canEdit:false});
 return Response.json({definitions:[],movements:[],total:0});
};
createRoot(document.getElementById('root')!).render(<main dir="rtl" style={{padding:16}}>
 <div className="warehouse-workspace warehouse-mode-stock">
  <WarehouseView {...({currentUser:user,users:[user],warehouses:[warehouse],items:[item],catalogItems:[catalogItem],movements:[],workflowRecords:[],accesses:[],
   permissions:{canManage:true,canCreate:false,canImport:false,canMove:false,recordWarehouseIds:[warehouse.id]},activeSection:'stock',onChanged:()=>{}} as unknown as Parameters<typeof WarehouseView>[0])}/>
 </div>
</main>);
