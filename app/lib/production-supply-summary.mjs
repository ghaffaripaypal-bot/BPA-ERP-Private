export function summarizeSupply(orders){
 const grouped=new Map(),issues=[];
 for(const order of orders){for(const issue of order.issues||[])issues.push({...issue,orderId:order.id,orderCode:order.orderCode});
  for(const line of order.lines||[]){const key=line.catalogItemId+'|'+line.unit;
   const row=grouped.get(key)||{itemName:line.itemName,itemCode:line.itemCode,catalogItemId:line.catalogItemId,catalogItemIds:[line.catalogItemId],itemCodes:[line.itemCode],unit:line.unit,required:0,moduleOffset:0,rawRequired:0,allocated:0,shortage:0,stock:0,reserved:0,plans:[],products:[],orderIds:[]};
   for(const k of ['required','moduleOffset','rawRequired','allocated','shortage'])row[k]+=Number(line[k]||0);
   row.stock=Math.max(row.stock,Number(line.stock||0));row.reserved=Math.max(row.reserved,Number(line.reserved||0));
   if(!row.plans.includes(order.orderCode))row.plans.push(order.orderCode);if(!row.products.includes(order.productName))row.products.push(order.productName);if(!row.orderIds.includes(order.id))row.orderIds.push(order.id);grouped.set(key,row);
  }
 }return Object.assign([...grouped.values()],{issues});
}
