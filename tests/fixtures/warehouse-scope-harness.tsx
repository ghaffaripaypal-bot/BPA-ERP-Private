// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- localhost-only synthetic warehouse data.
import{useState}from'react';import{createRoot}from'react-dom/client';import {WarehouseView} from '../../app/components/workspaces/WarehouseView';
import'../../app/globals.css';import'../../app/release-theme.css';import'../../app/appearance.css';
import {materialsKeeperRole} from '../../app/lib/jk4-access-names.mjs';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const roleTitle='ممیز جامع سامانه',user={id:'usr-milad-zamani',displayName:'آزمون',username:'test',roleTitle,isActive:1,permissions:['warehouse','warehouse:stock','warehouse:catalog','warehouse:in'].map(viewId=>({viewId,roleTitle,canView:1,canRecord:1,canEdit:1,canApprove:1}))};
const warehouses=[{id:'A',code:'WH-ASSEMBLY',name:'مونتاژ آزمایشی',isActive:1,warehouseType:'assembly',keeperUserId:user.id},{id:'B',code:'WH-CLEAN',name:'کلین‌روم آزمایشی',isActive:1,warehouseType:'cleanroom',keeperUserId:'other'},{id:'C',code:'WH-CONS',name:'مصرفی آزمایشی',isActive:1,warehouseType:'consumable',keeperUserId:user.id},{id:'D',code:'SYN-CONS-2',name:'مصرفی دوم آزمایشی',isActive:1,warehouseType:'consumable',keeperUserId:user.id}];
const catalogItems=['ولو آزمایشی','هولدر صفر','قطعه فقط کلین‌روم','کالای جدید'].map((name,i)=>({id:'C'+i,code:'TEST-'+i,name,baseUnit:'عدد',isActive:1,category:'آزمایشی',onHandQty:999,reservedQty:0,availableQty:999}));
const items=[['A',0,5],['A',1,0],['B',0,40],['B',2,9]].map(([warehouseId,index,currentQty],i)=>({id:'I'+i,warehouseId,catalogItemId:'C'+index,itemName:catalogItems[index].name,currentQty,unit:'عدد',lotNumber:'LOCAL',minQty:0,reorderQty:0,supplier:'',barcode:'',lastMovementAt:'1405/08/03'}));
window.fetch=async(input)=>String(input).startsWith('/api/catalog-identities')?Response.json({catalog:catalogItems,products:[],links:[],canEdit:false}):Response.json({definitions:[],movements:[],total:0});
function Harness(){
  const [section,setSection]=useState('stock');
  const scoped=new URLSearchParams(location.search).has('scoped');
  const actor=scoped?{...user,roleTitle:materialsKeeperRole}:user;
  const actorWarehouses=scoped?[...warehouses,{id:'P',code:'PACKING',name:'بسته‌بندی قدیمی',keeperUserId:'other',warehouseType:'packaging',isActive:1}]:warehouses;
  const flags=scoped?{canReadAccess:true,accessManageIds:['A','P'],recordWarehouseIds:['A'],settingsIds:['A'],catalogIds:['C0'],importWarehouseIds:['A'],packingMovementWarehouseIds:['P']}:{recordWarehouseIds:['A','B','C','D']};
  const peer={...actor,id:'PEER',displayName:'همکار آزمایشی'};
  const accesses=scoped?[{warehouseId:'P',userId:peer.id,canView:1,canRecord:0,canEdit:0,canApprove:0}]:[];
  return <main style={{padding:16}}><nav>{['stock','catalog','in','out','return','define','access','import'].map(s=><button data-section={s} onClick={()=>setSection(s)} key={s}>{s}</button>)}</nav><WarehouseView key={section} initialMovementType={section==='out'||section==='return'?section:'in'} currentUser={actor} users={[actor,peer]} warehouses={actorWarehouses} items={items} catalogItems={catalogItems} movements={[]} workflowRecords={[]} accesses={accesses} permissions={{canManage:true,canCreate:true,canImport:true,canMove:true,...flags}} activeSection={section} onSectionChange={setSection} onChanged={()=>{}}/></main>;
}
createRoot(document.getElementById('root')!).render(<Harness/>);
