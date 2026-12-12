import {traceableLot} from './factory-integrity.mjs';
import {receiptBackedMandrel} from './mandrel-receipt-contents.mjs';
import {steelMandrelFlow} from './steel-mandrel-pin.mjs';

import {isMoldedCatalogItem} from './injection-mold-catalog.mjs';
import {qcCatalogChecklistScope} from './qc-catalog-checklists.mjs';
import qcSource from '../data/qc-source-templates.json' with {type:'json'};

const tolerance=1e-7;
const importedCodes=new Set([...qcCatalogChecklistScope,...qcSource]
 .filter(source=>source.stage==='imported').map(source=>source.code||source.entityCode));
const supplySource=part=>{
 const injection=isMoldedCatalogItem(part), imported=importedCodes.has(part.code);
 return injection===imported?'unknown':injection?'injection':'external';
};

function reviewIssue(stage,input,reason){
 return {
  stageName:stage.name, reference:input?.code||input?.name||stage.id,
  itemName:input?.name||'', reason,
 };
}
const distinctIssues=issues=>[...new Map(issues.map(issue=>[JSON.stringify(issue),issue])).values()];
const add=(totals,id,quantity)=>totals.set(id,(totals.get(id)||0)+quantity);
const sameContents=(first,second)=>Boolean(second&&first.size===second.size
 &&[...first].every(([id,qty])=>Math.abs(qty-(second.get(id)??Infinity))<=tolerance));

function makeGraph(tree,catalog){
 const byId=new Map(tree.stages.map(stage=>[stage.id,stage]));
 const byCatalog=new Map(catalog.map(item=>[item.id,item]));
 const codes=new Map();
 for(const item of catalog)add(codes,item.code.toUpperCase(),1);
 const nodes=new Map(),visiting=new Set();
 function visit(id){
  if(visiting.has(id)||!byId.has(id))return null;
  if(nodes.has(id))return nodes.get(id);
  visiting.add(id);
  const stage=byId.get(id),leaves=new Map(),direct=new Map(),children=[],reviews=[];
  if(stage.issue||!stage.linked||stage.unit!=='عدد'||!stage.inputs.length){
   reviews.push(reviewIssue(stage,null,stage.issue||(!stage.inputs.length?'ورودی مصوب برای این مرحله ثبت نشده است.'
    :stage.unit&&stage.unit!=='عدد'?'واحد شمارش مرحله با عدد تطبیق ندارد.':'هویت مرحله به مرجع ساخت متصل نیست.')));
  }
  for(const input of stage.inputs){
   // Deferred labels remain in the BOM and are supplied outside this operation.
   if(input.kind==='qc'||input.deferred)continue;
   if(!Number.isFinite(input.quantity)||input.quantity<0||input.quantity>Number.MAX_SAFE_INTEGER){
    reviews.push(reviewIssue(stage,input,'ضریب مصرف این ورودی در مرجع ساخت معتبر نیست.'));
    continue;
   }
   if(input.quantity===0)continue;
   if(input.kind==='raw'){
    const part=byCatalog.get(input.catalogItemId);
    if(input.review||!part||part.code!==input.code||part.baseUnit!==input.unit||codes.get(part.code.toUpperCase())!==1){
     reviews.push(reviewIssue(stage,input,part&&part.code===input.code&&part.baseUnit!==input.unit
      ?'واحد ورودی در مرجع ساخت با واحد پایهٔ کاتالوگ تطبیق ندارد.'
      :'ورودی خام به یک کد یکتای فعال در کاتالوگ متصل نیست.'));
     continue;
    }
    add(direct,part.id,input.quantity);
    add(leaves,part.id,input.quantity);
    continue;
   }
   const child=input.childId&&visit(input.childId);
   if(!child||input.review||input.unit!=='عدد'||!Number.isSafeInteger(input.quantity)){
    reviews.push(reviewIssue(stage,input,!child||input.review
     ?'این زیرمرحله در مسیر مجاز محصول با مرجع ساخت قابل تطبیق نیست.'
     :'واحد یا ضریب شمارشی زیرمرحله معتبر نیست.'));
    continue;
   }
   children.push({node:child,quantity:input.quantity});
   for(const [part,quantity] of child.leaves)add(leaves,part,quantity*input.quantity);
  }
  if([...leaves.values()].some(qty=>!Number.isFinite(qty)||qty>Number.MAX_SAFE_INTEGER))
   reviews.push(reviewIssue(stage,null,'ضریب تجمیعی قطعات این مرحله خارج از محدودهٔ محاسبه است.'));
  const incomplete=reviews.length>0||children.some(({node})=>node.incomplete);
  visiting.delete(id);
  const node={stage,leaves,direct,children,incomplete,reviews};
  nodes.set(id,node);
  return node;
 }
 const roots=tree.roots.map(visit).filter(Boolean);
 const unanchored=(tree.unanchoredKeys||[]).map(visit).filter(Boolean);
 return {roots,unanchored,nodes};
}

