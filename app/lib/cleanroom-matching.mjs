const normalize = value => String(value || "").replace(/ي/g,"ی").replace(/ك/g,"ک").replace(/[۰-۹]/g, x=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(x))).replace(/\s+/g," ").trim();
export function cleanroomMatches(line, item) {
  if (normalize(line.unit) !== normalize(item.unit)) return false;
  const code=normalize(line.itemCode);
  return normalize(line.itemName) === normalize(item.itemName) || (code.length>1 && code!=="بدون کد" && code === normalize(item.catalogCode));
}
export function validDelivery(request, stock, draft) {
  let any=false;
  const totals=new Map();
  for(const line of request.lines) {
    const row=draft[line.id];
    if (!row || row.quantity === "") continue;
    const qty=Number(row.quantity);
    const item=stock.find(item=>item.id===(row.inventoryItemId || stock.find(item=>cleanroomMatches(line,item))?.id));
    if(!Number.isFinite(qty)||qty<=0||!item||!cleanroomMatches(line,item)||qty>Number(item.currentQty)) return false;
    if(Number(line.requestedQty)>0 && qty>Number(line.requestedQty)-Number(line.deliveredQty)) return false;
    if(Number(line.requestedQty)===0 && Number(line.deliveredQty)>0) return false;
    const total=(totals.get(item.id)||0)+qty;
    if(total>Number(item.currentQty)) return false;
    totals.set(item.id,total);
    any=true;
  }
  return any;
}
