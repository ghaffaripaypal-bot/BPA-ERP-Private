import source from '../data/assembly-module-source.json' with {type:'json'};
import {buildAssemblyModuleDefinitions,validateAssemblyModuleDefinitions} from './assembly-module-definitions.mjs';
import {eligibleAssemblyModules} from './assembly-module-eligibility.mjs';
const defaults=buildAssemblyModuleDefinitions(source);
// The version pins both the three-file snapshot and owner-approved overrides.
export const BUNDLED_MODULE_REVISION='assembly-owner-14050814-v1';
export class AssemblyModuleError extends Error{constructor(message,status=422,code='INVALID_MODULE_DEFINITION',details={}){super(message);this.status=status;this.code=code;this.details=details;}}
export async function moduleSchemaReady(db){const tables=['assembly_module_head','assembly_module_revisions','assembly_module_receipts','assembly_module_output_links','assembly_module_reuse_claims','assembly_module_trace_identities','assembly_module_trace_pairs','assembly_module_trace_bindings','assembly_module_trace_positions','assembly_module_trace_uses','assembly_module_brand_marks'];const row=await db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name IN ("+tables.map(()=>'?').join(',')+")").bind(...tables).first();return row.n===tables.length;}
export async function readModuleDefinitions(db){
 const schemaReady=await moduleSchemaReady(db);
 const row=schemaReady?await db.prepare('SELECT r.id,r.definitions_json FROM assembly_module_head h JOIN assembly_module_revisions r ON r.id=h.revision_id WHERE h.singleton=1').first():null;
 const modules=row?JSON.parse(row.definitions_json):structuredClone(defaults.modules);
 validateAssemblyModuleDefinitions(modules);
 return {revisionId:row?.id||BUNDLED_MODULE_REVISION,modules,aliases:structuredClone(defaults.aliases),schemaReady};
}
export function definitionRevisionGuard(db,revisionId){return db.prepare("SELECT CASE WHEN COALESCE((SELECT revision_id FROM assembly_module_head WHERE singleton=1),?)=? THEN 1 ELSE json('ASSEMBLY_DEFINITION_CONFLICT') END").bind(BUNDLED_MODULE_REVISION,revisionId);}
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
const same=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const frozenFields=definition=>Object.fromEntries(Object.entries(definition).filter(([key])=>!['inputs','displayName','code'].includes(key)));
export async function readModuleComponentCatalog(db){
 const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='inventory_catalog'").first();
 if(!exists)return [];
 return (await db.prepare("SELECT id,code,name,base_unit AS unit FROM inventory_catalog WHERE is_active=1 AND base_unit='عدد' ORDER BY code,name,id").all()).results;
}
// Rates and production documents are keyed by stage label. A label must not switch owners
// while the editor is open or between the validation and the revision write.
async function rateLabelGuard(db,previous,modules){
 const labels=new Set();
 for(const next of modules){
  const before=previous.get(next.id);
  const old=before?.displayName||before?.name,label=next.displayName||next.name;
  if(old===label)continue;
  if(old)labels.add(old);
  labels.add(label);
 }
 if(!labels.size)return null;
 const {results:tables}=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('module_rate_history','module_records')").all();
 if(!tables.length)return null;
 const names=JSON.stringify([...labels]);
 const query=tables.map(({name})=>`SELECT DISTINCT product_name,module_name FROM ${name} WHERE module_name IN (SELECT value FROM json_each(?))`).join(' UNION ');
 const args=tables.map(()=>names);
 const {results}=await db.prepare(query).bind(...args).all();
 const owner=(definitions,row)=>eligibleAssemblyModules(definitions,row.product_name).find(m=>(m.displayName||m.name)===row.module_name)?.id;
 const current=[...previous.values()];
 if(results.some(row=>owner(current,row)!==owner(modules,row)))
  throw new AssemblyModuleError('تغییر عنوان مرحله‌ای که سابقهٔ نرخ یا سند تولید دارد مجاز نیست.',409,'MODULE_RATE_CONFLICT');
 // Recheck the actual pairs, since an edit could replace a record at the same count.
 return db.prepare(`SELECT CASE WHEN NOT EXISTS(${query}
  EXCEPT SELECT json_extract(value,'$.product_name'),json_extract(value,'$.module_name') FROM json_each(?))
  THEN 1 ELSE json('ASSEMBLY_DEFINITION_CONFLICT') END`).bind(...args,JSON.stringify(results));
}
export async function saveModuleDefinitions(db,user,payload,permissions){
 if(!permissions?.canManage&&!permissions?.canCreate)throw new AssemblyModuleError('مجوز تغییر تعریف ماژول را ندارید.',403,'FORBIDDEN');
 const current=await readModuleDefinitions(db);
 if(!current.schemaReady)throw new AssemblyModuleError('ساختار نسخه‌دار ماژول هنوز نصب نشده است.',503,'MODULE_SCHEMA_REQUIRED');
 if(payload?.baseRevisionId!==current.revisionId)throw new AssemblyModuleError('تعریف ماژول تغییر کرده است؛ نسخه تازه را دریافت و تغییرات را بازبینی کنید.',409,'MODULE_REVISION_CONFLICT');
 const reason=String(payload.reason||'').trim();if(reason.length<5||reason.length>1000)throw new AssemblyModuleError('دلیل تغییر را با حداقل پنج حرف وارد کنید.');
 try{validateAssemblyModuleDefinitions(payload.modules);}catch(e){throw new AssemblyModuleError(e.message);}
 const previous=new Map(current.modules.map(m=>[m.id,m]));
 for(const before of current.modules)if(!payload.modules.some(m=>m.id===before.id))throw new AssemblyModuleError('حذف هویت ماژول دارای سابقه مجاز نیست؛ اجزا را ویرایش کنید.');
 for(const next of payload.modules){
  const before=previous.get(next.id);
  if(before){
   if(!same(before,next)&&!permissions.canManage)throw new AssemblyModuleError('مجوز ویرایش ماژول موجود را ندارید.',403,'FORBIDDEN');
   if(before.code&&!next.code)throw new AssemblyModuleError('کد مستقل ثبت‌شدهٔ ماژول را خالی نکنید.');
   if(before.kind==='disassembly'&&!same(before.inputs,next.inputs))throw new AssemblyModuleError('ورودی فیزیکی دمونتاژ برای جلوگیری از ایجاد موجودی بدون منشأ قابل تغییر نیست.');
   // Only the label and direct inputs are editable. Physical recovery and QC
   // contracts cannot be forged by a raw HTTP payload.
   if(!same(frozenFields(before),frozenFields(next)))throw new AssemblyModuleError('هویت، نوع، منشأ و قواعد خروجی ماژول قابل تغییر نیست.');
  }else{
   if(!permissions.canCreate)throw new AssemblyModuleError('مجوز ایجاد ماژول را ندارید.',403,'FORBIDDEN');
   if(!next.code)throw new AssemblyModuleError('کد مستقل ماژول جدید الزامی است.');
   if(next.kind!=='module'||next.references.length||next.outputs||next.scrapReferences||next.productScope||next.referenceStatus||next.reusePredecessor||next.source!=='manual')throw new AssemblyModuleError('ماژول جدید باید تعریف مونتاژ با منشأ دستی و ورودی مستقیم باشد.');
  }
 }
 const catalogGuards=[];
 for(const next of payload.modules)for(const input of next.inputs)if(!input.catalogItemId&&!input.moduleId){
  const old=previous.get(next.id)?.inputs.some(i=>!i.catalogItemId&&!i.moduleId&&(i.name===input.name||(current.aliases[i.name]||[]).includes(input.name)));
  if(!old)throw new AssemblyModuleError('جزء جدید را از فهرست قطعات یا ماژول‌های همین خانواده انتخاب کنید.');
 }
 for(const next of payload.modules)for(const input of next.inputs)if(input.catalogItemId){
  const item=await db.prepare('SELECT id,name,base_unit,is_active FROM inventory_catalog WHERE id=?').bind(input.catalogItemId).first();
  if(!item||item.is_active!==1||item.name!==input.name||item.base_unit!==input.unit)throw new AssemblyModuleError('قطعه انتخاب‌شده فعال نیست یا نام و واحد آن با کاتالوگ مطابقت ندارد.');
  catalogGuards.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND name=? AND base_unit=? AND is_active=1) THEN 1 ELSE json('ASSEMBLY_CATALOG_CONFLICT') END").bind(item.id,item.name,item.base_unit));
 }
 const rateGuard=await rateLabelGuard(db,previous,payload.modules);
 const revisionId='AMREV-'+crypto.randomUUID();
 try{await db.batch([
  definitionRevisionGuard(db,current.revisionId),
  ...(rateGuard?[rateGuard]:[]),
  ...catalogGuards,
  db.prepare('INSERT INTO assembly_module_revisions(id,parent_revision_id,definitions_json,reason,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?)').bind(revisionId,current.revisionId,JSON.stringify(payload.modules),reason,user.id,user.displayName),
  db.prepare('INSERT INTO assembly_module_head(singleton,revision_id) VALUES(1,?) ON CONFLICT(singleton) DO UPDATE SET revision_id=excluded.revision_id').bind(revisionId),
  db.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'production','update','assembly_module_definitions',?,?,?,?,?,?)").bind(crypto.randomUUID(),revisionId,reason,JSON.stringify({revisionId:current.revisionId}),JSON.stringify({revisionId,modules:payload.modules}),user.id,user.displayName),
 ]);}catch(e){if(/ASSEMBLY_DEFINITION_CONFLICT|malformed JSON/.test(e.message))throw new AssemblyModuleError('نسخه تعریف همزمان تغییر کرد؛ بازبینی کنید.',409,'MODULE_REVISION_CONFLICT');throw e;}
 return readModuleDefinitions(db);
}
