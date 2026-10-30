import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import ts from 'typescript';
const source=readFileSync(new URL('../app/sections/DailyWorkReports.tsx',import.meta.url),'utf8');
const start=source.indexOf('const time='),end=source.indexOf('\nconst fileHref=',start);
assert.ok(start>=0&&end>start,'real daily history display adapter');
const code=ts.transpileModule(source.slice(start,end)+'\nglobalThis.formatHistoryTime=time;', {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const helper=new URL('../app/lib/report-time.mjs',import.meta.url).href;
// Catches treating persisted UTC SQLite as device-local time, including when
// normal history keeps its raw API payload while exposing full AC03 precision.
for(const TZ of ['UTC','Europe/Berlin','Asia/Tehran'])test('daily history renders the full padded submitted instant without inventing business-date times in '+TZ,()=>{
 const values=['2026-10-29 09:00:07','2026-10-29T09:00:07Z','2026-10-29T12:30:07+03:30','','2026-10-29','2026-10-29T09:00:07','2026-02-30 09:00:07'];
 const script=`import vm from 'node:vm';import {reportInstantIso,formatReportInstant} from ${JSON.stringify(helper)};const context={Intl,Date,reportInstantIso,formatReportInstant};vm.runInNewContext(${JSON.stringify(code)},context);console.log(JSON.stringify(${JSON.stringify(values)}.map(v=>context.formatHistoryTime(v))));`;
 const child=spawnSync(process.execPath,['--input-type=module','-e',script],{env:{...process.env,TZ},encoding:'utf8',windowsHide:true});
 assert.equal(child.status,0,child.stderr);assert.deepEqual(JSON.parse(child.stdout),['۱۴۰۵/۰۸/۰۷ ۱۲:۳۰:۰۷','۱۴۰۵/۰۸/۰۷ ۱۲:۳۰:۰۷','۱۴۰۵/۰۸/۰۷ ۱۲:۳۰:۰۷','','','','']);
});
