import test from 'node:test';
import assert from 'node:assert/strict';
import {moduleFixFixture} from './fixtures/operational-modules-api.mjs';

async function printingFixture(){const f=await moduleFixFixture({synthetic:true});f.state.user={...f.state.user,id:'usr-yazdan'};return f;}

const choices=[['تروکار 5','ET014'],['تروکار 10','ET050'],['تروکار 12','ET015'],['تروکار 5','ET028'],['استپلر 60P','ES024'],['استپلر 60P','ES017'],['تروکار 10','ET043'],['تروکار 12','ET045']];
const payload=(f,productName='تروکار 10')=>{const p=f.payload(productName,'چاپ قطعات');delete p.inventoryPolicy;return p;};
const details=(f,id)=>JSON.parse(f.sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(id).details_json);
const name=(f,code)=>f.sql.prepare('SELECT name FROM inventory_catalog WHERE code=?').get(code).name;
const part=(f,code)=>({part:name(f,code),count:1,reason:'آزمون محلی',detail:''});
const edit=(f,p,id,patch={})=>f.dispatch('/api/module-records','POST',{...p,action:'update',id,expectedRevision:0,reason:'اصلاح آمار چاپ روی کپی',...patch});

test('statistics print requires an approved size and family code, stores canonical name, replays once and rejects forged details without physical writes',async()=>{
 const f=await printingFixture();try{const before=f.snapshot(),hash=f.hash();
  for(const [product,code]of choices){const p=payload(f,product),key=crypto.randomUUID();
   for(const printedPart of [undefined,null,{},[],{code:product==='تروکار 5'?'ET043':'ET014'},{code:'ES016'},{code:'ES008'},{code:'ES021'},{code:'UNKNOWN'},{code:code.startsWith('ET')?'ES024':'ET050'}]){
    const r=await f.dispatch('/api/module-records','POST',{...p,printedPart});assert.equal(r.status,400,JSON.stringify({product,printedPart})+' '+await r.clone().text());
   }
   const input={...p,printedPart:{code,name:'نام جعلی'}},r=await f.dispatch('/api/module-records','POST',input,key);assert.equal(r.status,201,await r.clone().text());const saved=(await r.json()).record;
   assert.deepEqual(details(f,saved.id).printedPart,{code,name:name(f,code)});
   const replay=await f.dispatch('/api/module-records','POST',input,key);assert.equal(replay.status,200);assert.equal((await replay.json()).record.id,saved.id);
   const options=await f.dispatch('/api/module-records?optionsFor='+encodeURIComponent(product)+'&recordMode=statistics_only');assert.equal(options.status,200);const row=(await options.json()).routes.find(m=>m.label==='چاپ قطعات');assert.ok(row.printingParts.some(p=>p.code===code));
  }
  assert.deepEqual(f.snapshot(),before);assert.equal(f.hash(),hash);
 }finally{f.sql.close();}
});
test('statistics create and revisions reject excluded waste and return parts and operational printing requires an approved selection',async()=>{
 const f=await printingFixture();try{const before=f.snapshot(),p=payload(f),good={...p,printedPart:{code:'ET050'}};
  for(const code of ['ET014','ES016','ES008'])for(const field of ['wasteRows','previousModuleReturnDetails']){const row=part(f,code),r=await f.dispatch('/api/module-records','POST',{...good,[field]:[row],...(field==='previousModuleReturnDetails'?{returnedCount:1}:{})});assert.equal(r.status,400,await r.clone().text());}
  const r=await f.dispatch('/api/module-records','POST',good);assert.equal(r.status,201);const id=(await r.json()).record.id;
  for(const patch of [{printedPart:{code:'ET014'}},{printedPart:{code:'ES024'}},{wasteRows:[part(f,'ET014')]},{returnRows:[part(f,'ET014')]}])assert.equal((await edit(f,good,id,patch)).status,400);
  const old={...p};delete old.recordMode;const legacy=await f.dispatch('/api/module-records','POST',old);assert.equal(legacy.status,400,await legacy.clone().text());
  const oldOptions=await f.dispatch('/api/module-records?optionsFor='+encodeURIComponent(p.productName));assert.ok((await oldOptions.json()).routes.find(m=>m.label==='چاپ قطعات').parts.includes(name(f,'ET014')));
  assert.deepEqual(f.snapshot(),before);
 }finally{f.sql.close();}
});
test('legacy missing print identity permits notes and time edits, requires a real selection for count changes and entering print, and clears on exit',async()=>{
 const f=await printingFixture();try{const before=f.snapshot(),p=payload(f),r=await f.dispatch('/api/module-records','POST',{...p,printedPart:{code:'ET050'}});assert.equal(r.status,201);const id=(await r.json()).record.id;
  f.sql.prepare("UPDATE record_operation_details SET details_json=json_remove(details_json,'$.printedPart') WHERE record_id=?").run(id);
  assert.equal((await edit(f,p,id,{notes:'یادداشت قدیمی',startTime:'08:15'})).status,200);assert.equal(details(f,id).printedPart,undefined);
  for(const patch of [{totalCount:2,healthyCount:2},{healthyCount:0,repairPendingCount:1},{repairedCount:1},{washingCount:1},{wasteRows:[part(f,'ET050')]},{returnRows:[part(f,'ET050')]}]){const e=await edit(f,p,id,{expectedRevision:1,...patch});assert.equal(e.status,400,await e.clone().text());}
  const selected=await edit(f,p,id,{expectedRevision:1,totalCount:2,healthyCount:2,printedPart:{code:'ET050',name:'جعل'}});assert.equal(selected.status,200,await selected.clone().text());assert.deepEqual(details(f,id).printedPart,{code:'ET050',name:name(f,'ET050')});
  const leaving=await edit(f,p,id,{expectedRevision:2,moduleName:'تمیزکاری',printedPart:{code:'ET050'}});assert.equal(leaving.status,400);
  const left=await edit(f,p,id,{expectedRevision:2,moduleName:'تمیزکاری'});assert.equal(left.status,200,await left.clone().text());assert.equal(details(f,id).printedPart,undefined);
  const entering=await edit(f,p,id,{expectedRevision:3,moduleName:'چاپ قطعات'});assert.equal(entering.status,400);
  assert.deepEqual(f.snapshot(),before);
 }finally{f.sql.close();}
});
test('frozen print snapshots survive notes-only edits but changed counts revalidate active catalog and revision races remain fenced',async()=>{
 const f=await printingFixture();try{const p=payload(f),r=await f.dispatch('/api/module-records','POST',{...p,printedPart:{code:'ET050'}});assert.equal(r.status,201);const id=(await r.json()).record.id,old=details(f,id).printedPart;
  f.sql.prepare('UPDATE inventory_catalog SET is_active=0 WHERE code=?').run('ET050');
  assert.equal((await edit(f,p,id,{notes:'یادداشت بدون تغییر چاپ'})).status,200);assert.deepEqual(details(f,id).printedPart,old);
  assert.equal((await edit(f,p,id,{expectedRevision:1,totalCount:2,healthyCount:2})).status,400);
  f.sql.prepare('UPDATE inventory_catalog SET is_active=1 WHERE code=?').run('ET050');
  const changed=await edit(f,p,id,{expectedRevision:1,totalCount:2,healthyCount:2,printedPart:{code:'ET043',name:'جعل'}});assert.equal(changed.status,200,await changed.clone().text());
  assert.deepEqual(details(f,id).printedPart,{code:'ET043',name:name(f,'ET043')});
  assert.equal((await edit(f,p,id,{expectedRevision:1,totalCount:2,healthyCount:2,printedPart:{code:'ET050'}})).status,409);
  const history=f.sql.prepare('SELECT after_data FROM production_record_revisions WHERE source_id=? ORDER BY revision DESC LIMIT 1').get(id);assert.deepEqual(JSON.parse(JSON.parse(history.after_data).operationDetails).printedPart,details(f,id).printedPart);
 }finally{f.sql.close();}
});
test('legacy inconsistent stored scrap and return scalars cannot silently change without choosing a print piece',async()=>{
 const f=await printingFixture();try{for(const column of ['scrap_count','returned_count']){
  const p=payload(f),r=await f.dispatch('/api/module-records','POST',{...p,printedPart:{code:'ET050'}});assert.equal(r.status,201);const id=(await r.json()).record.id;
  f.sql.prepare("UPDATE record_operation_details SET details_json=json_remove(details_json,'$.printedPart') WHERE record_id=?").run(id);
  f.sql.prepare('UPDATE module_records SET '+column+'=1 WHERE id=?').run(id);
  const changed=await edit(f,p,id,{notes:'ویرایش یادداشت بدون اجازه تغییر شمارش'});assert.equal(changed.status,400,await changed.clone().text());
  assert.equal(f.sql.prepare('SELECT '+column+' n FROM module_records WHERE id=?').get(id).n,1);
 }}finally{f.sql.close();}
});
test('legacy excluded print waste and returns keep exactly their historical quantities even with a valid current print selection',async()=>{
 const f=await printingFixture();try{
  for(const [product,code,current]of [['تروکار 10','ET014','ET050'],['استپلر 60P','ES016','ES017'],['استپلر 60P','ES008','ES024']])for(const kind of ['waste','return'])for(const change of ['increase','remove','duplicate']){
   const p={...payload(f,product),printedPart:{code:current}},r=await f.dispatch('/api/module-records','POST',p);assert.equal(r.status,201);const id=(await r.json()).record.id,row=part(f,code),column=kind==='waste'?'scrap_count':'returned_count';
   f.sql.prepare('UPDATE module_records SET scrap_details=?,'+column+'=1 WHERE id=?').run(JSON.stringify([{...row,kind}]),id);
   const field=kind==='waste'?'wasteRows':'returnRows',rows=change==='increase'?[{...row,count:2}]:change==='remove'?[]:[row,row];
   const bad=await edit(f,p,id,{[field]:rows});assert.equal(bad.status,400,JSON.stringify({product,kind,change})+' '+await bad.clone().text());
   const okay=await edit(f,p,id,{notes:'حفظ مقدار قطعه قدیمی',...(kind==='return'?{returnRows:[row]}:{wasteRows:[row]})});assert.equal(okay.status,200,await okay.clone().text());
   assert.equal(f.sql.prepare('SELECT '+column+' n FROM module_records WHERE id=?').get(id).n,1);
  }
 }finally{f.sql.close();}
});

