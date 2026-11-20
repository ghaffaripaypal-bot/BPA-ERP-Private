import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {loadSystemAlerts} from '../../../tests/helpers/system-alerts-component.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const extras=['build/client-support-chunks.mjs','build/prerendered-shell.mjs','package.json','pnpm-lock.yaml','public/fonts/Vazir.ttf','scripts/sync-prerendered-shell.mjs','vite.config.ts'];
const tooling=['scripts/benchmarks/alerts-local/browser-benchmark.mjs','scripts/benchmarks/alerts-local/verification.mjs','scripts/benchmarks/reports-content-local/drain.mjs','tests/helpers/system-alerts-component.mjs','tests/helpers/app-page-source.mjs'];
const SystemAlertsView=loadSystemAlerts();
export function sourceSnapshot(root){
 const files=[];
 const walk=dir=>{for(const entry of fs.readdirSync(path.join(root,dir),{withFileTypes:true})){const file=path.posix.join(dir,entry.name);if(entry.isDirectory())walk(file);else if(entry.isFile())files.push(file);else throw Error('SOURCE_LINK_NOT_ALLOWED');}};
 walk('app');files.push(...extras);
 const entries=files.sort().map(file=>({file,sha256:sha(fs.readFileSync(path.join(root,file)))}));
 const harnessEntries=tooling.map(file=>({file,sha256:sha(fs.readFileSync(path.join(root,file)))}));
 return {localOnly:true,observedAt:new Date().toISOString(),sourceGitHead:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),sourceFiles:entries.length,aggregateSha256:sha(JSON.stringify(entries)),entries,harnessEntries,harnessSha256:sha(JSON.stringify(harnessEntries))};
}
export function businessFingerprint(root,copy){
 const require=createRequire(path.join(root,'deployment/node-host/package.json')),Database=require('better-sqlite3'),db=new Database(path.join(copy,'data/runtime/erp.sqlite'),{readonly:true});
 try{
  db.pragma('query_only = ON');db.exec('BEGIN');
  const schema=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
  const tables=schema.filter(table=>table.type==='table'&&!['app_sessions','host_jobs'].includes(table.name));
  const rows=tables.map(table=>{const identifier='"'+table.name.replaceAll('"','""')+'"';const values=db.prepare('SELECT * FROM '+identifier).all().map(row=>JSON.stringify(Object.entries(row).map(([key,value])=>[key,Buffer.isBuffer(value)?['blob',value.toString('hex')]:[typeof value,value]]))).sort();return{name:table.name,count:values.length,sha256:sha(values.join('\n'))};});
  db.exec('COMMIT');return{schemaSha256:sha(JSON.stringify(schema)),tables:rows,digest:sha(JSON.stringify(rows))};
 }finally{db.close();}
}
// Evaluate the real production component after timing. This adapter supplies
// imports/hooks only; no copied alert predicate, changed UI, or invented count.
export function expectedAlertDom(responses){
 const required=['/api/warehouses','/api/catalog','/api/purchase-requests','/api/production-orders','/api/quality-releases'];
 if(required.some(source=>!responses.some(response=>response.path===source&&new URLSearchParams(response.query).get('alerts')==='1')))throw Error('FIVE_FRESH_ALERT_BODIES_REQUIRED');
 const props={items:[],products:[],revisions:[],lines:[],purchases:[],orders:[],releases:[],onNavigate:()=>{}};
 for(const response of responses){
  if(new URLSearchParams(response.query).get('alerts')!=='1')continue;
  const data=response.payload;
  if(response.path==='/api/warehouses')props.items=data.items;
  if(response.path==='/api/catalog')Object.assign(props,{products:data.products,revisions:data.revisions,lines:data.lines});
  if(response.path==='/api/purchase-requests')props.purchases=data.requests;
  if(response.path==='/api/production-orders')props.orders=data.orders;
  if(response.path==='/api/quality-releases')props.releases.push(...data.releases);
 }
 const html=renderToStaticMarkup(React.createElement(SystemAlertsView,props));
 const counts=['operational','setup','all'].map(name=>html.match(new RegExp('data-'+name+'-count="(\\d+)"'))?.[1]);
 if(counts.some(value=>value===undefined))throw Error('ACTUAL_COMPONENT_COUNT_MISSING');
 const cards=[...html.matchAll(/<article\b[^>]*data-alert-id="([^"]+)"[^>]*>[\s\S]*?<span class="badge">([^<]*)<\/span>/g)].map(match=>[match[1],match[2]]);
 return{counts,cards};
}
export async function visualMetadata(page){
 return await page.evaluate(async()=>{
  const beforeFontWaitMs=performance.now(),fontStatusBeforeWait=document.fonts.status;await document.fonts.ready;
  const panel=document.querySelector('.action-alerts[data-all-count]'),computed=getComputedStyle(panel),rect=panel.getBoundingClientRect(),family=value=>value.replaceAll('"','').replaceAll("'",'').trim(),names=['BPA-Vazir','Vazir'];
  const vazirFaces=[...document.fonts].filter(face=>names.includes(family(face.family))).map(face=>({family:family(face.family),status:face.status}));
  const sheets=[...document.styleSheets].map(sheet=>{const media=sheet.media?.mediaText||'';let rules=null;try{rules=sheet.cssRules.length;}catch{ /* best-effort: failure is intentionally ignored */ }return{path:sheet.href?new URL(sheet.href).pathname:'[inline]',disabled:sheet.disabled,media,active:!sheet.disabled&&(!media||matchMedia(media).matches)&&rules>0};});
  const primary=family(computed.fontFamily.split(',')[0]),vazirLoaded=names.includes(primary)&&document.fonts.check(computed.fontWeight+' '+computed.fontSize+' '+primary,'گزارش ۱۲۳۴۵۶۷۸۹۰')&&vazirFaces.some(face=>face.status==='loaded');
  return{capturedAfterOriginalMetric:true,beforeFontWaitMs,fontStatusBeforeWait,fontReadyObservedMs:performance.now(),vazirLoaded,vazirFaces,activeStylesheets:sheets,stylesheetActive:sheets.every(sheet=>sheet.active),visible:rect.width>0&&rect.height>0&&computed.visibility==='visible'&&computed.display!=='none',horizontalOverflow:document.documentElement.scrollWidth>innerWidth+1,fontFamily:computed.fontFamily,cspViolations:window.__alertPerf.cspViolationCount||0};
 });
}
