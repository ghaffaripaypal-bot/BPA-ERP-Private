import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,writeFileSync} from 'node:fs';
import {assemblyRouteOptions,assemblyConversionStatements} from '../app/lib/assembly-flow.mjs';
import {moduleOperationTitle,resolveModuleOperation} from '../app/lib/module-context.mjs';
import {moduleFixFixture,root} from './fixtures/operational-modules-api.mjs';
const source=new URL('output/liara-migration/release-0.22.72-offinstance-1792995417978/restored/erp.sqlite',root);
const privateCopy={skip:!existsSync(source)&&'Private restored source is local-only.'};
test('valve preproduction remains discoverable under its owner terminology and resolves old press aliases',()=>{
 for(const [value,title,alias]of [['پیش تولید ولو یک تکه','پیش‌تولید ولو یک‌تکه','پرس ولو یک‌تکه'],['پیش تولید ولو 4 تکه','پیش‌تولید ولو چهارتکه','پرس ولو چهارتکه']]){assert.equal(moduleOperationTitle(value),title);assert.equal(resolveModuleOperation(alias,[{label:value}])?.label,value);assert.equal(resolveModuleOperation(title,[{label:value}])?.label,value)}
});
test('new selections retire only exact alternate Stapler packing and preserve canonical 10/12 valve identities',privateCopy,async()=>{
 const f=await moduleFixFixture(),before=f.snapshot(),sourceHash=f.hash();try{
 for(const size of [5,10,12]){const response=await f.dispatch('/api/module-records?optionsFor='+encodeURIComponent('تروکار '+size));assert.equal(response.status,200);const b=await response.json();for(const label of ['پیش تولید ولو یک تکه','پیش تولید ولو 4 تکه']){const rows=b.routes.filter(r=>r.label===label);assert.equal(rows.length,size===5?0:1);if(size!==5){assert.equal(rows[0].entityKey,'trocar:'+label);assert.match(rows[0].title,/پیش‌تولید/);}}}
 const response=await f.dispatch('/api/module-records?optionsFor='+encodeURIComponent('استپلر 60P'));const b=await response.json();assert.equal(b.routes.some(r=>r.entityKey==='stapler:بسته بندی 03001'),false);assert.equal(b.routes.filter(r=>r.entityKey==='stapler:بسته بندی').length,1);
 assert.deepEqual(f.snapshot(),before);assert.equal(f.hash(),sourceHash);
 }finally{f.sql.close()}
});

test('alternate Stapler recipe is unavailable to new route selection',privateCopy,async()=>{const f=await moduleFixFixture();try{assert.equal((await assemblyRouteOptions(f.d1,'استپلر 60P')).routes.some(r=>r.entityKey==='stapler:بسته بندی 03001'),false)}finally{f.sql.close()}});

test('new canonical 10/12 valve statistics save with receipts and size-five / retired packing fail closed',privateCopy,async()=>{
 const f=await moduleFixFixture();try{f.sql.exec('UPDATE inventory_items SET current_qty=0');const before=f.snapshot(),hash=f.hash(),evidence=[];
 for(const size of [10,12])for(const label of ['پیش تولید ولو یک تکه','پیش تولید ولو 4 تکه']){const payload=f.payload('تروکار '+size,label),key=crypto.randomUUID(),r=await f.dispatch('/api/module-records','POST',payload,key);assert.equal(r.status,201,await r.clone().text());const b=await r.json();assert.equal(b.record.consumption.status,'skipped');assert.equal(b.record.record_mode??b.record.recordMode,'statistics_only');assert.equal((await f.dispatch('/api/module-records','POST',payload,key)).status,200);const edit=await f.dispatch('/api/module-records','POST',{...payload,action:'update',id:b.record.id,expectedRevision:0,reason:'اصلاح تعداد آمار آزمون محلی',totalCount:2,healthyCount:2});assert.equal(edit.status,200,await edit.clone().text());assert.equal(f.sql.prepare('SELECT module_name FROM module_records WHERE id=?').get(b.record.id).module_name,label);evidence.push({size,label,id:b.record.id,status:r.status,receipt:b.record.consumption,edit:edit.status});}
 for(const [product,label]of [['تروکار 5','پیش تولید ولو یک تکه'],['تروکار 5','پیش تولید ولو 4 تکه'],['استپلر 60P','بسته بندی 03001']]){const r=await f.dispatch('/api/module-records','POST',f.payload(product,label));assert.equal(r.status,400,await r.clone().text());evidence.push({product,label,rejected:r.status})}
 assert.deepEqual(f.snapshot(),before);assert.equal(f.hash(),hash);writeFileSync(new URL('output/operational-fixes-02273/modules/api-matrix.json',root),JSON.stringify({sourceSha256:hash,protectedTables:Object.keys(before),protectedUnchanged:true,evidence},null,2)+'\n');
 }finally{f.sql.close()}
});
test('retired recipe remains available only to explicit historical route read and unchanged historical statistics edit',privateCopy,async()=>{
 const f=await moduleFixFixture();try{const historical=await assemblyRouteOptions(f.d1,'استپلر 60P',{includeRetired:true});assert.equal(historical.routes.filter(r=>r.entityKey==='stapler:بسته بندی 03001').length,1);const payload=f.payload('استپلر 60P','کنترل بسته‌بندی');delete payload.inventoryPolicy;const r=await f.dispatch('/api/module-records','POST',payload);assert.equal(r.status,201,await r.clone().text());const b=await r.json();f.sql.prepare('UPDATE module_records SET module_name=? WHERE id=?').run('بسته بندی 03001',b.record.id);const before=f.snapshot();const edit=await f.dispatch('/api/module-records','POST',{...payload,moduleName:'بسته بندی 03001',action:'update',id:b.record.id,expectedRevision:0,reason:'اصلاح آمار تاریخی محلی',totalCount:2,healthyCount:2});assert.equal(edit.status,200,await edit.clone().text());assert.equal(f.sql.prepare('SELECT module_name FROM module_records WHERE id=?').get(b.record.id).module_name,'بسته بندی 03001');assert.deepEqual(f.snapshot(),before);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM production_consumption_receipts WHERE record_id=?').get(b.record.id).n,0);
 const moved=await f.dispatch('/api/module-records','POST',{...payload,moduleName:'بسته بندی 03001',action:'update',id:b.record.id,expectedRevision:1,reason:'تغییر هویت غیرمجاز آزمون',productName:'تروکار 10'});assert.equal(moved.status,400,await moved.clone().text());
 }finally{f.sql.close()}
});

test('new API payload cannot forge historical retired-route authority',privateCopy,async()=>{const f=await moduleFixFixture();try{const before=f.snapshot(),payload=f.payload('استپلر 60P','بسته بندی 03001');for(const patch of [{includeRetired:true},{restored:{}},{includeRetired:true,restored:[],action:'create'},{restored:{itemId:1000},captureInputs:true}]){const r=await f.dispatch('/api/module-records','POST',{...payload,...patch});assert.equal(r.status,400,await r.clone().text())}assert.deepEqual(f.snapshot(),before)}finally{f.sql.close()}});
