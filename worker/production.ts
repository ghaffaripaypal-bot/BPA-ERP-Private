import app from "../dist/server/index.js";
import { runDailyBackup, monitorBackup, type BackupBindings } from "../db/backups";
import {runDailyReportDeadlines} from '../db/daily-work-reports';

export default {
  fetch(request: Request, env: BackupBindings & { ASSETS: Fetcher }, ctx: ExecutionContext) {
    return app.fetch(request, env, ctx);
  },
  scheduled(controller: ScheduledController, env: BackupBindings, ctx: ExecutionContext) {
    if(controller.cron==='0 21 * * *')ctx.waitUntil(runDailyBackup(env).catch((error) => console.error("DAILY_BACKUP_FAILED", error)));
    if(controller.cron==='31 16 * * *')ctx.waitUntil(runDailyReportDeadlines(env.DB).catch((error)=>console.error('DAILY_REPORT_DEADLINE_FAILED',error)));
    if(controller.cron==='0 * * * *')ctx.waitUntil(monitorBackup(env.DB).catch(()=>console.error('BACKUP_MONITOR_FAILED')));
  },
};
