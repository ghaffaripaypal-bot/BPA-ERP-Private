import {readAppPageSource} from './helpers/app-page-source.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';

const page=readAppPageSource();
const flow=readFileSync(new URL('../app/components/FlowReconciliationReport.tsx',import.meta.url),'utf8');
const helper=new URL('../app/lib/report-time.mjs',import.meta.url);
// Execute the actual three production expressions: removing any adapter catches the old timezone/format bug.
const expressions=[
 flow.match(/زمان دریافت: (?:<bdi[^>]*>)?{([^}]+)}/)[1],
 page.match(/آخرین دریافت موفق: <bdi[^>]*>\{([^}]+)\}/g).map(block=>block.match(/>\{([^}]+)\}/)[1]).find(expression=>expression.includes('formatReportInstant')),
 page.match(/setCleanroomLoadedAt\(([^;]+)\);/)[1],
];
function child(zone,instant,body){
 const script=`import vm from 'node:vm';${existsSync(helper)?`import {formatReportInstant} from '${helper.href}';`:''}
 const value=${JSON.stringify(instant)};
 class FixedDate extends Date {constructor(...args){super(...(args.length?args:[value]));}}
 const context={Date:FixedDate,displayClock:{read:()=>({epochMs:Date.parse(value)})},report:{observedAt:value},loadedInstant:new FixedDate(),Intl,${existsSync(helper)?'formatReportInstant,':''}};
 ${body}`;
 const result=spawnSync(process.execPath,['--input-type=module','-e',script],{env:{...process.env,TZ:zone},encoding:'utf8',windowsHide:true});
 assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout);
}
for(const [instant,expected] of [
 ['2026-10-26T20:29:59Z','۱۴۰۵/۰۸/۰۴ ۲۳:۵۹:۵۹'],
 ['2026-10-26T20:30:00Z','۱۴۰۵/۰۸/۰۵ ۰۰:۰۰:۰۰'],
 ['2026-10-26T20:35:07Z','۱۴۰۵/۰۸/۰۵ ۰۰:۰۵:۰۷'],
])test('actual report timestamp adapters retain Tehran instant at '+instant,()=>{
 for(const zone of ['UTC','Europe/Berlin','Asia/Tehran']){
  const values=child(zone,instant,`console.log(JSON.stringify(${JSON.stringify(expressions)}.map(expression=>vm.runInNewContext(expression,context))));`);
  assert.deepEqual(values,[expected,expected,expected],zone);
 }
});

test('cleanroom received timestamp uses the shared server clock even when the device is eight hours ahead',async()=>{
 const {default:vm}=await import('node:vm');
 const {formatReportInstant}=await import(helper.href);
 const epoch=Date.parse('2026-10-26T20:35:07Z');
 class SkewedDate extends Date {constructor(...args){super(...(args.length?args:[epoch+8*3600000]));}}
 let reads=0;
 const value=vm.runInNewContext(expressions[2],{Date:SkewedDate,formatReportInstant,displayClock:{read:()=>{reads++;return {epochMs:epoch};}}});
 assert.equal(value,'۱۴۰۵/۰۸/۰۵ ۰۰:۰۵:۰۷');
 assert.equal(reads,1,'one server-clock reading captures the receive instant');
});

test('strict report instant accepts only finite known instants and rejects invented calendar days',async()=>{
 assert.ok(existsSync(helper),'shared strict instant formatter exists');
 const {formatReportInstant}=await import(helper.href);
 for(const input of ['2026-10-26T20:35:07Z','2026-10-27T00:05:07+03:30',new Date('2026-10-26T20:35:07Z'),1793046907000])assert.equal(formatReportInstant(input),'۱۴۰۵/۰۸/۰۵ ۰۰:۰۵:۰۷');
 for(const input of [null,undefined,{},true,'','2026-10-26','1405/08/04','۱۴۰۵/۰۸/۰۴','2026-10-26 20:35:07','2026-10-26T20:35:07','2026-02-30T01:02:03Z','2025-02-29T01:02:03Z','2026-13-01T01:02:03Z','2026-10-26T24:00:00Z','2026-10-26T23:60:00Z','2026-10-26T23:00:60Z','2026-10-26T20:35:07+24:00',NaN,Infinity,-Infinity,8.64e15+1,new Date(NaN)])assert.equal(formatReportInstant(input),'زمان نامشخص',String(input));
 assert.equal(formatReportInstant('2024-02-29T20:30:00Z'),'۱۴۰۲/۱۲/۱۱ ۰۰:۰۰:۰۰');
});

