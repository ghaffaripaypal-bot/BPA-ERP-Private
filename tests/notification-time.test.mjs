import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {notificationTimestamp,formatNotificationDateTime,sortNotificationsNewestFirst} from '../app/lib/notification-time.mjs';
test('SQLite UTC, naive ISO and explicit offsets describe the same instant',()=>{
 const expected=Date.parse('2026-10-20T13:45:00Z');
 for(const value of ['2026-10-20 13:45:00','2026-10-20T13:45:00','2026-10-20T13:45:00Z','2026-10-20T17:15:00+03:30'])assert.equal(notificationTimestamp(value),expected);
 assert.match(formatNotificationDateTime('2026-10-20 13:45:00'),/۱۷:۱۵/);
 assert.equal(formatNotificationDateTime('not-a-date'),'زمان نامشخص');
});
test('invalid calendar timestamps are unknown instead of silently moving into the next month',()=>{
 for(const value of ['',null,undefined,'invalid','2026-02-31 12:00:00','2026-13-01T12:00:00Z'])assert.equal(notificationTimestamp(value),null,String(value));
});
test('newest-first ties use stable descending ids, invalid times last, without mutating input',()=>{
 const input=[{id:'a',createdAt:'2026-10-20 13:45:00'},{id:'invalid',createdAt:''},{id:'z',createdAt:'2026-10-20T17:15:00+03:30'}];
 assert.deepEqual(sortNotificationsNewestFirst(input).map(r=>r.id),['z','a','invalid']);assert.equal(input[0].id,'a');
});
test('notification instants and Persian Tehran hours do not depend on the device timezone',()=>{
 const url=new URL('../app/lib/notification-time.mjs',import.meta.url).href;
 for(const timezone of ['UTC','America/New_York','Asia/Tehran']){
  const result=spawnSync(process.execPath,['--input-type=module','-e',`import {notificationTimestamp,formatNotificationDateTime} from ${JSON.stringify(url)};process.stdout.write(JSON.stringify([notificationTimestamp('2026-10-20 13:45:00'),formatNotificationDateTime('2026-10-20 13:45:00')]));`],{env:{...process.env,TZ:timezone},encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);const [instant,label]=JSON.parse(result.stdout);assert.equal(instant,Date.parse('2026-10-20T13:45:00Z'));assert.match(label,/۱۷:۱۵/);
 }
});
