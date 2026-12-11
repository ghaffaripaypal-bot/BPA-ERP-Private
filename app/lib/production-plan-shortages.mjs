import {mergeRawPart} from './production-planning-tree.mjs';
import {supplyForOrder,createSupplyReadCache} from './production-supply.mjs';
import {summarizeSupply} from './production-supply-summary.mjs';
import {productionSupplyQueue} from './production-supply-priority.mjs';
import {planningScopeFromUrl} from './planning-workspace.mjs';
export {planDeadline} from './production-plan-deadline.mjs';
const all=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).all()).results;
const schemaFailure=error=>error instanceof Error&&/no such table|no such column/i.test(error.message);

const problem=(status,message)=>Object.assign(Error(message),{status});
const changed=()=>problem(409,'مبنای محاسبه هم‌زمان تغییر کرد؛ پیش‌نمایش را تازه کنید.');
const conflict=error=>error instanceof Error&&error.message==='PRODUCTION_RESERVATION_CONFLICT';

// The operation revision also covers posted movement and module receipt details
// used to verify whether a physical stage can supply this tree.
const projectionState=(db,withPlanIdentity=false)=>db.prepare(`SELECT
 (SELECT revision FROM production_supply_revision WHERE id=1) revision,
 (SELECT revision FROM operation_revision WHERE id=1) operationRevision,
 (SELECT json_group_array(json_array(id,status,product_id,product_name,bom_revision_id,bom_revision_no,target_count,due_date${withPlanIdentity?",plan_code,plan_batch_code,plan_month":""})) FROM (SELECT * FROM production_plans ORDER BY created_at,id)) plans,
 (SELECT json_group_array(json_array(id,code,is_active)) FROM (SELECT * FROM warehouses ORDER BY id)) warehouses,
 (SELECT json_group_array(json_array(id,name,code,is_active)) FROM (SELECT * FROM products ORDER BY id)) products,
 (SELECT json_group_array(json_array(id,product_id,revision_no,status)) FROM (SELECT * FROM bom_revisions ORDER BY id)) revisions,
 (SELECT json_group_array(json_array(id,bom_revision_id,section,item_name,item_code,unit,quantity,catalog_item_id,
   CASE WHEN bom_revision_id IN (SELECT r.id FROM bom_revisions r JOIN products p ON p.id=r.product_id WHERE p.code='STP-60P') THEN notes END)) FROM (SELECT * FROM bom_lines ORDER BY id)) bom,
 (SELECT json_group_array(json_array(id,manifest_hash,cutoff)) FROM (SELECT * FROM assembly_flow_versions ORDER BY id)) flowVersions,
 (SELECT json_group_array(json_array(version_id,entity_key,name,family,kind,catalog_id,catalog_code,unit,stock_status)) FROM (SELECT * FROM assembly_flow_entities ORDER BY version_id,entity_key)) flowEntities,
 (SELECT json_group_array(json_array(version_id,parent_key,component_key,quantity,source_row)) FROM (SELECT * FROM assembly_flow_inputs ORDER BY version_id,parent_key,component_key)) flowInputs,
 (SELECT json_group_array(json_array(item_id,version_id,entity_key)) FROM (SELECT * FROM assembly_flow_stock_entities ORDER BY item_id)) flowStock,
 (SELECT json_group_array(json_array(record_id,version_id,entity_key)) FROM (SELECT r.* FROM assembly_record_routes r JOIN inventory_items i ON i.id='ASMOUT-'||r.record_id ORDER BY r.record_id)) moduleRoutes,
 (SELECT json_group_array(json_array(id,work_order,product_name,record_mode)) FROM (SELECT m.id,m.work_order,m.product_name,m.record_mode FROM module_records m JOIN inventory_items i ON i.id='ASMOUT-'||m.id ORDER BY m.id)) moduleOrigins,
 (SELECT json_group_array(catalog_item_id) FROM (SELECT DISTINCT i.catalog_item_id FROM injection_material_requests r
   JOIN inventory_items i ON i.id=r.delivered_color_item_id WHERE r.delivered_color_grams>0
    AND r.status IN ('delivered','part_consumed','consumed','closed') ORDER BY i.catalog_item_id)) deliveredColors
 `).first();
