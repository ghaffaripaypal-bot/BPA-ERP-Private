import test from 'node:test';
import assert from 'node:assert/strict';
import {createOperationClient} from '../app/lib/operation-request.mjs';
import {payloadHash} from '../app/lib/operation-payload.mjs';
const storage = () => {const values=new Map();return {getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k),values};};
const init = (quantity=10) => ({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({quantity,item:'PRIVATE-TEST-PART'})});
const success = key => Response.json({record:{id:'TEST-ONLY'}},{status:201,headers:{'Idempotency-Key':key,'Idempotency-Status':'committed'}});

test('lost sterile document and closure responses can be recovered independently of stock dispatch',async()=>{
 const store=storage(),client=createOperationClient(),url='/api/sterile-dispatches';
 for(const action of ['add-document','close-case']){
  const body={action,dispatchId:'CASE-LOCAL'};
  await assert.rejects(client(url,{method:'POST',body:JSON.stringify(body)},'U',async()=>{throw Error('lost response');},store));
  const result=await client.resolvePending(url,'U',false,async target=>{
   const identity=Object.fromEntries(new URL(target,'http://local').searchParams);
   assert.equal(identity.scope,'sterile:'+action);
   return Response.json({operation:{...identity,status:'committed',documentId:'CASE-LOCAL'}});
  },store,action);
  assert.equal(result.documentId,'CASE-LOCAL');
  assert.equal(await client.getPending(url,'U',store,action),null);
 }
});
test('create and delivery have separate pending keys and action recovery clears only the selected action',async()=>{
 const store=storage(),client=createOperationClient(),url='/api/cleanroom-material-requests';
 const make=action=>({method:'POST',body:JSON.stringify({action,requestId:'REQ-A'})});
 for(const action of ['create','deliver'])await assert.rejects(client(url,make(action),'A',async()=>{throw Error('lost');},store));
 const create=await client.getPending(url,'A',store),delivery=await client.getPending(url,'A',store,'deliver');assert.notEqual(create.key,delivery.key);
 const reloaded=createOperationClient();
 const resolved=await reloaded.resolvePending(url,'A',false,async(target)=>{
   const identity=Object.fromEntries(new URL(target,'http://local').searchParams);
   assert.equal(identity.scope,'cleanroom:deliver');assert.equal(identity.payloadHash,await payloadHash({action:'deliver',requestId:'REQ-A'}));
   return Response.json({operation:{...identity,status:'committed',documentId:'REQ-A'}});
 },store,'deliver');
 assert.equal(resolved.documentId,'REQ-A');assert.equal(await reloaded.getPending(url,'A',store,'deliver'),null);assert.equal((await reloaded.getPending(url,'A',store)).key,create.key);
});
test('a pending delivery prevents another row from borrowing its key but allows another action',async()=>{
 const client=createOperationClient(),store=storage(),url='/api/warehouse-transfers';let calls=0;
 const body=(action,id)=>({method:'POST',body:JSON.stringify({action,id})});
 const lost=async()=>{calls++;throw Error('lost');};
 await assert.rejects(client(url,body('dispatch','A'),'U',lost,store));
 await assert.rejects(client(url,body('dispatch','B'),'U',lost,store),/نتیجه ثبت قبلی/);
 assert.equal(calls,1);
 const receive=await client(url,body('receive','B'),'U',async(_,request)=>success(request.headers.get('Idempotency-Key')),store);
 assert.equal(receive.status,201);assert.ok(await client.getPending(url,'U',store,'dispatch'));
});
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

const endpoint='/api/module-records';
const receipt=(url,req,state='committed')=>{const identity=req.method==='POST'?JSON.parse(req.body):Object.fromEntries(new URL(url,'http://test').searchParams);return Response.json({operation:{...identity,status:state,documentId:state==='committed'?'MOD-RECOVERED':''}});};
async function lose(client,store){await assert.rejects(client(endpoint,init(),'A',async()=>{throw Error('response lost');},store));}

test('after reload a receipt check needs no form payload and unblocks a different new document',async()=>{
 const store=storage();await lose(createOperationClient(),store);
 const client=createOperationClient();let sent;
 const result=await client.resolvePending(endpoint,'A',false,async(url,req)=>{sent={url,req};return receipt(url,req);},store);
 assert.equal(result.documentId,'MOD-RECOVERED');assert.equal(sent.req.method,'GET');assert.equal(sent.req.body,undefined);assert.ok(!JSON.stringify(sent).includes('PRIVATE-TEST-PART'));
 assert.equal(store.values.size,0);
 await client(endpoint,init(11),'A',async(url,req)=>success(req.headers.get('Idempotency-Key')),store);
});

