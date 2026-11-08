import {readAppPageSource} from './helpers/app-page-source.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';import ts from 'typescript';
import {deadlineFetch as realDeadlineFetch} from '../app/lib/injection-plan-client.mjs';
const source=readAppPageSource();
const view=source.indexOf('function BackupRestoreView('),start=source.indexOf('  const load = useCallback(',view),end=source.indexOf('  const loadCleanupCounts',start);assert.ok(view>0&&end>start);
const javascript=ts.transpileModule(source.slice(start,end)+'\nload;',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
function setup(fetcher){const initial=[{id:'synthetic-previous'}],state={history:initial,health:null,refreshing:false,error:'',message:'',manualDriveConfigured:false};
 const load=vm.runInNewContext(javascript,{useCallback:fn=>fn,fetch:fetcher,Date,Error,formatNumber:n=>String(n),setRefreshing:v=>{state.refreshing=v},setError:v=>{state.error=v},setMessage:v=>{state.message=v},setHistory:v=>{state.history=v},setBackupHealth:v=>{state.health=v},setManualDriveConfigured:v=>{state.manualDriveConfigured=v},deadlineFetch:(fn,milliseconds,message)=>{assert.equal(milliseconds,10000);return realDeadlineFetch(fn,15,message)}});
 return {state,initial,load};}
async function complete(load,announce=true){await Promise.race([load(announce),new Promise((_,reject)=>setTimeout(()=>reject(Error('Backup list remains loading after read deadline')),100))]);}
for(const body of [false,true])test('backup metadata '+(body?'body':'request')+' timeout ends loading and preserves previous list',async()=>{const fixture=setup(async()=>body?{json:()=>new Promise(()=>{}),text:()=>new Promise(()=>{}),status:200,headers:{}}:await new Promise(()=>{}));await complete(fixture.load);assert.equal(fixture.state.refreshing,false);assert.strictEqual(fixture.state.history,fixture.initial);assert.match(fixture.state.error,/دریافت.*پشتیبان.*دوباره/);});
test('backup metadata successful retry updates list and health after a read failure',async()=>{let calls=0;const history=[{id:'synthetic-new'}],health={status:'healthy',message:'Synthetic'};const f=setup(async()=>{if(!calls++)throw Error('Synthetic failed read');return Response.json({history,health,manualDriveConfigured:true})});await complete(f.load);assert.equal(f.state.refreshing,false);assert.match(f.state.error,/Synthetic failed read/);await complete(f.load);assert.equal(f.state.error,'');assert.deepEqual(JSON.parse(JSON.stringify(f.state.history)),history);assert.deepEqual(JSON.parse(JSON.stringify(f.state.health)),health);assert.equal(f.state.manualDriveConfigured,true);assert.match(f.state.message,/1/);});
test('backup metadata forbidden response is visible and keeps previous list',async()=>{const f=setup(async()=>Response.json({error:'دسترسی مشاهده پشتیبان فعال نیست.'},{status:403}));await complete(f.load);assert.equal(f.state.error,'دسترسی مشاهده پشتیبان فعال نیست.');assert.strictEqual(f.state.history,f.initial);assert.equal(f.state.refreshing,false);});
test('empty backup metadata is a completed empty list rather than a perpetual spinner',async()=>{const f=setup(async()=>Response.json({history:[],health:null}));await complete(f.load,false);assert.equal(f.state.refreshing,false);assert.equal(f.state.error,'');assert.equal(f.state.history.length,0);assert.equal(f.state.message,'');});

test('partial metadata failure retains prior history while refreshing canonical health and showing only the error',async()=>{
 const health={status:'failed',message:'Synthetic canonical failure'},historyError='دریافت فهرست خروجی‌های JSON انجام نشد؛ دوباره تلاش کنید.';
 const f=setup(async()=>Response.json({history:[],historyError,health}));
 await complete(f.load,true);
 assert.strictEqual(f.state.history,f.initial);
 assert.deepEqual(JSON.parse(JSON.stringify(f.state.health)),health);
 assert.equal(f.state.error,historyError);assert.equal(f.state.message,'');assert.equal(f.state.refreshing,false);
});

test('release receipt failure still displays the available backup catalog with a retry warning',async()=>{
 const fullHistory=[{id:'FULL1',kind:'daily',fileName:'full/copy/daily-copy.bpaenc'}];
 const catalogError='دریافت سوابق انتشار انجام نشد؛ دوباره تلاش کنید.';
 const f=setup(async()=>Response.json({history:[],fullHistory,catalogError}));
 await complete(f.load,true);
 assert.equal(f.state.history[0].id,'FULL1');
 assert.equal(f.state.error,'');assert.equal(f.state.message,catalogError);assert.equal(f.state.refreshing,false);
});
