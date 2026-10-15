// All mutations below target disposable copies of the exported snapshot only.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,createHash,randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {FileBucket} from '../deployment/node-host/files.mjs';
import {createHost} from '../deployment/node-host/http.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration');
const context=path.join(output,'copy-context'),testDirectory=await fs.mkdtemp(path.join(output,'local-test-'));
await fs.copyFile(path.join(context,'seed/source.sqlite'),path.join(testDirectory,'erp.sqlite'));
await fs.cp(path.join(context,'seed/objects'),path.join(testDirectory,'objects'),{recursive:true});
const db=new SqliteBinding(path.join(testDirectory,'erp.sqlite')),files=new FileBucket(path.join(testDirectory,'objects'));
const {env}=await import('../output/liara-migration/copy-context/environment.mjs');Object.assign(env,{DB:db,BPA_FILES:files,BPA_ENVIRONMENT:'liara-copy'});
const {routes}=await import('../output/liara-migration/copy-context/routes.mjs');
const session=randomBytes(32).toString('hex');await db.prepare("INSERT INTO app_sessions(id,user_id,expires_at) VALUES(?, 'usr-milad-zamani',datetime('now','+1 hour'))").bind(session).run();
const gateToken=randomBytes(24).toString('hex');
const server=createHost({routes,publicDirectory:path.join(context,'public'),origin:'http://localhost',environment:'liara-copy',gateHash:createHash('sha256').update(gateToken).digest('hex'),gateSecret:randomBytes(32).toString('hex')});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port,originalFetch=globalThis.fetch;
// All API handler outbound fetches are blocked; the test client uses its saved fetch.
globalThis.fetch=async()=>{throw Error('COPY_EXTERNAL_NETWORK_DISABLED');};
const request=(url,options={})=>originalFetch(base+url,{redirect:'manual',...options});
const results=[];
try{
 const gate=await request('/migration-access',{method:'POST',body:new URLSearchParams({token:gateToken})});assert.equal(gate.status,303);
 const cookie=gate.headers.getSetCookie()[0].split(';')[0]+'; bpa_session='+session;
 for(const target of ['/api/auth/me','/api/catalog','/api/users','/api/warehouses','/api/purchase-requests','/api/finance','/api/payroll','/api/module-records','/api/qc-inspections','/api/production-plans','/api/production-orders','/api/master-definitions','/api/notifications','/api/chat','/api/cleanroom-material-requests','/api/injection-weekly-plans','/api/workflow-records','/api/packaging-batches','/api/sterile-dispatches','/api/lot-traceability','/api/monthly-closing','/api/consumption-variance','/api/profile','/api/appearance','/api/daily-reports','/api/admin/roles','/api/admin/users','/api/admin/backups']){
  const response=await request(target,{headers:{cookie}});await response.arrayBuffer();results.push({route:target,status:response.status});
 }
 assert.equal(results.filter(result=>result.status>=500).length,0,'A real copied-data route failed; inspect aggregate statuses');
 assert.equal(results.filter(result=>result.status!==200).length,0,'A requested read did not succeed');
 const text='Synthetic migration acceptance; copy only.';
 const upload=await request('/api/files?kind=purchase',{method:'POST',headers:{cookie,'Content-Type':'text/plain','X-File-Name':'migration-acceptance.txt'},body:text});assert.equal(upload.status,201);const {attachment}=await upload.json();
 const warehouse=await db.prepare('SELECT id FROM warehouses WHERE is_active=1 LIMIT 1').first();assert.ok(warehouse);
 const body={action:'create',priority:'normal',notes:'آزمون انتقال؛ فقط در کپی',items:[{itemName:'آزمون ساختگی انتقال؛ کالای واقعی نیست',quantity:1,unit:'عدد',warehouseId:warehouse.id,attachmentName:attachment.name,attachmentType:attachment.type,attachmentData:attachment.data}]};
 const options={method:'POST',headers:{cookie,'Content-Type':'application/json','Idempotency-Key':randomUUID()},body:JSON.stringify(body)};
 const created=await request('/api/purchase-requests',options);assert.equal(created.status,201);const receipt=await created.json();assert.ok(receipt.documentId);
 const replay=await request('/api/purchase-requests',options);assert.equal(replay.status,201);assert.equal((await replay.json()).documentId,receipt.documentId);
 const download=await request('/api/files?key='+encodeURIComponent(attachment.data.slice(3)),{headers:{cookie}});assert.equal(download.status,200);assert.equal(await download.text(),text);
 const shell=await request('/',{headers:{cookie}});const html=await shell.text();assert.equal(shell.status,200);assert.ok(!html.includes('avancosmetics.com/bpa-erp-assets'));
 const objectList=await files.list({prefix:'profiles/'});let privateFileVerified=false;
 if(objectList.objects.length){const item=objectList.objects[0],response=await request('/api/files?key='+encodeURIComponent(item.key),{headers:{cookie}});assert.equal(response.status,200);const received=Buffer.from(await response.arrayBuffer()),expected=Buffer.from(await(await files.get(item.key)).arrayBuffer());assert.equal(createHash('sha256').update(received).digest('hex'),createHash('sha256').update(expected).digest('hex'));privateFileVerified=true;}
 const report={environment:'local-copy',productionMutated:false,externalNetwork:false,routes:results,privateFileVerified,copyPurchaseUploadAndIdempotency:true,at:new Date().toISOString()};
 await fs.writeFile(path.join(output,'local-copy-test.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({routes:results.length,serverErrors:0,privateFileVerified,productionMutated:false}));
}finally{globalThis.fetch=originalFetch;await new Promise(resolve=>server.close(resolve));db.close();}