export {projectionState as captureProductionPlanShortageState};
async function assertProjectionState(db,before,withPlanIdentity=false){
 if(JSON.stringify(await projectionState(db,withPlanIdentity))!==JSON.stringify(before))throw changed();
}

function documentedLines(parts,exact,{includePlanningEstimate=false}={}){
 const basis=new Map();
 for(const part of parts)for(const line of part.lines){
  const key=line.catalogItemId+'|'+line.unit;
  const row=basis.get(key)||{raw:0,stock:0,preproduction:new Map(),projected:0,allocated:0,moduleOffset:0,reserved:0,unresolved:false,stockUncertain:false,treeUncertain:false,poolAfter:Infinity};
  row.projected+=line.shortage;
  row.allocated+=Number(line.allocated)||0;
  // The last part of a plan sees the smallest remainder, so the minimum is the
  // free shared stock this demand leaves behind.
  row.poolAfter=Math.min(row.poolAfter??Infinity,Number.isFinite(line.poolAfter)?Number(line.poolAfter):Infinity);
  row.moduleOffset+=Number(line.moduleOffset)||0;
  row.reserved=Math.max(row.reserved,Number(line.reserved)||0);
  row.stock=Math.max(row.stock,line.stock);
  row.unresolved ||= part.unresolvedPreproduction;
  row.stockUncertain ||= line.stockUncertain;
  row.treeUncertain ||= line.treeUncertain;
  row.raw=Math.max(row.raw,line.physicalStockCeiling);
  for(const [itemId,quantity] of line.preproductionCeiling||[]){
   row.preproduction.set(itemId,Math.max(quantity,row.preproduction.get(itemId)||0));
  }
  basis.set(key,row);
 }
 return summarizeSupply(parts).map(line=>{
  const row=basis.get(line.catalogItemId+'|'+line.unit);
  const {raw,stock,preproduction,projected,unresolved,stockUncertain,treeUncertain,poolAfter}=row;
  const uncertain=stockUncertain||treeUncertain;
  const capacity=[...preproduction.values()].reduce((total,quantity)=>total+quantity,raw);
  // summarizeSupply blanks every figure when pre-production contents are
  // undocumented. The allocated shortage above is still the raw number.
  const upper=uncertain?null:exact?projected:line.required;
  // A competing demand can reduce raw coverage but cannot increase it above
  // the matching physical stock plus documented substitution. The optimistic
  // bound assumes other demand leaves all of this capacity to this SKU.
  const lower=uncertain?null:exact?projected:unresolved||!Number.isFinite(capacity)?0:Math.max(0,line.required-capacity);
  // Equal bounds are one real shortage, including a single active BOM that is
  // only estimated because the plan has not pinned a revision yet.
  // This plan's share of the shared balance: what its own demand drew plus the
  // pre-production coverage it was told about plus the free remainder after its
  // draw. Issued orders and earlier plans already lowered that remainder once.
  const share=uncertain||!exact?null:row.allocated+row.moduleOffset+(Number.isFinite(poolAfter)?poolAfter:0);
  return {catalogItemId:line.catalogItemId,itemCode:line.itemCode,itemName:line.itemName,unit:line.unit,
   required:line.required,stock:stockUncertain?null:stock,share:Number.isFinite(share)&&share>=0?share:null,reserved:stockUncertain?null:(exact?row.reserved:line.reserved),moduleOffset:exact&&!uncertain?row.moduleOffset:null,allocated:exact&&!uncertain?row.allocated:null,
   ...(includePlanningEstimate?{estimatedShortage:uncertain?null:projected}:{}),
   shortage:lower===upper?lower:null,shortageMin:lower,shortageMax:upper};
 });
}

function mergeStageStatus({uncertain,stageNeed,remainingToBuild,hasChildren,coveredQty}){
 if(uncertain)return 'uncertain';
 if(stageNeed===0)return 'no_new_need';
 if(remainingToBuild===0)return 'full_coverage';
 if(hasChildren)return coveredQty>0?'partial_cascade':'cascade_to_child';
 return 'build_from_raw';
}

