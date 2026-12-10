import {productionPeriod,jalaliMonths,latinDigits} from './production-period.mjs';
import {reportDate} from './management-report-filters.mjs';
import {parseReportDate} from './daily-work-report.mjs';
import {readLabelHandoff} from './assembly-label-handoff.mjs';
import {injectionConsumption} from './injection-consumption.mjs';
import {currentHemoclipProduct,hemoclipProductCodeMatches} from './hemoclip-identities.mjs';

const materials=['PC','ABS'];
const round=value=>Math.round(value*1e9)/1e9;
const json=value=>{try{return typeof value==='string'?JSON.parse(value):value;}catch{return null;}};
const rows=(data,key)=>Array.isArray(data[key])?data[key]:[];
const matches=(list,key,value)=>list.filter(row=>row[key]===value);
const one=(list,key,value)=>{const found=matches(list,key,value);return found.length===1?found[0]:null;};
const textKey=value=>typeof value==='string'&&value.length>0&&value===value.trim()&&![...value].some(char=>char.charCodeAt(0)<32||char.charCodeAt(0)===127);
const canonicalText=value=>latinDigits(String(value??'')).normalize('NFKC').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]+/g,'').toLowerCase();
const uniqueCode=(list,code)=>textKey(code)&&list.filter(row=>typeof row.code==='string'&&row.code.normalize('NFKC').toLowerCase()===code.normalize('NFKC').toLowerCase()).length===1;
function number(value,integer=false,positive=false){
 if(!['number','string'].includes(typeof value)||!/^\d+(?:\.\d+)?$/.test(String(value))||!Number.isFinite(Number(value)))return null;
 const n=Number(value);
 if(n>Number.MAX_SAFE_INTEGER||(positive?n<=0:n<0)||(integer&&(!Number.isSafeInteger(n)||/\.[0-9]*[1-9]/.test(String(value)))))return null;
 return n;
}
function operationDate(value){
 const raw=latinDigits(value??'').trim();
 if(/^\d{4}[/-]\d{2}[/-]\d{2}$/.test(raw)){
  const normalized=raw.replaceAll('-','/'),gregorian=Number(raw.slice(0,4))>=1700;
  if(!parseReportDate(gregorian?normalized.replaceAll('/','-'):normalized))return '';
  return reportDate(gregorian?normalized.replaceAll('/','-'):normalized);
 }
 // Actual timestamps are instants. Date-only business fields never use created_at.
 if(!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?$/.test(raw))return '';
 if(!parseReportDate(raw.slice(0,10)))return '';
 return reportDate(raw);
}
export function parseTehranMonth(params,now=new Date()){
 const allowed=new Set(['month','purpose','export','print','complete']);
 for(const key of params.keys())if(!allowed.has(key)||params.getAll(key).length!==1)throw Error('پارامتر گزارش معتبر نیست.');
 const raw=latinDigits(params.get('month')??reportDate(now.toISOString()).slice(0,7));
 if(!/^1[2-6]\d{2}\/(0[1-9]|1[0-2])$/.test(raw))throw Error('ماه گزارش باید به صورت 1405/08 باشد.');
 const [year,month]=raw.split('/').map(Number),label=`${jalaliMonths[month-1]} ${year}`;
 return {month:raw,label,...productionPeriod(label)};
}
function unique(list,issue,kind){
 const grouped=new Map();
 for(const row of list){const group=grouped.get(row.id)||[];group.push(row);grouped.set(row.id,group);}
 return [...grouped.values()].map(group=>{
  if(group.some(row=>JSON.stringify(row)!==JSON.stringify(group[0]))){issue('DUPLICATE_SOURCE_CONFLICT',group[0].id,'چند نسخهٔ ناسازگار از یک منبع وجود دارد.');return {...group[0],conflict:true};}
  if(!group[0].id){issue('MISSING_SOURCE_ID',kind,'شناسهٔ یکتای سند مشخص نیست.');return {...group[0],conflict:true};}
  return group[0];
 });
}
const unknown=reason=>({status:'unknown',kg:null,reason});
function weight(value){
 if(!['number','string'].includes(typeof value))return null;
 const parsed=number(latinDigits(value).trim().replace('٫','.'));
 return parsed!==null&&parsed<=1e9?parsed:null;
}
function injectionWeight(detail,record){
 const fields={rejectedPieces:'scrapPartWeightKg',runner:'runnerScrapKg',clump:'clumpKg'};
 const empty=reason=>({massKg:null,knownMassKg:0,weightBasis:'unknown',reason});
 if(!detail||typeof detail!=='object'||Array.isArray(detail))return empty('وزن صریح ضایعات تزریق ثبت نشده است.');
 if(Object.hasOwn(detail,'consumption')){
  const basis=detail.consumption;
  try{
   const calculated=injectionConsumption(basis,{totalCount:record.total_count,acceptedCount:record.accepted_count,scrapCount:record.scrap_count});
   if(!calculated||!['totalCount','partsKg','rejectMassKg','runnerScrapKg','clumpKg','materialKg'].every(key=>weight(basis[key])===calculated[key]))return empty('مبنای فرمولی تزریق با تعداد و وزن‌های مشتق‌شده تطابق ندارد.');
   const expected={scrapPartWeightKg:calculated.rejectMassKg,runnerScrapKg:calculated.runnerScrapKg,clumpKg:calculated.clumpKg};
   if(Object.entries(expected).some(([key,value])=>Object.hasOwn(detail,key)&&weight(detail[key])!==value))return empty('وزن صریح ضایعات با مبنای فرمولی همان ثبت متعارض است؛ alias دوباره جمع نشده است.');
   const massKg=round(calculated.rejectMassKg+calculated.runnerScrapKg+calculated.clumpKg);
   return {massKg,knownMassKg:massKg,weightBasis:'formula-v1',reason:''};
  }catch{return empty('مبنای فرمولی ثبت‌شدهٔ تزریق معتبر نیست؛ وزن مستقیم جایگزین آن نشده است.');}
 }
 const components=Object.fromEntries(Object.entries(fields).map(([key,field])=>[key,weight(detail[field])]));
 const knownMassKg=round(Object.values(components).reduce((sum,value)=>sum+(value??0),0));
 if(knownMassKg>1e9)return empty('جمع وزن ضایعات تزریق از محدودهٔ معتبر ثبت خارج است.');
 const complete=Object.values(components).every(value=>value!==null);
 return {massKg:complete?knownMassKg:null,knownMassKg,weightBasis:'registered-kg',components,
  reason:complete?'':'حداقل یک جزء وزن ضایعات تزریق ثبت نشده یا معتبر نیست؛ جمع معلوم جدا نگهداری شده است.'};
}
function injectionMaterial(data,requestId){
 const request=textKey(requestId)&&one(rows(data,'materialRequests'),'id',requestId);
 const item=request&&textKey(request.material_item_id)&&one(rows(data,'items'),'id',request.material_item_id);
 const catalog=item&&textKey(item.catalog_item_id)&&one(rows(data,'catalog'),'id',item.catalog_item_id);
 const unit=value=>({'kg':'kg','کیلوگرم':'kg','g':'g','گرم':'g'})[canonicalText(value)]||null;
 if(!catalog||!textKey(catalog.id)||!uniqueCode(rows(data,'catalog'),catalog.code)||!unit(item.unit)||unit(item.unit)!==unit(catalog.base_unit))return {material:null,reason:'زنجیرهٔ یکتای شناسه/کد ماده یا واحد جرمی معتبر نیست.'};
 // Exact material seed identities: app/api/master-definitions/route.ts:10–12.
 // Catalog business codes are a separate namespace; no EM-code mapping is guessed.
 const approved=[['PC-121R','پلی‌کربنات PC 121R','PC'],['ABS-757K','ABS 757K','ABS'],
  ['POM-C','POM Customized','OTHER'],['PE-MG70','LDPE MG70','OTHER'],['PP-340R','PP 340R','OTHER'],
  ['PPA-HTN51','PPA HTN51','OTHER'],['PEI-2110','PEI 2110','OTHER'],['PEI-2200','PEI 2200','OTHER'],['LCP-22H03','LCP 22H03','OTHER'],['TPE','TPE','OTHER']];
 const byCode=approved.find(([code])=>code===catalog.code),byName=approved.find(([,name])=>canonicalText(name)===canonicalText(catalog.name));
 if(byCode&&byName&&byCode[0]!==byName[0])return {catalogItemId:catalog.id,materialCode:catalog.code,material:null,reason:'کد و نام مصوب ماده به دو هویت متعارض اشاره می‌کنند.'};
 const identity=byCode||byName;
 return {catalogItemId:catalog.id,materialCode:catalog.code,materialIdentityCode:identity?.[0]||null,material:identity?.[2]||null,
  reason:identity?(identity[2]==='OTHER'?'مادهٔ مصوب خارج از دامنه PC/ABS است.':''):'نام کامل یا کد مصوب این شناسهٔ ماده مشخص نیست.'};
}
function recipeMass(data,event,references){
 const revision=one(rows(data,'revisions'),'id',event.bomRevisionId),product=revision&&one(rows(data,'products'),'id',revision.product_id);
 const ref=one(references,'revisionId',event.bomRevisionId);
 const clip=currentHemoclipProduct(product);
 const expected=ref?.lines||[],actual=rows(data,'lines').filter(line=>line.bom_revision_id===event.bomRevisionId);
 const allowedNames=[product?.name,ref?.productName,...(ref?.approvedProductNames||[])].filter(value=>typeof value==='string'&&value.trim());
 const identityValid=product&&uniqueCode(rows(data,'products'),product.code)&&[event.productName,...(event.relatedProductNames||[])].every(value=>typeof value==='string'&&value.trim()&&allowedNames.some(name=>canonicalText(name)===canonicalText(value)));
 const valid=revision&&product&&ref&&identityValid&&(product.code===ref.productCode||hemoclipProductCodeMatches(clip,ref.productCode))
  &&number(event.bomRevisionNo,true,true)===number(revision.revision_no,true,true)&&['active','available','archived'].includes(revision.status)
  &&revision.bom_name===ref.bomName&&revision.source_name===ref.sourceName&&revision.notes===ref.notes
  &&actual.length===expected.length&&expected.length>0&&expected.every(line=>{
   const current=one(actual,'id',line.id);
   if(!current||!['section','quantity','unit','notes'].every(key=>String(current[key]??'')===String(line[key]??'')))return false;
   if(line.sourceItemName!==undefined){
    if(current.item_code===''&&current.catalog_item_id==='')return current.item_name===line.sourceItemName;
    const catalog=one(rows(data,'catalog'),'id',current.catalog_item_id);
    const sameClipCatalog=clip&&line.expectedCatalogCode===clip.finalCode&&catalog?.id===clip.catalogItemId&&catalog.code===clip.partCode;
    return Boolean(line.expectedCatalogCode&&catalog&&one(rows(data,'catalog'),'code',catalog.code)
     &&(catalog.code===line.expectedCatalogCode||sameClipCatalog)&&catalog.base_unit===line.expectedCatalogBaseUnit
     &&current.item_code===line.expectedCatalogCode&&current.item_name===line.expectedCatalogName);
   }
   return ['item_name','item_code','catalog_item_id'].every(key=>String(current[key]??'')===String(line[key]??''));
  });
 const result={productId:identityValid?product.id:null,productCode:identityValid?product.code:null,source:valid?ref.source:null,identityConflict:!identityValid};
 for(const material of materials){
  const entry=valid?ref.materials?.[material]:null;
  result[material]=entry&&number(entry.grams)!==null&&event.quantity!==null
   ?{status:'known',kg:round(event.quantity*Number(entry.grams)/1000),gramsPerProduct:Number(entry.grams),groups:entry.groups}
   :unknown(!valid?'فرمول، نسخه، هویت محصول یا منشأ کامل BOM با مرجع وزن تطابق ندارد.':'وزن این ماده در مرجع کامل محصول مشخص نیست.');
 }
 return result;
}
function massSummary(events,key){
 return Object.fromEntries(materials.map(material=>{
  const values=events.map(event=>key?event[key]?.[material]:event[material]),knownKg=round(values.reduce((sum,value)=>sum+(value?.knownKg??value?.kg??0),0));
  const unknownEvents=values.filter(value=>value?.kg==null).length;
  return [material,{knownKg,totalKg:unknownEvents?null:knownKg,unknownEvents}];
 }));
}

