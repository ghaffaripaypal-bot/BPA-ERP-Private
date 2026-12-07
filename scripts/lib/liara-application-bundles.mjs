import fs from 'node:fs/promises';import path from 'node:path';import {createRequire} from 'node:module';
// Canonical existing generator, shared by preparation and independent off-stage verification.
export async function buildLiaraApplicationBundles({root,stage}){
const require=createRequire(import.meta.url),esbuild=require(require.resolve('esbuild',{paths:[path.dirname(require.resolve('wrangler/package.json'))]}));
const entries=[];async function visit(folder){for(const entry of await fs.readdir(folder,{withFileTypes:true})){const file=path.join(folder,entry.name);if(entry.isDirectory())await visit(file);else if(entry.name==='route.ts')entries.push(file);}}await visit(path.join(root,'app/api'));entries.sort();
const shared={bundle:true,format:'esm',platform:'node',target:'node22',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'shared-host-env',setup(build){build.onResolve({filter:/^cloudflare:workers$/},()=>({path:'./environment.mjs',external:true}));}}],logLevel:'warning'};
const imports=entries.map((file,i)=>`import * as r${i} from ${JSON.stringify(file)};`).join('\n'),mapping=entries.map((file,i)=>`${JSON.stringify('/'+path.relative(path.join(root,'app'),path.dirname(file)).split(path.sep).join('/'))}:r${i}`).join(',');
// Node installs the renderer with the Unicode files that fontkit resolves relative to its package.
// The bundled CommonJS workbook writer still loads Node's built-in stream module.
const banner={js:"import {createRequire as createHostRequire} from 'node:module'; const require = createHostRequire(import.meta.url);"};
await esbuild.build({...shared,banner,external:['@react-pdf/renderer'],stdin:{contents:imports+'\nexport const routes={'+mapping+'};',resolveDir:root,sourcefile:'liara-release-routes.mjs'},outfile:path.join(stage,'routes.mjs')});
const jobs=`
import {runDailyBackup,monitorBackup,fullBackupJobs} from './db/backups.ts';
import {runDailyReportDeadlines} from './db/daily-work-reports.ts';
import {runDailyReportReminders} from './db/daily-report-reminders.ts';
import {runPurchaseReviewReminders} from './db/purchase-review-reminders.ts';
import {runPushCycle} from './db/push-job.ts';
import {runNativePushCycle} from './db/android-push.ts';
import {runTaskEscalations} from './db/task-escalations.ts';
import {drainGoodsApprovalSms} from './db/goods-approval-sms.mjs';
import {drainLeaveRequestSms} from './db/leave-request-sms.mjs';
import {sendWebserviceSmsWithReceipt} from './db/sms.ts';
export const applicationJobs={
 runDailyBackup,monitorBackup,fullBackupJobs,runDailyReportDeadlines,runDailyReportReminders,
 runPurchaseReviewReminders,runPushCycle,runNativePushCycle,runTaskEscalations,
 runGoodsApprovalSms:db=>drainGoodsApprovalSms(db,sendWebserviceSmsWithReceipt),
 runLeaveRequestSms:db=>drainLeaveRequestSms(db,sendWebserviceSmsWithReceipt),
};`;
await esbuild.build({...shared,stdin:{contents:jobs,resolveDir:root,sourcefile:'liara-release-jobs.mjs'},outfile:path.join(stage,'application-jobs.mjs')});
return {routes:entries.length};
}
