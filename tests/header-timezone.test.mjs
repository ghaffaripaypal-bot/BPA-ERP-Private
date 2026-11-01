import {readAppPageSource} from './helpers/app-page-source.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import ts from 'typescript';

const source=readAppPageSource();
const start=source.indexOf('  const today = useMemo(() => {',source.indexOf('const [clock, setClock]'));
const end=source.indexOf('  const [sessionExpired',start);
assert.ok(start>0&&end>start,'Read the actual production header formatters');
const javascript=ts.transpileModule(source.slice(start,end)+'\n({today,currentTime})',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
function header(timezone,instant){
 const child=spawnSync(process.execPath,['--input-type=module','-e',`import vm from 'node:vm';console.log(JSON.stringify(vm.runInNewContext(${JSON.stringify(javascript)},{clock:new Date(${JSON.stringify(instant)}),Intl,useMemo:fn=>fn()})));`],{env:{...process.env,TZ:timezone},encoding:'utf8',windowsHide:true});
 assert.equal(child.status,0,child.stderr);return JSON.parse(child.stdout);
}
for(const [instant,day,time] of [
 ['2026-10-26T20:29:59Z','دوشنبه ۴ آبان ۱۴۰۵','۲۳:۵۹:۵۹'],
 ['2026-10-26T20:30:00Z','سه‌شنبه ۵ آبان ۱۴۰۵','۰۰:۰۰:۰۰'],
 ['2026-10-26T20:35:07Z','سه‌شنبه ۵ آبان ۱۴۰۵','۰۰:۰۵:۰۷'],
])test('production header is Tehran day/time across device zones at '+instant,()=>{
 for(const zone of ['UTC','Europe/Berlin','Asia/Tehran'])assert.deepEqual(header(zone,instant),{today:day,currentTime:time},zone);
});

test('header retains Persian calendar and weekday labels instead of rewriting business dates',()=>{
 const result=header('America/New_York','2026-10-26T08:00:00Z');
 assert.deepEqual(result,{today:'دوشنبه ۴ آبان ۱۴۰۵',currentTime:'۱۱:۳۰:۰۰'});
});
