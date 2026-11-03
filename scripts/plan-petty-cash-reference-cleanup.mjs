import {DatabaseSync} from 'node:sqlite';
import {planPettyCashReferenceCleanup} from '../app/lib/petty-cash-reference-cleanup.mjs';

const args=process.argv.slice(2);
if(args.length<1||args.length>2||args[0].startsWith('--')||(args[1]&&args[1]!=='--dry-run')){
 console.error('Usage: node scripts/plan-petty-cash-reference-cleanup.mjs <local.sqlite> [--dry-run]. Apply is unavailable.');
 process.exitCode=1;
}else{
 let db;
 try{
  db=new DatabaseSync(args[0],{readOnly:true});
  db.exec('BEGIN');
  const all=sql=>{const statement=db.prepare(sql);statement.setReadBigInts(true);return statement.all();};
  const snapshot={accounts:all('SELECT * FROM finance_accounts'),transactions:all('SELECT * FROM finance_transactions'),cancellations:all('SELECT * FROM finance_transaction_cancellations'),counterparties:all('SELECT * FROM finance_counterparties'),triggers:all("SELECT name,sql FROM sqlite_master WHERE type='trigger' ORDER BY name")};
  db.exec('COMMIT');
  const {mode,fingerprint,counts,blockedCancelledCount,applyAvailable}=planPettyCashReferenceCleanup(snapshot);
  console.log(JSON.stringify({mode,fingerprint,counts,blockedCancelledCount,applyAvailable}));
 }catch{
  console.error('Read-only planning failed; no cleanup was attempted.');process.exitCode=1;
 }finally{db?.close();}
}