test('management fetch freezes server display quality while legacy export retains device format after failure or stale response',async()=>{
 const [{default:vm},{default:ts}]=await Promise.all([import('node:vm'),import('typescript')]);
 const start=page.indexOf('  useEffect(() => {\n    if(tab==="flow")return;',page.indexOf('export function ManagementReportsView'));
 const end=page.indexOf('  const inRange = ',start);
 assert.ok(start>0&&end>start);
 const code=ts.transpileModule(page.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 let resolve,reject,cleanup,legacy='old',anchor=null,quality=null,dateCalls=0,clockReads=0;
 const reading={epochMs:Date.parse('2026-10-26T20:30:00Z'),status:'fresh',source:'http-date',sampledAtUtc:'2026-10-26T20:29:59.500Z',sampleAgeMs:500,uncertaintyMs:594,reason:null};
 class FixedDate extends Date {constructor(...args){super(...(args.length?args:['2026-10-26T20:35:07Z']));dateCalls++;}}
 const context={tab:'inventory',reload:0,fromDate:'',toDate:'',requestKey:'inventory',Date:FixedDate,AbortController,fetch:()=>{},deadlineFetch:fn=>fn,
  window:{location:{origin:'https://fixture.test'}},Set,reportSources:()=>[{path:'/api/warehouses'}],observeDisplayFetch:fn=>fn,displayClock:{read:()=>{clockReads++;return {...reading};}},
  useEffect:fn=>{cleanup=fn();},loadReportData:()=>new Promise((yes,no)=>{resolve=yes;reject=no;}),
  setLoading:()=>{},setLoadError:()=>{},setLoadedKey:()=>{},setLoadedAt:value=>{legacy=value;},setLoadedInstant:value=>{anchor=value;},setLoadedClock:value=>{quality=value;},readableError:error=>error.message};
 vm.runInNewContext(code,context);resolve({});await new Promise(setImmediate);
 assert.equal(dateCalls,2,'separate server UI instant and unchanged legacy device export');assert.equal(clockReads,1,'one immutable clock reading for UI instant and quality');
 assert.equal(legacy,new Date('2026-10-26T20:35:07Z').toLocaleString('fa-IR',{timeZone:'Asia/Tehran'}));
 assert.equal(anchor.toISOString(),'2026-10-26T20:30:00.000Z');assert.deepEqual(quality,reading);
 const previousAnchor=anchor,previousLegacy=legacy,previousQuality=quality;reading.epochMs+=60000;reading.status='stale';
 vm.runInNewContext(code,context);reject(new Error('source unavailable'));await new Promise(setImmediate);
 assert.equal(anchor,previousAnchor);assert.equal(legacy,previousLegacy);assert.equal(quality,previousQuality);assert.equal(quality.status,'fresh');assert.equal(dateCalls,2);assert.equal(clockReads,1);
 vm.runInNewContext(code,context);cleanup();resolve({});await new Promise(setImmediate);
 assert.equal(anchor,previousAnchor);assert.equal(legacy,previousLegacy);assert.equal(quality,previousQuality);assert.equal(dateCalls,2);assert.equal(clockReads,1);
});

test('strict unknown and explicit-offset behavior also remains identical in three device zones',()=>{
 for(const zone of ['UTC','Europe/Berlin','Asia/Tehran']){
  const values=child(zone,'2026-10-26T20:35:07Z',`console.log(JSON.stringify(['2026-10-27T00:05:07+03:30','2026-10-26T18:35:07-02:00','2026-10-26','۱۴۰۵/۰۸/۰۴','2026-02-30T01:02:03Z'].map(value=>vm.runInNewContext(${JSON.stringify(expressions[0])},{...context,report:{observedAt:value}}))));`);
  assert.deepEqual(values,['۱۴۰۵/۰۸/۰۵ ۰۰:۰۵:۰۷','۱۴۰۵/۰۸/۰۵ ۰۰:۰۵:۰۷','زمان نامشخص','زمان نامشخص','زمان نامشخص'],zone);
 }
});