/** Pure accounting projection. It never changes a source, recipe, schema or stock. */
export function buildTehranMonthlyCardex(data,scope,references=[]){
 const issues=[],unassigned=new Set(),issue=(code,sourceId,reason)=>issues.push({code,sourceId,reason});
 const dateCache=new Map(),dateOf=value=>{const key=String(value??'');if(!dateCache.has(key))dateCache.set(key,operationDate(value));return dateCache.get(key);};
 const inMonth=(value,id,kind='line')=>{const date=dateOf(value);if(!date){unassigned.add(kind);issue('INVALID_OPERATION_DATE',id,'تاریخ عملیاتی معتبر نیست؛ انتساب قطعی به ماه ممکن نیست.');return false;}return date>=scope.start&&date<scope.end;};
 const details=id=>{const row=one(rows(data,'details'),'record_id',id);if(!row)return {};const parsed=json(row.details_json);return parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?parsed:null;};
 const batches=unique(rows(data,'batches'),issue,'packaging'),modules=unique(rows(data,'modules'),issue,'module');
 const production=[],moduleEvents=new Map();
 for(const record of modules){
  if(record.record_mode==='statistics_only'||record.result==='cancelled')continue;
  const route=one(rows(data,'routes'),'record_id',record.id),entity=route&&rows(data,'entities').find(row=>row.version_id===route.version_id&&row.entity_key===route.entity_key);
  if(!rows(data,'legacyPackingIds').some(row=>row.id===record.id)&&entity?.kind!=='ready')continue;
  const detail=details(record.id),marked=detail&&('labelsDeferred' in detail||'labelHandoff' in detail);
  if(readLabelHandoff(detail))continue; // Deferred labels/containers are WIP, not complete packing.
  const orders=rows(data,'orders').filter(order=>order.order_code===record.work_order||order.id===record.work_order),order=orders.length===1?orders[0]:null;
  const event={id:'module:'+record.id,kind:'legacy-module-packaging',sourceId:record.id,date:dateOf(record.work_date),productName:record.product_name||'نامشخص',
   quantity:record.conflict||marked||detail===null?null:number(record.healthy_count,true,true),unit:'عدد',bomRevisionId:order?.bom_revision_id||'',bomRevisionNo:order?.bom_revision_no??null,relatedProductNames:[order?.product_name]};
  moduleEvents.set(record.id,event);
  if(inMonth(record.work_date,record.id,'production'))production.push(event);
 }
 for(const batch of batches){
  if(batch.status==='cancelled')continue;
  if(!inMonth(batch.packaging_date,batch.id,'production'))continue;
  const event={id:'packaging:'+batch.id,kind:'packaging',sourceId:batch.id,document:batch.batch_no,date:dateOf(batch.packaging_date),productName:batch.product_name||'نامشخص',
   quantity:batch.conflict?null:number(batch.packed_qty,true,true),unit:'عدد',bomRevisionId:batch.bom_revision_id||'',bomRevisionNo:batch.bom_revision_no};
  const revision=one(rows(data,'revisions'),'id',event.bomRevisionId),product=revision&&one(rows(data,'products'),'id',revision.product_id);
  if(String(batch.source_release_id).startsWith('ready-stock:')){
   const proof=one(rows(data,'readyEvidence'),'packaging_batch_id',batch.id);
   if(!proof||proof.product_code!==product?.code&&!hemoclipProductCodeMatches(currentHemoclipProduct(product),proof.product_code)
    ||batch.source_workflow_record_id){event.lineageUnknown=true;issue('PACKAGING_SOURCE_UNKNOWN',batch.id,'مدرک هویت محصول آماده با نسخهٔ بسته‌بندی تطابق ندارد.');}
  }else{
   const workflow=one(rows(data,'workflows'),'id',batch.source_workflow_record_id),release=one(rows(data,'releases'),'id',batch.source_release_id);
   event.relatedProductNames=[workflow?.product_name];
   if(workflow?.work_order_code){
    const orders=rows(data,'orders').filter(order=>order.order_code===workflow.work_order_code||order.id===workflow.work_order_code),order=orders.length===1?orders[0]:null;
    event.relatedProductNames.push(order?.product_name);
    if(!order||order.bom_revision_id!==event.bomRevisionId||number(order.bom_revision_no,true,true)!==number(event.bomRevisionNo,true,true))event.lineageUnknown=true;
   }
   if(!workflow||workflow.result==='cancelled'||workflow.record_mode==='statistics_only'||workflow.bom_revision_id!==event.bomRevisionId
    ||number(workflow.bom_revision_no,true,true)!==number(event.bomRevisionNo,true,true)||!release||release.status==='cancelled'
    ||release.source_type!=='production'||release.source_record_id!==workflow.id||release.item_name!==batch.product_name){event.lineageUnknown=true;issue('PACKAGING_SOURCE_UNKNOWN',batch.id,'منبع مستقیم بسته‌بندی مفقود یا ناسازگار است.');}
   const sources=[...rows(data,'moduleOutputs').filter(row=>row.workflow_record_id===batch.source_workflow_record_id).map(row=>row.module_record_id),
    ...rows(data,'readyAllocations').filter(row=>row.workflow_id===batch.source_workflow_record_id).map(row=>row.module_id)];
   for(const id of sources){const prior=moduleEvents.get(id);if(prior){prior.quantity=null;event.quantity=null;issue('PACKAGING_CHAIN_CONFLICT',batch.id,'بسته‌بندی کامل قدیمی و ثبت بسته‌بندی جدید به یک زنجیره متصل‌اند؛ شمارش قطعی متوقف شد.');}}
  }
  production.push(event);
 }
 // A final receipt is not production. A missing primary packaging event makes
 // scope incomplete instead of manufacturing a date/count from the receipt.
 for(const release of rows(data,'releases')){
  if(release.status==='cancelled')continue;
  let missing=false;
  if(release.source_type==='packaging')missing=!batches.some(batch=>batch.id===release.source_record_id&&batch.status!=='cancelled');
  if(release.source_type==='module_stapler_packaging')missing=!moduleEvents.has(release.source_record_id);
  if(release.source_type==='packaging_stapler'){
   const linked=rows(data,'moduleOutputs').filter(row=>row.workflow_record_id===release.source_record_id);
   missing=linked.length!==1||!moduleEvents.has(linked[0].module_record_id);
  }
  if(missing){unassigned.add('production');issue('PACKAGING_EVENT_MISSING',release.id,'سند پایین‌دست بسته‌بندی، رخداد اصلی معتبر و تاریخ عملیاتی قابل اثبات ندارد.');}
 }
 for(const event of production){
  Object.assign(event,recipeMass(data,event,event.lineageUnknown?[]:references));
  if(event.identityConflict)issue('PRODUCT_IDENTITY_CONFLICT',event.sourceId,'نام محصول ثبت‌شده یا نام منبع با هویت محصول متصل به BOM و شواهد نام تاریخی آن تطابق ندارد.');
  if(event.quantity===null)issue('INVALID_PACKAGING_QUANTITY',event.sourceId,'تعداد اصلی بسته‌بندی یا یکتایی زنجیره قابل اثبات نیست.');
  if(materials.some(material=>event[material].kg===null))issue('RECIPE_MASS_UNKNOWN',event.sourceId,'حداقل یک ماده وزن معتبر و منطبق ندارد.');
 }
 const injectionScrap=[];
 for(const injection of unique(rows(data,'injections'),issue,'injection')){
  if(injection.result==='cancelled'||!inMonth(injection.work_date,injection.id,'injection'))continue;
  const detail=details(injection.id)?.injection;
  const event={id:'injection:'+injection.id,sourceId:injection.id,date:dateOf(injection.work_date),unit:'kg',material:null,massKg:null,
   count:number(injection.scrap_count,true),reason:''};
  const measured=injectionWeight(detail,injection),identity=injectionMaterial(data,injection.injection_material_request_id);
  Object.assign(event,measured,identity,{reason:[measured.reason,identity.reason].filter(Boolean).join(' ')});
  for(const material of materials)event[material]=event.material===material?{status:event.massKg===null?'unknown':'known',kg:event.massKg,knownKg:event.knownMassKg,reason:event.reason}
   :event.material?{status:'known',kg:0}:unknown(event.reason);
  if(measured.reason||!event.material)issue('INJECTION_SCRAP_UNKNOWN',injection.id,event.reason);
  injectionScrap.push(event);
 }
 const lineScrap=[],invalidInspections=new Set(rows(data,'recordRevisions').flatMap(row=>json(row.before_data)?.invalidatedInspectionIds||[]));
 const links=rows(data,'inspectionLinks'),latestLinks=links.filter(link=>!links.some(other=>other.report_id===link.report_id&&other.operation_name===link.operation_name&&Number(other.revision)>Number(link.revision)));
 for(const record of modules){
  if(record.result==='cancelled'||!inMonth(record.work_date,record.id))continue;
  const parsed=json(record.scrap_details),waste=Array.isArray(parsed)?parsed.filter(row=>row?.kind==='waste'):null;
  const entries=waste?.length?waste.map((row,index)=>({index,part:row.part,quantity:number(row.count,true),reason:row.reason||''})):
   number(record.scrap_count,true)>0?[{index:0,part:record.module_name,quantity:number(record.scrap_count,true),reason:'جزئیات قطعه ثبت نشده است.'}]:[];
  for(const entry of entries)lineScrap.push({id:'module-waste:'+record.id+':'+entry.index,sourceId:record.id,kind:'assembly',date:dateOf(record.work_date),...entry,unit:'عدد قطعه',massKg:null,overlap:false});
 }
 for(const inspection of unique(rows(data,'inspections'),issue,'inspection')){
  if(inspection.stage!=='in_process'||invalidInspections.has(inspection.id)||!inMonth(inspection.production_date,inspection.id))continue;
  if(links.some(link=>link.inspection_id===inspection.id)&&!latestLinks.some(link=>link.inspection_id===inspection.id))continue;
  const scrap=json(inspection.scrap_details);
  if(!Array.isArray(scrap)){issue('LINE_SCRAP_UNKNOWN',inspection.id,'جزئیات ضایعات QC قابل خواندن نیست.');continue;}
  for(const [index,entry] of scrap.entries()){
   const quantity=number(entry.quantity,true);if(quantity===0)continue;
   const moduleId=String(inspection.trace_reference||'').startsWith('module-record:')?inspection.trace_reference.slice(14):'';
   const overlap=lineScrap.filter(row=>row.kind==='assembly'&&row.sourceId===moduleId);for(const row of overlap)row.overlap=true;
   lineScrap.push({id:'qc-waste:'+inspection.id+':'+index,sourceId:inspection.id,kind:'qc',date:dateOf(inspection.production_date),part:entry.partName||entry.label||'نامشخص',catalogItemId:entry.catalogItemId||null,quantity,unit:'عدد قطعه',massKg:null,overlap:overlap.length>0,reason:overlap.length?'احتمال هم‌پوشانی ثبت مونتاژ و QC؛ رخداد دفع یکتا مشخص نیست.':'وزن قطعه و رخداد دفع یکتا مشخص نیست.'});
  }
 }
 for(const waste of rows(data,'waste')){
  const workflow=one(rows(data,'workflows'),'id',waste.workflow_record_id);if(!workflow||workflow.result==='cancelled'||!inMonth(workflow.work_date,waste.id))continue;
  lineScrap.push({id:'legacy-waste:'+waste.id,sourceId:waste.id,kind:'legacy',date:dateOf(workflow.work_date),part:waste.item_name,quantity:number(waste.quantity,true),unit:'واحد ثبت نشده',massKg:null,overlap:true,reason:'سند قدیمی فاقد واحد و هویت دفع یکتا است.'});
 }
 const productionTotals=massSummary(production),injectionTotals=massSummary(injectionScrap);
 for(const [kind,totals] of [['production',productionTotals],['injection',injectionTotals]])if(unassigned.has(kind)){
  for(const material of materials){totals[material].totalKg=null;totals[material].unknownEvents++;}
 }
 const lineTotals=Object.fromEntries(materials.map(material=>[material,{knownKg:0,totalKg:null,unknownEvents:lineScrap.length,reason:'وزن یا رفع هم‌پوشانی ضایعات روزانهٔ کارکرد و کنترل حین تولید مشخص نیست.'}]));
 const addSummaries=(left,right)=>Object.fromEntries(materials.map(material=>[material,{knownKg:round(left[material].knownKg+right[material].knownKg),
  totalKg:left[material].totalKg===null||right[material].totalKg===null?null:round(left[material].totalKg+right[material].totalKg),unknownEvents:(left[material].unknownEvents||0)+(right[material].unknownEvents||0),reason:right[material].reason||''}]));
 const dailyWasteSubtotal=addSummaries(injectionTotals,lineTotals);
 const monthlyReason='تجمیع ماهانه QC هنوز ثبت نشده است؛ این تجمیع شامل روزانه است و دوباره با روزانه جمع نمی‌شود.';
 const wasteTotal=Object.fromEntries(materials.map(material=>[material,{knownKg:null,totalKg:null,sourceStatus:'not_recorded',reason:monthlyReason}]));
 const accountingConsumption=Object.fromEntries(materials.map(material=>[material,{knownKg:round(productionTotals[material].knownKg+dailyWasteSubtotal[material].knownKg),totalKg:null,
  knownBasis:'production_formula_plus_daily_detail_subtotal',finalBasis:'production_formula_plus_monthly_qc_aggregate',reason:monthlyReason}]));
 return {version:1,scope,production,injectionScrap,lineScrap,issues,partial:issues.length>0||materials.some(material=>lineTotals[material].totalKg===null),
  policy:{monthlyQCIncludesDaily:true,monthlyAggregateAddedToDaily:false,finalWasteBasis:'monthly_qc_aggregate',dailyRole:'detail_and_reconciliation',decisionSource:'bpa_erp-apk.8.22'},sourceStatus:{monthlyQC:'not_recorded'},
  definitions:{production:'ثبت واقعی بسته‌بندی؛ تاریخ عملیاتی، بدون تکرار دریافت محصول نهایی',mass:'مصرف حسابداری نهایی = مصرف فرمولی تولید + تجمیع کل ضایعات ماهانه QC؛ برداشت جدید از موجودی نیست.',scrap:monthlyReason},
  totals:{production:productionTotals,injection:injectionTotals,line:lineTotals,dailyWasteSubtotal,wasteTotal,accountingConsumption}};
}