function uniquePreproductionIssues(issues){
 return [...new Map(issues.map(issue=>[JSON.stringify(issue),issue])).values()];
}

function mergePlanPreproduction(parts,{exact}){
 const preparts=parts.map(part=>part.preproduction).filter(Boolean);
 if(!preparts.length)return null;
 const activeStageKeys=new Set(preparts.flatMap(p=>(p.branches||[]).flatMap(b=>b.stages.map(s=>s.stageKey))));
 const otherMap=new Map();
 for(const p of preparts){
  for(const item of p.otherAssemblyStock||[]){
   if(activeStageKeys.has(item.stageKey)||otherMap.has(item.stageKey))continue;
   otherMap.set(item.stageKey,{...item});
  }
 }
 const otherAssemblyStock=[...otherMap.values()].sort((a,b)=>
  (a.category==='ready_packaging'?0:1)-(b.category==='ready_packaging'?0:1)||a.stageName.localeCompare(b.stageName,'fa'));
 const targetCount=preparts.reduce((sum,p)=>sum+(Number(p.targetCount)||0),0);
 const rootNames=[...new Set(preparts.flatMap(p=>p.rootNames||[]))];
 const ambiguous=preparts.some(p=>p.ambiguous);
 const calculationIssues=uniquePreproductionIssues(preparts.flatMap(p=>p.calculationIssues||[]));
 const nullableSum=(a,b)=>a==null||b==null?null:a+b;
 const branchMap=new Map();
 for(const p of preparts){
  for(const b of p.branches||[]){
   if(preparts.some(part=>part.ambiguous&&!part.branches.some(branch=>branch.branchKey===b.branchKey)))continue;
   let bEntry=branchMap.get(b.branchKey);
   if(!bEntry){
    bEntry={
     branchKey:b.branchKey,branchTitle:b.branchTitle,shortTitle:b.shortTitle,tone:b.tone,
     multiplier:b.multiplier,totalNeed:0,unit:b.unit,stageMap:new Map(),
    };
    branchMap.set(b.branchKey,bEntry);
   }
   bEntry.totalNeed+=Number(b.totalNeed)||0;
   for(const s of b.stages||[]){
    const stagePath=JSON.stringify(s.path||[s.stageKey]);
    let sEntry=bEntry.stageMap.get(stagePath);
    if(!sEntry){
     sEntry={
      stageKey:s.stageKey,stageName:s.stageName,
      parentStageKey:s.parentStageKey,parentStageName:s.parentStageName,
      depth:s.depth,multiplier:s.multiplier,effectiveMultiplier:s.effectiveMultiplier,unit:s.unit,
      lotCount:s.lotCount,lotQty:s.lotQty,baselineQty:s.baselineQty,onHandQty:s.onHandQty,
      firstAvailableQty:s.availableQty,lastAvailableQty:s.availableQty,lastCoveredQty:s.coveredQty||0,
      grossNeed:Number(s.grossNeed)||0,stageNeed:Number(s.stageNeed)||0,
      coveredQty:(!exact||s.uncertain)?null:(s.coveredQty||0),
      remainingToBuild:(!exact||s.uncertain)?null:(s.remainingToBuild||0),
      ownReservedQty:s._ownReservedQty||0,
      readyQty:exact?s.readyQty:null,buildableQty:exact?s.buildableQty:null,unfilledQty:exact?s.unfilledQty:null,
      rawParts:new Map(),calculationIssues:[],
      hasChildren:Boolean(s.hasChildren),uncertain:Boolean(!exact||s.uncertain),
     };
     bEntry.stageMap.set(stagePath,sEntry);
    }else{
     sEntry.ownReservedQty+=s._ownReservedQty||0;
     sEntry.readyQty=nullableSum(sEntry.readyQty,s.readyQty);
     sEntry.buildableQty=nullableSum(sEntry.buildableQty,s.buildableQty);
     sEntry.unfilledQty=nullableSum(sEntry.unfilledQty,s.unfilledQty);
     sEntry.grossNeed+=Number(s.grossNeed)||0;
     sEntry.stageNeed+=Number(s.stageNeed)||0;
     sEntry.uncertain=sEntry.uncertain||Boolean(!exact||s.uncertain);
     sEntry.lastAvailableQty=s.availableQty;
     sEntry.lastCoveredQty=s.coveredQty||0;
     if(sEntry.uncertain){
      sEntry.coveredQty=null;
      sEntry.remainingToBuild=null;
     }else{
      sEntry.coveredQty=(sEntry.coveredQty||0)+(s.coveredQty||0);
      sEntry.remainingToBuild=(sEntry.remainingToBuild||0)+(s.remainingToBuild||0);
     }
    }
    for(const part of s.rawParts||[])mergeRawPart(sEntry.rawParts,JSON.stringify([part.itemCode,part.unit]),
     exact?part:{...part,usable:null,shortage:null});
    sEntry.calculationIssues.push(...(s.calculationIssues||[]));
   }
  }
 }
 const branches=[...branchMap.values()].map(bEntry=>{
  const stages=[...bEntry.stageMap.values()].map(sEntry=>{
   const remainingFree=Math.max(0,(sEntry.lastAvailableQty||0)-(sEntry.lastCoveredQty||0));
   const availableQty=sEntry.uncertain
    ?sEntry.firstAvailableQty
    :Math.min(sEntry.onHandQty,(sEntry.coveredQty||0)+remainingFree);
   return {
    stageKey:sEntry.stageKey,stageName:sEntry.stageName,
    parentStageKey:sEntry.parentStageKey,parentStageName:sEntry.parentStageName,
    depth:sEntry.depth,multiplier:sEntry.multiplier,effectiveMultiplier:sEntry.effectiveMultiplier,unit:sEntry.unit,
    lotCount:sEntry.lotCount,lotQty:sEntry.lotQty,baselineQty:sEntry.baselineQty,onHandQty:sEntry.onHandQty,
    availableQty,grossNeed:sEntry.grossNeed,stageNeed:sEntry.stageNeed,
    coveredQty:sEntry.coveredQty,remainingToBuild:sEntry.remainingToBuild,
    ownReservedQty:Math.min(sEntry.onHandQty,sEntry.ownReservedQty),
    readyQty:sEntry.readyQty,buildableQty:sEntry.buildableQty,unfilledQty:sEntry.unfilledQty,
    rawParts:[...sEntry.rawParts.values()],calculationIssues:uniquePreproductionIssues(sEntry.calculationIssues),
    hasChildren:sEntry.hasChildren,uncertain:sEntry.uncertain,
    status:mergeStageStatus(sEntry),
   };
  });
  const branchUncertain=stages.some(s=>s.uncertain);
  const coveredTotal=branchUncertain?null:stages.reduce((sum,s)=>sum+(s.coveredQty||0),0);
  const leafRows=stages.filter(s=>!s.hasChildren);
  const remainingRawBuild=branchUncertain?null:(leafRows.length?leafRows:stages.slice(-1)).reduce((sum,s)=>sum+(s.remainingToBuild||0),0);
  return {
   branchKey:bEntry.branchKey,branchTitle:bEntry.branchTitle,shortTitle:bEntry.shortTitle,tone:bEntry.tone,
   multiplier:bEntry.multiplier,totalNeed:bEntry.totalNeed,unit:bEntry.unit,
   coveredTotal,remainingRawBuild,uncertain:branchUncertain,stages,
  };
 }).sort((a,b)=>b.multiplier-a.multiplier||a.branchTitle.localeCompare(b.branchTitle,'fa'));
 const allStages=branches.flatMap(b=>b.stages);
 if(!allStages.length&&!otherAssemblyStock.length&&!calculationIssues.length&&!ambiguous)return null;
 const uncertain=!exact||preparts.some(p=>p.uncertain)||branches.some(b=>b.uncertain);
 const totalCoveredUnits=uncertain?null:branches.reduce((sum,b)=>sum+(b.coveredTotal||0),0);
 const totalRemainingRawUnits=uncertain?null:branches.reduce((sum,b)=>sum+(b.remainingRawBuild||0),0);
 return {
  productName:preparts[0].productName||'',targetCount,rootNames,ambiguous,uncertain,calculationIssues,
  summary:{
   stageCount:allStages.length,
   stockedStageCount:allStages.filter(s=>s.onHandQty>0).length,
   coveredStageCount:uncertain?0:allStages.filter(s=>(s.coveredQty||0)>0).length,
   totalCoveredUnits,totalRemainingRawUnits,
   branchCoverageBreakdown:uncertain?[]:branches.map(b=>({
    branchKey:b.branchKey,shortTitle:b.shortTitle,covered:b.coveredTotal||0,remainingRawBuild:b.remainingRawBuild||0,totalNeed:b.totalNeed,
   })),
  },
  branches,otherAssemblyStock,
 };
}

