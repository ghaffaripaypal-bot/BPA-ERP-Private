import {createRoot} from 'react-dom/client';
import {WarehouseView} from '../../app/components/workspaces/WarehouseView';
import '../../app/globals.css';
import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const params=new URLSearchParams(location.search);
const limited=params.has('limited'),refundSample=params.has('refundSample');
const activeSection=refundSample?'stock':'history';
const user={id:'RELEASE-TEST',displayName:'آزمایش',username:'local',roleTitle:'مدیر تولید',isActive:1,permissions:[{roleTitle:'مدیر تولید',viewId:'warehouse',canView:1,canRecord:0,canEdit:0,canApprove:0}]};
const warehouses=[{id:'W1',name:'انبار اول',code:'W1',isActive:1,keeperUserId:user.id},{id:'W2',name:'انبار دوم',code:'W2',isActive:1,keeperUserId:'OTHER'}].filter(w=>!limited||w.id==='W1');
const items=[['A1','W1','CA','L1'],['A2','W1','CA','L2'],['A3','W2','CA','L1'],['B1','W1','CB','L1']].filter(r=>!limited||r[1]==='W1').map(([id,warehouseId,catalogItemId,lotNumber])=>({id,warehouseId,catalogItemId,lotNumber,itemName:'عنوان تاریخی مشترک',unit:'عدد',currentQty:100,minQty:0,reorderQty:0}));
const catalogItems=[{id:'CA',name:'قطعه مرکزی الف',code:'CA',baseUnit:'عدد',isActive:1},{id:'CB',name:'قطعه مرکزی ب',code:'CB',baseUnit:'عدد',isActive:1}];
if(refundSample){
 items.push({id:'T1',warehouseId:'W1',catalogItemId:'CT',lotNumber:'L1',itemName:'قطعه آزمون',unit:'عدد',currentQty:params.has('unlinked')?100:193,minQty:0,reorderQty:0});
 catalogItems.push({id:'CT',name:'قطعه آزمون',code:'CT',baseUnit:'عدد',isActive:1});
}
createRoot(document.getElementById('root')!).render(<main dir="rtl" style={{padding:12}}><div className={"warehouse-workspace warehouse-mode-"+activeSection}><WarehouseView {...({currentUser:user,users:[user],warehouses,items,catalogItems,movements:[],workflowRecords:[],accesses:[],permissions:{canManage:false,canCreate:false,canMove:false,recordWarehouseIds:[]},activeSection,onChanged:()=>{}} as unknown as Parameters<typeof WarehouseView>[0])}/></div></main>);
