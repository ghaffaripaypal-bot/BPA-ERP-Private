import {randomUUID} from 'node:crypto';
import {SqliteBinding} from './sqlite.mjs';
// A single independent host owns these jobs; leases survive container restarts.
export class DurableScheduler {
 constructor(file,handlers,{logger=console}={}){
  this.db=new SqliteBinding(file);this.handlers=handlers;this.logger=logger;this.active=null;
  this.db.database.exec(`CREATE TABLE IF NOT EXISTS host_jobs (
   id TEXT PRIMARY KEY,kind TEXT NOT NULL,status TEXT NOT NULL,owner TEXT NOT NULL,
   attempts INTEGER NOT NULL,lease_until INTEGER NOT NULL,retry_at INTEGER NOT NULL,
   started_at INTEGER NOT NULL,finished_at INTEGER,error_code TEXT NOT NULL DEFAULT '')`);
 }
 due(now){
  const date=new Date(now),day=date.toISOString().slice(0,10),hour=date.toISOString().slice(0,13);
  const minute=date.getUTCHours()*60+date.getUTCMinutes(),jobs=[{id:'monitor:'+hour,kind:'monitor'}];
  if(minute>=14*60+30&&minute<16*60+30)jobs.push({id:'report-reminder:'+day,kind:'report-reminder'});
  if(minute>=16*60+31)jobs.unshift({id:'report-deadline:'+day,kind:'report-deadline'});
  if(this.handlers?.['purchase-review-reminder'])jobs.push({id:'purchase-review-reminder:'+hour,kind:'purchase-review-reminder'});
  // Task reminders/escalations: hourly, only during Tehran working hours (07:00–20:30 = 03:30–17:00 UTC).
  if(this.handlers?.['task-escalation']&&minute>=3*60+30&&minute<17*60)jobs.push({id:'task-escalation:'+hour,kind:'task-escalation'});
  if(this.handlers?.['goods-approval-sms'])jobs.push({id:'goods-approval-sms:'+Math.floor(now/60000),kind:'goods-approval-sms'});
  if(this.handlers?.['leave-request-sms'])jobs.push({id:'leave-request-sms:'+Math.floor(now/60000),kind:'leave-request-sms'});
  if(this.handlers?.push)jobs.push({id:'push:'+Math.floor(now/60000),kind:'push'});
  if(this.handlers?.['android-push'])jobs.push({id:'android-push:'+Math.floor(now/60000),kind:'android-push'});
  if(minute>=21*60)jobs.push({id:'daily-backup:'+day,kind:'daily-backup'});
  return jobs;
 }
 async tick(now=Date.now()){
  if(this.active)return this.active;
  this.active=this.run(now).finally(()=>{this.active=null;});return this.active;
 }
 async run(now){
  for(const job of this.due(now)){
   const owner=randomUUID(),db=this.db.database;
   const acquired=db.transaction(()=>{
    const row=db.prepare('SELECT * FROM host_jobs WHERE id=?').get(job.id);
    if(row&&(row.status==='done'||row.lease_until>now||row.retry_at>now||row.attempts>=3))return false;
    db.prepare(`INSERT INTO host_jobs(id,kind,status,owner,attempts,lease_until,retry_at,started_at)
     VALUES(?,?,'running',?,1,?,0,?) ON CONFLICT(id) DO UPDATE SET status='running',owner=excluded.owner,
     attempts=host_jobs.attempts+1,lease_until=excluded.lease_until,retry_at=0,started_at=excluded.started_at,error_code=''`)
     .run(job.id,job.kind,owner,now+20*60*1000,now);return true;
   }).immediate();
   if(!acquired)continue;
   try{
    const handler=this.handlers[job.kind];if(!handler)throw Error('JOB_HANDLER_MISSING');await handler();
    db.prepare("UPDATE host_jobs SET status='done',finished_at=?,lease_until=0 WHERE id=? AND owner=?").run(Date.now(),job.id,owner);
    this.logger.info('HOST_JOB_COMPLETED',{kind:job.kind});
   }catch(error){
    // Persist only a bounded machine code; errors can contain private values.
    const code=/^[A-Z_0-9-]{1,80}$/.test(error.code||'')?error.code:'JOB_EXECUTION_FAILED';
    db.prepare("UPDATE host_jobs SET status='failed',finished_at=?,lease_until=0,retry_at=?,error_code=? WHERE id=? AND owner=?").run(Date.now(),now+5*60*1000,code,job.id,owner);
    this.logger.error('HOST_JOB_FAILED',{kind:job.kind,code});
   }
  }
 }
 start(){if(this.timer)throw Error('Scheduler already started');this.timer=setInterval(()=>void this.tick().catch(()=>this.logger.error('HOST_SCHEDULER_FAILED')),30000);this.timer.unref();void this.tick();}
 async close(){clearInterval(this.timer);if(this.active)await this.active;this.db.close();}
}