export async function readProductionOrderShortagePreview(db,{planId,bomRevisionId,targetCount}){
 const before=await projectionState(db);
 if(!Number.isSafeInteger(targetCount)||targetCount<=0)throw problem(400,'تعداد پیش‌نمایش باید عدد صحیح مثبت باشد.');
 const plan=await db.prepare(`SELECT id,plan_code planCode,product_id productId,product_name productName,target_count targetCount
   FROM production_plans WHERE id=? AND status='active'`).bind(planId).first();
 if(!plan)throw problem(400,'برنامهٔ فعال پیدا نشد.');
 const revision=await db.prepare(`SELECT r.id,r.revision_no revisionNo,r.product_id productId,p.name productName FROM bom_revisions r
   JOIN products p ON p.id=r.product_id
   WHERE r.id=? AND r.status IN ('active','available') AND p.is_active=1
   AND EXISTS(SELECT 1 FROM bom_lines l WHERE l.bom_revision_id=r.id)`).bind(bomRevisionId).first();
 if(!revision||(plan.productId?revision.productId!==plan.productId:revision.productName!==plan.productName))throw problem(400,'BOM انتخابی باید دارای ردیف و متعلق به محصول برنامه باشد.');
 const issued=await db.prepare("SELECT COALESCE(SUM(target_count),0) total FROM production_orders WHERE plan_id=? AND status<>'cancelled'").bind(planId).first();
 if(!Number.isSafeInteger(plan.targetCount)||!Number.isSafeInteger(issued.total)||issued.total<0||targetCount>plan.targetCount-issued.total){
  throw problem(409,'تعداد پیش‌نمایش از ماندهٔ قابل ابلاغ برنامه بیشتر است؛ برنامه را تازه کنید.');
 }
 // Same shared stock as the monthly account: issued orders and other plans
 // already consumed their free balance. This preview is only the new quantity.
 const {sharedUnsafe,virtualUsed,uncertainTreeLines,cache}=await readPlanProjection(db,false,planId);
 let part;
 try{
  part=await supplyForOrder(db,{...plan,orderCode:plan.planCode,planId,bomRevisionId,bomRevisionNo:revision.revisionNo,targetCount,status:'active'},
   {stockScope:'all-active',planSourceReview:true,monthlyDemand:true,virtualUsed,priorTreeUncertainty:uncertainTreeLines,cache});
 }catch(error){if(conflict(error))throw changed();throw error;}
 markSharedTreeUncertainty(part,uncertainTreeLines);
 await assertProjectionState(db,before);
 const demandGap=unquantifiedDemand(part.issues);
 const exact=!sharedUnsafe&&!demandGap;
 const lines=documentedLines([part],exact);
 const preproduction=mergePlanPreproduction([part],{exact});
 const issues=sharedUnsafe?[...part.issues,{reason:planIssueLabels['shared-supply-uncertain']}]:part.issues;
 return {planId,bomRevisionId,bomRevisionNo:revision.revisionNo,targetCount,complete:exact&&!part.unresolvedTreeDemand&&lines.every(l=>l.shortage!==null),
  documentedOnly:demandGap||part.unresolvedTreeDemand,issues,lines,...(preproduction?{preproduction}:{})};
}


