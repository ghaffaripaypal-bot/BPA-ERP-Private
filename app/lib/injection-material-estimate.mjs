const toKg=(value,unit)=>{
 if(!Number.isFinite(Number(value))||Number(value)<0)return null;
 const u=String(unit||'').trim().replace(/[\s‌]/g,'').toLowerCase();
 if(['kg','kilogram','kilograms','کیلو','کیلوگرم'].includes(u))return Number(value);
 if(['g','gr','gram','grams','گرم'].includes(u))return Number(value)/1000;
 return null;
};
const round=value=>Math.round(value*1e9)/1e9;
// This is an estimate from observed production, never a recipe or a stock write.
export function estimateInjectionMaterials({demands,evidence,stocks,used=new Map(),competitorsUncertain=false}){
 const partial=demands.map(d=>{
  const records=evidence.filter(e=>e.partId===d.partId);
  const valid=records.length>0&&records.every(e=>e.materialId&&e.sourceId&&/^\d{4}\/\d{2}\/\d{2}$/.test(String(e.date||''))&&e.hasAdditives===false&&Number.isFinite(e.gramsPerPiece)&&e.gramsPerPiece>0&&Number.isFinite(Number(d.shortage))&&Number(d.shortage)>0&&!d.stockUncertain);
  const pairs=new Set(records.map(e=>JSON.stringify([e.materialId,e.gramsPerPiece])));
  if(!valid||pairs.size!==1)return {...d,status:'unknown',requiredKg:null,shortageKg:null,reason:'وزن یا اتصال یکتای ماده و قطعه معتبر نیست یا سوابق تعارض دارند.'};
  const last=[...records].sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(b.sourceId).localeCompare(String(a.sourceId)))[0];
  return {...d,status:'estimate',materialId:last.materialId,materialName:last.materialName,requiredKg:round(Number(d.shortage)*last.gramsPerPiece/1000),shortageKg:null,sourceId:last.sourceId,date:last.date};
 });
 const hasUnknown=competitorsUncertain||partial.some(r=>r.status==='unknown');
 const pools=new Map();
 for(const row of partial.filter(r=>r.status==='estimate')){
  if(pools.has(row.materialId))continue;
  const matching=stocks.filter(s=>s.materialId===row.materialId);let quantity=0,uncertain=false;
  for(const stock of matching){const amount=toKg(stock.available,stock.unit),consumed=toKg(used.get(stock.id)||0,stock.unit);if(stock.uncertain||amount===null||consumed===null||consumed>amount+1e-9){uncertain=true;continue;}quantity+=amount-consumed;}
  pools.set(row.materialId,{quantity:round(quantity),uncertain});
 }
 for(const row of partial.filter(r=>r.status==='estimate')){
  const pool=pools.get(row.materialId);
  if(hasUnknown||pool.uncertain){row.reason='موجودی یا نیاز رقیب نامشخص است؛ کسری ماده قطعی نیست.';continue;}
  const assigned=Math.min(row.requiredKg,pool.quantity);pool.quantity=round(pool.quantity-assigned);row.shortageKg=round(row.requiredKg-assigned);
 }
 return partial;
}

export async function readInjectionMaterialEstimates(db,projection,eligibility,reservationStock){
 const demands=projection.orders.flatMap(order=>order.lines.filter(line=>eligibility.get(line.catalogItemId)?.status==='eligible'&&line.shortage>0)
  .map(line=>({orderId:order.id,orderCode:order.orderCode,partId:line.catalogItemId,partName:line.itemName,shortage:line.shortage,stockUncertain:Boolean(line.stockUncertain||order.unresolvedPreproduction)})));
 if(!demands.length)return [];
 const rows=(await db.prepare(`SELECT w.id sourceId,w.work_date date,w.mold_code moldCode,w.material_name workflowMaterial,w.color_name workflowColor,
  o.catalog_item_id partId,r.material_name requestMaterial,r.color_type colorType,r.color_name colorName,r.color_code colorCode,r.color_percent colorPercent,r.color_weight_kg colorKg,r.softener_weight_grams softenerGrams,
  r.delivered_color_grams deliveredColorGrams,r.delivered_color_item_id deliveredColorItemId,r.delivered_color_name deliveredColorName,r.delivered_color_lot deliveredColorLot,
  i.catalog_item_id materialId,i.item_name materialName,i.unit,c.is_active materialActive,d.details_json details
  FROM workflow_records w JOIN injection_output_receipts o ON o.workflow_record_id=w.id
  LEFT JOIN injection_material_requests r ON r.id=w.injection_material_request_id
  LEFT JOIN inventory_items i ON i.id=r.material_item_id
  LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id
  LEFT JOIN record_operation_details d ON d.record_id=w.id AND d.record_type='production'
  WHERE w.form_type='injection' AND w.result<>'cancelled'`).all()).results;
 const evidence=rows.map(row=>{
  let gramsPerPiece,detailsColor;try{const injection=JSON.parse(row.details||'{}')?.injection,basis=injection?.consumption;detailsColor=injection?.colorName;if(basis?.version===1)gramsPerPiece=Number(basis.pieceWeightGrams);}catch{}
  const compatible=eligibility.get(row.partId)?.molds?.some(m=>m.code===row.moldCode);
  const sameMaterial=row.workflowMaterial&&row.workflowMaterial===row.requestMaterial&&row.requestMaterial===row.materialName;
  const zero=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))&&Number(value)===0;
  const hasAdditives=!(row.workflowColor===''&&detailsColor===''&&row.colorType===''&&row.colorName===''&&row.colorCode===''&&zero(row.colorPercent)&&zero(row.colorKg)&&zero(row.softenerGrams)&&zero(row.deliveredColorGrams)&&row.deliveredColorItemId===''&&row.deliveredColorName===''&&row.deliveredColorLot==='');
  return {...row,gramsPerPiece,hasAdditives:hasAdditives||!compatible||!sameMaterial||row.materialActive!==1||toKg(1,row.unit)===null};
 });
 const raw=await reservationStock(db,{stockScope:'all-active'}),used=new Map();
 for(const order of projection.orders)for(const allocation of order.allocations||[]){const own=Number(order.ownReservedByItemId?.get(allocation.itemId)||0);used.set(allocation.itemId,(used.get(allocation.itemId)||0)+Math.max(0,Number(allocation.quantity)-own));}
 const stocks=raw.filter(s=>!s.flow_kind||s.flow_kind==='raw').map(s=>({id:s.id,materialId:s.catalog_item_id,unit:s.unit,available:s.available,uncertain:Number(s.current_qty)<0}));
 for(const e of evidence)if(raw.some(s=>!s.catalog_item_id&&s.item_name===e.materialName&&Number(s.current_qty)!==0))stocks.push({id:'unidentified:'+e.materialId,materialId:e.materialId,unit:'',available:0,uncertain:true});
 return estimateInjectionMaterials({demands,evidence,stocks,used,competitorsUncertain:!projection.complete});
}
