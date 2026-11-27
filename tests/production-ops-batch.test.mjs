import test from 'node:test';
import assert from 'node:assert/strict';
import {supportActivities,validateModuleOperation} from '../app/lib/production-activity.mjs';
import {existsSync} from 'node:fs';
import {moduleFixFixture,source} from './fixtures/operational-modules-api.mjs';
import {decodeModuleDetails} from '../app/lib/module-context.mjs';
import * as context from '../app/lib/module-context.mjs';
import {resolveApprovedAssemblyIdentity} from '../app/lib/assembly-source-approvals.mjs';
import {assemblyConversionStatements} from '../app/lib/assembly-flow.mjs';
const privateCopy={skip:!existsSync(source)&&'Private restored source is local-only.'};
const jawActivities=['دمونتاژ فک فلزی','جا انداختن کارتریج فک دمونتاژی'];
test('owner approved mandrel springs use exact catalog identities only in approved new operations',()=>{
 const key={entity_key:'trocar:فنر کلید',family:'trocar',kind:'raw',name:'فنر کلید',catalog_id:'OLD',catalog_code:'ITM-55B210CF',unit:'عدد',stock_status:'linked'};
 const bottom={...key,entity_key:'trocar:فنر کف بلند',name:'فنر کف بلند',catalog_id:'',catalog_code:'',unit:'',stock_status:'unit_or_code_missing'};
 const cat=[{id:'KEY',code:'ET022',base_unit:'عدد',is_active:1},{id:'BOTTOM',code:'ET020',base_unit:'عدد',is_active:1}];
 for(const parentKey of ['trocar:ماندرن پلی کربنات سایز 5','trocar:ماندرن استیل سایز 5','trocar:ماندرن سایز 10','trocar:ماندرن استیل سایز 10','trocar:ماندرن سایز 12','trocar:ماندرن استیل سایز 12']){assert.equal(resolveApprovedAssemblyIdentity(key,cat,{parentKey}).catalog_id,'KEY');assert.equal(resolveApprovedAssemblyIdentity({...key,unit:'رول'},cat,{parentKey}).stock_status,'unit_or_code_missing');}
 assert.equal(resolveApprovedAssemblyIdentity(bottom,cat,{parentKey:'trocar:ماندرن پلی کربنات سایز 5'}).catalog_id,'BOTTOM');
 assert.equal(resolveApprovedAssemblyIdentity({...bottom,unit:'رول'},cat,{parentKey:'trocar:ماندرن پلی کربنات سایز 5'}).stock_status,'unit_or_code_missing');
 assert.equal(resolveApprovedAssemblyIdentity(bottom,cat,{parentKey:'trocar:ماندرن استیل سایز 5'}).catalog_id,'BOTTOM');
 assert.equal(resolveApprovedAssemblyIdentity(bottom,cat,{parentKey:'trocar:ماندرن استیل سایز 5',legacyRevision:true}).stock_status,'unit_or_code_missing');
 assert.equal(resolveApprovedAssemblyIdentity(key,cat,{parentKey:'trocar:مسیر دیگر'}).catalog_id,'OLD');
 assert.equal(resolveApprovedAssemblyIdentity(key,cat,{parentKey:'trocar:ماندرن سایز 10',legacyRevision:true}).catalog_id,'OLD');
 assert.equal(resolveApprovedAssemblyIdentity({...key,catalog_id:'FUTURE',catalog_code:'ET999'},cat,{parentKey:'trocar:ماندرن سایز 10'}).catalog_id,'FUTURE');
 for(const missing of [[],[cat[1]],[{...cat[0],is_active:0}],[cat[0],{...cat[0],id:'DUP',code:'et022'}]])assert.notEqual(resolveApprovedAssemblyIdentity(key,missing,{parentKey:'trocar:ماندرن سایز 10'}).stock_status,'linked');
});
test('owner approved count identities resolve only their exact source operation context',()=>{
 for(const [name,code,parentKey]of [['سیلیکون کانولا','ET034','trocar:پرس کانولا سایز 10'],['فنر کف کوتاه','ET020','trocar:ماندرن سایز 10']]){
  const e={entity_key:'trocar:'+name,family:'trocar',kind:'raw',name,catalog_id:'',catalog_code:'',unit:'',stock_status:'unit_or_code_missing',quantity:1},c={id:'APPROVED',code,base_unit:'عدد',is_active:1},frozen=JSON.stringify(e);
  const r=resolveApprovedAssemblyIdentity(e,[c],{parentKey});assert.equal(r.catalog_code,code);assert.equal(r.unit,'عدد');assert.equal(r.stock_status,'linked');assert.equal(r.quantity,1);assert.equal(r.unitApproval,undefined);assert.match(r.identityApproval.source,/۱۴۰۵\/۰۸\/۱۲/);
  for(const opts of [{},{parentKey:'trocar:مسیر دیگر'},{parentKey:'trocar:ماندرن سایز 5'}])assert.equal(resolveApprovedAssemblyIdentity(e,[c],opts).stock_status,'unit_or_code_missing');
  for(const catalog of [[],[{...c,is_active:0}],[{...c,base_unit:'بسته'}],[c,{...c,id:'DUP',code:code.toLowerCase()}]])assert.equal(resolveApprovedAssemblyIdentity(e,catalog,{parentKey}).stock_status,'unit_or_code_missing');
  for(const patch of [{family:'clips'},{kind:'module'},{name:'نام دیگر'},{entity_key:'trocar:نام دیگر'},{unit:'کیلوگرم'},{catalog_id:'OTHER',catalog_code:'OTHER'}])assert.equal(resolveApprovedAssemblyIdentity({...e,...patch},[c],{parentKey}).stock_status,'unit_or_code_missing');assert.equal(JSON.stringify(e),frozen);
 }
});
test('Cannula 10 and all four short-spring mandrel previews use approved stock and leave the recipe unchanged',async()=>{
 const f=await moduleFixFixture({synthetic:true});
 try{
  const variants=[
   ['تروکار 10','پرس کانولا سایز 10','سیلیکون کانولا','ET034'],
   ['تروکار 10','ماندرن سایز 10','فنر کف کوتاه','ET020'],
   ['تروکار استیل 10','ماندرن استیل سایز 10','فنر کف کوتاه','ET020'],
   ['تروکار 12','ماندرن سایز 12','فنر کف کوتاه','ET020'],
   ['تروکار استیل 12','ماندرن استیل سایز 12','فنر کف کوتاه','ET020'],
  ];
  f.sql.exec(`
   INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
     VALUES('LOCAL-PREVIEW','local-preview-hash','1405/08/01','پیش‌نمایش آزمون','usr-azizi','آزمون محلی');
   INSERT INTO assembly_flow_entities(version_id,entity_key,name,family,kind,stock_status) VALUES
     ('LOCAL-PREVIEW','trocar:سیلیکون کانولا','سیلیکون کانولا','trocar','raw','unit_or_code_missing'),
     ('LOCAL-PREVIEW','trocar:فنر کف کوتاه','فنر کف کوتاه','trocar','raw','unit_or_code_missing');
  `);
  for(const [part,code] of [['سیلیکون کانولا','ET034'],['فنر کف کوتاه','ET020']]){
   f.sql.prepare(`INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES(?,?,?,'عدد',1)`).run('LOCAL-CAT-'+code,code,part);
   const stock=f.sql.prepare(`INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,catalog_item_id)
    VALUES(?,'SYN-WH-ASSEMBLY',?,'عدد',?,?)`);
   stock.run('LOCAL-STOCK-'+code,'نام کاتالوگی آزمون '+code,1,'LOCAL-CAT-'+code);
   stock.run('LOCAL-DECOY-'+code,part,50,'');
  }
  for(const [,stage,part] of variants){
   f.sql.prepare(`INSERT INTO assembly_flow_entities(version_id,entity_key,name,family,kind)
    VALUES('LOCAL-PREVIEW',?,?,'trocar','module')`).run('trocar:'+stage,stage);
   f.sql.prepare(`INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row)
    VALUES('LOCAL-PREVIEW',?,?,1,1)`).run('trocar:'+stage,'trocar:'+part);
  }
  const before=f.snapshot();
  for(const [productName,moduleName,name,code] of variants){
   const preview={inputs:[],issues:[]};
   await assemblyConversionStatements(f.d1,{recordId:'LOCAL-PREVIEW',productName,moduleName,totalCount:2,healthyCount:2,preview});
   assert.deepEqual(preview.inputs,[{name,unit:'عدد',requiredQty:2,availableQty:1,shortage:1,reusable:false,catalogCode:code}]);
   assert.equal(preview.issues.length,1);
   assert.ok(preview.issues[0].includes(code));
  }
  assert.deepEqual(f.snapshot(),before);
 }finally{f.sql.close();}
});