function verifiedStock(candidates,canonicalKey,nodes){
 const rows=new Map(),lots=new Map();
 for(const stock of candidates){
  const stageId=canonicalKey(stock);
  const node=nodes.get(stageId);
  if(!node||stock.warehouse_code!=='WH-ASSEMBLY'||Number(stock.current_qty)===0)continue;
  const {stage,leaves}=node;
  const lot=String(stock.lot_number||'').trim();
  const needsDocumentedContents=receiptBackedMandrel(stock)||(stock.version_id===steelMandrelFlow
   &&/^trocar:ماندرن استیل سایز (?:10|12)$/.test(stock.entity_key));
  const valid=Number.isSafeInteger(Number(stock.current_qty))&&Number(stock.current_qty)>0
   &&Number.isFinite(stock.available)&&stock.unit===stage.unit
   &&(!stage.catalogItemId||stage.catalogItemId===stock.catalog_item_id||(stock.counted_wip&&stageId!==stock.entity_key))
   &&(!lot||traceableLot(lot))
   &&(!needsDocumentedContents||sameContents(leaves,stock.contents))
   &&!stock.recipeRevisionMismatch&&!stock.countLotConflict;
  const row={stock,valid};
  if(!rows.has(stageId))rows.set(stageId,[]);
  rows.get(stageId).push(row);
  if(lot&&stock.unit===stage.unit){
   const key=JSON.stringify([stock.warehouse_id,stageId,lot]);
   const previous=lots.get(key);
   if(previous){previous.valid=false;row.valid=false;}
   lots.set(key,row);
  }
 }
 return rows;
}

function summarizeStageStock(candidates,stageUnit,taken){
 let lotCount=0,lotQty=0,baselineQty=0,availableQty=0,ownReservedQty=0,hasInvalidStock=false;
 for(const {stock,valid} of candidates){
  if(!valid)hasInvalidStock=true;
  const qty=Number(stock.current_qty);
  if(stock.unit===stageUnit&&Number.isFinite(qty)&&qty>0){
   if(String(stock.lot_number||'').trim()) {
    lotCount+=1;
    lotQty+=qty;
   }else{
    baselineQty+=qty;
   }
  }
  if(valid){
   availableQty+=Math.max(0,Math.floor(stock.available+tolerance)-(taken.get(stock.id)?.quantity||0));
   ownReservedQty+=Math.max(0,Math.floor(Number(stock.ownReserved||0)+tolerance));
  }
 }
 return {lotCount,lotQty,baselineQty,onHandQty:lotQty+baselineQty,availableQty,ownReservedQty,hasInvalidStock};
}

function branchPresentation(stageName){
 if(/کانولا/.test(stageName))return {title:'شاخهٔ کانولا',shortTitle:'کانولا',tone:'primary'};
 if(/ماندرن.*استیل/.test(stageName))return {title:'شاخهٔ ماندرن استیل',shortTitle:'ماندرن استیل',tone:'steel'};
 if(/ماندرن.*پلی\s*کربنات/.test(stageName))return {title:'شاخهٔ ماندرن پلی‌کربنات',shortTitle:'ماندرن پلی‌کربنات',tone:'steel'};
 if(/ماندرن/.test(stageName))return {title:'شاخهٔ ماندرن',shortTitle:'ماندرن',tone:'steel'};
 if(/التراسونیک|اولتراسونیک/.test(stageName))return {title:'شاخهٔ التراسونیک',shortTitle:'التراسونیک',tone:'primary'};
 return {title:'شاخهٔ '+stageName,shortTitle:stageName,tone:'primary'};
}

function resolveStageStatus({stageUncertain,need,unmet,hasChildren,coveredQty}){
 if(stageUncertain)return 'uncertain';
 if(need===0)return 'no_new_need';
 if(unmet===0)return 'full_coverage';
 if(hasChildren)return coveredQty>0?'partial_cascade':'cascade_to_child';
 return 'build_from_raw';
}

