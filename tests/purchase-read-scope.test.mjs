import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import {pathToFileURL} from 'node:url';

async function load(options={}){
 globalThis.__purchaseAccessAuth=options;
 const source=fs.readFileSync(new URL('../db/purchase-access.ts',import.meta.url),'utf8');
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022},fileName:'purchase-access.ts'}).outputText;
 const stub=new URL('./fixtures/purchase-access-auth-stub.mjs',import.meta.url).href;
 const rewritten=js.replace("from './auth'",'from '+JSON.stringify(stub));
 if(rewritten.includes('./auth'))throw new Error('auth import was not rewritten');
 const file=path.join(os.tmpdir(),'purchase-read-scope-'+Date.now()+'-'+Math.random().toString(16).slice(2)+'.mjs');
 fs.writeFileSync(file,rewritten);
 return import(pathToFileURL(file).href);
}

const pending=['pending','under_review'];
const later=['approved','purchasing','awaiting_confirmation','purchased','partially_received','received'];

function allows(scope,row,userId){
 const sql=scope.sql.replaceAll('p.','');
 if(sql==='0')return false;
 if(sql==='1')return true;
 const own=row.requested_by_user_id===userId;
 if(sql.includes('requested_by_user_id = ?') && own)return true;
 const match=/\bstatus IN \(([^)]+)\)/.exec(sql);
 if(match){
  const listed=match[1].split(',').map(part=>part.trim().replace(/'/g,''));
  if(listed.includes(row.status))return true;
 }
 return false;
}

test('requesters keep seeing their own purchase requests after they are sent for manager approval',async()=>{
 const {purchaseReadScope}=await load();
 const user={id:'usr-requester',permissions:[{viewId:'purchase',canView:1,canRecord:1,canEdit:0,canApprove:0}]};
 const scope=await purchaseReadScope(user);
 assert.equal(scope.sql.includes('requested_by_user_id = ?'),true);
 assert.deepEqual(scope.args,['usr-requester']);
 for(const status of [...pending,'approved','rejected','cancelled']){
  assert.equal(allows(scope,{requested_by_user_id:'usr-requester',status},user.id),true,status);
  assert.equal(allows(scope,{requested_by_user_id:'someone-else',status},user.id),false,status+' other');
 }
});

test('a purchaser still sees their own pending rows, but not someone else pending manager approval',async()=>{
 const {purchaseReadScope}=await load({purchaser:true});
 const user={id:'usr-buyer'};
 const scope=await purchaseReadScope(user);
 for(const status of pending){
  assert.equal(allows(scope,{requested_by_user_id:'usr-buyer',status},user.id),true,status);
  assert.equal(allows(scope,{requested_by_user_id:'usr-requester',status},user.id),false,status+' other');
 }
 for(const status of later)assert.equal(allows(scope,{requested_by_user_id:'usr-requester',status},user.id),true,status);
});

test('decision or approve grants see the full list, including pending manager approval',async()=>{
 for(const options of [{approve:true},{edit:true},{decision:true}]){
  const {purchaseReadScope}=await load(options);
  const user={id:'usr-milad-zamani',permissions:options.decision?[{viewId:'purchase:decision',canView:1}]:[]};
  const scope=await purchaseReadScope(user);
  assert.equal(scope.sql,'1');
  assert.equal(allows(scope,{requested_by_user_id:'usr-requester',status:'pending'},user.id),true);
 }
});

test('without purchase view the list stays empty, including the account own rows',async()=>{
 const {purchaseReadScope}=await load({view:false});
 const scope=await purchaseReadScope({id:'usr-requester'});
 assert.deepEqual(scope,{sql:'0',args:[]});
 assert.equal(allows(scope,{requested_by_user_id:'usr-requester',status:'pending'},'usr-requester'),false);
});