if(existsSync(source))test('current cannula10 and module-two previews resolve approved identities without rewriting source recipe or stock',async()=>{
 const f=await moduleFixFixture();try{const before=f.snapshot(),hash=f.hash();
  for(const moduleName of ['پرس کانولا سایز 10','ماندرن سایز 10','ماندرن استیل سایز 10','ماندرن سایز 12','ماندرن استیل سایز 12']){
   const size=moduleName.endsWith('12')?'12':'10',preview={inputs:[],issues:[]};await assemblyConversionStatements(f.d1,{recordId:'LOCAL-PREVIEW',productName:'تروکار '+size,moduleName,totalCount:2,healthyCount:2,wasteRows:[],preview});
   const input=preview.inputs.find(row=>row.name===(moduleName.startsWith('پرس')?'سیلیکون کانولا':'فنر کف کوتاه'));assert.ok(input);assert.equal(input.unit,'عدد');assert.equal(input.requiredQty,2);
  }
  assert.deepEqual(f.snapshot(),before);assert.equal(f.hash(),hash);
 }finally{f.sql.close();}
});
test('inactive route fallback receives print metadata without gaining any physical server route',()=>{
 const fallback=[{label:'چاپ قطعات',parts:['آپرکپ']},{label:'مسیر قدیمی',parts:['قطعه قبلی']}],metadata=[{label:'چاپ قطعات',parts:['نام واقعی مصوب']},{label:'مسیر فیزیکی جدید',parts:['ورودی جدید']}];
 const rows=context.moduleContextWithPrintParts(fallback,metadata);
 assert.deepEqual(rows,[{label:'چاپ قطعات',parts:['نام واقعی مصوب']},{label:'مسیر قدیمی',parts:['قطعه قبلی']}]);
 assert.deepEqual(context.moduleContextWithPrintParts(fallback,[])[0].parts,[]);assert.equal(fallback[0].parts[0],'آپرکپ');
});
test('current canonical valves and all three needle scrap sizes save replay and edit with physical tables unchanged',privateCopy,async()=>{
 const f=await moduleFixFixture();try{const before=f.snapshot(),hash=f.hash();
  const cases=[...[10,12].flatMap(size=>['پیش تولید ولو یک تکه','پیش تولید ولو 4 تکه'].map(moduleName=>({productName:'تروکار '+size,moduleName}))),...['ربات سوزن','رکورد سوزن','QC سوزن'].map(moduleName=>({productName:'استپلر 60P',moduleName,needleType:moduleName==='رکورد سوزن'?'':'final',wasteRows:['3','3.5','4'].map((size,i)=>({part:'منگنه استپلر سایز '+size,count:i+1,reason:'آزمون محلی',detail:''}))}))];
  for(const row of cases){const payload={...f.payload(row.productName,row.moduleName),...row};delete payload.inventoryPolicy;const key=crypto.randomUUID(),r=await f.dispatch('/api/module-records','POST',payload,key);assert.equal(r.status,201,await r.clone().text());const b=await r.json();assert.equal(b.record.consumption,null);
   const replay=await f.dispatch('/api/module-records','POST',payload,key);assert.equal(replay.status,200);assert.equal((await replay.json()).record.id,b.record.id);
   const edit=await f.dispatch('/api/module-records','POST',{...payload,action:'update',id:b.record.id,expectedRevision:0,reason:'اصلاح آمار روی کپی جاری',totalCount:2,healthyCount:2});assert.equal(edit.status,200,await edit.clone().text());
   if(row.wasteRows)assert.deepEqual(decodeModuleDetails(f.sql.prepare('SELECT scrap_details FROM module_records WHERE id=?').get(b.record.id).scrap_details).waste.map(w=>({part:w.part,count:w.count})),row.wasteRows.map(w=>({part:w.part,count:w.count})));
  }
  assert.deepEqual(f.snapshot(),before);assert.equal(f.hash(),hash);
 }finally{f.sql.close();}
});
test('jaw support work is selectable and requires explicit part quantity and size without a module identity',()=>{
 for(const activityName of jawActivities){
  assert.ok(supportActivities.includes(activityName),activityName);
  const counts={activityName,moduleName:'',totalCount:0,healthyCount:0};
  assert.throws(()=>validateModuleOperation({},counts),/قطعه/);
  const supportWork={partName:'فک فلزی',quantity:3,size:'60P',productName:'استپلر 60P'};
  assert.deepEqual(validateModuleOperation({supportWork},counts).supportWork,supportWork);
  for(const patch of [{quantity:0},{quantity:1.5},{size:''},{partName:''}])assert.throws(()=>validateModuleOperation({supportWork:{...supportWork,...patch}},counts));
 }
});
if(existsSync(source))test('module print choices use only approved catalog identities for the selected product family',async()=>{
 const f=await moduleFixFixture();try{const before=f.snapshot(),hash=f.hash();
  for(const [productName,codes]of [['تروکار 10',['ET015','ET050','ET028','ET043','ET045']],['استپلر 60P',['ES017','ES024']]]){
   const r=await f.dispatch('/api/module-records?optionsFor='+encodeURIComponent(productName)+'&recordMode=statistics_only');assert.equal(r.status,200);
   const parts=(await r.json()).routes.find(row=>row.label==='چاپ قطعات').parts;
   const approved=codes.map(code=>f.sql.prepare('SELECT name FROM inventory_catalog WHERE code=? AND is_active=1').get(code).name);
   assert.deepEqual([...parts].sort(),[...approved].sort());
   assert.ok(!parts.includes('آپرکپ'));assert.ok(!parts.includes('التراسونیک بالا'));
   for(const code of ['ES021','ES009'])assert.ok(!parts.includes(f.sql.prepare('SELECT name FROM inventory_catalog WHERE code=?').get(code).name));
  }
  assert.deepEqual(f.snapshot(),before);assert.equal(f.hash(),hash);
 }finally{f.sql.close();}
});
test('jaw support create replay and revision retain details and helpers without stock or master writes',async()=>{
 const f=await moduleFixFixture({synthetic:true});try{
  f.sql.exec("INSERT INTO personnel(id,personnel_no,full_name,department,job_title,is_active) VALUES('SYN-PERSON-2','SYN-002','کمک اپراتور آزمون','مونتاژ','بسته‌بندی',1)");
  const before=f.snapshot();
  for(const activityName of jawActivities){
   const base=f.payload('',''),helper=f.sql.prepare('SELECT id FROM personnel WHERE is_active=1 AND id<>? LIMIT 1').get(base.operatorPersonnelId);
   const payload={...base,activityType:'support',recordMode:'operational',inventoryPolicy:undefined,activityName,totalCount:0,healthyCount:0,supportWork:{partName:'فک فلزی',quantity:3,size:'60P',productName:'استپلر 60P'},helpers:[{personnelId:helper.id,startTime:'08:15',endTime:'09:00',downtimeMinutes:5}]},key=crypto.randomUUID();
   const bad=await f.dispatch('/api/module-records','POST',{...payload,supportWork:undefined});assert.equal(bad.status,400);
   const r=await f.dispatch('/api/module-records','POST',payload,key);assert.equal(r.status,201,await r.clone().text());const b=await r.json();
   assert.equal(b.record.consumption,null);const replay=await f.dispatch('/api/module-records','POST',payload,key);assert.equal(replay.status,200);assert.equal((await replay.json()).record.id,b.record.id);
   assert.equal(f.sql.prepare('SELECT actual_minutes FROM module_record_helpers WHERE module_record_id=?').get(b.record.id).actual_minutes,40);
   const edit=await f.dispatch('/api/module-records','POST',{...payload,action:'update',id:b.record.id,expectedRevision:0,reason:'اصلاح جزئیات آزمون محلی',supportWork:{...payload.supportWork,quantity:4}});assert.equal(edit.status,200,await edit.clone().text());
   const details=JSON.parse(f.sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(b.record.id).details_json);assert.deepEqual(details.supportWork,{...payload.supportWork,quantity:4});
   assert.equal(f.sql.prepare('SELECT count(*) n FROM production_record_revisions WHERE source_id=?').get(b.record.id).n,1);
   assert.equal(f.sql.prepare('SELECT actual_minutes FROM module_record_helpers WHERE module_record_id=?').get(b.record.id).actual_minutes,40);
  }
  assert.deepEqual(f.snapshot(),before);
 }finally{f.sql.close();}
});