function evaluateStages(roots,target,stages,grouped,conflicting,rawPool,catalog,priorTreeUncertainty){
 const taken=new Map(),uncertainStages=new Map(),ceilings=new Map(),visits=[];
 function walk(node,need,depth,parentStage,edgeMultiplier,effectiveMultiplier,path){
  const {stage,leaves,children}=node;
  const candidates=stages.get(stage.id)||[];
  const stockSummary=summarizeStageStock(candidates,stage.unit,taken);
  const calculationIssues=[...node.reviews];
  const uncertainRaw=(id,part)=>grouped.get(id)?.stockUncertain||
   ((rawPool.get(id)||0)>0&&priorTreeUncertainty?.has(id+'|'+part.baseUnit));
  for(const [id] of node.direct){
   const part=catalog.get(id);
   if(!grouped.has(id)||conflicting.has(id)||uncertainRaw(id,part)){
    const reason=!grouped.has(id)?'این کد در نسخهٔ انتخابی BOM ردیف معتبر مصرف ندارد.'
     :conflicting.has(id)?'ضریب این قطعه با نسخهٔ انتخابی BOM تطبیق ندارد.'
     :'هویت، واحد یا مرجع موجودی این قطعه نیازمند بررسی است.';
    calculationIssues.push(reviewIssue(stage,part,reason));
   }
  }
  if(stockSummary.hasInvalidStock)calculationIssues.push(reviewIssue(stage,null,
   'هویت، واحد، نسخه یا سری ساخت بخشی از موجودی مونتاژ این مرحله قابل تأیید نیست.'));
  if(!leaves.size&&!children.length&&!calculationIssues.length)calculationIssues.push(reviewIssue(stage,null,
   'ورودی خام معتبر برای محاسبهٔ این مرحله پیدا نشد.'));
  if(!Number.isSafeInteger(need)||need<=0){
   if(depth>=0){
    const stageUncertain=stockSummary.hasInvalidStock||node.incomplete||!leaves.size||[...leaves].some(([id])=>!grouped.has(id)||conflicting.has(id));
    visits.push({
     path,readyQty:need===0?0:null,buildableQty:need===0?0:null,unfilledQty:need===0?0:null,rawParts:[],calculationIssues,
     stageKey:stage.id,stageName:stage.name,
     parentStageKey:depth>0?parentStage.id:null,parentStageName:depth>0?parentStage.name:null,
     depth,multiplier:edgeMultiplier,effectiveMultiplier,unit:stage.unit,
     lotCount:stockSummary.lotCount,lotQty:stockSummary.lotQty,baselineQty:stockSummary.baselineQty,
     onHandQty:stockSummary.onHandQty,availableQty:stockSummary.availableQty,_ownReservedQty:stockSummary.ownReservedQty,
     grossNeed:target*effectiveMultiplier,stageNeed:0,
     coveredQty:stageUncertain?null:0,remainingToBuild:stageUncertain?null:0,
     hasChildren:children.length>0,uncertain:stageUncertain,
     status:stageUncertain?'uncertain':'no_new_need',
    });
   }
   for(const {node:child,quantity} of children)walk(child,0,depth+1,stage,quantity,effectiveMultiplier*quantity,[...path,child.stage.id]);
   return {buildableQty:need===0?0:null,covered:0,rawParts:[],calculationIssues};
  }
  let unmet=need;
  // Physical stock exhausted by earlier demand cannot supply an incomplete stage.
  if(candidates.some(({stock,valid})=>!valid||(node.incomplete&&stock.available>0))){
   uncertainStages.set(stage.id,node);
  }
  const canCover=!node.incomplete&&leaves.size&&[...leaves].every(([id])=>grouped.has(id)&&!conflicting.has(id));
  if(canCover){
   for(const {stock,valid} of candidates){
    if(!valid)continue;
    ceilings.set(stock.id,{stock,leaves});
    const prior=taken.get(stock.id);
    const qty=Math.min(unmet,Math.max(0,Math.floor(stock.available+tolerance)-(prior?.quantity||0)));
    if(!qty)continue;
    unmet-=qty;
    if(prior)prior.quantity+=qty;
    else taken.set(stock.id,{stock,stage,leaves,quantity:qty});
   }
  }
  const coveredThisVisit=need-unmet;
  const stockUnknown=uncertainStages.has(stage.id)||(!canCover&&stockSummary.availableQty>0);
  const stageUncertain=stockUnknown||!canCover;
  let row;
  if(depth>=0){
   row={
    path,readyQty:stockUnknown?null:coveredThisVisit,
    stageKey:stage.id,stageName:stage.name,
    parentStageKey:depth>0?parentStage.id:null,parentStageName:depth>0?parentStage.name:null,
    depth,multiplier:edgeMultiplier,effectiveMultiplier,unit:stage.unit,
    lotCount:stockSummary.lotCount,lotQty:stockSummary.lotQty,baselineQty:stockSummary.baselineQty,
    onHandQty:stockSummary.onHandQty,availableQty:stockSummary.availableQty,_ownReservedQty:stockSummary.ownReservedQty,
    grossNeed:target*effectiveMultiplier,stageNeed:need,
    coveredQty:stageUncertain?null:coveredThisVisit,
    remainingToBuild:stageUncertain?null:unmet,
    hasChildren:children.length>0,uncertain:stageUncertain,
    status:resolveStageStatus({stageUncertain,need,unmet,hasChildren:children.length>0,coveredQty:coveredThisVisit}),
   };
   visits.push(row);
  }
  // Spend each raw balance once in tree order, including packaging inputs.
  // This is a read-only partition of the same pool the supply projection uses.
  const parts=new Map(),limits=[];
  for(const [id,coefficient] of node.direct){
   const part=catalog.get(id),required=unmet*coefficient;
   const verified=grouped.has(id)&&!conflicting.has(id)&&!uncertainRaw(id,part)&&Number.isFinite(required);
   const usable=verified?Math.min(required,rawPool.get(id)||0):null;
   if(usable!==null)rawPool.set(id,Math.max(0,(rawPool.get(id)||0)-usable));
   if(unmet>0){
    parts.set(id,{itemName:part.name,itemCode:part.code,unit:part.baseUnit,source:supplySource(part),
     required:Number.isFinite(required)?required:null,usable,shortage:usable===null?null:Math.max(0,required-usable)});
    limits.push(usable===null?null:Math.floor(usable/coefficient+tolerance));
   }
  }
  for(const {node:child,quantity} of children){
   const result=walk(child,unmet*quantity,depth+1,stage,quantity,effectiveMultiplier*quantity,[...path,child.stage.id]);
   limits.push(result.buildableQty===null||result.covered===null?null:
    Math.floor((result.covered+result.buildableQty)/quantity));
   for(const [id,part] of result.rawParts)mergeRawPart(parts,id,part);
  }
  const cap=Math.min(unmet,...limits.filter(value=>value!==null));
  // A verified zero is decisive even if another input is undocumented.
  const unresolved=calculationIssues.length>0||limits.includes(null);
  const buildableQty=unmet===0?0:cap===0?0:unresolved?null:cap;
  const unfilledQty=stockUnknown||buildableQty===null?null:Math.max(0,unmet-buildableQty);
  if(row)Object.assign(row,{buildableQty,unfilledQty,rawParts:[...parts.values()],calculationIssues});
  return {buildableQty,covered:stockUnknown?null:coveredThisVisit,rawParts:parts,calculationIssues};
 }
 const reviews=[];
 for(const root of roots){
  const isReady=root.stage.kind==='ready';
  const result=walk(root,target,isReady?-1:0,null,1,1,isReady?[]:[root.stage.id]);
  reviews.push(...result.calculationIssues);
 }
 return {taken,uncertainStages,ceilings,visits,reviews};
}

