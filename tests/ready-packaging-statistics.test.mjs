import test from 'node:test';
import assert from 'node:assert/strict';
import {activityProducts} from '../app/lib/production-activity.mjs';
import {readyStatisticsFixture} from './fixtures/ready-packaging-statistics-api.mjs';

test('module statistics offers existing Handle and both Forceps products separately while physical choices stay unchanged',async()=>{
 const f=await readyStatisticsFixture();try{
  const before=f.snapshot();
  assert.equal(activityProducts(f.products).some(p=>p.code==='HPB-L'),false);
  const choices=activityProducts(f.products,{recordMode:'statistics_only'});
  assert.equal(choices.filter(p=>p.code==='HPB-L').length,1);
  assert.equal(choices.find(p=>p.code==='HPB-L').id,'PRD-HPB-L');
  for(const p of f.readyProducts)assert.deepEqual(choices.find(c=>c.code===p.code),{...p,shared:false});
  assert.equal(activityProducts(f.products).some(p=>['PA-BF-18','PA-BF-23'].includes(p.code)),false);
  const operational=activityProducts(f.products,{recordMode:'operational',includeForcepsObservations:true});
  assert.deepEqual(operational.filter(p=>['PA-BF-18','PA-BF-23'].includes(p.code)).map(p=>p.code).sort(),['PA-BF-18','PA-BF-23']);
  assert.equal(operational.some(p=>p.code==='HPB-L'),false);
  assert.deepEqual(f.snapshot(),before);assert.equal(f.sourceHash(),f.sourceSha256);
 }finally{f.sql.close();}
});

test('ready products use canonical identities and offer only their statistical activities',async()=>{
 const f=await readyStatisticsFixture();try{
  const before=f.snapshot();for(const product of f.readyProducts){const url='/api/module-records?optionsFor='+encodeURIComponent(product.name);
  const statistical=await f.dispatch(url+'&recordMode=statistics_only');assert.equal(statistical.status,200);
  const options=await statistical.json();assert.equal(options.active,true);
  const labels=product.code==='HPB-L'?['بسته‌بندی','کنترل کیفیت بسته‌بندی','چک محصول','چسباندن لیبل']:['بسته‌بندی','چسباندن لیبل','کنترل کیفیت'];
  assert.deepEqual(options.routes.map(r=>({label:r.label,group:r.group,parts:r.parts})),labels.map(label=>({label,group:'packaging',parts:[]})));
  }
  assert.deepEqual(f.snapshot(),before);assert.equal(f.sourceHash(),f.sourceSha256);
 }finally{f.sql.close();}
});

