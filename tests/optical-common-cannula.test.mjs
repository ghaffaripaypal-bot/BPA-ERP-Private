import test from 'node:test';
import assert from 'node:assert/strict';
import {assemblyRouteOptions} from '../app/lib/assembly-flow.mjs';
import {
  opticalCommonCannulaFixture,opticalProduct,commonCannulaStages,commonTenAndTwelveStages,unrelatedTwelveStage,
} from './fixtures/optical-common-cannula.mjs';

test('operational optical form offers only the three shared 12 cannula modules with their original route keys',async t=>{
  const f=await opticalCommonCannulaFixture();
  t.after(()=>f.sql.close());
  const before=f.snapshot();
  const response=await f.dispatch('/api/module-records?optionsFor='+encodeURIComponent(opticalProduct));
  assert.equal(response.status,200,await response.clone().text());
  const {routes}=await response.json();
  const opticalCannula=routes.filter(row=>commonCannulaStages.includes(row.label));
  assert.deepEqual(opticalCannula.map(row=>row.entityKey).sort(),commonCannulaStages.map(stage=>'trocar:'+stage).sort());
  assert.ok(opticalCannula.every(row=>row.operationalInformationOnly===false));
  assert.equal(routes.some(row=>row.label===unrelatedTwelveStage),false);
  assert.ok(routes.some(row=>row.label.startsWith('بسته بندی تروکار اپتیکال')));
  const bySize=await Promise.all([10,12].map(size=>assemblyRouteOptions(f.d1,'تروکار '+size)));
  for(const name of commonTenAndTwelveStages){
    for(const result of bySize)assert.equal(result.routes.find(row=>row.label===name)?.entityKey,'trocar:'+name);
  }
  assert.ok(commonCannulaStages.every(name=>bySize[1].routes.some(row=>row.entityKey==='trocar:'+name)));
  assert.ok(!commonCannulaStages.some(name=>bySize[0].routes.some(row=>row.entityKey==='trocar:'+name)));
  assert.deepEqual(f.snapshot(),before);
});

test('a similarly named stage without a positive optical BOM edge cannot be newly registered under optical',async t=>{
  const missing=commonCannulaStages[2];
  const f=await opticalCommonCannulaFixture({omitOpticalReference:missing});
  t.after(()=>f.sql.close());
  const result=await assemblyRouteOptions(f.d1,opticalProduct);
  assert.ok(result.routes.some(row=>row.label===commonCannulaStages[0]));
  assert.ok(!result.routes.some(row=>row.label===missing));
  assert.ok(!(await assemblyRouteOptions(f.d1,opticalProduct+' دوقلو')).routes.some(row=>commonCannulaStages.includes(row.label)));
});

test('optical registration and size 12 preproduction share the same traced WIP, with no second consumption on exact retry',async t=>{
  const f=await opticalCommonCannulaFixture();
  t.after(()=>f.sql.close());
  const make=(productName,moduleName)=>{
    const {inventoryPolicy,...payload}=f.payload(productName,moduleName);
    return {...payload,recordMode:'operational'};
  };
  const key=crypto.randomUUID();
  const opticalPayload=make(opticalProduct,commonCannulaStages[0]);
  const created=await f.dispatch('/api/module-records','POST',opticalPayload,key);
  assert.equal(created.status,201,await created.clone().text());
  const {record:{id}}=await created.json();
  const flow=f.sql.prepare("SELECT entity_key FROM assembly_record_routes WHERE record_id=?").get(id);
  assert.equal(flow.entity_key,'trocar:'+commonCannulaStages[0]);
  const output='ASMOUT-'+id;
  const quantity=()=>f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id=?").get(output)?.current_qty;
  assert.equal(quantity(),1);
  const replay=await f.dispatch('/api/module-records','POST',opticalPayload,key);
  assert.equal(replay.status,200,await replay.clone().text());
  assert.equal(quantity(),1);
  const next=await f.dispatch('/api/module-records','POST',make('تروکار 12',commonCannulaStages[1]));
  assert.equal(next.status,201,await next.clone().text());
  assert.equal(quantity(),0);
  const before=f.snapshot();
  const unrelated=await f.dispatch('/api/module-records','POST',make(opticalProduct,unrelatedTwelveStage));
  assert.equal(unrelated.status,422,await unrelated.clone().text());
  assert.deepEqual(f.snapshot(),before);
});
