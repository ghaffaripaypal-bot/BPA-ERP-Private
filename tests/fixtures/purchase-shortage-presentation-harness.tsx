// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck — synthetic localhost fixture; no business data or live requests.
import{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ProductionSupplyPanel} from '../../app/components/ProductionSupplyPanel';
import '../../app/globals.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local only');
const line=(id,unit,quantity)=>({catalogItemId:id,itemName:id,itemCode:id,unit,required:quantity,rawRequired:quantity,shortage:quantity,purchaseUncoveredQuantity:quantity,purchaseEligible:true,allocated:0,moduleOffset:0});
const orders=[{id:'O',orderCode:'DT1',readRevision:1,lines:[line('COUNT','عدد',20.833333),line('WEIGHT','کیلوگرم',.1234567),line('ROLL','رول',.000001)],issues:[{lineId:'BAD1',itemName:'کالای بی‌کد',reason:'کد کالا نامشخص است'},{lineId:'BAD2',itemName:'کالای بی‌واحد',reason:'واحد مرجع نامشخص است'}]}];
orders.push({id:'HEALTHY',orderCode:'DT2',readRevision:1,lines:[line('HEALTHY-ITEM','عدد',2)],issues:[]});
window.fetch=async(input,init)=>{if(init?.method&&init.method!=='GET')throw Error('Unexpected mutation');if(String(input)!=='/api/material-needs')throw Error('Unexpected read');return Response.json({supplyOrders:orders,completeStockScope:true,canReserve:false})};
function App(){const[draft,setDraft]=useState(null);return <main style={{padding:16}}><ProductionSupplyPanel canCreatePurchase onOpenPurchase={setDraft}/><output aria-label="پیش‌نویس خرید">{draft&&JSON.stringify(draft)}</output></main>}
createRoot(document.getElementById('root')).render(<App/>);