test('label attachment is available once for each packaging product and excluded from shared activity records',async t=>{
 const f=await readyStatisticsFixture();
 t.after(()=>f.sql.close());
 const variants=[
  ['BPD-10','تروکار 10 دوقلو','تروکار'],
  ['BPS-10','تروکار 10 سینگل','تروکار'],
  ['BPO-12','تروکار اپتیکال','تروکار'],
  ['TEST-CLIPS','کلیپس L','کلیپس'],
  ['TEST-OTHER','محصول بسته‌بندی آزمایشی','نمونه'],
 ];
 f.sql.prepare('UPDATE products SET name=? WHERE code=?').run(variants[0][1],variants[0][0]);
 const insert=f.sql.prepare('INSERT INTO products(id,code,name,family,is_active) VALUES(?,?,?,?,1)');
 for(const [code,name,family] of variants.slice(1))insert.run('TEST-LABEL-'+code,code,name,family);
 const names=[...f.readyProducts.map(p=>p.name),'استپلر 60P',...variants.map(([,name])=>name)];
 const aliases=['چسباندن لیبل','نصب لیبل محصول'];
 const url='/api/module-records';
 const selectOptions=(recordMode,optionsFor)=>f.dispatch(url+'?'+new URLSearchParams({recordMode,optionsFor}));
 const stockState=()=>['inventory_items','inventory_movements','assembly_consumptions','assembly_record_routes','workflow_module_outputs']
  .map(table=>f.sql.prepare('SELECT * FROM '+table+' ORDER BY rowid').all());
 const before=stockState();
 for(const [actor,recordMode] of [['usr-azizi','operational'],['usr-yazdan','statistics_only']]){
  await f.useActor(actor);
  const entry=f.payload({recordMode,inventoryPolicy:recordMode==='statistics_only'?'if_available':undefined});
  for(const name of names){
   const response=await selectOptions(recordMode,name);
   assert.equal(response.status,200,name);
   const options=(await response.json()).routes.filter(route=>aliases.includes(route.label));
   assert.equal(options.length,1,name+' '+recordMode);
   const [label]=options;
   assert.equal(label.group,'packaging',name);
   const payload={...entry,productName:name,moduleName:label.label};
   const preview=await f.dispatch(url,'POST',{...payload,action:'preview-inventory'});
   assert.equal(preview.status,200,await preview.clone().text());
   assert.deepEqual((await preview.json()).preview.inputs,[],name);
   const created=await f.dispatch(url,'POST',payload);
   assert.equal(created.status,201,await created.clone().text());
   const {record}=await created.json();
   assert.equal(record.product_name,name);
   assert.equal(record.module_name,label.label);
   if(name===variants[0][1]){
    const revised=await f.dispatch(url,'POST',{...payload,action:'update',id:record.id,expectedRevision:0,reason:'بازشماری آزمون',totalCount:4,healthyCount:4});
    assert.equal(revised.status,200,await revised.clone().text());
    assert.equal(f.sql.prepare('SELECT healthy_count FROM module_records WHERE id=?').get(record.id).healthy_count,4);
    const relocated=await f.dispatch(url,'POST',{...payload,action:'update',id:record.id,expectedRevision:1,reason:'آزمون هویت',productName:'تروکار 10'});
    assert.equal(relocated.status,422,await relocated.clone().text());
    assert.equal(f.sql.prepare('SELECT product_name FROM module_records WHERE id=?').get(record.id).product_name,name);
   }
  }
  for(const group of ['تروکار 10','تروکار 12']){
   const response=await selectOptions(recordMode,group);
   assert.equal(response.status,200);
   assert.ok(!(await response.json()).routes.some(route=>aliases.includes(route.label)),group+' '+recordMode);
   const historical=await f.dispatch(url+'?'+new URLSearchParams({recordMode,optionsFor:group,forRevision:'1'}));
   assert.ok((await historical.json()).routes.some(route=>route.label==='نصب لیبل محصول'));
   for(const moduleName of aliases)for(const action of ['preview-inventory','create']){
    const blocked=await f.dispatch(url,'POST',{...entry,action,productName:group,moduleName});
    assert.equal(blocked.status,422,await blocked.clone().text());
   }
  }
 }
 assert.deepEqual(stockState(),before);
});

test('Azizi can preview and record Handle operations without a packaging debit or defective Forceps movement',async()=>{
 const f=await readyStatisticsFixture();
 try{
  await f.useActor('usr-azizi');
  const before=f.snapshot();
  const url='/api/module-records';
  const formOptions=await (await f.dispatch(url+'?recordMode=operational&optionsFor='+encodeURIComponent(f.handle.name))).json();
  assert.deepEqual(formOptions.routes.map(r=>[r.label,r.operationalInformationOnly]),[
   ['بسته‌بندی',true],['کنترل کیفیت بسته‌بندی',true],['چک محصول',true],['چسباندن لیبل',true],
  ]);
  for(const {label} of formOptions.routes){
   const entry=f.payload({moduleName:label,recordMode:'operational',inventoryPolicy:undefined});
   const preview=await f.dispatch(url,'POST',{...entry,action:'preview-inventory'});
   assert.equal(preview.status,200,await preview.clone().text());
   assert.equal((await preview.json()).ready,true);
   const created=await f.dispatch(url,'POST',entry);
   assert.equal(created.status,201,await created.clone().text());
  }
  const invalid=await f.dispatch(url,'POST',f.payload({moduleName:'کنترل کیفیت بسته‌بندی',recordMode:'operational',inventoryPolicy:undefined,defectiveCount:1,defectiveSourceId:'foreign'}));
  assert.equal(invalid.status,400);
  assert.match((await invalid.json()).error,/فورسپس/);
  // Operational production entries invalidate the supply preview cache.
  const after=f.snapshot();
  assert.deepEqual(Object.keys(after).filter(name=>after[name]!==before[name]),['production_supply_revision']);
 }finally{f.sql.close();}
});