test('statistics print API lists exactly the active unique catalog identities for each current size and family',async()=>{
 const f=await printingFixture();
 try{
  const expected=[
   ['تروکار 5',['ET014','ET028']],
   ['تروکار 10',['ET050','ET043']],
   ['تروکار 12',['ET015','ET045']],
   ['استپلر 60P',['ES024','ES017']],
  ];
  const before=f.snapshot();
  const options=async productName=>{
   const query=new URLSearchParams({optionsFor:productName,recordMode:'statistics_only'});
   const r=await f.dispatch('/api/module-records?'+query);
   assert.equal(r.status,200,await r.clone().text());
   const route=(await r.json()).routes.find(row=>row.label==='چاپ قطعات');
   assert.ok(route);
   return route;
  };
  for(const [productName,codes] of expected){
   const {parts,printingParts}=await options(productName);
   const selected=codes.map(code=>({code,name:name(f,code)}));
   assert.deepEqual(printingParts,selected);
   assert.deepEqual(parts,selected.map(part=>part.name));
  }
  assert.deepEqual(f.snapshot(),before);
  f.sql.exec("UPDATE inventory_catalog SET is_active=0 WHERE code='ET043'");
  f.sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('LOCAL-DUPLICATE-PRINT','et050','نام تکراری آزمون','عدد',1)");
  const afterSelection=f.snapshot();
  assert.deepEqual((await options('تروکار 10')).printingParts,[]);
  assert.deepEqual((await options('استپلر 60P')).printingParts.map(part=>part.code),['ES024','ES017']);
  assert.deepEqual(f.snapshot(),afterSelection);
 }finally{f.sql.close();}
});

