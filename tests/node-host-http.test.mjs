import test from 'node:test';

test('Push worker is served as JavaScript with explicit no-store and root scope',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-sw-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));await fs.writeFile(path.join(directory,'sw.js'),'/* synthetic worker */');
 const server=createHost({routes:{},publicDirectory:directory,origin:'http://localhost',environment:'liara-production'});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const r=await fetch('http://127.0.0.1:'+server.address().port+'/sw.js');assert.match(r.headers.get('content-type'),/javascript/);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(r.headers.get('service-worker-allowed'),'/');
});
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {createHost} from '../deployment/node-host/http.mjs';
import {OperationBarrier} from '../deployment/node-host/barrier.mjs';
test('copy host gates assets and APIs, rejects cross-origin mutations, preserves cookies and hides private paths',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-http-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 await fs.writeFile(path.join(directory,'index.html'),'<h1>synthetic ERP</h1>');
 await fs.writeFile(path.join(directory,'.private'),'secret');
 const token=randomBytes(24).toString('hex');let called=0;
 const server=createHost({routes:{'/api/test':{POST:async()=>{called++;return new Response('ok',{headers:[['Set-Cookie','one=1; HttpOnly'],['Set-Cookie','two=2; HttpOnly']]});}}},publicDirectory:directory,origin:'http://localhost',environment:'liara-copy',gateHash:createHash('sha256').update(token).digest('hex'),gateSecret:randomBytes(32).toString('hex')});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port,request=(url,options={})=>fetch(base+url,{redirect:'manual',...options});
 assert.equal((await request('/')).status,303);assert.equal((await request('/api/test',{method:'POST'})).status,401);assert.equal(called,0);
 assert.equal((await request('/migration-access',{method:'POST',body:'token=bad'})).status,403);
 const gate=await request('/migration-access',{method:'POST',body:new URLSearchParams({token})});assert.equal(gate.status,303);
 const cookie=gate.headers.getSetCookie()[0].split(';')[0];
 assert.match(await (await request('/',{headers:{cookie}})).text(),/synthetic ERP/);
 assert.equal((await request('/api/test',{method:'POST',headers:{cookie,Origin:'https://other.invalid'}})).status,403);assert.equal(called,0);
 const response=await request('/api/test',{method:'POST',headers:{cookie,Origin:'http://localhost'}});assert.equal(response.status,200);assert.equal(response.headers.getSetCookie().length,2);assert.equal(called,1);
 assert.equal((await request('/.private',{headers:{cookie}})).status,404);
 assert.equal((await request('/private-config.json',{headers:{cookie}})).status,404);
 assert.equal((await request('/api/auth/pin-recovery',{method:'POST',headers:{cookie}})).status,403);
 assert.throws(()=>createHost({routes:{},publicDirectory:directory,origin:'http://localhost',environment:'liara-copy'}),/COPY_GATE_REQUIRED/);
});
test('production maintenance blocks GET side effects and real API operations wait for an exclusive snapshot',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-production-http-'));await fs.writeFile(path.join(directory,'index.html'),'maintenance shell');t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 let calls=0;
 const routes={'/api/test':{GET:async()=>{calls++;return Response.json({ok:true});}}};
 const closed=createHost({routes,publicDirectory:directory,origin:'http://localhost',environment:'liara-production',maintenance:true});await new Promise(resolve=>closed.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>closed.close(resolve)));
 const closedBase='http://127.0.0.1:'+closed.address().port;
 assert.equal((await fetch(closedBase+'/api/test')).status,503);assert.equal(calls,0);assert.equal((await fetch(closedBase+'/')).status,200);
 const barrier=new OperationBarrier(),active=createHost({routes,publicDirectory:directory,origin:'http://localhost',environment:'liara-production',barrier});await new Promise(resolve=>active.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>active.close(resolve)));
 let release;const snapshot=barrier.exclusive(()=>new Promise(resolve=>{release=resolve;}));await Promise.resolve();
 const response=fetch('http://127.0.0.1:'+active.address().port+'/api/test');
 // A second queued operation observes that the HTTP handler has not run under the snapshot.
 assert.equal(calls,0);release();await snapshot;assert.equal((await response).status,200);assert.equal(calls,1);
});

