import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {env} from './environment.mjs';
import {SqliteBinding} from './sqlite.mjs';
import {FileBucket} from './files.mjs';
import {createHost} from './http.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
const environment=process.env.BPA_ENVIRONMENT;
// Production activation requires separate backup, scheduler and SMS acceptance.
if(environment!=='liara-copy')throw Error('Only protected copy deployment is enabled at this stage');
const config=JSON.parse(await fs.readFile(path.join(root,'private-config.json'),'utf8'));
const data=path.resolve(process.env.BPA_DATA_DIR||path.join(root,'data'));
await fs.mkdir(data,{recursive:true});
const runtime=path.join(data,'runtime'),database=path.join(runtime,'erp.sqlite');
try{await fs.access(path.join(runtime,'initialized'));}catch(e){
 if(e.code!=='ENOENT')throw e;
 try{await fs.access(runtime);throw Error('Incomplete persistent runtime; preserve it for recovery');}catch(error){if(error.code!=='ENOENT')throw error;}
 const stage=path.join(data,'.initial-'+randomUUID());await fs.mkdir(stage);
 await fs.copyFile(path.join(root,'seed/source.sqlite'),path.join(stage,'erp.sqlite'),1);
 await fs.cp(path.join(root,'seed/objects'),path.join(stage,'objects'),{recursive:true,errorOnExist:true,force:false});
 const initial=new SqliteBinding(path.join(stage,'erp.sqlite'));
 try{await initial.prepare('DELETE FROM app_sessions').run();}finally{initial.close();}
 await fs.writeFile(path.join(stage,'initialized'),environment+'\n',{mode:0o600});
 await fs.rename(stage,runtime);
}
const DB=new SqliteBinding(database),BPA_FILES=new FileBucket(path.join(runtime,'objects'));await BPA_FILES.init();
Object.assign(env,{DB,BPA_FILES,BPA_ENVIRONMENT:environment});
// No external messages, relay calls or scheduled jobs from a real-data copy.
globalThis.fetch=async()=>{throw Error('COPY_EXTERNAL_NETWORK_DISABLED');};
const {routes}=await import('./routes.mjs');
const server=createHost({routes,publicDirectory:path.join(root,'public'),origin:process.env.PUBLIC_ORIGIN||config.origin,environment,gateHash:config.gateHash,gateSecret:config.gateSecret});
server.listen(Number(process.env.PORT||3000),'0.0.0.0',()=>console.log(JSON.stringify({event:'HOST_READY',environment,version:config.version})));
let closing=false;
const close=()=>{if(closing)return;closing=true;server.close(()=>{DB.close();process.exit(0);});setTimeout(()=>process.exit(1),15000).unref();};
process.on('SIGTERM',close);process.on('SIGINT',close);
