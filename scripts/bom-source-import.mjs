import {createHash} from 'node:crypto';
import {safeBomAmount} from '../app/lib/bom-amount.mjs';
import {isAuthenticityBomLine} from '../app/lib/bom-authenticity-policy.mjs';
export const norm=v=>String(v??'').normalize('NFKC').replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]+/g,'').toLowerCase();
export const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export function databaseBasis(db){return {products:db.prepare('SELECT * FROM products ORDER BY id').all(),catalog:db.prepare('SELECT * FROM inventory_catalog ORDER BY id').all(),revisions:db.prepare('SELECT * FROM bom_revisions ORDER BY id').all(),lines:db.prepare('SELECT * FROM bom_lines ORDER BY id').all()};}
function productCode(v){
 const s=norm(v.sheet||v.headerText),size=s.match(/bp[dos]-?(12|10|5)/)?.[1]||s.match(/تروکار(?:سینگل|دوقلو|اپتیک)?(12|10|5)/)?.[1];
 if(s.includes('تروکار')&&size)return `BP${/اپتیک|opt|bpo/.test(s)?'O':/سینگل|single|bps|\ds$/.test(s)?'S':'D'}-${size}`;
 if(s.includes('فورسپس')){const size=norm(v.productSourceName).match(/(18|23)/)?.[1];return size?'PA-BF-'+size:'';}
 if(s.includes('هندل'))return 'HPB-L';if(s.includes('استپلر'))return 'STP-60P';
 if(/تیتانیوم/.test(s))return `THPA-${s.includes('ml')?'ML':/\bm\b/.test(String(v.headerText).toLowerCase())?'M':'S'}`;
 if(/کلیپس|هموکلیپس/.test(s))return `HMC-${/xl|ایکس/.test(s)?'XL':/لارج|ﻻرج|کلیپسl/.test(s)?'L':'M'}`;
 return '';
}
const nameAlias=v=>norm(v).replace(/تیکه/g,'تکه').replace(/تروکار|سایز/g,'');
function sizeQualified(value,{source=false}={}){
 const text=norm(value),match=text.match(/^(.*)سایز((?:12|10|5)(?:[-/،,](?:12|10|5))*)$/)|| (source?text.match(/^(.*?)(12|10|5)$/):null);
 return match?{base:match[1],sizes:match[2].split(/[-/،,]/).map(Number)}:{base:text,sizes:null};
}
function qualifiedMatches(row,product,ix){
 const productMatch=String(product.code).match(/^BP[DS]-(5|10|12)$/);if(!productMatch)return null;
 const size=Number(productMatch[1]),source=sizeQualified(row.name,{source:true});
 if(source.sizes&&!source.sizes.includes(size))return {reason:'source_product_size_conflict'};
 const items=(ix.qualified.get(source.base)||[]).filter(({sizes})=>sizes.includes(size)).map(({item})=>item);
 return items.length===1?{item:items[0],basis:'exact_base_explicit_compatible_size_list'}:items.length>1?{reason:'ambiguous_qualified_catalog_mapping'}:null;
}
function central(row,product,basis){
 const ix=basis.indexes,unique=(items,source)=>items.length===1?{item:items[0],basis:source}:items.length>1?{reason:'ambiguous_central_mapping'}:null;
 const sourceCode=norm(row.sourceCode);
 const productSize=String(product.code).match(/^BP[DS]-(5|10|12)$/)?.[1],sourceSize=sizeQualified(row.name,{source:true});
 if(productSize&&sourceSize.sizes&&!sourceSize.sizes.includes(Number(productSize)))return {reason:'source_product_size_conflict'};
 if(!['','/'].includes(sourceCode)){
  const found=unique(ix.code.get(sourceCode)||[],'exact_catalog_code');
  if(found?.item){const declared=sizeQualified(found.item.name);if(productSize&&declared.sizes&&(!declared.sizes.includes(Number(productSize))||(declared.base!==sourceSize.base&&nameAlias(found.item.name)!==nameAlias(row.name))))return {reason:'explicit_code_qualified_identity_conflict'};}
  if(found)return found;
  if(/^(?:et|es|ep|el|eo|em|ec|eot)\d+$/.test(sourceCode))return {reason:'explicit_master_code_missing'};
 }
 const qualified=qualifiedMatches(row,product,ix);if(qualified?.reason)return qualified;
 const family=product.code.startsWith('BP')?'trocar':product.code.startsWith('HMC')?'clips':product.code.startsWith('STP')?'stapler':'';
 const approved=unique(ix.approvals.get(family+':'+norm(row.name))||[],'existing_owner_approved_crosswalk');if(approved)return approved;
 const prior=unique(ix.prior.get(product.id+':'+norm(row.name))||[],'existing_product_name_mapping');if(prior)return prior;
 const exact=unique(ix.name.get(norm(row.name))||[],'exact_catalog_name');if(exact)return exact;
 return unique(ix.alias.get(nameAlias(row.name))||[],'catalog_product_qualifier_alias')||qualified||{reason:'missing_central_mapping'};
}
function indexes(basis){
 const maps={code:new Map(),name:new Map(),alias:new Map(),prior:new Map(),approvals:new Map(),qualified:new Map()},catalog=basis.catalog.filter(c=>c.is_active),byId=new Map(catalog.map(c=>[c.id,c])),products=new Map(basis.revisions.map(r=>[r.id,r.product_id]));
 const add=(map,key,item)=>{if(!item)return;const rows=map.get(key)||[];if(!rows.some(r=>r.id===item.id))rows.push(item);map.set(key,rows);};
 for(const c of catalog){const qualified=sizeQualified(c.name);if(qualified.sizes){const values=maps.qualified.get(qualified.base)||[];values.push({item:c,sizes:qualified.sizes});maps.qualified.set(qualified.base,values);}
 add(maps.code,norm(c.code),c);add(maps.name,norm(c.name),c);add(maps.alias,nameAlias(c.name),c);}
 for(const l of basis.lines)add(maps.prior,products.get(l.bom_revision_id)+':'+norm(l.item_name),byId.get(l.catalog_item_id));
 for(const a of basis.approvedAliases||[])for(const c of maps.code.get(norm(a.code))||[])add(maps.approvals,a.family+':'+norm(a.name),c);
 return maps;
}
export function prepareSourcePlan(basis,source,{sourceHashes={}}={}){
 const issues=[],groups=new Map();
 basis={...basis,indexes:indexes(basis)};
 for(const variant of source.variants){
  const code=productCode(variant),products=basis.products.filter(p=>p.is_active&&norm(p.code)===norm(code));
  let product=products.length===1?products[0]:null;
  let createProduct=null;
  if(!product&&code.startsWith('THPA-')){const candidates=basis.catalog.filter(c=>c.is_active&&norm(c.code)===norm(code));if(candidates.length===1){createProduct={id:'PRD-'+candidates[0].code,code:candidates[0].code,name:candidates[0].name,family:'کلیپس تیتانیومی',variant:code.slice(5)};product={...createProduct,is_active:1};}}

  const provenance={file:variant.file,sheet:variant.sheet??null,page:variant.page??null,block:variant.block??null,headerRow:variant.headerRow??null,partColumn:variant.partColumn??null,sourceSha256:variant.sourceSha256??sourceHashes[variant.file]??null};
  const lines=[],problems=[],excluded=[],sourceChanges=[];
  if(!product)problems.push({reason:'missing_or_ambiguous_product',sourceProduct:variant.sheet||variant.headerText,requestedExistingCode:code});
  for(const sourceRow of variant.rows){
   let row={...sourceRow};
   if(norm(row.section)==='مواداولیه'&&(row.finalTotal===null||row.finalTotal===undefined||row.finalTotal==='')){excluded.push({row:row.row,reason:'component_weight_in_material_group',raw:sourceRow});continue;}

   // Exact zero means a removed ingredient, never a negative or blank amount.
   if(row.finalTotal===0||/^0(?:\.0+)?$/.test(String(row.finalTotal).trim())){excluded.push({row:row.row,reason:'explicit_zero_consumption',raw:sourceRow});continue;}
   if(isAuthenticityBomLine({itemName:row.name,itemCode:norm(row.sourceCode)})){
    excluded.push({row:row.row,reason:'authenticity_bom_requirement_retired',raw:sourceRow});
    continue;
   }
   if(!product)continue;
   let quantity=row.finalTotal,unit=row.unit||'';let approval=null;
   if(code.startsWith('PA-BF-')&&norm(row.name)==='جعبهمحصول'){quantity=0.1;unit='عدد';approval='bpa_erp-apk.8.18';}
   if(code.startsWith('PA-BF-')&&norm(row.name)==='کارتنمادر'){quantity=0.01;unit='عدد';approval='bpa_erp-apk.8.18';}
   if(approval)sourceChanges.push({row:row.row,raw:row.finalTotal,approvedQuantity:quantity,unit,approval});
   const link=central(row,product,basis);
   if(!link.item){problems.push({row:row.row,name:row.name,reason:link.reason,approvedQuantity:approval?quantity:null,approval});continue;}
   if(isAuthenticityBomLine({catalogItemId:link.item.id,catalogCode:link.item.code,catalogName:link.item.name})){
    excluded.push({row:row.row,reason:'authenticity_bom_requirement_retired',raw:sourceRow});
    continue;
   }
   if(norm(row.section)==='مواداولیه'&&link.item.base_unit==='عدد'){problems.push({row:row.row,name:row.name,reason:'material_weight_not_component_count',catalogItemId:link.item.id,itemCode:link.item.code,identityBasis:link.basis,rawFinalTotal:row.finalTotal});continue;}
   // Excel numeric values are component counts only when base and final are
   // numeric. Polymer group totals must be resolved explicitly, not repeated.
   if(!unit&&typeof quantity==='number'&&typeof row.baseQuantity==='number')unit='عدد';
   const parsed=safeBomAmount({catalogItemId:link.item.id,quantity:String(quantity??''),unit},[{id:link.item.id,code:link.item.code,baseUnit:link.item.base_unit}]);
   if(!parsed.valid||!Number.isFinite(parsed.amount)||parsed.amount<=0){problems.push({row:row.row,name:row.name,reason:'quantity_or_unit_unresolved',detail:parsed.reason});continue;}
   if(row.originalTotal!==null&&row.originalTotal!==undefined&&String(row.originalTotal).trim()!==''&&typeof row.baseQuantity!=='number'){
    problems.push({row:row.row,name:row.name,reason:'grouped_quantity_requires_review'});continue;
   }
   const line={section:row.section||'',catalogItemId:link.item.id,itemCode:link.item.code,itemName:link.item.name,quantity:parsed.amount,unit:link.item.base_unit,sourceRow:row.row,identityBasis:link.basis,approval,conversion:parsed.conversion||parsed.unitBasis||null};
   if(lines.some(l=>l.section===line.section&&l.catalogItemId===line.catalogItemId)){problems.push({row:row.row,name:row.name,reason:'duplicate_canonical_component_in_section'});continue;}
   lines.push(line);
  }
  // Formula identity includes raw source formulas and scrap, excluding totals of
  // produced batches. Distinct alternatives must not collapse by total quantity.
  const formula=variant.rows.filter(r=>r.finalTotal!==null&&r.finalTotal!==undefined&&r.finalTotal!==0).map(r=>({section:norm(r.section),name:norm(r.name),sourceCode:norm(r.sourceCode),finalTotal:r.finalTotal,unit:r.unit||'',scrap:r.scrap}));
  const key=digest({productId:product?.id||code,formula});
  if(groups.has(key)){groups.get(key).sources.push(provenance);groups.get(key).sourceTranscriptions.push({provenance,rows:variant.rows});continue;}
  const group={key,productId:product?.id||null,productCode:code,createProduct,lines,excluded,sourceChanges,sources:[provenance],rawRows:variant.rows,sourceTranscriptions:[{provenance,rows:variant.rows}],issues:problems,ready:!!product&&lines.length>0&&!problems.length};groups.set(key,group);
  issues.push(...problems.map(p=>({...provenance,...p,formulaKey:key})));
 }
 const alternatives=[...groups.values()].sort((a,b)=>a.key.localeCompare(b.key));
 for(const variant of alternatives){const mapped=new Map(variant.lines.map(l=>[l.sourceRow,l]));variant.draftLines=variant.rawRows.filter(r=>!variant.excluded.some(e=>e.row===r.row)).flatMap(r=>{if(mapped.has(r.row))return [mapped.get(r.row)];let quantity=r.finalTotal;const override=variant.sourceChanges.find(c=>c.row===r.row);if(override)quantity=override.approvedQuantity;const match=String(quantity??'').replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).match(/^(\d+(?:\.\d+)?)(?:\s*\/\s*([1-9]\d*(?:\.\d+)?))?\s*([\p{L}\s]*)$/u);if(!match||!Number.isFinite(Number(match[1])/Number(match[2]||1))||Number(match[1])<=0)return [];return [{section:r.section||'',catalogItemId:'',itemCode:String(r.sourceCode||''),itemName:r.name,quantity:String(quantity),unit:r.unit||'',sourceRow:r.row,identityBasis:'unresolved_source_draft',warnings:variant.issues.filter(i=>i.row===r.row),approval:override?.approval||null}];});}
 const plan={format:'bpa-source-bom-plan-v1',basisHash:digest(Object.fromEntries(Object.entries(basis).filter(([k])=>!['indexes','approvedAliases'].includes(k)))),sourceHashes,sourceBlocks:source.variants.length,sourceRows:source.variants.reduce((n,v)=>n+v.rows.length,0),alternatives,issues,counts:{distinctFormulas:alternatives.length,ready:alternatives.filter(x=>x.ready).length,unresolved:alternatives.filter(x=>!x.ready).length},};
 plan.planHash=digest(plan);return plan;
}
function revisionUsed(db,id){
 if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='bom_revision_usage' AND type='view'").get()&&db.prepare('SELECT 1 FROM bom_revision_usage WHERE bom_revision_id=? LIMIT 1').get(id))return true;
 for(const {name}of db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()){
  if(['bom_lines','bom_revision_display_labels'].includes(name)||name.startsWith('bom_source_'))continue;
  const quoted='"'+name.replaceAll('"','""')+'"';
  if(db.prepare('PRAGMA table_info('+quoted+')').all().some(c=>c.name==='bom_revision_id')&&db.prepare('SELECT 1 FROM '+quoted+' WHERE bom_revision_id=? LIMIT 1').get(id))return true;
 }
 return false;
}
export function applySourcePlan(db,plan,expectedPlanHash,actor){
 const {planHash,...unsigned}=plan;
 if(planHash!==expectedPlanHash||digest(unsigned)!==planHash)throw Error('BOM_IMPORT_PLAN_CONFLICT');
 if(!actor?.id||!actor?.name)throw Error('BOM_IMPORT_ACTOR_REQUIRED');
 return db.transaction(()=>{
  const receiptExists=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='bom_source_import_receipts'").get();
  if(receiptExists&&db.prepare('SELECT 1 FROM bom_source_import_receipts WHERE plan_hash=?').get(plan.planHash))throw Error('BOM_IMPORT_ALREADY_APPLIED');
  const basis=databaseBasis(db);
  if(digest(basis)!==plan.basisHash)throw Error('BOM_IMPORT_BASIS_CONFLICT');
  const prepared=plan.alternatives.filter(x=>x.productId),products=[...new Set(prepared.map(x=>x.productId))];
  const catalog=new Map(basis.catalog.map(item=>[item.id,item]));
  for(const variant of prepared)for(const line of [...variant.lines,...variant.draftLines]){
   const item=catalog.get(line.catalogItemId);
   if(isAuthenticityBomLine({...line,catalogCode:item?.code,catalogName:item?.name}))
    throw Error('BOM_IMPORT_AUTHENTICITY_POLICY_STALE');
  }
  db.exec('CREATE TABLE IF NOT EXISTS bom_source_import_receipts(plan_hash TEXT PRIMARY KEY,basis_hash TEXT NOT NULL,actor_id TEXT NOT NULL,actor_name TEXT NOT NULL,result_json TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
  const applied=[],drafts=[],replacedProducts=[],updatedDrafts=[];
  for(const productId of products){
   const alternatives=prepared.filter(x=>x.productId===productId),complete=alternatives.every(x=>x.ready),seed=alternatives.find(x=>x.createProduct)?.createProduct;
   if(seed&&!db.prepare('SELECT 1 FROM products WHERE id=?').get(seed.id))db.prepare('INSERT INTO products(id,code,name,family,variant,bom_status,is_active,created_by_user_id) VALUES(?,?,?,?,?,?,1,?)').run(seed.id,seed.code,seed.name,seed.family,seed.variant,'pending',actor.id);
   const max=db.prepare('SELECT COALESCE(MAX(revision_no),0) n FROM bom_revisions WHERE product_id=?').get(productId).n;
   if(complete){db.prepare("UPDATE bom_revisions SET status='archived' WHERE product_id=? AND status IN ('active','available')").run(productId);replacedProducts.push(productId);}
   alternatives.forEach((variant,index)=>{
    const id='BOMSRC-'+variant.key.slice(0,24),status=complete?(index===0?'active':'available'):'draft';
    const existing=db.prepare('SELECT * FROM bom_revisions WHERE id=?').get(id),notes=JSON.stringify({sourceFormulaKey:variant.key,planHash:plan.planHash,sourceHashes:plan.sourceHashes,provenance:variant.sources,sourceTranscriptions:variant.sourceTranscriptions,issues:variant.issues,excluded:variant.excluded});
    let beforeDraft=null;
    if(existing){
     let prior;try{prior=JSON.parse(existing.notes);}catch{throw Error('BOM_IMPORT_DRAFT_RECONCILIATION_CONFLICT');}
     if(existing.status!=='draft'||existing.product_id!==productId||revisionUsed(db,id)||!Array.isArray(prior.sourceTranscriptions)||digest(prior.sourceTranscriptions)!==digest(variant.sourceTranscriptions)||(prior.sourceFormulaKey&&prior.sourceFormulaKey!==variant.key))throw Error('BOM_IMPORT_DRAFT_RECONCILIATION_CONFLICT');
     beforeDraft={revision:existing,lines:db.prepare('SELECT * FROM bom_lines WHERE bom_revision_id=? ORDER BY id').all(id)};
     db.prepare('DELETE FROM bom_lines WHERE bom_revision_id=?').run(id);
     db.prepare("UPDATE bom_revisions SET status=?,source_name=?,notes=? WHERE id=? AND status='draft'").run(status,variant.sources.map(s=>s.file).join(' / '),notes,id);
    }else db.prepare('INSERT INTO bom_revisions(id,product_id,revision_no,status,bom_name,source_name,notes,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?)').run(id,productId,max+index+1,status,'مرجع جدید '+(index+1),variant.sources.map(s=>s.file).join(' / '),notes,actor.id,actor.name);
    for(const [i,line]of (complete?variant.lines:variant.draftLines).entries())db.prepare('INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit,notes) VALUES(?,?,?,?,?,?,?,?,?)').run(id+'-'+(i+1),id,line.section,line.itemName,line.itemCode,line.catalogItemId,String(line.quantity),line.unit,JSON.stringify(line));
    if(beforeDraft)updatedDrafts.push({id,before:beforeDraft,after:{revision:db.prepare('SELECT * FROM bom_revisions WHERE id=?').get(id),lines:db.prepare('SELECT * FROM bom_lines WHERE bom_revision_id=? ORDER BY id').all(id)}});
    (complete?applied:drafts).push(id);
   });
  }
  const result={applied,drafts,updatedDrafts,productCount:replacedProducts.length,unresolvedRows:plan.issues.length};
  db.prepare('INSERT INTO bom_source_import_receipts(plan_hash,basis_hash,actor_id,actor_name,result_json) VALUES(?,?,?,?,?)').run(plan.planHash,plan.basisHash,actor.id,actor.name,JSON.stringify(result));return result;
 }).immediate();
}
