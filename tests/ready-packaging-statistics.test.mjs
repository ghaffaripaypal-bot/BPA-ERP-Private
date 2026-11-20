import test from 'node:test';
import {existsSync} from 'node:fs';
// These cases execute against a private restored production copy that is not part of the repository.
const privateDbSkip=existsSync(new URL('../output/liara-migration/release-0.22.71-offinstance-1792990285238/restored/erp.sqlite',import.meta.url))?false:'Private restored DB unavailable';
import assert from 'node:assert/strict';
import {activityProducts} from '../app/lib/production-activity.mjs';
import {readyStatisticsFixture} from './fixtures/ready-packaging-statistics-api.mjs';

test('module statistics offers existing Handle and both Forceps products separately while physical choices stay unchanged',{skip:privateDbSkip},async()=>{
 const f=await readyStatisticsFixture();try{
  const before=f.snapshot();
  assert.equal(activityProducts(f.products).some(p=>p.code==='HPB-L'),false);
  const choices=activityProducts(f.products,{recordMode:'statistics_only'});
  assert.equal(choices.filter(p=>p.code==='HPB-L').length,1);
  assert.equal(choices.find(p=>p.code==='HPB-L').id,'PRD-HPB-L');
  for(const p of f.readyProducts)assert.deepEqual(choices.find(c=>c.code===p.code),{...p,shared:false});
  assert.equal(activityProducts(f.products).some(p=>['PA-BF-18','PA-BF-23'].includes(p.code)),false);
  assert.deepEqual(f.snapshot(),before);assert.equal(f.sourceHash(),f.sourceSha256);
 }finally{f.sql.close();}
});

test('ready products use canonical identities and offer only their statistical activities',{skip:privateDbSkip},async()=>{
 const f=await readyStatisticsFixture();try{
  const before=f.snapshot();for(const product of f.readyProducts){const url='/api/module-records?optionsFor='+encodeURIComponent(product.name);
  const statistical=await f.dispatch(url+'&recordMode=statistics_only');assert.equal(statistical.status,200);
  const options=await statistical.json();assert.equal(options.active,true);
  const labels=product.code==='HPB-L'?['بسته‌بندی']:['بسته‌بندی','چسباندن لیبل','کنترل کیفیت'];
  assert.deepEqual(options.routes.map(r=>({label:r.label,group:r.group,parts:r.parts})),labels.map(label=>({label,group:'packaging',parts:[]})));
  }
  assert.deepEqual(f.snapshot(),before);assert.equal(f.sourceHash(),f.sourceSha256);
 }finally{f.sql.close();}
});

test('Handle and both Forceps statistics save replay and revise separately without stock WIP QC or physical packing effects',{skip:privateDbSkip},async()=>{
 const f=await readyStatisticsFixture();try{
  const before=f.snapshot(),ids=[];for(const product of f.readyProducts){const payload=f.payload({productName:product.name}),headers={'Idempotency-Key':crypto.randomUUID()};
  const created=await f.dispatch('/api/module-records','POST',payload,headers);assert.equal(created.status,201,await created.clone().text());
  const saved=(await created.json()).record;ids.push(saved.id);assert.equal(saved.consumption.status,'not_required');assert.equal(saved.consumption.reason,'ready_product_packaging_statistics');
  const replay=await f.dispatch('/api/module-records','POST',payload,headers);assert.equal(replay.status,200);assert.equal((await replay.json()).record.id,saved.id);
  const revised=await f.dispatch('/api/module-records','POST',{...payload,action:'update',id:saved.id,expectedRevision:0,reason:'اصلاح تعداد آمار بسته‌بندی روی کپی',totalCount:4,healthyCount:4});assert.equal(revised.status,200,await revised.clone().text());
  for(const patch of [{moduleName:'چاپ قطعات'},{recordMode:'operational'},{totalCount:1.5},{workDate:'1499/01/01'},{operatorPersonnelId:'FORGED'},{actualConsumptionSource:'FORGED'}]){const r=await f.dispatch('/api/module-records','POST',{...payload,action:'update',id:saved.id,expectedRevision:1,reason:'درخواست نامعتبر روی کپی',totalCount:4,healthyCount:4,...patch});assert.equal(r.status,400,JSON.stringify(patch)+' '+await r.clone().text());}
  const stale=await f.dispatch('/api/module-records','POST',{...payload,action:'update',id:saved.id,expectedRevision:0,reason:'ویرایش نسخه قدیمی روی کپی',totalCount:4,healthyCount:4});assert.equal(stale.status,409);
  const stored=f.sql.prepare('SELECT product_name,module_name,record_mode,total_count,work_order FROM module_records WHERE id=?').get(saved.id);
  assert.deepEqual({...stored},{product_name:product.name,module_name:'بسته‌بندی',record_mode:'statistics_only',total_count:4,work_order:''});
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM production_record_revisions WHERE source_id=?').get(saved.id).n,1);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM production_consumption_lines WHERE receipt_id IN(SELECT id FROM production_consumption_receipts WHERE record_id=?)').get(saved.id).n,0);
  }assert.equal(new Set(ids).size,3);assert.deepEqual(f.snapshot(),before);assert.equal(f.sourceHash(),f.sourceSha256);
 }finally{f.sql.close();}
});

