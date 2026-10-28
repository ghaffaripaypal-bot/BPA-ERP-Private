import {compareExactQuantity,exactQuantitySum} from './purchase-receipts.mjs';
export const purchaseCustodyTables=['purchase_cleanroom_custody','purchase_cleanroom_handoffs','purchase_cleanroom_counts'];
export const purchaseCustodyGroup=['purchase_requests','purchase_request_sources','purchase_shortage_claims','purchase_receipts','purchase_receipt_lines',...purchaseCustodyTables,'warehouse_transfers','inventory_items','inventory_movements','stock_reservations'];
function validateCustody(data,invalid){
 const fail=()=>invalid('دفتر تحویل خرید کلین‌روم، شمارش‌ها و گردش‌های همان پشتیبان یکسان نیستند.');
 const custody=data.purchase_cleanroom_custody||[],handoffs=data.purchase_cleanroom_handoffs||[],counts=data.purchase_cleanroom_counts||[];
 const lines=new Map((data.purchase_receipt_lines||[]).map(r=>[r.id,r])),items=new Map((data.inventory_items||[]).map(r=>[r.id,r])),movements=new Map((data.inventory_movements||[]).map(r=>[r.id,r])),transfers=new Map((data.warehouse_transfers||[]).map(r=>[r.id,r]));
 const custodyIds=new Set(),transferIds=new Set(),countIds=new Set(),movementIds=new Set();
 for(const link of custody){const line=lines.get(link.receipt_line_id);if(!line||custodyIds.has(link.receipt_line_id)||!link.source_warehouse_id||link.source_warehouse_id===link.target_warehouse_id||line.warehouse_id!==link.target_warehouse_id)fail();custodyIds.add(link.receipt_line_id);
 const sent=handoffs.filter(h=>h.receipt_line_id===line.id).map(h=>transfers.get(h.transfer_id)?.quantity);if(sent.some(q=>typeof q!=='number'||!Number.isFinite(q)||q<=0)||compareExactQuantity(exactQuantitySum(sent),line.quantity_text)>0)fail();}
 for(const h of handoffs){const link=custody.find(c=>c.receipt_line_id===h.receipt_line_id),line=lines.get(h.receipt_line_id),t=transfers.get(h.transfer_id),m=movements.get(h.dispatch_movement_id);if(!link||!line||!t||!m||transferIds.has(h.transfer_id)||movementIds.has(h.dispatch_movement_id))fail();transferIds.add(h.transfer_id);movementIds.add(h.dispatch_movement_id);
 if(t.source_warehouse_id!==link.source_warehouse_id||t.target_warehouse_id!==link.target_warehouse_id||t.item_id!==line.inventory_item_id||t.item_name!==line.item_name||t.unit!==line.unit||t.lot_number!==line.lot_number||t.supplier!==line.supplier_name||t.dispatched_by_user_id!=='usr-ghavamzadeh'||!t.dispatched_at||!t.dispatched_by_name)fail();
 if(m.movement_type!=='out'||m.item_id!==line.inventory_item_id||m.warehouse_id!==link.source_warehouse_id||m.quantity!==t.quantity||m.unit!==line.unit||m.lot_number!==line.lot_number||m.supplier!==line.supplier_name||m.reference_no!==t.transfer_no||m.created_by_user_id!=='usr-ghavamzadeh'||m.movement_date!==t.dispatched_at)fail();
 const rows=counts.filter(c=>c.transfer_id===h.transfer_id),received=exactQuantitySum(rows.map(c=>c.quantity_text)),comparison=compareExactQuantity(received,t.quantity);if(comparison>0)fail();const complete=comparison===0;
 if(t.status!==(complete?'received':'dispatched')||complete&&(t.received_by_user_id!=='usr-vahedi'||!t.received_by_name||!t.received_at)||!complete&&(t.received_by_user_id||t.received_at)||rows.filter(c=>c.completes_handoff===1).length!==(complete?1:0))fail();
 let running='0';for(const c of rows){running=exactQuantitySum([running,c.quantity_text]);if(c.completes_handoff!==Number(compareExactQuantity(running,t.quantity)===0)||compareExactQuantity(running,t.quantity)<0&&!c.reason)fail();}
 }
 const heldItems=new Set(custody.map(c=>lines.get(c.receipt_line_id)?.inventory_item_id));
 const holds=(data.stock_reservations||[]).filter(r=>r.source_type==='purchase_cleanroom');
 for(const itemId of heldItems){const source=items.get(itemId),originals=custody.map(c=>lines.get(c.receipt_line_id)).filter(l=>l.inventory_item_id===itemId),sent=handoffs.filter(h=>originals.some(l=>l.id===h.receipt_line_id)).map(h=>transfers.get(h.transfer_id)?.quantity),expected=exactQuantitySum([...originals.map(l=>l.quantity_text),...sent.map(q=>'-'+String(q))]),matches=holds.filter(h=>h.source_line_id===itemId);
  if(!source||matches.length!==1||compareExactQuantity(expected,0)<0)fail();const hold=matches[0];if(hold.source_id!==itemId||hold.warehouse_id!==source.warehouse_id||(hold.catalog_item_id||'')!==(source.catalog_item_id||'')||hold.fulfilled_qty!==0||compareExactQuantity(hold.quantity,expected)!==0||hold.status!==(compareExactQuantity(expected,0)>0?'active':'fulfilled')||compareExactQuantity(source.current_qty,expected)<0)fail();
 }
 if(holds.some(h=>!heldItems.has(h.source_line_id)))fail();
 for(const c of counts){const h=handoffs.find(h=>h.transfer_id===c.transfer_id),link=h&&custody.find(l=>l.receipt_line_id===h.receipt_line_id),line=h&&lines.get(h.receipt_line_id),m=movements.get(c.movement_id),i=items.get(c.inventory_item_id),source=line&&items.get(line.inventory_item_id),t=transfers.get(c.transfer_id);
 if(!h||!link||!line||!m||!i||!source||!t||countIds.has(c.id)||movementIds.has(c.movement_id)||c.counted_by_user_id!=='usr-vahedi'||!c.counted_by_name||!c.counted_at||!c.movement_date||typeof c.quantity!=='number'||!Number.isFinite(c.quantity)||c.quantity<=0||compareExactQuantity(c.quantity,c.quantity_text)!==0||![0,1].includes(c.completes_handoff))fail();countIds.add(c.id);movementIds.add(c.movement_id);
 if(m.movement_type!=='in'||m.warehouse_id!==link.target_warehouse_id||m.item_id!==i.id||m.quantity!==c.quantity||m.unit!==line.unit||m.lot_number!==line.lot_number||m.supplier!==line.supplier_name||m.item_name!==line.item_name||m.reference_no!==t.transfer_no||m.created_by_user_id!==c.counted_by_user_id||m.movement_date!==c.movement_date||i.warehouse_id!==link.target_warehouse_id||i.unit!==line.unit||i.lot_number!==line.lot_number||i.supplier!==line.supplier_name||(i.catalog_item_id||'')!==(source.catalog_item_id||''))fail();
 }
}

export function validatePurchaseCustodySnapshot(data,invalid){try{return validateCustody(data,invalid);}catch{invalid('دفتر تحویل خرید کلین‌روم، شمارش‌ها و گردش‌های همان پشتیبان یکسان نیستند.');}}
