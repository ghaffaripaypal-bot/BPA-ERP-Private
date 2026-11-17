import test from 'node:test';
import assert from 'node:assert/strict';
import * as policy from '../app/lib/ready-product-packaging-policy.mjs';
import {activityProducts} from '../app/lib/production-activity.mjs';
import {productionEntryAvailability} from '../app/lib/production-entry-availability.mjs';
import {bomReadiness} from '../app/lib/definition-readiness.mjs';
import {readyCanonicalName,isReadyAuthenticityLine} from '../app/lib/ready-product-identity.mjs';
const catalog=[{id:'bulk',code:'PA-BF-18',name:'فورسپس سایز ۱۸',baseUnit:'عدد',isActive:1},{id:'label',code:'EL009',name:'لیبل جعبه',baseUnit:'رول',isActive:1},{id:'box',code:'EP049',name:'جعبه فورسپس',baseUnit:'عدد',isActive:1},{id:'roll',code:'EP002',name:'رول بسته‌بندی',baseUnit:'رول',isActive:1},{id:'weight',code:'REAL-W',name:'ماده وزن‌دار',baseUnit:'کیلوگرم',isActive:1}];
const line=(id,catalogId,quantity,unit='')=>{const c=catalog.find(c=>c.id===catalogId);return{id,catalogItemId:catalogId,itemCode:c?.code||'',itemName:c?.name||'',quantity,unit:unit||c?.baseUnit,section:'بسته‌بندی',notes:'',el009LinePolicy:'owner-500-v1'};};
const bom=(lines)=>({id:'R',revisionNo:3,productCode:'PA-BF-18',productActive:true,status:'active',bulkCatalogItemId:'bulk',lines});
test('selected BOM amounts drive every line, preserve distinct code purposes and round each base-unit line',()=>{
 const b=bom([line('SOURCE','bulk','1'),line('L1','label','1/10','عدد'),line('L2','label','1/100','عدد'),line('BOX','box','1/10'),line('ROLL','roll','0.30/200'),line('WEIGHT','weight','2','گرم')]);
 const p=policy.readyBomPlan('PA-BF-18',101,b,catalog);assert.equal(p.lines.find(l=>l.id==='ROLL').quantity,.1515);assert.equal(p.lines.find(l=>l.id==='WEIGHT').quantity,.202);assert.equal(p.lines.find(l=>l.id==='BOX').quantity,11);assert.equal(p.boxes,11);assert.equal(p.cartons,0);assert.equal(p.lines.filter(l=>l.code==='EL009').length,2);assert.equal(p.sourceLines.length,1);assert.equal(p.lines.some(l=>l.id==='SOURCE'),false);
 const changed=structuredClone(b);changed.lines.find(l=>l.id==='L1').quantity='2/10';assert.equal(policy.readyBomPlan('PA-BF-18',101,changed,catalog).lines.find(l=>l.id==='L1').quantity,0.0404);
});
test('only exact blank-code authenticity is noninventory; its BOM amount is authoritative',()=>{
 const auth={id:'AUTH',itemName:'برچسب اصالت کالا',itemCode:'',catalogItemId:'',quantity:'2',unit:'عدد',section:'بسته‌بندی'};
 const p=policy.readyBomPlan('PA-BF-18',3,bom([auth,line('B','box','1')]),catalog);assert.equal(p.authenticityLabelCount,6);assert.equal(p.nonInventoryLines[0].quantity,6);assert.equal(p.lines.length,1);
 for(const bad of [{...auth,itemCode:'EO864'},{...auth,catalogItemId:'label',itemCode:'EL009'},{...auth,itemName:'قلم نامشخص'}])assert.throws(()=>policy.readyBomPlan('PA-BF-18',3,bom([bad]),catalog));
 const wrong={id:'wrong-auth',code:'EO864',name:'برچسب اصالت 10001',baseUnit:'عدد',isActive:1};assert.throws(()=>policy.readyBomPlan('PA-BF-18',3,bom([{...auth,itemName:wrong.name,itemCode:wrong.code,catalogItemId:wrong.id}]),[...catalog,wrong]));
});
test('source BOM line is evidence only at exact1:1; missing/mismapped/contradictory lines never silently pass',()=>{
 for(const q of ['2','0','1/2'])assert.throws(()=>policy.readyBomPlan('PA-BF-18',2,bom([line('S','bulk',q)]),catalog));
 for(const b of [null,bom([]),{...bom([line('B','box','1')]),productCode:'HPB-L'},{...bom([line('B','box','1')]),status:'archived'},{...bom([line('B','box','1')]),productActive:false},bom([{...line('B','box','1'),catalogItemId:''}]),bom([line('B','box','1','رول')])])assert.throws(()=>policy.readyBomPlan('PA-BF-18',2,b,catalog));
 assert.throws(()=>policy.readyBomPlan('PA-BF-18',2,bom([line('S1','bulk','1'),line('S2','bulk','1')]),catalog));
});
test('three packing-only masters never become module choices or order-issuance guidance; old manufacturing identities retained',()=>{
 const p=[...['HPB-L','PA-BF-18','PA-BF-23'].map(code=>({id:'PRD-'+code,code,name:'هر نام واقعی',isActive:true})),{id:'OLD',code:'OLD',name:'هندل مشابه مجاز',isActive:true}];
 assert.deepEqual(activityProducts(p).map(p=>p.id),['OLD']);assert.deepEqual(productionEntryAvailability(p,[]).unavailableProducts.map(p=>p.id),['OLD']);
});
test('normal editor readiness accepts stocked decimal fractions and keeps noninventory authenticity exclusive to ready products',()=>{
 const rows=[line('ROLL','roll','0.30/200'),{id:'AUTH',itemName:'برچسب اصالت',quantity:'2',unit:'عدد',itemCode:'',catalogItemId:'',section:'بسته‌بندی'}];
 assert.deepEqual(bomReadiness(rows,catalog,{productCode:'PA-BF-18'}),[]);assert.deepEqual(bomReadiness(rows,catalog,{productCode:'STP-60P'}).map(r=>r.id),['AUTH']);assert.ok(bomReadiness([{...rows[1],itemName:'مجهول'}],catalog,{productCode:'PA-BF-18'}).length);assert.ok(bomReadiness([{...rows[1],itemCode:'EO864'}],catalog,{productCode:'PA-BF-18'}).length);
});
test('ready authenticity normalization handles actual ZWNJ and repeated whitespace',()=>{
 assert.equal(readyCanonicalName('  برچسب\u200cاصالت   کالا  '),'برچسب اصالت کالا');assert.equal(isReadyAuthenticityLine('PA-BF-18',{itemName:'  برچسب\u200cاصالت   کالا  ',itemCode:'',catalogItemId:''}),true);
});

test('ready BOM projection preserves explicit packing stage annotations for custody split',async()=>{const{splitPhysicalPackaging}=await import('../app/lib/physical-packaging-policy.mjs');const raw={...line('B','box','1'),notes:'packingStage:carton'};const p=policy.readyBomPlan('PA-BF-18',2,bom([raw]),catalog);assert.deepEqual(splitPhysicalPackaging(p.lines).carton.map(l=>l.id),['B']);assert.equal(p.lines[0].notes,raw.notes);});
