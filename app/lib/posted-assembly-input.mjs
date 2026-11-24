import {decodeModuleDetails,normalizeModuleText} from './module-context.mjs';
import {ProductionRevisionError} from './production-revision-error.mjs';

// The persisted pin names the catalog identity. Original debit notes identify
// its physical lots across create and quantity-correction movements.
export async function postedAssemblyInputReversalFence(db,record,approval,policy){
 const reject=()=>{throw new ProductionRevisionError(policy.conflictMessage,409);};
 if(!approval||typeof approval.catalogId!=='string'||!approval.catalogId||
   typeof approval.warehouseId!=='string'||!approval.warehouseId||
   (policy.catalogId&&approval.catalogId!==policy.catalogId)||
   String(approval.code).toUpperCase()!==policy.code||approval.unit!==policy.unit)reject();

 const catalogCheck='SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND base_unit=?';
 const identity=[approval.catalogId,approval.code,approval.unit];
 if(!await db.prepare(catalogCheck).bind(...identity).first())reject();

 const {results:movements}=await db.prepare(`SELECT m.id,m.item_id,m.quantity,m.warehouse_id,m.unit,m.lot_number,m.notes,
  i.catalog_item_id AS currentCatalogId,i.warehouse_id AS currentWarehouseId,i.unit AS currentUnit,i.lot_number AS currentLot
  FROM inventory_movements m LEFT JOIN inventory_items i ON i.id=m.item_id
  WHERE m.reference_no=? AND m.movement_type='production_consume'`).bind(record.id).all();
 const inputs=new Map();
 for(const movement of movements){
  const input=inputs.get(movement.item_id)||{quantity:0,debits:[]};
  input.quantity+=movement.quantity;
  if(movement.quantity<0&&movement.notes?.includes(policy.source))input.debits.push(movement);
  inputs.set(movement.item_id,input);
 }
 let returnedQuantity=0;
 const lots=[];
 for(const [itemId,{quantity,debits}] of inputs){
  if(!debits.length||quantity===0)continue;
  if(!Number.isSafeInteger(quantity)||quantity>0||debits.some(m=>
   m.currentCatalogId!==approval.catalogId||m.currentWarehouseId!==approval.warehouseId||m.currentUnit!==approval.unit||
   m.warehouse_id!==approval.warehouseId||m.unit!==approval.unit||m.lot_number!==m.currentLot))reject();
  returnedQuantity-=quantity;
  lots.push([itemId,debits[0].currentLot]);
 }
 const waste=decodeModuleDetails(record.scrap_details).waste
   .filter(row=>normalizeModuleText(row.part)===policy.componentName).reduce((sum,row)=>sum+row.count,0);
 const expectedQuantity=record.total_count*policy.quantity+waste;
 if(!Number.isSafeInteger(expectedQuantity)||expectedQuantity<=0||returnedQuantity!==expectedQuantity)reject();

 const snapshot=movements.map(m=>[m.id,m.item_id,m.quantity,m.warehouse_id,m.unit,m.lot_number,m.notes]);
 return db.prepare(`SELECT CASE WHEN EXISTS(${catalogCheck})
  AND (SELECT COUNT(*) FROM inventory_movements WHERE reference_no=? AND movement_type='production_consume')=?
  AND NOT EXISTS(SELECT 1 FROM json_each(?) saved WHERE NOT EXISTS(
   SELECT 1 FROM inventory_movements m WHERE m.id=json_extract(saved.value,'$[0]') AND m.reference_no=?
    AND m.movement_type='production_consume' AND m.item_id=json_extract(saved.value,'$[1]') AND m.quantity=json_extract(saved.value,'$[2]')
    AND m.warehouse_id=json_extract(saved.value,'$[3]') AND m.unit=json_extract(saved.value,'$[4]')
    AND m.lot_number=json_extract(saved.value,'$[5]') AND m.notes IS json_extract(saved.value,'$[6]')))
  AND NOT EXISTS(SELECT 1 FROM json_each(?) lot WHERE NOT EXISTS(SELECT 1 FROM inventory_items i
   WHERE i.id=json_extract(lot.value,'$[0]') AND i.lot_number=json_extract(lot.value,'$[1]')
    AND i.catalog_item_id=? AND i.warehouse_id=? AND i.unit=?))
  THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END`)
  .bind(...identity,record.id,movements.length,JSON.stringify(snapshot),record.id,JSON.stringify(lots),
    approval.catalogId,approval.warehouseId,approval.unit);
}
