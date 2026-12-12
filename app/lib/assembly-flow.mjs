import {requireSideRivetCatalog,sideRivetCatalogFence} from './stapler-side-rivet.mjs';
import {applySteelPinPolicy,steelPinPartName} from './steel-mandrel-pin.mjs';
import { activeModuleRecordSql } from './module-cancellation-state.mjs';
import {DANESH_LABEL_HANDOFF_RULE,DANESH_LABEL_HANDOFF_SOURCE,readLabelHandoff,moduleDeferredInputs} from './assembly-label-handoff.mjs';
import {normalizeModuleText,moduleWasteParts,moduleOperationTitle,isRecordOnlyModule} from './module-context.mjs';
import {finalHolderName,planOperationalHolder} from './operational-holder-custody.mjs';
import {clipPressContract,installClipPress} from './clip-press-flow.mjs';
import {readNailExtension,nailInputs,nailExtensionStatements} from './assembly-nail-extension.mjs';
import {STAPLER_WIP_ITEMS,STAPLER_RECORD_ONLY_OPERATIONS} from './stapler-pilot.mjs';
import {productionDateKey} from './factory-integrity.mjs';
import {reservationStock} from './production-supply.mjs';
import {sideRivetShortageNote,longBottomSpringParents,resolveApprovedAssemblyIdentity} from './assembly-source-approvals.mjs';
import {staplerIndicatorCatalog,staplerIndicatorEvidence,staplerIndicatorFence,staplerIndicatorInput,staplerIndicatorProduct} from './stapler-indicator-policy.mjs';
import {planTrocarTyvek,trocarTyvekEvidence,trocarTyvekFence,trocarTyvekRoute} from './trocar-tyvek-policy.mjs';
import {isTrocarSiliconeTwelveInput,trocarSiliconeTwelve,trocarSiliconeTwelveCatalog} from './trocar-silicone-policy.mjs';
import {ModuleInventoryPlanError,ModuleInventoryShortageError} from './module-inventory-error.mjs';
import {formatStockQuantity} from './stock-quantity.mjs';
import {isLabelAttachmentModule} from './ready-packaging-statistics.mjs';
import installedSource from '../data/assembly-module-source.json' with {type:'json'};
import {exactHemoclipComponent,hemoclipAssemblyInput,hemoclipComponentCodeMatches} from './hemoclip-identities.mjs';
import {commonOpticalCannulaAssembly,commonTrocarAssembly} from './production-activity.mjs';
import {operationalRecipeStageIsSupported,readOperationalRecipeState,operationalRecipeHeadGuard,overlayOperationalRecipeInputs} from './assembly-operational-recipes.mjs';
const key=(family,name)=>family+':'+normalizeModuleText(name);
// Project out only the 28 reviewed, source-backed authenticity edges. The
// installed recipe, its entities, and the original source remain historical evidence.
const authenticityRule='omit-authenticity-bom-edges-v1';
const authenticityEdgeKey=(parent,component,row,quantity)=>JSON.stringify([parent,component,row,quantity]);
const authenticityEdges=new Set(installedSource.sources.flatMap(source=>source.rows
 .filter(row=>/^برچسب اصالت /.test(row.ComponentItemCode)&&row.QtyPer===1)
 .map(row=>authenticityEdgeKey(key(source.family,row.ParentItemCode),key(source.family,row.ComponentItemCode),row.row,row.QtyPer))));
function isSourceAuthenticityEdge(parent,line){
 return authenticityEdges.has(authenticityEdgeKey(parent,line.component_key??line.entity_key,line.source_row,line.quantity));
}
const error=message=>{throw Error(message);};
const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)))),b=>b.toString(16).padStart(2,'0')).join('');
const familyOf=name=>/استپلر/.test(name)?'stapler':/کلیپس/.test(name)?'clips':/تروکار/.test(name)?'trocar':'';
const stockGuard=(db)=>db.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END");
import {ambiguousCountLot,assemblyRawStockSql,countedWipMatchSqlFor} from './assembly-stock-stage.mjs';
export {assemblyRawStockSql} from './assembly-stock-stage.mjs';

