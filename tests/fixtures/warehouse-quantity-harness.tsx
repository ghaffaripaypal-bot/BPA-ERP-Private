// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- synthetic localhost fixture, no business writes.
import{useState}from'react';import{createRoot}from'react-dom/client';import {WarehouseView} from '../../app/components/workspaces/WarehouseView';
import '../../app/theme-tokens.css';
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
if(fixtureParams.has('lotmeta')){
 const meta=(fifoAt,extra={})=>({blocked:false,qcStatus:'unknown',sources:[],issues:[],inspectionResults:[],reason:'',fifoAt,expiryDate:null,...extra});
 items.find(row=>row.id==='I1').outboundLot=meta('2026-01-03T00:00:00.000Z');
 items.find(row=>row.id==='I2').outboundLot=meta('2026-01-01T00:00:00.000Z',{qcStatus:'informational',sources:[{kind:'release',id:'FIX-PENDING',status:'pending_qc'}]});
 items.find(row=>row.id==='I-DUP').outboundLot=meta('2026-01-02T00:00:00.000Z',{blocked:true,qcStatus:'blocked',sources:[{kind:'release',id:'FIX-QC',status:'qc_rejected'}],reason:'این Lot به قرنطینه یا مردودی صریح متصل است؛ خروج مجاز نیست.'});
 items.find(row=>row.id==='I-BLANK').outboundLot=meta(null,{inspectionResults:['fail'],sources:[{kind:'inspection',id:'FIX-INSPECTION',status:'fail'}]});
}
window.fetch=async(input,init)=>{if(init?.method&&init.method!=='GET')throw Error('Fixture forbids business writes');return Response.json(String(input).startsWith('/api/catalog-identities')?{catalog:catalogItems,products:[],links:[],canEdit:false}:{definitions:[],movements:[],total:0});};
const enhancerUrl='/__wh03-select-search.tsx';
const enhancer=fixtureParams.has('enhanced')?await import(/* @vite-ignore */enhancerUrl):null;
const SearchEnhancer=enhancer?.GlobalSelectSearch;
function Harness(){const [visibleItems,setVisibleItems]=useState(items);return <>{SearchEnhancer&&<SearchEnhancer/>}<main style={{padding:16}}><WarehouseView currentUser={user} users={[user]} warehouses={warehouses} items={visibleItems} catalogItems={catalogItems} movements={[]} workflowRecords={[]} accesses={[]} permissions={{canManage:true,canCreate:true,canImport:true,canMove:true,recordWarehouseIds:['A']}} initialMovementType="out" activeSection="out" onSectionChange={()=>{}} onChanged={next=>{if(next.items)setVisibleItems(next.items);}}/></main></>;}
createRoot(document.getElementById('root')!).render(<Harness/>);
