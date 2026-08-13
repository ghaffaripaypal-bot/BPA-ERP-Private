import app from "../dist/server/index.js";
import { runDailyBackup, type BackupBindings } from "../db/backups";

export default {
  fetch(request: Request, env: BackupBindings & { ASSETS: Fetcher }, ctx: ExecutionContext) {
    return app.fetch(request, env, ctx);
  },
  scheduled(_controller: ScheduledController, env: BackupBindings, ctx: ExecutionContext) {
    ctx.waitUntil(runDailyBackup(env).catch((error) => console.error("DAILY_BACKUP_FAILED", error)));
  },
};
