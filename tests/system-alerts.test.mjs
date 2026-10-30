import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {loadSystemAlerts} from './helpers/system-alerts-component.mjs';
import fs from 'node:fs';import ts from 'typescript';
const SystemAlertsView=loadSystemAlerts();
const empty={items:[],products:[],revisions:[],lines:[],purchases:[],releases:[],orders:[],onNavigate:()=>{}};
const fixture=()=>({...empty,
 items:[{id:'NEG',itemName:'منفی',currentQty:-1,minQty:3},{id:'LOW',itemName:'کسری',currentQty:1,minQty:2},{id:'UNSET1',itemName:'بی‌حد یک',currentQty:9,minQty:0},{id:'UNSET2',itemName:'بی‌حد دو',currentQty:9,minQty:0}],
 products:[{id:'P',name:'تعریف ناقص',isActive:1}],purchases:[{id:'PR',status:'partially_received',subject:'خرید باقیمانده'}],orders:[{id:'WO',status:'released',orderCode:'WO-1'}]});
const render=props=>renderToStaticMarkup(React.createElement(SystemAlertsView,props));
const text=html=>html.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();

test('actual alert snapshot excludes definition gaps from the operational summary and reconciles both groups',()=>{
 const data=fixture(),before=JSON.stringify(data),html=render(data);
 assert.match(text(html.match(/<span class="revision-chip">([\s\S]*?)<\/span>/)?.[1]||''),/^۴ مورد عملیاتی باز$/);
 assert.match(html,/<details[^>]*class="alert-setup-checklist"(?![^>]*\bopen\b)/);
 const setup=html.slice(html.indexOf('<details'));
 assert.match(setup,/کالاهای بدون حد سفارش/);assert.match(setup,/BOM ناقص یا بدون اتصال کالا/);
 assert.doesNotMatch(html.slice(0,html.indexOf('<details')),/کالاهای بدون حد سفارش|BOM ناقص یا بدون اتصال کالا/);
 assert.match(html,/data-operational-count="4"/);assert.match(html,/data-setup-count="3"/);assert.match(html,/data-all-count="7"/);
 for(const word of ['سرپرست انبار','اقدام بعدی','تکمیل حد سفارش','تکمیل BOM','ثبت تحویل انبار'])assert.match(html,new RegExp(word));
 assert.equal(JSON.stringify(data),before);
});

test('setup growth cannot inflate any immediate, today or planning operational total',()=>{
 const a=fixture(),b=fixture();b.items.push(...Array.from({length:100},(_,i)=>({id:'G'+i,itemName:'تعریف '+i,currentQty:5,minQty:0})));
 for(const data of [a,b]){const html=render(data);assert.match(html,/data-operational-count="4"/);const summary=html.match(/<div class="action-summary"[\s\S]*?<\/div>/)[0];assert.equal(text(summary),'فوری ۱ مورد باز امروز ۲ مورد باز برنامه‌ریزی ۱ مورد باز');}
 assert.match(render(b),/data-setup-count="103"/);
});

test('first-load skeleton and first-load errors never manufacture an empty operational snapshot',()=>{
 const loading=render({...empty,loading:true}),failed=render({...empty,loadError:'منبع آزمایشی دریافت نشد'});
 assert.match(loading,/alert-skeleton/);assert.doesNotMatch(loading,/revision-chip|هیچ مورد بازی/);
 assert.match(failed,/منبع آزمایشی دریافت نشد/);assert.doesNotMatch(failed,/revision-chip|هیچ مورد بازی/);
});

test('actual snapshot construction remains bounded on a large synthetic catalog and preserves first active revision semantics',()=>{
 const data={...empty,products:Array.from({length:5000},(_,i)=>({id:'P'+i,name:'محصول '+i,isActive:1})),revisions:[],lines:[]};
 for(let i=0;i<5000;i++){data.revisions.push({id:'R'+i,productId:'P'+i,status:'active'});data.lines.push({id:'L'+i,bomRevisionId:'R'+i,catalogItemId:'C'+i});}
 data.revisions.push({id:'R-second',productId:'P0',status:'active'});data.lines.push({id:'L-second',bomRevisionId:'R-second',catalogItemId:''});
 const start=performance.now(),html=render(data),durationMs=performance.now()-start;
 assert.doesNotMatch(html,/BOM ناقص یا بدون اتصال کالا/);assert.ok(durationMs<2000,`synthetic snapshot render ${durationMs.toFixed(1)}ms`);
 console.log('RPT05 synthetic 5000-product snapshot render ms='+durationMs.toFixed(1));
});

test('actual alert snapshot captures the supplied display clock and exposes device-only quality honestly',()=>{
 const html=render({...empty,displayClock:{read:()=>({epochMs:Date.parse('2026-10-26T20:30:00Z'),status:'fresh',source:'http-date',sampleAgeMs:0,uncertaintyMs:500})}});
 assert.match(html,/۱۴۰۵\/۰۸\/۰۵ ۰۰:۰۰:۰۰/);assert.match(html,/data-clock-source="http-date"/);
 assert.match(render(empty),/ساعت دستگاه؛ مرجع سرور هنوز دریافت نشده است/);
});

test('actual shared background refresh branch awaits every alert source and keeps hidden tabs quiet',async()=>{
 const source=fs.readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8'),middle=source.indexOf('    const refreshVisibleData = async () => {'),start=source.lastIndexOf('  useEffect(() => {',middle),end=source.indexOf('  }, [',middle);
 assert.ok(start>=0&&end>middle);
 const code=ts.transpileModule(source.slice(start,end)+'  }, []);',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const calls=[],resolve=[],state={},document={visibilityState:'visible'},names=['refreshWarehouses','refreshCatalog','refreshProductionOrders','refreshPurchaseRequests','refreshQualityReleases'];
 const deps={loggedIn:true,currentUser:{id:'LOCAL'},view:'system-alerts',document,window:{},useEffect:fn=>fn(),installBackgroundRefresh:({refresh})=>{state.refresh=refresh;return()=>{};},...Object.fromEntries(names.map(name=>[name,(...args)=>{calls.push({name,args});return new Promise(done=>resolve.push(done));}]))};
 new Function(...Object.keys(deps),code)(...Object.values(deps));
 let settled=false;const run=state.refresh().then(()=>{settled=true;});await new Promise(setImmediate);
 assert.deepEqual(calls.map(call=>call.name),names);assert.ok(calls.every(call=>call.args.length===0),'foreground loader flags exclude partial snapshots');assert.equal(settled,false);
 resolve.forEach(done=>done());await run;assert.equal(settled,true);document.visibilityState='hidden';await state.refresh();assert.equal(calls.length,5);
});
