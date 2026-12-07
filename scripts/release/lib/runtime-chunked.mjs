/* eslint-disable @typescript-eslint/no-require-imports -- these functions are serialized and run inside the live host, where require is the available loader */
import {manifest} from './identity.mjs';

const filesFn=async({version,entries})=>{
 const fs=require('node:fs/promises'),crypto=require('node:crypto');
 const config=JSON.parse(await fs.readFile('/app/private-config.json','utf8'));
 if(config.version!==version||process.env.BPA_ENVIRONMENT!=='liara-production'||process.env.BPA_PRODUCTION_ENABLED!=='1')throw Error('VERSION_ENV');
 const mismatch=[];
 for(const [name,digest] of entries){
  if(name.split('/').some(part=>!part||part==='..')||name.includes('\\')||!/^[a-f0-9]{64}$/.test(digest))throw Error('RUNTIME_ENTRY_INVALID');
  try{const file='/app/'+name,stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex')!==digest)mismatch.push(name);}catch{mismatch.push(name);}
 }
 return {ok:!mismatch.length,count:entries.length,mismatch};
};
const databaseFn=async({version})=>{
 const fs=require('node:fs/promises'),crypto=require('node:crypto'),h=v=>crypto.createHash('sha256').update(v).digest('hex');
 const config=JSON.parse(await fs.readFile('/app/private-config.json','utf8'));
 if(config.version!==version||process.env.BPA_ENVIRONMENT!=='liara-production'||process.env.BPA_PRODUCTION_ENABLED!=='1')throw Error('VERSION_ENV');
 const Database=require('better-sqlite3'),db=new Database('/app/data/runtime/erp.sqlite',{readonly:true,fileMustExist:true});
 try{
  const result=db.transaction(()=>{
   const schema=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
   const migrations=db.prepare('SELECT id FROM host_schema_updates ORDER BY id').all().map(r=>r.id);
   const tables=new Set(schema.filter(r=>r.type==='table').map(r=>r.name)),fingerprints={};
   for(const name of ['inventory_items','inventory_movements','inventory_counts','inventory_count_items','production_plans','production_orders','module_records','packaging_records','cleanroom_material_requests','purchase_requests','purchase_request_items','purchase_receipts','goods_receipts','assembly_flow_executions']){
    if(!tables.has(name))continue;
    // Before the invoice migrations, project the exact default they add to old rows.
    // Once installed, the real column participates in the same fingerprint.
    const invoiceTable=name==='purchase_receipts'||name==='inventory_movements';
    const hasInvoice=invoiceTable&&db.prepare('SELECT 1 FROM pragma_table_xinfo(?) WHERE name=?').get(name,'invoice_no');
    const projection=invoiceTable&&!hasInvoice?"*, '' AS invoice_no":'*';
    const rows=db.prepare('SELECT '+projection+' FROM "'+name+'" ORDER BY rowid').all();
    fingerprints[name]={rows:rows.length,sha256:h(JSON.stringify(rows))};
   }
   return {schemaSha256:h(JSON.stringify(schema)),migrations,fingerprints};
  })();
  return {ok:true,integrity:db.pragma('integrity_check',{simple:true}),foreignKeyViolations:db.pragma('foreign_key_check').length,...result};
 }finally{db.close();}
};
const wrap=(fn,arg)=>'('+fn.toString()+')('+JSON.stringify(arg)+').then(r=>console.log("BPA_RELEASE_RESULT "+JSON.stringify(r))).catch(()=>{console.log("BPA_RELEASE_RESULT "+JSON.stringify({ok:false}));process.exitCode=1;});';
export const runtimeScripts={filesFn,databaseFn,wrap};
export async function runtimeChunked(remote,expectedVersion,stage,{size=16}={}){
 const all=await manifest(stage);
 const entries=Object.entries(all).filter(([name])=>!name.startsWith('public/')&&!name.startsWith('.'));
 const mismatch=[];
 for(let index=0;index<entries.length;index+=size){
  const chunk=entries.slice(index,index+size);
  const r=await remote(wrap(filesFn,{version:expectedVersion,entries:chunk}));
  if(r.ok!==true&&!Array.isArray(r.mismatch))throw Error('RUNTIME_BASELINE_UNVERIFIED');
  if(r.count!==chunk.length)throw Error('RUNTIME_BASELINE_UNVERIFIED');
  mismatch.push(...r.mismatch);
 }
 const d=await remote(wrap(databaseFn,{version:expectedVersion}));
 const proof={at:new Date().toISOString(),verified:mismatch.length===0&&d.ok===true&&d.integrity==='ok'&&d.foreignKeyViolations===0,version:expectedVersion,checkedRuntimeFiles:entries.length,mismatch,integrity:d.integrity,foreignKeyViolations:d.foreignKeyViolations,schemaSha256:d.schemaSha256,migrations:d.migrations,fingerprints:d.fingerprints};
 if(!proof.verified)throw Error('RUNTIME_BASELINE_UNVERIFIED');
 return proof;
}