test('ready statistics reject unrelated modules and preserve actual actor active-product and count guards',{skip:privateDbSkip},async()=>{
 const f=await readyStatisticsFixture();try{
  const before=f.snapshot(),url='/api/module-records';
  for(const product of f.readyProducts)for(const patch of [{moduleName:'ربات پوشر'},{moduleName:'چاپ قطعات'},{printedPart:{code:'ES024'}},{productName:'هندل ساختگی'},{workOrder:'FORGED'},{totalCount:1.5},{healthyCount:4},{recordMode:'forged'},{actualConsumptionSource:'FORGED'},{workDate:'1499/01/01'},{operatorPersonnelId:'FORGED'},{shift:'FORGED'}]){
   const r=await f.dispatch(url,'POST',f.payload({productName:product.name,...patch}));assert.equal(r.status,400,JSON.stringify(patch)+' '+await r.clone().text());
  }
  const original=f.state.user;try{
   for(const id of ['usr-yazdan','usr-milad-zamani']){const actor=f.sql.prepare('SELECT id,display_name AS displayName,role_title AS roleTitle FROM factory_users WHERE id=? AND is_active=1').get(id);assert.ok(actor);actor.permissions=await f.state.auth.permissionsForUser(actor);actor.accessResolved=true;f.state.user=actor;const r=await f.dispatch(url,'POST',f.payload());assert.equal(r.status,201,await r.clone().text());if(id==='usr-milad-zamani'){const ordinary=f.payload({productName:f.products.find(p=>p.code==='STP-60P').name,moduleName:'تمیزکاری'});assert.equal((await f.dispatch(url,'POST',ordinary)).status,403);}}
  }finally{f.state.user=original;}
  f.sql.prepare('UPDATE products SET is_active=0 WHERE code=?').run('HPB-L');
  const inactive=await f.dispatch(url+'?optionsFor='+encodeURIComponent(f.handle.name)+'&recordMode=statistics_only');assert.deepEqual((await inactive.json()).routes,[]);assert.equal((await f.dispatch(url,'POST',f.payload())).status,400);
  f.sql.prepare('UPDATE products SET is_active=1 WHERE code=?').run('HPB-L');
  assert.deepEqual(f.snapshot(),before);assert.equal(f.sourceHash(),f.sourceSha256);
 }finally{f.sql.close();}
});

test('canonical Handle code follows its actual DB name and id and never infers an observation from a similar name with another code',{skip:privateDbSkip},async()=>{
 const f=await readyStatisticsFixture();try{
  const before=f.snapshot(),current={id:'LOCAL-CBA-EXISTING-HANDLE',name:'هندل با نام تغییر یافته در کپی آزمون'};
  // Change only this existing row on the disposable copy to catch runtime
  // assumptions about the old label or PRD-HPB-L id. No master is added.
  f.sql.prepare('UPDATE products SET id=?,name=? WHERE code=?').run(current.id,current.name,'HPB-L');
  let r=await f.dispatch('/api/module-records?optionsFor='+encodeURIComponent(current.name)+'&recordMode=statistics_only');assert.deepEqual((await r.json()).routes.map(m=>m.label),['بسته‌بندی']);
  r=await f.dispatch('/api/module-records','POST',f.payload({productName:current.name}));assert.equal(r.status,201,await r.clone().text());
  f.sql.prepare('UPDATE products SET code=? WHERE id=?').run('LOCAL-CBA-INVALID-CODE',current.id);
  r=await f.dispatch('/api/module-records?optionsFor='+encodeURIComponent(current.name)+'&recordMode=statistics_only');assert.deepEqual((await r.json()).routes,[]);
  assert.equal((await f.dispatch('/api/module-records','POST',f.payload({productName:current.name}))).status,400);
  f.sql.prepare('UPDATE products SET id=?,code=?,name=? WHERE id=?').run(f.handle.id,'HPB-L',f.handle.name,current.id);
  assert.deepEqual(f.snapshot(),before);assert.equal(f.sourceHash(),f.sourceSha256);
 }finally{f.sql.close();}
});

