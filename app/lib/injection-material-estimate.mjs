import {injectionRequestColor} from './injection-request-color.mjs';
import {traceableLot} from './factory-integrity.mjs';
import {findInjectionWorkbookReference} from './injection-mold-workbook-reference.mjs';
const toKg=(value,unit)=>{
 if(!Number.isFinite(Number(value))||Number(value)<0)return null;
 const u=String(unit||'').trim().replace(/[\s‌]/g,'').toLowerCase();
 if(['kg','kilogram','kilograms','کیلو','کیلوگرم'].includes(u))return Number(value);
 if(['g','gr','gram','grams','گرم'].includes(u))return Number(value)/1000;
 return null;
};
const round=value=>Math.round(value*1e9)/1e9;
// Schema stores requested mass and color mass in kilograms; the request form
// derives percent from grams. The tolerance is in percentage points and only
// absorbs floating-point noise, with no business rounding or inferred value.
export function injectionColorConsistency({requestedKg,colorWeightKg,colorPercent}){
 const valid=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))&&Number(value)>=0;
 if(!valid(requestedKg)||Number(requestedKg)<=0||!valid(colorWeightKg)||!valid(colorPercent))return 'unknown';
 const weight=Number(colorWeightKg),percent=Number(colorPercent);
 if((weight===0)!==(percent===0))return 'contradiction';
 const result=injectionRequestColor(Number(requestedKg),weight*1000);
 if(!result)return 'unknown';
 const expected=result.colorPercent,tolerance=1e-9*Math.max(1,Math.abs(expected),Math.abs(percent));
 return Math.abs(expected-percent)<=tolerance?'consistent':'contradiction';
}
// Delivery identity is checked independently from requested color. A partial
// delivery is valid and is not required to equal the amount requested.
export function injectionColorDeliveryStatus({grams,colorId,materialId,colorName,storedName,storedUnit,stockFound,lot}){
 if(grams===null||grams===undefined||grams===''||!Number.isFinite(Number(grams))||Number(grams)<0)return 'unknown';
 if(typeof colorId!=='string'||typeof colorName!=='string')return 'unknown';
 const id=colorId.trim(),name=colorName.trim(),lotName=typeof lot==='string'?lot.trim():'';
 if(Number(grams)===0)return id||name||lotName?'contradiction':'none';
 if(!id||!name)return 'unknown';
 if(id===materialId)return 'contradiction';
 if(!stockFound||typeof storedName!=='string'||storedName.trim()!==name||toKg(1,storedUnit)===null)return 'unknown';
 return 'recorded';
}
// This is an estimate from observed production, never a recipe or a stock write.
export function estimateInjectionMaterials({demands,evidence,standards=[],stocks,used=new Map(),competitorsUncertain=false,requiredKgForDemand}){
 const partial=demands.map(d=>{
  const observed=evidence.filter(e=>e.partId===d.partId), approved=standards.filter(e=>e.partId===d.partId);
  const records=[...observed,...approved];
  const valid=approved.length<=1&&records.length>0&&records.every(e=>e.materialId&&e.sourceId&&e.baseIdentityValid!==false&&/^\d{4}\/\d{2}\/\d{2}$/.test(String(e.date||''))&&e.unit&&toKg(1,e.unit)!==null&&Number.isFinite(e.gramsPerPiece)&&e.gramsPerPiece>0&&Number.isFinite(Number(d.shortage))&&Number(d.shortage)>0&&!d.stockUncertain);
  const pairs=new Set(records.map(e=>JSON.stringify([e.materialId,e.gramsPerPiece])));
  if(!valid||pairs.size!==1)return {...d,status:'unknown',requiredKg:null,shortageKg:null,reason:'وزن یا اتصال یکتای ماده و قطعه معتبر نیست یا سوابق تعارض دارند.'};
  const last=approved[0]||[...records].sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(b.sourceId).localeCompare(String(a.sourceId)))[0];
  const additiveObservations=observed.map(e=>({date:e.date,...(e.additives||{color:{status:'unknown'},softener:{status:'unknown'}})}));
  const colorValues=new Set(additiveObservations.map(e=>JSON.stringify([e.color?.producedName,e.color?.requestedName,e.color?.deliveredName,e.color?.percent,e.color?.requestedKg,e.color?.deliveredGrams])));
  const additiveWarning=additiveObservations.some(e=>e.color?.status==='unknown'||e.softener?.status==='unknown')||colorValues.size>1?'اطلاعات رنگ یا افزودنی ناقص یا میان سوابق متفاوت است؛ برای تصمیم بررسی شود.':'';
  const netKg=round(Number(d.shortage)*last.gramsPerPiece/1000);
  const requiredKg=round(requiredKgForDemand?.(d,last,netKg)??netKg);
  return {...d,status:'estimate',sourceKind:approved.length?'approved-standard':last.workbookFallback?'workbook-reference':'production-observation',referenceWarning:approved[0]?.note?'برای مرجع وزن توضیح ثبت شده است؛ جزئیات را با مالک بررسی کنید.':'',materialId:last.materialId,materialName:last.materialName,requiredKg,shortageKg:null,date:last.date,additives:last.additives||{color:{status:'unknown'},softener:{status:'unknown'}},additiveObservations,additiveWarning};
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

export async function readInjectionMaterialEstimates(db,projection,eligibility,reservationStock,{warehouseCode,requiredKgForDemand}={}){
 const demands=projection.orders.flatMap(order=>order.lines.filter(line=>eligibility.get(line.catalogItemId)?.status==='eligible'&&line.shortage>0)
  .map(line=>{
   const {catalogCode,molds}=eligibility.get(line.catalogItemId);
   const workbookReferences=molds.map(mold=>findInjectionWorkbookReference(catalogCode,mold.code,line.catalogItemId)).filter(Boolean);
   return {orderId:order.id,orderCode:order.orderCode,partId:line.catalogItemId,partName:line.itemName,shortage:line.shortage,
    stockUncertain:Boolean(line.stockUncertain||order.unresolvedPreproduction),...(workbookReferences.length?{workbookReferences}:{})};
  }));
 if(!demands.length)return [];
 const rows=(await db.prepare(`SELECT w.id sourceId,w.work_date date,w.mold_code moldCode,w.material_name workflowMaterial,w.color_name workflowColor,
  o.catalog_item_id partId,r.material_item_id materialStockId,r.mold_code requestMold,r.material_name requestMaterial,r.requested_kg materialRequestedKg,r.color_type colorType,r.color_name colorName,r.color_code colorCode,r.color_percent colorPercent,r.color_weight_kg colorKg,r.softener_weight_grams softenerGrams,
  r.delivered_color_grams deliveredColorGrams,r.delivered_color_item_id deliveredColorItemId,r.delivered_color_name deliveredColorName,r.delivered_color_lot deliveredColorLot,
  ci.id colorStockId,ci.item_name colorStockName,ci.unit colorStockUnit,
  i.catalog_item_id materialId,i.item_name materialName,i.unit,c.is_active materialActive,mw.code materialWarehouseCode,mw.is_active materialWarehouseActive,d.details_json details
  FROM workflow_records w JOIN injection_output_receipts o ON o.workflow_record_id=w.id
  LEFT JOIN injection_material_requests r ON r.id=w.injection_material_request_id
  LEFT JOIN inventory_items i ON i.id=r.material_item_id
  LEFT JOIN inventory_items ci ON ci.id=r.delivered_color_item_id
  LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id
  LEFT JOIN warehouses mw ON mw.id=i.warehouse_id
  LEFT JOIN record_operation_details d ON d.record_id=w.id AND d.record_type='production'
  WHERE w.form_type='injection' AND w.result<>'cancelled'`).all()).results;
 const evidence=rows.map(row=>{
  let gramsPerPiece,detailsColor,weightMissing=false;
  try{
   const injection=JSON.parse(row.details||'{}')?.injection,basis=injection?.consumption;
   detailsColor=injection?.colorName;
   if(basis?.version===1)gramsPerPiece=Number(basis.pieceWeightGrams);
   weightMissing=basis==null||basis?.version===1&&(basis.pieceWeightGrams==null||basis.pieceWeightGrams==='');
  }catch{/* Unreadable production evidence cannot establish an absent weight. */}
  const compatible=eligibility.get(row.partId)?.molds?.some(m=>m.code===row.moldCode);
  const sameMaterial=row.workflowMaterial&&row.workflowMaterial===row.requestMaterial&&row.requestMaterial===row.materialName;
  const num=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value):null;
  const names=[row.workflowColor,detailsColor,row.colorName],nonempty=names.filter(v=>typeof v==='string'&&v.trim()).map(v=>v.trim());
  const delivered=typeof row.deliveredColorName==='string'?row.deliveredColorName.trim():'';
  const colorNames=new Set([...nonempty,...(delivered?[delivered]:[])]),percent=num(row.colorPercent),requestedKg=num(row.colorKg),deliveredGrams=num(row.deliveredColorGrams),softenerGrams=num(row.softenerGrams);
  const coreKnown=names.every(v=>typeof v==='string')&&percent!==null&&requestedKg!==null;
  const hasRequestedColor=nonempty.length>0||Boolean(row.colorCode||row.colorType)||[percent,requestedKg].some(v=>v!==null&&v>0);
  const ratioStatus=injectionColorConsistency({requestedKg:row.materialRequestedKg,colorWeightKg:requestedKg,colorPercent:percent});
  const requestStatus=!coreKnown||ratioStatus!=='consistent'||new Set(nonempty).size>1||hasRequestedColor&&(nonempty.length!==names.length||requestedKg===0)?'unknown':hasRequestedColor?'recorded':'none';
  const deliveryStatus=injectionColorDeliveryStatus({grams:row.deliveredColorGrams,colorId:row.deliveredColorItemId,materialId:row.materialStockId,colorName:row.deliveredColorName,storedName:row.colorStockName,storedUnit:row.colorStockUnit,stockFound:Boolean(row.colorStockId),lot:row.deliveredColorLot});
  const colorStatus=requestStatus==='unknown'||deliveryStatus==='unknown'||deliveryStatus==='contradiction'||colorNames.size>1||requestStatus==='none'&&deliveryStatus==='recorded'?'unknown':requestStatus;
  const additives={color:{status:colorStatus,requestStatus,deliveryStatus,ratioStatus,name:colorNames.size===1?[...colorNames][0]:null,producedName:row.workflowColor||null,detailsName:detailsColor||null,requestedName:row.colorName||null,deliveredName:delivered||null,code:row.colorCode||null,materialRequestedKg:num(row.materialRequestedKg),percent,requestedKg,deliveredGrams},softener:{status:softenerGrams===null?'unknown':softenerGrams===0?'none':'recorded',grams:softenerGrams}};
  return {...row,gramsPerPiece,weightMissing,additives,baseIdentityValid:Boolean(compatible&&sameMaterial&&row.materialActive===1&&toKg(1,row.unit)!==null)};
 });
 const approvedRows=(await db.prepare(`SELECT s.id sourceId,s.part_id partId,s.material_id materialId,s.mold_code moldCode,
  s.grams_per_piece gramsPerPiece,s.effective_date date,s.note,c.name materialName,c.base_unit unit,c.is_active materialActive
  FROM injection_weight_standards s JOIN inventory_catalog c ON c.id=s.material_id
  WHERE s.revision=(SELECT MAX(n.revision) FROM injection_weight_standards n WHERE n.part_id=s.part_id)`).all()).results;
 const standards=approvedRows.map(row=>({...row,gramsPerPiece:Number(row.gramsPerPiece),baseIdentityValid:Boolean(
  row.materialActive===1&&toKg(1,row.unit)!==null&&eligibility.get(row.partId)?.status==='eligible'&&
  eligibility.get(row.partId)?.molds?.some(m=>m.code===row.moldCode))}));
 // The workbook only supplies weight. Require independently linked, agreeing
 // production receipts for this exact part, mold and material, without a known weight.
 const standardsByPart=new Set(standards.map(row=>row.partId));
 const evidenceByPart=new Map();
 for(const observed of evidence){
  const rows=evidenceByPart.get(observed.partId)||[];
  rows.push(observed);evidenceByPart.set(observed.partId,rows);
 }
 const applied=new Set();
 for(const demand of demands){
  if(applied.has(demand.partId)||standardsByPart.has(demand.partId))continue;
  applied.add(demand.partId);
  const rows=evidenceByPart.get(demand.partId),first=rows?.[0];
  if(!first||!rows.every(row=>row.baseIdentityValid&&row.weightMissing&&row.materialWarehouseCode==='WH-RAW'&&row.materialWarehouseActive===1&&row.requestMold===row.moldCode&&row.materialId===first.materialId&&row.moldCode===first.moldCode))continue;
  const gramsPerPiece=demand.workbookReferences?.find(reference=>reference.moldCode===first.moldCode)?.gramsPerPiece;
  if(!Number.isFinite(gramsPerPiece)||gramsPerPiece<=0)continue;
  for(const row of rows){row.gramsPerPiece=gramsPerPiece;row.workbookFallback=true;}
 }
 const raw=await reservationStock(db,{stockScope:'all-active'}),used=new Map();
 const orphaned=(await db.prepare("SELECT i.catalog_item_id,i.item_name FROM inventory_items i LEFT JOIN warehouses w ON w.id=i.warehouse_id WHERE w.id IS NULL AND i.current_qty<>0").all()).results;
 for(const order of projection.orders)for(const allocation of order.allocations||[]){const own=Number(order.ownReservedByItemId?.get(allocation.itemId)||0);used.set(allocation.itemId,(used.get(allocation.itemId)||0)+Math.max(0,Number(allocation.quantity)-own));}
 const stocks=raw.filter(s=>(!warehouseCode||s.warehouse_code===warehouseCode)&&(!s.flow_kind||s.flow_kind==='raw')).map(s=>({id:s.id,materialId:s.catalog_item_id,unit:s.unit,available:s.available,uncertain:Number(s.current_qty)<0}));
 const nameKey=value=>String(value||'').normalize('NFKC').replace(/[يى]/g,'ی').replace(/ك/g,'ک').trim().replace(/\s+/g,' ');
 for(const e of [...evidence,...standards]){
  const lots=new Set();let uncertain=orphaned.some(s=>s.catalog_item_id===e.materialId||nameKey(s.item_name)===nameKey(e.materialName));
  for(const s of raw){
   if((s.flow_kind&&s.flow_kind!=='raw')||Number(s.current_qty)===0)continue;
   const sameId=s.catalog_item_id===e.materialId,sameName=nameKey(s.item_name)===nameKey(e.materialName);
   if((sameName&&!sameId)||(sameId&&!sameName)){uncertain=true;continue;}
   if(!sameId)continue;
   const lot=String(s.lot_number||'').trim();
   if(lot){const key=JSON.stringify([s.warehouse_id,s.catalog_item_id,s.unit,lot,s.supplier||'']);if(!traceableLot(lot)||lots.has(key))uncertain=true;lots.add(key);}
  }
  if(uncertain)stocks.push({id:'unidentified:'+e.materialId,materialId:e.materialId,unit:'',available:0,uncertain:true});
 }
 return estimateInjectionMaterials({demands,evidence,standards,stocks,used,competitorsUncertain:!projection.complete,requiredKgForDemand});
}
