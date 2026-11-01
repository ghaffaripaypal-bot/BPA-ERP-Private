// @ts-nocheck -- synthetic localhost fixture, no business writes.
import{createRoot}from'react-dom/client';import {WarehouseView} from '../../app/components/workspaces/WarehouseView';
import'../../app/globals.css';import'../../app/release-theme.css';import'../../app/appearance.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const roleTitle='ممیز جامع سامانه',user={id:'test-user',displayName:'آزمون',roleTitle,isActive:1,permissions:['warehouse','warehouse:out'].map(viewId=>({viewId,roleTitle,canView:1,canRecord:1,canEdit:1,canApprove:1}))};
const fixtureParams=new URLSearchParams(location.search);
const warehouseType=fixtureParams.get('warehouseType')||'assembly';
const warehouses=[{id:'A',code:'WH-FIXTURE-'+warehouseType.toUpperCase(),name:'انبار آزمایشی',isActive:1,warehouseType,keeperUserId:user.id}];
const catalogItems=[{id:'C',code:'TEST',name:'ماده آزمایشی',baseUnit:'کیلوگرم',isActive:1,category:'آزمایشی'}];
const items=[['I1','LOT-A',5.5],['I2','LOT-B',2.25]].map(([id,lotNumber,currentQty])=>({id,lotNumber,currentQty,warehouseId:'A',catalogItemId:'C',itemName:'ماده آزمایشی',unit:'کیلوگرم',minQty:0,reorderQty:0}));
items.push(
 {...items[1],id:'I-DUP',currentQty:1},
 {...items[0],id:'I-BLANK',lotNumber:'',currentQty:3},
 {...items[0],id:'I-ZERO',lotNumber:'DEPLETED',currentQty:0},
 {...items[0],id:'I-OTHER-WH',warehouseId:'B'},
 {...items[0],id:'I-OTHER-CATALOG',catalogItemId:'D'},
 {...items[0],id:'I-OTHER-UNIT',unit:'بسته'},
);
if(fixtureParams.has('tiny'))items.push({...items[0],id:'I-TINY',lotNumber:'',currentQty:0.0002});
window.fetch=async(input,init)=>{if(init?.method&&init.method!=='GET')throw Error('Fixture forbids business writes');return Response.json(String(input).startsWith('/api/catalog-identities')?{catalog:catalogItems,products:[],links:[],canEdit:false}:{definitions:[],movements:[],total:0});};
createRoot(document.getElementById('root')!).render(<main style={{padding:16}}><WarehouseView currentUser={user} users={[user]} warehouses={warehouses} items={items} catalogItems={catalogItems} movements={[]} workflowRecords={[]} accesses={[]} permissions={{canManage:true,canCreate:true,canImport:true,canMove:true,recordWarehouseIds:['A']}} initialMovementType="out" activeSection="out" onSectionChange={()=>{}} onChanged={()=>{}}/></main>);
