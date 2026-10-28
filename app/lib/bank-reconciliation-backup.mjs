import {canonicalBankDay,normalizeBankImport,validGroup} from './bank-reconciliation.mjs';
export const bankReconciliationTables=['bank_reconciliation_settings','bank_statement_imports','bank_statement_rows','bank_reconciliation_matches','bank_reconciliation_match_members'];
export const bankReconciliationGroup=['finance_accounts','finance_transactions','finance_transaction_cancellations',...bankReconciliationTables];
const bankColumns=['id','account_id','import_id','row_ordinal','canonical_date','epoch_day','amount','description','reference_no'];
const ledgerColumns=['id','account_id','transaction_date','transaction_type','counterparty','description','category','debit','credit','reference_no','notes','is_official_invoice','entry_source','invoice_received','counterparty_id','created_by_user_id','created_by_name','created_at'];
/** Restoring finance replaces the same-version evidence together; a genuine pre111 file gets empty evidence. */
export async function prepareBankReconciliationBackup(d1,target,allowed,invalid){
 if(!bankReconciliationGroup.some(n=>allowed.includes(n)))return target;
 const installed=(await d1.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('bank_reconciliation_settings','bank_statement_imports','bank_statement_rows','bank_reconciliation_matches','bank_reconciliation_match_members')").all()).results;
 if(!installed.length)return target;
 if(installed.length!==5||!bankReconciliationGroup.every(n=>allowed.includes(n)))invalid('بازیابی حساب، گردش، ابطال و دفتر تطبیق بانکی باید یکپارچه باشد؛ ممیزی جاری محفوظ می‌ماند.');
 if(!target?.data||!Array.isArray(target.tables))return target;
 const present=bankReconciliationTables.filter(n=>Object.hasOwn(target.data,n));
 if(!present.length){
  if(!['finance_accounts','finance_transactions'].every(n=>Array.isArray(target.data[n])))return target;
  if(target.data.audit_events?.some(e=>e?.entity_type==='bank_reconciliation'))invalid('پشتیبان ممیزی تطبیق بانکی دارد ولی دفتر تطبیق ناقص است.');
  target={...target,tables:[...target.tables,...bankReconciliationTables],data:{...target.data,...Object.fromEntries(bankReconciliationTables.map(n=>[n,[]]))}};
 }else if(present.length!==5)invalid('دفتر تطبیق بانکی پشتیبان ناقص است.');
 if(!bankReconciliationTables.every(n=>Array.isArray(target.data[n]))||!['finance_accounts','finance_transactions'].every(n=>Array.isArray(target.data[n])))return target;
 const data=target.data,fail=()=>invalid('حساب، ردیف، اعضا یا ممیزی تطبیق بانکی پشتیبان سازگار نیست.');
 const map=rows=>{const out=new Map();for(const r of rows){if(!r||typeof r.id!=='string'||!r.id||out.has(r.id))fail();out.set(r.id,r);}return out;};
 // In-app backup deliberately excludes protected audit_events. Read retained evidence; never restore or fabricate it.
 const auditRows=allowed.includes('audit_events')?data.audit_events:(await d1.prepare("SELECT * FROM audit_events WHERE entity_type='bank_reconciliation'").all()).results;
 if(!Array.isArray(auditRows))return target;
 const accounts=map(data.finance_accounts),transactions=map(data.finance_transactions),audits=map(auditRows),imports=map(data.bank_statement_imports),banks=map(data.bank_statement_rows),matches=map(data.bank_reconciliation_matches);
 const settingsAccounts=new Set(),activeBanks=new Set(),activeLedger=new Set(),membership=new Set(),hashes=new Set();
 for(const s of data.bank_reconciliation_settings){if(!accounts.has(s.account_id)||settingsAccounts.has(s.account_id)||!Number.isSafeInteger(s.date_tolerance_days)||s.date_tolerance_days<0||s.date_tolerance_days>366||!Number.isSafeInteger(s.amount_tolerance)||s.amount_tolerance<0||s.amount_tolerance>1e13||!Number.isSafeInteger(s.version)||s.version<1)fail();settingsAccounts.add(s.account_id);}
 for(const i of imports.values()){
  if(!accounts.has(i.account_id)||typeof i.content_hash!=='string'||!/^[a-f0-9]{64}$/.test(i.content_hash)||hashes.has(i.account_id+'|'+i.content_hash))fail();hashes.add(i.account_id+'|'+i.content_hash);
  const rows=[...banks.values()].filter(b=>b.import_id===i.id);let normalized;
  try{normalized=normalizeBankImport(rows.map(b=>({ordinal:b.row_ordinal,date:b.canonical_date,amount:b.amount,description:b.description,referenceNo:b.reference_no})));}catch{fail();}
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(normalized)))),b=>b.toString(16).padStart(2,'0')).join('');if(hash!==i.content_hash)fail();
  const importAudit=auditRows.find(e=>e.entity_type==='bank_reconciliation'&&e.action==='import_bank_statement'&&e.entity_id===i.id);let evidence;try{evidence=JSON.parse(importAudit?.after_data);}catch{fail();}if(!importAudit||evidence.accountId!==i.account_id||evidence.hash!==hash||evidence.count!==rows.length||evidence.sourceName!==i.source_name||importAudit.created_by_user_id!==i.created_by_user_id||importAudit.created_by_name!==i.created_by_name)fail();
 }
 for(const b of banks.values()){const i=imports.get(b.import_id);let day;try{day=canonicalBankDay(b.canonical_date);}catch{fail();}if(!i||i.account_id!==b.account_id||day.date!==b.canonical_date||day.epochDay!==b.epoch_day)fail();}
 for(const m of matches.values()){
  const b=banks.get(m.bank_row_id),event=audits.get(m.audit_event_id);if(!b||b.account_id!==m.account_id||!event||event.action!=='confirm_bank_match'||event.entity_type!=='bank_reconciliation'||event.entity_id!==m.id||event.created_by_user_id!==m.confirmed_by_user_id||event.created_by_name!==m.confirmed_by_name)fail();
  let evidence;try{evidence=JSON.parse(event.after_data);}catch{fail();}if(!evidence||evidence.accountId!==m.account_id||evidence.bankRowId!==m.bank_row_id||evidence.bankSnapshot!==m.bank_snapshot||!Array.isArray(evidence.transactionIds)||!Array.isArray(evidence.ledgerSnapshots)||evidence.transactionIds.length!==evidence.ledgerSnapshots.length||new Set(evidence.transactionIds).size!==evidence.transactionIds.length)fail();
  let original;try{original=JSON.parse(m.bank_snapshot);}catch{fail();}if(JSON.stringify(original)!==JSON.stringify(bankColumns.map(c=>b[c])))fail();
  if(m.revoked_at){const revoke=audits.get(m.revocation_audit_id);if(!m.revocation_reason?.trim()||!revoke||revoke.action!=='revoke_bank_match'||revoke.entity_type!=='bank_reconciliation'||revoke.entity_id!==m.id||revoke.created_by_user_id!==m.revoked_by_user_id||revoke.created_by_name!==m.revoked_by_name)fail();let revokeEvidence;try{revokeEvidence=JSON.parse(revoke.after_data);}catch{fail();}if(revokeEvidence?.reason!==m.revocation_reason)fail();}
  else{if(m.revocation_reason||m.revocation_audit_id||activeBanks.has(m.bank_row_id))fail();activeBanks.add(m.bank_row_id);}
  const members=data.bank_reconciliation_match_members.filter(r=>r.match_id===m.id),originals=[];if(!members.length||members.length>100||members.length!==evidence.transactionIds.length||members.some(r=>evidence.ledgerSnapshots[evidence.transactionIds.indexOf(r.transaction_id)]!==r.ledger_snapshot))fail();
  for(const r of members){const key=r.match_id+'|'+r.transaction_id;if(membership.has(key)||r.account_id!==m.account_id||!transactions.has(r.transaction_id)||r.revoked_at!==m.revoked_at)fail();membership.add(key);let snapshot;try{snapshot=JSON.parse(r.ledger_snapshot);}catch{fail();}if(!Array.isArray(snapshot)||snapshot.length!==ledgerColumns.length||snapshot[0]!==r.transaction_id||snapshot[1]!==m.account_id)fail();originals.push(Object.fromEntries(ledgerColumns.map((c,i)=>[c,snapshot[i]])));if(!m.revoked_at){if(activeLedger.has(r.transaction_id))fail();activeLedger.add(r.transaction_id);}}
  let settings;try{settings=JSON.parse(m.settings_snapshot);}catch{fail();}if(!settings||JSON.stringify(settings)!==JSON.stringify(evidence.settings)||!Number.isSafeInteger(settings.dateToleranceDays)||settings.dateToleranceDays<0||settings.dateToleranceDays>366||!Number.isSafeInteger(settings.amountTolerance)||settings.amountTolerance<0||settings.amountTolerance>1e13||!validGroup(b,originals,settings))fail();
 }
 if(data.bank_reconciliation_match_members.some(r=>!matches.has(r.match_id)))fail();
 return target;
}
