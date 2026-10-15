import app from "../dist/server/index.js";
import { runDailyBackup, monitorBackup, type BackupBindings } from "../db/backups";
import {runDailyReportDeadlines} from '../db/daily-work-reports';
import {migrationBlocksRequest,migrationFreezeResponse,migrationFrozen} from '../app/lib/migration-freeze.mjs';

export default {
  fetch(request: Request, env: BackupBindings & { ASSETS: Fetcher }, ctx: ExecutionContext) {
    if(migrationBlocksRequest(request,env))return migrationFreezeResponse();
    return app.fetch(request, env, ctx);
  },
  scheduled(controller: ScheduledController, env: BackupBindings, ctx: ExecutionContext) {
    if(migrationFrozen(env)){console.log('MIGRATION_SCHEDULE_SUSPENDED');return;}
    if(controller.cron==='0 21 * * *')ctx.waitUntil(runDailyBackup(env).catch((error) => console.error("DAILY_BACKUP_FAILED", error)));
    if(controller.cron==='31 16 * * *')ctx.waitUntil(runDailyReportDeadlines(env.DB).catch((error)=>console.error('DAILY_REPORT_DEADLINE_FAILED',error)));
    if(controller.cron==='0 * * * *')ctx.waitUntil(monitorBackup(env.DB).catch(()=>console.error('BACKUP_MONITOR_FAILED')));
  },
};
