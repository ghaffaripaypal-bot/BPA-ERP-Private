import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const [copyArgument,portArgument,label,repeatsArgument='3',profile='localhost']=process.argv.slice(2);
const root=process.cwd(),base=path.resolve(root,'output/reports-local-followup-20261030/performance'),copy=path.resolve(copyArgument||'');
const port=Number(portArgument),repeats=Number(repeatsArgument);
if(!copy.startsWith(base+path.sep)||!/^[a-z0-9-]+$/.test(label||'')||![port,repeats].every(Number.isSafeInteger)||port<=1024||port>=65536||repeats<1||repeats>10||!['localhost','8mbps-80ms'].includes(profile))throw Error('LOCAL_BENCHMARK_ARGUMENTS');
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
const origin='http://127.0.0.1:'+port,samples=[];
try{
 for(const kind of ['performance','audit'])for(const width of [1440,390])for(const mode of ['cold','warm']){
  let context;
  for(let run=mode==='warm'?0:1;run<=repeats;run++){
   if(!context||mode==='cold'){await context?.close();context=await browser.newContext({viewport:{width,height:1000},serviceWorkers:'block'});await context.addCookies([{name:'bpa_session',value:credentials.session,url:origin,httpOnly:true},{name:'bpa_migration',value:credentials.gate,url:origin,httpOnly:true}]);}
   const page=await context.newPage(),cdp=await context.newCDPSession(page),pending=[],api=[],errors=[];
   await cdp.send('Network.enable');await cdp.send('Network.setCacheDisabled',{cacheDisabled:mode==='cold'});
   if(profile==='8mbps-80ms')await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:80,downloadThroughput:1000000,uploadThroughput:1000000,connectionType:'wifi'});
   await page.addInitScript(({kind})=>{
    const state=window.__reportsContentBenchmark={kind,expected:null,matchedAt:null,observedRows:null};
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
      const rows=[...panel.querySelectorAll('tbody tr')].filter(row=>row.cells.length===8);
      if(rows.length!==e.events.length||rows.some((row,i)=>row.cells[6]?.textContent.trim()!==e.events[i].id))return;
      state.observedRows=rows.length;
     }
     state.matchedAt=performance.now();
    };
    state.check=read;new MutationObserver(read).observe(document,{subtree:true,childList:true,attributes:true});
   },{kind});
   page.on('pageerror',error=>errors.push(error.message));
   page.on('response',response=>{
    const u=new URL(response.url());if(!u.pathname.startsWith('/api/'))return;
    pending.push((async()=>{
     const bytes=await response.body(),bodyFinishedEpoch=Date.now();api.push({path:u.pathname,status:response.status(),bytes:bytes.length,sha256:hash(bytes),bodyFinishedEpoch});
     const target=kind==='audit'?u.pathname==='/api/audit-log'&&u.searchParams.get('report')==='1':u.pathname==='/api/daily-reports'&&u.searchParams.get('performance')==='1';
     if(!target)return;if(response.status()!==200)throw Error('Required report response not successful');
     const payload=JSON.parse(bytes);const expected=kind==='audit'?{events:payload.events}:payload.performance;
     if(!expected||kind==='audit'&&!Array.isArray(expected.events)||kind==='performance'&&(!expected.totals||!Array.isArray(expected.people)))throw Error('Required report body incomplete');
     await page.evaluate(({expected,bodyFinishedEpoch})=>{const state=window.__reportsContentBenchmark;state.expected=expected;state.bodyFinishedMs=bodyFinishedEpoch-performance.timeOrigin;state.check();},{expected,bodyFinishedEpoch});
    })().catch(error=>errors.push(error.message)));
   });
   try{
    await page.goto(origin+(kind==='audit'?'/?view=reports&report=audit':'/?view=performance'),{waitUntil:'domcontentloaded',timeout:30000});
    await page.waitForFunction(()=>window.__reportsContentBenchmark?.matchedAt!=null,{timeout:30000});
    await Promise.all(pending);
    const metric=await page.evaluate(()=>{const s=window.__reportsContentBenchmark;return{domMatchMs:s.matchedAt,bodyFinishedMs:s.bodyFinishedMs,completeMs:Math.max(s.matchedAt,s.bodyFinishedMs),rows:s.observedRows};});
    if(errors.length)throw Error('Page/report errors: '+errors.join(';'));
    if(!Number.isFinite(metric.completeMs)||metric.completeMs<0)throw Error('Invalid report time');
    if(run>0)samples.push({kind,width,mode,run,...metric,under2000ms:metric.completeMs<2000,requiredBodyCompleted:true,freshDomMatched:true,api,errors});
    console.log(JSON.stringify({kind,width,mode,run,profile,...metric,under2000ms:metric.completeMs<2000}));
   }finally{await page.close();}
  }
  await context.close();
 }
}finally{
 await browser.close();
 const sourceUntouched=hash(await fs.readFile(provenance.source))===originalSourceHash&&hash(await fs.readFile(provenance.backupArchive))===originalArchiveHash;
 const businessAfter=businessFingerprint(),businessUnchanged=businessBefore.digest===businessAfter.digest&&businessBefore.schemaSha256===businessAfter.schemaSha256;
 await fs.writeFile(path.join(out,'metrics.json'),JSON.stringify({localOnly:true,profile,completedAllCells:samples.length===8*repeats,expectedRecordedSamples:8*repeats,recordedSamples:samples.length,serverCold:'unknown; server and OS caches are not cold',cacheProtocol:'cold=fresh context+disabled cache; warm=excluded prime+normal HTTP cache; no Playwright routing',network:profile==='localhost'?'localhost unthrottled':'CDP 8Mbps/80ms after environment decompression relay; not true compressed-wire emulation or live equivalence',proof:'required actual report body completed; displayed aggregate/person rows or exact audit IDs matched that response',sourceUntouched,businessBefore,businessAfter,businessUnchanged,nonbusinessExcludedTables:['app_sessions','host_jobs'],samples},null,2));
 if(!sourceUntouched||!businessUnchanged)throw Error('Original input or copied business rows/schema changed');
}
