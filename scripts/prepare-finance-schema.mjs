import {spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync} from 'node:fs';
const cfg=JSON.parse(readFileSync('wrangler.production.jsonc','utf8'));
if(cfg.name!=='bpa-erp'||cfg.d1_databases[0].database_id!=='450ab97e-c0c1-4ecb-a6c6-be6a857af3cf')throw Error('Wrong production target');
function wr(args){const r=spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js',...args],{encoding:'utf8',windowsHide:true,maxBuffer:12000000});if(r.status!==0)throw Error('Finance schema preparation failed; Worker deployment must stop.');return r.stdout;}
const base=['d1','execute','bpa-erp-db','--remote','--config','wrangler.production.jsonc','--json','--yes'];
const query=sql=>{const result=JSON.parse(wr([...base,'--command',sql]));if(result.some(r=>!r.success))throw Error('Finance schema query failed');return result;};
const columns=query('PRAGMA table_info(finance_transactions)')[0].results;
const summary=()=>query('SELECT COUNT(*) AS rows,SUM(debit) AS debit,SUM(credit) AS credit FROM finance_transactions')[0].results[0];
const before=columns.length?summary():null;
const sql=['0064_finance_official_tehran.sql','0066_finance_invoice_received.sql'].map(file=>readFileSync('drizzle/'+file,'utf8')).join('\n');
const missing=sql.split('\n').filter(line=>!line.startsWith('--')&&line.trim()).filter(line=>{const m=/ADD COLUMN (\w+)/.exec(line);return !m||!columns.some(c=>c.name===m[1]);});
if(!['is_official_invoice','entry_source','invoice_received'].every(name=>columns.some(c=>c.name===name))){
 mkdirSync('output/finance-schema',{recursive:true});wr(['d1','export','bpa-erp-db','--remote','--config','wrangler.production.jsonc','--output','output/finance-schema/backup-'+Date.now()+'.sql']);
 query(missing.join('\n'));
}
const current=query('PRAGMA table_info(finance_transactions)')[0].results;
if(!['entry_source','is_official_invoice','invoice_received'].every(name=>current.some(c=>c.name===name)))throw Error('Finance schema verification failed');
if(before&&JSON.stringify(before)!==JSON.stringify(summary()))throw Error('Financial row count or totals changed; stop release');
console.log('Finance schema 0064/0066 ready. Existing transaction count and debit/credit totals preserved; backup remains private.');
