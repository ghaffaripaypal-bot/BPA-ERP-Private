import {createHash} from 'node:crypto';
import {planPurchaseLegacyMigration} from './purchase-legacy-migration-plan.mjs';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const quote=name=>'"'+name.replaceAll('"','""')+'"';
const fail=code=>{throw Error(code)};
const action='legacy-reconcile';
const encoded=(type,value)=>type==='null'?null:type==='blob'?Buffer.from(value).toString('hex'):Object.is(value,-0)?'-0':String(value);
function tableState(db,name){
 const columns=db.prepare(`PRAGMA table_info(${quote(name)})`).all().map(c=>c.name);
 const stmt=db.prepare(`SELECT ${columns.flatMap((c,i)=>[`typeof(${quote(c)}) AS t${i}`,`${quote(c)} AS v${i}`]).join(',')} FROM ${quote(name)}`);
 if(stmt.setReadBigInts)stmt.setReadBigInts(true);else if(stmt.safeIntegers)stmt.safeIntegers(true);
 const rows=stmt.all().map(row=>columns.flatMap((_,i)=>[row['t'+i],encoded(row['t'+i],row['v'+i])]));
 return {columns,rows};
}
const tableHash=table=>hash({columns:table.columns,rows:table.rows.map(row=>JSON.stringify(row)).sort()});
function databaseState(db){
 const schema=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
 const tables=Object.fromEntries(schema.filter(s=>s.type==='table').map(s=>[s.name,tableState(db,s.name)]));
 return {schemaHash:hash(schema),tables};
}
const proofs=state=>({schemaHash:state.schemaHash,tables:Object.fromEntries(Object.entries(state.tables).map(([name,table])=>[name,{rows:table.rows.length,sha256:tableHash(table)}]))});
export function readPurchaseMigrationSnapshot(db){
 const read=table=>db.prepare(`SELECT * FROM ${quote(table)} ORDER BY rowid`).all();
 return {requests:read('purchase_requests'),receipts:read('purchase_receipts'),receiptLines:read('purchase_receipt_lines'),movements:read('inventory_movements'),catalog:read('inventory_catalog'),claims:read('purchase_shortage_claims'),coverage:read('purchase_shortage_coverage'),sources:read('purchase_request_sources'),history:read('purchase_request_history')};
}
function digest(dryRun){const {digest:_,...body}=dryRun;return hash(body)}
function makeDryRun(db,options){
 const plan=planPurchaseLegacyMigration(readPurchaseMigrationSnapshot(db),options);
 const dryRun={format:'bpa-purchase-legacy-migration-v1',options,plan,proof:proofs(databaseState(db))};
 return {...dryRun,digest:digest(dryRun)};
}
/** Caller can (and should) open the database read-only for this operation. */
export function createPurchaseMigrationDryRun(db,options){
 db.exec('BEGIN');try{const result=makeDryRun(db,options);db.exec('COMMIT');return result}catch(error){db.exec('ROLLBACK');throw error}
}
const fields=['items','status','receipt_tracking_version','received_at'];
const sameFields=(row,expected)=>row&&fields.every(key=>row[key]===expected[key]);
const marker=(id,row)=>`PMIG:${id}:${row.id}`;
function replaceTyped(table,id,changes){
 const i=table.columns.indexOf('id'),row=table.rows.find(r=>r[i*2+1]===String(id));if(i<0||!row)fail('PRESERVATION_ROW_MISSING');
 for(const [key,value] of Object.entries(changes)){const index=table.columns.indexOf(key);if(index<0)fail('PRESERVATION_COLUMN_MISSING');const type=typeof value==='number'?'integer':'text';row[index*2]=type;row[index*2+1]=encoded(type,value);}
}
/** Applies exactly the reviewed snapshot, verifies all tables inside the same lock. */
export function applyPurchaseMigration(db,dryRun,{actorId}){
 if(dryRun?.format!=='bpa-purchase-legacy-migration-v1'||dryRun.digest!==digest(dryRun))fail('PLAN_DIGEST_MISMATCH');
 if(dryRun.options.liveApplyAuthorization==='requires_separate_owner_confirmation')fail('AC06_APPLY_REQUIRES_OWNER_CONFIRMATION');
 db.exec('BEGIN IMMEDIATE');try{
  const changes=dryRun.plan.changes,history=db.prepare('SELECT * FROM purchase_request_history WHERE action=?').all(action);
  const namespace=history.filter(row=>row.id.startsWith(`PMIG:${dryRun.plan.migrationId}:`));
  if(namespace.some(row=>!changes.some(change=>row.id===marker(dryRun.plan.migrationId,change))))fail('MIGRATION_ALREADY_APPLIED_MARKER');
  const markers=changes.map(change=>history.find(h=>h.id===marker(dryRun.plan.migrationId,change)));
  if(markers.some(Boolean)){
   if(!markers.every(Boolean))fail('MIGRATION_PARTIAL_MARKER');
   for(const [index,entry]of markers.entries()){
    const change=changes[index],row=db.prepare('SELECT * FROM purchase_requests WHERE id=?').get(change.id);
    if(entry.comment!==dryRun.digest||entry.before_data!==JSON.stringify(change.before)||entry.after_data!==JSON.stringify(change.after)||!sameFields(row,change.after))fail('MIGRATION_MARKER_CONFLICT');
   }
   db.exec('COMMIT');return {replayed:true,changedRequests:0,otherDataUnchanged:true,digest:dryRun.digest};
  }
  const fresh=makeDryRun(db,dryRun.options);if(fresh.digest!==dryRun.digest)fail('STALE_DRY_RUN_SNAPSHOT');
  if(!changes.length){db.exec('COMMIT');return {replayed:false,changedRequests:0,otherDataUnchanged:true,digest:dryRun.digest};}
  const actor=db.prepare('SELECT id,display_name,is_active FROM factory_users WHERE id=?').get(actorId);
  if(actorId!=='usr-milad-zamani'||!actor||actor.is_active!==1)fail('MIGRATION_OWNER_REQUIRED');
  const expected=databaseState(db),stamp=db.prepare("SELECT datetime('now') stamp").get().stamp;
  const revision=expected.tables.operation_revision,rowIndex=revision.columns.indexOf('id'),revIndex=revision.columns.indexOf('revision');
  const revRow=revision.rows.find(row=>row[rowIndex*2+1]==='1');if(!revRow||revRow[revIndex*2]!=='integer')fail('REVISION_SCHEMA_MISMATCH');
  for(const change of changes){
   if(JSON.stringify(Object.keys(change.before).sort())!==JSON.stringify([...fields].sort())||JSON.stringify(Object.keys(change.after).sort())!==JSON.stringify([...fields].sort()))fail('PLAN_FIELD_ALLOWLIST');
   const update=Object.fromEntries(fields.filter(key=>change.before[key]!==change.after[key]).map(key=>[key,change.after[key]]));if(!Object.keys(update).length)fail('PLAN_EMPTY_UPDATE');
   const row=db.prepare('SELECT * FROM purchase_requests WHERE id=?').get(change.id);if(!sameFields(row,change.before))fail('STALE_REQUEST');
   const result=db.prepare(`UPDATE purchase_requests SET ${Object.keys(update).map(key=>`${quote(key)}=?`).join(',')} WHERE id=?`).run(...Object.values(update),change.id);if(Number(result.changes)!==1)fail('MIGRATION_UPDATE_FAILED');
   replaceTyped(expected.tables.purchase_requests,change.id,update);
   const audit={id:marker(dryRun.plan.migrationId,change),purchase_request_id:change.id,request_no:change.requestNo,action,comment:dryRun.digest,before_data:JSON.stringify(change.before),after_data:JSON.stringify(change.after),created_by_user_id:actor.id,created_by_name:actor.display_name,created_at:stamp};
   db.prepare(`INSERT INTO purchase_request_history(${Object.keys(audit).map(quote).join(',')}) VALUES(${Object.keys(audit).map(()=>'?').join(',')})`).run(...Object.values(audit));
   const auditTable=expected.tables.purchase_request_history;if(auditTable.columns.some(column=>!Object.hasOwn(audit,column)))fail('AUDIT_SCHEMA_MISMATCH');
   auditTable.rows.push(auditTable.columns.flatMap(column=>['text',audit[column]]));
  }
  revRow[revIndex*2+1]=String(BigInt(revRow[revIndex*2+1])+BigInt(changes.length));
  const actual=databaseState(db);if(JSON.stringify(proofs(expected))!==JSON.stringify(proofs(actual)))fail('UNEXPECTED_WRITE_PRESERVATION_FAILED');
  if(db.prepare('PRAGMA foreign_key_check').all().length)fail('FOREIGN_KEY_CHECK_FAILED');
  db.exec('COMMIT');return {replayed:false,changedRequests:changes.length,otherDataUnchanged:true,digest:dryRun.digest,afterProof:proofs(actual)};
 }catch(error){db.exec('ROLLBACK');throw error}
}
