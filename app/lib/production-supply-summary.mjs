import {purchaseShortageOrderQuantity} from './purchase-shortage-presentation.mjs';
export function maskUncertainSupply(line,uncertain=false){
 if(!uncertain&&!line.stockUncertain)return line;
 return {...line,stockUncertain:true,moduleOffset:null,rawRequired:null,allocated:null,poolAfter:null,shortage:null,stock:null,reserved:null,
  physicalStockCeiling:null,preproductionCeiling:null,purchaseUncoveredQuantity:null,purchaseGlobalUncoveredQuantity:null,
  expectedShortage:null,orderCoverage:null,workOrderIds:null,orderReferences:null,purchaseEligible:false,
  purchaseReason:'مبنای محاسبه نامشخص است؛ ابتدا موجودی یا پیش‌تولید بررسی شود.'};
}
export function summarizeSupply(orders){
 const grouped=new Map(),issues=[];
 for(const order of orders){for(const issue of order.issues||[])issues.push({...issue,orderId:order.id,orderCode:order.orderCode});
  for(const line of order.lines||[]){const key=line.catalogItemId+'|'+line.unit;
   const row=grouped.get(key)||{itemName:line.itemName,itemCode:line.itemCode,catalogItemId:line.catalogItemId,catalogItemIds:[line.catalogItemId],itemCodes:[line.itemCode],unit:line.unit,required:0,moduleOffset:0,rawRequired:0,allocated:0,shortage:0,stock:0,reserved:0,plans:[],products:[],orderIds:[],purchaseUncoveredQuantity:0,purchaseCoverageLegacyBlocked:false,orderCoverage:[],purchaseEligible:true,purchaseReason:"",workOrderIds:[],orderReferences:[],openPurchases:[],expectedShortage:0,readRevision:order.readRevision};
   row.stockUncertain ||= Boolean(line.stockUncertain||order.unresolvedPreproduction);
   row.purchaseCoverageUncertain ||= Boolean(line.purchaseCoverageUncertain);
   if(Number.isFinite(line.purchaseGlobalUncoveredQuantity))row.purchaseGlobalUncoveredQuantity=Math.min(row.purchaseGlobalUncoveredQuantity??Infinity,line.purchaseGlobalUncoveredQuantity);
   if(Number(line.shortage)>0){
    row.purchaseEligible=row.purchaseEligible&&line.purchaseEligible===true;
    if(line.purchaseReason)row.purchaseReason=line.purchaseReason;
    row.purchaseUncoveredQuantity+=Number(line.purchaseUncoveredQuantity??line.shortage);row.purchaseCoverageLegacyBlocked=row.purchaseCoverageLegacyBlocked||Boolean(line.purchaseCoverageLegacyBlocked);row.orderCoverage.push({orderId:order.id,remainingQuantity:purchaseShortageOrderQuantity(Number(line.purchaseUncoveredQuantity??line.shortage),line.unit)});
    row.expectedShortage+=Number(line.shortage);if(!row.workOrderIds.includes(order.id)){row.workOrderIds.push(order.id);row.orderReferences.push({id:order.id,orderCode:order.orderCode});}
   }
    for(const claim of line.openPurchases||[])if(!row.openPurchases.some(c=>c.requestId===claim.requestId&&Boolean(c.blocked)===Boolean(claim.blocked)))row.openPurchases.push(claim);
   for(const k of ['required','moduleOffset','rawRequired','allocated','shortage'])row[k]+=Number(line[k]||0);
   row.stock=Math.max(row.stock,Number(line.stock||0));row.reserved=Math.max(row.reserved,Number(line.reserved||0));
   if(!row.plans.includes(order.orderCode))row.plans.push(order.orderCode);if(!row.products.includes(order.productName))row.products.push(order.productName);if(!row.orderIds.includes(order.id))row.orderIds.push(order.id);grouped.set(key,row);
  }
 }return Object.assign([...grouped.values()].map(row=>maskUncertainSupply({...row,expectedShortage:row.purchaseCoverageUncertain?null:row.expectedShortage,purchaseUncoveredQuantity:row.purchaseCoverageUncertain?null:purchaseShortageOrderQuantity(Math.min(row.purchaseUncoveredQuantity,row.purchaseGlobalUncoveredQuantity??Infinity),row.unit),purchaseGlobalUncoveredQuantity:row.purchaseCoverageUncertain?null:row.purchaseGlobalUncoveredQuantity,orderCoverage:row.purchaseCoverageUncertain?null:row.orderCoverage,purchaseEligible:row.purchaseEligible&&!row.stockUncertain&&!row.purchaseCoverageUncertain&&row.shortage>0,workOrderIds:row.purchaseCoverageUncertain?null:row.workOrderIds.sort(),orderReferences:row.purchaseCoverageUncertain?null:row.orderReferences.sort((a,b)=>a.id.localeCompare(b.id))})),{issues});
}


export const operationalSupplyWarehouseCodes=Object.freeze(['WH-CLEAN','WH-ASSEMBLY']);

// The caller provides only rows already authorized by the warehouse stock query.
export function outsideSupplyStock(items,orders){
 const key=(item)=>JSON.stringify([item.catalogItemId,item.unit]);
 const needed=new Set(orders.flatMap(order=>order.lines.map(key))),results=new Map();
 for(const item of items){
  if(operationalSupplyWarehouseCodes.includes(item.warehouseCode)||!Number.isFinite(item.currentQty)||!needed.has(key(item)))continue;
  const row=results.get(key(item))||{catalogItemId:item.catalogItemId,unit:item.unit,warehouses:new Map()};
  const warehouse=row.warehouses.get(item.warehouseCode)||{code:item.warehouseCode,name:item.warehouseName,quantity:0};
  warehouse.quantity+=item.currentQty;
  row.warehouses.set(item.warehouseCode,warehouse);
  results.set(key(item),row);
 }
 return [...results.values()].flatMap(row=>{
  const warehouses=[...row.warehouses.values()].filter(warehouse=>warehouse.quantity>0);
  return warehouses.length?[{...row,warehouses}]:[];
 });
}
