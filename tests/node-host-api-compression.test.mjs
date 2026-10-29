import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';import {gunzipSync} from 'node:zlib';import {createHost} from '../deployment/node-host/http.mjs';
const wire=(port,path,encoding='gzip',cookie='a')=>new Promise((resolve,reject)=>{http.get({hostname:'127.0.0.1',port,path,headers:{'Accept-Encoding':encoding,cookie}},r=>{const chunks=[];r.on('data',x=>chunks.push(x));r.on('end',()=>resolve({status:r.statusCode,headers:r.headers,bytes:Buffer.concat(chunks)}));}).on('error',reject);});
test('large warehouse/payroll JSON compresses per request, preserves masked content and access failures without shared cache',async t=>{
 const payload=who=>JSON.stringify({who,iban:'IR••••1234',rows:Array.from({length:1000},(_,i)=>({id:i,label:'داده آزمون'}))});
 const handler=async req=>req.headers.get('cookie')==='denied'?Response.json({error:'denied'},{status:403}):new Response(payload(req.headers.get('cookie')),{headers:{'Content-Type':'application/json','Vary':'Cookie','Set-Cookie':'session=unchanged; HttpOnly'}});
 const host=createHost({routes:Object.fromEntries(['/api/payroll','/api/warehouses','/api/other'].map(p=>[p,{GET:handler}])),publicDirectory:'.',origin:'http://localhost',environment:'liara-production'});await new Promise(r=>host.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>host.close(r)));const port=host.address().port;
 for(const path of ['/api/payroll','/api/warehouses']){const a=await wire(port,path);assert.equal(a.headers['content-encoding'],'gzip');assert.ok(a.bytes.length<Buffer.byteLength(payload('a'))/4);assert.equal(gunzipSync(a.bytes).toString(),payload('a'));assert.equal(a.headers['cache-control'],'no-store');assert.match(a.headers.vary,/Cookie/);assert.match(a.headers.vary,/Accept-Encoding/);assert.match(a.headers['set-cookie'][0],/HttpOnly/);
 const b=await wire(port,path,'gzip','b');assert.equal(gunzipSync(b.bytes).toString(),payload('b'));
 const plain=await wire(port,path,'gzip;q=0, *;q=1');assert.equal(plain.headers['content-encoding'],undefined);assert.equal(plain.bytes.toString(),payload('a'));
 const denied=await wire(port,path,'gzip','denied');assert.equal(denied.status,403);assert.equal(denied.headers['content-encoding'],undefined);assert.deepEqual(JSON.parse(denied.bytes),{error:'denied'});}
 assert.equal((await wire(port,'/api/other')).headers['content-encoding'],undefined);
});
