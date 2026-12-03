import {reportDate,inReportRange,reportRangeError,normalizeReportBound} from './management-report-filters.mjs';
import {jalaliMonthDays} from './production-period.mjs';
import {jalaliToIso,isoToJalali,addIsoDays} from './task-dates.mjs';
import {managerSourceQuantity} from './manager-overview-data.mjs';
import {exactQuantitySum,compareExactQuantity,purchaseReceiptOriginalLines} from './purchase-receipts.mjs';

export const MILAD_DASHBOARD_USER_ID='usr-milad-zamani';

export function dashboardRange(mode,selected,end=selected){
 const date=normalizeReportBound(selected),last=normalizeReportBound(end);
 if(!date||!last||reportRangeError(date,mode==='custom'?last:''))return null;
 if(mode==='custom')return {from:date,to:last};
 if(mode==='day')return {from:date,to:date};
 if(mode==='month'){
  const month=date.slice(0,7),days=jalaliMonthDays(month);
  return days?{from:month+'/01',to:month+'/'+days}:null;
 }
 const iso=jalaliToIso(date);
 const weekday=new Date(iso+'T12:00:00Z').getUTCDay();
 const shift=(weekday+1)%7;
 return {from:isoToJalali(addIsoDays(iso,-shift)),to:isoToJalali(addIsoDays(iso,6-shift))};
}

function sum(values){
 if(values.some(value=>value===null))return null;
 const total=values.reduce((amount,value)=>amount+value,0);
 return Number.isSafeInteger(total)?total:null;
}

function injectionCounts(rows){
 return {
  total:sum(rows.map(row=>managerSourceQuantity(row.totalCount))),
  accepted:sum(rows.map(row=>managerSourceQuantity(row.acceptedCount))),
  scrap:sum(rows.map(row=>managerSourceQuantity(row.scrapCount))),
 };
}

export function injectionMachineOptions(rows,definitions){
 const configured=new Map(definitions.map(row=>[row.code,{id:row.code,name:row.name}]));
 const nameCounts=new Map();
 for(const row of configured.values())nameCounts.set(row.name,(nameCounts.get(row.name)||0)+1);
 const aliases=new Map([...configured.values()].filter(row=>row.name!==row.id&&!configured.has(row.name)&&nameCounts.get(row.name)===1).map(row=>[row.name,row.id]));
 const historic=[...new Set(rows.map(row=>row.machineCode).filter(code=>code&&!configured.has(code)&&!aliases.has(code)))].sort((a,b)=>a.localeCompare(b,'fa',{numeric:true}));
 return {options:[...configured.values(),...historic.map(id=>({id,name:id}))],aliases};
}

function groupInjection(rows,keyFor,nameFor){
 const groups=new Map();
 for(const row of rows){
  const key=keyFor(row);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(row);
 }
 return [...groups.entries()].map(([id,group])=>({id,name:nameFor(id),...injectionCounts(group)}))
  .sort((a,b)=>a.name.localeCompare(b.name,'fa',{numeric:true}));
}

export function injectionDashboard(records,range,machine,definitions=[]){
 const rows=records.filter(row=>row.formType==='injection'&&row.result!=='cancelled'&&inReportRange(row.workDate,range.from,range.to));
 const {options:machines,aliases}=injectionMachineOptions(rows,definitions);
 const canonicalCode=row=>aliases.get(row.machineCode)||row.machineCode;
 const filtered=machine?rows.filter(row=>canonicalCode(row)===machine):rows;
 const names=new Map(machines.map(row=>[row.id,row.name]));
 const groups=machine
  ?groupInjection(filtered,row=>reportDate(row.workDate),date=>date)
  :groupInjection(filtered,canonicalCode,code=>names.get(code)||code||'دستگاه نامشخص');
 const parts=groupInjection(filtered,row=>row.productName||'',name=>name||'قطعهٔ نامشخص');
 const machineAlias=[...aliases.entries()].find(([,id])=>id===machine)?.[0]||'';
 return {...injectionCounts(filtered),machines,machineAlias,groups,parts};
}

