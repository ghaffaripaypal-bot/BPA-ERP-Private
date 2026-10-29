// Additive subassembly approved on 1405/08/03. The source recipes and their
// historical consumers remain immutable; callers select this overlay for new
// records or records carrying this exact rule/version marker only.
const RULE='trocar-nail-wip-1405-08-03-v1';
const NAIL='trocar:مونتاژ ناخنی';
const PARENTS=['trocar:پیش تولید ولو 4 تکه','trocar:پیش تولید ولو یک تکه'];
const PARTS=[
 {key:'trocar:سیلیکون ناخنی',name:'سیلیکون ناخنی',code:'ET035',quantity:4,rows:[112,119]},
 {key:'trocar:سیلیکون کف',name:'سیلیکون کف',code:'ET038',quantity:1,rows:[118,125]},
 {key:'trocar:هولدر کف سایز 10/12',name:'هولدر کف سایز 10/12',code:'ET041',quantity:1,rows:[115,122]},
];
const fields=['family','name','kind','catalog_id','catalog_code','unit','stock_status'];
const all=async(db,query,...args)=>(await db.prepare(query).bind(...args).all()).results;
const sameEntity=(a,b)=>a&&fields.every(k=>a[k]===b[k]);
const edgeMatches=(a,b)=>a.component_key===b.component_key&&Number(a.quantity)===Number(b.quantity)&&Number(a.source_row)===Number(b.source_row);
const conflict='نگاشت مصوب مونتاژ ناخنی یا نسخهٔ مرجع تغییر کرده است؛ اطلاعات را تازه‌سازی کنید.';

export async function readNailExtension(db,versionId){
 if(!versionId)return null;
 const version=await db.prepare('SELECT id,manifest_hash,cutoff FROM assembly_flow_versions WHERE id=?').bind(versionId).first();
 if(!version||version.cutoff!=='1405/07/29')return null;
 const entities=await all(db,'SELECT * FROM assembly_flow_entities WHERE version_id=?',versionId);
 const edges=await all(db,'SELECT * FROM assembly_flow_inputs WHERE version_id=?',versionId);
 const catalog=await all(db,'SELECT id,code,base_unit,is_active FROM inventory_catalog');
 const parentEntities=PARENTS.map(k=>entities.find(e=>e.entity_key===k));
 if(parentEntities.some((e,i)=>!e||e.name!==PARENTS[i].slice(7)||e.family!=='trocar'||e.kind!=='module'||e.unit!=='عدد'||e.stock_status!=='linked'))return null;
 const rawInputs=[];
 for(const part of PARTS){
  const e=entities.find(e=>e.entity_key===part.key),matches=catalog.filter(c=>c.is_active&&String(c.code).toUpperCase()===part.code);
  if(!e||e.name!==part.name||e.family!=='trocar'||e.kind!=='raw'||e.catalog_code!==part.code||e.unit!=='عدد'||e.stock_status!=='linked'
   ||matches.length!==1||matches[0].id!==e.catalog_id||matches[0].base_unit!=='عدد')return null;
  for(const [i,parent] of PARENTS.entries()){
   const source=edges.filter(r=>r.parent_key===parent&&r.component_key===part.key);
   if(source.length!==1||Number(source[0].quantity)!==part.quantity||source[0].source_row!==part.rows[i])return null;
  }
  rawInputs.push({...e,quantity:part.quantity,source_row:part.rows[0]});
 }
 const entity={version_id:versionId,entity_key:NAIL,family:'trocar',name:'مونتاژ ناخنی',kind:'module',catalog_id:'',catalog_code:'',unit:'عدد',stock_status:'linked'};
 const extension=entities.find(e=>e.entity_key===NAIL),extensionEdges=edges.filter(e=>e.parent_key===NAIL);
 const newEdges=rawInputs.map(e=>({component_key:e.entity_key,quantity:e.quantity,source_row:e.source_row}));
 if(extension?(!sameEntity(extension,entity)||extensionEdges.length!==3||!newEdges.every(e=>extensionEdges.some(r=>edgeMatches(r,e)))):extensionEdges.length)return null;
 const marker={rule:RULE,versionId,source:'تروکار 07.05  (1).xlsx؛ مواداولیه؛ تأیید مدیر ۱۴۰۵/۰۸/۰۳: چهار ناخنی و یک سیلیکون کف روی هولدر کف، یک زیرمونتاژ',
  sourceSha256:'91859dbb4137330b74b5e2048ac99e5a083097b15f12fb9f59e96749b0bd6c7d',sourceRows:[112,115,118,119,122,125]};
 return {versionId,rule:RULE,marker,entity,rawInputs,parentKeys:[...PARENTS],parentEntities,
  sourceEdges:edges.filter(e=>PARENTS.includes(e.parent_key)),version,
  routeOption:{label:entity.name,title:entity.name,family:'trocar',group:'main',entityKey:NAIL,parts:rawInputs.map(e=>e.name)}};
}

