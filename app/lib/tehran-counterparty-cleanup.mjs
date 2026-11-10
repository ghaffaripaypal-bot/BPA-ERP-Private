import {createHash, randomUUID} from 'node:crypto';

const ordered = rows => [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)));
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Read-only planning. No identities are inferred from a party name. */
export function planTehranCounterpartyCleanup({transactions, counterparties, cancellations, includeUnused = false}) {
 if (![transactions, counterparties, cancellations].every(Array.isArray) || typeof includeUnused !== 'boolean') throw Error('INVALID_SNAPSHOT');
 const cancelled = new Set(cancellations.map(row => row.transaction_id));
 const allRefs = new Map(counterparties.map(row => [row.id, row]));
 const linked = transactions.filter(row => row.entry_source === 'tehran' && row.counterparty_id);
 const linkedIds = new Set(linked.map(row => row.counterparty_id));
 const eligible = counterparties.filter(ref => {
  const uses = transactions.filter(row => row.counterparty_id === ref.id);
  const alias = ref.canonical_id !== ref.id || counterparties.some(other => other.id !== ref.id && other.canonical_id === ref.id);
  const shared = uses.some(row => row.entry_source !== 'tehran');
  const cancelledUse = uses.some(row => cancelled.has(row.id));
  return !alias && !shared && !cancelledUse && (linkedIds.has(ref.id) || (includeUnused && uses.length === 0));
 });
 if (linked.some(row => !allRefs.has(row.counterparty_id))) throw Error('ORPHAN_REFERENCE');
 const eligibleIds = new Set(eligible.map(row => row.id));
 const rows = linked.filter(row => eligibleIds.has(row.counterparty_id));
 const snapshot = {transactions:ordered(transactions),counterparties:ordered(counterparties),cancellations:[...cancellations].sort((a,b)=>String(a.transaction_id).localeCompare(String(b.transaction_id)))};
 return {fingerprint:digest(snapshot),includeUnused,referenceIds:eligible.map(row=>row.id).sort(),transactionIds:rows.map(row=>row.id).sort(),blockedLinked:linked.filter(row=>!eligibleIds.has(row.counterparty_id)).length};
}

/** Caller supplies a fresh backup and an explicit expected plan. Local copy tests only until separately authorized. */
export function applyTehranCounterpartyCleanup(db, expected, actor) {
 if (!expected || !actor?.id || !actor?.name || !actor?.reason) throw Error('ACTOR_AND_PLAN_REQUIRED');
 db.exec('PRAGMA foreign_keys=ON');
 if (db.prepare('PRAGMA foreign_keys').get().foreign_keys!==1) throw Error('FOREIGN_KEYS_REQUIRED');
 const snapshot=()=>({transactions:db.prepare('SELECT * FROM finance_transactions ORDER BY id').all(),counterparties:db.prepare('SELECT * FROM finance_counterparties ORDER BY id').all(),cancellations:db.prepare('SELECT * FROM finance_transaction_cancellations ORDER BY transaction_id').all()});
 db.exec('BEGIN IMMEDIATE');
 try {
  const data=snapshot(), plan=planTehranCounterpartyCleanup({...data,includeUnused:expected.includeUnused});
  if (JSON.stringify(plan)!==JSON.stringify(expected)) throw Error('SNAPSHOT_CHANGED');
  const audit=db.prepare('INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?)');
  for (const id of plan.transactionIds) {
   const before=data.transactions.find(row=>row.id===id); const after={...before,counterparty_id:null};
   audit.run('AUD-'+randomUUID(),'finance','detach_tehran_counterparty','finance_transaction',id,actor.reason,JSON.stringify(before),JSON.stringify(after),actor.id,actor.name);
   const result=db.prepare("UPDATE finance_transactions SET counterparty_id=NULL WHERE id=? AND entry_source='tehran' AND counterparty_id IS ?").run(id,before.counterparty_id);
   if (result.changes!==1) throw Error('PAYMENT_CHANGED');
  }
  for (const id of plan.referenceIds) {
   const before=data.counterparties.find(row=>row.id===id);
   audit.run('AUD-'+randomUUID(),'finance','delete_tehran_counterparty','finance_counterparty',id,actor.reason,JSON.stringify(before),JSON.stringify({deleted:true}),actor.id,actor.name);
   const result=db.prepare('DELETE FROM finance_counterparties WHERE id=?').run(id);
   if (result.changes!==1) throw Error('REFERENCE_CHANGED');
  }
  const after=snapshot(), paymentIds=new Set(plan.transactionIds), refIds=new Set(plan.referenceIds);
  const expectedPayments=data.transactions.map(row=>paymentIds.has(row.id)?{...row,counterparty_id:null}:row);
  if (JSON.stringify(expectedPayments)!==JSON.stringify(after.transactions)||JSON.stringify(data.counterparties.filter(row=>!refIds.has(row.id)))!==JSON.stringify(after.counterparties)||JSON.stringify(data.cancellations)!==JSON.stringify(after.cancellations)) throw Error('PRESERVATION_FAILED');
  if (db.prepare('PRAGMA foreign_key_check').all().length) throw Error('FOREIGN_KEY_CHECK');
  db.exec('COMMIT');return {paymentsDetached:plan.transactionIds.length,referencesDeleted:plan.referenceIds.length,blockedLinked:plan.blockedLinked};
 } catch(error) {db.exec('ROLLBACK');throw error;}
}
