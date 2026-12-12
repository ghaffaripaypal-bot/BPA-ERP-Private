import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {assemblyRuntimeFixture} from './fixtures/assembly-module-runtime-api.mjs';
import {effectiveModuleRate,moduleRateError} from '../app/lib/module-rate-history.mjs';
import {modulePerformance} from '../app/lib/module-performance.mjs';
import {applyPublisherReleaseMigrations,releaseMigrations} from '../deployment/node-host/release-migrations.mjs';

const manager='usr-milad-zamani',supervisor='usr-yazdan',denied='test-denied';
const productName='استپلر 60P',otherProduct='کلیپس L',moduleName='تمیزکاری';
const first={action:'set-module-rate',productName,moduleName,effectiveFrom:'1405/08/30',minPerHour:120,maxPerHour:130,expectedRevision:0};
const second={...first,effectiveFrom:'1405/09/01',minPerHour:110,maxPerHour:120,expectedRevision:1};
const get=async(response,status=200)=>{
  assert.equal(response.status,status,(await response.clone().text()).slice(0,200));
  return response.json();
};
const setup=t=>{
  const f=assemblyRuntimeFixture();
  t.after(()=>f.close());
  for(const [role,view,approve] of [['سرپرست تولید','performance',1],['ممیز جامع سامانه','reports',0]]){
    f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_approve) VALUES(?,?,?,1,?)
      ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1,can_approve=excluded.can_approve`)
      .run('TEST-'+view,role,view,approve);
  }
  f.sql.exec("UPDATE work_shifts SET break_minutes=0 WHERE code='1'");
  return {
    ...f,
    save:(input,actor=manager,key)=>f.post(input,{actor,key}),
    history:(name=productName,actor=manager)=>f.recordList(actor,'?rateHistory=1&productName='+encodeURIComponent(name)),
    records:async(actor=manager)=>(await get(await f.recordList(actor,actor===manager?'?report=1':'?performance=1'))).records,
    approve:id=>f.post({action:'review-performance',recordId:id,expectedRevision:0,performanceState:'approved'}),
  };
};
const rate=r=>[r.performance_min_per_hour,r.performance_max_per_hour,r.performance_state];
const stock=f=>JSON.stringify(['inventory_items','inventory_movements','assembly_module_receipts'].map(table=>f.sql.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()));
const totals=r=>[r.period,r.unratedMinutes,r.pendingMinutes,r.eligibleMinutes,r.negativeMinutes,r.positiveMinutes];

test('manager appends a dated product-stage version with actor, rejects invalid and disputed changes, and safely replays',async t=>{
  const f=setup(t);
  const baseline=stock(f);
  const {products}=await get(await f.recordList(manager,'?rateHistory=1'));
  assert.ok(products?.includes(productName)&&products.includes(otherProduct));
  const options=await get(await f.history());
  assert.deepEqual(options.modules.find(m=>m.label===moduleName).history,[]);
  assert.equal(options.modules.find(m=>m.label==='پرچ بغل').base.minPerHour,120);
  for(const actor of [supervisor,denied]){
    await get(await f.history(productName,actor),403);
    await get(await f.save(first,actor),403);
  }
  for(const change of [
    {minPerHour:-1},{minPerHour:0},{maxPerHour:0},{maxPerHour:-5},{maxPerHour:119},{minPerHour:true},
    {minPerHour:1e-11},{maxPerHour:130.00000000001},{effectiveFrom:'1299/12/29'},{effectiveFrom:'1500/01/01'},
    {minPerHour:'120e1'},{maxPerHour:null},{effectiveFrom:'1405/08/31'},{effectiveFrom:'1404/12/30'},
    {effectiveFrom:'1405/00/10'},{effectiveFrom:'2026/01/01'},{effectiveFrom:'1405/08/30x'},
    {effectiveTo:'1405/09/02'},{productName:'نام ناشناخته'},{moduleName:'مغایر با مسیر محصول'},
    {productName:otherProduct,moduleName:'ربات پوشر'},
  ]) await get(await f.save({...first,...change}),400);
  await get(await f.save({...first,expectedRevision:undefined}),409);
  const key=crypto.randomUUID();
  await get(await f.save(first,manager,key));
  assert.equal((await get(await f.save(first,manager,key))).replayed,true);
  await get(await f.save(second,manager,key),409);
  for(const invalid of [first,{...first,expectedRevision:1},{...second,effectiveFrom:'1405/08/29'},{...second,expectedRevision:0}]){
    await get(await f.save(invalid),409);
  }
  const both=await Promise.all([f.save(second),f.save({...second,effectiveFrom:'1405/09/02'})]);
  assert.deepEqual(both.map(r=>r.status).sort(),[200,409]);
  const {history}=(await get(await f.history())).modules.find(m=>m.label===moduleName);
  assert.deepEqual(history.map(r=>r.revision),[1,2]);
  assert.ok(history.every(row=>row.actorName==='آزمون محلی'&&row.createdAt));
  assert.deepEqual((await get(await f.history(otherProduct))).modules.find(m=>m.label===moduleName).history,[]);
  const changes=f.sql.prepare("SELECT * FROM audit_events WHERE entity_type='module_rate' ORDER BY rowid").all();
  assert.equal(changes.length,2);
  assert.equal(changes[1].created_by_user_id,manager);
  assert.equal(JSON.parse(changes[1].before_data).minPerHour,120);
  assert.equal(JSON.parse(changes[1].after_data).minPerHour,110);
  assert.throws(()=>f.sql.exec("UPDATE module_rate_history SET min_per_hour=10"),/MODULE_RATE_IMMUTABLE/);
  assert.throws(()=>f.sql.exec("DELETE FROM module_rate_history"),/MODULE_RATE_IMMUTABLE/);
  assert.equal(stock(f),baseline);
});

test('work date across Jalali month end drives delayed entries, frozen approval, unrated days and supervisor/manager totals',async t=>{
  const f=setup(t);
  const input=await f.payload({moduleName,totalCount:228,healthyCount:228,endTime:'10:00',workDate:'1405/08/29'});
  const baseline=stock(f);
  const create=async change=>(await get(await f.post({...input,...change}),201)).record;
  const legacy=await create({workDate:first.effectiveFrom,startTime:'10:00',endTime:'12:00'});
  assert.deepEqual(rate(legacy),[0,0,'not_applicable']);
  await get(await f.save({...first,effectiveFrom:'۱۴۰۵/۰۸/۳۰'}));
  const original=await create({workDate:first.effectiveFrom,performanceMinPerHour:1,performanceMaxPerHour:9999});
  assert.deepEqual(rate(original),[120,130,'pending_supervisor']);
  await get(await f.approve(original.id));
  const before=await f.records();
  assert.deepEqual(modulePerformance(before).days.map(totals),[['1405/08/30',120,0,120,6,0]]);
  await get(await f.save(second));
  assert.deepEqual(await f.records(),before);
  await get(await f.post({...input,action:'update',id:legacy.id,expectedRevision:0,reason:'اصلاح شرح آزمایشی',
    notes:'شرح تازه',workDate:'۱۴۰۵/۰۸/۳۰',startTime:'10:00',endTime:'12:00'}));
  const edited=(await f.records()).find(r=>r.id===legacy.id);
  assert.deepEqual([edited.performanceMinPerHour,edited.performanceMaxPerHour,edited.performanceState],[0,0,'not_applicable']);
  await get(await f.approve(legacy.id),409);
  const late=await create({workDate:'۱۴۰۵/۰۸/۳۰',startTime:'12:00',endTime:'14:00'});
  assert.deepEqual(rate(late),[120,130,'pending_supervisor']);
  const day2=await create({workDate:second.effectiveFrom,expectedRateDate:second.effectiveFrom});
  assert.deepEqual(rate(day2),[110,120,'pending_supervisor']);
  await get(await f.approve(day2.id));
  assert.deepEqual(rate(await create({workDate:second.effectiveFrom,startTime:'10:00',endTime:'12:00',productName:otherProduct})),[0,0,'not_applicable']);
  assert.deepEqual(rate(await create({})),[0,0,'not_applicable']);
  const historical=await f.records();
  await get(await f.save({...second,expectedRevision:2,effectiveFrom:'1406/01/01',minPerHour:102.5}));
  assert.deepEqual(await f.records(),historical);
  for(const actor of [manager,supervisor]){
    const scores=modulePerformance(await f.records(actor));
    assert.deepEqual(scores.days.map(totals),[['1405/09/01',120,0,120,0,0],['1405/08/30',120,120,120,6,0],['1405/08/29',120,0,0,0,0]]);
    assert.deepEqual(scores.months.map(totals),[['1405/09',120,0,120,0,0],['1405/08',240,120,120,6,0]]);
  }
  assert.equal(stock(f),baseline);
});

test('old catalog until cutover, preview staleness and atomic rate change during production submission',async t=>{
  const f=setup(t);
  const stage='QC مرحلهٔ نهایی';
  const input=await f.payload({moduleName:stage,jawCondition:'new',workDate:first.effectiveFrom});
  const create=async body=>(await get(await f.post(body),201)).record;
  const version={...first,moduleName:stage};
  await get(await f.save(version));
  const options=await get(await f.options(productName));
  const preview=options.rateHistory.find(row=>row.moduleName===stage);
  assert.equal(preview.effectiveFrom,first.effectiveFrom);
  assert.ok(!Object.hasOwn(preview,'actorName'));
  await get(await f.post({...input,workDate:'1404/12/30'}),400);
  const early=await create({...input,workDate:'1405/08/29'});
  assert.deepEqual(rate(early),[56,62,'pending_supervisor']);
  await get(await f.post({...input,expectedRateDate:''}),409);
  f.raceNextWrite(async()=>{await get(await f.save({...second,moduleName:stage}));},query=>query.includes('INSERT INTO module_records'));
  await get(await f.post({...input,workDate:second.effectiveFrom}),409);
  assert.equal((await f.records()).length,1);
  const recovered=await create({...input,workDate:second.effectiveFrom});
  assert.deepEqual(rate(recovered),[110,120,'pending_supervisor']);
  await get(await f.post({...input,action:'update',id:recovered.id,expectedRevision:0,reason:'اصلاح تاریخ کار'}));
  const edited=(await f.records()).find(row=>row.id===recovered.id);
  assert.deepEqual([edited.performanceMinPerHour,edited.performanceMaxPerHour],[120,130]);
});

test('exact product identity, independent of equal stage names or a recycled product title',async t=>{
  const f=setup(t);
  await get(await f.save(first));
  await get(await f.save({...first,productName:otherProduct,minPerHour:87,maxPerHour:91}));
  const input=await f.payload({moduleName,workDate:first.effectiveFrom});
  const create=async productName=>(await get(await f.post({...input,productName}),201)).record;
  assert.deepEqual(rate(await create(productName)),[120,130,'pending_supervisor']);
  assert.deepEqual(rate(await create(otherProduct)),[87,91,'pending_supervisor']);
  f.sql.prepare('INSERT INTO products(id,code,name,is_active) VALUES(?,?,?,1)').run('TEST-ALIAS','TEST-ALIAS',productName);
  await get(await f.history(),400);
  await get(await f.save(second),400);
  await get(await f.post(input),400);
  f.sql.exec("UPDATE products SET is_active=0 WHERE id='TEST-STP'");
  assert.deepEqual(rate(await create(productName)),[0,0,'not_applicable']);
});

test('same validation in preview and write, actual Jalali limits and decimal display precision',()=>{
  for(const date of ['1299/12/29','1500/01/01','1404/12/30'])assert.ok(moduleRateError(120,130,date));
  for(const date of ['1300/01/01','1499/12/29','۱۴۰۳/۱۲/۳۰'])assert.equal(moduleRateError(1e-10,130.5,date),'');
  assert.ok(moduleRateError(1e-11,130,first.effectiveFrom));
  assert.equal(effectiveModuleRate([first,second],productName,{label:moduleName},'۱۴۰۵/۰۸/۳۰'),first);
  assert.equal(effectiveModuleRate([first,second],productName,{label:moduleName},'1405/09/01'),second);
  assert.equal(effectiveModuleRate([first,second],productName,{label:moduleName},'1405/08/31'),undefined);
});

test('additive deployment installs empty history once and refuses incompatible schema',async t=>{
  const migrations=releaseMigrations.filter(row=>row.id==='0175-module-rate-history');
  assert.equal(migrations[0]?.mode,'additive');
  const sqlDirectory=new URL('../deployment/node-host/release-migrations/',import.meta.url);
  const file=migrations[0].file;
  assert.deepEqual(readFileSync(new URL(file,sqlDirectory)),readFileSync(new URL('../drizzle/'+file,import.meta.url)));
  const apply=db=>applyPublisherReleaseMigrations(db,{sqlDirectory,migrations,environment:'liara-production',productionEnabled:'0',backupVerified:true});
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
  assert.deepEqual(await apply(db),{applied:['0175-module-rate-history']});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM module_rate_history').get().n,0);
  assert.deepEqual(await apply(db),{applied:[]});
  db.exec('ALTER TABLE module_rate_history ADD COLUMN unexpected TEXT');
  await assert.rejects(apply(db),/MODULE_RATE_HISTORY_SCHEMA_MISMATCH/);
});
