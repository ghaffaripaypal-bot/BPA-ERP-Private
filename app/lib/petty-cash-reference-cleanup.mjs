import {createHash} from 'node:crypto';

const canonical=value=>{
 if(typeof value==='bigint')return {$type:'bigint',value:value.toString()};
 if(ArrayBuffer.isView(value))return {$type:'bytes',value:Buffer.from(value.buffer,value.byteOffset,value.byteLength).toString('hex')};
 if(value instanceof ArrayBuffer)return {$type:'bytes',value:Buffer.from(value).toString('hex')};
 return Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
};
const fingerprint=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const ordered=rows=>[...rows].sort((a,b)=>{const left=JSON.stringify(canonical(a)),right=JSON.stringify(canonical(b));return left===right?0:left<right?-1:1;});

/** Planning only: no SQL, mutation, migration, or apply entry point. */
export function planPettyCashReferenceCleanup({accounts,transactions,cancellations,counterparties=[],triggers=[]}){
 if(![accounts,transactions,cancellations,counterparties,triggers].every(Array.isArray))throw Error('A complete read-only snapshot is required.');
 const pettyAccounts=accounts.filter(account=>account.account_type==='petty_cash');
 const accountIds=new Set(pettyAccounts.map(account=>account.id));
 const cancelledIds=new Set(cancellations.map(row=>row.transaction_id));
 const petty=transactions.filter(row=>row.entry_source==='account'&&accountIds.has(row.account_id));
 const linked=petty.filter(row=>row.counterparty_id!==null&&row.counterparty_id!==undefined&&row.counterparty_id!=='');
 const active=linked.filter(row=>!cancelledIds.has(row.id));
 const counts={pettyAccounts:pettyAccounts.length,pettyTransactions:petty.length,receipts:petty.filter(row=>row.transaction_type==='receipt').length,payments:petty.filter(row=>row.transaction_type==='payment').length,linkedActive:active.length,linkedCancelled:linked.length-active.length,unlinked:petty.length-linked.length,linkedReceipts:linked.filter(row=>row.transaction_type==='receipt').length,linkedPayments:linked.filter(row=>row.transaction_type==='payment').length,masterRows:counterparties.length};
 return {mode:'dry-run',fingerprint:fingerprint({accounts:ordered(accounts),transactions:ordered(transactions),cancellations:ordered(cancellations),counterparties:ordered(counterparties),triggers:ordered(triggers)}),counts,
  // A future, separately approved apply must re-read the entire fingerprint,
  // compare each original row, and audit within one atomic transaction.
  // Cancelled originals are deliberately excluded; immutable guards stay intact.
  candidates:ordered(active).map(row=>({id:row.id,expectedAccountType:'petty_cash',expectedRowFingerprint:fingerprint(row),before:{counterparty_id:row.counterparty_id},after:{counterparty_id:null}})),
  blockedCancelledCount:counts.linkedCancelled,applyAvailable:false};
}
