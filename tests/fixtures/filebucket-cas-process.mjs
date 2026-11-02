import {FileBucket} from '../../deployment/node-host/files.mjs';
const [directory,key,condition]=process.argv.slice(2);
const store=new FileBucket(directory);
process.send({ready:true});
process.once('message',async()=>{
 if(condition==='rate'){
  const {readFileSync}=await import('node:fs'),{default:ts}=await import('typescript');
  const code=ts.transpileModule(readFileSync(new URL('../../app/api/v1/_phase1-policy.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const loaded={exports:{}};new Function('require','module','exports','console',code)(()=>({env:{BPA_FILES:store}}),loaded,loaded.exports,{info(){}});
  let release,reads=0;const barrier=new Promise(resolve=>release=resolve),list=store.list.bind(store);
  process.on('message',message=>{if(message==='releaseSnapshots')release();});
  store.list=async options=>{const snapshot=await list(options);if(reads<10){if(++reads===10)process.send({snapshotsReady:true});await barrier;}return snapshot;};
  const results=await Promise.all(Array.from({length:10},async()=>{
   let status;try{status=(await loaded.exports.takeApiLease(store,key,1_000_000)).allowed?200:429;}catch{status=503;}
   await loaded.exports.recordApiRequest({requestId:crypto.randomUUID(),at:'2026-11-02T00:00:00Z',tokenId:key,method:'GET',route:'/warehouses',scope:'warehouse:read',status,durationMs:0});return status;
  }));
  process.send({results});process.disconnect();return;
 }
 if(condition==='hold'){
  const {Readable}=await import('node:stream');
  await store.put(key,Readable.from((async function*(){process.send({locked:true});await new Promise(()=>{});yield 'never';})()));
  return;
 }
 try{const result=await store.put(key,crypto.randomUUID(),{onlyIf:JSON.parse(condition)});process.send({won:!!result});}
 catch(error){process.send({error:String(error)});process.exitCode=1;}
 process.disconnect();
});