test('Azizi can record active EOT003 only for optical printing without a physical stock write',async()=>{
 const f=await printingFixture();
 try{
  f.state.user={...f.state.user,id:'usr-azizi'};
  f.sql.exec(`
   INSERT OR IGNORE INTO products(id,code,name,family) VALUES('LOCAL-PRINT-OPTICAL','BPO-12','تروکار 12 اپتیک','تروکار');
   INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('LOCAL-OPTICAL-CAP','EOT003','آپرکپ اپتیکال','عدد',1);
  `);
  const before=f.snapshot();
  const code='EOT003',productName='تروکار 12 اپتیک';
  const options=await f.dispatch('/api/module-records?optionsFor='+encodeURIComponent(productName));
  const print=(await options.json()).routes.find(row=>row.label==='چاپ قطعات');
  assert.equal(print.operationalInformationOnly,true);
  assert.deepEqual(print.printingParts.find(part=>part.code===code),{code,name:'آپرکپ اپتیکال'});
  const input={...payload(f,productName),recordMode:'operational',printedPart:{code,name:'نام جعلی'}};
  const ordinary=await f.dispatch('/api/module-records','POST',{...input,productName:'تروکار 12'});
  assert.equal(ordinary.status,400,await ordinary.clone().text());
  const created=await f.dispatch('/api/module-records','POST',input);
  assert.equal(created.status,201,await created.clone().text());
  const {record}=await created.json();
  assert.deepEqual(details(f,record.id).printedPart,{code,name:'آپرکپ اپتیکال'});
  assert.equal(details(f,record.id).operationalObservation,true);
  assert.deepEqual(f.snapshot(),before);
 }finally{f.sql.close();}
});
