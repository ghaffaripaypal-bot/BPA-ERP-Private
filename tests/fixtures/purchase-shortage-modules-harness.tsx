// Synthetic localhost fixture; no business data or live requests.
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ProductionSupplyPanel} from '../../app/components/ProductionSupplyPanel';
import '../../app/globals.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local only');
declare global {interface Window {__reads:number}}
const line=(id:string,unit:string,quantity:number,lineIds:string[])=>({catalogItemId:id,itemName:id,itemCode:id,unit,lineIds,required:quantity,rawRequired:quantity,shortage:quantity,purchaseUncoveredQuantity:quantity,purchaseEligible:true,allocated:0,moduleOffset:0});
const orders=[{id:'O1',orderCode:'DT1',bomRevisionId:'R1',readRevision:3,lines:[line('SHARED','عدد',.4,['L1','L2'])]},
 {id:'O2',orderCode:'DT2',bomRevisionId:'R2',readRevision:3,lines:[line('SHARED','عدد',.3,['L1']),line('MEASURED','کیلوگرم',.1234567,['WEIGHT']),line('UNKNOWN','عدد',2,['MISSING'])]}];
const lines=[{id:'L1',bomRevisionId:'R1',section:'ماژول الف'},{id:'L2',bomRevisionId:'R1',section:'ماژول ب'},
 {id:'L1',bomRevisionId:'R2',section:'ماژول ج'},{id:'L1',bomRevisionId:'ACTIVE',section:'نسخه فعال اشتباه'},
 {id:'WEIGHT',bomRevisionId:'R2',section:'ماژول ج'}];
window.__reads=0;
window.fetch=async(input,init)=>{if(init?.method&&init.method!=='GET')throw Error('Unexpected mutation');if(String(input)!=='/api/material-needs')throw Error('Unexpected read');window.__reads++;return Response.json({supplyOrders:orders,lines,canReserve:false,completeStockScope:true})};
function App(){const[draft,setDraft]=useState<unknown[]|null>(null);return <main style={{padding:16}}><ProductionSupplyPanel canCreatePurchase onOpenPurchase={setDraft}/><output hidden aria-label="پیش‌نویس خرید">{draft&&JSON.stringify(draft)}</output></main>}
const root=document.getElementById('root');if(!root)throw Error('Fixture root missing');createRoot(root).render(<App/>);
