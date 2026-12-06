// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- localhost-only synthetic warehouse data.
import{useState}from'react';import{createRoot}from'react-dom/client';import {WarehouseView} from '../../app/components/workspaces/WarehouseView';
import'../../app/globals.css';import'../../app/release-theme.css';import'../../app/appearance.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const roleTitle='ممیز جامع سامانه',user={id:'usr-milad-zamani',displayName:'آزمون',username:'test',roleTitle,isActive:1,permissions:['warehouse','warehouse:stock','warehouse:catalog','warehouse:in'].map(viewId=>({viewId,roleTitle,canView:1,canRecord:1,canEdit:1,canApprove:1}))};
const warehouses=[{id:'A',code:'WH-ASSEMBLY',name:'مونتاژ آزمایشی',isActive:1,warehouseType:'assembly',keeperUserId:user.id},{id:'B',code:'WH-CLEAN',name:'کلین‌روم آزمایشی',isActive:1,warehouseType:'cleanroom',keeperUserId:'other'}];
const catalogItems=['ولو آزمایشی','هولدر صفر','قطعه فقط کلین‌روم','کالای جدید'].map((name,i)=>({id:'C'+i,code:'TEST-'+i,name,baseUnit:'عدد',isActive:1,category:'آزمایشی',onHandQty:999,reservedQty:0,availableQty:999}));
const items=[['A',0,5],['A',1,0],['B',0,40],['B',2,9]].map(([warehouseId,index,currentQty],i)=>({id:'I'+i,warehouseId,catalogItemId:'C'+index,itemName:catalogItems[index].name,currentQty,unit:'عدد',lotNumber:'LOCAL',minQty:0,reorderQty:0,supplier:'',barcode:'',lastMovementAt:'1405/08/03'}));
items.find(item=>item.id==='I3').storageLocation='C9';
for(let n=0;n<125;n++){catalogItems.push({...catalogItems[0],id:'EX-C'+n,code:'EX-'+n,name:'آزمون صفحه '+n});items.push({...items[0],id:'EX-I'+n,catalogItemId:'EX-C'+n,itemName:'آزمون صفحه '+n});}
if(new URLSearchParams(location.search).has('aliasFixture')){
 catalogItems.push({...catalogItems[0],id:'CONNECTOR',code:'ES003',name:'رابط فک کوچک'});
 const connector={...items[0],catalogItemId:'CONNECTOR'};
 items.push({...connector,id:'COUNT-CONNECTOR',itemName:'رابط کوچک',currentQty:40,lotNumber:''});
 for(let i=1;i<=3;i++)items.push({...connector,id:'DELIVERY-'+i,itemName:'رابط فک کوچک',currentQty:500,lotNumber:'SHIFT-'+i,supplier:'SUPPLIER-'+i});
 items.push({...connector,id:'OTHER-WAREHOUSE',warehouseId:'B',itemName:'رابط کوچک',currentQty:900});
 items.push({...connector,id:'OTHER-UNIT',itemName:'بسته آزمایشی',unit:'بسته',currentQty:7});
}
if(new URLSearchParams(location.search).has('rivetFixture')){
 catalogItems.push({...catalogItems[0],id:'RIVET-RAW',code:'ES018',name:'پین پرچ بغل'},
  {...catalogItems[0],id:'RIVET-READY',code:'WIP-STP-SIDE-RIVET',name:'پرچ بغل آماده'});
 items.push({...items[0],id:'RAW-PIN',catalogItemId:'RIVET-RAW',itemName:'پرچ بغل',currentQty:5942,rivetStockStage:'raw'},
  {...items[0],id:'OLD-RIVET',catalogItemId:'RIVET-RAW',itemName:'پرچ بغل',currentQty:42,lotNumber:'OLD-LOT',rivetStockStage:'side',rivetDisplayCatalogItemId:'RIVET-READY'},
  {...items[0],id:'NEW-RIVET',catalogItemId:'RIVET-READY',itemName:'پرچ بغل آماده',currentQty:5,lotNumber:'NEW-LOT'});
}
const assemblyDisplayFixture=new URLSearchParams(location.search).has('assemblyDisplayFixture');
if(assemblyDisplayFixture){
 catalogItems.push({...catalogItems[0],id:'CANNULA',code:'TEST-WIP',name:'کانولا آزمایشی'});
 items.push({...items[0],id:'ASMOUT-NEW',catalogItemId:'',assemblyDisplayCatalogItemId:'CANNULA',outputCardex:1,itemName:'کانولا آزمایشی',currentQty:8,lotNumber:'LOT-NEW'},
  {...items[0],id:'ASMOUT-OLD',catalogItemId:'CANNULA',itemName:'کانولا آزمایشی',currentQty:11,lotNumber:'LOT-OLD',storageLocation:'A4'});
}
window.fetch=async(input,init)=>{
 if(input==='/api/warehouses'&&init?.method==='POST'){
  const payload=JSON.parse(init.body);
  if(payload.action==='assign-catalog-item' && location.search.includes('assignmentFixture') && payload.warehouseId==='A' && payload.catalogItemId==='C3'){
   return Response.json({catalogItems:catalogItems.map(c=>c.id==='C3'?{...c,assignedWarehouseIds:['A']}:c)});
  }
  const item=items.find(i=>i.warehouseId===payload.warehouseId&&i.catalogItemId===payload.catalogItemId);
  if(payload.action!=='set-stock-location'||payload.warehouseId!=='A'||!item||payload.expectedLocation!==(item.storageLocation||''))
   return Response.json({error:'Invalid location request'},{status:400});
  item.storageLocation=payload.storageLocation.trim();
  return Response.json({items:[...items]});
 }
 if(assemblyDisplayFixture&&String(input)==='/api/warehouses?catalogItemId=CANNULA&warehouseId=A'){
  const entries=[{quantity:-4,runningBalance:339},{quantity:-560,runningBalance:343},{quantity:-97,runningBalance:903}].map((row,index)=>({
   ...row,id:'ASMC-TEST-'+index,movementType:'production_consume',incomingQty:0,outgoingQty:-row.quantity,referenceNo:'MOD-TEST',
   movementDate:'1405/09/10',createdAt:'2026-12-02T07:21:33.000Z',lotNumber:'LOT-NEW',unit:'عدد',warehouseName:warehouses[0].name,notes:'مصرف ثبت‌شده',
  }));
  return Response.json({cardex:{catalogItem:catalogItems.find(row=>row.id==='CANNULA'),warehouseId:'A',totalIn:1000,totalOut:661,balance:339,entries}});
 }
 return String(input).startsWith('/api/catalog-identities')?Response.json({catalog:catalogItems,products:[],links:[],canEdit:false}):Response.json({definitions:[],movements:[],total:0});
};
function Harness(){const[section,setSection]=useState('stock');const[restricted,setRestricted]=useState(false);const[scopeLimited,setScopeLimited]=useState(false);const [stock,setStock]=useState(items);const [catalog,setCatalog]=useState(catalogItems);return <main data-fixture-user={restricted?'restricted':user.id} style={{padding:16}}><nav><button data-scope-shrink onClick={()=>setScopeLimited(true)}>کاهش دسترسی همان حساب</button><button data-restrict onClick={()=>setRestricted(true)}>تغییر حساب آزمایشی</button>{['stock','catalog','in'].map(s=><button data-section={s} onClick={()=>setSection(s)} key={s}>{s}</button>)}</nav><WarehouseView currentUser={restricted?{...user,id:'restricted'}:user} users={[user]} warehouses={restricted||scopeLimited?warehouses.filter(w=>w.id==='A'):warehouses} items={restricted||scopeLimited?stock.filter(i=>i.warehouseId==='A'):stock} catalogItems={catalog} movements={[]} workflowRecords={[]} accesses={[]} permissions={{canManage:true,canCreate:true,canImport:true,canMove:true,recordWarehouseIds:['A','B'],stockLocationWarehouseIds:restricted?[]:['A']}} activeSection={section} onSectionChange={setSection} onChanged={result=>{if(result.items)setStock(result.items);if(result.catalogItems)setCatalog(result.catalogItems);}}/></main>;}
createRoot(document.getElementById('root')!).render(<Harness/>);