test('public text assets negotiate gzip without changing decoded content, HEAD, identity or private API responses',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-compression-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const source='/* public synthetic asset */\n'+'.item{color:#123456}\n'.repeat(5000),name='/page-BHT74LQ9.js';
 await fs.writeFile(path.join(directory,name.slice(1)),source);await fs.writeFile(path.join(directory,'logo.png'),Buffer.alloc(3000,1));
 const server=createHost({routes:{'/api/private':{GET:async()=>Response.json({secret:'synthetic-only'})}},publicDirectory:directory,origin:'http://localhost',environment:'liara-production'});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));const base='http://127.0.0.1:'+server.address().port;
 const compressed=await fetch(base+name,{headers:{'Accept-Encoding':'gzip'}});assert.equal(compressed.headers.get('content-encoding'),'gzip');assert.match(compressed.headers.get('vary'),/Accept-Encoding/i);assert.ok(Number(compressed.headers.get('content-length'))<Buffer.byteLength(source)/4);assert.equal(await compressed.text(),source);assert.match(compressed.headers.get('cache-control'),/immutable/);
 const identity=await fetch(base+name,{headers:{'Accept-Encoding':'gzip;q=0, *;q=1'}});assert.equal(identity.headers.get('content-encoding'),null);assert.equal(await identity.text(),source);assert.match(identity.headers.get('vary'),/Accept-Encoding/i);
 const head=await fetch(base+name,{method:'HEAD',headers:{'Accept-Encoding':'gzip'}});assert.equal(head.headers.get('content-encoding'),'gzip');assert.equal(head.headers.get('content-length'),compressed.headers.get('content-length'));assert.equal(await head.text(),'');
 const wildcard=await fetch(base+name,{headers:{'Accept-Encoding':'*;q=0.5'}});assert.equal(wildcard.headers.get('content-encoding'),'gzip');await wildcard.arrayBuffer();
 const api=await fetch(base+'/api/private',{headers:{'Accept-Encoding':'gzip'}});assert.equal(api.headers.get('content-encoding'),null);assert.deepEqual(await api.json(),{secret:'synthetic-only'});
 const image=await fetch(base+'/logo.png',{headers:{'Accept-Encoding':'gzip'}});assert.equal(image.headers.get('content-encoding'),null);assert.equal((await image.arrayBuffer()).byteLength,3000);
 const updated=source+'/* updated public bytes */';await fs.writeFile(path.join(directory,name.slice(1)),updated);const future=new Date(Date.now()+2000);await fs.utimes(path.join(directory,name.slice(1)),future,future);
 const refreshed=await fetch(base+name,{headers:{'Accept-Encoding':'gzip'}});assert.equal(await refreshed.text(),updated,'compressed cache invalidates after a changed artifact');
});

test('public static files get exact image and font content types, not octet-stream',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-mime-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const files={'a.webp':'image/webp','b.avif':'image/avif','c.jpg':'image/jpeg','d.jpeg':'image/jpeg','e.gif':'image/gif','f.woff2':'font/woff2','g.woff':'font/woff','h.ttf':'font/ttf','i.svg':'image/svg+xml','j.png':'image/png','K.WEBP':'image/webp','l.unknownext':'application/octet-stream'};
 for(const name of Object.keys(files))await fs.writeFile(path.join(directory,name),Buffer.alloc(64,7));
 const server=createHost({routes:{},publicDirectory:directory,origin:'http://localhost',environment:'liara-production'});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port;
 for(const [name,type] of Object.entries(files)){const response=await fetch(base+'/'+name);assert.equal(response.status,200,name);assert.equal(response.headers.get('content-type'),type,name);await response.arrayBuffer();}
});
