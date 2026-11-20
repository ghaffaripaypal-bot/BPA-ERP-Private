import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {loadWorkbench} from '../app/lib/workbench-data.mjs';
import {routePushNotice} from '../db/push-routing.mjs';
import {exactQuantitySum,exactQuantityDifference,compareExactQuantity} from '../app/lib/purchase-receipts.mjs';

const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const auth=data(`export const hasRolePermission=async(u,v,a)=>u.grants.includes(v+':'+a);export const isPurchaser=u=>u.id==='usr-saghian';export const isPurchaseWarehouseReceiver=u=>u.id==='usr-ghavamzadeh';`);
const scope=await import(data(ts.transpileModule(readFileSync(new URL('../db/purchase-access.ts',import.meta.url),'utf8').replace("'./auth'",JSON.stringify(auth)),{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText));
function fixture(){const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE purchase_requests(id TEXT PRIMARY KEY,request_no TEXT,subject TEXT,requested_by_user_id TEXT,requested_by_name TEXT,status TEXT,created_at TEXT);INSERT INTO purchase_requests VALUES('PARTIAL','PR-1','local','OTHER','local','partially_received','2026-10-27'),('DONE','PR-2','local','OTHER','local','received','2026-10-27')");const d1={prepare(sql){let args=[];return{bind(...a){args=a;return this},async first(){return db.prepare(sql).get(...args)||null},async all(){return {results:db.prepare(sql).all(...args)}}}},async batch(ss){return Promise.all(ss.map(s=>s.all()))}};return {db,d1}}

test('receipt quantities sum decimal fractions exactly without introducing precision or rounding limits',()=>{
 assert.equal(exactQuantitySum([.1,.2]),'0.3');assert.equal(exactQuantityDifference(.3,exactQuantitySum([.1,.2])),'0');assert.equal(compareExactQuantity(exactQuantitySum([.1,.2]),.3),0);
 assert.equal(exactQuantitySum([1e-12,2e-12]),'0.000000000003');assert.equal(exactQuantityDifference(9007199254740991,.1),'9007199254740990.9');assert.equal(compareExactQuantity('9007199254740991.1',9007199254740991),1);assert.equal(compareExactQuantity(.30000000000000004,.3),1);
});

test('partial purchase remains in existing purchaser and receiver private read scopes',async()=>{const {db}=fixture();try{for(const id of ['usr-saghian','usr-ghavamzadeh']){const actor={id,grants:['purchase:view']},s=await scope.purchaseReadScope(actor);assert.equal(db.prepare(`SELECT COUNT(*) n FROM purchase_requests WHERE id='PARTIAL' AND ${s.sql}`).get(...s.args).n,1)}const s=await scope.purchaseReadScope({id:'OTHER2',grants:['purchase:view']});assert.equal(db.prepare(`SELECT COUNT(*) n FROM purchase_requests WHERE ${s.sql}`).get(...s.args).n,0)}finally{db.close()}});

test('partial receipt remains actionable only for fixed receiver in workbench and existing push route',async()=>{const recv={id:'usr-ghavamzadeh',accessResolved:true,permissions:[{viewId:'purchase',canView:1,canRecord:1},{viewId:'purchase:receive',canView:1}]},{db,d1}=fixture(),can=(view,action='view')=>(view==='purchase'&&['view','record'].includes(action))||(view==='purchase:receive'&&action==='view');try{const data=await loadWorkbench(d1,recv,can);assert.equal(data.totalTasks,1);assert.equal(data.groups[0].tasks[0].id,'PARTIAL');for(const id of ['usr-saghian','OTHER'])assert.equal((await loadWorkbench(d1,{id},can)).totalTasks,0);const notice={targetView:'purchase',targetRecordId:'PARTIAL',dedupeKey:'purchase-receive-PARTIAL-usr-ghavamzadeh'};assert.equal((await routePushNotice(d1,recv,notice,can))?.category,'purchase');assert.equal(await routePushNotice(d1,{id:'usr-saghian'},notice,can),null);assert.equal(await routePushNotice(d1,recv,notice,()=>false),null);db.exec("UPDATE purchase_requests SET status='received' WHERE id='PARTIAL'");assert.equal(await routePushNotice(d1,recv,notice,can),null)}finally{db.close()}});
