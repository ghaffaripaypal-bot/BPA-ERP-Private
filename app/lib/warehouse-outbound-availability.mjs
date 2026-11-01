/**
 * Display-only projection of the EXISTING generic outbound pool contract.
 * Inputs are complete, authorized raw DB snapshots (snake_case), never filtered UI
 * rows or catalog aggregates. Callers must attest completeness explicitly.
 * Unknown is not permission denial: preserve legacy physical/API/QC controls.
 */
export function warehouseOutboundAvailability({itemId,inventoryItems,reservations,catalog,allocations,complete}={}) {
 const unknown=reason=>({status:'unknown',reason,physicalQty:null,pooledOnHandQty:null,pooledReservedQty:null,pooledAvailableQty:null,maxOutboundQty:null});
 const text=v=>typeof v==='string'&&v.trim().length>0;
 const quantity=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
 if(complete!==true||![inventoryItems,reservations,catalog,allocations].every(Array.isArray))return unknown('تصویر کامل موجودی و رزرو همان انبار در دسترس نیست.');
 const selected=inventoryItems.filter(r=>r.id===itemId);
 if(selected.length!==1||!text(itemId))return unknown('هویت ردیف موجودی یکتا نیست.');
 const item=selected[0];
 if(!text(item.warehouse_id)||!text(item.item_name))return unknown('هویت انبار یا نام دقیق کالا روشن نیست.');
 // Exact equality deliberately mirrors SQLite warehouse_id + item_name; no
 // normalization, catalog grouping, lot allocation, or display-filter scope.
 const pool=inventoryItems.filter(r=>r.warehouse_id===item.warehouse_id&&r.item_name===item.item_name);
 const holds=reservations.filter(r=>r.warehouse_id===item.warehouse_id&&r.item_name===item.item_name&&r.status==='active');
 if(new Set(pool.map(r=>r.id)).size!==pool.length||pool.some(r=>!text(r.id)))return unknown('هویت ردیف‌های استخر موجودی مبهم است.');
 if(!text(item.unit)||pool.some(r=>r.unit!==item.unit||!text(r.unit)))return unknown('واحد استخر موجودی خالی یا چندگانه است.');
 const resolved=r=>{
  const matches=r.catalog_item_id?catalog.filter(c=>c.id===r.catalog_item_id):catalog.filter(c=>c.name===r.item_name);
  return matches.length===1&&matches[0].base_unit===item.unit&&text(matches[0].base_unit);
 };
 if(pool.some(r=>!resolved(r)))return unknown('هویت یا واحد مرجع کاتالوگ موجودی قابل حل نیست.');
 if(pool.some(r=>!quantity(r.current_qty))||holds.some(r=>!quantity(r.quantity)||!quantity(r.fulfilled_qty)))return unknown('مقدار موجودی یا رزرو معتبر نیست.');
 if(new Set(holds.map(r=>r.id)).size!==holds.length||holds.some(r=>!text(r.id)))return unknown('هویت رزروهای فعال مبهم است.');
 for(const r of holds){
  if(!resolved(r))return unknown('هویت یا واحد مرجع رزرو قابل حل نیست.');
  for(const a of allocations.filter(a=>a.reservation_id===r.id)){
   const target=pool.filter(s=>s.id===a.item_id);
   if(target.length!==1||a.unit!==item.unit||!text(a.unit))return unknown('هویت یا واحد تخصیص رزرو با استخر موجودی سازگار نیست.');
  }
 }
 const onHand=pool.reduce((n,r)=>n+r.current_qty,0),reserved=holds.reduce((n,r)=>n+Math.max(r.quantity-r.fulfilled_qty,0),0);
 if(!Number.isFinite(onHand)||!Number.isFinite(reserved))return unknown('جمع موجودی یا رزرو از محدوده عدد معتبر خارج است.');
 const available=Math.max(0,onHand-reserved);
 return {status:'known',reason:'',physicalQty:item.current_qty,pooledOnHandQty:onHand,pooledReservedQty:reserved,pooledAvailableQty:available,maxOutboundQty:Math.min(item.current_qty,available)};
}
