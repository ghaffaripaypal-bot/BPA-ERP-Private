export const qcIncomingPolicyLabels={required:'نیازمند QC',not_required:'معاف از QC',unclassified:'تعیین‌نشده'};

export function incomingSourceIsExempt(source,catalog,policies=[],links=[]){
 const ids=new Set(catalog.filter(row=>source.entityCode&&row.code===source.entityCode).map(row=>row.id));
 for(const link of links)if(link.sourceKey===source.key)ids.add(link.catalogItemId);
 return policies.some(row=>ids.has(row.catalogItemId)&&row.status==='not_required');
}

// A category or a similar product name is never proof of QC applicability.
export function incomingQcScope(item,templates,sources,policies=[]){
 const policy=policies.find(row=>row.catalogItemId===item.id);
 const reference=sources.some(row=>row.stage==='incoming'&&row.entityCode&&row.entityCode===item.code)
   ||templates.some(row=>row.stage==='incoming'&&row.sourceType!=='imported'&&Number(row.isActive)===1&&row.catalogItemId===item.id);
 return {status:policy?.status==='unclassified'?(reference?'required':'unclassified'):policy?.status||(reference?'required':'unclassified'),
   basis:policy&&policy.status!=='unclassified'?'decision':reference?'reference':'unclassified',
   revision:Number(policy?.revision||0),reason:policy?.reason||''};
}

export async function readIncomingPolicies(d1){
 const rows=await d1.prepare(`SELECT e.id,e.catalog_item_id as catalogItemId,e.revision,e.status,e.reason,
 e.created_by_name as createdByName,e.created_at as createdAt FROM qc_incoming_policy_events e
 WHERE e.revision=(SELECT MAX(p.revision) FROM qc_incoming_policy_events p WHERE p.catalog_item_id=e.catalog_item_id)` ).all();
 return rows.results;
}

export class QcIncomingPolicyError extends Error{constructor(message,status=400){super(message);this.status=status;}}
export async function saveIncomingPolicy(d1,user,input){
 const catalogItemId=String(input.catalogItemId||''),status=String(input.status||''),reason=String(input.reason||'').trim();
 const expectedRevision=input.expectedRevision;
 if(!Object.hasOwn(qcIncomingPolicyLabels,status)||reason.length<3||reason.length>500||!Number.isSafeInteger(expectedRevision)||expectedRevision<0)
   throw new QcIncomingPolicyError('وضعیت، دلیل تصمیم (۳ تا ۵۰۰ نویسه) و نسخهٔ جاری را مشخص کنید.');
 const item=await d1.prepare('SELECT id,name FROM inventory_catalog WHERE id=? AND is_active=1').bind(catalogItemId).first();
 if(!item)throw new QcIncomingPolicyError('کالای فعال را از کاتالوگ انتخاب کنید.');
 const previous=await d1.prepare('SELECT MAX(revision) as revision FROM qc_incoming_policy_events WHERE catalog_item_id=?').bind(catalogItemId).first();
 if(Number(previous?.revision||0)!==expectedRevision)throw new QcIncomingPolicyError('این تصمیم قبلاً تغییر کرده است؛ فهرست را تازه کنید.',409);
 const revision=expectedRevision+1,id=crypto.randomUUID();
 try{await d1.batch([
   d1.prepare(`INSERT INTO qc_incoming_policy_events(id,catalog_item_id,revision,status,reason,created_by_user_id,created_by_name)
     VALUES(?,?,?,?,?,?,?)`).bind(id,catalogItemId,revision,status,reason,user.id,user.displayName),
   d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
     VALUES(?,'qc','set-incoming-policy','inventory_catalog',?,?,?,?,?,?)`).bind(crypto.randomUUID(),catalogItemId,
     `دامنه QC ورودی · ${item.name} · ${qcIncomingPolicyLabels[status]}`,JSON.stringify({revision:expectedRevision}),JSON.stringify({revision,status,reason}),user.id,user.displayName),
 ]);}catch(error){if(/UNIQUE constraint/.test(String(error)))throw new QcIncomingPolicyError('این تصمیم هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.',409);throw error;}
 return {id,catalogItemId,revision,status,reason,createdByName:user.displayName};
}