export function mergeRawPart(parts,key,part){
 const previous=parts.get(key);
 if(!previous){parts.set(key,{...part});return;}
 for(const field of ['required','usable','shortage']){
  previous[field]=previous[field]===null||part[field]===null?null:previous[field]+part[field];
 }
}

function groupStageVisits(visits){
 const branches=[];
 for(const row of visits){
  if(row.depth===0)branches.push({rootStage:row,stages:[row]});
  else branches.at(-1)?.stages.push(row);
 }
 return branches;
}

function buildPreproductionDetail({alternatives,cases,unresolvedTreeDemand,reviews}){
 if(!alternatives.length&&!reviews.length)return null;
 const rootNames=alternatives.flat().map(root=>root.stage.name);
 const allCases=cases.map(result=>groupStageVisits(result.visits));
 const signature=branch=>JSON.stringify(branch.stages);
 const first=allCases[0]||[];
 const otherSignatures=allCases.slice(1).map(rows=>new Set(rows.map(signature)));
 const rawBranches=first.filter(branch=>{
  const key=signature(branch);
  return otherSignatures.every(signatures=>signatures.has(key));
 });
 const ambiguous=allCases.some(rows=>rows.length!==rawBranches.length);
 if(ambiguous)reviews=distinctIssues([...reviews,...alternatives.flat().map(({stage})=>
  reviewIssue(stage,null,'چند مسیر ساخت با نسخهٔ انتخابی BOM باقی مانده و پوشش شاخه‌های متفاوت قابل تأیید نیست.'))]);
 const titleCounts=new Map();
 for(const b of rawBranches){
  const meta=branchPresentation(b.rootStage.stageName);
  titleCounts.set(meta.title,(titleCounts.get(meta.title)||0)+1);
 }
 const branches=rawBranches.map(({rootStage,stages})=>{
  const meta=branchPresentation(rootStage.stageName);
  const duplicateTitle=titleCounts.get(meta.title)>1;
  const branchUncertain=stages.some(s=>s.uncertain);
  const coveredTotal=branchUncertain?null:stages.reduce((sum,s)=>sum+(s.coveredQty||0),0);
  const leafRows=stages.filter(s=>!s.hasChildren);
  const remainingRawBuild=branchUncertain?null:(leafRows.length?leafRows:stages.slice(-1)).reduce((sum,s)=>sum+(s.remainingToBuild||0),0);
  return {
   branchKey:rootStage.stageKey,
   branchTitle:duplicateTitle?'شاخهٔ '+rootStage.stageName:meta.title,
   shortTitle:duplicateTitle?rootStage.stageName:meta.shortTitle,
   tone:meta.tone,
   multiplier:rootStage.multiplier,
   totalNeed:rootStage.grossNeed,
   unit:rootStage.unit,
   coveredTotal,
   remainingRawBuild,
   uncertain:branchUncertain,
   stages,
  };
 }).sort((a,b)=>b.multiplier-a.multiplier||a.branchTitle.localeCompare(b.branchTitle,'fa'));
 const allStages=branches.flatMap(b=>b.stages);
 if(!allStages.length&&!reviews.length)return null;
 const anyUncertain=ambiguous||Boolean(unresolvedTreeDemand)||branches.some(b=>b.uncertain);
 const totalCoveredUnits=anyUncertain?null:branches.reduce((sum,b)=>sum+(b.coveredTotal||0),0);
 const totalRemainingRawUnits=anyUncertain?null:branches.reduce((sum,b)=>sum+(b.remainingRawBuild||0),0);
 return {
  rootNames,ambiguous,uncertain:anyUncertain,calculationIssues:reviews,
  summary:{
   stageCount:allStages.length,
   stockedStageCount:allStages.filter(s=>s.onHandQty>0).length,
   coveredStageCount:anyUncertain?0:allStages.filter(s=>(s.coveredQty||0)>0).length,
   totalCoveredUnits,
   totalRemainingRawUnits,
   branchCoverageBreakdown:anyUncertain?[]:branches.map(b=>({
    branchKey:b.branchKey,shortTitle:b.shortTitle,covered:b.coveredTotal||0,remainingRawBuild:b.remainingRawBuild||0,totalNeed:b.totalNeed,
   })),
  },
  branches,
 };
}

