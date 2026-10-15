// Only this protected Liara copy may receive synthetic acceptance writes.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration');
const access=JSON.parse(await fs.readFile(path.join(output,'copy-access.private.json'),'utf8'));
const session=JSON.parse(await fs.readFile(path.join(output,'copy-acceptance-session.private.json'),'utf8'));
assert.equal(access.origin,'https://bpa-erp-copy-20261015.liara.run');assert.equal(session.origin,access.origin);
const request=(target,options={})=>fetch(access.origin+target,{redirect:'manual',signal:AbortSignal.timeout(30000),...options});
const gate=await request('/migration-access',{method:'POST',body:new URLSearchParams({token:access.token})});assert.equal(gate.status,303);
const cookie=gate.headers.getSetCookie()[0].split(';')[0]+'; bpa_session='+session.id;
const headers={cookie};const results=[];
for(const target of ['/api/auth/me','/api/catalog','/api/users','/api/warehouses','/api/purchase-requests','/api/finance','/api/payroll','/api/module-records','/api/qc-inspections','/api/production-plans','/api/production-orders','/api/master-definitions','/api/notifications','/api/chat','/api/cleanroom-material-requests','/api/injection-weekly-plans','/api/workflow-records','/api/packaging-batches','/api/sterile-dispatches','/api/lot-traceability','/api/monthly-closing','/api/consumption-variance','/api/profile','/api/appearance','/api/daily-reports','/api/admin/roles','/api/admin/users','/api/admin/backups']){
 const response=await request(target,{headers});await response.arrayBuffer();results.push({route:target,status:response.status});assert.equal(response.status,200,'Copied-data route '+target);
}
const start=performance.now(),latencies=[];
await Promise.all(Array.from({length:8},async()=>{for(let i=0;i<10;i++){const at=performance.now(),r=await request('/api/purchase-requests',{headers});await r.arrayBuffer();assert.equal(r.status,200);latencies.push(performance.now()-at);}}));
const db=new SqliteBinding(path.join(output,'snapshot-initial/source.sqlite'),{readonly:true});
const warehouse=await db.prepare('SELECT id FROM warehouses WHERE is_active=1 LIMIT 1').first();db.close();assert.ok(warehouse);
const text='Synthetic Liara copy acceptance; no production mutation.';
const upload=await request('/api/files?kind=purchase',{method:'POST',headers:{...headers,'Content-Type':'text/plain','X-File-Name':'liara-copy-acceptance.txt'},body:text});assert.equal(upload.status,201);const {attachment}=await upload.json();
const options={method:'POST',headers:{...headers,'Content-Type':'application/json','Idempotency-Key':randomUUID()},body:JSON.stringify({action:'create',priority:'normal',notes:'آزمون انتقال لیارا؛ فقط روی کپی',items:[{itemName:'آزمون ساختگی انتقال؛ کالای واقعی نیست',quantity:1,unit:'عدد',warehouseId:warehouse.id,attachmentName:attachment.name,attachmentType:attachment.type,attachmentData:attachment.data}]})};
const created=await request('/api/purchase-requests',options);assert.equal(created.status,201);const receipt=await created.json();assert.ok(receipt.documentId);
const replay=await request('/api/purchase-requests',options);assert.equal(replay.status,201);assert.equal((await replay.json()).documentId,receipt.documentId);
const download=await request('/api/files?key='+encodeURIComponent(attachment.data.slice(3)),{headers});assert.equal(download.status,200);assert.equal(await download.text(),text);
latencies.sort((a,b)=>a-b);
const report={environment:'liara-copy',productionMutated:false,realCopiedData:true,routes:results,concurrentClients:8,concurrentRequests:80,serverErrors:0,loadMs:Math.round(performance.now()-start),p95Ms:Math.round(latencies[Math.ceil(latencies.length*.95)-1]),copyPurchaseUploadIdempotencyAndDownload:true,at:new Date().toISOString()};
await fs.writeFile(path.join(output,'live-copy-acceptance.json'),JSON.stringify(report,null,2));
await fs.writeFile(path.join(output,'copy-persistence.private.json'),JSON.stringify({sessionId:session.id,attachment:attachment.data,text,documentId:receipt.documentId}),{mode:0o600});
console.log(JSON.stringify({...report,routes:results.length}));