test('Handle packaging revisions do not inherit unrelated historical Stapler waste or return choices',{skip:privateDbSkip},async()=>{
 const f=await readyStatisticsFixture();try{
  const p=f.payload(),r=await f.dispatch('/api/module-records','POST',p);assert.equal(r.status,201,await r.clone().text());const id=(await r.json()).record.id;
  const name=f.sql.prepare("SELECT name FROM inventory_catalog WHERE code='ES024'").get().name;
  const rows=[{part:name,count:1,reason:'داده نامعتبر کپی',detail:'',kind:'waste'},{part:name,count:1,reason:'داده نامعتبر کپی',detail:'',kind:'return'}];f.sql.prepare('UPDATE module_records SET scrap_details=?,scrap_count=1,returned_count=1 WHERE id=?').run(JSON.stringify(rows),id);
  const before=f.snapshot(),edit={...p,action:'update',id,expectedRevision:0,reason:'تلاش حفظ قطعات نامرتبط در کپی',wasteRows:[rows[0]],returnRows:[rows[1]],returnedCount:1};
  const revised=await f.dispatch('/api/module-records','POST',edit);assert.equal(revised.status,400,await revised.clone().text());assert.deepEqual(f.snapshot(),before);assert.equal(f.sourceHash(),f.sourceSha256);
 }finally{f.sql.close();}
});

test('changing an applied statistical operation to Handle restores exact prior inputs once and never applies a Handle recipe',{skip:privateDbSkip},async()=>{
 const f=await readyStatisticsFixture();try{
  // Same controlled copy setup as the existing applied-consumption acceptance:
  // use existing stock and versioned route inputs, without adding identities.
  f.sql.exec("UPDATE inventory_items SET current_qty=MAX(current_qty,100) WHERE warehouse_id IN(SELECT id FROM warehouses WHERE code='WH-ASSEMBLY') AND catalog_item_id IN(SELECT e.catalog_id FROM assembly_flow_inputs i JOIN assembly_flow_entities e ON e.version_id=i.version_id AND e.entity_key=i.component_key WHERE i.parent_key='stapler:ربات سوزن')");
  const before=f.snapshot(),quantities=()=>f.sql.prepare('SELECT id,current_qty FROM inventory_items ORDER BY id').all(),stock=quantities();
  const original=f.payload({productName:f.products.find(p=>p.code==='STP-60P').name,moduleName:'ربات سوزن',needleType:'final',totalCount:2,healthyCount:2});
  const created=await f.dispatch('/api/module-records','POST',original);assert.equal(created.status,201,await created.clone().text());const saved=(await created.json()).record;assert.equal(saved.consumption.status,'applied');
  const edit={...f.payload(),action:'update',id:saved.id,expectedRevision:0,reason:'اصلاح هویت فعالیت آماری روی کپی'},headers={'Idempotency-Key':crypto.randomUUID()};
  const revised=await f.dispatch('/api/module-records','POST',edit,headers);assert.equal(revised.status,200,await revised.clone().text());
  assert.deepEqual(quantities(),stock);const receipt=()=>f.sql.prepare('SELECT status,reason FROM production_consumption_receipts WHERE record_id=? ORDER BY revision').all(saved.id);
  assert.deepEqual(receipt().map(r=>r.status),['applied','reversed','not_required']);assert.equal(receipt().at(-1).reason,'ready_product_packaging_statistics');
  const snapshot=f.snapshot(),receipts=receipt();assert.equal((await f.dispatch('/api/module-records','POST',edit,headers)).status,200);assert.deepEqual(receipt(),receipts);assert.deepEqual(f.snapshot(),snapshot);
  for(const table of Object.keys(before).filter(t=>!['inventory_items','inventory_movements','assembly_consumptions','production_supply_revision'].includes(t)))assert.equal(f.snapshot()[table],before[table],table);
  assert.equal(f.sourceHash(),f.sourceSha256);
 }finally{f.sql.close();}
});
