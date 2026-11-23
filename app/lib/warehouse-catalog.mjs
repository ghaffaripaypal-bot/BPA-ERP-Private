/** A warehouse view must never reuse a cross-warehouse aggregate as its balance. */
export function warehouseCatalog(catalog,items,warehouseId,{includeNew=false}={}){
 if(warehouseId==='all')return catalog.map(row=>({...row}));
 const stock=items.filter(row=>row.warehouseId===warehouseId),nameCounts=new Map(),byId=new Map(),legacyByName=new Map();
 for(const item of stock){const map=item.catalogItemId?byId:legacyByName,key=item.catalogItemId||item.itemName;const rows=map.get(key)||[];rows.push(item);map.set(key,rows);}
 for(const row of catalog)nameCounts.set(row.name,(nameCounts.get(row.name)||0)+1);
 return catalog.flatMap(row=>{
  const related=[...(byId.get(row.id)||[]),...(nameCounts.get(row.name)===1?(legacyByName.get(row.name)||[]).filter(item=>item.unit===row.baseUnit):[])];
  if(!related.length&&!includeNew&&!row.assignedWarehouseIds?.includes(warehouseId))return [];
  const onHandQty=related.reduce((sum,item)=>sum+Number(item.currentQty||0),0);
  const reservedQty=Number(row.warehouseBalances?.find(balance=>balance.warehouseId===warehouseId)?.reservedQty||0);
  return [{...row,onHandQty,reservedQty,availableQty:Math.max(0,onHandQty-reservedQty)}];
 });
}

/** Display-only rows for warehouse assignments awaiting their first physical receipt. */
export function unreceivedWarehouseItems(catalog, items) {
 const physical = new Set(), legacy = new Set(), nameCounts = new Map();
 for (const item of items) {
  if (item.catalogItemId) physical.add(JSON.stringify([item.warehouseId,item.catalogItemId]));
  else legacy.add(JSON.stringify([item.warehouseId,item.itemName,item.unit]));
 }
 for (const row of catalog) nameCounts.set(row.name,(nameCounts.get(row.name)||0)+1);
 return catalog.flatMap(row => (row.assignedWarehouseIds || []).flatMap(warehouseId => {
  if (physical.has(JSON.stringify([warehouseId,row.id])) ||
      (nameCounts.get(row.name)===1 && legacy.has(JSON.stringify([warehouseId,row.name,row.baseUnit])))) return [];
  return [{id:'',warehouseId,catalogItemId:row.id,itemName:row.name,unit:row.baseUnit,
   barcode:row.barcode || '',itemCategory:row.category || '',supplier:'',lotNumber:'',lastMovementAt:'',
   currentQty:0,minQty:0,reorderQty:0}];
 }));
}
