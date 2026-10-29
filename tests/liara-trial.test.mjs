import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {startTrial,assetService} from '../tools/liara-trial/server.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
test('isolated Liara trial: real runtime, login, APIs and private files use only synthetic local storage',async t=>{
 const directory=path.join(root,'output/liara-trial/context');
 if(!fs.existsSync(path.join(directory,'manifest.json'))){t.skip('Run tools/liara-trial/prepare.mjs after a validated release build');return;}
 const data=fs.mkdtempSync(path.join(os.tmpdir(),'bpa-liara-test-'));
 let mf=await startTrial({directory,host:'127.0.0.1',port:0,data});
 t.after(async()=>{await mf.dispose();fs.rmSync(data,{recursive:true,force:true});});
 const request=(url,init)=>{
  const headers=new Headers(init?.headers);
  if(init?.method&&!['GET','HEAD'].includes(init.method.toUpperCase()))headers.set('Origin','https://trial.local');
  return mf.dispatchFetch('https://trial.local'+url,{...init,headers});
 };
 const db=await mf.getD1Database('DB');
 const credentials=JSON.parse(fs.readFileSync(path.join(root,'output/liara-trial/credentials.json')));
 let cookie;
 await t.test('public shell is self-contained, marked trial, and unauthenticated API access is denied',async()=>{
  const r=await request('/'),html=await r.text();assert.equal(r.status,200);assert.match(html,/آزمایش مستقل لیارا/);
  assert.doesNotMatch(html,/(?:src|href)=["']https:\/\/(?:avancosmetics\.com|[^/]+\.workers\.dev)/);
  assert.equal((await request('/api/auth/me')).status,401);
  assert.equal((await request('/api/purchase-requests')).status,401);
  const info=await(await request('/api/liara-trial-info')).json();assert.equal(info.productionData,false);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM factory_users').first()).n,1);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM purchase_requests').first()).n,0);
 });
 await t.test('correct identity and random trial PIN establish a secure session',async()=>{
  const init={method:'POST',headers:{'Content-Type':'application/json'}};
  assert.equal((await request('/api/auth/login',{...init,body:JSON.stringify({identity:'no-such-trial-user',pin:credentials.pin})})).status,401);
  const r=await request('/api/auth/login',{...init,body:JSON.stringify({identity:credentials.username,pin:credentials.pin})});
  assert.equal(r.status,200);const user=(await r.json()).user;assert.equal(user.displayName,'مدیر آزمایشی لیارا');
  const setCookie=r.headers.get('set-cookie');assert.match(setCookie,/HttpOnly/);assert.match(setCookie,/Secure/);cookie=setCookie.split(';')[0];
  for(const url of ['/api/auth/me','/api/purchase-requests','/api/warehouses','/api/module-records']){
   const r=await request(url,{headers:{Cookie:cookie}});assert.equal(r.status,200,url+' '+await r.text());
  }
 });
 await t.test('a synthetic attachment can be saved and read, and stays private',async()=>{
  const body='Liara isolated attachment fixture';
  const r=await request('/api/files?kind=purchase',{method:'POST',headers:{Cookie:cookie,'Content-Type':'text/plain','Content-Length':String(Buffer.byteLength(body)),'X-File-Name':'trial-fixture.txt'},body});
  assert.equal(r.status,201);const {attachment}=await r.json();assert.ok(attachment.data.startsWith('r2:attachments/purchase/'));
  const url='/api/files?key='+encodeURIComponent(attachment.data.slice(3));
  assert.equal((await request(url)).status,401);
  const downloaded=await request(url,{headers:{Cookie:cookie}});assert.equal(downloaded.status,200);assert.equal(await downloaded.text(),body);
  await db.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('TRIAL-CATALOG','TRIAL-CATALOG','قلم آزمایشی بدون مصرف کارخانه','عدد')").run();
  const purchase={action:'create',priority:'normal',notes:'صرفاً دادهٔ ساختگی آزمون محلی',items:[{catalogItemId:'TRIAL-CATALOG',itemName:'قلم آزمایشی بدون مصرف کارخانه',quantity:1,unit:'عدد',warehouseId:'TRIAL-WH',attachmentName:attachment.name,attachmentType:attachment.type,attachmentData:attachment.data}]};
  const init={method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json','Idempotency-Key':'LIARA-TRIAL-LOCAL-PURCHASE-0001'},body:JSON.stringify(purchase)};
  const saved=await request('/api/purchase-requests',init);assert.equal(saved.status,201,await saved.text());
  const replay=await request('/api/purchase-requests',init);assert.equal(replay.status,201);assert.equal(replay.headers.get('Idempotency-Status'),'replayed');
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM purchase_requests').first()).n,1);
 });
 await t.test('SMS recovery is unavailable and test storage persists after runtime restart',async()=>{
  assert.equal((await request('/api/auth/pin-recovery',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,403);
  await mf.dispose();mf=await startTrial({directory,host:'127.0.0.1',port:0,data});
  const restarted=await mf.getD1Database('DB');assert.equal((await restarted.prepare('SELECT COUNT(*) n FROM factory_users').first()).n,1);
  assert.equal((await restarted.prepare('SELECT COUNT(*) n FROM purchase_requests').first()).n,1);
  assert.equal((await request('/api/auth/me',{headers:{Cookie:cookie}})).status,200);
 });
});
test('static service cannot disclose bootstrap, credentials, server code or hidden files',async()=>{
 const read=assetService(path.join(root,'output/liara-trial/context/public'));
 for(const url of ['/bootstrap.json','/credentials.json','/server/worker.js','/%2e%2e%2fbootstrap.json','/.env','/%5c..%5cbootstrap.json']){
  assert.equal((await read(new Request('https://trial.local'+url))).status,404,url);
 }
});
