// Deploy the separate rc environment only. Never migrates or resets a database.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
const root=path.resolve(import.meta.dirname,'..');
const config=JSON.parse(fs.readFileSync(path.join(root,'wrangler.staging.jsonc'),'utf8'));
const expected=process.argv[2];
const git=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true});
const sha=git.stdout.trim();
if(!expected||git.status!==0||sha!==expected)throw Error('Pass the full verified source commit as the only argument.');
if(config.name!=='bpa-erp-staging'||config.account_id!=='9fca0545a974ba0713c190e76d8f06b0'
 ||config.main!=='./worker/staging.ts'||config.d1_databases.length!==1
 ||config.d1_databases[0].database_id!=='cae82fb4-80fd-4b7b-9f5c-3c7eb3338ac1'
 ||config.d1_databases[0].database_name!=='bpa-erp-staging-db'||config.r2_buckets.length!==1
 ||config.r2_buckets[0].bucket_name!=='bpa-erp-staging-files'||config.routes?.length||config.triggers
 ||Object.keys(config.vars).join(',')!=='BPA_ENVIRONMENT'||config.vars.BPA_ENVIRONMENT!=='staging'
 ||config.keep_vars!==false)throw Error('Staging isolation check failed.');
const version=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version;
if(!version.includes('-rc.'))throw Error('Only a release candidate belongs in this staging setup.');
const hash=createHash('sha256');
function files(directory){return fs.readdirSync(directory,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name)).flatMap(e=>e.isDirectory()?files(path.join(directory,e.name)):[path.join(directory,e.name)]);}
for(const file of [...files(path.join(root,'dist/client')),...files(path.join(root,'dist/server'))])hash.update(path.relative(root,file).replaceAll('\\','/')).update(fs.readFileSync(file));
const artifactSha256=hash.digest('hex');
const output=path.join(root,'output/staging');fs.mkdirSync(output,{recursive:true});
const result=spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','deploy','--config','wrangler.staging.jsonc'],{cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:10*1024*1024});
fs.writeFileSync(path.join(output,'deployment.log'),result.stdout+result.stderr);
process.stdout.write(result.stdout);process.stderr.write(result.stderr);
if(result.status!==0)throw Error('Staging deployment failed; see ignored output/staging/deployment.log.');
const workerVersionId=result.stdout.match(/Current Version ID:\s*([0-9a-f-]+)/i)?.[1];
const url=result.stdout.match(/https:\/\/bpa-erp-staging\.[a-z0-9-]+\.workers\.dev/)?.[0];
if(!workerVersionId||!url)throw Error('Upload returned without a parseable release identity; inspect before retrying.');
fs.writeFileSync(path.join(output,'deployment.json'),JSON.stringify({environment:'staging',version,sourceCommit:sha,artifactSha256,workerVersionId,url,deployedAt:new Date().toISOString(),databaseId:config.d1_databases[0].database_id},null,2));
