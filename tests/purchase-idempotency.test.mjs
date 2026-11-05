import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import vm from "node:vm";
import ts from "typescript";
import { createOperationClient } from "../app/lib/operation-request.mjs";
import { beginOperation } from "../app/lib/operation-guard.mjs";
import { purchaseSmsNotice } from "../app/lib/purchase-sms-result.mjs";
import { markFormCommitted } from "../app/lib/form-draft-events.mjs";

const componentUrl = new URL("../app/components/workspaces/PurchaseView.tsx", import.meta.url);
const routeUrl = new URL("../app/api/purchase-requests/route.ts", import.meta.url);
const migrationUrl = new URL("../drizzle/0044_controlled_runtime_schema.sql", import.meta.url);
function compile(source, modules = {}, globals = {}) {
  const compiledModule = {exports:{}};
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
    {module: compiledModule,exports:compiledModule.exports,require:id=>{assert.ok(id in modules,'Unexpected import '+id);return modules[id];},Request,Response,URL,crypto,console,Error,Date,Intl,...globals});
  return compiledModule.exports;
}

async function within(promise,milliseconds,message){
  let timer;
  try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(typeof message==='function'?message():message)),milliseconds);})]);}
  finally{clearTimeout(timer);}
}

test("UX-002 refreshes committed purchase state before attempting the client relay", {timeout:20000}, async () => {
  const source = await readFile(componentUrl, "utf8");
  const submit = source.slice(source.indexOf("const submit = async"), source.indexOf("const changeStatus"));
  assert.match(submit, /operationFetch\("\/api\/purchase-requests"/);
  assert.match(submit, /currentUser\.id/);
  assert.doesNotMatch(submit, /createIdempotencyKeyRef|idempotencyKey:/,'Do not add a second guard beside operationFetch');
  assert.match(source, /OperationRecovery[\s\S]*endpoint="\/api\/purchase-requests"/);
  for (const refreshFails of [false,true]) {
    const events=[],messages=[],errors=[];let releaseRelay,relayStarted;
    const started = new Promise(resolve=>{relayStarted=resolve;});
    const execute=compile('module.exports = '+submit.slice('const submit = '.length),{}, {
      saving:false,uploading:0,createReviewIssues:[],rows:[],emptyItem:{},currentUser:{id:'LOCAL-A'},
      FormData:class {get(){return ''; }},
      setCreateQuantityServerErrors(){},focusReviewTarget(){},setError:value=>errors.push(value),
      setSaving:value=>events.push(value?'saving':'released'),setMessage:value=>messages.push(value),
      setShowForm:value=>events.push(value?'opened':'closed'),setRows(){},markFormSaved:()=>events.push('saved'),
      purchaseQuantity:Number,purchaseReceiptQuantity:Number,purchaseSmsNotice,markFormCommitted,
      operationFetch:async()=>Response.json({documentId:'LOCAL-PR',purchaseRequest:{id:'LOCAL-PR',requestNo:'LOCAL-1'},relayRequest:{local:true}}),
      acceptCommitted:()=>events.push('accepted'),
      onChanged:async()=>{events.push('refresh');if(refreshFails)throw Error('local list offline');},
      deliverSignedSmsRelay:async()=>{events.push('relay');relayStarted();await new Promise(resolve=>{releaseRelay=resolve;});throw Error('local relay failed');},
    });
    const submittedForm=new EventTarget();
    submittedForm.addEventListener("bpa:form-committed",()=>events.push("draft-committed"));
    const running=execute({preventDefault(){},currentTarget:submittedForm});
    try {
      await within(started,5000,()=>`Client relay did not start; events=${JSON.stringify(events)}; errors=${JSON.stringify(errors)}`);
      assert.ok(events.indexOf('refresh')>=0&&events.indexOf('refresh')<events.indexOf('relay'),JSON.stringify(events));
      assert.ok(events.indexOf('released')>=0&&events.indexOf('released')<events.indexOf('relay'),'Committed form unlocks before slow relay');
      assert.ok(events.includes('closed'));assert.ok(events.includes('saved'));
      assert.ok(events.includes('draft-committed'),'The real success event reaches the submitted form before relay');
    } finally {releaseRelay?.();await running;}
    assert.deepEqual(errors,[''],'Relay/list failure must not turn committed create into a failed form');
    assert.ok(messages.some(value=>typeof value==='function'||String(value).includes('ثبت شد')));
  }
  // The existing operation client, rather than a new component-local key, owns double-click deduplication.
  const client=createOperationClient(),values=new Map(),storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const init={method:'POST',body:JSON.stringify({action:'create',items:[]})};let calls=0,release;
  const fetcher=async(_,request)=>{calls++;await new Promise(resolve=>{release=resolve;});return Response.json({documentId:'LOCAL-PR'},{status:201,headers:{'Idempotency-Key':request.headers.get('Idempotency-Key'),'Idempotency-Status':'committed'}});};
  const one=client('/api/purchase-requests',init,'LOCAL-A',fetcher,storage);
  const releaseDeadline=Date.now()+5000;
  while(!release&&Date.now()<releaseDeadline)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(typeof release,"function","Guarded transport must start within the bounded local fixture");
  const two=client('/api/purchase-requests',init,'LOCAL-A',fetcher,storage);release();
  const responses=await Promise.all([one,two]);assert.equal(calls,1);assert.deepEqual(await responses[0].json(),await responses[1].json());assert.equal(values.size,0);
});


test('purchase new-form opening preserves rejected drafts and reveals only the committed visible form',async()=>{
  const source=await readFile(componentUrl,'utf8');
  const open=source.slice(source.indexOf('const openNewRequest = () =>'),source.indexOf('const uploadLineAttachment'));
  assert.doesNotMatch(open,/requestAnimationFrame|getElementById/);
  assert.match(source,/useEffect\(\(\) => \{\s*if \(!showForm\) return;\s*revealNewRequestForm\(\);\s*\}, \[showForm, revealNewRequestForm\]\)/);
  assert.match(source,/!element\.matches\(":disabled"\) && element\.getClientRects\(\)\.length > 0/);
  for(const scenario of [{allow:false,showForm:false},{allow:true,showForm:false},{allow:true,showForm:true}]){
    const events=[];
    const execute=compile('module.exports = '+open.slice('const openNewRequest = '.length),{}, {
      saving:false,uploading:0,showForm:scenario.showForm,editingRequest:null,emptyItem:{},workspaceRef:{current:{}},
      requestWorkspaceChange:(_,commit)=>{events.push('guard');if(scenario.allow)commit();},
      setEditingRequest:()=>events.push('editing'),setRows:()=>events.push('rows'),setError:()=>events.push('error'),setMessage:()=>events.push('message'),setDetailRequest:()=>events.push('details'),
      onOpenNewRequest:()=>events.push('same-or-new-mode'),setShowForm:value=>events.push(value?'show':'hide'),revealNewRequestForm:()=>events.push('reveal'),
    });
    execute();
    if(scenario.showForm)assert.deepEqual(events,['reveal'],'Already open form retains all draft values');
    else if(!scenario.allow)assert.deepEqual(events,['guard'],'Declining discard cannot reset values or change URL/view context');
    else {assert.equal(events[0],'guard');assert.ok(events.includes('same-or-new-mode'));assert.equal(events.at(-1),'show','Same new URL mode after cancel still remounts the form, then the committed effect focuses it');}
  }
});

test("UX-002 uses requester plus idempotency key to return the same request without duplicate history", async () => {
  const [route,migration]=await Promise.all([readFile(routeUrl,'utf8'),readFile(migrationUrl,'utf8')]);
  assert.match(route,/beginOperation\(d1,request,user\.id,`purchase:\$\{action\}`,payload\)/);
  assert.ok(route.indexOf("await requireRolePermission(user,'purchase'")<route.indexOf('await beginOperation('),'Current permission is checked before operation lookup/replay');
  assert.match(route,/const history=[\s\S]*statements\.push\(d1\.prepare\(`INSERT INTO purchase_request_history/);
  assert.match(route,/await operation\.commit\(statements,\{id\}\)/);
  assert.match(route,/operation\.run\([\s\S]*async\(result\)=>respond\(result\.id\)/);
  assert.match(migration,/idempotency_key`?\s+(?:TEXT|text)\s+NOT NULL DEFAULT ''/i);
  assert.match(migration,/UNIQUE INDEX[\s\S]*requested_by_user_id[\s\S]*idempotency_key/i,'Retain legacy stored columns/index; do not rewrite old rows');
  const db=new DatabaseSync(':memory:');
  try {
    for(const file of ['0054_operation_requests.sql','0055_operation_cancellations.sql'])db.exec(await readFile(new URL('../drizzle/'+file,import.meta.url),'utf8'));
    db.exec('CREATE TABLE purchase_requests(id TEXT PRIMARY KEY,requested_by_user_id TEXT NOT NULL);CREATE TABLE purchase_request_history(purchase_request_id TEXT NOT NULL,action TEXT NOT NULL);');
    const d1={prepare(sql){let args=[];return {sql,bind(...values){args=values;return this;},async first(){return db.prepare(sql).get(...args)||null;},run(){return db.prepare(sql).run(...args);}};},async batch(statements){db.exec('BEGIN');try{const result=statements.map(statement=>statement.run());db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}}};
    const key='local-request-key-0001',payload={action:'create',items:[{local:true}]};
    const create=async(user,id,body=payload)=>{
      const request=new Request('http://localhost/api/purchase-requests',{method:'POST',headers:{'Idempotency-Key':key},body:JSON.stringify(body)});
      const operation=await beginOperation(d1,request,user,'purchase:create',body);
      return operation.run(async()=>{await operation.commit([d1.prepare('INSERT INTO purchase_requests VALUES(?,?)').bind(id,user),d1.prepare("INSERT INTO purchase_request_history VALUES(?,'create')").bind(id)],{id});return Response.json({documentId:id},{status:201});},async result=>Response.json({documentId:result.id},{status:201}));
    };
    const responses=await Promise.all([create('LOCAL-A','LOCAL-ONE'),create('LOCAL-A','LOCAL-TWO')]);
    assert.deepEqual(await responses[0].json(),await responses[1].json());assert.equal(db.prepare('SELECT count(*) n FROM purchase_requests').get().n,1);assert.equal(db.prepare('SELECT count(*) n FROM purchase_request_history').get().n,1);
    assert.deepEqual(responses.map(r=>r.headers.get('Idempotency-Status')).sort(),['committed','replayed']);
    assert.ok(responses.every(r=>r.headers.get('Idempotency-Key')===key));
    await assert.rejects(create('LOCAL-A','LOCAL-ALTERED',{...payload,notes:'changed'}),/مطابقت/);
    const other=await create('LOCAL-B','LOCAL-OTHER');assert.equal((await other.json()).documentId,'LOCAL-OTHER');assert.equal(db.prepare('SELECT count(*) n FROM purchase_request_history').get().n,2);
  } finally {db.close();}
});

test('ordinary purchase GET is authenticated, read-only, and fails closed on missing canonical schema',async()=>{
  const source=await readFile(routeUrl,'utf8');let reads=0,actor={id:'LOCAL-MANAGER',displayName:'local',roleTitle:'مدیر'},allowed=true,missing=false;
  const db={prepare(sql){assert.match(sql,/^\s*(?:SELECT|PRAGMA)\b/i,'GET must never issue DDL or a business write');reads++;if(missing)throw Error('no such table: purchase_requests');return {bind(){return this;},async first(){return null;},async all(){return {results:[]};}};},async batch(){assert.fail('GET must never batch DDL or writes');}};
  const runtime=compile(await readFile(new URL('../db/runtime-schema.ts',import.meta.url),'utf8'),{'.':{getD1:()=>db}});
  const modules={'../../../db/runtime-schema':runtime,'../../../db':{getD1:()=>db},'cloudflare:workers':{env:{}},'../../../db/files':{},'../../../db/sms':{},'../../../db/purchase-access':{purchaseReadScope:async()=>({sql:'1=1',args:[]})},'../../../db/auth':{requireSessionUser:async()=>{if(!actor)throw Error('AUTH_REQUIRED');return actor;},requireRolePermission:async()=>{if(!allowed)throw Error('ROLE_PERMISSION_DENIED');},hasRolePermission:async()=>true,isProductionManager:()=>true}};
  for(const match of source.matchAll(/from\s+["']([^"']+\.mjs)["']/g))modules[match[1]]=await import(new URL(match[1],routeUrl));
  const api=compile(source,modules),request=()=>new Request('http://localhost/api/purchase-requests');
  let response=await api.GET(request());assert.equal(response.status,200,await response.clone().text());assert.ok(reads>0);assert.deepEqual((await response.json()).requests,[]);
  missing=true;response=await api.GET(request());assert.equal(response.status,503);const error=await response.json();assert.match(error.error,/^RUNTIME_SCHEMA_MISSING:/);assert.doesNotMatch(error.error,/purchase_requests|SELECT|PRAGMA/);
  reads=0;actor=null;response=await api.GET(request());assert.equal(response.status,401);assert.equal(reads,0);
  actor={id:'LOCAL-MANAGER'};allowed=false;response=await api.GET(request());assert.equal(response.status,403);assert.equal(reads,0);
});