test('Handle and both Forceps statistics save replay and revise separately without stock WIP QC or physical packing effects',async()=>{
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

test('ready statistics reject unrelated modules and preserve actual actor active-product and count guards',async()=>{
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

test('canonical Handle code follows its actual DB name and keeps Handle-specific activities out of other active products',async()=>{
 const f=await readyStatisticsFixture();try{
  const before=f.snapshot(),current={id:'LOCAL-CBA-EXISTING-HANDLE',name:'هندل با نام تغییر یافته در کپی آزمون'};
  // Change only this existing row on the disposable copy to catch runtime
  // assumptions about the old label or PRD-HPB-L id. No master is added.
  f.sql.prepare('UPDATE products SET id=?,name=? WHERE code=?').run(current.id,current.name,'HPB-L');
  let r=await f.dispatch('/api/module-records?optionsFor='+encodeURIComponent(current.name)+'&recordMode=statistics_only');assert.deepEqual((await r.json()).routes.map(m=>m.label),['بسته‌بندی','کنترل کیفیت بسته‌بندی','چک محصول','چسباندن لیبل']);
  r=await f.dispatch('/api/module-records','POST',f.payload({productName:current.name}));assert.equal(r.status,201,await r.clone().text());
  f.sql.prepare('UPDATE products SET code=? WHERE id=?').run('LOCAL-CBA-INVALID-CODE',current.id);
  r=await f.dispatch('/api/module-records?optionsFor='+encodeURIComponent(current.name)+'&recordMode=statistics_only');assert.deepEqual((await r.json()).routes.map(m=>m.label),['چسباندن لیبل']);
  assert.equal((await f.dispatch('/api/module-records','POST',f.payload({productName:current.name}))).status,400);
  f.sql.prepare('UPDATE products SET id=?,code=?,name=? WHERE id=?').run(f.handle.id,'HPB-L',f.handle.name,current.id);
  assert.deepEqual(f.snapshot(),before);assert.equal(f.sourceHash(),f.sourceSha256);
 }finally{f.sql.close();}
});

test('Handle packaging revisions do not inherit unrelated historical Stapler waste or return choices',async()=>{
 const f=await readyStatisticsFixture();try{
  const p=f.payload(),r=await f.dispatch('/api/module-records','POST',p);assert.equal(r.status,201,await r.clone().text());const id=(await r.json()).record.id;
  const name=f.sql.prepare("SELECT name FROM inventory_catalog WHERE code='ES024'").get().name;
  const rows=[{part:name,count:1,reason:'داده نامعتبر کپی',detail:'',kind:'waste'},{part:name,count:1,reason:'داده نامعتبر کپی',detail:'',kind:'return'}];f.sql.prepare('UPDATE module_records SET scrap_details=?,scrap_count=1,returned_count=1 WHERE id=?').run(JSON.stringify(rows),id);
  const before=f.snapshot(),edit={...p,action:'update',id,expectedRevision:0,reason:'تلاش حفظ قطعات نامرتبط در کپی',wasteRows:[rows[0]],returnRows:[rows[1]],returnedCount:1};
  const revised=await f.dispatch('/api/module-records','POST',edit);assert.equal(revised.status,400,await revised.clone().text());assert.deepEqual(f.snapshot(),before);assert.equal(f.sourceHash(),f.sourceSha256);
 }finally{f.sql.close();}
});
