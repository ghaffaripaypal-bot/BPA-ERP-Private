import {requireSideRivetCatalog,sideRivetCatalogFence,sideRivetCode,sideRivetStage} from './stapler-side-rivet.mjs';
import {externalReuseSql} from './holder-custody-ledger.mjs';
import {dependentLockQcSql} from './stapler-lock-qc.mjs';
import {readModuleDefinitions,moduleSchemaReady,definitionRevisionGuard,AssemblyModuleError} from './assembly-module-store.mjs';
import {canCorrectDirectModuleIdentity,eligibleAssemblyModules} from './assembly-module-eligibility.mjs';
import {directModuleRequirements,validateAssemblyModuleDefinitions} from './assembly-module-definitions.mjs';
import {reservationStock} from './production-supply.mjs';
import {ambiguousCountLot,countedWipMatchSqlFor} from './assembly-stock-stage.mjs';
import {stockTransactionGuard,stockResultGuard} from './stock-transaction-guard.mjs';
import {planAssemblyTraceUse,reverseAssemblyTraceUse} from './assembly-module-trace.mjs';
import {countedHolderSources,countedBaselineIdentities} from './assembly-count-custody.mjs';
import {resolveApprovedAssemblyIdentity,sideRivetShortageNote} from './assembly-source-approvals.mjs';
import {directValveReceiptItems,planApprovedDirectValve,planApprovedTrocarDirectInput} from './trocar-direct-input-policy.mjs';
import {approvedBomUnitConversion} from './bom-unit-approvals.mjs';
import {resolveDirectSteelPin} from './steel-mandrel-pin.mjs';
import {exactQuantitySum,exactQuantityDifference,positiveQuantityDifference} from './purchase-receipts.mjs';
import {exactTransferBalance} from './warehouse-transfer-exact.mjs';
import {exactHemoclipComponent,hemoclipAssemblyInput,hemoclipComponentCodeMatches} from './hemoclip-identities.mjs';
const all=async(db,q,...args)=>(await db.prepare(q).bind(...args).all()).results;
const normal=value=>String(value||'').trim().replace(/[\s‌]+/g,' ').replace(/[يى]/g,'ی').replace(/ك/g,'ک');
const guard=db=>db.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END");
const fail=(message,status=422,code='INVALID_MODULE_EXECUTION',details={})=>{throw new AssemblyModuleError(message,status,code,details);};
const clipGlueModules=new Set(['clips:ماژول چسب لارج','clips:ماژول چسب مدیوم','clips:ماژول چسب ایکس لارج']);
const clipGlueUnit=approvedBomUnitConversion('EC013','عدد','رول');
const sourceGlue=(definition,line)=>clipGlueModules.has(definition.id)&&line.name==='چسب'&&line.unit===clipGlueUnit.from&&!line.catalogItemId&&!line.moduleId;
const stockRevisionGuard=(db,revision)=>db.prepare("SELECT CASE WHEN (SELECT revision FROM production_supply_revision WHERE id=1)=? THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END").bind(revision);
// Direct statistics also consume receipt outputs that need not have a flow link.
// Check every positive row before holds, including stock restored by an edit.
function directCountGuard(db,warehouse,family,line,physical,legacy){
 const snapshot=physical.map(item=>{
  const entity=legacy.find(row=>row.item_id===item.id);
  const counted=['assembly_count_baseline','assembly_stock_addendum'].includes(item.item_category)
   ||['approved_count_baseline','approved_count_addendum'].includes(entity?.stock_status);
  if(counted&&!entity?.valid_count)fail(`هویت شمارش «${line.name}» معتبر نیست. سند شمارش و شناسنامهٔ کالا را بررسی کنید.`);
  if(counted&&ambiguousCountLot(item,physical))fail(`سری ساخت شمارش «${line.name}» نامعتبر یا تکراری است. پیش از مصرف، موجودی این مرحله را تطبیق دهید.`);
  return [item.id,item.lot_number,item.item_category,item.entity_key,item.version_id,Number(counted)];
 });
 // New or changed counts, or another output taking a count's lot, invalidate the plan.
 return db.prepare(`WITH stage_rows AS (
  SELECT i.id,i.lot_number,i.item_category,s.entity_key,s.version_id,COALESCE((${countedWipMatchSqlFor('i','e')}),0)
  FROM inventory_items i
  LEFT JOIN assembly_module_output_links o ON o.item_id=i.id
  LEFT JOIN assembly_flow_stock_entities s ON s.item_id=i.id
  LEFT JOIN assembly_flow_entities e ON e.version_id=s.version_id AND e.entity_key=s.entity_key
  LEFT JOIN module_records m ON m.id=CASE WHEN substr(i.id,1,7)='ASMOUT-' THEN substr(i.id,8) END
  WHERE i.warehouse_id=? AND i.current_qty>0 AND (m.id IS NULL OR m.record_mode='operational') AND (
   (o.disposition='wip' AND o.family=? AND o.output_name=? AND (?='' OR o.module_id=?))
   OR (o.item_id IS NULL AND e.kind='module' AND e.family=? AND e.name=? AND e.stock_status<>'counted_recovered_holder'))
 ) SELECT CASE WHEN (SELECT count(*) FROM stage_rows)=? AND NOT EXISTS(
  SELECT * FROM stage_rows
  EXCEPT SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),
   json_extract(value,'$[3]'),json_extract(value,'$[4]'),json_extract(value,'$[5]') FROM json_each(?)
 ) THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END`)
 .bind(warehouse,family,line.name,line.moduleId||'',line.moduleId||'',family,line.name,snapshot.length,JSON.stringify(snapshot));
}
const approvedUnitForAllocation=(receipt,allocation)=>receipt.approvedRawIdentities?.find(identity=>identity.name===allocation.name&&identity.catalogId===allocation.catalogItemId&&identity.unit===allocation.unit)?.unitApproval;
function convertedBalance(db,item,quantity,delta){
 try{return exactTransferBalance(db,item.id,item.warehouse_id,quantity,delta,true,"json('ASSEMBLY_EXECUTION_CONFLICT')");}
 catch {fail('ماندهٔ رول چسب در دقت قابل ثبت نیست؛ موجودی را بازبینی کنید.',409);}
}
export async function readModuleReceipt(db,recordId){
 if(!await moduleSchemaReady(db))return null;
 const row=await db.prepare('SELECT * FROM assembly_module_receipts WHERE record_id=? ORDER BY revision_no DESC LIMIT 1').bind(recordId).first();
 return row?{...row,definition:JSON.parse(row.definition_json),receipt:JSON.parse(row.receipt_json)}:null;
}
export async function moduleReferenceOptions(db,productName,definitions){
 if(!await moduleSchemaReady(db))return [];
 const names=new Set(definitions.flatMap(d=>d.references)),result=[];
 const rows=await all(db,'SELECT * FROM assembly_module_receipts r WHERE revision_no=(SELECT MAX(revision_no) FROM assembly_module_receipts r2 WHERE r2.record_id=r.record_id) ORDER BY created_at DESC,id DESC');
 for(const row of rows){const definition=JSON.parse(row.definition_json),receipt=JSON.parse(row.receipt_json);if(names.has(definition.name)&&receipt.productName===productName&&receipt.healthyCount>0&&receipt.status!=='cancelled')result.push({id:'record:'+row.record_id,recordId:row.record_id,name:definition.name,quantity:receipt.healthyCount,label:(definition.displayName||definition.name)+' · '+row.record_id+' · سالم '+receipt.healthyCount});}
 const items=await all(db,"SELECT i.id,i.item_name,i.current_qty,e.name,e.family FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id JOIN assembly_flow_stock_entities s ON s.item_id=i.id JOIN assembly_flow_entities e ON e.entity_key=s.entity_key AND e.version_id=s.version_id WHERE w.code='WH-ASSEMBLY' AND w.is_active=1 AND e.kind='module' AND i.current_qty>0");
 for(const item of items)if(names.has(item.name)&&definitions.some(d=>d.family===item.family&&d.references.includes(item.name)))result.push({id:'item:'+item.id,itemId:item.id,name:item.name,quantity:item.current_qty,label:item.name+' · موجودی قبلی · '+item.current_qty});
 return result;
}
export async function reusableModuleSources(db){
 if(!await moduleSchemaReady(db))return [];
 const rows=await all(db,"SELECT i.id,i.current_qty,l.receipt_id,r.receipt_json,r.definition_json,r.record_id FROM assembly_module_output_links l JOIN inventory_items i ON i.id=l.item_id JOIN assembly_module_receipts r ON r.id=l.receipt_id WHERE l.disposition='reusable' AND i.current_qty>0 AND r.revision_no=(SELECT MAX(revision_no) FROM assembly_module_receipts r2 WHERE r2.record_id=r.record_id)");
 const free=new Map((await reservationStock(db)).filter(s=>s.warehouse_code==='WH-ASSEMBLY').map(s=>[s.id,s.available]));
 const result=[];for(const row of rows){const receipt=JSON.parse(row.receipt_json),definition=JSON.parse(row.definition_json),output=receipt.outputs.find(o=>o.itemId===row.id);if(receipt.status==='cancelled'||!output)continue;const claimed=Number((await db.prepare('SELECT COALESCE(SUM(quantity),0) n FROM assembly_module_reuse_claims WHERE item_id=?').bind(row.id).first()).n),external=Number((await db.prepare(externalReuseSql).bind(row.id).first()).n),available=Math.min(free.get(row.id)||0,output.quantity-claimed-external);if(available>0)result.push({itemId:row.id,receiptId:row.receipt_id,moduleName:definition.name,available,label:'هولدر برگشتی از دمونتاژ · '+row.record_id+' · '+available+' عدد'});}
 for(const source of await countedHolderSources(db)){
  const available=Math.min(source.available,free.get(source.itemId)||0);
  if(available>0)result.push({itemId:source.itemId,sourceCountId:source.sourceCountId,moduleName:'هولدر برگشتی از شمارش مصوب',available,label:`هولدر برگشتی شمارش مصوب · ${source.sourceCountNo} · ${available} عدد`});
 }
 return result;
}
function movement(db,user,p,item,quantity,type,note,id='AMMV-'+crypto.randomUUID()){return db.prepare('INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,type,item.warehouse_id,item.id,item.item_name,item.unit,quantity,item.lot_number||'',p.workDate,p.recordId,note,user.id,user.displayName);}
/** Plan only: the caller commits these statements atomically with the form and audit. */
export async function planModuleExecution(db,user,p,internal={}){
 const previous=internal.previous,identityCorrection=internal.identityCorrection;
 const frozen=identityCorrection?null:previous;
 const state=frozen?{revisionId:frozen.definition_revision_id,modules:frozen.receipt.definitionsSnapshot,aliases:frozen.receipt.aliasesSnapshot,schemaReady:true}:await readModuleDefinitions(db);
 if(!state.schemaReady)fail('ساختار ثبت مصرف مستقیم ماژول نصب نشده است.',503,'MODULE_SCHEMA_REQUIRED');
 if(p.definitionRevisionId!==state.revisionId)fail('نسخه تعریف ماژول تغییر کرده یا ارسال نشده است؛ فهرست را تازه و فرم را بازبینی کنید.',409,'MODULE_REVISION_CONFLICT');
 const definition=eligibleAssemblyModules(state.modules,p.productName).find(m=>(m.displayName||m.name)===p.moduleName);
 if(!definition)fail('ماژول انتخاب‌شده متعلق به محصول و سایز انتخاب‌شده نیست.');
 if(identityCorrection&&(definition.kind!=='module'||definition.reusePredecessor))fail('برای ثبت این مرحله با مرجع، از فرم ثبت جدید استفاده کنید.',409,'MODULE_IDENTITY_REQUIRES_NEW_RECORD');
 validateAssemblyModuleDefinitions(state.modules);
 if(!Number.isSafeInteger(p.totalCount)||p.totalCount<=0||!Number.isSafeInteger(p.healthyCount)||p.healthyCount<0||p.healthyCount>p.totalCount)fail('تعداد کل مثبت و تعداد سالم صحیح و معتبر لازم است.');
 if(p.repairPendingCount!==undefined&&(!Number.isSafeInteger(p.repairPendingCount)||p.repairPendingCount<0||p.totalCount!==p.healthyCount+p.repairPendingCount))fail('جمع سالم و تعمیری باید برابر تعداد کل باشد؛ ضایعات جزء تعمیری محسوب نمی‌شود.');
 const receiptId='AMRC-'+crypto.randomUUID(),allocations=[],outputs=[],claims=[],previewInputs=[],statements=frozen?[receiptGuard(db,frozen)]:[definitionRevisionGuard(db,state.revisionId)];
 const receipt={version:1,recordId:p.recordId,productName:p.productName,definitionId:definition.id,totalCount:p.totalCount,healthyCount:p.healthyCount,repairPendingCount:p.totalCount-p.healthyCount,allocations,outputs,referenceSources:[],scrapReferences:definition.scrapReferences||[],definitionsSnapshot:state.modules,aliasesSnapshot:state.aliases,wasteRows:p.wasteRows||[],reusableHolderItemId:p.reusableHolderItemId||''};
 if(identityCorrection)receipt.identityCorrection=identityCorrection;
 const assembly=await db.prepare("SELECT id FROM warehouses WHERE code='WH-ASSEMBLY' AND is_active=1").first();if(!assembly)fail('انبار مونتاژ فعال پیدا نشد.');
 if(definition.kind==='qc'){
  if((p.wasteRows||[]).length)fail('آزمون کنترل کیفیت مصرف یا ضایعات انباری ثبت نمی‌کند.');
  // QC is informational; references identify the tested physical work without
  // creating a new stock item or decrementing any tested input.
  const refs=p.referenceSources||[];
  if(!Array.isArray(refs)||refs.length!==definition.references.length)fail('مرجع ورودی‌های آزمون کنترل کیفیت را انتخاب کنید.');
  for(const name of definition.references){
   const ref=refs.find(r=>r.name===name);if(!ref||(!ref.recordId&&!ref.itemId))fail('مرجع آزمون کنترل کیفیت معتبر نیست.');
   if(ref.itemId){
    if(definition.referenceStatus==='healthy')fail('این آزمون باید به نتیجه سالم آزمون قبلی متصل باشد.');
    const options=await moduleReferenceOptions(db,p.productName,[definition]),item=options.find(o=>o.itemId===ref.itemId&&o.name===name);
    if(!item||item.quantity<p.totalCount)fail('تعداد یا هویت ورودی فیزیکی آزمون معتبر نیست.');
    receipt.referenceSources.push({name,itemId:ref.itemId});statements.push(stockTransactionGuard(db,ref.itemId,assembly.id,p.totalCount));continue;
   }
   const before=await readModuleReceipt(db,ref.recordId);
   if(!before||before.receipt.status==='cancelled'||before.definition.name!==name||before.definition.family!==definition.family||before.receipt.productName!==p.productName||before.receipt.healthyCount<p.totalCount)fail('تعداد یا ماژول مرجع آزمون کنترل کیفیت معتبر نیست.');
   receipt.referenceSources.push({name,recordId:ref.recordId,receiptId:before.id});
   statements.push(db.prepare("SELECT CASE WHEN (SELECT id FROM assembly_module_receipts WHERE record_id=? ORDER BY revision_no DESC LIMIT 1)=? THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END").bind(ref.recordId,before.id));
  }
 }else{
  const needed=directModuleRequirements(definition,p.totalCount),inputErrors=[];
  if(definition.reusePredecessor){
   if(p.reusableHolderItemId)needed.push({name:'هولدر برگشتی از دمونتاژ',quantity:p.totalCount,unit:'عدد',reuseSource:p.reusableHolderItemId});
   else inputErrors.push(new AssemblyModuleError('هولدر برگشتی از دمونتاژ را انتخاب کنید؛ ضریب ماده خام همچنان صفر است.',422,'INVALID_MODULE_EXECUTION'));
  }
  for(const waste of p.wasteRows||[]){
   const line=needed.find(r=>r.name===waste.part);
   if(line&&Number.isSafeInteger(waste.count)&&waste.count>0&&Number.isSafeInteger(line.quantity+waste.count))line.quantity+=waste.count;
   else inputErrors.push(new AssemblyModuleError(`ضایعات «${waste.part}» باید از ورودی مستقیم همین ماژول و صحیح مثبت باشد.`,422,'INVALID_MODULE_EXECUTION'));
  }
  // The old output is about to be reversed. It cannot supply its own replacement.
  const retiringOutputs=new Set((previous?.receipt.outputs||[]).map(output=>output.itemId));
  const glueConversion=needed.some(line=>sourceGlue(definition,line));
  if(!previous&&glueConversion){
   const stockRevision=await db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').first();
   if(stockRevision)statements.push(stockRevisionGuard(db,stockRevision.revision));
  }
  const readCatalog=()=>all(db,'SELECT id,code,name,base_unit,is_active FROM inventory_catalog');
  const glueCatalog=glueConversion?await readCatalog():null;
  const exactStockCatalogId=glueCatalog?.find(item=>item.is_active===1&&String(item.code).toUpperCase()==='EC013')?.id;
  const stocks=(await reservationStock(db,{exactStockCatalogId})).filter(s=>s.warehouse_id===assembly.id&&!retiringOutputs.has(s.id)).map(s=>({...s,available:s.available+(internal.restored?.get(s.id)||0)})),links=await all(db,'SELECT * FROM assembly_module_output_links');
  const legacy=await all(db,`SELECT s.item_id,e.family,e.name,e.kind,e.stock_status,(${countedWipMatchSqlFor('i','e')}) valid_count
   FROM assembly_flow_stock_entities s JOIN inventory_items i ON i.id=s.item_id
   JOIN assembly_flow_entities e ON e.version_id=s.version_id AND e.entity_key=s.entity_key`);
  const catalog=glueCatalog??await readCatalog(),countIdentities=await countedBaselineIdentities(db),countCustody=definition.family==='stapler'&&definition.reusePredecessor==='دمونتاژ کارتریج'?await countedHolderSources(db,{recordId:p.recordId,restoringMovementIds:internal.restoringMovementIds||[]}):[];
  const flowVersion=!frozen?await db.prepare('SELECT id FROM assembly_flow_versions LIMIT 1').first():null;
  const shortages=[],stockUsedByShortages=new Map();
  for(const line of needed){
   const allocationsBefore=allocations.length,claimsBefore=claims.length;
   try {
   const names=[line.name,...(state.aliases[line.name]||[])].map(normal),isWip=Boolean(line.moduleId)||!line.catalogItemId&&state.modules.some(m=>m.family===definition.family&&m.name===line.name);
   if(line.catalogItemId){const master=catalog.find(c=>c.id===line.catalogItemId);if(!master||master.is_active!==1||master.base_unit!==line.unit||master.name!==line.name)fail(`قطعه انتخاب‌شده «${line.name}» در کاتالوگ تغییر کرده است؛ تعریف ماژول را بازبینی کنید.`);statements.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND name=? AND base_unit=? AND is_active=1) THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END").bind(master.id,master.name,master.base_unit));}
   // Resolve raw identity in its exact parent context. The source coefficient
   // stays in pieces and only the approved clip adhesive uses a roll balance.
   let approvedCatalog,unitApproval;
   if(!line.catalogItemId&&!isWip&&!line.reuseSource){
    let identity=frozen?.receipt.approvedRawIdentities?.find(item=>item.name===line.name);
    if(!frozen){
     identity=await resolveDirectSteelPin(db,flowVersion?.id,definition,line,catalog);
     const approved=resolveApprovedAssemblyIdentity({
      entity_key:definition.family+':'+line.name,family:definition.family,name:line.name,
      kind:'raw',unit:line.unit,stock_status:'unit_or_code_missing',catalog_id:'',catalog_code:'',
     },catalog,{parentKey:definition.id});
     if(approved.ownerSpringRequired&&approved.stock_status!=='linked')fail('هویت مصوب فنر در کاتالوگ فعال و یکتا نیست؛ تعریف و موجودی را بازبینی کنید.',409);
     if(approved.ownerBladeRequired&&approved.stock_status!=='linked')fail('هویت مصوب تیغ سایز ۵ در کاتالوگ فعال و یکتا نیست؛ تعریف و موجودی را بازبینی کنید.',409);
     if(sourceGlue(definition,line)){
      if(approved.stock_status!=='linked'||approved.unitApproval!==clipGlueUnit||String(approved.catalog_code).toUpperCase()!=='EC013')fail('هویت یا واحد مصوب چسب کلیپس (EC013، رول) معتبر نیست؛ کاتالوگ را بازبینی کنید.',409);
      identity={name:line.name,catalogId:approved.catalog_id,code:approved.catalog_code,unit:approved.unit,unitApproval:clipGlueUnit};
     }else if(!identity&&approved.identityApproval&&approved.stock_status==='linked'&&approved.unit===line.unit&&!approved.unitApproval){
      identity={name:line.name,catalogId:approved.catalog_id,code:approved.catalog_code,unit:line.unit};
     }
     if(!identity){
      const valve=await planApprovedDirectValve(db,catalog,{definition,line,productName:p.productName,version:flowVersion?.id});
      if(valve){identity=valve.identity;statements.push(...valve.statements);}
     }
     if(!identity&&flowVersion){
      const source=await db.prepare("SELECT catalog_id,catalog_code,unit FROM assembly_flow_entities WHERE version_id=? AND entity_key=? AND family=? AND name=? AND kind='raw' AND stock_status='linked'").bind(flowVersion.id,definition.family+':'+line.name,definition.family,line.name).first();
      if(source?.catalog_id&&source.catalog_code){
       identity={name:line.name,catalogId:source.catalog_id,code:source.catalog_code,unit:source.unit};
       statements.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM assembly_flow_entities WHERE version_id=? AND entity_key=? AND family=? AND name=? AND kind='raw' AND stock_status='linked' AND catalog_id=? AND catalog_code=? AND unit=?) THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END").bind(flowVersion.id,definition.family+':'+line.name,definition.family,line.name,source.catalog_id,source.catalog_code,source.unit));
      }
     }
     if(!identity&&definition.family==='trocar'){
      const source=await planApprovedTrocarDirectInput(db,catalog,{definition,line,productName:p.productName});
      if(source){identity=source.identity;statements.push(...source.statements);}
     }
    }
    if(identity){
     if(identity.unitApproval){
      if(!sourceGlue(definition,line)||identity.code.toUpperCase()!=='EC013'||identity.unitApproval.from!==clipGlueUnit.from||identity.unitApproval.to!==clipGlueUnit.to||identity.unitApproval.factor!==clipGlueUnit.factor)fail('ضریب ثبت‌شدهٔ چسب کلیپس معتبر نیست؛ رسید را بازبینی کنید.',409);
      unitApproval=identity.unitApproval;
     }
     const inventoryUnit=unitApproval?.to||line.unit;
     const clip=hemoclipAssemblyInput(definition.id,definition.family+':'+line.name);
     if(clip&&identity.catalogId===clip.catalogItemId&&hemoclipComponentCodeMatches(clip,identity.code)&&inventoryUnit===clip.unit){
      approvedCatalog=identity.unit===clip.unit?exactHemoclipComponent(clip,catalog):null;
      if(approvedCatalog&&!frozen)identity={...identity,code:approvedCatalog.code};
     }else{
      const matches=catalog.filter(item=>item.is_active===1&&item.code.toUpperCase()===identity.code.toUpperCase());
      approvedCatalog=matches.length===1&&matches[0].id===identity.catalogId&&matches[0].code===identity.code&&matches[0].base_unit===inventoryUnit&&identity.unit===inventoryUnit?matches[0]:null;
     }
     if(!approvedCatalog)fail('هویت مصوب جزء «'+line.name+'» در کاتالوگ تغییر کرده است؛ تعریف را بازبینی کنید.',409);
     (receipt.approvedRawIdentities??=[]).push(identity);
     if(unitApproval){line.quantity=line.quantity/(1/unitApproval.factor);line.unit=inventoryUnit;}
     statements.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND base_unit=? AND is_active=1) AND (SELECT COUNT(*) FROM inventory_catalog WHERE upper(code)=upper(?) AND is_active=1)=1 THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END").bind(approvedCatalog.id,approvedCatalog.code,line.unit,approvedCatalog.code));
    }
   }
   const valveItems=directValveReceiptItems(frozen,definition,line,p.productName);
   const candidates=stocks.filter(s=>{
    if(valveItems&&!valveItems.has(s.id))return false;
    const link=links.find(l=>l.item_id===s.id),old=legacy.find(l=>l.item_id===s.id),master=catalog.find(c=>c.id===s.catalog_item_id);
    const counted=countIdentities.get(s.id);if((counted?.recovered||old?.stock_status==='counted_recovered_holder')&&!line.reuseSource)return false;
    if(line.reuseSource)return s.id===line.reuseSource&&(link?.disposition==='reusable'&&link.module_id===definition.family+':'+definition.reusePredecessor||countCustody.some(c=>c.itemId===s.id));
    if(link?.disposition==='repair')return false;
    if(isWip)return link?link.family===definition.family&&(!line.moduleId||link.module_id===line.moduleId)&&link.output_name===line.name&&link.disposition==='wip':old?.family===definition.family&&old.name===line.name&&old.kind==='module';
    if(line.catalogItemId)return s.catalog_item_id===line.catalogItemId&&(!link||link.disposition==='reusable')&&(!old||old.kind==='raw');
    if(approvedCatalog)return s.catalog_item_id===approvedCatalog.id&&(!link||link.disposition==='reusable')&&(!old||old.kind==='raw'&&old.family===definition.family);
    return (!link||link.disposition==='reusable')&&(!old||old.kind==='raw')&&(names.includes(normal(master?.name||s.item_name))||counted?.family===definition.family&&counted.names.some(name=>names.includes(normal(name))))&&(!master||master.is_active===1&&master.base_unit===line.unit);
   });
   for(const item of candidates){const link=links.find(l=>l.item_id===item.id);if(link?.disposition!=='reusable')continue;const row=await db.prepare('SELECT * FROM assembly_module_receipts WHERE id=?').bind(link.receipt_id).first(),latest=await readModuleReceipt(db,row.record_id),source=JSON.parse(row.receipt_json),out=source.outputs.find(o=>o.itemId===item.id);if(!out||latest.id!==row.id||source.status==='cancelled'){item.available=0;continue;}const used=Number((await db.prepare('SELECT COALESCE(SUM(quantity),0) n FROM assembly_module_reuse_claims WHERE item_id=?').bind(item.id).first()).n),restoredClaim=internal.previous?.receipt.allocations.filter(a=>a.itemId===item.id&&a.kind==='reuse_custody').reduce((n,a)=>n+a.quantity,0)||0;const external=Number((await db.prepare(externalReuseSql).bind(item.id).first()).n);item.reuse={receiptId:row.id,capacity:out.quantity-external,used:used-restoredClaim,external};item.available=Math.min(item.available,out.quantity-used-external+restoredClaim);}
   for(const item of candidates){const count=countCustody.find(c=>c.itemId===item.id);if(!count)continue;item.reuse={sourceKind:'count_baseline',sourceCountId:count.sourceCountId,sourceRow:count.sourceRow,capacity:count.capacity,used:count.used,external:count.external,guards:count.guards};item.available=Math.min(item.available,Math.max(0,count.capacity-count.used));}
   if(isWip&&!line.reuseSource&&line.quantity>0){
    const physical=candidates.filter(s=>s.current_qty+(internal.restored?.get(s.id)||0)>0);
    statements.splice(1,0,directCountGuard(db,assembly.id,definition.family,line,physical,legacy));
   }
   const identities=new Set(candidates.map(s=>s.catalog_item_id).filter(Boolean));const mixedRivet=isWip&&definition.family==='stapler'&&line.name===sideRivetStage&&[...identities].every(id=>catalog.some(c=>c.id===id&&['ES018',sideRivetCode].includes(c.code)&&c.base_unit===line.unit));
   if(identities.size>1&&!mixedRivet)fail('نام جزء «'+line.name+'» به چند کالای پایه متصل است؛ ابتدا هویت را بررسی کنید.');
   const validStock=unitApproval?value=>Number.isFinite(value)&&value<=Number.MAX_SAFE_INTEGER:Number.isSafeInteger;
   if(candidates.some(s=>s.unit!==line.unit||!validStock(s.current_qty)||s.current_qty<0))fail('مانده یا واحد موجودی «'+line.name+'» معتبر نیست؛ موجودی قبلی تغییر نکرد.');
   const convertedCurrent=item=>exactQuantitySum([item.current_qty,internal.restored?.get(item.id)||0,-(stockUsedByShortages.get(item.id)||0),...allocations.filter(a=>a.itemId===item.id).map(a=>-a.quantity)]);
   const freeRolls=item=>positiveQuantityDifference(convertedCurrent(item),item.reservedExact??item.reserved??0);
   const free=unitApproval?item=>Number(freeRolls(item)):item=>item.available;
   const availableRolls=unitApproval?exactQuantitySum(candidates.map(freeRolls)):null;
   const available=unitApproval?Number(availableRolls):candidates.reduce((n,s)=>n+free(s),0);
   const shortage=unitApproval?Number(positiveQuantityDifference(line.quantity,availableRolls)):Math.max(0,line.quantity-available);
   const catalogCode=line.catalogItemId?catalog.find(item=>item.id===line.catalogItemId)?.code:approvedCatalog?.code;
   const identity=isWip?{sourceStage:line.name}:catalogCode?{catalogCode}:{};
   previewInputs.push({name:line.name,unit:line.unit,requiredQty:line.quantity,availableQty:available,shortage,reusable:Boolean(line.reuseSource),...identity});
   if(shortage){
    shortages.push({name:line.name,required:line.quantity,available,shortage,unit:line.unit,...identity});
    // Account for stock already assigned to this requirement only in this preview.
    // Other lines borrowing the same lot must not count that stock a second time.
    for(const item of candidates){
     const used=free(item);
     if(used<=0)continue;
     stockUsedByShortages.set(item.id,Number(exactQuantitySum([stockUsedByShortages.get(item.id)||0,used])));
     item.available-=used;
    }
    continue;
   }
   let left=line.quantity;for(const item of candidates){const used=Math.min(left,free(item));if(used<=0)continue;
    const plannedBalance=unitApproval?convertedBalance(db,item,Number(convertedCurrent(item)),-used):null;
    left=unitApproval?Number(exactQuantityDifference(left,used)):left-used;item.available-=used;
    const movementId='AMMV-'+crypto.randomUUID();allocations.push({itemId:item.id,warehouseId:item.warehouse_id,name:line.name,itemName:item.item_name,unit:item.unit,quantity:used,lot:item.lot_number||'',catalogItemId:item.catalog_item_id||'',movementId,kind:item.reuse?.sourceKind==='count_baseline'?'count_reuse_custody':item.reuse?'reuse_custody':'direct',...(item.reuse?.sourceKind==='count_baseline'?{sourceCountId:item.reuse.sourceCountId,sourceRow:item.reuse.sourceRow}:item.reuse?{sourceReceiptId:item.reuse.receiptId}:{})});
    if(item.reuse?.sourceKind==='count_baseline')statements.push(...item.reuse.guards);
    if(countIdentities.has(item.id))statements.push(...countIdentities.get(item.id).guards);
    if(item.reuse&&item.reuse.sourceKind!=='count_baseline'){const alreadyPlanned=claims.filter(c=>c.itemId===item.id).reduce((n,c)=>n+c.quantity,0);statements.push(db.prepare("SELECT CASE WHEN (SELECT COALESCE(SUM(quantity),0) FROM assembly_module_reuse_claims WHERE item_id=?)=? AND ?-(SELECT COALESCE(SUM(quantity),0) FROM assembly_module_reuse_claims WHERE item_id=?)>=? AND (SELECT id FROM assembly_module_receipts WHERE record_id=(SELECT record_id FROM assembly_module_receipts WHERE id=?) ORDER BY revision_no DESC LIMIT 1)=? THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END").bind(item.id,item.reuse.used+alreadyPlanned,item.reuse.capacity,item.id,used,item.reuse.receiptId,item.reuse.receiptId));claims.push({itemId:item.id,sourceReceiptId:item.reuse.receiptId,quantity:used});}
    statements.push(stockTransactionGuard(db,item.id,item.warehouse_id,used),stockResultGuard(db,item.id,item.warehouse_id,-used));
    if(item.reuse&&item.reuse.sourceKind!=='count_baseline'){claims.at(-1).movementId=movementId;statements.push(db.prepare(`SELECT CASE WHEN (${externalReuseSql})=? THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END`).bind(item.id,item.reuse.external));}
    if(plannedBalance)statements.push(plannedBalance.guard);
    const consumeNote=item.reuse?.sourceKind==='count_baseline'?'انتقال مالکیت هولدر شمارش مصوب؛ ماده خام تازه نیست':item.reuse?'انتقال مالکیت هولدر برگشتی از دمونتاژ؛ ماده خام تازه نیست':'مصرف مستقیم ماژول '+(definition.displayName||definition.name)+(unitApproval?'؛ '+unitApproval.source+'؛ کد EC013':'');
    statements.push(db.prepare('UPDATE inventory_items SET current_qty=COALESCE(?,current_qty-?),last_movement_at=? WHERE id=? AND warehouse_id=? AND item_name=? AND unit=? AND catalog_item_id=? AND lot_number=? AND current_qty>=?').bind(plannedBalance?.nextQuantity??null,used,p.workDate,item.id,item.warehouse_id,item.item_name,item.unit,item.catalog_item_id||'',item.lot_number||'',used),guard(db),movement(db,user,p,item,-used,'production_consume',consumeNote,movementId));
    if(item.reuse&&item.reuse.sourceKind!=='count_baseline')statements.push(db.prepare('INSERT INTO assembly_module_reuse_claims(id,item_id,source_receipt_id,record_id,execution_receipt_id,movement_id,quantity) VALUES(?,?,?,?,?,?,?)').bind(crypto.randomUUID(),item.id,item.reuse.receiptId,p.recordId,receiptId,movementId,used));
    if(!left)break;
   }
   }catch(error){
    if(!(error instanceof AssemblyModuleError))throw error;
    inputErrors.push(error);
    for(const allocation of allocations.splice(allocationsBefore)){
     const item=stocks.find(row=>row.id===allocation.itemId);
     if(item)item.available+=allocation.quantity;
    }
    claims.length=claimsBefore;
   }
  }
  if(inputErrors.length||shortages.length){
   const firstInputError=inputErrors[0];
   const issues=[...new Set([
    ...inputErrors.map(error=>error.message),
    ...shortages.map(s=>`کسری «${s.name}»${s.catalogCode?' (کد '+s.catalogCode+')':s.sourceStage?' (مرحلهٔ تأمین «'+s.sourceStage+'»)':''}: ${s.shortage} ${s.unit}؛ موجود ${s.available}، نیاز ${s.required}.${sideRivetShortageNote(definition.family,s.sourceStage)}`),
   ])];
   fail(issues.join(' '),firstInputError?.status??422,firstInputError?.code??'INSUFFICIENT_STOCK',{
    ...firstInputError?.details,issues,shortages,previewInputs,
   });
  }
  const plannedOutputs=definition.kind==='disassembly'?[...definition.outputs]:[{name:definition.name,quantity:1,unit:'عدد',disposition:'wip'}];
  if(p.totalCount>p.healthyCount)plannedOutputs.push({name:definition.name,quantity:1,unit:'عدد',disposition:'repair'});
  for(const out of plannedOutputs){
   const quantity=out.quantity*(out.disposition==='repair'?p.totalCount-p.healthyCount:p.healthyCount);if(!Number.isSafeInteger(quantity))fail('تعداد خروجی قابل ثبت نیست.');if(!quantity)continue;
   const side=definition.family==='stapler'&&definition.name===sideRivetStage&&out.name===sideRivetStage&&out.disposition==='wip';
   const approved=side?requireSideRivetCatalog(catalog):null;
   if(approved)statements.push(sideRivetCatalogFence(db,approved.id));
   const item={id:'AMDOUT-'+crypto.randomUUID(),warehouse_id:assembly.id,item_name:approved?.name||out.name,unit:out.unit,lot_number:''};
   outputs.push({itemId:item.id,name:out.name,...(approved?{catalogItemId:approved.id,itemName:item.item_name}:{}),quantity,disposition:out.disposition,warehouseId:assembly.id,unit:out.unit});
   statements.push(db.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,lot_number,current_qty,last_movement_at,catalog_item_id) VALUES(?,?,?,'assembly_module',?,'',?,?,?)").bind(item.id,assembly.id,item.item_name,item.unit,quantity,p.workDate,approved?.id||''),movement(db,user,p,item,quantity,'production_output',definition.kind==='disassembly'?'بازگشت هولدر قابل استفاده از دمونتاژ':'خروجی نیمه‌ساخته ماژول'));
   // Existing operational consumers can reuse an exactly matching WIP identity.
   // This links actual output only; it never constructs definitions from ERP data.
   const old=await db.prepare("SELECT version_id,entity_key FROM assembly_flow_entities WHERE family=? AND name=? AND kind=? ORDER BY version_id LIMIT 2").bind(definition.family,out.name,out.disposition==='reusable'?'raw':'module').all();
   if(old.results.length===1&&out.disposition!=='repair')statements.push(db.prepare('INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES(?,?,?)').bind(item.id,old.results[0].version_id,old.results[0].entity_key));
  }
 }
 const trace=await planAssemblyTraceUse(db,p,definition,receipt,receiptId);if(!Array.isArray(trace)){statements.splice(1,0,...trace.before);statements.push(...trace.after);}
 statements.splice(1,0,db.prepare('INSERT INTO assembly_module_receipts(id,record_id,revision_no,definition_revision_id,definition_json,receipt_json) VALUES(?,?,?,?,?,?)').bind(receiptId,p.recordId,previous?previous.revision_no+1:1,state.revisionId,JSON.stringify(definition),JSON.stringify(receipt)));
 for(const o of outputs)statements.push(db.prepare('INSERT INTO assembly_module_output_links(item_id,receipt_id,family,module_id,output_name,disposition) VALUES(?,?,?,?,?,?)').bind(o.itemId,receiptId,definition.family,definition.id,o.name,o.disposition));
 return {statements,receipt,definition,revisionId:state.revisionId,previewInputs};
}
const receiptGuard=(db,before)=>db.prepare("SELECT CASE WHEN (SELECT id FROM assembly_module_receipts WHERE record_id=? ORDER BY revision_no DESC LIMIT 1)=? THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END").bind(before.record_id,before.id);
/** Quantity corrections use the historical recipe. A different module uses its reviewed current definition. */
export async function reviseModuleExecution(db,user,beforeRecord,afterRecord,wasteRows,{cancel=false,definitionRevisionId}={}){
 const before=await readModuleReceipt(db,beforeRecord.id);if(!before)return null;
 if(before.receipt.status==='cancelled')fail('ثبت ماژول ابطال شده است.',409);
 const identityChanged=['module_name','product_name','activity_type','record_mode'].some(k=>beforeRecord[k]!==afterRecord[k]);
 if(identityChanged&&(afterRecord.activity_type!=='production'||beforeRecord.record_mode!==afterRecord.record_mode||!canCorrectDirectModuleIdentity(before.definition,before.receipt)))fail('تغییر محصول یا ماژول برای این رسید نیازمند تعیین تکلیف مرجع یا ردیابی است. امکان ابطال مستند و ثبت مجدد را بررسی کنید.',409,'MODULE_IDENTITY_REQUIRES_NEW_RECORD');
 const changed=cancel||identityChanged||beforeRecord.total_count!==afterRecord.total_count||beforeRecord.healthy_count!==afterRecord.healthy_count||JSON.stringify(before.receipt.wasteRows)!==JSON.stringify(wasteRows);
 if(!changed)return [receiptGuard(db,before)];
 const dependentSql="SELECT 1 FROM assembly_module_receipts r,json_each(r.receipt_json,'$.referenceSources') s WHERE json_extract(s.value,'$.recordId')=? LIMIT 1";
 if(await db.prepare(dependentSql).bind(beforeRecord.id).first())fail('این آزمون یا ماژول مرجع مرحله بعد است؛ ابتدا سند وابسته را اصلاح کنید.',409,'MODULE_OUTPUT_IN_USE');
 const protectOperationalLock=before.definition.family==='stapler'&&before.definition.name==='ماژول فایر';
 if(protectOperationalLock&&await db.prepare(dependentLockQcSql).bind(beforeRecord.id).first())fail('این فایر مرجع آزمون قفل است؛ ابتدا سند وابسته را تعیین تکلیف کنید.',409,'MODULE_OUTPUT_IN_USE');
 const statements=[receiptGuard(db,before)],restored=new Map(),compensationAllocations=[],compensationOutputs=[],p={recordId:beforeRecord.id,workDate:afterRecord.work_date};
 const stockRevision=identityChanged||before.receipt.approvedRawIdentities?.some(identity=>identity.unitApproval)?await db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').first():null;
 const editableStock=identityChanged?new Map((await reservationStock(db)).map(item=>[item.id,item.available])):null;
 if(stockRevision)statements.push(stockRevisionGuard(db,stockRevision.revision));
 if(protectOperationalLock)statements.push(db.prepare(`SELECT CASE WHEN NOT EXISTS(${dependentLockQcSql}) THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END`).bind(beforeRecord.id));
 statements.push(db.prepare(`SELECT CASE WHEN NOT EXISTS(${dependentSql}) THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END`).bind(beforeRecord.id));
 for(const output of before.receipt.outputs){
  const item=await db.prepare('SELECT * FROM inventory_items WHERE id=?').bind(output.itemId).first();
  const downstream=await db.prepare('SELECT 1 FROM inventory_movements WHERE item_id=? AND reference_no<>? LIMIT 1').bind(output.itemId,beforeRecord.id).first();
  const tested=await db.prepare("SELECT 1 FROM assembly_module_receipts r,json_each(r.receipt_json,'$.referenceSources') s WHERE json_extract(s.value,'$.recordId')=? OR json_extract(s.value,'$.itemId')=? LIMIT 1").bind(beforeRecord.id,output.itemId).first();
  if(!item||item.current_qty!==output.quantity||downstream||tested)fail('خروجی این آمار مصرف، منتقل یا مرجع آزمون شده است؛ ابتدا سند وابسته را اصلاح کنید.',409,'MODULE_OUTPUT_IN_USE');
  if(identityChanged){
   if(item.warehouse_id!==output.warehouseId||item.unit!==output.unit||item.item_name!==(output.itemName||output.name)||(item.catalog_item_id||'')!==(output.catalogItemId||'')||item.lot_number)fail('مشخصات انباری خروجی از زمان ثبت تغییر کرده است. ابتدا مشخصات و سند مرتبط را تطبیق دهید.',409,'MODULE_OUTPUT_IN_USE');
   if((editableStock.get(output.itemId)||0)<output.quantity)fail('تمام خروجی این آمار در انبار آزاد نیست. ابتدا رزرو یا سند وابسته را تعیین تکلیف کنید.',409,'MODULE_OUTPUT_IN_USE');
   const dependentOutputSql='SELECT 1 FROM assembly_module_washes WHERE item_id=? UNION ALL SELECT 1 FROM assembly_module_trace_positions WHERE item_id=?';
   if(await db.prepare(dependentOutputSql).bind(output.itemId,output.itemId).first())fail('خروجی شست‌وشو یا ردیابی شده است؛ ابتدا سند وابسته را تعیین تکلیف کنید.',409,'MODULE_OUTPUT_IN_USE');
   statements.push(db.prepare(`SELECT CASE WHEN NOT EXISTS(${dependentOutputSql}) THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END`).bind(output.itemId,output.itemId));
  }
  const movementId='AMMV-'+crypto.randomUUID();compensationOutputs.push({itemId:item.id,movementId,quantity:output.quantity});
  statements.push(db.prepare("SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM inventory_movements WHERE item_id=? AND reference_no<>?) AND NOT EXISTS(SELECT 1 FROM assembly_module_receipts r,json_each(r.receipt_json,'$.referenceSources') s WHERE json_extract(s.value,'$.recordId')=? OR json_extract(s.value,'$.itemId')=?) THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END").bind(output.itemId,beforeRecord.id,beforeRecord.id,output.itemId),stockTransactionGuard(db,item.id,item.warehouse_id,output.quantity),stockResultGuard(db,item.id,item.warehouse_id,-output.quantity),db.prepare('UPDATE inventory_items SET current_qty=current_qty-? WHERE id=? AND current_qty=?').bind(output.quantity,item.id,output.quantity),guard(db),movement(db,user,p,item,-output.quantity,'adjust','برگشت خروجی رسید ماژول برای اصلاح/ابطال',movementId));
 }
 for(const a of before.receipt.allocations){const item=await db.prepare('SELECT * FROM inventory_items WHERE id=?').bind(a.itemId).first();if(!item||item.warehouse_id!==a.warehouseId||item.unit!==a.unit||item.item_name!==a.itemName||(item.catalog_item_id||'')!==a.catalogItemId||String(item.lot_number||'')!==String(a.lot||''))fail('هویت موجودی مصرف‌شده تغییر کرده است؛ اصلاح متوقف شد.',409);
  const restoredBefore=restored.get(item.id)||0,converted=approvedUnitForAllocation(before.receipt,a);
  const balance=converted?convertedBalance(db,item,Number(exactQuantitySum([item.current_qty,restoredBefore])),a.quantity):null;
  restored.set(item.id,converted?Number(exactQuantitySum([restoredBefore,a.quantity])):restoredBefore+a.quantity);
  const movementId='AMMV-'+crypto.randomUUID();
  compensationAllocations.push({itemId:a.itemId,movementId,quantity:a.quantity,warehouseId:a.warehouseId,itemName:a.itemName,unit:a.unit});
  if(balance)statements.push(balance.guard);
  statements.push(stockResultGuard(db,item.id,item.warehouse_id,a.quantity),db.prepare('UPDATE inventory_items SET current_qty=COALESCE(?,current_qty+?) WHERE id=? AND warehouse_id=? AND unit=? AND item_name=? AND catalog_item_id=? AND lot_number=?').bind(balance?.nextQuantity??null,a.quantity,item.id,a.warehouseId,a.unit,a.itemName,a.catalogItemId,String(a.lot||'')),guard(db),movement(db,user,p,item,a.quantity,'adjust','برگشت مصرف رسید ماژول برای اصلاح/ابطال',movementId));
  if(a.kind==='reuse_custody')statements.push(db.prepare('INSERT INTO assembly_module_reuse_claims(id,item_id,source_receipt_id,record_id,execution_receipt_id,movement_id,quantity) VALUES(?,?,?,?,?,?,?)').bind(crypto.randomUUID(),a.itemId,a.sourceReceiptId,beforeRecord.id,before.id,movementId,-a.quantity));
 }
 const traceReversal=await reverseAssemblyTraceUse(db,before,{cancel,compensationAllocations});
 if(cancel){const receipt={...before.receipt,status:'cancelled',allocations:[],outputs:[],cancelledReceiptId:before.id,compensationAllocations,traceSourceRefreshes:traceReversal.sourceRefreshes};statements.push(db.prepare('INSERT INTO assembly_module_receipts(id,record_id,revision_no,definition_revision_id,definition_json,receipt_json) VALUES(?,?,?,?,?,?)').bind('AMRC-'+crypto.randomUUID(),before.record_id,before.revision_no+1,before.definition_revision_id,JSON.stringify(before.definition),JSON.stringify(receipt)));}
 else{const next=await planModuleExecution(db,user,{recordId:beforeRecord.id,productName:afterRecord.product_name,moduleName:afterRecord.module_name,totalCount:afterRecord.total_count,healthyCount:afterRecord.healthy_count,workDate:afterRecord.work_date,definitionRevisionId:identityChanged?definitionRevisionId:before.definition_revision_id,wasteRows,referenceSources:before.receipt.referenceSources,reusableHolderItemId:before.receipt.reusableHolderItemId},{previous:before,restored,restoringMovementIds:compensationAllocations.map(a=>a.movementId),...(identityChanged?{identityCorrection:{previousReceiptId:before.id,compensationAllocations,compensationOutputs}}:{})});statements.push(...next.statements);}
 statements.push(...traceReversal.statements);return statements;
}
