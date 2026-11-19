import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {execFileSync,spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {identity,ownerBackupWaiver,sha256,assertEvidence,assertRuntimeInputInventory} from '../scripts/publish-manager-overview-contract.mjs';
import {dispatchManagerPublication,verifyManagerPublication,readBoundLock,releaseBoundLock} from '../scripts/publish-manager-overview-execution.mjs';
import {createManagerPublicationOps} from '../scripts/publish-manager-overview-operations.mjs';
import {verifyManagerArchive} from '../scripts/publish-manager-overview-archive.mjs';
import {createRequire} from 'node:module';
import {assertReleaseCounts,assertReleaseGate,releaseSkipInventorySha256,assertManager031Gate,manager031Profile,manager031TestFiles,assertVersionOnlyDelta} from '../scripts/publish-manager-overview.mjs';
const intent={mode:'publication',publishable:true,version:'0.41.50'},id='a'.repeat(64),h=sha256('sample');
const runtime=()=>({schemaSha256:h,migrations:['0150'],fingerprints:{inventory_items:{rows:1,sha256:h}}});
const completeCounts=()=>({tests:3,pass:3,fail:0,skipped:0,cancelled:0,todo:0});
test('actual release count guard accepts complete numeric counts and rejects incomplete outcomes',()=>{
 assert.equal(assertReleaseCounts(completeCounts()),true);
 assert.equal(assertReleaseCounts({...completeCounts(),tests:1,pass:1}),true);
 for(const counts of [undefined,null,{}, {tests:0,pass:0,fail:0,skipped:0,cancelled:0},{...completeCounts(),pass:2},{...completeCounts(),fail:1},{...completeCounts(),skipped:1},{...completeCounts(),cancelled:1}])assert.throws(()=>assertReleaseCounts(counts),/INCOMPLETE_RELEASE_GATE/);
});
for(const key of ['tests','pass','fail','skipped','cancelled','todo']){
 test('actual release count guard requires '+key,()=>{const counts=completeCounts();delete counts[key];assert.throws(()=>assertReleaseCounts(counts),/INCOMPLETE_RELEASE_GATE/);});
 for(const[label,value]of [['undefined',undefined],['null',null],['string','3'],['NaN',NaN],['Infinity',Infinity],['negative Infinity',-Infinity],['negative',-1],['fraction',0.5],['unsafe integer',Number.MAX_SAFE_INTEGER+1],['boolean',true]])test('actual release count guard rejects '+key+' '+label,()=>assert.throws(()=>assertReleaseCounts({...completeCounts(),[key]:value}),/INCOMPLETE_RELEASE_GATE/));
}
test('actual release count guard rejects matching nonnumeric counts',()=>assert.throws(()=>assertReleaseCounts({tests:'invalid',pass:'invalid',fail:0,skipped:0,cancelled:0}),/INCOMPLETE_RELEASE_GATE/));
const countLog=r=>`ℹ tests ${r.tests}\nℹ suites 0\nℹ pass ${r.pass}\nℹ fail ${r.fail}\nℹ cancelled ${r.cancelled}\nℹ skipped ${r.skipped}\nℹ todo ${r.todo}\nℹ duration_ms 12.3\n`;
async function pinnedSkipFixture(){
 const root=new URL('../',import.meta.url),inventoryBytes=await fs.readFile(new URL('review/home-reports/ada-final-skip-inventory.json',root)),inventory=JSON.parse(inventoryBytes);
 const sample=await fs.readFile(new URL('review/home-reports/ada-final-skip-format-probe.utf8.log',root),'utf8'),realLines=new Map(sample.split(/\r?\n/).filter(line=>line.startsWith('﹣ ')).map(line=>[line.match(/^﹣ (.+) \([\d.]+ms\)/)[1],line]));
 const records=inventory.expectedSkips.map(item=>({title:item.title,file:item.file,reason:item.reason,logLine:realLines.get(item.title)||`﹣ ${item.title} (0.1ms) # ${item.reason||'SKIP'}`})).sort((a,b)=>a.file.localeCompare(b.file)||a.title.localeCompare(b.title));
 const release={tests:28,pass:1,fail:0,skipped:27,cancelled:0,todo:0,conditionalSkips:records,skipInventorySha256:releaseSkipInventorySha256,skipEvidenceBaseline:identity.baselineCommit};
 return {release,options:{inventoryBytes,logBytes:Buffer.from(records.map(item=>item.logLine).join('\n')+'\n'+countLog(release))}};
}
test('actual CLI gate requires its six numeric counts to match the final raw Node24 summary',async()=>{
 const release=completeCounts(),options={logBytes:Buffer.from(countLog(release))};assert.equal(await assertReleaseGate(release,options),true);
 for(const logBytes of [undefined,Buffer.from('no summary'),Buffer.from(countLog({...release,tests:4,pass:4})),Buffer.from(countLog(release).replace('ℹ todo 0\n',''))])await assert.rejects(assertReleaseGate(release,{logBytes}),/RAW_LOG|RAW_SUMMARY/);
 await assert.rejects(assertReleaseGate({...release,todo:1},options),/INCOMPLETE_RELEASE_GATE/);
 await assert.rejects(assertReleaseGate(release,{logBytes:Buffer.from('﹣ arbitrary (0.1ms) # SKIP\n'+countLog(release))}),/UNEXPECTED_CONDITIONAL_SKIP/);
});
test('only the pinned27 unchanged private-copy skips pass actual source/dependency/condition checks',async()=>{
 const {release,options}=await pinnedSkipFixture();assert.equal(sha256(options.inventoryBytes),releaseSkipInventorySha256);assert.equal(await assertReleaseGate(release,options),true);
 const utf16=Buffer.concat([Buffer.from([255,254]),Buffer.from(options.logBytes.toString(),'utf16le')]);assert.equal(await assertReleaseGate(release,{...options,logBytes:utf16}),true);
});
for(const [label,mutate]of [
 ['unknown skip',(r,o)=>{o.logBytes=Buffer.from(o.logBytes.toString()+'﹣ unapproved new case (0.1ms) # SKIP\n');}],
 ['missing skip',(r,o)=>{o.logBytes=Buffer.from(o.logBytes.toString().split('\n').slice(1).join('\n'));}],
 ['duplicate skip',(r,o)=>{o.logBytes=Buffer.from(r.conditionalSkips[0].logLine+'\n'+o.logBytes.toString());}],
 ['changed reason',(r,o)=>{o.logBytes=Buffer.from(o.logBytes.toString().replace(/ # [^\n]+/,' # altered reason'));}],
 ['receipt mismatch',r=>{r.conditionalSkips[0].file='tests/other.test.mjs';}],
 ['extra proof field',r=>{r.conditionalSkips[0].invented=true;}],
 ['wrong inventory digest',r=>{r.skipInventorySha256=sha256('changed');}],
 ['wrong baseline',r=>{r.skipEvidenceBaseline='a'.repeat(40);}],
 ['inventory bytes',(r,o)=>{o.inventoryBytes=Buffer.concat([o.inventoryBytes,Buffer.from('\n')]);}],
 ['current source',(r,o)=>{o.readSource=async()=>Buffer.from('changed');}],
 ['baseline source',(r,o)=>{o.readSource=async(file,baseline)=>baseline?Buffer.from('changed'):fs.readFile(new URL('../'+file,import.meta.url));}],
 ['resource condition',(r,o)=>{o.exists=async()=>true;}],
 ['raw count mismatch',r=>{r.tests=29;r.pass=2;}],
])test('actual pinned skip gate rejects '+label,async()=>{const {release,options}=await pinnedSkipFixture();mutate(release,options);await assert.rejects(assertReleaseGate(release,options));});
test('actual gate cannot accept a count-only or partially approved skip receipt',async()=>{
 for(const skipped of [1,26,28])await assert.rejects(assertReleaseGate({...completeCounts(),tests:3+skipped,skipped},{logBytes:Buffer.from('unused')}),/INCOMPLETE_RELEASE_GATE/);
 const {release,options}=await pinnedSkipFixture();delete release.conditionalSkips;await assert.rejects(assertReleaseGate(release,options),/EXACT_SKIP_RECORDS/);
});
const scopedRoot=new URL('../',import.meta.url);
const [scopedFocused,scopedFull,scopedRuntime,scopedFocusedLog,scopedFullLog]=await Promise.all([
 fs.readFile(new URL('review/home-reports/ada-v2-focused-candidate.receipt.json',scopedRoot),'utf8').then(JSON.parse),
 fs.readFile(new URL('review/home-reports/ada-final-verify-release-v2.receipt.json',scopedRoot),'utf8').then(JSON.parse),
 fs.readFile(new URL('review/home-reports/ada-publisher-freeze.json',scopedRoot),'utf8').then(x=>JSON.parse(x).runtimeSourceHashes),
 fs.readFile(new URL('review/home-reports/ada-v2-focused-candidate.log',scopedRoot)),fs.readFile(new URL('review/home-reports/ada-final-verify-release-v2.log',scopedRoot)),
]);
const versionBytes={baselinePackage:execFileSync('git',['show',manager031Profile.applicationCommit+':package.json']),packageBytes:await fs.readFile(new URL('package.json',scopedRoot)),baselinePage:execFileSync('git',['show',manager031Profile.applicationCommit+':app/page.tsx']),pageBytes:await fs.readFile(new URL('app/page.tsx',scopedRoot))};
const currentVersionRuntime={...scopedRuntime,'app/page.tsx':sha256(versionBytes.pageBytes),'package.json':sha256(versionBytes.packageBytes)},versionOnlyDelta=assertVersionOnlyDelta({...versionBytes,baselineRuntimeSourceHashes:scopedRuntime,runtimeSourceHashes:currentVersionRuntime});
function managerScopeFixture(){
 const p=manager031Profile,commit='b'.repeat(40),publisherSourceHashes=Object.fromEntries(['app/page.tsx','package.json','scripts/publish-manager-overview-archive.mjs','scripts/publish-manager-overview-contract.mjs','scripts/publish-manager-overview-execution.mjs','scripts/publish-manager-overview-operations.mjs','scripts/publish-manager-overview.mjs','tests/publish-manager-overview-execution.test.mjs','tests/publish-manager-overview.test.mjs'].map(f=>[f,h])),publisherLog=Buffer.from(countLog(completeCounts()));
 return {profile:p.id,source:{app:p.app,origin:p.origin,version:p.version,baselineCommit:p.baselineCommit,baselineRelease:p.baselineRelease,commit,clean:true,runtimeSourceHashes:structuredClone(currentVersionRuntime),versionOnlyDelta:{...versionOnlyDelta},changedSinceApplication:Object.keys(publisherSourceHashes)},focused:structuredClone(scopedFocused),fullSuite:structuredClone(scopedFull),focusedLog:Buffer.from(scopedFocusedLog),fullLog:Buffer.from(scopedFullLog),publisherLog,publisherSourceHashes,publisher:{...completeCounts(),kind:'manager-publisher-validation',sourceCommit:commit,node:'v24.21.0',complete:true,incomplete:false,exitCode:0,runtimeSha256:versionOnlyDelta.runtimeSha256,testFiles:['tests/publish-manager-overview-execution.test.mjs','tests/publish-manager-overview.test.mjs'],publisherSourceHashes:{...publisherSourceHashes},logSha256:sha256(publisherLog)}};
}
test('version050 reuses the446 application run only with the exact two version-byte changes',()=>{assert.equal(versionOnlyDelta.versionOnly,true);assert.equal(versionOnlyDelta.fromVersion,'0.41.31');assert.equal(versionOnlyDelta.version,'0.41.50');assert.equal(versionOnlyDelta.baselineRuntimeSha256,manager031Profile.runtimeSha256);});
for(const[label,change]of [
 ['other package field',x=>{const p=JSON.parse(x.packageBytes);p.scripts.build+=' changed';x.packageBytes=Buffer.from(JSON.stringify(p));}],
 ['other page bytes',x=>{x.pageBytes=Buffer.concat([x.pageBytes,Buffer.from('\n// unrelated code')]);}],
 ['wrong version',x=>{x.packageBytes=Buffer.from(x.packageBytes.toString().replace('0.41.50','0.41.51'));}],
 ['old target31',x=>{x.packageBytes=x.baselinePackage;x.pageBytes=x.baselinePage;}],
 ['unrelated runtime',x=>{x.runtimeSourceHashes['db/auth.ts']=sha256('changed');}],
 ['extra runtime',x=>{x.runtimeSourceHashes['app/extra.ts']=h;}],
 ['missing runtime',x=>{delete x.runtimeSourceHashes['db/auth.ts'];}],
 ['baseline mismatch',x=>{x.baselineRuntimeSourceHashes['db/auth.ts']=h;}],
 ['version hash mismatch',x=>{x.runtimeSourceHashes['package.json']=h;}],
])test('version-only050 proof rejects '+label,()=>{const x={...versionBytes,baselineRuntimeSourceHashes:structuredClone(scopedRuntime),runtimeSourceHashes:structuredClone(currentVersionRuntime)};change(x);assert.throws(()=>assertVersionOnlyDelta(x));});
test('exact manager031 profile keeps the real446 focused pass separate from the failed/incomplete full annex',()=>{
 const x=managerScopeFixture(),result=assertManager031Gate(x);assert.equal(x.focused.testFiles.length,29);assert.deepEqual(x.focused.testFiles,manager031TestFiles);assert.equal(x.fullSuite.exitCode,1);assert.equal(result.focused,'passed');assert.equal(result.fullSuite,'failed-incomplete');assert.equal(result.allTestsPass,false);
});
for(const[label,change]of [
 ['missing profile',x=>delete x.profile],['old031 scope',x=>x.profile='manager-home-reports031'],['missing version proof',x=>delete x.source.versionOnlyDelta],['other scope',x=>x.profile='other'],['other app',x=>x.source.app='other'],['other origin',x=>x.source.origin='https://other.invalid'],['other version',x=>x.source.version='0.41.32'],['other baseline release',x=>x.source.baselineRelease='other'],['other baseline source',x=>x.source.baselineCommit='c'.repeat(40)],
 ['runtime source mismatch',x=>x.source.runtimeSourceHashes['app/page.tsx']=sha256('changed')],['dirty source',x=>x.source.clean=false],['unrelated delta',x=>x.source.changedSinceApplication.push('db/auth.ts')],
 ['missing focused',x=>delete x.focused],['missing file coverage',x=>x.focused.testFiles.pop()],['missing original coverage',x=>x.focused.originalCoverage.pop()],['false original coverage',x=>x.focused.originalCoverage[0].allFileTestsPassed=false],['different focused source',x=>x.focused.sourceCommit='c'.repeat(40)],['failed focused',x=>x.focused.exitCode=1],['focused disguised as full',x=>x.focused.kind='release'],['fake full-pass claim on focused',x=>x.focused.fullReleaseGatePass=true],['focused log mismatch',x=>x.focusedLog=Buffer.from('different')],
 ['missing full annex',x=>delete x.fullSuite],['fake full pass',x=>{x.fullSuite.exitCode=0;x.fullSuite.complete=true;x.fullSuite.passed=true;}],['hidden incomplete full',x=>x.fullSuite.incomplete=false],['other full source',x=>x.fullSuite.sourceCommit='c'.repeat(40)],['full log mismatch',x=>x.fullLog=Buffer.from('changed')],
 ['missing publisher delta',x=>delete x.publisher],['old publisher validation',x=>x.publisher.sourceCommit=manager031Profile.applicationCommit],['changed publisher hash',x=>x.publisher.publisherSourceHashes['scripts/publish-manager-overview.mjs']=sha256('changed')],['failed publisher delta',x=>x.publisher.exitCode=1],['incomplete publisher delta',x=>x.publisher.complete=false],['publisher log mismatch',x=>x.publisherLog=Buffer.from('changed')],
])test('scoped publication rejects '+label,()=>{const x=managerScopeFixture();change(x);assert.throws(()=>assertManager031Gate(x));});
test('manager scoped success cannot satisfy the unchanged default full gate',async()=>{
 const x=managerScopeFixture();assert.equal(assertManager031Gate(x).allTestsPass,false);await assert.rejects(assertReleaseGate(x.fullSuite,{logBytes:x.fullLog}),/INCOMPLETE_RELEASE_GATE/);
});
function mock(){const calls=[],records=new Map();return {calls,records,ops:{frozen:async()=>calls.push('frozen'),preflight:async p=>calls.push(p.ownedLock?'owned-preflight':'preflight'),once:async(n,v)=>{if(records.has(n))throw Error('EEXIST');records.set(n,v);calls.push(n);},read:async n=>records.get(n),runtime:async n=>{calls.push('runtime-'+n);return runtime();},acquireLocks:async()=>{calls.push('locks');return {local:h,remote:h};},upload:async()=>{calls.push('upload');return {sourceID:'source-one'};},dispatch:async()=>{calls.push('POST');return {releaseId:'release-one',state:'SUBMITTED'};},exactRelease:async()=>({state:'READY',releaseId:'release-one'}),ownedLocks:async()=>calls.push('owned-locks'),assets:async()=>{calls.push('assets');return {verified:true};},receipt:async()=>{calls.push('receipt');return {id,verified:true,sha256:h};},releaseLocks:async()=>{calls.push('unlock');return {localAbsent:true,remoteAbsent:true};}}};}
async function dispatched(){const m=mock();await dispatchManagerPublication({intent,id,ops:m.ops});return m;}
test('publication state machine dispatches once and verifies receipt before releasing owned locks',async()=>{const m=await dispatched();assert.deepEqual(m.calls.slice(0,8),['frozen','preflight','dispatch-started','runtime-baseline','locks','before-dispatch','upload','source-upload']);assert.ok(m.calls.indexOf('owned-preflight')>m.calls.indexOf('upload'));const r=await verifyManagerPublication({intent,id,ops:m.ops});assert.equal(r.verified,true);assert.ok(m.calls.indexOf('receipt')<m.calls.indexOf('unlock'));assert.equal(m.calls.filter(n=>n==='POST').length,1);});
for(const phase of ['frozen','preflight','acquireLocks','upload'])test('failure before '+phase+' never dispatches',async()=>{const m=mock();m.ops[phase]=async()=>{throw Error('negative');};await assert.rejects(dispatchManagerPublication({intent,id,ops:m.ops}));assert.equal(m.calls.includes('POST'),false);});
test('owned lock or maintenance failure after upload prevents POST',async()=>{const m=mock();m.ops.preflight=async p=>{if(p.ownedLock)throw Error('lock-or-maintenance');};await assert.rejects(dispatchManagerPublication({intent,id,ops:m.ops}));assert.equal(m.calls.filter(n=>n==='upload').length,1);assert.equal(m.calls.includes('POST'),false);});
test('schema change immediately before POST prevents dispatch',async()=>{const m=mock();let n=0;m.ops.runtime=async()=>({...runtime(),schemaSha256:n++?sha256('changed'):h});await assert.rejects(dispatchManagerPublication({intent,id,ops:m.ops}),/SCHEMA_DRIFT/);assert.equal(m.calls.includes('POST'),false);});
test('uncertain POST leaves durable attempt and cannot be retried under same intent',async()=>{const m=mock();m.ops.dispatch=async()=>{m.calls.push('POST');throw Error('transport');};await assert.rejects(dispatchManagerPublication({intent,id,ops:m.ops}));assert.equal(m.records.has('dispatch-attempt'),true);await assert.rejects(dispatchManagerPublication({intent,id,ops:m.ops}),/EEXIST/);assert.equal(m.calls.filter(n=>n==='POST').length,1);assert.equal(m.calls.filter(n=>n==='upload').length,1);});
test('candidate is rejected before any injected operation',async()=>{const m=mock();await assert.rejects(dispatchManagerPublication({intent:{...intent,mode:'candidate',publishable:false},id,ops:m.ops}),/PUBLICATION_INTENT/);assert.deepEqual(m.calls,[]);});
test('candidate verification is rejected before any injected operation',async()=>{const m=mock();await assert.rejects(verifyManagerPublication({intent:{...intent,mode:'candidate',publishable:false},id,ops:m.ops}),/PUBLICATION_INTENT/);assert.deepEqual(m.calls,[]);});
test('pending exact job retains locks and never polls or writes receipt',async()=>{const m=await dispatched();m.ops.exactRelease=async()=>({state:'BUILDING'});const r=await verifyManagerPublication({intent,id,ops:m.ops});assert.equal(r.locksRetained,true);assert.equal(m.calls.includes('receipt'),false);assert.equal(m.calls.includes('unlock'),false);});
for(const label of ['schema','business','assets','receipt','locks'])test('verify '+label+' failure prevents unlock',async()=>{const m=await dispatched();if(label==='schema')m.ops.runtime=async()=>({...runtime(),schemaSha256:sha256('other')});if(label==='business')m.ops.runtime=async()=>({...runtime(),fingerprints:{inventory_items:{rows:2,sha256:h}}});if(label==='assets')m.ops.assets=async()=>({verified:false});if(label==='receipt')m.ops.receipt=async()=>({id,verified:false});if(label==='locks')m.ops.ownedLocks=async()=>{throw Error('changed-lock');};await assert.rejects(verifyManagerPublication({intent,id,ops:m.ops}));assert.equal(m.calls.includes('unlock'),false);if(['schema','business','assets','locks'].includes(label))assert.equal(m.calls.includes('receipt'),false);});
test('real lock binding rejects replacement with identical JSON and real hard links',async()=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'manager-lock-')),file=path.join(dir,'lock.json'),expected={id,commit:'b'.repeat(40),version:'0.41.50'};try{await fs.writeFile(file,JSON.stringify(expected),{mode:0o600});const b=await readBoundLock(file,expected);await fs.rename(file,path.join(dir,'old.json'));await fs.writeFile(file,JSON.stringify(expected),{mode:0o600});await assert.rejects(releaseBoundLock(file,expected,b),/REPLACED/);await fs.link(file,path.join(dir,'hard.json'));await assert.rejects(readBoundLock(file,expected),/UNSTABLE/);}finally{await fs.rm(dir,{recursive:true,force:true});}});
test('real git inventory rejects ignored and untracked runtime helpers',async()=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'manager-git-'));try{const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8',windowsHide:true}).trim();git('init','-q');await fs.mkdir(path.join(dir,'app'));await fs.writeFile(path.join(dir,'.gitignore'),'app/ignored.ts\n');await fs.writeFile(path.join(dir,'app','ignored.ts'),'export const sample=1;');await fs.writeFile(path.join(dir,'app','untracked.ts'),'export const sample=2;');assert.equal(git('check-ignore','app/ignored.ts'),'app/ignored.ts');const lines=s=>s.split(/\r?\n/).filter(Boolean),ignored=lines(git('ls-files','--others','--ignored','--exclude-standard','--','app')),untracked=lines(git('ls-files','--others','--exclude-standard','--','app'));assert.throws(()=>assertRuntimeInputInventory({ignored,untracked:[]}),/UNFROZEN/);assert.throws(()=>assertRuntimeInputInventory({ignored:[],untracked}),/UNFROZEN/);}finally{await fs.rm(dir,{recursive:true,force:true});}});
function receipts(){const sourceCommit='b'.repeat(40),runtimeSourceHashes={'app/page.tsx':h},artifactSha256=h,at=new Date().toISOString(),checks=Object.fromEntries(['home','production','obstacles','month','product','search','sort','card-filter-count','source-details','back-forward','focus','keyboard','drawer-escape','loading','empty','error','partial','limited-role','local-vazir','palette'].map(k=>[k,'passed'])),receipts=Object.fromEntries(['build','typecheck','release','browser'].map(kind=>[kind,{kind,sourceCommit,runtimeSourceHashes,artifactSha256,at,complete:true,incomplete:false,exitCode:0,node:'v24.21.0',logSha256:h}]));Object.assign(receipts.browser,{surface:'OpenMausBot Browser',viewportMethod:'top-level',viewports:[1440,390,360],checks,screenshots:['home','production','obstacles','mobile'].map(view=>({view,sha256:h}))});return {receipts,commit:sourceCommit,runtimeSourceHashes,artifactSha256};}
test('evidence is typed and binds every receipt to exact source and artifact',()=>assert.equal(assertEvidence(receipts()),true));
for(const [label,change]of [['old commit',x=>x.receipts.build.sourceCommit='c'.repeat(40)],['other source',x=>x.receipts.typecheck.runtimeSourceHashes={'app/page.tsx':sha256('other')}],['other artifact',x=>x.receipts.release.artifactSha256=sha256('other')],['incomplete',x=>x.receipts.release.incomplete=true],['exit failure',x=>x.receipts.release.exitCode=1],['wrong runtime',x=>x.receipts.build.node='v26.13.0'],['unrelated files',x=>x.receipts={one:h,two:h,three:h,four:h}],['four home pictures',x=>x.receipts.browser.screenshots.forEach(p=>p.view='home')],['no mobile viewport',x=>x.receipts.browser.viewports=[1280]],['keyboard unverified',x=>x.receipts.browser.checks.keyboard='not-verified']])test('reject evidence '+label,()=>{const x=receipts();change(x);assert.throws(()=>assertEvidence(x));});
async function assetOps({stored=true,privateBody=''}={}){const files={'public/index.html':sha256('page'),'public/.assetsignore':h,'public/.vite/manifest.json':h},fake={...intent,source:{commit:'b'.repeat(40)},files,origin:'https://fixture.invalid',app:'fixture'},helpers={context:async()=>({remote:async()=>({rows:[{path:'public/.assetsignore',matches:stored},{path:'public/.vite/manifest.json',matches:stored}]})})},ops=createManagerPublicationOps({directory:'unused',intent:fake,id,helpers,frozen:()=>{},baselineProof:()=>{}}),fetchBefore=globalThis.fetch;globalThis.fetch=async url=>{const u=new URL(url),privateFile=u.pathname.startsWith('/.');return new Response(privateFile?privateBody:u.pathname==='/index.html'?'page':'',{status:privateFile?404:u.pathname==='/api/auth/me'||u.pathname==='/api/manager-overview'?401:200});};try{return await ops.assets();}finally{globalThis.fetch=fetchBefore;}}
test('production asset adapter accepts only empty private404 plus stable stored hashes',async()=>assert.equal((await assetOps()).verified,true));
test('production asset adapter rejects a404 with any private body',async()=>assert.equal((await assetOps({privateBody:'leaked'})).verified,false));
test('production asset adapter rejects corrupted stored metadata even if HTTP is hidden',async()=>await assert.rejects(assetOps({stored:false}),/STORED_METADATA/));
test('CLI rejects malformed dispatch arguments before credentials or network',()=>{const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),r=spawnSync(process.execPath,['scripts/publish-manager-overview.mjs','dispatch','missing','not-an-id'],{cwd:root,encoding:'utf8',windowsHide:true});assert.equal(r.status,1);assert.match(r.stderr,/USAGE_CANDIDATE/);assert.doesNotMatch(r.stderr,/CURRENT_DESIGNATED|PROVIDER_/);});

test('iframe widths require explicit top-level limitations and measured inner widths',()=>{
 const x=receipts(),browser=x.receipts.browser;Object.assign(browser,{viewportMethod:'same-origin-iframe',topViewport:{width:1280,height:720},measuredLayoutWidths:[1440,390,360],limitations:'Widths are actual iframe layout viewports; the top-level Browser viewport was 1280x720.'});assert.equal(assertEvidence(x),true);
 delete browser.limitations;assert.throws(()=>assertEvidence(x),/IFRAME_DISCLOSURE/);browser.limitations='Widths are actual iframe layout viewports; the top-level Browser viewport was 1280x720.';browser.measuredLayoutWidths=[360,390];assert.throws(()=>assertEvidence(x),/IFRAME_DISCLOSURE/);
});
test('missing viewport method cannot imply a top-level Browser resize',()=>{const x=receipts();delete x.receipts.browser.viewportMethod;assert.throws(()=>assertEvidence(x),/VIEWPORT_METHOD/);});
test('actual CLI rejects a waiver for another version before credentials or network',async()=>{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dir=await fs.mkdtemp(path.join(os.tmpdir(),'manager-waiver-')),file=path.join(dir,'recipe.json');
 try{
  await fs.writeFile(file,JSON.stringify({app:identity.app,origin:identity.origin,baselineManifestSha256:'e827925090d7add5279f52af25cfac3c64ff5cfb879ef36854788ddf9b601cce',backupWaiver:{...ownerBackupWaiver,version:'0.41.32'}}));
  const r=spawnSync(process.execPath,['scripts/publish-manager-overview.mjs','validate-recipe',file],{cwd:root,encoding:'utf8',windowsHide:true});assert.equal(r.status,1);assert.match(r.stderr,/EXACT_OWNER_BACKUP_WAIVER_REQUIRED/);assert.doesNotMatch(r.stderr,/CURRENT_DESIGNATED|PROVIDER_/);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});

function releaseOps(change=()=>{}){
 const sourceCommit='b'.repeat(40),message='BPA04150 '+sourceCommit,record={_id:'release-one',tag:'v429',state:'READY',message};
 const state={id:'release-one',...record},context={api:async endpoint=>{assert.equal(endpoint,'/v1/releases/release-one');return state;},remote:async()=>({exists:false}),history:{currentRelease:'release-one',releases:[record]},provider:{currentRelease:'release-one',latest:{id:'release-one',tag:'v429',message,state:'READY'},configFingerprint:h,envFingerprint:h}};
 change(context,state);return createManagerPublicationOps({directory:'unused',intent:{...intent,source:{commit:sourceCommit},baseline:{provider:{configFingerprint:h,envFingerprint:h}}},id,helpers:{context:async()=>context},frozen:()=>{},baselineProof:()=>{}});
}
test('real exact-release adapter accepts only the exact active READY job',async()=>assert.deepEqual(await releaseOps().exactRelease('release-one'),{releaseId:'release-one',state:'READY',version:'0.41.50',commit:'b'.repeat(40),tag:'v429',message:'BPA04150 '+'b'.repeat(40)}));
for(const[label,change]of [['current release',c=>c.history.currentRelease='other'],['provider release',c=>c.provider.currentRelease='other'],['duplicate job',c=>c.history.releases.push({...c.history.releases[0]})],['wrong message',c=>c.history.releases[0].message='other'],['latest tag',c=>c.provider.latest.tag='v430'],['direct state id',(_c,s)=>s.id='other'],['direct state message',(_c,s)=>s.message='other'],['config fingerprint',c=>c.provider.configFingerprint=sha256('other')],['env fingerprint',c=>c.provider.envFingerprint=sha256('other')]])test('exact-release adapter rejects '+label,async()=>await assert.rejects(releaseOps(change).exactRelease('release-one'),/MANAGER_/));

test('actual archive verifier checks archived bytes, exact inventory and duplicate entries independently of stage',async()=>{
 const tar=createRequire(new URL('../deployment/node-host/package.json',import.meta.url))('tar'),dir=await fs.mkdtemp(path.join(os.tmpdir(),'manager-archive-')),stage=path.join(dir,'stage'),file=path.join(dir,'source.tar.gz');
 try{
  await fs.mkdir(stage);await fs.writeFile(path.join(stage,'server.mjs'),'original');const expected={'server.mjs':sha256('original')};
  await tar.c({cwd:stage,file,gzip:true,portable:true},['server.mjs']);assert.deepEqual(await verifyManagerArchive({tar,file,expected}),{verified:true,files:1});
  await fs.writeFile(path.join(stage,'server.mjs'),'changed');assert.equal((await verifyManagerArchive({tar,file,expected})).verified,true);
  await tar.c({cwd:stage,file,gzip:true,portable:true},['server.mjs']);await assert.rejects(verifyManagerArchive({tar,file,expected}),/ARCHIVE_CONTENT_OR_MANIFEST/);
  await fs.writeFile(path.join(stage,'server.mjs'),'original');await tar.c({cwd:stage,file,gzip:true,portable:true},['server.mjs','server.mjs']);await assert.rejects(verifyManagerArchive({tar,file,expected}),/ARCHIVE_CONTENT_OR_MANIFEST/);
  await fs.writeFile(path.join(stage,'extra.mjs'),'extra');await tar.c({cwd:stage,file,gzip:true,portable:true},['server.mjs','extra.mjs']);await assert.rejects(verifyManagerArchive({tar,file,expected}),/ARCHIVE_CONTENT_OR_MANIFEST/);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
