import fs from 'node:fs/promises';import path from 'node:path';import {createRequire} from 'node:module';
// Canonical existing generator, shared by preparation and independent off-stage verification.
export async function buildLiaraApplicationBundles({root,stage}){
const require=createRequire(import.meta.url),esbuild=require(require.resolve('esbuild',{paths:[path.dirname(require.resolve('wrangler/package.json'))]}));
const entries=[];async function visit(folder){for(const entry of await fs.readdir(folder,{withFileTypes:true})){const file=path.join(folder,entry.name);if(entry.isDirectory())await visit(file);else if(entry.name==='route.ts')entries.push(file);}}await visit(path.join(root,'app/api'));entries.sort();
const shared={bundle:true,format:'esm',platform:'node',target:'node22',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'shared-host-env',setup(build){build.onResolve({filter:/^cloudflare:workers$/},()=>({path:'./environment.mjs',external:true}));}}],logLevel:'warning'};
const imports=entries.map((file,i)=>`import * as r${i} from ${JSON.stringify(file)};`).join('\n'),mapping=entries.map((file,i)=>`${JSON.stringify('/'+path.relative(path.join(root,'app'),path.dirname(file)).split(path.sep).join('/'))}:r${i}`).join(',');
await esbuild.build({...shared,stdin:{contents:imports+'\nexport const routes={'+mapping+'};',resolveDir:root,sourcefile:'liara-release-routes.mjs'},outfile:path.join(stage,'routes.mjs')});
await esbuild.build({...shared,stdin:{contents:"import {runDailyBackup,monitorBackup,fullBackupJobs} from './db/backups.ts';import {runDailyReportDeadlines} from './db/daily-work-reports.ts';import {runDailyReportReminders} from './db/daily-report-reminders.ts';import {runPurchaseReviewReminders} from './db/purchase-review-reminders.ts';import {runPushCycle} from './db/push-job.ts';export const applicationJobs={runDailyBackup,monitorBackup,fullBackupJobs,runDailyReportDeadlines,runDailyReportReminders,runPurchaseReviewReminders,runPushCycle};",resolveDir:root,sourcefile:'liara-release-jobs.mjs'},outfile:path.join(stage,'application-jobs.mjs')});
return {routes:entries.length};
}