// Separate, read-only all-active-warehouse projection. The operational reservation
// and consumption defaults remain unchanged in production-supply.
const planIssueLabels = {
 'issued-bom-unverified':'مرجع دقیق BOM یا محاسبهٔ نیاز یکی از دستورهای برنامه معتبر نیست.',
 'invalid-target':'هدف برنامه یا تعداد یکی از دستورهای آن معتبر نیست.',
 'over-issued':'جمع تعداد دستورهای قبلی از هدف برنامه بیشتر است؛ نیاز قطعی برنامه باید بررسی شود.',
 'closed-order-remainder':'دستور بسته‌شده دارای ماندهٔ تولید است؛ نیاز باقیماندهٔ برنامه قطعی نیست.',
 'missing-order-link':'تولید متصل به برنامه، بدون مرجع قطعی دستور وجود دارد؛ نیاز باقیمانده نامشخص است.',
 'current-bom-estimate':'نسخهٔ مصرف برنامه هنوز انتخاب نشده است؛ محاسبه برای بخش ابلاغ‌نشده برآوردی بر پایهٔ نسخهٔ فعال محصول است.',
 'bom-unbound':'برای بخش ابلاغ‌نشدهٔ برنامه، نسخهٔ دقیق BOM ثبت نشده یا معتبر نیست.',
 'unissued-need-unverified':'محاسبهٔ نیاز بخش ابلاغ‌نشده با مرجع BOM برنامه کامل نشد.',
 'shared-supply-uncertain':'منبع بخشی از تقاضای رقیب قطعی نیست؛ پوشش مشترک موجودی نامشخص است.',
 'source-review-required':'یکی از مبناهای محاسبهٔ این برنامه نیاز به بررسی دارد.',
};
const planIssueCodes = new Map(Object.entries(planIssueLabels).map(([code,label])=>[label,code]));
const planSummaryLimit = 20;
function markSharedTreeUncertainty(part,uncertainTreeLines){
 let affected=false;
 for(const line of part.lines){
  const key=line.catalogItemId+'|'+line.unit;
  if(line.treeUncertain)uncertainTreeLines.add(key);
  else if(line.required>0&&(line.stock>0||line.preproductionCeiling?.size)&&uncertainTreeLines.has(key)){
   line.treeUncertain=true;
   affected=true;
  }
 }
 if(affected)part.issues.push({reason:planIssueLabels['shared-supply-uncertain']});
}
// Only a demand quantity that was never calculated widens every shared row.
// Undocumented pre-production and one sourceless line do not.
function unquantifiedDemand(issues){
 return issues.some(({reason})=>planIssueCodes.has(reason)&&reason!==planIssueLabels['shared-supply-uncertain']&&reason!==planIssueLabels['current-bom-estimate']);
}

