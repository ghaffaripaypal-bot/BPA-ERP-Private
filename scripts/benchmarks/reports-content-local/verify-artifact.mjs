import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
const [copyArgument,nativeArgument,proxyArgument,label,cohortArgument='']=process.argv.slice(2);
const base=path.resolve('output/reports-local-followup-20261030/performance'),copy=path.resolve(copyArgument||''),native=Number(nativeArgument),proxy=Number(proxyArgument);
if(!copy.startsWith(base+path.sep)||![native,proxy].every(p=>Number.isSafeInteger(p)&&p>1024&&p<65536)||native===proxy||!/^[a-z0-9-]+$/.test(label||''))throw Error('LOCAL_ARTIFACT_ARGUMENTS');
const provenance=JSON.parse(await fs.readFile(path.join(copy,'provenance.json'),'utf8')),credentials=JSON.parse(await fs.readFile(path.join(copy,'private-session.json'),'utf8'));
if(provenance.localOnly!==true)throw Error('Disposable copy required');
const stage=path.resolve(provenance.stage);if(!stage.startsWith(base+path.sep))throw Error('Local stage required');
const sha=b=>createHash('sha256').update(b).digest('hex');
async function get(port,url){return await new Promise((yes,no)=>{
 const request=http.get({host:'127.0.0.1',port,path:url,headers:{'accept-encoding':'identity',cookie:'bpa_session='+credentials.session+'; bpa_migration='+credentials.gate}},response=>{
  const chunks=[];response.on('data',chunk=>chunks.push(chunk));response.on('end',()=>{const raw=Buffer.concat(chunks),body=response.headers['content-encoding']==='gzip'?gunzipSync(raw):raw;yes({status:response.statusCode,sha256:sha(body),body});});
 });request.on('error',no);
});}
const fromNative=await get(native,'/'),fromProxy=await get(proxy,'/'),index=await fs.readFile(path.join(stage,'public/index.html'));
if(fromNative.status!==200||fromProxy.status!==200||fromNative.sha256!==fromProxy.sha256||fromProxy.sha256!==sha(index))throw Error('INDEX_ARTIFACT_MISMATCH');
const html=index.toString();
const direct=[...html.matchAll(/(?:src|href)="([^\"]+\.(?:js|css))"/g)].map(m=>m[1]);
// The fixed workspace preloader embeds reviewed public chunk paths in JSON;
// these selected code dependencies are not initial src/href attributes yet.
const workspaceClosure=[...html.matchAll(/"\/?(_next\/static\/chunks\/[A-Za-z0-9_.-]+\.js)"/g)].map(m=>'/'+m[1]);
const urls=[...new Set([...direct,...workspaceClosure].filter(url=>url.startsWith('/_next/')||url.startsWith('/assets/')))];
if(!urls.some(url=>url.endsWith('.js')))throw Error('NO_MAIN_JS');
const assets=[];
for(const url of urls){const n=await get(native,url),p=await get(proxy,url),file=path.resolve(stage,'public','.'+url);if(!file.startsWith(path.join(stage,'public')+path.sep))throw Error('ASSET_PATH');const expected=await fs.readFile(file);if(n.status!==200||p.status!==200||n.sha256!==p.sha256||p.sha256!==sha(expected))throw Error('ASSET_ARTIFACT_MISMATCH');assets.push({path:url,sha256:p.sha256,bytes:expected.length});}
let sourceBinding={sourceSnapshotProvided:false};
if(cohortArgument){const cohortFile=path.resolve(cohortArgument);if(!cohortFile.startsWith(base+path.sep))throw Error('SOURCE_COHORT_PATH');const cohort=JSON.parse(await fs.readFile(cohortFile,'utf8')),drift=[];for(const entry of cohort.entries)if(sha(await fs.readFile(entry.file))!==entry.sha256)drift.push(entry.file);if(drift.length)throw Error('SOURCE_COHORT_DRIFT');sourceBinding={sourceSnapshotProvided:true,sourceCohortSha256:cohort.aggregateSha256,sourceFiles:cohort.entries.length,sourceDrift:drift};}
const result={nativePort:native,proxyPort:proxy,stage:path.basename(stage),indexSha256:fromProxy.sha256,indexMatchesNativeAndStage:true,assets,...sourceBinding};
await fs.writeFile(path.join(base,label+'.json'),JSON.stringify(result,null,2),{flag:'wx'});
console.log(JSON.stringify({verified:true,nativePort:native,proxyPort:proxy,stage:result.stage,indexSha256:result.indexSha256,assetCount:assets.length,...sourceBinding}));
