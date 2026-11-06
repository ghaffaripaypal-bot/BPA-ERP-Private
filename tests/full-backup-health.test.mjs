import test from 'node:test';
import assert from 'node:assert/strict';
import {fullBackupHealth,verifyBackupReceipts} from '../app/lib/full-backup-health.mjs';
const at='2026-10-26T21:00:00.000Z';
const ok={id:'run1',status:'succeeded',startedAt:at,finishedAt:at,primaryVerified:1,replicaRequired:1,driveVerified:1,bytes:100,tableCount:144,recordCount:30666,objectCount:24};
test('canonical full success expires strictly after 26 hours and ignores partial JSON',()=>{
 assert.equal(fullBackupHealth([{action:'auto_export',createdAt:at}],new Date(at)).status,'unknown');
 assert.equal(fullBackupHealth([ok],new Date('2026-10-27T23:00:00Z')).status,'healthy');
 assert.equal(fullBackupHealth([ok],new Date('2026-10-27T23:00:00.001Z')).status,'overdue');
 assert.equal(fullBackupHealth([{...ok,driveVerified:0}],new Date(at)).status,'unknown');
});
test('latest failure dominates verified success, unresolved restart remains pending or overdue',()=>{
 const failed={id:'run2',status:'failed',startedAt:'2026-10-26T22:00:00Z',finishedAt:'2026-10-26T22:01:00Z'};
 assert.equal(fullBackupHealth([ok,failed],new Date('2026-10-26T23:00:00Z')).status,'failed');
 assert.equal(fullBackupHealth([ok,failed,{id:'retry',status:'running',startedAt:'2026-10-26T23:00:00Z'}],new Date('2026-10-26T23:01:00Z')).status,'failed');
 assert.equal(fullBackupHealth([ok,{...failed,status:'running',finishedAt:''}],new Date('2026-10-26T23:00:00Z')).status,'pending');
 assert.equal(fullBackupHealth([ok,{...failed,status:'running',finishedAt:''}],new Date('2026-10-28T00:00:00Z')).status,'overdue');
 assert.equal(fullBackupHealth([{...failed,status:'running',finishedAt:''}],new Date('2026-10-28T01:00:00Z')).status,'overdue');
 assert.equal(fullBackupHealth([ok],new Date(at)).lastSuccessSize,100);
});
test('both upload and download must match independently packed local digest and bytes',()=>{
 const packed={sha256:'a'.repeat(64),bytes:100};
 assert.equal(verifyBackupReceipts(packed,packed,packed),true);
 for(const bad of [{...packed,bytes:99},{...packed,sha256:'b'.repeat(64)},{}]){
  assert.throws(()=>verifyBackupReceipts(packed,bad,packed),/RECEIPT_MISMATCH/);
  assert.throws(()=>verifyBackupReceipts(packed,packed,bad),/RECEIPT_MISMATCH/);
 }
});

test('verified primary remains healthy with a visible optional Drive failure, never masks missing primary verification',()=>{
 const row={...ok,replicaRequired:0,driveVerified:0,driveStatus:'failed',errorCode:'FULL_BACKUP_DRIVE_UPLOAD_FAILED'};
 const health=fullBackupHealth([row],new Date(at));
 assert.equal(health.status,'healthy');assert.equal(health.googleDriveRequired,false);
 assert.equal(health.googleDriveStatus,'failed');assert.match(health.googleDriveWarning,/Google Drive/);
 assert.equal(health.lastSuccess,at);assert.equal(health.lastFailure,'');
 assert.notEqual(fullBackupHealth([{...row,primaryVerified:0}],new Date(at)).status,'healthy');
 assert.equal(fullBackupHealth([{...row,status:'failed',errorCode:'FULL_BACKUP_PRIMARY_VERIFY_FAILED'}],new Date(at)).status,'failed');
 assert.equal(fullBackupHealth([{...row,driveStatus:'verified',driveVerified:1,errorCode:''}],new Date(at)).googleDriveWarning,'');
 assert.equal(fullBackupHealth([{...row,driveStatus:'not_configured',errorCode:''}],new Date(at)).googleDriveStatus,'not_configured');
 const retention=fullBackupHealth([{...row,driveStatus:'verified',driveVerified:1,errorCode:'FULL_BACKUP_DRIVE_RETENTION_FAILED'}],new Date(at));
 assert.equal(retention.status,'healthy');assert.equal(retention.googleDriveVerified,true);assert.match(retention.googleDriveWarning,/نگهداری/);
});
