import {releaseMigrations} from '../deployment/node-host/release-migrations.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {randomBytes,createHash} from 'node:crypto';
import {FileBucket} from '../deployment/node-host/files.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration');
const snapshot=path.join(output,'snapshot-initial'),context=path.join(output,'copy-context');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
try{await fs.access(context);throw Error('Preserve existing copy artifact; use a new version directory');}catch(e){if(e.code!=='ENOENT')throw e;}
const manifest=JSON.parse(await fs.readFile(path.join(snapshot,'object-manifest.private.json'),'utf8'));
const source=new FileBucket(path.join(snapshot,'objects'));
let count=0,total=0;
for(const item of manifest.objects||manifest){
 const file=await source.get(item.key);if(!file)throw Error('Missing migration object');
 const bytes=Buffer.from(await file.arrayBuffer());
 if(bytes.length!==item.size||sha(bytes)!==item.sha256)throw Error('Migration object hash mismatch');
 // Preserve source timestamps from the read-only export, not local export time.
 if(item.sourceUploaded){const ref=source.ref(item.key),data=JSON.parse(await fs.readFile(ref,'utf8'));data.uploaded=new Date(item.sourceUploaded).toISOString();await fs.writeFile(ref,JSON.stringify(data),{mode:0o600});}
 count++;total+=bytes.length;
}
const dbReport=JSON.parse(await fs.readFile(path.join(snapshot,'database-summary.json'),'utf8'));
if(dbReport.integrity!=='ok'||dbReport.foreignKeyViolations!==0)throw Error('Source database validation required');
await fs.mkdir(context,{recursive:true});
for(const name of ['start.mjs','server.mjs','release-migrations.mjs','http.mjs','avatar.mjs','environment.mjs','sqlite.mjs','files.mjs','barrier.mjs','backup.mjs','scheduler.mjs','cloud-backups.mjs','disk-backups.mjs','drive-backups.mjs','jobs.mjs','push.mjs','push-schema.mjs','package.json','package-lock.json'])await fs.copyFile(path.join(root,'deployment/node-host',name),path.join(context,name));
await fs.mkdir(path.join(context,'release-migrations'),{recursive:true});
for(const migration of releaseMigrations)await fs.copyFile(path.join(root,'drizzle',migration.file),path.join(context,'release-migrations',migration.file));
await fs.cp(path.join(root,'dist/client'),path.join(context,'public'),{recursive:true});
await fs.mkdir(path.join(context,'seed'));
await fs.copyFile(path.join(snapshot,'source.sqlite'),path.join(context,'seed/source.sqlite'));
await fs.cp(path.join(snapshot,'objects'),path.join(context,'seed/objects'),{recursive:true});
const version=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8')).version;
const token=randomBytes(24).toString('base64url'),origin='https://bpa-erp-copy-20261015.liara.run';
await fs.writeFile(path.join(context,'private-config.json'),JSON.stringify({origin,version,gateHash:sha(token),gateSecret:randomBytes(32).toString('hex')}),{mode:0o600});
await fs.writeFile(path.join(output,'copy-access.private.json'),JSON.stringify({origin,token}),{mode:0o600});
const entries=[];
async function visit(directory){for(const item of await fs.readdir(directory,{withFileTypes:true})){const target=path.join(directory,item.name);if(item.isDirectory())await visit(target);else if(item.name==='route.ts')entries.push(target);}}
await visit(path.join(root,'app/api'));entries.sort();
const modules=entries.map((file,index)=>`import * as route${index} from ${JSON.stringify(file)};`);
const mapping=entries.map((file,index)=>`${JSON.stringify('/'+path.relative(path.join(root,'app'),path.dirname(file)).split(path.sep).join('/'))}:route${index}`);
const entry=modules.join('\n')+'\nexport const routes={'+mapping.join(',')+'};\n';
const require=createRequire(import.meta.url),esbuild=require(require.resolve('esbuild',{paths:[path.dirname(require.resolve('wrangler/package.json'))]}));
// Keep the renderer's package-relative Unicode data with the installed Node dependency.
await esbuild.build({stdin:{contents:entry,resolveDir:root,sourcefile:'migration-routes.mjs'},outfile:path.join(context,'routes.mjs'),bundle:true,format:'esm',platform:'node',target:'node22',alias:{'cloudflare:workers':path.join(context,'environment.mjs')},external:[path.join(context,'environment.mjs'),'@react-pdf/renderer'],plugins:[{name:'shared-host-environment',setup(build){build.onResolve({filter:/^cloudflare:workers$/},()=>({path:'./environment.mjs',external:true}));}}],define:{'process.env.NODE_ENV':'"production"'},logLevel:'warning'});
await esbuild.build({stdin:{contents:"import {runDailyBackup,monitorBackup,fullBackupJobs} from './db/backups.ts';import {runDailyReportDeadlines} from './db/daily-work-reports.ts';import {runDailyReportReminders} from './db/daily-report-reminders.ts';import {runPushCycle} from './db/push-job.ts';export const applicationJobs={runDailyBackup,monitorBackup,fullBackupJobs,runDailyReportDeadlines,runDailyReportReminders,runPushCycle};",resolveDir:root,sourcefile:'migration-application-jobs.mjs'},outfile:path.join(context,'application-jobs.mjs'),bundle:true,format:'esm',platform:'node',target:'node22',plugins:[{name:'shared-host-environment',setup(build){build.onResolve({filter:/^cloudflare:workers$/},()=>({path:'./environment.mjs',external:true}));}}],define:{'process.env.NODE_ENV':'"production"'},logLevel:'warning'});
await fs.copyFile(path.join(root,'deployment/node-host/Dockerfile'),path.join(context,'Dockerfile'));
await fs.writeFile(path.join(context,'.dockerignore'),'node_modules\ndata\n*.zip\n');
await fs.writeFile(path.join(output,'copy-package-summary.json'),JSON.stringify({environment:'liara-copy',version,routes:entries.length,objects:count,objectBytes:total,database:dbReport,externalMessages:false,scheduledJobs:false,at:new Date().toISOString()},null,2));
console.log(JSON.stringify({version,routes:entries.length,objects:count,objectBytes:total,copyGate:true,externalMessages:false}));
