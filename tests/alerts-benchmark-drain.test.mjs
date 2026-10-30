import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {drainInitialRequests} from '../scripts/benchmarks/reports-content-local/drain.mjs';
import {expectedAlertDom,sourceSnapshot} from '../scripts/benchmarks/alerts-local/verification.mjs';
import {fileURLToPath} from 'node:url';

test('actual alerts runner freezes its original metric then awaits the shared late-body drain before closing',()=>{
 const source=fs.readFileSync(new URL('../scripts/benchmarks/alerts-local/browser-benchmark.mjs',import.meta.url),'utf8');
 assert.match(source,/import\s*\{drainInitialRequests\}\s*from\s*['"]\.\.\/reports-content-local\/drain\.mjs['"]/);
 const completed=source.indexOf('await page.waitForFunction(()=>window.__alertPerf?.completeMs'),frozen=source.indexOf('perf=await page.evaluate',completed),drained=source.indexOf('await drainInitialRequests(page,pending)',frozen),closed=source.indexOf('await page.close()',drained);
 assert.ok(completed>=0&&frozen>completed&&drained>frozen&&closed>drained,'Real runner must freeze before draining and close only afterwards');
 assert.ok(source.includes('p.completeMs=performance.now()'),'Original DOM observer timestamp must remain unchanged');
 assert.ok(source.includes('p.skeletonMs=performance.now()'),'Original skeleton timestamp must remain unchanged');
 assert.ok(source.includes('Math.max(perf.completeMs,requiredBodyEndMs)'),'Full-body barrier must preserve raw DOM and include the last actual body');
 assert.ok(source.indexOf('failures.length||consoleErrors.length')<source.indexOf('samples.push'),'Collector errors cannot be ignored before sample acceptance');
});
test('fresh DOM proof executes the actual component and refuses partial source bodies',()=>{
 assert.throws(()=>expectedAlertDom([]),/FIVE_FRESH_ALERT_BODIES_REQUIRED/);
 const responses=[['warehouses',{items:[]}],['catalog',{products:[],revisions:[],lines:[]}],['purchase-requests',{requests:[]}],['production-orders',{orders:[]}],['quality-releases',{releases:[]}]].map(([name,payload])=>({path:'/api/'+name,query:'?alerts=1',payload}));
 const result=expectedAlertDom(responses);assert.deepEqual(result.counts,['0','0','0']);assert.deepEqual(result.cards,[]);
});
test('formal source cohort includes the entire app, client grouping helper and harness imports',()=>{
 const snapshot=sourceSnapshot(fileURLToPath(new URL('../',import.meta.url)));
 for(const file of ['app/page.tsx','app/sections/DailyReportReminder.tsx','build/client-support-chunks.mjs','build/prerendered-shell.mjs','scripts/sync-prerendered-shell.mjs','vite.config.ts','public/fonts/Vazir.ttf'])assert.ok(snapshot.entries.some(entry=>entry.file===file));
 assert.ok(snapshot.harnessEntries.some(entry=>entry.file==='scripts/benchmarks/reports-content-local/drain.mjs'));
 assert.ok(snapshot.harnessEntries.some(entry=>entry.file==='tests/helpers/system-alerts-component.mjs'));
});
test('late response headers and a delayed body cannot complete drain or alter frozen target timestamps',async()=>{
 const original=Object.freeze({completeMs:123.25,skeletonMs:51.5}),pending=[];let finish,finished=false;
 const body=new Promise(resolve=>{finish=resolve;});
 const page={async waitForLoadState(state){assert.equal(state,'networkidle');pending.push(body);}};
 const draining=drainInitialRequests(page,pending).then(()=>{finished=true;});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(finished,false);
 assert.deepEqual(original,{completeMs:123.25,skeletonMs:51.5});finish();await draining;assert.equal(finished,true);
 assert.deepEqual(original,{completeMs:123.25,skeletonMs:51.5});
});
test('every failure artifact includes the invocation stamp so a collector rerun preserves earlier raw files',()=>{
 const source=fs.readFileSync(new URL('../scripts/benchmarks/alerts-local/browser-benchmark.mjs',import.meta.url),'utf8');
 for(const extension of ['png','html','json'])assert.ok(new RegExp('(?:failure|diagnostic)-\\$\\{profile\\}-\\$\\{stamp\\}[^`]+\\.'+extension).test(source),'Missing unique invocation stamp for '+extension);
});
