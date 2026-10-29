import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {reportTimestamp} from '../app/lib/report-labels.mjs';
import * as time from '../app/lib/report-time.mjs';

test('audit display uses the shared zero-padded Tehran report instant contract',()=>{
 for(const value of ['2026-10-26 20:30:00','2026-10-26T20:30:00Z','2026-10-27T00:00:00+03:30'])
  assert.equal(reportTimestamp(value),'۱۴۰۵/۰۸/۰۵ ۰۰:۰۰:۰۰');
 for(const value of ['2026-02-30 01:02:03','2026-10-26','1405/08/05','not-a-date','2026-10-26T20:30:00'])
  assert.equal(reportTimestamp(value),'زمان نامشخص');
});

test('known SQLite UTC timestamps serialize to explicit ISO without reinterpreting date-only business values',()=>{
 assert.equal(typeof time.reportInstantIso,'function');
 for(const value of ['2026-10-26 20:30:00','2026-10-26T20:30:00Z','2026-10-27T00:00:00+03:30'])
  assert.equal(time.reportInstantIso(value),'2026-10-26T20:30:00.000Z');
 assert.equal(time.reportInstantIso('2026-10-26 20:30:00.125'),'2026-10-26T20:30:00.125Z');
 for(const value of ['2026-02-30 01:02:03','2026-10-26','1405/08/05','2026-10-26T20:30:00',null,Infinity])
  assert.equal(time.reportInstantIso(value),null);
});

test('stored audit display stays identical in UTC, Berlin and Tehran',()=>{
 const href=new URL('../app/lib/report-labels.mjs',import.meta.url).href;
 for(const TZ of ['UTC','Europe/Berlin','Asia/Tehran']){
  const child=spawnSync(process.execPath,['--input-type=module','-e',`import {reportTimestamp} from ${JSON.stringify(href)};console.log(JSON.stringify(reportTimestamp('2026-10-26 20:30:00')));`],{env:{...process.env,TZ},encoding:'utf8',windowsHide:true});
  assert.equal(child.status,0,child.stderr);
  assert.equal(JSON.parse(child.stdout),'۱۴۰۵/۰۸/۰۵ ۰۰:۰۰:۰۰');
 }
});
