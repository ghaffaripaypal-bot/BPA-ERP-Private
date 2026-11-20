/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
import {BankError, bankAmount, bankCandidates, bankText, normalizeBankImport, validGroup} from "./bank-reconciliation.mjs";

type Row=Record<string,any>;
type Actor={id:string;displayName:string};
const ledgerColumns=['id','account_id','transaction_date','transaction_type','counterparty','description','category','debit','credit','reference_no','notes','is_official_invoice','entry_source','invoice_received','counterparty_id','created_by_user_id','created_by_name','created_at'];
const bankColumns=['id','account_id','import_id','row_ordinal','canonical_date','epoch_day','amount','description','reference_no'];
const snapshot=(r:Row,columns:string[])=>JSON.stringify(columns.map(c=>r[c]));
const jsonSql=(alias:string,columns:string[])=>`json_array(${columns.map(c=>`${alias}.${c}`).join(',')})`;
const idValue=(v:unknown)=>{if(typeof v!=='string'||!v.trim()||v.length>160)throw new BankError('شناسه معتبر لازم است.',400);return v.trim();};
const conflict=()=>new BankError('اطلاعات یا مجوز انتخاب تغییر کرده است؛ دوباره دریافت و بررسی کنید.',409);
const intValue=(v:unknown,min:number,max:number)=>{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min||v>max)throw new BankError('حد مجاز عدد صحیح رعایت نشده است.');return v;};
const activeLedger=`NOT EXISTS(SELECT 1 FROM finance_transaction_cancellations c WHERE c.transaction_id=t.id)`;
const unpairedLedger=`NOT EXISTS(SELECT 1 FROM bank_reconciliation_match_members bm WHERE bm.transaction_id=t.id AND bm.revoked_at IS NULL)`;
const defaultSettings={dateToleranceDays:3,amountTolerance:0,revision:0};
async function account(db:D1Database,id:string){const a=await db.prepare('SELECT id,is_active FROM finance_accounts WHERE id=?').bind(id).first<Row>();if(!a)throw new BankError('حساب پیدا نشد.',404);return a;}
async function settings(db:D1Database,id:string){const r=await db.prepare('SELECT * FROM bank_reconciliation_settings WHERE account_id=?').bind(id).first<Row>();return r?{dateToleranceDays:r.date_tolerance_days,amountTolerance:r.amount_tolerance,revision:r.version}:defaultSettings;}
async function bankRow(db:D1Database,id:string,accountId:string){const r=await db.prepare('SELECT * FROM bank_statement_rows WHERE id=? AND account_id=?').bind(id,accountId).first<Row>();if(!r)throw conflict();return r;}
const settingsGuard=`COALESCE((SELECT version FROM bank_reconciliation_settings WHERE account_id=?),0)=? AND COALESCE((SELECT date_tolerance_days FROM bank_reconciliation_settings WHERE account_id=?),3)=? AND COALESCE((SELECT amount_tolerance FROM bank_reconciliation_settings WHERE account_id=?),0)=?`;
const settingsArgs=(accountId:string,s:Row)=>[accountId,s.revision,accountId,s.dateToleranceDays,accountId,s.amountTolerance];
function audit(db:D1Database,user:Actor,id:string,action:string,entityId:string,before:unknown,after:unknown,guard='1',args:unknown[]=[]){return db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) SELECT ?,'finance',?,'bank_reconciliation',?,'تطبیق بانکی',?,?,?,? WHERE ${guard}`).bind(id,action,entityId,JSON.stringify(before),JSON.stringify(after),user.id,user.displayName,...args);}
async function checkedBatch(db:D1Database,statements:D1PreparedStatement[]){try{const r=await db.batch(statements);if(!r[0].meta.changes)throw conflict();return r;}catch(error){if(String(error).includes('malformed JSON'))throw conflict();throw error;}}
const accountGuard='EXISTS(SELECT 1 FROM finance_accounts WHERE id=? AND is_active=1)';
export async function readBankReconciliation(db:D1Database,p:URLSearchParams){
 const accountId=idValue(p.get('accountId')),limitRaw=p.get('limit')??'50',cursor=p.get('cursor')??'';
 if(!/^(?:[1-9]\d{0,2})$/.test(limitRaw)||+limitRaw>200||(cursor!==''&&!/^BR-[0-9a-f-]{36}$/.test(cursor)))throw new BankError('صفحه‌بندی معتبر نیست.',400);
 const limit=+limitRaw;await account(db,accountId);
 // One SQLite batch gives rows, settings, availability and histories the same read snapshot.
 const reads=await db.batch<Row>([
  db.prepare('SELECT * FROM bank_reconciliation_settings WHERE account_id=?').bind(accountId),
  db.prepare('SELECT * FROM bank_statement_rows WHERE account_id=? AND id>? ORDER BY id LIMIT ?').bind(accountId,cursor,limit+1),
  db.prepare(`SELECT t.*,${jsonSql('t',ledgerColumns)} AS revision FROM finance_transactions t WHERE t.account_id=? AND t.entry_source='account' AND ${activeLedger} AND ${unpairedLedger} ORDER BY t.id`).bind(accountId),
  db.prepare(`SELECT m.*,bm.transaction_id,bm.ledger_snapshot,bm.revoked_at AS member_revoked_at,t.account_id AS current_account_id,${jsonSql('t',ledgerColumns)} AS current_snapshot,c.cancelled_at FROM bank_reconciliation_matches m JOIN bank_reconciliation_match_members bm ON bm.match_id=m.id LEFT JOIN finance_transactions t ON t.id=bm.transaction_id LEFT JOIN finance_transaction_cancellations c ON c.transaction_id=t.id WHERE m.account_id=? AND m.bank_row_id IN(SELECT id FROM bank_statement_rows WHERE account_id=? AND id>? ORDER BY id LIMIT ?) ORDER BY m.confirmed_at DESC,m.id,bm.transaction_id`).bind(accountId,accountId,cursor,limit),
  db.prepare('SELECT count(*) AS n FROM bank_statement_rows WHERE account_id=?').bind(accountId),
  db.prepare('SELECT canonical_date,amount,count(*) AS n FROM bank_statement_rows WHERE account_id=? GROUP BY canonical_date,amount').bind(accountId)
 ]);
 const sr=reads[0].results[0],s=sr?{dateToleranceDays:sr.date_tolerance_days,amountTolerance:sr.amount_tolerance,revision:sr.version}:defaultSettings;
 const fetched=reads[1].results,bank=fetched.slice(0,limit),ledger=reads[2].results;
 const matches:Row[]=[],matchMap=new Map<string,Row>();
 for(const r of reads[3].results){let m=matchMap.get(r.id);if(!m){m={id:r.id,accountId:r.account_id,bankRowId:r.bank_row_id,confirmedByName:r.confirmed_by_name,confirmedByUserId:r.confirmed_by_user_id,confirmedAt:r.confirmed_at,revokedAt:r.revoked_at,revokedByName:r.revoked_by_name,revocationReason:r.revocation_reason,status:r.revoked_at?'revoked':'confirmed',needsReview:false,reviewReason:null,members:[]};matchMap.set(r.id,m);matches.push(m);}const changed=!r.current_account_id||r.current_account_id!==accountId||r.current_snapshot!==r.ledger_snapshot||r.cancelled_at;if(!r.revoked_at&&changed){m.status='needs_review';m.needsReview=true;m.reviewReason=r.cancelled_at?'ledger_cancelled':'ledger_changed';}const original=JSON.parse(r.ledger_snapshot);m.members.push({transactionId:r.transaction_id,originalDate:original[2],description:original[5],amount:original[7]-original[8],referenceNo:original[9]});}
 const activeMatches=new Map(matches.filter(m=>!m.revokedAt).map(m=>[m.bankRowId,m]));
 const duplicateMap=new Map(reads[5].results.map(r=>[r.canonical_date+'|'+r.amount,+r.n]));
 const rows=bank.map(b=>{const candidates=activeMatches.has(b.id)?[]:bankCandidates(b,ledger,s),exact=candidates.filter((c:{dayDistance:number;amountDistance:number})=>c.dayDistance===0&&c.amountDistance===0);return{id:b.id,accountId:b.account_id,ordinal:b.row_ordinal,date:b.canonical_date,amount:b.amount,description:b.description,referenceNo:b.reference_no,revision:snapshot(b,bankColumns),category:activeMatches.has(b.id)?'confirmed':exact.length?'exact':candidates.length?'suggested':'unmatched',ambiguous:candidates.length>1||Number(duplicateMap.get(b.canonical_date+'|'+b.amount))>1,candidates};});
 return{accountId,settings:s,rows,matches,total:Number(reads[4].results[0]?.n??0),nextCursor:fetched.length>limit?bank.at(-1)?.id:null};
}

export async function previewBankGroup(db:D1Database,accountId:string,bankId:string,ids:string[]){
 idValue(accountId);idValue(bankId);await account(db,accountId);const bank=await bankRow(db,bankId,accountId),s=await settings(db,accountId);
 const rows=await selectedLedger(db,accountId,ids);if(!validGroup(bank,rows,s))throw new BankError('جمع مبلغ، جهت یا تاریخ اعضا در تلورانس حساب نیست.',409);
 return{bankRowId:bank.id,bankRevision:snapshot(bank,bankColumns),transactionIds:rows.map(r=>r.id),ledgerRevisions:rows.map(r=>r.revision),settingsRevision:s.revision,total:rows.reduce((n,r)=>n+r.debit-r.credit,0),members:rows.map(r=>({id:r.id,date:r.transaction_date,description:r.description,amount:r.debit-r.credit,referenceNo:r.reference_no}))};
}
async function selectedLedger(db:D1Database,accountId:string,ids:string[]){
 if(!Array.isArray(ids)||!ids.length||ids.length>100||new Set(ids).size!==ids.length)throw new BankError('۱ تا ۱۰۰ گردش متفاوت انتخاب کنید.',400);
 const result=[];for(const id of ids){const r=await db.prepare(`SELECT t.*,${jsonSql('t',ledgerColumns)} AS revision FROM finance_transactions t WHERE t.id=? AND t.account_id=? AND t.entry_source='account' AND ${activeLedger} AND ${unpairedLedger}`).bind(idValue(id),accountId).first<Row>();if(!r)throw conflict();result.push(r);}return result;
}
export async function mutateBankReconciliation(db:D1Database,user:Actor,p:Row){
 const accountId=idValue(p.accountId),a=await account(db,accountId);if(!a.is_active&&p.action!=='revoke')throw conflict();
 const auditId='AUD-'+crypto.randomUUID();
 if(p.action==='import'){
  const normalized=normalizeBankImport(p.rows),sourceName=bankText(p.sourceName,200);if(!sourceName)throw new BankError('نام فایل لازم است.');
  const bytes=new TextEncoder().encode(JSON.stringify(normalized)),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const prior=await db.prepare('SELECT id FROM bank_statement_imports WHERE account_id=? AND content_hash=?').bind(accountId,hash).first<Row>();if(prior)return{importId:prior.id,duplicate:true,importedCount:0};
  const ledgerPool=`SELECT COALESCE(json_group_array(json(revision)),'[]') AS revision FROM (SELECT ${jsonSql('t',ledgerColumns)} AS revision FROM finance_transactions t WHERE t.account_id=? AND t.entry_source='account' AND ${activeLedger} AND ${unpairedLedger} ORDER BY t.id)`;
  const bankPool=`SELECT COALESCE(json_group_array(json(revision)),'[]') AS revision FROM (SELECT ${jsonSql('b',bankColumns)} AS revision FROM bank_statement_rows b WHERE b.account_id=? AND NOT EXISTS(SELECT 1 FROM bank_reconciliation_matches m WHERE m.bank_row_id=b.id AND m.revoked_at IS NULL) ORDER BY b.id)`;
  const reads=await db.batch<Row>([db.prepare(ledgerPool).bind(accountId),db.prepare(bankPool).bind(accountId)]);
  const ledgerToken=reads[0].results[0].revision,bankToken=reads[1].results[0].revision;
  const ledger:Row[]=(JSON.parse(ledgerToken) as unknown[][]).map(values=>({...Object.fromEntries(ledgerColumns.map((key,i)=>[key,values[i]])),revision:JSON.stringify(values)}));
  const bank=(JSON.parse(bankToken) as unknown[][]).map(values=>Object.fromEntries(bankColumns.map((key,i)=>[key,values[i]])));
  const s=await settings(db,accountId),exactSettings={dateToleranceDays:0,amountTolerance:0};
  const automatic=normalized.flatMap(row=>{
   if(normalized.filter(other=>other.date===row.date&&other.amount===row.amount).length!==1||bank.some(other=>other.canonical_date===row.date&&other.amount===row.amount))return [];
   const candidates=bankCandidates({...row,account_id:accountId,epoch_day:row.epochDay},ledger,exactSettings);
   return candidates.length===1?[{row,ledger:ledger.find(t=>t.id===candidates[0].id)!}]:[];
  });
  const importId='BI-'+crypto.randomUUID(),guard=`${accountGuard} AND NOT EXISTS(SELECT 1 FROM bank_statement_imports WHERE account_id=? AND content_hash=?)`;
  const ss=[audit(db,user,auditId,'import_bank_statement',importId,{}, {accountId,sourceName,hash,count:normalized.length},guard,[accountId,accountId,hash]),
   db.prepare('INSERT INTO bank_statement_imports(id,account_id,content_hash,source_name,created_by_user_id,created_by_name) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM audit_events WHERE id=?)').bind(importId,accountId,hash,sourceName,user.id,user.displayName,auditId)];
  if(automatic.length)ss.push(db.prepare(`SELECT CASE WHEN (${ledgerPool})=? AND (${bankPool})=? AND ${settingsGuard} THEN 1 ELSE json('BANK_AUTO_CONFLICT') END`).bind(accountId,ledgerToken,accountId,bankToken,...settingsArgs(accountId,s)));
  const bankIds=new Map<number,string>();
  for(const r of normalized){const id='BR-'+crypto.randomUUID();bankIds.set(r.ordinal,id);ss.push(db.prepare('INSERT INTO bank_statement_rows(id,account_id,import_id,row_ordinal,canonical_date,epoch_day,amount,description,reference_no) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM audit_events WHERE id=?)').bind(id,accountId,importId,r.ordinal,r.date,r.epochDay,r.amount,r.description,r.referenceNo,auditId));}
  for(const pair of automatic){
   const id=bankIds.get(pair.row.ordinal)!,matchId='BM-'+crypto.randomUUID(),autoAudit='AUD-'+crypto.randomUUID();
   const bankSnapshot=snapshot({id,account_id:accountId,import_id:importId,row_ordinal:pair.row.ordinal,canonical_date:pair.row.date,epoch_day:pair.row.epochDay,amount:pair.row.amount,description:pair.row.description,reference_no:pair.row.referenceNo},bankColumns);
   ss.push(audit(db,user,autoAudit,'confirm_bank_match',matchId,{}, {mode:'automatic_exact',accountId,bankRowId:id,transactionIds:[pair.ledger.id],bankSnapshot,ledgerSnapshots:[pair.ledger.revision],settings:s},'EXISTS(SELECT 1 FROM audit_events WHERE id=?)',[auditId]));
   ss.push(db.prepare('INSERT INTO bank_reconciliation_matches(id,account_id,bank_row_id,bank_snapshot,settings_snapshot,confirmed_by_user_id,confirmed_by_name,audit_event_id) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM audit_events WHERE id=?)').bind(matchId,accountId,id,bankSnapshot,JSON.stringify(s),user.id,user.displayName,autoAudit,autoAudit));
   ss.push(db.prepare('INSERT INTO bank_reconciliation_match_members(match_id,account_id,transaction_id,ledger_snapshot) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM audit_events WHERE id=?)').bind(matchId,accountId,pair.ledger.id,pair.ledger.revision,autoAudit));
  }
  await checkedBatch(db,ss);return{importId,importedCount:normalized.length,automaticMatchedCount:automatic.length,duplicate:false};
 }
 if(p.action==='settings'){
  const before=await settings(db,accountId),dateToleranceDays=intValue(p.dateToleranceDays,0,366),amountTolerance=bankAmount(p.amountTolerance,{zero:true,signed:false});
  if(p.expectedRevision!==before.revision)throw conflict();
  await checkedBatch(db,[audit(db,user,auditId,'set_bank_tolerance',accountId,before,{dateToleranceDays,amountTolerance},`${accountGuard} AND ${settingsGuard}`,[accountId,...settingsArgs(accountId,before)]),db.prepare('INSERT INTO bank_reconciliation_settings(account_id,date_tolerance_days,amount_tolerance,version,updated_by_user_id,updated_by_name) SELECT ?,?,?,1,?,? WHERE EXISTS(SELECT 1 FROM audit_events WHERE id=?) ON CONFLICT(account_id) DO UPDATE SET date_tolerance_days=excluded.date_tolerance_days,amount_tolerance=excluded.amount_tolerance,version=bank_reconciliation_settings.version+1,updated_by_user_id=excluded.updated_by_user_id,updated_by_name=excluded.updated_by_name,updated_at=CURRENT_TIMESTAMP').bind(accountId,dateToleranceDays,amountTolerance,user.id,user.displayName,auditId)]);return{saved:true};
 }
 if(p.action==='confirm'){
  if(p.confirmed!==true)throw new BankError('تأیید صریح تطبیق لازم است.',400);
  const bank=await bankRow(db,idValue(p.bankRowId),accountId),s=await settings(db,accountId);
  const ids=Array.isArray(p.transactionIds)?p.transactionIds:[p.transactionId],revisions=Array.isArray(p.ledgerRevisions)?p.ledgerRevisions:[p.ledgerRevision];
  const ledger=await selectedLedger(db,accountId,ids);if(p.bankRevision!==snapshot(bank,bankColumns)||p.settingsRevision!==s.revision||ledger.some((r,i)=>r.revision!==revisions[i])||!validGroup(bank,ledger,s))throw conflict();
  const matchId='BM-'+crypto.randomUUID();
  let guard=`${accountGuard} AND ${settingsGuard} AND EXISTS(SELECT 1 FROM bank_statement_rows b WHERE b.id=? AND b.account_id=? AND ${jsonSql('b',bankColumns)}=?) AND NOT EXISTS(SELECT 1 FROM bank_reconciliation_matches WHERE bank_row_id=? AND revoked_at IS NULL)`;
  const args:unknown[]=[accountId,...settingsArgs(accountId,s),bank.id,accountId,p.bankRevision,bank.id];
  for(const [i,t] of ledger.entries()){guard+=` AND EXISTS(SELECT 1 FROM finance_transactions t WHERE t.id=? AND t.account_id=? AND t.entry_source='account' AND ${activeLedger} AND ${unpairedLedger} AND ${jsonSql('t',ledgerColumns)}=?)`;args.push(t.id,accountId,revisions[i]);}
  const ss=[audit(db,user,auditId,'confirm_bank_match',matchId,{}, {accountId,bankRowId:bank.id,transactionIds:ids,bankSnapshot:p.bankRevision,ledgerSnapshots:revisions,settings:s},guard,args),db.prepare('INSERT INTO bank_reconciliation_matches(id,account_id,bank_row_id,bank_snapshot,settings_snapshot,confirmed_by_user_id,confirmed_by_name,audit_event_id) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM audit_events WHERE id=?)').bind(matchId,accountId,bank.id,p.bankRevision,JSON.stringify(s),user.id,user.displayName,auditId,auditId)];
  ledger.forEach((t,i)=>ss.push(db.prepare('INSERT INTO bank_reconciliation_match_members(match_id,account_id,transaction_id,ledger_snapshot) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM audit_events WHERE id=?)').bind(matchId,accountId,t.id,revisions[i],auditId)));
  await checkedBatch(db,ss);return{matchId};
 }
 if(p.action==='revoke'){
  const matchId=idValue(p.matchId),reason=bankText(p.reason,1000);if(!reason)throw new BankError('دلیل لغو تطبیق الزامی است.',400);
  const before=await db.prepare('SELECT * FROM bank_reconciliation_matches WHERE id=? AND account_id=? AND revoked_at IS NULL').bind(matchId,accountId).first<Row>();if(!before)throw conflict();
  await checkedBatch(db,[audit(db,user,auditId,'revoke_bank_match',matchId,before,{reason},'EXISTS(SELECT 1 FROM bank_reconciliation_matches WHERE id=? AND account_id=? AND revoked_at IS NULL)',[matchId,accountId]),db.prepare('UPDATE bank_reconciliation_matches SET revoked_at=CURRENT_TIMESTAMP,revoked_by_user_id=?,revoked_by_name=?,revocation_reason=?,revocation_audit_id=? WHERE id=? AND account_id=? AND EXISTS(SELECT 1 FROM audit_events WHERE id=?)').bind(user.id,user.displayName,reason,auditId,matchId,accountId,auditId),db.prepare('UPDATE bank_reconciliation_match_members SET revoked_at=(SELECT revoked_at FROM bank_reconciliation_matches WHERE id=?) WHERE match_id=? AND account_id=? AND EXISTS(SELECT 1 FROM audit_events WHERE id=?)').bind(matchId,matchId,accountId,auditId)]);return{revoked:true};
 }
 throw new BankError('عملیات تطبیق معتبر نیست.',400);
}
