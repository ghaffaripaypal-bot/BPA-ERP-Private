import {spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync} from 'node:fs';
import {payrollSchemaSql} from './payroll-schema.mjs';
const cfg=JSON.parse(readFileSync('wrangler.production.jsonc','utf8'));
if(cfg.name!=='bpa-erp'||cfg.d1_databases[0].database_id!=='450ab97e-c0c1-4ecb-a6c6-be6a857af3cf')throw Error('Wrong production target');
function wr(args){const r=spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js',...args],{encoding:'utf8',windowsHide:true,maxBuffer:12000000});if(r.status!==0)throw Error('Payroll schema preparation failed; check Wrangler authentication/network. Worker deployment must stop.');return r.stdout;}
const base=['d1','execute','bpa-erp-db','--remote','--config','wrangler.production.jsonc','--json','--yes'];
const query=sql=>JSON.parse(wr([...base,'--command',sql]));
const columns=query('PRAGMA table_info(personnel_leaves)')[0].results;
if(!columns.some(c=>c.name==='covered_dates'))throw Error('Payroll prerequisite missing');
const tables=query("SELECT name FROM sqlite_master WHERE name='personnel_leave_openings'")[0].results;
if(!columns.some(c=>c.name==='leave_category')||!tables.length){
 mkdirSync('output/payroll-schema',{recursive:true});
 wr(['d1','export','bpa-erp-db','--remote','--config','wrangler.production.jsonc','--output','output/payroll-schema/backup-'+Date.now()+'.sql']);
 query(payrollSchemaSql(columns));
}
const verified=query("SELECT name FROM pragma_table_info('personnel_leaves') WHERE name='leave_category'; SELECT name FROM sqlite_master WHERE name='personnel_leave_openings';");
if(verified.some(r=>!r.success||r.results.length!==1))throw Error('Payroll schema verification failed');
console.log('Payroll schema 0057 ready; existing leave entries preserved.');
