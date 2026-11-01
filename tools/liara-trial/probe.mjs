// A bounded live acceptance probe for this isolated trial only. Never production.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../../',import.meta.url));
const base='https://bpa-erp-trial-20261015.liara.run';
const output=path.join(root,'output/liara-trial');
const context=path.join(output,'context');
const manifest=JSON.parse(fs.readFileSync(path.join(context,'manifest.json'),'utf8'));
const credentials=JSON.parse(fs.readFileSync(path.join(output,'credentials.json'),'utf8'));
const mode=process.argv[2]||'create';
if(!['create','after-restart','assets','session-restart'].includes(mode))throw Error('Unsupported trial probe');
const report={base,version:manifest.version,mode,at:new Date().toISOString(),checks:[],requests:[]};
const request=async(url,options={})=>{
 const start=performance.now();
 const response=await fetch(base+url,{...options,redirect:'error',signal:AbortSignal.timeout(20000)});
 report.requests.push({path:url.split('?')[0],status:response.status,ms:Math.round(performance.now()-start)});
 return response;
};
try {
 const info=await(await request('/api/liara-trial-info')).json();
 assert.equal(info.environment,'liara-trial');assert.equal(info.productionData,false);assert.equal(info.version,manifest.version);
 report.checks.push('Independent trial identity and version');
 assert.equal((await request('/api/auth/me')).status,401);
 assert.equal((await request('/api/purchase-requests')).status,401);
 report.checks.push('Anonymous operational requests denied');
 if(mode==='assets') {
  const publicRoot=path.join(context,'public');
  const files=[];
  const walk=folder=>{for(const entry of fs.readdirSync(folder,{withFileTypes:true})){const name=path.join(folder,entry.name);if(entry.isDirectory())walk(name);else if(/\.(?:js|css|ttf|png)$/.test(entry.name))files.push(name);}};
  walk(publicRoot);
  const batches=[];
  for(let round=0;round<5;round++) {
   const start=performance.now();
   for(let i=0;i<files.length;i+=6)await Promise.all(files.slice(i,i+6).map(async file=>{
    const url='/'+path.relative(publicRoot,file).replaceAll(path.sep,'/');
    const response=await request(url);assert.equal(response.status,200);
    const body=Buffer.from(await response.arrayBuffer());
    assert.equal(createHash('sha256').update(body).digest('hex'),createHash('sha256').update(fs.readFileSync(file)).digest('hex'),url);
   }));
   batches.push(Math.round(performance.now()-start));
  }
  report.assets={files:files.length,rounds:5,completed:files.length*5,batchMs:batches};
  report.checks.push('Repeated concurrent public asset downloads match original bytes');
 } else {
  const login=await request('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({identity:credentials.username,pin:credentials.pin})});
  assert.equal(login.status,200);
  const session=login.headers.get('set-cookie');assert.match(session,/HttpOnly/);assert.match(session,/Secure/);
  const headers={Cookie:session.split(';')[0]};
  const who=await(await request('/api/auth/me',{headers})).json();assert.equal(who.user.displayName,'مدیر آزمایشی لیارا');
  for(const url of ['/api/warehouses','/api/module-records'])assert.equal((await request(url,{headers})).status,200,url);
  report.checks.push('Secure trial login and operational API reads');
  if(mode==='session-restart') {
   console.log('Trial session established. Restart the isolated app now; no credentials are logged.');
   report.sessionStatuses=[];
   for(let i=0;i<12;i++) {
    await new Promise(resolve=>setTimeout(resolve,2500));
    try{report.sessionStatuses.push((await request('/api/auth/me',{headers})).status);}catch{report.sessionStatuses.push('unavailable');}
   }
   assert.equal(report.sessionStatuses.includes(401),false,'An established session was lost during restart');
   assert.equal(report.sessionStatuses.at(-1),200);
   report.checks.push('The same authenticated session survived a live restart');
  }
  if(mode==='create') {
   assert.equal(fs.existsSync(path.join(output,'synthetic-receipt.json')),false,'Trial fixture already exists; use after-restart mode');
   const text='BPA isolated Liara trial, no factory data.';
   const upload=await request('/api/files?kind=purchase',{method:'POST',headers:{...headers,'Content-Type':'text/plain','X-File-Name':'liara-trial.txt'},body:text});
   assert.equal(upload.status,201);const {attachment}=await upload.json();
   const body={action:'create',priority:'normal',notes:'آزمون ساختگی لیارا؛ فاقد اثر بر کارخانه',items:[{itemName:'آزمون مستقل لیارا؛ کالای واقعی نیست',quantity:1,unit:'عدد',warehouseId:'TRIAL-WH',attachmentName:attachment.name,attachmentType:attachment.type,attachmentData:attachment.data}]};
   const options={method:'POST',headers:{...headers,'Content-Type':'application/json','Idempotency-Key':randomUUID()},body:JSON.stringify(body)};
   const created=await request('/api/purchase-requests',options);assert.equal(created.status,201);const result=await created.json();assert.ok(result.documentId);
   fs.writeFileSync(path.join(output,'synthetic-receipt.json'),JSON.stringify({id:result.documentId,file:attachment.data,text,createdAt:report.at},null,2));
   const replay=await request('/api/purchase-requests',options);assert.equal(replay.status,201);assert.equal((await replay.json()).documentId,result.documentId);
   report.checks.push('One synthetic purchase and attachment, replay does not duplicate');
  }
  const receipt=JSON.parse(fs.readFileSync(path.join(output,'synthetic-receipt.json'),'utf8'));
  const history=await(await request('/api/purchase-requests',{headers})).json();
  assert.equal(history.requests.filter(row=>row.id===receipt.id).length,1);
  const url='/api/files?key='+encodeURIComponent(receipt.file.slice(3));
  assert.equal((await request(url)).status,401);
  const download=await request(url,{headers});assert.equal(download.status,200);assert.equal(await download.text(),receipt.text);
  assert.equal((await request('/api/auth/pin-recovery',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,403);
  for(const name of ['/bootstrap.json','/credentials.json','/server.mjs','/.env'])assert.equal((await request(name)).status,404);
  report.checks.push('Private attachment, receipt history, disabled SMS and hidden bootstrap');
  if(mode==='after-restart')report.checks.push('Synthetic purchase and private file survived container restart');
 }
 report.ok=true;
} catch(error){report.ok=false;report.error=error.message;process.exitCode=1;}
finally{credentials.pin='';fs.writeFileSync(path.join(output,'live-'+mode+'.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({mode,ok:report.ok,checks:report.checks,assets:report.assets,error:report.error}));}
