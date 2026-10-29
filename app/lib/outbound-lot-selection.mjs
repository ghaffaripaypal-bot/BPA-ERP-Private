// The browser receives already-authorized stock rows. Typed text selects one
// of those identities; it must never relabel a row or fall back to another lot.
export function resolveOutboundLot(items,selectedItem,typedLot){
 if(!selectedItem?.id)throw Error('ابتدا کالای موجودی را انتخاب کنید.');
 const lot=String(typedLot??'').trim();
 const candidates=items.filter(item=>item.warehouseId===selectedItem.warehouseId
  && (selectedItem.catalogItemId?item.catalogItemId===selectedItem.catalogItemId:item.id===selectedItem.id)
  && item.unit===selectedItem.unit
  && String(item.lotNumber??'').trim()===lot && Number(item.currentQty)>0);
 if(!candidates.length)throw Error('این Lot برای کالای انتخاب‌شده در انبار موجودی قابل خروج ندارد.');
 const exact=candidates.find(item=>item.id===selectedItem.id);
 if(exact)return exact;
 if(candidates.length!==1)throw Error('بیش از یک ردیف موجودی با این Lot وجود دارد؛ ردیف دقیق را از فهرست انتخاب کنید.');
 return candidates[0];
}
