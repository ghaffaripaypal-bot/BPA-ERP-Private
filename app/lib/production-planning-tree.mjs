import {traceableLot} from './factory-integrity.mjs';
import {receiptBackedMandrel} from './mandrel-receipt-contents.mjs';
import {steelMandrelFlow} from './steel-mandrel-pin.mjs';

const tolerance=1e-7;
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
  const stage=byId.get(id),leaves=new Map(),children=[];
  let incomplete=Boolean(stage.issue||!stage.linked||stage.unit!=='عدد'||!stage.inputs.length);
  for(const input of stage.inputs){
   // Deferred labels remain in the BOM and are supplied outside this operation.
   if(input.kind==='qc'||input.deferred)continue;
   if(!Number.isFinite(input.quantity)||input.quantity<0||input.quantity>Number.MAX_SAFE_INTEGER){incomplete=true;continue;}
   if(input.quantity===0)continue;
   if(input.kind==='raw'){
    const part=byCatalog.get(input.catalogItemId);
    if(input.review||!part||part.code!==input.code||part.baseUnit!==input.unit||codes.get(part.code.toUpperCase())!==1){
     incomplete=true;
     continue;
    }
    add(leaves,part.id,input.quantity);
    continue;
   }
   const child=input.childId&&visit(input.childId);
   if(!child||input.review||input.unit!=='عدد'||!Number.isSafeInteger(input.quantity)){
    incomplete=true;
    continue;
   }
   children.push({node:child,quantity:input.quantity});
   incomplete ||= child.incomplete;
   for(const [part,quantity] of child.leaves)add(leaves,part,quantity*input.quantity);
  }
  incomplete ||= [...leaves.values()].some(qty=>!Number.isFinite(qty)||qty>Number.MAX_SAFE_INTEGER);
  visiting.delete(id);
  const node={stage,leaves,children,incomplete};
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
   &&!stock.recipeRevisionMismatch;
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

function evaluateStages(roots,target,stages,grouped,conflicting){
 const taken=new Map(),uncertainStages=new Map(),ceilings=new Map();
 function walk(node,need){
  if(!Number.isSafeInteger(need)||need<=0)return;
  const {stage,leaves,children}=node;
  let unmet=need;
  const candidates=stages.get(stage.id)||[];
  // Physical stock exhausted by earlier demand cannot supply an incomplete stage.
  if(candidates.some(({stock,valid})=>!valid||(node.incomplete&&stock.available>0))){
   uncertainStages.set(stage.id,node);
  }
  if(!node.incomplete&&leaves.size&&[...leaves].every(([id])=>grouped.has(id)&&!conflicting.has(id))){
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
  for(const {node:child,quantity} of children)walk(child,unmet*quantity);
 }
 for(const root of roots)walk(root,target);
 return {taken,uncertainStages,ceilings};
}

function markUncertain(grouped,node){
 const target=node.incomplete?[...grouped.values()]:[...node.leaves.keys()].map(id=>grouped.get(id));
 for(const line of target)if(line)line.treeUncertain=true;
}

/** Net each documented stage before passing its unfilled demand to its children. */
export function applyPlanningTree({tree,catalog,grouped,stock,remainingTarget,canonicalKey,allocations,
 issues,explain,recordPreproduction}) {
 const {roots,unanchored,nodes}=makeGraph(tree,catalog);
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
  return evaluateStages(selected,remainingTarget,stages,grouped,conflicting);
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
 return {unresolvedTreeDemand};
}
