import {positiveQuantityDifference} from './purchase-receipts.mjs';
import {warehouseGuardSql} from './warehouse-diagnostics.mjs';

// A reservation without a physical link consumes the oldest free balance only
// after all exact lot allocations (including purchase custody) are protected.
export async function readCleanroomStock(db,warehouseId,delivery=false) {
 const revision=await db.prepare("SELECT revision FROM production_supply_revision WHERE id=1").first();
 const rows=(await db.prepare(`SELECT i.id,i.warehouse_id warehouseId,i.catalog_item_id catalogItemId,
   i.item_name itemName,i.unit,i.lot_number lotNumber,i.current_qty currentQty,c.code catalogCode,
   c.is_active=1 AND c.base_unit=i.unit AND trim(c.code)<>'' AS identified
   FROM inventory_items i LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id
   WHERE i.warehouse_id=? AND i.current_qty>=0 ORDER BY i.created_at,i.id`).bind(warehouseId).all()).results;
 /** @type {Array<{kind:string,requestId:string,lineId:string,catalogItemId:string,itemName:string,quantity:number,fulfilled:number,itemId:string|null,unit:string|null}>} */
 const holds=(await db.prepare(`SELECT r.source_type kind,r.source_id requestId,r.source_line_id lineId,
   r.catalog_item_id catalogItemId,r.item_name itemName,r.quantity,r.fulfilled_qty fulfilled,
   a.item_id itemId,a.unit FROM stock_reservations r LEFT JOIN production_stock_allocations a ON a.reservation_id=r.id
   WHERE r.warehouse_id=? AND r.status='active' ORDER BY r.id`).bind(warehouseId).all()).results;
 const items=new Map(rows.map(row=>[row.id,{...row,availableQty:row.currentQty}]));
 const subtract=(row,n)=>{
  const left=positiveQuantityDifference(n,row.availableQty);
  row.availableQty=Number(positiveQuantityDifference(row.availableQty,n));
  return left;
 };
 const pending=[];
 for(const hold of holds){
  const n=positiveQuantityDifference(hold.quantity,hold.fulfilled);
  const target=hold.kind==='purchase_cleanroom'?hold.lineId:hold.itemId;
  if(!target){pending.push({hold,n});continue;}
  const row=items.get(target);
  if(!row||row.catalogItemId!==hold.catalogItemId||(hold.unit&&hold.unit!==row.unit)){
   if(row)row.availableQty=0;
   for(const other of items.values())if(other.catalogItemId===hold.catalogItemId)other.availableQty=0;
   continue;
  }
  const left=subtract(row,n);
  if(Number(left)>0)pending.push({hold,n:left});
 }
 for(const {hold,n} of pending){
  let left=n;
  for(const row of items.values()){
   if(hold.catalogItemId?hold.catalogItemId!==row.catalogItemId:hold.itemName!==row.itemName)continue;
   left=subtract(row,left);
   if(Number(left)===0)break;
  }
 }
 return {items,holds,guard:db.prepare(`SELECT CASE WHEN (SELECT revision FROM production_supply_revision WHERE id=1)=?
   THEN 1 ELSE ${delivery?warehouseGuardSql('delivery-line-or-stock'):"json('STOCK_TRANSACTION_CONFLICT')"} END`).bind(revision?.revision??-1)};
}

export function allocateCleanroomCount(items,stock,needed) {
 const allocations=[];
 for(const row of items.values()){
  if(!row.identified||row.catalogItemId!==stock.catalogItemId||row.unit!==stock.unit||
     row.warehouseId!==stock.warehouseId)continue;
  const quantity=Math.min(needed,Math.floor(row.availableQty));
  if(quantity>0)allocations.push({row,quantity});
  needed-=quantity;
  if(!needed)return allocations;
 }
 return [];
}

// One request line per physical source keeps CRASM-<line> and the existing
// return path unambiguous. No movement is made until the keeper delivers.
export function countedLineStatements(db,requestId,row,quantity,date,user){
 const lineId='CRL-COUNT-'+crypto.randomUUID(),holdId='RSV-'+crypto.randomUUID();
 return [
  db.prepare(`INSERT INTO cleanroom_material_request_lines (id,request_id,bom_line_id,section,item_name,item_code,
    unit,per_product_qty,requested_qty,inventory_item_id,lot_number) VALUES(?,?,?,'موجودی کلین‌روم',?,?,?,0,?,?,?)`)
   .bind(lineId,requestId,row.id,row.itemName,row.catalogCode,row.unit,quantity,row.id,row.lotNumber),
  db.prepare(`INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,
    quantity,needed_date,created_by_user_id,created_by_name) VALUES(?,?,?,?,'cleanroom_request',?,?,?,?,?,?)`)
   .bind(holdId,row.warehouseId,row.catalogItemId,row.itemName,requestId,lineId,quantity,date,user.id,user.displayName),
  db.prepare(`INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,unit) VALUES(?,?,'','raw',?)`)
   .bind(holdId,row.id,row.unit)
 ];
}
