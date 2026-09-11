import test from 'node:test';
import assert from 'node:assert/strict';
import {createOperationClient} from '../app/lib/operation-request.mjs';
const storage = () => {const values=new Map();return {getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k),values};};
const init = (quantity=10) => ({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({quantity,item:'PRIVATE-TEST-PART'})});
const success = key => Response.json({record:{id:'TEST-ONLY'}},{status:201,headers:{'Idempotency-Key':key,'Idempotency-Status':'committed'}});
test('lost response and reload reuse the same scoped key without storing form data',async()=>{
 const store=storage(),keys=[];
 const lost=async(url,req)=>{keys.push(req.headers.get('Idempotency-Key'));throw Error('response lost');};
 await assert.rejects(createOperationClient()('/api/test',init(),'A',lost,store));
 assert.ok(!JSON.stringify([...store.values]).includes('PRIVATE-TEST-PART'));
 const client=createOperationClient();
 const result=await client('/api/test',init(),'A',async(url,req)=>{keys.push(req.headers.get('Idempotency-Key'));return success(keys.at(-1));},store);
 assert.equal(result.status,201);assert.equal(keys[0],keys[1]);assert.equal(store.values.size,0);assert.equal((await result.json()).record.id,'TEST-ONLY');
});
test('truncated success and missing acknowledgement retain the original key',async()=>{
 const client=createOperationClient(),store=storage(),keys=[];
 const truncated=async(url,req)=>{keys.push(req.headers.get('Idempotency-Key'));return new Response('{',{status:201});};
 await assert.rejects(client('/api/test',init(),'A',truncated,store));
 await assert.rejects(client('/api/test',init(),'A',async(url,req)=>{keys.push(req.headers.get('Idempotency-Key'));return Response.json({record:{id:'TEST'}},{status:201});},store));
 await client('/api/test',init(),'A',async(url,req)=>{keys.push(req.headers.get('Idempotency-Key'));return success(keys.at(-1));},store);
 assert.equal(new Set(keys).size,1);
});
test('concurrent double click sends once and both callers receive readable bodies',async()=>{
 const client=createOperationClient(),store=storage();let release,calls=0;
 const fetcher=async(url,req)=>{calls++;await new Promise(r=>release=r);return success(req.headers.get('Idempotency-Key'));};
 const one=client('/api/test',init(),'A',fetcher,store);
 while(!release)await new Promise(r=>setImmediate(r));
 const two=client('/api/test',init(),'A',fetcher,store);
 await new Promise(r=>setImmediate(r));release();
 const responses=await Promise.all([one,two]);assert.equal(calls,1);assert.deepEqual(await responses[0].json(),await responses[1].json());
});
test('uncertain changed payload is blocked, while explicit validation failure permits correction',async()=>{
 const client=createOperationClient(),store=storage();let calls=0;
 const lost=async()=>{calls++;throw Error('offline');};
 await assert.rejects(client('/api/test',init(),'A',lost,store));
 await assert.rejects(client('/api/test',init(11),'A',lost,store),/نتیجه ثبت قبلی/);assert.equal(calls,1);
 await client('/api/test',init(),'A',async(url,req)=>Response.json({error:'invalid'},{status:400,headers:{'Idempotency-Key':req.headers.get('Idempotency-Key'),'Idempotency-Status':'rejected'}}),store);
 await client('/api/test',init(11),'A',async(url,req)=>success(req.headers.get('Idempotency-Key')),store);
});
test('different accounts and endpoints cannot inherit an uncertain submission',async()=>{
 const client=createOperationClient(),store=storage(),keys=[];
 const lost=async(url,req)=>{keys.push(req.headers.get('Idempotency-Key'));throw Error('offline');};
 for(const [url,user] of [['/api/one','A'],['/api/one','B'],['/api/two','A']])await assert.rejects(client(url,init(),user,lost,store));
 assert.equal(new Set(keys).size,3);
});

test('expired login after a lost response retains the key until an authenticated replay',async()=>{
 const client=createOperationClient(),store=storage(),keys=[];
 await assert.rejects(client('/api/test',init(),'A',async(url,req)=>{keys.push(req.headers.get('Idempotency-Key'));throw Error('lost');},store));
 await client('/api/test',init(),'A',async(url,req)=>{keys.push(req.headers.get('Idempotency-Key'));return Response.json({error:'login'},{status:401});},store);
 assert.equal(store.values.size,1);
 await client('/api/test',init(),'A',async(url,req)=>{keys.push(req.headers.get('Idempotency-Key'));return success(keys.at(-1));},store);
 assert.equal(new Set(keys).size,1);assert.equal(store.values.size,0);
});

test('a confirmed transaction rejection permits changing the requested quantity',async()=>{
 const client=createOperationClient(),store=storage();
 await client('/api/test',init(),'A',async(url,req)=>Response.json({error:'stock conflict'},{status:409,headers:{'Idempotency-Key':req.headers.get('Idempotency-Key'),'Idempotency-Status':'rejected'}}),store);
 assert.equal(store.values.size,0);
 await client('/api/test',init(9),'A',async(url,req)=>success(req.headers.get('Idempotency-Key')),store);
});