export async function importAssemblyFlow(db,input,user){
 if(user?.id!=='usr-milad-zamani')error('دسترسی تغییر مسیر مونتاژ ندارید.');
 if(input?.cutoff!=='1405/07/29'||!Array.isArray(input.rows)||!Array.isArray(input.recipes)||!input.rows.length||!input.recipes.length||typeof input.reason!=='string'||input.reason.trim().length<5)error('مرجع یا علت مسیر مونتاژ معتبر نیست.');
 const digest=await hash(input),id='ASM-FLOW-'+digest;
 const existing=await db.prepare('SELECT id FROM assembly_flow_versions LIMIT 1').first();
 if(existing){if(existing.id===id)return {id,replayed:true};error('مسیر قبلی فعال است؛ نسخهٔ جدید فقط با استثنای مدیریت و تطبیق موجودی قابل اعمال است.');}
 const catalog=(await db.prepare('SELECT id,code,name,base_unit AS unit FROM inventory_catalog WHERE is_active=1').all()).results;
 const masterStatements=[],masterCodes=new Set();
 if(input.approvedMasters!==undefined&&!Array.isArray(input.approvedMasters))error('مرجع کد کالا معتبر نیست.');
 for(const master of input.approvedMasters||[]){
  if(!master||typeof master.code!=='string'||!/^EL00[1-8]$/.test(master.code)||typeof master.name!=='string'||!master.name.trim()||master.name.length>200||master.unit!=='عدد'||typeof master.source!=='string'||!/^https:\/\/bpa\.anbaronline\.ir\/Product\/(?:Edit|Complementary)\/\d+$/.test(master.source)||masterCodes.has(master.code))error('تعریف کد باید از مرجع واقعی و یکتا باشد.');masterCodes.add(master.code);
  const prior=(await db.prepare('SELECT id,code,name,base_unit AS unit,is_active FROM inventory_catalog WHERE upper(code)=?').bind(master.code).all()).results;
  if(prior.length){if(prior.length!==1||!prior[0].is_active||normalizeModuleText(prior[0].name)!==normalizeModuleText(master.name)||prior[0].unit!==master.unit)error('تعریف موجود کد با مرجع مغایرت دارد؛ بازنویسی خودکار نشد.');continue;}
  const c={id:'CAT-AO-'+master.code,code:master.code,name:master.name,unit:master.unit};catalog.push(c);
  masterStatements.push(db.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit,category,description,created_by_user_id,created_by_name) VALUES(?,?,?,?,'بسته‌بندی',?,?,?)").bind(c.id,c.code,c.name,c.unit,'مرجع انبارآنلاین: '+master.source,user.id,user.displayName),db.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'catalog','import_master','inventory_catalog',?,?,?,?,?,?)").bind('AUD-'+crypto.randomUUID(),c.id,'افزودن کد واقعی از مرجع انبارآنلاین','{}',JSON.stringify({...c,source:master.source}),user.id,user.displayName));
 }
 const assembly=await db.prepare("SELECT id FROM warehouses WHERE code='WH-ASSEMBLY' AND is_active=1").first();if(!assembly)error('انبار مونتاژ فعال نیست.');
 const entities=new Map(),parents=new Set(input.recipes.map(r=>key(r.family,r.parent)));
 function add(family,name){if(!['stapler','clips','trocar'].includes(family)||typeof name!=='string'||!name.trim()||name.length>300)error('هویت قطعه یا ماژول معتبر نیست.');const k=key(family,name);if(entities.has(k))return entities.get(k);
  const kind=family==='stapler'&&['ماژول فایر','تست عملکرد 1'].includes(name)?'qc':parents.has(k)?/^بسته[\s‌]?بندی/.test(name)?'ready':'module':'raw';
  const code=kind==='raw'?input.codeMap?.[k]||'':family==='stapler'?STAPLER_WIP_ITEMS.find(([,n])=>n===name)?.[0]||'':'';
  const matches=code?catalog.filter(c=>c.code.toUpperCase()===code.toUpperCase()):[];
  if(matches.length>1)error('کد کالا چندمعناست.');
  const c=matches[0],unit=kind==='raw'?(c?.unit==='عدد'?'عدد':''):'عدد';
  const e={key:k,family,name:normalizeModuleText(name),kind,catalog:c,unit,status:kind==='raw'&&!unit?'unit_or_code_missing':'linked'};entities.set(k,e);return e;
 }
 const balances=new Map();for(const r of input.rows){if(!Number.isFinite(r.quantity)||r.quantity<0||r.quantity>1e12)error('مانده مبنا معتبر نیست.');const e=add(r.family,r.name);if(balances.has(e.key))error('ردیف مبنا تکراری است.');balances.set(e.key,r.quantity);}
 const recipes=[];for(const r of input.recipes){if(!Number.isFinite(r.quantity)||r.quantity<0||r.quantity>1e6||!Number.isSafeInteger(r.sourceRow))error('مقدار مصرف معتبر نیست.');const parent=add(r.family,r.parent),component=add(r.family,r.component);
  // The owner's explicit QC-fire ruling overrides the old spreadsheet edge.
  if(component.kind==='qc'||r.quantity===0)continue;
  recipes.push({parent,component,quantity:r.quantity,sourceRow:r.sourceRow});
 }
 const graph=new Map();for(const r of recipes){const children=graph.get(r.parent.key)||[];children.push(r.component.key);graph.set(r.parent.key,children);}const visiting=new Set(),visited=new Set();function visit(k){if(visiting.has(k))error('چرخه در مسیر مصرف فایل مرجع وجود دارد.');if(visited.has(k))return;visiting.add(k);for(const child of graph.get(k)||[])visit(child);visiting.delete(k);visited.add(k);}for(const k of graph.keys())visit(k);
 const stocks=(await db.prepare('SELECT * FROM inventory_items WHERE warehouse_id=? ORDER BY id').bind(assembly.id).all()).results;
 const movements=(await db.prepare('SELECT item_id,quantity,movement_date FROM inventory_movements WHERE warehouse_id=?').bind(assembly.id).all()).results;
 const groups=new Map();for(const e of entities.values()){
  if(['ready','qc'].includes(e.kind)||e.status!=='linked'||!balances.has(e.key))continue;
  const gk=e.catalog?'catalog:'+e.catalog.id:e.key;
  if(!groups.has(gk))groups.set(gk,{entities:[],quantity:0,stocks:[]});const g=groups.get(gk);g.entities.push(e);g.quantity+=balances.get(e.key);
 }
 const statements=[...masterStatements,db.prepare('INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES(?,?,?,?,?,?)').bind(id,digest,input.cutoff,input.reason.trim(),user.id,user.displayName)];let linked=0;const blocked=[];
 const adjustments=[];
 for(const [gk,g] of groups){const e=g.entities[0];g.stocks=stocks.filter(s=>e.catalog?s.catalog_item_id===e.catalog.id:!s.catalog_item_id&&normalizeModuleText(s.item_name)===e.name&&s.item_category==='assembly_module');
  if(g.stocks.some(s=>s.unit!==e.unit)){for(const a of g.entities)a.status='unit_conflict';blocked.push(...g.entities.map(a=>a.key));continue;}
  const deltas=new Map();for(const m of movements.filter(m=>g.stocks.some(s=>s.id===m.item_id))){const date=productionDateKey(m.movement_date);if(!date)error('تاریخ گردش قبلی معتبر نیست؛ ابتدا آن را بررسی کنید.');if(date>input.cutoff)deltas.set(m.item_id,(deltas.get(m.item_id)||0)+Number(m.quantity));}
  const post=[...deltas.values()].reduce((n,q)=>n+q,0),opening=g.quantity+[...deltas.values()].reduce((n,q)=>n+Math.min(0,q),0);
  if(opening<0||!Number.isSafeInteger(opening)){for(const a of g.entities)a.status='stocktake_required';blocked.push(...g.entities.map(a=>a.key));continue;}
  const before=g.stocks.reduce((n,s)=>n+Number(s.current_qty),0),adjustId='ASMO-'+(await hash(gk)).slice(0,24),itemId='ASMB-'+(await hash(gk)).slice(0,24),date='1405/07/30';
  const ms=[];for(const s of g.stocks){const target=Math.max(0,deltas.get(s.id)||0),change=target-Number(s.current_qty);
   ms.push(db.prepare('UPDATE inventory_items SET current_qty=?,last_movement_at=? WHERE id=? AND current_qty=?').bind(target,date,s.id,s.current_qty),stockGuard(db));
   if(change)ms.push(movement(db,`${adjustId}-${s.id}`,assembly.id,s.id,s.item_name,s.unit,change,s.lot_number,date,id,'اصلاح مبنای پایان۲۹مهر؛ حفظ گردش بعد از قطع',user));
   if(target>0&&e.kind!=='raw')ms.push(db.prepare('INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES(?,?,?)').bind(s.id,id,e.key));
  }
  if(opening>0){ms.push(db.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,lot_number,current_qty,catalog_item_id,last_movement_at) VALUES(?,?,?,'assembly_opening',?,'',?,?,?)").bind(itemId,assembly.id,e.name,e.unit,opening,e.catalog?.id||'',date),movement(db,adjustId,assembly.id,itemId,e.name,e.unit,opening,'',date,id,'مبنای موقت مصوب؛ Lot تعیین نشده؛ منفی‌های اصلی در دفتر مرجع محفوظ',user),db.prepare('INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES(?,?,?)').bind(itemId,id,e.key));}
  ms.push(db.prepare('INSERT INTO assembly_flow_opening_adjustments(id,version_id,entity_keys,before_quantity,source_quantity,post_cutoff_delta,after_quantity,detail_json) VALUES(?,?,?,?,?,?,?,?)').bind(adjustId,id,JSON.stringify(g.entities.map(a=>a.key)),before,g.quantity,post,g.quantity+post,JSON.stringify(g.stocks.map(s=>({id:s.id,before:s.current_qty,after:Math.max(0,deltas.get(s.id)||0),lot:s.lot_number})))));
  adjustments.push(...ms);linked+=g.entities.length;
 }
 for(const e of entities.values())statements.push(db.prepare('INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES(?,?,?,?,?,?,?,?,?)').bind(id,e.key,e.family,e.name,e.kind,e.catalog?.id||'',e.catalog?.code||'',e.unit,e.status));
 for(const r of recipes)statements.push(db.prepare('INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES(?,?,?,?,?)').bind(id,r.parent.key,r.component.key,r.quantity,r.sourceRow));
 await db.batch([...statements,...adjustments]);return {id,replayed:false,entities:entities.size,linked,blocked,masterDefinitionsAdded:masterStatements.length/2};
}
function movement(db,id,warehouse,item,name,unit,qty,lot,date,reference,notes,user){return db.prepare('INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,'adjust',warehouse,item,name,unit,qty,lot,date,reference,notes,user.id,user.displayName);}
// Retire only this owner-rejected alternate packing choice. Keep the immutable
// source entity/recipe and explicit historical edit/replay path intact.
const retiredNewRoute = e => e.family==='stapler'&&e.entity_key==='stapler:بسته بندی 03001'&&e.name==='بسته بندی 03001';
const opticalCannulaStages = new Set(commonOpticalCannulaAssembly.stageKeys);
const opticalCannulaPressKey = 'trocar:پرس کانولا سایز 12';
const opticalCannulaCapKey = 'trocar:پیش تولید در کانولا';
const opticalPackingDedupRule = 'optical-packing-press-only-14050919-v1';
const opticalRedundantDirectCannulaKeys = new Set([opticalCannulaCapKey, 'trocar:کانولا شیرخورده سایز 12', 'trocar:پیش تولید کانولا سایز 12']);
const opticalUltrasonicPressKeys = new Set(['trocar:پرس التراسونیک سایز 12 - ولو 4 تکه', 'trocar:پرس التراسونیک سایز 12 - ولو یک تکه']);
const opticalPackingKeys = [
 'trocar:بسته بندی تروکار اپتیکال - ولو یک تکه',
 'trocar:بسته بندی تروکار اپتیکال - ولو 4 تکه',
];
const doubleTenSteelOnePieceKey = 'trocar:بسته بندی 10 دوقلو استیل - ولو یک تکه';
const doubleFiveSteelKey = 'trocar:بسته بندی سایز 5 دوقلو استیل';
const trocarValveVariant=name=>/ولو\s*(?:یک|1)\s*تکه/.test(name)?'one':/ولو\s*(?:4|چهار)\s*تکه/.test(name)?'four':'';

function normalizeOpticalPackingInputs(parentKey, inputs, {applyDedup = true} = {}) {
 if (!applyDedup || !opticalPackingKeys.includes(parentKey)) return {inputs, deduplicated: false};
 const keyOf = item => item.component_key ?? item.entity_key;
 if (!inputs.some(item => keyOf(item) === opticalCannulaPressKey && Number(item.quantity) > 0)) {
  return {inputs, deduplicated: false};
 }
 const filtered = inputs.filter(item => !opticalRedundantDirectCannulaKeys.has(keyOf(item)));
 return {inputs: filtered, deduplicated: filtered.length !== inputs.length};
}

function opticalSharedModuleKeys(productName, size, rows, inputs) {
 if (!/اپتیک/.test(productName) || /دوقلو|دابل|double/i.test(productName) || (size && size !== '12')) return new Set();
 const selectedValve = trocarValveVariant(normalizeModuleText(productName));
 const roots = new Set(rows.filter(row => row.kind === 'ready' && opticalPackingKeys.includes(row.entity_key)
  && (!selectedValve || trocarValveVariant(row.name) === selectedValve)).map(row => row.entity_key));
 // Read only positive edges in the installed reference. Allowing an activity
 // under optical must still reach the exact same intermediate identity and lot.
 const allowed = new Set();
 for (const line of inputs) {
  if (Number(line.quantity) > 0 && roots.has(line.parent_key)
    && (opticalCannulaStages.has(line.component_key) || opticalUltrasonicPressKeys.has(line.component_key))) {
   allowed.add(line.component_key);
  }
 }
 if (allowed.has(opticalCannulaPressKey)) {
  const queue = [...allowed];
  while (queue.length) {
   const parentKey = queue.shift();
   for (const line of inputs) {
    if (Number(line.quantity) > 0 && line.parent_key === parentKey
      && (opticalCannulaStages.has(line.component_key) || line.component_key === opticalCannulaCapKey)
      && !allowed.has(line.component_key)) {
     allowed.add(line.component_key);
     queue.push(line.component_key);
    }
   }
  }
 }
 return allowed;
}

export async function assemblyRouteOptions(db,productName,{includeRetired=false,operationalRecipe=false,pinnedRecipeRevisionId}={}){
 const installed=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='assembly_flow_versions'").first();if(!installed)return {active:false,routes:[]};
 const version=await db.prepare('SELECT id FROM assembly_flow_versions LIMIT 1').first();if(!version)return {active:false,routes:[]};
 const common=commonTrocarAssembly(productName),routeProduct=common?.routeProduct||productName;
 const recipeState=operationalRecipe?await readOperationalRecipeState(db,version.id,pinnedRecipeRevisionId):null;
 const family=familyOf(routeProduct),size=/(?:^|\D)(5|10|12)(?:\D|$)/.exec(normalizeModuleText(routeProduct))?.[1];
 const rows=(await db.prepare("SELECT e.* FROM assembly_flow_entities e WHERE e.version_id=? AND e.family=? AND e.kind IN ('module','ready') AND EXISTS(SELECT 1 FROM assembly_flow_inputs i WHERE i.version_id=e.version_id AND i.parent_key=e.entity_key)").bind(version.id,family).all()).results;
 const inputs=(await db.prepare('SELECT i.parent_key,i.component_key,i.quantity,i.source_row,e.name FROM assembly_flow_inputs i JOIN assembly_flow_entities e ON e.version_id=i.version_id AND e.entity_key=i.component_key WHERE i.version_id=?').bind(version.id).all()).results;
 const sharedOptical=family==='trocar'?opticalSharedModuleKeys(routeProduct,size,rows,inputs):new Set();
 const routes=rows.filter(e=>{if(common&&!common.stageKeys.includes(e.entity_key))return false;if(!includeRetired&&retiredNewRoute(e))return false;if(family==='clips'){const clipSize=n=>/ایکس|xlarge|(?:^|[^a-z])xl(?:[^a-z]|$)/i.test(n)?'xl':/لارج|large|(?:^|[^a-z])l(?:[^a-z]|$)/i.test(n)?'l':/مدیوم|medium|(?:^|[^a-z])m(?:[^a-z]|$)/i.test(n)?'m':'';const a=clipSize(routeProduct),b=clipSize(e.name);return !a||!b||a===b;}if(family!=='trocar')return true;if(e.kind==='ready'){
 const dual=n=>/دوقلو|دابل|double/i.test(n),single=n=>/سینگل|single/i.test(n);
 if((single(routeProduct)&&dual(e.name))||(dual(routeProduct)&&single(e.name)))return false;
 const allowDoubleTenSteel=size==='10'&&dual(routeProduct)&&!/اپتیک/.test(routeProduct)&&!/استیل/.test(routeProduct)
  &&e.entity_key===doubleTenSteelOnePieceKey;
 const allowDoubleFiveSteel=size==='5'&&dual(routeProduct)&&!/اپتیک/.test(routeProduct)&&!/استیل/.test(routeProduct)
  &&e.entity_key===doubleFiveSteelKey;
 if(/استیل/.test(routeProduct)!==/استیل/.test(e.name)&&!allowDoubleTenSteel&&!allowDoubleFiveSteel)return false;
 const v=trocarValveVariant(routeProduct);if(v&&trocarValveVariant(e.name)!==v)return false;
 }
 if(size==='5'&&['مونتاژ ناخنی','پیش تولید در کانولا','پیش تولید ولو 4 تکه','پیش تولید ولو یک تکه'].includes(e.name))return false;
 const legacyValve=['10','12'].includes(size)&&e.kind==='module'&&['trocar:پیش تولید ولو یک تکه','trocar:پیش تولید ولو 4 تکه'].includes(e.entity_key);
 const approvedOpticalCannula=e.kind==='module'&&e.entity_key===key('trocar',e.name)&&sharedOptical.has(e.entity_key);
 if(/اپتیک/.test(e.name)!==/اپتیک/.test(routeProduct)&&!legacyValve&&!approvedOpticalCannula)return false;
 const s=/(?:سایز\s*|بسته بندی\s*)(5|10|12)(?:\D|$)/.exec(e.name)?.[1];return !size||!s||s===size;
 }).map(e=>{
  const stageInputs=inputs.filter(i=>i.parent_key===e.entity_key);
  const effectiveInputs=includeRetired?stageInputs:normalizeOpticalPackingInputs(e.entity_key,stageInputs).inputs;
  return {
   label:e.name,title:e.name,family:e.family,group:e.kind==='ready'?'packaging':'main',entityKey:e.entity_key,
   parts:effectiveInputs.map(i=>includeRetired?i.name:steelPinPartName(version.id,i)),
  };
 });
 if(recipeState?.revisionId){
  const names=new Map((await db.prepare('SELECT entity_key,name FROM assembly_flow_entities WHERE version_id=?').bind(version.id).all()).results.map(e=>[e.entity_key,e.name]));
  for(const candidate of routes){
   const override=recipeState.overrides[candidate.entityKey];
   if(override)candidate.parts=override.map(input=>names.get(input.componentKey)).filter(Boolean);
  }
 }
 const clipPress=family==='clips'?clipPressContract(routeProduct,rows,inputs):null;
 if(clipPress&&!routes.some(r=>r.entityKey===clipPress.press.entity_key)){
  const {press,assembly,glue}=clipPress;
  const glueRoute=routes.find(r=>r.entityKey===glue.entity_key);
  if(glueRoute)glueRoute.parts=glueRoute.parts.map(name=>name===assembly.name?press.name:name);
  routes.push({label:press.name,title:press.name,family:'clips',group:'main',entityKey:press.entity_key,parts:[assembly.name]});
 }
 if(family==='trocar'&&['10','12'].includes(size)&&!/اپتیک/.test(routeProduct)){
  const nail=await readNailExtension(db,version.id);
  if(nail){if(!routes.some(r=>r.entityKey===nail.entity.entity_key))routes.push(nail.routeOption);
   for(const row of routes)if(nail.parentKeys.includes(row.entityKey))row.parts=[...row.parts.filter(name=>!nail.rawInputs.some(e=>e.name===name)),nail.entity.name];}
 }
 return {active:Boolean(family),versionId:version.id,clipPress,recipeState,routes:routes.map(row=>({...row,title:moduleOperationTitle(row.label)}))};
}
export class AssemblyInputAuthorityError extends Error {}

const assemblyInputRows = `SELECT e.*,i.quantity,i.source_row FROM assembly_flow_inputs i
 JOIN assembly_flow_entities e ON e.version_id=i.version_id AND e.entity_key=i.component_key
 WHERE i.version_id=? AND i.parent_key=? ORDER BY i.component_key`;

/** Project the same approved inputs as a new assembly form, before any stock reads. */
export async function readAssemblyOperationalDefinitionTree(db, productName, planning) {
 const flow=planning?.flow||await assemblyRouteOptions(db,productName,{operationalRecipe:true});
 if(!flow.routes.length)return {revisionId:null,roots:[],stages:[]};
 const [entities,edges,catalog,assembly,nail]=await Promise.all([
  db.prepare('SELECT * FROM assembly_flow_entities WHERE version_id=?').bind(flow.versionId).all(),
  db.prepare(`SELECT e.*,i.parent_key,i.quantity,i.source_row FROM assembly_flow_inputs i
    JOIN assembly_flow_entities e ON e.version_id=i.version_id AND e.entity_key=i.component_key
    WHERE i.version_id=? ORDER BY i.parent_key,i.component_key`).bind(flow.versionId).all(),
  db.prepare('SELECT id,code,name,base_unit,is_active FROM inventory_catalog').all(),
  db.prepare("SELECT id FROM warehouses WHERE code='WH-ASSEMBLY' AND is_active=1").first(),
  /تروکار/.test(productName)&&/(?:^|\D)(10|12)(?:\D|$)/.test(normalizeModuleText(productName))&&!/اپتیک/.test(productName)
   ?readNailExtension(db,flow.versionId):null,
 ]);
 const entityById=new Map(entities.results.map(row=>[row.entity_key,row]));
 const inputByStage=new Map();
 for(const row of edges.results){
  if(!inputByStage.has(row.parent_key))inputByStage.set(row.parent_key,[]);
  inputByStage.get(row.parent_key).push(row);
 }
 const context={flow,entityById,inputByStage,catalog:catalog.results,assembly,nail,planning};
 const stages=await Promise.all(flow.routes.map(async route=>{
  const stage={id:route.entityKey,name:route.title||route.label,
   kind:route.group==='packaging'?'ready':'module'};
  try{
   const definition=await assemblyConversionStatements(db,{productName,moduleName:route.label,totalCount:1,healthyCount:1},context);
   return {...stage,...definition,issue:''};
  }catch(cause){
   // Keep the installed source visible even when an operational identity is blocked.
   return {...stage,inputs:(inputByStage.get(stage.id)||[]).filter(row=>!isSourceAuthenticityEdge(stage.id,row)).map(row=>definitionTreeInput(row,false,planning)),
    issue:cause?.status===422||cause?.status===409||cause instanceof AssemblyInputAuthorityError?cause.message:
     'اعتبارسنجی مصرف این مرحله کامل نشد؛ ردیف‌های مرجع نصب‌شده نمایش داده می‌شوند.'};
  }
 }));
 const ids=new Set(stages.map(stage=>stage.id));
 const nested=new Set();
 for(const stage of stages)for(const input of stage.inputs){
  if(input.childId&&!ids.has(input.childId)){
   input.childId=null;
   input.review=true;
  }
  if(input.childId&&stage.id!==input.childId)nested.add(input.childId);
 }
 const roots=stages.filter(stage=>stage.kind==='ready').map(stage=>stage.id);
 return {revisionId:flow.versionId,roots:roots.length?roots:stages.filter(stage=>!nested.has(stage.id)).map(stage=>stage.id),stages};
}

function definitionTreeInput(input,deferred=false,planning){
 return {id:input.entity_key,childId:input.kind==='raw'?null:input.entity_key,name:input.name,code:input.catalog_code||'',
  quantity:input.quantity*(input.unitApproval?.factor||1),unit:input.unit||'',deferred,
  ...(planning?{kind:input.kind,catalogItemId:input.catalog_id||''}:{}),
  review:input.stock_status!=='linked'||(input.kind==='raw'&&!input.catalog_id)};
}

// A new sibling can invalidate a previously unique count even when the
// selected item's own identity is unchanged. Check before the first debit.
function countLotGuard(db,warehouse,version,stage,physical){
 const hasCount=physical.some(row=>row.counted_stage);
 const snapshot=hasCount?physical.map(row=>[row.id,row.entity_key,row.lot_number]):[];
 return db.prepare(`SELECT CASE WHEN NOT EXISTS(
  SELECT i.id,s.entity_key,i.lot_number FROM inventory_items i
  JOIN assembly_flow_stock_entities s ON s.item_id=i.id
  JOIN assembly_flow_entities e ON e.version_id=s.version_id AND e.entity_key=s.entity_key
  WHERE i.warehouse_id=? AND i.current_qty>0 AND s.version_id=? AND i.unit=?
   AND ((?=1 AND s.entity_key=?) OR (e.family=? AND e.name=? AND ${countedWipMatchSqlFor('i','e')}))
  EXCEPT SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]') FROM json_each(?)
 ) THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END`)
 .bind(warehouse,version,stage.unit,Number(hasCount),stage.entity_key,stage.family,stage.name,JSON.stringify(snapshot));
}

export async function assemblyConversionStatements(db,p,definitionTree){
 const error=message=>{throw p.captureInputs?new AssemblyInputAuthorityError(message):Error(message);};
 const captured=[];
 if(!Number.isSafeInteger(p.totalCount)||p.totalCount<=0||!Number.isSafeInteger(p.healthyCount)||p.healthyCount<0||p.healthyCount>p.totalCount)error('تعداد کل و سالم معتبر نیست.');
 if(!Array.isArray(p.wasteRows||[])||(p.wasteRows||[]).some(w=>!Number.isSafeInteger(w.count)||w.count<=0||typeof w.part!=='string'))error('تعداد یا قطعهٔ ضایعات معتبر نیست.');
 const useCurrentRecipe=!p.captureInputs&&!p.restored&&!p.workOrder&&(p.operationalRecipe===true||Boolean(definitionTree));
 const options=definitionTree?.flow||await assemblyRouteOptions(db,p.productName,{includeRetired:Boolean(p.restored),operationalRecipe:useCurrentRecipe});if(!options.active)return null;
 const moduleName=normalizeModuleText(p.moduleName),selected=options.routes.find(r=>r.label===moduleName);
 const clips=familyOf(p.productName)==='clips';
 if(clips&&moduleName==='چاپ قطعات')error('چاپ قطعات برای کلیپس تعریف نشده است.');
 const recordOnly=!selected&&isRecordOnlyModule(p.productName,moduleName);
 if(!selected&&!recordOnly)error('ماژول را از مسیر مصوب فایل مرجع انتخاب کنید؛ آمار بدون مصرف برای این ماژول ثبت نمی‌شود.');
 if(recordOnly&&!clips)return [];
 if(recordOnly&&!p.wasteRows?.length)return p.preview?[]:[db.prepare("UPDATE record_operation_details SET details_json=json_set(details_json,'$.assemblyFlowWasteVersion',?) WHERE record_id=?").bind(options.versionId,p.recordId)];
 const nailContext=definitionTree?definitionTree.nail:/تروکار/.test(p.productName)&&/(?:^|\D)(10|12)(?:\D|$)/.test(normalizeModuleText(p.productName))&&!/اپتیک/.test(p.productName)?await readNailExtension(db,options.versionId):null;
 const prior=p.restored?await db.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').bind(p.recordId).first():null;
 let priorDetails={};try{priorDetails=JSON.parse(prior?.details_json||'{}');}catch{ /* best-effort: failure is intentionally ignored */ }
 const storedRecipeId=priorDetails.assemblyRecipeRevisionId;
 const supportedRecipe=selected&&operationalRecipeStageIsSupported(selected.entityKey);
 if(p.restored&&((Object.hasOwn(priorDetails,'assemblyRecipeStageKey')&&priorDetails.assemblyRecipeStageKey!==selected?.entityKey)
   ||(storedRecipeId&&(!supportedRecipe||typeof storedRecipeId!=='string'))))
  throw Object.assign(Error('تعریف ثبت‌شدهٔ مصرف با مرحلهٔ قبلی مطابقت ندارد.'),{status:409});
 const recipeState=supportedRecipe&&(p.restored&&storedRecipeId
  ?await readOperationalRecipeState(db,options.versionId,storedRecipeId):options.recipeState);
 if(supportedRecipe&&useCurrentRecipe&&p.expectedOperationalRecipeRevisionId!==undefined&&
    p.expectedOperationalRecipeRevisionId!==(recipeState?.revisionId||''))
  throw Object.assign(Error('نسخهٔ دستور مصرف تغییر کرده است. پیش‌نمایش را تازه کنید.'),{status:409,code:'ASSEMBLY_RECIPE_PREVIEW_STALE'});
 if(p.preview&&supportedRecipe&&useCurrentRecipe)p.preview.operationalRecipeRevisionId=recipeState?.revisionId||'';
 const useNail=Boolean(nailContext&&(!p.restored||(priorDetails.assemblyNailExtension?.rule===nailContext.rule&&priorDetails.assemblyNailExtension?.versionId===options.versionId))&&selected&&(selected.entityKey===nailContext.entity.entity_key||nailContext.parentKeys.includes(selected.entityKey)));
 const clipPress=options.clipPress,isClipPress=Boolean(clipPress&&selected?.entityKey===clipPress.press.entity_key);
 const useClipGlue=Boolean(clipPress&&selected?.entityKey===clipPress.glue.entity_key&&(!p.restored||priorDetails.clipGluePressVersion===options.versionId));
 // Freeze each historical glue record to the source policy under which it was issued.
 const directPressGlue=useClipGlue&&(!p.restored||priorDetails.clipGlueInput==='pressed-stock');
 const sourceEntity=selected&&!isClipPress&&(definitionTree?definitionTree.entityById.get(selected.entityKey):
  await db.prepare('SELECT * FROM assembly_flow_entities WHERE version_id=? AND entity_key=?').bind(options.versionId,selected.entityKey).first());
 const route=isClipPress?clipPress.press:selected?(sourceEntity||(useNail&&selected.entityKey===nailContext.entity.entity_key?nailContext.entity:null)):{name:moduleName,kind:'qc'};
 if(!route)error('مسیر مصرف ماژول در نسخهٔ مرجع یافت نشد.');
 const assembly=definitionTree?definitionTree.assembly:await db.prepare("SELECT id FROM warehouses WHERE code='WH-ASSEMBLY' AND is_active=1").first();if(!assembly)error('انبار مونتاژ فعال نیست.');
 const catalog=definitionTree?.catalog||(await db.prepare('SELECT id,code,name,base_unit,is_active FROM inventory_catalog').all()).results;
 const priorIndicator=priorDetails.staplerIndicatorApproval;
 const indicatorProduct=route.family==='stapler'&&route.kind==='ready'&&route.entity_key===staplerIndicatorInput.parentKey&&(!p.restored||priorIndicator)
   ?await staplerIndicatorProduct(db,p.productName):null;
 if(priorIndicator&&!indicatorProduct)throw Object.assign(Error('مسیر ثبت قبلی اندیکاتور EO863 قابل تغییر نیست.'),{status:409});
 const indicator=indicatorProduct?staplerIndicatorCatalog(catalog,assembly.id,priorIndicator):null;
 const priorTyvek=priorDetails.trocarTyvekApproval;
 const tyvekPolicy=trocarTyvekRoute(route.entity_key);
 const tyvekPlan=!p.captureInputs&&route.kind==='ready'&&tyvekPolicy&&(!p.restored||priorTyvek)
   ?await planTrocarTyvek(db,p.productName,tyvekPolicy,{catalog,warehouseId:assembly.id,prior:priorTyvek,restored:p.restored,bomRevisionId:definitionTree?.planning?.bomRevisionId}):null;
 if(priorTyvek&&!tyvekPlan)throw Object.assign(Error('محصول و مرحلهٔ سند دارای مصرف تایوک قابل تغییر نیست.'),{status:409});
 const tyvek=tyvekPlan?.item;
 const priorSilicone=priorDetails.trocarSiliconeApproval;
 const siliconeRoute=route.entity_key===trocarSiliconeTwelve.parentKey&&route.family==='trocar'&&route.kind==='module';
 const silicone=siliconeRoute?trocarSiliconeTwelveCatalog(catalog):null;
 if(priorSilicone&&(!silicone||priorSilicone.catalogId!==silicone.id||priorSilicone.warehouseId!==assembly.id
   ||priorSilicone.code!==silicone.code||priorSilicone.unit!==silicone.base_unit))
   throw Object.assign(Error(trocarSiliconeTwelve.conflictMessage),{status:409});
 const useSilicone=silicone&&(!p.restored||priorSilicone||(p.captureInputs&&p.priorSpringCatalogIds?.includes(silicone.id)));
 const cachedInputs=definitionTree?(definitionTree.inputByStage.get(route.entity_key)||[]):null;
 const rawBaseInputs=selected
  ? cachedInputs??(await db.prepare(assemblyInputRows).bind(options.versionId,route.entity_key).all()).results
  : [];
 const applyOpticalDedup=!p.restored
  ||(priorDetails.opticalPackingCannulaDedup?.rule===opticalPackingDedupRule&&priorDetails.opticalPackingCannulaDedup?.versionId===options.versionId);
 const {inputs:baseInputs,deduplicated:opticalPackingDedup}=normalizeOpticalPackingInputs(route.entity_key,rawBaseInputs,{applyDedup:applyOpticalDedup});
 const hasRecipeOverride=Boolean(recipeState?.overrides?.[route.entity_key]);
 let inputs=(await overlayOperationalRecipeInputs(db,recipeState,route.entity_key,baseInputs)).map(e=>{
  const clip=hemoclipAssemblyInput(route.entity_key,e.entity_key);
  if(clip&&e.source_row===clip.sourceRow){
   const current=exactHemoclipComponent(clip,catalog);
   if(!current||e.kind!=='raw'||e.stock_status!=='linked'||e.catalog_id!==clip.catalogItemId
     ||!hemoclipComponentCodeMatches(clip,e.catalog_code)||e.unit!==clip.unit||e.quantity!==clip.quantity)
    error('هویت یا ضریب شش‌عددی کلیپس در مسیر مصوب با شناسنامهٔ قطعه مطابقت ندارد.');
   return {...e,catalog_code:current.code,identityApproval:{source:'همان شناسهٔ قطعهٔ کلیپس در مسیر مصوب مونتاژ'}};
  }
  if(indicator&&e.entity_key===staplerIndicatorInput.componentKey&&e.kind==='raw'&&e.catalog_code===staplerIndicatorInput.legacyCode&&e.quantity===staplerIndicatorInput.quantity)
   return {...e,catalog_id:indicator.id,catalog_code:indicator.code,unit:staplerIndicatorInput.unit,stock_status:'linked',ownerStaplerIndicator:true,identityApproval:staplerIndicatorInput};
  if(tyvek&&e.entity_key===tyvekPolicy.componentKey&&e.kind==='raw'&&e.source_row===tyvekPolicy.sourceRow&&
    e.quantity===tyvekPolicy.sourceQuantity&&!e.catalog_id&&!e.catalog_code){
   return {...e,catalog_id:tyvek.id,catalog_code:tyvek.code,unit:tyvekPolicy.unit,quantity:tyvekPolicy.quantity,
    stock_status:'linked',ownerTrocarTyvek:true,identityApproval:tyvekPolicy};
  }
  if(useSilicone&&isTrocarSiliconeTwelveInput(e)){
   return {...e,catalog_id:silicone.id,catalog_code:silicone.code,unit:silicone.base_unit,stock_status:'linked',
    verifiedTrocarSilicone:true,identityApproval:trocarSiliconeTwelve};
  }
  const springCode=e.entity_key==='trocar:فنر کلید'?'ET022':e.entity_key==='trocar:فنر کف بلند'?'ET020':'';
  const springCatalog=springCode?catalog.filter(c=>c.is_active&&String(c.code).toUpperCase()===springCode):[];
  const priorSpring=springCode&&p.captureInputs&&p.restored?catalog.filter(c=>p.priorSpringCatalogIds?.includes(c.id)&&String(c.code).toUpperCase()===springCode):[];
  if(priorSpring.length&&(springCatalog.length!==1||springCatalog[0].id!==priorSpring[0].id))throw Object.assign(Error('هویت فنر در رسید قبلی با کاتالوگ فعال تطابق ندارد؛ اصلاح خودکار متوقف شد.'),{status:409});
  const frozenSpring=p.restored&&priorDetails.mandrelSpringApproval?.[e.entity_key];
  if(frozenSpring&&(springCatalog.length!==1||springCatalog[0].id!==frozenSpring))throw Object.assign(Error('هویت فنر ثبت قبلی با کاتالوگ فعال تطابق ندارد؛ اصلاح خودکار متوقف شد.'),{status:409});
  const priorIdentity=springCatalog.length===1&&p.captureInputs&&p.priorSpringCatalogIds?.includes(springCatalog[0].id);
  const bladeCatalog=e.entity_key==='trocar:تیغ سایز 5'?catalog.filter(c=>c.is_active&&String(c.code).toUpperCase()==='ET001'):[];
  const frozenBlade=p.restored&&priorDetails.bladeFiveApproval?.[e.entity_key];
  const priorBladeIdentity=bladeCatalog.length===1&&p.captureInputs&&p.restored&&p.priorSpringCatalogIds?.includes(bladeCatalog[0].id);
  if(frozenBlade&&(bladeCatalog.length!==1||bladeCatalog[0].id!==frozenBlade))throw Object.assign(Error('هویت تیغ ثبت قبلی با کاتالوگ فعال تطابق ندارد؛ اصلاح خودکار متوقف شد.'),{status:409});
  const mandrelParents=['trocar:ماندرن پلی کربنات سایز 5','trocar:ماندرن استیل سایز 5','trocar:ماندرن سایز 10','trocar:ماندرن استیل سایز 10','trocar:ماندرن سایز 12','trocar:ماندرن استیل سایز 12'];
  const targetSpring=(e.entity_key==='trocar:فنر کلید'&&mandrelParents.includes(route.entity_key)&&((!e.catalog_id&&!e.catalog_code)||e.catalog_code==='ITM-55B210CF'))||(e.entity_key==='trocar:فنر کف بلند'&&longBottomSpringParents.includes(route.entity_key)&&!e.catalog_id&&!e.catalog_code);
  if(p.restored&&p.captureInputs&&targetSpring&&!priorIdentity)throw Object.assign(Error('هویت فنر در رسید قبلی با مرجع مصوب قابل تطبیق نیست؛ اصلاح خودکار متوقف شد.'),{status:409});
  return resolveApprovedAssemblyIdentity(e,catalog,{parentKey:route.entity_key,legacyRevision:Boolean(p.restored&&!frozenSpring&&!priorIdentity&&!frozenBlade&&!priorBladeIdentity)});
 });
 const steelPin=applySteelPinPolicy(options.versionId,route.entity_key,inputs,catalog,p,priorDetails.steelMandrelPin);
 if(indicator&&!inputs.some(e=>e.ownerStaplerIndicator))throw Object.assign(Error('ردیف مصوب اندیکاتور EO863 در مسیر بسته‌بندی استپلر تطابق ندارد.'),{status:priorIndicator?409:422});
 if(tyvek&&!inputs.some(e=>e.ownerTrocarTyvek))throw Object.assign(Error('ردیف مصوب تایوک '+tyvekPolicy.code+' در مسیر بسته‌بندی انتخاب‌شده تطابق ندارد.'),{status:priorTyvek?409:422});
 if(priorSilicone&&!inputs.some(e=>e.verifiedTrocarSilicone))throw Object.assign(Error(trocarSiliconeTwelve.conflictMessage),{status:409});
 if(useClipGlue)inputs=inputs.map(input=>input.entity_key===clipPress.assembly.entity_key?{...clipPress.press,quantity:1}:input);
 if(isClipPress)inputs=[{...clipPress.assembly,quantity:1}];
 if(useNail)inputs=nailInputs(nailContext,route,inputs);
 const omitAuthenticity=!p.restored||priorDetails.assemblyAuthenticityPolicy===authenticityRule;
 const inputCount=inputs.length;
 if(omitAuthenticity)inputs=inputs.filter(input=>!isSourceAuthenticityEdge(route.entity_key,input));
 const removedAuthenticity=inputs.length!==inputCount;
 const labelHandoff=route.kind==='ready'&&(!p.restored||Boolean(readLabelHandoff(priorDetails)));
 const deferred=labelHandoff?moduleDeferredInputs(inputs):null;
 if(definitionTree)return {inputs:inputs.map(row=>definitionTreeInput(row,Boolean(deferred?.deferred.includes(row)),definitionTree.planning)),
  ...(definitionTree.planning?{unit:route.unit,catalogItemId:route.catalog_id,linked:route.stock_status==='linked'}:{})};
 if(deferred)inputs=deferred.kept;
 // Only revisions of previously approved records retain the packing source.
 // New registrations consume every input from the assembly warehouse.
 const packIndicator=route.family==='stapler'&&route.kind==='ready'&&inputs.some(e=>e.kind==='raw'&&e.catalog_code==='EO864')&&Boolean(p.restored)&&priorDetails.indicatorWarehouseApproval==='EO864-WH-PACK-14050819';
 const packing=packIndicator?await db.prepare("SELECT id FROM warehouses WHERE code='WH-PACK' AND is_active=1").first():null;
 if(packIndicator&&!packing)error('انبار بسته‌بندی فعال برای مصرف اندیکاتور یافت نشد.');
 if(clips){
  const allowed=new Set(moduleWasteParts(p.productName,moduleName,selected?options.routes:[...options.routes,{label:moduleName,parts:[]} ]));
  const extraNames=[...new Set((p.wasteRows||[]).map(w=>normalizeModuleText(w.part)).filter(name=>!inputs.some(e=>e.name===name)))];
  for(const name of extraNames){
   if(!allowed.has(name))error('قطعهٔ ضایعات باید از ورودی همین مسیر یا بسته‌بندی همین سایز کلیپس باشد.');
   const entity=await db.prepare("SELECT * FROM assembly_flow_entities WHERE version_id=? AND family='clips' AND kind='raw' AND name=?").bind(options.versionId,name).first();
   if(!entity)error('نگاشت قطعهٔ ضایعات کلیپس در مسیر مصوب یافت نشد.');
   inputs.push({...resolveApprovedAssemblyIdentity(entity,catalog),quantity:0,wasteOnly:true});
  }
 }
 const washes=(await db.prepare('SELECT item_id,source_product,source_module FROM assembly_module_washes').all()).results;
 const washed=new Map(washes.map(r=>[r.item_id,r]));
 const stock=(await db.prepare(`
  SELECT i.*,i.current_qty physical_qty,(${assemblyRawStockSql}) AS raw_eligible,s.entity_key,s.version_id AS stock_version,e.family counted_family,e.name counted_stage
  FROM inventory_items i
  LEFT JOIN assembly_flow_stock_entities s ON s.item_id=i.id
  LEFT JOIN assembly_flow_entities e ON e.version_id=s.version_id AND e.entity_key=s.entity_key
   AND e.version_id=? AND ${countedWipMatchSqlFor('i','e')}
  WHERE i.warehouse_id IN (?,?) ORDER BY i.created_at,i.id
 `).bind(options.versionId,assembly.id,packing?.id||assembly.id).all()).results;
 const reservationState=await reservationStock(db,{...(packIndicator?{stockScope:'all-active'}:{})});
 for(const s of stock)s.current_qty=p.captureInputs&&!reservationState.some(r=>r.id===s.id)?0:Math.max(0,Number(s.current_qty)-Number(reservationState.find(r=>r.id===s.id)?.reserved||0));
 for(const s of stock)s.current_qty+=p.restored?.get(s.id)||0;
 const statements=useNail&&!p.preview&&!p.captureInputs?nailExtensionStatements(db,nailContext,p.recordId,{install:route.entity_key===nailContext.entity.entity_key}):[],needed=inputs.map(e=>({...e,need:e.quantity*p.totalCount*(e.unitApproval?.factor||1)}));
 if(useCurrentRecipe&&supportedRecipe&&recipeState?.schemaReady&&!p.preview){
  statements.push(operationalRecipeHeadGuard(db,recipeState));
  statements.push(db.prepare("UPDATE record_operation_details SET details_json=json_set(details_json,'$.assemblyRecipeRevisionId',?,'$.assemblyRecipeStageKey',?) WHERE record_id=? AND record_type='module'")
    .bind(recipeState.revisionId,route.entity_key,p.recordId),stockGuard(db));
 }
 if(indicator&&!p.preview&&!p.captureInputs)statements.push(staplerIndicatorFence(db,indicatorProduct,assembly.id,indicator));
 if(tyvekPlan&&!p.preview&&!p.captureInputs)statements.push(trocarTyvekFence(db,tyvekPlan.product,assembly.id,tyvek,tyvekPolicy));
 if(isClipPress&&!p.preview&&!p.captureInputs)statements.push(...installClipPress(db,clipPress.press));
 const inputIssues=[],shortageIssues=[];
 let inputStatus=400;
 if(!p.captureInputs&&route.family==='stapler'&&route.name===finalHolderName){
  if(inputs.some(i=>i.catalog_code==='ES009'&&i.quantity>0))error('مرجع محصول نهایی هم‌زمان مصرف هولدر خام دارد؛ مسیر نیازمند بازبینی است.');
  try{
   statements.push(...await planOperationalHolder(db,p,{prior:priorDetails.operationalHolder,stock,warehouseId:assembly.id,versionId:options.versionId}));
  }catch(cause){
   if(cause?.status!==422&&cause?.status!==409)throw cause;
   inputStatus=cause.status;
   inputIssues.push(cause.message);
  }
 }
 if(packIndicator&&!p.preview&&!p.captureInputs)statements.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM warehouses WHERE id=? AND code='WH-PACK' AND is_active=1) AND (SELECT COUNT(*) FROM warehouses WHERE code='WH-PACK' AND is_active=1)=1 THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END").bind(packing.id));
 for(const w of p.wasteRows||[]){
  const row=needed.find(e=>e.name===normalizeModuleText(w.part));
  if(!row){inputIssues.push(`قطعهٔ ضایعات «${w.part}» باید از ورودی همین مسیر باشد.`);continue;}
  row.need+=w.count*(row.unitApproval?.factor||1);
 }
 if(p.preview){p.preview.output=route.name;p.preview.outputQty=recordOnly?0:p.healthyCount;p.preview.destination=recordOnly?'ثبت فعالیت بدون تولید موجودی':route.kind==='ready'?'آماده اعلام تولید':'انبار مونتاژ';}
 for(const e of needed){
  if((e.unit!=='عدد'&&!e.unitApproval&&!(e.ownerTrocarTyvek&&tyvekPolicy.unit===e.unit))||e.stock_status!=='linked'){
   inputIssues.push(`نگاشت کد یا واحد «${e.name}»${e.catalog_code?' (کد '+e.catalog_code+')':''} نیازمند تکمیل است؛ تبدیل واحد یا موجودی فرضی اعمال نشد.`);
   continue;
  }
  if(p.captureInputs&&e.kind==='raw'&&(!catalog.some(c=>c.id===e.catalog_id&&c.is_active&&c.code===e.catalog_code&&c.base_unit===e.unit)||catalog.filter(c=>c.is_active&&c.code.toUpperCase()===String(e.catalog_code).toUpperCase()).length!==1)){
   inputIssues.push(`کد و واحد فعال و یکتای قطعه «${e.name}» در مرجع تأیید نشده است.`);
   continue;
  }
  const pressInput=isClipPress&&e.entity_key===clipPress.assembly.entity_key;
  const glueInput=useClipGlue&&e.entity_key===clipPress.press.entity_key;
  const historicalWash=glueInput&&!directPressGlue;
  const needsWash=historicalWash||(!pressInput&&e.family==='clips'&&e.kind==='module'&&/^ماژول مونتاژ/.test(e.name));
  const candidates=stock.filter(s=>{
   const requiredWarehouse=packIndicator&&e.kind==='raw'&&e.catalog_code==='EO864'?packing.id:assembly.id;
   if(s.warehouse_id!==requiredWarehouse)return false;
   if((e.ownerStaplerIndicator||e.ownerTrocarTyvek||e.verifiedTrocarSilicone)&&s.unit!==e.unit)return false;
   if(glueInput&&directPressGlue){
    if(s.stock_version!==options.versionId||s.unit!==e.unit)return false;
    return s.entity_key===e.entity_key||(s.counted_family===e.family&&s.counted_stage===e.name);
   }
   if(historicalWash){
    const receipt=washed.get(s.id);
    const source=s.entity_key===clipPress.press.entity_key?clipPress.press:s.entity_key===clipPress.assembly.entity_key?clipPress.assembly:null;
    return Boolean(source&&s.id.startsWith('ASMOUT-')&&s.stock_version===options.versionId&&receipt?.source_product===p.productName&&receipt.source_module===source.name);
   }
   if(pressInput)return s.entity_key===e.entity_key&&s.stock_version===options.versionId&&!washed.has(s.id);
   const sameIdentity=e.kind==='raw'?(s.raw_eligible===1&&s.catalog_item_id===e.catalog_id):s.entity_key===e.entity_key;
   const countedWip=!needsWash&&e.kind==='module'&&s.counted_family===e.family&&s.counted_stage===e.name&&s.unit===e.unit;
   return (sameIdentity||countedWip)&&(!needsWash||!s.id.startsWith('ASMOUT-')||washed.has(s.id));
  });
  if(e.kind==='module'&&e.need>0&&!needsWash&&!pressInput){
   const physical=candidates.filter(s=>Number(s.physical_qty)+(p.restored?.get(s.id)||0)>0);
   if(physical.some(s=>s.counted_stage&&ambiguousCountLot(s,physical))){
    inputIssues.push(`سری ساخت شمارش «${e.name}» نامعتبر یا تکراری است؛ پیش از مصرف، موجودی این مرحله را تطبیق دهید.`);
    continue;
   }
   if(!p.preview&&!p.captureInputs)statements.unshift(countLotGuard(db,assembly.id,options.versionId,e,physical));
  }
  let allocated=0;
  if(candidates.some(s=>{
   if(e.need-allocated<=1e-7)return false;
   const used=Math.min(e.need-allocated,s.current_qty);
   if(used<=0)return false;
   allocated+=used;
   return s.unit!==e.unit;
  })){inputIssues.push(`واحد موجودی ${e.name} تطابق ندارد.`);continue;}
  const available=candidates.reduce((n,s)=>n+s.current_qty,0);let left=e.need;
  const identity=e.kind==='raw'&&e.catalog_code?{catalogCode:e.catalog_code}:e.kind==='module'||e.kind==='ready'?{sourceStage:e.name}:{};
  const displayName=e.ownerTrocarTyvek&&tyvekPolicy.code==='ET054'?tyvekPolicy.catalogName:e.name;
  p.preview?.inputs.push({name:displayName,unit:e.unit,requiredQty:e.need,availableQty:available,shortage:Math.max(0,e.need-available),reusable:false,...identity});
  const shortage=available+1e-7<e.need;
  if(shortage){const reference=identity.catalogCode?' (کد '+identity.catalogCode+')':identity.sourceStage?' (مرحلهٔ تأمین «'+identity.sourceStage+'»)':'';
   const stageDetail=sideRivetShortageNote(e.family,identity.sourceStage);
   const warehouseName=packIndicator&&e.catalog_code==='EO864'?'بسته‌بندی':'مونتاژ';
   const message=`موجودی قابل مصرف «${displayName}»${reference} در ${warehouseName} ${available} ${e.unit} است؛ نیاز ${e.need} ${e.unit}، کسری ${formatStockQuantity(e.need-available)} ${e.unit}.${stageDetail}`;
   shortageIssues.push(needsWash?`${message} شست‌وشوی ماژول کلیپس پرس‌شده را تکمیل کنید؛ ماندهٔ شسته‌شده کافی نیست.`:message);
  }
  for(const s of candidates){const used=Math.min(left,s.current_qty);if(used<=0)continue;left-=used;s.current_qty-=used;
   if(p.preview||shortage){if(left<=1e-7)break;continue;}
   const stockEntityKey=e.kind==='raw'?'':s.entity_key;
   if(p.captureInputs){captured.push({itemId:s.id,warehouseId:s.warehouse_id,itemName:s.item_name,unit:s.unit,quantity:used,lot:s.lot_number,catalogItemId:s.catalog_item_id||'',entityKey:stockEntityKey,rawInput:e.kind==='raw'});if(left<=1e-7)break;continue;}
   if(pressInput)statements.push(db.prepare("SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM assembly_module_washes WHERE item_id=?) THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END").bind(s.id));
   if(historicalWash)statements.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM assembly_module_washes WHERE item_id=? AND source_product=? AND source_module=?) THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END").bind(s.id,p.productName,washed.get(s.id).source_module));
   if(e.kind==='raw'){
    statements.push(db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items i WHERE i.id=? AND ${assemblyRawStockSql})
      THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END`).bind(s.id));
   }
   if(!historicalWash&&stockEntityKey&&stockEntityKey!==e.entity_key){
    statements.push(db.prepare(`
     SELECT CASE WHEN EXISTS(
      SELECT 1 FROM inventory_items i
      JOIN assembly_flow_stock_entities s ON s.item_id=i.id
      JOIN assembly_flow_entities e ON e.version_id=s.version_id AND e.entity_key=s.entity_key
      JOIN inventory_catalog c ON c.id=i.catalog_item_id
      WHERE i.id=? AND s.version_id=? AND s.entity_key=?
       AND (i.item_category='assembly_count_baseline' OR (i.item_category='assembly_stock_addendum' AND e.entity_key LIKE 'count-addendum:%' AND e.stock_status='approved_count_addendum')) AND e.catalog_id=c.id
       AND e.catalog_code=c.code AND e.unit=c.base_unit AND c.is_active=1
       AND (?='' OR (e.family='clips' AND e.kind='module' AND e.name=?
        AND ((i.item_category='assembly_stock_addendum' AND e.stock_status='approved_count_addendum' AND e.entity_key LIKE 'count-addendum:%')
         OR (i.item_category='assembly_count_baseline' AND e.stock_status='approved_count_baseline' AND e.entity_key LIKE 'count-baseline:%'))))
     ) THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END
    `).bind(s.id,options.versionId,stockEntityKey,directPressGlue?e.name:'',e.name));
   }
   if(e.unitApproval||e.identityApproval||e.wasteOnly||(hasRecipeOverride&&e.kind==='raw'))statements.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND base_unit=? AND is_active=1) AND (SELECT COUNT(*) FROM inventory_catalog WHERE upper(code)=upper(?) AND is_active=1)=1 THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END").bind(e.catalog_id,e.catalog_code,e.unit,e.catalog_code));
   statements.push(db.prepare("UPDATE inventory_items SET current_qty=current_qty-?,last_movement_at=? WHERE id=? AND warehouse_id=? AND current_qty>=? AND item_name=? AND unit=? AND catalog_item_id=? AND lot_number=? AND (?='' OR EXISTS(SELECT 1 FROM assembly_flow_stock_entities link WHERE link.item_id=inventory_items.id AND link.version_id=? AND link.entity_key=?))").bind(used,p.workDate,s.id,s.warehouse_id,used,s.item_name,s.unit,s.catalog_item_id||'',s.lot_number||'',stockEntityKey,options.versionId,stockEntityKey),stockGuard(db),db.prepare("INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,'production_consume',?,?,?,?,?,?,?,?,?,?,?)").bind('ASMC-'+crypto.randomUUID(),s.warehouse_id,s.id,s.item_name,s.unit,-used,s.lot_number,p.workDate,p.recordId,'مصرف یک‌بارهٔ مسیر مصوب '+route.name+(e.unitApproval?'؛ '+e.unitApproval.source+'؛ کد '+e.catalog_code:'')+(e.identityApproval?'؛ '+e.identityApproval.source+'؛ کد '+e.catalog_code:''),p.userId,p.userName));statements.push(db.prepare(`INSERT INTO assembly_consumptions(id,workflow_record_id,production_order_id,cleanroom_request_id,request_line_id,item_name,unit,quantity,created_by_user_id,created_by_name) SELECT ?,?,r.production_order_id,r.id,l.id,l.item_name,l.unit,?,?,? FROM cleanroom_material_request_lines l JOIN cleanroom_material_requests r ON r.id=l.request_id WHERE 'CRASM-'||l.id=?`).bind('ASC-'+crypto.randomUUID(),p.recordId,used,p.userId,p.userName,s.id));if(left<=1e-7)break;
  }
 }
 const issues=[...new Set([...inputIssues,...shortageIssues])];
 if(p.preview)p.preview.issues.push(...issues);
 else if(inputIssues.length){
  if(p.captureInputs)error(issues.join(' '));
  throw new ModuleInventoryPlanError(issues,inputStatus);
 }else if(shortageIssues.length)throw new ModuleInventoryShortageError(issues);
 if(p.captureInputs)return {versionId:options.versionId,entityKey:route.entity_key||'',allocations:captured};
 if(p.preview){
  if(route.entity_key==='stapler:پرچ بغل'&&!recordOnly&&!p.suppressOutput&&p.healthyCount>0&&!p.restored)requireSideRivetCatalog(catalog);
  return [];
 }
 if(steelPin&&!p.restored)statements.push(db.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES(?,'module',?) ON CONFLICT(record_id) DO UPDATE SET details_json=json_set(details_json,'$.steelMandrelPin',json(?))").bind(p.recordId,JSON.stringify({steelMandrelPin:steelPin}),JSON.stringify(steelPin)));
 if(opticalPackingDedup&&!p.restored){
  const marker={rule:opticalPackingDedupRule,versionId:options.versionId,source:'تأیید مالک: فقط پرس کانولا سایز ۱۲ ورودی مستقیم کانولا زیر بسته‌بندی اپتیکال ۱۲ است'};
  statements.push(db.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES(?,'module',?) ON CONFLICT(record_id) DO UPDATE SET details_json=json_set(details_json,'$.opticalPackingCannulaDedup',json(?))").bind(p.recordId,JSON.stringify({opticalPackingCannulaDedup:marker}),JSON.stringify(marker)));
 }
 if(indicator&&!p.restored)statements.push(staplerIndicatorEvidence(db,p.recordId,assembly.id,indicator));
 if(tyvek&&!p.restored)statements.push(trocarTyvekEvidence(db,p.recordId,assembly.id,tyvek));
 if(!p.restored&&inputs.some(e=>e.verifiedTrocarSilicone)){
  const approval={catalogId:silicone.id,warehouseId:assembly.id,code:silicone.code,unit:silicone.base_unit};
  statements.push(db.prepare("UPDATE record_operation_details SET details_json=json_set(details_json,'$.trocarSiliconeApproval',json(?)) WHERE record_id=? AND record_type='module'").bind(JSON.stringify(approval),p.recordId));
 }
 if(useClipGlue&&!p.restored)statements.push(db.prepare("UPDATE record_operation_details SET details_json=json_set(details_json,'$.clipGluePressVersion',?,'$.clipGlueInput','pressed-stock') WHERE record_id=? AND record_type='module'").bind(options.versionId,p.recordId));
 if(!p.restored&&inputs.some(e=>e.ownerSpringApproval)){const identities=Object.fromEntries(inputs.filter(e=>e.ownerSpringApproval).map(e=>[e.entity_key,e.catalog_id]));statements.push(db.prepare("UPDATE record_operation_details SET details_json=json_set(details_json,'$.mandrelSpringApproval',json(?)) WHERE record_id=? AND record_type='module'").bind(JSON.stringify(identities),p.recordId));}
 if(!p.restored&&inputs.some(e=>e.ownerBladeApproval)){const identities=Object.fromEntries(inputs.filter(e=>e.ownerBladeApproval).map(e=>[e.entity_key,e.catalog_id]));statements.push(db.prepare("UPDATE record_operation_details SET details_json=json_set(details_json,'$.bladeFiveApproval',json(?)) WHERE record_id=? AND record_type='module'").bind(JSON.stringify(identities),p.recordId));}
 if(labelHandoff){const marker={rule:DANESH_LABEL_HANDOFF_RULE,source:DANESH_LABEL_HANDOFF_SOURCE,sourceModuleId:p.recordId,deferredInputs:deferred.deferred.map(e=>({entityKey:e.entity_key,name:e.name,catalogCode:e.catalog_code,quantityPerUnit:e.quantity,unit:e.unit}))};
  statements.push(db.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES(?,'module',?) ON CONFLICT(record_id) DO UPDATE SET details_json=json_set(details_json,'$.labelsDeferred',json(?))").bind(p.recordId,JSON.stringify({labelsDeferred:marker}),JSON.stringify(marker)));
  if(removedAuthenticity&&!p.restored)statements.push(db.prepare("UPDATE record_operation_details SET details_json=json_set(details_json,'$.assemblyAuthenticityPolicy',?) WHERE record_id=? AND record_type='module'").bind(authenticityRule,p.recordId),stockGuard(db));
 }
 if(!recordOnly&&!p.suppressOutput&&p.healthyCount>0){const item='ASMOUT-'+p.recordId,lot='ASM-'+p.recordId;
  const existing=stock.find(s=>s.id===item);
  const sideOutput=route.entity_key==='stapler:پرچ بغل';
  const newCatalog=sideOutput&&!existing?requireSideRivetCatalog(catalog):null;
  if(newCatalog)statements.push(sideRivetCatalogFence(db,newCatalog.id));
  const outputName=newCatalog?.name||(sideOutput&&existing?existing.item_name:route.name);
  const outputCatalogId=newCatalog?.id||(sideOutput&&existing?existing.catalog_item_id:route.catalog_id)||'';
  if(existing){statements.push(db.prepare("UPDATE inventory_items SET item_name=?,current_qty=?,catalog_item_id=?,last_movement_at=? WHERE id=? AND current_qty=0").bind(outputName,p.healthyCount,outputCatalogId,p.workDate,item),stockGuard(db),db.prepare('UPDATE assembly_flow_stock_entities SET version_id=?,entity_key=? WHERE item_id=?').bind(options.versionId,route.entity_key,item));}
  else statements.push(db.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,lot_number,current_qty,catalog_item_id,last_movement_at) VALUES(?,?,?,'assembly_module','عدد',?,?,?,?)").bind(item,assembly.id,outputName,lot,p.healthyCount,outputCatalogId,p.workDate),db.prepare('INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES(?,?,?)').bind(item,options.versionId,route.entity_key));
  statements.push(db.prepare("INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,'production_output',?,?,?,'عدد',?,?,?,?,?,?,?)").bind('ASMO-'+crypto.randomUUID(),assembly.id,item,outputName,p.healthyCount,lot,p.workDate,p.recordId,'خروجی کامل مسیر مصوب '+route.name,p.userId,p.userName));
 }
 if(recordOnly)statements.push(db.prepare("UPDATE record_operation_details SET details_json=json_set(details_json,'$.assemblyFlowWasteVersion',?) WHERE record_id=?").bind(options.versionId,p.recordId));
 else statements.push(db.prepare('INSERT INTO assembly_record_routes(record_id,version_id,entity_key) VALUES(?,?,?) ON CONFLICT(record_id) DO UPDATE SET version_id=excluded.version_id,entity_key=excluded.entity_key').bind(p.recordId,options.versionId,route.entity_key));return statements;
}

export async function assemblyReadySources(db,productName,workOrder=''){
 const flow=await assemblyRouteOptions(db,productName);if(!flow.active)return {active:false,sources:[]};
 const rows=(await db.prepare(`SELECT m.id,m.work_date AS workDate,m.product_name AS productName,m.module_name AS moduleName,m.work_order AS workOrder,i.current_qty AS remainingQty,(SELECT details_json FROM record_operation_details d WHERE d.record_id=m.id) AS operationDetails FROM module_records m JOIN assembly_record_routes r ON r.record_id=m.id JOIN assembly_flow_entities e ON e.version_id=r.version_id AND e.entity_key=r.entity_key JOIN inventory_items i ON i.id='ASMOUT-'||m.id WHERE e.kind='ready' AND m.record_mode='operational' AND ${activeModuleRecordSql("m.id")} AND m.product_name=? AND (m.work_order='' OR m.work_order=?) AND i.current_qty>0 ORDER BY m.work_date,m.id`).bind(productName,workOrder).all()).results;
 return {active:true,readyRoutes:flow.routes.filter(route=>route.group==='packaging').map(route=>route.title),sources:rows.map(row=>({...row,labelHandoff:readLabelHandoff(row.operationDetails)}))};
}
export async function allocateAssemblyReady(db,p){
 if(!Number.isSafeInteger(p.quantity)||p.quantity<=0||typeof p.productName!=='string'||!p.productName||typeof p.workOrder!=='string'||!p.workOrder)error('تعداد یا دستور اعلام تولید معتبر نیست.');
 const item=await db.prepare(`SELECT i.*,r.version_id,r.entity_key,m.product_name,m.work_order,m.module_name,m.work_date FROM inventory_items i JOIN assembly_record_routes r ON i.id='ASMOUT-'||r.record_id JOIN assembly_flow_entities e ON e.version_id=r.version_id AND e.entity_key=r.entity_key JOIN module_records m ON m.id=r.record_id WHERE r.record_id=? AND m.record_mode='operational' AND ${activeModuleRecordSql('m.id')} AND e.kind='ready'`).bind(p.moduleId).first();if(!item||item.product_name!==p.productName||(item.work_order&&item.work_order!==p.workOrder))error('خروجی کامل ماژول با محصول یا دستور تطابق ندارد.');if(productionDateKey(item.work_date)>productionDateKey(p.workDate))error('اعلام تولید نمی‌تواند قبل از تولید ماژول باشد.');
 return [db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM module_records m JOIN assembly_record_routes r ON r.record_id=m.id JOIN assembly_flow_entities e ON e.version_id=r.version_id AND e.entity_key=r.entity_key WHERE m.id=? AND m.record_mode='operational' AND ${activeModuleRecordSql('m.id')} AND m.product_name=? AND m.work_order=? AND m.module_name=? AND m.work_date=? AND r.version_id=? AND r.entity_key=? AND e.kind='ready') THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END`).bind(p.moduleId,p.productName,item.work_order,item.module_name,item.work_date,item.version_id,item.entity_key),db.prepare('UPDATE inventory_items SET current_qty=current_qty-?,last_movement_at=? WHERE id=? AND warehouse_id=? AND item_name=? AND unit=? AND lot_number=? AND current_qty>=?').bind(p.quantity,p.workDate,item.id,item.warehouse_id,item.item_name,item.unit,item.lot_number||'',p.quantity),stockGuard(db),db.prepare('INSERT INTO assembly_ready_allocations(workflow_id,module_id,item_id,quantity) VALUES(?,?,?,?)').bind(p.workflowId,p.moduleId,item.id,p.quantity),db.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,'production_consume',?,?,?,?,?,?,?,?,?,?,?)`).bind('ASMD-'+crypto.randomUUID(),item.warehouse_id,item.id,item.item_name,item.unit,-p.quantity,item.lot_number,p.workDate,p.workflowId,'اعلام تولید از محصول کامل؛ قطعات قبلاً مصرف شده‌اند',p.userId,p.userName)];
}

export function mergeAssemblyContext(flow,legacy){
 if(!flow.active)return legacy;
 const recordOnly=new Set([...STAPLER_RECORD_ONLY_OPERATIONS,'QC کلیپس','تست نشتی','تیغ و روغن','تست عملکرد 1','دمونتاژ پیش تولید ماژول 1']);
 const clips=[...flow.routes,...legacy].some(r=>['clip','clips'].includes(r.family));
 return [...flow.routes,...legacy.filter(r=>(recordOnly.has(r.label)||r.needsBomRoute)&&!flow.routes.some(a=>a.label===r.label||(isLabelAttachmentModule(a.label)&&isLabelAttachmentModule(r.label))))].filter(r=>!clips||normalizeModuleText(r.label)!=='چاپ قطعات').map(r=>({...r,title:moduleOperationTitle(r.label)}));
}
