import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const wrangler=fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js',import.meta.url));
function query(sql){
  const result=spawnSync(process.execPath,[wrangler,'d1','execute','bpa-erp-db','--remote','--config','wrangler.production.jsonc',`--command=${sql}`,'--json','--yes'],{cwd:root,encoding:'utf8',windowsHide:true});
  if(result.error||result.status!==0)throw Error('QC source schema update failed; Worker deployment stopped.');
  const rows=JSON.parse(result.stdout);
  if(!Array.isArray(rows)||rows.some(row=>row.success!==true))throw Error('QC source schema query failed.');
  return rows[0]?.results||[];
}
try{
  const columns=query('PRAGMA table_info(qc_inspections)');
  if(!columns.some(row=>row.name==='stop_events_json'))query("ALTER TABLE qc_inspections ADD COLUMN stop_events_json TEXT NOT NULL DEFAULT '[]'");
  query(`CREATE TABLE IF NOT EXISTS qc_source_catalog_links(source_key TEXT PRIMARY KEY NOT NULL,catalog_item_id TEXT NOT NULL,linked_by_user_id TEXT NOT NULL,linked_by_name TEXT NOT NULL,linked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  if(!query('PRAGMA table_info(qc_inspections)').some(row=>row.name==='stop_events_json')||!query('PRAGMA table_info(qc_source_catalog_links)').some(row=>row.name==='source_key'))throw Error('QC source schema verification failed.');
  console.log('QC source and stop schema verified.');
}catch(error){console.error(error instanceof Error?error.message:String(error));process.exitCode=1;}
