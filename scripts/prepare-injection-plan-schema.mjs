import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const wrangler=fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js',import.meta.url));
const config=fileURLToPath(new URL('../wrangler.production.jsonc',import.meta.url));
const applying=process.argv.includes('--apply');
const execute=sql=>{
 const result=spawnSync(process.execPath,[wrangler,'d1','execute','bpa-erp-db','--remote','--config',config,'--command',sql,'--json'],{encoding:'utf8',windowsHide:true,timeout:120000});
 if(result.status!==0)throw Error('D1 schema preparation did not complete. Inspect the saved deployment log; rerun this script to recheck columns safely.');
 return JSON.parse(result.stdout);
};
const fields={replacement_target_count:"INTEGER NOT NULL DEFAULT 0",replacement_material_name:"TEXT NOT NULL DEFAULT ''",batch_id:"TEXT NOT NULL DEFAULT ''",batch_row_no:'INTEGER NOT NULL DEFAULT 0',estimated_minutes:'REAL NOT NULL DEFAULT 0',available_minutes:'REAL NOT NULL DEFAULT 0'};
const snapshot=()=>execute("SELECT COUNT(*) AS rows,SUM(target_count) AS targets,MAX(created_at) AS lastCreatedAt FROM injection_weekly_plans")[0].results[0];
const before=snapshot(),columns=new Set(execute('PRAGMA table_info(injection_weekly_plans)')[0].results.map(r=>r.name));
const missing=Object.keys(fields).filter(name=>!columns.has(name));
console.log(JSON.stringify({mode:applying?'apply':'check',before,missingColumns:missing}));
if(applying){
 for(const name of missing)execute(`ALTER TABLE injection_weekly_plans ADD COLUMN ${name} ${fields[name]}`);
 execute('CREATE INDEX IF NOT EXISTS idx_injection_plans_batch ON injection_weekly_plans(batch_id,batch_row_no)');
 const after=snapshot();if(JSON.stringify(after)!==JSON.stringify(before))throw Error('Operational plan snapshot changed; inspect concurrent activity before continuing deployment.');
 console.log(JSON.stringify({ok:true,after,historicalProgramsUnchanged:true}));
}
