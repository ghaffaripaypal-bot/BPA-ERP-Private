import test from 'node:test';import assert from 'node:assert/strict';
import {authorizeOutput} from '../app/lib/access-output-client.mjs';
test('header output authorizes every visible owning subsection, including an open cardex',async()=>{
 const previous=globalThis.document,calls=[];
 globalThis.document={querySelector:()=>({getAttribute:()=> 'warehouse:stock'}),querySelectorAll:()=>['warehouse:stock','warehouse:history'].map(scope=>({getClientRects:()=>[{}],closest:()=>({getAttribute:()=>scope})}))};
 try{
  const fetcher=async url=>{calls.push(new URL(url,'http://local').searchParams.get('scope'));return new Response('{}',{status:url.includes('history')?403:200});};
  await assert.rejects(()=>authorizeOutput('export',undefined,fetcher));assert.deepEqual(calls,['warehouse:stock','warehouse:history']);
  calls.length=0;await assert.rejects(()=>authorizeOutput('export','warehouse:history',fetcher));assert.deepEqual(calls,['warehouse:history']);
 }finally{globalThis.document=previous;}
});
