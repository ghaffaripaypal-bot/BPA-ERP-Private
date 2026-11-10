/** FIN-03 reference identities. Legacy transaction.counterparty remains its original snapshot. */
type Row = Record<string, unknown>;
type Actor = {id:string;displayName:string};
export class CounterpartyError extends Error {
 constructor(message:string,public status=400,public similar:unknown[]=[]){super(message);}
}
const value=(p:Row,key:string)=>String(p[key]??'').trim();
export const normalizeCounterparty=(v:unknown)=>String(v??'').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[\s\u200c]+/g,' ').trim().toLocaleLowerCase('fa');
export const counterpartyKinds=['','personnel','supplier','customer','other'];
const dto=(r:Row)=>({id:String(r.id),name:String(r.name),kind:String(r.kind),code:String(r.code),isActive:!!r.is_active,canonicalId:String(r.canonical_id),revision:Number(r.version),createdAt:r.created_at});
const auditSql=`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)`;
const auditArgs=(id:string,action:string,entity:string,entityId:string,reason:string,before:unknown,after:unknown,user:Actor)=>[id,'finance',action,entity,entityId,reason,JSON.stringify(before),JSON.stringify(after),user.id,user.displayName];
const changed=(results:Array<{meta:{changes?:number}}>)=>{if(!results[0].meta.changes)throw new CounterpartyError('اطلاعات هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.',409);};
async function find(d1:D1Database,id:string){return d1.prepare('SELECT * FROM finance_counterparties WHERE id=?').bind(id).first<Row>();}
function profile(p:Row){const name=value(p,'name'),kind=value(p,'kind'),code=value(p,'code');if(!name||name.length>160||code.length>80||!counterpartyKinds.includes(kind))throw new CounterpartyError('نام، نوع یا کد طرف حساب معتبر نیست.');if(p.isActive!==undefined&&typeof p.isActive!=='boolean')throw new CounterpartyError('وضعیت طرف حساب معتبر نیست.');return {name,nameKey:normalizeCounterparty(name),kind,code,codeKey:normalizeCounterparty(code),active:p.isActive===false?0:1};}
export async function listCounterparties(d1:D1Database,query:URLSearchParams){
 const kind=query.get('kind')??'',q=normalizeCounterparty(query.get('q'));
 if(!counterpartyKinds.includes(kind))throw new CounterpartyError('نوع طرف حساب معتبر نیست.');
 const rows=(await d1.prepare(`SELECT * FROM finance_counterparties WHERE (?='' OR kind=?) ORDER BY is_active DESC,name,id`).bind(kind,kind).all<Row>()).results;
 return rows.filter(r=>!q||normalizeCounterparty(`${r.name} ${r.code}`).includes(q)).map(dto);
}
export async function saveCounterparty(d1:D1Database,user:Actor,p:Row){
 const updating=value(p,'action')==='update',id=updating?value(p,'id'):crypto.randomUUID(),before=updating?await find(d1,id):null,fields=profile(p);
 if(updating&&!before)throw new CounterpartyError('طرف حساب پیدا نشد.',404);
 if(before&&(Number(p.expectedRevision)!==before.version||before.canonical_id!==id))throw new CounterpartyError('طرف حساب تغییر کرده یا ادغام شده است؛ فهرست را تازه کنید.',409);
 const all=(await d1.prepare('SELECT * FROM finance_counterparties WHERE id<>?').bind(id).all<Row>()).results;
 const similar=all.filter(r=>String(r.name_key).includes(fields.nameKey)||fields.nameKey.includes(String(r.name_key))).map(dto);
 // A name is not an identity. Confirmed homonyms need distinct provided codes;
 // a missing or reused code must never imply which person owns a transaction.
 if(all.some(r=>r.kind===fields.kind&&(fields.codeKey&&r.code_key===fields.codeKey||r.name_key===fields.nameKey&&(!fields.codeKey||!r.code_key||r.code_key===fields.codeKey))))throw new CounterpartyError('کد تأییدشده تکراری است یا هم‌نام‌ها کد متمایز ندارند؛ مرجع و کد واقعی را بررسی کنید.',409,similar);
 if((!before||before.name_key!==fields.nameKey||before.kind!==fields.kind||before.code_key!==fields.codeKey)&&similar.length&&p.acknowledgeSimilar!==true)throw new CounterpartyError('نام مشابه موجود است؛ مرجع را بررسی و ایجاد مستقل را صریحاً تأیید کنید.',409,similar);
 const auditId=crypto.randomUUID(),after={...fields,id,canonicalId:id},guard=before?'EXISTS(SELECT 1 FROM finance_counterparties WHERE id=? AND canonical_id=id AND version=?)':'1=1',args=before?[id,before.version]:[];
 const statements=[d1.prepare(`${auditSql} SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${guard} AND NOT EXISTS(SELECT 1 FROM finance_counterparties WHERE kind=? AND id<>? AND ((?<>'' AND code_key=?) OR (name_key=? AND (code_key='' OR ?='' OR code_key=?))))`).bind(...auditArgs(auditId,updating?'update_counterparty':'create_counterparty','finance_counterparty',id,'مدیریت مرجع طرف حساب',before??{},after,user),...args,fields.kind,id,fields.codeKey,fields.codeKey,fields.nameKey,fields.codeKey,fields.codeKey)];
 if(before)statements.push(d1.prepare(`UPDATE finance_counterparties SET name=?,name_key=?,kind=?,code=?,code_key=?,is_active=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND EXISTS(SELECT 1 FROM audit_events WHERE id=?)`).bind(fields.name,fields.nameKey,fields.kind,fields.code,fields.codeKey,fields.active,id,auditId));
 else statements.push(d1.prepare(`INSERT INTO finance_counterparties(id,name,name_key,kind,code,code_key,is_active,canonical_id,created_by_user_id,created_by_name) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM audit_events WHERE id=?)`).bind(id,fields.name,fields.nameKey,fields.kind,fields.code,fields.codeKey,fields.active,id,user.id,user.displayName,auditId));
 changed(await d1.batch(statements));return dto((await find(d1,id))!);
}
export async function mergeCounterparties(d1:D1Database,user:Actor,p:Row){
 const sourceId=value(p,'sourceId'),targetId=value(p,'targetId'),reason=value(p,'reason');
 if(!sourceId||!targetId||sourceId===targetId||!reason||p.confirmed!==true)throw new CounterpartyError('دو مرجع متفاوت، دلیل و تأیید ادغام الزامی است.');
 const [source,target]=await Promise.all([find(d1,sourceId),find(d1,targetId)]);
 if(!source||!target)throw new CounterpartyError('مرجع ادغام پیدا نشد.',404);
 if(source.canonical_id!==sourceId||target.canonical_id!==targetId||!target.is_active||Number(p.sourceRevision)!==source.version||Number(p.targetRevision)!==target.version)throw new CounterpartyError('مرجع تغییر کرده، غیرفعال یا قبلاً ادغام شده است.',409);
 const aliases=(await d1.prepare('SELECT * FROM finance_counterparties WHERE canonical_id=? ORDER BY id').bind(sourceId).all<Row>()).results;
 const aliasRevision=JSON.stringify(aliases.map(r=>[r.id,r.version]));
 const auditId=crypto.randomUUID();
 const result=await d1.batch([
  d1.prepare(`${auditSql} SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM finance_counterparties WHERE id=? AND canonical_id=id AND version=?) AND EXISTS(SELECT 1 FROM finance_counterparties WHERE id=? AND canonical_id=id AND is_active=1 AND version=?) AND (SELECT json_group_array(json_array(id,version)) FROM (SELECT id,version FROM finance_counterparties WHERE canonical_id=? ORDER BY id))=?`).bind(...auditArgs(auditId,'merge_counterparty','finance_counterparty',sourceId,reason,{source,target,aliases},{canonicalId:targetId,sourceId,preserveTransactionSnapshots:true},user),sourceId,source.version,targetId,target.version,sourceId,aliasRevision),
  d1.prepare(`UPDATE finance_counterparties SET canonical_id=?,is_active=0,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE canonical_id=? AND EXISTS(SELECT 1 FROM audit_events WHERE id=?)`).bind(targetId,sourceId,auditId),
  d1.prepare(`UPDATE finance_counterparties SET version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND EXISTS(SELECT 1 FROM audit_events WHERE id=?)`).bind(targetId,auditId)
 ]);changed(result);return {sourceId,targetId};
}
const transactionFields=['id','account_id','transaction_date','transaction_type','counterparty','description','category','debit','credit','reference_no','notes','is_official_invoice','entry_source','invoice_received','counterparty_id','created_by_user_id','created_by_name','created_at'];
const transactionRevision=(r:Row)=>JSON.stringify(transactionFields.map(k=>r[k]));
export async function counterpartyHistory(d1:D1Database,query:URLSearchParams){
 const unmatched=query.get('mode')==='unmatched',id=query.get('counterpartyId')??'',cursor=query.get('cursor')??'';
 if(!unmatched&&!id)throw new CounterpartyError('طرف حساب را انتخاب کنید.');
 const reference=unmatched?null:await find(d1,id);if(!unmatched&&!reference)throw new CounterpartyError('طرف حساب پیدا نشد.',404);
 const rows=(await d1.prepare(`SELECT t.*,a.account_type AS account_type,p.canonical_id AS canonical_id,c.name AS reference_name,c.kind AS reference_kind,c.code AS reference_code,x.cancelled_at,x.reason AS cancellation_reason FROM finance_transactions t LEFT JOIN finance_accounts a ON a.id=t.account_id LEFT JOIN finance_counterparties p ON p.id=t.counterparty_id LEFT JOIN finance_counterparties c ON c.id=p.canonical_id LEFT JOIN finance_transaction_cancellations x ON x.transaction_id=t.id WHERE ${unmatched?'t.counterparty_id IS NULL':'p.canonical_id=?'} AND (?='' OR t.id>?) ORDER BY t.id LIMIT 101`).bind(...(unmatched?[]:[reference!.canonical_id]),cursor,cursor).all<Row>()).results;
 const page=rows.slice(0,100);
 return {rows:page.map(r=>({id:r.id,accountId:r.account_id,transactionDate:r.transaction_date,description:r.description,debit:r.debit,credit:r.credit,originalText:r.counterparty,counterpartyId:r.counterparty_id,canonicalId:r.canonical_id??null,referenceName:r.reference_name??null,referenceKind:r.reference_kind??null,referenceCode:r.reference_code??null,status:r.cancelled_at?'cancelled':'active',cancellationReason:r.cancellation_reason??null,canLink:!r.cancelled_at&&r.entry_source!=='tehran'&&!(r.entry_source==='account'&&r.account_type==='petty_cash'),revision:transactionRevision(r)})),nextCursor:rows.length>100?String(page.at(-1)!.id):null};
}
export async function linkCounterparty(d1:D1Database,user:Actor,p:Row){
 const id=value(p,'transactionId'),targetId=value(p,'counterpartyId'),reason=value(p,'reason');if(!id||!targetId||!reason)throw new CounterpartyError('گردش، طرف حساب و دلیل اتصال الزامی است.');
 const before=await d1.prepare('SELECT * FROM finance_transactions WHERE id=?').bind(id).first<Row>(),target=await find(d1,targetId);
 if(!before||!target)throw new CounterpartyError('گردش یا طرف حساب پیدا نشد.',404);
 if(before.entry_source==='tehran')throw new CounterpartyError('پرداخت تهران نام آزاد می‌پذیرد و به مرجع طرف حساب متصل نمی‌شود.',409);
 if(before.entry_source==='account'&&(await d1.prepare('SELECT account_type FROM finance_accounts WHERE id=?').bind(before.account_id).first<Row>())?.account_type==='petty_cash')throw new CounterpartyError('تنخواه نام آزاد می‌پذیرد و به مرجع طرف حساب متصل نمی‌شود.',409);
 if(transactionRevision(before)!==value(p,'expectedRevision')||!target.is_active||target.canonical_id!==targetId)throw new CounterpartyError('گردش یا مرجع تغییر کرده است؛ فهرست را تازه کنید.',409);
 const auditId=crypto.randomUUID(),guard=`${transactionFields.map(k=>`${k} IS ?`).join(' AND ')} AND entry_source<>'tehran' AND NOT EXISTS(SELECT 1 FROM finance_transaction_cancellations WHERE transaction_id=finance_transactions.id) AND NOT EXISTS(SELECT 1 FROM finance_accounts WHERE id=finance_transactions.account_id AND account_type='petty_cash' AND finance_transactions.entry_source='account') AND EXISTS(SELECT 1 FROM finance_counterparties WHERE id=? AND canonical_id=id AND is_active=1 AND version=?)`;
 const result=await d1.batch([
  d1.prepare(`${auditSql} SELECT ?,?,?,?,?,?,?,?,?,? FROM finance_transactions WHERE ${guard}`).bind(...auditArgs(auditId,'link_counterparty','finance_transaction',id,reason,before,{...before,counterparty_id:targetId},user),...transactionFields.map(k=>before[k]),targetId,target.version),
  d1.prepare(`UPDATE finance_transactions SET counterparty_id=? WHERE id=? AND EXISTS(SELECT 1 FROM audit_events WHERE id=?)`).bind(targetId,id,auditId)
 ]);changed(result);return {transactionId:id,counterpartyId:targetId};
}