function selectedPlanSummary(entries,selection,sharedUnsafe){
 const monthKey=entry=>planningScopeFromUrl(new URLSearchParams({planningMonth:entry.plan.planMonth}).toString()).month;
 let selected;
 if (selection.planCode) {
  const batch=entries.filter(({plan})=>plan.batchCode===selection.planCode);
  selected=batch.length ? batch : entries.filter(({plan})=>plan.planCode===selection.planCode);
 } else {
  selected=entries.filter(entry=>monthKey(entry)===selection.month);
 }
 return {
  totalPlans:selected.length,
  incompletePlans:selected.filter(entry=>sharedUnsafe||entry.issues.length>0||entry.estimatedBomRevisionNo).length,
  truncated:selected.length>planSummaryLimit,
  plans:selected.slice(0,planSummaryLimit).map(entry=>{
   const {plan,parts,issues}=entry;
   const demandGap=unquantifiedDemand(issues);
   const documentedOnly=demandGap||parts.some(part=>part.unresolvedTreeDemand),exact=!sharedUnsafe&&!demandGap;
   const lines=documentedLines(parts,exact);
   const codes=new Set(issues.map(({reason})=>planIssueCodes.get(reason)||'source-review-required'));
   if(entry.estimatedBomRevisionNo)codes.add('current-bom-estimate');
   if(sharedUnsafe)codes.add('shared-supply-uncertain');
   return {
    planCode:plan.planCode.length<=64 ? plan.planCode : null,
    batchCode:plan.batchCode.length<=64 ? plan.batchCode : null,
    month:monthKey(entry),productName:plan.productName.slice(0,160),
    targetCount:Number.isSafeInteger(plan.targetCount)&&plan.targetCount>=0 ? plan.targetCount : null,
    complete:exact&&!documentedOnly&&lines.every(line=>line.shortage!==null)&&!entry.estimatedBomRevisionNo,documentedOnly,
    shortageItems:lines.filter(line=>line.shortage!==null&&line.shortage>0).length,
    uncertainItems:lines.filter(line=>line.shortage===null).length,
    reasons:[...codes].map(code=>({code,label:planIssueLabels[code]})),
   };
  }),
 };
}

