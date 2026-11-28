import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { FileBucket } from '../deployment/node-host/files.mjs';
import { erpAssistantFixture } from './fixtures/erp-assistant-data.mjs';

async function fixture(t) {
  const directory=await mkdtemp(join(tmpdir(),'bpa-assistant-counter-fixture-'));
  t.after(async()=>{
    assert.equal(dirname(directory),resolve(tmpdir()));
    assert.match(basename(directory),/^bpa-assistant-counter-fixture-/);
    await rm(directory,{recursive:true,force:true,maxRetries:10,retryDelay:50});
  });
  const source=erpAssistantFixture();
  t.after(()=>source.close());
  const store=new FileBucket(directory);
  await store.init();
  const { createAssistantUsage, assistantCaps }=source.load(new URL('../app/server/erp-assistant-usage.ts',import.meta.url));
  const { takeConditionalLease }=source.load(new URL('../app/api/v1/_phase1-policy.ts',import.meta.url));
  return { store, directory, createAssistantUsage, assistantCaps, takeConditionalLease };
}
const signal=new AbortController().signal;

test('usage leases persist on FileBucket, enforce separate windows and avoid recording questions or actors', async t=>{
  const {store,directory,createAssistantUsage,assistantCaps}=await fixture(t);
  assert.deepEqual(assistantCaps({}),{account:12,shared:60});
  assert.equal(assistantCaps({BPA_ERP_ASSISTANT_ACCOUNT_LIMIT:'61'}),undefined);
  const limits={account:2,shared:3};
  const quota=createAssistantUsage(store,limits);
  const reopened=createAssistantUsage(new FileBucket(directory),limits);
  await quota.reserve('user-one',signal);
  await reopened.reserve('user-one',signal);
  await assert.rejects(reopened.reserve('user-one',signal),error=>error.code==='ASSISTANT_ACCOUNT_LIMIT');
  await reopened.reserve('user-two',signal);
  await assert.rejects(quota.reserve('user-three',signal),error=>error.code==='ASSISTANT_SHARED_LIMIT');
  const global=await store.list({prefix:'erp-assistant/rate/shared/'});
  assert.equal(global.objects.length,3);
  const stored=await store.list({prefix:'erp-assistant/rate/'});
  for(const object of stored.objects){
    assert.doesNotMatch(object.key,/user-one|user-two|user-three/);
    const body=await (await store.get(object.key)).json();
    assert.deepEqual(Object.keys(body).sort(),['lease','usedAt']);
  }
});

test('concurrent assistant turns never exceed persistent shared limit', async t=>{
  const {store,directory,createAssistantUsage}=await fixture(t);
  const reservations=await Promise.allSettled(Array.from({length:7},(_,index)=>
    createAssistantUsage(new FileBucket(directory),{account:2,shared:3}).reserve('synthetic-'+index,signal)));
  assert.equal(reservations.filter(result=>result.status==='fulfilled').length,3);
  assert.equal(reservations.filter(result=>result.status==='rejected'&&result.reason.code==='ASSISTANT_SHARED_LIMIT').length,4);
  assert.equal((await store.list({prefix:'erp-assistant/rate/shared/'})).objects.length,3);
});


test('lower cap conservatively honors prior leases until their rolling window ends', async t=>{
  const {store,takeConditionalLease}=await fixture(t);
  const prefix='erp-assistant/rate/shared/';
  await store.put(prefix+'5.json','{}',{customMetadata:{usedAt:'1000'}});
  assert.deepEqual(await takeConditionalLease(store,prefix,{limit:2,windowMs:5000,now:4500}),
    {allowed:false,retryAfter:2});
  assert.deepEqual(await takeConditionalLease(store,prefix,{limit:2,windowMs:5000,now:6000}),
    {allowed:true,retryAfter:0});
});
