// One-time activation: source stays frozen, verified backups exist, TLS is valid.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {requireCutoverAcceptance} from './lib/liara-cutover-gates.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration');
if(process.argv.length!==2)throw Error('Activation takes no arbitrary destination');
const read=name=>fs.readFile(path.join(output,name),'utf8').then(JSON.parse);
requireCutoverAcceptance(await read('cutover-acceptance.json'));
const identity=await read('production-source-identity.json'),backup=await read('production-backup-acceptance.json'),local=await read('production-offinstance-acceptance.json'),dns=await read('dns-cutover.json');
if(!identity.sourceIdentityMatched||identity.syntheticUsers!==0||!identity.mainUserIsLimited||!backup.productionPrecutoverBackupAccepted||!local.productionOffInstanceRestoreAccepted||backup.sha256!==local.sha256||!dns.unrelatedDnsUnchanged)throw Error('Verified production identity, independent backups and limited DNS change required');
const frozen=await fetch('https://kavkanabadi.site/api/auth/me',{signal:AbortSignal.timeout(15000)});
if(frozen.status!==503||(await frozen.json()).code!=='MIGRATION_READ_ONLY')throw Error('Old source must stay frozen');
// Native certificate validation is deliberately required; never ignore TLS errors.
const health=await fetch('https://erp.evotecmed.com/healthz',{signal:AbortSignal.timeout(15000)});
if(!health.ok||(await health.json()).environment!=='liara-production')throw Error('Main-domain HTTPS must reach the production host');
const maintenance=await fetch('https://erp.evotecmed.com/api/auth/me',{signal:AbortSignal.timeout(15000)});
if(maintenance.status!==503||(await maintenance.json()).code!=='MIGRATION_MAINTENANCE')throw Error('Destination must still be in maintenance');
const auth=JSON.parse(await fs.readFile(path.join(os.homedir(),'.liara-auth.json'),'utf8')).accounts['bpa-erp-migration'];
const headers={Authorization:'Bearer '+auth.api_token,'Content-Type':'application/json'};
const response=await fetch('https://api.liara.ir/v1/projects/bpa-erp-copy-20261015',{headers,signal:AbortSignal.timeout(20000)});
if(!response.ok)throw Error('Cannot verify destination settings');
const {project}=await response.json(),vars=new Map(project.envs.map(row=>[row.key,row.value]));
if(project.scale!==1||vars.get('BPA_ENVIRONMENT')!=='liara-production'||vars.get('BPA_PRODUCTION_ENABLED')!=='0'||vars.get('BPA_BACKUP_MODE')!=='separate-disk')throw Error('Single-writer production maintenance required');
for(const name of ['IP_PANEL_API_TOKEN','IP_PANEL_SENDER','BPA_BACKUP_ENCRYPTION_KEY'])if(!vars.get(name))throw Error('Missing private production configuration');
vars.set('BPA_PRODUCTION_ENABLED','1');
const update=await fetch('https://api.liara.ir/v1/projects/update-envs',{method:'POST',headers,body:JSON.stringify({project:'bpa-erp-copy-20261015',variables:[...vars].map(([key,value])=>({key,value}))}),signal:AbortSignal.timeout(20000)});
await update.text();if(!update.ok)throw Error('Activation settings rejected');
const restart=await fetch('https://api.liara.ir/v1/projects/bpa-erp-copy-20261015/actions/restart',{method:'POST',headers,signal:AbortSignal.timeout(20000)});
await restart.text();if(!restart.ok)throw Error('Activation restart not confirmed; inspect settings before retrying');
let active=false;
for(let attempt=0;attempt<30;attempt++){
 try{const r=await fetch('https://erp.evotecmed.com/api/auth/me',{signal:AbortSignal.timeout(10000)});if(r.status===401){active=true;break;}}catch{ /* best-effort: failure is intentionally ignored */ }
 await new Promise(resolve=>setTimeout(resolve,2000));
}
if(!active)throw Error('Activation was requested but the public API is not confirmed active');
const artifact=await read('production-artifact.json');
await fs.writeFile(path.join(output,'production-live.json'),JSON.stringify({productionEnabled:true,version:artifact.version,origin:'https://erp.evotecmed.com',sourceStillFrozen:true,rollbackRequiresNewDataSync:true,at:new Date().toISOString()},null,2));
console.log(JSON.stringify({productionEnabled:true,origin:'https://erp.evotecmed.com',version:artifact.version,sourceStillFrozen:true}));