export function nailInputs(ctx,route,oldInputs){
 if(!ctx)return oldInputs;
 const key=typeof route==='string'?route:route?.entity_key||route?.entityKey;
 if(key===NAIL)return ctx.rawInputs.map(e=>({...e}));
 if(!PARENTS.includes(key))return oldInputs;
 for(const part of ctx.rawInputs){
  const matches=oldInputs.filter(e=>e.entity_key===part.entity_key);
  if(matches.length!==1||!sameEntity(matches[0],part)||Number(matches[0].quantity)!==part.quantity)throw Error(conflict);
 }
 return [...oldInputs.filter(e=>!PARTS.some(p=>p.key===e.entity_key)),{...ctx.entity,quantity:1}];
}

const guard=(db,condition,args=[])=>db.prepare(`SELECT CASE WHEN ${condition} THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END`).bind(...args);
function entityCondition(entity){
 return {sql:`EXISTS(SELECT 1 FROM assembly_flow_entities WHERE version_id=? AND entity_key=? AND ${fields.map(k=>k+'=?').join(' AND ')})`,
  args:[entity.version_id,entity.entity_key,...fields.map(k=>entity[k])]};
}
function extensionCondition(ctx,allowAbsent){
 const e=entityCondition(ctx.entity),edgeSql=ctx.rawInputs.map(()=>`EXISTS(SELECT 1 FROM assembly_flow_inputs WHERE version_id=? AND parent_key=? AND component_key=? AND quantity=? AND source_row=?)`).join(' AND ');
 const edgeArgs=ctx.rawInputs.flatMap(p=>[ctx.versionId,NAIL,p.entity_key,p.quantity,p.source_row]);
 const complete=`(${e.sql} AND (SELECT COUNT(*) FROM assembly_flow_inputs WHERE version_id=? AND parent_key=?)=3 AND ${edgeSql})`;
 const args=[...e.args,ctx.versionId,NAIL,...edgeArgs];
 return allowAbsent?{sql:`((NOT EXISTS(SELECT 1 FROM assembly_flow_entities WHERE version_id=? AND entity_key=?) AND NOT EXISTS(SELECT 1 FROM assembly_flow_inputs WHERE version_id=? AND parent_key=?)) OR ${complete})`,args:[ctx.versionId,NAIL,ctx.versionId,NAIL,...args]}:{sql:complete,args};
}

export function nailExtensionStatements(db,ctx,recordId,{install=true}={}){
 if(!ctx||ctx.rule!==RULE||ctx.entity?.entity_key!==NAIL||!recordId)throw Error(conflict);
 const ss=[guard(db,'EXISTS(SELECT 1 FROM assembly_flow_versions WHERE id=? AND manifest_hash=? AND cutoff=?)',[ctx.versionId,ctx.version.manifest_hash,ctx.version.cutoff])];
 for(const e of [...ctx.parentEntities,...ctx.rawInputs]){const condition=entityCondition(e);ss.push(guard(db,condition.sql,condition.args));}
 for(const e of ctx.rawInputs)ss.push(guard(db,"EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND upper(code)=? AND base_unit='عدد' AND is_active=1) AND (SELECT COUNT(*) FROM inventory_catalog WHERE upper(code)=? AND is_active=1)=1",[e.catalog_id,e.catalog_code,e.catalog_code]));
 for(const parent of PARENTS){
  const edges=ctx.sourceEdges.filter(e=>e.parent_key===parent);
  ss.push(guard(db,'(SELECT COUNT(*) FROM assembly_flow_inputs WHERE version_id=? AND parent_key=?)=?',[ctx.versionId,parent,edges.length]));
  for(const e of edges)ss.push(guard(db,'EXISTS(SELECT 1 FROM assembly_flow_inputs WHERE version_id=? AND parent_key=? AND component_key=? AND quantity=? AND source_row=?)',[ctx.versionId,parent,e.component_key,e.quantity,e.source_row]));
 }
 const before=extensionCondition(ctx,install);ss.push(guard(db,before.sql,before.args));
 if(install){
  const e=ctx.entity;ss.push(db.prepare('INSERT OR IGNORE INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES(?,?,?,?,?,?,?,?,?)').bind(ctx.versionId,NAIL,...fields.map(k=>e[k])));
  for(const p of ctx.rawInputs)ss.push(db.prepare('INSERT OR IGNORE INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES(?,?,?,?,?)').bind(ctx.versionId,NAIL,p.entity_key,p.quantity,p.source_row));
 }
 const after=extensionCondition(ctx,false);ss.push(guard(db,after.sql,after.args));
 ss.push(db.prepare(`UPDATE record_operation_details SET details_json=json_set(details_json,'$.assemblyNailExtension',json(?)) WHERE record_id=? AND (json_extract(details_json,'$.assemblyNailExtension') IS NULL OR (json_extract(details_json,'$.assemblyNailExtension.rule')=? AND json_extract(details_json,'$.assemblyNailExtension.versionId')=?))`).bind(JSON.stringify(ctx.marker),recordId,ctx.rule,ctx.versionId),guard(db,'changes()=1'));
 return ss;
}
