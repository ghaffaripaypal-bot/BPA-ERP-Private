import {applyPlanningColorPool,isCatalogProductionColor,isGenericPlanningColor,planningStaplerSources} from './planning-generic-inputs.mjs';
import {steelMandrelContents,steelMandrelFlow} from './steel-mandrel-pin.mjs';
import {productionSupplyQueue} from './production-supply-priority.mjs';
import {safeBomAmount} from './bom-amount.mjs';
import {isAuthenticityBomLine} from './bom-authenticity-policy.mjs';
import {traceableLot} from './factory-integrity.mjs';
import {assemblyRouteOptions,readAssemblyOperationalDefinitionTree} from './assembly-flow.mjs';
import {ambiguousCountLot,assemblyRawStockSql,countedWipMatchSqlFor} from './assembly-stock-stage.mjs';
import {activeModuleRecordSql} from './module-cancellation-state.mjs';
import {applyPlanningTree} from './production-planning-tree.mjs';
import {operationalSupplyWarehouseCodes,summarizeSupply} from './production-supply-summary.mjs';
import {resolveApprovedAssemblyIdentity} from './assembly-source-approvals.mjs';
import {approvedBomSource} from './bom-source-approvals.mjs';
import {readMandrelReceiptContents,receiptBackedMandrel} from './mandrel-receipt-contents.mjs';
import {compareExactQuantity,exactQuantitySum,positiveQuantityDifference} from './purchase-receipts.mjs';
const tolerance=1e-7;
const nameKey=value=>String(value||'').normalize('NFKC').replace(/[يى]/g,'ی').replace(/ك/g,'ک').trim().replace(/\s+/g,' ');
const operationalStockFilter="AND w.code IN ("+operationalSupplyWarehouseCodes.map(code=>"'"+code+"'").join(',')+")";
const all=async(db,q,...args)=>(await db.prepare(q).bind(...args).all()).results;
const guard=db=>db.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json('PRODUCTION_RESERVATION_CONFLICT') END");
export async function supplyInstalled(db){return Boolean(await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='production_stock_allocations'").first());}
export async function supplyOrder(db,value){
 const o=typeof value==='object'?value:await db.prepare('SELECT * FROM production_orders WHERE id=? OR order_code=?').bind(value,value).first();
 if(!o)throw Error('دستور تولید پیدا نشد.');
 return{id:o.id,orderCode:o.orderCode??o.order_code,productName:o.productName??o.product_name,bomRevisionId:o.bomRevisionId??o.bom_revision_id,bomRevisionNo:o.bomRevisionNo??o.bom_revision_no,targetCount:Number(o.targetCount??o.target_count),workDate:o.workDate??o.work_date,status:o.status||'released',planId:o.planId??o.plan_id};
}
export function createSupplyReadCache(){
 return {rawStock:new Map(),orphanedStock:undefined,installed:undefined,catalog:undefined,colorMembers:undefined,allCatalog:undefined,bomLinked:undefined,washes:undefined,
  assemblyOptions:new Map(),assemblyEntities:new Map(),assemblyEdges:new Map(),bomLines:new Map(),bomRevisionNo:new Map(),mandrelContents:new Map(),planningTrees:new Map()};
}
async function cachedInstalled(db,cache){
 if(!cache)return supplyInstalled(db);
 if(cache.installed===undefined)cache.installed=await supplyInstalled(db);
 return cache.installed;
}
const outstandingExact=hold=>positiveQuantityDifference(hold.quantity,hold.fulfilled_qty);
function exactStockReservations(raw,stock,excludeOrderId,pending){
 const holds=raw.holds.filter(row=>row.item_id===stock.id);
 const own=holds.filter(row=>row.source_id===excludeOrderId).map(outstandingExact);
 const consumed=raw.restored.filter(row=>row.item_id===stock.id).map(row=>row.quantity);
 const allocated=exactQuantitySum(holds.filter(row=>row.source_id!==excludeOrderId).map(outstandingExact));
 const key=stock.warehouse_id+'|'+stock.catalog_item_id;
 const legacy=pending.get(key)||'0';
 const space=positiveQuantityDifference(stock.current_qty,allocated);
 const assigned=compareExactQuantity(space,legacy)<0?space:legacy;
 pending.set(key,positiveQuantityDifference(legacy,assigned));
 const reservedExact=exactQuantitySum([allocated,assigned]);
 return {...stock,reserved:Number(reservedExact),reservedExact,
  ownReserved:Number(exactQuantitySum([...own,...consumed])),
  available:Number(positiveQuantityDifference(stock.current_qty,reservedExact))};
}
function applyReservationStock(raw,excludeOrderId,exactStockCatalogId,projection){
 if(raw.simple)return raw.stocks;
 const pending=new Map(raw.pending),pendingExact=new Map();
 if(exactStockCatalogId){
  for(const row of raw.legacy){
   if(row.catalog_item_id!==exactStockCatalogId)continue;
   const key=row.warehouse_id+'|'+row.catalog_item_id;
   pendingExact.set(key,exactQuantitySum([pendingExact.get(key)||'0',outstandingExact(row)]));
  }
 }
 return raw.stocks.map(s=>{
  if(exactStockCatalogId&&s.catalog_item_id===exactStockCatalogId)return exactStockReservations(raw,s,excludeOrderId,pendingExact);
  const mine=raw.holds.filter(r=>r.item_id===s.id&&r.source_id===excludeOrderId).reduce((n,r)=>n+Math.max(0,r.quantity-r.fulfilled_qty),0);
  let reserved=raw.holds.filter(r=>r.item_id===s.id&&r.source_id!==excludeOrderId).reduce((n,r)=>n+Math.max(0,r.quantity-r.fulfilled_qty),0);
  // An unbound hold must use the same free lots for every order, including
  // the one entitled to a separate, lot-bound reservation.
  const k=s.warehouse_id+'|'+(s.catalog_item_id||s.item_name),old=Math.min(Math.max(0,Number(s.current_qty)-reserved-(projection?mine:0)),pending.get(k)||0);pending.set(k,Math.max(0,(pending.get(k)||0)-old));reserved+=old;
  const ownRestored=raw.restored.filter(r=>r.item_id===s.id).reduce((n,r)=>n+Number(r.quantity),0);
  return{...s,reserved,ownReserved:mine+ownRestored,available:Math.max(0,Number(s.current_qty)-reserved)};
 });
}
export async function reservationStock(db,{excludeOrderId='',restoredRecordId='',stockScope='operational',cache,exactStockCatalogId,planningStock=false,reservationConflicts}={}){
 const key=stockScope+'|'+restoredRecordId+'|'+planningStock;
 let raw=cache?.rawStock.get(key);
 if(!raw){
  const stocks=await all(db,`SELECT i.*,w.code warehouse_code,s.entity_key,s.version_id,e.kind flow_kind,m.work_order source_work_order,m.product_name source_product${planningStock?`,m.id source_record_id, ${assemblyRawStockSql} raw_eligible, (${countedWipMatchSqlFor('i','e')}) counted_wip,
  CASE WHEN json_valid(d.details_json) THEN COALESCE(json_extract(d.details_json,'$.assemblyRecipeRevisionId'),'') WHEN d.record_id IS NOT NULL THEN 1 ELSE '' END source_recipe_revision`:''} FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id LEFT JOIN assembly_flow_stock_entities s ON s.item_id=i.id LEFT JOIN assembly_flow_entities e ON e.version_id=s.version_id AND e.entity_key=s.entity_key LEFT JOIN module_records m ON m.id=CASE WHEN substr(i.id,1,7)='ASMOUT-' THEN substr(i.id,8) END ${planningStock?"LEFT JOIN record_operation_details d ON d.record_id=m.id AND d.record_type='module'":''} WHERE w.is_active=1 ${stockScope==='all-active'?"AND w.code <> 'WH-FP'":operationalStockFilter} AND (m.id IS NULL OR m.record_mode='operational') ${planningStock?'AND '+activeModuleRecordSql('m.id'):''} ORDER BY i.created_at,i.id`);
  if(!await cachedInstalled(db,cache)) raw={simple:true,stocks:stocks.map(s=>({...s,available:Number(s.current_qty),reserved:0,ownReserved:0}))};
  else{
   const holds=await all(db,`SELECT r.*,a.item_id,a.unit FROM stock_reservations r JOIN production_stock_allocations a ON a.reservation_id=r.id WHERE r.status='active'`);
   const legacy=await all(db,"SELECT * FROM stock_reservations r WHERE status='active' AND NOT EXISTS(SELECT 1 FROM production_stock_allocations a WHERE a.reservation_id=r.id)");
   const conflicts=new Set();
   if(stockScope==='all-active'){
    const byItem=new Map(stocks.map(s=>[s.id,s]));
    for(const r of holds){
     const s=byItem.get(r.item_id);
     if(!s||r.quantity<=r.fulfilled_qty)continue;
     // Both catalog identities are affected, even if the declared item has no stock row.
     if(r.warehouse_id!==s.warehouse_id||r.catalog_item_id!==s.catalog_item_id||r.unit!==s.unit){
      conflicts.add(r.catalog_item_id);
      conflicts.add(s.catalog_item_id);
     }
    }
    const unidentified=legacy.filter(r=>!String(r.catalog_item_id||'').trim()&&r.quantity>r.fulfilled_qty);
    for(const s of stocks)if(unidentified.some(r=>r.warehouse_id===s.warehouse_id&&nameKey(r.item_name)===nameKey(s.item_name)))
     conflicts.add(s.catalog_item_id);
   }
   const pending=new Map();for(const r of legacy){const k=r.warehouse_id+'|'+(r.catalog_item_id||r.item_name);pending.set(k,(pending.get(k)||0)+Math.max(0,r.quantity-r.fulfilled_qty));}
   const restored=restoredRecordId?await all(db,'SELECT u.*,a.item_id FROM production_reservation_usage u JOIN production_stock_allocations a ON a.reservation_id=u.reservation_id WHERE u.record_id=? AND u.reversed=0',restoredRecordId):[];
   raw={simple:false,stocks,holds,legacy,conflicts,pending:[...pending],restored};
  }
  cache?.rawStock.set(key,raw);
 }
 if(reservationConflicts)for(const id of raw.conflicts||[])reservationConflicts.add(id);
 return applyReservationStock(raw,excludeOrderId,exactStockCatalogId,stockScope==='all-active');
}
function otherVariantReason(stageName,preproduction){
 if(/پلی\s*کربنات/.test(stageName))return 'گونهٔ پلی‌کربنات (غیرهم‌گونه با BOM انتخابی)';
 if(/استیل/.test(stageName))return 'گونهٔ استیل (غیرهم‌گونه با BOM انتخابی)';
 if(/ولو\s*(?:4|چهار)\s*تکه/.test(stageName))return 'گونهٔ ولو چهارتکه (غیرهم‌گونه با BOM انتخابی)';
 if(/ولو\s*(?:یک|1)\s*تکه/.test(stageName))return 'گونهٔ ولو یک‌تکه (غیرهم‌گونه با BOM انتخابی)';
 if(/ماژول\s*1\s*سایز/.test(stageName)&&preproduction?.branches?.some(b=>/استیل/.test(b.branchTitle)))
  return 'گونهٔ پلی‌کربنات (غیرهم‌گونه با BOM انتخابی)';
 return 'گونهٔ دیگر همین محصول (خارج از مسیر BOM انتخابی)';
}

function collectOtherAssemblyStock({stocks,eligibleModules,preproduction,options,allowed,byKey,canonicalKey,allocations}){
 const activeStageKeys=new Set((preproduction?.branches||[]).flatMap(b=>b.stages.map(s=>s.stageKey)));
 const allocatedReadyIds=new Set(allocations.filter(a=>a.kind==='ready').map(a=>a.itemId));
 const grouped=new Map();
 const addRow=(key,entity,stock,category,shortTag,reason)=>{
  const qty=Number(stock.current_qty);
  if(!Number.isSafeInteger(qty)||qty<=0||stock.unit!==entity.unit)return;
  const entry=grouped.get(key)||{stageKey:key,stageName:entity.name,unit:entity.unit,lotCount:0,lotQty:0,baselineQty:0,onHandQty:0,category,shortTag,reason};
  if(String(stock.lot_number||'').trim()){entry.lotCount+=1;entry.lotQty+=qty;}
  else{entry.baselineQty+=qty;}
  entry.onHandQty=entry.lotQty+entry.baselineQty;
  grouped.set(key,entry);
 };
 for(const s of stocks){
  if(s.warehouse_code!=='WH-ASSEMBLY'||s.version_id!==options.versionId||allocatedReadyIds.has(s.id))continue;
  const key=canonicalKey(s),entity=byKey.get(key);
  if(!allowed.has(key)||entity?.kind!=='ready')continue;
  addRow(key,entity,s,'ready_packaging','بسته‌بندی','محصول بسته‌بندی‌شده در مونتاژ (صرفاً جهت رویت؛ از ابلاغ جدید کسر نمی‌شود)');
 }
 if(preproduction&&!preproduction.ambiguous&&activeStageKeys.size>0){
  for(const s of eligibleModules){
   const key=canonicalKey(s),entity=byKey.get(key);
   if(!entity||entity.kind!=='module'||!allowed.has(key)||activeStageKeys.has(key))continue;
   addRow(key,entity,s,'other_variant','گونهٔ دیگر',otherVariantReason(entity.name,preproduction));
  }
 }
 return [...grouped.values()].sort((a,b)=>(a.category==='ready_packaging'?0:1)-(b.category==='ready_packaging'?0:1)||a.stageName.localeCompare(b.stageName,'fa'));
}

/** @param {{virtualUsed?:Map<string,number>,priorTreeUncertainty?:Set<string>,warehouseIds?:string[]|null,stockScope?:'operational'|'all-active',monthlyDemand?:boolean,planSourceReview?:boolean,explainCoverage?:boolean,cache?:ReturnType<typeof createSupplyReadCache>}} supplyOptions */
export async function supplyForOrder(db,value,supplyOptions={}){
 const {virtualUsed=new Map(),priorTreeUncertainty,warehouseIds=null,stockScope='operational',monthlyDemand=false,planSourceReview=false,explainCoverage=false,cache}=supplyOptions;
 const planningInputs=stockScope==='all-active'&&planSourceReview;
 const revisionRow=await cachedInstalled(db,cache)?await db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').first():null,readRevision=revisionRow?.revision??0;
 const order=await supplyOrder(db,value);
 const catalog=cache?(cache.catalog??=await all(db,'SELECT id,code,name,category,base_unit baseUnit FROM inventory_catalog WHERE is_active=1')):await all(db,'SELECT id,code,name,category,base_unit baseUnit FROM inventory_catalog WHERE is_active=1');
 const linked=cache?(cache.bomLinked??=(await all(db,'PRAGMA table_info(bom_lines)')).some(c=>c.name==='catalog_item_id')):(await all(db,'PRAGMA table_info(bom_lines)')).some(c=>c.name==='catalog_item_id');
 const bomKey=order.bomRevisionId+'|'+(linked?1:0);
 const source=cache?.bomLines.has(bomKey)?cache.bomLines.get(bomKey):(await all(db,`SELECT b.id,b.bom_revision_id bomRevisionId,b.section,b.item_name itemName,b.item_code itemCode,${linked?'b.catalog_item_id':"''"} catalogItemId,b.quantity,b.unit,b.notes,p.policy el009LinePolicy FROM bom_lines b LEFT JOIN el009_line_policy p ON p.line_id=b.id WHERE b.bom_revision_id=? ORDER BY b.id`,order.bomRevisionId));
 if(cache&&!cache.bomLines.has(bomKey))cache.bomLines.set(bomKey,source);
 const revision=cache?.bomRevisionNo.has(order.bomRevisionId)?cache.bomRevisionNo.get(order.bomRevisionId):await db.prepare('SELECT r.revision_no,p.code product_code FROM bom_revisions r LEFT JOIN products p ON p.id=r.product_id WHERE r.id=?').bind(order.bomRevisionId).first();
 if(cache&&!cache.bomRevisionNo.has(order.bomRevisionId))cache.bomRevisionNo.set(order.bomRevisionId,revision);
 if(!revision||Number(revision.revision_no)!==order.bomRevisionNo)throw Error('نسخهٔ BOM ابلاغ‌شده معتبر نیست.');
 const produced=monthlyDemand?{qty:0}:await db.prepare("SELECT COALESCE(SUM(total_count),0) qty FROM workflow_records WHERE form_type='production' AND result<>'cancelled' AND work_order_code IN (?,?)").bind(order.orderCode,order.id).first();
 // Request-local only: repeated orders may share a route, never an allocation.
 const options=cache?.assemblyOptions.get(order.productName)??await assemblyRouteOptions(db,order.productName);
 cache?.assemblyOptions.set(order.productName,options);
 const rawCatalog=options.active?(cache?(cache.allCatalog??=await all(db,'SELECT id,code,base_unit,is_active FROM inventory_catalog')):await all(db,'SELECT id,code,base_unit,is_active FROM inventory_catalog')):[];
 const entities=options.active?cache?.assemblyEntities.get(options.versionId)??(await all(db,'SELECT * FROM assembly_flow_entities WHERE version_id=?',options.versionId)).map(e=>resolveApprovedAssemblyIdentity(e,rawCatalog)):[];
 const edges=options.active?cache?.assemblyEdges.get(options.versionId)??await all(db,'SELECT * FROM assembly_flow_inputs WHERE version_id=?',options.versionId):[];
 if(options.active){
  cache?.assemblyEntities.set(options.versionId,entities);
  cache?.assemblyEdges.set(options.versionId,edges);
 }
 const reviewCounts=stockScope==='all-active'&&entities.some(e=>e.stock_status==='approved_count_baseline'||e.stock_status==='approved_count_addendum');
 const flow={entities,edges};
 const catalogById=new Map(catalog.map(item=>[item.id,item]));
 const currentSource=source.filter(line=>{
  const identity=catalogById.get(line.catalogItemId);
  return !isAuthenticityBomLine({...line,catalogCode:identity?.code,catalogName:identity?.name});
 });
 const resolvedSource=planningInputs?planningStaplerSources(revision.product_code,currentSource,catalog,flow):currentSource;
 const approved=approvedBomSource(order,resolvedSource,catalog,flow);
 const colorSource=planningInputs?approved.lines.filter(isGenericPlanningColor):[];
 const remainingTarget=Math.max(0,order.targetCount-Number(produced?.qty||0)),issues=[...approved.issues],grouped=new Map(),ambiguous=new Set();
 for(const line of approved.lines){if(colorSource.includes(line))continue;if(line.sourceIssue){issues.push({lineId:line.id,itemName:line.itemName,reason:line.sourceIssue});continue;}if(line.moduleReference)continue;const matches=line.catalogItemId?catalog.filter(c=>c.id===line.catalogItemId):catalog.filter(c=>line.itemCode&&c.code.toUpperCase()===line.itemCode.toUpperCase());const c=matches.length===1?matches[0]:null;
  const checked=safeBomAmount({...line,productName:order.productName,catalogItemId:c?.id||''},catalog);
  if(!c||!checked.valid){if(c)ambiguous.add(c.id);issues.push({lineId:line.id,itemName:line.itemName,reason:!c?'کد کالا به‌طور یکتا به کاتالوگ متصل نیست.':checked.reason});continue;}
  if(!checked.amount)continue;
  const r=grouped.get(c.id)||{catalogItemId:c.id,itemCode:c.code,itemName:c.name,unit:c.baseUnit,required:0,moduleOffset:0,rawRequired:0,allocated:0,stock:0,reserved:0,shortage:0,lineIds:[]};r.required+=checked.amount*line.stageMultiplier*remainingTarget;r.lineIds.push(line.id);grouped.set(c.id,r);
 }
 for(const id of ambiguous)grouped.delete(id);
 if(!currentSource.length)issues.push({lineId:'',itemName:order.productName,reason:'BOM ابلاغ‌شده ردیف مصرف ندارد.'});
 const reservationConflicts=new Set();
 const stocks=(await reservationStock(db,{reservationConflicts,excludeOrderId:monthlyDemand?'':order.id,stockScope,cache,planningStock:planningInputs||reviewCounts})).filter(s=>!warehouseIds||warehouseIds.includes(s.warehouse_id)).map(s=>({...s,available:Math.max(0,s.available-(virtualUsed.get(s.id)||0))})),allocations=[];
 if(stockScope==='all-active'){
  const names=new Map(),lotRows=new Map(),stockIssueKeys=new Set();
  for(const line of grouped.values()){
   const key=nameKey(line.itemName);
   const matching=names.get(key)||[];
   matching.push(line);names.set(key,matching);
  }
  const uncertain=(line,reason)=>{
   const key=JSON.stringify([line.catalogItemId,reason]);
   if(stockIssueKeys.has(key))return;
   line.stockUncertain=true;
   stockIssueKeys.add(key);
   issues.push({lineId:line.lineIds[0]||'',itemName:line.itemName,reason});
  };
  for(const line of grouped.values())if(reservationConflicts.has(line.catalogItemId))
   uncertain(line,'هویت کالا، انبار یا واحد رزرو با موجودی قابل تطبیق نیست؛ کسری این قطعه نامشخص است.');
  for(const s of stocks){
   if((planningInputs?!s.raw_eligible:s.flow_kind&&s.flow_kind!=='raw')||Number(s.current_qty)===0)continue;
   if(!String(s.catalog_item_id||'').trim())for(const line of names.get(nameKey(s.item_name))||[]){
    uncertain(line,'یک ردیف موجودی هم‌نام، شناسهٔ کالای قطعی ندارد؛ کسری این قطعه نامشخص است.');
   }
   const line=grouped.get(s.catalog_item_id);
   if(!line)continue;
   if(Number(s.current_qty)<0){s.supplyIneligible=true;uncertain(line,'موجودی منفی این قطعه نیازمند بررسی است؛ کسری قطعی نیست.');continue;}
   if(!Number.isFinite(Number(s.current_qty))||s.unit!==line.unit){
    if(planningInputs)s.supplyIneligible=true;
    uncertain(line,'مقدار یا واحد موجودی قطعه با واحد پایهٔ BOM تطبیق ندارد؛ کسری این قطعه نامشخص است.');
    continue;
   }
   const lot=String(s.lot_number||'').trim();
   // Blank Lots are allowed for historical quantity-only stock. An explicit
   // but unresolved Lot or duplicate named Lot in the same physical scope is ambiguous.
   if(lot){
    const key=JSON.stringify([s.warehouse_id,line.catalogItemId,s.unit,lot,s.supplier||'']);
    const previous=lotRows.get(key);
    if(!traceableLot(lot)||previous){
     if(planningInputs){
      s.supplyIneligible=true;
      if(previous)previous.supplyIneligible=true;
     }
     uncertain(line,'ردیابی Lot موجودی این قطعه در انبار قطعی نیست؛ کسری این قطعه نامشخص است.');
    }
    lotRows.set(key,s);
   }
  }
  if(!warehouseIds){
   const query=`SELECT i.catalog_item_id,i.item_name FROM inventory_items i
    LEFT JOIN warehouses w ON w.id=i.warehouse_id WHERE w.id IS NULL AND i.current_qty<>0`;
   const orphaned=cache?(cache.orphanedStock??=await all(db,query)):await all(db,query);
   for(const s of orphaned){
    const line=grouped.get(s.catalog_item_id);
    const matches=line?[line]:!String(s.catalog_item_id||'').trim()?names.get(nameKey(s.item_name))||[]:[];
    for(const match of matches)uncertain(match,'مرجع انبار یکی از ردیف‌های موجودی این قطعه معتبر نیست؛ کسری این قطعه نامشخص است.');
   }
  }
 }
 const preproductionCeilings=new Map(),coverageByCatalog=new Map();
 function explain(catalogItemId,warehouseCode,kind,quantity){
  if(!explainCoverage||quantity<=0)return;
  const coverage=coverageByCatalog.get(catalogItemId)||new Map(),key=JSON.stringify([warehouseCode,kind]);
  const row=coverage.get(key)||{warehouseCode,kind,quantity:0};row.quantity+=quantity;
  coverage.set(key,row);coverageByCatalog.set(catalogItemId,coverage);
 }
 function recordPreproduction(catalogItemId,itemId,quantity){
  if(stockScope!=='all-active'||quantity<=0)return;
  const ceiling=preproductionCeilings.get(catalogItemId)||new Map();
  ceiling.set(itemId,quantity);preproductionCeilings.set(catalogItemId,ceiling);
 }
 const allowed=new Set(options.routes.map(r=>r.entityKey));
 const byKey=new Map(entities.map(e=>[e.entity_key,e]));
 const clipPress=options.clipPress;
 const allowedNames=new Map();
 if(planningInputs||reviewCounts){
  for(const entity of entities){
   if(!allowed.has(entity.entity_key)||entity.kind!=='module')continue;
   const key=JSON.stringify([entity.family,entity.name,entity.unit]);
   allowedNames.set(key,allowedNames.has(key)?null:entity.entity_key);
  }
 }
 const canonicalKey=s=>{
  const entity=byKey.get(s.entity_key);
  if(clipPress&&entity?.family==='clips'&&entity.name===clipPress.press.name
   &&(s.entity_key===clipPress.press.entity_key||s.counted_wip))return clipPress.press.entity_key;
  if(!entity||!s.counted_wip||(entity.family==='clips'&&/^ماژول مونتاژ/.test(entity.name)))return s.entity_key;
  return allowedNames.get(JSON.stringify([entity.family,entity.name,entity.unit]))||s.entity_key;
 };
 // Check the physical stage across work orders, before filtering ownership.
 // Assembly cannot draw even the current order's held module stock.
 const countedStages=new Set();
 if(reviewCounts){
  const stages=new Map();
  for(const s of stocks){
   if(s.warehouse_code!=='WH-ASSEMBLY'||s.version_id!==options.versionId||s.flow_kind!=='module'||Number(s.current_qty)<=0)continue;
   const key=canonicalKey(s);
   if(!allowed.has(key))continue;
   if(!stages.has(key))stages.set(key,[]);
   stages.get(key).push(s);
   if(s.counted_wip)countedStages.add(key);
  }
  for(const key of countedStages){
   const rows=stages.get(key);
   for(const s of rows){
    if(s.counted_wip&&ambiguousCountLot(s,rows))s.countLotConflict=true;
    if(s.ownReserved){
     s.available=Math.max(0,s.available-s.ownReserved);
     s.reserved+=s.ownReserved;
     s.ownReserved=0;
    }
   }
  }
 }
 const useTree=planningInputs||countedStages.size>0;
 const ownStageStock=s=>!s.source_work_order||(!monthlyDemand&&[order.id,order.orderCode].includes(s.source_work_order));
 const treeKey=order.productName+'|'+order.bomRevisionId;
 const packaging=options.routes.some(route=>route.group==='packaging');
 const anchored=[...new Set(resolvedSource.map(line=>line.planningTreeRoot).filter(key=>allowed.has(key)))];
 let tree=null;
 if(useTree&&remainingTarget>0&&(packaging||anchored.length)){
  tree=cache?.planningTrees.get(treeKey);
  if(!tree){
   // Both issued demand and an announcement preview use the work-order recipe,
   // which is the base route with approved overlays and the selected exact BOM.
   tree=await readAssemblyOperationalDefinitionTree(db,order.productName,{flow:options,bomRevisionId:order.bomRevisionId});
   if(!packaging)tree={...tree,roots:anchored,anchored:true};
   cache?.planningTrees.set(treeKey,tree);
  }
 }
 if(useTree&&!tree&&remainingTarget>0){
  const nestedStageKeys=new Set(edges.filter(edge=>allowed.has(edge.parent_key)&&allowed.has(edge.component_key)
   &&byKey.get(edge.component_key)?.kind==='module'&&Number(edge.quantity)>0)
   .flatMap(edge=>[edge.parent_key,edge.component_key]));
  const unanchoredKeys=[...new Set(stocks.filter(s=>s.countLotConflict||
   (s.available>0&&s.version_id===options.versionId&&s.warehouse_code==='WH-ASSEMBLY'
    &&nestedStageKeys.has(canonicalKey(s))&&ownStageStock(s))).map(canonicalKey))];
  if(unanchoredKeys.length){
   // The stage links can document which BOM items are affected, even when
   // nothing establishes how many units the product needs from these stages.
   const definition=await readAssemblyOperationalDefinitionTree(db,order.productName,{flow:options,bomRevisionId:order.bomRevisionId});
   tree={...definition,roots:[],unanchoredKeys};
  }
 }
 let readyCount=0,unresolvedPreproduction=false,unresolvedTreeDemand=false,preproduction=null;
 const readyStocks=stocks.filter(s=>!monthlyDemand&&s.flow_kind==='ready'&&[order.id,order.orderCode].includes(s.source_work_order)&&s.source_product===order.productName);
 for(const s of tree?[]:readyStocks){
  if(remainingTarget>0&&Number(s.current_qty)>0)for(const line of grouped.values()){
   recordPreproduction(line.catalogItemId,s.id,line.required*Math.min(1,Math.floor(Number(s.current_qty))/remainingTarget));
  }
  const q=Math.min(Math.floor(s.available),remainingTarget-readyCount);if(q<=0)continue;readyCount+=q;allocations.push({itemId:s.id,warehouseId:s.warehouse_id,catalogItemId:s.catalog_item_id||'',itemName:s.item_name,unit:s.unit,quantity:q,kind:'ready',entityKey:s.entity_key,available:s.available});
  if(explainCoverage)for(const line of grouped.values())explain(line.catalogItemId,s.warehouse_code,'ready',line.required*q/remainingTarget);
 }
 if(readyCount)for(const line of grouped.values())line.moduleOffset=line.required*readyCount/remainingTarget;
 if(options.active){
  function contents(key,seen=new Set()){if(seen.has(key))return null;if(clipPress&&key===clipPress.press.entity_key)return contents(clipPress.assembly.entity_key,new Set([...seen,key]));const e=byKey.get(key);if(!e||e.stock_status!=='linked')return null;if(e.kind==='qc')return new Map();if(e.kind==='raw')return (e.unit==='عدد'||e.unitApproval)&&e.catalog_id?new Map([[e.catalog_id,e.unitApproval?.factor||1]]):null;const children=edges.filter(r=>r.parent_key===key);if(!children.length)return null;const out=new Map();for(const r of children){const sub=contents(r.component_key,new Set([...seen,key]));if(!sub)return null;for(const[c,q]of sub)out.set(c,(out.get(c)||0)+q*Number(r.quantity));}return out;}
  const washed=new Set((cache?(cache.washes??=await all(db,'SELECT item_id FROM assembly_module_washes')):await all(db,'SELECT item_id FROM assembly_module_washes')).map(r=>r.item_id));
  const eligibleModules=stocks.filter(s=>{
   if(((stockScope!=='all-active'||tree)&&s.warehouse_code!=='WH-ASSEMBLY')||(tree&&s.version_id!==options.versionId)||!ownStageStock(s))return false;
   const entity=byKey.get(s.entity_key);
   if(entity?.kind!=='module')return false;
   if(clipPress&&entity.name===clipPress.press.name&&entity.family==='clips'){
    if(s.version_id!==options.versionId||s.warehouse_code!=='WH-ASSEMBLY'||s.unit!==clipPress.press.unit||entity.unit!==s.unit)return false;
    if(s.entity_key===clipPress.press.entity_key)return true;
    const approved=(entity.stock_status==='approved_count_baseline'&&entity.entity_key.startsWith('count-baseline:')&&s.item_category==='assembly_count_baseline')
     ||(entity.stock_status==='approved_count_addendum'&&entity.entity_key.startsWith('count-addendum:')&&s.item_category==='assembly_stock_addendum');
    return approved&&entity.catalog_id===s.catalog_item_id&&catalog.some(c=>c.id===entity.catalog_id&&c.code===entity.catalog_code&&c.baseUnit===s.unit);
   }
   if(!allowed.has(tree?canonicalKey(s):s.entity_key))return false;
   if(clipPress&&s.entity_key===clipPress.assembly.entity_key)return !washed.has(s.id);
   return !(entity.family==='clips'&&/^ماژول مونتاژ/.test(s.item_name)&&s.id.startsWith('ASMOUT-'))||washed.has(s.id);
  });
  const pinOrders=options.versionId===steelMandrelFlow&&eligibleModules.some(s=>s.id.startsWith('ASMOUT-')&&s.entity_key?.startsWith('trocar:ماندرن استیل سایز '))
   ?await all(db,`SELECT 'ASMOUT-'||d.record_id AS item_id,d.details_json FROM record_operation_details d
      JOIN assembly_record_routes r ON r.record_id=d.record_id AND r.version_id=?
      JOIN inventory_items i ON i.id='ASMOUT-'||d.record_id AND i.current_qty>0
      WHERE d.record_type='module' AND r.entity_key LIKE 'trocar:ماندرن استیل سایز %'
       AND json_valid(d.details_json) AND json_type(d.details_json,'$.steelMandrelPin')='object'`,options.versionId):[];
  const pinMarkers=new Map(pinOrders.map(r=>[r.item_id,JSON.parse(r.details_json).steelMandrelPin]));
  const candidateStock=eligibleModules.filter(s=>tree?Number(s.current_qty)!==0:s.available>0||(stockScope==='all-active'&&Number(s.current_qty)>0));
  const receiptStock=stockScope==='all-active'?candidateStock.filter(receiptBackedMandrel):[];
  const byReceipt=receiptStock.length?await readMandrelReceiptContents(db,receiptStock,rawCatalog,cache?.mandrelContents):new Map();
  const documentedModules=candidateStock.map(s=>({...s,contents:byReceipt.has(s.id)?byReceipt.get(s.id)
   :steelMandrelContents(contents(clipPress&&byKey.get(s.entity_key)?.name===clipPress.press.name?clipPress.press.entity_key:s.entity_key),s.entity_key,pinMarkers.get(s.id))}));
  if(tree){
   const rawPool=new Map();
   for(const s of stocks){
    const line=grouped.get(s.catalog_item_id);
    if(line&&line.unit===s.unit&&s.raw_eligible&&!s.supplyIneligible)
     rawPool.set(line.catalogItemId,(rawPool.get(line.catalogItemId)||0)+s.available);
   }
   const graphStock=[...documentedModules,...readyStocks.filter(s=>s.version_id===options.versionId)]
    .map(s=>({...s,recipeRevisionMismatch:Boolean(s.source_recipe_revision)||(s.id.startsWith('ASMOUT-')&&!s.source_record_id)}));
   ({unresolvedTreeDemand,preproduction}=applyPlanningTree({tree,catalog,grouped,stock:graphStock,remainingTarget,canonicalKey,
    allocations,issues,explain,recordPreproduction,rawPool,priorTreeUncertainty}));
  }else{
  const moduleCandidates=documentedModules.filter(s=>s.available>0);
  if(stockScope==='all-active')for(const s of documentedModules){
   if(s.contents?.size&&[...s.contents].every(([c])=>grouped.has(c))&&s.unit===byKey.get(s.entity_key)?.unit){
    for(const [c,quantity] of s.contents)recordPreproduction(c,s.id,Math.floor(Number(s.current_qty)+tolerance)*quantity);
   }
  }
  if(stockScope==='all-active')for(const s of moduleCandidates)if(!s.contents?.size){
   unresolvedPreproduction=true;
   issues.push({lineId:'',itemName:byKey.get(s.entity_key)?.name||'پیش‌تولید',reason:'محتوای قطعات موجودی پیش‌تولید از مرجع ساخت قطعی نیست؛ پوشش کامل نامشخص است.'});
  }
  const modules=moduleCandidates.filter(s=>s.contents?.size&&[...s.contents].every(([c])=>grouped.has(c))).sort((a,b)=>[...b.contents.values()].reduce((n,q)=>n+q,0)-[...a.contents.values()].reduce((n,q)=>n+q,0)||a.id.localeCompare(b.id));
  for(const s of modules){
   if(stockScope==='all-active'&&s.unit!==byKey.get(s.entity_key)?.unit){unresolvedPreproduction=true;issues.push({lineId:'',itemName:byKey.get(s.entity_key)?.name||'پیش‌تولید',reason:'واحد موجودی پیش‌تولید با مرجع ساخت تطبیق ندارد؛ پوشش کامل نامشخص است.'});continue;}
   const capacity=Math.min(...[...s.contents].map(([c,q])=>(grouped.get(c).required-grouped.get(c).moduleOffset)/q)),qty=Math.min(Math.floor(s.available+tolerance),Math.max(0,Math.floor(capacity+tolerance)));if(!qty)continue;
   allocations.push({itemId:s.id,warehouseId:s.warehouse_id,catalogItemId:s.catalog_item_id||'',itemName:s.item_name,unit:s.unit,quantity:qty,kind:'module',entityKey:s.entity_key,available:s.available});for(const[c,q]of s.contents){grouped.get(c).moduleOffset+=q*qty;explain(c,s.warehouse_code,'module',q*qty);}
  }
  }
  if(!planningInputs&&tree)preproduction=null;
  if(planningInputs){
   const otherAssemblyStock=collectOtherAssemblyStock({stocks,eligibleModules,preproduction,options,allowed,byKey,canonicalKey,allocations});
   if(preproduction||otherAssemblyStock.length){
    preproduction=preproduction
     ?{productName:order.productName,targetCount:remainingTarget,...preproduction,otherAssemblyStock}
     :{productName:order.productName,targetCount:remainingTarget,rootNames:[],ambiguous:false,uncertain:false,
       summary:{stageCount:0,stockedStageCount:0,coveredStageCount:0,totalCoveredUnits:0,totalRemainingRawUnits:0,branchCoverageBreakdown:[]},
       branches:[],otherAssemblyStock};
    if(!preproduction.branches.length&&!preproduction.otherAssemblyStock.length&&!preproduction.calculationIssues?.length)preproduction=null;
   }
  }
 }
 for(const line of grouped.values()){
  if(!planningInputs&&line.treeUncertain)line.stockUncertain=true;
  line.rawRequired=Math.max(0,line.required-line.moduleOffset);
  let left=line.rawRequired,physicalStockCeiling=0,sharedAvailable=0;
  const matching=stocks.filter(s=>!s.supplyIneligible&&s.catalog_item_id===line.catalogItemId&&s.unit===line.unit&&(planningInputs?s.raw_eligible:!s.flow_kind||s.flow_kind==='raw'));
  // Leave demand for this order's own lots before drawing shared stock.
  // Keep the original order of lots and one allocation per inventory row.
  let bound=stockScope==='all-active'?matching.reduce((n,s)=>n+Math.min(s.available,s.ownReserved),0):0;
  for(const s of matching){
   line.stock+=Number(s.current_qty);physicalStockCeiling+=Math.max(0,Number(s.current_qty));line.reserved+=s.reserved;sharedAvailable+=s.available;
   bound=Math.max(0,bound-Math.min(s.available,s.ownReserved));
   const q=Math.min(s.available,Math.max(0,left-bound));
   if(q>tolerance){allocations.push({itemId:s.id,warehouseId:s.warehouse_id,catalogItemId:line.catalogItemId,itemName:s.item_name,unit:s.unit,quantity:q,kind:'raw',entityKey:'',available:s.available});line.allocated+=q;left-=q;explain(line.catalogItemId,s.warehouse_code,'raw',q);}
  }
  // Free shared stock that stays available to this demand after its own draw.
  // The monthly account subtracts issued orders and other plans from the same
  // balance, so this remainder never counts a unit twice.
  line.poolAfter=Math.max(0,sharedAvailable-line.allocated);
  line.shortage=Math.max(0,left);
  if(explainCoverage)line.coverage=[...(coverageByCatalog.get(line.catalogItemId)?.values()||[])];
  if(stockScope==='all-active'){
   line.physicalStockCeiling=physicalStockCeiling;
   line.preproductionCeiling=preproductionCeilings.get(line.catalogItemId);
  }
 }
 if(colorSource.length){
  let members=cache?.colorMembers;
  if(!members){
   const delivered=new Set((await all(db,`SELECT DISTINCT i.catalog_item_id FROM injection_material_requests r
    JOIN inventory_items i ON i.id=r.delivered_color_item_id WHERE r.delivered_color_grams>0
     AND r.status IN ('delivered','part_consumed','consumed','closed')`)).map(item=>item.catalog_item_id));
   members=catalog.filter(item=>isCatalogProductionColor(item)||delivered.has(item.id));
   if(cache)cache.colorMembers=members;
  }
  const orphaned=warehouseIds?[]:cache?.orphanedStock??await all(db,`SELECT i.catalog_item_id,i.item_name FROM inventory_items i
   LEFT JOIN warehouses w ON w.id=i.warehouse_id WHERE w.id IS NULL AND i.current_qty<>0`);
  const pool=applyPlanningColorPool({source:colorSource,members,stocks:stocks.filter(s=>s.raw_eligible),orphaned,allocations,remainingTarget,readyCount,issues});
  if(pool)grouped.set('',pool);
 }
 if(revisionRow&&(await db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').first()).revision!==readRevision)throw Error('PRODUCTION_RESERVATION_CONFLICT');
 const ownReservedByItemId=new Map(stocks.map(s=>[s.id,s.ownReserved]));
 return{...order,readRevision,remainingTarget,produced:Number(produced?.qty||0),lines:[...grouped.values()],allocations,issues,moduleReferences:approved.references,sourceApprovals:approved.approvals,...(stockScope==='all-active'?{unresolvedPreproduction,unresolvedTreeDemand,preproduction}:{}),complete:issues.length===0,ownReservedByItemId};
}
/** @param {{orderId?:string,planId?:string,warehouseIds?:string[]|null,stockScope?:'operational'|'all-active',explainCoverage?:boolean,cache?:ReturnType<typeof createSupplyReadCache>}} options */
export async function productionSupplyProjection(db,options={}){
 const {orderId='',planId='',warehouseIds=null,stockScope='operational',explainCoverage=false,cache=createSupplyReadCache()}=options;
 const revision=await cachedInstalled(db,cache)?await db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').first():null;
 const queue=await productionSupplyQueue(db),virtualUsed=new Map(),result=[],priorTreeUncertainty=new Set();
 for(const row of queue){const p=await supplyForOrder(db,row.id,{virtualUsed,warehouseIds,stockScope,explainCoverage,cache,priorTreeUncertainty});
  for(const line of p.lines){
   const key=line.catalogItemId+'|'+line.unit;
   if(line.treeUncertain)priorTreeUncertainty.add(key);
   else if(line.required>0&&(line.stock>0||line.preproductionCeiling?.size)&&priorTreeUncertainty.has(key))line.stockUncertain=true;
  }
  for(const a of p.allocations){const own=Number(p.ownReservedByItemId?.get(a.itemId)||0),free=Math.max(0,a.quantity-own);virtualUsed.set(a.itemId,(virtualUsed.get(a.itemId)||0)+free);}result.push({...p,dueDate:row.dueDate,manualPriority:row.manualPriority,priorityRevision:row.priorityRevision});
 }
 if(revision&&(await db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').first()).revision!==revision.revision)throw Error('PRODUCTION_RESERVATION_CONFLICT');
 const selected=result.filter(p=>(!orderId||p.id===orderId)&&(!planId||p.planId===planId)),rows=summarizeSupply(selected);
 return{orders:selected,rows,issues:rows.issues,complete:rows.issues.length===0};
}
function audit(db,user,action,orderId,reason,after,onlyIfChanged=false){
 return db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
  SELECT ?,'production',?,'order_supply',?,?, '{}',?,?,? ${onlyIfChanged?'WHERE changes()>0':''}`)
  .bind('AUD-'+crypto.randomUUID(),action,orderId,reason,JSON.stringify(after),user.id,user.displayName);
}
function insertHold(db,order,user,a,createdRecordId='',idOverride=''){
 const id=idOverride||'RSV-'+crypto.randomUUID(),outputRecord=createdRecordId||(a.itemId.startsWith('ASMOUT-')?a.itemId.slice(7):'');return[db.prepare(`INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,needed_date,created_by_user_id,created_by_name) VALUES(?,?,?,?,'production_order',?,?,?,?,?,?)`).bind(id,a.warehouseId,a.catalogItemId||'',a.itemName,order.id,id,a.quantity,order.workDate||'',user.id,user.displayName),db.prepare('INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,entity_key,created_record_id,unit) VALUES(?,?,?,?,?,?,?)').bind(id,a.itemId,order.bomRevisionId,a.kind,a.entityKey||'',outputRecord,a.unit)];
}
export async function reserveOrderStatements(db,value,user,{revisionDelta=0}={}){
 const p=await supplyForOrder(db,value);if(p.status!=='released')throw Error('فقط دستور باز قابل رزرو است.');
 const isNew=typeof value==='object'&&!await db.prepare('SELECT id FROM production_orders WHERE id=?').bind(p.id).first();
 const existingHolds=isNew?[]:await all(db,`SELECT r.id,r.item_name itemName,r.catalog_item_id catalogItemId,c.code catalogCode,c.name catalogName
  FROM stock_reservations r LEFT JOIN inventory_catalog c ON c.id=r.catalog_item_id
  WHERE r.source_type='production_order' AND r.source_id=? AND r.status='active'`,p.id);
 const retainedHolds=existingHolds.filter(isAuthenticityBomLine).map(row=>row.id);
 const statements=[db.prepare("SELECT CASE WHEN (SELECT revision FROM production_supply_revision WHERE id=1)=? AND EXISTS(SELECT 1 FROM production_orders WHERE id=? AND bom_revision_id=? AND status='released') THEN 1 ELSE json('PRODUCTION_RESERVATION_CONFLICT') END").bind(p.readRevision+(isNew?1:0)+revisionDelta,p.id,p.bomRevisionId),...await releaseOrderStatements(db,p.id,user,'بازمحاسبهٔ رزرو دستور',false,retainedHolds)];
 for(const line of p.lines.filter(line=>String(line.itemCode||'').toUpperCase()==='EL009'))for(const lineId of line.lineIds){
  const policy=await db.prepare('SELECT policy FROM el009_line_policy WHERE line_id=?').bind(lineId).first();if(!policy)throw Error('PRODUCTION_RESERVATION_CONFLICT');
  statements.unshift(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM el009_line_policy WHERE line_id=? AND policy=?) THEN 1 ELSE json('PRODUCTION_RESERVATION_CONFLICT') END").bind(lineId,policy.policy));
 }
 for(const a of p.allocations){statements.push(db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items i WHERE i.id=? AND i.unit=? AND i.catalog_item_id=? AND i.current_qty-COALESCE((SELECT SUM(MAX(0,r.quantity-r.fulfilled_qty)) FROM production_stock_allocations pa JOIN stock_reservations r ON r.id=pa.reservation_id WHERE pa.item_id=i.id AND r.status='active'),0)>=?-0.0000001) THEN 1 ELSE json('PRODUCTION_RESERVATION_CONFLICT') END`).bind(a.itemId,a.unit,a.catalogItemId||'',a.quantity),...insertHold(db,p,user,a));}
 statements.push(audit(db,user,'reserve_order',p.id,'رزرو دستور؛ موجودی فیزیکی تغییر نکرد',p));return{statements,projection:p};
}
export async function releaseOrderStatements(db,orderId,user,reason,withAudit=true,retainedHolds=[],autoCloseRecordId=''){
 if(!await supplyInstalled(db))return[];
 const retained=retainedHolds.length?' AND id NOT IN (SELECT value FROM json_each(?))':'';
 // The target check runs inside the same batch, after posting the output. Partial output must not release or log a hold.
 const closed=autoCloseRecordId?" AND EXISTS(SELECT 1 FROM production_orders WHERE id=stock_reservations.source_id AND status='closed')":'';
 const statements=[db.prepare("UPDATE stock_reservations SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE source_type='production_order' AND source_id=? AND status='active'"+retained+closed)
  .bind(orderId,...(retained?[JSON.stringify(retainedHolds)]:[]))];
 if(withAudit)statements.push(audit(db,user,'release_order',orderId,reason,autoCloseRecordId?{released:true,autoCloseRecordId}:{released:true},Boolean(autoCloseRecordId)));
 return statements;
}
export async function takeReservedStockStatements(db,{itemId,orderId='',quantity,recordId,user,budget=new Map(),restoredRecordId=''}){
 if(!await supplyInstalled(db))return[];if(!Number.isFinite(quantity)||quantity<=0)throw Error('تعداد مصرف معتبر نیست.');
 const rows=await all(db,`SELECT r.*,a.item_id FROM stock_reservations r JOIN production_stock_allocations a ON a.reservation_id=r.id WHERE a.item_id=? AND r.source_id=? AND r.source_type='production_order' ORDER BY r.created_at,r.id`,itemId,orderId);
 const restored=restoredRecordId?await all(db,'SELECT * FROM production_reservation_usage WHERE record_id=? AND reversed=0',restoredRecordId):[];
 for(const u of restored){const original=rows.find(r=>r.id===u.reservation_id);if(original)rows.push({...original,id:'RSR-'+u.id,status:'active',quantity:u.quantity,fulfilled_qty:0});}
 const statements=[];let left=quantity;
 for(const r of rows){const own=(r.status==='active'?Math.max(0,r.quantity-r.fulfilled_qty):0)-(budget.get(r.id)||0),q=Math.min(left,own);if(q<=tolerance)continue;budget.set(r.id,(budget.get(r.id)||0)+q);left-=q;
  statements.push(db.prepare("UPDATE stock_reservations SET fulfilled_qty=fulfilled_qty+?,status=CASE WHEN fulfilled_qty+?>=quantity-0.0000001 THEN 'fulfilled' ELSE 'active' END,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='active' AND quantity-fulfilled_qty>=?-0.0000001").bind(q,q,r.id,q),guard(db),db.prepare('INSERT INTO production_reservation_usage(id,record_id,reservation_id,quantity,actor_id,actor_name) VALUES(?,?,?,?,?,?)').bind('RSU-'+crypto.randomUUID(),recordId,r.id,q,user.id,user.displayName));
 }
 // The inventory trigger protects all other orders even when this takes free stock.
 return statements;
}
export async function undoReservationUsageStatements(db,recordId,user,phase='all'){
 if(!await supplyInstalled(db))return[];
 const rows=await all(db,'SELECT * FROM production_reservation_usage WHERE record_id=? AND reversed=0',recordId),ss=[];
 if(phase!=='inputs')ss.push(db.prepare("UPDATE stock_reservations SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE id IN (SELECT reservation_id FROM production_stock_allocations WHERE created_record_id=?) AND status='active'").bind(recordId));
 if(phase!=='outputs'){
  for(const r of rows)ss.push(...await returnedHold(db,r,r.quantity,user),db.prepare('UPDATE production_reservation_usage SET reversed=1 WHERE id=? AND reversed=0').bind(r.id),guard(db));
  if(rows.length)ss.push(audit(db,user,'reverse_reservation_usage',recordId,'برگشت رزرو همراه اصلاح سند',{usageIds:rows.map(r=>r.id)}));
 }return ss;
}
async function returnedHold(db,usage,quantity,user){
 const row=await db.prepare('SELECT a.*,r.source_id,i.warehouse_id,i.item_name,i.catalog_item_id FROM production_stock_allocations a JOIN stock_reservations r ON r.id=a.reservation_id JOIN inventory_items i ON i.id=a.item_id WHERE a.reservation_id=?').bind(usage.reservation_id).first();
 if(!row)return[];const order=await supplyOrder(db,row.source_id);if(order.status!=='released')return[];
 return insertHold(db,order,user,{itemId:row.item_id,warehouseId:row.warehouse_id,itemName:row.item_name,catalogItemId:row.catalog_item_id,kind:row.kind,entityKey:row.entity_key,unit:row.unit,quantity},'', 'RSR-'+usage.id);
}
export async function returnReservationQuantityStatements(db,{recordId,itemId,quantity,user}){
 if(!await supplyInstalled(db)||quantity<=0)return[];
 const rows=await all(db,'SELECT u.* FROM production_reservation_usage u JOIN production_stock_allocations a ON a.reservation_id=u.reservation_id WHERE u.record_id=? AND a.item_id=? AND u.reversed=0 ORDER BY u.created_at DESC,u.id DESC',recordId,itemId),ss=[];let left=quantity;
 for(const r of rows){const q=Math.min(left,r.quantity);if(q<=tolerance)break;left-=q;ss.push(...await returnedHold(db,r,q,user),db.prepare('UPDATE production_reservation_usage SET reversed=1 WHERE id=? AND reversed=0').bind(r.id),guard(db));
  if(r.quantity-q>tolerance)ss.push(db.prepare('INSERT INTO production_reservation_usage(id,record_id,reservation_id,quantity,actor_id,actor_name) VALUES(?,?,?,?,?,?)').bind('RSU-'+crypto.randomUUID(),recordId,r.reservation_id,r.quantity-q,user.id,user.displayName));
 }return ss;
}
export async function holdOutputStatements(db,{orderId,itemId,quantity,kind,entityKey='',recordId,user,warehouseId,itemName,catalogItemId='',unit='عدد'}){
 if(!orderId||!quantity||!await supplyInstalled(db))return[];const order=await supplyOrder(db,orderId);if(order.status!=='released')throw Error('دستور بسته است؛ خروجی جدید به آن رزرو نمی‌شود.');
 return insertHold(db,order,user,{itemId,quantity,kind,entityKey,warehouseId,itemName,catalogItemId,unit},recordId);
}
export async function transferReservedStockStatements(db,{orderId,itemId,destinationId,quantity,recordId,user,warehouseId,itemName,catalogItemId='',unit}){
 if(!await supplyInstalled(db))return[];
 const held=await db.prepare("SELECT COALESCE(SUM(MAX(0,r.quantity-r.fulfilled_qty)),0) qty FROM production_stock_allocations a JOIN stock_reservations r ON r.id=a.reservation_id WHERE a.item_id=? AND r.source_id=? AND r.status='active'").bind(itemId,orderId).first();const q=Math.min(quantity,Number(held?.qty||0));if(!q)return[];
 return[...await takeReservedStockStatements(db,{itemId,orderId,quantity:q,recordId,user}),...await holdOutputStatements(db,{orderId,itemId:destinationId,quantity:q,kind:'raw',recordId,user,warehouseId,itemName,catalogItemId,unit})];
}