export function finishedStock(warehouses,items){
 const warehouseIds=warehouses.filter(row=>row.warehouseType==='finished'&&Number(row.isActive)===1).map(row=>row.id);
 const ids=new Set(warehouseIds),groups=new Map();
 for(const row of items){
  if(!ids.has(row.warehouseId))continue;
  const id=JSON.stringify([row.warehouseId,row.catalogItemId||row.id,row.unit]);
  const group=groups.get(id)||{id,name:row.itemName,unit:row.unit,warehouseId:row.warehouseId,quantities:[]};
  group.quantities.push(row.currentQty);
  groups.set(id,group);
 }
 const rows=[...groups.values()].map(({quantities,...row})=>{
  let quantity=null;
  try{quantity=exactQuantitySum(quantities);}catch{ /* An invalid source balance is unknown. */ }
  return {...row,quantity};
 }).sort((a,b)=>a.name.localeCompare(b.name,'fa'));
 return {warehouseIds,rows};
}

export const dashboardPurchaseStatuses=['pending','under_review','approved','purchasing','awaiting_confirmation','purchased','partially_received'];
const unreceivedStatuses=new Set(dashboardPurchaseStatuses);
const purchasedStatuses=new Set(['purchased','partially_received']);
export function unreceivedPurchases(requests){
 return requests.filter(row=>unreceivedStatuses.has(row.status)).map(row=>{
  let originals=[];
  try{originals=purchaseReceiptOriginalLines(row.items);}catch{ /* Legacy missing originals stay visible. */ }
  const received=Array.isArray(row.receiptState?.lines)?new Map(row.receiptState.lines.map(line=>[line.lineId,line])):new Map();
  const purchased=purchasedStatuses.has(row.status);
  const lines=originals.flatMap(item=>{
   const remaining=purchased?(received.get(item.lineId)?.remainingQuantityText??null):String(item.quantity);
   return remaining!==null&&compareExactQuantity(remaining,0)===0?[]:[{id:item.lineId,name:item.itemName,unit:item.unit,remaining}];
  });
  return {id:row.id,requestNo:row.requestNo,subject:row.subject,status:row.status,purchased,lines};
 });
}

export function monthlyDashboard(plans){
 const groups=new Map();
 for(const plan of plans){
  const id=plan.productId?'product:'+plan.productId:'plan:'+plan.id;
  const group=groups.get(id)||{name:plan.productName,rows:[]};
  group.rows.push(plan);
  groups.set(id,group);
 }
 return [...groups.entries()].map(([id,group])=>{
  const target=sum(group.rows.map(row=>row.target));
  const produced=sum(group.rows.map(row=>row.producedInPeriod));
  return {id,name:group.name,target,produced,remaining:target===null||produced===null?null:Math.max(0,target-produced)};
 });
}

export async function dashboardJson(fetcher,url,signal){
 const response=await fetcher(url,{cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});
 if(response.status===403)throw Error('دسترسی مشاهدهٔ این بخش فعال نیست.');
 if(!response.ok)throw Error('دریافت اطلاعات این بخش انجام نشد.');
 return response.json();
}

export async function dashboardWorkflow(fetcher,range,signal){
 const params=new URLSearchParams({dashboard:'1',pageSize:'200',...range});
 const records=[],seen=new Set();
 let injectionMachines=[];
 for(;;){
  const data=await dashboardJson(fetcher,'/api/workflow-records?'+params,signal);
  if(!Array.isArray(data.records))throw Error('پاسخ آمار تولید معتبر نیست.');
  if(!params.has('cursor')){
   if(!Array.isArray(data.injectionMachines)||data.injectionMachines.some(row=>!row||typeof row.code!=='string'||!row.code||typeof row.name!=='string'||!row.name))throw Error('پاسخ فهرست دستگاه‌ها معتبر نیست.');
   injectionMachines=data.injectionMachines;
  }
  records.push(...data.records);
  if(!data.nextCursor)return {records,injectionMachines};
  if(seen.has(data.nextCursor))throw Error('دریافت آمار تولید کامل نشد.');
  seen.add(data.nextCursor);
  params.set('cursor',data.nextCursor);
 }
}
