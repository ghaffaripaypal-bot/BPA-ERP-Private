import test from 'node:test';
import assert from 'node:assert/strict';
import {assemblyRouteOptions} from '../app/lib/assembly-flow.mjs';
import {laborProduct,laborProductMatches} from '../app/lib/module-labor.mjs';
import {
  opticalCommonCannulaFixture,opticalProduct,commonCannulaStages,commonTenAndTwelveStages,unrelatedTwelveStage,
  commonTenTwelveProduct,commonOpticalTwelveProduct,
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

test('one shared activity offers only its own canonical stages and stores one record and one output',async t=>{
  const f=await opticalCommonCannulaFixture();
  t.after(()=>f.sql.close());
  for(const [product,stages] of [[commonTenTwelveProduct,[...commonTenAndTwelveStages,'مونتاژ ناخنی']],[commonOpticalTwelveProduct,commonCannulaStages]]){
    const url='/api/module-records?optionsFor='+encodeURIComponent(product);
    const result=await f.dispatch(url);
    assert.equal(result.status,200,await result.clone().text());
    const {routes}=await result.json();
    assert.deepEqual(routes.map(row=>row.entityKey).sort(),stages.map(stage=>'trocar:'+stage).sort());
    assert.ok(routes.every(row=>!row.operationalInformationOnly));
    const stats=await f.dispatch(url+'&recordMode=statistics_only');
    assert.deepEqual((await stats.json()).routes,[]);
  }
  const attempts=async (productName,moduleName,key=crypto.randomUUID())=>{
    const {inventoryPolicy,...payload}=f.payload(productName,moduleName);
    return f.dispatch('/api/module-records','POST',{...payload,recordMode:'operational'},key);
  };
  const sharedStage=commonCannulaStages[0],key=crypto.randomUUID();
  const result=await attempts(commonOpticalTwelveProduct,sharedStage,key);
  assert.equal(result.status,201,await result.clone().text());
  const {record}=await result.json();
  assert.equal(record.product_name,commonOpticalTwelveProduct);
  assert.equal(record.total_count,1);
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM module_records').get().n,1);
  assert.equal(f.sql.prepare('SELECT entity_key FROM assembly_record_routes WHERE record_id=?').get(record.id).entity_key,'trocar:'+sharedStage);
  const replay=await attempts(commonOpticalTwelveProduct,sharedStage,key);
  assert.equal(replay.status,200,await replay.clone().text());
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM module_records').get().n,1);
  assert.equal(f.sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get('ASMOUT-'+record.id).current_qty,1);
  const wrongGroup=await attempts(commonTenTwelveProduct,sharedStage);
  assert.equal(wrongGroup.status,422,await wrongGroup.clone().text());
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM module_records').get().n,1);
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM products WHERE name IN (?,?)').get(commonTenTwelveProduct,commonOpticalTwelveProduct).n,0);
  const history=await f.dispatch('/api/module-records?report=1');
  assert.equal(history.status,200,await history.clone().text());
  const {records}=await history.json();
  assert.deepEqual(records.filter(row=>laborProductMatches(row,commonOpticalTwelveProduct)).map(row=>row.id),[record.id]);
  assert.equal(records.some(row=>laborProductMatches(row,opticalProduct)||laborProductMatches(row,'تروکار 12')),false);
});

test('one shared nail batch supplies the two distinct valve operations without consuming its ingredients again',async t=>{
  const f=await opticalCommonCannulaFixture();
  t.after(()=>f.sql.close());
  const create=async(moduleName,count)=>{
    const {inventoryPolicy,...payload}=f.payload(commonTenTwelveProduct,moduleName);
    const response=await f.dispatch('/api/module-records','POST',{...payload,recordMode:'operational',totalCount:count,healthyCount:count});
    assert.equal(response.status,201,await response.clone().text());
    return (await response.json()).record.id;
  };
  const siliconeTotal=()=>f.sql.prepare('SELECT SUM(current_qty) AS n FROM inventory_items WHERE catalog_item_id=?').get('ET035').n;
  const siliconeBefore=siliconeTotal();
  const nail=await create('مونتاژ ناخنی',2);
  const nailLeft=()=>f.sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get('ASMOUT-'+nail).current_qty;
  const route=recordId=>f.sql.prepare('SELECT entity_key FROM assembly_record_routes WHERE record_id=?').get(recordId).entity_key;
  assert.equal(nailLeft(),2);
  assert.equal(siliconeTotal(),siliconeBefore-8);
  const single=await create('پیش تولید ولو یک تکه',1);
  assert.equal(nailLeft(),1);
  const four=await create('پیش تولید ولو 4 تکه',1);
  assert.equal(nailLeft(),0);
  assert.equal(siliconeTotal(),siliconeBefore-8);
  assert.equal(route(single),'trocar:پیش تولید ولو یک تکه');
  assert.equal(route(four),'trocar:پیش تولید ولو 4 تکه');
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM module_records').get().n,3);
});

test('shared 10/12 shaft guard deburring saves one support count without consumption or an output lot',async t=>{
  const f=await opticalCommonCannulaFixture();
  t.after(()=>f.sql.close());
  const {inventoryPolicy,...payload}=f.payload('','');
  const work={partName:'محافظ شفت سایز ۱۰ و ۱۲',size:'۱۰ و ۱۲',quantity:24,productName:commonTenTwelveProduct};
  const before=f.snapshot();
  const response=await f.dispatch('/api/module-records','POST',{...payload,recordMode:'operational',activityType:'support',activityName:'پلیسه‌گیری',supportWork:work});
  assert.equal(response.status,201,await response.clone().text());
  const {record}=await response.json();
  assert.equal(record.activity_name,'پلیسه‌گیری');
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM module_records').get().n,1);
  assert.deepEqual(JSON.parse(f.sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(record.id).details_json).supportWork,work);
  assert.deepEqual(f.snapshot(),before);
  const history=await f.dispatch('/api/module-records?report=1');
  assert.equal(history.status,200,await history.clone().text());
  const {records}=await history.json();
  assert.deepEqual(records.map(row=>[row.id,laborProduct(row)]),[[record.id,commonTenTwelveProduct]]);
});
