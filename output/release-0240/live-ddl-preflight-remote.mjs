/** PREPARED ONLY: root executes via its authenticated readonly remote wrapper after finalize.
 * Uses the existing proven host better-sqlite3 installation; no installation or migration. Reads actual host environment, private-config version, pinned runtime files and actual DB.
 * The supplied path list and expected digest come from candidate-pinned; no business rows are queried. This module performs no network calls and no business-row queries.
 */
import {createRequire} from 'node:module';
const require=createRequire('/app/package.json'),Database=require('better-sqlite3');
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
export const hash=value=>createHash('sha256').update(typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value)).digest('hex');
const normalize=s=>String(s||'').replace(/\bIF\s+NOT\s+EXISTS\s+/gi,'').replace(/\s+/g,' ').replace(/\s*([(),])\s*/g,'$1').trim().replace(/;$/,'').toLowerCase();
export function collectReadOnlyPreflight({contractBytes,runId,candidateIntent,runtimeSha256,candidatePinnedSha256,candidatePreservationSha256,finalizedAt,preservedBaselineSchemaSha256,runtimePaths,acceptanceNonce}){
 const contract=JSON.parse(Buffer.from(contractBytes).toString('utf8'));
 if(process.env.BPA_ENVIRONMENT!=='liara-production'||process.env.BPA_PRODUCTION_ENABLED!=='1')throw Error('ACTUAL_ENABLED_PRODUCTION_HOST_REQUIRED');
 const config=JSON.parse(fs.readFileSync('/app/private-config.json','utf8'));if(config.version!=='0.24.0')throw Error('ACTUAL_HOST_VERSION_MISMATCH');
 if(!Array.isArray(runtimePaths)||!runtimePaths.length||new Set(runtimePaths).size!==runtimePaths.length)throw Error('PINNED_RUNTIME_PATHS_REQUIRED');
 const pairs=runtimePaths.slice().sort().map(name=>{if(typeof name!=='string'||path.isAbsolute(name)||name.split(/[\\/]/).includes('..'))throw Error('INVALID_RUNTIME_PATH');const target=path.resolve('/app',name);if(!target.startsWith('/app/'))throw Error('RUNTIME_PATH_OUTSIDE_APP');return[name,hash(fs.readFileSync(target))];});
 const actualRuntimeSha256=hash(pairs);if(actualRuntimeSha256!==runtimeSha256)throw Error('ACTUAL_RUNTIME_DIGEST_MISMATCH');
 const observation={actualHost:true,enabled:1,version:config.version,runtimeSha256:actualRuntimeSha256,observedAt:new Date().toISOString()};
 const db=new Database('/app/data/runtime/erp.sqlite',{readonly:true,fileMustExist:true});try{db.pragma('query_only=ON');const queryOnly=db.pragma('query_only',{simple:true})===1;if(!queryOnly)throw Error('QUERY_ONLY_REQUIRED');
 return db.transaction(()=>{const objects=db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),schemaSha256=hash(objects),paths={};
 for(const path of contract.allowedPaths){const rule=contract.paths[path]||{objects:[],columns:{}},problems=[],selected=[],columns={};for(const o of rule.objects){const actual=objects.find(x=>x.name===o.name&&x.type===o.type);if(!actual?.sql||o.type==='index'&&normalize(actual.sql)!==normalize(o.sql))problems.push('object:'+o.name);if(actual)selected.push(actual);}
 for(const[table,expected]of Object.entries(rule.columns)){if(!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table))throw Error('INVALID_CONTRACT_TABLE');columns[table]=db.prepare('PRAGMA table_info('+table+')').all();for(const col of expected){const actual=columns[table].find(x=>x.name===col.name);if(!actual||['type','notnull','dflt_value','pk'].some(k=>String(actual[k]).toUpperCase()!==String(col[k]).toUpperCase()))problems.push('column:'+table+'.'+col.name);}}
 paths[path]={allowed:problems.length===0,problems,evidence:{objects:selected,columns}};}
 if(schemaSha256!==preservedBaselineSchemaSha256)throw Error('PRESERVED_SCHEMA_IDENTITY_MISMATCH');const checkedAt=new Date().toISOString();return{schemaVersion:1,acceptanceNonce,version:'0.24.0',runId,candidateIntent,runtimeSha256,candidatePinnedSha256,candidatePreservationSha256,contractSha256:hash(contractBytes),finalized:true,finalizedAt,checkedAt,expiresAt:new Date(Date.now()+600000).toISOString(),readonly:true,queryOnly,actualHost:true,enabled:observation.enabled,observedAt:observation.observedAt,observedVersion:observation.version,observedRuntimeSha256:observation.runtimeSha256,schemaSha256,preservedBaselineSchemaSha256,paths};})();
 }finally{db.close();}
}
