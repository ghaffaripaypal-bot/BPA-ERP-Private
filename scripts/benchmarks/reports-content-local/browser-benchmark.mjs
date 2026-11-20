import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {drainInitialRequests} from './drain.mjs';
const [copyArgument,portArgument,label,repeatsArgument='5',profile='localhost',kindFilter='',modeFilter='',widthFilter='']=process.argv.slice(2);
const root=process.cwd(),base=path.resolve(root,'output/reports-local-followup-20261030/performance'),copy=path.resolve(copyArgument||'');
const port=Number(portArgument),repeats=Number(repeatsArgument);
if(!copy.startsWith(base+path.sep)||!/^[a-z0-9-]+$/.test(label||'')||![port,repeats].every(Number.isSafeInteger)||port<=1024||port>=65536||repeats<1||repeats>10||!['localhost','8mbps-80ms'].includes(profile))throw Error('LOCAL_BENCHMARK_ARGUMENTS');
if(kindFilter&&!['performance','audit'].includes(kindFilter)||modeFilter&&!['cold','warm'].includes(modeFilter)||widthFilter&&!['1440','390'].includes(widthFilter))throw Error('DIAGNOSTIC_FILTER');
const kinds=kindFilter?[kindFilter]:['performance','audit'],widths=widthFilter?[Number(widthFilter)]:[1440,390],modes=modeFilter?[modeFilter]:['cold','warm'];
const provenance=JSON.parse(await fs.readFile(path.join(copy,'provenance.json'),'utf8'));
if(provenance.localOnly!==true)throw Error('Disposable local copy proof required');
const credentials=JSON.parse(await fs.readFile(path.join(copy,'private-session.json'),'utf8'));
const out=path.join(base,label);await fs.mkdir(out); // Never replace an earlier measurement.
const hash=value=>createHash('sha256').update(value).digest('hex');
const require=createRequire(path.join(root,'deployment/node-host/package.json')),Database=require('better-sqlite3');
function businessFingerprint(){
 const db=new Database(path.join(copy,'data/runtime/erp.sqlite'),{readonly:true});
 try{
  db.exec('BEGIN');
  const schema=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
  const tables=schema.filter(s=>s.type==='table'&&!['app_sessions','host_jobs'].includes(s.name));
  const rows=tables.map(table=>{const identifier='"'+table.name.replaceAll('"','""')+'"';const values=db.prepare('SELECT * FROM '+identifier).all().map(row=>JSON.stringify(Object.entries(row).map(([k,v])=>[k,Buffer.isBuffer(v)?['blob',v.toString('hex')]:[typeof v,v]]))).sort();return{name:table.name,count:values.length,sha256:hash(values.join('\n'))};});
  db.exec('COMMIT');return{schemaSha256:hash(JSON.stringify(schema)),tables:rows,digest:hash(JSON.stringify(rows))};
 }finally{db.close();}
}
const businessBefore=businessFingerprint();
const originalSourceHash=hash(await fs.readFile(provenance.source));
const originalArchiveHash=hash(await fs.readFile(provenance.backupArchive));
if(originalSourceHash!==provenance.sourceSha256||originalArchiveHash!==provenance.backupSha256)throw Error('Original input differs from recorded provenance');
const {chromium}=await import(pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--host-resolver-rules=MAP * 127.0.0.1, EXCLUDE localhost','--disable-background-networking']});
const origin='http://127.0.0.1:'+port,samples=[],excludedWarmPrimes=[];
try{
 for(const kind of kinds)for(const width of widths)for(const mode of modes){
  let context;
  for(let run=mode==='warm'?0:1;run<=repeats;run++){
   if(!context||mode==='cold'){await context?.close();context=await browser.newContext({viewport:{width,height:1000},serviceWorkers:'block'});await context.addCookies([{name:'bpa_session',value:credentials.session,url:origin,httpOnly:true},{name:'bpa_migration',value:credentials.gate,url:origin,httpOnly:true}]);}
   const page=await context.newPage(),cdp=await context.newCDPSession(page),pending=[],api=[],errors=[],consoleDiagnostics=[],activeApi=new Set(),requestFailures=[],wire=new Map(),runtimeDiagnostics={pageErrors:0,consoleErrors:0,hydrationErrors:0,cspConsoleErrors:0};
   page.on('request',request=>{if(new URL(request.url()).pathname.startsWith('/api/'))activeApi.add(request);});
   page.on('requestfinished',request=>activeApi.delete(request));
   page.on('requestfailed',request=>{activeApi.delete(request);const path=new URL(request.url()).pathname;if(path.startsWith('/api/'))requestFailures.push({path,method:request.method(),reason:'network-failure'});});
   cdp.on('Network.requestWillBeSent',e=>wire.set(e.requestId,{requestId:e.requestId,path:new URL(e.request.url).pathname,type:e.type,requestTimestampSec:e.timestamp,requestWallTimeSec:e.wallTime,initialPriority:e.request.initialPriority,initiatorType:e.initiator?.type,initiatorRequestId:e.initiator?.requestId,initiatorFrames:e.initiator?.stack?.callFrames?.slice(0,3).map(f=>({path:f.url?new URL(f.url,origin).pathname:'',line:f.lineNumber,column:f.columnNumber}))}));
   cdp.on('Network.responseReceived',e=>{const row=wire.get(e.requestId);if(row)Object.assign(row,{status:e.response.status,responseTimestampSec:e.timestamp,fromDiskCache:!!e.response.fromDiskCache,mimeType:e.response.mimeType});});
   cdp.on('Network.resourceChangedPriority',e=>{const row=wire.get(e.requestId);if(row)(row.priorityChanges??=[]).push({timestampSec:e.timestamp,priority:e.newPriority});});
   cdp.on('Network.loadingFinished',e=>{const row=wire.get(e.requestId);if(row)Object.assign(row,{finishedTimestampSec:e.timestamp,encodedBytesPostRelay:e.encodedDataLength});});
   await cdp.send('Network.enable');await cdp.send('Network.setCacheDisabled',{cacheDisabled:mode==='cold'});
   if(profile==='8mbps-80ms')await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:80,downloadThroughput:1000000,uploadThroughput:1000000,connectionType:'wifi'});
   await page.addInitScript(({kind})=>{
    const state=window.__reportsContentBenchmark={kind,expected:null,matchedAt:null,observedRows:null,cspViolationCount:0};
    document.addEventListener('securitypolicyviolation',()=>state.cspViolationCount++);
    const number=n=>Number(n).toLocaleString('fa-IR',{maximumFractionDigits:2});
    const read=()=>{
     const e=state.expected;if(!e||state.matchedAt!==null)return;
     if(kind==='performance'){
      const panel=document.querySelector('.dr-performance'),cards=[...document.querySelectorAll('.dr-performance-kpis article b')];
      if(!panel||cards.length!==5)return;
      const t=e.totals,values=[t.average===null?'—':number(t.average)+'٪',number(t.submitted),number(t.rated),number(t.unrated),number(t.submitted?t.rated/t.submitted*100:0)+'٪'];
      if(cards.some((card,i)=>card.textContent.trim()!==values[i]))return;
      const rows=[...panel.querySelectorAll('.dr-people-table tbody tr')];
      if(rows.length!==e.people.length)return;
      if(!e.people.every(person=>rows.some(row=>{const c=row.cells;return c[1]?.textContent.trim()===person.authorName&&c[2]?.getAttribute('data-sort-value')===String(person.average??'')&&c[3]?.textContent.trim()===number(person.submitted)&&c[4]?.textContent.trim()===number(person.rated)&&c[5]?.textContent.trim()===number(person.unrated);})))return;
      state.observedRows=rows.length;
     }else{
      const panel=document.querySelector('.audit-report');if(!panel||!panel.querySelector('.report-updated [data-clock-status]'))return;
      const latin=value=>value.replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
      // compactMobile appends a ninth, non-data details cell. The first eight
      // cells retain their source meanings at both viewport sizes.
      const rows=[...panel.querySelectorAll('tbody tr')].filter(row=>row.cells.length>=8);
      if(rows.length!==e.events.length||rows.some((row,i)=>latin(row.cells[6]?.textContent.trim()||'')!==e.events[i].id))return;
      state.observedRows=rows.length;
     }
     state.matchedAt=performance.now();
    };
    state.check=read;new MutationObserver(read).observe(document,{subtree:true,childList:true,attributes:true});
   },{kind});
   page.on('pageerror',error=>{runtimeDiagnostics.pageErrors++;errors.push(error.message);});
   page.on('console',message=>{
    if(message.type()!=='error')return;
    runtimeDiagnostics.consoleErrors++;
    const location=message.location();let consolePath='[unknown]';try{consolePath=new URL(location.url).pathname;}catch{ /* best-effort: failure is intentionally ignored */ }
    consoleDiagnostics.push({kind:/^Failed to load resource:/.test(message.text())?'resource-load':'console',path:consolePath});
    if(/hydrat|react\.dev\/errors\/(?:418|423|425)/i.test(message.text()))runtimeDiagnostics.hydrationErrors++;
    if(/content.security.policy|violates.*(?:script-src|style-src|font-src)/i.test(message.text()))runtimeDiagnostics.cspConsoleErrors++;
   });
   page.on('response',response=>{
    const u=new URL(response.url());if(!u.pathname.startsWith('/api/'))return;
    pending.push((async()=>{
     const target=kind==='audit'?u.pathname==='/api/audit-log'&&u.searchParams.get('report')==='1':u.pathname==='/api/daily-reports'&&u.searchParams.get('performance')==='1';
     const bytes=await response.body(),bodyFinishedEpoch=Date.now();api.push({path:u.pathname,method:response.request().method(),status:response.status(),requiredReportSource:target,locallyBlockedRead:response.status()===403&&bytes.equals(Buffer.from('{"error":"LOCAL_REPORTS_BENCHMARK_READONLY"}')),bytes:bytes.length,sha256:hash(bytes),bodyFinishedEpoch,requestTiming:response.request().timing()});
     if(!target)return;if(response.status()!==200)throw Error('Required report response not successful');
     const payload=JSON.parse(bytes);const expected=kind==='audit'?{events:payload.events}:payload.performance;
     if(!expected||kind==='audit'&&!Array.isArray(expected.events)||kind==='performance'&&(!expected.totals||!Array.isArray(expected.people)))throw Error('Required report body incomplete');
     // The UI explicitly sorts this server page by displayed time. Mixed ISO
     // and SQLite storage can have a different lexical server order; verify
     // independently by normalized API instants, keeping every exact page ID.
     if(kind==='audit')expected.events=[...expected.events].sort((a,b)=>{const x=Date.parse(a.createdAt),y=Date.parse(b.createdAt);return Number.isFinite(x)&&Number.isFinite(y)?y-x:Number.isFinite(x)?-1:Number.isFinite(y)?1:0;});
     await page.evaluate(({expected,bodyFinishedEpoch})=>{const state=window.__reportsContentBenchmark;state.expected=expected;state.bodyFinishedMs=bodyFinishedEpoch-performance.timeOrigin;state.check();},{expected,bodyFinishedEpoch});
    })().catch(error=>errors.push(error.message)));
   });
   let metric,visualMetadata;
   try{
    await page.goto(origin+(kind==='audit'?'/?view=reports&report=audit':'/?view=performance'),{waitUntil:'domcontentloaded',timeout:30000});
    await page.waitForFunction(()=>window.__reportsContentBenchmark?.matchedAt!=null,{timeout:30000});
    metric=await page.evaluate(()=>{const s=window.__reportsContentBenchmark,resources=performance.getEntriesByType('resource').map(r=>{const u=new URL(r.name);return{path:u.pathname,requiredReportSource:s.kind==='audit'?u.pathname==='/api/audit-log'&&u.searchParams.get('report')==='1':u.pathname==='/api/daily-reports'&&u.searchParams.get('performance')==='1',initiatorType:r.initiatorType,startTime:r.startTime,requestStart:r.requestStart,responseStart:r.responseStart,responseEnd:r.responseEnd,duration:r.duration,transferSize:r.transferSize,encodedBodySize:r.encodedBodySize,decodedBodySize:r.decodedBodySize};}),auth=resources.find(r=>r.path==='/api/auth/me'),report=resources.find(r=>r.requiredReportSource);return{domMatchMs:s.matchedAt,bodyFinishedMs:s.bodyFinishedMs,completeMs:Math.max(s.matchedAt,s.bodyFinishedMs),rows:s.observedRows,timeOrigin:performance.timeOrigin,authResponseEndMs:auth?.responseEnd??null,firstRequiredSourceStartMs:report?.startTime??null,resources};});
    // Freeze the original target-body/DOM metric first. Then collect complete
    // ancillary traffic, including headers that arrive after that timestamp
    // and pagination initiated by an earlier response. Never close the page
    // while those real reads are still running, or hide their collector errors.
    await drainInitialRequests(page,pending);
    if(activeApi.size||requestFailures.length)throw Error('REPORT_API_DRAIN_INCOMPLETE');
    metric.resources=await page.evaluate(()=>{const s=window.__reportsContentBenchmark;return performance.getEntriesByType('resource').map(r=>{const u=new URL(r.name);return{path:u.pathname,requiredReportSource:s.kind==='audit'?u.pathname==='/api/audit-log'&&u.searchParams.get('report')==='1':u.pathname==='/api/daily-reports'&&u.searchParams.get('performance')==='1',initiatorType:r.initiatorType,startTime:r.startTime,requestStart:r.requestStart,responseStart:r.responseStart,responseEnd:r.responseEnd,duration:r.duration,transferSize:r.transferSize,encodedBodySize:r.encodedBodySize,decodedBodySize:r.decodedBodySize};});});
    const ancillaryDrain={capturedAfterOriginalMetric:true,allStartedApiReadsFinished:true,activeApiReads:activeApi.size,failedApiRequests:requestFailures,observedAfterDrainMs:await page.evaluate(()=>performance.now()),idleProtocol:'500ms network idle after original metric; does not enter completeMs'};
    // Keep the original complete-body + matching-DOM timestamp above immutable.
    // Visual/runtime proof is separate and may await already-requested fonts only.
    // It never loads a font, stylesheet, or script to manufacture readiness.
    visualMetadata=await page.evaluate(async kind=>{
     const beforeFontWaitMs=performance.now(),fontStatusBeforeWait=document.fonts.status;
     await document.fonts.ready;
     const panel=document.querySelector(kind==='audit'?'.audit-report':'.dr-performance');
     const computed=getComputedStyle(panel),rect=panel.getBoundingClientRect();
     const family=value=>value.replaceAll('"','').replaceAll("'",'').trim();
     const vazirNames=['BPA-Vazir','Vazir'];
     const vazirFaces=[...document.fonts].filter(face=>vazirNames.includes(family(face.family))).map(face=>({family:family(face.family),weight:face.weight,style:face.style,status:face.status}));
     const activeStylesheets=[...document.styleSheets].map(sheet=>{
      const media=sheet.media?.mediaText||'',mediaMatches=!media||matchMedia(media).matches;
      let ruleCount=null;try{ruleCount=sheet.cssRules.length;}catch{ /* best-effort: failure is intentionally ignored */ }
      return{path:sheet.href?new URL(sheet.href).pathname:'[inline]',disabled:sheet.disabled,media,mediaMatches,ruleCount,active:!sheet.disabled&&mediaMatches&&ruleCount>0};
     });
     const primaryFamily=family(computed.fontFamily.split(',')[0]),computedVazir=vazirNames.includes(primaryFamily);
     const currentFontReady=document.fonts.check(computed.fontWeight+' '+computed.fontSize+' '+primaryFamily,'گزارش ۱۲۳۴۵۶۷۸۹۰');
     return{capturedAfterOriginalMetric:true,beforeFontWaitMs,fontStatusBeforeWait,fontReadyObservedMs:performance.now(),fontStatus:document.fonts.status,vazirFaces,computedVazir,currentFontReady,vazirLoaded:computedVazir&&currentFontReady&&vazirFaces.some(face=>face.status==='loaded'),stylesheetActive:activeStylesheets.some(sheet=>sheet.active),activeStylesheets,computed:{fontFamily:computed.fontFamily,fontWeight:computed.fontWeight,fontSize:computed.fontSize,direction:computed.direction,display:computed.display,visibility:computed.visibility,color:computed.color,backgroundColor:computed.backgroundColor},visible:{panel:rect.width>0&&rect.height>0&&computed.display!=='none'&&computed.visibility==='visible',width:rect.width,height:rect.height,viewportWidth:innerWidth,horizontalOverflow:document.documentElement.scrollWidth>innerWidth+1},cspViolations:window.__reportsContentBenchmark.cspViolationCount};
    },kind);
    if(errors.length)throw Error('Page/report errors: '+errors.join(';'));
    runtimeDiagnostics.expectedLocalBlockedResourceErrors=consoleDiagnostics.filter(entry=>entry.kind==='resource-load'&&api.some(response=>response.path===entry.path&&response.locallyBlockedRead)).length;
    runtimeDiagnostics.backendPermissionResourceErrors=consoleDiagnostics.filter(entry=>entry.kind==='resource-load'&&api.some(response=>response.path===entry.path&&response.status===403&&!response.locallyBlockedRead)).length;
    runtimeDiagnostics.unexpectedConsoleErrors=runtimeDiagnostics.consoleErrors-runtimeDiagnostics.expectedLocalBlockedResourceErrors-runtimeDiagnostics.backendPermissionResourceErrors;
    if(api.some(response=>response.locallyBlockedRead))throw Error('REPORT_PROXY_ADDITIONAL_DENY');
    if(runtimeDiagnostics.pageErrors||runtimeDiagnostics.unexpectedConsoleErrors||runtimeDiagnostics.hydrationErrors||runtimeDiagnostics.cspConsoleErrors||visualMetadata.cspViolations)throw Error('REPORT_RUNTIME_DIAGNOSTICS_NONZERO');
    if(!visualMetadata.vazirLoaded||!visualMetadata.stylesheetActive||!visualMetadata.visible.panel||visualMetadata.visible.horizontalOverflow)throw Error('REPORT_VISUAL_METADATA_FAILED');
    if(!Number.isFinite(metric.completeMs)||metric.completeMs<0)throw Error('Invalid report time');
    if(!Number.isFinite(metric.authResponseEndMs)||!Number.isFinite(metric.firstRequiredSourceStartMs)||metric.firstRequiredSourceStartMs<metric.authResponseEndMs)throw Error('Report API began before a completed authentication response');
    const sample={kind,width,mode,run,...metric,under2000ms:metric.completeMs<2000,dataAvailability:metric.rows>0?'nonempty':'UNAVAILABLE',acceptanceEligible:metric.rows>0,requiredBodyCompleted:true,freshDomMatched:true,readResponsesUnblocked:true,ancillaryDrain,visualMetadata,runtimeDiagnostics,consoleDiagnostics,api,wire:[...wire.values()],errors};
    if(run>0)samples.push(sample);else excludedWarmPrimes.push(sample);
    console.log(JSON.stringify({kind,width,mode,run,profile,domMatchMs:metric.domMatchMs,bodyFinishedMs:metric.bodyFinishedMs,completeMs:metric.completeMs,rows:metric.rows,under2000ms:metric.completeMs<2000,dataAvailability:metric.rows>0?'nonempty':'UNAVAILABLE',vazirLoaded:visualMetadata.vazirLoaded,stylesheetActive:visualMetadata.stylesheetActive,runtimeDiagnostics}));
   }catch(error){
    const dom=await page.evaluate(()=>({auditRows:document.querySelectorAll('.audit-report tbody tr').length,performanceRows:document.querySelectorAll('.dr-people-table tbody tr').length,performancePanel:!!document.querySelector('.dr-performance'),auditPanel:!!document.querySelector('.audit-report'),bodyFinishedMs:window.__reportsContentBenchmark?.bodyFinishedMs??null,matchedAt:window.__reportsContentBenchmark?.matchedAt??null})).catch(()=>null);
    await page.close().catch(()=>{});await Promise.allSettled(pending);
    await fs.writeFile(path.join(out,`failure-${kind}-${width}-${mode}-${run}.json`),JSON.stringify({kind,width,mode,run,api,errors,runtimeDiagnostics,consoleDiagnostics,requestFailures,activeApiReads:activeApi.size,wire:[...wire.values()],dom,metric,visualMetadata,validTiming:Number.isFinite(metric?.completeMs),validAcceptance:false},null,2),{flag:'wx'});throw error;
   }finally{await page.close();}
  }
  await context.close();
 }
}finally{
 await browser.close();
 const sourceUntouched=hash(await fs.readFile(provenance.source))===originalSourceHash&&hash(await fs.readFile(provenance.backupArchive))===originalArchiveHash;
 const businessAfter=businessFingerprint(),businessUnchanged=businessBefore.digest===businessAfter.digest&&businessBefore.schemaSha256===businessAfter.schemaSha256;
 const expectedRecordedSamples=kinds.length*widths.length*modes.length*repeats;
 await fs.writeFile(path.join(out,'metrics.json'),JSON.stringify({localOnly:true,profile,diagnosticFilters:{kind:kindFilter,mode:modeFilter,width:widthFilter},completedAllCells:samples.length===expectedRecordedSamples,expectedRecordedSamples,recordedSamples:samples.length,serverCold:'unknown; server and OS caches are not cold',cacheProtocol:'cold=fresh context+disabled cache; warm=excluded prime+normal HTTP cache; no Playwright routing',network:profile==='localhost'?'localhost unthrottled':'CDP 8Mbps/80ms after environment decompression relay; not true compressed-wire emulation or live equivalence',proof:'required actual report body completed; displayed aggregate/person rows or exact audit IDs matched that response',sourceUntouched,businessBefore,businessAfter,businessUnchanged,nonbusinessExcludedTables:['app_sessions','host_jobs'],excludedWarmPrimes,samples},null,2));
 // eslint-disable-next-line no-unsafe-finally -- the verification failure must override the cleanup result
 if(!sourceUntouched||!businessUnchanged)throw Error('Original input or copied business rows/schema changed');
}