/** @param {D1Database} db @param {{planCode?:string, month?:string}} selection */
export async function readSelectedProductionPlanShortages(db,selection){
 const {entries,sharedUnsafe}=await readPlanProjection(db,true);
 return selectedPlanSummary(entries,selection,sharedUnsafe);
}

async function readPlanProjection(db,withPlanIdentity=false,omitUnissuedPlanId=''){
 const before=await projectionState(db,withPlanIdentity);
 const cache=createSupplyReadCache();
 const plans=await all(db,`SELECT id,plan_code planCode,product_id productId,product_name productName,bom_revision_id bomRevisionId,bom_revision_no bomRevisionNo,target_count targetCount,due_date dueDate${withPlanIdentity?",plan_batch_code batchCode,plan_month planMonth":""} FROM production_plans WHERE status='active' ORDER BY created_at,id`);
 const orders=await all(db,`SELECT o.id,o.order_code orderCode,o.plan_id planId,o.target_count targetCount,o.status,
  COALESCE((SELECT SUM(w.total_count) FROM workflow_records w WHERE w.form_type='production' AND w.result<>'cancelled' AND w.work_order_code IN (o.id,o.order_code)),0) produced
  FROM production_orders o WHERE o.status<>'cancelled' ORDER BY o.created_at,o.id`);
 const byPlan=new Map(plans.map(p=>[p.id,{plan:p,parts:[],issues:[]}])),virtualUsed=new Map(),uncertainTreeLines=new Set();let sharedUnsafe=false;
 async function append(value,monthlyDemand=false){
  const p=await supplyForOrder(db,value,{stockScope:'all-active',planSourceReview:true,virtualUsed,priorTreeUncertainty:uncertainTreeLines,monthlyDemand,cache});
  markSharedTreeUncertainty(p,uncertainTreeLines);
  // Identical netting to the issued-order projection: own reservations are already
  // excluded from everyone else's free balance; free stock is assigned only once.
  // ownReserved comes from the same stock snapshot already loaded inside supplyForOrder.
  const assigned=new Map();
  for(const a of p.allocations)assigned.set(a.itemId,(assigned.get(a.itemId)||0)+a.quantity);
  for(const [itemId,quantity] of assigned){
   const own=Number(p.ownReservedByItemId?.get(itemId)||0);
   virtualUsed.set(itemId,(virtualUsed.get(itemId)||0)+Math.max(0,quantity-own));
  }
  const selected=byPlan.get(p.planId);if(selected){selected.parts.push(p);selected.issues.push(...p.issues);}return p;
 }
 const ordersById=new Map(orders.map(order=>[order.id,order]));
 for(const queued of await productionSupplyQueue(db)){
  const order=ordersById.get(queued.id);
  if(!order||order.status!=='released')throw changed();
  // A thrown issued order never entered the shared balance. Pre-production
  // notes and one sourceless line still leave a calculated quantity behind.
  try{await append(order.id);}catch(error){if(conflict(error))throw changed();if(schemaFailure(error))throw error;sharedUnsafe=true;byPlan.get(order.planId)?.issues.push({reason:planIssueLabels['issued-bom-unverified']});}
 }
 for(const entry of byPlan.values()){
  const {plan,issues}=entry;
  const own=orders.filter(o=>o.planId===plan.id),target=Number(plan.targetCount);
  if(!Number.isSafeInteger(target)||target<0||own.some(o=>!Number.isSafeInteger(Number(o.targetCount))||Number(o.targetCount)<0)){issues.push({reason:planIssueLabels['invalid-target']});continue;}
  if(own.reduce((n,o)=>n+Number(o.targetCount),0)>target)issues.push({reason:planIssueLabels['over-issued']});
  if(own.some(o=>o.status!=='released'&&Number(o.produced)<Number(o.targetCount)))issues.push({reason:planIssueLabels['closed-order-remainder']});
  const orphan=await db.prepare(`SELECT 1 FROM workflow_records w WHERE w.plan_id=? AND w.form_type='production' AND w.result<>'cancelled' AND NOT EXISTS(SELECT 1 FROM production_orders o WHERE o.plan_id=? AND o.status<>'cancelled' AND w.work_order_code IN (o.id,o.order_code)) LIMIT 1`).bind(plan.id,plan.id).first();
  if(orphan)issues.push({reason:planIssueLabels['missing-order-link']});
  const unissued=Math.max(0,target-own.reduce((n,o)=>n+Number(o.targetCount),0));if(!unissued||plan.id===omitUnissuedPlanId)continue;
  if(orphan)continue;
  let revision;
  if(!plan.bomRevisionId && Number(plan.bomRevisionNo)===0 && plan.productId){
   const active=await all(db,`SELECT r.id,r.revision_no revisionNo FROM bom_revisions r
    JOIN products p ON p.id=r.product_id AND p.is_active=1
    WHERE r.product_id=? AND r.status='active'`,plan.productId);
   if(active.length===1 && active[0].revisionNo>0){
    revision=active[0];
    entry.estimatedBomRevisionNo=revision.revisionNo;
   }
  }else if(plan.bomRevisionId){
   const pinned=await db.prepare('SELECT id,product_id productId,revision_no revisionNo FROM bom_revisions WHERE id=?').bind(plan.bomRevisionId).first();
   if(pinned && Number(pinned.revisionNo)===Number(plan.bomRevisionNo) && (!plan.productId||pinned.productId===plan.productId))revision=pinned;
  }
  if(!revision){issues.push({reason:planIssueLabels['bom-unbound']});continue;}
  // This is the existing monthly-plan identity, never a new production order.
  // Only independent, documented pre-production is eligible for unissued demand.
  try{await append({...plan,bomRevisionId:revision.id,bomRevisionNo:revision.revisionNo,targetCount:unissued,orderCode:plan.planCode,planId:plan.id,status:'active'},true);}catch(error){if(conflict(error))throw changed();if(schemaFailure(error))throw error;issues.push({reason:planIssueLabels['unissued-need-unverified']});}
 }
 await assertProjectionState(db,before,withPlanIdentity);
 return {entries:[...byPlan.values()],sharedUnsafe,virtualUsed,uncertainTreeLines,cache};
}

export async function readProductionPlanShortages(db){
 const {entries,sharedUnsafe}=await readPlanProjection(db);
 return {plans:entries.map(({plan,parts,issues,estimatedBomRevisionNo})=>{
  const demandGap=unquantifiedDemand(issues);
  const documentedOnly=demandGap||parts.some(part=>part.unresolvedTreeDemand);
  const exact=!sharedUnsafe&&!demandGap;
  const lines=documentedLines(parts,exact,{includePlanningEstimate:true});
  const preproduction=mergePlanPreproduction(parts,{exact});
  return {planId:plan.id,complete:exact&&!documentedOnly&&lines.every(line=>line.shortage!==null),documentedOnly,...(estimatedBomRevisionNo?{estimatedBomRevisionNo}:{}),
   issues:sharedUnsafe?[...issues,{reason:planIssueLabels['shared-supply-uncertain']}]:issues,
   sources:parts.map(p=>({id:p.id,bomRevisionId:p.bomRevisionId,bomRevisionNo:p.bomRevisionNo})),
   lines,...(preproduction?{preproduction}:{})};
 }),basis:'exact-bom-all-active-warehouses-and-documentary-preproduction'};
}
