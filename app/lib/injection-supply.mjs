import {productionSupplyProjection} from './production-supply.mjs';
import {readInjectionEligibility} from './injection-mold-catalog.mjs';
export class InjectionSupplyError extends Error{constructor(message,status=409){super(message);this.status=status;}}
export function injectionSourceOrderGuards(db,programIds){
 return programIds.map(id=>db.prepare("SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM injection_supply_links s LEFT JOIN production_orders o ON o.id=s.order_id WHERE s.program_row_id=? AND (o.id IS NULL OR o.status<>'released' OR o.bom_revision_id<>s.bom_revision_id)) THEN 1 ELSE json('INJECTION_SUPPLY_CONFLICT') END").bind(id));
}
export async function injectionExecutionGuardStatements(db,requestId,itemName,programId=''){
 if(programId){
  const source=await db.prepare(`SELECT p.id,p.status,s.catalog_item_id,c.name FROM injection_weekly_plans p LEFT JOIN injection_supply_links s ON s.program_row_id=p.id LEFT JOIN inventory_catalog c ON c.id=s.catalog_item_id WHERE p.id=?`).bind(programId).first();
  if(!source||!['approved','in_progress'].includes(source.status)||(source.catalog_item_id&&source.name!==itemName))throw new InjectionSupplyError('برنامهٔ فعال و کالای خروج تزریق با هم سازگار نیستند.');
  const guard=source.catalog_item_id?db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM injection_weekly_plans p JOIN injection_supply_links s ON s.program_row_id=p.id JOIN inventory_catalog c ON c.id=s.catalog_item_id WHERE p.id=? AND p.status IN ('approved','in_progress') AND c.id=? AND c.name=?) THEN 1 ELSE json('INJECTION_SUPPLY_CONFLICT') END").bind(programId,source.catalog_item_id,itemName):db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM injection_weekly_plans p WHERE p.id=? AND p.status IN ('approved','in_progress') AND NOT EXISTS(SELECT 1 FROM injection_supply_links s WHERE s.program_row_id=p.id)) THEN 1 ELSE json('INJECTION_SUPPLY_CONFLICT') END").bind(programId);
  return [...(source.catalog_item_id?injectionSourceOrderGuards(db,[programId]):[]),guard];
 }
 const source=await db.prepare(`SELECT p.id,p.status,s.catalog_item_id,c.name FROM injection_material_program_links m JOIN injection_weekly_plans p ON p.id=m.program_row_id JOIN injection_supply_links s ON s.program_row_id=p.id JOIN inventory_catalog c ON c.id=s.catalog_item_id WHERE m.request_id=?`).bind(requestId).first();
 if(!source)return[];
 if(!['approved','in_progress','completed'].includes(source.status)||source.name!==itemName)throw new InjectionSupplyError('قطعهٔ خروج باید همان کالای کسریِ برنامهٔ تأییدشده باشد.');
 return[...injectionSourceOrderGuards(db,[source.id]),db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM injection_material_program_links m JOIN injection_weekly_plans p ON p.id=m.program_row_id JOIN injection_supply_links s ON s.program_row_id=p.id JOIN inventory_catalog c ON c.id=s.catalog_item_id WHERE m.request_id=? AND p.id=? AND p.status IN ('approved','in_progress','completed') AND c.id=? AND c.name=?) THEN 1 ELSE json('INJECTION_SUPPLY_CONFLICT') END").bind(requestId,source.id,source.catalog_item_id,itemName)];
}
/** Remain consistent with the transactional supply guard when suggesting new plans. */
export async function readInjectionSupplyCoverage(db,order,line,{excludeProgramIds=[],supersedingProgramIds=[]}={}){
  const prior=(await db.prepare(`SELECT p.id,p.target_count,p.status,EXISTS(SELECT 1 FROM injection_plan_successions ps WHERE ps.old_program_id=p.id) has_successor FROM injection_supply_links s JOIN injection_weekly_plans p ON p.id=s.program_row_id WHERE s.order_id=? AND s.catalog_item_id=? AND p.status<>'cancelled'`).bind(order.id,line.catalogItemId).all()).results.filter(p=>!excludeProgramIds.includes(p.id));
  if(prior.some(p=>p.status==='superseded'&&!p.has_successor))throw new InjectionSupplyError('سابقهٔ جایگزینی برنامهٔ تزریق کامل نیست؛ نیاز به بررسی دارد.');
  let planned=0;const countedBudget=new Map(order.allocations.map(a=>[a.itemId,a.quantity]));for(const p of prior){
   // A new output receipt in WH-INJECTION is still in transit to WH-CLEAN.
   // Its original cleanroom QRL remains open until the counted handoff commits;
   // only that physical destination receipt can reduce this program coverage.
   const actual=await db.prepare(`SELECT COALESCE(SUM(CASE WHEN q.status='received' THEN COALESCE(c.received_quantity,q.quantity) ELSE 0 END),0) received,COALESCE(SUM(CASE WHEN q.status NOT IN ('received','cancelled','voided') THEN q.quantity ELSE 0 END),0) transit FROM workflow_records w LEFT JOIN injection_material_program_links ml ON ml.request_id=w.injection_material_request_id LEFT JOIN injection_workflow_program_links wl ON wl.workflow_record_id=w.id JOIN quality_releases q ON q.source_record_id=w.id AND q.source_type='injection' LEFT JOIN component_processing_receipts c ON c.release_id=q.id WHERE w.form_type='injection' AND w.result<>'cancelled' AND COALESCE(wl.program_row_id,ml.program_row_id)=?`).bind(p.id).first();
   // Some pending handoffs already exist as physical stock and have been netted
   // to this order by the shared all-warehouse projection. Count those receipts
   // once: only the allocation to this particular order can offset its plan.
   const transitRows=(await db.prepare(`SELECT r.inventory_item_id itemId,q.quantity FROM workflow_records w LEFT JOIN injection_material_program_links ml ON ml.request_id=w.injection_material_request_id LEFT JOIN injection_workflow_program_links wl ON wl.workflow_record_id=w.id JOIN quality_releases q ON q.source_record_id=w.id AND q.source_type='injection' JOIN injection_output_receipts r ON r.workflow_record_id=w.id WHERE w.form_type='injection' AND w.result<>'cancelled' AND q.status NOT IN ('received','cancelled','voided') AND COALESCE(wl.program_row_id,ml.program_row_id)=? ORDER BY q.id`).bind(p.id).all()).results;
   let counted=0;for(const transit of transitRows){const q=Math.min(Math.max(0,Number(transit.quantity)||0),countedBudget.get(transit.itemId)||0);counted+=q;countedBudget.set(transit.itemId,(countedBudget.get(transit.itemId)||0)-q);}
   planned+=p.status==='completed'||p.status==='superseded'||supersedingProgramIds.includes(p.id)?Math.max(0,Number(actual?.transit||0)-counted):Math.max(0,Number(p.target_count)-Number(actual?.received||0)-counted);
  }
  return {prior,planned,available:Math.max(0,Math.ceil(line.shortage)-planned)};
}
/** @param {{excludeProgramIds?:string[],programIds?:string[],supersedingProgramIds?:string[]}} options */
export async function injectionSupplyStatements(db,lines,user,options={}){
 const {excludeProgramIds=[],programIds=[],supersedingProgramIds=[]}=options;
 if(supersedingProgramIds.some(id=>excludeProgramIds.includes(id)))throw new InjectionSupplyError('نسخهٔ قبلی باید در محاسبهٔ موجودی در راه حفظ شود.');
 const projection=await productionSupplyProjection(db,{stockScope:'all-active'}),eligibility=await readInjectionEligibility(db),ss=[],used=new Map();
 for(let index=0;index<lines.length;index++){
  const input=lines[index],order=projection.orders.find(o=>o.id===input.sourceOrderId),line=order?.lines.find(r=>r.catalogItemId===input.sourceCatalogItemId);
  if(!order||!line||line.stockUncertain||order.unresolvedPreproduction||line.unit!=='عدد'||order.bomRevisionId!==input.expectedBomRevisionId||Math.abs(line.shortage-Number(input.expectedShortage))>1e-7)throw new InjectionSupplyError('کسری یا نسخهٔ BOM تغییر کرده است؛ از فهرست تازه، پیش‌نویس بسازید.');
  const eligible=eligibility.get(line.catalogItemId),mold=eligible?.molds.find(m=>m.code===input.moldCode);
  if(!mold)throw new InjectionSupplyError('قالب انتخاب‌شده به کد این قطعه متصل نیست یا فعال نیست؛ فهرست کسری و قالب‌ها را تازه کنید.');
  if(input.replacementMoldCode||Number(input.replacementTargetCount)>0)throw new InjectionSupplyError('برای کسری هر قطعه فقط قالب متناظر همان ردیف مجاز است؛ قالب جایگزین را در این پیش‌نویس وارد نکنید.');
  const {prior,available:unplanned}=await readInjectionSupplyCoverage(db,order,line,{excludeProgramIds,supersedingProgramIds});
  const key=order.id+'|'+line.catalogItemId,available=Math.max(0,unplanned-(used.get(key)||0)),target=Number(input.targetCount);
  if(!Number.isSafeInteger(target)||target<=0||target>available)throw new InjectionSupplyError('هدف تزریق از کسریِ بدون برنامه بیشتر است؛ برنامهٔ قبلی یا موجودی در راه را بررسی کنید.');used.set(key,(used.get(key)||0)+target);
  ss.push(db.prepare("SELECT CASE WHEN (SELECT revision FROM production_supply_revision WHERE id=1)=? AND EXISTS(SELECT 1 FROM production_orders WHERE id=? AND status='released' AND bom_revision_id=?) AND (SELECT COALESCE(SUM(p.target_count),0) FROM injection_supply_links s JOIN injection_weekly_plans p ON p.id=s.program_row_id WHERE s.order_id=? AND s.catalog_item_id=? AND p.status<>'cancelled' AND p.id NOT IN (SELECT value FROM json_each(?)))=? AND EXISTS(SELECT 1 FROM master_definitions WHERE id=? AND category='mold' AND code=? AND name=? AND is_active=1) AND EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND base_unit='عدد' AND is_active=1) THEN 1 ELSE json('INJECTION_SUPPLY_CONFLICT') END").bind(order.readRevision,order.id,order.bomRevisionId,order.id,line.catalogItemId,JSON.stringify([...excludeProgramIds,...programIds]),prior.reduce((n,p)=>n+Number(p.target_count),0),mold.id,mold.code,mold.name,line.catalogItemId,eligible.catalogCode));
  if(programIds[index])ss.push(db.prepare('INSERT INTO injection_supply_links(program_row_id,order_id,bom_revision_id,catalog_item_id,source_shortage,source_lines,source_snapshot,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?)').bind(programIds[index],order.id,order.bomRevisionId,line.catalogItemId,line.shortage,JSON.stringify(line.lineIds),JSON.stringify({orderCode:order.orderCode,productName:order.productName,line,readRevision:order.readRevision}),user.id,user.displayName));
 }
 return ss;
}