function markUncertain(grouped,node){
 const target=node.incomplete?[...grouped.values()]:[...node.leaves.keys()].map(id=>grouped.get(id));
 for(const line of target)if(line)line.treeUncertain=true;
}

/** Net each documented stage before passing its unfilled demand to its children. */
export function applyPlanningTree({tree,catalog,grouped,stock,remainingTarget,canonicalKey,allocations,
 issues,explain,recordPreproduction,rawPool=new Map(),priorTreeUncertainty}) {
 const {roots,unanchored,nodes}=makeGraph(tree,catalog);
 const byCatalog=new Map(catalog.map(part=>[part.id,part]));
 const matching=roots.filter(root=>[...root.leaves].every(([id,qty])=>
  grouped.has(id)&&qty*remainingTarget<=grouped.get(id).required+tolerance));
 const variantMatch=matching.length||roots.length<2||roots.some(root=>root.incomplete)?[]:roots.filter(root=>{
  const exclusive=[...root.leaves].filter(([id,qty])=>
   roots.some(other=>Math.abs((other.leaves.get(id)??-1)-qty)>tolerance));
  return exclusive.length>0&&exclusive.every(([id,qty])=>
   grouped.has(id)&&qty*remainingTarget<=grouped.get(id).required+tolerance);
 });
 const alternatives=tree.anchored?[roots]:(matching.length?matching:variantMatch.length?variantMatch:roots).map(root=>[root]);
 const stages=verifiedStock(stock,canonicalKey,nodes);
 let unresolvedTreeDemand=Boolean(unanchored.length||!alternatives.length);
 for(const node of unanchored){
  if(stages.has(node.stage.id))markUncertain(grouped,node);
 }
 const cases=alternatives.map(selected=>{
  const gross=new Map(),conflicting=new Set();
  for(const root of selected)for(const [id,quantity] of root.leaves)add(gross,id,quantity);
  if(selected.some(root=>root.incomplete)||[...gross.keys()].some(id=>!grouped.has(id)))unresolvedTreeDemand=true;
  for(const [id,qty] of gross){
   const line=grouped.get(id);
   if(!line||qty*remainingTarget<=line.required+tolerance)continue;
   conflicting.add(id);
   if(!line.treeUncertain)issues.push({lineId:line.lineIds[0]||'',itemName:line.itemName,
    reason:'ضریب قطعه در درخت تولید با مقدار نسخهٔ انتخابی BOM تطبیق ندارد.'});
   line.treeUncertain=true;
  }
  return evaluateStages(selected,remainingTarget,stages,grouped,conflicting,new Map(rawPool),byCatalog,priorTreeUncertainty);
 });

 // Actual item IDs are part of the result: equal raw totals can draw different
 // Lots and leave different balances for the next order in the queue.
 const tested=new Map(),uncertainStages=new Map(),ceilings=new Map();
 for(const result of cases){
  for(const [id,allocation] of result.taken)tested.set(id,allocation);
  for(const [id,node] of result.uncertainStages)uncertainStages.set(id,node);
  for(const [id,ceiling] of result.ceilings)ceilings.set(id,ceiling);
 }
 for(const [id,{stock:s,stage,leaves,quantity}] of tested){
  if(!cases.every(result=>result.taken.get(id)?.quantity===quantity)){
   unresolvedTreeDemand=true;
   for(const part of leaves.keys())grouped.get(part).treeUncertain=true;
   continue;
  }
  allocations.push({itemId:id,warehouseId:s.warehouse_id,catalogItemId:s.catalog_item_id||'',
   itemName:s.item_name,unit:s.unit,quantity,kind:stage.kind,entityKey:s.entity_key,available:s.available});
  for(const [part,coefficient] of leaves){
   const covered=quantity*coefficient;
   grouped.get(part).moduleOffset+=covered;
   explain(part,s.warehouse_code,stage.kind,covered);
  }
 }
 for(const [id,{stock:s,leaves}] of ceilings){
  for(const [part,coefficient] of leaves)recordPreproduction(part,id,Number(s.current_qty)*coefficient);
 }
 for(const node of uncertainStages.values()){
  markUncertain(grouped,node);
  issues.push({lineId:'',itemName:node.stage.name,
   reason:'هویت، واحد، نسخه یا Lot بخشی از موجودی این مرحله قطعی نیست؛ پوشش پیش‌تولید نامشخص است.'});
 }
 if(unresolvedTreeDemand){
  issues.push({lineId:'',itemName:alternatives[0]?.[0]?.stage.name||'درخت تولید',
   reason:'مسیر یا شناسنامهٔ بخشی از تقاضای درخت تولید قطعی نیست؛ پوشش این محاسبه کامل نیست.'});
 }
 const reviews=distinctIssues([
  ...cases.flatMap(result=>result.reviews),
  ...cases.flatMap(result=>result.visits.filter(row=>row.stageNeed>0).flatMap(row=>row.calculationIssues)),
  ...unanchored.map(({stage})=>reviewIssue(stage,null,'برای این مرحله ریشهٔ مجاز در مسیر ساخت محصول یافت نشد.')),
 ]);
 const preproduction=buildPreproductionDetail({alternatives,cases,unresolvedTreeDemand,reviews});
 return {unresolvedTreeDemand,preproduction};
}
