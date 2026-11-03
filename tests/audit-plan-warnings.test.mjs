import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';
import {monthlyFixture,monthlyInput} from './fixtures/monthly-product-api.mjs';

const file=new URL('../app/components/ProductionAchievement.tsx',import.meta.url);
const require=createRequire(file),component={exports:{}};
new Function('require','module','exports',ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText)(require,component,component.exports);
const render=props=>renderToStaticMarkup(React.createElement(component.exports.ProductionAchievement,props));

test('monthly plan GET exposes exact noncancelled order counts without mutating source rows',async()=>{
 const f=monthlyFixture();
 try{
  const ids=[];
  for(let i=0;i<4;i++){const response=await f.post(monthlyInput());assert.equal(response.status,201);ids.push((await response.json()).plan.id);}
  const order=f.raw.prepare(`INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,target_count,work_date,responsible_name,created_by_user_id,created_by_name,status) VALUES(?,?,?,'SYN','synthetic','SYN-RA',1,10,'2026-10-23','synthetic','synthetic','synthetic',?)`);
  order.run('CANCELLED','CANCELLED',ids[1],'cancelled');
  order.run('ONE','ONE',ids[2],'released');
  order.run('MULTI1','MULTI1',ids[3],'released');order.run('MULTI2','MULTI2',ids[3],'completed');
  const state=()=>JSON.stringify([f.raw.prepare('SELECT * FROM production_plans ORDER BY id').all(),f.raw.prepare('SELECT * FROM production_orders ORDER BY id').all(),f.raw.prepare('SELECT * FROM user_notifications ORDER BY id').all()]);
  const before=state(),response=await f.get();assert.equal(response.status,200);
  const plans=(await response.json()).plans;
  assert.deepEqual(ids.map(id=>plans.find(p=>p.id===id).productionOrderCount),[0,0,1,2]);
  assert.equal(state(),before,'GET only projects order counts; it does not create orders, warnings or notifications');
  assert.equal((await f.get('SYN-other')).status,403,'order count retains parent-plan authorization');
 }finally{f.close();}
});

test('actual progress badge warns for every true surplus including one hidden by percentage rounding',()=>{
 for(const [target,produced] of [[100000,100001],[1000,1166]]){
  const html=render({target,produced});
  assert.match(html,/scope-surplus-badge/,'strictly greater source production must warn before any rounded display comparison');
  assert.match(html,/role="status"/);
  assert.match(html,/هشدار: تولید از هدف برنامه بیشتر است/);
  assert.match(html,/aria-valuenow="100"/,'bar stays bounded while source total remains unchanged');
 }
 assert.match(render({target:100000,produced:100001}),/۰٫۰۰۱/,'a true small surplus is not displayed as zero');
 for(const props of [{target:1000,produced:1000},{target:1000,produced:999},{target:null,produced:1001},{target:0,produced:1},{target:1000,produced:1001,complete:false}])
  assert.doesNotMatch(render(props),/scope-surplus-badge|هشدار: تولید از هدف/);
});