test('unknown receipts remain pending until server cancellation is acknowledged',async()=>{
 const client=createOperationClient(),store=storage();await lose(client,store);
 const unknown=await client.resolvePending(endpoint,'A',false,(url,req)=>receipt(url,req,'unknown'),store);
 assert.equal(unknown.status,'unknown');assert.equal(store.values.size,1);
 const cancelled=await client.resolvePending(endpoint,'A',true,(url,req)=>receipt(url,req,'cancelled'),store);
 assert.equal(cancelled.status,'cancelled');assert.equal(store.values.size,0);
 await client(endpoint,init(12),'A',async(url,req)=>success(req.headers.get('Idempotency-Key')),store);
});

test('failed, truncated and mismatched recovery responses cannot clear the pending request',async()=>{
 const client=createOperationClient(),store=storage();await lose(client,store);
 for(const fetcher of [async()=>Response.json({error:'login'},{status:401}),async()=>new Response('{',{status:200}),async()=>Response.json({operation:{status:'committed',documentId:'OTHER'}}),async()=>{throw Error('offline');}]) {
  await assert.rejects(client.resolvePending(endpoint,'A',false,fetcher,store));assert.equal(store.values.size,1);
 }
 assert.equal(await client.resolvePending(endpoint,'B',false,async()=>{throw Error('must not fetch');},store),null);
});

test('recovery and document submission cannot run concurrently for the same form',async()=>{
 const client=createOperationClient(),store=storage();await lose(client,store);let release;
 const recovering=client.resolvePending(endpoint,'A',false,async(url,req)=>{await new Promise(r=>release=r);return receipt(url,req);},store);
 while(!release)await new Promise(r=>setImmediate(r));
 await assert.rejects(client(endpoint,init(),'A',async()=>{throw Error('must not fetch');},store),/در حال بررسی/);
 await assert.rejects(client.resolvePending(endpoint,'A',true,async()=>{throw Error('must not fetch');},store),/در حال بررسی/);
 release();await recovering;assert.equal(store.values.size,0);
});
test('packaging counted receipt recovers its separate packaging receive operation',async()=>{const store=storage(),client=createOperationClient(),url='/api/packaging-batches',body={method:'POST',body:JSON.stringify({action:'receive',sourceReleaseId:'Q',receivedQty:97,discrepancyReason:'PRIVATE'})};await assert.rejects(client(url,body,'usr-danesh',async()=>{throw Error('lost');},store));const reloaded=createOperationClient();const result=await reloaded.resolvePending(url,'usr-danesh',false,async target=>{const identity=Object.fromEntries(new URL(target,'http://local').searchParams);assert.equal(identity.scope,'packaging:receive');return Response.json({operation:{...identity,status:'committed',documentId:'Q'}});},store,'receive');assert.equal(result.documentId,'Q');assert.equal(await reloaded.getPending(url,'usr-danesh',store,'receive'),null);});

test('cleanroom update pending records the request id so another document can ignore that recovery', async () => {
  const store=storage(),client=createOperationClient(),url='/api/cleanroom-material-requests';
  await assert.rejects(client(url,{method:'POST',body:JSON.stringify({action:'update',requestId:'REQ-1'})},'U',async()=>{throw Error('lost');},store));
  const pending=await client.getPending(url,'U',store,'update');
  assert.equal(pending.documentId,'REQ-1');
  assert.notEqual(pending.documentId,'REQ-2');
});
test('production edit recovery stays with the matching record, including after a reload',async()=>{
 const store=storage(),client=createOperationClient(),url='/api/module-records';
 await assert.rejects(client(url,{method:'POST',body:JSON.stringify({id:'record-A',action:'update'})},'U',async()=>{throw Error('lost');},store));
 const reloaded=createOperationClient();
 const receipt=async target=>Response.json({operation:{...Object.fromEntries(new URL(target,'http://local').searchParams),status:'committed',documentId:'record-A'}});
 assert.equal(await reloaded.resolvePending(url,'U',false,()=>assert.fail('unrelated receipt requested'),store,'update','record-B'),null);
 assert.ok(await reloaded.getPending(url,'U',store,'update'));
 assert.equal((await reloaded.resolvePending(url,'U',false,receipt,store,'update','record-A')).documentId,'record-A');
});
