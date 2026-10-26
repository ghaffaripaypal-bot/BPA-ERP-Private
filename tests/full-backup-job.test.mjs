// Regression for the previously missing pre-local-key failure receipt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {FileBucket} from '../deployment/node-host/files.mjs';
import {OperationBarrier} from '../deployment/node-host/barrier.mjs';
import {SeparateDiskBackupStore} from '../deployment/node-host/disk-backups.mjs';
import {productionJobHandlers} from '../deployment/node-host/jobs.mjs';
import * as tracking from '../deployment/node-host/full-backup-runs.mjs';
test('actual daily job catches pre-local-key failure into canonical run plus immediate manager notification',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-full-job-')),db=new SqliteBinding(path.join(root,'source.sqlite'));
 t.after(async()=>{db.close();await fs.rm(root,{recursive:true,force:true});});
 await db.exec(await fs.readFile(new URL('../deployment/node-host/release-migrations/0099_full_backup_runs.sql',import.meta.url),'utf8'));
 await db.exec("CREATE TABLE factory_users(id TEXT PRIMARY KEY,is_active INTEGER);INSERT INTO factory_users VALUES('usr-milad-zamani',1);CREATE TABLE user_notifications(id TEXT PRIMARY KEY,dedupe_key TEXT UNIQUE,user_id TEXT,title TEXT,detail TEXT,target_view TEXT)");
 const bucket=new FileBucket(path.join(root,'objects'));await bucket.init();
 const handlers=productionJobHandlers({db,bucket,barrier:new OperationBarrier(),data:root,store:new SeparateDiskBackupStore(path.join(root,'disk')),replica:null,encryptionKey:randomBytes(32).toString('base64'),applicationJobs:{fullBackupJobs:tracking,runDailyBackup:async()=>{throw Error('synthetic local export failure');}},logger:{info(){},error(){}}});
 await assert.rejects(handlers['daily-backup'](),/synthetic local export failure/);
 const rows=(await db.prepare('SELECT status,error_code FROM full_backup_runs').all()).results;
 assert.equal(rows.length,1,'start must be durable before local export');assert.equal(rows[0].status,'failed');assert.equal(rows[0].error_code,'FULL_BACKUP_LOCAL_EXPORT_FAILED');
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM user_notifications').first()).n,1);
});
